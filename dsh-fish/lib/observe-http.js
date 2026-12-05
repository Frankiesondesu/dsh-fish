// @ts-check
/**
 * observe-http.js —— 观测台 HTTP 读写、信任栅栏与宿主辅助函数
 *
 * 从 observe.js 拆出：只管请求体解码、JSON 响应、连接信任校验与打开系统目录，
 * 不掺杂具体业务路由。
 */

import { spawn } from 'node:child_process'
import { looksMojibake } from './guard.js'
import { logLine } from './log.js'
import { enterLoad, leaveLoad } from './loadgate.js'

export const PREFIX = '/dsh-fish'

/**
 * @param {import('./types.js').HostContext | null | undefined} ctx
 * @param {string} key
 * @returns {any}
 */
export function safeGet(ctx, key) {
  try { return ctx?.get?.(key) } catch { return null }
}

/**
 * 用系统文件管理器打开一个目录（2026-11-17）。
 * win32 = explorer，darwin = open，其它 = xdg-open。
 * 只接受服务端算好的目录；explorer.exe 成功时也常回非 0 退出码，所以不看退出码。
 *
 * @param {string} dir
 * @returns {Promise<boolean>}
 */
export function openFolderInSystem(dir) {
  const cmd = process.platform === 'win32' ? 'explorer' : process.platform === 'darwin' ? 'open' : 'xdg-open'
  return new Promise((resolve) => {
    let child
    try {
      child = spawn(cmd, [dir], { detached: true, stdio: 'ignore', windowsHide: false })
    } catch {
      resolve(false)
      return
    }
    let settled = false
    /** @param {boolean} ok */
    const done = (ok) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(ok)
    }
    const timer = setTimeout(() => done(true), 800)
    child.on('spawn', () => done(true))
    child.on('error', () => done(false))
    child.unref()
  })
}

/**
 * @param {import('./types.js').HttpResponse} res
 * @param {number} code
 * @param {unknown} obj
 */
export function send(res, code, obj) {
  if (res.writableEnded) return
  const body = JSON.stringify(obj, null, 2)
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(body)
}

/**
 * readBody 超限（413）时原样回 413，返回 true；别的错误返回 false，交给调用方原来的处理。
 *
 * @param {import('./types.js').HttpResponse} res
 * @param {any} err
 * @returns {boolean}
 */
export function sentTooLarge(res, err) {
  if (err?.statusCode !== 413) return false
  send(res, 413, { error: String(err.message ?? 'body too large') })
  return true
}

/**
 * 读请求体（Buffer 数组拼完一次性按 UTF-8 解码，防止多字节汉字跨 TCP chunk 碎成 \uFFFD）。
 *
 * @param {import('./types.js').HttpRequest} req
 * @param {number} [maxBytes]
 * @param {{ mojibake?: boolean }} [opts]
 * @returns {Promise<string>}
 */
export function readBody(req, maxBytes = 1_000_000, { mojibake = true } = {}) {
  return new Promise((resolve, reject) => {
    /** @type {Buffer[]} */
    const chunks = []
    let size = 0
    let over = false
    req.on('data', (c) => {
      const b = Buffer.isBuffer(c) ? c : Buffer.from(c)
      size += b.length
      if (over) {
        if (size > 2 * maxBytes) req.destroy?.()
        return
      }
      if (size > maxBytes) {
        over = true
        chunks.length = 0
        const err = /** @type {Error & { statusCode?: number }} */ (new Error('body too large'))
        err.statusCode = 413
        reject(err)
        return
      }
      chunks.push(b)
    })
    req.on('end', () => {
      if (over) return
      const text = Buffer.concat(chunks).toString('utf8')
      if (mojibake && looksMojibake(text)) {
        const err = /** @type {Error & { statusCode?: number }} */ (new Error('正文不是 UTF-8，没递给她'))
        err.statusCode = 400
        return reject(err)
      }
      resolve(text)
    })
    req.on('error', reject)
  })
}

/**
 * 收原始字节，**不解码**（给 `.json.enc` 二进制加密备份恢复用）。
 *
 * @param {import('./types.js').HttpRequest} req
 * @param {number} [maxBytes]
 * @returns {Promise<Buffer>}
 */
export function readBodyBuffer(req, maxBytes = 1_000_000) {
  return new Promise((resolve, reject) => {
    /** @type {Buffer[]} */
    const chunks = []
    let size = 0
    let over = false
    req.on('data', (c) => {
      const b = Buffer.isBuffer(c) ? c : Buffer.from(c)
      size += b.length
      if (over) {
        if (size > 2 * maxBytes) req.destroy?.()
        return
      }
      if (size > maxBytes) {
        over = true
        chunks.length = 0
        const err = /** @type {Error & { statusCode?: number }} */ (new Error('body too large'))
        err.statusCode = 413
        reject(err)
        return
      }
      chunks.push(b)
    })
    req.on('end', () => {
      if (over) return
      resolve(Buffer.concat(chunks))
    })
    req.on('error', reject)
  })
}

/** @param {any} rejection */
function rejectionCode(rejection) {
  if (typeof rejection === 'number') return rejection
  const n = Number(rejection?.status)
  return Number.isFinite(n) && n >= 400 && n <= 599 ? n : 403
}

/** @param {any} rejection */
function rejectionMessage(rejection) {
  if (typeof rejection === 'number') {
    return rejection === 401
      ? 'unauthenticated（这条路由要 App 的登录 cookie，外部进程请用插件自带的本机投递口）'
      : 'forbidden（这个 Host 不认）'
  }
  const s = String(rejection?.message ?? '').trim()
  return s || 'forbidden'
}

/**
 * 路由慢过这个毫秒数就留一行日志（2026-11-29，issue #184）。
 *
 * 为什么要有它：`slowDeriveNote` 只挂在写身份文档那一处，设置页首屏那几条路由
 * 跑 600ms 一个字都不会留——外部用户报「越用越慢」时，日志里只有五条来自
 * 另一条路径的记录，真实的首屏成本完全看不见。闸门放在 `makeGuarded` 里，
 * 一处就能覆盖全部路由，不必改几十个 handler。
 */
export const SLOW_ROUTE_MS = 1000

/**
 * 信任栅栏：失败即拒绝（拿不到 connection 服务就 503，不放行）。
 *
 * @param {import('./types.js').HostContext} ctx
 * @param {string} root
 * @param {{ slowMs?: number }} [opts] 慢日志阈值，只有测试会改（默认 SLOW_ROUTE_MS）
 */
export function makeGuarded(ctx, root, opts = {}) {
  const slowMs = Number.isFinite(Number(opts.slowMs)) ? Number(opts.slowMs) : SLOW_ROUTE_MS
  /**
   * @param {(req: import('./types.js').HttpRequest, res: import('./types.js').HttpResponse) => Promise<any> | any} handler
   */
  return function guarded(handler) {
    /**
     * @param {import('./types.js').HttpRequest} req
     * @param {import('./types.js').HttpResponse} res
     */
    return async (req, res) => {
      const conn = safeGet(ctx, 'connection')
      if (!conn || typeof conn.requestRejection !== 'function') return send(res, 503, { error: 'connection service unavailable' })
      try {
        const rejection = conn.requestRejection(req)
        if (rejection) return send(res, rejectionCode(rejection), { error: rejectionMessage(rejection) })
      } catch (err) {
        logLine('warn', [
          '信任校验抛错，这次请求没进处理',
          `${req?.method ?? ''} ${req?.url ?? ''}`.trim(),
          String(/** @type {any} */ (err)?.message ?? err).slice(0, 160),
        ], root)
        return send(res, 503, { error: 'trust check failed' })
      }
      // 只量 handler 自己：信任校验是被挡掉的请求，和「这一页慢」是两件事。
      const t0 = Date.now()
      // 有人在等的时候，后台的重活（稳定指标）让路——见 lib/loadgate.js。
      enterLoad()
      try {
        await handler(req, res)
      } catch (err) {
        const code = /** @type {any} */ (err)?.statusCode ?? 500
        logLine(code >= 500 ? 'error' : 'warn', [
          '处理这条请求时抛错',
          `${req?.method ?? ''} ${req?.url ?? ''}`.trim(),
          `-> ${code}`,
          String(/** @type {any} */ (err)?.message ?? err).slice(0, 200),
        ], root)
        send(res, code, { error: String(/** @type {any} */ (err)?.message ?? err) })
      } finally {
        leaveLoad()
        const ms = Date.now() - t0
        if (ms >= slowMs) {
          logLine('warn', ['route slow', `${req?.method ?? ''} ${req?.url ?? ''}`.trim(), { ms }], root)
        }
      }
    }
  }
}

/**
 * 独立页面的替代品（浏览器直接敲 /dsh-fish 且带了认证时的说明页）。
 */
export const PAGE = [
  '<!doctype html>',
  '<html lang="zh-CN"><head><meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width,initial-scale=1">',
  '<title>鱼 · 观测台搬进 App 了</title>',
  '<style>',
  'body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0e1116;color:#d7dde5;',
  '  font:14px/1.7 -apple-system,"Segoe UI","Microsoft YaHei",sans-serif}',
  '.box{max-width:540px;padding:26px 30px;border:1px solid #262d36;border-radius:12px;background:#12161c}',
  'h1{font-size:16px;margin:0 0 12px;font-weight:600}',
  'p{margin:9px 0;color:#9aa4b2;font-size:13px;line-height:1.75}',
  'code{background:#1b212a;border:1px solid #262d36;border-radius:5px;padding:1px 6px;font-size:12px;color:#d7dde5}',
  '</style></head>',
  '<body><div class="box">',
  '  <h1>观测台搬进 App 里了</h1>',
  '  <p>这一页只能从 App 内部打开 —— 在浏览器里直接访问会被登录栅栏拦下。这是设计如此，不是坏了。</p>',
  '  <p>请到 <code>设置 → 鱼</code>：她的状态、她自己说过的话、日记、生长环境，都在那里。</p>',
  '  <p>她的数据仍然全部在 <code>~/.dsh-fish</code>，可以直接看文件。</p>',
  '</div></body></html>',
].join('\n')
