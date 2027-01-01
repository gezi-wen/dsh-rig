/**
 * dsh-rig · 多实例一对一绑定、改名、改归属、真删除与工具权限隔离
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { LabSupervisor } from '../lib/lab/supervisor.js'
import { createLabTool } from '../lib/tools/lab-tool.js'
import { createSessionRunningLookup } from '../lib/lab/session-status.js'

function makeSupervisor(root) {
  return new LabSupervisor({
    root,
    hostHome: join(root, 'host-home'),
    hostProfile: 'web',
    execPath: process.execPath,
    isElectron: false,
    env: {},
    config: { copyCredentials: false },
  })
}

test('supervisor: 一对一新建、改名、转移、真删除不复活、全删', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-rig-multi-'))
  const sup = makeSupervisor(root)
  try {
    await sup.load()
    const a = await sup.create({ name: '会话A的台子', ownerSessionId: 'session-a' })
    assert.equal(a.ownerSessionId, 'session-a')
    assert.equal(a.name, '会话A的台子')

    // 同一会话不能建第二台
    await assert.rejects(() => sup.create({ name: '第二台', ownerSessionId: 'session-a' }), /一对一/u)

    const b = await sup.create({ name: '会话B的台子', ownerSessionId: 'session-b' })
    assert.equal(sup.list().length, 2)

    const renamed = await sup.rename(a.id, 'A-改名后')
    assert.equal(renamed.name, 'A-改名后')

    // 运行中拒绝转移；目标已有 lab 拒绝转移；空闲放行
    assert.equal((await sup.transfer(a.id, 'session-c', { ownerRunning: true })).ok, false)
    assert.equal((await sup.transfer(a.id, 'session-b', { ownerRunning: false })).ok, false)
    const moved = await sup.transfer(a.id, 'session-c', { ownerRunning: false })
    assert.equal(moved.ok, true)
    assert.equal(sup.get(a.id).ownerSessionId, 'session-c')

    // 真删除 A 后，重新 load 和保存不会把它合并写回
    await sup.destroy(a.id)
    assert.deepEqual(sup.list().map((l) => l.id), [b.id])
    const onDisk = JSON.parse(await readFile(join(root, 'labs.json'), 'utf8'))
    assert.deepEqual(onDisk.labs.map((l) => l.id), [b.id])

    const sup2 = makeSupervisor(root)
    await sup2.load()
    assert.deepEqual(sup2.list().map((l) => l.id), [b.id])

    // 删除全部
    const resAll = await sup2.destroyAll()
    assert.deepEqual(resAll.destroyed, [b.id])
    assert.equal(sup2.list().length, 0)
    const afterAll = JSON.parse(await readFile(join(root, 'labs.json'), 'utf8'))
    assert.deepEqual(afterAll.labs, [])
  } finally {
    await sup.disposeAll()
    await rm(root, { recursive: true, force: true })
  }
})

test('plugin_lab: 智能体仅可见/可改/可删自己名下的 lab，无 force 参数', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-rig-tool-multi-'))
  const sup = makeSupervisor(root)
  try {
    await sup.load()
    const tool = createLabTool(sup)
    assert.equal('force' in tool.parameters.properties, false, 'plugin_lab 不能提供 force 参数')
    assert.ok(tool.parameters.properties.action.enum.includes('rename'))

    const execA = { agent: { session: { id: 'session-a' } } }
    const execB = { agent: { session: { id: 'session-b' } } }

    const cA = await tool.execute({ action: 'create', name: 'A 台子' }, execA)
    assert.equal(cA.ok, true)
    const cB = await tool.execute({ action: 'create', name: 'B 台子' }, execB)
    assert.equal(cB.ok, true)

    const idA = sup.list().find((l) => l.ownerSessionId === 'session-a').id
    const idB = sup.list().find((l) => l.ownerSessionId === 'session-b').id

    const listA = await tool.execute({ action: 'list' }, execA)
    assert.equal(listA.ok, true)
    assert.match(listA.text, new RegExp(idA))
    assert.doesNotMatch(listA.text, new RegExp(idB))

    // A 不能读/改/删 B 的 lab（即使传了 force）
    for (const act of ['status', 'logs', 'rename', 'destroy', 'start']) {
      const denied = await tool.execute({ action: act, id: idB, name: '篡改', force: true }, execA)
      assert.equal(denied.ok, false, `A 不该能 ${act} B 的 lab`)
    }

    // A 可以改名并真删自己的 lab（省略 id 默认定位本会话那台）
    const rnA = await tool.execute({ action: 'rename', name: 'A 新名' }, execA)
    assert.equal(rnA.ok, true)
    assert.equal(sup.get(idA).name, 'A 新名')

    const delA = await tool.execute({ action: 'destroy' }, execA)
    assert.equal(delA.ok, true)
    assert.equal(sup.get(idA), null)
    assert.ok(sup.get(idB), 'B 的 lab 不受影响')
  } finally {
    await sup.disposeAll()
    await rm(root, { recursive: true, force: true })
  }
})

test('session-status: 安全识别会话运行中/空闲/服务缺失', () => {
  const agents = new Map([
    ['s-run-bool', { running: true }],
    ['s-run-status', { status: 'running' }],
    ['s-idle-status', { status: 'idle' }],
    ['s-stopped', { status: 'stopped' }],
  ])
  const isRunning = createSessionRunningLookup({ get: (k) => (k === 'agents' ? { get: (id) => agents.get(id) } : null) })
  assert.equal(isRunning('s-run-bool'), true)
  assert.equal(isRunning('s-run-status'), true)
  assert.equal(isRunning('s-idle-status'), false)
  assert.equal(isRunning('s-stopped'), false)
  assert.equal(isRunning('s-missing'), false)
  assert.equal(createSessionRunningLookup({})('s-run-bool'), false)
})
