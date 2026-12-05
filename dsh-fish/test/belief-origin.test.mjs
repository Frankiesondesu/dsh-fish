/**
 * belief-origin.test.mjs —— 判断行尾那截「来路」（2026-12-03，用户 m04727）
 *
 * 要守住的是「只标该标的」：听人转述的、别人写的字，写「转述」；
 * 亲耳听的、从书里读到的、没写来源的，一个字都不多。
 * 印在身份文档里，一轮最多 3 条判断，多出来的字要真有用。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { beliefOrigin } from '../lib/persona.js'

const at = (extra = {}) => ({ since: '2026-12-02T10:00:00+08:00', ...extra })

test('判断行尾：听来的写「转述」，亲耳听的与书里的不写', () => {
  assert.equal(beliefOrigin(at({ basis: ['told'] })), '（12-02）')
  assert.equal(beliefOrigin(at({ basis: ['work'] })), '（12-02）')
  assert.equal(beliefOrigin(at({ basis: ['relayed'] })), '（12-02 · 转述）')
  assert.equal(beliefOrigin(at({ basis: ['crowd'] })), '（12-02 · 转述）')
  assert.equal(beliefOrigin(at({ basis: [] })), '（12-02）')
  assert.equal(beliefOrigin(at()), '（12-02）')
})

test('判断行尾：改过口的、被推翻的，时间与来路都留着', () => {
  assert.equal(beliefOrigin(at({ verdict: 'refined', basis: ['relayed'] })), '（12-02 改的口 · 转述）')
  assert.equal(beliefOrigin(at({ verdict: 'refuted' })), '（12-02 推翻了以前那句）')
})

test('判断行尾：时间解析不出来时，来路仍要印出来', () => {
  assert.equal(beliefOrigin({ since: '不是时间', basis: ['relayed'] }), '（转述）')
  assert.equal(beliefOrigin({ since: '不是时间' }), '')
})
