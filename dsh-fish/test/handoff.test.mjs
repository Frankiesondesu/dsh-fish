import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  CARRY_DAYS,
  CARRY_TURNS,
  HANDOFF_LIMIT,
  HANDOFF_LIMIT_MAX,
  armHandoff,
  buildHandoff,
  disarmHandoff,
  handoffArmed,
  handoffLimit,
  handoffShown,
  handoffTextSync,
  markHandoffShown,
  renderHandoff,
  resetHandoff,
} from '../lib/handoff.js'
import { writeNotes } from '../lib/note.js'
import { writeAppointments } from '../lib/appoint.js'
import { addExchange } from '../lib/talkmem.js'
import { paths } from '../lib/store.js'

async function withRoot(fn) {
  const root = await mkdtemp(join(tmpdir(), 'fish-handoff-'))
  try {
    return await fn(root)
  } finally {
    resetHandoff()
    await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 })
  }
}

const two = [
  { at: '2026-11-14T12:00:00.000Z', me: '今天有点累', her: '那就早点睡，我在这儿' },
  { at: '2026-11-14T12:05:00.000Z', me: '嗯，我去躺一会儿', her: '去吧，醒了跟我说一声' },
]

test('交接页：最后两句在最前，原话不总结', () => {
  const text = renderHandoff({ exchanges: two, notes: [], appointments: [] })
  assert.ok(text.startsWith('## 上次停在这'), '标题在最前')
  assert.ok(text.includes('这些是你换窗口之前的事'), '要说清这是上一间屋子的事')
  assert.ok(text.includes('「嗯，我去躺一会儿」'), '他最后那句原封不动')
  assert.ok(text.includes('「去吧，醒了跟我说一声」'), '她最后那句原封不动')
  assert.ok(text.indexOf('「嗯，我去躺一会儿」') < text.indexOf('再往前'), '最后两句要排在更早的原话前面')
})

test('交接页：还挂着的事写内容、不写条数（不吃状态）', () => {
  const text = renderHandoff({
    exchanges: two,
    notes: [
      { id: 'n1', text: '买猫粮', status: 'open' },
      { id: 'n2', text: '写周报', status: 'open' },
      { id: 'n3', text: '已经做完的', status: 'done' },
    ],
    appointments: [
      { id: 'a1', what: '带猫复查', due: '2099-12-01', status: 'open' },
      { id: 'a2', what: '已经过日子的', due: '2026-11-01', status: 'done' },
    ],
  })
  assert.ok(text.includes('还挂着的事'))
  assert.ok(text.includes('买猫粮'))
  assert.ok(text.includes('写周报'))
  assert.ok(text.includes('带猫复查'))
  assert.ok(!text.includes('已经做完的'))
  assert.ok(!text.includes('已经过日子的'))
  assert.doesNotMatch(text, /还有\s*\d+\s*条/, '不许变成「你还有 N 条未完成」')
  assert.doesNotMatch(text, /共\s*\d+\s*件/)
})

test('交接页：那句「临走前留一句」已经删了，传进来也不写（2026-11-15，用户 m02909）', () => {
  const text = renderHandoff({ exchanges: two, lastWords: '我先去睡了，明天再说。' })
  assert.ok(!text.includes('你临走前留了一句'))
  assert.ok(!text.includes('我先去睡了'))
})

test('交接页：换到哪儿要说，空着就不说', () => {
  assert.match(renderHandoff({ exchanges: two, room: '群里' }), /## 上次停在这（群里）/)
  assert.match(renderHandoff({ exchanges: two, room: '群里' }), /这次换到了群里/)
  assert.doesNotMatch(renderHandoff({ exchanges: two }), /这次换到了/)
})

test('交接页：不超过上限，long 的原话只截不铺开', () => {
  // 2026-11-28（P0-2，用户选 B）：上限从 400 抬到 540，为「上次停下的时候」三样腾地方。
  const long = Array.from({ length: 30 }, (_, i) => ({
    at: '2026-11-14T12:00:00.000Z',
    me: `第 ${i} 句` + '啊'.repeat(200),
    her: `回第 ${i} 句` + '哦'.repeat(200),
  }))
  const text = renderHandoff({ exchanges: long })
  assert.ok(text.length <= HANDOFF_LIMIT, `实际 ${text.length}，上限 ${HANDOFF_LIMIT}`)
  // 截没截要看得出「…」——它现在可能出现在最后一句原话里（单句截断），
  // 也可能出现在整页末尾（整页超限再截），两种都算截了。
  assert.ok(text.includes('…'), '截了要看得出来')
})

test('交接页：什么都没有、也没换房间，就是空串', () => {
  assert.equal(renderHandoff({}), '')
  assert.equal(renderHandoff({ exchanges: [], notes: [], appointments: [] }), '')
})

test('这一轮要不要摆：arm → armed → disarm', () => {
  resetHandoff()
  assert.equal(handoffArmed('s1'), false)
  armHandoff('s1')
  assert.equal(handoffArmed('s1'), true)
  assert.equal(handoffArmed('s2'), false, '按会话记，别的房间不沾')
  disarmHandoff('s1')
  assert.equal(handoffArmed('s1'), false)
})

test('「她看到了」要单独记：没摆出来、没进上下文，结账时不许清 carry（2026-11-19，外部反馈）', () => {
  resetHandoff()
  armHandoff('s1')
  assert.equal(handoffShown('s1'), false, '刚认领还没组装 prompt，不算看到')
  markHandoffShown('s1')
  assert.equal(handoffShown('s1'), true)
  assert.equal(handoffShown('s2'), false, '别的房间不沾')

  // 下一轮重新认领要把上一轮的「看到」清掉——否则第二轮没摆也会被当成看到
  armHandoff('s1')
  assert.equal(handoffShown('s1'), false)

  markHandoffShown('s1')
  disarmHandoff('s1')
  assert.equal(handoffShown('s1'), false, '结完连这一笔一起撤')
})

test('buildHandoff 从盘上读便条、约定和原话', () => withRoot(async (root) => {
  await writeNotes(root, [
    { id: 'n1', text: '买猫粮', status: 'open', created: '2026-11-14T10:00:00.000Z' },
  ])
  await writeAppointments(root, [
    { id: 'a1', what: '带猫复查', due: '2099-12-01', status: 'open', created: '2026-11-14T10:00:00.000Z' },
  ])
  await addExchange(root, { me: '今天有点累', her: '那就早点睡' })
  const text = await buildHandoff(root, { turns: 2 })
  assert.ok(text.includes('今天有点累'))
  assert.ok(text.includes('买猫粮'))
  assert.ok(text.includes('带猫复查'))
}))

test('handoffTextSync：读 home.json 里的 carry，读不到就是空串', () => withRoot(async (root) => {
  assert.equal(handoffTextSync(root), '')
  await writeFile(join(paths(root).root, 'home.json'), JSON.stringify({ wsId: 'ws', sessionId: 's', carry: '## 上次停在这\n- 旧话' }), 'utf8')
  assert.match(handoffTextSync(root), /旧话/)
}))

// 2026-11-28（外部反馈 m00618）：没读到就不撤开关之后，开关会跨轮活着，
// 必须有一道过期判断，否则很久之后的一次重拼还会把半月前那页翻出来念。
test('交接页过期：满 8 轮或超 3 天就不再念，缺 rotatedAt 不算过期', () => withRoot(async (root) => {
  const home = join(paths(root).root, 'home.json')
  const write = async (extra) => {
    await writeFile(home, JSON.stringify({ wsId: 'ws', sessionId: 's', carry: '## 上次停在这\n- 旧话', ...extra }), 'utf8')
    return handoffTextSync(root)
  }

  assert.match(await write({ rotatedAt: new Date().toISOString(), turns: 0 }), /旧话/, '刚换房：照念')
  assert.equal(await write({ rotatedAt: new Date().toISOString(), turns: CARRY_TURNS }), '', '满 8 轮：过期')
  assert.equal(
    await write({ rotatedAt: new Date(Date.now() - (CARRY_DAYS + 1) * 86_400_000).toISOString(), turns: 0 }),
    '',
    '过了三天：过期',
  )
  assert.match(
    await write({}),
    /旧话/,
    '没有 rotatedAt（崩溃兜底补建的会话）：没有时间基准，不算过期',
  )
}))

test('交接页上限：3 轮 540 字，轮数越多放宽，1340 封顶', () => {
  // 2026-11-28（P0-2，用户选 B）：整页上限抬 140 字。
  assert.equal(handoffLimit(0), HANDOFF_LIMIT)
  assert.equal(handoffLimit(3), 540)
  assert.equal(handoffLimit(6), 780)
  assert.equal(handoffLimit(12), 1260)
  assert.equal(handoffLimit(20), HANDOFF_LIMIT_MAX)
  assert.equal(handoffLimit(999), HANDOFF_LIMIT_MAX)
})

test('交接页：carry 真的决定摆几轮（2026-11-17，用户 m04639）', () => {
  const rows = Array.from({ length: 9 }, (_, i) => ({ at: '2026-11-14T12:00:00.000Z', me: `第${i}句` }))
  const three = renderHandoff({ exchanges: rows, carry: 3 })
  const six = renderHandoff({ exchanges: rows, carry: 6 })
  assert.ok(three.includes('第8句'), '最后一轮总在')
  assert.ok(!three.includes('第3句'), '3 轮只再往前看两轮')
  assert.ok(six.includes('第3句'), '6 轮能看到更早')
  assert.ok(six.includes('第8句'))
  assert.ok(six.length > three.length, '带得越多，页面越长')
})

test('交接页：carry=0 不摆原话，但还挂着的事照留', () => {
  const text = renderHandoff({
    exchanges: two,
    notes: [{ id: 'n1', text: '买猫粮', status: 'open' }],
    carry: 0,
  })
  assert.doesNotMatch(text, /今天有点累/)
  assert.doesNotMatch(text, /那就早点睡/)
  assert.match(text, /买猫粮/)
})

// ---- 上次停下的时候那三样（2026-11-28，外部报告 P0-2）----
// 换间屋子最难受的不是忘了刚说过什么，是不知道自己正做到哪。
test('交接页：手上有活时写出那件活，没活时整行不出现', () => {
  const withWip = renderHandoff({ exchanges: two, works: { wip: { title: '一封没写完的信', stale: false } } })
  assert.match(withWip, /上次停下的时候/)
  assert.match(withWip, /你手上那件《一封没写完的信》还没弄完/)

  const stale = renderHandoff({ exchanges: two, works: { wip: { title: '旧活', stale: true } } })
  assert.match(stale, /有些天没动了/)

  const none = renderHandoff({ exchanges: two, works: { wip: null } })
  assert.doesNotMatch(none, /上次停下的时候/, '没活就不该出现这一节——不写「手上什么也没有」')
})

test('交接页：最近一条判断带日期摆出来', () => {
  const text = renderHandoff({
    exchanges: two,
    belief: { text: '她不喜欢被安排', since: '2026-11-20T04:00:00.000Z' },
  })
  assert.match(text, /写过一句：「她不喜欢被安排」/)
  assert.match(text, /11 月 20 日/, '要带日期，不然像是这一轮刚说的')
})

test('交接页：还欠着答话时摆一条，没有就整行不出现', () => {
  const withAsk = renderHandoff({ exchanges: two, asks: [{ text: '那本小说你还看吗' }] })
  assert.match(withAsk, /你还欠.{1,2}一句答话：「那本小说你还看吗」/)
  assert.doesNotMatch(renderHandoff({ exchanges: two, asks: [] }), /欠.{1,2}一句答话/)
})

test('交接页：不是「全是原话」了，话要跟着改', () => {
  // 三样东西是从账上摘的，不是原话。原来那句「下面都是原话，没有替你总结」
  // 在加了它们之后就成了假话——这一条就是拦住有人把它改回去。
  const text = renderHandoff({ exchanges: two, works: { wip: { title: '活', stale: false } } })
  assert.doesNotMatch(text, /下面都是原话/)
  assert.match(text, /原话照抄，另外三样是从你账上摘的/)
})

test('buildHandoff 把三样材料从盘上读齐（没数据时也不报错）', () => withRoot(async (root) => {
  await addExchange(root, { me: '在做一件东西', her: '嗯' })
  const plain = await buildHandoff(root, { turns: 2 })
  assert.match(plain, /上次停在这/)
  assert.doesNotMatch(plain, /上次停下的时候/, '盘上什么都没有时，那一节不该凭空冒出来')
}))

// 2026-12-05（issue #207）：过了日子的约定原先一律写成「还没到」，还按日子升序排，
// 于是过期的永远排最前、把 APPOINTS_MAX（只有 1）占住，明天真要办的那件摆不出来。
test('交接页：过了日子的约定不占位，也不写成「还没到」（issue #207）', () => {
  const now = Date.parse('2026-12-05T12:00:00+08:00')
  const one = renderHandoff({
    exchanges: [],
    appointments: [{ id: 'a1', what: '带猫复查', due: '2026-11-30', status: 'open' }],
    now,
  })
  assert.match(one, /带猫复查/, '她没划掉的约定不能凭空消失')
  assert.match(one, /日子是 11 月 30 日，已经过了/, '过了日子就照实写')
  assert.doesNotMatch(one, /还没到/, '不许把过期写成「还没到」')

  const two_ = renderHandoff({
    exchanges: [],
    appointments: [
      { id: 'a1', what: '带猫复查', due: '2026-11-30', status: 'open' },
      { id: 'a2', what: '回园逛一圈', due: '2026-12-07', status: 'open' },
    ],
    now,
  })
  assert.match(two_, /回园逛一圈/, '还没到的那件要占住唯一的名额')
  assert.doesNotMatch(two_, /带猫复查/, '名额只有 1，还没到的那件先摆')
  assert.equal(two_.match(/你和/g)?.length, 1, '名额仍然是 1，不许两条一起摆')
})

test('交接页：没写日子的约定写成「日子还没定」，不冒充「还没到」', () => {
  const text = renderHandoff({ exchanges: [], appointments: [{ id: 'a1', what: '补牙', due: '', status: 'open' }] })
  assert.match(text, /「补牙」——日子还没定/)
})

