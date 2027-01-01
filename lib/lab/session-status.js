/**
 * dsh-rig · 会话运行状态查询（宿主侧只读适配）
 *
 * 人类在面板里接手（改归属）的判据是「原会话此刻是否非运行中」—— 不是 lab 启停。
 * 这里安全探测 `ctx.get('agents')?.get(sessionId)`，缺失/异常一律按非运行（false）处理。
 */
export function createSessionRunningLookup(ctx) {
  const service = (key) => {
    try {
      return typeof ctx?.get === 'function' ? ctx.get(key) : null
    } catch {
      return null
    }
  }
  return (sessionId) => {
    const id = typeof sessionId === 'string' ? sessionId.trim() : ''
    if (id === '') return false
    try {
      const agents = service('agents')
      if (!agents || typeof agents.get !== 'function') return false
      const agent = agents.get(id)
      if (!agent) return false
      if (typeof agent.running === 'boolean') return agent.running
      if (typeof agent.session?.running === 'boolean') return agent.session.running
      if (typeof agent.status === 'string') return agent.status !== 'idle' && agent.status !== 'stopped'
      return false
    } catch {
      return false
    }
  }
}
