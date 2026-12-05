/**
 * basis.test.mjs —— 判断的「凭据」是从哪来的（1.1.4，issue #183 评论 / 用户 m02973）
 *
 * 覆盖：
 *   1. `normalizeBasis()` 只认四个词、去重保序、最多四个
 *   2. 说人话：`basisText()` / 冲突提示 `basisConflictNote()`
 *   3. schema：认不出的词被拒；`basis: []` 是「明确不知道来源」，与「没写」不同
 *   4. derive：老判断留空；改口不写就沿用旧句；写空数组就清掉；写了就覆盖
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { BASIS_VALUES, normalizeBasis, basisText, basisConflictNote } from '../lib/basis.js'
import { validateEvent } from '../lib/schema.js'
import { deriveSelf, DAY_MS } from '../lib/derive.js'
import { buildStances, stanceDetail, renderDetail } from '../lib/stance.js'

const T0 = Date.parse('2026-10-01T00:00:00Z')

function ev(id, type, day, text, extra = {}) {
  return {
    id, ts: new Date(T0 + (day - 1) * DAY_MS).toISOString(), day, stage: 1,
    type, source: 'tool', text, refs: [], verdict: null, confidence: 0.6, flags: [], ...extra,
  }
}

test('凭据只有四种，去重保序，每次都能写全', () => {
  assert.deepEqual(BASIS_VALUES, ['told', 'relayed', 'work', 'crowd'])
  assert.deepEqual(normalizeBasis('TOLD'), ['told'])
  assert.deepEqual(normalizeBasis(['work', 'told', 'work']), ['work', 'told'])
  assert.deepEqual(normalizeBasis(['told', 'relayed', 'work', 'crowd']), ['told', 'relayed', 'work', 'crowd'])
  // 认不出的词不当来源：悄悄丢掉，不编一个「大概吧」。
  assert.deepEqual(normalizeBasis(['told', '听说的']), ['told'])
  assert.deepEqual(normalizeBasis([]), [])
  assert.deepEqual(normalizeBasis(undefined), [])
})

test('凭据说人话：一条判断的来源，与「两边来源不同」的提示', () => {
  assert.equal(basisText([]), '')
  assert.equal(basisText(['told']), '你亲耳听的')
  assert.equal(basisText(['told', 'work']), '你亲耳听的、从书或作品里读到的')
  // 两边一样就不用多说一句；不一样才说清哪边是哪边，缺的一方写「没说来源」。
  assert.equal(basisConflictNote(['told'], ['told']), '')
  assert.match(basisConflictNote(['told'], ['work']), /一条：你亲耳听的；一条：从书或作品里读到的/)
  assert.match(basisConflictNote(undefined, ['crowd']), /一条：没说来源；一条：别人写的字/)
})

test('schema：认不出的来源被拒，空数组原样留着', () => {
  let bad = null
  try {
    validateEvent(
      { type: 'utterance', text: '他说过那句话是真的。', basis: ['told', '凭感觉'] },
      { day: 3, stage: 1, source: 'tool' },
    )
  } catch (e) {
    bad = e
  }
  assert.equal(bad?.code, 'BAD_BASIS')

  const none = validateEvent(
    { type: 'utterance', text: '这句话我不知道是从哪听来的。', basis: [] },
    { day: 3, stage: 1, source: 'tool' },
  )
  assert.deepEqual(none.basis, [], '空数组要落盘：它是「明确不知道来源」')

  const some = validateEvent(
    { type: 'utterance', text: '他说过那句话是真的。', basis: ['told', 'relayed'] },
    { day: 3, stage: 1, source: 'tool' },
  )
  assert.deepEqual(some.basis, ['told', 'relayed'])

  // 没提这个字段：不能凭空塞一个空数组进去，读的时候要能分出「没写」。
  const missing = validateEvent(
    { type: 'utterance', text: '这句话我没说来源。' },
    { day: 3, stage: 1, source: 'tool' },
  )
  assert.equal('basis' in missing, false)
})

test('derive：老判断留空，改口不写就沿用，写空数组就清掉，写了就覆盖', () => {
  const now = T0 + 10 * DAY_MS
  const say = (basis) => ev('ev_a', 'utterance', 2, '我觉得他其实挺在意那件事的。', basis === undefined ? {} : { basis })
  const revise = (extra) => ev('ev_c', 'revise', 3, '我觉得他其实挺在意那件事的，只是不说。', {
    refs: ['ev_a'], verdict: 'refined', ...extra,
  })
  const one = (evs) => deriveSelf(evs, { now }).beliefs.filter((b) => b.status === 'active')

  const inherited = one([say(['told']), revise({})])
  assert.equal(inherited.length, 1)
  assert.deepEqual(inherited[0].basis, ['told'], '改口不写就沿用旧句的来源')

  const cleared = one([say(['told']), revise({ basis: [] })])
  assert.deepEqual(cleared[0].basis, [], '写空数组是「明确不知道」，不继承')

  const replaced = one([say(['told']), revise({ basis: ['work'] })])
  assert.deepEqual(replaced[0].basis, ['work'], '写了就覆盖，不与旧句求并集')

  const plain = one([say(undefined)])
  assert.equal(plain[0].basis, undefined, '没写来源的老判断是 undefined，不是空数组')
})

test('「他最近说过的一句」只认主人，别人说的与老账本分得开', () => {
  const now = T0 + 5 * DAY_MS
  const evs = [
    ev('ev_h1', 'heard', 3, '今天路过那家店，想起你说的那件事。', { source: 'system', who: { id: 'p_friend', name: '小周' } }),
    ev('ev_h2', 'heard', 3, '我把窗关上了，风有点大。', { source: 'system', who: { id: 'owner', name: '' } }),
    ev('ev_h3', 'heard', 4, '老账本里没有 who 的那一句。', { source: 'system' }),
  ]
  const model = deriveSelf(evs, { now })
  // 最近的两句：day 4 的老账本那句 → day 3 的主人那句；小周那句不算。
  assert.deepEqual(model.recentHeard.map((h) => h.text), [
    '老账本里没有 who 的那一句。',
    '我把窗关上了，风有点大。',
  ])
  assert.equal(model.recentHeard.some((h) => h.text.includes('小周')), false, '别人说的话不算「他最近说过」')
  assert.equal(model.recentHeard.some((h) => h.text.includes('我把窗')), true, '主人的还在')
  assert.equal(model.recentHeard.some((h) => h.text.includes('老账本')), true, '老账本没有 who 的仍按主人算')
})

// 2026-11-29（用户 m03353）：来源不是分量的尺子。
// 「从书里读来的」不比「亲耳听的」轻：只要是她自己写出来的判断，照旧按
// 「被重复提起 / 被改口检验」算，够格就升成立场，不另设计分。
test('来源不参与计分：同一批判断换个 basis，立场资格一模一样', () => {
  const belief = (basis) => ({
    id: 'b_1', text: '我不做讨好人的事', since: '2026-10-01', confidence: 0.6,
    status: 'active', mentions: 3, verified: 0, ...(basis ? { basis } : {}),
  })
  const model = (basis) => ({
    seed: '你是一条会自己长起来的鱼。',
    beliefs: [belief(basis)], solid: [belief(basis)], tensions: [], refusals: [], scars: [],
    selfmodAttempts: [], refuted: [], narrative: null,
    facts: { refused: 0, hurts: 0, scars: 0, scarsResolved: 0 },
    day: 60, growthDays: 30, stage: 4,
  })
  const told = buildStances(model(['told']))
  const work = buildStances(model(['work']))
  const crowd = buildStances(model(['crowd']))
  assert.equal(told.length > 0, true, '这条判断本身够格：立场得先出来，比较才有意义')
  // 立场上唯一会变的只有 `basis` 这个标签本身（明细里给她看来源），
  // kind / 成员 / 次数 / 疤 / backed 一个都不许动——那就是「不参与计分」。
  const strip = (xs) => xs.map(({ basis, ...rest }) => rest)
  assert.deepEqual(strip(work), strip(told), '读来的想法与亲耳听的，同一条判断、同样够格')
  assert.deepEqual(strip(crowd), strip(told))
  assert.deepEqual(told[0].basis, ['told'])
  assert.deepEqual(work[0].basis, ['work'])
  assert.deepEqual(crowd[0].basis, ['crowd'])
})

// 2026-11-29（用户 m03531）：明细里要看得见这条是听来的还是读来的。
// 只在 her_stance 的明细里跟一句，身份文档不加——那边有字数预算，也不摆内部结构。
test('her_stance 的明细跟一句来源：读来的写清楚，老的写没说', () => {
  const belief = (basis) => ({
    id: 'b_1', text: '我不做讨好人的事', since: '2026-10-01', confidence: 0.6,
    status: 'active', mentions: 3, verified: 0, ...(basis ? { basis } : {}),
  })
  const model = (basis) => ({
    seed: '你是一条会自己长起来的鱼。',
    beliefs: [belief(basis)], solid: [belief(basis)], tensions: [], refusals: [], scars: [],
    selfmodAttempts: [], refuted: [], narrative: null,
    facts: { refused: 0, hurts: 0, scars: 0, scarsResolved: 0 },
    day: 60, growthDays: 30, stage: 4,
  })

  const work = stanceDetail(model(['work', 'told']))
  assert.deepEqual(work[0].basis, ['work', 'told'], '代表句的来源要带到明细上')
  const text = renderDetail(work)
  assert.match(text, /来源：从书或作品里读到的、你亲耳听的/)
  assert.match(text, /这条是怎么来的/)

  const old = renderDetail(stanceDetail(model(undefined)))
  assert.match(old, /来源：没说/)
})
