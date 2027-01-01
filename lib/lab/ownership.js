/**
 * dsh-rig · 实验室占用（纯逻辑）
 *
 * 实验室是**全局资源**，而面板是**会话级**的（右栏每个会话一份）。所以同一个实验室可能同时被
 * 两个会话看着：两套锁定开关、两路 agent 都能点它 —— 这就是需要「占用者」的原因。
 *
 * 规则只三条：
 *   1. 没有主 → 谁先 claim 谁是主；
 *   2. 自己是主 → 幂等成功；
 *   3. 别人是主 → 拒绝，除非显式 force（接手）。
 * 这个模块只算，不落盘；写回由调用方负责。
 */

/**
 * @param {object} lab 实验室记录（会被就地修改）
 * @param {string} sessionId 申请者的会话 id
 * @param {{force?: boolean, now?: Date}} options
 * @returns {{ok: boolean, changed: boolean, owner: string|null, reason?: string}}
 */
export function claimOwner(lab, sessionId, options = {}) {
  const force = Boolean(options.force)
  const now = options.now instanceof Date ? options.now : new Date()
  const applicant = typeof sessionId === 'string' ? sessionId.trim() : ''
  if (applicant === '') return { ok: false, changed: false, owner: lab.ownerSessionId || null, reason: '缺少 sessionId' }

  const current = lab.ownerSessionId || null
  if (current === applicant) return { ok: true, changed: false, owner: current }
  if (current !== null && !force) {
    return { ok: false, changed: false, owner: current, reason: `已被会话 ${current} 占用` }
  }
  lab.ownerSessionId = applicant
  lab.ownerSince = now.toISOString()
  return { ok: true, changed: true, owner: applicant }
}

/** 释放占用（只清记录，不动实验室）。 */
export function releaseOwner(lab) {
  if (!lab.ownerSessionId) return false
  lab.ownerSessionId = null
  lab.ownerSince = null
  return true
}

/**
 * 这个会话能不能驱动实验室。
 * 没有主算能（避免「忘了 claim 就什么都不能点」），有主则只认主人。
 */
export function canDrive(lab, sessionId) {
  if (!lab.ownerSessionId) return true
  return lab.ownerSessionId === sessionId
}

/** 查某个会话当前名下的唯一实验室（一对一）。 */
export function findLabByOwner(labs, sessionId) {
  const id = typeof sessionId === 'string' ? sessionId.trim() : ''
  if (id === '') return null
  return (Array.isArray(labs) ? labs : []).find((lab) => lab && lab.ownerSessionId === id) || null
}

/** 归一实验室显示名（最长 40 字）。 */
export function normalizeLabName(raw, fallback = '') {
  const name = typeof raw === 'string' ? raw.trim().slice(0, 40) : ''
  return name !== '' ? name : fallback
}

/** 一对一新建校验：该会话名下若已有实验室则拒绝再建。 */
export function canCreateForSession(labs, sessionId) {
  const id = typeof sessionId === 'string' ? sessionId.trim() : ''
  if (id === '') return { ok: true, lab: null }
  const existing = findLabByOwner(labs, id)
  if (existing) {
    return { ok: false, lab: existing, reason: `该会话已持有实验室「${existing.name || existing.id}」（${existing.id}），一对一绑定不能再新建` }
  }
  return { ok: true, lab: null }
}

/**
 * 人类面板专用的改归属（接手）：
 * - 原会话正在运行中时拒绝；
 * - 目标会话已持有别的 lab 时拒绝（一对一）。
 * 成功时清掉 pid 标记，解除 foreign 锁定。
 */
export function transferOwner(labs, lab, targetSessionId, options = {}) {
  const target = typeof targetSessionId === 'string' ? targetSessionId.trim() : ''
  if (target === '') return { ok: false, changed: false, owner: lab.ownerSessionId || null, reason: '缺少目标会话 id' }
  if (lab.ownerSessionId && options.ownerRunning) {
    return { ok: false, changed: false, owner: lab.ownerSessionId, reason: '原会话正在运行中，等它空闲后再接手' }
  }
  if (lab.ownerSessionId === target) return { ok: true, changed: false, owner: target }
  const conflict = (Array.isArray(labs) ? labs : []).find((other) => other && other.id !== lab.id && other.ownerSessionId === target)
  if (conflict) {
    return {
      ok: false,
      changed: false,
      owner: lab.ownerSessionId || null,
      conflictLabId: conflict.id,
      reason: `目标会话已持有实验室「${conflict.name || conflict.id}」（${conflict.id}），一对一绑定不能重复挂载`,
    }
  }
  const now = options.now instanceof Date ? options.now : new Date()
  lab.ownerSessionId = target
  lab.ownerSince = now.toISOString()
  lab.pid = null
  lab.pidStartedAt = null
  return { ok: true, changed: true, owner: target }
}
