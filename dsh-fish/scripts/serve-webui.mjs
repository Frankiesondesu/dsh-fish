#!/usr/bin/env node
// 本地预览使用临时示例数据；显式设置 DSH_FISH_HOME 时读取指定目录。
// 用法：node scripts/serve-webui.mjs [port]
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs/promises'
import { VERSION } from '../lib/index.js'

const root = process.env.DSH_FISH_HOME || await fs.mkdtemp(path.join(os.tmpdir(), 'fish-webui-preview-'))
if (!process.env.DSH_FISH_HOME) {
  const now = Date.now()
  const demo = [
    ['seed', '一切从这一天开始。', now - 40 * 86400000],
    ['utterance', '我想把学到的事情和亲眼看见的事情分开记。', now - 3600000],
    ['heard', '今天一起看看窗外。', now - 2400000],
    ['utterance', '窗外的变化比昨天多了一点。', now - 1200000],
  ].map(([type, text, ts], i) => ({ id: 'preview-' + i, v: 1, type, text, ts: new Date(ts).toISOString(), day: 1, stage: 1, source: type === 'utterance' ? 'self' : 'system' }))
  await fs.writeFile(path.join(root, 'events.jsonl'), demo.map((row) => JSON.stringify(row)).join('\n') + '\n')
  await fs.writeFile(path.join(root, 'config.json'), JSON.stringify({ growthDays: 45, diary: { enabled: true, visible: true }, tools: { allow: ['preview_one', 'preview_two'] } }))
  await fs.mkdir(path.join(root, 'diary'))
  await fs.writeFile(path.join(root, 'diary', '2026-12-04.md'), '# 今天\n\n又看见了几件值得记住的小事。')
  await fs.writeFile(path.join(root, 'diary', '2026-12-03.md'), '# 昨天\n\n旧日记正文，用于检查日期切换。')
}
const wanted = Number(process.argv[2]) || 17890
let spec = null
const webServer = { register(s) { spec = s; return () => {} } }
const ctx = {
  get(key) {
    if (key === 'webServer') return webServer
    if (key === 'connection') return { requestRejection: () => null }
    return null
  },
}

const { registerWebUiRoutes } = await import('../lib/webui/server.js')
registerWebUiRoutes(ctx, { root, version: VERSION, mode: 'full' })
if (!spec) { console.error('没有捕获到路由'); process.exit(1) }

const server = http.createServer((req, res) => spec.handler(req, res))
server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    server.listen(0, '127.0.0.1')
    return
  }
  console.error(err)
  process.exit(1)
})
server.listen(wanted, '127.0.0.1', () => {
  const port = server.address().port
  console.log('READY http://127.0.0.1:' + port + '/dsh-fish-webui/')
  console.log('SETTINGS http://127.0.0.1:' + port + '/dsh-fish-webui/#/settings')
  console.log('DATA ' + root)
})
