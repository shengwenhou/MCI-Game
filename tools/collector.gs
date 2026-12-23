/**
 * 大量傷患後送訓練：匿名成績收件程式（Google Apps Script）
 *
 * 貼到您自己的 Google 試算表（擴充功能 → Apps Script），執行一次 setup，
 * 再部署為網頁應用程式。詳細步驟見 tools/成績收集設定步驟.md。
 * 下一行限制本程式只能存取這一份試算表，不能碰雲端硬碟的其他檔案。
 * @OnlyCurrentDoc
 */

const LEVELS = { easy: '簡單', medium: '中等', hard: '困難' };
const COLUMNS = {
  成績: ['時間', '難度', '總分', '等級', '重傷救治', '後送時機', '現場管理', '死亡人數', '過早送出的輕傷', '共乘車次', '車輛閒置秒數', '這台裝置第幾局', '這個難度第幾次', '課程代碼', '規則版本'],
  開始: ['時間', '難度', '這台裝置第幾局', '這個難度第幾次', '課程代碼', '規則版本'],
};
const REPORT = '分布';
const TEST = '測試';            // 本機試玩送來的資料，預設不列入統計
const MAX_ROWS = 50000;         // 收件網址是公開的，設上限避免被灌爆

// ---------------------------------------------------------------- 第一次使用時執行
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setSpreadsheetTimeZone('Asia/Taipei');
  Object.keys(COLUMNS).forEach((name) => {
    if (ss.getSheetByName(name)) return;                    // 已有資料就不動它
    const sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, COLUMNS[name].length).setValues([COLUMNS[name]]).setFontWeight('bold').setBackground('#e6eaee');
    sh.setFrozenRows(1);
    sh.getRange('A2:A').setNumberFormat('yyyy/mm/dd hh:mm');
    sh.setColumnWidth(1, 140);
  });
  buildReport(ss);
  const blank = ss.getSheets().find((sh) => /^(工作表1|Sheet1)$/.test(sh.getName()) && sh.getLastRow() === 0);
  if (blank) ss.deleteSheet(blank);                         // 只刪空白的預設工作表
}

// ---------------------------------------------------------------- 收件
function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) || '';
    if (!raw || raw.length > 1000) return reply('ignored');
    const row = readRow(JSON.parse(raw));
    if (!row) return reply('ignored');
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(row.tab);
    if (!sh || sh.getLastRow() > MAX_ROWS) return reply('ignored');
    sh.appendRow([new Date()].concat(row.cells));
    return reply('ok');
  } catch (err) {
    return reply('ignored');
  }
}

// 用瀏覽器打開收件網址時顯示狀態，方便確認設定是否完成
function doGet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const ready = ss && Object.keys(COLUMNS).every((name) => ss.getSheetByName(name));
  return reply(ready ? '成績收件服務運作正常。' : '尚未完成設定：請回到 Apps Script 執行一次 setup。');
}

function reply(text) { return ContentService.createTextOutput(text); }

// 逐欄檢查，只收合理的數字與固定選項；不合格就整筆丟掉
function readRow(d) {
  if (!d || !Object.prototype.hasOwnProperty.call(LEVELS, d.level)) return null;
  const int = (v, max) => { if (typeof v !== 'number' || v % 1 !== 0 || v < 0 || v > max) throw new Error('數值不合理'); return v; };
  if (!/^(v[0-9.]{1,14}|測試)$/.test(d.v)) return null;
  // 只留文字、數字、底線與連字號。前面加單引號，讓試算表當成文字，不會變成日期或公式
  const cls = String(d.cls || '').replace(/[^\p{L}\p{N}_-]/gu, '').replace(/^[-_]+/, '').slice(0, 20);
  const n = int(d.n, 9999);
  const nl = int(d.nl, 9999);
  const tail = [n || '', nl || '', cls ? `'${cls}` : '', d.v];         // 0 代表裝置無法記錄次數
  if (d.k === 'start') return { tab: '開始', cells: [LEVELS[d.level]].concat(tail) };
  if (d.k !== 'end' || !/^[ABCD]$/.test(d.grade)) return null;
  const total = int(d.total, 100);
  const parts = [int(d.rescue, 50), int(d.timing, 30), int(d.scene, 20)];
  if (Math.abs(parts[0] + parts[1] + parts[2] - total) > 2) return null;   // 分項加總與總分不符
  return { tab: '成績', cells: [LEVELS[d.level], total, d.grade].concat(parts, [int(d.died, 60), int(d.early, 60), int(d.shared, 200), int(d.idle, 3000)], tail) };
}

// ---------------------------------------------------------------- 分布圖
// 篩選條件：課程代碼 B3、只看第一次 B4、規則版本 B5
function mask(tab, col, extra) {
  const c = tab === '成績' ? { nl: 'M', cls: 'N', v: 'O' } : { nl: 'D', cls: 'E', v: 'F' };
  const r = (x) => `'${tab}'!$${x}$2:$${x}`;
  return [`(${r('B')}=${col}$8)`, `(($B$3="")+(${r(c.cls)}=$B$3)>0)`, `((NOT($B$4))+(${r(c.nl)}=1)>0)`,
    `(($B$5="")*(${r(c.v)}<>"${TEST}")+(${r(c.v)}=$B$5)>0)`].concat(extra || []).join('*');
}

const BINS = [[0, 39]].concat([40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90].map((a) => [a, a + 4]), [[95, 100]]);

function reportCells() {
  const mean = (x, col) => `=IFERROR(SUMPRODUCT(${mask('成績', col)}*'成績'!$${x}$2:$${x})/${col}$9,"－")`;
  const rows = [
    ['完成局數', (c) => `=SUMPRODUCT(${mask('成績', c)}*1)`],
    ['開始局數', (c) => `=SUMPRODUCT(${mask('開始', c)}*1)`],
    ['完成比例', (c) => `=IFERROR(${c}9/${c}10,"－")`, '0%'],
    ['平均分數', (c) => mean('C', c), '0.0'],
    ['中位數', (c) => `=IFERROR(MEDIAN(FILTER('成績'!$C$2:$C,${mask('成績', c)}>0)),"－")`, '0.0'],
    ['得 A 比例', (c) => `=IFERROR(SUMPRODUCT(${mask('成績', c, [`('成績'!$D$2:$D="A")`])})/${c}$9,"－")`, '0%'],
    ['平均死亡人數', (c) => mean('H', c), '0.0'],
    ['平均過早送出的輕傷', (c) => mean('I', c), '0.0'],
    ['平均共乘車次', (c) => mean('J', c), '0.0'],
  ];
  const bins = BINS.map(([a, b]) => [a === 0 ? '未滿 40' : `${a}–${b}`,
    (c) => `=SUMPRODUCT(${mask('成績', c, [`('成績'!$C$2:$C>=${a})`, `('成績'!$C$2:$C<=${b})`])})`]);
  return { rows, bins };
}

function buildReport(ss) {
  const old = ss.getSheetByName(REPORT);
  const sh = old || ss.insertSheet(REPORT, 0);
  sh.getCharts().forEach((c) => sh.removeChart(c));
  sh.clear();
  const { rows, bins } = reportCells();
  const cols = ['B', 'C', 'D'];
  const names = Object.keys(LEVELS).map((k) => LEVELS[k]);

  sh.getRange('A1').setValue('大量傷患後送訓練：成績分布').setFontSize(14).setFontWeight('bold');
  sh.getRange('A2').setValue('修改黃底的三格即可篩選，數字與圖表會自動更新。').setFontColor('#5a6570');
  sh.getRange('A3:A5').setValues([['課程代碼'], ['只看每個難度的第一次'], ['規則版本']]);
  sh.getRange('C3:C5').setValues([['留白代表全部'], ['排除反覆練習的影響'], ['留白代表全部（不含本機測試）']]).setFontColor('#5a6570');
  sh.getRange('B3').setNumberFormat('@');
  sh.getRange('B5').setNumberFormat('@');
  sh.getRange('B4').insertCheckboxes();
  sh.getRange('B3:B5').setBackground('#fff4cc').setHorizontalAlignment('center');

  const table = (top, title, list) => {
    sh.getRange(top, 1, 1, 4).setValues([[title].concat(names)]).setFontWeight('bold').setBackground('#e6eaee');
    list.forEach(([label, f, format], i) => {
      sh.getRange(top + 1 + i, 1).setNumberFormat('@').setValue(label);
      cols.forEach((c, j) => sh.getRange(top + 1 + i, 2 + j).setFormula(f(c)).setNumberFormat(format || '0'));
    });
  };
  table(8, '項目', rows);
  table(20, '總分', bins);
  sh.getRange('B8:D33').setHorizontalAlignment('right');
  sh.setColumnWidth(1, 170);
  sh.setColumnWidths(2, 3, 90);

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
