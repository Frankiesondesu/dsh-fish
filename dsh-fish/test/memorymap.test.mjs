// 记忆图这一页（2026-11-26）：它是一段 base64 内嵌的 HTML，页面自己跑脚本。
// 这两类错都不会报错、只会「点了没反应」，所以只能在字符串层面盯：
//   ① 模板里主脚本收尾之后多一个游离的 </script>（旧补丁留下的），浏览器提前关掉主脚本，
//      后面整段变成正文文本——点「体检」既不切页签也不抛异常；
//   ② 搜索框或页签的标记被哪次重打补丁弄丢。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { MEMORY_MAP_HTML_B64 } from '../lib/memorymap-html.js'
import { renderMemoryMapHtml, herNameOf, scriptJson, buildViewData } from '../lib/memorymap.js'

const template = () => Buffer.from(MEMORY_MAP_HTML_B64, 'base64').toString('utf8')

test('星图数据：十五万条事件保留全部有效时间刻度，最早时间不受记录顺序影响', () => {
  const now = Date.parse('2026-12-04T00:00:00Z')
  const first = Date.parse('2026-11-01T00:00:00Z')
  const events = Array.from({ length: 150_000 }, (_, i) => ({
    id: `m${i}`, type: 'meta', ts: '2026-12-02T00:00:00Z',
  }))
  events[0].ts = 'invalid'
  events.at(-1).ts = new Date(first).toISOString()
  const view = buildViewData(Object.freeze(events), {}, [], now)
  assert.equal(view.meta.t0, first)
  assert.equal(view.meta.t1, now)
  assert.equal(view.meta.ticks.length, 149_999)
  assert.equal(view.meta.ticks.at(-1), first)
  assert.deepEqual(view.nodes, [])
  const empty = buildViewData([], {}, [], now)
  assert.deepEqual(empty.meta, { t0: now, t1: now, counts: {} })
})

test('记忆图模板：两个页签、体检那一栏、顶上那颗搜索框都在', () => {
  const h = template()
  assert.match(h, /<div id="tabs">/, '缺页签容器 #tabs')
  assert.match(h, /data-v="health"/, '缺「体检」页签')
  assert.match(h, /<div id="healthpane">/, '缺体检那一栏 #healthpane')
  assert.match(h, /id="hgroups"/, '缺体检上层那三组')
  assert.match(h, /id="hstats"/, '缺体检下层那些数')
  assert.match(h, /id="mfindq"/, '缺顶上那颗搜索框')
  assert.equal((h.match(/__TABS_WIRED__/g) || []).length, 1, '__TABS_WIRED__ 该有且只有一处')
  assert.equal((h.match(/__SEARCH_WIRED__/g) || []).length, 1, '__SEARCH_WIRED__ 该有且只有一处')
})

test('记忆图模板：script 开与合一样多（多一个就把后面的脚本变成正文）', () => {
  const h = template()
  const open = (h.match(/<script\b/g) || []).length
  const close = (h.match(/<\/script>/g) || []).length
  assert.equal(open, close, `有 ${open} 个 <script 但 ${close} 个 </script>，多出来的会提前收尾`)
})

test('renderMemoryMapHtml：没有事件也给得出一页，数据内联、不外链 view.js', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fish-map-'))
  try {
    const out = await renderMemoryMapHtml(root)
    assert.ok(out.includes('window.__VIEW__='), '页面里没有 __VIEW__ 数据')
    assert.ok(out.includes('window.__HEALTH__='), '页面里没有 __HEALTH__ 数据')
    assert.ok(!out.includes('<script src="view.js"></script>'), '还留着外链 view.js')
    assert.match(out, /id="mfindq"/, '内联数据那一步把搜索框弄丢了')
    assert.equal((out.match(/<script\b/g) || []).length, (out.match(/<\/script>/g) || []).length, '内联之后 script 开合对不上')
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

test('内联数据里出现 </script> 也不会把页面切断（2026-11-27）', () => {
  // 这一段是她可能真的会记下来的东西：B 站评论、群里别人说的话都可能是这种字。
  // JSON.stringify 不转义 `<`，以前这行会被当成 <script> 的收尾，后面的 onerror 直接执行。
  const evil = '</script><img src=x onerror=alert(1)>'
  const s = scriptJson({ text: evil, line: 'a\u2028b' })
  assert.ok(!s.includes('</script>'), '还留着能闭合标签的 </script>')
  assert.ok(!s.includes('<'), '还留着裸的 <')
  assert.ok(!s.includes('\u2028'), '还留着行分隔符（老引擎里会当换行）')
  // 转义之后必须还能被 JS 读回原样
  assert.equal(JSON.parse(s).text, evil)
  assert.equal(JSON.parse(s).line, 'a\u2028b')
})

// 名字（2026-11-27）：她自己的名字从事件流里取；取不到就留空，页面只写「记忆星图」。
// 绝不能拿 model.name 顶上——那是「她怎么称呼他」（他的称呼），不是她的名字。
test('她的名字从「他给我起了名字：X」里取', () => {
  assert.equal(herNameOf([{ text: '他给我起了名字：大肥鱼。他说我不是一个东西。' }]), '大肥鱼')
})

test('她自己的说法也认：以后叫我 X / 我想叫做「X」，语气词要去掉', () => {
  assert.equal(herNameOf([{ text: '以后就叫我阿辰吧' }]), '阿辰')
  assert.equal(herNameOf([{ text: '我想叫做「小满」' }]), '小满')
})

test('没写过名字就留空，不从别处兜底', () => {
  assert.equal(herNameOf([]), '')
  assert.equal(herNameOf([{ text: '今天天气不错' }]), '')
  assert.equal(herNameOf([{ text: '他给了我一块糖' }]), '')
})

test('写过多次时取最后一次', () => {
  assert.equal(herNameOf([
    { text: '他给我起了名字：旧名。' },
    { text: '以后就叫我新名' },
  ]), '新名')
})

// 2026-12-01（用户 m01252）：星图上不再预设「主人」——她怎么叫{T}，那个点就写什么。
test('星图上主人那个点写她叫他的名字，还没称呼时写「你」', async () => {
  const { buildViewData } = await import('../lib/memorymap.js')
  const at = '2026-11-01T10:00:00.000Z'
  const events = [{ id: 'e1', type: 'heard', ts: at, text: '在。', who: { id: 'owner', name: '' } }]
  const base = { beliefs: [], beliefsHistory: [], ranked: [], solid: [], voices: [], growthDays: 30 }
  const named = buildViewData(events, { ...base, people: [{ id: 'owner', name: '阿辰', judgmentIds: [] }] }, [], Date.parse(at) + 86400000)
  assert.equal(named.nodes.find((n) => n.id === 'person:owner').text, '阿辰')
  const blank = buildViewData(events, { ...base, people: [{ id: 'owner', name: '', judgmentIds: [] }] }, [], Date.parse(at) + 86400000)
  assert.equal(blank.nodes.find((n) => n.id === 'person:owner').text, '你')
})

// 2026-12-01（用户 m01484）：听来的话要连到说话的人——以前 `heard` 只是带一行 `from`
// 的孤立点，图上看不出她在谁名下听到的。
test('星图：听来的话连到说话的人（2026-12-01）', async () => {
  const { buildViewData } = await import('../lib/memorymap.js')
  const at = '2026-11-01T10:00:00.000Z'
  const events = [
    { id: 'e1', type: 'heard', ts: at, text: '老王说他不熬夜。', who: { id: 'p_wang01', name: '老王' } },
  ]
  const base = { beliefs: [], beliefsHistory: [], ranked: [], solid: [], voices: [], growthDays: 30 }
  const v = buildViewData(events, { ...base, people: [{ id: 'p_wang01', name: '老王', judgmentIds: [] }] }, [], Date.parse(at) + 86400000)
  const e = (v.edges || []).find((x) => x.kind === 'hearsay')
  assert.ok(e, '有一条叫 hearsay 的边')
  assert.equal(e.a, 'e1')
  assert.equal(e.b, 'person:p_wang01')
})

// 2026-12-03（外部报告）：`buildStances` 输出的是 `members`，视图层却读 `s.group`，
// 真机上立场节点全是孤点、卫星边一条都没有。两个字段都认，`members` 为准。
test('星图：立场成员读 members（不是 group），卫星边要出来', async () => {
  const { buildViewData } = await import('../lib/memorymap.js')
  const at = '2026-11-01T10:00:00.000Z'
  const events = [{ id: 'e1', type: 'utterance', ts: at, text: '他嘴硬。' }]
  const base = { beliefs: [], beliefsHistory: [{ id: 'b1', text: '他嘴硬', since: at, status: 'active' }], ranked: [{ id: 'b1' }], solid: [], voices: [], growthDays: 30 }
  const stances = [{ key: 'k1', text: '他嘴硬心软', members: ['b1'], since: at }]
  const v = buildViewData(events, { ...base, people: [] }, stances, Date.parse(at) + 86400000)
  const stance = v.nodes.find((n) => n.kind === 'stance')
  assert.deepEqual(stance.group, ['b1'], '立场节点自己也要带上成员')
  const edge = (v.edges || []).find((x) => x.kind === 'stance')
  assert.ok(edge, '立场到判断的边要出来')
  assert.deepEqual([edge.a, edge.b].sort(), ['b1', 'stance:k1'].sort())
})

// 2026-12-03（外部报告）：`model.name` 可能是低置信截出来的单字（真机上是「用」），
// 直接印就等于把她对他的称呼写歪；显示层拿不出手就退回「你」。
test('星图：单字残段不算称呼，主人那个点退回「你」', async () => {
  const { buildViewData } = await import('../lib/memorymap.js')
  const at = '2026-11-01T10:00:00.000Z'
  const events = [{ id: 'e1', type: 'heard', ts: at, text: '在。', who: { id: 'owner', name: '' } }]
  const base = { beliefs: [], beliefsHistory: [], ranked: [], solid: [], voices: [], growthDays: 30 }
  const v = buildViewData(events, { ...base, people: [{ id: 'owner', name: '用', judgmentIds: [] }] }, [], Date.parse(at) + 86400000)
  assert.equal(v.nodes.find((n) => n.id === 'person:owner').text, '你')
})

// 2026-12-03（外部报告）：同一件事说了两遍（相似度 ≥0.9），图上不再并排长两个点。
// 只并视图，不动派生：`mentions` 累加，被并掉的 id 留在 `mergedIds` 里。
test('星图：同一件事说了两遍，并成一个点，次数累加', async () => {
  const { buildViewData } = await import('../lib/memorymap.js')
  const at = '2026-11-01T10:00:00.000Z'
  const events = [{ id: 'e1', type: 'utterance', ts: at, text: '他嘴硬。' }]
  const base = {
    beliefs: [], solid: [], voices: [], growthDays: 30,
    beliefsHistory: [
      { id: 'b1', text: '他其实不喜欢被夸', since: at, status: 'active' },
      { id: 'b2', text: '他其实不喜欢被夸。', since: '2026-11-05T10:00:00.000Z', status: 'active' },
    ],
    ranked: [{ id: 'b1', mentions: 3, verified: 1 }, { id: 'b2', mentions: 4, verified: 0 }],
    people: [],
  }
  const v = buildViewData(events, base, [], Date.parse(at) + 10 * 86400000)
  const beliefs = v.nodes.filter((n) => n.kind === 'belief')
  assert.equal(beliefs.length, 1, '两条相同的话只长一个点')
  assert.equal(beliefs[0].id, 'b1', '最早那条当代表')
  assert.equal(beliefs[0].merged, 2)
  assert.deepEqual(beliefs[0].mergedIds, ['b1', 'b2'])
  assert.equal(beliefs[0].mentions, 7, '两边的 mentions 加起来')
  assert.equal(beliefs[0].verified, 1)
  assert.equal(v.meta.counts.merged, 1)
  assert.equal(v.tracks.length, 1, '下面的曲线也跟着并了，不会多画一条重复线')
})

// 2026-12-03（星图联调）：`voice` 事件带谁说的，星图上却只按 bvid 连到视频——
// 评论区里别人的话连不到人，「认识人的记忆点」就少了一半。现在两样都连。
test('星图：评论区里的话也连到说这话的人（2026-12-03）', async () => {
  const { buildViewData } = await import('../lib/memorymap.js')
  const { deriveSelf } = await import('../lib/derive.js')
  const at = '2026-11-01T10:00:00.000Z'
  const events = [
    { id: 'v1', type: 'voice', ts: at, text: '这插件离谱。', who: { id: 'bili:9', name: '网友B' } },
    { id: 'u1', type: 'utterance', ts: at, text: '他嘴硬。' },
  ]
  const model = deriveSelf(events, { growthDays: 30 })
  const v = buildViewData(events, model, [], Date.parse(at) + 86400000)
  const node = v.nodes.find((n) => n.id === 'v1')
  assert.equal(node.from, '网友B')
  const e = (v.edges || []).find((x) => x.kind === 'hearsay' && (x.a === 'v1' || x.b === 'v1'))
  assert.ok(e, '评论区的话有一条连到人的边')
  const other = e.a === 'v1' ? e.b : e.a
  assert.equal(other, 'person:bili:9')
})
