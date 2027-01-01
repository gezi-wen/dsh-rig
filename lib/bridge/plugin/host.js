/**
 * dsh-rig · 内桥探针 v2（装进实验室）
 *
 * v1 只报形状。v2 按官方调用点补齐了真实能力：
 *   agents.create({ sessionId, agentOptions, meta: { cwd } })   ← 与 dsh-headless / api-session-controller 同形
 *   agent.followup(createUserMessage({ content: [{type:'text',text}], source:{kind:'user'} }))   ← 与官方提交点同形
 *
 * 端点：
 *   GET  /bridge/health
 *   GET  /bridge/shape
 *   POST /bridge/send   { sessionId?, text, cwd?, preset? } → 建会话（没有就建）+ 选模式 + 投一条用户消息
 *   POST /bridge/probe  { text }                    → 只在已有会话上试形状（不新建）
 *
 * v3：`preset` 让宿主指定这次会话跑哪个 agent preset（实验室里测模式用）。
 *     走官方的 `agentPresets.select(agent, id)` —— 它只接受**还没开过轮次**的会话，
 *     所以必须在 followup 之前调；已经跑过的会话会拿到 `agent-preset/locked` 错误，原样回报。
 */
import { createUserMessage } from '@deepseek-ai/dsh-llm'

const VERSION = '0.0.3'
const DEFAULT_SESSION = 'rig-bridge'

function describe(target) {
  if (!target || typeof target !== 'object') return { type: typeof target }
  const names = new Set()
  let cursor = target
  let depth = 0
  while (cursor && cursor !== Object.prototype && depth < 4) {
    for (const name of Object.getOwnPropertyNames(cursor)) if (name !== 'constructor') names.add(name)
    cursor = Object.getPrototypeOf(cursor)
    depth += 1
  }
  const methods = []
  for (const name of names) {
    try {
      const value = target[name]
      if (typeof value === 'function') methods.push(`${name}/${value.length}`)
    } catch {
      /* getter 抛错不是重点 */
    }
  }
  return { methods: methods.sort() }
}

/** 从会话元数据或历史事件里推断它原本绑定的 agent preset。 */
function detectSessionPreset(agentCtx, fallbackPreset) {
  const fromMeta = agentCtx?.session?.meta?.agentPreset ?? agentCtx?.meta?.agentPreset
  if (typeof fromMeta === 'string' && fromMeta.trim() !== '') return fromMeta.trim()
  const events = typeof agentCtx?.session?.snapshotEvents === 'function' ? agentCtx.session.snapshotEvents() : null
  if (Array.isArray(events)) {
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const event = events[i]
      if (event?.type === 'agent-preset/selected') {
        const id = event?.data?.presetId ?? event?.data?.preset
        if (typeof id === 'string' && id.trim() !== '') return id.trim()
      } else if (event?.type === 'session/meta') {
        const id = event?.data?.agentPreset ?? event?.data?.meta?.agentPreset
        if (typeof id === 'string' && id.trim() !== '') return id.trim()
      }
    }
  }
  return typeof fallbackPreset === 'string' && fallbackPreset.trim() !== '' ? fallbackPreset.trim() : undefined
}

/** 构造 resume 时重挂 preset 的 setup 回调（照 dsh-headless / session-controller）。 */
function buildResumeSetup(ctx, fallbackPreset) {
  let presets
  try {
    presets = ctx.get?.('agentPresets')
  } catch {
    presets = null
  }
  if (!presets || typeof presets.mount !== 'function') return undefined
  return async (agentCtx) => {
    try {
      const presetId = detectSessionPreset(agentCtx, fallbackPreset)
      if (presetId) {
        await presets.mount(agentCtx, presetId)
      } else if (typeof presets.mountForSession === 'function') {
        await presets.mountForSession(agentCtx)
      } else {
        await presets.mount(agentCtx)
      }
    } catch (err) {
      console.warn(`[rig-bridge] resume 挂载 preset 失败：${String(err?.message ?? err)}`)
    }
  }
}

/** 恢复磁盘上的会话，并在 setup 里按原记录重挂 agent preset。 */
async function resumeAgent(ctx, sessionId, preset) {
  const setup = buildResumeSetup(ctx, preset)
  const opts = setup ? { resumeSessionId: sessionId, setup } : { resumeSessionId: sessionId }
  const resumed = await ctx.agents.resume(opts)
  return resumed?.agent ?? resumed
}

/** 建会话（已存在就直接返回）。agentOptions 跟着宿主默认模型走，和 web 端“新会话”一致。 */
async function ensureAgent(ctx, sessionId, cwd, preset) {
  const existing = ctx.agents.get(sessionId)
  if (existing) return { agent: existing, created: false }
  // 盘上已有这个会话（重启过的实验室）→ 必须先 resume；直接 create 会 SessionAlreadyExistsError。
  try {
    const agent = await resumeAgent(ctx, sessionId, preset)
    return { agent, created: false, resumed: true }
  } catch {
    /* 盘上没有，走 create */
  }
  const defaults = ctx.agentDefaultModel
  const selection = () => (defaults && typeof defaults.currentSelection === 'function' ? defaults.currentSelection() : null)
  const result = await ctx.agents.create({
    sessionId,
    agentOptions: defaults
      ? {
          get provider() {
            return selection()?.provider
          },
          get model() {
            return selection()?.model
          },
        }
      : undefined,
    meta: { cwd: cwd || process.cwd() },
  })
  return { agent: result?.agent ?? result, created: true }
}

/**
 * 给会话选一个 agent preset（官方 `agentPresets.select`）。
 * 只对**还没开过轮次**的会话有效；跑过的会拿到 `agent-preset/locked`，原样回报不硬塞。
 */
async function selectPreset(ctx, agent, preset) {
  if (!preset) return { preset: undefined, presetError: null }
  let presets
  try {
    presets = ctx.get?.('agentPresets')
  } catch {
    presets = null
  }
  if (!presets || typeof presets.select !== 'function') return { preset: null, presetError: 'agentPresets 未就绪' }
  try {
    return { preset: await presets.select(agent, preset), presetError: null }
  } catch (error) {
    return { preset: null, presetError: String(error?.message ?? error) }
  }
}

export const inject = ['agents', 'webServer', 'agentDefaultModel']

export function apply(ctx) {
  console.log(`[rig-bridge] v${VERSION} 已加载；agents = ${JSON.stringify(describe(ctx.agents))}`)

  const json = (res, status, body) => {
    const text = JSON.stringify(body, null, 2)
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(text) })
    res.end(text)
  }
  const readBody = (req) =>
    new Promise((resolve) => {
      let raw = ''
      req.on('data', (c) => {
        raw += c
        if (raw.length > 64 * 1024) req.destroy()
      })
      req.on('end', () => {
        try {
          resolve(raw ? JSON.parse(raw) : {})
        } catch {
          resolve({})
        }
      })
      req.on('error', () => resolve({}))
    })

  ctx.webServer.register({
    kind: 'prefix',
    path: '/bridge',
    async handler(req, res) {
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      const tail = url.pathname.replace(/^\/bridge/u, '') || '/'
      try {
        if (tail === '/health') return json(res, 200, { ok: true, v: VERSION })
        if (tail === '/shape') {
          return json(res, 200, {
            agents: describe(ctx.agents),
            live: (ctx.agents.list?.() ?? []).map((item) => ({ id: item?.id ?? item?.sessionId ?? null, shape: describe(item) })),
            hasDefaultModel: Boolean(ctx.agentDefaultModel),
          })
        }
        if (tail === '/events' && req.method === 'GET') {
          // 事件回传：只回「发生了什么」，不回全文（全文留给面板/会话文件）。
          // 读法是官方的：session.eventAt(seq) + session.seq（dsh-headless 的 liveEvents 同形）。
          const sessionId = url.searchParams.get('sessionId') || DEFAULT_SESSION
          const limit = Math.min(Number(url.searchParams.get('limit')) || 20, 200)
          const agent = await (async () => {
            const live = ctx.agents.get(sessionId)
            if (live) return live
            // 重启过的实验室：会话在盘上但不在内存，先恢复再读（带 setup 重挂预设，不投任何消息）。
            try {
              return await resumeAgent(ctx, sessionId)
            } catch {
              return null
            }
          })()
          if (!agent) return json(res, 404, { error: `会话 ${sessionId} 不存在（也没法从盘上恢复）` })
          const session = agent.session
          const total = Number(session?.seq ?? 0)
          const events = []
          for (let seq = Math.max(0, total - limit); seq < total; seq += 1) {
            const event = session.eventAt(seq)
            if (!event) continue
            const item = { seq, type: event.type }
            const text = event?.data?.message?.content?.find?.((b) => b?.type === 'text')?.text
            if (typeof text === 'string') item.text = text.slice(0, 160)
            if (event?.data?.reason) item.reason = event.data.reason.kind ?? null
            events.push(item)
          }
          return json(res, 200, { sessionId, total, events })
        }
        if (tail === '/send' && req.method === 'POST') {
          const body = await readBody(req)
          const text = String(body.text || '').trim()
          if (!text) return json(res, 400, { error: 'text 不能为空' })
          const sessionId = String(body.sessionId || DEFAULT_SESSION)
          const preset = typeof body.preset === 'string' && body.preset.trim() !== '' ? body.preset.trim() : undefined
          const started = Date.now()
          const { agent, created, resumed } = await ensureAgent(ctx, sessionId, body.cwd, preset)
          const applied = await selectPreset(ctx, agent, preset)
          if (applied.presetError !== null) {
            return json(res, 409, {
              ok: false,
              sessionId,
              created,
              resumed: Boolean(resumed),
              requestedPreset: preset,
              error: applied.presetError,
            })
          }
          const message = createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } })
          agent.followup(message)
          const receipt = {
            ok: true,
            sessionId,
            created,
            resumed: Boolean(resumed),
            ...(applied.preset === undefined ? {} : { preset: applied.preset }),
            messageId: message.id ?? null,
            ms: Date.now() - started,
          }
          if (!body.wait) return json(res, 200, receipt)
          // wait：等到这一轮跑完再回，智能体因此能「派活 → 知道干完了」。
          const waitStart = Date.now()
          const budget = Math.min(Number(body.timeoutMs) || 180_000, 600_000)
          await Promise.race([agent.whenIdle(), new Promise((r) => setTimeout(r, budget))])
          return json(res, 200, { ...receipt, waitedMs: Date.now() - waitStart, idle: agent.status === 'idle' })
        }
        json(res, 404, { error: 'not found' })
      } catch (err) {
        json(res, 500, { error: String(err?.stack ?? err) })
      }
    },
  })
}
