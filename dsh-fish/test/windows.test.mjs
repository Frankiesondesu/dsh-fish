// 多段醒来时段（2026-11-30，用户 m01985）
//
// 需求：她可以「中午醒一段、晚上醒一段」。这些测试盯的是多段的边界：
// 哪一段算醒着、跨零点的尾巴归哪一天、定时醒来怎么在段之间分配，
// 以及老配置（只有 window、没有 windows）不能因此坏掉。

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  normalizeConfig, windowsOf, windowsProblem, inWindow, wakeDayKey,
  pickWakePlan, pickWakeTime, wakeDayEnd, minutesToWindowEnd, updateConfig, loadConfig,
} from '../lib/settings.js'
import { nextWakeAt } from '../lib/scheduler.js'

const at = (h, m = 0) => new Date(2026, 10, 30, h, m, 0, 0)

test('windowsOf：没有 windows 用 window，有合法的就用它', () => {
  assert.deepEqual(windowsOf({ window: ['20:00', '23:00'] }), [['20:00', '23:00']])
  assert.deepEqual(
    windowsOf({ window: ['20:00', '23:00'], windows: [['12:00', '14:00'], ['19:00', '23:00']] }),
    [['12:00', '14:00'], ['19:00', '23:00']],
  )
  // 坏 windows 不能把整个作息弄没：退回 window
  assert.deepEqual(
    windowsOf({ window: ['20:00', '23:00'], windows: [['12:00', '12:00']] }),
    [['20:00', '23:00']],
  )
})

test('windowsProblem：空、超过 4 段、段内起止相同都要说清', () => {
  assert.equal(windowsProblem([['12:00', '14:00'], ['19:00', '23:00']]), '')
  assert.match(windowsProblem([]), /至少要有一段/)
  assert.match(windowsProblem([['12:00']]), /两个时间/)
  assert.match(windowsProblem([['12:00', '12:00']]), /同一时刻/)
  assert.match(windowsProblem([
    ['01:00', '02:00'], ['03:00', '04:00'], ['05:00', '06:00'], ['07:00', '08:00'], ['09:00', '10:00'],
  ]), /最多 4 段/)
})

test('inWindow：任意一段命中就算醒着，空档不算', () => {
  const cfg = { windows: [['12:00', '14:00'], ['19:00', '23:00']] }
  assert.equal(inWindow(cfg, at(13, 0)), true)
  assert.equal(inWindow(cfg, at(20, 0)), true)
  assert.equal(inWindow(cfg, at(16, 0)), false, '两段之间不算醒着')
  assert.equal(inWindow(cfg, at(14, 30)), false)
})

test('inWindow：多段里的跨零点段，凌晨的尾巴照样算', () => {
  const cfg = { windows: [['12:00', '14:00'], ['20:00', '02:00']] }
  assert.equal(inWindow(cfg, at(13, 0)), true)
  assert.equal(inWindow(cfg, at(1, 30)), true)
  assert.equal(inWindow(cfg, at(3, 0)), false)
})

test('wakeDayKey：跨零点那一段的凌晨归前一天，白天段归当天', () => {
  const cfg = { windows: [['12:00', '14:00'], ['20:00', '02:00']] }
  assert.equal(wakeDayKey(cfg, at(13, 0)), '2026-11-30')
  assert.equal(wakeDayKey(cfg, new Date(2026, 11, 1, 1, 30)), '2026-11-30', '凌晨属于前一晚')
  assert.equal(wakeDayKey(cfg, new Date(2026, 11, 1, 12, 30)), '2026-12-01')
})

test('pickWakePlan：按段长加权，跨零点尾巴落在次日', () => {
  const cfg = { windows: [['12:00', '14:00'], ['19:00', '23:00']] }
  const first = pickWakePlan(cfg, 0)
  assert.equal(first.minutes, 12 * 60)
  assert.equal(first.dayOffset, 0)
  const last = pickWakePlan(cfg, 0.999999)
  assert.ok(last.minutes > 19 * 60 && last.minutes <= 23 * 60, `落在最后一段里：${last.minutes}`)
  assert.equal(last.dayOffset, 0)

  const night = pickWakePlan({ windows: [['20:00', '02:00']] }, 0.9)
  assert.ok(night.minutes <= 2 * 60, `尾段：${night.minutes}`)
  assert.equal(night.dayOffset, 1, '凌晨那一段是次日')

  // 老接口还在，并且和 plan 的分钟数一致
  assert.equal(pickWakeTime(cfg, 0), first.minutes)
})

test('wakeDayEnd：取最后一段的结束，不是第一段的', () => {
  const cfg = { windows: [['12:00', '14:00'], ['19:00', '23:00']] }
  assert.equal(wakeDayEnd(cfg, '2026-11-30'), new Date(2026, 10, 30, 23, 0, 0, 0).getTime())

  const night = { windows: [['12:00', '14:00'], ['20:00', '02:00']] }
  assert.equal(wakeDayEnd(night, '2026-11-30'), new Date(2026, 11, 1, 2, 0, 0, 0).getTime())
})

test('minutesToWindowEnd：只算当前这一段，段外给 1440', () => {
  const cfg = { windows: [['12:00', '14:00'], ['19:00', '23:00']] }
  assert.equal(minutesToWindowEnd(cfg, at(13, 0)), 60)
  assert.equal(minutesToWindowEnd(cfg, at(21, 0)), 120)
  assert.equal(minutesToWindowEnd(cfg, at(16, 0)), 1440)
})

test('normalizeConfig：windows 合法时 window 跟着第一段，坏值退回 window', () => {
  const ok = normalizeConfig({ window: ['20:00', '23:00'], windows: [['12:00', '14:00'], ['19:00', '23:00']] })
  assert.deepEqual(ok.window, ['12:00', '14:00'])
  assert.deepEqual(ok.windows, [['12:00', '14:00'], ['19:00', '23:00']])

  const bad = normalizeConfig({ window: ['20:00', '23:00'], windows: [['12:00', '12:00']] })
  assert.deepEqual(bad.windows, [['20:00', '23:00']])
  assert.deepEqual(bad.window, ['20:00', '23:00'])
})

test('updateConfig：只发 windows 也存得住，window 自动同步成第一段', async () => {
  const root = await mkdtemp(join(tmpdir(), 'fish-windows-'))
  try {
    await updateConfig({ windows: [['12:00', '14:00'], ['19:00', '23:00']] }, root)
    const { config } = await loadConfig(root)
    assert.deepEqual(config.windows, [['12:00', '14:00'], ['19:00', '23:00']])
    assert.deepEqual(config.window, ['12:00', '14:00'])

    // 老客户端只发 window：不能把 windows 留在原地、把第一段改丢
    await updateConfig({ window: ['21:00', '23:30'], windows: [['21:00', '23:30']] }, root)
    const again = (await loadConfig(root)).config
    assert.deepEqual(again.window, ['21:00', '23:30'])
    assert.deepEqual(again.windows, [['21:00', '23:30']])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('nextWakeAt：醒来次数摊到最后一段结束之前', () => {
  const cfg = { windows: [['12:00', '14:00'], ['19:00', '23:00']], wakesPerDay: 4, daily: { events: 4 } }
  const last = new Date(2026, 10, 30, 13, 0, 0, 0)
  const events = [{
    type: 'meta',
    text: 'wake:2026-11-30 13:00 模板',
    ts: last.toISOString(),
  }]
  const next = nextWakeAt(events, cfg, '2026-11-30')
  assert.ok(next > last.getTime(), '要比上一次晚')
  assert.ok(next < wakeDayEnd(cfg, '2026-11-30'), '不能越过最后一段的结束')
})
