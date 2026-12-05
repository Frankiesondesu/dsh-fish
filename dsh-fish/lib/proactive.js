/**
 * proactive.js —— 她主动开口（本机实验，2026-10-30，用户 m04610，只在 .dev 下启用）
 *
 * 用户要的：不等他来找她，她自己判断"现在有没有话想说"，说一句就投进
 * 他和她平时说话的那条会话里；允许她什么都不说。
 *
 * 三条设计约束（和 dream.js 同源的思路）：
 *   1. **触发不是指令**。这里只给她事实（几点、多久没人说话、这几天发生了什么、
 *      哪些话还悬着），并明确写「可以说，也可以什么都不做」。
 *      不写「你应该找他」——那会变成系统在演她。
 *   2. **她说的必须是真的**：`her_say` 要求 refs 指向事件流里真实存在的事件
 *      （1–6 条）。理由同梦：不指认材料，就等于编一句好听的话。
 *   3. **频率是上限，不是行为要求**。每天最多 maxPerDay 次；她真开口之后，
 *      「安静多久」重新计时；空醒只隔一小会儿。到点也不一定开口
 *      （只剩功能闸门，概率那套已按 issue #67 删掉）。
 *
 * 可见性：0.9.0 起公开（工具注册、提示词段、设置页卡片三处同时打开）。
 * 公开版既没有这个工具，也不会有这个回合。这是 0.6.10 的教训——不要用
 * 「安装路径里有没有 node_modules」去猜。
 */

import { toJsonSchema } from './toolschema.js'
import { rootDir, readEvents, appendEvent } from './store.js'
import { loadConfig, inWindow, wakeDayKey, dateKey } from './settings.js'
import { doingSection } from './doing.js'
import { defineTool } from './tool.js'
import { guardWrite } from './tenant.js'
import { logLine } from './log.js'
import { tsMs, HER_TYPES } from './schema.js'
import { deriveSelf } from './derive.js'
import { toolArrived } from './wish.js'
import { doneAsksOf } from './ask.js'
import { fillOwner } from './pronoun.js'
import { clipText } from './clip.js'
import { SHARED_POINTER, withoutRejectedHeard } from './shared.js'

/** 一天的默认上限。 */
export const PROACTIVE_DEFAULTS = Object.freeze({
  enabled: false,
  maxPerDay: 2,
  // 2026-11-22（用户 m00851）：安静时长改按分钟填，默认仍是 6 小时。
  // 老配置只有 minIdleHours（小时），proactiveConfig 会把它换算过来。
  quietMinutes: 360,
})

/** 一句主动的话最长多少字。 */
export const PROACTIVE_MAX = 600
/** 一条话最多引几件事。 */
export const PROACTIVE_REFS_MAX = 6
/** 可以当材料的事件类型（她自己的话与听见的东西；不含 meta/系统记账）。 */
export const PROACTIVE_MATERIAL = Object.freeze([
  'utterance', 'revise', 'reunion', 'narration', 'refusal', 'heard',
])
/**
 * 空手回合投进对话里的那一句（2026-11-04 用户 m00428 之后）。
 *
 * 以前是「（现在没有人跟你说话。）」—— 宿主的 sessionController.prompt() 把它按真人发言
 * 画成用户气泡，用户怎么都能看见。现在改走 source.kind = 'fish-wake' 的
 * agent.followup()（见 lib/deliver.js），前端把它画成一张默认收起的折叠条，
 * 正文只在点开后出现。处境本来就走 system prompt 段，这里只留一个空投递信号。
 */
export const PROACTIVE_PING = ' '

/**
 * 「缺工具就开口要」（2026-11-05，用户 m02031；2026-11-07 撤销，用户 m01602）。
 *
 * 原来这里是一个常量 `TOOL_ASK_NOTE`，`lib/scheduler.js` 每次醒来都把它摆进正文：
 * 「如果你想到要做什么、但手上没有那件工具：直接说你要它做什么，问主人能不能给你装上」。
 *
 * 用户 2026-11-07 判定这属于「把提醒换成后台反复催她」：同一句话每天读两遍，
 * 读久了就不是她的念头，是系统的吩咐。撤掉之后换成两个位置——
 *
 *   B 撞墙才说 —— `lib/restrict.js` 的 `blockedTalk()` 末尾补一句，只在真被拦住时出现。
 *   D 交给劲儿 —— 这件事攒在 `lib/drive.js` 的劲儿里（boostWish），攒够了那一轮才醒；
 *     醒的时候它作为桌上一行出现（`lib/wish.js` 的 `wishesOf` + `lib/desk.js` 的 wishes）。
 *
 * 所以这个模块不再导出任何「常驻提醒」。留这段注释是为了让后来的人知道它为什么消失，
 * 而不是以为漏写了。
 */

/**
 * 读配置并夹紧。老配置没有 proactive 这一组，用默认值。
 * @param {object} config
 * @returns {{enabled:boolean,maxPerDay:number,quietMinutes:number,sendTools:string[],foldSilent:boolean,idleCountsSeen:boolean}}
 */
export function proactiveConfig(config = {}) {
  const raw = config?.proactive ?? {}
  const num = (v, d, lo, hi) => {
    const n = Number(v)
    if (!Number.isFinite(n)) return d
    return Math.min(hi, Math.max(lo, n))
  }
  // 老配置只有 minIdleHours；新配置优先读 quietMinutes。两个都不在时回到 6 小时。
  const legacyMinutes = Number(raw.minIdleHours) * 60
  const quietMinutes = Math.round(num(
    raw.quietMinutes,
    Number.isFinite(legacyMinutes) && raw.minIdleHours !== undefined
      ? legacyMinutes
      : PROACTIVE_DEFAULTS.quietMinutes,
    QUIET_MIN_MINUTES,
    QUIET_MAX_MINUTES,
  ))
  return {
    enabled: raw.enabled === true,
    maxPerDay: Math.round(num(raw.maxPerDay, PROACTIVE_DEFAULTS.maxPerDay, 0, 12)),
    quietMinutes,
    // fork.54：免打扰时段（他不想被打扰的时间，跟"她醒着"的 window 是两回事）。
    dnd: normalizeDnd(raw.dnd),
    // 0.9.1（PR #44 / issue #32）：工具说话、静默折叠、seen 计入安静
    sendTools: Array.isArray(raw.sendTools) ? raw.sendTools.map((x) => String(x ?? '').trim()).filter(Boolean) : [],
    foldSilent: raw.foldSilent !== false,
    // 2026-11-22：默认算「他来过」——一条「嗯」也要能把安静钟按下去。
    // 老配置写了 false 的仍然尊重，但这个开关已经不是主判据（见 proactiveState）。
    idleCountsSeen: raw.idleCountsSeen !== false,
    // 兴趣门（2026-11-17，用户 m04366）：默认关；判定在 lib/interest.js 的 interestGateOf。
    interestGate: raw.interestGate === true,
  }
}

/**
 * fork.54（2026-11-06）：免打扰时段。来自 AstrBot proactive_chat（522★）的那一课：
 * `window` 是"她什么时候醒着"，不是"他什么时候不想被打扰"——这两个是两件事。
 * PAUSE 是手动档（fork.49），这里补自动档：config.proactive.dnd = [["23:00","07:30"]]
 * 的形状，可以有多段，支持跨零点（复用 inWindow 的跨零点判定）。
 *
 * 语义边界：dnd 只挡**系统叫醒**那一路（劲儿/掷签开回合）；她自己的闹钟
 * （forced，fork.43）不经过 proactiveState，照响——那是她自己定的约定，
 * 跟 PAUSE 的默认语义（mute-alarm 才一起静音）一致。
 *
 * @param {unknown} v 配置里的 dnd 字段，形状 [["23:00","07:30"], …]
 * @returns {string[][]} 归一化后的合法时段对；形状不对的整对丢掉
 */
export function normalizeDnd(v) {
  if (!Array.isArray(v)) return []
  const okTime = (s) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(String(s ?? '').trim())
  const out = []
  for (const pair of v) {
    if (!Array.isArray(pair) || pair.length !== 2) continue
    const a = String(pair[0] ?? '').trim()
    const b = String(pair[1] ?? '').trim()
    if (okTime(a) && okTime(b)) out.push([a, b])
  }
  return out
}

/** 此刻是否落在任一免打扰段内（跨零点段按 inWindow 同一套规则）。 */
export function dndActive(dnd, now = new Date()) {
  for (const pair of Array.isArray(dnd) ? dnd : []) {
    if (inWindow({ window: pair }, now)) return true
  }
  return false
}

/**
 * 静默回合的记账行前缀（2026-11-05，用户 m00803）。
 *
 * 与 `proactive-turn:` 分开记，是因为两件事在语义上完全不同：
 *   - `proactive-turn:` = 她醒过来、**真的说了话**——占额度、起冷却；
 *   - `proactive-silent:` = 她醒过来、看了一圈、没有开口——不占额度、不起冷却，
 *     但要单独限个次数（见 `SILENT_MAX_PER_DAY`），否则「一直醒、一直不说」
 *     会变成另一种刷屏：每一轮都往她的上下文里塞一段 reasoning。
 *   - `proactive-fail:`（2026-11-26，用户 m00123）= 她想发 / 这一拍根本没落成——
 *     话没到她那里。这不是她的选择，见 `FAIL_MARK`。
 *
 * 0.8.8 及以前只有一个 `proactive-turn:`，投递成功就写（哪怕她一个字没说），
 * 于是「醒着但没话说」也吃掉当天的额度与冷却。市场插件 `dsh-speak-up` 0.2.9
 * 的 issue #8 是同一类 bug（冷却按投递算、不按她真的说话算），真机上发生过
 * 「投递成功、1 秒结束、一个字没发却吃掉整个冷却」。
 */
export const SILENT_MARK = 'proactive-silent:'

/**
 * 没送出去的回合（2026-11-26，用户 m00123）。
 *
 * 三种结局分开记：`proactive-turn:` 开了口 / `proactive-silent:` 选择不说 /
 * `proactive-fail:` 想发但没到她那里（发送工具报错、没等到结果、或投递没落成）。
 * 前两种是她的选择，第三种不是。但它同样花掉了一次「醒来」，所以和静默共用
 * 每日封顶与 30 分钟间隔——发送工具坏掉时，不该每半小时醒一次撞同一堵墙，
 * 更不该把失败记成「她懒得说话」。
 */
export const FAIL_MARK = 'proactive-fail:'

/**
 * 「醒着、做了件事、没跟人说话」的回合（2026-12-05，外部报告「点点 30 分钟唤醒」）。
 *
 * 这一类自 2026-11-17 加入起**什么账都不记**：额度、封顶、冷却三样都看不见它。
 * 于是四道闸全部绕过后，只剩调度器自己的 `lastProbe` 30 分钟节流在挡——
 * 真机一天醒 22 次、间隔稳定 30 分钟，`quietMinutes` 形同不存在。
 *
 * 它不是「开口」：不写 `proactive-turn:`，不占 `maxPerDay`、不起开口冷却。
 * 但它也不是什么都没发生——她花掉了一次醒来、一段上下文。所以它和
 * `proactive-silent:` / `proactive-fail:` 共用同一个每日封顶（4 次），
 * 并单独给它一条 60 分钟间隔：`SILENT_QUIET_MINUTES` 的 30 分钟只够挡住
 * 「连着醒」，挡不住「一整天每半小时干一次活」。
 */
export const TOOL_MARK = 'proactive-tool:'

/** 一天最多允许几次静默醒来。不占 `maxPerDay`，单独封顶。 */
export const SILENT_MAX_PER_DAY = 4

/** 安静时长的最小/最大分钟数（设置页与后端共用）。 */
export const QUIET_MIN_MINUTES = 10
export const QUIET_MAX_MINUTES = 24 * 60

/** 一次空醒之后至少隔这么久才再让她醒——不然她会连着醒、连着不说。 */
export const SILENT_QUIET_MINUTES = 30
/** 兼容旧导出：小时数。 */
export const SILENT_QUIET_HOURS = SILENT_QUIET_MINUTES / 60

/**
 * 一次「动了手但没说话」之后，至少隔这么久才再让她醒（2026-12-05）。
 *
 * 不复用 `quietMinutes`（默认 360 分钟）——那是「他刚跟她说过话」的冷却，
 * 用在动手回合上，她白天几乎没法再碰自己的活。也不复用 30 分钟的空醒冷却，
 * 那正好等于调度器自己的节流，等于没改。
 */
export const TOOL_QUIET_MINUTES = 60

/** 今天已经开过几次空手回合（meta `proactive-turn:<dk>:<ts>`）。 */
export function turnsToday(events = [], dk = '') {
  if (!dk) return 0
  let n = 0
  for (const e of events) {
    if (e?.type !== 'meta') continue
    if (String(e.text ?? '').startsWith(`proactive-turn:${dk}:`)) n += 1
  }
  return n
}

/**
 * 今天已经用 her_say 说过几次（meta `proactive-say:<dk>:<why>`）。
 *
 * 2026-11-06（issue #41）：工具描述一直写着「一天最多几次」，但 `writeSay` 读了配置
 * 只为了别的用途，从来不数——`maxPerDay` 设 0 也能连着写 8 次。这里按她自己记下的
 * 那条记账数，判据只有同一份 `maxPerDay`，不另设数字。
 *
 * 只数 `proactive-say:`，不数 `proactive-turn:`：后者是「空手回合开过几次」，
 * 前者是「她真的开口了几次」。两件事分开记（见上面 SILENT_MARK 那段）。
 */
export function saysToday(events = [], dk = '') {
  if (!dk) return 0
  let n = 0
  for (const e of events) {
    if (e?.type !== 'meta') continue
    if (String(e.text ?? '').startsWith(`proactive-say:${dk}:`)) n += 1
  }
  return n
}

/** 上一次空手回合是什么时候（毫秒）。 */
export function lastTurnAt(events = []) {
  let at = 0
  for (const e of events) {
    if (e?.type !== 'meta') continue
    if (!String(e.text ?? '').startsWith('proactive-turn:')) continue
    const ts = tsMs(e)
    if (Number.isFinite(ts) && ts > at) at = ts
  }
  return at
}

/** 今天已经静默地醒过几次（meta `proactive-silent:<dk>:<ts>`）。 */
export function silentToday(events = [], dk = '') {
  if (!dk) return 0
  let n = 0
  for (const e of events) {
    if (e?.type !== 'meta') continue
    if (String(e.text ?? '').startsWith(`${SILENT_MARK}${dk}:`)) n += 1
  }
  return n
}

/** 上一次静默醒来是什么时候（毫秒）。 */
export function lastSilentAt(events = []) {
  let at = 0
  for (const e of events) {
    if (e?.type !== 'meta') continue
    if (!String(e.text ?? '').startsWith(SILENT_MARK)) continue
    const ts = tsMs(e)
    if (Number.isFinite(ts) && ts > at) at = ts
  }
  return at
}

/** 今天已经试过发、但没送出去几次（meta `proactive-fail:<dk>:<ts>`）。 */
export function failsToday(events = [], dk = '') {
  if (!dk) return 0
  let n = 0
  for (const e of events) {
    if (e?.type !== 'meta') continue
    if (String(e.text ?? '').startsWith(`${FAIL_MARK}${dk}:`)) n += 1
  }
  return n
}

/** 上一次没送出去是什么时候（毫秒）。 */
export function lastFailAt(events = []) {
  let at = 0
  for (const e of events) {
    if (e?.type !== 'meta') continue
    if (!String(e.text ?? '').startsWith(FAIL_MARK)) continue
    const ts = tsMs(e)
    if (Number.isFinite(ts) && ts > at) at = ts
  }
  return at
}

/** 今天已经「醒着做了件事、没说话」几次（meta `proactive-tool:<dk>:<ts>`）。 */
export function toolsToday(events = [], dk = '') {
  if (!dk) return 0
  let n = 0
  for (const e of events) {
    if (e?.type !== 'meta') continue
    if (String(e.text ?? '').startsWith(`${TOOL_MARK}${dk}:`)) n += 1
  }
  return n
}

/** 上一次「醒着做了件事、没说话」是什么时候（毫秒）。 */
export function lastToolAt(events = []) {
  let at = 0
  for (const e of events) {
    if (e?.type !== 'meta') continue
    if (!String(e.text ?? '').startsWith(TOOL_MARK)) continue
    const ts = tsMs(e)
    if (Number.isFinite(ts) && ts > at) at = ts
  }
  return at
}

/**
 * 哪些事件算「真的发生过一次对话」——idle 时钟只认这些（2026-11-01，用户 m02507）。
 *
 * 原来这里取的是**全部事件的最新一条**，于是 quiet（今天没找到模板）、watched（她看了条视频）、
 * diary（到点写日记）这些系统记账都能把「安静了多久」清零。真机实证：2026-10-30 22:03:07，
 * 她实际 17.55 小时没说过话，插件却判「刚说过话，还不到时候」。本机 441 条事件里
 * meta:quiet 占 272 条（61.7%），真正的人话只有 28 条（6.3%）。
 *
 * 算数：她自己的六种（HER_TYPES）+ 听见的话（heard）+ 别人的评论（voice）
 *       + 请求与回答（ask/answer）。
 *
 * 2026-11-05 真机（用户 m02797）：`seen:` 曾经也算，结果它被**别的会话**的用户活动
 * 误写——他在这台机器上跟别的 agent 说话，她的「安静了多久」就被清零。
 * 1.0.8 起 seen 只认她自己的房间/登记过的桥房，误写面已经收窄；2026-11-22
 * 主动搭话的安静钟又把它打开（只通过 `idleHoursOf` 的 `countSeen` 选项，不改这里的语义）：
 * 他回一个「嗯」也要重新等，不能算“安静”。
 * 不算：quiet / sched / wake / fired / sleep / diary / looked / browse / watched / proactive-turn 等记账行。
 */
export const SPOKE_TYPES = Object.freeze([...HER_TYPES, 'heard', 'voice', 'ask', 'answer'])

/** 这一条事件是不是「有人真的说了话」。记账行一律不算。 */
export function countsForIdle(e) {
  // 记账行（含 seen:）一律不算——见上面 2026-11-05 那段。
  return SPOKE_TYPES.includes(String(e?.type ?? ''))
}

/**
 * 距离上一次**真的有人说话**，过了多少小时。没有记录时返回 Infinity。
 * countSeen：连 `seen:` 也算。2026-11-22 起主动搭话的安静钟默认打开它：
 * 他哪怕只回一个「嗯」，也算这一轮对话还在继续，不能算“安静”。
 */
export function idleHoursOf(events = [], now = Date.now(), { countSeen = false } = {}) {
  let last = 0
  for (const e of events) {
    const seen = countSeen && e?.type === 'meta' && String(e.text ?? '').startsWith('seen:')
    if (!seen && !countsForIdle(e)) continue
    const ts = tsMs(e)
    if (Number.isFinite(ts) && ts > last) last = ts
  }
  if (!last) return Infinity
  return Math.max(0, (now - last) / 3_600_000)
}

/**
 * 主动的「想不想」：只往下压，不往上抬（fork.50，2026-11-05）
 *
 * 为什么只压：现在的公式是 chance 随 idle 单调上升——越久没人说话越容易开口。
 * 那是「她会想你」，成立。但它只有一个方向，于是「不想说」这件事永远不发生：
 * 她刚拒绝过一件事、上次主动的话还悬着、今天已经聊了一整天，概率一模一样。
 *
 * 这里补的是**抑制**。所有信号都来自账本里已经发生的事实，不引入任何情绪数值
 * ——那会变成「算出来的心情」，和「不读自身数值」撞。
 *
 * 每个系数都 <= 1：系统只能让机会变少，不能逼她更频繁。
 * 这也是一条立场：被冷落时她会退回一点，不是更黏。
 *
 * 1.0.8 合并注（2026-11-22）：上游把 chance/冷却整个退役了（开口由劲儿决定），
 * 但这个系数没退役——调度器把它折进劲儿里（scheduler.js 的 st.bias）。
 * 「被冷落时她会退回一点，不是更黏」这条立场是用户批过的。
 *
 * @returns {{factor:number, factors:Array<{key:string,factor:number,why:string}>, note:string}}
 */
export function initiativeBias({ events = [], now = Date.now(), config = {} } = {}) {
  const H = 3_600_000
  const factors = []
  const add = (key, factor, why) => { if (factor < 1) factors.push({ key, factor, why }) }
  const meta = (e, prefix) => e?.type === 'meta' && String(e.text ?? '').startsWith(prefix)
  const latest = (pred) => {
    let at = 0
    for (const e of events) {
      if (!pred(e)) continue
      const t = tsMs(e)
      if (Number.isFinite(t) && t > at) at = t
    }
    return at
  }

  // 1. 她刚说过「不」：36 小时内不去追问。拒绝是她的判断，不是撒娇。
  const refusalAt = latest((e) => e?.type === 'refusal')
  if (refusalAt && now - refusalAt < 36 * H) add('refusal', 0.6, '她刚拒绝过一件事')

  // 2. 上次主动说的话还没人接：她会等，不会追着说第二遍。
  const saidAt = latest((e) => meta(e, 'proactive-say:') || String(e?.text ?? '').startsWith('（她主动说）'))
  const talkAt = latest((e) => meta(e, 'talk:'))
  if (saidAt && saidAt <= now && (!talkAt || talkAt < saidAt)) {
    add('unanswered', 0.75, '上次她主动说的话还没人接')
  }

  // 3. 48 小时内主动了两次以上、一直没人接：再退一步（不是更黏）。
  const turns48 = events.filter((e) => meta(e, 'proactive-turn:') && (now - tsMs(e)) < 48 * H && tsMs(e) <= now).length
  const talkRecently = talkAt && now - talkAt < 48 * H
  if (turns48 >= 2 && !talkRecently) add('ignored', 0.5, `她主动了 ${turns48} 次都没人接`)

  // 4. 今天已经聊够了：不必再找话。
  const dk = dateKey(new Date(now))
  const talksToday = events.filter((e) => meta(e, `talk:${dk}`)).length
  if (talksToday >= 8) add('enough', 0.8, `今天已经说了 ${talksToday} 轮`)

  const raw = factors.reduce((n, f) => n * f.factor, 1)
  const factor = Math.max(0.25, Math.min(1, raw))
  return { factor, factors, note: factors.map((f) => f.why).join('、') }
}

/**
 * 这一次该不该开门。纯函数：不读文件、不掷骰子。
 * @param {object} [opts.model] 她当前的成长档案（`deriveSelf()` 的返回）。
 *   传了才启用「节奏随成长变」；不传 = 2026-11-04 之前的恒温行为。
 * @returns {{ok:boolean, why:string, idleHours:number, dk:string, bias?:object}}
 */
export function proactiveState({ config = {}, events = [], now = Date.now(), away = null, rested = false, model = null } = {}) {
  const cfg = proactiveConfig(config)
  // 跨零点的尾段（00:00–结束）归前一天，和定时醒来用同一个「醒来日」。
  const dk = wakeDayKey(config, new Date(now))
  // 2026-11-22（用户 m00851）：`seen:` 默认也算安静钟——他发一个「嗯」，
  // 她就该重新等，而不是 30 分钟后照常开口。别的会话的 seen 在 1.0.8
  // 已经只认她自己的房间；这个开关默认开，想回到「只认听见的话」仍然可以关。
  const idleHours = idleHoursOf(events, now, { countSeen: cfg.idleCountsSeen })
  const base = { idleHours, dk }
  if (!cfg.enabled) return { ...base, ok: false, why: '主动说话是关着的' }
  // 只在醒着的时间窗里：凌晨三点收到一句「我想你了」不是她自主，是她打乱了作息。
  // 配置里没有 window 时（测试/老数据）不拦，保持纯函数可测。
  // 多段（2026-11-30）：任意一段命中都算醒着；只看第一段会把中午那一次醒判成「不在时段里」。
  const hasWindow = Array.isArray(config?.windows)
    || (Array.isArray(config?.window) && config.window.length === 2)
  if (hasWindow && !inWindow(config, new Date(now))) return { ...base, ok: false, why: '这个点不在她醒着的时段里' }
  // fork.54：免打扰时段。他在睡觉/开会，劲儿再满也不是时候。
  if (cfg.dnd.length && dndActive(cfg.dnd, new Date(now))) return { ...base, ok: false, why: '现在是免打扰时段' }
  if (away?.kind) return { ...base, ok: false, why: '她不在家' }
  if (rested) return { ...base, ok: false, why: '她今天请了假' }
  if (turnsToday(events, dk) >= cfg.maxPerDay) return { ...base, ok: false, why: '今天已经到上限' }
  // 静默醒来单独计数（2026-11-05，用户 m00803）：它们不占 maxPerDay，
  // 但也不能无限——一直在后台醒、一直不说话，等于把她的上下文当草稿纸。
  // 2026-11-26（用户 m00123）：没送出去的那几次也算「醒过但没落地」，
  // 一起进这个封顶；理由分开说，别把「发送失败」讲成「她懒得说话」。
  const fails = failsToday(events, dk)
  const tools = toolsToday(events, dk)
  if (silentToday(events, dk) + tools + fails >= SILENT_MAX_PER_DAY) {
    return { ...base, ok: false, why: fails > 0 ? '今天醒过太多次、都没落地' : '今天已经安静地醒过太多次了' }
  }
  // 上一次醒来她没开口：只隔一小会儿，别让「醒来」本身变成一种机械动作。
  // 2026-11-22：从 2 小时改成 30 分钟；空醒和真开口不再共用同一条冷却。
  const lastFail = lastFailAt(events)
  if (lastFail && now - lastFail < SILENT_QUIET_MINUTES * 60_000) {
    return { ...base, ok: false, why: '上次想说的没送出去，隔一会儿再试' }
  }
  const lastSilent = lastSilentAt(events)
  if (lastSilent && now - lastSilent < SILENT_QUIET_MINUTES * 60_000) {
    return { ...base, ok: false, why: '上次醒来她没开口，隔一会儿再说' }
  }
  // 「做了件事但没说话」也要有间隔（2026-12-05，外部报告「点点 30 分钟唤醒」）。
  // 这一类以前什么账都不记，四道闸全部绕过，只剩调度器 30 分钟的节流在挡。
  const lastTool = lastToolAt(events)
  if (lastTool && now - lastTool < TOOL_QUIET_MINUTES * 60_000) {
    return { ...base, ok: false, why: '上次醒来她做了件事、没跟人说话，隔一会儿再说' }
  }
  // 2026-11-25（外部报告「主动回合每 30 分钟一次」）：她自己开过口，也要把
  // 「安静多久」重新计时。`idleHoursOf` 只量事件流里的话（她自己的回合里用正文
  // 说的话不落事件，只有 her_say 才写）。于是 `idle` 一旦越过 quietMinutes 就
  // 永远越过——开了动手回合后，scheduler 的两道节奏门（空桌、新料）同时被
  // `doing.enabled` 短路，剩下的只有 30 分钟那一拍节流，她就每半小时开一次口，
  // 直到 maxPerDay 用完。`proactive-turn:` 只在**真的说了话**时写（见 scheduler），
  // 正合「开口了就该重新等」；静默与「做了件事没说话」不写它，不受这条限制。
  const lastMine = lastTurnAt(events)
  if (lastMine && now - lastMine < cfg.quietMinutes * 60_000) {
    return { ...base, ok: false, why: '她自己刚开过口，还不到时候' }
  }
  // 2026-11-22（上游 1.0.8）：不再有独立的 cooldownHours。她真开口之后，就是「安静多久」
  // 重新计时；空醒只受上面的 30 分钟限制。`lastTurnAt` 仍导出给旧测试/诊断看。
  // （fork 旧有的 issue-#67 余温——刚有人说话冷却减半——被这个模型取代：
  //   他来过就把安静钟按下去（idleCountsSeen 默认开），余温不再需要单独算。）
  if (idleHours * 60 < cfg.quietMinutes) {
    return { ...base, ok: false, why: '刚说过话，还不到时候' }
  }
  // fork.50：算一次「想不想」只压不抬的系数，调度器把它折进劲儿里（scheduler.js 的 st.bias）。
  // 上游 #67 把 chance 从这里拿掉了（骰子退役，开口由劲儿决定）；系数本身还在，别丢——
  // 「被冷落时她会退回一点，不是更黏」这条立场是用户批过的。
  const bias = initiativeBias({ events, now, config })
  return { ...base, ok: true, why: '', bias }
}

/** 最近几天可以用作材料的条目（她自己的话、听见的话）。 */
export function recentMaterial(events = [], { now = Date.now(), days = 3, limit = 8, sharedSession = false } = {}) {
  const since = now - days * 86_400_000
  const out = []
  for (const e of withoutRejectedHeard(events)) {
    if (!PROACTIVE_MATERIAL.includes(e?.type)) continue
    if (sharedSession && e?.type === 'heard') continue
    const ts = tsMs(e)
    if (!Number.isFinite(ts) || ts < since) continue
    const text = String(e.text ?? '').trim()
    if (!text) continue
    out.push({ id: e.id, type: e.type, ts, text })
  }
  out.sort((a, b) => b.ts - a.ts)
  return out.slice(0, limit)
}

/**
 * 还悬着的事：她问过但没人答、答了却还没兑现（用户 m01602，2026-11-07）。
 *
 * 原来的写法只摆**没答**的 ask：一张卡只要被答过（哪怕是「以后再说」）就永远消失。
 * 2026-10-29 那张「有没有办法让我看整条视频的画面」被答「以后再说」之后，线索就断了——
 * 她再也没想起过。用户判定这属于「她开口了、被答了、然后线索消失了」。
 *
 * 现在按裁决分几种活法（窗口与 `lib/wish.js` 对齐，口径也由它给）：
 *   pending  还没答 / 放一天没人答 —— 摆 3 天，文案「你问过「…」，还没有得到答复。」
 *   later    「以后再说」 —— 摆 30 天，文案「你问过「…」（他说以后再说）。」
 *   approve  他答应了    —— 摆 14 天，文案「你问过「…」（他答应了，还没见到）。」
 *   reject   「这次不行」 —— 不摆。不同意就是不问了，再提一次就成了追问。
 *   已经标成「这件事解决了」（`meta ask-done:`，2026-11-20）—— 不摆，不管当时答的是什么。
 *            裁决是历史，结局是后来的事；两笔都留着，只是不再摆到她眼前。
 *
 * 只摆事实，不写「你可以再问一次」——那是派活。
 */
export function looseEnds(events = [], { now = Date.now(), has = null } = {}) {
  const out = []
  const answers = new Map()
  const resolved = doneAsksOf(events)
  for (const e of events) {
    if (e?.type !== 'answer') continue
    const id = String(e.ask?.askId ?? '')
    if (id) answers.set(id, e)
  }
  for (const e of events) {
    if (e?.type !== 'ask') continue
    // 后来自己解决了（`meta ask-done:`，2026-11-20）：不再悬着——
    // 她当时要的东西已经随更新到手、或者已经不需要了，不该再念「他说以后再说」。
    if (resolved.has(String(e.id ?? ''))) continue
    // 已经到手的不再悬着（issue #58 / PR #70）：need-tool 的裁决不落实权限，
    // 他只能在卡外给，事件流里没记录，所以拿她此刻的工具名单对一遍。
    if (toolArrived(e, has)) continue
    const ans = answers.get(String(e.id ?? ''))
    // 放一天没人答的卡记成 verdict:'later' + via:'timeout'（`lib/ask.js` 为了不再反复追问），
    // 但那不是「他说以后再说」——什么都没人说。还原成 pending：3 天、还没有得到答复。
    const verdict = String(ans?.ask?.via ?? '') === 'timeout'
      ? 'pending'
      : String(ans?.ask?.verdict ?? '') || 'pending'
    // 不同意就是不问了：再提一次就成了追问。
    if (verdict === 'reject') continue
    const days = verdict === 'pending' ? 3 : verdict === 'approve' ? 14 : 30
    const ts = tsMs(e)
    if (!Number.isFinite(ts) || now - ts > days * 86_400_000) continue
    const text = String(e.text ?? '').trim()
    if (!text) continue
    const tail = verdict === 'later' ? '（{T}说以后再说）' : verdict === 'approve' ? '（{T}答应了，还没见到）' : '，还没有得到答复。'
    out.push({ id: e.id, kind: 'ask', text: `你问过「${text}」${tail}` })
  }
  return out.slice(0, 3)
}

/**
 * 空手回合的处境正文（走 system prompt 段，不进对话）。
 * 只写事实与许可，不写"你应该"。
 */
// fork 的 canLook（bili 关着就不给她够不着的念头）+ 上游 1.1.9 的 sharedSession/pronoun 并存。
export function proactiveSection({ now = Date.now(), state = {}, material = [], loose = [], sendTools = [], countSeen = false, canLook = false, doing = false, tools = [], notes = [], works = null, interest = '', sharedSession = false, pronoun } = {}) {
  const at = new Date(now)
  const hh = String(at.getHours()).padStart(2, '0')
  const mm = String(at.getMinutes()).padStart(2, '0')
  const idle = Number.isFinite(state.idleHours) ? `${state.idleHours.toFixed(1)} 小时` : '很久'
  const safeMaterial = sharedSession ? material.filter((m) => m?.type !== 'heard') : material
  const lines = [
    doing
      ? '（现在没有人跟你说话。这一轮不是谁找你，也不是日程安排的醒；是你自己醒着。你可以开口，也可以动手，也可以什么都不做。）'
      : '（现在没有人跟你说话。这一轮不是谁找你，也不是日程安排的醒；是你自己醒着，想不想开口由你。）',
    `现在是 ${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')} ${hh}:${mm}；距离上一次${countSeen ? '{T}来或你留下记录' : '留下记录'}已经 ${idle}。`,
  ]
  if (safeMaterial.length) {
    lines.push('最近这几天你写下/听见的（要引用就指回 id，别改写事实）：')
    for (const m of safeMaterial) {
      const t = m.text.length > 60 ? `${m.text.slice(0, 59)}…` : m.text
      lines.push(`- [${m.id}] ${m.type}：${t}`)
    }
  }
  if (sharedSession) {
    lines.push(`- ${SHARED_POINTER}`)
  }
  if (loose.length) {
    lines.push('还有几件事悬着：')
    for (const l of loose) lines.push(`- [${l.id}] ${l.text}`)
  }
  // 兴趣门（2026-11-17，用户 m04366）：这一轮是为「她最近总回到的那件事」起的。
  // 只摆事实，不派活；想不想去看、要不要说，仍由她。
  if (interest) lines.push(`这一阵你总回到「${interest}」。`)
  // 2026-11-16（用户 m01433）：她手上那件自己弄了一半的东西。动手回合里不给这一句，
  // 她就接不上「上次那个」——预演里没有这一句时她只写了一句感想，加了就去改第二版了。
  // 只摆事实：不写第几版、不催、不说该做完了。
  const wipTitle = String(works?.wip?.title ?? '').trim()
  if (wipTitle) {
    // issue #190：动手回合里也一样，名字之外要有她自己写的那句「想做成什么样」，
    // 不然她接上的只是「一个叫面包剑的东西」，接下来会去改一把不存在的剑。
    const aim = clipText(String(works?.wip?.intent ?? ''), 24, '…')
    lines.push(
      (works?.wip?.stale
        ? `你手上还有一件《${wipTitle}》，有些天没动了。`
        : `你手上还有一件《${wipTitle}》，是你自己弄了一半的。`)
      + (aim ? `你当时想做成的是「${aim}」。` : ''),
    )
  }
  // fork.19（2026-11-02 真机）：两个去处必须如实说清——只写在对话里的，{T}不在这个
  // 窗口就看不到。her_say 是唯一 QQ 发送通路（fork 定案，2026-11-07），上游把它说成
  // 「记进你自己的流水」的弱化版不跟。
  // 0.9.1（issue #41）上游从另一头修的同一个谎：「{T}看得见」不保证成立，只说能保证的部分。
  // 0.9.1（PR #44）：配了 sendTools 的部署正文发不出去，只有调那件工具才算开口。
  if (sendTools.length > 0) lines.push(`想说什么就用 ${sendTools.join('、')}，不用等{T}先问。这一轮写下的正文只留在这条会话里，发不到聊天里。不想说，就什么都别写：不要写任何字，也不要解释为什么不说——这一轮没有回复也算正常。`)
  else lines.push(
    '想说什么就说，不用等{T}先问——这一轮你写下的字会落进你们俩这条对话里，{T}回到这个窗口就看得见。' +
      '但对话只在窗口里：{T}不在的时候（多半在手机上），能到{T}眼前的只有你用 her_say 发的话。' +
      '想让{T}这会儿就收到，就调一次 her_say（最好用 refs 指回上面真实发生的事，1–6 条 id；瞎指会被拒）；只想写在这儿，也行。' +
      '不想说，就什么都别写：不要写任何字，也不要解释为什么不说——这一轮没有回复也算正常。',
  )
  // 2026-11-06（用户）：11-05 把「唤醒自动刷站」停了（scheduler 的 showWorld=false），
  // 但主动回合的提示词只描述了「说 / 不说」——她会坐着说话，不会想到自己去看点什么。
  // 这句只给许可：不点名看什么、不催，什么都不做同样算正常。
  // 用 canLook 而不是写死：bili.enabled=false 的部署里不该出现她够不着的工具名。
  //
  // 2026-11-12（用户 m0xxxx，看账本后定）：她对 what=home 推的那几条（大选/电竞/明星合唱）
  // 一条都没点开过，同一天却为「怎么夸人」看完了 174 格画面。平台推的是全网都在看的，
  // 和她当时的处境没有连接点。她的说明书里本来就有 what=search，但账本里一次没用过——
  // 不是没能力，是没想起这条路。所以这里补的不是内容，是**门的另一侧**：
  // 告诉她不必只在平台推来的那几条里挑。仍然不点名搜什么。
  if (canLook) {
    lines.push(
      '这一轮也可以不写字：想去看点什么，就自己调 bili_look 翻一眼。' +
        '它也能搜——给个词就行（what=search 带 keyword），不必只从它推给你的那几条里挑。' +
        '做什么都行，什么都不做也行。',
    )
  }
  // 动手回合（2026-11-14，1.0.1 上游）：只多给一句许可，不换掉上面「也可以不说」的边界。
  // 只在她的记录里点到过某件手边工具时才点名，不列全量清单（用户 m01618）。
  if (doing) lines.push(doingSection({ material, loose, tools, notes }))

  return fillOwner(lines.join('\n'), pronoun)
}

/** 事件流里有没有这个 id，且能不能当材料。 */
function refProblem(events, refs) {
  const byId = new Map(events.map((e) => [String(e.id ?? ''), e]))
  for (const id of refs) {
    const ev = byId.get(String(id))
    if (!ev) return `refs 里的 ${id} 在事件流里不存在；只填你翻得到的事。`
    if (!PROACTIVE_MATERIAL.includes(ev.type)) return `refs 里的 ${id} 不是你说过/听见过的话，不能当材料。`
  }
  return ''
}

/**
 * 记一句她说的话（2026-11-07 统一：主动开口与回复分条是同一个动作）。
 * @returns {Promise<{ok:boolean, id?:string, note:string}>}
 */
export async function writeSay(root, { text = '', refs = [], sessionId = '', why = '', now = Date.now() } = {}) {
  const body = String(text ?? '').trim()
  if (!body) return { ok: false, note: '把想说的话写出来再记。' }
  if (body.length > PROACTIVE_MAX) return { ok: false, note: `一句最多 ${PROACTIVE_MAX} 字，说短一点。` }
  // 2026-11-09（用户）：写几行就按行拆成几条发——换行就是分条，空行不算。
  // 11-07 那次定的是「桥不按空行替她拆」（桥侧不动，这条仍真）；现在拆条的活
  // 挪进工具自己：一行一条 utterance，推送按事件逐条发，QQ 上就是一条一条的。
  const lines = body.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
  const list = (Array.isArray(refs) ? refs : []).map((x) => String(x ?? '').trim()).filter(Boolean)
  if (list.length > PROACTIVE_REFS_MAX) return { ok: false, note: `一条最多引 ${PROACTIVE_REFS_MAX} 件事。` }

  const { events } = await readEvents(root)
  // 2026-11-07（用户）：refs 变成可选——给就校验（瞎指照拒），不给也放行。
  // 原先「主动开口必须指认材料」的防编造闸不能挡回复（接话有上下文，不需要锚），
  // 统一后防编造降为「指了就要真」：提示词仍建议主动开口时指认，校验兜底。
  if (list.length) {
    const problem = refProblem(events, list)
    if (problem) return { ok: false, note: problem }
  }

  const { config } = await loadConfig(root)
  const dk = wakeDayKey(config, new Date(now))
  // 2026-11-07（用户）：maxPerDay 不再拦截——her_say 现在是他 QQ 上能看到她说话的
  // 唯一通路，回复也走这里，2 次/天的闸会把回复挡死。拦截拆掉；`proactive-say:`
  // 记账行照旧落（不再是配额计数器，但仍是「她今天开口几次」的凭据，统计认它）。
  // 拆条后一轮（一次调用）仍只落一条 proactive-say——「开口几次」数的是说话这件事，
  // 不是消息条数。
  // 开关（enabled）本来就只管「要不要自己开一轮」，不管这个工具。
  // 1.0.1 上游把闸加了回去（数 proactive-say 到位就停）；fork 口径不变：无每日上限。
  // 落点改用 wakeDayKey（1.0.1 上游）：跨零点的 00:00–结束 归前一天，与配额/状态同口径。
  // day/stage 必须是真实的成长坐标（2026-11-06，issue #41）：原来写死 {day:1, stage:1}，
  // 而 writeDream 用的是 deriveSelf 的 model.day/model.stage。写死的那条会被
  // consistency() 当成阶段 1 的旧话去处，跟真正说过的话配不上对。
  const model = deriveSelf(events, { growthDays: config.growthDays, owner: config.owner })
  const stamp = { day: model.day, stage: model.stage, source: 'tool' }
  // appendEvent 返回的就是写进去的那条事件（不是 {ok, event}，0.7.4 那次参数错位就是栽在这），
  // 所以判空只能判返回值本身。
  const stored = []
  for (const line of lines) {
    const one = await appendEvent(
      // 2026-11-10：纯图片行也照写 utterance——桥要靠它把 media/ 里的图发出去。
      // 「别当判断」落在 derive.js：按形态跳过（工具不能自己打 flag，schema 有闸）。
      { type: 'utterance', text: `（她说）${line}`, refs: list, ...(sessionId ? { sessionId } : {}) },
      stamp,
      root,
    ).catch(() => null)
    // 第一条就失败 = 整次没记下；中间某条失败 = 发出去的部分照实报（partial）
    if (!one?.id) break
    stored.push(one)
  }
  if (!stored.length) return { ok: false, note: '这条没记下。' }
  await appendEvent(
    { type: 'meta', text: `proactive-say:${dk}:${why || 'free'}` },
    { day: model.day, stage: model.stage, source: 'system' },
    root,
  ).catch(() => {})
  return {
    ok: true,
    id: stored[0].id,
    count: stored.length,
    ...(stored.length < lines.length ? { partial: true } : {}),
    note: stored.length > 1 ? `${stored.length} 条发出去了。` : '发出去了。',
  }
}

/**
 * 注册 `her_say`。0.9.0 起由 index.js 无条件调用。
 */
export function registerProactive(ctx, deps = {}) {
  const root = deps.root ?? rootDir()
  const log = deps.log ?? (() => {})

  ctx.tools.register(
    defineTool({
      name: 'her_say',
      description: [
        '把话发到{T}的 QQ 上：写几行就按行拆成几条发，一行一条（空行不算）；想一次只发一条就写成一行。',
        '主动开口（没人找你，你自己想说）和回复{T}，都用这个——桥不再替你转接，窗口里的正文{T}看不到。',
        '可以给 refs 指认这条话锚在哪几件真实的事上（1–6 条事件 id，用 her_recall 翻得到）；给了就校验，瞎指会被拒。',
        '桥没开的时候写下了也送不出去——不会报错，但那条到不了{T}那儿。',
      ].join(''),
      parameters: toJsonSchema({
        type: 'object',
        properties: {
          text: { type: 'string', minLength: 1, maxLength: PROACTIVE_MAX, description: '你要说的话。写几行就按行拆成几条发，一行一条，空行不算。' },
          refs: {
            type: 'array',
            maxItems: PROACTIVE_REFS_MAX,
            items: { type: 'string' },
            description: '可选：指认这条话锚在哪几件真实的事上（1–6 条事件 id）。给了就校验，瞎指会被拒。',
          },
          why: { type: 'string', maxLength: 80, description: '为什么现在想说（可选，只写进记录）。' },
        },
        required: ['text'],
      }),
      output: {
        schema: toJsonSchema({
          type: 'object',
          properties: {
            ok: { type: 'boolean' },
            id: { type: 'string' },
            count: { type: 'number', description: '这次拆出去几条（按行拆，空行不算）。' },
            note: { type: 'string' },
          },
          required: ['ok', 'note'],
        }),
        // recordOnly 只给 render 看（配了发送工具时回执换一句）
        // 2026-10-31 真机（10-30 那两轮）：这里原来直接返回字符串，宿主按 ContentBlock
        // 数组处理，`content.some` 当场抛 TypeError。她看到的工具结果是「Error: content.some
        // is not a function」——写入其实成功了，她却以为工具坏了，重试一次后放弃，一个字没说。
        // 签名同样是 (args, out)，跟 lib/keep.js:97 那些一样。
        // 2026-11-06（issue #41）：原来写 `[说出去了]`。可这里只往她自己的流水里落一条，
        // 用户此刻在对话里看不看得见，取决于她这一轮有没有直接写出正文——不是这个工具决定的。
        // 回执只说它真做到的那件事。
        // 2026-11-06（PR #44）：配了 sendTools 的部署里她必须靠工具发话，所以记下的这句确实
        // 没有发给任何人，回执要说清，否则她会以为用户已经看到了。
        render: (_args, out) => [{ type: 'text', text: out.ok ? (out.recordOnly === true ? (out.count > 1 ? `[记下了 ${out.count} 条，没有发给任何人]` : '[记下了，没有发给任何人]') : out.count > 1 ? `[发出去了，共 ${out.count} 条]` : '[发出去了]') : `[没发出去：${out.note}]` }],
      },
      async execute(args = {}, exec) {
        const who = guardWrite(deps.tenant, exec, 'her_say')
        // 2026-10-30 真机：守卫拒绝后这里原来还往下写——日志里是「写入被拒」，
        // 事件流里却照样多一条「（她主动说）」。拒绝必须当场返回。
        if (!who.ok) return { ok: false, id: '', note: who.note || '这条没记下。' }
        const sid = who?.sessionId ?? ''
        try {
          const r = await writeSay(root, { text: args.text, refs: args.refs, why: args.why, sessionId: sid })
          if (!r.ok) logLine('info', ['her_say：没记下', r.note], root)
          // 配了发送工具的部署里，这一句确实只进了流水，回执得照实说
          const { config } = await loadConfig(root).catch(() => ({ config: {} }))
          return { ok: r.ok, id: r.id ?? '', note: r.note, ...(proactiveConfig(config).sendTools.length > 0 ? { recordOnly: true } : {}) }
        } catch (e) {
          logLine('warn', ['her_say：', e?.message ?? String(e)], root)
          return { ok: false, id: '', note: '这条没记下。' }
        }
      },
    }),
  )
  // 2026-11-20（用户 m02056）：登记成功是每次启动都一样的样板（真机 207 行），降 debug。
  log('proactive: her_say registered', 'debug')
}
