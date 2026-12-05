// @ts-check
/**
 * 压缩记账（1.1.4，外部报告 B1 轻量版）
 *
 * 要守的三件事：
 *   1. 宿主压过一次，事件流里出现一条 `compaction:` 开头的 meta；
 *   2. 同一次压缩重投不写第二条（按 `compactionId` 幂等）；
 *   3. 不是她的会话（别的 agent 在跑）一条都不写。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { COMPACTION_MARK, compactionLine, registerCompactionLog } from '../lib/compactionlog.js'
import { readEvents } from '../lib/store.js'

async function withRoot(fn) {
  const root = await mkdtemp(join(tmpdir(), 'fish-compaction-'))
  try {
    return await fn(root)
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
}

/** 假宿主：只收一个 session/event 监听。 */
function fakeCtx() {
  let listener = null
  return {
    on(_type, fn) {
      listener = fn
      return () => { listener = null }
    },
    fire: (session, event) => listener?.(session, event),
  }
}

function homeWith(root, sessionId) {
  writeFileSync(join(root, 'home.json'), JSON.stringify({ sessionId, wsId: 'fish' }), 'utf8')
}

const summary = {
  type: 'compaction/summary',
  data: {
    compactionId: 'c-1',
    summary: '……',
    shadowedSeqs: [1, 2, 3, 4],
    shadowedTokenCount: 4321,
    provider: 'deepseek-account',
    model: 'deepseek-flash',
  },
}

test('压缩一次，事件流里留一条 compaction: 的账（1.1.4，外部报告 B1）', async () => {
  await withRoot(async (root) => {
    homeWith(root, 's-home')
    const ctx = fakeCtx()
    const log = registerCompactionLog(ctx, root)
    try {
      ctx.fire({ header: { id: 's-home' } }, summary)
      ctx.fire({ header: { id: 's-home' } }, { type: 'compaction/end', data: { compactionId: 'c-1' } })
      // 写盘是异步的：等一拍再读，直到看得见（最多 1 秒）。
      let rows = []
      for (let i = 0; i < 100; i++) {
        rows = (await readEvents(root)).events.filter((ev) => ev.type === 'meta' && String(ev.text).startsWith(COMPACTION_MARK))
        if (rows.length) break
        await new Promise((resolve) => setTimeout(resolve, 10))
      }
      assert.equal(rows.length, 1, '压过一次就该有一条账')
      assert.match(String(rows[0].text), /收起 4 条历史/)
      assert.match(String(rows[0].text), /估算释放 4321 token/)
      assert.match(String(rows[0].text), /deepseek-account\/deepseek-flash/)
      assert.equal(rows[0].source, 'system', '系统账，不是她写的')
      assert.equal(rows[0].sessionId, 's-home')
    } finally {
      log.dispose()
    }
  })
})

test('同一次压缩重投两遍，只落一条（按 compactionId 幂等）', async () => {
  await withRoot(async (root) => {
    homeWith(root, 's-home')
    const ctx = fakeCtx()
    const log = registerCompactionLog(ctx, root)
    try {
      const session = { header: { id: 's-home' } }
      ctx.fire(session, summary)
      ctx.fire(session, { type: 'compaction/end', data: { compactionId: 'c-1' } })
      ctx.fire(session, summary)
      ctx.fire(session, { type: 'compaction/end', data: { compactionId: 'c-1' } })
      await new Promise((resolve) => setTimeout(resolve, 120))
      const rows = (await readEvents(root)).events.filter((ev) => ev.type === 'meta' && String(ev.text).startsWith(COMPACTION_MARK))
      assert.equal(rows.length, 1, '同一场压缩只记一次')
    } finally {
      log.dispose()
    }
  })
})

test('压缩失败（end 带 error）不记账', async () => {
  await withRoot(async (root) => {
    homeWith(root, 's-home')
    const ctx = fakeCtx()
    const log = registerCompactionLog(ctx, root)
    try {
      const session = { header: { id: 's-home' } }
      ctx.fire(session, summary)
      ctx.fire(session, {
        type: 'compaction/end',
        data: { compactionId: 'c-1', error: { message: 'Compaction did not finish cleanly' } },
      })
      await new Promise((resolve) => setTimeout(resolve, 120))
      const rows = (await readEvents(root)).events.filter((ev) => ev.type === 'meta')
      assert.equal(rows.length, 0, '没落成的那一次不该留账')
    } finally {
      log.dispose()
    }
  })
})

test('不是她的会话，压多少次都不进她的事件流', async () => {
  await withRoot(async (root) => {
    homeWith(root, 's-home')
    const ctx = fakeCtx()
    const log = registerCompactionLog(ctx, root)
    try {
      const stranger = { header: { id: 's-someone-else' } }
      ctx.fire(stranger, summary)
      ctx.fire(stranger, { type: 'compaction/end', data: { compactionId: 'c-1' } })
      await new Promise((resolve) => setTimeout(resolve, 120))
      assert.equal((await readEvents(root)).events.length, 0)
    } finally {
      log.dispose()
    }
  })
})

test('没有 summary 也压过（只裁剪过），照样留一条账，并说清没数字', async () => {
  await withRoot(async (root) => {
    homeWith(root, 's-home')
    const ctx = fakeCtx()
    const log = registerCompactionLog(ctx, root)
    try {
      const session = { header: { id: 's-home' } }
      ctx.fire(session, { type: 'compaction/end', data: { compactionId: 'c-9' } })
      let rows = []
      for (let i = 0; i < 100; i++) {
        rows = (await readEvents(root)).events.filter((ev) => ev.type === 'meta')
        if (rows.length) break
        await new Promise((resolve) => setTimeout(resolve, 10))
      }
      assert.equal(rows.length, 1)
      assert.match(String(rows[0].text), /没留摘要记录/)
    } finally {
      log.dispose()
    }
  })
})

test('compactionLine 把能给的数字都写出来，缺的不硬编', () => {
  assert.equal(
    compactionLine('compaction:c-1 ', { count: 7, tokens: 900, provider: 'p', model: 'm' }),
    'compaction:c-1 宿主压缩了一次：收起 7 条历史、估算释放 900 token（p/m）',
  )
  assert.match(compactionLine('compaction:c-2 ', { count: 2 }), /收起 2 条历史$/)
  assert.match(compactionLine('compaction:c-3 ', {}), /这一次没留摘要记录/)
})
