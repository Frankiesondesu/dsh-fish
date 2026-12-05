// @ts-check
// 路由层测试：不依赖 DSH，也不依赖真实数据层（用 stub data 注入）。
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const { registerWebUiRoutes } = await import('../lib/webui/server.js')

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fish-webui-route-'))
after(() => fs.rmSync(root, { recursive: true, force: true }))

const stub = {
  overview: async () => ({ meta: { dataReady: true }, identity: { day: 3, stage: 0 }, recent: { events: [] } }),
  state: async () => ({ day: 3 }),
  events: async () => ({ total: 0, rows: [] }),
  diary: async () => ({ enabled: true, visible: true, dates: [], items: [] }),
  beliefs: async () => ({ active: [] }),
  memory: async () => ({ events: 0 }),
  health: async () => ({ ok: true }),
  works: async () => ({ items: [] }),
  home: async () => ({ dir: root }),
  config: async () => ({ config: {} }),
  search: async () => ({ q: '', events: [] }),
  avatar: async () => null,
}

/** @param {any} connection */
function mount(connection = { requestRejection: () => null }) {
  let spec = null
  const ctx = {
    get(key) {
      if (key === 'webServer') return { register(s) { spec = s; return () => {} } }
      if (key === 'connection') return connection
      return null
    },
  }
  registerWebUiRoutes(ctx, { root, version: '0.1.0', mode: 'ui', data: stub })
  return http.createServer((req, res) => spec.handler(req, res))
}

/** @param {number} port @param {string} p @param {string} [method] */
function request(port, p, method = 'GET', headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: p, method, headers: { host: '127.0.0.1:' + port, ...headers } }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        const ct = String(res.headers['content-type'] || '')
        let json = null
        if (ct.includes('application/json')) { try { json = JSON.parse(text || 'null') } catch { json = null } }
        resolve({ status: res.statusCode, ct, text, json, headers: res.headers })
      })
    })
    req.on('error', reject)
    if (body != null) req.write(body)
    req.end()
  })
}

async function withServer(fn) {
  const server = mount()
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const port = server.address().port
  try {
    return await fn((p, method, headers, body) => request(port, p, method, headers, body))
  } finally {
    server.close()
  }
}

test('ping 报告 mode 与数据层状态', async () => {
  await withServer(async (get) => {
    const r = await get('/dsh-fish-webui/api/ping')
    assert.equal(r.status, 200)
    assert.equal(r.json.mode, 'ui')
    assert.equal(r.json.ok, true)
  })
})

test('overview 走 stub 数据层', async () => {
  await withServer(async (get) => {
    const r = await get('/dsh-fish-webui/api/overview')
    assert.equal(r.status, 200)
    assert.equal(r.json.ok, true)
    assert.equal(r.json.identity.day, 3)
  })
})

test('只读：POST 一律 405', async () => {
  await withServer(async (get) => {
    const r = await get('/dsh-fish-webui/api/overview', 'POST')
    assert.equal(r.status, 405)
  })
})

test('未知静态资源 404，未知接口 404', async () => {
  await withServer(async (get) => {
    assert.equal((await get('/dsh-fish-webui/..%2fpackage.json')).status, 404)
    assert.equal((await get('/dsh-fish-webui/api/nope')).status, 404)
  })
})

test('星图页注入 __VIEW__ 与 __HEALTH__，占位串被替换', async () => {
  await withServer(async (get) => {
    const r = await get('/dsh-fish-webui/map')
    assert.equal(r.status, 200)
    assert.match(r.text, /window\.__VIEW__=/)
    assert.match(r.text, /window\.__HEALTH__=/)
    assert.ok(!r.text.includes('<script src="view.js"></script>'), '占位串应已被数据替换')
  })
})

test('settings GET 返回 schema 与 values', async () => {
  await withServer(async (get) => {
    const r = await get('/dsh-fish-webui/api/settings')
    assert.equal(r.status, 200)
    assert.equal(r.json.ok, true)
    assert.ok(Array.isArray(r.json.schema))
    assert.equal(r.json.values.growthDays, 30)
  })
})

test('settings POST 缺 CSRF 头 / 非 JSON 一律拒绝', async () => {
  await withServer(async (get) => {
    const noHeader = await get('/dsh-fish-webui/api/settings', 'POST', { 'content-type': 'application/json' }, JSON.stringify({ patch: {} }))
    assert.equal(noHeader.status, 403)
    const noJson = await get('/dsh-fish-webui/api/settings', 'POST', { 'x-fish-webui': '1', 'content-type': 'text/plain' }, '{}')
    assert.equal(noJson.status, 415)
  })
})

test('settings POST 真实写入临时 config 并可读回', async () => {
  await withServer(async (get) => {
    const r = await get('/dsh-fish-webui/api/settings', 'POST',
      { 'x-fish-webui': '1', 'content-type': 'application/json' },
      JSON.stringify({ patch: { growthDays: 31 } }))
    assert.equal(r.status, 200)
    assert.equal(r.json.ok, true)
    assert.equal(r.json.config.growthDays, 31)
    assert.deepEqual(r.json.changed, ['growthDays'])
    const back = await get('/dsh-fish-webui/api/settings')
    assert.equal(back.json.values.growthDays, 31)
  })
})

test('settings POST 未知路径 400，且不写盘', async () => {
  await withServer(async (get) => {
    const before = (await get('/dsh-fish-webui/api/settings')).json.values
    const r = await get('/dsh-fish-webui/api/settings', 'POST',
      { 'x-fish-webui': '1', 'content-type': 'application/json' },
      JSON.stringify({ patch: { 'persona.character': '温柔' } }))
    assert.equal(r.status, 400)
    const after = (await get('/dsh-fish-webui/api/settings')).json.values
    assert.deepEqual(after, before)
  })
})

test('信任栅栏拒绝时不放行', async () => {
  const server = mount({ requestRejection: () => ({ status: 403, message: 'nope' }) })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const port = server.address().port
  try {
    const r = await request(port, '/dsh-fish-webui/api/ping')
    assert.ok([401, 403].includes(r.status), '应被信任栅栏挡下')
  } finally {
    server.close()
  }
})

test('设置请求拒绝跨站来源、超限正文与非法 JSON', async () => {
  await withServer(async (get) => {
    const headers = { 'x-fish-webui': '1', 'content-type': 'application/json' }
    for (const extra of [{ origin: 'https://elsewhere.test' }, { 'sec-fetch-site': 'cross-site' }]) {
      assert.equal((await get('/dsh-fish-webui/api/settings', 'POST', { ...headers, ...extra }, '{"patch":{}}')).status, 403)
    }
    assert.equal((await get('/dsh-fish-webui/api/settings', 'POST', headers, '{broken')).status, 400)
    assert.equal((await get('/dsh-fish-webui/api/settings', 'POST', headers, JSON.stringify({ patch: { 'tools.allow': 'x'.repeat(140000) } }))).status, 413)
  })
})

test('目录入口重定向，异常编码返回 400，HEAD 静态文件不含正文', async () => {
  await withServer(async (get) => {
    const redirect = await get('/dsh-fish-webui?demo=1')
    assert.equal(redirect.status, 302)
    assert.equal(redirect.headers.location, '/dsh-fish-webui/?demo=1')
    assert.equal((await get('/dsh-fish-webui/%ZZ')).status, 400)
    const head = await get('/dsh-fish-webui/app.js', 'HEAD')
    assert.equal(head.status, 200)
    assert.equal(head.text, '')
    assert.ok(Number(head.headers['content-length']) > 0)
  })
})

test('缺少宿主连接验证器时返回 503', async () => {
  const server = mount(null)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try { assert.equal((await request(server.address().port, '/dsh-fish-webui/api/ping')).status, 503) }
  finally { server.close() }
})

test('星图读取损坏配置不改名或覆盖', async () => {
  const file = path.join(root, 'config.json')
  const previous = fs.existsSync(file) ? fs.readFileSync(file) : null
  fs.writeFileSync(file, '{broken')
  try {
    const names = fs.readdirSync(root).sort()
    await withServer(async (get) => assert.equal((await get('/dsh-fish-webui/map')).status, 200))
    assert.equal(fs.readFileSync(file, 'utf8'), '{broken')
    assert.deepEqual(fs.readdirSync(root).sort(), names)
  } finally { if (previous) fs.writeFileSync(file, previous); else fs.unlinkSync(file) }
})
