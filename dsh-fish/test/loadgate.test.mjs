/**
 * loadgate.test.mjs —— 后台重活给「有人在等」让路（2026-12-02，issue #184 第四条）
 *
 * 外部用户在 1.1.6 上复测：`/state` 仍要 3 秒，四条路由几乎同时收尾，日志里
 * 看得出不是各自算，而是被后台稳定指标每 700ms 一段的抽样噎住。这一组守：
 *   ① 没人在等时不等；
 *   ② 有人在等时后台停在原地，等这一波请求过去；
 *   ③ 万一请求一直不走，到点也放行（后台不能被饿死）。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { enterLoad, leaveLoad, loadBusy, waitQuiet } from '../lib/loadgate.js'

test('没人在等：立刻放行，不拖时间', async () => {
  assert.equal(loadBusy(), false)
  const t0 = Date.now()
  assert.equal(await waitQuiet({ stepMs: 10 }), true)
  assert.ok(Date.now() - t0 < 50, '本来就不忙，不该等')
})

test('有人在等：后台停在原地，请求走了才继续', async () => {
  enterLoad()
  assert.equal(loadBusy(), true)
  let done = false
  const waiting = waitQuiet({ stepMs: 10 }).then((v) => {
    done = true
    return v
  })
  await new Promise((r) => setTimeout(r, 60))
  assert.equal(done, false, '页面还在等，后台不该抢')
  leaveLoad()
  assert.equal(await waiting, true)
  assert.equal(loadBusy(), false)
})

test('请求一直不走也不饿死后台：到点照样放行', async () => {
  enterLoad()
  try {
    assert.equal(await waitQuiet({ stepMs: 5, timeoutMs: 40 }), false)
  } finally {
    leaveLoad()
  }
})
