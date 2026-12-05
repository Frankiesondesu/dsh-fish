/**
 * cases-model.test.mjs —— 第一套「真实事故考卷」的模型输入层
 *
 * 这些用例不跑模型，只冻「模型看到的那一段」：交接页的原话与顺序、身份段的预算、
 * 称呼派生、检索行的来源标签。它们出错时，模型本身没错，喂进去的东西已经错了。
 *
 * 判据同样一条——把当时的修复改回去，这条必须红。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { renderHandoff } from '../lib/handoff.js'
import { assembleWithPlan } from '../lib/persona.js'
import { deriveSelf } from '../lib/derive.js'
import { sourceTagOf, recordTagOf } from '../lib/recall.js'

test('CASE-MODEL-01 交接页摆的是最后两句原话，顺序不能反', () => {
  // 事故：交接页把「她说的」和「{T}说的」拼反，醒来第一句就答错人。
  const text = renderHandoff({
    exchanges: [
      { me: '第一句是更早的，不该被摆上来', her: '更早的回话' },
      { me: '我先问的那句原话', her: '你回的那句原话' },
    ],
    now: 1_800_000_000_000,
    carry: 1,
  })
  assert.match(text, /## 上次停在这/)
  assert.ok(text.includes('我先问的那句原话'), '要带原话，不是摘要')
  assert.ok(text.includes('你回的那句原话'), '要带原话，不是摘要')
  assert.ok(
    text.indexOf('我先问的那句原话') < text.indexOf('你回的那句原话'),
    '先问后答，顺序不能反',
  )
  assert.equal(text.includes('第一句是更早的'), false, '只摆最后两句')
})

test('CASE-MODEL-02 预算再紧，核心段也不能被整段撤掉', () => {
  // 事故：超预算时整段静默跳过，丢的正好是「不能做的」这种核心段，界面上还看不出来。
  const sections = [
    { id: 'must', label: '不能做的', keep: true, text: '不能做的\n- 不许把这里的话说出去' },
    { id: 'optional', label: '可选', keep: false, text: '可选\n- 一段可以整段不要的话' },
  ]
  const out = assembleWithPlan(sections, 1)
  assert.ok(out.text.includes('不许把这里的话说出去'), '核心段必须留下')
  const core = out.plan.find((p) => p.id === 'must')
  assert.equal(core.kept, true)
  assert.equal(core.keep, true)
})

test('CASE-MODEL-03 主人代称设成「她」时，那句称呼要认到主人头上', () => {
  // 事故：代称旋钮只改了界面，派生仍按默认「他」认，设置存了像没生效。
  const events = [
    { type: 'seed', text: '起点', day: 1 },
    { type: 'utterance', text: '以后叫她「阿岸」。', day: 1 },
  ]
  const hers = deriveSelf(events, { now: 1_800_000_000_000, owner: { pronoun: '她' } })
  const his = deriveSelf(events, { now: 1_800_000_000_000, owner: { pronoun: '他' } })
  assert.equal(hers.name, '阿岸')
  assert.equal(his.name ?? '', '', '设成「他」时，这句不是指主人')
})

test('CASE-MODEL-04 来源标签按事件来路给，不按「看起来像什么」猜', () => {
  // 事故：翻回忆时把转述、推测、自记混成一锅，模型据此把别人的话当成亲见。
  // 2026-12-04（用户 m05531）：记法与来路拆成两栏后，sourceTagOf 只回「凭据」；
  // 没有凭据的（日记、老账本、她自己拢的要点）留空，不再用「自记」冒充一个来源。
  assert.equal(sourceTagOf({ type: 'heard', text: '你亲口说的' }), '亲见')
  assert.equal(sourceTagOf({ type: 'voice', text: '群里别人说的' }), '转述')
  assert.equal(sourceTagOf({ type: 'voice', flags: ['digest'], text: '摘要' }), '')
  assert.equal(sourceTagOf({ type: 'utterance', text: '我自己写的' }), '')
  assert.equal(sourceTagOf({ type: 'utterance', basis: [], text: '不知道从哪来的' }), '未验')
  assert.equal(sourceTagOf({ type: 'utterance', basis: ['told'], text: '你告诉我的' }), '亲见')
  assert.equal(sourceTagOf({ type: 'utterance', basis: ['relayed'], text: '别人转述的' }), '转述')
  // 记法说的是「以什么身份进账」，跟凭据是两件事。
  assert.equal(recordTagOf({ type: 'heard', scene: 'group' }), '群里听到')
  assert.equal(recordTagOf({ type: 'diary' }), '她自己记的')
  assert.equal(recordTagOf({ type: 'utterance' }), '她写下的')
})
