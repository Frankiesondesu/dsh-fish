import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { currentNotices, dismissNotice, listNotices } from '../lib/notice.js'

async function tmpRoot() {
  return mkdtemp(join(tmpdir(), 'fish-notice-'))
}

test('一次性提示：没点过就列出来，点过之后不再出现', async () => {
  const root = await tmpRoot()
  try {
    const before = listNotices(root)
    assert.equal(before.length, 1)
    assert.equal(before[0].id, 'bridge-dirs-1.1.4')
    assert.match(before[0].title, /桥接/)
    assert.ok(before[0].body.length >= 2)

    const after = dismissNotice(root, 'bridge-dirs-1.1.4')
    assert.deepEqual(after, [])
    assert.deepEqual(listNotices(root), [])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('不认识的 id 不会把提示清掉；坏档当没读过', async () => {
  const root = await tmpRoot()
  try {
    const still = dismissNotice(root, 'nope')
    assert.equal(still.length, 1, '传错 id 不该让提示消失')

    await writeFile(join(root, 'notice-seen.json'), '{ 不是 JSON', 'utf8')
    assert.equal(listNotices(root).length, 1, '读坏了就再提示一次，不能永远不出现')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('提示正文带上配置入口，不是一句空话', () => {
  const [n] = currentNotices()
  const all = n.body.join('\n')
  assert.match(all, /插件/)
  assert.match(all, /端口|目录/)
  assert.match(all, /重启/)
})
