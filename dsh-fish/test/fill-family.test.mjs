/**
 * fill-family.test.mjs —— 「装了但没放行」那几族能一次补齐（issue #191 方案 C，2026-12-02）
 *
 * 报告人那台机器上装了 dsh-master，21 个 `master_*` 一句都调不动。白名单是**显式放行**
 * 名单，插件升级新加一族工具，就得有人手工把 21 个名字一个个点一遍；不点时她只会答
 * 「这件事我做不到」，用户完全看不出是名单里少了名字。
 *
 * 这里守三条：
 *   1. 每族标题右边有「补齐 N」，N 是**这一族里还没放行**的个数，不是这一族的总数；
 *   2. 点它只往框里**加**名字，已经放行的那几个原样留着（不能变成「改成只放行它们」），
 *      而且只加这台机器上真有的那些（otherList 就是从 /tools 的 known 里筛出来的）；
 *   3. 点名字/补齐都只是起草，回执与说明照旧要求按「保存设置」——不能让她以为点完就生效。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const CLIENT = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')

/** 和 tools-card.test.mjs 同一套极简假 React + 假 fetch（能 setState、能跑 effect、能点按钮）。 */
function mount(routes) {
  const calls = []
  const errors = []
  let hooks = []
  let hi = 0
  let queue = []
  let dirty = false
  const same = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => Object.is(x, b[i]))
  const React = {
    createElement(type, props, ...children) {
      return { type, props: { ...(props || {}), children: children.flat(Infinity) } }
    },
    useState(init) {
      const i = hi++
      if (!(i in hooks)) hooks[i] = { v: typeof init === 'function' ? init() : init }
      const slot = hooks[i]
      return [slot.v, (nv) => {
        const val = typeof nv === 'function' ? nv(slot.v) : nv
        if (!Object.is(val, slot.v)) { slot.v = val; dirty = true }
      }]
    },
    useRef(init) {
      const i = hi++
      if (!(i in hooks)) hooks[i] = { current: init }
      return hooks[i]
    },
    useCallback(fn, deps) {
      const i = hi++
      const s = hooks[i]
      if (s && same(s.deps, deps)) return s.fn
      hooks[i] = { fn, deps }
      return fn
    },
    useMemo(fn, deps) {
      const i = hi++
      const s = hooks[i]
      if (s && same(s.deps, deps)) return s.value
      const value = fn()
      hooks[i] = { value, deps }
      return value
    },
    useEffect(fn, deps) {
      const i = hi++
      const s = hooks[i]
      if (s && deps && same(s.deps, deps)) return
      hooks[i] = { deps, cleanup: s?.cleanup }
      queue.push(() => {
        const slot = hooks[i]
        if (slot.cleanup) { try { slot.cleanup() } catch { /* ignore */ } }
        const c = fn()
        slot.cleanup = typeof c === 'function' ? c : null
      })
    },
  }
  async function fakeFetch(url, opts = {}) {
    const method = String(opts.method || 'GET').toUpperCase()
    const u = new URL(String(url), 'http://x')
    const path = u.pathname.replace(/^\/dsh-fish/, '')
    const body = opts.body ? JSON.parse(opts.body) : null
    calls.push({ method, path, body })
    const h = routes[`${method} ${path}`] ?? routes[path]
    let res = { status: 404, body: { error: 'no route' } }
    if (typeof h === 'function') res = await h({ method, path, body })
    else if (h) res = h
    const status = res.status ?? 200
    return { ok: status >= 200 && status < 300, status, json: async () => res.body ?? {} }
  }
  const sandbox = {
    window: {
      confirm: () => true,
      addEventListener() {},
      removeEventListener() {},
      location: { href: '' },
      Notification: { permission: 'default', requestPermission: async () => 'default' },
    },
    document: {
      head: { appendChild() {} },
      querySelector() { return null },
      createElement() { return { setAttribute() {}, click() {}, style: {} } },
      visibilityState: 'visible',
    },
    navigator: { clipboard: { writeText: async () => {} } },
    fetch: fakeFetch,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    URL,
    console,
  }
  sandbox.globalThis = sandbox
  sandbox.window.__ModuleLoader__ = { load: (def) => { sandbox.__def = def } }
  vm.createContext(sandbox)
  vm.runInContext(CLIENT, sandbox, { filename: 'client.js' })
  const mod = sandbox.__def.factory((name) => {
    if (name === 'react') return React
    throw new Error(`unexpected require: ${name}`)
  })
  let tree = null
  const render = () => {
    hi = 0
    try { tree = mod.FishSection() } catch (e) { errors.push(`render threw: ${e?.message ?? e}`); tree = null }
  }
  async function settle(rounds = 60) {
    for (let k = 0; k < rounds; k++) {
      dirty = false
      render()
      const q = queue
      queue = []
      for (const f of q) { try { f() } catch (e) { errors.push(`effect threw: ${e.message}`) } }
      await new Promise((r) => setTimeout(r, 5))
      if (!dirty && !queue.length) {
        await new Promise((r) => setTimeout(r, 20))
        if (!dirty) break
      }
    }
    return tree
  }
  const textsOf = (node, out = []) => {
    if (node == null || node === false || node === true) return out
    if (typeof node === 'string' || typeof node === 'number') { out.push(String(node)); return out }
    if (Array.isArray(node)) { for (const n of node) textsOf(n, out); return out }
    for (const c of node.props?.children || []) textsOf(c, out)
    return out
  }
  const textOf = (node) => textsOf(node, []).join('')
  const find = (pred, node = tree, out = []) => {
    if (!node || typeof node !== 'object') return out
    if (Array.isArray(node)) { for (const n of node) find(pred, n, out); return out }
    if (pred(node)) out.push(node)
    for (const c of node.props?.children || []) find(pred, c, out)
    return out
  }
  async function click(label, within) {
    const btn = find((n) => n.type === 'button' && textOf(n).includes(label), within ?? tree)[0]
    assert.ok(btn, `找不到按钮：${label}`)
    await btn.props.onClick?.({ preventDefault() {} })
    return settle()
  }
  return { settle, click, find, textOf, texts: () => textsOf(tree, []), calls, errors, get tree() { return tree } }
}

const HER = ['growth_commit', 'her_recall', 'her_diary', 'her_leave', 'her_note', 'ask_owner', 'her_dream', 'her_say', 'read_image']

function routesFor({ allow = [], known = null } = {}) {
  const st = {
    day: 3,
    stage: 1,
    stageName: '信任',
    counts: { total: 5, meta: 2, utterance: 1, chat: 0, revise: 0, refusal: 0, reunion: 0 },
    config: { tools: { restrict: true, allow }, memory: {}, diary: {}, daily: {}, dream: { enabled: true } },
  }
  return {
    'GET /state': { body: st },
    'GET /config': { body: { config: st.config } },
    'GET /tools': {
      body: {
        ok: true,
        known: known ?? [...HER, 'web_search', 'master_search', 'master_fetch', 'master_crawl'],
        ownLayer: [],
        blocked: [],
        herTools: HER,
        herSceneTools: [],
      },
    },
    'POST /config': ({ body }) => ({ body: { ok: true, config: { ...st.config, ...body } } }),
    'GET /beliefs': { body: {} },
    'GET /diary': { body: {} },
    'GET /browse': { body: {} },
  }
}

const toolsCard = (H) => H.find((n) => n.props?.className === 'card' && H.textOf(n).includes('她能用的工具'))[0]
const allowInput = (H) => H.find((n) => n.type === 'input' && String(n.props.placeholder || '').startsWith('例如：web_search'), toolsCard(H))[0]
const noErrors = (H) => assert.deepEqual(H.errors.filter((e) => e.startsWith('render threw')), [])

/** 打开「插件」页 → 摊开「这台机器上还有这些」那层。 */
async function openOthers(H) {
  await H.settle()
  await H.click('插件')
  await H.click('这台机器上还有这些', toolsCard(H))
}

test('族标题右边挂着「补齐 N」，N 是这一族还没放行的个数', async () => {
  // master_* 三个都没放行 → 这一族该显示「补齐 3」；web_search 单独一个进「零散」。
  const H = mount(routesFor({ allow: [] }))
  await openOthers(H)
  const card = toolsCard(H)
  const fills = H.find((n) => n.type === 'button' && n.props?.className === 'famfill', card)
  const texts = fills.map((n) => H.textOf(n))
  assert.ok(texts.includes('补齐 3'), `master 那一族该显示补齐 3：${JSON.stringify(texts)}`)
  noErrors(H)
})

test('已经放行一部分时，「补齐 N」只数没放行的那些', async () => {
  const H = mount(routesFor({ allow: ['master_search'] }))
  await openOthers(H)
  const card = toolsCard(H)
  const texts = H.find((n) => n.type === 'button' && n.props?.className === 'famfill', card).map((n) => H.textOf(n))
  assert.ok(texts.includes('补齐 2'), `放行了一个，剩下两个：${JSON.stringify(texts)}`)
  assert.ok(!texts.includes('补齐 3'), '不能把已经放行的也算进去')
})

test('点「补齐 N」只往框里加名字，不动已经放行的那些', async () => {
  const H = mount(routesFor({ allow: ['master_search', 'web_search'] }))
  await openOthers(H)
  const card = toolsCard(H)
  const btn = H.find((n) => n.type === 'button' && H.textOf(n) === '补齐 2', card)[0]
  assert.ok(btn, '前提：这一族有补齐按钮')
  await btn.props.onClick({ preventDefault() {} })
  await H.settle()

  const value = H.find((n) => n.type === 'input' && String(n.props.placeholder || '').startsWith('例如：web_search'), toolsCard(H))[0].props.value
  const names = String(value).split(',').map((s) => s.trim()).filter(Boolean)
  assert.ok(names.includes('master_search'), `已经放行的要留着：${value}`)
  assert.ok(names.includes('web_search'), `别的族里的也要留着：${value}`)
  assert.ok(names.includes('master_fetch') && names.includes('master_crawl'), `这一族没放行的要补进来：${value}`)
  assert.equal(names.filter((n) => n === 'master_search').length, 1, '不能重复写同一个名字')
})

test('「全部补齐」把整块的没放行名字一次填进去', async () => {
  const H = mount(routesFor({ allow: ['master_search'] }))
  await openOthers(H)
  const card = toolsCard(H)
  const all = H.find((n) => n.type === 'button' && H.textOf(n).startsWith('全部补齐'), card)[0]
  assert.ok(all, '整块那一行要有「全部补齐」')
  await all.props.onClick({ preventDefault() {} })
  await H.settle()

  const value = H.find((n) => n.type === 'input' && String(n.props.placeholder || '').startsWith('例如：web_search'), toolsCard(H))[0].props.value
  const names = String(value).split(',').map((s) => s.trim()).filter(Boolean)
  for (const n of ['master_search', 'master_fetch', 'master_crawl', 'web_search']) {
    assert.ok(names.includes(n), `${n} 该在框里：${value}`)
  }
  // 她自己的那几件不在这块里，别被顺手塞进去
  assert.ok(!names.includes('her_say'), `她自己的工具不归这块补：${value}`)
})

test('补齐只是起草：说明照旧要求按「保存设置」，不能说点完就生效', async () => {
  const H = mount(routesFor({ allow: [] }))
  await openOthers(H)
  const card = toolsCard(H)
  const btn = H.find((n) => n.type === 'button' && H.textOf(n) === '补齐 3', card)[0]
  await btn.props.onClick({ preventDefault() {} })
  await H.settle()

  const texts = H.texts()
  assert.ok(texts.some((t) => t.includes('还没生效') && t.includes('保存设置')), `说明块要还在：${JSON.stringify(texts.filter((t) => t.includes('保存')))}`)
  const posts = H.calls.filter((c) => c.method === 'POST' && c.path === '/config')
  assert.deepEqual(posts, [], '补齐不该自己发保存请求，要等他按「保存设置」')
})

test('没有可补的名字时，那一行不挂按钮（不摆一颗点了没反应的按钮）', async () => {
  const H = mount(routesFor({ allow: ['master_search', 'master_fetch', 'master_crawl', 'web_search'] }))
  await openOthers(H)
  const card = toolsCard(H)
  const fills = H.find((n) => n.type === 'button' && n.props?.className === 'famfill', card)
  assert.deepEqual(fills.map((n) => H.textOf(n)), [], '全放行了就不该有补齐按钮')
})
