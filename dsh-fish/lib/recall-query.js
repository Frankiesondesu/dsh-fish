/**
 * recall-query.js —— 查询里的「约束」：谁说的、哪个标识符（2026-12-03，PR #195 第一刀）
 *
 * 为什么单独一个文件：这两件事都不是打分，是**先把不符合的候选筛掉**。
 * 打分错了只是排得靠后，筛错了是根本翻不到——后者更不可见，所以要把判据
 * 单独写、单独测，不要混在那两百行打分代码里。
 *
 * 两处按我们这边的口径改过（2026-12-03，用户 m05254 实测复现）：
 *   1. **她自己关于某个人的判断不能被筛掉**。上游只按 `ev.who` 匹配，于是
 *      「小周总熬夜」（`who=owner` / `about=p_xxx` / `topic=小周`）被当成别人说的话
 *      筛掉了——问小周的事，最先该看到的恰恰是她自己的判断。
 *   2. **只记得前缀时要能翻到**。上游用整词匹配，`1.1` 查不到 `1.1.8`、
 *      `9fcee` 查不到 `9fcee9a`。整词（`1.2.3` ≠ `1.2.30`）是对的，但把
 *      「只记得前缀」这条路一起砍了。折中：严格命中给满分，前缀命中给半分。
 */

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** 标识符的边界字符：这些字符连着的都算同一个标识符的一部分。 */
const ID_CHAR = 'a-z0-9_.:/#-'

/**
 * 完整标识符：`1.2.3` 不是 `1.2.30`，也不是 `1.2.3.bak`。
 * 前后都必须是非标识符字符（或字符串首尾）。
 */
export function literalPattern(literal) {
  return new RegExp(`(^|[^${ID_CHAR}])${escapeRegex(String(literal))}(?=$|[^${ID_CHAR}])`, 'i')
}

/**
 * 「只是个前缀」：前面是边界，但后面还连着标识符字符。
 *
 * 单独拆出来是为了**给半分**而不是当没中——她只记得「9fcee」这五个字母时，
 * 整串被写进事件里的是 `9fcee9a`，按整词判一条都翻不到。
 */
export function literalPrefixPattern(literal) {
  return new RegExp(`(^|[^${ID_CHAR}])${escapeRegex(String(literal))}(?=[${ID_CHAR}])`, 'i')
}

const SPEAKER_TYPES = new Set(['voice', 'heard', 'utterance'])

/**
 * 从 `who` 认「她点的是谁」——不是从正文里的提及认。
 *
 * 同名的人保留全部 id（不猜）；同一个 id 换了昵称，旧昵称也认得。
 *
 * 返回 `{ text, matches }` 或 null。`text` 是摘掉名字之后剩下的查询词
 * （名字本身不该再参与打分，否则「小周」这两个字会把她所有提过小周的判断
 * 都顶上来，跟「熬夜」这件事无关）。
 */
export function speakerScopeOf(events, query) {
  const raw = String(query ?? '').trim()
  const lower = raw.toLowerCase()
  if (!raw) return null
  const ids = new Set()
  const names = new Set()
  const mentions = new Set()
  // 小名（`person_alias`）也要认（2026-12-03，用户 m05254 风险①的同族）：
  // 她可能一直用「小舟」叫他，而事件里的 `who.name` 写的是「周舟」。
  // 只按正名认，搜小名就只剩那条登记事件，人说过的话一句都翻不到。
  const aliasToPid = new Map()
  const pidToNames = new Map()
  const nameToWhoIds = new Map()
  const addTo = (map, key, value) => {
    if (!key) return
    if (!map.has(key)) map.set(key, new Set())
    map.get(key).add(value)
  }
  for (const ev of events ?? []) {
    const t = String(ev?.type ?? '')
    if (t === 'person_alias') {
      const pid = String(ev.pid ?? '').trim()
      const alias = String(ev.text ?? '').trim()
      if (pid && alias.length >= 2) addTo(aliasToPid, alias.toLowerCase(), pid)
      continue
    }
    if (t === 'person_add') {
      const pid = String(ev.pid ?? '').trim()
      const name = String(ev.name ?? '').trim()
      if (pid && name) addTo(pidToNames, pid, name.toLowerCase())
      continue
    }
    const id = String(ev?.who?.id ?? '').trim()
    const name = String(ev?.who?.name ?? '').trim()
    if (id && name) addTo(nameToWhoIds, name.toLowerCase(), id)
  }
  // 小名 → 那个人的正名 → 他所有 `who.id`。名字会重、会改，id 不会。
  const pidsOfName = (key) => {
    const out = new Set()
    for (const pid of aliasToPid.get(key) ?? []) out.add(pid)
    for (const [pid, list] of pidToNames) if (list.has(key)) out.add(pid)
    return out
  }
  const whoIdsOfPid = (pid) => {
    const out = new Set()
    for (const name of pidToNames.get(pid) ?? []) for (const id of nameToWhoIds.get(name) ?? []) out.add(id)
    for (const [alias, list] of aliasToPid) if (list.has(pid)) for (const id of nameToWhoIds.get(alias) ?? []) out.add(id)
    return out
  }
  const pids = new Set()
  // names 一律存小写（2026-12-03，三刀复查）：`who.name` 可能写成 `Alice`，
  // 而查询里是 `alice`；存原样就永远对不上，那条事件会被当成「别人说的」筛掉。
  const takeName = (name) => {
    const key = String(name ?? '').trim().toLowerCase()
    if (!key) return
    names.add(key)
    for (const pid of pidsOfName(key)) {
      pids.add(pid)
      for (const whoId of whoIdsOfPid(pid)) ids.add(whoId)
    }
  }
  for (const ev of events ?? []) {
    if (!ev?.who || !SPEAKER_TYPES.has(ev.type)) continue
    const id = String(ev.who.id ?? '').trim()
    const name = String(ev.who.name ?? '').trim()
    if (id && id !== 'owner' && lower.includes(id.toLowerCase()) && literalPattern(id).test(lower)) {
      ids.add(id)
      mentions.add(id)
    }
    if (name.length < 2) continue
    let from = 0
    while (from < lower.length) {
      const at = lower.indexOf(name.toLowerCase(), from)
      if (at < 0) break
      // 名字嵌在别的词里（「小月亮」里的「小月」）不算点名。
      const before = raw.slice(0, at)
      const after = raw.slice(at + name.length)
      if ((!before || /[\s，,:：、（(「“]$/.test(before)) && /^(?:[\s，,:：、）)」”]|[说讲提谈聊的]|$)/.test(after)) {
        // 必须走 takeName：只往 `names` 里塞不进 `pids`，于是「登记过这个人」
        // （person_add）之后，她自己写的那条 `about=p_xxx` 反而折不回 id 被筛掉
        // （2026-12-03，三刀复查）。
        if (id) ids.add(id)
        takeName(name)
        mentions.add(name)
        break
      }
      from = at + name.length
    }
  }
  // 小名按同样的边界规则认一遍（正名没认出来时才轮到它，免得一个短别名抢先）。
  for (const alias of aliasToPid.keys()) {
    if (alias.length < 2 || names.has(alias)) continue
    let from = 0
    while (from < lower.length) {
      const at = lower.indexOf(alias, from)
      if (at < 0) break
      const before = raw.slice(0, at)
      const after = raw.slice(at + alias.length)
      if ((!before || /[\s，,:：、（(「“]$/.test(before)) && /^(?:[\s，,:：、）)」”]|[说讲提谈聊的]|$)/.test(after)) {
        takeName(alias)
        mentions.add(raw.slice(at, at + alias.length))
        break
      }
      from = at + alias.length
    }
  }
  if (mentions.size) {
    // 「小周说过熬夜」问的是**那个人自己开的口**，不是她对这个人的判断
    // （2026-12-03，尺子 U05 抓到的：只按点名放行，她写的那句排在原话前面）。
    // 名字后面紧跟「说过 / 讲的」就把范围收到说话人身上。
    let saidBy = false
    for (const mention of mentions) {
      const at = lower.indexOf(String(mention).toLowerCase())
      if (at < 0) continue
      const after = raw.slice(at + String(mention).length)
      if (/^\s*(?:说|讲|提|谈|聊)(?:过|的)?/.test(after)) { saidBy = true; break }
    }
    let text = raw
    // 长名字先摘，免得一个昵称吃掉另一个昵称的开头。
    for (const mention of [...mentions].sort((a, b) => b.length - a.length)) {
      text = text.replace(new RegExp(escapeRegex(mention), 'gi'), ' ')
    }
    text = text.trim().replace(/^(?:(?:说|讲|提|谈|聊)(?:过|的)?|的)\s*[：:]?\s*/, '').trim()
    const speakerOnly = (ev) => {
      if (!SPEAKER_TYPES.has(ev?.type)) return false
      const id = String(ev?.who?.id ?? '').trim()
      return id ? ids.has(id) : names.has(String(ev?.who?.name ?? '').trim().toLowerCase())
    }
    // 她自己的判断挂在这个人身上时（about / topic），也是「关于这个人的」，不能被筛掉。
    const about = aboutScopeOf(events, ids, names, pids)
    // 只有「谁说的」这件事说得清的类型才按点名筛（2026-12-03，三刀复查）。
    //
    // `speakerOnly` 只认 voice/heard/utterance、`about` 只认 utterance/revise——
    // 于是**拒绝、日记、梦、提问、叙述**这些类型只要查询里出现人名就整类消失，
    // `her_recall` 的 `kind=refusal` / `kind=diary` 直接翻不到东西。那些类型压根
    // 不按 `who` 归属，点名对它们不构成约束：照旧按正文匹配（第一刀之前就是这样）。
    const judged = (ev) => SPEAKER_TYPES.has(ev?.type) || ev?.type === 'utterance' || ev?.type === 'revise'
    // 正文里确实提到这个名字。
    //
    // 只比名字，不比 id（2026-12-03，三刀复查）：桥给的 `who.id` 不一定是
    // `qq:11` 这种形状，也可能是 `1`、`11`——拿它去 `text.includes()`，「今天 11 点
    // 开会」「1Q84」「1 小时」全算「提过这个人」，只查一个人名时整本账都被端上来。
    // id 的精确认人已经由 `speakerOnly` 负责（那是 `ids.has(id)`，不是子串匹配）。
    const named = (ev) => {
      const t = String(ev?.text ?? '').toLowerCase()
      if (!t) return false
      for (const n of names) if (n && t.includes(n)) return true
      return false
    }
    // 她自己的判断挂在**这个人身上**（about / topic）才算「关于这个人的」。
    //
    // 试过按「正文里出现名字」放行（2026-12-03，三刀复查第二轮），100 题卷把它
    // 否了：A08「唐梨的茶」、A09「陈舟 书店」的判据正是「正文提到名字不等于此人
    // 说的」—— 一放行，她自己那条顺口提到名字的话就抢到原话前面。所以不放。
    // 代价是她自己的判断只有标了 topic / about 才翻得到；这个缺口要补得从
    // 写入侧动手（判断落盘时把人在场的关系标出来），不在这里放宽。
    const strict = (ev) => speakerOnly(ev) || about.matches(ev)
    // 只给一个人名（摘完没有别的词）：这时 `text` 为空、查询落到「时间线」模式，
    // 一旦放宽成「不筛」就会把她所有的话都端上来。所以仍然筛，但筛得对：
    // 谁说的、她对这个人的判断、以及**正文里确实提到这个人**的那几条都算
    // （第一刀之前就是这个行为，别因为加了约束把提过名字的日记、拒绝记录弄丢）。
    const nameOnly = !text
    return {
      text,
      // 「小周说过熬夜」问的是那个人自己开的口：判断照留（不能筛掉她写过的东西），
      // 但原话要排在前面——尺子 U05 抓到过判断压在原话上面的情形。
      preferSpeaker: saidBy,
      isSpeaker: speakerOnly,
      matches: (ev) => (nameOnly ? strict(ev) || named(ev) : judged(ev) ? strict(ev) || (ev?.type === 'heard' && !saidBy && named(ev)) : true),
    }
  }
  const role = /^(我|自己|他)(?:说过|说的|讲过|讲的|提过|提的|说|讲|提)\s*[：:]?\s*/.exec(raw)
  if (!role) return null
  return {
    // 原话留着打分；角色只约束归属。
    text: raw,
    matches: role[1] === '他'
      ? (ev) => ev?.type === 'heard'
      : (ev) => ev?.type === 'utterance' || ev?.type === 'revise',
  }
}

/**
 * 「关于这个人」的判断：她的 `utterance` / `revise` 挂了 `about`（人物 id），
 * 或者 `topic` 正好是这个人的名字 / 小名。
 *
 * 为什么必须放行（2026-12-03，用户 m05254 风险①）：她写完一条判断，`who` 是
 * 她自己的（或缺省成 owner），`about` 才是小周。只按 `who` 筛，等于「问小周的事，
 * 她自己对小周的判断全不见」——这正好打在「认识人」这条线上。
 *
 * 边界守得很紧：只放行她自己的两类事件，别的类型照旧按 `who` 判。
 */
function aboutScopeOf(events, ids, names, pids = new Set()) {
  const topics = new Set([...names].map((n) => n.toLowerCase()))
  // 小名（person_alias）也算：她可能一直用小名叫那个人。
  const aliases = new Map()
  for (const ev of events ?? []) {
    if (String(ev?.type ?? '') !== 'person_alias') continue
    const pid = String(ev.pid ?? '').trim()
    const alias = String(ev.text ?? '').trim()
    if (!pid || alias.length < 2) continue
    if (!aliases.has(pid)) aliases.set(pid, new Set())
    aliases.get(pid).add(alias.toLowerCase())
    topics.add(alias.toLowerCase())
  }
  // 名字对上哪个 id：person_add 的 pid → name，用来把 topic 折回 id。
  const nameToPid = new Map()
  for (const ev of events ?? []) {
    if (String(ev?.type ?? '') !== 'person_add') continue
    const pid = String(ev.pid ?? '').trim()
    const name = String(ev.name ?? '').trim().toLowerCase()
    if (pid && name) nameToPid.set(name, pid)
    for (const a of aliases.get(pid) ?? []) nameToPid.set(a, pid)
  }
  return {
    matches: (ev) => {
      const t = String(ev?.type ?? '')
      if (t !== 'utterance' && t !== 'revise') return false
      const pid = String(ev.about ?? '').trim()
      // about 直接就是点名的那个 id。两套装法都要认（2026-12-03）：
      // `who.id` 是桥给的（`qq:11`），`about` 是人物 id（`p_zz01`）——
      // 只比对前者，等于「小周被登记过就再也翻不到她自己写的判断」。
      if (pid && (ids.has(pid) || pids.has(pid))) return true
      const topic = String(ev.topic ?? '').trim().toLowerCase()
      if (!topic || !topics.has(topic)) return false
      // topic 是名字，但同名可能不止一个人：只有一个 id 对得上才放行。
      const viaPid = nameToPid.get(topic)
      if (viaPid) return ids.has(viaPid) || pids.has(viaPid)
      return true
    },
  }
}
