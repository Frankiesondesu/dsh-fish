/**
 * 设置全量化的防漂移守卫（2026-11-07）。
 *
 * 两个不动点：
 * ① SETTINGS 每个键的顶层组必须落在 observe.js /config 的 allowed 白名单里——
 *    漏登记的组整表提交会被 400 挡回来（2026-10-29 真机踩过「漏登记 bili」，
 *    p5 那条测试就是为它建的；这里把 viewer 侧也钉住）。
 * ② 每个键必须真的存在于插件 DEFAULTS 里——打错字的键静默存不进去还看不出来。
 * allowed 数组从 observe.js 源码解析（镜像 p5 对 client.js 的做法）：
 * 那是真正的闸门，别在测试里再抄一份。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join, dirname } from 'node:path'

const HERE = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const { SETTINGS, CATEGORY_GROUPS, TTS_VOICES } = await import('../settings-schema.mjs')
const { DEFAULTS } = await import('file:///' + join(HERE, 'dsh-fish', 'lib', 'settings.js').replace(/\\/g, '/'))

test('SETTINGS 的顶层组全部在 /config 白名单里', async () => {
  // 1.1.2 合并注：/config 路由随上游拆分搬进 observe-config.js，测试跟着挪。
  const src = await readFile(join(HERE, 'dsh-fish', 'lib', 'observe-config.js'), 'utf8')
  const m = /const allowed = \[([^\]]+)\]/.exec(src)
  assert.ok(m, 'observe.js 里要能解析出 allowed 数组（它挪位置了就改这条）')
  const allowed = m[1].split(',').map((s) => s.trim().replaceAll("'", ''))
  const tops = [...new Set(SETTINGS.map((s) => s.key.split('.')[0]))]
  const bad = tops.filter((t) => !allowed.includes(t))
  assert.deepEqual(bad, [], `这些组没登记进 observe.js 的 allowed：${bad.join('、')}——加进去，否则整表提交全存不进去`)
})

test('SETTINGS 的每个键都在插件 DEFAULTS 里（打错字会静默失效）', () => {
  const bad = []
  for (const s of SETTINGS) {
    const parts = s.key.split('.')
    let cur = DEFAULTS
    for (const p of parts) {
      if (cur == null || typeof cur !== 'object' || !(p in cur)) { bad.push(s.key); break }
      cur = cur[p]
    }
  }
  assert.deepEqual(bad, [], `这些键在 DEFAULTS 里不存在：${bad.join('、')}`)
})

test('kind 合法、danger 项都给了 hint', () => {
  const kinds = new Set(['num', 'bool', 'window', 'list', 'text', 'select'])
  for (const s of SETTINGS) {
    assert.ok(kinds.has(s.kind), `${s.key} 的 kind=${s.kind} 不在支持清单里`)
    assert.ok(s.label && s.group, `${s.key} 缺 label/group`)
    if (s.danger) assert.ok(s.hint, `${s.key} 是 danger 项，必须有 hint 说明后果`)
  }
  // 顶层组去重后应该覆盖了全部 allowed 里的「用户可调」组——防漏搬
  const tops = new Set(SETTINGS.map((s) => s.key.split('.')[0]))
  for (const g of ['world', 'video', 'comment', 'chat', 'rooms', 'memory', 'rules', 'outing', 'notify', 'tools']) {
    assert.ok(tops.has(g), `allowed 里的 ${g} 组没有任何一项被搬进查看器设置`)
  }
})

/**
 * 2026-11-10：核对查看器设置与插件设置时，查出 17 处范围对不上、1 个旋钮没搬
 * （bili.enabled）。两条都是「保存时静默夹值 / 用户根本调不到」的哑故障，人眼很难发现。
 * 这里直接从 settings.js 源码解析 LIMITS 与 DEFAULTS 对账——判据只有一份，别抄第二份。
 */
test('SETTINGS 的 num 范围与插件 LIMITS 逐项相等（防保存时静默夹值）', async () => {
  const src = await readFile(join(HERE, 'dsh-fish', 'lib', 'settings.js'), 'utf8')
  const m = /const LIMITS = \{([\s\S]*?)\n\}/.exec(src)
  assert.ok(m, 'settings.js 里要能解析出 LIMITS（它改名或挪位置了就改这条）')
  const limits = {}
  for (const line of m[1].split('\n')) {
    const g = /^\s*['"]?([A-Za-z.]+)['"]?\s*:\s*\[\s*(-?\d+)\s*,\s*(-?\d+)\s*\]/.exec(line)
    if (g) limits[g[1]] = [Number(g[2]), Number(g[3])]
  }
  assert.ok(Object.keys(limits).length >= 25, `LIMITS 只解析出 ${Object.keys(limits).length} 条，正则可能哑了`)
  const bad = []
  for (const s of SETTINGS.filter((x) => x.kind === 'num')) {
    const L = limits[s.key]
    if (!L) continue // 插件不夹紧的 fork 自有项，查看器保留自己的 UI 范围
    if (L[0] !== s.min || L[1] !== s.max) {
      bad.push(`${s.key}: 查看器 ${s.min}–${s.max} / 插件 ${L[0]}–${L[1]}`)
    }
  }
  assert.deepEqual(bad, [], `范围对不上，保存时会被静默夹值：\n${bad.join('\n')}`)
})

test('DEFAULTS 里用户可调的叶子键都在 SETTINGS 里（防上游加了旋钮没搬）', () => {
  // 这几项是运行时状态或观测接口，本来就不做成旋钮
  const INTERNAL = new Set([
    'notify.lastShown', 'comment.lastScanAt', 'ui.ownerHintDismissed',
    'observe.enabled', 'observe.port',
    // 上游 1.0：代词不是「人格旋钮」，只从 config.json / /config 接口写；
    // 这两项是 @ 扫描的内部时间戳，运行时状态，不做成开关。
    'owner.pronoun', 'at.lastScanAt', 'at.backoffUntil',
    // 1.0.1/1.0.2 上游：self.pronoun 与 owner.pronoun 同性质（宿主设置页也没有控件，
    // 只经 /config API 改）；备份/云端的时刻、目标列表与 extras 是运行时状态或
    // 数据页 patch 管的结构，不是旋钮。passHint 是口令指纹（sha256 前 8 字节），不是提示语。
    'self.pronoun',
    'backup.lastAt', 'backup.extras',
    'cloud.passHint', 'cloud.latestUp', 'cloud.lastAt', 'cloud.lastName', 'cloud.targets',
    // prompt.* 两项（quietForeignMemory / orderVolatileSections）：上游 /config 的
    // allowed 白名单里没有 prompt 组，宿主设置页也不画它们——纯 config.json 层的
    // 行为开关，不进查看器设置页（进了整表提交会被 400 挡回来）。
    'prompt.quietForeignMemory', 'prompt.orderVolatileSections',
    // 1.0.8 上游：match.cooldownDays 是「同一件事 × 同一份材料隔几天才再摆」的
    // 比对器冷却（lib/match.js 文件头 + settings.js 的 match 注释都写明**故意不做设置项**：
    // 放上去会被当成「她多久想一次」的开关）。它只有 0–14 天这一层含义，
    // 属于代码级配置，跟 dayMax 一样留在 config.json。
    'match.cooldownDays',
    // 1.1.x 合并注：认识人的量闸六项——上游客户端只画两颗总开关（S2-a/S2-b），
    // 每天几条/每条几字/同人一天一条的量闸是代码层配额，文案里写明默认值，不做成旋钮。
    'people.others.perDayMax', 'people.others.charMax', 'people.others.perPersonPerDay',
    'people.others.othersPerDayMax', 'people.others.othersCharMax', 'people.others.othersPerPersonPerDay',
    // works 的两项与桥接认领三样：上游客户端同样不画。works 版本数是代码层配额；
    // bridge.dirs 是「哪些目录里的会话可能是桥建的」登记表（settings.js：只作登记
    // 条件不当身份）；bridge.claim/token 是新桥协议的认领口——fork 桥走 /local/*
    // 不用认领口，要配就写 config.json，不进查看器设置页。
    'works.versionsPerDay', 'works.keepVersions',
    'bridge.dirs', 'bridge.claim', 'bridge.token',
  ])
  const keys = new Set(SETTINGS.map((s) => s.key))
  const missing = []
  const walk = (o, p = '') => {
    for (const [k, v] of Object.entries(o)) {
      const path = p ? `${p}.${k}` : k
      if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, path)
      else if (!INTERNAL.has(path) && !keys.has(path)) missing.push(path)
    }
  }
  walk(DEFAULTS)
  assert.deepEqual(missing, [], `这些可调键没出现在查看器设置页：${missing.join('、')}`)
})

/**
 * 2026-11-18 设置页大类折叠：CATEGORY_GROUPS 是左侧栏的唯一真源。
 * 上游或本地加新 group 却忘了归类，前端会兜底到「其他」不至于丢，
 * 但那是兜底、不该常态——这条测试要求在真源里就归好，且每个 group 恰好一处。
 */
test('CATEGORY_GROUPS 恰好覆盖全部设置 group（不重不漏）', () => {
  const allGroups = [...new Set(SETTINGS.map((s) => s.group))]
  const flat = CATEGORY_GROUPS.flatMap(([, gs]) => gs)
  assert.deepEqual([...new Set(flat)].sort(), [...allGroups].sort(), '每个 group 恰好落进一个大类，不多不少')
  assert.equal(flat.length, allGroups.length, '大类列表里不能有重复 group')
  assert.ok(CATEGORY_GROUPS.every(([name, gs]) => name && gs.length), '每个大类要有名字和至少一个 group')
  assert.ok(CATEGORY_GROUPS.length >= 4, '大类数量不该突然塌缩（5 类被改成了几类？）')
})

/** 2026-11-18 TTS 设置：音色下拉 + 三项数值，且下拉值与插件的 voice 形态校验对得上。 */
test('TTS 设置四项齐全，音色候选合法（不会把非法值写进 edge-tts 命令行）', () => {
  const tts = SETTINGS.filter((s) => s.key.startsWith('tts.'))
  assert.deepEqual(tts.map((s) => s.key).sort(), ['tts.pitch', 'tts.rate', 'tts.voice', 'tts.volume'],
    '音色/语速/音高/音量四项要齐全')
  const voice = tts.find((s) => s.key === 'tts.voice')
  assert.equal(voice.kind, 'select', '音色必须是下拉（用户选固定候选）')
  assert.ok(Array.isArray(TTS_VOICES) && TTS_VOICES.length >= 4, '下拉候选要从模块导出')
  const validShape = /^[A-Za-z]+(?:-[A-Za-z]+)+Neural$/
  for (const [val, label] of TTS_VOICES) {
    assert.match(val, validShape, `候选值 ${val} 不合 voice 形态，会被插件 validVoice 拒掉`)
    assert.ok(label && String(label).length, `候选 ${val} 缺显示名`)
  }
  // 现在的默认音色必须在候选里（否则老配置打开就显示「当前值」那一项，很怪）
  assert.ok(TTS_VOICES.some(([v]) => v === 'zh-CN-YunxiNeural'), '云希（历史默认）要在候选里')
  assert.deepEqual(voice.options, TTS_VOICES, '下拉的 options 要指向导出的同一份真源')
})
