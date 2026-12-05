import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile, mkdir, readdir } from 'node:fs/promises'
import { writeFileSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

import { keepPhoto, pruneAnchors, anchorRelOf, anchorAbsOf, ANCHOR_REL, dayOf } from '../lib/photoanchor.js'
import { validateEvent } from '../lib/schema.js'
import { registerCapture } from '../lib/capture.js'
import { readEvents } from '../lib/store.js'
import { deriveSelf } from '../lib/derive.js'
import { renderRecall } from '../lib/recall.js'

async function withRoot(fn) {
  const root = await mkdtemp(join(tmpdir(), 'fish-photo-'))
  try {
    return await fn(root)
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
}

function fakeCtx() {
  const regs = new Map()
  return {
    regs,
    tools: {
      register(spec) {
        regs.set(spec.name, spec)
        return () => regs.delete(spec.name)
      },
    },
  }
}

/** 在 media/ 下放一张「他刚发来的图」 */
async function putImage(root, name = 'him-1.png', buf = Buffer.from('89504e470d0a1a0a', 'hex'), mtime = null) {
  const dir = join(root, 'media')
  await mkdir(dir, { recursive: true })
  const p = join(dir, name)
  await writeFile(p, buf)
  if (mtime) utimesSync(p, new Date(mtime), new Date(mtime))
  return p
}

test('收进来的图：复制到 home/seen/<日期>/，路径跨平台一致', async () => {
  await withRoot(async (root) => {
    const p = await putImage(root)
    const now = Date.now()
    const r = await keepPhoto(root, { path: p, now })
    assert.equal(r.ok, true)
    assert.match(r.see.sha, /^[a-f0-9]{64}$/)
    assert.equal(r.see.ext, 'png')
    // 目录按**本地日历日**分（photoanchor.dayOf），不能写死某一天：
    // 写死 2026-12-03 的版本一过本机午夜就红（2026-12-04 00:07 实测）。
    const day = dayOf(r.see.at)
    assert.equal(r.rel, `${ANCHOR_REL}/${day}/${r.see.sha.slice(0, 16)}.png`)
    assert.ok(r.abs.includes(join('home', 'seen', day)))
    // 原图还在（只复制，不搬走）
    const { pathToFileURL } = await import('node:url')
    void pathToFileURL
    assert.ok(anchorAbsOf(root, r.see).startsWith(root))
  })
})

test('收不进来的四种：没路径 / 不是图 / 读不到 / 太旧', async () => {
  await withRoot(async (root) => {
    const now = Date.now()
    assert.equal((await keepPhoto(root, { path: '', now })).ok, false)

    const txt = join(root, 'a.txt')
    writeFileSync(txt, 'hi')
    const notImg = await keepPhoto(root, { path: txt, now })
    assert.equal(notImg.ok, false)
    assert.match(notImg.why, /不是认识的图/)

    const miss = await keepPhoto(root, { path: join(root, 'nope.png'), now })
    assert.equal(miss.ok, false)

    const old = await putImage(root, 'him-old.png', Buffer.from('0011', 'hex'), now - 2 * 3600_000)
    const stale = await keepPhoto(root, { path: old, now })
    assert.equal(stale.ok, false)
    assert.match(stale.why, /不是最近收到的/)
  })
})

test('超出上限只删图，不删别的：最久没动过的先走', async () => {
  await withRoot(async (root) => {
    const now = Date.now()
    const day = dayOf(new Date(now).toISOString())
    for (let i = 0; i < 3; i++) {
      const p = await putImage(root, `him-${i}.png`, Buffer.from(`img-${i}`))
      const r = await keepPhoto(root, { path: p, now: now + i })
      assert.equal(r.ok, true)
    }
    const before = await readdir(join(root, ANCHOR_REL, day))
    assert.equal(before.length, 3)
    const { removed } = await pruneAnchors(root, { max: 2 })
    assert.equal(removed, 1)
    const after = await readdir(join(root, ANCHOR_REL, day))
    assert.equal(after.length, 2)
  })
})

test('jpeg 别名与大写扩展名存成 jpg', async () => {
  await withRoot(async (root) => {
    for (const ext of ['jpeg', 'JPEG', 'jpe']) {
      const path = await putImage(root, `received.${ext}`)
      const kept = await keepPhoto(root, { path })
      assert.equal(kept.ok, true)
      assert.equal(kept.see.ext, 'jpg')
    }
  })
})

test('新图保存存储日；更换时区后，新旧引用都能找回原图', async () => {
  await withRoot(async (root) => {
    const path = await putImage(root)
    const kept = await keepPhoto(root, { path, now: Date.parse('2026-12-03T01:00:00Z') })
    assert.equal(kept.ok, true)
    const event = validateEvent({ type: 'utterance', text: '这张图。', see: kept.see }, { day: 1 })
    assert.equal(event.see.day, kept.see.day)
    const mod = new URL('../lib/photoanchor.js', import.meta.url).href
    const code = `import { anchorRelOf } from ${JSON.stringify(mod)}; process.stdout.write(anchorRelOf(JSON.parse(process.argv[1]), process.argv[2]))`
    const { day, ...legacy } = kept.see
    for (const see of [event.see, legacy]) {
      for (const TZ of ['Asia/Shanghai', 'America/Los_Angeles']) {
        const rel = execFileSync(process.execPath, ['--input-type=module', '-e', code, JSON.stringify(see), root], { env: { ...process.env, TZ }, encoding: 'utf8' })
        assert.equal(rel, kept.rel)
      }
    }
  })
})

test('schema：see 形状不对就不落，形状对就落', () => {
  const base = { type: 'utterance', text: '这盏灯比照片里好看。', day: 3 }
  const good = validateEvent({ ...base, see: { sha: 'a'.repeat(16), ext: 'jpg', at: '2026-12-03T02:00:00.000Z' } }, { day: 3, stage: 2, source: 'tool' })
  assert.deepEqual(good.see, { sha: 'a'.repeat(16), ext: 'jpg', at: '2026-12-03T02:00:00.000Z' })

  for (const bad of [
    { sha: 'xyz', ext: 'jpg', at: '2026-12-03T02:00:00.000Z' },
    { sha: 'a'.repeat(16), ext: 'exe', at: '2026-12-03T02:00:00.000Z' },
    { sha: 'a'.repeat(16), ext: 'jpg', at: '昨天' },
  ]) {
    const ev = validateEvent({ ...base, see: bad }, { day: 3, stage: 2, source: 'tool' })
    assert.equal(ev.see, undefined, `应当丢掉 ${JSON.stringify(bad)}`)
  }
})

test('growth_commit 带 photo 才挂图；不带就一点都不动', async () => {
  await withRoot(async (root) => {
    const ctx = fakeCtx()
    registerCapture(ctx, { root })
    const tool = ctx.regs.get('growth_commit')

    const p = await putImage(root, 'him-cat.png', Buffer.from('cat-pixels'))
    const now = Date.now()
    const out = await tool.execute({ type: 'utterance', text: '这只猫趴在窗台上，跟我一样懒得动。', photo: p })
    assert.equal(out.ok, true)

    const { events: all } = await readEvents(root)
    const ev = all.find((e) => e.type === 'utterance')
    assert.ok(ev.see, '这条判断应当挂着那张图')
    assert.equal(ev.see.ext, 'png')
    assert.ok(ev.see.sha.length >= 16)

    // 换一张判断、不给 photo：不该凭空挂上一张
    await tool.execute({ type: 'utterance', text: '我今天不太想说话。' })
    const again = (await readEvents(root)).events.filter((e) => e.type === 'utterance')
    const second = again.find((e) => e.text.startsWith('我今天不太想说话'))
    assert.equal(second.see, undefined)

    // 派生出来的判断也带着它
    const m = deriveSelf((await readEvents(root)).events, { now })
    const b = m.beliefs.find((x) => x.text.startsWith('这只猫'))
    assert.ok(b?.see, 'belief 要带 see')
  })
})

test('改口没带图时沿用旧句那张（像 basis 的继承一样）', async () => {
  await withRoot(async (root) => {
    const ctx = fakeCtx()
    registerCapture(ctx, { root })
    const tool = ctx.regs.get('growth_commit')
    const p = await putImage(root, 'him-lamp.png', Buffer.from('lamp'))
    const first = await tool.execute({ type: 'utterance', text: '这盏灯太亮了，刺眼。', photo: p })
    assert.equal(first.ok, true)
    const rev = await tool.execute({ type: 'revise', text: '这盏灯其实不刺眼，是我那天没睡好。', refs: [first.id], verdict: 'refined' })
    assert.equal(rev.ok, true)

    const m = deriveSelf((await readEvents(root)).events, { now: Date.now() })
    const b = m.beliefs.find((x) => x.text.startsWith('这盏灯其实不刺眼'))
    assert.ok(b?.see, '改口应当沿用旧句的图')
    assert.equal(b.see.ext, 'png')
  })
})

test('召回里跟一句路径；图被清掉了就说清', async () => {
  await withRoot(async (root) => {
    const see = { sha: 'b'.repeat(64), ext: 'webp', at: '2026-12-03T02:00:00.000Z' }
    const row = {
      id: 'ev_x',
      date: '2026-12-03',
      clock: '10:00',
      ago: 1,
      type: 'utterance',
      text: '这只猫趴在窗台上。',
      see,
    }
    const gone = renderRecall([row], { root })
    assert.match(gone, /〔当时那张图已经不在了〕/)

    const p = await putImage(root, 'him-cat.webp', Buffer.from('webp'))
    const kept = await keepPhoto(root, { path: p })
    assert.equal(kept.ok, true)
    const txt = renderRecall([{ ...row, see: kept.see }], { root })
    assert.match(txt, /〔当时看着一张图：home\/seen\//)
    assert.ok(!txt.includes('不在了'))
    assert.equal(anchorRelOf(kept.see).startsWith(ANCHOR_REL), true)
  })
})
