// issue #205（2026-12-04，@mxc881031）：正文里会混进两种**不属于她的话**——
// 未闭合的 `<parameter name="…">` 开标签、上下文层的压缩确认标记。
//
// 两种都不是她写的：前者是她上一句漏进了调用体，后者是上下文层自己做的折叠，
// 那个"已完成"的确认随后被当成上下文递过来、被抄了出来。两处出口都要清：
// 说出口的话（`assistantText` → `cleanSay`）与落进账本的话（`growth_commit`）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { assistantText } from '../lib/turns.js'
import { registerCapture } from '../lib/capture.js'
import { cutOpenParamLead } from '../lib/markup.js'
import { readEvents } from '../lib/store.js'

const NOTE = '📦 [ACP] Compressed m00001–m00060, ~280395 tokens saved. Excluded 1 message(s) carrying unrecoverable media. folded at 2026-12-03 19:16:20'

/** 把一句话包成宿主 `assistant/message` 的形状。 */
const say = (text, opts) => assistantText({ message: { content: [{ type: 'text', text }] } }, opts)

async function withRoot(fn) {
  const root = await mkdtemp(join(tmpdir(), 'fish-205-'))
  try {
    return await fn(root)
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
}

function fakeCtx() {
  const regs = new Map()
  return {
    regs,
    tools: {
      register(spec) {
        regs.set(spec.name, spec)
        return () => regs.delete(spec.name)
      },
    },
  }
}

test('压缩确认：贴在她的话前面时整段切掉，后面那句留着', () => {
  const raw = `${NOTE}\n她后来补了两句。`
  assert.equal(say(raw), '她后来补了两句。')
  // 标记自己更长的形态（连着报了两次 block 数）也一起切
  const two = `${NOTE}\n📦 [ACP] Compressed m00061–m00080, ~12000 tokens saved. folded at 2026-12-03 20:02:11\n她后来补了两句。`
  assert.equal(say(two), '她后来补了两句。')
})

test('压缩确认：整段只有标记时算「这一步她没有正文」', () => {
  assert.equal(say(NOTE), '')
  // 空一行再空一行也只剩空白
  assert.equal(say(`${NOTE}\n\n  `), '')
})

test('压缩确认：正常正文一个字不动', () => {
  const plain = '今天风挺大，我把窗关上了。'
  assert.equal(say(plain), plain)
  // 标记长在句子中间——不是这一层要处理的东西，宁可漏判也不替她删字
  const mid = `她说过 ${NOTE} 这句话，我记得。`
  assert.equal(say(mid), mid)
})

test('压缩确认：切掉了就留一行日志', () => {
  const seen = []
  say(`${NOTE}\n她后来补了两句。`, { log: (m) => seen.push(m) })
  assert.equal(seen.length, 1)
  assert.match(seen[0], /上下文层的压缩确认/)
})

test('未闭合开标签：贴在整段开头时剥掉壳，留下她的话', () => {
  assert.equal(say('<parameter name="content">补了一篇日记，记下今天的边界。'), '补了一篇日记，记下今天的边界。')
  assert.equal(say('<parameter name="content">\n补了一篇。'), '补了一篇。')
})

test('未闭合开标签：正文中间提到的、围栏里的都不动', () => {
  const quoted = '模板里写的是 <parameter name="content"> 这个开标签。'
  assert.equal(say(quoted), quoted)
  const fenced = '```\n<parameter name="content">a\n```'
  assert.equal(say(fenced), fenced)
})

test('growth_commit：账本里落的是清过的话，不是系统层的残留', async () => {
  await withRoot(async (root) => {
    const ctx = fakeCtx()
    registerCapture(ctx, { root })
    const tool = ctx.regs.get('growth_commit')
    assert.ok(tool, '工具必须注册')

    const out = await tool.execute({
      type: 'utterance',
      text: `${NOTE}\n<parameter name="content">我觉得晚上比白天安静。`,
      confidence: 0.4,
    })
    assert.equal(out.ok, true)

    const { events } = await readEvents(root)
    const mine = events.filter((e) => e.type === 'utterance')
    assert.equal(mine.length, 1)
    assert.equal(mine[0].text, '我觉得晚上比白天安静。')
    // 账本里不许留着那两种形状里的任何一笔
    assert.ok(!mine[0].text.includes('[ACP]'))
    assert.ok(!mine[0].text.includes('parameter'))
  })
})

test('growth_commit：干净的话一个字不动', async () => {
  await withRoot(async (root) => {
    const ctx = fakeCtx()
    registerCapture(ctx, { root })
    const tool = ctx.regs.get('growth_commit')
    const out = await tool.execute({ type: 'utterance', text: '我觉得晚上比白天安静。', confidence: 0.4 })
    assert.equal(out.ok, true)
    const { events } = await readEvents(root)
    assert.equal(events.filter((e) => e.type === 'utterance')[0].text, '我觉得晚上比白天安静。')
  })
})

// 账本用的是窄刀（`cutOpenParamLead`），不是对话出口那把 `stripToolMarkup`：
// 后者会把正文里成对出现的参数段整段吃掉（issue #166 的口径），可她要是正好在写
// 「这个标签漏了收尾会怎样」这类判断，被吃掉的正是真话。下面三条把这条边界钉住。
test('growth_commit：判断里引用的成对参数段，内容要留着', async () => {
  await withRoot(async (root) => {
    const ctx = fakeCtx()
    registerCapture(ctx, { root })
    const tool = ctx.regs.get('growth_commit')
    // 判据句里那句是她的判断，`灯` 是那次改版的标题——两个都得在账本里
    const out = await tool.execute({
      type: 'utterance',
      text: '他教过我 <parameter name="title">灯</parameter> 这个写法，我记住了。',
      confidence: 0.4,
    })
    assert.equal(out.ok, true)
    const { events } = await readEvents(root)
    assert.equal(events.filter((e) => e.type === 'utterance')[0].text, '他教过我 <parameter name="title">灯</parameter> 这个写法，我记住了。')
  })
})

test('窄刀：有收尾标签的时候不动手', () => {
  // 开头那个标签后面跟着别处的一个收尾——判定不了谁配谁，交回原样
  assert.equal(cutOpenParamLead('<parameter name="content">开头\n后来又补了一句 </parameter> 收尾长这样'), '<parameter name="content">开头\n后来又补了一句 </parameter> 收尾长这样')
  // 围栏里的教学不算壳
  assert.equal(cutOpenParamLead('```\n<parameter name="content">示例\n```'), '```\n<parameter name="content">示例\n```')
  // 剥完什么都不剩时也不动：那是「这一步她没有正文」，交给别人判
  assert.equal(cutOpenParamLead('<parameter name="content">'), '<parameter name="content">')
})

test('growth_commit：整段只有系统标记时，回执说清「没记」', async () => {
  await withRoot(async (root) => {
    const ctx = fakeCtx()
    registerCapture(ctx, { root })
    const tool = ctx.regs.get('growth_commit')
    const out = await tool.execute({ type: 'utterance', text: NOTE, confidence: 0.4 })
    assert.equal(out.ok, false)
    assert.match(out.note, /只有系统层的标记/)
    const { events } = await readEvents(root)
    assert.equal(events.filter((e) => e.type === 'utterance').length, 0)
  })
})
