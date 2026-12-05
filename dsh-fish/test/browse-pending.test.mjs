// 「翻到过、没判过」的队列窗口（2026-12-05，issue #208）。
//
// 用户报的是：手动整理把 11-01/11-02 那些翻到过、二十多天没判过的旧视频
// 重新摆了出来，一摆就是 12 条。根因不是队列算错，是三条路由各用了不同的
// 窗口：自动整理与手动整理传 days: Infinity，便条那条传 7 天。
//
// 这里钉死修好之后的口径：
//   - 自动整理按 `browse.pendingDays`（默认 7 天）走，窗外的旧条目不再摆；
//   - 手动整理仍看全部（它就是要清积压），但每条带 `at`，调用方按最近优先排；
//   - `look:` 和 `browse:` 一样受窗——它们都是「翻到过」，差的是有没有点开标题；
//   - 手动整理清干净之后写一条 `browse-expired:`，那些不再回队列、也不算「还有 N 条」。

import test from 'node:test'
import assert from 'node:assert/strict'
import { pendingGlances, staleGlances, expiredGlances, EXPIRED_PREFIX } from '../lib/whatseen.js'

const NOW = Date.parse('2026-12-05T12:00:00.000Z')
const DAY = 86_400_000
const ts = (daysAgo) => new Date(NOW - daysAgo * DAY).toISOString()
const dk = (daysAgo) => ts(daysAgo).slice(0, 10)
const meta = (text, daysAgo) => ({ type: 'meta', ts: ts(daysAgo), text })
const browse = (bvid, daysAgo, title = '一条视频') =>
  meta(`browse:${dk(daysAgo)} ${JSON.stringify([{ bvid, title }])}`, daysAgo)
const look = (bvid, daysAgo) => meta(`look:${dk(daysAgo)} ${bvid}`, daysAgo)

const OLD = 'BV1aa411c7mD'
const MID = 'BV1bb411c7mD'
const NEW = 'BV1cc411c7mD'

test('自动整理按窗口走：窗外那条不摆，窗内照摆', () => {
  const events = [browse(OLD, 24), browse(NEW, 2)]
  const got = pendingGlances(events, { now: NOW, days: 7 })
  assert.deepEqual(got.map((x) => x.bvid), [NEW])
})

test('每条带 at，手动整理才能按最近优先排', () => {
  const events = [browse(OLD, 24), browse(NEW, 2)]
  const got = pendingGlances(events, { now: NOW, days: Infinity })
  assert.deepEqual(got.map((x) => x.bvid).sort(), [NEW, OLD].sort())
  const a = got.find((x) => x.bvid === NEW)
  const b = got.find((x) => x.bvid === OLD)
  assert.equal(a.at, Date.parse(ts(2)))
  assert.equal(b.at, Date.parse(ts(24)))
  // 最近的排前面：这就是 reviewNow 那句 sort 的效果
  const sorted = got.slice().sort((x, y) => (y.at || 0) - (x.at || 0))
  assert.deepEqual(sorted.map((x) => x.bvid), [NEW, OLD])
})

test('look 和 browse 一样受窗', () => {
  const events = [look(OLD, 24), look(MID, 3)]
  assert.deepEqual(pendingGlances(events, { now: NOW, days: 7 }).map((x) => x.bvid), [MID])
  // 手动整理看全部：两条都在，at 仍是各自第一次出现的时间
  const all = pendingGlances(events, { now: NOW, days: Infinity })
  assert.equal(all.length, 2)
  assert.equal(all.find((x) => x.bvid === OLD).at, Date.parse(ts(24)))
})

test('写过 browse-expired: 的不再回队列（哪怕手动整理看全部）', () => {
  const events = [browse(OLD, 24), look(OLD, 24), meta(`${EXPIRED_PREFIX} ${OLD}`, 0)]
  assert.deepEqual(pendingGlances(events, { now: NOW, days: Infinity }), [])
})

test('browse-expired: 一行可以带多条，空格分隔', () => {
  const events = [browse(OLD, 24), look(MID, 24), meta(`${EXPIRED_PREFIX} ${OLD} ${MID}`, 0)]
  assert.deepEqual(pendingGlances(events, { now: NOW, days: Infinity }), [])
})

test('「还有 N 条更早的」把窗外的 look 也算上', () => {
  const events = [look(OLD, 30), browse(MID, 30)]
  assert.equal(staleGlances(events, { now: NOW, days: 7 }), 2)
  // 清掉一条就少一条
  events.push(meta(`${EXPIRED_PREFIX} ${OLD}`, 0))
  assert.equal(staleGlances(events, { now: NOW, days: 7 }), 1)
})

test('expiredGlances 只给窗外、还没念过、没看过、没判过的', () => {
  const events = [
    browse(OLD, 30), // 窗外，没念过 → 该清
    look(MID, 30), // 窗外，没念过 → 该清
    browse(NEW, 2), // 窗内 → 不清
    meta(`digest:${dk(0)} BV1dd411c7mD`, 0), // 念过的（另一条）
    browse('BV1dd411c7mD', 30), // 窗外但念过 → 不清
  ]
  const gone = expiredGlances(events, { now: NOW, days: 7 }).sort()
  assert.deepEqual(gone, [OLD, MID].sort())
})

test('expiredGlances 不重复给已经清过的那条', () => {
  const events = [browse(OLD, 30), meta(`${EXPIRED_PREFIX} ${OLD}`, 0)]
  assert.deepEqual(expiredGlances(events, { now: NOW, days: 7 }), [])
})
