#!/usr/bin/env node
// 从可编辑的 HTML 生成运行时模板；--check 验证源码与发布文件一致。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const html = fs.readFileSync(path.join(ROOT, 'lib', 'memorymap-page.html'), 'utf8').replace(/\r\n/g, '\n')
const b64 = Buffer.from(html, 'utf8').toString('base64')
const out = "// 自动生成：运行时星图模板，源码见 lib/memorymap-page.html。\n" +
  "// 改页面请改 lib/memorymap-page.html，然后跑：node scripts/build-map-html.mjs\n" +
  "export const MEMORY_MAP_HTML_B64 = '" + b64 + "'\n"
const file = path.join(ROOT, 'lib', 'memorymap-html.js')
if (process.argv.includes('--check')) {
  if (fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') !== out) {
    console.error('星图模板未同步，请运行 node scripts/build-map-html.mjs')
    process.exit(1)
  }
} else fs.writeFileSync(file, out, 'utf8')
console.log('memorymap-html.js OK:', Buffer.byteLength(html, 'utf8'), 'bytes HTML')
