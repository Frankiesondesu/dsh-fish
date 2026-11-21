/**
 * viewer 页面内嵌脚本的守卫（2026-11-07）。
 *
 * 为什么要有：viewer.mjs 的 PAGE 是模板字符串，`node --check viewer.mjs` 只查外层，
 * 里面的 JS 语法错了它一声不响——页面打开就是「读取中」永远转下去（11-07 真踩了两次：
 * observe 块一次、said 块一次，都是多一个右括号）。这条测试把模板里的 <script>
 * 抽出来真编译一遍，语法错在测试期就炸。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('PAGE 内嵌脚本必须能编译（模板字符串 node --check 管不到它）', async () => {
  const src = await readFile(new URL('../viewer.mjs', import.meta.url), 'utf8')
  const page = /const PAGE = String\.raw`([\s\S]*)`\n/.exec(src)
  assert.ok(page, 'viewer.mjs 里要能找到 PAGE 模板（它挪位置了就改这条）')
  const code = /<script>([\s\S]*)<\/script>/.exec(page[1])
  assert.ok(code, 'PAGE 里要能找到 <script>')
  assert.ok(code[1].includes('function render'), '抽出来的得是渲染脚本本体')
  // 真编译：语法错当场抛
  new Function(code[1])
})

/** 页面脚本真用到的 DOM 面（够 render 跑一遍即可）。 */
function makeEl(id) {
  return {
    id,
    innerHTML: '',
    textContent: '',
    disabled: false,
    dataset: {},
    style: {},
    value: '',
    checked: false,
    classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
    addEventListener() {},
    appendChild() {},
    remove() {},
    scrollIntoView() {},
    scrollTo() {},
    scrollHeight: 0,
    scrollTop: 0,
    clientHeight: 0,
    closest: () => null,
    onclick: null,
    oninput: null,
    onchange: null,
  }
}

test('PAGE 脚本可执行：首拉数据后 tabs 与默认页真渲染出来', async () => {
  const src = await readFile(new URL('../viewer.mjs', import.meta.url), 'utf8')
  const page = /const PAGE = String\.raw`([\s\S]*)`\n/.exec(src)[1]
  const code = /<script>([\s\S]*)<\/script>/.exec(page)[1]

  const els = new Map()
  const doc = {
    getElementById: (id) => {
      if (!els.has(id)) els.set(id, makeEl(id))
      return els.get(id)
    },
    querySelectorAll: () => [],
    createElement: () => makeEl('c'),
    addEventListener() {},
    hidden: false,
    body: makeEl('body'),
  }
  const vm = await import('node:vm')
  const sandbox = {
    document: doc,
    fetch: async (url) => {
      if (String(url).includes('/api/data')) {
        return {
          ok: true,
          json: async () => ({
            now: Date.now(),
            home: { turns: 3 },
            config: {},
            sessions: [],
            model: { day: 6, stage: 1, beliefs: [], needs: {} },
            events: [],
            actions: [],
            spoken: [{ at: Date.now(), turn: 1, text: '窗口里说的' }],
            qqSaid: [{ at: Date.now() - 1000, id: 'ev_1', text: 'QQ 上说的' }],
            userSaid: [],
          }),
        }
      }
      return { ok: true, json: async () => ({}) }
    },
    setInterval: () => 0,
    clearInterval() {},
    setTimeout: () => 0,
    clearTimeout() {},
    Audio: function () { this.play = () => {} },
    console,
  }
  vm.createContext(sandbox)
  vm.runInContext(code, sandbox)
  await new Promise((r) => setTimeout(r, 50))

  const tabs = els.get('tabs')
  assert.match(String(tabs.innerHTML), /她说的话/, 'tab 栏要渲染出来')
  assert.match(String(tabs.innerHTML), /观测台/, '新四页的 tab 也要在')
  assert.match(String(els.get('main').innerHTML), /三种需要/, '默认页（人格数据）要画出来')
})

test('「她说的话」页签：用服务端下发的 D.said 渲染，页面里不许出现 mergeSaid 调用', async () => {
  // 2026-11-18 真 bug：mergeSaid 只在 Node 侧 said.mjs 里，页面脚本直接调用它
  // → 一点这个页签就 ReferenceError（和 11-09 deriveSelfCached 事故同一类）。
  // 修法是服务端算好 said 字段；这里钉住两条：页面别再调、有数据能渲染。
  const src = await readFile(new URL('../viewer.mjs', import.meta.url), 'utf8')
  const page = /const PAGE = String\.raw`([\s\S]*)`\n/.exec(src)[1]
  const code = /<script>([\s\S]*)<\/script>/.exec(page)[1]
  assert.doesNotMatch(code, /mergeSaid\s*\(/, '页面脚本里没有 mergeSaid 这个函数，不许直接调用')
  // 服务端必须真的下发 said（buildData 里合并）
  assert.match(src, /said:\s*mergeSaid\(spoke,\s*qq\)/, 'buildData 要在服务端算好 said')

  const els = new Map()
  const doc = {
    getElementById: (id) => { if (!els.has(id)) els.set(id, makeEl(id)); return els.get(id) },
    querySelectorAll: () => [],
    createElement: () => makeEl('c'),
    addEventListener() {},
    hidden: false,
    body: makeEl('body'),
  }
  const sandbox = {
    document: doc,
    fetch: async () => ({
      ok: true,
      json: async () => ({
        now: Date.now(), home: { turns: 1 }, config: {}, sessions: [],
        model: { day: 2, stage: 1, beliefs: [], needs: {} },
        actions: [], spoken: [], qqSaid: [], userSaid: [],
        said: [
          { at: Date.now(), where: 'qq', text: 'QQ 上说的那句' },
          { at: Date.now() - 1000, where: 'desk', turn: 2, text: '窗口里说的那句' },
        ],
      }),
    }),
    setInterval: () => 0, clearInterval() {},
    setTimeout: () => 0, clearTimeout() {},
    Audio: function () { this.play = () => {} },
    console,
  }
  const vm = await import('node:vm')
  vm.createContext(sandbox)
  vm.runInContext(code, sandbox)
  await new Promise((r) => setTimeout(r, 60))
  // 真切到 said 页签：render() 无参、读模块级 tab，所以先设 tab 再渲染
  vm.runInContext("tab = 'said'; render()", sandbox)
  const html = String(els.get('main').innerHTML)
  assert.match(html, /QQ 上说的那句/, 'QQ 那一路要显示')
  assert.match(html, /窗口里说的那句/, '窗口正文那一路要显示')
  assert.match(html, /2 条（含发到 QQ 的）/, '条数按合并后的算')
})

/** 从 PAGE 里抽 <script> 的公共小工具（下面两条守卫都要用）。 */
async function pageCode() {
  const src = await readFile(new URL('../viewer.mjs', import.meta.url), 'utf8')
  const page = /const PAGE = String\.raw`([\s\S]*)`\n/.exec(src)
  assert.ok(page, 'viewer.mjs 里要能找到 PAGE 模板')
  const code = /<script>([\s\S]*)<\/script>/.exec(page[1])
  assert.ok(code, 'PAGE 里要能找到 <script>')
  return code[1]
}

test('顶栏折叠：TAB_GROUPS 恰好覆盖 TABS 全部页签（不重不漏）', async () => {
  const code = await pageCode()
  const tm = /const TABS = (\[[\s\S]*?\]);/.exec(code)
  const gm = /const TAB_GROUPS = (\[[\s\S]*?\n\]);/.exec(code)
  assert.ok(tm && gm, 'PAGE 脚本里要能找到 TABS 与 TAB_GROUPS')
  const tabs = new Function('return ' + tm[1])()
  const groups = new Function('return ' + gm[1])()
  const flat = groups.flatMap(([, ks]) => ks)
  assert.equal(flat.length, tabs.length, '分组里的页签数要和 TABS 一致')
  assert.deepEqual([...new Set(flat)].sort(), tabs.map(([k]) => k).sort(), '每个页签恰好出现一次')
  assert.ok(groups.every(([name, ks]) => name && ks.length), '每组要有名字和至少一个页签')
})

test('设置页：config.json 缺键时回退到插件默认值（防新开关被误关）', async () => {
  const code = await pageCode()
  const fm = /function fieldHTML\(s\)\{[\s\S]*?\n\}/.exec(code)
  assert.ok(fm, 'PAGE 脚本里要能找到 fieldHTML')
  // 把 fieldHTML 依赖的几个小工具用同名桩注入；CFG 故意缺 bili.enabled，
  // DEFS 里它是 true —— 缺键时 checkbox 必须是选中，否则用户一保存就把 B 站关了。
  const make = new Function(`
    const getIn = (o,p) => p.split('.').reduce((a,k)=>(a==null?undefined:a[k]),o);
    const esc = s => String(s??'');
    const fid = k => 'f_'+k;
    const UNIT = {};
    let CFG = {}, DEFS = { bili: { enabled: true } };
    ${fm[0]}
    return s => fieldHTML(s);
  `)
  const html = make()({ key: 'bili.enabled', kind: 'bool', label: '她能自己上 B 站', group: 'B 站总闸' })
  assert.match(html, /checked/, '缺键时 bool 要跟随默认 true，不能显示成关')
})

test('设置页：TTS 音色下拉能渲染，当前值选中，未知值补一项不静默丢（2026-11-18）', async () => {
  const code = await pageCode()
  const fm = /function fieldHTML\(s\)\{[\s\S]*?\n\}/.exec(code)
  const mk = new Function(`
    const getIn = (o,p) => p.split('.').reduce((a,k)=>(a==null?undefined:a[k]),o);
    const esc = s => String(s??'');
    const fid = k => 'f_'+k;
    const UNIT = {};
    let CFG = { tts: { voice: 'zh-CN-YunxiNeural' } }, DEFS = {};
    ${fm[0]}
    return s => fieldHTML(s);
  `)
  const s = { key: 'tts.voice', kind: 'select', label: '音色', group: '她的声音',
    options: [['zh-CN-YunxiNeural', '云希'], ['zh-CN-XiaoxiaoNeural', '晓晓']] }
  const html = mk()(s)
  assert.match(html, /<select[^>]*data-key="tts.voice"[^>]*data-kind="select"/, '要画成 select')
  assert.match(html, /value="zh-CN-YunxiNeural" selected>云希/, '当前音色要选中')
  assert.match(html, /晓晓/, '候选都要列出来')
  assert.doesNotMatch(html, /（未设）/, '当前值在候选里时不该补「未设」项')
  // 未知音色（老配置/手填）：必须补一项显示原值，否则保存时静默变成第一个候选
  {
    const mk2 = new Function(`
      const getIn = (o,p) => p.split('.').reduce((a,k)=>(a==null?undefined:a[k]),o);
      const esc = s => String(s??'');
      const fid = k => 'f_'+k;
      const UNIT = {};
      let CFG = { tts: { voice: 'zh-CN-CustomNeural' } }, DEFS = {};
      ${fm[0]}
      return s => fieldHTML(s);
    `)
    const h2 = mk2()(s)
    assert.match(h2, /value="zh-CN-CustomNeural" selected/, '未知音色要作为选中项保留')
  }
})

test('collect：select 当字符串收集，不当数字（否则音色会变 NaN 被丢）', async () => {
  const code = await pageCode()
  const cm = /function collect\(\)\{[\s\S]*?\n\}/.exec(code)
  assert.ok(cm, '要找到 collect')
  const mk = new Function(`
    const setIn = (o,p,v) => { const ks=p.split('.'); const last=ks.pop(); let t=o; for(const k of ks){ if(!t[k]) t[k]={}; t=t[k] } t[last]=v };
    const getIn = (o,p) => p.split('.').reduce((a,k)=>(a==null?undefined:a[k]),o);
    const SCHEMA = [{key:'tts.voice',kind:'select'}];
    const CFG = { tts: { voice: 'zh-CN-YunxiNeural' } };
    ${cm[0]}
    return collect;
  `)
  // 桩：document.querySelectorAll 返回带 value 的假节点
  {
    const globalDoc = globalThis.document
    globalThis.document = { querySelectorAll: () => [{ value: 'zh-CN-XiaoxiaoNeural' }] }
    try {
      const r = mk()()
      assert.equal(r.patch.tts.voice, 'zh-CN-XiaoxiaoNeural', '音色要作为字符串进 patch')
      assert.deepEqual(r.dirty, ['tts.voice'])
    } finally { globalThis.document = globalDoc }
  }
})

test('单位表只有一份：页面不再内嵌 UNIT 副本，/api/config 返回 unit', async () => {
  const src = await readFile(new URL('../viewer.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(src, /const UNIT = \{/, '页面脚本里别再抄一份 UNIT（会漂移）')
  assert.match(src, /schema: SETTINGS,[\s\S]{0,80}unit: UNIT/, '/api/config 要把同一份 UNIT 带给页面（中间可插 categories）')
})

test('设置页：renderSettings 用下发的分类渲染左侧大类与折叠，卡片一个不少', async () => {
  const { SETTINGS, CATEGORY_GROUPS } = await import('../settings-schema.mjs')
  const code = await pageCode()
  const rm = /async function renderSettings\(el\)\{[\s\S]*?\n\}/.exec(code)
  assert.ok(rm, 'PAGE 脚本里要能找到 renderSettings')
  // 真跑一遍 renderSettings：把它的依赖（fieldHTML 等）用桩注入同作用域，
  // SCHEMA/CATS 用真源；验证生成的 HTML 结构而不是只扫字符串。
  const make = new Function(`
    const esc = s => String(s??'');
    const SCHEMA = ${JSON.stringify(SETTINGS)};
    const CATS = ${JSON.stringify(CATEGORY_GROUPS)};
    let CFG = {}, DEFS = {}, UNIT = {};
    const fieldHTML = s => '<div data-field="'+s.key+'"></div>';
    const markDirty = () => {};
    const saveConfig = () => {};
    const collect = () => ({dirty:[],changed:{},patch:{}});
    const document = { getElementById: () => ({ set onclick(v){}, set oninput(v){}, set onchange(v){} }) };
    ${rm[0]}
    return renderSettings;
  `)
  const el = { innerHTML: '', set oninput(v){}, set onchange(v){} }
  await make()(el)
  const html = el.innerHTML
  // 5 个大类标题都要在
  for (const [name] of CATEGORY_GROUPS) {
    assert.ok(html.includes('>' + name + '<'), `左侧要出现大类「${name}」`)
    assert.ok(html.includes('<div class="st-catsec">' + name + '</div>'), `右侧要出现大类分隔「${name}」`)
  }
  // 折叠容器与折叠态：第一个类 open，其余收起
  assert.ok(html.includes('class="st-cat open"'), '第一个大类默认展开')
  assert.ok((html.match(/class="st-cat"/g) || []).length === CATEGORY_GROUPS.length - 1, '其余大类默认折叠')
  // 25 个 group 卡片一个不少（分类改造不能吞掉任何一组）
  const groups = [...new Set(SETTINGS.map((s) => s.group))]
  for (const g of groups) {
    assert.ok(html.includes('<h3>' + g + '<small>'), `group「${g}」的卡片丢了`)
  }
  assert.doesNotMatch(html, /undefined/, '分类渲染不能把 undefined 拼进页面')
})

test('行尾钉死：源文件 LF，否则页面模板正则在任何新 clone 上必挂', async () => {
  const attrs = await readFile(new URL('../../.gitattributes', import.meta.url), 'utf8')
  assert.match(attrs, /\* text=auto eol=lf/, '.gitattributes 要把源文件行尾钉死为 LF（本机 autocrlf=true）')
  assert.match(attrs, /\*\.cmd text eol=crlf/, '.cmd 仍须 CRLF')
  assert.match(attrs, /scripts\/hooks\/\* text eol=lf/, 'sh 钩子仍须 LF')
})
