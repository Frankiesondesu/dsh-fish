// @ts-check
/**
 * observe-local.js —— 本地通路（fork，2026-11-01 起；1.1.2 合并时从旧 observe.js 整体搬来）
 *
 * 给进程外的 IM 网关（主仓 bridge）一条不经过宿主信任链的路：
 *   · `/local/ping`  探活 + 版本 + 端口发现
 *   · `/local/say`   递一句话（与 `/say`、桥接投递口共用 sayHandler，含投递去重）
 *   · `/local/steer` 她这一轮没跑完时插话
 *   · `/local/answer` 他点选项的回答送回来结算（ask/grant/keepsake 三种卡同一条路）
 *   · `/local/wake`  7788 查看器的「叫醒」按钮（与 /wake 同一实现）
 *
 * 为什么不走 guarded()：`guarded()` 走宿主 `connection.requestRejection()`，
 * 桌面版只有经 `dsh-app://` 自定义协议认证过的界面请求能过——进程外来的
 * （curl / 独立网关进程）一律 403。网关恰恰是"另一个进程替你递话"，绕不过去。
 * 所以这里只认**回环地址 + 共享密钥**：密钥首次启动时随机生成，落在 <root>/local.key。
 * 能读到那把密钥，本身就已经能读这个数据目录了，所以不额外扩大攻击面。
 *
 * 路由注册入口 mountLocalRoutes(env, webServer, disposers, sayHandler) 由 observe.js 调；
 * 其余文件只 import 本文件的纯函数（去重三件套 / steerToHer / steerMessage）。
 */

import fs from 'node:fs'
import { join } from 'node:path'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { rootDir } from './store.js'
import { PREFIX, send, readBody } from './observe-http.js'
import { wakeNow } from './scheduler.js'
import { talkSessionId } from './home.js'
import { resolveSessionAgent } from './observe-trip.js'
import { fishMessage, FISH_STEER_KIND } from './deliver.js'
import { answerCard } from './cardanswer.js'

/**
 * 「同一条消息只投一次」的短记忆（2026-11-25，插话 6/6 双投递事故）。
 *
 * 事故形状：她这一轮还没跑完时，桥走 `/local/steer` 插话；10 秒没回音就当失败、
 * 退回 `/local/say` 再投一次。可宿主忙的时候请求只是**慢**，不是没收到——服务端
 * 随后照样把它插进了那一轮。于是一条消息进了两次：插话一次、新回合一次。
 * 11-24 14:21–14:25 和 11-25 00:01 的六次全都是这个形状。
 *
 * 为什么不是「把超时加长」就完事：超时只降低概率，压不掉竞态；插话落地比 say 早
 * 还是晚，取决于两条连接谁先被处理。所以让两条路带**同一个 id**：先落地的那条
 * 把它记下来，后到的那条看到就如实回「已经投过了」，不再投。
 *
 * 只在内存里、有上限、10 分钟过期：这是投递去重，不是账本，不落盘。桥重启后
 * 会重新发现端口、重发它认为没送到的那条——那时旧 id 已经过期，行为回到
 * 「每条都投」，不会因为一次重启把她的话吞掉（宁可重，不可丢）。
 */
const DELIVERY_TTL_MS = 10 * 60_000
const DELIVERY_MAX = 500
const deliveredIds = new Map()

/** 测试用：清空投递去重表。 */
export function forgetDeliveries() {
  deliveredIds.clear()
}

/** 这条消息投过没有。 */
export function deliveryState(id) {
  const key = String(id ?? '').trim()
  if (!key) return ''
  const at = deliveredIds.get(key)
  if (at === undefined) return ''
  if (Date.now() - at > DELIVERY_TTL_MS) {
    deliveredIds.delete(key)
    return ''
  }
  return 'done'
}

/** 投递成功之后登记。id 为空（老桥 / 别的调用方）就什么都不做，行为与以前一致。 */
export function markDelivered(id) {
  const key = String(id ?? '').trim().slice(0, 120)
  if (!key) return false
  const now = Date.now()
  for (const [k, at] of deliveredIds) {
    if (now - at <= DELIVERY_TTL_MS) break
    deliveredIds.delete(k)
  }
  while (deliveredIds.size >= DELIVERY_MAX) deliveredIds.delete(deliveredIds.keys().next().value)
  deliveredIds.set(key, now)
  return true
}

/**
 * 投递去重的入口（2026-11-25）：同一条 QQ 消息可能先被插话、再被排队投一次。
 * 返回 { id, dup }；dup 为真时已经回过 200，调用方直接 return。
 * 1.1.2 起住在 sayHandler 里（observe-home.js），/say、/local/say、桥接投递口三路共用。
 *
 * @param {import('./types.js').HttpResponse} res
 * @param {Record<string, any>} body
 */
export function claimSayBody(res, body) {
  const id = String(body?.id ?? '').trim().slice(0, 120)
  if (id && deliveryState(id) === 'done') {
    send(res, 200, { ok: true, duplicate: true, note: '这条已经投过了（同一条消息不重复起回合）' })
    return { id, dup: true }
  }
  return { id, dup: false }
}

/**
 * 2026-11-08（用户选 A）：把一条新消息插进她**正在跑**的回合。
 *
 * 与 sayToHer 的区别，都是刻意的：
 *   · 不等 turn/end、不写 seen/talk 记账——① 已经记过「他来过」，② 不该重复记一轮；
 *   · 不替她决定要不要把两条一起答，也不加「他又发了一条」的系统旁白
 *     （deliver.js 记着教训：旁白会被她读成「有人对我说了这句话」）；
 *   · 消息本身到达就是通知。正文只带 ② 的原话（含桥加的 QQ 来源标注）。
 *
 * 宿主没有 steer 就如实失败，让桥退回排队——绝不假装插进去了（fork.13）。
 */
export async function steerToHer(ctx, text, deps = {}) {
  const root = deps.root ?? rootDir()
  const log = deps.log ?? (() => {})
  const sc = ctx?.sessionController

  let sid = ''
  try {
    sid = String(await talkSessionId(ctx, { root, log }) ?? '').trim()
  } catch (err) {
    return { ok: false, note: `没找到她现在的会话：${String(err?.message ?? err)}` }
  }
  if (!sid) return { ok: false, note: '没找到她现在的会话。' }

  // 当前回合正在跑时，resolveAgent 可能被宿主的 writer 占用（session/writer-held）。
  // 先走注册表拿活 agent——`ctx.get('agents').get(sid)` 是本项目已在用的入口
  // （出门/请走的结算就用它）；只有冷会话才退回 resolveAgent。
  let agent = null
  try {
    const reg = ctx?.get?.('agents') ?? ctx?.agents
    if (reg?.get) agent = reg.get(sid) ?? null
  } catch { /* 注册表不给就走下面的恢复 */ }
  if (!agent) {
    if (!sc) return { ok: false, note: '宿主没有会话服务，也拿不到活 agent，插不进去。' }
    try {
      agent = await resolveSessionAgent(sc, sid)
    } catch (err) {
      return { ok: false, note: `接不回她这一轮：${String(err?.message ?? err)}` }
    }
  }
  const r = steerMessage(agent, text)
  if (r.ok) log(`插话：把一条新消息放进她正在跑的回合（会话 ${sid}）`)
  return r
}

/**
 * 抽出这一层是为了能单测：不碰 home.json、不碰宿主 agent 的恢复。
 * 宿主没有 steer 就如实失败，让桥退回排队；正文原样递，不改写不加旁白。
 */
export function steerMessage(agent, text, { rpcId = `steer-${Date.now()}` } = {}) {
  if (typeof agent?.steer !== 'function') {
    return { ok: false, note: '这个宿主没有 steer，打断不了当前回合。' }
  }
  try {
    agent.steer(fishMessage(String(text), { kind: FISH_STEER_KIND, rpcId }))
    return { ok: true, steered: true, note: '' }
  } catch (err) {
    return { ok: false, note: `插话没成：${String(err?.message ?? err)}` }
  }
}

/**
 * 叫醒她一次的 handler 工厂：/wake（observe-home.js）与 /local/wake 用同一个工厂造，
 * 两条路的行为不许分叉（local-wake.test 用源码形状钉住这件事）。
 *
 * @param {{ ctx: any, root: string, log: (...a: unknown[]) => void }} deps
 */
export function createWakeHandler({ ctx, root, log }) {
  return async (/** @type {any} */ req, /** @type {any} */ res) => {
    if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' })
    // ?focus=browse：设置页那个「让她去刷 B 站」按钮（仅本机测试版）。
    // 传下去之后 wakeNow 会跳过「今天该不该醒」的判断，只做一件事：叫醒她，并让这一轮
    // 的处境明确指向 B 站首页。
    let focus = ''
    try { focus = new URL(String(req.url ?? '/'), 'http://localhost').searchParams.get('focus') ?? '' } catch { /* 解析失败就当没传 */ }
    const r = /** @type {any} */ (await wakeNow(ctx, { root, focus, log }))
    // 失败时补一个 error 字段：前端 jpost 只认得 error，不然界面只会显示「HTTP 409」，
    // 而真正的原因（「今天已经叫过三次了」这类）就在 r.why 里。
    send(res, r.ok ? 200 : 409, r.ok ? r : { ...r, error: r.why || '这次没叫醒' })
  }
}

/**
 * 挂上 /local/* 五条路。由 observe.js 在主路由注册完之后调一次。
 *
 * @param {import('./types.js').ObserveEnv} env
 * @param {any} webServer
 * @param {Array<() => void>} disposers
 * @param {import('./types.js').ObserveHandler} sayHandler 与 /say、桥接投递口共用的那个
 */
export function mountLocalRoutes(env, webServer, disposers, sayHandler) {
  const { ctx, root, flog } = env
  const LOCAL_KEY_FILE = join(root, 'local.key')

  /**
   * 叫醒她一次。与 /wake 同一实现（同一个 createWakeHandler 工厂造出来），
   * 同一把 local.key——能读它的人本来就能读这个数据目录，不扩大攻击面。
   */
  const handleWake = createWakeHandler({ ctx, root, log: flog('info') })

  function localKey() {
    try {
      const k = fs.readFileSync(LOCAL_KEY_FILE, 'utf8').trim()
      if (k.length >= 32) return k
    } catch { /* 还没有：下面生成 */ }
    const k = randomBytes(24).toString('hex')
    try {
      fs.mkdirSync(root, { recursive: true })
      fs.writeFileSync(LOCAL_KEY_FILE, k + '\n', { mode: 0o600 })
    } catch { /* 写不下去就让这次生成的 key 只活在内存里 */ }
    return k
  }

  /** 定长比较，别让密钥靠响应时间一位一位试出来。 */
  function sameKey(given) {
    const a = Buffer.from(String(given ?? ''))
    const b = Buffer.from(localKey())
    return a.length === b.length && timingSafeEqual(a, b)
  }

  function isLoopbackRequest(req) {
    const addr = String(req?.socket?.remoteAddress ?? '')
    return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1'
  }

  function localOnly(handler) {
    return async (req, res) => {
      if (!isLoopbackRequest(req)) return send(res, 403, { error: 'loopback only' })
      if (!sameKey(req.headers?.['x-fish-key'])) return send(res, 401, { error: 'bad key' })
      try {
        await handler(req, res)
      } catch (err) {
        send(res, /** @type {any} */ (err)?.statusCode ?? 500, { error: String(/** @type {any} */ (err)?.message ?? err) })
      }
    }
  }

  /**
   * 插话（2026-11-08，用户选 A）：她这一轮还没跑完时，把他又发的一条塞进同一回合。
   * 与 /local/say 共用同一把 local.key；正文原样递，不改写、不加旁白。
   */
  async function handleSteer(req, res) {
    if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' })
    let body = {}
    try { body = JSON.parse(await readBody(req) || '{}') } catch { return send(res, 400, { error: 'body 不是合法 JSON' }) }
    const text = String(body.text ?? '').trim()
    if (!text) return send(res, 400, { error: 'text 不能为空' })
    // 同一条消息只投一次（2026-11-25）：桥超时后会退回排队，这条可能早就落过一轮了。
    const deliveryId = String(body.id ?? '').trim().slice(0, 120)
    if (deliveryId && deliveryState(deliveryId) === 'done') {
      return send(res, 200, { ok: true, steered: false, duplicate: true, note: '这条已经投过了' })
    }
    const r = await steerToHer(ctx, text, {
      root,
      log: (...a) => console.log('[dsh-fish]', ...a),
    })
    if (r.ok && deliveryId) markDelivered(deliveryId)
    // 409 不是「接口坏了」，是「这台宿主插不进去」——桥要据此如实退回排队。
    return send(res, r.ok ? 200 : 409, r.ok ? r : { ...r, error: r.note || '没插进去' })
  }

  const localRoutes = [
    ['/local/ping', async (req, res) => {
      send(res, 200, { ok: true, version: env.deps?.version ?? '', pid: process.pid })
    }],
    // 与 /say、桥接投递口共用 sayHandler（含投递去重）——两条路的行为不会悄悄分叉。
    ['/local/say', sayHandler],
    // 2026-11-08（用户选 A）：她这一轮还没跑完时，桥把第二条插进同一个回合。
    ['/local/steer', handleSteer],
    // 2026-11-08：QQ 桥把他点选项的回答送回来（push 推卡 → 他回 QQ → 桥拦下 → 这里结算）。
    // 走 answerCard 与 DSH 卡片完全同一条路——ask/grant/keepsake 三种卡都认，不另写第二套结算。
    ['/local/answer', async (req, res) => {
      if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' })
      let body = {}
      try { body = JSON.parse(await readBody(req) || '{}') } catch { return send(res, 400, { error: 'body 不是合法 JSON' }) }
      const r = await answerCard(root, body)
      return send(res, r.ok === false ? 409 : 200, r.ok === false ? { ...r, error: r.why || '没答成' } : r)
    }],
    // 2026-11-07：7788 查看器的「叫醒」按钮走这条。
    ['/local/wake', handleWake],
  ]

  for (const [p, h] of localRoutes) {
    try {
      const d = webServer.register({ kind: 'prefix', path: PREFIX + p, handler: localOnly(h) })
      if (typeof d === 'function') disposers.push(d)
      else if (d && typeof d.dispose === 'function') disposers.push(() => d.dispose())
      console.log(`[dsh-fish] 本地通路已开 ${PREFIX}${p}（密钥：${LOCAL_KEY_FILE}）`)
    } catch (err) {
      console.warn('[dsh-fish] 本地通路注册失败', p, /** @type {any} */ (err)?.message ?? err)
    }
  }
}
