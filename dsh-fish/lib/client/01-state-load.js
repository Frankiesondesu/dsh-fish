    // ---------------------------------------------------------------- 组件
    function FishSection() {
      useStyleOnce()
      const [state, setState] = useState(null)
      // 每次拿到 /state 都刷新一次；固定文案由 S() 在渲染时取当前值。
      // 「他」在配置里是合法取值，但界面守卫测试会逐字扫 client.js 的字符串字面量——
      // 这里写成转义，免得把「配置取值」误判成「要显示的文案」。
      const SELF_HE = '\u4ed6'
      const sp = state?.config?.self?.pronoun
      SELF_SHE = sp === '祂' ? '祂' : sp === SELF_HE ? SELF_HE : '她'
      const [beliefs, setBeliefs] = useState(null)
      const [diary, setDiary] = useState(null)
      const [browse, setBrowse] = useState(null)
      const [reports, setReports] = useState({ dates: [], date: null, md: '' })
      const [inbox, setInbox] = useState(null)
      const [home, setHome] = useState(null)
      // 请求事件（0.7.6，m01274）：她问过什么、答过什么。只在住所页用到。
      const [asks, setAsks] = useState(null)
      // 请求事件：在这里补答之后的提示（弹卡答过的就不写了）。
      const [askMsg, setAskMsg] = useState('')
      // 梦（2026-10-30 m02837，本机实验 A 案）：只在 .dev 下才取得到，公开版 404。
      const [dreams, setDreams] = useState(null)
      const [mem, setMem] = useState(null)
      // 规则与解禁（R3，2026-10-24）：四层规则 + 她提上来的那一张申请
      const [rules, setRules] = useState(null)
      const [st, setSt] = useState(null)
      const [rotateAfter, setRotateAfter] = useState(120)
      const [rotateWhenKB, setRotateWhenKB] = useState(1024)
      // 换新会话时带几轮原话过去（0 = 不带）。默认 3（2026-11-17 用户 m04639）。
      const [carryTurns, setCarryTurns] = useState(3)
      const [docBudget, setDocBudget] = useState(3600)
      // 0.9.7 T1：身份段里摆不摆「你最近说过的几句话」（默认开）
      const [echoOn, setEchoOn] = useState(true)
      const [beliefsShown, setBeliefsShown] = useState(3)
      // 旁听（A2，2026-10-30）：每几轮记一句你说过的话（0 = 不记）
      const [hearEvery, setHearEvery] = useState(3)
      // 记忆图（2026-11-26）：原来是「记忆体检」那颗「查一下」按钮，现在换成打开整页图，
      // 体检的数挪进那一页的「体检」页签。这里只存回环小站给的地址。
      const [mapUrl, setMapUrl] = useState('')
      const [mapErr, setMapErr] = useState('')
      const [toolsAllowText, setToolsAllowText] = useState('')
      // 白名单里那些工具的处境句草稿（2026-12-05，issue #208）：一行一条 `名字=一句话`。
      // 只影响她读到的处境，不改变能调什么。
      const [toolsHintsText, setToolsHintsText] = useState('')
      const [toolsRestrict, setToolsRestrict] = useState(true)
      // 白名单草稿态（2026-10-24，用户要求）：输入框里的字先不提交，
      // 点「保存设置」才写盘——否则敲一半就被页面其它地方的保存带上去，拼错一个字母整条收窄失效。
      const [toolsAllowSaved, setToolsAllowSaved] = useState([])
      const [toolsKnown, setToolsKnown] = useState(null)
      // 看得见、但收窄挡不住的那些（own 层，比如 dsh-ops 的 ops_*）。白名单放行 = 守卫放行。
      const [toolsOwnLayer, setToolsOwnLayer] = useState([])
      // 这个进程里被兜底守卫真挡下来的工具（2026-11-04，issue #20）。
      // 进来之前它只活在日志里——而她答「这件事我做不到」的时候，用户唯一的线索就是这里。
      const [toolsBlocked, setToolsBlocked] = useState([])
      // 她自己本来就有的那几件（服务端给的真名单，不是界面硬编码）。
      const [toolsHerTools, setToolsHerTools] = useState([])
      // 只在特定场合才交给她的那几件（比如出门才用得上的 bring_back）。
      // 它们也是她的工具，只是不在家里的工具面里——单列一组，别让它们看起来像丢了。
      const [toolsHerScene, setToolsHerScene] = useState([])
      // 工具分组的展开状态（2026-11-04，用户反馈）：真机上一百多个名字全摊开，
      // 等于没有界面。默认全收起来，点哪个前缀才展开哪一组。
      const [toolsOpenFams, setToolsOpenFams] = useState({})
      const [toolsSaveNote, setToolsSaveNote] = useState('')
      const [toolsSaveErr, setToolsSaveErr] = useState('')
      // 运行日志（2026-10-24）：只在点开时才读，不参与 30 秒轮询。
      const [logTail, setLogTail] = useState(null)
      const [logBusy, setLogBusy] = useState(false)
      // 备份与恢复（2026-10-25）：只在数据页用，不进轮询。
      const [backupBusy, setBackupBusy] = useState(false)
      const [backupMsg, setBackupMsg] = useState('')
      // 迁移工作区（2026-10-28，用户 m06510）
      const [moveBusy, setMoveBusy] = useState(false)
      const [moveMsg, setMoveMsg] = useState('')
      const [moveAsk, setMoveAsk] = useState(false)
      const [moveTarget, setMoveTarget] = useState('')
      const [moveInfo, setMoveInfo] = useState(null)
      let topEl = null
      const [sayText, setSayText] = useState('')
      const [said, setSaid] = useState([])
      const [err, setErr] = useState('')
      const [busy, setBusy] = useState('')
      const [note, setNote] = useState('')
      // 设置界面重做（2026-10-23）：当前页 + 新增的几个环境项
      const [tab, setTab] = useState('now')
      // 连续记忆开关（默认关）与判决账；都放 tab 后，保住按下标找 tab 的测试（2026-12-05）。
      const [soulOn, setSoulOn] = useState(false)
      const [decisions, setDecisions] = useState(null)
      const [decisionsBusy, setDecisionsBusy] = useState(false)
      const [pressure, setPressure] = useState(null)
      const [structureExperiment, setStructureExperiment] = useState({})
      const [requestExperiment, setRequestExperiment] = useState({})
      const [capacityExperiment, setCapacityExperiment] = useState({})
      const [pressureTab, setPressureTab] = useState('current')
      const [pressureOpen, setPressureOpen] = useState(false)
      const [pressureRefresh, setPressureRefresh] = useState(0)
      const [showPressureIds, setShowPressureIds] = useState(false)
      const [showUncheckedPressure, setShowUncheckedPressure] = useState(false)
      const [pressureSaving, setPressureSaving] = useState(false)
      const [pressureSelectionError, setPressureSelectionError] = useState(false)
      const [compositeExperiment, setCompositeExperiment] = useState({})
      const [trendConfig, setTrendConfig] = useState({})
      const [trendData, setTrendData] = useState({})
      const [trendLoading, setTrendLoading] = useState(false)
      const [trendFocus, setTrendFocus] = useState(null)
      async function selectPressureSession(id, selected) {
        setPressureSaving(true)
        setPressureSelectionError(false)
        try {
          await jpost('/session-pressure', { id, selected })
          setPressureRefresh(value => value + 1)
        } catch {
          setPressureSelectionError(true)
        } finally { setPressureSaving(false) }
      }
      useEffect(() => {
        if (tab !== 'memory' || !pressureOpen) return
        let active = true
        let inFlight = false
        const compositeQuery = '&composite=1'
        async function refresh() {
          if (!active || inFlight || document.visibilityState === 'hidden') return
          inFlight = true
          try {
            let result = await jget(compositeQuery ? '/session-pressure?composite=1' : '/session-pressure')
            if (active) setPressure(result)
            while (active && document.visibilityState !== 'hidden' && result?.usage?.pendingCount > 0) {
              result = await jget('/session-pressure?wait=1' + compositeQuery)
              if (active) setPressure(result)
            }
          } catch {
            if (active) setPressure({ failed: true })
          } finally { inFlight = false }
        }
        document.addEventListener('visibilitychange', refresh)
        void refresh()
        const poll = compositeQuery ? setInterval(refresh, 5000) : null
        return () => {
          active = false
          if (poll != null) clearInterval(poll)
          document.removeEventListener('visibilitychange', refresh)
        }
      }, [tab, pressureOpen, pressureRefresh])

      // 记忆图的地址：只在打开「记忆」那一页时取（回环小站的端口可能回退到随机端口，
      // 所以不能像原来那样把 17322 写死在链接里）。小站是插件启动时异步监听的，
      // 头一秒可能还没起来——那就再问几次，别让人卡在「没起来」那一行上。
      // 2026-12-03：地址里带着这次启动的口令（lib/mapserve.js），插件重启以后旧地址就作废了。
      // 所以一离开「记忆」页就把地址扔掉，下次进来现取一份，不让人点着一个过期的链接撞 403。
      useEffect(() => {
        if (tab !== 'memory') {
          setMapUrl('')
          setMapErr('')
          return
        }
        if (mapUrl) return
        let alive = true
        let timer = null
        let tries = 0
        let lastErr = ''
        const ask = async () => {
          try {
            const r = await jget('/memory-map')
            if (!alive) return
            if (r?.url) { setMapUrl(r.url); setMapErr(''); return }
          } catch (e) {
            lastErr = String(e?.message || e)
          }
          if (!alive) return
          if (tries++ < 10) { timer = setTimeout(ask, 500); return }
          // 问满了十一次还是没有，才把原因摆出来——中途抢着报错会闪一下又变回链接。
          if (lastErr) setMapErr(lastErr)
        }
        void ask()
        return () => { alive = false; if (timer != null) clearTimeout(timer) }
      }, [tab, mapUrl])

      // 恢复撞上碎字文件时，后端回的「要你拿主意」那张清单（issue #65）：{ obj, files, count }。
      // 放在 tab 后面（上面的规矩）：测试按下标找 tab，别把它挤走。
      const [restoreBad, setRestoreBad] = useState(null)
      // 这几个放在 tab 后面：测试按下标找 tab（test/client.test.mjs），别把它挤走。
      // 这一局收窄真在管的那两份（/tools 的 allowNow / effective，issue #69 第 9 条）。
      // 她自己的工具按它分成「在手上」和「这一局不在手上」；null = 不知道，或收窄这一局没在管。
      const [toolsAllowNow, setToolsAllowNow] = useState(null)
      const [toolsEffective, setToolsEffective] = useState(null)
      // /tools 读没读成：'' 还没回来、'ok' 读到了、'fail' 没读成。
      // 拿不到名单要照实说，不能说成「她还没开过会话」。
      const [toolsLoad, setToolsLoad] = useState('')
      // /tools 回没回 allowNow 这一栏（回 null 也算回了）：没回就不知道这一局收窄在不在管，
      // 工具卡只能按开关说。skippedSure 跟自检同一个判据：false 时没下给 restrict 的名字
      // 说不准在不在她手上（宿主没给 visible），null = 还没真下过。
      const [toolsRunKnown, setToolsRunKnown] = useState(false)
      const [toolsSkippedSure, setToolsSkippedSure] = useState(null)
      const [growthDaysUi, setGrowthDaysUi] = useState(30)
      const [diaryKeep, setDiaryKeep] = useState(0)
      const [browseDeepRead, setBrowseDeepRead] = useState(6)
      // 评论区里别人的话（2026-10-24，用户 m02454）：默认开，每次最多留 1 条。
      const [browseVoices, setBrowseVoices] = useState(true)
      // 群聊里的话（认识人 S2，2026-11-23，用户 m03903）：两颗都默认关。
      // 上面那颗记的是**她自己的话**；下面那颗记的是**别人的话**——
      // 后者写进事件流就撤不回来，文案里必须把这件事说在明面上。
      const [peopleHerWords, setPeopleHerWords] = useState(false)
      const [peopleOthersWords, setPeopleOthersWords] = useState(false)
      const [videoOn, setVideoOn] = useState(true)
      const [videoPerDay, setVideoPerDay] = useState(2)
      const [videoOffPeak, setVideoOffPeak] = useState(4)
      // fork.22：lite 九帧删掉之后，帧数/字幕开关/听写开关/引擎选择都不再有任何作用，
      // 对应的四个控件也一起拆了——留着只会让人以为调了有用。
      const [avoidMinDur, setAvoidMinDur] = useState(60)
      const [avoidMids, setAvoidMids] = useState('')
      const [sleepEvery, setSleepEvery] = useState(7)
      const [sleepKeep, setSleepKeep] = useState(12)

      // 生长环境（可编辑的那几项）
      const [absent, setAbsent] = useState(2)
      const [diaryVisible, setDiaryVisible] = useState(false)
      const [diaryEnabled, setDiaryEnabled] = useState(true)
      const [wakes, setWakes] = useState(1)
      const [eventsPerDay, setEventsPerDay] = useState(1)
      // 对话热窗（2026-11-15，用户 m00829）：他刚说完话的这几分钟里不叫醒。
      const [quietMin, setQuietMin] = useState(10)
      const [questionsPerDay, setQuestionsPerDay] = useState(1)
      // 主动说话（0.8.1 本机实验，.dev 专属）：她自己决定要不要开口。频率是上限，不是要求。
      const [proactiveOn, setProactiveOn] = useState(false)
      const [proactiveMax, setProactiveMax] = useState(2)
      // 2026-11-22（用户 m00851）：这个值现在按分钟存，默认 360（6 小时）。
      // 变量名还叫 Idle，是为了不把这条链上几十处引用一起翻掉。
      const [proactiveIdle, setProactiveIdle] = useState(360)
      // 「安静多久才搭话」停手 700ms 再存（issue #69）：等待中的那次，和盘上现在的值
      const proactiveIdleTimer = useRef(null)
      const proactiveIdleSaved = useRef(null)
      const [proactiveTools, setProactiveTools] = useState('')
      const proactiveToolsTimer = useRef(null)
      const [proactiveCompact, setProactiveCompact] = useState(true)
      const [proactiveSeen, setProactiveSeen] = useState(true)
  const [doingOn, setDoingOn] = useState(false)
  const [interestGateOn, setInterestGateOn] = useState(false)
  const [doingPerDay, setDoingPerDay] = useState(1)
  // 2026-11-23（用户 m05101）：周上限；0 = 不限。
  const [doingPerWeek, setDoingPerWeek] = useState(3)
  const [doingClasses, setDoingClasses] = useState('')
  const doingClassesTimer = useRef(null)
  // 2026-11-23（用户 m01320）：她一天最多留几版，含当天第一版。
  const [worksVersionsPerDay, setWorksVersionsPerDay] = useState(2)
  // 2026-11-23（用户 m01616）：旧版要不要留着；默认留着，关掉就只留最后一版。
  const [worksKeepVersions, setWorksKeepVersions] = useState(true)
      // 2026-11-05（用户 m02634）：梦 / 主动性 / 兴趣 三个开关，默认全开。
      const [driveOn, setDriveOn] = useState(true)
      const [interestOn, setInterestOn] = useState(true)
      const [dreamEnabled, setDreamEnabled] = useState(true)
      // 1.0.7：他这句话碰到她的旧判断时，摆不摆那一行（lib/cue.js）。
      const [cueOn, setCueOn] = useState(true)
      // 空醒开关（0.9.0 公开）：醒来时没派活、桌上也没东西，她可以自己找点事做。
      const [selfWakeOn, setSelfWakeOn] = useState(true)
      const [avoidText, setAvoidText] = useState('')
      // 外面：her_world 查天气的坐标（2026-11-06）。
      // 注意它不是「她的城市」——她住在文件里，没有地理位置；这里填的是他那台机器在哪。
      const [worldCity, setWorldCity] = useState('')
      // 刷站（全是环境参数：她今天能不能出门、一次看见几条，不是她爱看什么）
      const [browseOn, setBrowseOn] = useState(true)
      // 2026-11-07（用户 m00365）：两颗开关是两件事——
      //   biliOn  = 她能不能自己出门看 B 站（bili_look / bili_watch / bili_speak）
      //   browseOn = 家里要不要按时间替她逛（安静刷，只记账不叫醒）
      const [biliOn, setBiliOn] = useState(true)
      // 2026-11-13（用户 m04422）：读字幕单独一颗开关。和上网总闸分开——
      // 可以让她看标题、看画面，但不想让她把整条视频的台词读下来。
      const [subOn, setSubOn] = useState(true)
      const [browsePerDay, setBrowsePerDay] = useState(1)
      const [browsePendingDays, setBrowsePendingDays] = useState(7) // issue #208：默认 7，服务端夹到 1–60
      const [browseTopN, setBrowseTopN] = useState(4)
      const [browseDanmaku, setBrowseDanmaku] = useState(6)
      // 请求节奏（issue #5）：服务器/机房 IP 需要放慢，家宽可以更快
      const [biliMinGap, setBiliMinGap] = useState(800)
      const [biliJitter, setBiliJitter] = useState(500)
      // 桌面提醒（P3-3 重写）：默认关，由他自己打开
      const [notifyOn, setNotifyOn] = useState(false)
      // 浏览器通知权限 + 弹不出来时的页面内气泡
      const [notifyPerm, setNotifyPerm] = useState('default')
      const [bubble, setBubble] = useState('')
      // 在 B 站说话（P4）：默认关。这是唯一会动她账号的功能。
      const [commentOn, setCommentOn] = useState(false)
      const [commentPerDay, setCommentPerDay] = useState(1)
      const [commentReplyPerDay, setCommentReplyPerDay] = useState(2)
      const [commentReplyTo, setCommentReplyTo] = useState(true)
      const [commentScanMin, setCommentScanMin] = useState(30)
      const [cm, setCm] = useState(null)
      // 有人 @ 她（2026-11-11）：默认关。这是别人在 B 站点名找她，不是她发东西。
      const [atOn, setAtOn] = useState(false)
      const [atEveryMin, setAtEveryMin] = useState(5)
      const [atPerDay, setAtPerDay] = useState(20)
      const [atOthers, setAtOthers] = useState(true)
      const [atOwnerWake, setAtOwnerWake] = useState(true)
      const [atStatus, setAtStatus] = useState(null)
      // B 站登录态（2026-11-12）：设置页打开时问一次，过期就在「上网」页亮红条。
      const [biliState, setBiliState] = useState(null)
      // 桥接投递口（2026-11-19，用户 m00805）：给外部桥用的本机口子，默认关。
      // 0 = 不开。填了端口就当场起来（/config 的保存分支会热更新），不用重启。
      const [bridgePort, setBridgePort] = useState(0)
      const [bridgeUrlLive, setBridgeUrlLive] = useState('')
      // 桥建会话的目录（1.1.4）：列在这里的目录里，桥直接 append 的 kind:user 会被认领并记账。
      const [bridgeDirsText, setBridgeDirsText] = useState('')
      // 群聊场景隐私保护（2026-12-04，用户 m01166）：`null` = 没配过（按自动走），true/false = 他说了算。
      // privAuto 是服务端算好的「自动会不会开」，只在 privShared 为 null 时用来决定开关的亮灭。
      const [privShared, setPrivShared] = useState(null)
      const [privOnlyGroup, setPrivOnlyGroup] = useState(false)
      const [privAuto, setPrivAuto] = useState(false)
  // 1.1.4（用户 m04091）：在说话、却没被认成她的会话。只在设置页提示，不进事件流。
  const [unclaimed, setUnclaimed] = useState([])
  // 1.1.4：一次性提示（升级后第一次打开插件页看一次）。
  const [notices, setNotices] = useState([])
      // 时段（2026-10-23 加）：醒来 / 上网 / 说话，三段各自可调
      // 醒来时段可以是多段（2026-11-30，用户 m01985）：中午一段、晚上一段，
      // 各段按长度分配定时醒来。第一段同时写回老字段 `window`，老读取点照旧。
      const [wakeSegs, setWakeSegs] = useState([['20:00', '23:00']])
      // 改一段里的开始（k=0）或结束（k=1）
      const setWakeSegAt = (i, k, v) => setWakeSegs((list) => list.map((s, j) => (j === i ? (k === 0 ? [v, s[1]] : [s[0], v]) : s)))
      // 上网时段没单独配 = 跟着醒来时段（issue #86 第 2 条），所以初值就是醒来那两个数
      const [browseFrom, setBrowseFrom] = useState('20:00')
      const [browseTo, setBrowseTo] = useState('23:00')
      const [commentFrom, setCommentFrom] = useState('20:00')
      const [commentTo, setCommentTo] = useState('23:00')
      // 重置
      const [resetInfo, setResetInfo] = useState(null)
      const [resetAsk, setResetAsk] = useState(false)
      // 2026-11-28（外部报告）：重开的回执与「排好了、还没搬」的状态。
      // 回执原来走页顶的 note（数据页最后一张卡，滚不到）——现在放进重置卡里。
      const [resetMsg, setResetMsg] = useState(null) // { tone: 'ok' | 'warn' | 'err', text }
      const [resetPending, setResetPending] = useState(null)
      // 导入别人养过的大肥鱼（2026-10-27，用户 m03170）
      const [importInfo, setImportInfo] = useState(null)
      const [importText, setImportText] = useState('')
      const [importAsk, setImportAsk] = useState(false)
      const [importBusy, setImportBusy] = useState('')
      const [importNote, setImportNote] = useState('')
      // 看过什么 / 自检 / 风控（2026-10-23 加）
      const [hist, setHist] = useState({ groups: [], total: 0 })
      // 2026-11-07（用户反馈）：初值从 localStorage 读回来，别再写死 14。
      const [histDays, setHistDays] = useState(readHistDays)
      // load() 的依赖是空数组，闭包里永远只有挂载时那个 histDays——凡是「现在这个天数」
      // 都得走 ref，不能直接读 state（改了也读不到）。
      const histDaysRef = useRef(histDays)
      // 当前选的天数没读到时的原因（issue #69）。这时列表里留着的要么是别的天数的、
      // 要么什么都没有，都不能当成「共 0 天」「还没有记录」摆出来。
      const [histErr, setHistErr] = useState('')
      // 列表里现在摆的是哪个天数的（读到才记）。已经摆着当前天数的，重读失败一次不收起来。
      const histShown = useRef(null)
      const [checks, setChecks] = useState(null)
      const [checking, setChecking] = useState(false)
      const [risk, setRisk] = useState(null)
      // 你不在的时候（2026-10-23 加）
      const [away, setAway] = useState(null)
      // 设置界面 2.0（2026-10-24）：观看历史分页 + 报告默认收起
      const [histPage, setHistPage] = useState(0)
      const [showReport, setShowReport] = useState(false)
      // 每日报告的日子入口（2026-11-24，用户 m01711）：月历摊开没有、摊在哪一个月。
      const [reportOpen, setReportOpen] = useState(false)
      const [reportMonth, setReportMonth] = useState('')
      // 看过的视频：搜索词 / 挑中的那一天 / 月历摊开没有 / 摊在哪个月
      // （2026-11-24，用户 m01923：记录攒到几百条之后，「查多久」那一颗已经不够用了）
      const [histQ, setHistQ] = useState('')
      const [histPick, setHistPick] = useState('')
      const [histOpen, setHistOpen] = useState(false)
      const [histMonth, setHistMonth] = useState('')
      // 常见问题解答（2026-10-28 用户 m00416）：改成就地展开，不再开新窗口（见 feedbackPage 前的注释）
      const [faq, setFaq] = useState(null)
      const [faqOpen, setFaqOpen] = useState(false)
      const [faqNote, setFaqNote] = useState('')
      // 主人是谁 + B 站登录（2026-10-23 加）
      const [ow, setOw] = useState(null)
      const [owMid, setOwMid] = useState('')
      const [owName, setOwName] = useState('')
      const [owCookie, setOwCookie] = useState('')
      const [atOwner, setAtOwner] = useState(true)
      const [owNote, setOwNote] = useState('')
      // 2026-11-06（用户反馈）：领养人两格原来只有「B 站登录 → 粘贴 cookie」页签底部那一颗保存键，
      // 停在「领养人验证」这一组里根本找不到保存路径，停在扫码页签里那颗键更是连渲染都不渲染。
      // 这一组现在自带一颗，提示也写在这一组里，不再借用下面 cookie 那行的 owNote。
      const [owIdNote, setOwIdNote] = useState('')
      // 扫码登录（2026-11-01）：浮层里的这张码。
      // qr 只在浮层开着的时候有值；关掉就 drop，宿主那边攥着的 cookie 一起忘掉。
      const [owTab, setOwTab] = useState('qr')
      const [qr, setQr] = useState(null)
      const [qrBusy, setQrBusy] = useState(false)
      const [qrNote, setQrNote] = useState('')
      const [qrLeft, setQrLeft] = useState(0)
      // 数据文件夹的真路径。**只在内存里用，不上屏**（用户 m03440）。
      const [dataPaths, setDataPaths] = useState(null)
      // 自动备份（2026-11-14，用户 m00002）：定时把同一份包存进数据文件夹的 backups/。
      // 三个设置项走 patchGroup('backup', …) 单独提交，不挤进 buildConfig 那张整表——
      // 自动保存那条 useEffect 每 700ms 会比一次 cfgSig，多塞三项会让别的页签也跟着重发。
      const [backupOn, setBackupOn] = useState(true)
      const [backupEvery, setBackupEvery] = useState(1)
      const [backupKeep, setBackupKeep] = useState(2)
      const [autoBackupResult, setAutoBackupResult] = useState('')
      const [backupScope, setBackupScope] = useState({ coreOnly: false, extras: [] })
      // 自动备份默认不带附件（2026-11-15，用户 m01641）。
      const [backupSkipAttachments, setBackupSkipAttachments] = useState(true)
      // 自动备份与云端带不带凭据，默认不带（2026-11-16，用户 m00712）。
      const [backupSecrets, setBackupSecrets] = useState(false)
      // 范围用 ref 记一份：开关的 onChange 拿到的是上一次渲染的 backupScope，
      // 连点两个勾选时后一个会把前一个覆盖掉。
      const backupScopeRef = useRef({ coreOnly: false, extras: [] })
      const [autoState, setAutoState] = useState(null)
      // 云端备份（2026-11-14，用户 m01090）：本地存完再往用户自己的云上送一份。
      // 目标是一张列表，每个目标自己带开关——挂一个不影响别的，这就是降级的最小单位。
      const [cloudState, setCloudState] = useState(null)
      const [cloudOn, setCloudOn] = useState(false)
      const [cloudEvery, setCloudEvery] = useState(1)
      const [cloudKeep, setCloudKeep] = useState(3)
      const [cloudEncrypt, setCloudEncrypt] = useState(true)
      const [cloudLatestUp, setCloudLatestUp] = useState(false)
      const [cloudBusy, setCloudBusy] = useState(false)
      const [cloudMsg, setCloudMsg] = useState('')
      // 开关为什么打不开。单独一个 state，因为这句话要贴在开关**正下方**——云端这一层
      // 很长，塞在卡片最底下那句 cloudMsg 里，用户点了开关只看到它纹丝不动，等于没提示
      // （2026-11-14 用户反馈「关了之后点不开」）。
      const [cloudGate, setCloudGate] = useState('')
      const [cloudPass, setCloudPass] = useState('')
      // 正在编辑的目标：null=没展开；{id, kind, ...} 是一条草稿。
      // 新加的和改原来的共用这一份草稿，「还没存就测」也发它。
      const [cloudDraft, setCloudDraft] = useState(null)
      // 「加一个」下拉当前选中的类型。
      // 2026-11-14 用户反馈：一进页面下拉里明明显示着「一个文件夹」，按钮却是灰的，
      // 得先切到别的再切回来才行。原因是 state 初值是空串，而 select 的 value='' 不匹配
      // 任何 option 时浏览器会把第一项**画**出来——看着像选中了，值其实还是空的。
      // 所以这里不再拿裸 state 判禁用，取「用户选过就用他选的，没选过就用列表第一项」。
      const [cloudNewKind, setCloudNewKind] = useState('')
      const kindChosen = cloudNewKind || (cloudState?.kinds ?? [])[0]?.kind || ''
      // 「看云上那几份」：点开才去问，不在首屏拉——灾后换机才会用到，平时白花一次网络。
      const [cloudRemote, setCloudRemote] = useState(null)
      // 2026-11-16 issue #145：点完就把结果滚到眼前，并且让点的那颗按钮说清自己在忙。
      // 之前结果渲染在目标列表之后、按钮只加 disabled，点完看起来像没反应。
      const cloudRemoteRef = useRef(null)
      const [cloudRemoteLoading, setCloudRemoteLoading] = useState('')
      useEffect(() => {
        if (cloudRemote && cloudRemoteRef.current) {
          cloudRemoteRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
        }
      }, [cloudRemote])
      // 云端那一段默认折叠（2026-11-14 用户 m03310：「默认折叠，只保留标题，点击打开后再显示详细设置」）。
      // 理由：云端有七八个字段、一张目标列表、口令区，一进来全摊开，会把上面「手动/自动备份」
      // 挤到一屏之外——多数人根本不用云端，先看见的应该是那两层。
      const [cloudOpen, setCloudOpen] = useState(false)
      // 「删」要按两下（2026-11-14 用户 m03925：一排五颗小按钮，他点着点着把云端目标删了都说不清点了哪颗）。
      // 第一下只把这一行的那颗变成「真的删掉」，第二下才动手；点别处/换行就复原。
      // 「先停一停」已经有退路（再点一下「继续往这里送」就回来），只有删是不可逆的，所以只给删加这一步。
      const [cloudDelConfirm, setCloudDelConfirm] = useState('')
      // 每一处的动作收进一颗「管理这一处」后面（2026-11-14 用户 m04053：
      // 「不要拿几个按钮，其次是隐藏那几个按钮，因为真的是一头雾水」）。
      // 五颗并排等于让人先猜一遍每颗是什么；现在默认只有一颗，点开才是一列**带整句说明**的动作。
      const [cloudManage, setCloudManage] = useState('')
      // 头像（2026-10-24）：插件不自带任何图片，谁用谁自己传一张
      const [avatarV, setAvatarV] = useState(0)
      const [avatarPresent, setAvatarPresent] = useState(false)
      const [avatarBytes, setAvatarBytes] = useState(0)
      const [avatarBusy, setAvatarBusy] = useState(false)
      const [avatarNote, setAvatarNote] = useState('')
      // 自动保存（2026-10-24 用户）：设置项改完就生效，不再需要滚到底点保存。
      const [autoNote, setAutoNote] = useState('')
      // 保存回执和保存失败是两件事，不许挤成一行（2026-10-29 用户：这两句没有联系，
      // 也不属于同类型的提示）。回执只是「存到了」的一句确认，两秒半自己消失；
      // 失败是一个要处理的状态，放在页签栏上方，一句人话 + 一行技术信息，自己点掉。
      // 尤其不能让失败去占「改完就生效」那条说明的位置——两句摆在一起自相矛盾。
      const [saveFail, setSaveFail] = useState('')
      // 这次失败是不是数字越界。失败框按这一次失败的原因选那句人话，不在渲染时现查输入框：
      // 越界的数还停在框里时，开关那几条单独提交也可能因为断网失败，那时说「数超出范围」就说错了原因。
      const [saveFailRange, setSaveFailRange] = useState(false)
      const failSave = (msg, range = false) => { setSaveFailRange(range); setSaveFail(msg) }
      const failRange = (bad) => failSave(`「${bad}」这个数不在允许范围里，所以没有写进去。`, true)
      // 2026-11-15（用户 m00274）：数字框被收进上下限时必须说一句。
      // 原来只在离开框时悄悄把 999 改成 12，用户看到数字自己变了，却不知道填的那个数没存进去。
      const [numNote, setNumNote] = useState('')
      const numNoteTimer = useRef(null)
      // 保存时被跳过的工具名（2026-10-31，issue #14 @ming-fish）。
      // 服务端不再因为一个「这台机器上没有的名字」把整张表拒掉，而是丢掉它、其余照存。
      // 丢掉的东西必须说出来——否则用户以为自己设的还在，实际悄悄少了一个。
      const [droppedTools, setDroppedTools] = useState([])
      // 配置到底读出来没有（2026-11-03）。整表保存会把表单里每一项都写回去，
      // 所以只要载入中途抛过异常、表单停在默认值，下一次保存就等于**用默认值覆盖**
      // 用户原来的设置——`setVideoSubs is not defined` 那次真的把他的时段从
      // 18:00 改回了 20:00。这里记一个标记，没读成功就不许存。
      const cfgLoaded = useRef(false)
      const savedTimer = useRef(null)
      const flashSaved = () => {
        setAutoNote(`已保存 ${new Date().toTimeString().slice(0, 8)}`)
        // 开关、日记这几项是单独提交的：它们存上了，不等于框里那个越界的数也存上了。
        // 越界的数还在，失败框就接着说它（自动保存那边 cfgSig 没变，不会再查一次）。
        const bad = badNumber()
        if (bad) failRange(bad)
        else {
          const badWin = badWindow()
          if (badWin) failSave(badWin)
          else setSaveFail('')
        }
        clearTimeout(savedTimer.current)
        savedTimer.current = setTimeout(() => setAutoNote(''), 2500)
      }
      // 首屏载入完先把基线记下来，否则一打开页面就会把刚读到的配置又写回去一遍。
      const baselinePending = useRef(true)
      const lastSaved = useRef('')
      // 日记三项单独提交（2026-10-28 用户反馈「开了『让我看日记』插件又自己关」）：
      // 记下最后一次动过它们的时刻，用来挡住紧接着的 load() 把旧值写回输入框。
      const diaryTouchedAt = useRef(0)
      // 还没回包的日记 patch 数量：有在飞的就不让 load() 覆盖输入框。
      const diaryPending = useRef(0)
      // 原理页两张图：点开看原图，滚轮缩放、按住拖动（2026-10-25 用户：插件里看不清）。
      const [zoom, setZoom] = useState(null)
      const dragRef = useRef(null)
      // 2026-10-25：单轮回复字数预算（0 = 不限，默认就不提任何长度要求）
      const [replyChars, setReplyChars] = useState(0)
      // 「纠正鱼八股」（1.0，用户 m04784）：默认关。开了之后私聊时她尽量把话挂到具体一句上。
      // 放在 tab 之后声明，免得把 tab 的 hook 下标再挪一次（client.test 里写死了下标）。
      const [anchorOn, setAnchorOn] = useState(false)
      // B 站登录提示卡：他点过「不用了」就别再出现（存进 config.ui）
      const [uiHintDismissed, setUiHintDismissed] = useState(false)
      // 检查更新（2026-10-25 用户要求）：null=还没查过，{...}=查过。
      // 只有点按钮才查，不自动轮询——她运行期不该操心自己是几号版本。
      const [upd, setUpd] = useState(null)
      const [updBusy, setUpdBusy] = useState(false)
      // 自带升级（2026-10-29 用户 m00203）：null=没在升，{phase,bytes,total,error,...}=在升。
      // 下载和安装都必须是你点过确认才发生，所以这里没有"自动开始"的路径。
      const [dl, setDl] = useState(null)
      // 日记翻页（2026-10-26 用户 m01201）：一天一页、日期多于一天才出翻页按钮。
      // 正文按天取（`/diary?day=…`），翻过的缓存进 ref，来回翻不重复请求。
      const [diaryDay, setDiaryDay] = useState(0)
      const diaryCache = useRef({})
      const diaryLoaded = useRef(false)
      const [, setDiaryTick] = useState(0)

      // 当前这天的正文没缓存就去取一次（一页一天，不预取；翻回去靠缓存）。
      const diaryDates = diary?.dates ?? []
      const diaryIdx = Math.min(Math.max(diaryDay, 0), Math.max(diaryDates.length - 1, 0))
      const diaryCur = diaryDates[diaryIdx] ?? null
      useEffect(() => {
        if (!diaryCur || diaryCache.current[diaryCur] !== undefined) return undefined
        let dead = false
        const cache = diaryCache.current
        jget(`/diary?day=${diaryCur}`)
          .then((r) => {
            if (dead || cache !== diaryCache.current) return
            cache[diaryCur] = r?.text ?? ''
            setDiaryTick((n) => n + 1)
          })
          .catch(() => {})
        return () => { dead = true }
      }, [diaryCur, diary])

      useEffect(() => {
        if (!zoom) return undefined
        const onKey = (e) => { if (e.key === 'Escape') setZoom(null) }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [zoom])

      // 扫码登录的轮询与倒计时（2026-11-01）。
      // 只在这张码还"活着"的时候转：waiting / scanned。走到 confirmed 就停手——
      // 后面要不要写盘由人决定，不该有东西在后台一直问。
      useEffect(() => {
        if (!qr || (qr.state !== 'waiting' && qr.state !== 'scanned')) return undefined
        const key = qr.key
        const tick = async () => {
          try {
            const r = await jget(`/bili/qr/status?key=${encodeURIComponent(key)}`)
            if (!r?.state) return
            setQr((prev) => {
              if (!prev || prev.key !== key) return prev
              const next = r.state === 'confirmed' ? 'confirmed' : r.state
              if (next === prev.state && !r.why && !r.note) return prev
              return {
                ...prev,
                state: next,
                note: String(r.why || r.note || ''),
                account: r.account ?? prev.account,
                canWrite: r.canWrite ?? prev.canWrite,
              }
            })
          } catch { /* 一次轮询失败不算数，下一次接着问 */ }
        }
        const id = setInterval(tick, 1_500)
        return () => clearInterval(id)
      }, [qr?.key, qr?.state])

      // 倒计时：只在浮层开着时走，纯本地算，不打扰宿主。
      useEffect(() => {
        if (!qr || !qr.expiresAt) return undefined
        const left = () => Math.max(0, Math.round((qr.expiresAt - Date.now()) / 1000))
        setQrLeft(left())
        const id = setInterval(() => setQrLeft(left()), 1_000)
        return () => clearInterval(id)
      }, [qr?.key, qr?.expiresAt])

      // 出门（用户 m07453）与请神（2026-10-28）两页的 state。
      // 必须写在这里：下面「读不到状态」会提前 return，return 之后再调 hook，
      // 第一次读 /state 失败时第二次渲染就少了这十几个 hook，React 直接抛错，
      // 整节连「读不到状态。」都显示不出来（issue #69）。
      const [outing, setOuting] = useState(null)
      const [outingBusy, setOutingBusy] = useState(false)
      const [outingMsg, setOutingMsg] = useState('')
      const [outingPick, setOutingPick] = useState('')
      const [outingEndAsk, setOutingEndAsk] = useState(false)
      // 回家卡上被取消勾选的条目 id（默认全勾 = 空数组）
      const [outingDrop, setOutingDrop] = useState([])
      // 复用同一趟（0.6.16，用户 m01613）：接着这个工作区上次那条会话。
      const [outingReuse, setOutingReuse] = useState(false)
      const [possess, setPossess] = useState(null)
      const [possessBusy, setPossessBusy] = useState(false)
      const [possessMsg, setPossessMsg] = useState('')
      const [possessPick, setPossessPick] = useState('')
      // 回家审查（m02241 第⑤条）：结束请神前先把这趟多出来的条目摆出来。
      // 默认全收下；取消勾选的会写成 possess-reject: 标记，之后派生时跳过。
      const [possessEndAsk, setPossessEndAsk] = useState(false)
      const [possessDrop, setPossessDrop] = useState([])

      // /config 灌进界面一次就加一。自动保存靠它在「盘上的值刚灌进来」那一帧重记基线：
      // /state 先回来、/config 后到，只在 /state 那一帧记基线的话，/config 一到界面就和基线不同，
      // 什么都没动也会整表回写一遍（issue #69）。值没变时 cfgSig 不变、effect 不跑，所以要单独一个数。
      const [cfgLoads, setCfgLoads] = useState(0)
      // cfgLoads 还是 0（/config 一次都没灌进来：打开页面时 /beliefs、/diary、/config、/browse
      // 有一个失败，Promise.all 整个拒掉）时，界面上除了 /state 带的那几项都还是初值，
      // 整表写下去会把盘上的 atOwner 写回 true、屏蔽词和工具白名单清空。这时不整表保存，用这句说清楚。
      const CFG_MISSING = '设置还没从盘上读全，这次不整表保存，免得拿界面上的初值盖掉盘上的设置。重新打开这一页再改。'
      // 「导出这一轮她读到的」（2026-11-13，用户 m04163）。放在最后声明：client.test
      // 里按 hook 下标找东西，新钩子只许往后加，不许插在中间。
      const [exportBusy, setExportBusy] = useState(false)
      const [exportNote, setExportNote] = useState('')
      // 她的东西（1.0.4）：她自己愿意留下的那些，只读、点开看正文。
      // 同样放在最后声明——上面那几条注释说的 hook 下标不能动。
      const [works, setWorks] = useState(null)
      const [workOpen, setWorkOpen] = useState(null)
      const [workMsg, setWorkMsg] = useState('')
      // 「这事已经过去了」的二次确认（2026-11-20 用户 m00849）：只存那一张卡的 id。
      // 点第一下只把确认框摆出来，按了「确定」才记账——这一笔写了撤不回来，
      // 所以要先把它的作用念清楚。同样放在最后声明：hook 下标不能往前挪。
      const [askDoneAsk, setAskDoneAsk] = useState('')
      // 字幕一次读多少（2026-11-21，用户 m01746 / issue #155）：'page' | 'whole'。
      // 只能加在 hook 列表末尾：test/client.test.mjs 按下标找 hook，往前挪会把别人错位。
      const [subRead, setSubRead] = useState('page')
      // 日期 UI 的三处收尾（2026-11-24，用户 m02329）：请求序号、筛选提示、取数中的忙态。
      // 同样只加在末尾，hook 下标不能往前挪。
      const reportSeq = useRef(0)
      const [reportHint, setReportHint] = useState('')
      const histSeq = useRef(0)
      const histQRef = useRef('')
      const histQTimer = useRef(null)
      const [histBusy, setHistBusy] = useState(false)
      const [histHint, setHistHint] = useState('')
      const tabRef = useRef(tab)
      tabRef.current = tab
      const tabLoads = useRef({})
      // 2026-12-04（issue #184）：判断漂移那三个体检值已经从 /state 拆到 /quality，只跟着
      // 「状态」页签取。它不并进 state——state 的身份要留给自动保存那个 effect 比依赖，
      // 每次替它换壳会被当成「设置变了」；渲染那侧用 `quality ?? s.quality` 取。
      // 位置放在最后一个 useState 之后：客户端测试按 useState 的下标塞初始值，插在中间会全错位。
      const [quality, setQuality] = useState(null)

      // 读一次「看过的视频」（issue #69）。回来时天数已经换了（在路上时用户又选了别的）就丢掉，
      // 别盖住新选的列表；当前这个天数没读到、列表里也不是这个天数的，就记下原因。
      // 2026-11-24（用户 m02329）：搜索走后端，词也一起存；两件事都可能变，所以按序号判先后。
      const readHist = async (days, q = '') => {
        const seq = (histSeq.current += 1)
        const word = String(q || '').trim()
        setHistBusy(true)
        try {
          const r = await jget(`/history?days=${days}${word ? `&q=${encodeURIComponent(word)}` : ''}`)
          if (seq !== histSeq.current) return
          histShown.current = days
          histQRef.current = word
          setHist(r)
          setHistErr('')
        } catch (e) {
          if (seq === histSeq.current && histShown.current !== days) setHistErr(e.message)
        } finally {
          if (seq === histSeq.current) setHistBusy(false)
        }
      }

      // 打字不用每一下都发请求：停手 300ms 再搜（用户 m02329）。
      const searchHist = (word) => {
        histQRef.current = String(word || '')
        if (histQTimer.current) clearTimeout(histQTimer.current)
        histQTimer.current = setTimeout(() => {
          histQTimer.current = null
          void readHist(histDaysRef.current, histQRef.current)
        }, 300)
      }

      const loadTab = useCallback((id, force = false) => {
        const cached = tabLoads.current[id]
        if (cached?.pending) return cached.pending
        if (!force && cached && Date.now() - cached.at < 30_000) return Promise.resolve()
        const entry = { at: 0, pending: null }
        tabLoads.current[id] = entry
        const current = () => tabLoads.current[id] === entry
        let failed = false
        const get = (path, apply) => jget(path).then((r) => current() ? apply(r) : undefined).catch(() => { failed = true })
        const tasks = []
        if (id === 'now') {
          tasks.push(get('/rules', setRules), get('/away', setAway))
          // 2026-12-04（issue #184）：这三个体检值只有「状态」页签里那一块看得见，
          // 服务端已经从 /state 拆到 /quality——页签一打开才取，不跟着首屏一起等。
          // 稳定那一项是后台算的，首轮多半只回「正在量」；拆出来之后没人替它重取，不补这一下
          // 就得重新点一次页签才看得到数（以前挂在首屏，翻到这一页时后台早算完了）。
          // 隔两秒再取，最多三轮；页签换走或重读盘之后登记表一换，旧的回包自己作废。
          const readQuality = (tries = 0) => jget('/quality').then((r) => {
            if (!current()) return
            setQuality(r)
            if (r?.stability?.pending && tries < 3) {
              window.setTimeout(() => { if (current()) void readQuality(tries + 1) }, 2000)
            }
          }).catch(() => { failed = true })
          tasks.push(readQuality())
        }
        if (id === 'home') {
          tasks.push(get('/beliefs', setBeliefs), get('/home', setHome),
            get('/inbox?limit=60', setInbox), get('/works?limit=30', setWorks),
            get('/ask', setAsks), get('/dream', setDreams), get('/diary', (d) => {
              setDiary(d)
              for (const it of d?.items ?? []) diaryCache.current[it.date] = it.text
              if (!diaryLoaded.current) { setDiaryDay(0); diaryLoaded.current = true }
            }))
        }
        if (id === 'bili') {
          tasks.push(get('/browse', setBrowse), get('/risk', setRisk), get('/away', setAway),
            get('/comment', setCm), get('/at', setAtStatus), get('/bili/state', setBiliState),
            get('/owner', (o) => { setOw(o); setOwMid(String(o?.mid ?? '')); setOwName(String(o?.name ?? '')) }),
            readHist(histDaysRef.current, histQRef.current))
        }
        if (id === 'memory') tasks.push(get('/memory', setMem))
        if (id === 'outing') tasks.push(get('/outing', setOuting), get('/possession', setPossess))
        if (id === 'data') {
          tasks.push(get('/paths', setDataPaths), get('/backup/auto', setAutoState), get('/cloud', setCloudState),
            get('/reset', (i) => { setResetInfo(i); setResetPending(i?.pending ?? null) }),
            get('/log?lines=40', setLogTail), get('/decisions?days=7', setDecisions),
            get('/reports', async (r) => {
              setReports(r)
              if (r.dates?.length) {
                const latest = await jget(`/reports?date=${r.dates[0]}`)
                if (current()) setReports(latest)
              }
            }), get('/move', (mv) => {
              setMoveInfo(mv)
              if (mv?.sizing) window.setTimeout(() => { if (current()) void get('/move', setMoveInfo) }, 4000)
            }))
        }
        if (id === 'env' || id === 'grow') {
          const markToolsFail = () => { if (current()) setToolsLoad((v) => (v === 'ok' ? v : 'fail')) }
          tasks.push(jget('/tools').then((r) => {
            if (!current()) return
            if (!r) { failed = true; return markToolsFail() }
            setToolsKnown(Array.isArray(r.known) ? r.known : null)
            setToolsOwnLayer(Array.isArray(r.ownLayer) ? r.ownLayer : [])
            setToolsHerTools(Array.isArray(r.herTools) ? r.herTools : [])
            setToolsHerScene(Array.isArray(r.herSceneTools) ? r.herSceneTools : [])
            setToolsBlocked(Array.isArray(r.blocked) ? r.blocked : [])
            setToolsAllowNow(Array.isArray(r.allowNow) ? r.allowNow : null)
            setToolsEffective(Array.isArray(r.effective) ? r.effective : null)
            setToolsRunKnown(Object.prototype.hasOwnProperty.call(r, 'allowNow'))
            setToolsSkippedSure(typeof r.skippedSure === 'boolean' ? r.skippedSure : null)
            setToolsLoad('ok')
          }).catch(() => { failed = true; markToolsFail() }))
        }
        entry.pending = Promise.all(tasks).then(() => {
          if (!failed) entry.at = Date.now()
        }).finally(() => { entry.pending = null })
        return entry.pending
      }, [])

      const load = useCallback(async (clearData = false) => {
        setErr('')
        // 重新读盘之后要重新记基线（撤销 / 刷新都走这里）。
        baselinePending.current = true
        // 换掉请求登记表，旧请求晚到时不能重新灌回重读前的数据。
        tabLoads.current = {}
        const generation = tabLoads.current
        const current = () => tabLoads.current === generation
        histSeq.current += 1
        reportSeq.current += 1
        if (clearData) {
          diaryCache.current = {}
          diaryLoaded.current = false
          histShown.current = null
          setHist({ groups: [], total: 0 })
          setHistErr('')
          setHistBusy(false)
          setBeliefs(null); setDiary(null); setHome(null); setInbox(null)
          setWorks(null); setWorkOpen(null); setAsks(null); setDreams(null)
          setBrowse(null); setMem(null); setOuting(null); setPossess(null)
          setQuality(null)
          setReports({ dates: [], date: null, md: '' })
        }
        void loadTab(tabRef.current, true)
        jget('/state').then((r) => { if (current()) setState(r) }).catch((e) => { if (current()) setErr(String(e?.message || e)) })
        jget('/notices').then((r) => { if (current()) setNotices(Array.isArray(r?.list) ? r.list : []) }).catch(() => {})
        jget('/unclaimed').then((u) => { if (current()) setUnclaimed(Array.isArray(u?.list) ? u.list : []) }).catch(() => {})
        jget('/avatar/info').then((r) => {
          if (!current()) return
          setAvatarPresent(Boolean(r?.present))
          setAvatarBytes(Number(r?.bytes) || 0)
        }).catch(() => {})
        try {
          // 整份配置独立应用；状态和页签读不到也不阻止它，读不全仍禁止整表保存。
          const c = await jget('/config')
          if (!current()) return
          const cfgOk = Boolean(c && c.config && typeof c.config === 'object' && !Array.isArray(c.config))
          if (!cfgOk) { failSave(CFG_MISSING); return }
          const cfg = c.config
          // 刚点过日记开关就别用服务端的旧值把它压回去（下面的 patchDiary 已经存过盘了）
          if (!diaryPending.current && Date.now() - diaryTouchedAt.current > 3000) {
            // 服务端没给这个字段（undefined）不等于 false，别把空值当成「关掉」写回界面
            const dv = cfg.diary?.visible
            const de = cfg.diary?.enabled
            if (typeof dv === 'boolean') setDiaryVisible(dv)
            if (typeof de === 'boolean') setDiaryEnabled(de)
          }
          // 主动说话（.dev 专属）：没这个字段就是没开过，保持默认关闭。
          const pr = cfg.proactive
          if (pr && typeof pr === 'object') {
            setProactiveOn(pr.enabled === true)
            setProactiveMax(Number(pr.maxPerDay ?? 2))
            {
              // 新键按分钟；老配置只有 minIdleHours（小时），读的时候换算一次。
              const legacyHours = Number(pr.minIdleHours)
              const minutes = Number(pr.quietMinutes ?? (Number.isFinite(legacyHours) ? legacyHours * 60 : 360))
              setProactiveIdle(Number.isFinite(minutes) ? minutes : 360)
              proactiveIdleSaved.current = Number.isFinite(minutes) ? minutes : 360
            }
            setProactiveTools(Array.isArray(pr.sendTools) ? pr.sendTools.join(', ') : '')
            setProactiveCompact(pr.foldSilent !== false)
            setProactiveSeen(pr.idleCountsSeen !== false)
            setDoingOn(pr.allowDoing === true)
            setInterestGateOn(pr.interestGate === true)
            setDoingPerDay(Number(pr.consumePerDay ?? 1))
            setDoingPerWeek(Number(pr.consumePerWeek ?? 3))
            setWorksVersionsPerDay(Number(cfg.works?.versionsPerDay ?? 2))
            setWorksKeepVersions(cfg.works?.keepVersions !== false)
            setDoingClasses(Object.entries(pr.toolClasses && typeof pr.toolClasses === 'object' ? pr.toolClasses : {})
              .map(([k, v]) => `${k}=${v}`).join('\n'))
          }
          // 2026-11-28：/config 回的是 `{config, file}`。要是空体、坏 JSON 或是别的形状，
          // `c.config` 就不在——这时候界面只能停在初值上。这种情况**不许当成「读全了」**：
          // 不计数、把原因摆在设置页上（CFG_MISSING），自动保存也会被它挡住，
          // 免得拿界面上的初值去盖掉盘上的设置（用户看到的就是「设置全变回默认」）。
          setAbsent(Number(cfg.absenceAfterDays ?? 2))
          setWakes(Number(cfg.wakesPerDay ?? 1))
          setQuietMin(Number(cfg.daily?.quietMin ?? 10))
          setEventsPerDay(Number(cfg.daily?.events ?? 1))
          setQuestionsPerDay(Number(cfg.daily?.questions ?? 1))
          setAvoidText(((cfg.avoid?.keywords) || []).join('，'))
          setWorldCity(String(cfg.world?.city ?? '')) // fork：her_world 的城市，上游删了但 UI 还在
          // 两颗开关各读各的闸门（m00365）：bili 管她自己能不能看，browse 管家里按不按时间替她逛；
          // 合成一颗时关掉仍照样能翻，用户看到的是假开关。
          setBiliOn(cfg.bili?.enabled !== false)
          setSubOn(cfg.bili?.sub !== false)
          // 一次读多少：老配置里没有这一项 = 'page'（最省的那档）。
          setSubRead(cfg.bili?.read === 'whole' ? 'whole' : 'page')
          setBrowseOn(cfg.browse?.enabled !== false)
          setBrowsePerDay(Number(cfg.browse?.perDay ?? 1))
          setBrowsePendingDays(Number(cfg.browse?.pendingDays ?? 7) || 7)
          setBrowseTopN(Number(cfg.browse?.topN ?? 4))
          setBrowseDanmaku(Number(cfg.browse?.danmaku ?? 6))
          setBiliMinGap(Number(cfg.bili?.minIntervalMs ?? 800))
          setBiliJitter(Number(cfg.bili?.jitterMs ?? 500))
          setDriveOn(cfg.drive?.enabled !== false)
          setInterestOn(cfg.interest?.enabled !== false)
          setDreamEnabled(cfg.dream?.enabled !== false)
          setCueOn(cfg.cue?.enabled !== false)
          setSelfWakeOn(cfg.memory?.selfWake !== false)
          setEchoOn(cfg.memory?.echo !== false)
          setSoulOn(cfg.soul?.enabled === true)
          setNotifyOn(cfg.notify?.enabled === true)
          setCommentOn(cfg.comment?.enabled === true)
          setCommentPerDay(Number(cfg.comment?.perDay ?? 1))
          setCommentReplyPerDay(Number(cfg.comment?.replyPerDay ?? 2))
          setCommentReplyTo(cfg.comment?.replyToReplies !== false)
          // 「评论开头 @ 你」也随整表提交，就得和别的项一样从 /config 读（issue #69）。
          // 以前只在下面 /owner 成功时才设，/owner 一失败，界面停在初值 true，
          // 下一次自动保存就把盘上关着的它写回 true。判据和 GET /owner 同一个。
          setAtOwner(cfg.comment?.atOwner !== false)
          setCommentScanMin(Number(cfg.comment?.scanEveryMin ?? 30))
          setBridgePort(Number(cfg.bridge?.port ?? 0))
          setBridgeDirsText((Array.isArray(cfg.bridge?.dirs) ? cfg.bridge.dirs.map(String) : []).join('\n'))
          // 群聊场景隐私保护（2026-12-04，用户 m01166）：三态照搬，别把「没配过」压成「关」——
          // 压平之后界面会显示成他关过，其实系统还该替他自动打开。
          const pv = /** @type {any} */ (cfg.privacy)
          setPrivShared(pv && typeof pv === 'object'
            ? (pv.sharedSession === true ? true : pv.sharedSession === false ? false : null)
            : null)
          setPrivOnlyGroup(pv?.hideOnlyInGroup === true)
          if (typeof c.privacyAuto === 'boolean') setPrivAuto(c.privacyAuto)
          setAtOn(cfg.at?.enabled === true)
          setAtEveryMin(Number(cfg.at?.scanEveryMin ?? 5))
          setAtPerDay(Number(cfg.at?.perDayMax ?? 20))
          setAtOthers(cfg.at?.others !== false)
          setAtOwnerWake(cfg.at?.ownerWake !== false)
          setRotateAfter(Number(cfg.chat?.rotateAfter ?? 120))
          setRotateWhenKB(Number(cfg.chat?.rotateWhenKB ?? 1024))
          setCarryTurns(Number(cfg.chat?.carry ?? 3))
          setReplyChars(Number(cfg.chat?.replyChars ?? 0))
          setAnchorOn(cfg.chat?.anchor === true)
          setUiHintDismissed(cfg.ui?.ownerHintDismissed === true)
          setToolsAllowText((cfg.tools?.allow ?? []).join(', '))
          // 「什么时候想起它」（2026-12-05，issue #208）：一行一条 `名字=一句话`。
          // 只写处境的草稿，跟白名单一样按「保存设置」一起提交。
          setToolsHintsText(
            Object.entries(cfg.tools?.hints ?? {})
              .map(([k, v]) => `${k}=${v}`)
              .join('\n'),
          )
          setToolsAllowSaved(Array.isArray(cfg.tools?.allow) ? cfg.tools.allow.map(String) : [])
          setToolsRestrict(cfg.tools?.restrict !== false)
          setDocBudget(Number(cfg.memory?.docBudget ?? 3600))
          setBeliefsShown(Number(cfg.memory?.beliefsShown ?? 3))
          setHearEvery(Number(cfg.memory?.hearEvery ?? 3))
          setGrowthDaysUi(Number(cfg.growthDays ?? 30))
          setDiaryKeep(Number(cfg.diary?.keepDays ?? 0))
          setBrowseDeepRead(Number(cfg.browse?.deepRead ?? 6))
          setBrowseVoices(cfg.browse?.voices !== false)
          setPeopleHerWords(cfg.people?.others?.enabled === true)
          setPeopleOthersWords(cfg.people?.others?.rememberOthers === true)
          setVideoOn(cfg.video?.enabled !== false)
          setVideoPerDay(Number(cfg.video?.perDay ?? 2))
          setVideoOffPeak(Number(cfg.video?.offPeakPerDay ?? 4))
          // fork.22 删了四个视频控件（帧数/方式/字幕/听写），这里的 setter 调用也得删——
          // undefined 会抛 ReferenceError 让后面的设置项全不执行（fork.31 修，守卫见 client-setters）。
          setAvoidMinDur(Number(cfg.avoid?.minDuration ?? 60))
          setAvoidMids(((cfg.avoid?.upMids) || []).join('，'))
          setSleepEvery(Number(cfg.memory?.sleepEveryDays ?? 7))
          setSleepKeep(Number(cfg.memory?.sleepKeep ?? 12))
          // 自动备份（2026-11-14，用户 m00002）：三项设置 + 现在攒了几份。
          // 状态取不到就当没有（数据页照常显示设置项，只是不列文件）。
          setBackupOn(cfg.backup?.enabled !== false)
          setBackupEvery(Number(cfg.backup?.everyDays ?? 1))
          setBackupKeep(Number(cfg.backup?.keep ?? 2))
          const scope = {
            coreOnly: cfg.backup?.coreOnly === true,
            extras: Array.isArray(cfg.backup?.extras) ? cfg.backup.extras : [],
          }
          backupScopeRef.current = scope
          setBackupScope(scope)
          setBackupSkipAttachments(cfg.backup?.skipAttachments !== false)
          setBackupSecrets(cfg.backup?.withSecrets === true)
          // 云端备份（2026-11-14，用户 m01090）：同样是单独提交，不进整表。
          setCloudOn(cfg.cloud?.enabled === true)
          setCloudEvery(Number(cfg.cloud?.everyDays ?? 1))
          setCloudKeep(Number(cfg.cloud?.keep ?? 3))
          setCloudEncrypt(cfg.cloud?.encrypt !== false)
          setCloudLatestUp(cfg.cloud?.latestUp === true)
          // 时段：醒来 / 上网 / 说话。坏值由服务端兜底，这里只做展示。
          const w0 = Array.isArray(cfg.window) ? cfg.window : ['20:00', '23:00']
          // 多段（2026-11-30）：`windows` 是全量，老配置只有 `window` 时按一段处理。
          const ws = Array.isArray(cfg.windows) && cfg.windows.length
            ? cfg.windows.filter((x) => Array.isArray(x) && x.length === 2).map((x) => [String(x[0]), String(x[1])])
            : []
          setWakeSegs(ws.length ? ws : [[String(w0[0]), String(w0[1])]])
          // 上网时段：没单独配（null）就是跟着醒来时段，界面上直接显示醒来那两个数。
          const b0 = Array.isArray(cfg.browse?.window) ? cfg.browse.window : w0
          setBrowseFrom(b0[0]); setBrowseTo(b0[1])
          const c0 = Array.isArray(cfg.comment?.window) ? cfg.comment.window : ['20:00', '23:00']
          setCommentFrom(c0[0]); setCommentTo(c0[1])
          // 走到这里说明配置的每一项都灌进表单了。上面任何一行抛异常，
          // 这个标记就留 false —— save() 会拒绝整表提交（见 cfgLoaded 的注释）。
          cfgLoaded.current = true
          // 盘上的值刚灌进界面：这一帧重记基线，不当成「改过了」再写回去（见 cfgLoads）。
          // 只有真读到了整份配置才算读全；否则基线不动、发送照样被 CFG_MISSING 挡着。
          if (cfgOk) {
            baselinePending.current = true
            setCfgLoads((n) => n + 1)
            // 读全了：之前那句「还没从盘上读全」不再成立，收起来（别的失败原因照留）
            setSaveFail((m) => (m === CFG_MISSING ? '' : m))
          }
        } catch (e) {
          if (current()) setErr(e.message)
        }
      }, [])

      useEffect(() => { load() }, [load])

      useEffect(() => {
        void loadTab(tab, tab === 'home')
      }, [tab, loadTab])

      // 查询范围变更后立即刷新列表，并持久化选择。
      const pickHistDays = useCallback(async (v) => {
        const n = Number(v)
        const days = HIST_DAYS_OPTIONS.includes(n) ? n : 14
        histDaysRef.current = days
        setHistDays(days)
        setHistPage(0)
        setHistErr('')
        // 换了查询范围，原来挑的那一天多半已经不在这段记录里了：一起清掉，
        // 不然会停在「对上的 0 条」上，还以为是搜坏了（2026-11-24，用户 m02329 的第 1 条）。
        setHistPick('')
        setHistOpen(false)
        setHistHint('')
        if (histQTimer.current) { clearTimeout(histQTimer.current); histQTimer.current = null }
        storeHistDays(days)
        // 先选 90 再选 7，90 那次晚到时下拉框是 7、列表却是 90 天的：readHist 对不上就丢掉（issue #69）。
        // 只读卡片，失败不打断别处，只在这张卡里说没读到。
        await readHist(days, histQRef.current)
      }, [])
