// @ts-check
// settings-store 单元测试：真实临时目录，不依赖 DSH。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const { createSettings } = await import('../lib/webui/settings-store.js')

function makeRoot(config = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fish-webui-settings-'))
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify(config, null, 2), 'utf8')
  return root
}

test('get：返回 schema 与脱敏值，owner/token 不出现', async () => {
  const root = makeRoot({ growthDays: 45, owner: { pronoun: '她', name: '老板' }, bridge: { token: 'sk-secret', port: 7788 } })
  try {
    const store = createSettings(root)
    const got = await store.get()
    assert.ok(Array.isArray(got.schema) && got.schema.length >= 8)
    assert.equal(got.values.growthDays, 45)
    assert.equal(got.values.owner, undefined)
    assert.equal(got.values.bridge.token, undefined)
    assert.equal(got.values.bridge.port, 7788)
    const text = JSON.stringify(got.values)
    assert.ok(!text.includes('sk-secret'))
    assert.ok(!text.includes('老板'))
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('save：只写白名单路径，未知路径 400 且不写盘', async () => {
  const root = makeRoot({ growthDays: 30 })
  try {
    const store = createSettings(root)
    const bad = await store.save({ patch: { 'persona.character': '温柔' } })
    assert.equal(bad.ok, false)
    assert.equal(bad.code, 400)
    assert.deepEqual(bad.unknown, ['persona.character'])
    assert.equal((await store.get()).values.growthDays, 30)

    const ok = await store.save({ patch: { growthDays: 45, 'diary.visible': true } })
    assert.equal(ok.ok, true)
    assert.equal(ok.config.growthDays, 45)
    assert.deepEqual(ok.changed.sort(), ['diary.visible', 'growthDays'])
    const back = await store.get()
    assert.equal(back.values.growthDays, 45)
    assert.equal(back.values.diary.visible, true)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('save：数字夹到范围内、非法数字 400', async () => {
  const root = makeRoot({})
  try {
    const store = createSettings(root)
    const clamped = await store.save({ patch: { growthDays: 9999 } })
    assert.equal(clamped.ok, true)
    assert.equal(clamped.config.growthDays, 180)
    const nan = await store.save({ patch: { growthDays: 'abc' } })
    assert.equal(nan.ok, false)
    assert.equal(nan.field, 'growthDays')
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('save：windows 校验 + 同步 window', async () => {
  const root = makeRoot({})
  try {
    const store = createSettings(root)
    const bad = await store.save({ patch: { windows: [['25:00', '26:00']] } })
    assert.equal(bad.ok, false)
    const ok = await store.save({ patch: { windows: [['21:00', '23:30'], ['06:00', '07:00']] } })
    assert.equal(ok.ok, true)
    assert.deepEqual(ok.config.windows, [['21:00', '23:30'], ['06:00', '07:00']])
    assert.deepEqual(ok.config.window, ['21:00', '23:30'])
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('save：工具白名单收缩要确认，确认后生效', async () => {
  const root = makeRoot({ tools: { allow: ['a', 'b'] } })
  try {
    const store = createSettings(root, { knownTools: () => ['a', 'b', 'c'] })
    const blocked = await store.save({ patch: { 'tools.allow': 'a' } })
    assert.equal(blocked.ok, false)
    assert.equal(blocked.code, 409)
    assert.deepEqual(blocked.removed, ['b'])
    const ok = await store.save({ patch: { 'tools.allow': 'a' }, allowShrink: true })
    assert.equal(ok.ok, true)
    assert.deepEqual(ok.config.tools.allow, ['a'])
    const added = await store.save({ patch: { 'tools.allow': 'a,c' } })
    assert.equal(added.ok, true)
    assert.deepEqual(added.config.tools.allow, ['a', 'c'])
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('save：危险开关打开要 confirmDanger', async () => {
  const root = makeRoot({})
  try {
    const store = createSettings(root)
    const need = await store.save({ patch: { 'people.others.rememberOthers': true, 'backup.withSecrets': true } })
    assert.equal(need.ok, false)
    assert.deepEqual(need.needConfirm.sort(), ['backup.withSecrets', 'people.others.rememberOthers'])
    const ok = await store.save({ patch: { 'people.others.rememberOthers': true, 'backup.withSecrets': true }, confirmDanger: true })
    assert.equal(ok.ok, true)
    assert.equal(ok.config.people.others.rememberOthers, true)
    assert.equal(ok.config.backup.withSecrets, true)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('save：损坏配置拒绝覆盖，非法布尔值与列表拒绝写入', async () => {
  const root = makeRoot({ daily: { quietMin: 10 } })
  try {
    const store = createSettings(root)
    const file = path.join(root, 'config.json')
    const before = fs.readFileSync(file, 'utf8')
    for (const patch of [{ 'diary.visible': 'false' }, { 'tools.allow': [42] }, { growthDays: true }]) {
      assert.equal((await store.save({ patch })).code, 400)
      assert.equal(fs.readFileSync(file, 'utf8'), before)
    }
    fs.writeFileSync(file, '{broken')
    assert.equal((await store.get()).meta.broken, true)
    assert.equal((await store.save({ patch: { growthDays: 45 } })).code, 409)
    assert.equal(fs.readFileSync(file, 'utf8'), '{broken')
    assert.deepEqual(fs.readdirSync(root), ['config.json'])
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('save：线索开关可保存，桥接端口热更新，目录空格保留', async () => {
  const root = makeRoot({})
  const calls = []
  try {
    const store = createSettings(root, { syncBridgePort: (port, source) => calls.push({ port, source }) })
    const got = await store.save({ patch: { 'cue.enabled': false, 'bridge.port': 7788, 'bridge.dirs': 'D:/My Bridge, D:/Other' } })
    assert.equal(got.ok, true)
    assert.equal(got.config.cue.enabled, false)
    assert.deepEqual(got.config.bridge.dirs, ['D:/My Bridge', 'D:/Other'])
    assert.deepEqual(calls, [{ port: 7788, source: '设置页' }])
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'config.json'), 'utf8')).cue.enabled, false)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})
