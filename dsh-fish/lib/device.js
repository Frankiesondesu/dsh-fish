/**
 * device.js —— her_screen：操作那台备用手机的屏幕（2026-11-20，用户「执行」）
 *
 * 背景：她住在备用手机的 proot 容器里（也会迁回 PC）。「手机」这个物理设备
 * 对她原本不存在——这层给她一双受限的手：截图、点、滑、打字、开指定的 app。
 *
 * 安全形态（2026-11-20 讨论，用户拍板 B 路线）：
 *   - **平台闸在最外层（2026-11-22，用户定案）**：她住在电脑上时整个工具不可用
 *     （status/apps 一起拒，一个 adb 进程都不起）。判据 onPhone() 看运行环境、
 *     不进设置——配置能改，环境改不了；它站在 device.enabled 前面，跟开关无关。
 *   - **root 用在部署期，运行时没有 root 路径**：root 只负责把 adbd 钉成
 *     TCP 常驻（deploy/termux/adbd-persist.sh），她这边只会 execFile `adb`，
 *     收的是结构化动作，**绝不透传原始 shell 字符串**。
 *   - **硬禁区赢一切**：系统界面/设置/安装器/电话/短信/微信/QQ/支付宝这类，
 *     就算被用户误加进操作区也动不了（isHardDenied）。
 *   - **操作区是 allowlist**：只有前台（或目标）在 device.allowApps 里才动手。
 *     名单外不弹审查——回执说清差在哪、怎么补，让 ask_owner 走人工。
 *   - **每次都查前台包名**：动作执行前现查现判，不缓存——她开着 A 去点 B
 *     这种漂移挡得住。
 *   - **审计在账本之外**：动作只进 `device-actions.jsonl`（元数据：动作/包名/
 *     成败），**不进账本**——逐 tap 记账会把账本撑爆（账本只增不改，那是
 *     给「她的话」用的，不是给手势用的）。
 *
 * fork.13 口径：回执必须为真。monkey 注入成功只说明「启动请求交出去了」，
 * 不说明「已经到前台」——回执就这么说，让她再 status 看一眼。
 */

import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, writeFile, appendFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { platform as osPlatform, release as osRelease } from 'node:os'
import { join } from 'node:path'

import { toJsonSchema } from './toolschema.js'
import { rootDir } from './store.js'
import { loadConfig } from './settings.js'
import { defineTool } from './tool.js'
import { guardWrite } from './tenant.js'

const run = promisify(execFile)

/** 被闸下来的动作：note 用 decideAction 给的真话，不走 adb 异常那条路。 */
class Rejected extends Error {}

/** 要碰屏幕的动作——其余（status/apps）是只读元信息。 */
const SCREEN_ACTIONS = ['screencap', 'tap', 'swipe', 'text', 'back', 'home', 'open_app']

// ---------------------------------------------------------------- 禁区与许可

/**
 * 硬禁区：连设置都改不了的一层。QQ 也在里面——桥的 bot 小号就装在这台手机上，
 * 让她「操作 QQ」等于让她替小号说话，那条通路必须只走 her_say。
 */
const HARD_DENY = [
  'android',                        // 系统壳（锁屏/窗口框架常以它为焦点）
  'com.android.systemui',           // 锁屏与状态栏
  'com.android.settings',
  'com.android.packageinstaller',
  'com.google.android.packageinstaller',
  'com.android.permissioncontroller',
  'com.android.server.telecom',
  'com.android.incallui',
  'com.android.dialer',
  'com.android.mms',
  'com.google.android.apps.messaging',
  'com.tencent.mm',                 // 微信
  'com.tencent.mobileqq',           // QQ（bot 小号所在）
  'com.eg.android.AlipayGphone',    // 支付宝
]

/** 包名形态兜一层：钱、话、账、装。宁可拦错（回执说清），不放过。 */
const HARD_DENY_RE =
  /(bank|pay|wallet|alipay|tenpay|unionpay|telecom|dialer|incall|mms|sms|message|installer|permission|sim|authentication)/i

export function isHardDenied(pkg) {
  const p = String(pkg ?? '')
  return HARD_DENY.includes(p) || HARD_DENY_RE.test(p)
}

/** 包名只认 Android 形态——它要进 execFile 参数，不能带壳字符。 */
export function isSafePackageName(pkg) {
  return /^[A-Za-z0-9._]{1,120}$/.test(String(pkg ?? ''))
}

// ---------------------------------------------------------------- 平台闸

/**
 * 宿主痕迹路径：proot-distro 默认把共享存储绑进容器（/sdcard 在容器里可见，
 * 读写要另开）；Termux 前缀绑不绑随版本，探到算数。电脑上这些路径不存在。
 */
const PHONE_HINT_PATHS = ['/sdcard', '/storage/emulated/0', '/data/data/com.termux/files/usr']

/**
 * 她现在是不是住在手机上——平台闸的唯一判据（execute 与测试共用）。
 *
 * 不做成设置：这道闸的意义是「电脑上就是没有这只手」，配置能改，环境改不了；
 * 它站在 device.enabled 前面，跟开关无关。
 *
 * 判据（默认全否，见到宿主是 Android 的痕迹才放行）：
 *   - Termux 原生 node 的 platform 就是 'android'——直接真；
 *   - win32/darwin 直接假——电脑；
 *   - linux（proot 容器）：任一痕迹为真——内核版本串带 android（uname 不被
 *     proot 拦，但有的 ROM 内核串不带这个词，所以不能只靠它）、Termux 环境
 *     变量漏进了容器、或宿主痕迹路径存在。
 */
export function onPhone(over = {}) {
  const platform = over.platform ?? osPlatform()
  if (platform === 'android') return true
  if (platform !== 'linux') return false
  if (/android/i.test(over.release ?? osRelease())) return true
  if ('TERMUX_VERSION' in (over.env ?? process.env)) return true
  const probe = over.exists ?? existsSync
  for (const p of over.paths ?? PHONE_HINT_PATHS) {
    try { if (probe(p)) return true } catch { /* 探不了的当没有 */ }
  }
  return false
}

/**
 * 操作许可，唯一的判据来源（execute 与测试共用）。
 * @returns {{ok: boolean, why: string}} why 是给她的真话：差在哪、怎么补。
 */
export function decideAction({ enabled, allowApps, denyApps, pkg }) {
  if (!enabled) return { ok: false, why: '没开：device.enabled 还没打开（设置里开）。' }
  if (!isSafePackageName(pkg)) {
    return { ok: false, why: '取不到当前前台是哪个应用（可能锁屏了，或屏幕没亮）——先亮屏解锁再试，或先用 status 看一眼。' }
  }
  if (isHardDenied(pkg)) {
    return { ok: false, why: `「${pkg}」在硬禁区——这一层连设置都改不了，别再试了。` }
  }
  if ((denyApps ?? []).includes(pkg)) {
    return { ok: false, why: `「${pkg}」被主人列进禁区（device.denyApps）。想让它进操作区，得主人先从名单里拿掉它。` }
  }
  if (!(allowApps ?? []).includes(pkg)) {
    return {
      ok: false,
      why: `「${pkg}」不在操作区（device.allowApps）——可以让 ask_owner 问主人；同意后主人会把它加进名单，你再试就通了。`,
    }
  }
  return { ok: true, why: '' }
}

// ---------------------------------------------------------------- 纯解析

/**
 * 从 dumpsys 输出抠前台包名。两路都试：topResumedActivity（API 29+）→
 * mCurrentFocus（老 ROM）。都取不到就回空串——空串在 decideAction 里
 * 是「拒绝」，不是「放行」。
 */
export function foregroundOf(dumpActivities = '', dumpWindows = '') {
  // 包名 = 斜杠前那段（com.x/.MainActivity 简写与 com.x/com.x.MainActivity 全写都成立）；
  // 单段包名（如 android/）也收——它正好撞上硬禁区，语义比「取不到」准。
  const m1 = /topResumedActivity=ActivityRecord\{[^}]*?\b([\w]+(?:\.[\w]+)*)\//.exec(String(dumpActivities))
  if (m1) return m1[1]
  const m2 = /mCurrentFocus=Window\{[^}]*?\b([\w]+(?:\.[\w]+)*)\//.exec(String(dumpWindows))
  return m2 ? m2[1] : ''
}

/** adb input text 只收可打印 ASCII，空格要写成 %s；其余返回 null（拒）。 */
export function escapeInputText(s) {
  const t = String(s ?? '')
  if (!/^[\x20-\x7e]{1,100}$/.test(t)) return null
  return t.replace(/ /g, '%s')
}

/** 整数且在区间内才收；坐标与时长都要过这道。 */
export function intIn(v, lo, hi) {
  const n = Number(v)
  return Number.isInteger(n) && n >= lo && n <= hi ? n : null
}

// ---------------------------------------------------------------- adb 通道

function adbArgs(cfg, args) {
  const target = String(cfg?.adbTarget ?? '').trim()
  return target ? ['-s', target, ...args] : [...args]
}

async function adbOnce(cfg, args, opts = {}) {
  const exe = String(cfg?.adbPath ?? 'adb').trim() || 'adb'
  const { stdout } = await run(exe, adbArgs(cfg, args), {
    timeout: opts.timeout ?? 15_000,
    maxBuffer: opts.maxBuffer ?? 4 * 1024 * 1024,
    encoding: opts.encoding ?? 'utf8',
    windowsHide: true,
  })
  return stdout
}

/** 先直跑；报「没设备/离线」就 connect 一次再重试一次——容器里的 adb 每次冷启动都要这一步。 */
async function adbRun(cfg, args, opts = {}) {
  try {
    return await adbOnce(cfg, args, opts)
  } catch (e) {
    const target = String(cfg?.adbTarget ?? '').trim()
    const msg = String(e?.stderr ?? e?.message ?? '')
    if (!target || !/cannot connect|no devices|device.?offline|device.?not.?found|closed|not connected/i.test(msg)) throw e
    await adbOnce(cfg, ['connect', target], { timeout: 8_000 }).catch(() => {})
    return await adbOnce(cfg, args, opts)
  }
}

async function foregroundPkg(cfg) {
  // 故意不吞 adb 错误：设备没连上必须如实炸出去，不能谎报成「可能锁屏」。
  // '' 只表示「dumpsys 拿到了但没有焦点窗口」——那才是真的取不到前台。
  const acts = await adbRun(cfg, ['shell', 'dumpsys', 'activity', 'activities'], { timeout: 20_000 })
  const wins = await adbRun(cfg, ['shell', 'dumpsys', 'window', 'displays'], { timeout: 20_000 })
  return foregroundOf(acts, wins)
}

async function adbReachable(cfg) {
  try {
    await adbRun(cfg, ['get-state'], { timeout: 8_000 })
    return true
  } catch {
    return false
  }
}

// ---------------------------------------------------------------- 审计

/** 只记元数据，不记内容。写失败不影响动作本身（审计尽力而为）。 */
async function audit(root, entry) {
  try {
    const line = JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n'
    await appendFile(join(root, 'device-actions.jsonl'), line, 'utf8')
  } catch { /* 尽力而为 */ }
}

// ---------------------------------------------------------------- 注册

export function registerDevice(ctx, deps = {}) {
  const root = deps.root ?? rootDir()

  ctx.tools.register(
    defineTool({
      name: 'her_screen',
      description:
        '操作那台备用手机的屏幕：看状态、截图、点、滑、打字、开指定的 app。' +
        '这只手只在住在手机上时存在，住在电脑上时一律拒；' +
        '前台或目标在主人圈定的操作区里才动得了，名单外一律拒。',
      parameters: toJsonSchema({
        action: {
          type: 'string',
          required: true,
          description:
            'status 看状态（连没连上、前台是谁）/ apps 看名单 / screencap 截图 / ' +
            'tap 点一下 / swipe 滑 / text 打字（只收 ASCII）/ back 返回键 / home 回桌面 / open_app 开一个名单里的 app',
        },
        x: { type: 'number', required: false, description: 'tap 的横坐标或 swipe 的起点' },
        y: { type: 'number', required: false, description: 'tap 的纵坐标或 swipe 的起点' },
        x2: { type: 'number', required: false, description: 'swipe 的终点横坐标' },
        y2: { type: 'number', required: false, description: 'swipe 的终点纵坐标' },
        ms: { type: 'number', required: false, description: 'swipe 时长毫秒（100–10000，不给按 300）' },
        text: { type: 'string', required: false, description: 'text 要输入的内容（可打印 ASCII，空格会替你转好）' },
        pkg: { type: 'string', required: false, description: 'open_app 的包名（像 com.tencent.mobileqq 这样）' },
      }),
      output: {
        schema: {
          type: 'object',
          properties: {
            ok: { type: 'boolean' },
            note: { type: 'string' },
            path: { type: 'string' },
          },
          required: ['ok', 'note'],
        },
        render: (_args, out) =>
          [{ type: 'text', text: out.ok ? (out.note || '[做完了]') : `[没做成：${out.note}]` }],
      },
      async execute(args, exec) {
        const who = guardWrite(deps.tenant, exec, 'her_screen')
        if (!who.ok) return { ok: false, note: who.note }

        const { config } = await loadConfig(root)
        const cfg = config?.device ?? {}
        const action = String(args?.action ?? '').trim()

        // 平台闸站在 enabled 前面：住在电脑上时整个工具不可用（status/apps 一起拒），
        // 一个 adb 进程都不起。判据 onPhone() 来自运行环境，不进设置。
        if (!(deps.onPhone ?? onPhone)()) {
          await audit(root, { action, ok: false, why: '平台不是手机（住在电脑上）' })
          return { ok: false, note: '现在住在电脑上——手机控制只在住在手机上时可用，搬到手机上才通。' }
        }

        // enabled 闸在第二位：没开就一行拒掉所有动作，一个 adb 进程都不起。
        // （decideAction 里那条 enabled 检查是又一道防线，不是唯一一道。）
        if (!cfg.enabled) {
          await audit(root, { action, ok: false, why: 'device.enabled 未开启' })
          return { ok: false, note: '没开：device.enabled 还没打开（设置里开）。' }
        }

        try {
          // ---- 只读元信息：不碰屏幕，不走前台闸 ----
          if (action === 'status') {
            const connected = await adbReachable(cfg)
            const fg = connected ? await foregroundPkg(cfg) : ''
            const denied = fg && isHardDenied(fg) ? '（在硬禁区）' : ''
            const allowed = fg && (cfg.allowApps ?? []).includes(fg) ? '（在操作区）' : ''
            await audit(root, { action, ok: true, connected, pkg: fg })
            return {
              ok: true,
              note: `工具${cfg.enabled ? '开着' : '没开（enabled=false）'}；设备${connected ? '连着' : '连不上（adbTarget=' + (cfg.adbTarget ?? '') + '）'}` +
                `；前台${fg ? `：${fg}${denied}${allowed}` : '：取不到（可能锁屏）'}`,
            }
          }
          if (action === 'apps') {
            const allow = cfg.allowApps ?? []
            const clash = allow.filter((p) => isHardDenied(p))
            await audit(root, { action, ok: true })
            return {
              ok: true,
              note: `操作区（allowApps）：${allow.length ? allow.join('、') : '空——现在什么都动不了'}；` +
                `禁区（denyApps）：${(cfg.denyApps ?? []).length ? cfg.denyApps.join('、') : '空'}` +
                (clash.length ? `。注意：${clash.join('、')} 在硬禁区，就算在操作区里也动不了` : ''),
            }
          }

          // ---- 要碰屏幕的：先验参，再过前台闸 ----
          if (!SCREEN_ACTIONS.includes(action)) {
            return { ok: false, note: `没有「${action}」这个动作。用 status 看看有哪些。` }
          }

          const note = await runAction(root, cfg, action, args ?? {})
          return { ok: true, note, path: action === 'screencap' ? note.match(/media\/screen\/\S+?\.png/)?.[0] ?? '' : '' }
        } catch (e) {
          if (e instanceof Rejected) {
            await audit(root, { action, pkg: '', ok: false, why: e.message })
            return { ok: false, note: e.message }
          }
          const msg = String(e?.stderr ?? e?.stdout ?? e?.message ?? '').trim().slice(0, 160)
          await audit(root, { action, ok: false, why: msg })
          return { ok: false, note: `adb 那边报了：${msg || '（没给原因）'}` }
        }
      },
    }),
  )
}

/** 单个动作：验参 → 过闸 → 执行 → 真话回执。调用方已把 adb 异常兜住。 */
async function runAction(root, cfg, action, args) {
  const target = String(args.pkg ?? '').trim()

  // open_app 的包名先验形——不过这道，乱写的包名会收到「取不到前台」那句张冠李戴的回执。
  if (action === 'open_app' && !isSafePackageName(target)) {
    throw new Rejected('包名写成 com.xxx.yyy 这样，只收字母数字点。')
  }

  // open_app 闸的是目标包名；其余动作闸的是当下前台
  const guardPkg = action === 'open_app' ? target : await foregroundPkg(cfg)
  const verdict = decideAction({
    enabled: cfg.enabled,
    allowApps: cfg.allowApps,
    denyApps: cfg.denyApps,
    pkg: guardPkg,
  })
  if (!verdict.ok) {
    await audit(root, { action, pkg: guardPkg, ok: false, why: verdict.why })
    throw new Rejected(verdict.why)
  }

  switch (action) {
    case 'screencap': {
      const png = await adbRun(cfg, ['exec-out', 'screencap', '-p'],
        { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, timeout: 30_000 })
      const head = png.subarray(0, 8)
      if (!(head[0] === 0x89 && head.toString('ascii', 1, 4) === 'PNG')) {
        throw new Rejected('截回来的不是 PNG（设备给了别的东西）——没存。')
      }
      const dir = join(root, 'media', 'screen')
      await mkdir(dir, { recursive: true })
      const d = new Date()
      const p2 = (n) => String(n).padStart(2, '0')
      const name = `screen-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}.png`
      await writeFile(join(dir, name), png)
      await audit(root, { action, pkg: guardPkg, ok: true, file: `media/screen/${name}` })
      return `截好了，存到 media/screen/${name}（${Math.round(png.length / 1024)}KB）——用 read_image 看它。`
    }
    case 'tap': {
      const x = intIn(args.x, 0, 20000)
      const y = intIn(args.y, 0, 20000)
      if (x === null || y === null) throw new Rejected('坐标要是整数（0–20000）：tap x=..., y=...。')
      await adbRun(cfg, ['shell', 'input', 'tap', String(x), String(y)])
      await audit(root, { action, pkg: guardPkg, ok: true, at: [x, y] })
      return `在 (${x}, ${y}) 点了一下。`
    }
    case 'swipe': {
      const x = intIn(args.x, 0, 20000)
      const y = intIn(args.y, 0, 20000)
      const x2 = intIn(args.x2, 0, 20000)
      const y2 = intIn(args.y2, 0, 20000)
      if (x === null || y === null || x2 === null || y2 === null) {
        throw new Rejected('swipe 要四个整数坐标：x, y, x2, y2（0–20000）。')
      }
      const ms = args.ms === undefined || args.ms === null || args.ms === '' ? 300 : intIn(args.ms, 100, 10000)
      if (ms === null) throw new Rejected('ms 要是 100–10000 的整数。')
      await adbRun(cfg, ['shell', 'input', 'swipe', String(x), String(y), String(x2), String(y2), String(ms)])
      await audit(root, { action, pkg: guardPkg, ok: true, at: [x, y, x2, y2], ms })
      return `从 (${x}, ${y}) 滑到 (${x2}, ${y2})，用时 ${ms}ms。`
    }
    case 'text': {
      const t = escapeInputText(args.text)
      if (t === null) {
        throw new Rejected('text 只收可打印 ASCII（中文进不了这条通道，键盘输入做不到）；想给他发中文用 her_say。')
      }
      await adbRun(cfg, ['shell', 'input', 'text', t])
      await audit(root, { action, pkg: guardPkg, ok: true })
      return `打进去了 ${t.length} 个字符。`
    }
    case 'back': {
      await adbRun(cfg, ['shell', 'input', 'keyevent', '4'])
      await audit(root, { action, pkg: guardPkg, ok: true })
      return '按了返回。'
    }
    case 'home': {
      await adbRun(cfg, ['shell', 'input', 'keyevent', '3'])
      await audit(root, { action, pkg: guardPkg, ok: true })
      return '回到桌面。'
    }
    case 'open_app': {
      const out = await adbRun(cfg, ['shell', 'monkey', '-p', target, '-c', 'android.intent.category.LAUNCHER', '1'],
        { timeout: 20_000 })
      if (!/Events injected/i.test(String(out))) {
        throw new Rejected(`启动请求没交出去（多半是装了但没有可启动的入口）——adb 原话：${String(out).trim().slice(0, 120)}`)
      }
      await audit(root, { action, pkg: target, ok: true })
      return `启动请求交出去了（${target}）——它有没有真的弹到前台，用 status 看一眼，回执不替它打包票。`
    }
    default:
      throw new Rejected(`没有「${action}」这个动作。`)
  }
}
