import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { forgetUnclaimed, listUnclaimed, noteUnclaimed, unclaimedFile } from '../lib/unclaimed.js'

test('没被认领的会话：记一条、去重、能摘掉（1.1.4）', async () => {
  const root = await mkdtemp(join(tmpdir(), 'fish-unclaimed-'))
  try {
    assert.deepEqual(listUnclaimed(root), [])
    assert.equal(noteUnclaimed(root, { sessionId: 'session-abc', cwd: 'D:\\bridge', kind: 'user' }), true)
    let list = listUnclaimed(root)
    assert.equal(list.length, 1)
    assert.equal(list[0].sessionId, 'abc', '记的是去掉 session- 前缀的短 id')
    assert.equal(list[0].cwd, 'D:\\bridge')
    assert.equal(unclaimedFile(root).endsWith('unclaimed.json'), true)
    // 十分钟内同一条会话不重复写
    assert.equal(noteUnclaimed(root, { sessionId: 'abc', cwd: 'D:\\bridge', kind: 'user' }), false)
    // 目录变了就更新
    assert.equal(noteUnclaimed(root, { sessionId: 'abc', cwd: 'D:\\bridge2', kind: 'user' }), true)
    assert.equal(listUnclaimed(root)[0].cwd, 'D:\\bridge2')
    assert.equal(forgetUnclaimed(root, 'session-abc'), true)
    assert.deepEqual(listUnclaimed(root), [])
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 })
  }
})

test('没被认领的会话：太旧的自己消失（1.1.4）', async () => {
  const root = await mkdtemp(join(tmpdir(), 'fish-unclaimed-old-'))
  try {
    const old = Date.now() - 20 * 24 * 60 * 60 * 1000
    noteUnclaimed(root, { sessionId: 'old-1', cwd: 'D:\\bridge', kind: 'user', at: old })
    assert.deepEqual(listUnclaimed(root), [])
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 })
  }
})
