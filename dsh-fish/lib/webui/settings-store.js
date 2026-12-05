// @ts-check
/** WebUI 设置白名单及确认流程；配置提交复用观测台的校验和热更新。 */
import { windowsProblem } from '../settings.js'
import { saveEnvironmentConfig } from '../observe-config.js'
import { SETTINGS_GROUPS, FIELD_PATHS, readPath, writePath } from './settings-schema.js'
import { editableValues, readConfigView } from './config-view.js'
import { selfPronounOf } from '../selfpronoun.js'

const FIELDS = new Map(SETTINGS_GROUPS.flatMap((group) => group.fields.map((field) => [field.path, field])))

/**
 * @param {string} root
 * @param {{ ctx?: import('../types.js').HostContext, knownTools?: () => string[] | null,
 *   syncBridgePort?: (port: number, source: string) => any }} [opts]
 */
export function createSettings(root, opts = {}) {
  async function get() {
    const got = await readConfigView(root)
    return { schema: SETTINGS_GROUPS, values: editableValues(got.config), meta: { root, fresh: got.fresh, broken: got.broken, selfPronoun: selfPronounOf(got.config) } }
  }

  /** @param {{ patch: Record<string, any>, strictTools?: boolean, allowShrink?: boolean, confirmDanger?: boolean }} input */
  async function save(input) {
    const patch = input?.patch
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return { ok: false, code: 400, error: 'patch 必须是对象' }
    const unknown = Object.keys(patch).filter((key) => !FIELD_PATHS.has(key))
    if (unknown.length) return { ok: false, code: 400, error: '设置项不在可修改范围内', unknown }
    const before = await readConfigView(root)
    if (before.broken) return { ok: false, code: 409, error: 'config.json 无法读取，请先修复配置文件后重试' }
    const nested = {}
    for (const [key, raw] of Object.entries(patch)) {
      const field = FIELDS.get(key)
      if (!field) continue
      let value = raw
      if (field.type === 'number') {
        if ((typeof raw !== 'number' && typeof raw !== 'string') || String(raw).trim() === '' || !Number.isFinite(Number(raw))) {
          return { ok: false, code: 400, error: field.label + ' 必须是数字', field: key }
        }
        value = Math.min(field.max ?? Infinity, Math.max(field.min ?? -Infinity, Math.round(Number(raw))))
      } else if (field.type === 'toggle') {
        if (typeof raw !== 'boolean') return { ok: false, code: 400, error: field.label + ' 必须是布尔值', field: key }
      } else if (field.type === 'select') {
        const option = field.options?.find((item) => String(item.value) === String(raw))
        if (!option) return { ok: false, code: 400, error: field.label + ' 的取值无效', field: key }
        value = option.value
      } else if (field.type === 'list') {
        if (typeof raw !== 'string' && (!Array.isArray(raw) || raw.some((item) => typeof item !== 'string'))) {
          return { ok: false, code: 400, error: field.label + ' 必须是字符串列表', field: key }
        }
        const list = Array.isArray(raw) ? raw : raw.split(/[,，\n]+/)
        value = [...new Set(list.map((item) => item.trim()).filter(Boolean))]
      } else if (field.type === 'windows') {
        const why = windowsProblem(raw)
        if (why) return { ok: false, code: 400, error: field.label + '：' + why, field: key }
        nested.window = raw[0]
      }
      writePath(nested, key, value)
    }
    if (!input.confirmDanger) {
      const needConfirm = ['people.others.rememberOthers', 'backup.withSecrets'].filter((key) =>
        readPath(nested, key) === true && readPath(before.config, key) !== true)
      if (needConfirm.length) return { ok: false, code: 400, error: '启用这些选项需要确认', needConfirm }
    }
    const result = await saveEnvironmentConfig({
      ctx: opts.ctx ?? {}, root,
      syncBridgePort: opts.syncBridgePort ?? (() => {}),
      knownTools: opts.knownTools,
    }, { ...nested, strictTools: input.strictTools === true, allowShrink: input.allowShrink ? 'confirm' : undefined })
    if (result.status !== 200) return { ...result.body, ok: false, code: result.status }
    return { ...result.body, config: editableValues(result.body.config), changed: Object.keys(patch) }
  }
  return { get, save }
}
