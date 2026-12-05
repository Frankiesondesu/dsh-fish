/**
 * 最小运行模式（2026-11-30，用户要的「只起最基础那几样」）的接线守卫。
 * 纯静态断言：不启动任何服务、不联网、不碰账本。
 *
 * 钉三件事：
 *   1. 三项清单就是 DSH / LuckyLillia / QQ 桥，不许偷加（一加就不是「最小」）；
 *   2. 前置同步 / 后置备份钩子没被 MINIMAL 短路——DSH 一起就写账本，
 *      这时再同步就是边写边覆盖（launch-presync.test.mjs 钉的老事故）；
 *   3. 最小模式不开浏览器（查看器本来就没起，弹标签页只会误导）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const launch = readFileSync(join(ROOT, 'launch.mjs'), 'utf8')

test('launch.mjs：--minimal 只认 DSH / LL / 桥三项', () => {
  assert.match(launch, /process\.argv\.includes\('--minimal'\)/, '要有 --minimal 开关')
  const m = /const MINIMAL_KEYS = new Set\(\[([^\]]+)\]\)/.exec(launch)
  assert.ok(m, '要有 MINIMAL_KEYS 清单')
  const keys = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]).sort()
  assert.deepEqual(keys, ['bridge', 'dsh', 'll'], '最小集只能是这三项，实际：' + keys.join(','))
  assert.match(launch, /const want = \(k\) => \(MINIMAL \? MINIMAL_KEYS\.has\(k\)/, 'want 必须按 MINIMAL_KEYS 收口')
})

test('launch.mjs：最小模式仍走前置同步与后置备份，不许短路', () => {
  // 前置同步条件是 !TARGET && !CHECK_ONLY；--minimal 是 -- 开头的开关，
  // 不会进 ONLY_ARG，所以 TARGET 为空 → 条件成立 → 同步照跑。下列断言钉住这点。
  assert.match(launch, /if \(!TARGET && !CHECK_ONLY\)/, '前置同步条件不许改（改成排除 MINIMAL 就是事故）')
  assert.match(launch, /if \(!TARGET\) \{\s*const hook = join\(fishRoot\(\), 'start-hook\.mjs'\)/,
    '后置备份钩子也不许被 MINIMAL 排除')
  assert.doesNotMatch(launch, /if \(!TARGET && !MINIMAL/, '不许把 MINIMAL 塞进钩子条件')
})

test('launch.mjs：最小模式不开浏览器，且和单项参数互斥', () => {
  assert.match(launch, /!NO_OPEN && !MINIMAL && \(await portOpen\(7788\)\)/, '最小启动不许弹浏览器')
  assert.match(launch, /if \(MINIMAL && TARGET\)/, '最小模式和单项一起给要当场拒')
  assert.match(launch, /--minimal 不能和单项一起给/, '拒绝时要有明确人话')
})
