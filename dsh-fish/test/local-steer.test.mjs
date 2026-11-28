/**
 * /local/steer（2026-11-08，用户选 A）：她这一轮没跑完时，把他后发的一条插进同一回合。
 * 只测纯逻辑与守卫，不碰 home.json、不真的启动她一轮。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import { steerMessage, deliveryState, markDelivered, forgetDeliveries } from '../lib/observe.js'
import { FISH_STEER_KIND } from '../lib/deliver.js'

test('插话：正文原样递给 agent.steer，来源单独起 kind', () => {
  const calls = []
  const agent = { steer: (m) => calls.push(m) }
  const text = '（这条消息从 QQ 发来）\n\n这是他后发的第二条'
  const r = steerMessage(agent, text, { rpcId: 'steer-unit' })
  assert.equal(r.ok, true)
  assert.equal(r.steered, true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].content[0].text, text, '一个字都不改写')
  assert.equal(calls[0].role, 'user')
  assert.equal(calls[0].source.kind, FISH_STEER_KIND)
  assert.equal(calls[0].source.rpcId, 'steer-unit')
  assert.ok(calls[0].id, '宿主收件箱要求消息自带 id')
})

test('宿主没有 steer → 如实失败，不假装插进去了', () => {
  const r = steerMessage({}, '你好')
  assert.equal(r.ok, false)
  assert.match(r.note, /没有 steer/)
})

test('steer 抛错 → 如实失败，桥会据此退回排队', () => {
  const agent = { steer: () => { throw new Error('宿主炸了') } }
  const r = steerMessage(agent, '你好')
  assert.equal(r.ok, false)
  assert.match(r.note, /宿主炸了/)
})

test('守卫：路由过 localOnly，且 fish-steer 进了 MACHINE_KINDS', async () => {
  // 1.1.2 合并注：实现从旧巨石 observe.js 搬进 observe-local.js，钉子跟着走。
  const local = await readFile(new URL('../lib/observe-local.js', import.meta.url), 'utf8')
  const turns = await readFile(new URL('../lib/turns.js', import.meta.url), 'utf8')
  assert.match(local, /\['\/local\/steer', handleSteer\]/, '路由要注册')
  assert.match(local, /handler: localOnly\(h\)/, '必须过本地密钥')
  assert.match(local, /async function handleSteer/)
  assert.match(turns, /'fish-steer'/, '漏了会把插话记成「他又来过」，污染轮数与冷落天数')
})

test('守卫：插话不写 seen / talk 记账，也不加系统旁白', async () => {
  const src = await readFile(new URL('../lib/observe-local.js', import.meta.url), 'utf8')
  const body = /export async function steerToHer[\s\S]*?\n}\n/.exec(src)?.[0] ?? ''
  assert.ok(body, '要能找到 steerToHer')
  assert.ok(!body.includes('seen:'), '① 已经记过他来过，② 不该重复记一轮')
  assert.ok(!body.includes('talk:'), '插话没有独立的一轮回复，不写 talk')
  assert.match(body, /steerMessage\(agent, text\)/, '投递交给纯函数，正文原样')
  assert.match(body, /ctx\?\.get\?\.\('agents'\)/, '先拿活 agent，避开回合在跑时的 writer-held')
  const sender = /export function steerMessage[\s\S]*?\n}\n/.exec(src)?.[0] ?? ''
  assert.match(sender, /fishMessage/, '消息本身到达就是通知')
  assert.ok(!sender.includes('他又发了一条'), '不写系统旁白：会被她读成有人对她说了这句话')
})

/**
 * 2026-11-25：同一条消息投两遍（插话超时后服务端补插 + 桥退回排队）。
 * 修法：两条路带同一个 id，先落地的登记，后到的看到就如实回「投过了」。
 */
test('投递去重：登记过的 id 判重复，空 id 保持原行为', () => {
  forgetDeliveries()
  assert.equal(deliveryState('msg-a'), '', '没登记过就是空的')
  assert.equal(markDelivered('msg-a'), true)
  assert.equal(deliveryState('msg-a'), 'done')
  assert.equal(markDelivered(''), false, '老桥不带 id：不登记，行为与以前一致')
  assert.equal(deliveryState(''), '', '空 id 永远不判重复')
  forgetDeliveries()
  assert.equal(deliveryState('msg-a'), '', '测试钩子要能把表清干净')
})

test('守卫：插话与 say 都认 body.id，且只在真的投成功之后登记', async () => {
  // 1.1.2 合并注：插话与去重三件套在 observe-local.js；/say 的落点改成 sayHandler
  //（observe-home.js）——/say、/local/say、桥接投递口三路共用它，去重做在这一层。
  const local = await readFile(new URL('../lib/observe-local.js', import.meta.url), 'utf8')
  const home = await readFile(new URL('../lib/observe-home.js', import.meta.url), 'utf8')
  const steer = /async function handleSteer[\s\S]*?\n  \}\n/.exec(local)?.[0] ?? ''
  assert.ok(steer, '要能找到 handleSteer')
  assert.match(steer, /body\.id/, '插话要带上桥给的 id')
  assert.match(steer, /deliveryState\(deliveryId\)/, '投过的就别再插一次')
  assert.match(steer, /if \(r\.ok && deliveryId\) markDelivered\(deliveryId\)/, '失败不能登记，否则排队那条会被误挡')
  const claim = /function claimSayBody[\s\S]*?\n  \}\n/.exec(local)?.[0] ?? ''
  assert.ok(claim, '要能找到 claimSayBody')
  assert.match(claim, /body\?\.id/)
  assert.match(claim, /duplicate: true/)
  const say = /const sayHandler = async \(req, res\) => \{[\s\S]*?\n  \}\n/.exec(home)?.[0] ?? ''
  assert.ok(say, '要能找到 sayHandler（/say 与 /local/say 共用的那一个）')
  assert.match(say, /claimSayBody\(res, body\)/, 'say 入口也要查同一个 id')
  assert.match(say, /if \(r\?\.ok && delivery\.id\) markDelivered\(delivery\.id\)/)
})
