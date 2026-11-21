/**
 * her_voice 的声音设置（2026-11-18，用户要在查看器里自己调 TTS）。
 *
 * 钉两件事：
 *   1. config.tts 是「平时的样子」——音色/语速/音高/音量从它读；
 *   2. 她每句传的 rate/pitch 仍优先（fork.55 的能力不能被设置页吃掉）。
 * 这两条一旦回退，用户改了设置没反应、或她调的劲儿被静默忽略，都不好查。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validVoice, resolveVoice, voiceTone } from '../lib/voice.js'

test('validVoice：认微软中文语音的 ID 形态，挡住乱填（会进 execFile 参数）', () => {
  assert.equal(validVoice('zh-CN-YunxiNeural'), true)
  assert.equal(validVoice('zh-CN-XiaoxiaoNeural'), true)
  assert.equal(validVoice('zh-CN-liaoning-XiaobeiNeural'), true) // 方言带地区段
  assert.equal(validVoice('en-US-AriaNeural'), true)            // 形态通用，不锁死中文
  for (const bad of ['', null, undefined, 42, 'zh-CN-Yunxi', 'zh-CN-YunxiNeural; rm -rf', 'foo Neural']) {
    assert.equal(validVoice(bad), false, `不该放行：${String(bad)}`)
  }
})

test('resolveVoice：没有配置时用历史默认（云希 / -14% / -8Hz / 100）', () => {
  const v = resolveVoice({})
  assert.equal(v.voice, 'zh-CN-YunxiNeural')
  assert.equal(v.rate, '-14%')
  assert.equal(v.pitch, '-8Hz')
  assert.equal(v.volume, 100)
})

test('resolveVoice：config.tts 改了默认，四项都跟过来', () => {
  const v = resolveVoice({ tts: { voice: 'zh-CN-XiaoxiaoNeural', rate: 10, pitch: 5, volume: 80 } })
  assert.equal(v.voice, 'zh-CN-XiaoxiaoNeural')
  assert.equal(v.rate, '+10%')
  assert.equal(v.pitch, '+5Hz')
  assert.equal(v.volume, 80)
})

test('resolveVoice：她每句传的 rate/pitch 覆盖设置页默认（fork.55 保留）', () => {
  const cfg = { tts: { voice: 'zh-CN-YunxiNeural', rate: -14, pitch: -8, volume: 90 } }
  const v = resolveVoice(cfg, { rate: 30, pitch: -15 })
  assert.equal(v.rate, '+30%', '她传的语速要赢过设置页')
  assert.equal(v.pitch, '-15Hz', '她传的音高要赢过设置页')
  // 她不能改音色/音量——那两样只有设置页管
  assert.equal(v.voice, 'zh-CN-YunxiNeural')
  assert.equal(v.volume, 90)
})

test('resolveVoice：越界的配置值夹回边界，坏音色形态退回默认', () => {
  const v = resolveVoice({ tts: { voice: '乱写', rate: 999, pitch: -999, volume: 500 } })
  assert.equal(v.voice, 'zh-CN-YunxiNeural', '坏 voice 形态要退回默认，不能进命令行')
  assert.equal(v.rate, '+50%')
  assert.equal(v.pitch, '-20Hz')
  assert.equal(v.volume, 100)
  const w = resolveVoice({ tts: { volume: -7 } })
  assert.equal(w.volume, 0)
})

test('voiceTone：数字进、带符号字符串出，越界夹回（供 resolveVoice 复用）', () => {
  assert.deepEqual(voiceTone(0, 0), { rate: '0%', pitch: '0Hz' })
  assert.deepEqual(voiceTone(-50, -20), { rate: '-50%', pitch: '-20Hz' })
  assert.deepEqual(voiceTone(50, 20), { rate: '+50%', pitch: '+20Hz' })
})
