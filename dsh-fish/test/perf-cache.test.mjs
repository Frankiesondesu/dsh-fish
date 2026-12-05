/**
 * perf-cache.test.mjs —— 设置页首屏不再把同一份事件流算好几遍（issue #184）
 *
 * 守住的事：
 *   1. `readEvents` 第二次读同一份没变的文件，不再回盘（拿到的还是同一批事件）
 *   2. 文件被改写（还原备份、导入、别的进程写）、被删掉，缓存都要失效
 *   3. `deriveSelf` 同一份事件 + 同一个周期 + 同一分钟内只算一遍
 *   4. 事件变了、周期变了，缓存都不能命中（否则她会读到别人的记忆）
 *   5. 命中不是把脏数据给别人：拿回来的还是完整的一份派生结果
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promises as fs } from 'node:fs'

import {
  appendEvent,
  paths,
  readEvents,
  resetEventsCache,
} from '../lib/store.js'
import { deriveSelf, resetDeriveCache } from '../lib/derive.js'

const CTX = { day: 1, stage: 1, source: 'system' }

async function withRoot(fn) {
  const root = await mkdtemp(join(tmpdir(), 'fish-perf-cache-'))
  try {
    return await fn(root, paths(root).events)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

test('readEvents：同一份没变的文件，第二次不再回盘', async () => {
  await withRoot(async (root) => {
    await appendEvent({ type: 'seed', text: '起点' }, CTX, root)
    const a = await readEvents(root)
    const b = await readEvents(root)
    assert.equal(a.events.length, 1)
    // 命中缓存时返回的是同一个结果对象——这正是「没有重新解析」的证据
    assert.equal(a, b, '第二次读应当命中缓存（同一个结果对象）')
    assert.equal(b.events[0].text, '起点', '命中也要给出完整内容')
  })
})

test('readEvents：并发冷读和等价 root 共用一次读取与解析', async (t) => {
  await withRoot(async (root, file) => {
    await appendEvent({ type: 'seed', text: '起点' }, CTX, root)
    resetEventsCache()
    const read = fs.readFile.bind(fs)
    let reads = 0
    t.mock.method(fs, 'readFile', (...args) => {
      if (args[0] === file) reads++
      return read(...args)
    })
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => readEvents(i % 2 ? root + '/.' : root)))
    assert.equal(reads, 1)
    for (const result of results) assert.equal(result, results[0])
  })
})

test('readEvents：失败的冷读不污染后续重试', async (t) => {
  await withRoot(async (root, file) => {
    await appendEvent({ type: 'seed', text: '起点' }, CTX, root)
    resetEventsCache()
    const read = fs.readFile.bind(fs)
    let fail = true
    t.mock.method(fs, 'readFile', (...args) => {
      if (args[0] === file && fail) { fail = false; return Promise.reject(new Error('temporary read error')) }
      return read(...args)
    })
    await assert.rejects(readEvents(root), /temporary read error/)
    assert.equal((await readEvents(root)).events[0].text, '起点')
  })
})

test('readEvents：冷读在途时换文件，迟到结果不能覆盖新版本缓存', async (t) => {
  await withRoot(async (root, file) => {
    await appendEvent({ type: 'seed', text: '起点' }, CTX, root)
    resetEventsCache()
    const read = fs.readFile.bind(fs)
    let ready
    let release
    const started = new Promise((resolve) => { ready = resolve })
    const gate = new Promise((resolve) => { release = resolve })
    let first = true
    t.mock.method(fs, 'readFile', async (...args) => {
      const raw = await read(...args)
      if (args[0] === file && first) { first = false; ready(); await gate }
      return raw
    })
    const old = readEvents(root)
    try {
      await started
      await writeFile(file, JSON.stringify({ id: 'new', v: 1, type: 'meta', text: 'new version' }) + '\n')
      const fresh = await readEvents(root)
      release()
      assert.equal((await old).events[0].text, '起点')
      assert.equal(await readEvents(root), fresh)
      assert.equal(fresh.events[0].text, 'new version')
    } finally { release(); await old }
  })
})

test('readEvents：追加之后缓存就要失效，新的一条读得回来', async () => {
  await withRoot(async (root) => {
    await appendEvent({ type: 'seed', text: '起点' }, CTX, root)
    const before = await readEvents(root)
    assert.equal(before.events.length, 1)
    await appendEvent({ type: 'meta', text: '后写的一条' }, CTX, root)
    const after = await readEvents(root)
    assert.notEqual(after, before, '文件变了就不能再用旧结果')
    assert.deepEqual(after.events.map((e) => e.text), ['起点', '后写的一条'])
  })
})

test('readEvents：文件被整体换掉（还原备份 / 导入）缓存要失效', async () => {
  await withRoot(async (root, file) => {
    await appendEvent({ type: 'seed', text: '旧的起点' }, CTX, root)
    await readEvents(root)
    const raw = await readFile(file, 'utf8')
    // 换一行完全不同、但长度也不同的正文，模拟从备份恢复
    await writeFile(file, raw.replace('旧的起点', '换过来的起点'), 'utf8')
    const after = await readEvents(root)
    assert.deepEqual(after.events.map((e) => e.text), ['换过来的起点'])
  })
})

test('readEvents：文件被删掉就回到空，不吐旧结果', async () => {
  await withRoot(async (root, file) => {
    await appendEvent({ type: 'seed', text: '起点' }, CTX, root)
    await readEvents(root)
    await unlink(file)
    const empty = await readEvents(root)
    assert.deepEqual(empty.events, [])
    assert.equal(empty.skipped, 0)
  })
})

test('readEvents：不同 root 不串味', async () => {
  const a = await mkdtemp(join(tmpdir(), 'fish-perf-a-'))
  const b = await mkdtemp(join(tmpdir(), 'fish-perf-b-'))
  try {
    await appendEvent({ type: 'seed', text: 'A 的起点' }, CTX, a)
    await appendEvent({ type: 'seed', text: 'B 的起点' }, CTX, b)
    const ra = await readEvents(a)
    const rb = await readEvents(b)
    assert.equal(ra.events[0].text, 'A 的起点')
    assert.equal(rb.events[0].text, 'B 的起点')
  } finally {
    await rm(a, { recursive: true, force: true })
    await rm(b, { recursive: true, force: true })
  }
})

/** 造一批够派生的事件 */
function seedEvents() {
  const base = Date.parse('2026-11-01T10:00:00+08:00')
  const id = (i) => `01K0000000000000000000${String(i).padStart(4, '0')}`
  return [
    { id: id(1), ts: base, type: 'seed', text: '起点', source: 'import' },
    { id: id(2), ts: base + 60_000, type: 'utterance', text: '今天有点累', source: 'system' },
    { id: id(3), ts: base + 120_000, type: 'meta', text: 'seen:2026-11-01', source: 'system' },
  ]
}

test('deriveSelf：同一份事件、同一个周期、同一分钟只算一遍', () => {
  resetDeriveCache()
  const events = seedEvents()
  const now = Date.parse('2026-11-02T10:00:00+08:00')
  const a = deriveSelf(events, { now, growthDays: 30 })
  const b = deriveSelf(events, { now, growthDays: 30 })
  assert.equal(a, b, '同一分钟内再来一次应当直接给上一次的结果')
  // 命中也要是一份完整的派生结果，不是空壳
  assert.equal(typeof a.day, 'number')
  assert.equal(typeof a.stage, 'number')
  assert.ok(Array.isArray(a.beliefs))
})

test('deriveSelf：事件变了就不能命中（不能让她读到旧记忆）', () => {
  resetDeriveCache()
  const events = seedEvents()
  const now = Date.parse('2026-11-02T10:00:00+08:00')
  const a = deriveSelf(events, { now, growthDays: 30 })
  const more = [
    ...events,
    { id: '01K0000000000000000000009999', ts: now, type: 'refusal', text: '这件事我不做', source: 'tool' },
  ]
  const b = deriveSelf(more, { now, growthDays: 30 })
  assert.notEqual(b, a, '事件多了就不能复用旧结果')
  assert.ok(b.beliefs.length >= a.beliefs.length)
})

test('deriveSelf：同一批事件被原地补了字段，也要重新算', () => {
  resetDeriveCache()
  const events = seedEvents()
  const now = Date.parse('2026-11-02T10:00:00+08:00')
  deriveSelf(events, { now, growthDays: 30 })
  // 测试与外部脚本常常先造数组、再补字段；只认条数的键会漏掉这一种
  events[1].text = '今天其实还好'
  const after = deriveSelf(events, { now, growthDays: 30 })
  const fresh = deriveSelf(
    [{ ...events[0] }, { ...events[1], text: '今天其实还好' }, { ...events[2] }],
    { now, growthDays: 30 },
  )
  assert.deepEqual(after, fresh, '补过字段的数组要和一份干净拷贝算出同一个结果')
})

test('deriveSelf：换了成长周期就重算', () => {
  resetDeriveCache()
  const events = seedEvents()
  const now = Date.parse('2026-11-02T10:00:00+08:00')
  const a = deriveSelf(events, { now, growthDays: 30 })
  const b = deriveSelf(events, { now, growthDays: 7 })
  assert.notEqual(b, a)
  assert.equal(a.growthDays, 30)
  assert.equal(b.growthDays, 7)
})

test('deriveSelf：跨了分钟就要重算（缺勤天数这类按天走的判断不会因此变）', () => {
  resetDeriveCache()
  const events = seedEvents()
  const now = Date.parse('2026-11-02T10:00:00+08:00')
  const a = deriveSelf(events, { now, growthDays: 30 })
  const nextMinute = deriveSelf(events, { now: now + 61_000, growthDays: 30 })
  assert.notEqual(nextMinute, a, '时间往前走就要重新算')
  // 一分钟之内按天算的东西不该变，所以结果内容得是一致的
  assert.equal(nextMinute.day, a.day)
  assert.equal(nextMinute.stage, a.stage)
})

test('resetEventsCache / resetDeriveCache：清完就回盘重算', async () => {
  await withRoot(async (root) => {
    await appendEvent({ type: 'seed', text: '起点' }, CTX, root)
    const a = await readEvents(root)
    resetEventsCache()
    const b = await readEvents(root)
    assert.notEqual(b, a, '清掉缓存之后要真的重新读一遍')
    assert.equal(b.events[0].text, '起点')
  })
  resetDeriveCache()
  const events = seedEvents()
  const now = Date.parse('2026-11-02T10:00:00+08:00')
  const a = deriveSelf(events, { now, growthDays: 30 })
  resetDeriveCache()
  const b = deriveSelf(events, { now, growthDays: 30 })
  assert.notEqual(b, a, '清掉派生记忆之后要真的重新算')
  assert.equal(b.day, a.day)
})
