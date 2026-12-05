// 白名单里额外放行的工具：只念名字不够（2026-12-05，issue #208）。
//
// 用户报的是：装了 bili_watch 之后她几乎只用它，别的放行了也不怎么用。
// 根因不在工具本身——身份文档那一段从来不写「什么时候想起它」，只有一串名字。
// AGENTS §8 要求能力地图三层（处境 → 动作 → 参数），这一段只做到了名字。
//
// 修法：内置默认只覆盖 README 推荐过的那几样，用户可以自己填一句处境盖掉它；
// 两条都没有的名字仍旧并成一句「另外，{T}还给了这几样」。处境句只写处境，
// 参数留在工具自己的说明里。
//
// 2026-12-05（用户 m08747）：这句话的措辞是「{T}还给了这几样」，不是「放行了这几样」——
// 她要读的是自己的家当，不是一份批下来的许可。

import test from 'node:test'
import assert from 'node:assert/strict'
import { toolBrief, toolHints, BUILTIN_HINTS, HINT_MAX_LINES, NAME_ONLY_MAX } from '../lib/persona.js'

test('没填过时，内置默认只覆盖推荐过的那几样', () => {
  const hints = toolHints({})
  for (const [name, hint] of Object.entries(BUILTIN_HINTS)) assert.equal(hints[name], hint)
  assert.equal(toolHints({}).some_tool, undefined)
})

test('用户填的处境句盖掉内置默认', () => {
  const hints = toolHints({ tools: { hints: { qq_send_message: '被点名要回一句的时候' } } })
  assert.equal(hints.qq_send_message, '被点名要回一句的时候')
  // 别的内置不受影响
  assert.equal(hints.qq_reply, BUILTIN_HINTS.qq_reply)
})

test('形状不对的配置不会炸，也不会念出空话', () => {
  for (const raw of [null, undefined, 'x', [], 42]) {
    assert.deepEqual(toolHints({ tools: { hints: raw } }), BUILTIN_HINTS)
  }
  const messy = toolHints({ tools: { hints: { '  ': '有字没名', ' real_tool ': '  划过的  ', 'blank_tool': '   ' } } })
  assert.equal(messy['real_tool'], '划过的')
  assert.equal(messy.blank_tool, undefined)
})

test('有处境的展开成一条，没处境的仍并成一句名字', () => {
  const text = toolBrief(['qq_send_message', 'web_search'], {
    hints: { qq_send_message: BUILTIN_HINTS.qq_send_message },
  })
  assert.match(text, /- qq_send_message：要在 QQ 上回话的时候/)
  assert.match(text, /刚才带说明的那几样，也是\{T\}给到手上的/)
  assert.match(text, /另外，\{T\}还给了这几样：web_search/)
  assert.doesNotMatch(text, /- web_search：/)
  // 处境句是「什么时候想起它」，不是参数说明
  assert.doesNotMatch(text, /text=/)
})

test('一条处境都没有时，输出和以前一模一样', () => {
  const text = toolBrief(['web_search', 'schedule_create'], { hints: {} })
  assert.match(text, /另外，\{T\}还给了这几样：web_search、schedule_create/)
  assert.doesNotMatch(text, /^- /m)
})

test('最多展开 8 条，多的退回名字句', () => {
  const names = Array.from({ length: HINT_MAX_LINES + 2 }, (_, i) => `tool_${i}`)
  const hints = Object.fromEntries(names.map((n) => [n, `用 ${n} 的时候`]))
  const text = toolBrief(names, { hints })
  const expanded = text.split('\n').filter((l) => /^- tool_\d+：/.test(l))
  assert.equal(expanded.length, HINT_MAX_LINES)
  // 多出来的两条仍在名字句里，不是被吞了
  assert.match(text, /tool_8/)
  assert.match(text, /tool_9/)
})

test('白名单里没有的名字不念它的处境', () => {
  const text = toolBrief(['web_search'], { hints: { qq_send_message: BUILTIN_HINTS.qq_send_message } })
  assert.doesNotMatch(text, /qq_send_message/)
})

test('放行很多样时名字只点到上限，余下的只报数量（2026-12-05，用户 m02295）', () => {
  const total = NAME_ONLY_MAX + 8
  const names = Array.from({ length: total }, (_, i) => `tool_${String(i).padStart(2, '0')}`)
  const text = toolBrief(names)
  // 点多出来的那个名字：不逐字列，免得几十上百样把别的段挤掉
  assert.match(text, new RegExp(`tool_${String(NAME_ONLY_MAX - 1).padStart(2, '0')}`))
  assert.doesNotMatch(text, new RegExp(`tool_${String(NAME_ONLY_MAX).padStart(2, '0')}`))
  assert.match(text, /还有 8 样没在这儿一一报名/)
  // 说的是「也是我的家当」，不是一份目录
  assert.match(text, /也是我的家当/)
  // 2026-12-05（用户 m08747）：余下的名字要留一个落点，而且说成她自己的动作——
  // 报不全是因为此刻说着话，要用的时候翻一眼就在，不是「去查一份清单」。
  assert.match(text, /名字我一时报不全，真要用的时候翻一眼就在/)
  // 不许把那本册子说成一份别人的档案
  assert.doesNotMatch(text, /清册|目录|清单|白名单/)
})

test('带说明的那批说清归属时，指代不靠位置猜（2026-12-05，用户 m08747）', () => {
  // 「上面那几样」离它指的那批隔着一句名字，读起来像在说名字句里的那几样。
  const text = toolBrief(['qq_send_message', 'web_search', 'schedule_create'], {
    hints: { qq_send_message: BUILTIN_HINTS.qq_send_message },
  })
  const lines = text.split('\n')
  const hintAt = lines.findIndex((l) => l.startsWith('- qq_send_message：'))
  const ownAt = lines.findIndex((l) => l.includes('刚才带说明的那几样'))
  const plainAt = lines.findIndex((l) => l.includes('还给了这几样：'))
  assert.ok(hintAt >= 0 && ownAt >= 0 && plainAt >= 0, text)
  // 紧跟在那批说明的正下方，且在名字句之前——指代靠的是位置，不靠读者回头数
  assert.equal(ownAt, hintAt + 1, `归属那句要紧跟在说明后面：\n${text}`)
  assert.ok(ownAt < plainAt, `名字句在归属那句之后：\n${text}`)
  assert.doesNotMatch(text, /上面那几样/)
})

