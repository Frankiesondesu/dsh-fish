// 「查登录态」以前每开一次设置页就打一趟 B 站（约 1 秒）。
// issue #184：一分钟内复用同一个答案；换了 cookie 才算另一条答案。
import test from 'node:test'
import assert from 'node:assert/strict'
import { biliStateFresh, repliesFresh, buildBiliRoutes } from '../lib/observe-bili.js'
import { makeGuarded } from '../lib/observe-http.js'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test('/at：可信请求能返回同一天口径的状态，不抛未定义日期错误', async () => {
  const root = await mkdtemp(join(tmpdir(), 'fish-at-route-'))
  try {
    const ctx = { get: () => ({ requestRejection: () => null }) }
    const route = buildBiliRoutes({ root, ctx }).find(([path]) => path === '/at')[1]
    const res = { code: 0, body: '', writeHead(code) { this.code = code }, end(body) { this.body = body } }
    await makeGuarded(ctx, root)(route)({ method: 'GET', url: '/dsh-fish/at' }, res)
    assert.equal(res.code, 200)
    assert.equal(JSON.parse(res.body).usedToday, 0)
    assert.equal(JSON.parse(res.body).repliedToOthers, 0)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('登录态缓存：一分钟内同一个家同一份 cookie 才复用（issue #184）', () => {
  const entry = { key: 'root|abcdef', at: 1_000, body: { ok: true, state: 'ok' } }
  assert.equal(biliStateFresh(entry, 'root|abcdef', 1_000 + 59_000), true, '一分钟内直给')
  assert.equal(biliStateFresh(entry, 'root|abcdef', 1_000 + 61_000), false, '过了就重新问')
  assert.equal(biliStateFresh(entry, 'root|zzzzzz', 1_000), false, '换了 cookie 不算同一条')
  assert.equal(biliStateFresh({ key: 'root|abcdef', at: 1_000, body: null }, 'root|abcdef', 1_000), false, '没答案不缓存')
  assert.equal(biliStateFresh(null, 'root|abcdef', 1_000), false, '空缓存不算命中')
})

test('评论扫描缓存：一分钟内同一间房复用，换一天重新扫（2026-12-02）', () => {
  const entry = { key: 'root|2026-12-02', at: 1_000, list: [{ rpid: '1' }] }
  assert.equal(repliesFresh(entry, 'root|2026-12-02', 1_000 + 59_000), true, '一分钟内直给')
  assert.equal(repliesFresh(entry, 'root|2026-12-02', 1_000 + 61_000), false, '过了就重新扫')
  assert.equal(repliesFresh(entry, 'root|2026-12-03', 1_000), false, '换一天不算同一条')
  assert.equal(repliesFresh({ key: 'root|2026-12-02', at: 1_000, list: null }, 'root|2026-12-02', 1_000), false, '没扫过不算命中')
  assert.equal(repliesFresh(null, 'root|2026-12-02', 1_000), false, '空缓存不算命中')
})
