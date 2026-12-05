import { join } from 'node:path'

/**
 * settings-schema.mjs —— 查看器设置页的字段清单（2026-11-07 全量化）
 *
 * 只描述「怎么显示、怎么校验」，不复制默认值——默认值从插件的 DEFAULTS 现读，
 * 免得两边各写一份、哪天对不上。保存走插件自己的 updateConfig（夹紧 + 归一化）。
 *
 * 全量口径：与 DSH 侧 client.js 的设置区对齐（内部字段除外：
 * notify.lastShown / comment.lastScanAt / ui.ownerHintDismissed / observe.port 这类
 * 运行时状态不做成旋钮）。顶层键必须全部落在 observe.js /config 的 allowed 白名单里，
 * viewer/test/settings-schema.test.mjs 钉着这条（镜像 p5 的防漂移测试）。
 *
 * ⚠️ num 的 min/max **必须与插件 settings.js 的 LIMITS 逐项相等**（2026-11-10 修）：
 * 查看器写宽了，保存时服务端会静默夹到边界，用户以为自己填的值生效了；写窄了，
 * 合法值又填不进去。以前有 17 处对不上（0.9.6 合入后尤其多）。现在
 * `viewer/test/settings-schema.test.mjs` 直接从 settings.js 源码解析 LIMITS 来对账，
 * 上游改了夹紧范围，测试会当场红。LIMITS 里没有的键是插件不夹紧的（fork 自有项），
 * 保留查看器自己的 UI 范围即可。
 *
 * kind：
 *   num    数字（min/max/step）
 *   bool   开关
 *   window 两个 HH:MM
 *   list   逗号分隔的字符串数组
 *   text   单行文本
 *   select 下拉（options: [[值, 显示名], ...]）
 * danger=true 的项，改了会明显改变她的世界，前端会多问一句。
 */

/**
 * edge-tts 的中文音色候选（2026-11-18 从微软服务实测拉取）。
 * 下拉的真源放这里，plugin 侧只校验 voice 的 ID 形态、不存名单——
 * 所以上新音色只改这一处。值必须匹配 lib/voice.js 的 validVoice 形态。
 */
export const TTS_VOICES = [
  ['zh-CN-YunxiNeural', '云希 · 男（现在的声音）'],
  ['zh-CN-YunjianNeural', '云健 · 男'],
  ['zh-CN-YunyangNeural', '云扬 · 男'],
  ['zh-CN-YunxiaNeural', '云夏 · 男'],
  ['zh-CN-XiaoxiaoNeural', '晓晓 · 女'],
  ['zh-CN-XiaoyiNeural', '晓伊 · 女'],
  ['zh-CN-liaoning-XiaobeiNeural', '晓北 · 女（东北话）'],
  ['zh-CN-shaanxi-XiaoniNeural', '晓妮 · 女（陕西话）'],
]

export const SETTINGS = [
  { group: '成长节奏', key: 'growthDays', label: '成长天数', kind: 'num', min: 7, max: 180, step: 1, hint: '走完四个阶段用多少天' },
  { group: '成长节奏', key: 'wakesPerDay', label: '每天醒来几次', kind: 'num', min: 0, max: 12, step: 1, hint: '0 = 只在你找她的时候才在' },
  { group: '成长节奏', key: 'window', label: '她醒着的时间', kind: 'window', hint: '之外不叫她、不主动说话。1.1.6 起可以分成 1–4 段（中午一段、晚上一段）——多段在 DSH 自己的设置页配；在这里改会合并回一段' },

  { group: '每日配额', key: 'daily.events', label: '每天推几条成长事件', kind: 'num', min: 0, max: 12, step: 1 },
  { group: '每日配额', key: 'daily.questions', label: '其中她向你提问几条', kind: 'num', min: 0, max: 6, step: 1, hint: '防退化成问答机器' },
  { group: '每日配额', key: 'daily.quietMin', label: '对话热窗（分钟）', kind: 'num', min: 0, max: 60, step: 1, hint: '1.0.1（用户 m00829）：他刚说完话的这几分钟里不自己叫醒她——话没说完就插一轮，两边都堵。0 = 不拦' },

  { group: '外面', key: 'world.city', label: '你在的城市', kind: 'text', hint: 'her_world 查天气用的坐标——是**你这台机器**在的城市，她住在文件里，没有地理位置。中文城市名（比如「杭州」）；空 = 查不了天气，date 不受影响' },

  { group: '她主动说话', key: 'proactive.enabled', label: '开着', kind: 'bool', hint: '关掉她就只在被叫醒时才能开口' },
  { group: '她主动说话', key: 'proactive.maxPerDay', label: '一天最多开几次空手回合', kind: 'num', min: 0, max: 12, step: 1, hint: '只管「自己攒劲儿开一轮」的次数；her_say 发消息不受这个数管（2026-11-07 起没有闸）' },
  { group: '她主动说话', key: 'proactive.quietMinutes', label: '多久没人说话才够格', kind: 'num', min: 10, max: 1440, step: 5, hint: '分钟（1.0.8 起，老配置的小时数会自动换算过来）。10 分钟–24 小时；她真开口之后从这里重新计时' },
  { group: '她主动说话', key: 'proactive.rollsPerHour', label: '每小时最多查几次', kind: 'num', min: 1, max: 12, step: 1, hint: '只决定多叫她几次，说不说仍由她（0.9.6 起不掷骰：开口由攒劲儿决定，概率三键已退役）' },
  { group: '她主动说话', key: 'proactive.sendTools', label: '靠哪些工具算开口', kind: 'list', hint: '0.9.1（PR #44）。2026-11-07 统一后正文永远不会发到 QQ，只有 her_say 会发；这个名单决定调成功哪些工具才算「她开了口」。逗号分隔，留空 = 只认 her_say' },
  { group: '她主动说话', key: 'proactive.foldSilent', label: '没开口就把这轮折掉', kind: 'bool', hint: '0.9.1：静默回合在模型看到的历史里折成一行，人类对话记录不动' },
  { group: '她主动说话', key: 'proactive.idleCountsSeen', label: '「他来过」打断安静', kind: 'bool', hint: '1.0.8 起默认开：他发一个「嗯」也把安静钟按下去，不是 30 分钟后照常开口' },
  { group: '她主动说话', key: 'proactive.allowDoing', label: '动手回合', kind: 'bool', hint: '1.0.2（用户 m01237）：空手回合里多一个「自己动手做一件」的出口，做出来的东西用 her_make 留在家里。默认关；不新增定时器、不占开口额度' },
  { group: '她主动说话', key: 'proactive.interestGate', label: '兴趣门', kind: 'bool', hint: '1.0.4（用户 m04366）：同一件事反复出现、七天没因它起过，劲儿到 0.9 时可以为它单独起一轮；一天最多一次（consumePerDay）。默认关' },
  { group: '她主动说话', key: 'proactive.consumePerDay', label: '兴趣门一天最多起几次', kind: 'num', min: 0, max: 20, step: 1, hint: '1.1.2 起上限放宽到 20（上游 LIMITS 同步）' },
  { group: '她主动说话', key: 'proactive.consumePerWeek', label: '兴趣门一周最多起几次', kind: 'num', min: 0, max: 100, step: 1, hint: '1.1.x 新增：同一件事一周内的第二道闸' },
  { group: '她主动说话', key: 'proactive.itemCooldownDays', label: '同一件事的兴趣冷却', kind: 'num', min: 0, max: 60, step: 1, hint: '天；起过一轮之后，几天内不为同一件再起' },
  // （1.1.2 合并注：上游删掉了 bingeLimit/bingeRestDays 两个旋钮——防钻牛角尖的
  //  机制退役，consumePerDay/consumePerWeek 两道闸接替。查看器跟着删。）

  { group: '她自己的三件事', key: 'drive.enabled', label: '主动性（攒劲儿）', kind: 'bool', hint: '0.9.0 起：关掉她不会自己攒劲儿开一轮，日程唤醒与手动叫醒照样能用' },
  { group: '她自己的三件事', key: 'interest.enabled', label: '兴趣（摆到桌上的那几行）', kind: 'bool' },
  { group: '她自己的三件事', key: 'dream.enabled', label: '梦', kind: 'bool', hint: '关掉只是「以后不再记」，已经记的一条不删' },

  // 她的声音（2026-11-18，用户要自己调 TTS）：这是「平时的样子」，
  // 她每句仍可在 her_voice 调用里传 rate/pitch 临时覆盖（fork.55）。
  { group: '她的声音', key: 'tts.voice', label: '音色', kind: 'select', options: TTS_VOICES, hint: 'edge-tts 的中文音色，从微软服务实测的候选。云希是 11-04 她听十条挑的；换的是嗓子，不是换一个人' },
  { group: '她的声音', key: 'tts.rate', label: '平时语速', kind: 'num', min: -50, max: 50, step: 1, hint: '百分比，负数慢、正数快；0 = 原速。她每句还能自己临时调' },
  { group: '她的声音', key: 'tts.pitch', label: '平时音高', kind: 'num', min: -20, max: 20, step: 1, hint: 'Hz，负数低、正数高；0 = 原调。她每句还能自己临时调' },
  { group: '她的声音', key: 'tts.volume', label: '音量', kind: 'num', min: 0, max: 100, step: 1, hint: '百分比，100 = 原音量' },

  // 她的手（2026-11-20，用户「执行」）：操作备用手机的屏幕（lib/device.js）。
  // 安全闸是双名单：硬禁区写在 device.js 里（设置改不动），操作区是这里的 allowApps。
  { group: '她的手', key: 'device.enabled', label: '允许操作手机屏幕', kind: 'bool', danger: true, hint: '默认关。这是唯一能碰到物理设备的工具：走 adb 结构化动作（截图/点/滑/打字/开名单里的 app），不给裸 shell，root 不在她的路径里' },
  { group: '她的手', key: 'device.allowApps', label: '操作区名单', kind: 'list', hint: '包名，逗号分隔。只有前台或目标在名单里才动手；建议从 tv.danmaku.bili（B 站）起步。名单外她会 ask_owner 来问你' },
  { group: '她的手', key: 'device.denyApps', label: '追加禁区', kind: 'list', hint: '包名，逗号分隔。与硬禁区（设置/安装器/电话/短信/微信/QQ/支付宝）合并生效，硬禁区永远赢' },
  { group: '她的手', key: 'device.adbTarget', label: 'adb 目标', kind: 'text', hint: '手机端 127.0.0.1:5555；PC 端填 手机IP:5555（root 钉常驻后免配对，首次要在手机上授权一次）' },
  { group: '她的手', key: 'device.adbPath', label: 'adb 路径', kind: 'text', hint: '默认 adb。手机容器里装 android-tools；PC 端填 platform-tools 里 adb.exe 的完整路径' },

  // 1.0.6（用户 m00805）：给外部桥用的本机投递口，默认关。与主仓 fish/bridge/（QQ 桥，
  // 独立进程）是两回事——这个是宿主插件内那条 /dsh-fish/say 之外的备用口子。
  { group: '桥接投递口', key: 'bridge.port', label: '投递口端口', kind: 'num', min: 0, max: 65535, step: 1, hint: '0 = 不开（默认）。开了只绑 127.0.0.1，给外部 IM 桥投递消息用；接 QQ 用主仓的桥，不走这里' },
  // 上游 1.1.9：桥认下来的会话名单（speakerId），名单里的私聊才算「他」。
  { group: '桥接投递口', key: 'bridge.ownerIds', label: '认作他的会话名单', kind: 'list', hint: '逗号分隔的 speakerId。填了之后私聊只认名单里那几个，没带的按外客算；留空 = 老路（私聊都算他）' },

  { group: '日记', key: 'diary.enabled', label: '她每天写日记', kind: 'bool' },
  { group: '日记', key: 'diary.visible', label: '日记给你看', kind: 'bool', hint: '默认关——这是她的本子' },
  { group: '日记', key: 'diary.keepDays', label: '保留多少天', kind: 'num', min: 0, max: 3650, step: 1, hint: '0 = 永久' },

  // 认识人（上游 1.0.9–1.1.0）：两颗开关默认都关，只有接了群聊桥的才有数据。
  // 量闸（每天几条/每条几字/同人一天一条）上游客户端不画、是代码层配额，进 INTERNAL。
  { group: '认识人', key: 'people.others.enabled', label: '记下她在群里说的话', kind: 'bool', hint: '1.0.9（认识人 S2-a）：她在群聊或别人私聊里说出口的话留一句在本机（默认每天最多 8 条、每条 300 字、同一个人一天一条）。这只算「我跟这个人说过话」的凭据，不变成她的判断。关掉就不再记新的，已经记下的不删；没接群聊桥时开着也没有东西可记。这个开关同时管「认识的人」档案——关掉，她的世界里就只有你一个' },
  { group: '认识人', key: 'people.others.rememberOthers', label: '记下群里别人说的话', kind: 'bool', danger: true, hint: '1.0.9（认识人 S2-b）：群里别人说的那一句留在本机记忆里（默认每天最多 5 条、每条 160 字、同一个人一天一条；不知道是谁说的不记）。注意这件事撤不回来——记录只能往后写、删不掉，开之前想清楚。关掉就不再记新的，已经记下的不删' },
  // 上游 1.1.9（2026-12-04，用户 m01166）：群聊隐私三态。null=没配过（按自动，配了桥就算开），
  // true/false=他表过态。查看器用下拉表达三态：存 "auto" 会被服务端压回 null（没配过）。
  { group: '认识人', key: 'privacy.sharedSession', label: '群聊里藏起私聊内容', kind: 'select', options: [['auto', '自动（没表过态，配了桥就开）'], ['on', '开（一直藏）'], ['off', '关（按他说的，不藏）']], danger: true, hint: '保守档下群聊轮不摆私聊 heard 的原文；默认「自动」= 配了桥就算开。选关是你的明确表态，系统不再替你开' },
  { group: '认识人', key: 'privacy.hideOnlyInGroup', label: '只在群聊轮藏', kind: 'bool', hint: '默认关（保守档：不分场次一律藏）。开着则只在群聊轮收紧、私聊轮照常写原话。上面那项选「关」时这一项没有作用' },

  { group: '回忆与遗忘', key: 'recall.oldDays', label: '多久以前的事开始忘', kind: 'num', min: 0, max: 365, step: 1, hint: '天；0 = 不设门槛' },
  { group: '回忆与遗忘', key: 'recall.minCue', label: '要多具体的线索才想得起来', kind: 'num', min: 0, max: 1, step: 0.05, hint: '0 = 什么都翻得到，调大忘得更狠' },
  { group: '回忆与遗忘', key: 'recall.jitter', label: '门槛的「今天状态」浮动', kind: 'num', min: 0, max: 1, step: 0.05, hint: '0 = 完全确定；0.2 = 上下浮 20%' },
  // 上游 1.1.9（1.1.8 起）：「没查却说查过了」也记账，只记不改她的话。
  { group: '回忆与遗忘', key: 'claim.unchecked', label: '记下「没查却说查过」', kind: 'bool', hint: '只记账（meta claim），不改她说过的话。关掉就整个不记' },

  { group: '冷落', key: 'absenceAfterDays', label: '你多久不出现算冷落', kind: 'num', min: 1, max: 30, step: 1, hint: '天' },

  { group: '刷站', key: 'browse.enabled', label: '她能上网', kind: 'bool' },
  { group: '刷站', key: 'browse.perDay', label: '每天刷几次', kind: 'num', min: 0, max: 10, step: 1 },
  { group: '刷站', key: 'browse.topN', label: '一次看几条', kind: 'num', min: 1, max: 20, step: 1 },
  { group: '刷站', key: 'browse.rankingTids', label: '一次轮换几个分区', kind: 'num', min: 1, max: 10, step: 1, hint: '首批别只吃固定片单' },
  { group: '刷站', key: 'browse.deepRead', label: '每条深读几条热评', kind: 'num', min: 0, max: 20, step: 1 },
  { group: '刷站', key: 'browse.danmaku', label: '每条抽几条弹幕', kind: 'num', min: 0, max: 30, step: 1, hint: '0 = 不抽' },
  { group: '刷站', key: 'browse.keywords', label: '额外的搜索词', kind: 'list', hint: '逗号分隔；空 = 只看首页/排行' },
  { group: '刷站', key: 'browse.window', label: '什么时候能上网', kind: 'window', hint: '醒着不一定要上网，上网只在醒着时发生' },
  { group: '刷站', key: 'browse.voices', label: '让她读评论区', kind: 'bool', hint: '关掉也能上网，只是她再也读不到别人的说法' },
  // 上游 1.1.9（issue #208）：自动整理往回看几天，默认 7，服务端会夹到 1–60。
  { group: '刷站', key: 'browse.pendingDays', label: '自动整理往回看几天', kind: 'num', min: 1, max: 60, step: 1, hint: '手动整理按最近优先；这个数只管自动整理。默认 7 天' },

  { group: '避雷', key: 'avoid.keywords', label: '不想看的关键词', kind: 'list', hint: '逗号分隔' },
  { group: '避雷', key: 'avoid.upMids', label: '屏蔽的 UP 主', kind: 'list', hint: 'mid，逗号分隔' },
  { group: '避雷', key: 'avoid.minDuration', label: '太短的不看（秒）', kind: 'num', min: 0, max: 3600, step: 10 },

  { group: 'B 站总闸', key: 'bili.enabled', label: '她能自己上 B 站', kind: 'bool', danger: true, hint: '彻底断网那一项：关掉后 bili_look / bili_watch、评论与定时查回复全停（0.9.x 起）。上面「刷站」只管按时间自动替她翻首页，不受这一项影响' },

  { group: 'B 站总闸', key: 'bili.sub', label: '允许她读字幕', kind: 'bool', hint: '上游 1.0：关掉只是 bili_sub 用不了；看标题、看画面、已经查过的记录都不动。想读完整要她自己一页页翻' },

  // 1.0.7（issue #155）：字幕一次读多少由设置定，语义真身在 lib/sub.js 的 readMode()
  { group: 'B 站总闸', key: 'bili.read', label: '她一次读多少字幕', kind: 'select', options: [['page', '一页一页读（每次 2800 字上下，读完可续）'], ['whole', '整条一次给全']], hint: 'page 适合长视频：读完一页她自己决定要不要往下翻。whole 会把整条字幕一次塞给她——短条方便，长条很占她的上下文。默认 page' },

  // 1.0.7（cue 三路给分）：他这句话碰到她的旧判断时，摆不摆那一行
  { group: '旧话回引', key: 'cue.enabled', label: '说到旧话时，摆一块给她看', kind: 'bool', hint: '你说到某件事、她自己以前对这件事说过一句判断时，那一轮把旧话摆到她眼前。关掉之后不再摆；她已经记下的判断不动' },

  { group: '请求节奏', key: 'bili.minIntervalMs', label: '两次 B 站请求至少间隔', kind: 'num', min: 200, max: 120000, step: 100, hint: '毫秒；机房 IP 要放慢（服务端最少 200）' },
  { group: '请求节奏', key: 'bili.jitterMs', label: '在间隔上再随机多等', kind: 'num', min: 0, max: 60000, step: 100, hint: '毫秒' },

  { group: '看画面', key: 'video.enabled', label: '她能看视频画面', kind: 'bool' },
  { group: '看画面', key: 'video.perDay', label: '高峰时段每天几条', kind: 'num', min: 0, max: 6, step: 1, hint: '工作日 9-12 / 14-18 点（原价）' },
  { group: '看画面', key: 'video.offPeakPerDay', label: '空闲时段每天几条', kind: 'num', min: 0, max: 12, step: 1, hint: '其余时间（半价），额度给得多些' },
  { group: '看画面', key: 'video.vsPath', label: 'vs 外挂目录', kind: 'text', hint: '空 = 自动找，通常不用填' },
  { group: '看画面', key: 'video.hotword', label: '听写热词', kind: 'text', hint: '空格分开，提高专有名词识别率；空 = 不用' },

  { group: '评论区', key: 'comment.enabled', label: '她能在 B 站说话', kind: 'bool', danger: true, hint: '唯一会改动她账号上东西的功能：发评论留痕、别人能看见。默认关' },
  { group: '评论区', key: 'comment.perDay', label: '每天最多发几条', kind: 'num', min: 0, max: 10, step: 1, hint: '1.0.1 放宽到 10：评论是打 B 站接口的对外动作，同一天发太多容易被限流，建议仍 1–3 条' },
  { group: '评论区', key: 'comment.replyPerDay', label: '每天最多回几条楼中楼', kind: 'num', min: 0, max: 10, step: 1 },
  { group: '评论区', key: 'comment.replyToReplies', label: '有人回她时允许回一句', kind: 'bool' },
  { group: '评论区', key: 'comment.scanEveryMin', label: '多久看一眼有没有人回她', kind: 'num', min: 5, max: 720, step: 5, hint: '分钟' },
  { group: '评论区', key: 'comment.window', label: '只在什么时段说话', kind: 'window', hint: '与她的作息分开，可单独调' },
  { group: '评论区', key: 'comment.atOwner', label: '评论开头 @ 你', kind: 'bool', hint: '需要先在 DSH 侧存过你的昵称' },

  { group: '对话', key: 'chat.rotateAfter', label: '聊满几轮换新会话', kind: 'num', min: 0, max: 500, step: 10, hint: '0 = 永不换。换会话=侧栏上下文换一条，账本记忆不断；下面还有按会话大小的触发器，谁先到谁生效' },
  { group: '对话', key: 'chat.carry', label: '换新会话时带几轮原话', kind: 'num', min: 0, max: 20, step: 1, hint: '0 = 不带。换窗口时把最后这几轮原话原样搬过去（「上次我们说到这」），一句不改、不总结；带得越多，换窗口后的头几轮越占地方' },
  { group: '对话', key: 'chat.rotateWhenKB', label: '会话内容多大换新', kind: 'num', min: 0, max: 5000, step: 100, hint: 'KB，0 = 不看大小。轮数和上下文大小不挂钩（一轮调很多次工具也会顶爆），量的是会话日志里会进上下文的内容（估），与轮数谁先到谁生效。默认 1MB（2026-11-10 计量修准后调上来；800 是旧口径虚高时的保守值）' },
  { group: '对话', key: 'chat.replyChars', label: '单轮最多写多少字', kind: 'num', min: 0, max: 2000, step: 100, hint: '0 = 不限（默认），提示词里不出现任何长度要求' },

  { group: '有人 @ 她', key: 'at.enabled', label: '去消息中心取 @', kind: 'bool', hint: '上游 1.0：有人 @ 她时递过来；关掉就完全不取' },
  { group: '有人 @ 她', key: 'at.scanEveryMin', label: '多久看一眼', kind: 'num', min: 1, max: 60, step: 1, hint: '分钟' },
  { group: '有人 @ 她', key: 'at.perDayMax', label: '每天最多递几条', kind: 'num', min: 0, max: 100, step: 1, hint: '多的留到明天，不丢' },
  { group: '有人 @ 她', key: 'at.others', label: '别人的 @ 也递', kind: 'bool', hint: '只递，不替她回' },
  { group: '有人 @ 她', key: 'at.ownerWake', label: '主人 @ 时当场叫醒', kind: 'bool', hint: '不占每天醒来次数' },
  { group: '对话', key: 'chat.anchor', label: '纠正鱼八股（实验性）', kind: 'bool', hint: '上游 1.0 默认关：打开后身份文档多一段「把话说到具体处」，强行约束她怎么说，与「不硬性规定她怎么说」相冲突' },

  { group: '房间', key: 'rooms.groupRotateDays', label: '群房用几天换新', kind: 'num', min: 0, max: 365, step: 1, hint: '0 = 不换；书房按 chat.rotateAfter 的轮数换' },

  { group: '记忆与上下文', key: 'memory.docBudget', label: '身份文档字数预算', kind: 'num', min: 1800, max: 8000, step: 100, hint: '超了按优先级丢可选段，「你是谁」永不丢；1.0.1 上游范围改 1800–8000（1800 以下装不下现在的段）' },
  { group: '记忆与上下文', key: 'memory.echo', label: '身份段末尾摆一句她自己说过的话', kind: 'bool', hint: '0.9.7 T1：开着她能在身份文档末尾看到自己的一句旧话；关掉就不摆' },
  { group: '记忆与上下文', key: 'memory.sleepEveryDays', label: '每几天让她想一想', kind: 'num', min: 0, max: 60, step: 1, hint: '0 = 不主动想' },
  { group: '记忆与上下文', key: 'memory.selfWake', label: '空醒时自己找事做', kind: 'bool', hint: '0.9.0：醒来没派活、桌上也没东西时' },
  { group: '记忆与上下文', key: 'memory.sleepKeep', label: '总共留多少条自述', kind: 'num', min: 0, max: 100, step: 1, hint: '超出后最早的折进「更早以前」；0 = 一条不留' },
  { group: '记忆与上下文', key: 'memory.beliefsShown', label: '一轮摆几条判断', kind: 'num', min: 1, max: 8, step: 1, hint: '其余折成一行' },
  { group: '记忆与上下文', key: 'memory.hearEvery', label: '每几轮旁听你一句话', kind: 'num', min: 0, max: 50, step: 1, hint: '0 = 不记；记的是你曾经说过什么' },
  // 上游 1.1.9（2026-12-05，用户 m02670）：连续记忆默认关；只决定她认不认识 her_soul，
  // 不改身份段其他内容。关着时工具不挂在她的工具面上（fork.13：不说有一扇锁着的门）。
  { group: '记忆与上下文', key: 'soul.enabled', label: '连续记忆（her_soul）', kind: 'bool', hint: '默认关。开着她才看得到那张「这一阵接得上什么」的卡；关着连工具名都不给她' },

  { group: '规则与申请', key: 'rules.offers', label: '允许她提「想改一条规矩」', kind: 'bool', hint: '关掉只是最近别来要东西，已有授权不撤销' },
  { group: '规则与申请', key: 'rules.holdDays', label: '几天不处理算搁置', kind: 'num', min: 1, max: 30, step: 1, hint: '搁置不算驳回、不加重冷却' },
  { group: '规则与申请', key: 'rules.cooldownDays', label: '被驳回后隔几天才能再提', kind: 'num', min: 1, max: 30, step: 1, hint: '天' },

  { group: '询问', key: 'ask.qqOnly', label: '只在 QQ 里问她的事', kind: 'bool', hint: '开了以后 ask_owner 不再在 DSH 会话里弹询问卡（那边没人点会把她卡住 5 分钟），改走 QQ 推送；她这一轮先回来，答案下一轮才知道' },

  { group: '出门', key: 'outing.ack', label: '出门说明卡已看过一遍', kind: 'bool', hint: '一次性确认；看过的不用再看' },
  { group: '出门', key: 'outing.enabled', label: '她能出门进真工作区', kind: 'bool', danger: true, hint: '那儿有 bash/read/write，读到的东西直接进她那条会话的上下文。默认关' },

  { group: '桌面提醒', key: 'notify.enabled', label: '她开口时弹桌面通知', kind: 'bool', hint: '默认关；打开后一天最多一次，且只在她真的开口之后弹' },

  { group: '工具面', key: 'tools.preset', label: '会话 preset', kind: 'text', hint: '宿主按 preset 收窄工具；宿主那侧没打通前留空（写了也不生效，别写一个假装生效的名字）' },
  { group: '工具面', key: 'tools.allow', label: '额外放行的工具', kind: 'list', hint: '宿主工具名白名单（如 schedule_create、bring_back），逗号分隔；空 = 只给她自己的那些' },
  { group: '工具面', key: 'tools.restrict', label: '工具面收窄', kind: 'bool', danger: true, hint: '关掉她会看到宿主的全部工具，会开始做很多她本来不做的事' },
  // 上游 1.1.9（观测站 beta）：默认关；开着才注册第二套只读界面（/dsh-fish-webui）。
  { group: '工具面', key: 'webui.enabled', label: '观测站（beta，第二套界面）', kind: 'bool', danger: true, hint: '默认关。开着才挂那条只读界面的路由；关着一条都不注册。和查看器是两回事' },

  // 自动备份（1.0.1 上游，用户 m00002）：到点自己存一份。目标列表/口令在数据页管，
  // 这里只放节奏开关。lastAt / extras 是运行时状态，不做成旋钮（见测试里的 INTERNAL）。
  { group: '自动备份', key: 'backup.enabled', label: '到点自动备份', kind: 'bool', hint: '1.0.1：每天到点存一份，不用人记得。本地 backups/ 目录' },
  { group: '自动备份', key: 'backup.everyDays', label: '隔几天存一份', kind: 'num', min: 1, max: 30, step: 1 },
  { group: '自动备份', key: 'backup.keep', label: '留几份', kind: 'num', min: 1, max: 60, step: 1, hint: '多的从旧往新删。2 份够回退一次，又不占地方' },
  { group: '自动备份', key: 'backup.coreOnly', label: '只存核心数据', kind: 'bool', hint: '1.0.2（PR #142）：只带人格与记忆的数据面，媒体等二进制整目录拷即可；extras 里的可选目录照带' },
  { group: '自动备份', key: 'backup.skipAttachments', label: '不带桥接附件', kind: 'bool', hint: '1.0.2（用户 m01641）：图片/电子书能把包撑到几十兆；关掉才带' },
  { group: '自动备份', key: 'backup.withSecrets', label: '带凭据', kind: 'bool', danger: true, hint: '1.0.2（用户 m00712）：自动备份与云端默认擦掉 B 站 cookie 和云端目标的密码类字段（fork 的 local.key 与云端口令永远不进包）。打开 = 无人值守的备份文件里明文带着账号，还会被网盘同步走' },

  // 云端备份（1.0.2 上游，用户 m01090）：本地照存，再往远处推一份。目标列表在数据页管。
  { group: '云端备份', key: 'cloud.enabled', label: '往云端送一份', kind: 'bool', hint: '默认关：不知道你有没有云端、要不要传，不替你决定' },
  { group: '云端备份', key: 'cloud.everyDays', label: '隔几天推一次', kind: 'num', min: 1, max: 30, step: 1, hint: '跟着历史档的节奏' },
  { group: '云端备份', key: 'cloud.keep', label: '云端留几份', kind: 'num', min: 1, max: 60, step: 1, hint: '云端空间比本地贵，默认比本地少' },
  { group: '云端备份', key: 'cloud.encrypt', label: '云端加密', kind: 'bool', danger: true, hint: '默认开。关掉 = 明文上云，界面上要说清后果再动手；口令只存在这台机器上、不进任何备份' },
]

/** 按 "a.b" 取/设嵌套值 */
export function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj)
}
export function setPath(obj, path, val) {
  const keys = path.split('.')
  const last = keys.pop()
  const t = keys.reduce((o, k) => (o[k] ?? (o[k] = {})), obj)
  t[last] = val
}

/** 数字字段右边的单位（有就显示，没有就不显示） */
export const UNIT = {
  'growthDays': '天', 'wakesPerDay': '次', 'daily.events': '条', 'daily.questions': '条',
  'diary.keepDays': '天', 'recall.oldDays': '天', 'absenceAfterDays': '天',
  'proactive.maxPerDay': '次', 'proactive.quietMinutes': '分钟',
  'proactive.rollsPerHour': '次', 'proactive.consumePerDay': '次', 'proactive.consumePerWeek': '次', 'proactive.itemCooldownDays': '天',
  'proactive.bingeLimit': '轮', 'proactive.bingeRestDays': '天',
  'daily.quietMin': '分钟',
  'backup.everyDays': '天', 'backup.keep': '份',
  'cloud.everyDays': '天', 'cloud.keep': '份',
  'browse.perDay': '次', 'browse.topN': '条',
  'browse.rankingTids': '个', 'browse.deepRead': '条', 'browse.danmaku': '条',
  'avoid.minDuration': '秒', 'bili.minIntervalMs': 'ms', 'bili.jitterMs': 'ms',
  'video.perDay': '条', 'video.offPeakPerDay': '条',
  'comment.perDay': '条', 'comment.replyPerDay': '条', 'comment.scanEveryMin': '分',
  'chat.rotateAfter': '轮', 'chat.carry': '轮', 'chat.rotateWhenKB': 'KB', 'chat.replyChars': '字',
  'rooms.groupRotateDays': '天',
  'memory.docBudget': '字', 'memory.sleepEveryDays': '天', 'memory.sleepKeep': '条',
  'memory.beliefsShown': '条', 'memory.hearEvery': '轮',
  'rules.holdDays': '天', 'rules.cooldownDays': '天',
  'tts.rate': '%', 'tts.pitch': 'Hz', 'tts.volume': '%',
}

/**
 * 设置页的大类分组（2026-11-18，用户拍板：左侧大类折叠 + 建议的 5 类）。
 *
 * 为什么放在这里（而不是写死在前端）：这是唯一的真源——/api/config 把它和 schema
 * 一起下发给查看器，前端只接收、不重抄。viewer/test/settings-schema.test.mjs
 * 直接从 SETTINGS 反查，钉死「每个 group 恰好落进一个大类、不重不漏」；
 * 以后上游加新 group，测试会当场红，逼人在这里归位，不会悄悄漏进左侧栏。
 *
 * 顺序即左侧栏与右侧内容的显示顺序。名字是 SETTINGS 里 group 的原样字符串
 * （含空格，如「B 站总闸」「有人 @ 她」），改名要两边一起改，测试会兜住。
 */
export const CATEGORY_GROUPS = [
  ['她与成长', ['成长节奏', '每日配额', '她自己的三件事', '她的声音', '冷落', '旧话回引', '规则与申请']],
  ['B 站与上网', ['刷站', '避雷', 'B 站总闸', '请求节奏', '看画面', '评论区', '有人 @ 她']],
  ['记忆与自述', ['回忆与遗忘', '记忆与上下文', '认识人', '日记']],
  ['对话与日常', ['她主动说话', '对话', '房间', '外面', '询问', '出门', '桌面提醒']],
  ['工具与数据', ['工具面', '自动备份', '云端备份', '她的手', '桥接投递口']],
]

/** 从插件读默认值；读不到就用空对象（页面会显示「读不到默认值」）。 */
export async function readDefaults(fishDir) {
  try {
    const m = await import('file:///' + join(fishDir, 'lib', 'settings.js').replace(/\\/g, '/'))
    return m?.DEFAULTS ?? {}
  } catch {
    return {}
  }
}
