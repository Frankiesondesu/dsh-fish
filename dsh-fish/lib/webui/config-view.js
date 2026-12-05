// @ts-check
/** 不触发损坏文件修复的配置读取；浏览器只接收设置白名单中的字段。 */
import { readFile } from 'node:fs/promises'
import { paths } from '../store.js'
import { normalizeConfig } from '../settings.js'
import { SETTINGS_GROUPS, readPath, writePath } from './settings-schema.js'

export async function readConfigView(root) {
  try {
    const text = await readFile(paths(root).config, 'utf8')
    const raw = JSON.parse(text.replace(/^\uFEFF/, ''))
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('config.json 必须是对象')
    return { config: normalizeConfig(raw), fresh: false, broken: false }
  } catch (err) {
    const fresh = /** @type {any} */ (err)?.code === 'ENOENT'
    return { config: normalizeConfig({}), fresh, broken: !fresh }
  }
}

export function editableValues(config) {
  const values = { window: config.window }
  for (const group of SETTINGS_GROUPS) {
    for (const field of group.fields) {
      const value = readPath(config, field.path)
      if (value !== undefined) writePath(values, field.path, value)
    }
  }
  return values
}
