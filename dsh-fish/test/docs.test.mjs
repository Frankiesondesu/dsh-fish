// 文档要随包一起发出去，链接也要在 npm 页面上点得开。
// 起因（2026-11-14）：1.0.1 加了 docs/插件约定.md，`files` 白名单里却没有 docs ——
// 装了这个包的人手里没有那份文档；README 里又是相对链接，在 npm 页面上指向一个打不开的地址。
// 1.1.8 起逐版发布说明搬进 docs/releases/，这几条测试跟着递归、跟着查索引。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(root, p), 'utf8')

function covered(files, target) {
  return files.some((f) => !f.includes('*') && (target === f || target.startsWith(`${f}/`)))
}

function markdowns(dir) {
  const out = []
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, name.name)
    if (name.isDirectory()) out.push(...markdowns(full))
    else if (name.name.endsWith('.md')) out.push(relative(join(root, 'docs'), full).replace(/\\/g, '/'))
  }
  return out
}

test('docs/ 下每一篇（含 releases 子目录）都进包，不留只在仓库里能看的文档', () => {
  const { files } = JSON.parse(read('package.json'))
  const names = markdowns(join(root, 'docs'))
  assert.ok(names.length > 0, 'docs/ 下应该有文档')
  assert.ok(names.some((n) => n.startsWith('releases/')), 'docs/releases/ 下应该有发布说明')
  for (const name of names) {
    assert.ok(covered(files, `docs/${name}`), `docs/${name} 没进 files 白名单，装了这个包的人打不开它`)
  }
})

test('README / CHANGELOG 里指到 docs/ 或 RELEASE-NOTES 的链接都写成 GitHub 绝对地址（npm 页面上相对链接打不开）', () => {
  for (const file of ['README.md', 'README_en.md', 'CHANGELOG.md']) {
    const md = read(file)
    const relativeLinks = [...md.matchAll(/\]\(((?:docs\/|RELEASE-NOTES-)[^)\s#]+)\)/g)].map((m) => m[1])
    assert.deepEqual(relativeLinks, [], `${file} 里这些链接在 npm 上会 404：${relativeLinks.join('、')}`)
  }
})

test('docs/releases/README 索引收全了所有逐版发布说明', () => {
  const index = read('docs/releases/README.md')
  const notes = markdowns(join(root, 'docs/releases'))
    .map((n) => n.replace(/^releases\//, ''))
    .filter((n) => /^RELEASE-NOTES-/.test(n))
    .map((n) => n.replace(/^RELEASE-NOTES-|\.md$/g, ''))
  assert.ok(notes.length > 0)
  for (const v of notes) {
    assert.ok(index.includes(`[${v}](RELEASE-NOTES-${v}.md)`), `发布索引里漏了 ${v}`)
  }
})

function allMarkdowns(dir = root, out = []) {
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    if (name.name.startsWith('.') || name.name === 'node_modules') continue
    const full = join(dir, name.name)
    if (name.isDirectory()) allMarkdowns(full, out)
    else if (name.name.endsWith('.md')) out.push(relative(root, full).replace(/\\/g, '/'))
  }
  return out
}

test('全量 md 的相对链接都能落到真实文件（行内代码与代码块里的示意路径不算）', () => {
  const names = allMarkdowns()
  assert.ok(names.length > 0)
  for (const file of names) {
    const base = join(root, dirname(file))
    let inFence = false
    for (const line of read(file).split('\n')) {
      if (/^\s*```/.test(line)) { inFence = !inFence; continue }
      if (inFence) continue
      // 剥掉行内代码：发布说明里引用旧 bug 的示意路径（![画面](G:/…) 等）不是真链接
      const clean = line.replace(/`[^`]*`/g, '')
      const links = [...clean.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1].split('#')[0].trim())
      for (const link of links) {
        if (!link || /^(https?:|mailto:|data:)/.test(link)) continue
        assert.ok(existsSync(resolve(base, link)), `${file}: 相对链接 ${link} 找不到文件`)
      }
    }
  }
})
