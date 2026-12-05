/**
 * markup.test.mjs —— 工具调用标记漏进正文时，别把它当成她说的话（issue #25）
 *
 * 这一组守四件事：
 *   ① 只有标记的一步：清洗后是空串，不留任何残渣；
 *   ② 标记旁边还有真话：留真话，只去掉标记；
 *   ③ 正常正文里出现 `<` `>` 的，一个字符都不动；
 *   ④ 流被截断、标记没闭合的，从第一个残标切到行尾。
 *   ⑤ 漏进正文的参数壳（issue #166 / 2026-11-22 跟进）：任意位置认
 *      `<parameter name="…">…</parameter>`，只留 `text` 那段的字；正文中间提到、
 *      或者壳没收尾的，一个字符都不动。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { hasToolMarkup, isOnlyShell, stripToolMarkup, stripToolShell } from '../lib/markup.js'
import { assistantText } from '../lib/turns.js'

/** issue #25 里真实的默认收尾标记（全角竖线 U+FF5C，不是半角 `|`） */
const CLOSE = '</｜｜DSML｜｜ invoke>'

test('只有标记的一步：清洗后是空串', () => {
  assert.equal(stripToolMarkup(CLOSE), '')
  assert.equal(stripToolMarkup(`  ${CLOSE}  `), '')
  assert.equal(stripToolMarkup(`</｜｜DSML｜｜ calls>`), '')
})

test('码点对得上：是全角竖线 U+FF5C，不是半角', () => {
  // 写死这几个码点，免得以后谁手滑把它「修」成半角竖线——那样线上就永远认不出来
  assert.equal(CLOSE[2].codePointAt(0), 0xff5c)
  assert.equal(CLOSE[3].codePointAt(0), 0xff5c)
  assert.equal(hasToolMarkup(CLOSE), true)
  // 半角竖线的顺手版本不该被认成标记
  assert.equal(hasToolMarkup('</||DSML|| invoke>'), false)
})

test('标记旁边还有真话：留真话，只去掉标记', () => {
  assert.equal(stripToolMarkup(`我把窗关上了。${CLOSE}`), '我把窗关上了。')
  assert.equal(stripToolMarkup(`${CLOSE}\n我把窗关上了。`), '我把窗关上了。')
  assert.equal(stripToolMarkup(`前半句${CLOSE}后半句`), '前半句后半句')
})

test('正常正文一个字符都不改', () => {
  const plain = '他写了一句 a < b && c > d，还有 <div> 这种标签。'
  assert.equal(stripToolMarkup(plain), plain)
  assert.equal(stripToolMarkup('没有符号的一句话'), '没有符号的一句话')
  assert.equal(stripToolMarkup(''), '')
  assert.equal(stripToolMarkup(null), '')
  assert.equal(stripToolMarkup(undefined), '')
  assert.equal(hasToolMarkup('<div>不是标记</div>'), false)
})

test('流被截断、标记没闭合：从第一个残标切到行尾', () => {
  // 现实里流断在参数中间，后面跟着的是调用参数，不是她说的话
  assert.equal(stripToolMarkup(`我把窗关上了。${CLOSE.slice(0, -1)}`), '我把窗关上了。')
  assert.equal(stripToolMarkup('我说完了。</｜｜DSML｜｜ invoke name="x"'), '我说完了。')
  // 整个都是残标
  assert.equal(stripToolMarkup('</｜｜DSML｜｜'), '')
})

test('大小写不影响：小写的 dsml 也认', () => {
  assert.equal(stripToolMarkup('收到。</｜｜dsml｜｜ invoke>'), '收到。')
  assert.equal(hasToolMarkup('</｜｜Dsml｜｜ invoke>'), true)
})

test('assistantText：只剩标记的一步取到空串（不会被记成她的话）', () => {
  assert.equal(assistantText({ message: { content: [{ type: 'text', text: CLOSE }] } }), '')
  // content 是字符串兜底的那条路也要洗
  assert.equal(assistantText({ message: { content: CLOSE } }), '')
  assert.equal(assistantText({ text: CLOSE }), '')
  // reasoning 后面跟一段纯标记：仍然是空
  assert.equal(
    assistantText({ message: { content: [{ type: 'reasoning', text: '想想' }, { type: 'text', text: CLOSE }] } }),
    '',
  )
})

test('assistantText：标记和真话混在同一步时，真话照常留下', () => {
  assert.equal(
    assistantText({
      message: {
        content: [
          { type: 'text', text: '我把窗关上了。' },
          { type: 'text', text: CLOSE },
        ],
      },
    }),
    '我把窗关上了。',
    '纯标记的块被丢掉，不留空行',
  )
  assert.equal(
    assistantText({ message: { content: [{ type: 'text', text: `我把窗关上了。${CLOSE}` }] } }),
    '我把窗关上了。',
  )
})

/** issue #166 里真实漏出来的形状：没有 invoke 头，只有参数段 + 收尾 */
const SHELL = '<parameter name="text">我把窗关上了。</parameter>\n</invoke>'

test('参数壳：整段被包住时剥壳留话（issue #166）', () => {
  assert.equal(stripToolShell(SHELL), '我把窗关上了。')
  assert.equal(stripToolMarkup(SHELL), '我把窗关上了。')
  // 带 invoke 头的完整壳也认
  assert.equal(
    stripToolMarkup('<invoke name="her_say"><parameter name="text">我把窗关上了。</parameter></invoke>'),
    '我把窗关上了。',
  )
  // 收尾链长一点（parameter → invoke → calls）照样剥
  assert.equal(stripToolShell('<parameter name="text">嗯。</parameter></invoke></calls>'), '嗯。')
  // 空壳 = 这一步她没有正文
  assert.equal(stripToolMarkup('<parameter name="text"></parameter></invoke>'), '')
})

test('参数壳：认不出的形状一律不动（正文里提到）', () => {
  const prose = '他说 <parameter name="text"> 是模板里的占位符。'
  assert.equal(stripToolMarkup(prose), prose)
  // 贴在段首、收尾也没闭合的那种剥掉（2026-12-04，issue #205）：那是她自己漏进
  // 调用体的一句，不是「在讲这个标签」。下面 245 行那条守的是正文中间的情形。
  const half = '<parameter name="text">这半截没收尾'
  assert.equal(stripToolMarkup(half), '这半截没收尾')
  // `<div>` 和 `a < b` 那条底线不受影响
  assert.equal(stripToolMarkup('<div>不是标记</div>'), '<div>不是标记</div>')
})

/**
 * issue #166 跟进（@mxc881031 的 A–G 七形状，2026-11-22）。
 * 上一版只认 A：开收尾都锚在整段上，B/C/D 不认；`name="` 写死双引号，E 不认；
 * 开口允许多吃一个 `<parameter>`，G 会把参数名剥进正文。
 */
test('参数壳：壳出现在正文任意位置都认（B / C / D）', () => {
  // B：正文在前，壳在末尾
  assert.equal(
    stripToolShell('好，我记下了。\n\n<parameter name="text">明天九点。</parameter>\n</invoke>'),
    '好，我记下了。\n\n明天九点。',
  )
  // C：壳夹在正文中间
  assert.equal(
    stripToolMarkup('我先说一句。<parameter name="text">明天九点。</parameter>后面还有话。'),
    '我先说一句。明天九点。后面还有话。',
  )
  // D：收尾链后面多一个句号——那是壳的尾巴，不是她又说了一句
  assert.equal(stripToolShell('<parameter name="text">明天九点。</parameter></invoke>。'), '明天九点。')
})

test('参数壳：单引号 / 不带引号的 name 也认（E）', () => {
  assert.equal(stripToolShell("<parameter name='text'>明天九点。</parameter>"), '明天九点。')
  assert.equal(stripToolShell('<parameter name=text>明天九点。</parameter>'), '明天九点。')
})

test('参数壳：多参数只留 text，别的参数不剥进正文（G）', () => {
  const call = '<invoke name="her_note"><parameter name="action">add</parameter>'
    + '<parameter name="text">明天九点。</parameter></invoke>'
  assert.equal(stripToolShell(call), '明天九点。')
  assert.equal(stripToolMarkup(call), '明天九点。')
  // 只有参数、没有 text：那一步她没有说话
  assert.equal(stripToolMarkup('<invoke name="her_note"><parameter name="action">add</parameter></invoke>'), '')
  // 但正文照常留下
  assert.equal(
    stripToolMarkup('好。<parameter name="action">add</parameter>'),
    '好。',
  )
})

test('参数壳：DSML 残标开头的半截壳，收尾不留残尾（F）', () => {
  const raw = '好。<｜｜DSML｜｜ parameter name="text">明天九点。</parameter></invoke>'
  assert.equal(stripToolMarkup(raw), '好。明天九点。')
  // 原来会留 `</parameter></invoke>`：DSML 分支只删了开标签那半截
  assert.equal(stripToolMarkup(raw).includes('</'), false)
  // issue #166 第三轮：三个函数要对同一段给同一个答案，`stripToolShell` 也要收 F
  assert.equal(stripToolShell(raw), '好。明天九点。')
  // 但带 DSML 残标的非 text 调用体不该被当成正文（补 `<` 之后认不出 text 就原样返回）
  const foreign = '好。<｜｜DSML｜｜ parameter name="action">add</parameter>'
  assert.equal(stripToolShell(foreign), foreign)
})

test('assistantText：参数壳不会被记成她的话（issue #166）', () => {
  assert.equal(assistantText({ message: { content: [{ type: 'text', text: SHELL }] } }), '我把窗关上了。')
  // content 是字符串兜底那条路也要过
  assert.equal(assistantText({ message: { content: SHELL } }), '我把窗关上了。')
})

/* ---------------------------------------------------------------------------
 * issue #193（2026-12-02）：裸的壳标签两道门都进不去
 *
 * 案发：1.1.6 真机一轮，正文只有一个 `</invoke>`（provider=deepseek-account，
 * 没有 tool call）。原来两道门都要求先看到 `parameter` 或 DSML 标记——
 * `stripToolShell()` 在门口就 `return original`，`stripToolMarkup()` 的
 * `if (!CORE.test(raw)) return raw.trim()` 又把它原样放行，
 * 于是这串符号既被当成她的话显示出来，`turns.js` 的「只剩工具调用标记」那行
 * 日志也不打（`hasToolMarkup` 只 `CORE.test`）。报告人给的复现是逐字对得上的。
 *
 * 修的判据（`cutShellEdges` / `dropShellLines`）：壳只剥**贴着首尾的**和
 * **独占一行的**；夹在两句真话中间的留着——那是正文里提到，删了就是替她删字。
 * ------------------------------------------------------------------------- */

test('裸壳标签：只有壳的一步清洗后是空串（issue #193）', () => {
  // 报告里的原始复现
  assert.equal(stripToolShell('</invoke>'), '')
  assert.equal(stripToolMarkup('</invoke>'), '')
  // 带标点尾巴
  assert.equal(stripToolMarkup('</invoke>。'), '')
  assert.equal(stripToolMarkup('</invoke>\n</calls>'), '')
  assert.equal(stripToolShell('</parameter>'), '')
  // 整段只有一个开标签（自闭合或没有内容）
  assert.equal(stripToolMarkup('<function_calls>'), '')
  assert.equal(stripToolMarkup('<invoke name="her_note">'), '')
  // 与已能洗的形状对齐：DSML 收尾原来就是空串
  // （`</her_note>` 这类**工具名**壳不归 markup.js 管——它只认 invoke/calls/parameter，
  //   工具名那份表在 scrub.js 的 `scrubbedToolNames()`，由 `stripLeakedToolSyntax` 洗）
  assert.equal(stripToolMarkup(CLOSE), '')
})

test('裸壳标签：hasToolMarkup 认得出来（否则那行日志永远不打）', () => {
  assert.equal(hasToolMarkup('</invoke>'), true)
  assert.equal(hasToolMarkup('</invoke>。'), true)
  assert.equal(hasToolMarkup('<function_calls>'), true)
  // 正常正文仍然不许误判
  assert.equal(hasToolMarkup('<div>不是标记</div>'), false)
  assert.equal(hasToolMarkup('他写了一句 a < b && c > d'), false)
  assert.equal(hasToolMarkup('她 invoke 了那个工具。'), false)
})

test('裸壳标签：isOnlyShell 只认「一句真话都没有」的那种', () => {
  assert.equal(isOnlyShell('</invoke>'), true)
  assert.equal(isOnlyShell('  </invoke>。\n'), true)
  assert.equal(isOnlyShell('</invoke>\n</calls>'), true)
  assert.equal(isOnlyShell('我把窗关上了。</invoke>'), false)
  assert.equal(isOnlyShell('前半句</invoke>后半句'), false)
  assert.equal(isOnlyShell(''), false)
  assert.equal(isOnlyShell('正常一句话。'), false)
})

test('裸壳标签：壳贴在首尾就剥掉，真话一个字不少', () => {
  assert.equal(stripToolMarkup('我把窗关上了。</invoke>'), '我把窗关上了。')
  assert.equal(stripToolMarkup('</invoke>我把窗关上了。'), '我把窗关上了。')
  assert.equal(stripToolMarkup('</invoke>我把窗关上了。</calls>'), '我把窗关上了。')
  assert.equal(stripToolMarkup('可以。<invoke name="x"></invoke>'), '可以。')
  assert.equal(stripToolMarkup('第一行\n第二行\n</invoke>'), '第一行\n第二行')
})

test('裸壳标签：多行正文里独占一行的壳也丢掉', () => {
  assert.equal(stripToolMarkup('第一段\n</invoke>\n第二段'), '第一段\n第二段')
  assert.equal(stripToolShell('第一段\n  </calls>。\n第二段'), '第一段\n第二段')
})

test('裸壳标签：壳夹在真话中间不动（宁可漏判，也不替她删字）', () => {
  const mid = '前半句</invoke>后半句'
  assert.equal(stripToolMarkup(mid), mid)
  assert.equal(stripToolShell(mid), mid)
  const prose = '模板里写的是 </invoke> 这个闭合标签。'
  assert.equal(stripToolMarkup(prose), prose)
  // 正文**中间**提到没写收尾的开标签：不动（issue #166 的口径不变）
  const quoted = '模板里写的是 <parameter name="text"> 这个开标签。'
  assert.equal(stripToolMarkup(quoted), quoted)
  // 贴在整段开头的剥掉（2026-12-04，issue #205）：那种不是「在讲标签」，是她把
  // 自己上一句话漏进了调用体。收尾也漏了的正是这一种。
  const half = '<parameter name="text">这半截没收尾'
  assert.equal(stripToolMarkup(half), '这半截没收尾')
})

test('裸壳标签：`<` `/` 后面带空格的写法也认（模型吐标记时不带空格不由我们决定）', () => {
  assert.equal(stripToolMarkup('</ invoke>'), '')
  assert.equal(stripToolMarkup('< invoke name="her_note">'), '')
  assert.equal(stripToolShell('话。</ invoke>'), '话。')
  assert.equal(hasToolMarkup('</ invoke>'), true)
  // 大写照旧
  assert.equal(stripToolMarkup('</INVOKE>'), '')
})

test('裸壳标签：围栏（代码块）里的不动——那是她要给人看的内容', () => {
  // 她教人写标记时，`</invoke>` 是代码，不是残骸。删一行就是替她改代码。
  const fenced = '这样写：\n```html\n</invoke>\n```\n就这样。'
  assert.equal(stripToolMarkup(fenced), fenced)
  // 半截标签同理
  const halfTag = '看这个：\n```\n</invoke\n```'
  assert.equal(stripToolMarkup(halfTag), halfTag)
  // `~~~` 围栏也是围栏
  const tilde = '~~~\n</invoke>\n~~~'
  assert.equal(stripToolMarkup(tilde), tilde)
  // 围栏关掉之后再出现的那个才删
  assert.equal(
    stripToolMarkup('```\nx\n```\n第一段\n</invoke>\n第二段'),
    '```\nx\n```\n第一段\n第二段',
  )
  // 围栏前后贴着的壳照旧剥
  assert.equal(stripToolMarkup('话。\n```\nx\n```\n</invoke>'), '话。\n```\nx\n```')
})

test('裸壳标签：流被截断在标签中间时也不留残骸', () => {
  // 流断了，只吐了半个标签（没有 `>`）——带 `>` 的正则一个都够不着。
  assert.equal(stripToolMarkup('</invoke'), '')
  assert.equal(stripToolShell('</invoke'), '')
  assert.equal(stripToolMarkup('<function_calls'), '')
  assert.equal(hasToolMarkup('</invoke'), true)
  // 真话在前、残骸在后
  assert.equal(stripToolMarkup('我把窗关上了。</invoke'), '我把窗关上了。')
  // 半截的 `<parameter …` 也要认（它同样没有 `>`）
  assert.equal(stripToolMarkup('</parameter'), '')
  // 但正文里正常提到的不动：`</param` 不是任何一个标签词
  assert.equal(stripToolMarkup('</param'), '</param')
})

test('裸壳标签：assistantText 不会把它记成她的话（issue #193 的落账路径）', () => {
  assert.equal(assistantText({ message: { content: [{ type: 'text', text: '</invoke>' }] } }), '')
  assert.equal(assistantText({ message: { content: [{ type: 'text', text: '</invoke>。' }] } }), '')
  assert.equal(assistantText({ message: { content: '</calls>' } }), '')
})

/**
 * issue #193 的第二半（2026-12-03）：**宁可漏判，也不替她删字**。
 *
 * 上一组把「贴着首尾的壳」定得太宽，误伤了三类正常正文。这三条是那次的回归：
 * 清洗漏一个标签，用户最多看到一行 `</invoke>`；多删一个字，她的话就改了意思。
 */
test('裸壳标签：半截标签后面跟的是她的话，不能一起切掉', () => {
  // 反引号里的半截标签，后面接着说明——`</invoke` 没有 `>`，但它在行中间
  assert.equal(
    stripToolMarkup('这个标签叫 `</invoke`，用来收尾。'),
    '这个标签叫 `</invoke`，用来收尾。',
  )
  // 句子里提到那个标签名（没有换行、没有 `>`），不是在用它
  assert.equal(stripToolMarkup('那个闭合标签就是 </invoke'), '那个闭合标签就是 </invoke')
  // 而句子本身已经收尾、后半截是残标，才是真的被截断
  assert.equal(stripToolMarkup('我把窗关上了。</invoke'), '我把窗关上了。')
})

test('裸壳标签：行首的壳只吃壳，不吃后面那句话', () => {
  // 壳和她的话在同一行：壳去掉，话一个字不少（缩进是她排版的，也留着）
  assert.equal(stripToolMarkup('   </invoke> 这个要缩进两格'), '这个要缩进两格')
  // 连着一串壳也是一样
  assert.equal(stripToolMarkup('</invoke></calls> 话在后面'), '话在后面')
  // 整行只有壳的，仍然整行丢掉
  assert.equal(stripToolMarkup('第一段\n</invoke>\n第二段'), '第一段\n第二段')
})

test('裸壳标签：围栏里的半截标签也不动', () => {
  assert.equal(stripToolMarkup('看这个：\n```\n</invoke\n```'), '看这个：\n```\n</invoke\n```')
})

/**
 * issue #193 的第三半（2026-12-03）：壳贴在**某一行行尾**、后面还接着别的段。
 *
 * 前面两种收法都够不着它——`SHELL_TRAIL` 只认整段末尾，`dropShellLines` 只认
 * 「整行只有壳」。于是 `今天风挺大。</invoke>` 连着下一段一起被当成她的话。
 * 判据收得很紧：壳前面必须是已经说完了的一句（`。！？…` 收尾）。
 */
test('裸壳标签：贴在行尾、后面还接着别的段，壳要切掉', () => {
  assert.equal(stripToolMarkup('今天风挺大。</invoke>\n明天可能下雨。'), '今天风挺大。\n明天可能下雨。')
  assert.equal(stripToolMarkup('话。</invoke></calls>\n下一句。'), '话。\n下一句。')
  assert.equal(stripToolMarkup('话。</invoke>。\n下一句。'), '话。\n下一句。')
  assert.equal(stripToolMarkup('今天风挺大。 </invoke>\n明天可能下雨。'), '今天风挺大。\n明天可能下雨。')
  assert.equal(stripToolMarkup('你回来了？</invoke>\n那就好。'), '你回来了？\n那就好。')
  // CRLF 不能被顺手改成 LF
  assert.equal(stripToolMarkup('今天风挺大。</invoke>\r\n明天可能下雨。'), '今天风挺大。\r\n明天可能下雨。')
})

test('裸壳标签：行尾的壳，但这句话还没说完——不动', () => {
  // 「你可以写」后面接的是名词，她在讲这个标签，不是在用它
  assert.equal(stripToolMarkup('你可以写 </invoke>\n这个标签'), '你可以写 </invoke>\n这个标签')
  // 反引号包着的更明显是教学
  assert.equal(stripToolMarkup('收尾就写这个标签 `</invoke>`'), '收尾就写这个标签 `</invoke>`')
  // 围栏里的不动
  assert.equal(stripToolMarkup('看这个：\n```\n今天风挺大。</invoke>\n```'), '看这个：\n```\n今天风挺大。</invoke>\n```')
  // 正常正文（没有壳）一个字都不动
  assert.equal(stripToolMarkup('今天风挺大。\n明天可能下雨。'), '今天风挺大。\n明天可能下雨。')
})

/**
 * issue #193 的第四半（2026-12-03，复查时补）：壳夹在**同一行**的两句话中间。
 *
 * 前三种收法都够不着它——`SHELL_TRAIL` 只认整段末尾，`dropShellLines` 只认整行
 * 只有壳，`cutLineEndShells` 只认行尾（而且要后面还有换行）。于是
 * `把窗关上了。</invoke>然后我坐下了。` 整句被当成她的话落到账上。
 * 判据同样收得很紧：壳前面必须是已经说完了的一句（句末记号）。
 */
test('裸壳标签：夹在同一行两句中间，壳要切掉、两边的话都留着', () => {
  assert.equal(stripToolMarkup('把窗关上了。</invoke>然后我坐下了。'), '把窗关上了。然后我坐下了。')
  assert.equal(stripToolMarkup('太好了！</invoke>那我去做饭。'), '太好了！那我去做饭。')
  assert.equal(stripToolMarkup('你去哪了？</invoke>我问。'), '你去哪了？我问。')
  assert.equal(stripToolMarkup('他说「好。」</invoke>就这么定了。'), '他说「好。」就这么定了。')
  // 一串壳、大写壳，都按同一把尺
  assert.equal(stripToolMarkup('好。</invoke></calls></parameter>然后呢。'), '好。然后呢。')
  assert.equal(stripToolMarkup('好。</INVOKE>然后呢。'), '好。然后呢。')
  // 壳后面跟的标点跟着壳一起走，不留双句号
  assert.equal(stripToolMarkup('好的！</invoke>。'), '好的！')
  // 前面有空格也认
  assert.equal(stripToolMarkup('上一句。 </invoke> 下一句。'), '上一句。下一句。')
})

test('裸壳标签：句子还没说完，夹在中间的壳不动', () => {
  // 半角逗号不是句末：她可能正在讲这个标签
  assert.equal(stripToolMarkup('我先说一句，</invoke>然后再说。'), '我先说一句，</invoke>然后再说。')
  assert.equal(stripToolMarkup('前半句</invoke>后半句'), '前半句</invoke>后半句')
  assert.equal(stripToolMarkup('我想说 </invoke> 这个词。'), '我想说 </invoke> 这个词。')
})

test('裸壳标签：被引号包着的是她在讲这个标签，一个字都不动', () => {
  assert.equal(stripToolMarkup('如果写成 "</invoke>" 这样就是收尾。'), '如果写成 "</invoke>" 这样就是收尾。')
  assert.equal(stripToolMarkup('结尾用 "</invoke>" 或者 "</calls>"。'), '结尾用 "</invoke>" 或者 "</calls>"。')
  assert.equal(stripToolMarkup('她写：「</invoke>」。'), '她写：「</invoke>」。')
  assert.equal(stripToolMarkup('是这样的："</invoke>"。'), '是这样的："</invoke>"。')
  // 围栏里教人写，也不许动
  assert.equal(stripToolMarkup('看这个：\n```\n好的！</invoke>继续\n```'), '看这个：\n```\n好的！</invoke>继续\n```')
})

test('工具名标记漏在正文里：落账前也清掉（2026-12-03，issue #193 上下游）', () => {
  // `</her_note>` 不归 markup.js 管（它只认壳标签），可 compact / say / 兜底
  // 这几条路直接吃 assistant 原文，不接 scrub 就会带着壳进账
  assert.equal(
    assistantText({ message: { content: [{ type: 'text', text: '把窗关上了。</her_note>' }] } }),
    '把窗关上了。',
  )
  assert.equal(
    assistantText({ message: { content: [{ type: 'text', text: '把窗关上了。</her_note>然后睡了。' }] } }),
    '把窗关上了。然后睡了。',
  )
  // 正常正文一个字不动
  assert.equal(
    assistantText({ message: { content: [{ type: 'text', text: '她写的是 a < b 这种。' }] } }),
    '她写的是 a < b 这种。',
  )
})
