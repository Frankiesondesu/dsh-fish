/**
 * ui.html 的前端脚本真的跑一遍（2026-11-07）。
 *
 * 为什么要有：ui.html 是 500 行无构建的模板脚本，`node --check` 只查语法——
 * 而「引用了还没初始化的 const」这种 **TDZ 运行时错**编译期一声不响（11-07 真踩过：
 * render() 里 gridBusy 在声明前被用，卡片永远画不出来，界面上只剩「连不上管理器」，
 * 因为 render 抛错被 refresh 的 catch 吞了）。
 *
 * 这里用 node:vm + 最小 DOM 桩把整段脚本执行一遍，喂一条假探测数据，
 * 断言卡片真的渲染出来、按钮状态正确。DOM 桩只实现脚本真用到的面。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

function makeEl(id) {
  return {
    id,
    innerHTML: '',
    textContent: '',
    disabled: false,
    dataset: {},
    style: {},
    classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
    addEventListener() {},
    appendChild() {},
    remove() {},
    scrollTo() {},
    scrollHeight: 0,
    scrollTop: 0,
    clientHeight: 0,
  }
}

const SERVICES_FIXTURE = [
  { key: 'dsh', name: 'DSH', tag: '宿主', desc: 'd', warn: '', managed: true, up: true, pid: 1, stale: true, unknownStart: false, staleFile: 'observe.js', startAt: 1 },
  { key: 'viewer', name: '查看器', tag: ':7788', desc: 'd', warn: '', managed: true, up: false, pid: 0, stale: false, unknownStart: false, staleFile: '', startAt: 0 },
  { key: 'asr', name: 'ASR 听写', tag: ':18765', desc: 'd', warn: '', managed: false, up: false, pid: 0, stale: false, unknownStart: false, staleFile: '', startAt: 0 },
]

test('ui.html 脚本可执行：render 真跑通，卡片与待重启按钮都画出来', async () => {
  const html = await readFile(new URL('../ui.html', import.meta.url), 'utf8')
  const code = /<script>([\s\S]*)<\/script>/.exec(html)[1]
  assert.ok(code.includes('function render'), '脚本要抽对')

  const els = new Map()
  const doc = {
    getElementById: (id) => {
      if (!els.has(id)) els.set(id, makeEl(id))
      return els.get(id)
    },
    querySelector: () => makeEl('q'),
    querySelectorAll: () => [],
    createElement: () => makeEl('c'),
    addEventListener() {},
    hidden: false,
    body: makeEl('body'),
  }
  const sandbox = {
    document: doc,
    fetch: async () => ({ ok: true, json: async () => ({ at: Date.now(), busy: '', services: SERVICES_FIXTURE }) }),
    confirm: () => true,
    setInterval: () => 0,
    clearInterval() {},
    setTimeout: () => 0,
    clearTimeout() {},
    requestAnimationFrame: (fn) => fn(),
    console,
  }
  vm.createContext(sandbox)
  // 顶层执行：拿元素、挂监听器、首拉 refresh()（异步）
  vm.runInContext(code, sandbox)
  // 等异步链走完（fetch 桩 + microtask）
  await new Promise((r) => setTimeout(r, 50))

  const grid = els.get('grid')
  assert.match(String(grid.innerHTML), /data-key="dsh"/, 'DSH 卡片要渲染出来')
  assert.match(String(grid.innerHTML), /data-key="asr"/, '只读服务也要显示')
  assert.match(String(grid.innerHTML), /需要重启/, 'stale 的卡片要有待重启标记')

  const btn = els.get('stalebtn')
  assert.match(String(btn.textContent), /重启待重启（1）/, '按钮要带实时数量')
  assert.equal(btn.disabled, false, '有目标时必须可点')
  assert.match(String(els.get('summary').innerHTML), /个待重启/, '摘要也要带上')
})

test('ui.html 脚本：没有待重启时按钮禁用、文案变化', async () => {
  const html = await readFile(new URL('../ui.html', import.meta.url), 'utf8')
  const code = /<script>([\s\S]*)<\/script>/.exec(html)[1]
  const els = new Map()
  const doc = {
    getElementById: (id) => {
      if (!els.has(id)) els.set(id, makeEl(id))
      return els.get(id)
    },
    querySelector: () => makeEl('q'),
    querySelectorAll: () => [],
    createElement: () => makeEl('c'),
    addEventListener() {},
    hidden: false,
    body: makeEl('body'),
  }
  const none = SERVICES_FIXTURE.map((s) => ({ ...s, stale: false }))
  const sandbox = {
    document: doc,
    fetch: async () => ({ ok: true, json: async () => ({ at: Date.now(), busy: '', services: none }) }),
    confirm: () => true,
    setInterval: () => 0,
    clearInterval() {},
    setTimeout: () => 0,
    clearTimeout() {},
    requestAnimationFrame: (fn) => fn(),
    console,
  }
  vm.createContext(sandbox)
  vm.runInContext(code, sandbox)
  await new Promise((r) => setTimeout(r, 50))
  const btn = els.get('stalebtn')
  assert.match(String(btn.textContent), /没有待重启/)
  assert.equal(btn.disabled, true, '没目标时必须禁用')
})

test('ui.html：顶部有「服务 / 记忆管理」两个页签，记忆页默认隐藏（2026-11-17）', async () => {
  const html = await readFile(new URL('../ui.html', import.meta.url), 'utf8')
  assert.match(html, /class="tab[^"]*" data-page="services"/, '要有服务页签')
  assert.match(html, /class="tab" data-page="memory"/, '要有记忆管理页签')
  assert.match(html, /<main class="page" id="page-memory" hidden>/, '记忆页默认隐藏，先进服务页')
  assert.match(html, /id="page-services"/, '服务页要有独立容器')
  assert.match(html, /function showPage/, '要有页签切换函数')
  assert.match(html, /if \(name === 'memory' && !memoryLoaded\)/, '记忆页第一次点开才拉数据')
})

test('记忆面板：一条主线 + 电脑/手机两支流汇入，上传生成主线节点（2026-11-17）', async () => {
  const html = await readFile(new URL('../ui.html', import.meta.url), 'utf8')
  const code = /<script>([\s\S]*)<\/script>/.exec(html)[1]
  const els = new Map()
  const doc = {
    getElementById: (id) => {
      if (!els.has(id)) els.set(id, makeEl(id))
      return els.get(id)
    },
    querySelector: () => makeEl('q'),
    querySelectorAll: () => [],
    createElement: () => makeEl('c'),
    addEventListener() {},
    hidden: false,
    body: makeEl('body'),
  }

  const MEM = {
    at: '2026-11-12T13:00:00.000Z',
    local: {
      dirBytes: 86000000,
      files: 40,
      ledger: { ok: true, lines: 3286, bytes: 1078000, mtime: '2026-11-12T12:02:56.000Z', recent: [{ ts: '2026-11-12T12:02:56.000Z', type: 'talk', text: '他说了句什么' }] },
      lastSync: { decision: 'same', at: '2026-11-12T10:41:27.000Z' },
      fingerprint: { fileAt: '2026-11-12T10:41:27.000Z' },
    },
    cloud: {
      ok: true,
      pkgBytes: 83386240,
      localMain: { sha: '4b0bd08abcdef', at: '2026-11-12T18:41:27+08:00', subject: 'encrypted snapshot 2026-11-12 18:41:27' },
      history: [{ sha: '4b0bd08', at: '2026-11-12T18:41:27+08:00', subject: 'encrypted snapshot 2026-11-12 18:41:27' }],
      // 打包时间与快照只差 27 秒 → 应该连一条虚线
      uploads: [{ at: '2026-11-12T18:41:00+08:00', device: 'pc', ledger: 3286, bytes: 83386240 }],
    },
    phone: { ok: true, lines: 3286, mtime: '2026-11-12T20:02:56+08:00', lastSync: { decision: 'same' } },
    verdict: { kind: 'local-newer', note: '账本在上次备份之后又写过 —— 本机有新记忆还没上去' },
    byDay: [{ day: '2026-11-12', count: 204, lastAt: '2026-11-12T12:02:56.000Z', types: ['meta', 'talk'] }],
  }

  const sandbox = {
    document: doc,
    fetch: async (u) => ({
      ok: true,
      json: async () => (String(u).startsWith('/api/memory') ? MEM : { at: Date.now(), busy: '', services: SERVICES_FIXTURE }),
    }),
    confirm: () => true,
    setInterval: () => 0,
    clearInterval() {},
    setTimeout: () => 0,
    clearTimeout() {},
    requestAnimationFrame: (fn) => fn(),
    console,
  }
  vm.createContext(sandbox)
  vm.runInContext(code, sandbox)
  await new Promise((r) => setTimeout(r, 60))

  const tree = String(els.get('memtree').innerHTML)
  assert.match(tree, /<svg/, '要真的画出 SVG')
  // 新形态：一条主线 + 电脑/手机两条支流（不再是三条平行泳道）
  assert.match(tree, /记忆主线树/, '标题要说这是主线树')
  for (const label of ['电脑', '主线', '手机']) {
    assert.ok(tree.includes(`>${label}</text>`), `缺了主干或支流：${label}`)
  }
  assert.match(tree, /电脑打包/, '电脑支流要有打包节点')
  assert.match(tree, /3286 条/, '打包节点要带条数')
  assert.match(tree, /上传 · 4b0bd08/, '快照是主线上的一个新节点')
  assert.match(tree, /<rect[^>]*rx="2"/, '主线上的上传节点是方块，不是圆点')
  assert.match(tree, /stroke-dasharray/, '支流到主线之间要有汇入曲线')
  assert.match(tree, /汇入主线/, '底部注释要说清汇入口径')

  // 卡片区同样要有数
  assert.match(String(els.get('memlocal').innerHTML), /3286/, '本机卡片要显示条数')
  assert.match(String(els.get('memverdict').innerHTML), /还没上去/, '判定条要照实说')
})

test('记忆面板：手机没探过时不许拿假数据凑数', async () => {
  const html = await readFile(new URL('../ui.html', import.meta.url), 'utf8')
  const code = /<script>([\s\S]*)<\/script>/.exec(html)[1]
  const els = new Map()
  const doc = {
    getElementById: (id) => {
      if (!els.has(id)) els.set(id, makeEl(id))
      return els.get(id)
    },
    querySelector: () => makeEl('q'),
    querySelectorAll: () => [],
    createElement: () => makeEl('c'),
    addEventListener() {},
    hidden: false,
    body: makeEl('body'),
  }
  const MEM = {
    at: '2026-11-12T13:00:00.000Z',
    local: { dirBytes: 1, files: 1, ledger: { ok: true, lines: 10, mtime: '', recent: [] }, lastSync: null, fingerprint: null },
    cloud: { ok: true, pkgBytes: 0, localMain: null, history: [], uploads: [] },
    phone: null,
    verdict: { kind: 'unknown', note: '没有本机备份记录' },
    byDay: [],
  }
  const sandbox = {
    document: doc,
    fetch: async (u) => ({ ok: true, json: async () => (String(u).startsWith('/api/memory') ? MEM : { at: Date.now(), busy: '', services: SERVICES_FIXTURE }) }),
    confirm: () => true,
    setInterval: () => 0,
    clearInterval() {},
    setTimeout: () => 0,
    clearTimeout() {},
    requestAnimationFrame: (fn) => fn(),
    console,
  }
  vm.createContext(sandbox)
  vm.runInContext(code, sandbox)
  await new Promise((r) => setTimeout(r, 60))

  const tree = String(els.get('memtree').innerHTML)
  assert.doesNotMatch(tree, /手机账本/, '没探过就不许编一个手机节点')
  assert.match(tree, /未探测/, '要写明未探测')
})

test('记忆页状态优先分区：结论横幅在最前、指标分主次、时间轴带标题（2026-11-18）', async () => {
  const html = await readFile(new URL('../ui.html', import.meta.url), 'utf8')
  // DOM 顺序：判定横幅必须排在两张主指标卡之前（先结论，再数据）
  const verdictAt = html.indexOf('id="memverdict"')
  const localAt = html.indexOf('id="memlocal"')
  const lastAt = html.indexOf('id="memlast"')
  const treeAt = html.indexOf('id="memtree"')
  assert.ok(verdictAt > 0 && localAt > 0 && lastAt > 0 && treeAt > 0, '四个区块都要在页面上')
  assert.ok(verdictAt < localAt, '状态结论横幅要排在本机/云端指标卡之前')
  assert.ok(localAt < lastAt, '主指标（本机/云端）要排在次级卡（上次同步）之前')
  assert.ok(lastAt < treeAt, '记忆主线树放最后，作为主视觉收尾')

  // 上次同步是次级卡：横向紧凑布局（memlast 类），不再和主卡等大
  assert.match(html, /class="memcard memlast" id="memlast"/, '上次同步要降级成 memlast 次级卡')
  assert.match(html, /\.memgrid\{display:grid; grid-template-columns:1fr 1fr/, '主指标两列并排')
  // 时间轴包了标题框（打开就知道这图是什么）
  assert.match(html, /class="memtreebox"[\s\S]{0,200}id="memtree"/, '时间轴要有标题框包着')
  assert.match(html, /boxtitle">记忆主线树/, '时间轴标题要写清是主线树')

  // 判定条仍是 memverdict（保留 id 与真实文案），但不再是 memcard，且结论包进 mtext
  assert.match(html, /<div class="memverdict" id="memverdict">/, '判定条要升级成独立横幅（去掉 memcard 类）')
  const code = /<script>([\s\S]*)<\/script>/.exec(html)[1]
  assert.match(code, /class="mtext">\$\{esc\(v\.note/, '结论文字要包进 mtext，供横幅放大排版')
  // 慢操作 loading：refreshMemory 在 finally 里清理，按钮类名为 loading
  assert.match(code, /btn\.classList\.add\('loading'\)/, '点慢操作时按钮要进入 loading 态')
  assert.match(code, /finally[\s\S]{0,120}btn\.classList\.remove\('loading'\)/, '无论成功失败都要退出 loading 态')
})

/**
 * 2026-11-18 修的历史 bug：日志面板「收不起来」。
 * 根因不是 toggle 失效，而是收起只隐藏了 <pre>、45px 标题条仍 fixed 在底部遮内容。
 * 现在收起 = 整块 display:none + 右下角胶囊恢复，并且刷新沿用上次状态。
 */
function makeRecordingEl(id, handlers) {
  const base = makeEl(id)
  const cls = new Set()
  base.classList = {
    toggle(c, v) { (v === undefined ? !cls.has(c) : v) ? cls.add(c) : cls.delete(c) },
    add(c) { cls.add(c) }, remove(c) { cls.delete(c) }, contains: (c) => cls.has(c),
  }
  base.addEventListener = (type, fn) => { handlers.set(id + ':' + type, fn) }
  return base
}

async function runUiWith(opts = {}) {
  const html = await readFile(new URL('../ui.html', import.meta.url), 'utf8')
  const code = /<script>([\s\S]*)<\/script>/.exec(html)[1]
  const handlers = new Map()
  const els = new Map()
  const doc = {
    getElementById: (id) => { if (!els.has(id)) els.set(id, makeRecordingEl(id, handlers)); return els.get(id) },
    querySelector: () => makeEl('q'),
    querySelectorAll: () => [],
    createElement: () => makeEl('c'),
    addEventListener() {},
    hidden: false,
    body: makeEl('body'),
  }
  const store = { ...(opts.storage || {}) }
  const sandbox = {
    document: doc,
    fetch: opts.fetch || (async (u) => ({ ok: true, json: async () => (String(u).startsWith('/api/memory') ? opts.memory ?? {} : { at: Date.now(), busy: '', services: SERVICES_FIXTURE }) })),
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v) },
    },
    confirm: () => true,
    setInterval: () => 0, clearInterval() {},
    setTimeout: () => 0, clearTimeout() {},
    requestAnimationFrame: (fn) => fn(),
    console,
  }
  vm.createContext(sandbox)
  vm.runInContext(code, sandbox)
  await new Promise((r) => setTimeout(r, 60))
  return { els, handlers, store }
}

test('日志面板：收起=整块隐藏+胶囊恢复，刷新沿用上次状态（2026-11-18）', async () => {
  const html = await readFile(new URL('../ui.html', import.meta.url), 'utf8')
  // CSS 必须是整块隐藏，不是只藏 pre
  assert.match(html, /\.logpanel\.collapsed\{display:none\}/, '收起要整块隐藏')
  assert.doesNotMatch(html, /\.logpanel\.collapsed pre\{display:none\}/, '不许回到只藏 pre 的旧写法')
  assert.match(html, /id="logpill"/, '要有恢复用的胶囊')

  const { els, handlers, store } = await runUiWith()
  const panel = els.get('logpanel')
  const pill = els.get('logpill')
  assert.equal(panel.classList.contains('collapsed'), false, '默认展开')
  assert.equal(pill.hidden, true, '展开时胶囊不显示')
  handlers.get('logtoggle:click')()
  assert.equal(panel.classList.contains('collapsed'), true, '点收起后整块隐藏')
  assert.equal(pill.hidden, false, '收起后胶囊出现')
  assert.equal(store['fish.logpanel.hidden'], '1', '状态要存起来')
  handlers.get('logpill:click')()
  assert.equal(panel.classList.contains('collapsed'), false, '点胶囊恢复面板')
  assert.equal(pill.hidden, true, '恢复后胶囊消失')
  // 刷新沿用：预置隐藏状态时，脚本加载完就该是收起的
  const again = await runUiWith({ storage: { 'fish.logpanel.hidden': '1' } })
  assert.equal(again.els.get('logpanel').classList.contains('collapsed'), true, '刷新后保持收起')
  assert.equal(again.els.get('logpill').hidden, false)
})

test('记忆页读不到时：卡片与判定都如实说读不到，不拿旧数据冒充现状（2026-11-18）', async () => {
  const { els } = await runUiWith({ memory: { error: '模拟读不到' } })
  assert.match(String(els.get('meminfo').textContent), /读不到/)
  assert.match(String(els.get('memlocal').innerHTML), /读不到/, '本机卡不能留「读取中」或旧数字')
  assert.match(String(els.get('memcloud').innerHTML), /读不到/)
  assert.match(String(els.get('memlast').innerHTML), /读不到/)
  assert.match(String(els.get('memverdict').innerHTML), /读不到当前记忆状态/, '判定条不许再下结论')
  assert.doesNotMatch(String(els.get('memverdict').innerHTML), /账本内容一致/, '读不到时不能显示上次的判定')
  assert.match(String(els.get('memtree').innerHTML), /画不出主线树/)
})
