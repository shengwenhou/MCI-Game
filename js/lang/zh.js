// 繁體中文。增刪項目時，其他三種語言要一起改（tools/test.mjs 會檢查）；改了 page 之後要執行 node tools/pages.mjs
const S = { red: '紅', yellow: '黃', green: '綠', black: '黑' };
const NAME = '大量傷患後送訓練';

// 送輕傷時，說明現場還剩多少車
const stock = (d) => `現場還有 ${d.carsLeft} 台車${d.soon ? `，${d.soon} 台即將到場` : ''}`;

export default {
  tag: 'zh-Hant', og: 'zh_TW', label: '中文', path: '',
  name: NAME,
  font: '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif',
  webfont: 'Noto+Sans+TC:wght@400;500;700;900',
  image: 'share.jpg',
  merge: [6, 99],                  // 救護車圖示超過幾台就合併顯示：[手機與平板, 電腦]

  // ---------------------------------------------------------------- 網頁上的固定文字
  page: {
    description: '後送官訓練遊戲：在有限的救護車與救護員之間，決定誰先送、輕傷何時送。',
    ogTitle: '大量傷患後送訓練：你來當後送官',
    ogDescription: '你是後送官。救護車停在現場時，車上的救護員就在照顧傷患；車一開走，運能和人力一起離開。誰先送？輕傷何時送？一局約 5 分鐘。',
    stage: '災難現場 3D 畫面：四色檢傷地墊與救護車停車格',
    loading: '現場架設中',
    enter: '點一下開始',
    enterNote: '有音樂，進入後可從右上角關閉',
    languages: '語言',
    sound: '聲音（M）',
    heading: '大量傷患<br>後送訓練',
    intro: '你是後送官。救護車停在現場時，車上的救護員就在地墊上照顧傷患；車一開走，運能和人力一起離開。',
    records: '成績紀錄',
    rule1: '車開走，人也走',
    rule1Text: '每台救護車帶 2 名救護員。停在現場時照顧傷患，派車後要等它回來。',
    rule2: '人手不夠就會惡化',
    rule2Text: `一名救護員可照顧
            <b class="t-red">紅 1</b>、<b class="t-yellow">黃 3</b> 或 <b class="t-green">綠 5</b> 名。沒人照顧更容易惡化：綠轉黃、黃轉紅、紅死亡。`,
    rule3: '點傷患，再派車',
    rule3Text: '紅黃處置完成後儘速送。輕傷送不送，看現場還剩多少車與人。',
    legendReady: '可以送',
    legendTreat: '處置中',
    legendAlone: '無人照顧',
    rule4: '輕傷可以共乘',
    rule4Text: '一車載 <b class="t-red">紅 1</b>，或 <b class="t-yellow">黃 1</b> 加 <b class="t-green">綠 1</b>，或 <b class="t-green">綠 3</b> 名。多載一人，就晚一點回來。',
    rule5: '黑色不派車',
    rule5Text: '點選後覆蓋，交由警方處理。',
    origin: '',                     // 其他語言在這裡註明是依台灣的作業方式設計
    go: '開始後送',
    home: '回主選單',
    hint: '拖曳可轉動視角、改變俯角；兩指張合或滾輪可縮放',
    timeLeft: '剩餘時間',
    cars: '可派救護車 <b id="cars-n">0</b> 台',
    carUnit: '台',                  // 手機版只顯示數字與這個單位
    crew: '救護員 <b id="staff-n">0</b> 名<span>，照顧需要 <b id="need-n">0</b> 名</span>',
    pause: '暫停',
    pauseKey: '暫停（P）',
    viewKey: '回正視角（R）',
    chips: '依顏色選取傷患',
    paused: '已暫停',
    resume: '繼續',
    quit: '結束並回主選單',
    recordsNote: '完整紀錄只存在這台裝置的瀏覽器中，保留最近 10 局。',
    external: '遊戲的 3D 元件與字型由外部服務（jsDelivr 或 unpkg、Google Fonts）提供，載入時對方會收到您的網路位址。',
  },

  // ---------------------------------------------------------------- 檢傷顏色
  sev: S,                          // 最短的寫法：顏色按鈕、圖表、成績卡
  tag4: S,                         // 表格裡的色塊
  color: { red: '紅色', yellow: '黃色', green: '綠色', black: '黑色' },

  levels: {
    easy: {
      name: '簡單', theme: '車輛充足，適合練習', short: '車輛充足',
      info: (n) => `${n} 台車，陸續到場`,
      brief: '十台救護車陸續到場，運能充足。紅黃都送出之後，綠區的輕傷該怎麼辦？',
      takeaway: '車多時，留著車不用才是浪費：紅黃送出後，輕傷也要跟著送，現場才能收得乾淨。同樣的送法放到「困難」，結果會完全相反。',
    },
    medium: {
      name: '中等', theme: '車況多變', short: '車況多變',
      info: (n) => `${n} 台車，途中會增援，也會調走`,
      brief: '五台救護車起步，途中會有增援，也會被調走。同一位輕傷傷患，此刻該不該送，答案會變。',
      takeaway: '能量是會變的。聽到增援就可以放手送輕傷；聽到車輛調走或第二波傷患，就先把車留住。黃色上車時順便帶走一名輕傷，不必多派一台車。',
    },
    hard: {
      name: '困難', theme: '車輛不足', short: '車輛不足',
      info: (n) => `${n} 台車，每一趟都要算`,
      brief: '只有四台救護車。每為輕傷派一台車，現場就少一台車、兩名救護員。先問自己：下一名紅色出來時，還有車嗎？',
      takeaway: '車少時，不要為輕傷多派一台車，先留在綠區照顧；黃色上車時，可以順便帶走一名。等搜救組確認全部救出、紅黃也都上車之後，再讓輕傷坐滿一車送走。',
    },
  },
  best: (grade, total) => `。最佳成績 ${grade}（${total} 分）`,
  fleetAria: (n) => `${n} 台救護車`,
  title: (name, theme) => `${name}：${theme}`,

  // ---------------------------------------------------------------- 傷情卡敘述：依 START 檢傷邏輯撰寫，僅供情境呈現
  notes: {
    tourniquet: '大腿大量出血，已上止血帶，脈搏細速',
    chest: '呼吸每分鐘 34 次，單側呼吸音減弱',
    altered: '意識不清，無法遵從指令',
    pelvis: '骨盆不穩定，摸不到橈動脈脈搏',
    airwayBurn: '顏面灼傷、聲音沙啞，疑吸入性灼傷',
    abdomen: '腹部鈍傷，微血管充填時間超過 2 秒',
    femur: '閉鎖性股骨骨折，生命徵象穩定',
    forearm: '前臂開放性骨折，遠端循環正常',
    back: '背部疼痛無法行走，四肢可活動',
    burn: '二度燒傷約 12% 體表面積，呼吸平順',
    belly: '腹部壓痛，可遵從指令，血壓正常',
    leg: '小腿變形無法站立，已固定',
    knees: '雙膝擦傷，可自行行走',
    wrist: '手腕扭傷，可自行行走',
    forehead: '前額小撕裂傷，已止血',
    hyperventilation: '過度換氣，症狀已緩解',
    arm: '手臂挫傷，活動正常',
    ankle: '踝部扭傷，可跛行',
    apnea: '無呼吸，打開呼吸道後仍無呼吸',
    raised: '重新檢傷：症狀加重，無法自行行走',
    worsened: '傷情惡化：脈搏細速，意識變差',
    died: '等待期間死亡',
  },
  // 救護車呼號；中文與日文直接使用原名
  car: (name) => name,

  // ---------------------------------------------------------------- 無線電：[發話者, 內容]
  speaker: (who) => `${who}：`,
  calls: {
    wave: (n) => ['搜救組', `車廂內還有 ${n} 名受困傷患，即將送出，紅色與黃色為主。`],
    recall: (n) => ['派遣員', `他處發生重大事故，現場將調走 ${n} 台救護車。`],
    reinforce: (n) => ['派遣員', `增援救護車 ${n} 台已出發，即將抵達。`],
    clear: () => ['搜救組', '傷患已全部救出，後續不會再有新傷患。'],
  },
  secs: (n) => `${n} 秒`,

  // ---------------------------------------------------------------- 遊戲中的提示
  toast: {
    recalled: (n) => `${n} 台救護車已調離，現場能量下降`,
    turn: (sev) => `一名${S[sev]}色傷患病情突然變差，圈圈會繼續減少`,
    raised: '一名綠色傷患症狀加重，改列黃色',
    worsened: '一名黃色傷患病情惡化，改列紅色',
    worsenedAlone: '一名黃色傷患無人照顧，惡化為紅色',
    died: '一名紅色傷患在等待中死亡',
    left: '一名輕傷無人看顧，自行離開現場',
    noCar: (sev) => `${S[sev]}色傷患可以送了，現場沒有車`,
    noCarBecause: (sev, car, load, secs) => `${S[sev]}色傷患可以送了，現場沒有車。「${car}」正載著${load === 'green' ? '輕傷' : '黑色'}，約 ${secs} 秒後返回`,
    covered: '已覆蓋，交由警方處理',
  },
  // 派車當下的評語。d：這次派車的紀錄；wave：新一波傷患是否即將到來
  verdictToast: {
    good: (d) => (d.sev === 'green' ? `時機適當，${d.n > 1 ? `${d.n} 名同車，` : ''}${stock(d)}` : `${S[d.sev]}色${d.n > 1 ? '與 1 名綠色同車' : ''}送出`),
    tight: (d) => `偏緊：送走輕傷後，現場只剩 ${d.carsLeft} 台車`,
    early: (d, wave) => `過早：${d.urgent ? `還有 ${d.urgent} 名紅黃傷患，` : ''}現場只剩 ${d.carsLeft} 台車${wave ? '，新一波就要到了' : ''}`,
    late: () => '紅色送出，但有車之後仍等了一段時間',
    order: () => '還有紅色在等車，這台車先給了黃色',
    waste: () => '黑色占用了一台救護車與兩名救護員',
  },

  // ---------------------------------------------------------------- 遊戲中的面板
  hud: {
    ready: '可派', loading: '上車', arriving: '進場',
    ok: '充裕', tight: '吃緊', over: '不足',
    boarding: (n) => `上車中 ${n}`, none: '無', toCover: '待覆蓋', alone: '無人照顧', canGo: (n) => `可送 ${n}`,
    pick: (sev, key) => `選取${S[sev]}色傷患（${key}）`,
    hint: '點選地墊上的傷患，或按顏色選取最急的一位',
    onlyBlack: '只剩黑色傷患，請覆蓋並交由警方',
    view: '回正', soundOff: '關閉聲音', soundOn: '開啟聲音',
    music: (on) => `配樂：${on ? '開' : '關'}`,
  },
  card: {
    black: '不占用後送能量，覆蓋後由警方接手。',
    cover: '覆蓋，交由警方',
    send: '派車後送',
    later: (secs) => `晚 ${secs} 秒回來`,
    together: '同車後送', noGreen: '現場沒有綠色', noOther: '沒有其他綠色',
    addGreen: '加 1 名綠色', group: (n) => `${n} 名一起送`, groupNone: '一起送',
    after: (cars, staff) => `派車後，現場剩 <b>${cars}</b> 台車、<b>${staff}</b> 名救護員。`,
    advice: { good: '有餘裕，可以送。', tight: '會偏緊。', early: '現在送太早。' },
    alone: '沒有救護員照顧，傷情正在惡化。',
    unstable: { green: '病情不穩，可能轉黃。', yellow: '病情不穩，可能轉紅。', red: '病情不穩，可能死亡。' },
    treating: '救護員正在處置，完成後才能搬運。',
    untreated: '沒有救護員可以處置，傷情正在惡化。',
    treat: '處置中', treatLeft: (secs) => `還要 ${secs} 秒`,
    noCar: '現場沒有救護車，傷患只能在地墊上等。',
    wait: '無車可派', waitLeft: (secs) => `最快 ${secs} 秒後到場`,
    gap: '',                       // 句子之間的間隔
  },

  // ---------------------------------------------------------------- 結算檢討
  verdict: { early: '過早，現場沒有餘裕', tight: '偏緊', late: '有車卻送得慢', order: '還有紅色在等車', waste: '不需派車', good: '時機適當' },
  // 每一項回傳 [標題, 說明]
  insight: {
    rushed: (d) => ['輕傷送得太早', `有 ${d.n} 名輕傷是在現場沒有餘裕時送出的。這次沒有直接造成紅黃傷患等車，但下一次未必這麼幸運。`],
    taken: (d) => [d.minor ? '輕傷太早占走了車' : '黑色占走了車',
      `${d.at} 派「${d.car}」載走 ${d.n} 名${d.minor ? '輕傷' : '黑色'}傷患。${d.t} 有${S[d.sev]}色傷患可以送了，現場卻沒有車，這台車還沒回來。${d.died ? '這名傷患後來在等待中死亡。' : ''}${d.all ? `全場共有 ${d.all} 名輕傷在沒有餘裕時送出。` : ''}`],
    waste: (d) => ['黑色不需要救護車', `有 ${d.n} 台次的救護車載了黑色傷患。這些車次原本可以留給紅色與黃色。`],
    idle: (d) => ['車輛閒置，輕傷卻還在等', `現場有餘裕的車，累計 ${d.n} 秒沒有拿來送輕傷。輕傷留在現場同樣占用救護員，車多時就該跟著送。`],
    slowRed: (d) => ['紅色可以更快送出', `紅色處置完成、現場也有車，合計仍多等了 ${d.n} 秒。傷患頭上出現藍色救護車圖示，就代表可以送。`],
    order: (d) => ['先紅後黃', `有 ${d.n} 次把車給了黃色，當時還有紅色在等車。`],
    uncovered: (d) => ['黑色傷患尚未處理', `還有 ${d.n} 名黑色傷患沒有覆蓋並交給警方。`],
    remain: (d) => ['後送時機大致正確，但還有重傷留在現場', `結束時仍有 ${d.n} 名紅黃傷患沒有送出。紅黃處置完成後，要最先使用現場的車。`],
    spared: (d) => ['現場救護能量掌握得當', `有 ${d.n} 名傷患在照顧下仍然惡化死亡，當時沒有機會送走，不扣分。檢傷結果會變，持續重新評估才能及早發現。`],
    died: () => ['後送時機大致正確，但仍有人沒等到車', '盡早送出已處置完成的紅色，並注意現場救護員是否足夠照顧其他人。'],
    perfect: () => ['現場救護能量掌握得當', '紅黃都及時送出，輕傷則在車輛有餘裕時才送。'],
  },
  // 成績好時，先肯定整體表現，再講最值得改進的一點
  gradeA: (title, text, allSent) => ['現場救護能量掌握得當', `${allSent ? '紅黃都送出了。' : ''}最值得改進的一點，${title}：${text}`],
  gradeB: (title, text) => [`大致掌握，但${title}`, text],

  debrief: {
    points: (n) => `${n} 分`,
    rescue: '重傷救治', timing: '後送時機', scene: '現場管理',
    plot: '現場還有幾台車，你在什麼時候送了誰',
    results: '傷患結果',
    cols: ['檢傷', '總數', '後送', '留置', '死亡', '離開'],
    changes: (list, spared) => `表格依最初的檢傷顏色統計。現場的傷情變化：${list.join('、')}。${spared ? `其中 ${spared} 名在照顧下仍然惡化，當時也沒有機會送走，不扣分。` : ''}`,
    raised: (n) => `綠轉黃 ${n} 名`, worsened: (n) => `黃轉紅 ${n} 名`, died: (n) => `死亡 ${n} 名`,
    board: (n, shared) => `大傷白板：${n} 筆後送紀錄${shared ? `，其中 ${shared} 車共乘` : ''}`,
    boardCols: ['時間', '救護車', '檢傷', '派出後現場剩餘', '時機'],
    left: (cars, staff) => `${cars} 台車、${staff} 名救護員`,
    heads: (n) => `${n} 名`,
    again: '再玩一次', share: '分享成績', levels: '換難度', download: '下載紀錄',
    event: { wave: (n) => `新一波 ${n} 名`, recall: (n) => `調走 ${n} 台`, reinforce: (n) => `增援 ${n} 台`, clear: () => '全部救出' },
    plotAria: '現場車輛數與派車時間軸，詳細數字見下方大傷白板',
    plotNote: (gaps, bad, shared) => `藍線是停在現場的車輛數${gaps ? '；紅底是紅黃傷患等不到車的時段' : ''}${bad ? '。粗框圓點是時機不理想的派車' : '。每個圓點是一次派車，這局沒有時機不理想的派車'}${shared ? '。圓點裡的數字是同車的輕傷人數' : ''}。`,
    tip: (s, time) => `${time}　現場 ${s.cars} 台車、${s.staff} 名救護員<br>待送：紅 ${s.red}、黃 ${s.yellow}、綠 ${s.green}`,
    tipSent: (time, car, load, verdict) => `${time} ${car} 送${load}：${verdict}`,
  },
  // 一車載了誰
  load: (sev, n) => (n < 2 ? S[sev] : sev === 'green' ? `綠 ${n} 名` : `${S[sev]}＋綠`),

  recordsEmpty: '還沒有紀錄，先玩一局吧。',
  recordTitle: (level, grade, total) => `${level} ${grade}（${total} 分）`,
  recordLine: (day, title) => `${day}，${title}`,
  recordGet: '下載',
  // 下載的紀錄檔（Markdown）
  file: {
    title: `# ${NAME}：遊戲紀錄`,
    head: (r) => [`- 時間：${r.day}`, `- 難度：${r.level}（${r.theme}）`, `- 用時：${r.time}`, `- 總分：${r.total}／100（${r.grade}）`,
      `- 重傷救治 ${r.rescue}／50，後送時機 ${r.timing}／30，現場管理 ${r.scene}／20`],
    review: '## 檢討重點', results: '## 傷患結果', resultCols: ['原檢傷', '總數', '已後送', '留在現場', '死亡', '自行離開'],
    events: '## 突發狀況', event: { wave: '新一波傷患', recall: '車輛調走', reinforce: '增援抵達' }, eventLine: (time, what, n) => `- ${time} ${what}（${n}）`,
    log: '## 後送紀錄', logCols: ['時間', '救護車', '檢傷', '派出後剩餘車輛', '派出後剩餘救護員', '時機'],
  },

  // ---------------------------------------------------------------- 分享成績
  share: {
    note: '訓練遊戲畫面，非真實事故',        // 圖片可能被單獨轉傳，每張都要標示
    noteCard: '訓練遊戲，非真實事故',
    list: (parts) => parts.join('、'), item: (sev, n) => `${S[sev]} ${n}`,
    endEarly: (time) => `提早 ${time} 完成後送`, endTime: '最後 1 秒',
    remain: (who, boarding) => `還在現場：${who}${boarding ? '，另有傷患正在上車' : ''}`,
    lastBoarding: '最後一批傷患正在上車', allGone: '紅黃綠都已離開現場',
    waiting: (who) => `等車的傷患：${who}`, nobody: '沒有紅黃傷患在等車',
    fewest: (time, cars) => `${time}　全場車最少的一刻：${cars ? `只剩 ${cars} 台可派` : '沒有車可派'}`,
    arrived: (time, others) => `${time}　${others ? `車都派出去了（${others} 台正要離開），下一台剛到` : '車全派出去了，終於等到一台'}`,
    // d：等級、總分、難度、送出的紅黃人數、死亡人數、檢討標題、成績是否理想、網址
    post: (d) => [
      `我當了 5 分鐘的後送官，拿到 ${d.grade}（${d.total} 分）${d.good ? '🚑' : '。決定誰先送，比想像中難。'}`,
      `難度：${d.level}｜送出紅黃傷患 ${d.sent} 名${d.good ? `，${d.died ? `死亡 ${d.died} 名` : '沒有人在等待中死亡'}` : ''}`,
      `這局的回饋：${d.title}`,
      '',
      '車一開走，救護員也跟著離開。換你來，會先送誰？',
      '免費、免安裝，一局約 5 分鐘：',
      d.site,
      '',
      `#${NAME} #後送官挑戰 #緊急救護 #EMS`,
    ],
    points: '分',
    invite: '換你來當後送官，一局約 5 分鐘',
    sent: (n, all) => `送出 ${n} / ${all}`, died: (n) => `死亡 ${n} 名`,
    plot: '現場還有幾台車，我在什麼時候送了誰',
    cards: { card: '成績卡', wait: '等到車了', fewest: '車最少時', done: '完成後送', end: '最後一秒' },
    title: '分享成績', making: '圖片製作中', back: '回檢討',
    failed: '這台裝置無法製作圖片，可能是記憶體不足。請關閉其他分頁後再試一次。',
    local: '圖片只在您的裝置上產生，不會自動上傳。',
    hold: '長按圖片，儲存到手機', choose: '選擇圖片',
    text: '貼文內容', textNote: '可以先修改。Facebook 不允許網頁代填貼文，請複製後自己貼上。',
    copy: '複製貼文', open: '開啟 Facebook',
    send: (n) => `分享 ${n} 張圖片`, save: (n) => `下載 ${n} 張圖片`, pickFirst: '請先選圖片',
    copied: '貼文已複製，到 Facebook 發文時貼上即可。',
    copyFailed: '這個瀏覽器無法自動複製，請長按上方文字，自行全選並複製。',
    sentCopied: '貼文已複製。在 Facebook 的貼文欄位長按貼上，就可以發布。',
    sentOnly: '請再按「複製貼文」，到 Facebook 貼上。',
    sendFailed: '無法開啟分享選單。請長按上方的圖片儲存，再到 Facebook 發文。',
    savedCopied: '圖片已下載，貼文也已複製。到 Facebook 發文時加入圖片並貼上文字。',
    savedOnly: '圖片已下載。請再按「複製貼文」，到 Facebook 貼上。',
  },

  // ---------------------------------------------------------------- 匿名成績統計的告知
  notice: {
    full: (cls) => `每局會匿名送出難度、分數、決策統計、使用的語言與這台裝置玩過的次數${cls ? `，以及課程代碼 ${cls}` : ''}，供教學檢討；不含姓名、帳號與裝置識別碼。`,
    brief: (cls) => `成績會匿名統計${cls ? `（課程代碼 ${cls}）` : ''}，不含姓名與帳號。`,
    off: '這台裝置的成績不會送出。', leave: '不參加', join: '改為參加',
  },

  // ---------------------------------------------------------------- 3D 現場的標示。街景與車輛維持中文，不在這裡
  scene: {
    mats: {
      red: ['紅區', '第一優先', '危急'], yellow: ['黃區', '第二優先', '緊急'], green: ['綠區', '第三優先', '輕傷'], black: ['黑區', '死亡', '不後送'],
    },
    transport: '後送組', triage: '檢傷站',
    board: '大量傷病患後送紀錄', boardCols: ['時間', '車號', '檢傷', '送往'],
  },

  error: {
    gl: '這台裝置的瀏覽器無法顯示 3D 畫面。請更新瀏覽器，或改用 Chrome、Safari、Edge 開啟。',
    three: '無法下載 3D 元件。請確認網路可連到 cdn.jsdelivr.net，再重新載入。',
    assets: '現場素材沒有下載完成，可能是網路中斷。請確認連線後重新載入。',
    reload: '重新載入',
  },
};
