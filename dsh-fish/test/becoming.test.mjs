import test from 'node:test'
import assert from 'node:assert/strict'
import { becomingOf, renderBecomingSection, BECOMING_TOPIC } from '../lib/becoming.js'
import { buildSections, worldBeliefsOf } from '../lib/persona.js'

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.parse('2026-11-30T12:00:00.000Z')
const since = (d) => new Date(NOW - d * DAY).toISOString()

function model(extra = {}) {
  return {
    seed: '',
    beliefs: [],
    solid: [],
    tensions: [],
    drifts: [],
    unsettled: [],
    faded: [],
    refusals: [],
    scars: [],
    selfmodAttempts: [],
    refuted: [],
    narrative: null,
    facts: { refused: 0, hurts: 0, scars: 0, scarsResolved: 0 },
    day: 20,
    growthDays: 30,
    stage: 2,
    now: NOW,
    ...extra,
  }
}

test('想成为：取最近的一句，改过口的不再算数', () => {
  const b = becomingOf([
    { id: 'b1', topic: BECOMING_TOPIC, text: '早先那句。', since: since(40), status: 'active' },
    { id: 'b2', topic: BECOMING_TOPIC, text: '后来那句。', since: since(3), status: 'active' },
    { id: 'b3', topic: BECOMING_TOPIC, text: '被改掉那句。', since: since(1), status: 'refined' },
    { id: 'b4', topic: '叫老大', text: '不是这一格的。', since: since(1), status: 'active' },
  ])
  assert.equal(b.id, 'b2')
  assert.equal(b.text, '后来那句。')
  assert.equal(becomingOf([]), null)
  assert.equal(becomingOf(null), null)
})

test('想成为：没有就整段不出现，不留一个空标题', () => {
  assert.equal(renderBecomingSection(null), '')
  assert.equal(renderBecomingSection({ text: '' }), '')
  const text = buildSections(model()).map((s) => s.text).join('\n')
  assert.doesNotMatch(text, /你想成为什么样/)
})

test('想成为：摆出来带日期，且不在「你自己说过的话」里再印一遍', () => {
  const one = { id: 'w1', topic: BECOMING_TOPIC, text: '我想成为一个说话算数的人。', since: since(2), status: 'active' }
  const m = model({ beliefs: [one] })
  const text = buildSections(m).map((s) => s.text).join('\n')
  assert.match(text, /## 你想成为什么样/)
  assert.match(text, /「我想成为一个说话算数的人。」/)
  // 同一句不许在「你自己说过的话」那一节重复
  const head = text.indexOf('## 你自己说过的话')
  const self = head < 0 ? '' : text.slice(head)
  assert.doesNotMatch(self, /说话算数/)
  assert.deepEqual(worldBeliefsOf(m).map((b) => b.id), [])
})
