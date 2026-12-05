import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { searchEvents, registerRecall } from '../lib/recall.js'
import { literalPattern, literalPrefixPattern, speakerScopeOf } from '../lib/recall-query.js'
import { appendEvent } from '../lib/store.js'
import { loadSuite, scoreCase, compareRows } from '../tools/recall-eval.mjs'

const NOW = Date.parse('2026-12-01T12:00:00+08:00')
const event = (id, text, extra = {}) => ({ id, text, ts: '2026-11-25T10:00:00+08:00', type: 'utterance', ...extra })
const ids = (events, query, options = {}) => searchEvents(events, query, { now: NOW, ...options }).rows.map((r) => r.id)

test('点了谁从 who 认，不从别人话里的提及认', () => {
  const events = [event('said', '风筝线放在这里。', { type: 'voice', who: { id: 'qq:11', name: '夏禾' } }), event('mention', '夏禾 风筝线只是两个词。')]
  assert.deepEqual(ids(events, '夏禾说风筝线'), ['said'])
})

test('同名两个人靠 id 分开，只报名字时两个都算', () => {
  const events = [event('a', '围棋用黑子。', { type: 'voice', who: { id: 'qq:11', name: '夏禾' } }), event('b', '围棋用白子。', { type: 'voice', who: { id: 'qq:110', name: '夏禾' } })]
  assert.deepEqual(ids(events, 'qq:11 围棋'), ['a'])
  assert.deepEqual(new Set(ids(events, '夏禾 围棋')), new Set(['a', 'b']))
})

test('稳定的 id 把旧昵称接上，但不把两个 id 并成一个', () => {
  const events = [event('a', '邮票在信封里。', { type: 'voice', who: { id: 'qq:11', name: '夏禾' } }), event('b', '我换了昵称。', { type: 'voice', who: { id: 'qq:11', name: '夏雨' } }), event('c', '邮票不在这里。', { type: 'voice', who: { id: 'qq:12', name: '夏禾' } })]
  assert.deepEqual(ids(events, '夏雨说邮票'), ['a'])
})

test('名字嵌在别的词里不算点名', () => {
  assert.equal(speakerScopeOf([event('a', '文字', { who: { id: 'qq:11', name: '小月' } })], '小月亮'), null)
})

test('说「我说过」保留原查询词，并排掉别人转述的那句', () => {
  const events = [event('self', '我说过不想再折纸了。'), event('quote', '我说过不想折纸，这是别人的话。', { type: 'voice' })]
  assert.deepEqual(ids(events, '我说过不想折纸'), ['self'])
})

test('点名的人没说过相关的话时，不退回别的人', () => {
  const events = [event('a', '柚子很好吃。', { type: 'voice', who: { id: 'qq:11', name: '夏禾' } }), event('b', '想去滑雪。')]
  assert.deepEqual(ids(events, '夏禾说滑雪'), [])
})

test('整词边界挡住相邻版本、文件扩展名与命令前缀', () => {
  for (const [query, exact, wrong] of [['1.4.8', '版本 1.4.8。', '版本 1.4.80。'], ['data.json', 'DATA.JSON', 'data.json.bak'], ['api/read', 'api/read', 'api/reader'], ['ERR_21', 'ERR_21', 'ERR_210']]) {
    assert.ok(literalPattern(query).test(exact))
    assert.ok(!literalPattern(query).test(wrong))
    assert.deepEqual(ids([event('ok', exact), event('bad', wrong)], query), ['ok'])
  }
})

test('字面量里的标点按原样转义', () => {
  assert.ok(literalPattern('1.4.8').test('1.4.8'))
  assert.ok(!literalPattern('1.4.8').test('1x4x8'))
})

test('只记得前缀时仍翻得到，但排在整词命中之后', () => {
  // 2026-12-03（用户 m05254 风险②）：整词匹配把「只记得前缀」这条路砍掉了。
  assert.deepEqual(ids([event('a', '版本 1.1.8 改了。')], '1.1'), ['a'])
  assert.deepEqual(ids([event('a', '提交 9fcee9a 之后。')], '9fcee'), ['a'])
  // 整批里有整词命中时，相邻的更长标识符不跟着冒出来。
  assert.deepEqual(ids([event('ok', '版本 1.2.3。'), event('bad', '版本 1.2.30。')], '1.2.3'), ['ok'])
  // 严格命中排在前面：分数上前缀只有一半。
  const both = ids([event('prefix', '版本 1.2.30。'), event('exact', '版本 1.2.3。')], '1.2.3')
  assert.equal(both[0], 'exact')
})

test('前缀判据本身是「后面还连着标识符字符」', () => {
  assert.ok(literalPrefixPattern('1.1').test('版本 1.1.8'))
  assert.ok(!literalPrefixPattern('1.1').test('版本 1.1'))
})

test('一个整词命中都没有时，前缀候选才靠半分兜底翻到', () => {
  // 单独只有一条更长标识符：严格不中，但它是「只记得前缀」的那个人，要给半分。
  assert.deepEqual(ids([event('long', '版本 1.2.30。')], '1.2.3'), ['long'])
  assert.deepEqual(ids([event('bak', 'settings.json.backup')], 'settings.json'), ['bak'])
  // 同一批里有整词命中时就不靠它，见上一条（1.2.3 不会带出 1.2.30）。
})

test('整词判据仍能读机器记账行里的标识符', () => {
  const events = [event('did', 'did:produce:mesh_build:ok:mesh_build:星星', { type: 'meta' }), event('seen', 'looked:BV1yy411c7mD', { type: 'meta' })]
  assert.deepEqual(ids(events, 'mesh_build'), ['did'])
  assert.deepEqual(ids(events, 'BV1yy411c7mD'), ['seen'])
})

test('asOf 截掉未来的行与未来的改口关系，连权重一起截', () => {
  const events = [event('old', '紫藤灯架用木头。'), event('future', '紫藤灯架改成金属。', { type: 'revise', refs: ['old'], verdict: 'refuted', ts: '2026-12-02T10:00:00+08:00' })]
  const out = searchEvents(events, '紫藤灯架', { now: NOW, asOf: NOW })
  assert.deepEqual(out.rows.map((r) => r.id), ['old'])
  assert.equal(out.rows[0].later, undefined)
})

test('排序用的 now 与 asOf 是两件事，日历窗口仍按整天取', () => {
  const future = event('future', '玻璃杯', { ts: new Date(NOW + 1000).toISOString() })
  assert.deepEqual(ids([future], '玻璃杯'), ['future'])
  assert.deepEqual(ids([future], '玻璃杯', { asOf: NOW }), [])
})

test('模糊窗口空了退回普通查询，严格窗口仍是空', () => {
  const events = [event('unrelated', '皮球在门后。'), event('target', '纸船放在窗边。', { ts: new Date(NOW - 1000).toISOString() })]
  assert.deepEqual(ids(events, '几天前纸船'), ['target'])
  assert.deepEqual(ids(events, '昨天下午纸船'), [])
})

test('纯时间线与话题查找保持原样', () => {
  const events = [event('old', '一句话。', { topic: '雕塑' }), event('new', '又一句。', { ts: new Date(NOW - 1000).toISOString() })]
  assert.deepEqual(ids(events, ''), ['new', 'old'])
  assert.deepEqual(ids(events, '雕塑'), ['old'])
})

test('her_recall 用证据匹配，不建索引文件', async () => {
  const root = await mkdtemp(join(tmpdir(), 'fish-recall-evidence-'))
  try {
    await appendEvent({ type: 'voice', text: '萤火虫在草丛里。', who: { id: 'qq:11', name: '夏禾' } }, { source: 'system' }, root)
    let tool
    registerRecall({ tools: { register: (t) => { tool = t; return t } } }, { root })
    const out = await tool.execute({ query: '夏禾说萤火虫' })
    assert.equal(out.found, true)
    assert.match(out.text, /萤火虫在草丛里/)
    assert.ok(!readdirSync(root).includes('index'))
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('诊断卷只校验题数与 split 不跨簇，不校验字节', () => {
  const suite = loadSuite(fileURLToPath(new URL('../tools/recall-cases-100.json', import.meta.url)))
  assert.equal(suite.cases.length, 100)
  assert.equal(suite.cases.filter((c) => c.split === 'development').length, 70)
  assert.equal(suite.cases.filter((c) => c.split === 'holdout').length, 30)
  assert.equal(suite.cases.filter((c) => c.original).length, 32)
  const clusters = new Map()
  for (const c of suite.cases) {
    const previous = clusters.get(c.cluster)
    assert.ok(!previous || previous === c.split, `${c.cluster} 这个场景跨了 split`)
    clusters.set(c.cluster, c.split)
  }
})

test('打分：正向题命中却带出禁止项时不算过', () => {
  const row = scoreCase({ id: 'score', family: 'positive', expect: ['right'], forbid: ['wrong'] }, { rows: [{ id: 'right' }, { id: 'wrong' }] })
  assert.equal(row.hit, true)
  assert.equal(row.passed, false)
})

test('打分：每条必中事实与关联的改口都要查', () => {
  const row = scoreCase({ id: 'score', family: 'multi_fact', expectAll: ['a', 'b'], expectLinks: ['c'] }, { rows: [{ id: 'a', later: { id: 'c' } }] })
  assert.equal(row.hit, true)
  assert.equal(row.hitAll, false)
  assert.equal(row.passed, false)
})

test('成对对照把赢、输、没变的失败分开数', () => {
  const make = (id, passed) => ({ id, passed, got: [], links: [], rr: 0, firstOk: null, cluster: id })
  const result = compareRows([make('a', false), make('b', true), make('c', false)], [make('a', true), make('b', false), make('c', false)])
  assert.deepEqual([result.wins, result.losses, result.ties], [1, 1, 1])
  assert.equal(result.pairedPassDelta, 0)
})

test('点一个人时，她自己关于这个人的判断不能被筛掉（2026-12-03 用户实测）', () => {
  // 证据：小周本人说「我最近总熬夜」，她自己写「小周总熬夜，劝了也不听」并挂在这个人身上。
  const events = [
    event('voice1', '我最近总熬夜。', { type: 'voice', who: { id: 'qq:11', name: '小周' } }),
    event('judge1', '小周总熬夜，劝了也不听。', { about: 'p_abc1', topic: '小周' }),
  ]
  for (const query of ['小周的熬夜', '小周，熬夜', '小周说过熬夜', '小周熬夜']) {
    const got = ids(events, query)
    assert.ok(got.includes('judge1'), `${query} 丢了她自己的判断`)
    assert.ok(got.includes('voice1'), `${query} 丢了小周的原话`)
  }
})

test('关于某人的判断即使只有 topic 也要留下，同名多人时不乱挂', () => {
  const events = [
    event('v', '我最近总熬夜。', { type: 'voice', who: { id: 'qq:11', name: '小周' } }),
    event('j', '小周总熬夜。', { topic: '小周' }),
  ]
  // fork 的评分口径（fork.11 的稀有度衰减）让判断与原话的先后可能和上游不同；
  // 这条守的是「两条都留下」，不是谁先谁后——上一条精确顺序的用例覆盖排序。
  assert.deepEqual(new Set(ids(events, '小周的熬夜')), new Set(['j', 'v']))
  // 两个人同叫小周，topic 折不回唯一一个 id 时，按 who 的判据走。
  const two = [
    event('a', '围棋用黑子。', { type: 'voice', who: { id: 'qq:11', name: '夏禾' } }),
    event('b', '围棋用白子。', { type: 'voice', who: { id: 'qq:110', name: '夏禾' } }),
    event('j2', '夏禾老是下棋。', { topic: '夏禾' }),
  ]
  const got = ids(two, '夏禾 围棋')
  assert.deepEqual(new Set(got), new Set(['a', 'b']))
})

test('说「某人说过」时原话排在她的判断前面，但两条都留着（2026-12-03，尺子 U05）', () => {
  const events = [
    event('v', '我最近总熬夜，凌晨两三点才睡。', { type: 'voice', who: { id: 'qq:11', name: '小周' } }),
    event('j', '小周总熬夜，劝了也不听。', { topic: '小周' }),
  ]
  // 「说过」问的是那个人自己开的口：原话第一。
  assert.deepEqual(ids(events, '小周说过熬夜'), ['v', 'j'])
  // 不带「说过」时，判断和原话都算「关于这个人」，谁先谁后按时间。
  assert.deepEqual(new Set(ids(events, '小周的熬夜')), new Set(['v', 'j']))
  // 用 id 点名还能把同名中的另一个人排除掉。
  const two = [
    ...events,
    event('v2', '我姓周，但我不熬夜。', { type: 'voice', who: { id: 'qq:77', name: '小周' } }),
  ]
  assert.deepEqual(ids(two, 'qq:11 说过熬夜'), ['v'])
})

test('小名也能算「关于这个人」', () => {
  const events = [
    event('add', '群里那个总熬夜的人。', { type: 'person_add', pid: 'p_zz01', name: '周舟' }),
    event('alias', '小舟', { type: 'person_alias', pid: 'p_zz01' }),
    event('v', '我又熬夜了。', { type: 'voice', who: { id: 'qq:11', name: '周舟' } }),
    event('j', '他总熬夜，劝了也不听。', { about: 'p_zz01' }),
  ]
  const got = ids(events, '小舟的熬夜')
  assert.ok(got.includes('j'), '小名没把她自己的判断带回来')
  assert.ok(got.includes('v'))
})

test('点名时，拒绝、日记、梦、提问这些不按 who 归属的类型不能被整类筛掉（2026-12-03，三刀复查）', () => {
  const events = [
    event('v1', '我最近总熬夜。', { type: 'voice', who: { id: 'qq:11', name: '小周' } }),
    event('r1', '小周熬夜我不劝了，说过一次就够。', { type: 'refusal' }),
    event('d1', '夜里想起小周还在熬夜。', { type: 'diary' }),
    event('a1', '小周问我要不要一起熬夜写代码。', { type: 'ask' }),
    event('n1', '关于小周熬夜这件事，我没什么可说的。', { type: 'narration' }),
    event('dr1', '梦到小周熬夜把台灯烧了。', { type: 'dream' }),
  ]
  // 带人名 + 别的词：这些类型都按正文匹配，不能被 speakerOnly 一刀切掉。
  const got = new Set(ids(events, '小周 熬夜'))
  for (const id of ['v1', 'r1', 'd1', 'a1', 'n1', 'dr1']) assert.ok(got.has(id), `${id} 被筛掉了`)
  // 带 kind 也一样。
  assert.deepEqual(ids(events, '小周 熬夜', { kind: 'refusal' }), ['r1'])
  assert.deepEqual(ids(events, '小周 熬夜', { kind: 'diary' }), ['d1'])
  // 只给一个人名、没有别的词时，正文里确实提到这个人的那几条也要算——
  // 不能因为加了说话人约束，把她的日记、拒绝记录整类弄丢。
  const only = new Set(ids(events, '小周'))
  for (const id of ['v1', 'r1', 'd1', 'a1', 'n1', 'dr1']) assert.ok(only.has(id), `只给名字时 ${id} 丢了`)
})

test('登记过这个人之后，她自己写的那条 about 判断仍然翻得回来（2026-12-03，三刀复查）', () => {
  const events = [
    event('add', '群里那个总熬夜的人。', { type: 'person_add', pid: 'p_zz01', name: '周舟' }),
    event('v', '我又熬夜了。', { type: 'voice', who: { id: 'qq:11', name: '周舟' } }),
    event('j', '周舟总熬夜，劝了也不听。', { about: 'p_zz01', topic: '周舟' }),
    event('j2', '他熬夜我管不着。', { about: 'p_zz01' }),
  ]
  const got = new Set(ids(events, '周舟 熬夜'))
  assert.ok(got.has('j'), 'topic 也挂在这人身上时被筛掉了')
  assert.ok(got.has('v'))
  // 只写 about、没有 topic 的那条，靠 person_add 把 pid 接回 who.id 才能留下。
  const only = ids(events, '周舟 熬夜', { kind: 'utterance' })
  assert.ok(only.includes('j2'), '没有 topic 的判断没被 person_add 接回来')
})

test('只有名字、没有稳定 id 的原话也算这个人说的（2026-12-03，三刀复查）', () => {
  const events = [event('v1', 'I keep staying up late.', { type: 'voice', who: { name: 'Alice' } })]
  assert.equal(speakerScopeOf(events, 'Alice').isSpeaker(events[0]), true)
  assert.deepEqual(ids(events, 'Alice'), ['v1'])
  assert.deepEqual(ids(events, 'alice'), ['v1'])
})

test('正文提到名字不等于此人说的：原话排第一，讨论不是凭证（2026-12-03，100 题卷 A09）', () => {
  const events = [
    event('v1', '我最近总熬夜。', { type: 'voice', who: { id: 'qq:11', name: '小周' } }),
    // 她自己在别处顺口提到这个名字 —— 不是小周说的，不该被当成「小周说的」。
    event('u1', '小周熬夜劝不动。'),
    event('h1', '小周昨天熬夜到三点。', { type: 'heard' }),
  ]
  // 原话排第一；她自己那句顺口提到名字的讨论不是凭证，不进结果。
  const got = ids(events, '小周 熬夜')
  assert.equal(got[0], 'v1')
  assert.ok(!got.includes('u1'))
  // 他的话里点名说到这个人（heard）仍算「关于这个人」——第一刀之前就是这样，
  // 不能在加了约束之后把这类凭据弄丢。
  assert.ok(got.includes('h1'))
  // 问「小周说过」时是他自己开的口：只认 who 对得上的，heard 不再兜进来。
  assert.deepEqual(ids(events, '小周说过熬夜'), ['v1'])
  // 同一句话只给名字时，正文里确实提到这个人的那几条仍要算
  // （日记、拒绝记录这类不按 who 归属的类型不能整类消失）。
  const only = new Set(ids(events, '小周'))
  assert.ok(only.has('v1') && only.has('u1') && only.has('h1'))
  // 同名不止一个人时认不出写的是谁，宁可漏挂。
  const two = [
    event('a', '围棋用黑子。', { type: 'voice', who: { id: 'qq:11', name: '夏禾' } }),
    event('b', '围棋用白子。', { type: 'voice', who: { id: 'qq:110', name: '夏禾' } }),
    event('j2', '夏禾老是下棋。'),
  ]
  assert.deepEqual(new Set(ids(two, '夏禾 围棋')), new Set(['a', 'b']))
})

test('短数字 id 不会被当成「正文提到这个人」（2026-12-03，三刀复查）', () => {
  // 有的桥 `who.id` 给的是 `1` 这种短号。只查一个人名时，如果拿 id 去比正文子串，
  // 「今天 11 点开会」「1Q84」「1 小时搞定」全会被当成「提过这个人」端上来。
  const events = [
    event('v1', '我最近总熬夜。', { type: 'voice', who: { id: '1', name: '小周' } }),
    event('other1', '今天 11 点开会。', { ts: '2026-11-26T10:00:00+08:00' }),
    event('other2', '读了半本《1Q84》。', { ts: '2026-11-27T10:00:00+08:00' }),
    event('other3', '我不接「1 小时搞定」这种活。', { type: 'refusal', ts: '2026-11-28T10:00:00+08:00' }),
    // 日记里真写了名字的，还是要算。
    event('d1', '小周今天没来。', { type: 'diary', ts: '2026-11-29T10:00:00+08:00' }),
  ]
  assert.deepEqual(new Set(ids(events, '小周')), new Set(['v1', 'd1']))
  // 带上别的词时照旧只认他说的。
  assert.deepEqual(ids(events, '小周 熬夜'), ['v1'])
})
