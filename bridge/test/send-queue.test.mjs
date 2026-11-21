import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createQueue } from '../send-queue.mjs'

// 2026-11-15（用户选 A）：her_say 的推送必须有自己的队列，
// 不能排在一个「等她整轮结束」的入站请求后面。第一组钉的就是这条。
test('两条队列互不阻塞：入站还在等，推送已经发完', async () => {
  const inbound = createQueue()
  const push = createQueue()
  let release
  const gate = new Promise((r) => { release = r })

  const slow = inbound.enqueue(async () => { await gate })
  let sent = false
  await push.enqueueStrict(async () => { sent = true })

  assert.equal(sent, true, '入站队列被 gate 挡着时，推送队列应当已经跑完')
  release()
  await slow
})

test('同一条队列仍然串行：前一条没完，后一条不会开始', async () => {
  const q = createQueue()
  const order = []
  const a = q.enqueue(async () => {
    await new Promise((r) => setTimeout(r, 20))
    order.push('a')
  })
  const b = q.enqueue(async () => { order.push('b') })
  await Promise.all([a, b])
  assert.deepEqual(order, ['a', 'b'])
})

test('enqueue 吞掉错误后队列继续；enqueueStrict 把错误抛给调用方', async () => {
  const seen = []
  const q = createQueue({ onError: (e) => seen.push(e.message) })

  await q.enqueue(async () => { throw new Error('boom') })
  await q.enqueue(async () => { seen.push('after') })
  assert.deepEqual(seen, ['boom', 'after'], '一条任务失败不能让整条队列停摆')

  await assert.rejects(
    () => q.enqueueStrict(async () => { throw new Error('strict-boom') }),
    /strict-boom/,
    '推送必须知道失败，不能假装成功',
  )
  let ok = false
  await q.enqueueStrict(async () => { ok = true })
  assert.equal(ok, true, 'strict 失败后队列还应继续可用')
})

test('bridge：推送走自己的队列，不再与入站共用', async () => {
  const src = await readFile(new URL('../bridge.mjs', import.meta.url), 'utf8')
  const start = src.indexOf('function pushDeliver')
  const end = src.indexOf('const pusher = createPusher')
  assert.ok(start > 0 && end > start, 'pushDeliver 区块要能找到')
  const block = src.slice(start, end)
  assert.match(block, /push\.enqueueStrict\(/, 'pushDeliver 必须走 push 队列')
  assert.doesNotMatch(block, /return enqueueStrict\(/, '不能再走全局 enqueueStrict')
  assert.doesNotMatch(src, /let queue = Promise\.resolve\(\)/, '全局单队列的定义应当已经删掉')
  assert.match(src, /const inbound = createQueue\(/, '入站队列要显式命名')
})
