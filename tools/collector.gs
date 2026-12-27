/**
 * 大量傷患後送訓練：匿名成績收件程式（Google Apps Script）
 *
 * 貼到您自己的 Google 試算表（擴充功能 → Apps Script），執行一次 setup，
 * 再部署為網頁應用程式。詳細步驟見 tools/成績收集設定步驟.md。
 * 下一行限制本程式只能存取這一份試算表，不能碰雲端硬碟的其他檔案。
 * @OnlyCurrentDoc
 */

const LEVELS = { easy: '簡單', medium: '中等', hard: '困難' };
const LANGS = { zh: '中文', en: '英文', ja: '日文', th: '泰文' };
const REASONS = ['格式不符', '數值不合理', '超過頻率', '已滿', '程式錯誤'];
const COLUMNS = {
  成績: ['時間', '難度', '總分', '等級', '重傷救治', '後送時機', '現場管理', '死亡人數', '過早送出的輕傷', '共乘車次', '車輛閒置秒數', '這台裝置第幾局', '這個難度第幾次', '課程代碼', '規則版本', '語言'],
  開始: ['時間', '難度', '這台裝置第幾局', '這個難度第幾次', '課程代碼', '規則版本', '語言'],
  拒收: ['日期'].concat(REASONS),
};
const REPORT = '分布';
const ALL = '全部';                                         // 「分布」B6 選單的第一項，與留白相同
const TEST = '測試';            // 本機試玩送來的資料，預設不列入統計

// 收件網址是公開的，以下限制用來避免被灌爆；「成績」與「開始」分開計算。
// 依 2026-12-24 的實際流量訂定：一天約 19,000 筆，最忙的一小時平均每分鐘約 20 筆
const MAX_ROWS = 200000;
const LIMITS = [[300, 60], [40000, 86400]];     // [最多幾筆, 幾秒內]
const FIRST_RULES = 'v2026.12.23';              // 開始收集成績時的規則版本，不會有更早的

// ---------------------------------------------------------------- 第一次使用或更新程式後執行
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setSpreadsheetTimeZone('Asia/Taipei');
  Object.keys(COLUMNS).forEach((name) => {
    const width = COLUMNS[name].length;
    let sh = ss.getSheetByName(name);
    if (!sh) {                                              // 已有資料就不動它
      sh = ss.insertSheet(name);
      sh.getRange(1, 1, 1, width).setValues([COLUMNS[name]]).setFontWeight('bold').setBackground('#e6eaee');
      sh.setFrozenRows(1);
      sh.getRange('A2:A').setNumberFormat(name === '拒收' ? 'yyyy/mm/dd' : 'yyyy/mm/dd hh:mm');
      sh.setColumnWidth(1, 140);
    }
    if (name !== '拒收') addLanguage(sh, width);
    // 試算表最多 1,000 萬格，右側空白的欄位也算在內，所以刪掉；您若在右側寫過東西就不刪
    const extra = sh.getMaxColumns() - width;
    if (extra > 0 && sh.getLastColumn() <= width) sh.deleteColumns(width + 1, extra);
  });
  buildReport(ss);
  const blank = ss.getSheets().find((sh) => /^(工作表1|Sheet1)$/.test(sh.getName()) && sh.getLastRow() === 0);
  if (blank) ss.deleteSheet(blank);                         // 只刪空白的預設工作表
}

// 2026-12-28 起多了「語言」欄。之前建立的工作表在這裡補上，舊資料都是中文版；右側若有您自己寫的欄位，會往右移，不會蓋掉
function addLanguage(sh, col) {
  if (sh.getMaxColumns() < col) sh.insertColumnsAfter(sh.getMaxColumns(), col - sh.getMaxColumns());
  const names = ['語言', ''].concat(Object.keys(LANGS).map((k) => LANGS[k]));
  const read = () => sh.getRange(1, col, Math.max(sh.getLastRow(), 1), 1).getValues().map(([v]) => v);
  if (read().some((v) => !names.includes(v))) sh.insertColumnAfter(col - 1);
  sh.getRange(1, col).setFontWeight('bold').setBackground('#e6eaee');
  const old = read();
  const full = old.map((v, i) => [i ? v || LANGS.zh : '語言']);
  if (full.some(([v], i) => v !== old[i])) sh.getRange(1, col, full.length, 1).setValues(full);
}

// ---------------------------------------------------------------- 收件
function doPost(e) {
  try {
    const row = readRow(parse((e && e.postData && e.postData.contents) || ''));
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(row.tab);
    if (!sh) throw new Error(`找不到「${row.tab}」工作表`);
    checkRoom(sh);
    sh.appendRow([new Date()].concat(row.cells));
    return reply('ok');
  } catch (err) {
    try { countRefusal(err); } catch (e2) { console.error(String(e2)); }
    return reply('ignored');
  }
}

// 用瀏覽器打開收件網址時顯示狀態，方便確認設定是否完成。任何人都看得到這一頁，所以只顯示用量比例
function doGet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const ready = ss && Object.keys(COLUMNS).every((name) => ss.getSheetByName(name));
  if (!ready) return reply('尚未完成設定：請回到 Apps Script 執行一次 setup。');
  const used = Math.max(...['成績', '開始'].map((name) => (ss.getSheetByName(name).getLastRow() - 1) / MAX_ROWS));
  if (used >= 1) return reply('資料已滿，目前不再收件。處理方式見設定步驟文件。');
  return reply(`成績收件服務運作正常。資料已使用 ${Math.floor(used * 100)}%${used >= 0.8 ? '，請儘快備份並清除舊資料' : ''}。`);
}

function reply(text) { return ContentService.createTextOutput(text); }

function refuse(reason) {
  const err = new Error(reason);
  err.reason = reason;
  throw err;
}

// 已滿或短時間內太多就不收。直接看「往前數第幾筆是何時寫入的」，不必另外計數
function checkRoom(sh) {
  const last = sh.getLastRow();
  if (last - 1 >= MAX_ROWS) refuse('已滿');
  LIMITS.forEach(([max, seconds]) => {
    if (last - 1 < max) return;
    const age = Date.now() - Number(sh.getRange(last - max + 1, 1).getValue());
    if (age < seconds * 1000) refuse('超過頻率');
  });
}

// 每天一列，只記各種原因的筆數，不記內容。大量湧入時寧可少算，也不要拖慢正常收件
function countRefusal(err) {
  const reason = REASONS.includes(err.reason) ? err.reason : '程式錯誤';
  if (reason === '程式錯誤') console.error(String(err));
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(200)) return;
  try {
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('拒收');
    if (!sh) return;
    const day = (d) => Utilities.formatDate(d, 'Asia/Taipei', 'yyyyMMdd');
    const now = new Date();
    let row = sh.getLastRow();
    if (row < 2 || day(new Date(sh.getRange(row, 1).getValue())) !== day(now)) {
      sh.appendRow([now].concat(REASONS.map(() => 0)));
      row = sh.getLastRow();
    }
    const cell = sh.getRange(row, 2 + REASONS.indexOf(reason));
    cell.setValue(Number(cell.getValue()) + 1);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}

function parse(raw) {
  if (!raw || raw.length > 1000) refuse('格式不符');
  try { return JSON.parse(raw); } catch (err) { return refuse('格式不符'); }
}

// 逐欄檢查，只收合理的數字與固定選項；不合格就整筆丟掉
function readRow(d) {
  if (!d || !Object.prototype.hasOwnProperty.call(LEVELS, d.level) || (d.k !== 'start' && d.k !== 'end')) refuse('格式不符');
  const int = (v, max) => {
    if (typeof v !== 'number' || v % 1 !== 0 || v < 0 || v > max) refuse('數值不合理');
    return v;
  };
  if (!isRules(d.v)) refuse('數值不合理');
  const lang = d.lang === undefined ? 'zh' : d.lang;                   // 只有中文版的時期沒有這一欄
  if (typeof lang !== 'string' || !Object.prototype.hasOwnProperty.call(LANGS, lang)) refuse('格式不符');
  // 只留文字、數字、底線與連字號。前面加單引號，讓試算表當成文字，不會變成日期或公式
  const cls = (typeof d.cls === 'string' ? d.cls : '').replace(/[^\p{L}\p{N}_-]/gu, '').replace(/^[-_]+/, '').slice(0, 20);
  const n = int(d.n, 9999);
  const nl = int(d.nl, 9999);
  if (nl > n || (n && !nl)) refuse('數值不合理');                       // 單一難度的次數不會多於總局數
  const tail = [n || '', nl || '', cls ? `'${cls}` : '', d.v, LANGS[lang]];          // 0 代表裝置無法記錄次數
  if (d.k === 'start') return { tab: '開始', cells: [LEVELS[d.level]].concat(tail) };

  const total = int(d.total, 100);
  const parts = [int(d.rescue, 50), int(d.timing, 30), int(d.scene, 20)];
  if (Math.abs(parts[0] + parts[1] + parts[2] - total) > 2) refuse('數值不合理');   // 分項加總與總分不符
  const grade = total >= 85 ? 'A' : total >= 70 ? 'B' : total >= 55 ? 'C' : 'D';    // 分界須與 js/scoring.js 相同
  if (d.grade !== grade) refuse('數值不合理');
  const facts = [int(d.died, 60), int(d.early, 60), int(d.shared, 200), int(d.idle, 3000)];
  return { tab: '成績', cells: [LEVELS[d.level], total, grade].concat(parts, facts, tail) };
}

// 規則版本是「v年.月.日」，同一天改第二次時可在後面加一個小寫英文字母；最多只能比今天晚一天
function isRules(v) {
  if (v === TEST) return true;
  if (typeof v !== 'string' || !/^v\d{4}\.\d{2}\.\d{2}[a-z]?$/.test(v)) return false;
  const tomorrow = Utilities.formatDate(new Date(Date.now() + 864e5), 'Asia/Taipei', "'v'yyyy.MM.dd");
  return v >= FIRST_RULES && v.slice(0, 11) <= tomorrow;
}

// ---------------------------------------------------------------- 分布圖
// 篩選條件：課程代碼 B3、只看第一次 B4、規則版本 B5、語言 B6。「<>#」代表全部都算（課程代碼不會有 #）
// level 是難度所在的儲存格；lang 是語言所在的儲存格，不填就依照 B6
function where(tab, level, lang) {
  const c = tab === '成績' ? { nl: 'M', cls: 'N', v: 'O', lang: 'P' } : { nl: 'D', cls: 'E', v: 'F', lang: 'G' };
  const r = (x) => `'${tab}'!$${x}$2:$${x}`;
  return `${r('B')},${level},${r(c.cls)},IF($B$3="","<>#",$B$3),${r(c.nl)},IF($B$4,1,"<>#"),${r(c.v)},IF($B$5="","<>${TEST}",$B$5),${r(c.lang)},${lang || `IF(OR($B$6="",$B$6="${ALL}"),"<>#",$B$6)`}`;
}

// 中位數沒有可以帶條件的函數，改用 FILTER；條件與上面相同
function median(col) {
  const r = (x) => `'成績'!$${x}$2:$${x}`;
  const picked = [`${r('B')}=${col}$8`, `($B$3="")+(${r('N')}=$B$3)>0`, `(NOT($B$4))+(${r('M')}=1)>0`,
    `($B$5="")*(${r('O')}<>"${TEST}")+(${r('O')}=$B$5)>0`, `($B$6="")+($B$6="${ALL}")+(${r('P')}=$B$6)>0`].join(',');
  return `=IFERROR(MEDIAN(FILTER(${r('C')},${picked})),"－")`;
}

const BINS = [[0, 39]].concat([40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90].map((a) => [a, a + 4]), [[95, 100]]);

function reportCells() {
  const count = (c, more) => `COUNTIFS(${where('成績', `${c}$8`)}${more || ''})`;
  const mean = (x, c) => `=IFERROR(AVERAGEIFS('成績'!$${x}$2:$${x},${where('成績', `${c}$8`)}),"－")`;
  const rows = [
    ['完成局數', (c) => `=${count(c)}`],
    ['開始局數', (c) => `=COUNTIFS(${where('開始', `${c}$8`)})`],
    ['完成比例', (c) => `=IFERROR(${c}9/${c}10,"－")`, '0%'],
    ['平均分數', (c) => mean('C', c), '0.0'],
    ['中位數', (c) => median(c), '0.0'],
    ['得 A 比例', (c) => `=IFERROR(${count(c, `,'成績'!$D$2:$D,"A"`)}/${c}$9,"－")`, '0%'],
    ['平均死亡人數', (c) => mean('H', c), '0.0'],
    ['平均過早送出的輕傷', (c) => mean('I', c), '0.0'],
    ['平均共乘車次', (c) => mean('J', c), '0.0'],
  ];
  const bins = BINS.map(([a, b]) => [a === 0 ? '未滿 40' : `${a}–${b}`,
    (c) => `=${count(c, `,'成績'!$C$2:$C,">=${a}",'成績'!$C$2:$C,"<=${b}"`)}`]);

  // 收件狀態：B 欄是成績、C 欄是開始
  const time = (c) => `'${c === 'B' ? '成績' : '開始'}'!$A$2:$A`;
  const usage = [
    ['目前筆數', (c) => `=COUNT(${time(c)})`, '#,##0'],
    ['上限', () => `=${MAX_ROWS}`, '#,##0'],
    ['已使用', (c) => `=${c}36/${c}37`, '0%'],
    ['最近 24 小時', (c) => `=COUNTIF(${time(c)},">="&(NOW()-1))`, '#,##0'],
    ['照此速度幾天後寫滿', (c) => `=IF(${c}39=0,"－",(${c}37-${c}36)/${c}39)`, '0.0'],
  ];
  // 拒收筆數：B 欄是最近 7 天、C 欄是累計
  const refused = REASONS.map((name, i) => {
    const r = `'拒收'!$${'BCDEF'[i]}$2:$${'BCDEF'[i]}`;
    return [name, (c) => (c === 'B' ? `=SUMIF('拒收'!$A$2:$A,">="&(TODAY()-6),${r})` : `=SUM(${r})`), '#,##0'];
  });

  // 四種語言對照：難度取自第 8 列、語言取自第 51 列的標題，不受 B6 影響
  const per = (name, f, format) => Object.keys(LEVELS).map((k, i) => [`${name}：${LEVELS[k]}`, (c) => f(c, `$${'BCD'[i]}$8`, `${c}${52 + i}`), format]);
  const both = (tab, c, level) => where(tab, level, `${c}$51`);
  const langs = [].concat(
    per('完成局數', (c, level) => `=COUNTIFS(${both('成績', c, level)})`, '#,##0'),
    per('完成比例', (c, level, done) => `=IFERROR(${done}/COUNTIFS(${both('開始', c, level)}),"－")`, '0%'),
    per('平均分數', (c, level) => `=IFERROR(AVERAGEIFS('成績'!$C$2:$C,${both('成績', c, level)}),"－")`, '0.0'),
    per('得 A 比例', (c, level, done) => `=IFERROR(COUNTIFS(${both('成績', c, level)},'成績'!$D$2:$D,"A")/${done},"－")`, '0%'),
  );
  return { rows, bins, usage, refused, langs };
}

const HEADLINE = '=IF(MAX(B38:C38)>=1,"注意：資料已滿，新成績不會寫入。處理方式見設定步驟文件。",'
  + 'IF(MAX(B38:C38)>=0.8,"注意：資料已用超過八成，請儘快備份並清除舊資料。",'
  + 'IF(B47>0,"注意：最近 7 天收件程式曾經出錯，請看第 47 列。",'
  + 'IF(B45>0,"注意：最近 7 天曾超過頻率上限，可能有人大量送資料，請看第 45 列。","收件狀態：正常"))))';

function buildReport(ss) {
  const old = ss.getSheetByName(REPORT);
  const sh = old || ss.insertSheet(REPORT, 0);
  const kept = old ? old.getRange('B3:B6').getValues() : [[''], [false], [''], ['']];      // 重跑 setup 時保留篩選條件
  sh.getCharts().forEach((c) => sh.removeChart(c));
  sh.clear();
  const { rows, bins, usage, refused, langs } = reportCells();
  const names = Object.keys(LEVELS).map((k) => LEVELS[k]);
  const langNames = Object.keys(LANGS).map((k) => LANGS[k]);
  const picks = [ALL].concat(langNames);

  sh.getRange('A1').setValue('大量傷患後送訓練：成績分布').setFontSize(14).setFontWeight('bold');
  sh.getRange('A2').setValue('修改黃底的四格即可篩選，數字與圖表會自動更新。四種語言對照在第 49 列。').setFontColor('#5a6570');
  sh.getRange('A3:A6').setValues([['課程代碼'], ['只看每個難度的第一次'], ['規則版本'], ['語言']]);
  sh.getRange('C3:C6').setValues([['留白代表全部'], ['排除反覆練習的影響'], ['留白代表全部（不含本機測試）'], ['點這一格，從選單選擇']]).setFontColor('#5a6570');
  sh.getRange('B3').setNumberFormat('@');
  sh.getRange('B5:B6').setNumberFormat('@');
  sh.getRange('B4').insertCheckboxes();
  sh.getRange('B6').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(picks, true).setAllowInvalid(false).build());
  sh.getRange('B3:B6').setValues([[kept[0][0]], [kept[1][0] === true], [kept[2][0]], [picks.includes(kept[3][0]) ? kept[3][0] : ALL]])
    .setBackground('#fff4cc').setHorizontalAlignment('center');
  sh.getRange('A7').setFormula(HEADLINE).setFontWeight('bold');

  const table = (top, title, heads, list) => {
    const cols = ['B', 'C', 'D', 'E'].slice(0, heads.length);
    sh.getRange(top, 1, 1, 1 + heads.length).setValues([[title].concat(heads)]).setFontWeight('bold').setBackground('#e6eaee');
    list.forEach(([label, f, format], i) => {
      sh.getRange(top + 1 + i, 1).setNumberFormat('@').setValue(label);
      cols.forEach((c, j) => sh.getRange(top + 1 + i, 2 + j).setFormula(f(c)).setNumberFormat(format || '0'));
    });
  };
  table(8, '項目', names, rows);
  table(20, '總分', names, bins);
  table(35, '收件狀態', ['成績', '開始'], usage);          // 移動這兩張表時，HEADLINE 與 usage 裡的列號要一起改
  table(42, '拒收筆數', ['最近 7 天', '累計'], refused);
  sh.getRange('A49').setValue('四種語言對照').setFontWeight('bold');
  sh.getRange('A50').setValue('也會依課程代碼、第一次與規則版本篩選，但不受「語言」那一格影響。').setFontColor('#5a6570');
  table(51, '項目', langNames, langs);                      // 移動這張表時，langs 裡的 51、52 要一起改
  sh.getRange('B8:D47').setHorizontalAlignment('right');
  sh.getRange('B51:E63').setHorizontalAlignment('right');
  sh.setColumnWidth(1, 170);
  sh.setColumnWidths(2, 4, 90);

  // 三個難度各一張圖、共用同一個顏色；等級分界為 55（C）、70（B）、85（A）
  names.forEach((name, i) => {
    sh.insertChart(sh.newChart().asColumnChart()
      .addRange(sh.getRange(20, 1, bins.length + 1, 1))
      .addRange(sh.getRange(20, 2 + i, bins.length + 1, 1))
      .setNumHeaders(1)
      .setPosition(1 + i * 14, 6, 0, 0)
      .setOption('title', `${name}：總分分布（55 分以上 C、70 分以上 B、85 分以上 A）`)
      .setOption('legend', { position: 'none' })
      .setOption('colors', ['#2f56a8'])
      .setOption('hAxis', { title: '總分' })
      .setOption('vAxis', { title: '局數', minValue: 0, format: '0' })
      .setOption('width', 640)
      .setOption('height', 270)
      .build());
  });
  ss.setActiveSheet(sh);
}
