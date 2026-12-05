/**
 * said.mjs —— 「她说的话 / 你说的话」时间线的合并逻辑（2026-11-07 / 12-02）
 *
 * 为什么要有：her_say 是工具调用，不产生 assistant/message，所以它**不在 DSH 会话
 * 日志里**——正文落在账本（utterance + source=tool + 「（她说）」前缀，桥靠这个前缀
 * 推 QQ）。用户平时主要用 QQ，她在他手机上说的话恰恰是「她说的话」的大头，
 * 查看器那个 tab 却只显示窗口正文。这里把两路并成一条时间线。
 *
 * 只并 her_say 的话：growth_commit 记下的内心判断不是"说给他听的"（fork.2 口径），
 * 不混进来；窗口正文照旧来自会话日志。
 *
 * 2026-12-02（用户定案）：他那边也一样——**「你说的话」以账本里的 QQ 聊天记录为准**。
 * 会话日志里的 user/message 是宿主拼进 prompt 的那一大段（「## 这次 / 他跟你说话了 /
 * （这条消息从 QQ 发来） / … / 先把话回给他」），不是他真正打出来的那句；而账本
 * 每轮都落一条 `talk: 日期 他说「原话」／我答「窗口正文」`，原话在里面。
 */

/** 账本里她经 her_say 发到 QQ 的话（剥掉推送标记前缀） */
export function qqSaidOf(events = []) {
  const out = []
  for (const e of events ?? []) {
    if (e?.type !== 'utterance' || e?.source !== 'tool') continue
    const raw = String(e.text ?? '')
    // （她说）= 2026-11-07 统一后的唯一前缀；（她主动说）= 之前主动开口的旧前缀。
    // 都是「她发到他 QQ 上的话」，一并收。
    const body = raw.startsWith('（她说）')
      ? raw.slice(4)
      : raw.startsWith('（她主动说）')
        ? raw.slice(6)
        : ''
    if (!body.trim()) continue
    out.push({ at: Date.parse(e.ts) || 0, text: body, id: String(e.id ?? '') })
  }
  return out
}

const QQ_MARK = '（这条消息从 QQ 发来）'

/**
 * 账本里他经 QQ 说的话（talk: 行的「他说」段）。
 *
 * 为什么不用会话日志的 user/message：那一段是宿主拼给她的 prompt，里面夹着
 * 「## 这次 / 他跟你说话了 / 先把话回给他」这些指令，不是他打的原文（实测
 * 105 条里几乎条条如此）。`talk:` 行是每轮结账时写进账本的，原话就在
 * 「他说「…」」里，桥投递的来源标记是「（这条消息从 QQ 发来）」——剥掉它。
 *
 * 不按「只有带 QQ 标记的才算」筛：11-02 之前的老账本没有这个标记，那时候本来
 * 就是同一条 QQ 通路。筛了会把历史全丢。每条带 `where` 供界面标来源。
 */
export function userSaidOfLedger(events = []) {
  const out = []
  for (const e of events ?? []) {
    if (e?.type !== 'meta') continue
    const raw = String(e.text ?? '')
    if (!raw.startsWith('talk:')) continue
    const m = /^talk:\d{4}-\d\d-\d\d 他说「([\s\S]+)」／我答「[\s\S]*」$/.exec(raw)
    if (!m) continue
    let text = m[1].trim()
    const viaQQ = text.includes(QQ_MARK)
    if (viaQQ) text = text.split(QQ_MARK).map((x) => x.trim()).filter(Boolean).join(' ')
    if (!text) continue
    out.push({
      at: Date.parse(e.ts) || 0,
      text,
      id: String(e.id ?? ''),
      where: viaQQ ? 'qq' : 'desk',
    })
  }
  return out
}

/**
 * 窗口正文（会话日志）与 QQ 上的话（账本）并成一条时间线，新的在前。
 * where: 'desk' = 窗口里说的（有 turn 号）；'qq' = her_say 发到手机上的。
 */
export function mergeSaid(spoken = [], qq = []) {
  return [
    ...(Array.isArray(spoken) ? spoken : []).map((s) => ({ ...s, where: 'desk' })),
    ...(Array.isArray(qq) ? qq : []).map((s) => ({ ...s, where: 'qq' })),
  ].sort((a, b) => (b.at || 0) - (a.at || 0))
}
