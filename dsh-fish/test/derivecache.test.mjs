/**
 * derivecache.js —— 缓存层抽取的守卫（B 方案第一类，2026-11-18）
 *
 * 缓存层从 derive.js 搬进独立文件，靠 ESM re-export 维持调用方 import 路径不变，
 * 并刻意形成 derive.js ↔ derivecache.js 的循环（两端都是 export function 声明，
 * 只在函数体内互调，安全）。最容易出的回归：
 *   1. re-export 被删 → 一堆 import { deriveSelfCached } from './derive.js' 全炸；
 *   2. 循环依赖里有人在模块顶层调用了对方 → TDZ 崩溃；
 *   3. 缓存语义变了（命中不再同对象 / 作废失效）。
 * 这里真跑语义 + 静态钉住 re-export 与循环两端。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { deriveSelfCached, forgetDerived, deriveSelf, clampInt } from '../lib/derive.js'

const EVS = [
  { type: 'utterance', ts: '2026-11-18T10:00:00Z', text: '我说了句话', day: 1, stage: 1 },
  { type: 'belief', ts: '2026-11-18T10:01:00Z', text: '我觉得是这样', day: 1, stage: 1 },
]
const NOW = Date.parse('2026-11-18T10:05:00Z')

test('缓存语义：同键命中返回同一冻结对象，显式 now 进键，作废后重算', () => {
  forgetDerived()
  const a = deriveSelfCached(EVS, { now: NOW })
  const b = deriveSelfCached(EVS, { now: NOW })
  assert.equal(a, b, '同键必须命中同一个对象')
  assert.ok(Object.isFrozen(a), '返回对象要深冻结，防止调用方改坏缓存')
  const c = deriveSelfCached(EVS, { now: NOW + 1 })
  assert.notEqual(c, a, '显式 now 不同 = 不同键')
  forgetDerived()
  const d = deriveSelfCached(EVS, { now: NOW })
  assert.notEqual(d, a, '作废后必须是新算的对象')
  // 缓存结果与直接算的一致（语义没变）
  const direct = deriveSelf(EVS, { now: NOW })
  assert.equal(d.day, direct.day)
  assert.equal(d.stage, direct.stage)
})

test('clampInt 仍从 derive.js 正常导出（循环依赖没把上游导出弄丢）', () => {
  assert.equal(typeof clampInt, 'function')
  assert.equal(clampInt(999, 7, 180, 30), 180)
})

test('静态守卫：derive.js re-export 缓存层，循环两端都在，调用方 import 路径不变', async () => {
  const derive = await readFile(new URL('../lib/derive.js', import.meta.url), 'utf8')
  const cache = await readFile(new URL('../lib/derivecache.js', import.meta.url), 'utf8')
  // derive.js 必须从 derivecache.js re-export 两个名字
  assert.match(derive, /export \{ deriveSelfCached, forgetDerived \} from '\.\/derivecache\.js'/,
    'derive.js 要 re-export，否则所有 import 路径断了')
  assert.ok(!/\bfunction deriveSelfCached\(/.test(derive), '缓存实现不该还留在 derive.js（那就是没抽）')
  assert.ok(!/\bfunction forgetDerived\(/.test(derive))
  // 循环两端：derivecache 依赖 derive 的这两个函数，且是 export function（声明提升）
  assert.match(cache, /import \{ deriveSelf, clampInt \} from '\.\/derive\.js'/)
  assert.match(derive, /export function deriveSelf\(/)
  assert.match(derive, /export function clampInt\(/)
  // 不能在模块顶层调用对方（否则循环里 TDZ）——简单检查 import 后没有立即调用的语句模式
  assert.doesNotMatch(cache, /^\s*const\s+\w+\s*=\s*deriveSelf\(/m, '模块顶层别调用 deriveSelf')
  // 真有调用方从 derive.js import（这层不能破）
  const index = await readFile(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.match(index, /import \{ deriveSelfCached \} from '\.\/derive\.js'/)
})
