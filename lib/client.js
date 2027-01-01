/**
 * dsh-rig · client half — 右栏「插件实验室」全部 lab 总览面板（ModuleLoader bundle）。
 * 结构守卫盯着行长（≤620）与 API 前缀（与 constants.js 对拍）。
 * 会话↔lab 一对一：面板属人类特权，可查看/操作/改名/删除全部 lab，并在原会话非运行中时改归属。
 */
window.__ModuleLoader__.load({
  id: 'dsh-rig',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef } = React

    // ── 1. 常量与文案 ──────────────────────────────────────────────
    const TAB_ID = 'dsh-rig'
    const TAB_KIND = 'dsh-rig:lab'
    const GUIDE_ORDER = 45
    const API = '/dsh-rig/api'
    const HEADERS = { 'x-dsh-rig': '1' }
    const LOG_TAIL = 80, LOG_KEEP = 400
    const ICON_MASK = 'dsh-rig-mask'

    const T = {
      tab: '实验室',
      panel: '插件实验室',
      guide: { title: '插件实验室', desc: '开一个真实、隔离的 DSH，看它跑起来' },
      act: {
        create: '新建', busyCreate: '创建中…', start: '启动', stop: '停止', restart: '重启',
        rename: '改名', save: '保存', transfer: '改归属', destroy: '删除', destroyAll: '删除全部',
        confirm: '确认删除', confirmAll: '确认全删', cancel: '取消',
        open: '右栏打开', outside: '浏览器打开',
        openTip: '在右栏「浏览器」标签里打开实验室', outsideTip: '用系统浏览器打开',
        stopTip: '只停进程，不删目录与配置', restartTip: '重启实验室进程',
        hasOwnLab: '当前会话已有实验室（一对一绑定）',
      },
      status: { created: '未启动', starting: '启动中', running: '运行中', stopped: '已停止', crashed: '已崩溃' },
      owner: { me: '本会话', free: '未绑定', other: '会话', running: '会话运行中', transferBusy: '原会话运行中，空闲后才能改归属' },
      agent: {
        on: '智能体可操作', off: '智能体未授权', noBackend: '本机没有可用浏览器后端',
        hintOn: '授权期间智能体才能操作自己名下的实验室界面', hintOff: '授权后智能体才能操作界面',
      },
      logs: { title: '日志', empty: '（暂无日志）' },
      conn: { on: '已连接', off: '未连接' },
      empty: { title: '还没有实验室', desc: '新建一个隔离的 DSH 进程；多个会话可各自拥有一台实验室。' },
      destroyWarn: '真删除会清空目录、profile 与记录，不能撤销。',
      destroyAllWarn: '将彻底删除全部实验室（目录、profile 与记录），不能撤销。',
    }

    const STATE_INK = { created: 'idle', stopped: 'idle', starting: 'warn', running: 'success', crashed: 'error' }
    const ink = (status) => `var(--dsw-alias-state-${STATE_INK[status] || 'idle'}-primary)`

    // ── 2. 样式 ────────────────────────────────────────────────────
    const BOX = '1px solid var(--dsw-alias-border-l1)'
    const S = {
      panel: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, boxSizing: 'border-box', color: 'var(--dsw-alias-label-primary)', fontSize: 12, lineHeight: 1.45 },
      head: { display: 'flex', alignItems: 'center', gap: 6, padding: '10px 12px 6px', flex: 'none', minWidth: 0 },
      band: { display: 'flex', alignItems: 'center', gap: 6, padding: '0 12px 6px', flex: 'none', flexWrap: 'wrap' },
      grow: { flex: 1, minWidth: 4 },
      title: { fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap' },
      meta: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', whiteSpace: 'nowrap' },
      chip: { display: 'inline-flex', alignItems: 'center', gap: 4, padding: '1px 7px', borderRadius: 999, border: BOX, background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-secondary)', fontSize: 11, whiteSpace: 'nowrap', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', font: 'inherit' },
      chipOff: { cursor: 'not-allowed', opacity: 0.55 },
      dot: (color) => ({ width: 7, height: 7, borderRadius: '50%', background: color, flex: 'none' }),
      btn: { appearance: 'none', display: 'inline-flex', alignItems: 'center', gap: 4, border: BOX, background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)', borderRadius: 7, padding: '3px 8px', fontSize: 11, cursor: 'pointer', font: 'inherit', whiteSpace: 'nowrap' },
      btnPrimary: { borderColor: 'var(--dsw-alias-brand-primary)', color: 'var(--dsw-alias-brand-primary)' },
      btnDanger: { borderColor: 'var(--dsw-alias-state-error-primary)', color: 'var(--dsw-alias-state-error-primary)' },
      btnOff: { cursor: 'not-allowed', color: 'var(--dsw-alias-state-idle-primary)', opacity: 0.65 },
      pill: { display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--dsw-alias-label-secondary)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' },
      list: { display: 'flex', flexDirection: 'column', gap: 6, padding: '0 12px 8px', maxHeight: '42%', overflow: 'auto', flex: 'none' },
      card: (active) => ({ border: active ? '1px solid var(--dsw-alias-brand-primary)' : BOX, borderRadius: 9, padding: '7px 9px', background: 'var(--dsw-alias-bg-layer-1)', display: 'flex', flexDirection: 'column', gap: 5, cursor: 'pointer' }),
      row: { display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', minWidth: 0 },
      input: { flex: '1 1 100px', minWidth: 70, height: 24, boxSizing: 'border-box', padding: '0 7px', fontSize: 11, color: 'var(--dsw-alias-label-primary)', background: 'var(--dsw-alias-bg-base)', border: BOX, borderRadius: 6 },
      logbox: { flex: 1, minHeight: 80, overflow: 'auto', margin: '0 12px 10px', border: BOX, borderRadius: 8, padding: '6px 8px', background: 'var(--dsw-alias-bg-layer-1)', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 11, lineHeight: 1.5, display: 'flex', flexDirection: 'column', gap: 2 },
      line: { whiteSpace: 'pre-wrap', wordBreak: 'break-all', color: 'var(--dsw-alias-label-secondary)' },
      lineErr: { color: 'var(--dsw-alias-state-error-primary)' },
      note: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' },
      error: { margin: '0 12px 6px', flex: 'none', fontSize: 11, padding: '5px 8px', borderRadius: 7, border: '1px solid var(--dsw-alias-state-error-primary)', color: 'var(--dsw-alias-state-error-primary)' },
      empty: { flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, padding: 16, textAlign: 'center', color: 'var(--dsw-alias-label-secondary)' },
    }

    // ── 3. 图标 ────────────────────────────────────────────────────
    function LabIcon(props) {
      const size = props && props.size ? props.size : 24
      return h('svg', { className: props && props.className, width: size, height: size, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': true },
        h('defs', null, h('mask', { id: ICON_MASK },
          h('rect', { width: 36, height: 36, fill: '#fff' }),
          h('rect', { x: 11.2, y: 13.2, width: 21.6, height: 17.6, rx: 5, fill: '#000' }))),
        h('rect', { x: 5, y: 5.5, width: 19, height: 14.5, rx: 4, stroke: '#7fb2d9', strokeWidth: 2, mask: `url(#${ICON_MASK})` }),
        h('rect', { x: 13, y: 15, width: 18, height: 14, rx: 4, stroke: '#247bbf', strokeWidth: 2 }),
        h('circle', { cx: 17.4, cy: 19.2, r: 1.7, fill: '#37b26d' }))
    }

    // ── 4. 通信 ────────────────────────────────────────────────────
    const message = (err) => (err && err.message ? err.message : String(err ?? ''))
    const shortId = (id) => {
      const s = typeof id === 'string' ? id.trim() : ''
      if (!s) return ''
      return (s.startsWith('session-') ? s.slice(8) : s).slice(0, 8)
    }

    async function request(path, init) {
      const res = await fetch(API + path, { ...init, headers: { ...HEADERS, ...((init && init.headers) || {}) } })
      if (!res.ok) {
        let detail = ''
        try { detail = (await res.json()).error || '' } catch { /* 非 JSON */ }
        throw new Error(detail || `HTTP ${res.status}`)
      }
      return res.json()
    }

    async function consumeEvents(onEvent, signal) {
      const res = await fetch(`${API}/events`, { headers: { ...HEADERS, accept: 'text/event-stream' }, signal })
      if (!res.ok || !res.body) throw new Error(`事件流 HTTP ${res.status}`)
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) return
        buffer += decoder.decode(value, { stream: true })
        let cut
        while ((cut = buffer.indexOf('\n\n')) >= 0) {
          const chunk = buffer.slice(0, cut)
          buffer = buffer.slice(cut + 2)
          for (const line of chunk.split('\n')) {
            if (!line.startsWith('data: ')) continue
            try { onEvent(JSON.parse(line.slice(6))) } catch { /* 坏帧忽略 */ }
          }
        }
      }
    }

    // ── 5. 页级 store ──────────────────────────────────────────────
    function createStore() {
      const state = { labs: [], logs: {}, connected: false, error: '', uiMode: false, ui: null, memory: null }
      const listeners = new Set()
      let controller = null, retry = null, watchdog = null, onOpenLab = () => {}
      const notify = () => { for (const fn of [...listeners]) { try { fn() } catch { /* 忽略 */ } } }
      const set = (patch) => { Object.assign(state, patch); notify() }
      const apply = (data) => set({
        labs: data.labs || state.labs,
        ...(typeof data.uiMode === 'boolean' ? { uiMode: data.uiMode } : {}),
        ...(data.ui ? { ui: data.ui } : {}),
        ...(data.memory ? { memory: data.memory } : {}),
      })
      const pushLog = (id, entry) => {
        const list = (state.logs[id] || []).concat(entry)
        state.logs = { ...state.logs, [id]: list.length > LOG_KEEP ? list.slice(list.length - LOG_KEEP) : list }
        notify()
      }
      const refresh = () => request('/state').then(apply).catch(() => {})
      const onEvent = (event) => {
        if (event.type === 'snapshot') apply(event)
        else if (event.type === 'ui-mode') set({ uiMode: Boolean(event.enabled) })
        else if (event.type === 'log') pushLog(event.id, event.entry)
        else if (event.type === 'open-lab') onOpenLab(event.sessionId || null)
        else if (event.type === 'url' || event.type === 'status' || event.type === 'labs') refresh()
      }
      const loop = () => {
        if (!controller || controller.signal.aborted) return
        set({ connected: true })
        consumeEvents(onEvent, controller.signal)
          .then(() => { set({ connected: false }); if (!controller.signal.aborted) retry = setTimeout(loop, 2_000) })
          .catch((err) => {
            set({ connected: false })
            if (controller.signal.aborted) return
            set({ error: `事件流断开：${message(err)}` })
            retry = setTimeout(loop, 3_000)
          })
      }
      return {
        get: () => state,
        subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
        set,
        refresh,
        seedLogs(id) {
          if (!id || (state.logs[id] || []).length > 0) return Promise.resolve()
          return request(`/logs?id=${encodeURIComponent(id)}`)
            .then((data) => {
              const entries = (data && data.entries) || []
              if (entries.length === 0) return
              state.logs = { ...state.logs, [id]: entries.slice(-LOG_KEEP) }
              notify()
            })
            .catch(() => {})
        },
        configure(handlers) { if (handlers && typeof handlers.onOpenLab === 'function') onOpenLab = handlers.onOpenLab },
        start() {
          if (controller) return
          controller = new AbortController()
          request('/state')
            .then((data) => { apply(data); set({ error: '' }); loop() })
            .catch((err) => set({ error: `拿不到实验室状态：${message(err)}` }))
          watchdog = setInterval(refresh, 10_000)
        },
        stop() {
          if (controller) controller.abort()
          controller = null
          if (retry) clearTimeout(retry)
          if (watchdog) clearInterval(watchdog)
          retry = null; watchdog = null
        },
      }
    }

    const labStore = createStore()
    function useLab() {
      const [, bump] = useState(0)
      useEffect(() => labStore.subscribe(() => bump((n) => n + 1)), [])
      return labStore.get()
    }

    // ── 6. 原子组件 ────────────────────────────────────────────────
    function Btn({ children, onClick, disabled, tone, title, style: extra }) {
      const off = Boolean(disabled)
      const style = { ...S.btn, ...(tone === 'primary' ? S.btnPrimary : {}), ...(tone === 'danger' ? S.btnDanger : {}), ...(off ? S.btnOff : {}), ...(extra || {}) }
      return h('button', { type: 'button', disabled: off, title: title || (typeof children === 'string' ? children : undefined), style, onClick: off ? undefined : (e) => { e.stopPropagation(); onClick(e) } }, children)
    }

    function Chip({ children, onClick, active, disabled, title }) {
      const off = Boolean(disabled)
      return h('button', {
        type: 'button', disabled: off, title: title || undefined,
        style: { ...S.chip, ...(active ? S.btnPrimary : {}), ...(off ? S.chipOff : {}) },
        onClick: off ? undefined : onClick,
      }, children)
    }

    const pad2 = (n) => String(n).padStart(2, '0')
    function Elapsed({ startedAt }) {
      const [, tick] = useState(0)
      useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 1_000); return () => clearInterval(id) }, [])
      const t0 = Date.parse(startedAt || '')
      const s = Number.isFinite(t0) ? Math.max(0, Math.floor((Date.now() - t0) / 1_000)) : 0
      return h('span', null, `${pad2(Math.floor(s / 60))}:${pad2(s % 60)}`)
    }

    function StatusPill({ status, startedAt, exitAt }) {
      const crashedAgo = () => {
        const t0 = Date.parse(exitAt || '')
        if (!Number.isFinite(t0)) return T.status.crashed
        const m = Math.floor((Date.now() - t0) / 60_000)
        return m <= 0 ? '刚刚崩溃' : `${m} 分钟前崩溃`
      }
      return h('span', { style: S.pill },
        h('span', { style: S.dot(ink(status)) }),
        status === 'crashed' ? crashedAgo() : T.status[status] || status,
        status === 'running' && startedAt ? h(Elapsed, { startedAt }) : null)
    }

    function OwnerChip({ owner, ownerTitle, ownerRunning, sessionId }) {
      if (!owner) return h('span', { style: S.chip }, T.owner.free)
      const mine = owner === sessionId
      const title = typeof ownerTitle === 'string' ? ownerTitle.trim() : ''
      const who = mine ? T.owner.me : (title === '' ? `${T.owner.other} ${shortId(owner)}` : title.length > 14 ? `${title.slice(0, 14)}…` : title)
      return h('span', {
        style: { ...S.chip, ...(mine ? S.btnPrimary : {}), ...(ownerRunning ? { borderColor: 'var(--dsw-alias-state-warn-primary)' } : {}) },
        title: `${title || owner} · ${owner}${ownerRunning ? '（运行中）' : ''}`,
      }, who, ownerRunning ? ` · ${T.owner.running}` : '')
    }

    function MemoryBar({ value, rss, range, onChange }) {
      const min = (range && range.min) || 512
      const max = (range && range.max) || 16384
      return h('div', { style: S.band },
        h('span', { style: S.note }, '内存上限'),
        h('input', {
          type: 'range', min, max, step: 256, value,
          style: { flex: '1 1 80px', minWidth: 60, accentColor: 'var(--dsw-alias-brand-primary)' },
          onChange: (e) => onChange(Number(e.currentTarget.value)),
        }),
        h('span', { style: S.note }, `${value} MB${typeof rss === 'number' ? ` · 现 ${rss} MB` : ''}`))
    }

    function LogPanel({ entries }) {
      const ref = useRef(null)
      useEffect(() => { const el = ref.current; if (el) el.scrollTop = el.scrollHeight }, [entries.length])
      if (!entries.length) return h('div', { ref, style: S.logbox }, h('div', { style: S.note }, T.logs.empty))
      return h('div', { ref, style: S.logbox },
        ...entries.slice(-LOG_TAIL).map((entry) => h('div', { key: entry.seq, style: { ...S.line, ...(entry.stream === 'err' ? S.lineErr : {}) } }, entry.text)))
    }

    // ── 7. 单条 lab 卡片（总览列表项） ─────────────────────────────
    function LabCard(props) {
      const { lab, active, busy, sessionId, byId, freeTargets, onSelect, onDrive, onRename, onTransfer, onDestroy } = props
      const [renaming, setRenaming] = useState(false)
      const [nameDraft, setNameDraft] = useState(lab.name)
      const [transferring, setTransferring] = useState(false)
      const [target, setTarget] = useState('')
      const [confirmDel, setConfirmDel] = useState(false)
      const live = lab.status === 'running' || lab.status === 'starting'
      const canView = Boolean(lab.url)
      const ownerTitle = (byId && byId[lab.ownerSessionId] && byId[lab.ownerSessionId].title) || lab.ownerTitle || ''
      const ownerRunning = Boolean(lab.ownerRunning)

      const startTransfer = () => {
        const preferred = freeTargets.some((item) => item.id === sessionId) ? sessionId : (freeTargets[0] ? freeTargets[0].id : '')
        setTarget(preferred)
        setTransferring(true)
      }

      return h('div', { style: S.card(active), onClick: onSelect },
        h('div', { style: S.row },
          h('strong', { style: { fontSize: 12 } }, lab.name),
          h('span', { style: S.meta }, `[${lab.id}]`),
          h(StatusPill, { status: lab.status, startedAt: lab.startedAt, exitAt: lab.exit && lab.exit.at }),
          h('span', { style: S.grow }),
          lab.port ? h('span', { style: S.meta }, `:${lab.port}`) : null),
        h('div', { style: S.row },
          h(OwnerChip, { owner: lab.ownerSessionId, ownerTitle, ownerRunning, sessionId }),
          h('span', { style: S.grow }),
          h(Btn, { tone: live ? undefined : 'primary', disabled: busy !== '', title: live ? T.act.stopTip : T.act.start, onClick: () => onDrive(live ? 'stop' : 'start') }, live ? T.act.stop : T.act.start),
          h(Btn, { disabled: !canView, title: T.act.openTip, onClick: () => openInShell(lab.url) }, T.act.open),
          h(Btn, { disabled: !canView, title: T.act.outsideTip, onClick: () => window.open(lab.url, '_blank', 'noopener') }, T.act.outside),
          h(Btn, { disabled: !live || busy !== '', title: T.act.restartTip, onClick: () => onDrive('restart') }, T.act.restart)),
        h('div', { style: S.row },
          h(Btn, { disabled: busy !== '', onClick: () => { setNameDraft(lab.name); setRenaming(!renaming) } }, T.act.rename),
          h(Btn, { disabled: busy !== '' || ownerRunning || freeTargets.length === 0, title: ownerRunning ? T.owner.transferBusy : freeTargets.length === 0 ? '没有空闲的目标会话' : T.act.transfer, onClick: () => (transferring ? setTransferring(false) : startTransfer()) }, T.act.transfer),
          h('span', { style: S.grow }),
          h(Btn, { tone: 'danger', disabled: busy !== '', title: T.destroyWarn, onClick: () => setConfirmDel(!confirmDel) }, T.act.destroy)),
        renaming ? h('div', { style: S.row, onClick: (e) => e.stopPropagation() },
          h('input', { value: nameDraft, maxLength: 40, style: S.input, placeholder: '输入实验室名称', onChange: (e) => setNameDraft(e.currentTarget.value) }),
          h(Btn, { tone: 'primary', disabled: busy !== '' || !nameDraft.trim(), onClick: () => { setRenaming(false); onRename(nameDraft.trim()) } }, T.act.save),
          h(Btn, { onClick: () => setRenaming(false) }, T.act.cancel)) : null,
        transferring ? h('div', { style: S.row, onClick: (e) => e.stopPropagation() },
          h('select', { value: target, style: S.input, onChange: (e) => setTarget(e.currentTarget.value) },
            ...freeTargets.map((item) => h('option', { key: item.id, value: item.id }, item.label))),
          h(Btn, { tone: 'primary', disabled: busy !== '' || !target, onClick: () => { setTransferring(false); onTransfer(target) } }, T.act.save),
          h(Btn, { onClick: () => setTransferring(false) }, T.act.cancel)) : null,
        confirmDel ? h('div', { style: S.row, onClick: (e) => e.stopPropagation() },
          h('span', { style: S.note }, T.destroyWarn),
          h(Btn, { tone: 'danger', onClick: () => { setConfirmDel(false); onDestroy() } }, T.act.confirm),
          h(Btn, { onClick: () => setConfirmDel(false) }, T.act.cancel)) : null)
    }

    // ── 8. 容器：全部 lab 总览 + 选中项详情 ─────────────────────────
    function LabPanel(props) {
      const sessionId = props && props.sessionId ? String(props.sessionId) : ''
      const view = useLab()
      const byId = props && typeof props.useSessions === 'function' ? props.useSessions((state) => state.byId) : null
      const [busy, setBusy] = useState('')
      const [selectedId, setSelectedId] = useState('')
      const [confirmAll, setConfirmAll] = useState(false)
      const [newName, setNewName] = useState('')
      const [draftLimit, setDraftLimit] = useState(null)
      const [spec, setSpec] = useState('')
      const [plugins, setPlugins] = useState([])
      const limitTimer = useRef(null)

      const labs = view.labs || []
      const ownLab = sessionId ? labs.find((item) => item.ownerSessionId === sessionId) : null
      const selected = labs.find((item) => item.id === selectedId) || ownLab || labs[0] || null
      const activeId = selected ? selected.id : ''
      const entries = activeId ? view.logs[activeId] || [] : []
      const fallbackLimit = (view.memory && view.memory.fallback) || 2048
      const shownLimit = draftLimit ?? (selected && selected.memoryLimitMb) ?? fallbackLimit

      useEffect(() => { setDraftLimit(null) }, [activeId])
      useEffect(() => { void labStore.seedLogs(activeId) }, [activeId])
      const reloadPlugins = () => {
        if (!activeId) return setPlugins([])
        void request(`/labs/${activeId}/plugins`).then((d) => setPlugins(d.plugins || [])).catch(() => {})
      }
      useEffect(reloadPlugins, [activeId])

      const freeTargetsFor = (lab) => {
        const used = new Set(labs.filter((item) => item.id !== lab.id && item.ownerSessionId).map((item) => item.ownerSessionId))
        const items = []
        const seen = new Set()
        const push = (id, label) => {
          if (!id || id === lab.ownerSessionId || used.has(id) || seen.has(id)) return
          seen.add(id); items.push({ id, label })
        }
        if (sessionId) push(sessionId, `${T.owner.me}（${shortId(sessionId)}）`)
        if (byId && typeof byId === 'object') {
          for (const [id, info] of Object.entries(byId)) {
            const title = info && typeof info.title === 'string' && info.title.trim() ? info.title.trim() : `${T.owner.other} ${shortId(id)}`
            push(id, title)
          }
        }
        return items
      }

      const post = (path, body) => request(path, { method: 'POST', body: JSON.stringify(body) })
      const run = async (label, fn) => {
        setBusy(label); labStore.set({ error: '' })
        try { await fn() } catch (err) { labStore.set({ error: `${label}失败：${message(err)}` }) } finally { setBusy('') }
      }
      const create = () => run('create', async () => {
        const data = await post('/labs', { sessionId, name: newName.trim() || undefined })
        setNewName('')
        if (data && data.lab && data.lab.id) setSelectedId(data.lab.id)
        labStore.refresh()
      })
      const destroyAll = () => run('destroyAll', async () => {
        await post('/labs/destroy-all', {})
        setSelectedId('')
        labStore.refresh()
      })
      const pluginOp = (op, target) => run(op === 'remove' ? '卸载' : '安装', async () => {
        const data = await post(op === 'remove' ? `/labs/${activeId}/plugins` : `/labs/${activeId}/install`, { spec: target })
        if (data && data.result && data.result.ok === false) throw new Error(data.result.reason || '失败')
        setSpec(''); reloadPlugins()
      })
      const commitLimit = (mb) => {
        setDraftLimit(mb)
        if (limitTimer.current) clearTimeout(limitTimer.current)
        limitTimer.current = setTimeout(() => { void run('限额', () => post(`/labs/${activeId}/limit`, { memoryMb: mb })) }, 250)
      }
      const toggleAgent = (next) => run('授权', async () => {
        labStore.set({ uiMode: next })
        await post('/ui-mode', { enabled: next })
      })

      return h('div', { style: S.panel },
        h('div', { style: S.head },
          h(LabIcon, { size: 16 }),
          h('span', { style: S.title }, `${T.panel}${labs.length ? ` (${labs.length})` : ''}`),
          h('span', { style: S.grow }),
          labs.length > 0 ? h(Btn, { tone: 'danger', disabled: busy !== '', onClick: () => setConfirmAll(!confirmAll) }, T.act.destroyAll) : null,
          h('span', { style: S.dot(view.connected ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-state-idle-primary)'), title: view.connected ? T.conn.on : T.conn.off })),
        confirmAll ? h('div', { style: S.band },
          h('span', { style: S.note }, T.destroyAllWarn),
          h(Btn, { tone: 'danger', onClick: () => { setConfirmAll(false); void destroyAll() } }, T.act.confirmAll),
          h(Btn, { onClick: () => setConfirmAll(false) }, T.act.cancel)) : null,
        h('div', { style: S.band },
          h('input', { value: newName, maxLength: 40, placeholder: ownLab ? T.act.hasOwnLab : '新实验室名称（可选）', disabled: Boolean(ownLab), style: S.input, onChange: (e) => setNewName(e.currentTarget.value) }),
          h(Btn, { tone: 'primary', disabled: busy !== '' || Boolean(ownLab), title: ownLab ? T.act.hasOwnLab : T.act.create, onClick: create }, busy === 'create' ? T.act.busyCreate : T.act.create),
          h(Chip, {
            active: view.uiMode,
            disabled: !view.ui || view.ui.available === false,
            title: !view.ui || view.ui.available === false ? T.agent.noBackend : view.uiMode ? T.agent.hintOn : T.agent.hintOff,
            onClick: () => void toggleAgent(!view.uiMode),
          }, view.uiMode ? T.agent.on : T.agent.off)),
        view.error ? h('div', { style: S.error }, view.error) : null,
        labs.length > 0
          ? h('div', { style: S.list },
              ...labs.map((lab) => h(LabCard, {
                key: lab.id, lab, active: lab.id === activeId, busy, sessionId, byId,
                freeTargets: freeTargetsFor(lab),
                onSelect: () => setSelectedId(lab.id),
                onDrive: (action) => void run(action, () => post(`/labs/${lab.id}`, { action }).then(() => labStore.refresh())),
                onRename: (name) => void run('改名', () => post(`/labs/${lab.id}/rename`, { name }).then(() => labStore.refresh())),
                onTransfer: (targetSessionId) => void run('改归属', () => post(`/labs/${lab.id}/transfer`, { targetSessionId }).then(() => labStore.refresh())),
                onDestroy: () => void run('删除', () => post(`/labs/${lab.id}`, { action: 'destroy' }).then(() => labStore.refresh())),
              })))
          : h('div', { style: S.empty },
              h(LabIcon, { size: 32 }),
              h('div', { style: { fontWeight: 600, color: 'var(--dsw-alias-label-primary)' } }, T.empty.title),
              h('div', null, T.empty.desc)),
        selected ? h(MemoryBar, { value: shownLimit, rss: selected.rssMb, range: view.memory, onChange: commitLimit }) : null,
        selected ? h('div', { style: S.band },
          h('span', { style: S.note }, '插件'),
          h('input', { value: spec, placeholder: '包名 / github: / file:', style: S.input, onChange: (e) => setSpec(e.currentTarget.value) }),
          h(Btn, { disabled: busy !== '' || spec.trim() === '', onClick: () => void pluginOp('install', spec.trim()) }, '安装'),
          h(Btn, { disabled: busy !== '' || spec.trim() === '' || !(selected.status === 'running' || selected.status === 'starting'), onClick: () => void pluginOp('remove', spec.trim()) }, '卸载'),
          h('span', { style: S.note, title: plugins.map((p) => `${p.name} ${p.spec || ''}`).join('\n') }, plugins.length ? `已装 ${plugins.length}` : '未装')) : null,
        selected ? h('div', { style: S.band }, h('span', { style: S.note }, `${selected.name} · ${T.logs.title} · ${entries.length}`)) : null,
        selected ? h(LogPanel, { entries }) : null)
    }

    function LabTabTitle() {
      return h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 6 } }, h(LabIcon, { size: 14 }), T.tab)
    }

    // ── 9. 注册 ────────────────────────────────────────────────────
    const autoOpened = new Set()
    const service = (ctx, key) => { try { return typeof ctx?.get === 'function' ? ctx.get(key) : null } catch { return null } }
    let browserOpener = null
    const openInShell = (url) => (browserOpener ? browserOpener(url) : window.open(url, '_blank', 'noopener,noreferrer'))

    function openLab(ctx) {
      const nav = service(ctx, 'sidebarRight')
      try {
        if (nav && typeof nav.openTab === 'function') {
          browserOpener = (url) => { try { nav.openTab('browser', { params: { url } }) } catch { window.open(url, '_blank', 'noopener,noreferrer') } }
          nav.openTab(TAB_KIND)
          return
        }
      } catch { /* 兜底 */ }
    }

    function autoOpen(ctx, sessionId) {
      const key = sessionId || 'any'
      if (autoOpened.has(key)) return
      autoOpened.add(key)
      openLab(ctx)
    }

    function collector() {
      const list = []
      return {
        add: (dispose) => { if (typeof dispose === 'function') list.push(dispose) },
        disposeAll: () => { for (const fn of list.splice(0)) { try { fn() } catch { /* 已注销 */ } } },
      }
    }

    function registerInto(ctx) {
      const disposers = collector()
      try {
        const disposeInject = ctx.inject(['sidebarRightTabs'], (ictx) => {
          const inner = collector()
          try {
            const tabs = ictx.sidebarRightTabs
            if (!tabs || typeof tabs.register !== 'function') return inner.disposeAll
            inner.add(tabs.register({
              id: TAB_ID, kind: TAB_KIND, priority: 'extension', title: () => T.tab,
              guide: [{ id: TAB_ID, order: GUIDE_ORDER, title: () => T.guide.title, description: () => T.guide.desc, icon: LabIcon }],
            }))
            inner.add(ictx.slots.inject('sidebar.right.pane.tab', () => ictx.slots.register({ name: 'sidebar.right.pane.tab', key: TAB_ID }, LabPanel)))
            inner.add(ictx.slots.inject('sidebar.right.pane.tab.title', () => ictx.slots.register({ name: 'sidebar.right.pane.tab.title', key: TAB_ID }, LabTabTitle)))
          } catch (e) { console.warn('[dsh-rig] 右栏注册失败', e) }
          return inner.disposeAll
        })
        if (typeof disposeInject === 'function') disposers.add(disposeInject)
      } catch (e) { console.warn('[dsh-rig] inject(sidebarRightTabs) 不可用', e) }
      return () => disposers.disposeAll()
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        try {
          try {
            ctx.inject(['sidebarRight'], (inner) => {
              const nav = inner.sidebarRight
              if (!nav || typeof nav.openTab !== 'function') return
              browserOpener = (url) => { try { nav.openTab('browser', { params: { url } }) } catch { window.open(url, '_blank', 'noopener,noreferrer') } }
            })
          } catch { /* 没有 sidebarRight 就退回系统浏览器 */ }
          labStore.configure({ onOpenLab: (sessionId) => autoOpen(ctx, sessionId) })
          labStore.start()
          const dispose = registerInto(ctx)
          if (typeof ctx.effect === 'function') {
            ctx.effect(() => () => { dispose(); labStore.stop() }, 'dsh-rig registration')
          }
        } catch (e) { console.warn('[dsh-rig] apply 失败', e) }
      },
    }
  },
})
