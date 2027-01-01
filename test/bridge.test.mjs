/**
 * dsh-rig · 内桥插件测试（v0.0.3 preset 选择 + 恢复会话重挂预设）
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { EventEmitter } from 'node:events'

const MOCK_LLM_URL = 'data:text/javascript,' + encodeURIComponent(`
  let seq = 0;
  export function createUserMessage({ content, source }) {
    seq += 1;
    return { id: 'msg-' + seq, role: 'user', content, source };
  }
`)

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@deepseek-ai/dsh-llm') {
      return { url: MOCK_LLM_URL, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})

const { apply } = await import('../lib/bridge/plugin/host.js')

function fakeReq({ method = 'GET', url = '/bridge/health', body = null } = {}) {
  const req = new EventEmitter()
  req.method = method
  req.url = url
  req.destroy = () => {}
  if (body !== null) {
    queueMicrotask(() => {
      req.emit('data', Buffer.from(JSON.stringify(body)))
      req.emit('end')
    })
  }
  return req
}

function fakeRes() {
  return {
    status: 0,
    headers: {},
    body: '',
    writeHead(status, headers) {
      this.status = status
      this.headers = headers || {}
    },
    end(chunk) {
      if (chunk) this.body += String(chunk)
    },
    get json() {
      return JSON.parse(this.body)
    },
  }
}

function mountBridge({ liveAgents = new Map(), onResume, onCreate, agentPresets = undefined } = {}) {
  let handler = null
  const log = console.log
  console.log = () => {}
  try {
    apply({
      agents: {
        get: (id) => liveAgents.get(id),
        list: () => [...liveAgents.values()],
        resume: async (opts) => {
          if (onResume) return onResume(opts)
          throw new Error('not found on disk')
        },
        create: async (opts) => {
          if (onCreate) return onCreate(opts)
          const agent = {
            id: opts.sessionId,
            status: 'idle',
            session: { seq: 0, eventAt: () => null },
            followup() {},
            whenIdle: async () => {},
          }
          liveAgents.set(opts.sessionId, agent)
          return { agent }
        },
      },
      agentDefaultModel: { currentSelection: () => ({ provider: 'p', model: 'm' }) },
      webServer: {
        register: (def) => {
          handler = def.handler
          return () => {}
        },
      },
      get: (key) => (key === 'agentPresets' ? agentPresets : undefined),
    })
  } finally {
    console.log = log
  }
  assert.ok(handler, 'bridge must register /bridge prefix handler')
  return handler
}

test('bridge: GET /bridge/health reports v0.0.3', async () => {
  const handler = mountBridge()
  const res = fakeRes()
  await handler(fakeReq({ method: 'GET', url: '/bridge/health' }), res)
  assert.equal(res.status, 200)
  assert.deepEqual(res.json, { ok: true, v: '0.0.3' })
})

test('bridge: POST /bridge/send selects preset before followup', async () => {
  const order = []
  const handler = mountBridge({
    onCreate: async (opts) => {
      const agent = {
        id: opts.sessionId,
        status: 'idle',
        session: { seq: 0, eventAt: () => null },
        followup: (msg) => order.push(['followup', msg.content[0].text]),
        whenIdle: async () => {},
      }
      return { agent }
    },
    agentPresets: {
      select: async (agent, preset) => {
        order.push(['select', agent.id, preset])
        return preset
      },
    },
  })
  const res = fakeRes()
  await handler(
    fakeReq({ method: 'POST', url: '/bridge/send', body: { sessionId: 's-1', text: 'hello', preset: 'custom-mode' } }),
    res,
  )
  assert.equal(res.status, 200)
  assert.equal(res.json.ok, true)
  assert.equal(res.json.created, true)
  assert.equal(res.json.preset, 'custom-mode')
  assert.deepEqual(order, [
    ['select', 's-1', 'custom-mode'],
    ['followup', 'hello'],
  ])
})

test('bridge: POST /bridge/send returns 409 when preset is locked and skips followup', async () => {
  let followed = false
  const handler = mountBridge({
    onCreate: async (opts) => ({
      agent: {
        id: opts.sessionId,
        status: 'idle',
        session: { seq: 0, eventAt: () => null },
        followup: () => { followed = true },
        whenIdle: async () => {},
      },
    }),
    agentPresets: {
      select: async () => {
        throw new Error('agent-preset/locked: session already started')
      },
    },
  })
  const res = fakeRes()
  await handler(
    fakeReq({ method: 'POST', url: '/bridge/send', body: { sessionId: 's-lock', text: 'hi', preset: 'other' } }),
    res,
  )
  assert.equal(res.status, 409)
  assert.equal(res.json.ok, false)
  assert.equal(res.json.requestedPreset, 'other')
  assert.match(res.json.error, /agent-preset\/locked/u)
  assert.equal(followed, false)
})

test('bridge: POST /bridge/send returns 409 when agentPresets service is unavailable', async () => {
  let followed = false
  const handler = mountBridge({
    onCreate: async (opts) => ({
      agent: {
        id: opts.sessionId,
        status: 'idle',
        session: { seq: 0, eventAt: () => null },
        followup: () => { followed = true },
        whenIdle: async () => {},
      },
    }),
    agentPresets: undefined,
  })
  const res = fakeRes()
  await handler(
    fakeReq({ method: 'POST', url: '/bridge/send', body: { sessionId: 's-no-svc', text: 'hi', preset: 'custom' } }),
    res,
  )
  assert.equal(res.status, 409)
  assert.equal(res.json.error, 'agentPresets 未就绪')
  assert.equal(followed, false)
})

test('bridge: POST /bridge/send without preset skips select and sends followup', async () => {
  let selected = false
  let sent = null
  const handler = mountBridge({
    onCreate: async (opts) => ({
      agent: {
        id: opts.sessionId,
        status: 'idle',
        session: { seq: 0, eventAt: () => null },
        followup: (msg) => { sent = msg },
        whenIdle: async () => {},
      },
    }),
    agentPresets: {
      select: async () => {
        selected = true
        return 'nope'
      },
    },
  })
  const res = fakeRes()
  await handler(
    fakeReq({ method: 'POST', url: '/bridge/send', body: { sessionId: 's-plain', text: 'ping' } }),
    res,
  )
  assert.equal(res.status, 200)
  assert.equal(res.json.ok, true)
  assert.equal('preset' in res.json, false)
  assert.equal(selected, false)
  assert.equal(sent?.content?.[0]?.text, 'ping')
})
