/**
 * forktools.js —— fork 独有工具的注册收拢（B 方案第一类，2026-11-18）
 *
 * 为什么存在：index.js 是 fork 与上游都频繁改的热点（fork 相对 merge-base
 * +78/−11，几乎全在这 14 个 import 与十几处 register 调用）。上游每次加工具
 * 都动同一段 import 与同一个 for 数组，冲突反复发生。这里把 fork 独有的部分
 * 搬进新文件——**新文件对上游零冲突**（SOP 合并纪律第 1 条）。
 *
 * 行为逐字节不变的三个约束（改这里必须继续守住）：
 *   1. 顺序：fork 工具原来分两段（zoom/herOpen/localWatch 在 sub 之前；
 *      alarm/help/voice/meme/world/draw/formula/space 在 ask 之后、pronounAsk 之前）。
 *      这里用两个工厂函数忠实还原这两段，index.js 在原位置各展开一次。
 *   2. 包装：这些闭包只在这里**构造**，真正执行仍在 index.js 的
 *      withUseDuringRegistration 循环里——use: 记账一点不变。
 *   3. disposers：每项仍是「返回 dispose 函数」的形状，由 index.js 原循环统一收集。
 *
 * 这里只搬 fork 独有的工具注册。上游也有的（capture/look/speak/recall/…）
 * 留在 index.js；deriveSelfCached 是共享文件的调用点替换，也留在那里——
 * 那两类属于 B 方案第二类（深度耦合），本轮不动。
 */

import { registerZoom } from './zoom.js'
import { registerHerOpen } from './herfile.js'
import { registerLocalWatch } from './localwatch.js'
import { registerAlarm } from './alarm.js'
import { registerHelp } from './help.js'
import { registerVoice } from './voice.js'
import { registerMeme } from './meme.js'
import { registerWorld } from './world.js'
import { registerDraw } from './draw.js'
import { registerFormula } from './formula.js'
import { registerSpace } from './space.js'
import { registerDevice } from './device.js'

// 这两个注册点不在工具数组里，但也是 fork 独有文件——import 一并收拢到这里。
export { registerSkillCatalogGuard } from './skillcatalog.js'
export { sweepCaches } from './sweep.js'

/**
 * 第一段 fork 工具：原来紧跟在 registerWatch 之后、registerSub 之前。
 * @returns 注册闭包数组，元素形状与 index.js 里其余 register 项一致。
 */
export function forkToolRegistrarsBeforeSub(deps) {
  const { ctx, root, tenancy } = deps
  return [
    // fork.35（2026-11-03）：看过之后把某一格放大重看。不占额度，同一条一天最多 3 次。
    () => registerZoom(ctx, { root, tenant: tenancy }),
    // fork.47（2026-11-05）：他 QQ 递过来的文件落到 home/inbox，她调 her_open 自己读。
    () => registerHerOpen(ctx, { root }),
    // 2026-11-06：他直接递过来的本地视频，走同一条 vs 管线（input 换成本地路径）。
    () => registerLocalWatch(ctx, { root, tenant: tenancy }),
  ]
}

/**
 * 第二段 fork 工具：原来在 registerAsk 之后、registerPronounAsk 之前。
 */
export function forkToolRegistrarsAfterAsk(deps) {
  const { ctx, root, tenancy } = deps
  return [
    // fork.43（2026-11-04）：她自己定一个时刻。到点叫醒她一次，只能落在作息窗口内。
    () => registerAlarm(ctx, { root, tenant: tenancy }),
    // fork.44（2026-11-04）：查工具说明。说明书不常驻上下文，按需取（lib/toolguide.js）。
    () => registerHelp(ctx, { root }),
    // fork.46（2026-11-04）：把一句话说成声音。说不说由她定，不是自动管道。
    () => registerVoice(ctx, { root, tenant: tenancy }),
    // fork.53（2026-11-05）：发一张表情。文件名就是它的意思，挑哪张由她定。
    () => registerMeme(ctx, { root, tenant: tenancy }),
    // 2026-11-06：**她自己要的**（11-05 ask_owner 问天气/日期，一天没人答）。
    () => registerWorld(ctx, { root }),
    // 2026-11-08：**她自己要的**（11-08 ask_owner「能不能给我一样能把算式排成图片的东西」，
    // 他在卡片上点了可以）。做的是白板画笔：构图由她定，渲染只是执行她的每一笔。
    () => registerDraw(ctx, { root, tenant: tenancy }),
    // 2026-11-09：她用了两天 her_draw，评价「讲数学题用画图还是难用」。
    // 白板收坐标、适合示意图；这个是收**一段稿子**，成段推导用它（Edge 无头 + MathJax）。
    () => registerFormula(ctx, { root, tenant: tenancy }),
    // 2026-11-10：**她自己要的**（11-10 ask_owner「给我一个我能读也能写的小文件夹」，
    // 他在卡片上点了可以）。永久文件夹：只存文字，跨重启跨会话都在，不进账本。
    () => registerSpace(ctx, { root, tenant: tenancy }),
    // 2026-11-20（用户「执行」）：操作备用手机的屏幕。结构化动作 + 双名单硬闸
    // （硬禁区赢一切、操作区 allowlist）+ 审计在账本之外，root 只在部署期。
    () => registerDevice(ctx, { root, tenant: tenancy }),
  ]
}
