/**
 * 主线程「有人在等」的闸门（2026-12-02，issue #184 第四条）。
 *
 * 为什么要有它：后台的稳定指标一次抽样就是一次整份派生（两千多条事件时
 * 几百毫秒，大账本上 700ms 以上），而 Node 只有一个线程——抽样算的过程中
 * 设置页那几条路由只能排在后面。1.1.6 已经把稳定指标挪出请求路径，但那
 * 只保证「不等它算完」，没保证「它算的时候别人不被卡住」：外部用户 1.1.6
 * 复测，`/state` 仍要 3 秒，日志里四条路由同时 3080ms 收尾，就是被后台
 * 每 700ms 一段的抽样挡住的。
 *
 * 所以后台任务在每一段之间问一句「现在有人等着吗」，有人就停在那儿等，
 * 等页面这波请求过去再接着算。它只让后台让路，不改任何计算结果。
 */

let active = 0

/** 一条面向界面的请求开始处理。 */
export function enterLoad() {
  active += 1
}

/** 一条面向界面的请求处理完（异常路径也要走这里）。 */
export function leaveLoad() {
  if (active > 0) active -= 1
}

/** 现在有没有人在等（给后台任务判断用）。 */
export function loadBusy() {
  return active > 0
}

/**
 * 等到没人等了再往下走。后台任务在每一段重活之前 `await` 一次。
 *
 * `timeoutMs` 是兜底：万一有请求忘了 `leaveLoad`（或有人一直开着页面反复刷），
 * 后台也不能饿死，到点照样算——它比「永远不算」安全。
 *
 * @param {{ stepMs?: number, timeoutMs?: number, now?: () => number }} [opts]
 */
export async function waitQuiet({ stepMs = 40, timeoutMs = 15_000, now = Date.now } = {}) {
  if (active === 0) return true
  const started = now()
  while (active > 0) {
    if (now() - started >= timeoutMs) return false
    await new Promise((r) => setTimeout(r, stepMs))
  }
  return true
}
