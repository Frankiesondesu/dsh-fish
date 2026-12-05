// @ts-check
/**
 * basis.js —— 一条判断的凭据「从哪来的」（1.1.4，issue #183 评论 id 7233339476）
 *
 * 为什么单独一个文件：`schema.js` 要在写入时规整、`derive.js` 要在改口时继承、
 * `people.js` 要在翻到这个人时渲染成一句人话。三处必须同一套取值与同一段文案，
 * 各写一份迟早会漂。
 *
 * 四条取值（可叠加、去重保序，最多四个）：
 *   told    亲耳听的：{T} 当面/私聊跟她说的
 *   relayed 听人转述的：别人说是 {T} 说的
 *   work    从书或作品里读到的：她自己读来的
 *   crowd   别人写的字：评论区、弹幕、群里陌生人的话
 *
 * 三条原则：
 *   1. **不是评分**。它只回答「这句话的凭据是哪一种」，不回答「这句话对不对」，
 *      也不进 mentions / verified / 固化 / 立场门槛（用户 m02973 拍板：第一版只在
 *      冲突提示里用一次，不自动裁决）。
 *   2. **可叠加**：「他亲口说的，后来我又在书里读到同一种说法」两条都是真的。
 *   3. **空数组 ≠ 没写**。空数组是她明确说「这条不知道来源」；没写是「老账本，
 *      当时没有这个字段」——后者不显示、不降权。
 */

/** 四个取值，顺序即渲染顺序。 */
export const BASIS_VALUES = Object.freeze(['told', 'relayed', 'work', 'crowd'])

/** 一条判断最多带几种来源。写再多也只是重复同一件事。 */
export const BASIS_MAX = 4

/** 渲染成一句人话用的词。给她看，不用「凭据/来源」这种词。 */
export const BASIS_TEXT = Object.freeze({
  told: '你亲耳听的',
  relayed: '听人转述的',
  work: '从书或作品里读到的',
  crowd: '别人写的字',
})

/**
 * 规整 basis：接受数组或单个词；认不出的丢掉；去重保序；最多 `BASIS_MAX` 个。
 * 返回 `[]` 表示「认不出/空」——调用方要自己区分「没写」与「写了空的」。
 *
 * @param {unknown} v
 * @returns {string[]}
 */
export function normalizeBasis(v) {
  const raw = Array.isArray(v) ? v : v == null ? [] : [v]
  const out = []
  for (const item of raw) {
    const s = String(item ?? '').trim().toLowerCase()
    if (!BASIS_VALUES.includes(s)) continue
    if (out.includes(s)) continue
    out.push(s)
    if (out.length >= BASIS_MAX) break
  }
  return out
}

/**
 * 渲染成一句人话：「你亲耳听的、从书或作品里读到的」。
 * 空数组或不传返回空串（调用方决定要不要写「没说来源」）。
 *
 * @param {unknown} list
 * @returns {string}
 */
export function basisText(list) {
  const vals = normalizeBasis(list)
  return vals.map((v) => BASIS_TEXT[v]).join('、')
}

/**
 * 冲突提示：两条判断的来源不一样时，给一句话说明，**不判先后**。
 *
 * 例：「一条：你亲耳听的；一条：别人写的字」。
 * 两条来源相同、或两边都没写，返回空串——没什么可说的，不硬凑一句。
 *
 * @param {unknown} a
 * @param {unknown} b
 * @returns {string}
 */
export function basisConflictNote(a, b) {
  const left = basisText(a) || '没说来源'
  const right = basisText(b) || '没说来源'
  if (left === right) return ''
  return `一条：${left}；一条：${right}`
}
