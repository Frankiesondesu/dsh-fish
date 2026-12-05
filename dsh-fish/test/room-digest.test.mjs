/**
 * room-digest.test.mjs —— 群房分账与折叠（1.1.4，外部报告 B7）
 *
 * 要守住四件事，缺一条这个功能就不该开：
 *   1. **每间群房一个桶**：三个群同时说话，谁的近况也别挤掉谁。
 *   2. **折叠出来的东西是凭据，不是判断**：落 `voice` + `flags:['digest']`，
 *      永远进不了 beliefs——群聊噪音一旦能改她的人格，这个功能就是负收益。
 *   3. **她自己也要看得出来这是拢过的**：开头就写「不是谁的原话」。
 *   4. **开关关着一条都不折**：`people.others` 那两颗是"要不要碰群里的东西"的总闸。
 *
 * 另外守两条老行为：不传 channel 时仍落共用群桶；`recentExchanges(root, n, 'group')`
 * 不点名房间时给的是「所有群合起来的最近几轮」（观测台就是这么问的）。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { appendEvent, readEvents } from '../lib/store.js'
import { addExchange, recentExchanges, bucketOf, GROUP_PREFIX, TALK_MAX } from '../lib/talkmem.js'
import { isDigestEvent, DIGEST_FLAG } from '../lib/schema.js'
import { deriveSelf } from '../lib/derive.js'
import { peopleOf } from '../lib/people.js'
import { materialsOf } from '../lib/match.js'
import { examine } from '../lib/health.js'

async function withRoot(fn) {
  const root = await mkdtemp(join(tmpdir(), 'fish-room-'))
  try {
    return await fn(root)
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
}

async function seed(root) {
  await appendEvent({ type: 'seed', text: '你不是助手。' }, { day: 1, stage: 1, source: 'system' }, root)
}

async function others(root, { enabled = true, rememberOthers = true } = {}) {
  await writeFile(join(root, 'config.json'), JSON.stringify({ people: { others: { enabled, rememberOthers } } }), 'utf8')
}

const DAY_MS = 86_400_000

test('每间群房一个桶：两个群的话不会串', () => withRoot(async (root) => {
  await seed(root)
  await addExchange(root, { me: '甲群说一句', her: '嗯', scene: 'group', channel: 'qq-group:1' })
  await addExchange(root, { me: '乙群说一句', her: '嗯', scene: 'group', channel: 'qq-group:2' })

  const a = await recentExchanges(root, 4, 'group', 'qq-group:1')
  const b = await recentExchanges(root, 4, 'group', 'qq-group:2')
  assert.deepEqual(a.map((r) => r.me), ['甲群说一句'], '甲群只看到自己那一句')
  assert.deepEqual(b.map((r) => r.me), ['乙群说一句'], '乙群只看到自己那一句')

  // 不点名房间：所有群合起来按时间排，观测台看得到全部。
  const all = await recentExchanges(root, 10, 'group')
  assert.equal(all.length, 2)
  assert.deepEqual(all.map((r) => r.me), ['甲群说一句', '乙群说一句'])
  assert.deepEqual(await recentExchanges(root), [], '群聊一句都不进书房桶')
}))

test('不传 channel 时仍落共用群桶：老桥的行为一个字不变', () => withRoot(async (root) => {
  await seed(root)
  await addExchange(root, { me: '老桥的一句', her: '', scene: 'group' })
  assert.equal(bucketOf('group'), 'group')
  assert.equal(bucketOf('group', 'qq-group:9'), `${GROUP_PREFIX}qq-group:9`)
  assert.deepEqual((await recentExchanges(root, 4, 'group')).map((r) => r.me), ['老桥的一句'])
}))

test('折出来的是一条 voice + digest：不是判断，也不挂到人身上', () => withRoot(async (root) => {
  await seed(root)
  await others(root)
  const now = Date.now()
  // 灌满一间群房（TALK_MAX 之后每多一句就折一次），现在给它灌超。
  for (let i = 0; i < TALK_MAX + 1; i++) {
    await addExchange(root, {
      me: `群里第${i}句`,
      her: i % 2 ? '她答一句' : '',
      scene: 'group',
      channel: 'qq-group:1',
      now: now - (TALK_MAX + 1 - i) * 60_000,
    })
  }

  const { events } = await readEvents(root)
  const digests = events.filter((e) => isDigestEvent(e))
  assert.equal(digests.length, 1, '满了才折，一次只折一条')
  const d = digests[0]
  assert.equal(d.type, 'voice', '折出来的是凭据（voice），不是她认下的判断（utterance）')
  assert.equal(d.scene, 'group')
  assert.ok(String(d.text).startsWith('（qq-group:1 这几天的要点，不是谁的原话'), '开头就说清这是拢的')
  assert.equal(d.source, 'system', '不是她写的')
  assert.equal(events.filter((e) => e.type === 'utterance').length, 0, '一条 utterance 都不许凭空长出来')

  // 不进信念、不进「你读到过」、不进「这个人说过的」、进不了材料池。
  const model = deriveSelf(events, {}, root)
  assert.equal(model.beliefs.length, 0, '折叠不是判断')
  assert.ok(!model.voices.some((v) => String(v.text).startsWith('（qq-group:1')), '不进「你读到过」')
  assert.ok(!model.freshVoice || !String(model.freshVoice.text).startsWith('（qq-group:1'), '也不会被当成「这一条还没认下」摆到眼前')
  const people = peopleOf(events)
  const said = people.flatMap((p) => p.said.map((s) => String(s.text)))
  assert.ok(!said.some((t) => t.startsWith('（qq-group:1')), '不挂到任何人的「这个人说过的」')
  const mats = materialsOf(events, { now })
  assert.ok(!mats.some((m) => String(m.text).startsWith('（qq-group:1')), '不拿去跟她手上的事碰')
  const health = examine(events, { now, growthDays: 30 })
  assert.equal(health.people?.othersWords ?? 0, 0, '折叠不算「别人在群里说的一句」')
}))

test('开关关着一条都不折：两颗都是总闸', () => withRoot(async (root) => {
  await seed(root)
  for (const gate of [{ enabled: false, rememberOthers: true }, { enabled: true, rememberOthers: false }, { enabled: false, rememberOthers: false }]) {
    await others(root, gate)
    for (let i = 0; i < TALK_MAX + 1; i++) {
      await addExchange(root, { me: `第${i}句`, her: '', scene: 'group', channel: 'qq-group:1' })
    }
    const { events } = await readEvents(root)
    assert.equal(events.filter((e) => isDigestEvent(e)).length, 0, `${JSON.stringify(gate)} 时不该折`)
  }
}))

test('一天一间房只折一次：热闹的群不会每说一句就多一条账', () => withRoot(async (root) => {
  await seed(root)
  await others(root)
  const now = Date.now()
  for (let i = 0; i < TALK_MAX * 3; i++) {
    await addExchange(root, {
      me: `第${i}句`, her: '', scene: 'group', channel: 'qq-group:1',
      now: now - (TALK_MAX * 3 - i) * 1000,
    })
  }
  const { events } = await readEvents(root)
  assert.equal(events.filter((e) => isDigestEvent(e)).length, 1, '同一个 24 小时里只留一条要点')

  // 隔一天再灌满，才允许再折一条。
  for (let i = 0; i < TALK_MAX + 1; i++) {
    await addExchange(root, {
      me: `隔天第${i}句`, her: '', scene: 'group', channel: 'qq-group:1',
      now: now + DAY_MS + i * 1000,
    })
  }
  const after = (await readEvents(root)).events.filter((e) => isDigestEvent(e))
  assert.equal(after.length, 2, '隔了一天可以再折')
}))

test('DIGEST_FLAG 已登记进 schema 的 flags 白名单，落盘不会被吞', () => withRoot(async (root) => {
  await seed(root)
  const ev = await appendEvent(
    { type: 'voice', text: '（测一下）要点', scene: 'group', flags: [DIGEST_FLAG] },
    { day: 1, stage: 1, source: 'system' },
    root,
  )
  assert.deepEqual(ev.flags, [DIGEST_FLAG])
  assert.equal(isDigestEvent(ev), true)
}))
