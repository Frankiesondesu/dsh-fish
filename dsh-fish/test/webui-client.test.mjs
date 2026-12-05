import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

const source = await readFile(new URL('../lib/webui/ui/app.js', import.meta.url), 'utf8')

// 在启动前暴露真实应用闭包，使用宿主桩验证请求与保存行为。
function app(fetch) {
  const injected = source.replace(';(function init() {', `
    globalThis.fixture = { state, api, buildPatch, doSave, confirmModal,
      clearCache: function () { cache = {} },
      cached: function (key) { return cache[key] && cache[key].value } };
    return;
    ;(function init() {`)
  const context = vm.createContext({
    location: { protocol: 'http:', pathname: '/prefix/dsh-fish-webui/', search: '' },
    URLSearchParams, fetch, console, setTimeout, clearTimeout,
    window: { addEventListener() {} },
    document: { querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener() {} },
  })
  vm.runInContext(injected, context)
  return context.fixture
}

function settings(fixture) {
  fixture.state.settings = {
    schema: [{ fields: [{ path: 'daily.quietMin', type: 'number' }] }],
    values: { daily: { quietMin: 11 } }, original: { daily: { quietMin: 10 } },
    errors: {}, meta: {}, confirmed: {}, saving: false,
  }
  fixture.state.route = 'overview'
}

test('配置补丁使用点路径，保存携带严格工具校验与同源凭据', async () => {
  let request
  const fixture = app(async (url, opts) => {
    request = { url, opts }
    return { status: 200, json: async () => ({ ok: true, config: { daily: { quietMin: 11 } } }) }
  })
  settings(fixture)
  assert.equal(JSON.stringify(fixture.buildPatch()), '{"daily.quietMin":11}')
  fixture.doSave()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(request.url, '/prefix/dsh-fish-webui/api/settings')
  assert.equal(request.opts.credentials, 'same-origin')
  assert.equal(request.opts.headers['x-fish-webui'], '1')
  assert.equal(JSON.parse(request.opts.body).strictTools, true)
  assert.equal(fixture.state.settings.original.daily.quietMin, 11)
})

test('不把错误的 2xx 响应当作保存成功', async () => {
  const fixture = app(async () => ({ status: 200, json: async () => ({ ok: false, error: '保存失败' }) }))
  settings(fixture)
  fixture.doSave()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(fixture.state.settings.original.daily.quietMin, 10)
  assert.equal(fixture.state.settings.saving, false)
})

test('组合确认保留之前的确认标记', async () => {
  let body
  const fixture = app(async (_, opts) => {
    body = JSON.parse(opts.body)
    return { status: 200, json: async () => ({ ok: true, config: { daily: { quietMin: 11 } } }) }
  })
  settings(fixture)
  fixture.state.settings.confirmed = { confirmDanger: true }
  fixture.state.settings.modal = { kind: 'shrink' }
  fixture.confirmModal()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(body.confirmDanger, true)
  assert.equal(body.allowShrink, 'confirm')
})

test('并发读取共用请求，清空缓存后旧响应不回填', async () => {
  const resolvers = []
  const fixture = app(() => new Promise(resolve => resolvers.push(resolve)))
  const first = fixture.api('overview')
  const shared = fixture.api('overview')
  assert.equal(resolvers.length, 1)
  fixture.clearCache()
  const fresh = fixture.api('overview')
  assert.equal(resolvers.length, 2)
  const response = version => ({ ok: true, json: async () => ({ ok: true, version }) })
  resolvers[1](response('fresh'))
  await fresh
  resolvers[0](response('old'))
  await Promise.all([first, shared])
  assert.equal(fixture.cached('overview').version, 'fresh')
})
