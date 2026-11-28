/**
 * recall-exam.test.mjs —— her_recall 的考卷（2026-11-22，学 shihai 的「考卷制度」）
 *
 * 为什么要考卷：recall2/recall3/reach/jitter 四个测试文件钉的是**单行为小夹具**
 * （一两句话验一件事）。没人钉的是**聚合质量**：一份几百条、跨度一年、
 * 各种类型混着的账本上，检索整体还能不能把该翻到的翻进前 8。
 * 单测全绿而考卷掉分，就是「每一步都对、整体变差」的那类回归。
 *
 * 卷形（借 shihai 的，按我们的口径改）：
 *   - 正题：给一个她可能问的词，指定的那条**必须翻进前 8**（R@8），
 *     并记首个命中的排名（MRR@8）；
 *   - 负题：账本里根本没有的事，**必须一条都不命中**——检索宁可不给，
 *     不能把不相关的硬凑上来（她的回执口径是「翻不到就别编」，检索层先做到）；
 *   - 结构题：排序（认领压过闲聊、固化加权、新先旧后）、seen 去重、
 *     可及性门槛（泛词旧事想不起来）、kind 过滤、时间线、封顶——这些
 *     既有单测钉过，考卷在**大夹具**上再钉一遍，防单夹具看不见的相互作用。
 *
 * 冻结三件套：夹具时间戳、`now`、`jitter:0` 全部钉死——考卷成绩永远可复现，
 * 不随跑测试那天变。基线是**首考实测**，只许上调不许下调（上调要写理由）。
 *
 * 真账本的考卷在本文第二个 test：题目文件在 fish-private（她的原话不能进仓），
 * 缺席即跳——公开 clone 上只跑合成卷。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { searchEvents, RECALL_LIMIT } from '../lib/recall.js'
import { readEvents } from '../lib/store.js'

// ------------------------------------------------------------- 冻结的时间

const DAY_MS = 86_400_000
/** 考卷的「今天」。夹具所有时间戳都以它为锚，永不漂移。 */
const NOW = Date.parse('2027-01-01T00:00:00.000Z')
const daysAgo = (n) => new Date(NOW - n * DAY_MS).toISOString()

/** 合成账本夹具的公共字段（形状照真账本，值全是中性编造）。 */
const ev = (id, type, text, extra = {}) => ({
  id,
  v: 1,
  ts: daysAgo(extra.daysAgo ?? 0),
  day: 1,
  stage: 1,
  type,
  source: extra.source ?? (type === 'meta' ? 'system' : 'her'),
  text,
  refs: extra.refs ?? [],
  verdict: extra.verdict ?? null,
  confidence: 0.5,
  flags: extra.flags ?? [],
  ...(extra.topic ? { topic: extra.topic } : {}),
  ...(extra.scene ? { scene: extra.scene } : {}),
})

// ------------------------------------------------------------- 夹具：一份 400 天、80 余条的账本

/** 填充词：跟所有考题的词与二字切片都不沾边，只负责把 idf 的分母撑到真账本的量级。 */
const FILLER_WORDS = [
  '绿萝', '书架', '毛衣', '车站', '台灯', '信纸', '邮票', '风筝', '陶罐', '糖纸',
  '雨伞', '台阶', '麦芽', '口袋', '木梳', '竹篮', '石桥', '渡口', '井绳', '柴火',
]

const fillers = []
for (let i = 0; i < 60; i++) {
  const word = FILLER_WORDS[i % FILLER_WORDS.length]
  // 其中 12 条带上「视频」——真账本里这是她最高频的词（11-09 事故的分析），
  // 它的 df 必须够大，「视频」泛词对 420 天旧事的门槛题才成立。
  const text = i % 5 === 0
    ? `手记${i}：又看完一部视频，讲${word}的那条最有意思。`
    : `手记${i}：${word}归置好了。`
  fillers.push(ev(`f${String(i).padStart(2, '0')}`, 'utterance', text, { daysAgo: 6 + Math.round(i * 6.5) }))
}

const fixture = [
  // ---- 皮影（罕见词，380 天前）：fork.10 的原型场景 ----
  ev('u1', 'utterance', '今天看了皮影戏，那些偶人动起来的样子真好看。', { daysAgo: 380 }),
  ev('u2', 'utterance', '我想学皮影，可是找不到人教。', { daysAgo: 379 }),
  ev('m1', 'meta', 'watched:2025-11-27 BV1pp0000001 {"title":"皮影戏入门","up":"老匠人","duration":600}', { daysAgo: 400 }),

  // ---- 「视频」的旧账（420 天）：泛词翻不到它，门槛题的靶子 ----
  ev('m3', 'meta', 'watched:2025-10-18 BV1old000003 {"title":"手工视频：纸模船","up":"纸模人","duration":300}', { daysAgo: 420 }),

  // ---- 近期的视频话：同一个泛词，近期翻得到 ----
  ev('u3', 'utterance', '把那个视频又看了一遍，还是想笑。', { daysAgo: 5 }),

  // ---- 字面量（m00187 的原型）：版本号与文件名不许被切碎 ----
  ev('u6', 'utterance', '升级到 0.9.3 之后 snapshot.json 的坑总算绕过去了。', { daysAgo: 25 }),

  // ---- 改口链（issue #23 的原型）：被推翻的话不算「被检验过」 ----
  ev('u7', 'utterance', '我觉得养植物不难，浇水就行。', { daysAgo: 100 }),
  ev('u8', 'revise', '我说错了，养植物不难是假的——我上周浇死了一盆。', { daysAgo: 95, refs: ['u7'], verdict: 'refuted' }),

  // ---- 被引用过的旧愿（answer 引用 = 被检验过，半衰期更长）----
  ev('u9', 'utterance', '我一直想看海，还没去过。', { daysAgo: 200 }),
  ev('a1', 'answer', '那我们计划吧，明年夏天。', { daysAgo: 190, refs: ['u9'] }),

  // ---- 认领 vs 聊天原话（群反馈第三条）：同文不同源，认领的在前 ----
  // 故意让未认领那条**更新**：没有 +4 的话，按同分看新旧，闲聊那句会赢。
  ev('u13a', 'utterance', '把窗帘换成了米色的。', { daysAgo: 8.08 }),
  ev('u13b', 'utterance', '把窗帘换成了米色的。', { daysAgo: 8, flags: ['uncommitted'] }),

  // ---- 固化（derive 的 solid）加权：s2 更新，但 s1 固化了，s1 必须在前 ----
  ev('s1', 'utterance', '把藤椅的腿修好了。', { daysAgo: 50.1 }),
  ev('s2', 'utterance', '把藤椅的腿修好了。', { daysAgo: 50 }),

  // ---- 新旧同分，新者先（m00187 第 3 条）----
  ev('u14a', 'utterance', '把阳台的花搬进屋里了。', { daysAgo: 2 }),
  ev('u14b', 'utterance', '把阳台的花搬进屋里了。', { daysAgo: 200 }),

  // ---- seen 三种记账同一条视频：去重后只留分量最重的 watched（issue #133 的 5）----
  ev('l_sea', 'meta', 'looked:BV1sea000001 海边日落', { daysAgo: 30 }),
  ev('k_sea', 'meta', 'look:2026-12-20 BV1sea000001 {"title":"海边日落","up":"浪花社","duration":120}', { daysAgo: 12 }),
  ev('w_sea', 'meta', 'watched:2026-12-31 BV1sea000001 {"title":"海边日落","up":"浪花社","duration":120}', { daysAgo: 1 }),

  // ---- 旁听 / 读到 / 回复 / 日记 / 话题标签 ----
  ev('h3', 'heard', '周末一起爬山啊', { daysAgo: 150, scene: 'group' }),
  ev('h4', 'heard', '他说周末去爬山，带上水。', { daysAgo: 10, scene: 'group' }),
  ev('v1', 'voice', '勇敢不是不害怕。', { daysAgo: 65 }),
  ev('d1', 'diary', '把院子扫干净了，风一直把叶子吹回来。', { daysAgo: 20 }),
  ev('u12', 'utterance', '说到做到这条，我自己也要守。', { daysAgo: 45, topic: '规矩' }),
  ev('u4', 'utterance', '那条弹幕说得太对了。', { daysAgo: 60 }),
  ev('m2', 'meta', 'watched:2026-12-29 BV1night001 {"title":"城市夜景漫步","up":"夜行侠","duration":900}', { daysAgo: 3 }),
  ev('u11', 'utterance', '今天用水彩画了天空，颜色调不好。', { daysAgo: 30 }),

  ...fillers,
]

/** 考卷统一的检索参数：冻结三件套 + 生产同款上限。 */
const sit = (o = {}) => ({ now: NOW, jitter: 0, solidIds: new Set(), ...o })

// ------------------------------------------------------------- 正题与负题

/**
 * 正题：她可能问的词 → 相关的那几条**都要翻进前 8**（want 数组），
 * MRR 按 IR 惯例取**第一条相关行**的倒数——一题多相关时不算它冤枉分。
 * 题目全部来自 recall 头注释里**她真机上报过的场景**，不是编造的理想查询。
 */
const EXAM = [
  { q: '皮影', want: ['u1', 'u2', 'm1'], note: '罕见词直达 380 天前：她的话、想学的念头、看过的画面都算这次的相关' },
  { q: '水彩', want: ['u11'], note: '罕见词直达 30 天前' },
  { q: '0.9.3的坑', want: ['u6'], note: '字面量整串，不许被二字切片稀释' },
  { q: 'snapshot.json', want: ['u6'], note: '纯字面量查询' },
  { q: '爬山', want: ['h3', 'h4'], note: '旁听（群）也进回忆；150 天前与 10 天前两次都在' },
  { q: '勇敢', want: ['v1'], note: '读到的别人的话' },
  { q: '看海', want: ['u9'], note: '被 answer 引用过的旧愿' },
  { q: '规矩', want: ['u12'], note: '话题标签进检索（m01412）' },
  { q: '扫院子', want: ['d1'], note: '日记 + 二字切片（院子）' },
  { q: '换窗帘', want: ['u13a', 'u13b'], note: '认领与闲聊都相关，认领的在前（结构题另钉顺序）' },
  { q: '夏天', want: ['a1'], note: '回复类' },
  { q: '弹幕', want: ['u4'], note: '近义组词目' },
  { q: '城市夜景', want: ['m2'], note: 'watched 的 JSON 里的标题（二字切片）' },
  { q: '养植物', want: ['u7', 'u8'], note: '改口前后的两句都相关；谁先谁后是现状行为，结构题钉关系行' },
]

/** 负题：账本里根本没有的事。检索必须给空，一条都不许凑。 */
const NEGATIVES = ['木星探测器', '月亮圆缺', '雪崩预报', '量子纠缠', 'kubernetes cluster']

// ------------------------------------------------------------- 基线（首考实测，只许上调）

/** 首考（2026-11-22）：R@8 = 1.000，MRR@8 = 1.000。基线留 5 分余量防环境抖动。 */
const FLOOR_R8 = 0.93
const FLOOR_MRR8 = 0.93

test('考卷·正题：R@8 与 MRR@8 不得低于基线', () => {
  let recallSum = 0
  let rrSum = 0
  const misses = []
  for (const { q, want, note } of EXAM) {
    const { rows } = searchEvents(fixture, q, sit())
    const top = rows.slice(0, RECALL_LIMIT)
    const got = want.filter((id) => top.some((r) => r.id === id)).length
    recallSum += got / want.length
    const firstRank = top.findIndex((r) => want.includes(r.id)) + 1
    if (firstRank > 0) rrSum += 1 / firstRank
    if (got < want.length || firstRank === 0) {
      misses.push(`「${q}」（${note}）→ 想要 [${want}]，进了前 ${RECALL_LIMIT} 的是 [${top.map((r) => r.id).join(',')}]`)
    }
  }
  const n = EXAM.length
  const r8 = recallSum / n
  const mrr8 = rrSum / n
  assert.ok(r8 >= FLOOR_R8, `R@8 = ${r8.toFixed(3)} 跌破基线 ${FLOOR_R8}。掉分的题：${misses.join('；')}`)
  assert.ok(mrr8 >= FLOOR_MRR8, `MRR@8 = ${mrr8.toFixed(3)} 跌破基线 ${FLOOR_MRR8}。掉分的题：${misses.join('；')}`)
  // 首考满分只有一次：基线定下之后再想动它，得先说清是夹具动了还是检索动了。
  assert.deepEqual(misses, [], `考卷要全对：${misses.join('；')}`)
})

test('考卷·负题：没有的事一条都不许凑', () => {
  for (const q of NEGATIVES) {
    const { rows } = searchEvents(fixture, q, sit())
    assert.equal(rows.length, 0, `「${q}」账本里没有，检索却给了 ${rows.length} 条`)
  }
})

// ------------------------------------------------------------- 结构题（大夹具上重钉）

test('结构·可及性门槛：同一个泛词，近期翻得到，420 天前的想不起来', () => {
  const { rows } = searchEvents(fixture, '视频', sit())
  const ids = rows.map((r) => r.id)
  assert.ok(ids.includes('u3'), '5 天前的话，泛词也该翻到')
  assert.ok(!ids.includes('m3'), '420 天前的旧账，泛词调不出来（fork.36）——账本里它还在')
})

test('结构·认领压过闲聊：闲聊那条更新，认领的也要排前面（+4 的证据）', () => {
  const { rows } = searchEvents(fixture, '换窗帘', sit())
  const a = rows.findIndex((r) => r.id === 'u13a')
  const b = rows.findIndex((r) => r.id === 'u13b')
  assert.ok(a >= 0 && b >= 0, '两条都该翻到')
  assert.ok(a < b, '认领的必须在前（闲聊那条时间上更新，赢靠的是 +4 不是时间）')
  assert.equal(rows[b].chatOnly, true, '闲聊那条要带着「聊天里说的」标')
})

test('结构·固化加权：固化那条更旧，也要排前面（+3 的证据）', () => {
  const { rows } = searchEvents(fixture, '藤椅', sit({ solidIds: new Set(['s1']) }))
  const a = rows.findIndex((r) => r.id === 's1')
  const b = rows.findIndex((r) => r.id === 's2')
  assert.ok(a >= 0 && b >= 0, '两条都该翻到')
  assert.ok(a < b, '固化的必须在前（s2 时间上更新，赢靠的是 +3 不是时间）')
})

test('结构·新旧同分新者先', () => {
  const { rows } = searchEvents(fixture, '阳台的花', sit())
  const a = rows.findIndex((r) => r.id === 'u14a')
  const b = rows.findIndex((r) => r.id === 'u14b')
  assert.ok(a >= 0 && b >= 0, '两条都该翻到')
  assert.ok(a < b, '同文同源，2 天的在前，200 天的在后（半衰期折算）')
})

test('结构·seen 去重：一条视频三种记账，只留 watched 那条', () => {
  const { rows } = searchEvents(fixture, '海边日落', sit())
  const sea = rows.filter((r) => r.text.includes('《海边日落》'))
  assert.equal(sea.length, 1, `去重后只该剩一条，实际 ${sea.length} 条`)
  assert.equal(sea[0].id, 'w_sea', '留的必须是分量最重的 watched（唯一凭证）')
  assert.match(sea[0].text, /看过画面/, '翻出来要分得开「看过画面」和「只点开过」')
})

test('结构·改口关系：翻到被推翻的话，得看得见她后来的说法（issue #23）', () => {
  // 已知行为（考卷实测发现）：被推翻的话因为**被 revise 引用过**，仍按「被引用过」
  // 拿 90 天半衰期（issue #23 只挡了加分，没挡半衰期），所以它排在改口那句前面。
  // 关系行在，她不会误当它还算数；要不要连半衰期一起挡，值得单独拍板。
  const { rows } = searchEvents(fixture, '养植物', sit())
  const u7 = rows.find((r) => r.id === 'u7')
  assert.ok(u7, '被推翻的话还在账本里，也该翻得到')
  assert.equal(rows.findIndex((r) => r.id === 'u7') < rows.findIndex((r) => r.id === 'u8'), true, '现状：旧说法靠 90 天半衰期排前')
  assert.equal(u7.later?.id, 'u8', '关系行要指出改口那条')
  assert.equal(u7.later?.verdict, 'refuted', 'verdict 要跟着来')
})

test('结构·kind 过滤：只听他说过的话', () => {
  // 已知行为（考卷实测发现）：kind 收窄**连 cue 门槛的候选池一起收窄**——
  // kind:'heard' 时池里只有两条，nidf 掉到 0.37，150 天前的 h3 过不了门槛
  // （needCue≈0.41）被挡下，10 天前的 h4 不在门槛期照常取出。
  // 这是不是理想行为值得单独讨论，考卷先如实钉住现状。
  const heard = searchEvents(fixture, '爬山', sit({ kind: 'heard' }))
  assert.equal(heard.rows.length, 1, `kind 收窄后现状只取近期那条（实际 ${heard.rows.map((r) => r.id).join(',')}）`)
  assert.equal(heard.rows[0].id, 'h4')
  const utt = searchEvents(fixture, '爬山', sit({ kind: 'utterance' }))
  assert.equal(utt.rows.length, 0, 'kind 收窄后，账本里没有也不许从别的类里捞')
})

test('结构·brief 档：每条只给开头，长文截得住', () => {
  const { rows } = searchEvents(fixture, '皮影', sit({ snippet: 40 }))
  for (const r of rows) assert.ok(r.text.length <= 40, `brief 档每条最多 40 字，实际 ${r.text.length}`)
})

test('结构·时间线：不给关键词 = 按时间摆，最新的在最前', () => {
  const { rows, timeline, truncated } = searchEvents(fixture, '', sit())
  assert.equal(timeline, true, '空 query 要走时间线，不装作命中了什么')
  assert.equal(rows[0].id, 'w_sea', '最新的在最前')
  assert.ok(rows.length <= RECALL_LIMIT, `一次最多 ${RECALL_LIMIT} 条`)
  assert.equal(truncated, true, '账本比上限长，回执要带着「这不是全部」')
})

// ------------------------------------------------------------- 真账本的考卷（fish-private 出题，缺席即跳）

/**
 * 合成卷证明的是**算法**，真账本卷证明的是**这份账本上的实际效果**——
 * 5979 行的真实分布（idf 的分母、门槛的边缘、记账形状的杂）合成夹具仿不全。
 * 题目与靶子 id 在 fish-private/ref/recall-exam-real.json（她的原话不进仓），
 * 两样东西缺任何一样就跳：公开 clone、全栈换机都只跑合成卷。
 * 基线：靶子全中 + 负题全空。出题口径见 fish-private/tools/recall-exam-mine.mjs。
 */
test('考卷·真账本：真实事件流上的检索回归（缺席即跳）', async (t) => {
  const specPath = new URL('../../../fish-private/ref/recall-exam-real.json', import.meta.url)
  const ledgerDir = join(homedir(), '.dsh-fish')
  if (!existsSync(specPath)) return t.skip('真账本考题不在（fish-private 缺席）——只跑合成卷')
  if (!existsSync(join(ledgerDir, 'events.jsonl'))) return t.skip('本机没有她的账本——只跑合成卷')

  const spec = JSON.parse(readFileSync(specPath, 'utf8'))
  // 生产同款读取路径（store.js 的 readEvents）：坏行跳过、老事件的 v 字段补齐——
  // 考卷吃的就是她运行时真正读到的那份事件流，不是测试自己另写的第二套解析。
  const { events } = await readEvents(ledgerDir)

  // 真账本用「今天」当 now（考的是现在的她翻得怎样），但关掉抖动：
  // 考卷要的是回归信号，不是今天的状态。门槛边缘的题出题时已避开。
  const sit = { jitter: 0, solidIds: new Set(), days: 0 }
  const misses = []
  for (const { q, id } of spec.positives) {
    const { rows } = searchEvents(events, q, sit)
    if (!rows.slice(0, RECALL_LIMIT).some((r) => r.id === id)) {
      misses.push(`题 ${misses.length + 1}（${q} → ${id}）没进前 ${RECALL_LIMIT}`)
    }
  }
  assert.deepEqual(
    misses,
    [],
    `真账本考卷掉分 ${misses.length}/${spec.positives.length}：${misses.join('；')}。` +
      '若是改了检索，先查是不是回归；若是账本长出了新东西挤掉旧题，按出题脚本重标靶子。',
  )
  for (const q of spec.negatives) {
    const { rows } = searchEvents(events, q, sit)
    assert.equal(rows.length, 0, `真账本负题「${q}」该翻不到，实际 ${rows.length} 条`)
  }
})
