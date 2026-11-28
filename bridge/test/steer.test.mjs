/**
 * 插话判定（2026-11-08，用户选 A）。
 * shouldSteer 是纯函数；其余用静态守卫钉住桥里的降级路径，避免「试过插话就把消息弄丢」。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import { shouldSteer, QQ_NOTE } from '../steer.mjs'

const batch = (o = {}) => ({
  texts: ['后发的第二条'], files: [], forwards: [], audios: [], images: [], ...o,
})

test('她在想（/local/say 还在飞）+ 纯文字 → 插话，不排队', () => {
  assert.equal(shouldSteer(1, batch()), true)
})

test('没有在飞的轮次 → 照旧走合批 / 排队', () => {
  assert.equal(shouldSteer(0, batch()), false)
  assert.equal(shouldSteer(-1, batch()), false)
})

test('带附件 / 语音 / 转发 / 图 → 不插话（文件事实不能只带文字吞掉）', () => {
  assert.equal(shouldSteer(1, batch({ files: [{}] })), false)
  assert.equal(shouldSteer(1, batch({ audios: [{}] })), false)
  assert.equal(shouldSteer(1, batch({ forwards: [{}] })), false)
  assert.equal(shouldSteer(1, batch({ images: [{}] })), false)
})

test('没有文字或只有空白 → 不插话', () => {
  assert.equal(shouldSteer(1, batch({ texts: [] })), false)
  assert.equal(shouldSteer(1, batch({ texts: ['  ', '\n'] })), false)
  assert.equal(shouldSteer(1, null), false)
})

test('连发几句合成一条插话，QQ 来源标注与 /local/say 同一份', () => {
  assert.equal(shouldSteer(1, batch({ texts: ['甲', '乙'] })), true)
  assert.match(QQ_NOTE, /这条消息从 QQ 发来/)
})

test('守卫：桥里插不进去要退回排队，在飞计数要成对', async () => {
  const src = await readFile(new URL('../bridge.mjs', import.meta.url), 'utf8')
  assert.match(src, /\/dsh-fish\/local\/steer/, '要真的调新通路')
  assert.match(src, /sayInFlight\+\+/)
  assert.match(src, /sayInFlight--/)
  assert.match(src, /插话没成/, '失败要记日志')
  assert.match(src, /void flush\(p\)/, '失败必须退回原队列，不能把消息吞掉')
  assert.match(src, /shouldSteer\(sayInFlight, p\)/, '到点要重新判一次')
})

/**
 * 2026-11-25：插话超时 + 退回排队 = 同一条消息投两遍（现场 6/6）。
 * 修法是「同一个 msgId 走两条路」+「超时放宽」。这两条都必须钉住，
 * 少一条都会悄悄退回旧行为。
 */
test('守卫：插话与排队带同一个 msgId，插件据此去重', async () => {
  const src = await readFile(new URL('../bridge.mjs', import.meta.url), 'utf8')
  assert.match(src, /msgId: randomUUID\(\)/, '建批时生成一次，后续两条路共用')
  assert.match(src, /fishSteer\(QQ_NOTE \+ text, p\.msgId\)/, '插话要带 id')
  assert.match(src, /fishSay\(qqNote \+ fwdNote \+ fileNote \+ voiceNote \+ text, '', p\.msgId\)/, '排队要带同一个 id')
  assert.match(src, /r\?\.duplicate/, '插件回 duplicate 时不能再当成功投递记账')
  assert.match(src, /这条她已经在那一轮收到了/, '重复被挡下要留一行日志')
})

test('守卫：插话超时不能是 10 秒（宿主忙时只是慢，不是没收到）', async () => {
  const src = await readFile(new URL('../bridge.mjs', import.meta.url), 'utf8')
  const m = src.match(/steerTimeoutMs:\s*(\d+)/)
  assert.ok(m, '要有 steerTimeoutMs 这个旋钮')
  assert.ok(Number(m[1]) >= 60_000, `插话超时 ${m[1]}ms 太短，会把「慢」判成「没送到」`)
  assert.match(src, /Number\(cfg\.steerTimeoutMs\) \|\| 120_000/, 'fishSteer 要用这个旋钮')
})
