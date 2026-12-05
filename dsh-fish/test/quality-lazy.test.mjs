/**
 * quality-lazy.test.mjs —— 稳定指标不再卡住设置页（2026-11-30，外部反馈）
 *
 * 报告里那条链：打设置页 → /state 里 24 次全量抽样（18 秒）同步跑完 →
 * Node 主线程被占住 → 桥的 1.5 秒探测超时 → 消息丢。
 * 这一组守两件事：
 *   ① `stabilityLazy()` 不在请求里现算：第一次只给 pending，后台算完再给值；
 *   ② 后台记账（`meta`）不再让缓存失效——那才是「每次打开都是冷启动」的原因。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { stability, stabilityLazy, clearStabilityCache } from '../lib/quality.js'
import { enterLoad, leaveLoad } from '../lib/loadgate.js'

const DAY = 86_400_000
const T0 = Date.parse('2026-11-01T10:00:00.000Z')

function ev(id, type, day, text) {
  return { id, type, ts: new Date(T0 + day * DAY).toISOString(), text }
}

function ledger() {
  const lines = [
    '我不喜欢被催。',
    '我喜欢夜里干活。',
    '我不喜欢人多的场合。',
    '我想把这件事做完。',
    '我不喜欢被当成工具。',
  ]
  return lines.map((text, i) => ev(`ev_${i + 1}`, 'utterance', i + 1, text))
}

test('stabilityLazy 第一次不等：先 pending，后台算完再给值', async () => {
  clearStabilityCache()
  // 大账本（>400 条）才走后台：小账本现算只要几十毫秒，直接给准数。
  const lines = [
    '我不喜欢被催。',
    '我喜欢夜里干活。',
    '我不喜欢人多的场合。',
    '我想把这件事做完。',
    '我不喜欢被当成工具。',
  ]
  const events = []
  for (let i = 0; i < 420; i++) {
    const day = i % 300
    events.push(ev(`ev_${i}`, 'voice', day, `第 ${i} 条旁听：${lines[i % lines.length]}`))
  }
  for (let i = 0; i < 5; i++) events.push(ev(`ev_u${i}`, 'utterance', i + 1, lines[i]))

  const first = stabilityLazy(events, { now: T0 + 10 * DAY })
  assert.equal(first.pending, true, '第一次不该在请求里现算')
  assert.equal(first.sample, 0)

  let got = null
  for (let i = 0; i < 800 && !got; i++) {
    await new Promise((resolve) => setTimeout(resolve, 10))
    const v = stabilityLazy(events, { now: T0 + 10 * DAY })
    if (!v.pending) got = v
  }
  assert.ok(got, '后台应该把抽样算完')
  assert.equal(got.stale, false)
  assert.ok(got.sample > 0, '算完的应该真抽过样')
})

test('只追加 meta 不把稳定重新算一遍（后台记账不该让页面变慢）', () => {
  clearStabilityCache()
  const events = ledger()
  const a = stability(events, { now: T0 + 10 * DAY })
  assert.ok(a.sample > 0)
  // 她每写一条 `seen:` / `wake:` / `use:` 就会多一条 meta——原来缓存键认总条数，
  // 于是打设置页那一刻几乎必然失效。
  events.push({ id: 'ev_seen', type: 'meta', ts: new Date(T0 + 11 * DAY).toISOString(), text: 'seen:1' })
  const b = stabilityLazy(events, { now: T0 + 10 * DAY })
  assert.equal(b.pending, false, 'meta 不该让缓存失效')
  assert.equal(b.stale, false)
  assert.equal(b.sample, a.sample)
  assert.equal(b.score, a.score)
})

test('判断池小到能枚举时，把每种组合都走一遍（issue #184 续）', () => {
  clearStabilityCache()
  const events = ledger()
  const s = stability(events, { now: T0 + 6 * DAY })
  assert.ok(s.visible >= 3, `该有几条读得到，实际 ${s.visible}`)
  const n = s.visible
  const combos = (n * (n - 1) * (n - 2)) / 6
  assert.ok(combos <= 24, `前提：这个池子的组合数不该超过 24，实际 ${combos}`)
  assert.equal(s.sample, combos, '池子够小就不抽样，直接枚举：更准，也少跑几次')
  // 枚举是确定的：换个调用顺序再算一遍，分数必须一模一样
  clearStabilityCache()
  const again = stability(events, { now: T0 + 6 * DAY })
  assert.equal(again.score, s.score)
})

test('组合数超过 trials 时仍然抽样（没有把大池子也枚举了）', () => {
  clearStabilityCache()
  const events = ledger()
  const s = stability(events, { now: T0 + 6 * DAY }, { k: 1, trials: 3 })
  assert.equal(s.sample, 3, 'C(5,1)=5 > 3，应该只跑 trials 次')
})

test('页面这波请求还没走完，抽样也照算（它已经不在主线程上，issue #184 第四条）', async () => {
  clearStabilityCache()
  const events = []
  for (let i = 0; i < 420; i++) {
    events.push(ev(`ev_${i}`, 'voice', i % 300, `第 ${i} 条旁听：我不喜欢被催。`))
  }
  for (let i = 0; i < 5; i++) events.push(ev(`ev_u${i}`, 'utterance', i + 1, '我不喜欢被催。'))

  enterLoad()
  try {
    const first = stabilityLazy(events, { now: T0 + 10 * DAY })
    assert.equal(first.pending, true, '请求本身仍然不能为它等')
    // 原来这里断言「有人在等就别算」：那时候抽样跑在主线程上，一段一两秒，
    // 会把页面这波请求一段段噎住。现在整批在 worker 里，等不等都不影响主线程，
    // 再让后台停着只是白白推迟算出结果。
    let got = null
    for (let i = 0; i < 800 && !got; i++) {
      await new Promise((r) => setTimeout(r, 10))
      const v = stabilityLazy(events, { now: T0 + 10 * DAY })
      if (!v.pending) got = v
    }
    assert.ok(got, '页面还没走完，后台也该算完')
    assert.ok(got.sample > 0)
  } finally {
    leaveLoad()
  }
})
