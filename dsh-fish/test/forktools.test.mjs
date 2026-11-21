/**
 * forktools.js —— fork 工具注册的收拢守卫（B 方案第一类，2026-11-18）
 *
 * 背景：index.js 是 fork 与上游反复冲突的热点，fork 独有的 11 个工具注册被搬进
 * forktools.js。搬移最容易出的错是「顺序变了 / 参数丢了 / 少注册一个」，
 * 而这些错在工具清单里未必立刻显形。这里真跑两个工厂、记录实际注册的工具名，
 * 钉死顺序与数量；再静态钉住 index.js 的两处展开位置（watch 后 / ask 后）。
 *
 * 这不是重复一份清单：它验的是「运行时真注册了这些、按这个顺序」——
 * 上游或 fork 哪天少注册一个，这里当场红。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { forkToolRegistrarsBeforeSub, forkToolRegistrarsAfterAsk } from '../lib/forktools.js'

const TENANCY = { tenant: { ok: true }, root: 'X:\\fake' }

/** 假 ctx：只实现 register 函数真用到的面，记录注册了哪些工具名。 */
function fakeCtx(names) {
  return {
    tools: {
      register(tool) { names.push(tool?.name ?? '?'); return () => {} },
      get() { return null },
    },
    hooks: { register() { return () => {} } },
    config: {},
  }
}

test('forktools：两段工厂注册的工具名与顺序逐字固定', () => {
  const names = []
  const ctx = fakeCtx(names)
  const deps = { ctx, root: 'X:\\fake\\home', tenancy: TENANCY }
  for (const reg of forkToolRegistrarsBeforeSub(deps)) reg()
  const afterFirst = names.slice()
  for (const reg of forkToolRegistrarsAfterAsk(deps)) reg()

  assert.deepEqual(afterFirst, ['bili_zoom', 'her_open', 'her_watch_local'],
    '第一段（sub 之前）应当是 zoom / her_open / local_watch，顺序不能变')
  assert.deepEqual(names, [
    'bili_zoom', 'her_open', 'her_watch_local',
    'her_alarm', 'her_help', 'her_voice', 'her_meme',
    'her_world', 'her_draw', 'her_formula', 'her_space',
    'her_screen',
  ], '12 个 fork 工具都要注册，顺序不能变（her_screen 2026-11-20 加在段尾）')
})

test('forktools：每个注册闭包返回 index.js 循环认得的形状（函数 / 带 dispose / 无）', () => {
  const names = []
  const ctx = fakeCtx(names)
  const deps = { ctx, root: 'X:\\fake\\home', tenancy: TENANCY }
  const regs = [...forkToolRegistrarsBeforeSub(deps), ...forkToolRegistrarsAfterAsk(deps)]
  assert.equal(regs.length, 12)
  for (const reg of regs) {
    const d = reg()
    // 与 index.js 的收集逻辑一致（reg() → 函数 push，或 d.dispose，或忽略）。
    assert.ok(d === undefined || typeof d === 'function' || typeof d?.dispose === 'function',
      '返回值必须是 index.js 循环认得的形状，否则 disposers 收集会静默漏掉')
  }
})

test('index.js：两处 spread 在原锚点后展开，且没有残留旧 fork import', async () => {
  const src = await readFile(new URL('../lib/index.js', import.meta.url), 'utf8')
  // 两处展开必须各一次、位置正确（watch 之后是第一段，ask 之后是第二段）
  assert.equal((src.match(/\.\.\.forkToolRegistrarsBeforeSub\(/g) || []).length, 1, '第一段只能展开一次')
  assert.equal((src.match(/\.\.\.forkToolRegistrarsAfterAsk\(/g) || []).length, 1, '第二段只能展开一次')
  assert.ok(src.indexOf('registerWatch(ctx') < src.indexOf('...forkToolRegistrarsBeforeSub('),
    '第一段要紧跟 registerWatch 之后（原来的位置）')
  assert.ok(src.indexOf('...forkToolRegistrarsBeforeSub(') < src.indexOf('registerSub(ctx'),
    '第一段要在 registerSub 之前')
  assert.ok(src.indexOf('registerAsk(ctx') < src.indexOf('...forkToolRegistrarsAfterAsk('),
    '第二段要在 registerAsk 之后（原来的位置）')
  assert.ok(src.indexOf('...forkToolRegistrarsAfterAsk(') < src.indexOf('registerPronounAsk(ctx'),
    '第二段要在 registerPronounAsk 之前')
  // 旧 import 不能残留（否则等于没收拢，还多一份）
  for (const old of [
    "from './zoom.js'", "from './herfile.js'", "from './localwatch.js'",
    "from './alarm.js'", "from './help.js'", "from './voice.js'", "from './meme.js'",
    "from './world.js'", "from './draw.js'", "from './formula.js'", "from './space.js'",
    "from './skillcatalog.js'", "from './sweep.js'",
  ]) {
    assert.ok(!src.includes(old), `index.js 不该再直接 import ${old}——收拢到 forktools.js 了`)
  }
})
