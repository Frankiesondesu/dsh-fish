/**
 * cases.test.mjs —— 第一套「真实事故考卷」的脚本层 / 状态层
 *
 * 为什么单独一份：这些不是新功能的验收，而是把过去真出过的事故冻成可重放的输入。
 * 判据只有一条——**把当时的修复改回去，这条必须红**。只复述修复、不冻输入的用例
 * 不算考卷，删掉也不心疼。
 *
 * 覆盖四类（脚本层 15 条；模型输入层 5 条在 cases-model.test.mjs）：
 *   ① 谁说的 / 算不算他来过（4 条）
 *   ② 交接页 / 换房 / 轮换（5 条）
 *   ③ 静默失败不留证据（2 条）
 *   ④ Windows IO / 编码（3 条）
 *   ⑤ 版本之外的缓存键（1 条，模型输入层另有 1 条）
 *
 * 不硬塞：一次性代码错（`md is not defined`、游离 `</script>`）靠静态检查与构建检查，
 * 新桥格式靠不变量与日志；它们不进这套考卷。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { isBridgeMessage } from '../lib/claim.js'
import { rememberGroupMemberWord, rememberGroupWord } from '../lib/hear.js'
import { isContactEvent } from '../lib/schema.js'
import { readEvents, appendEvent, readJson, paths } from '../lib/store.js'
import {
  CARRY_DAYS,
  CARRY_TURNS,
  armHandoff,
  carryExpired,
  disarmHandoff,
  handoffArmed,
  handoffShown,
  markHandoffShown,
  resetHandoff,
} from '../lib/handoff.js'
import { adoptTalkSession, armHandoffFor } from '../lib/home.js'
import { decisionsFile, readDecisions, recordDecision } from '../lib/decisions.js'
import { deriveSelf } from '../lib/derive.js'
import { VERSION } from '../lib/index.js'

const T0 = Date.parse('2026-11-01T00:00:00.000Z')
const CTX = { day: 1, stage: 1, source: 'system' }

async function withRoot(fn, prefix = 'fish-case-') {
  const root = await mkdtemp(join(tmpdir(), prefix))
  try {
    return await fn(root)
  } finally {
    resetHandoff()
    await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 })
  }
}

async function writeHome(root, extra = {}) {
  const home = {
    wsId: 'ws-1',
    sessionId: 's-new',
    createdAt: new Date(T0).toISOString(),
    turns: 1,
    rotatedFrom: 's-old',
    rotatedTo: 's-new',
    rotatedAt: new Date().toISOString(),
    carry: '## 上次停在这\n- 旧话',
    ...extra,
  }
  await writeFile(join(paths(root).root, 'home.json'), JSON.stringify(home, null, 2))
  return home
}

// ---------------------------------------------------------------- ① 谁说的

test('CASE-WHO-01 宿主「重试」不是外面来的信，不能认领', () => {
  // 事故：2026-11-23 宿主对空正文写 kind:'retry'，classify 当 human，点一次重试
  // 就把他屋里那条普通会话认成她。修复：isBridgeMessage 只认 kind==='user'。
  assert.equal(isBridgeMessage('human', { kind: 'user' }), true)
  assert.equal(isBridgeMessage('human', { kind: 'retry', rpcId: 'r-1' }), false)
  assert.equal(isBridgeMessage('group', { kind: 'retry', scene: 'group' }), false)
})

test('CASE-WHO-02 群里别人说的话进 voice、不进 heard，且挂得上人', async () => {
  // 事故：群友的话混进 heard，之后分不清哪句是主人说的（认识人 S2-b，2026-11-23）。
  await withRoot(async (root) => {
    const cfg = { people: { others: { rememberOthers: true } } }
    const r = await rememberGroupMemberWord(root, {
      text: '我也觉得这个版本好用',
      who: { id: 'u-2', name: '小月' },
      config: cfg,
      day: 3,
      stage: 1,
    })
    assert.equal(r.written, true, r.why)
    const { events } = await readEvents(root)
    const ev = events.find((e) => e.id === r.id)
    assert.equal(ev.type, 'voice', '别人的话只能是 voice')
    assert.equal(ev.scene, 'group')
    assert.deepEqual(ev.who, { id: 'u-2', name: '小月' })
    assert.equal(events.some((e) => e.type === 'heard'), false, '不许混进 heard')
  })
})

test('CASE-WHO-03 不知道是谁说的：不记，宁缺不歪', async () => {
  // 事故：桥没报 speakerId/Name 时记成「不知道谁说了句话」，挂不到人身上还占额度。
  await withRoot(async (root) => {
    const cfg = { people: { others: { rememberOthers: true } } }
    const r = await rememberGroupMemberWord(root, {
      text: '这句话没有署名但很长',
      who: null,
      config: cfg,
      day: 3,
    })
    assert.equal(r.written, false)
    assert.equal(r.why, 'unknown-speaker')
    assert.equal((await readEvents(root)).events.length, 0)
  })
})

test('CASE-WHO-04 群里的主人说的进 heard，但不算「他来过」', async () => {
  // 事故：群聊 heard 被当联系人事件，冷落检测永远不触发（2026-11-08，m00394）。
  await withRoot(async (root) => {
    const r = await rememberGroupWord(root, {
      text: '我回来了，群里先说一声',
      who: { id: 'owner', name: '' },
      config: { memory: { hearEvery: 1 } },
      day: 3,
      stage: 1,
      sessionId: 's-group',
    })
    assert.equal(r.written, true, r.why)
    const { events } = await readEvents(root)
    const ev = events.find((e) => e.id === r.id)
    assert.equal(ev.type, 'heard')
    assert.equal(ev.scene, 'group')
    assert.equal(ev.who.id, 'owner')
    assert.equal(isContactEvent(ev), false, '群里聊两句不算来找过她')
  })
})

// ---------------------------------------------------------------- ② 交接页 / 换房

test('CASE-HANDOFF-01 carry 满 8 轮就过期，不再念旧页', () => {
  assert.equal(CARRY_TURNS, 8)
  assert.equal(carryExpired({ turns: CARRY_TURNS - 1, rotatedAt: new Date().toISOString() }), false)
  assert.equal(carryExpired({ turns: CARRY_TURNS, rotatedAt: new Date().toISOString() }), true)
})

test('CASE-HANDOFF-02 carry 过 3 天就过期；没有轮换时间不算过期', () => {
  assert.equal(CARRY_DAYS, 3)
  const old = new Date(Date.now() - (CARRY_DAYS * 86_400_000 + 60_000)).toISOString()
  assert.equal(carryExpired({ turns: 0, rotatedAt: old }), true)
  assert.equal(carryExpired({ turns: 0 }), false, '崩溃补建的会话没有时间基准，宁可多摆一次')
})

test('CASE-HANDOFF-03 交接页只在 rotatedTo 那间、且 carry 还在时打开', async () => {
  // 事故：issue #171，先回旧窗口时 carry 被清，等真搬进新房就再也不摆。
  await withRoot(async (root) => {
    await writeHome(root, { rotatedTo: 's-new', carry: '旧页' })
    assert.equal(await armHandoffFor(root, 's-new'), true, '新房第一句要摆')
    assert.equal(await armHandoffFor(root, 's-old'), false, '旧窗不摆')
    resetHandoff()

    await writeHome(root, { rotatedTo: 's-new', carry: '' })
    assert.equal(await armHandoffFor(root, 's-new'), false, '没有 carry 就不摆')
  })
})

test('CASE-HANDOFF-04 认回旧窗口：清 rotatedFrom、留 carry、不摆页', async () => {
  // 事故：issue #171，adoptTalkSession 把 carry 一起清了；修复后只清 rotatedFrom。
  await withRoot(async (root) => {
    await writeHome(root, { sessionId: 's-new', rotatedFrom: 's-old', rotatedTo: 's-new' })
    assert.equal(await adoptTalkSession(root, 's-old'), true)

    const saved = JSON.parse(await readFile(join(paths(root).root, 'home.json'), 'utf8'))
    assert.equal(saved.sessionId, 's-old')
    assert.equal(saved.rotatedFrom, undefined, '认回来就不再记着它是换下来的')
    assert.equal(saved.carry, '## 上次停在这\n- 旧话', 'carry 留着给新房')
    assert.equal(handoffArmed('s-old'), false, '旧窗口不摆')

    // 随后真搬进 rotatedTo 那间：carry 还在，页要补摆一次。
    assert.equal(await adoptTalkSession(root, 's-new'), true)
    assert.equal(await armHandoffFor(root, 's-new'), true)
  })
})

test('CASE-HANDOFF-05 没进过上下文就不算「看到」，撤页只在看到之后', () => {
  resetHandoff()
  armHandoff('s1')
  assert.equal(handoffArmed('s1'), true)
  assert.equal(handoffShown('s1'), false, '刚 arm 还没组装 prompt')
  markHandoffShown('s1')
  assert.equal(handoffShown('s1'), true)
  disarmHandoff('s1')
  assert.equal(handoffArmed('s1'), false)
  assert.equal(handoffShown('s1'), false)
})

// ---------------------------------------------------------------- ③ 静默失败

test('CASE-SILENT-01 事件流末尾停在半行：之后写的仍读得回来', async () => {
  // 事故：写到一半进程没了，后续每条都跟着坏；修复：appendLine 先补换行。
  await withRoot(async (root) => {
    await appendEvent({ type: 'seed', text: '起点' }, CTX, root)
    await appendEvent({ type: 'meta', text: '会被截断的一条' }, CTX, root)
    const file = paths(root).events
    const raw = await readFile(file, 'utf8')
    await writeFile(file, raw.slice(0, raw.length - 30))

    await appendEvent({ type: 'meta', text: '截断之后的第一条' }, CTX, root)
    const { events, skipped } = await readEvents(root)
    assert.deepEqual(events.map((e) => e.text), ['起点', '截断之后的第一条'])
    assert.equal(skipped, 1, '坏掉的只有原来那半行')
  })
})

test('CASE-SILENT-02 判决账末尾粘住半行：新记录仍写得进去、读得出来', async () => {
  // 事故：判决账若直接 append，会把新行粘在坏行后面，整段读不出。
  await withRoot(async (root) => {
    await writeFile(decisionsFile(root), '{"v":1,"at":"2026-11-01T00:00:00.000Z"')
    assert.equal(await recordDecision(root, {
      kind: 'proactive',
      why: '桌上没有可说的东西',
      woke: false,
      replied: false,
      model: false,
      source: 'scheduler',
    }), true)

    const r = await readDecisions(root, { days: 90 })
    assert.equal(r.total, 1, '坏行跳过，好行保留')
    assert.equal(r.decisions[0].code, 'no_material')
    assert.equal(r.decisions[0].source, 'scheduler')
  })
})

// ---------------------------------------------------------------- ④ Windows IO / 编码

test('CASE-WIN-01 中文路径下写事件流不炸、读得回来', async () => {
  // 事故：中文路径 + junction / VBS 在 Windows 上出过乱码与找不到路径。
  await withRoot(async (root) => {
    await appendEvent({ type: 'seed', text: '起点' }, CTX, root)
    await appendEvent({ type: 'meta', text: '中文目录里的一条' }, CTX, root)
    const { events } = await readEvents(root)
    assert.ok(events.some((e) => e.text === '中文目录里的一条'))
  }, 'fish-中文-')
})

test('CASE-WIN-02 带 BOM 的 JSON 读得回来，不因为一个看不见的字符整份丢掉', async () => {
  await withRoot(async (root) => {
    const file = join(root, 'bom.json')
    await writeFile(file, '\uFEFF{"ok":true,"n":1}', 'utf8')
    assert.deepEqual(await readJson(file, null), { ok: true, n: 1 })
  })
})

test('CASE-WIN-03 坏 JSON 不静默吞：改名留证，返回 fallback', async () => {
  await withRoot(async (root) => {
    const file = join(root, 'broken.json')
    await writeFile(file, '{"a":', 'utf8')
    assert.equal(await readJson(file, 'fallback'), 'fallback')
    const names = await readdir(root)
    assert.ok(names.some((n) => n.startsWith('broken.json.corrupt.')), `要留一份坏文件：${names.join(',')}`)
  })
})

// ---------------------------------------------------------------- ⑤ 缓存 / 派生键

test('CASE-CACHE-01 同一个 id、不同正文，派生结果不能命中上一份', () => {
  // 事故：派生缓存只按 id 算指纹，id 相同、正文不同会撞键，改口永远不生效。
  // 两句话等长、id 相同，只有称呼不一样；第二次必须按新正文算。
  const now = 1_800_000_000_000
  const a = [
    { id: 'e1', type: 'seed', text: '起点', day: 1 },
    { id: 'e2', type: 'utterance', text: '以后叫他「阿岸」。', day: 1 },
  ]
  const b = [
    { id: 'e1', type: 'seed', text: '起点', day: 1 },
    { id: 'e2', type: 'utterance', text: '以后叫他「阿川」。', day: 1 },
  ]
  assert.equal(a[1].text.length, b[1].text.length, '两条等长，排除长度偶然挡住撞键')
  assert.equal(deriveSelf(a, { now }).name, '阿岸')
  assert.equal(deriveSelf(b, { now }).name, '阿川', '同一 id 换了正文，必须重算')
})

test('CASE-VERSION-01 插件报的版本与 package.json 不分叉', async () => {
  // 事故：发版时只改了 package.json，`lib/index.js` 的 VERSION 还停在上一个版本，
  // 宿主与设置页看到的版本号对不上。
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(VERSION, pkg.version)
})
