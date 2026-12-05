/**
 * quality-worker.js —— 「稳定」抽样在别的线程上跑的那一半。
 *
 * 为什么要有它：一段抽样的长度就是一次 `deriveSelf`，账本几千条时一段一两秒。
 * 后台算的时候哪怕每段之间让出事件循环，主线程照样被一段段噎住——设置页那七秒里
 * 点别的页签要多等 200–300ms（issue #184 第四条，外部报告逐项拆开量过）。
 * 把整批抽样交给这里之后，主线程只剩一次派生：它把这份 plan 算好一起投过来（plan 里的 set
 * 是 Set，结构化克隆认它），这里不再各算一遍——每算一遍就是白白扔掉一个 worker 的算力。
 *
 * 边界：它只算数、不落盘、不碰缓存——缓存和 `computing` 那把闸都在主线程那边。
 * 一份事件流会被克隆进每个 worker，所以这里不做任何「顺便写点什么」的事。
 *
 * 失败怎么办：出错就把原因发回去，主线程收到后整批退回本进程的路径重算，
 * 结果一样，只是慢——这段产出只进缓存，退回不影响正确性。
 *
 * 溯源：（2026-12-04，issue #184；主线程那侧见 lib/quality.js 的 computeAsync）
 */

import { parentPort } from 'node:worker_threads'
import { computeStabilitySlice } from './quality.js'

parentPort?.on('message', async (msg) => {
  try {
    const r = await computeStabilitySlice(msg?.events ?? [], msg?.opts ?? {}, msg?.ablate ?? {}, msg?.from, msg?.to, msg?.plan)
    parentPort?.postMessage({ ok: true, sum: r.sum, worst: r.worst, sample: r.sample })
  } catch (e) {
    parentPort?.postMessage({ ok: false, why: String(e?.message || e) })
  }
})

