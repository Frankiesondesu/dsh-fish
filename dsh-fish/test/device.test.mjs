/**
 * device.test.mjs —— her_screen 的双名单硬闸（2026-11-20）
 *
 * adb 在 CI/测试机上不该真实执行，所以这里钉的是**纯判据与注册面**：
 *   1. 包名验形——壳字符进不了 execFile 参数；
 *   2. 硬禁区——名单 + 形态兜底，且不误伤操作区的正常候选；
 *   3. decideAction 五条路——没开 / 硬禁区 / 用户禁区 / 名单外 / 放行，
 *      每条路的回执都要是能执行的真话（fork.13）；
 *   4. 前台解析——topResumedActivity 优先，mCurrentFocus 兜底，取不到回空；
 *   5. input text——ASCII 闸与空格转义；
 *   6. 注册面——工具名、处境句（toolmap 对账认它）、FISH_TOOLS；
 *   7. execute——没开就拒（连 adb 都不起）、动作名不存在、adb 缺席报真话；
 *   8. 平台闸——onPhone 判据（电脑全否、Android 痕迹任一即真）+ execute 最前面
 *      一道：住在电脑上连 status 都拒，与 enabled 无关（2026-11-22 用户定案）。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  registerDevice, isSafePackageName, isHardDenied, decideAction,
  foregroundOf, escapeInputText, intIn, onPhone,
} from '../lib/device.js'
import { FISH_TOOLS } from '../lib/restrict.js'
import { updateConfig } from '../lib/settings.js'

const CFG = {
  enabled: true,
  adbPath: 'adb',
  adbTarget: '127.0.0.1:5555',
  allowApps: ['tv.danmaku.bili'],
  denyApps: ['com.example.blocked'],
}

test('包名验形：只收字母数字点，壳字符进不了 execFile', () => {
  assert.ok(isSafePackageName('com.tencent.mobileqq'))
  assert.ok(isSafePackageName('tv.danmaku.bili'))
  assert.ok(!isSafePackageName('com.a;rm-rf'))
  assert.ok(!isSafePackageName('com.a b'))
  assert.ok(!isSafePackageName(''))
  assert.ok(!isSafePackageName('a'.repeat(121)))
})

test('硬禁区：名单与形态都算，且不误伤操作区的正常候选', () => {
  assert.ok(isHardDenied('com.android.settings'))
  assert.ok(isHardDenied('com.android.packageinstaller'))
  assert.ok(isHardDenied('com.tencent.mm'), '微信')
  assert.ok(isHardDenied('com.tencent.mobileqq'), 'QQ 是桥的小号所在，必须禁')
  assert.ok(isHardDenied('com.eg.android.AlipayGphone'))
  assert.ok(isHardDenied('com.foo.mybank'), '形态兜底：bank')
  assert.ok(isHardDenied('com.anything.wallet'), '形态兜底：wallet')
  assert.ok(!isHardDenied('tv.danmaku.bili'), 'B 站不该被误伤')
  assert.ok(!isHardDenied('com.spotify.music'), 'music 不在形态表里')
})

test('decideAction 五条路，每条的回执都是能执行的真话', () => {
  const off = decideAction({ ...CFG, enabled: false, pkg: 'tv.danmaku.bili' })
  assert.equal(off.ok, false)
  assert.match(off.why, /device\.enabled/)

  const hard = decideAction({ ...CFG, pkg: 'com.tencent.mm' })
  assert.equal(hard.ok, false)
  assert.match(hard.why, /硬禁区/)

  const userDeny = decideAction({ ...CFG, pkg: 'com.example.blocked' })
  assert.equal(userDeny.ok, false)
  assert.match(userDeny.why, /device\.denyApps/)

  const outside = decideAction({ ...CFG, pkg: 'com.example.other' })
  assert.equal(outside.ok, false)
  assert.match(outside.why, /device\.allowApps/)
  assert.match(outside.why, /ask_owner/, '名单外的出路要说清：问主人，人工拍板')

  const okv = decideAction({ ...CFG, pkg: 'tv.danmaku.bili' })
  assert.equal(okv.ok, true)

  const noground = decideAction({ ...CFG, pkg: '' })
  assert.equal(noground.ok, false)
  assert.match(noground.why, /取不到当前前台/, '取不到前台是拒绝，不是放行')
})

test('硬禁区赢过操作区：用户把 QQ 加进白名单也动不了', () => {
  const v = decideAction({ ...CFG, allowApps: ['com.tencent.mobileqq'], pkg: 'com.tencent.mobileqq' })
  assert.equal(v.ok, false)
  assert.match(v.why, /硬禁区/)
})

test('前台解析：topResumedActivity 优先，mCurrentFocus 兜底，取不到回空', () => {
  const acts = '  topResumedActivity=ActivityRecord{abc1234 u0 com.tencent.mm/.ui.LauncherUI t42}'
  assert.equal(foregroundOf(acts, ''), 'com.tencent.mm', 'com.x/.MainActivity 简写要展开')
  const actsFull = 'topResumedActivity=ActivityRecord{123 u0 tv.danmaku.bili/com.bilibili.app.MainActivity t1}'
  assert.equal(foregroundOf(actsFull, ''), 'tv.danmaku.bili')
  const wins = '  mCurrentFocus=Window{a1b2 u0 com.android.systemui/NotificationShade}'
  assert.equal(foregroundOf('', wins), 'com.android.systemui')
  assert.equal(foregroundOf('garbage', 'mCurrentFocus=Window{a b c u0 NotificationShade}'), '', '无包名焦点回空')
})

test('input text：只收可打印 ASCII，空格转 %s', () => {
  assert.equal(escapeInputText('hello world'), 'hello%sworld')
  assert.equal(escapeInputText('abc'), 'abc')
  assert.equal(escapeInputText('你好'), null, '中文进不了这条通道')
  assert.equal(escapeInputText('a\nb'), null)
  assert.equal(escapeInputText('x'.repeat(101)), null)
})

test('intIn：整数且在界内才收（坐标与时长都过这道）', () => {
  assert.equal(intIn(5, 0, 10), 5)
  assert.equal(intIn('7', 0, 10), 7, '工具参数是字符串形态，字符串数字也收')
  assert.equal(intIn(1.5, 0, 10), null)
  assert.equal(intIn(-1, 0, 10), null)
  assert.equal(intIn(11, 0, 10), null)
})

test('平台闸判据：电脑全否，宿主是 Android 的痕迹任一即真', () => {
  assert.equal(onPhone({ platform: 'win32' }), false, 'Windows 是电脑')
  assert.equal(onPhone({ platform: 'darwin' }), false, 'mac 也是电脑')
  assert.equal(onPhone({ platform: 'android' }), true, 'Termux 原生 node 的 platform 就是 android')
  assert.equal(onPhone({ platform: 'linux', release: '5.15.94-android13' }), true, '内核串带 android')
  assert.equal(
    onPhone({ platform: 'linux', release: '4.19.288-custom', env: {}, paths: [], exists: () => false }),
    false,
    '有的 ROM 内核串不带 android 这个词——没有其他痕迹就得否',
  )
  assert.equal(
    onPhone({ platform: 'linux', release: '4.19.288-custom', env: { TERMUX_VERSION: '0.118.0' }, paths: [], exists: () => false }),
    true,
    'Termux 环境变量漏进容器算痕迹',
  )
  assert.equal(
    onPhone({ platform: 'linux', release: '6.1.0-generic', env: {}, paths: ['/sdcard'], exists: (p) => p === '/sdcard' }),
    true,
    '共享存储绑进容器算痕迹',
  )
  assert.equal(
    onPhone({ platform: 'linux', release: '6.1.0-generic', env: {}, paths: [], exists: () => false }),
    false,
    'Linux PC：什么痕迹都没有，否',
  )
})

test('注册面：名字、处境句、FISH_TOOLS', () => {
  const regs = new Map()
  registerDevice({ tools: { register: (t) => regs.set(t.name, t) } }, { root: join(tmpdir(), 'fish-device-reg') })
  const tool = regs.get('her_screen')
  assert.ok(tool, '注册出 her_screen')
  assert.match(tool.description, /主人圈定的操作区/, '处境句在 description 里（toolmap 对账认它）')
  assert.ok(FISH_TOOLS.includes('her_screen'), '她在收窄后的工具面上看得见这只手')
})

async function withDevice(cfg, fn) {
  const root = await mkdtemp(join(tmpdir(), 'fish-device-'))
  try {
    await updateConfig({ device: cfg }, root)
    const regs = new Map()
    // 测试机多半是电脑（平台闸会拒一切）：这里注入「住在手机上」，
    // 让既有用例照旧走到各自的闸；平台闸本身有专属用例在下面。
    registerDevice({ tools: { register: (t) => regs.set(t.name, t) } }, { root, onPhone: () => true })
    return await fn({ root, tool: regs.get('her_screen') })
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
}

const call = (tool, args) => tool.execute(args, { session: {} })

test('没开就拒，且一个 adb 进程都不会起', async () =>
  withDevice({ ...CFG, enabled: false }, async ({ tool }) => {
    const r = await call(tool, { action: 'tap', x: 10, y: 10 })
    assert.equal(r.ok, false)
    assert.match(r.note, /device\.enabled/, '回执说清差在哪')
  }))

test('平台闸在最前面：住在电脑上连 status 都拒，与 enabled 无关', async () => {
  const root = await mkdtemp(join(tmpdir(), 'fish-device-pf-'))
  try {
    await updateConfig({ device: { ...CFG, enabled: true } }, root)
    const regs = new Map()
    registerDevice({ tools: { register: (t) => regs.set(t.name, t) } }, { root, onPhone: () => false })
    const r = await regs.get('her_screen').execute({ action: 'status' }, { session: {} })
    assert.equal(r.ok, false)
    assert.match(r.note, /住在电脑上/, '说清现在的处境')
    assert.match(r.note, /住在手机上/, '回执说清什么时候才通（fork.13）')
    assert.doesNotMatch(r.note, /adb 那边报了/, '一个 adb 进程都没起')
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})

test('动作名不存在：老实说没有', async () =>
  withDevice(CFG, async ({ tool }) => {
    const r = await call(tool, { action: 'format' })
    assert.equal(r.ok, false)
    assert.match(r.note, /没有「format」/)
  }))

test('enabled=true 但 adb 不存在：把真实报错给出去（不假绿）', async () =>
  withDevice({ ...CFG, adbPath: 'fish-device-no-such-adb' }, async ({ tool }) => {
    const r = await call(tool, { action: 'tap', x: 10, y: 10 })
    assert.equal(r.ok, false)
    assert.match(r.note, /adb 那边报了/, '不能装作做成了')
  }))

test('open_app 包名乱写：拒绝并说清格式，不靠 adb 报错兜底', async () =>
  withDevice({ ...CFG, adbPath: 'fish-device-no-such-adb' }, async ({ tool }) => {
    const r = await call(tool, { action: 'open_app', pkg: 'not a package' })
    assert.equal(r.ok, false)
    assert.match(r.note, /包名写成 com\.xxx\.yyy/, '这条要在过闸之前就说清')
  }))
