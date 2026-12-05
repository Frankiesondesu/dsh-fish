/**
 * owner-name.test.mjs —— 称呼的两条修补（2026-11-30，用户 m01825 拍板的 A+B）
 *
 * 外部那台机器：导入人设时把**她的名字**填进了「她管那个人叫什么」那一栏，
 * `import-name:林汐` 当场被当成高置信称呼，身份文档从此每轮都写
 * 「你管他叫「林汐」」，她照着把对方喊成自己。而他能做的只有一句「以后叫我俊儇」，
 * 那句话原来一个字都不算数（认称呼只读她的话）。
 *
 * A：导入带来的名字只是一次猜——只在这局还没有称呼时采用，而且只算低置信。
 * B：他本人在会话里定的称呼（`owner-name:`）压过它；但这条路要等**她**第一次
 *    正式给他起过名才开——起名这件事本身留给她，他只能在之后改口。
 *    2026-12-02 起只认私聊/书房（群聊、外客、群消息转述都不算），旧标记
 *    `name-set:` 显式忽略（那两天里可能把群友的自我介绍写成了他的称呼）。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { appendEvent, readEvents } from '../lib/store.js'
import { deriveSelf, pickNameHit, pickOwnerRename, NAME_SET_PREFIX, LEGACY_NAME_SET_PREFIX, IMPORT_NAME_PREFIX } from '../lib/derive.js'

async function withRoot(fn) {
  const root = await mkdtemp(join(tmpdir(), 'fish-owner-name-'))
  try {
    return await fn(root)
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
}

const meta = (root, text) => appendEvent({ type: 'meta', text }, { day: 1, stage: 1, source: 'system' }, root)
const said = (root, text) => appendEvent({ type: 'utterance', text }, { day: 1, stage: 1, source: 'tool' }, root)
const model = async (root) => deriveSelf((await readEvents(root)).events)

test('他本人的第一人称说法认得出来：叫我 X / 我叫 X', () => {
  const yes = [
    ['以后叫我俊儇。', '俊儇'],
    ['叫我阿辰就行', '阿辰'],
    ['你以后就叫我老张吧', '老张'],
    ['以后叫我「阿辰」', '阿辰'],
    ['我叫俊儇', '俊儇'],
    ['我的名字是俊儇', '俊儇'],
  ]
  for (const [text, want] of yes) {
    assert.equal(pickOwnerRename(text)?.name ?? null, want, text)
  }
  // 否定、转述别人的要求、祈使句、复述别人的话，都不是他在给自己定名
  const no = [
    '以后别叫我老大',
    '他让我叫你阿辰',
    '以后叫我起床',
    '他没说以后叫我什么',
    '把变量改叫 total',
    '我说「以后叫我阿辰」的是别人',
  ]
  for (const text of no) {
    assert.equal(pickOwnerRename(text), null, text)
  }
})

test('A：导入带来的名字只在这局还没有称呼时采用', async () => {
  await withRoot(async (root) => {
    await appendEvent({ type: 'seed', text: '起点' }, { day: 1, stage: 1, source: 'system' }, root)
    await meta(root, `${IMPORT_NAME_PREFIX}林汐`)
    const m = await model(root)
    assert.equal(m.name, '林汐', '还没有称呼：旧档照样读得出导入名')
    assert.equal(m.namedByHer, false, '导入的名字不是她起的名')
  })
})

test('A：导入带来的名字不会盖掉她已经定好的称呼', async () => {
  await withRoot(async (root) => {
    await appendEvent({ type: 'seed', text: '起点' }, { day: 1, stage: 1, source: 'system' }, root)
    await said(root, '以后叫你「阿辰」。')
    await meta(root, `${IMPORT_NAME_PREFIX}林汐`)
    const m = await model(root)
    assert.equal(m.name, '阿辰', '她先定了名，后来那条导入名不该再改它')
    assert.equal(m.namedByHer, true)
  })
})

test('A：导入名是低置信的，她自己叫出一个名字就能改掉', async () => {
  await withRoot(async (root) => {
    await appendEvent({ type: 'seed', text: '起点' }, { day: 1, stage: 1, source: 'system' }, root)
    await meta(root, `${IMPORT_NAME_PREFIX}林汐`)
    await said(root, '以后叫你「阿辰」。')
    const m = await model(root)
    assert.equal(m.name, '阿辰')
    assert.equal(m.namedByHer, true)
  })
})

test('B：他本人定的称呼压过导入名，也压过她后来认的名字', async () => {
  await withRoot(async (root) => {
    await appendEvent({ type: 'seed', text: '起点' }, { day: 1, stage: 1, source: 'system' }, root)
    await meta(root, `${IMPORT_NAME_PREFIX}林汐`)
    await said(root, '以后叫你「阿辰」。')
    await meta(root, `${NAME_SET_PREFIX}俊儇`)
    await said(root, '以后叫你「小月」。')
    const m = await model(root)
    assert.equal(m.name, '俊儇', '他说过一次，以他为准')
    assert.equal(m.namedByHer, true, '她起过名这件事仍然算数（通道已经开过了）')
  })
})

test('B：只有她正式起过名才落 owner-name（这条由 turns 那边判断，这里钉住依据）', async () => {
  await withRoot(async (root) => {
    await appendEvent({ type: 'seed', text: '起点' }, { day: 1, stage: 1, source: 'system' }, root)
    await meta(root, `${IMPORT_NAME_PREFIX}林汐`)
    // 她的低置信猜测不算正式起名
    await said(root, '我叫他起来。')
    assert.equal((await model(root)).namedByHer, false)
    await said(root, '以后叫你「阿辰」。')
    assert.equal((await model(root)).namedByHer, true)
  })
})

test('上一版写下的 name-set: 不再生效（群里别人的话当时被当成了他改口）', async () => {
  await withRoot(async (root) => {
    await appendEvent({ type: 'seed', text: '起点' }, { day: 1, stage: 1, source: 'system' }, root)
    await said(root, '以后叫你「阿辰」。')
    // 2026-12-02 之前，群友一句「喊我汐就好」也可能写成这条；新版本不认它
    await meta(root, 'name-set:汐')
    await meta(root, `${LEGACY_NAME_SET_PREFIX}没看过三国`)
    const m = await model(root)
    assert.equal(m.name, '阿辰', '旧标记不再压过她定好的称呼')
    assert.equal(m.namedByHer, true)
  })
})

test('日常句不会截出假名字（2026-12-02 全面排查）', () => {
  // 这两类句子原来会被当成「他在给自己定名」：一个截出「车」，一个截出「说真的」
  for (const s of ['我叫车了', '我叫了个外卖。', '我是说真的。', '我是认真的', '我是不是该睡了', '我叫你去吃饭。']) {
    assert.equal(pickOwnerRename(s), null, `不该从「${s}」里认出一个称呼`)
  }
  // 单字只认「叫我 X」——「叫我陈」可以，「我是陈」不认（「我叫车了」那种句子太多）
  assert.equal(pickOwnerRename('叫我陈')?.name, '陈')
  assert.equal(pickOwnerRename('我是陈'), null)
})

test('前一个「叫我 X」被否定挡掉时，接着看后一个（2026-12-02 全面排查）', () => {
  assert.equal(pickOwnerRename('以后别叫我老张，叫我阿辰')?.name, '阿辰')
  assert.equal(pickOwnerRename('以后别叫我老张')?.name, undefined)
})


test('虚词不是称呼：因为 / 所以 / 但是 一律不认（2026-12-02 外部报告）', () => {
  // 1.1.6 的一局把「因为」记成了他的称呼，身份文档每天写「你管他叫「因为」」。
  // 逐字判据挡不住这两个字，改成整词否决。她的话和他本人的话两条路都要挡住。
  for (const s of [
    '你管他叫因为。',
    '我管他叫因为',
    '以后叫你因为。',
    '我叫他所以。',
    '叫他但是',
    '我叫他所以然',
    '叫他伯母',
  ]) {
    assert.equal(pickNameHit(s, '他'), null, `不该从「${s}」里认出一个称呼`)
  }
  for (const s of ['叫我因为', '我叫因为', '以后叫我所以']) {
    assert.equal(pickOwnerRename(s), null, `「${s}」也不是改口`)
  }
  // 正常的称呼照旧
  assert.equal(pickNameHit('以后叫你阿辰。', '他')?.name, '阿辰')
  assert.equal(pickNameHit('我叫他老张', '他')?.name, '老张')
  assert.equal(pickOwnerRename('以后叫我俊儇。')?.name, '俊儇')
})

test('名字被写成「因为」的那一局：升级后不再按那个词叫她（2026-12-02）', async () => {
  await withRoot(async (root) => {
    await appendEvent({ type: 'seed', text: '起点' }, { day: 1, stage: 1, source: 'system' }, root)
    await meta(root, 'name-set:因为')
    let m = await model(root)
    assert.equal(m.name ?? null, null, '旧标记本身不生效')
    // 她自己那句话里的真名会被认出来（低置信，但这一局本来就没有别的名字）
    await said(root, '今天下午叫你吸溜，叫了好几回，那才是真的。')
    m = await model(root)
    assert.equal(m.name, '吸溜')
  })
})