// 資安與收件測試：以替身執行，不寫入真實試算表，也不送出成績。只用 Node 內建功能，不必安裝套件。
// 用法：node tools/test.mjs            改過程式後、上線前執行
//       node tools/test.mjs --online   另外連網檢查 three.js 的內容、已知漏洞與最新版本（每半年一次）
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const text = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const load = (f, tag = '') => import(pathToFileURL(path.join(ROOT, f)).href + tag);
const hash = (kind, data) => `${kind}-${crypto.createHash(kind).update(data).digest('base64')}`;

let passed = 0;
let failed = 0;
let inGroup = 0;
function check(name, got, want) {
  const [g, w] = [JSON.stringify(got), JSON.stringify(want)];
  if (g === w) { passed++; inGroup++; return; }
  failed++;
  console.log(`  ✗ ${name}\n      得到 ${g}\n      應為 ${w}`);
}
async function group(name, run) {
  const before = failed;
  inGroup = 0;
  try { await run(); } catch (e) { failed++; console.log(`  ✗ 測試中斷：${e.stack}`); }
  console.log(`${failed === before ? '✓' : '✗'} ${name}（通過 ${inGroup} 項${failed === before ? '' : `，不符 ${failed - before} 項`}）`);
}

// ---------------------------------------------------------------- 收件端替身
const SCRIPT = text('tools/collector.gs');
const NOON = Date.UTC(2026, 11, 24, 4, 0, 0);          // 台北時間 2026-12-24 12:00

// data、starts：事先已有幾筆很久以前的資料；missing：缺少的工作表
function collector({ data = 0, starts = 0, missing = [], locked = false, broken = false, blankTime = false, t = NOON } = {}) {
  const clock = { t };
  class FakeDate extends Date {
    constructor(...a) { if (a.length) super(...a); else super(clock.t); }
    static now() { return clock.t; }
  }
  const tab = (old) => ({
    rows: [],
    getLastRow() { return 1 + old + this.rows.length; },
    appendRow(r) { if (broken) throw new Error('Service error'); this.rows.push(r); },
    getRange(r, c) {
      const i = r - 2 - old;
      return {
        getValue: () => (i >= 0 ? this.rows[i][c - 1] : blankTime ? '' : new Date(t - 10 * 864e5)),
        setValue: (v) => { this.rows[i][c - 1] = v; },
      };
    },
  });
  const tabs = {};
  for (const [name, old] of [['成績', data], ['開始', starts], ['拒收', 0]]) if (!missing.includes(name)) tabs[name] = tab(old);
  const logs = [];
  const lock = { got: 0, freed: 0 };
  const ctx = {
    Date: FakeDate,
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: (n) => tabs[n] || null }), flush() {} },
    ContentService: { createTextOutput: (s) => s },
    LockService: { getScriptLock: () => ({ tryLock: () => { if (!locked) lock.got++; return !locked; }, releaseLock: () => { lock.freed++; } }) },
    Utilities: {
      formatDate: (d, timeZone, f) => {
        const [y, m, day] = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d).split('-');
        return f.replace("'v'", 'v').replace('yyyy', y).replace('MM', m).replace('dd', day);
      },
    },
    console: { error: (m) => logs.push(m) },
  };
  vm.createContext(ctx);
  vm.runInContext(SCRIPT, ctx);
  return {
    clock, tabs, logs, lock, status: () => ctx.doGet(), raw: ctx,
    post: (b) => ctx.doPost({ postData: { contents: typeof b === 'string' ? b : JSON.stringify(b) } }),
    refused: () => tabs['拒收'].rows.map((r) => r.slice(1).join()).join('｜'),
  };
}

const START = { k: 'start', level: 'easy', n: 1, nl: 1, cls: '', v: 'v2026.12.23' };
const END = { k: 'end', lang: 'en', level: 'hard', n: 3, nl: 1, total: 100, grade: 'A', rescue: 50, timing: 30, scene: 20, died: 0, early: 0, shared: 9, idle: 0, cls: 'EMT115A', v: 'v2026.12.23' };
const FORMAT = '1,0,0,0,0';          // 拒收原因：格式不符
const VALUE = '0,1,0,0,0';           // 拒收原因：數值不合理

await group('收件端：異常資料', () => {
  const accept = (name, body, cls = "'EMT115A") => {
    const c = collector();
    check(name, [c.post(body), c.tabs['成績'].rows.map((r) => r[13]).join(), c.refused()], ['ok', cls, '']);
  };
  const reject = (name, body, why) => {
    const c = collector();
    check(name, [c.post(body), c.tabs['成績'].rows.length + c.tabs['開始'].rows.length, c.refused()], ['ignored', 0, why]);
  };
  accept('正常成績', END);
  accept('課程代碼放公式', { ...END, cls: '=IMPORTXML("http://x")' }, "'IMPORTXMLhttpx");
  accept('課程代碼以 + 開頭', { ...END, cls: '+1+1' }, "'11");
  accept('課程代碼以 @ 開頭', { ...END, cls: '@SUM(1)' }, "'SUM1");
  accept('課程代碼以 tab 開頭', { ...END, cls: '\t=1' }, "'1");
  accept('課程代碼放 HTML', { ...END, cls: '<img onerror=1>' }, "'imgonerror1");
  accept('課程代碼為物件', { ...END, cls: { a: 1 } }, '');
  accept('規則版本為明天（時區差）', { ...END, v: 'v2026.12.25' });
  accept('同一天第二版規則', { ...END, v: 'v2026.12.23b' });
  accept('本機測試', { ...END, v: '測試' });
  accept('裝置無法記錄次數', { ...END, n: 0, nl: 0 });
  reject('規則版本放公式', { ...END, v: '=1+1' }, VALUE);
  reject('規則版本夾換行', { ...END, v: 'v2026.12.23\n=1' }, VALUE);
  reject('規則版本以換行結尾', { ...END, v: 'v2026.12.23\n' }, VALUE);
  reject('規則版本格式錯誤', { ...END, v: 'v9.9' }, VALUE);
  reject('規則版本太舊', { ...END, v: 'v2020.01.01' }, VALUE);
  reject('規則版本在未來', { ...END, v: 'v2026.12.26' }, VALUE);
  reject('規則版本為陣列', { ...END, v: ['v2026.12.23'] }, VALUE);
  reject('滿分卻是 D', { ...END, grade: 'D' }, VALUE);
  reject('等級為陣列', { ...END, grade: ['A'] }, VALUE);
  reject('總分 101', { ...END, total: 101 }, VALUE);
  reject('總分有小數', { ...END, total: 99.5 }, VALUE);
  reject('總分為字串', { ...END, total: '100' }, VALUE);
  reject('死亡人數為負', { ...END, died: -1 }, VALUE);
  reject('次數為無限大', JSON.stringify(END).replace('"n":3', '"n":1e400'), VALUE);
  reject('分項加總與總分不符', { ...END, rescue: 0 }, VALUE);
  reject('單一難度次數大於總次數', { ...END, n: 1, nl: 99 }, VALUE);
  reject('有總次數卻沒有難度次數', { ...END, n: 5, nl: 0 }, VALUE);
  reject('難度為 __proto__', '{"k":"start","level":"__proto__","n":1,"nl":1,"v":"v2026.12.23"}', FORMAT);
  reject('難度為 constructor', { ...END, level: 'constructor' }, FORMAT);
  reject('超過 1000 字', { ...END, x: 'a'.repeat(1000) }, FORMAT);
  reject('不是 JSON', 'abc', FORMAT);
  reject('內容為 null', 'null', FORMAT);
  reject('內容為數字', '5', FORMAT);
  reject('空白內容', '', FORMAT);
  reject('未知類型', { ...END, k: 'x' }, FORMAT);
  reject('類型為陣列', { ...END, k: ['end'] }, FORMAT);
  check('沒有傳入內容', collector().raw.doPost(), 'ignored');
  reject('語言不在清單內', { ...END, lang: 'fr' }, FORMAT);
  reject('語言為 __proto__', JSON.stringify(END).replace('"lang":"en"', '"lang":"__proto__"'), FORMAT);
  reject('語言為陣列', { ...END, lang: ['en'] }, FORMAT);
  reject('語言放公式', { ...END, lang: '=1+1' }, FORMAT);
  for (const [lang, name] of [['zh', '中文'], ['en', '英文'], ['ja', '日文'], ['th', '泰文'], [undefined, '中文']]) {
    const c = collector();
    c.post({ ...END, lang }); c.post({ ...START, lang });
    check(`語言 ${lang || '未填'}：寫在最後一欄`, [c.tabs['成績'].rows[0].length, c.tabs['成績'].rows[0][15], c.tabs['開始'].rows[0].length, c.tabs['開始'].rows[0][6]], [16, name, 7, name]);
  }
});

await group('收件端：頻率、容量與故障', () => {
  // 每隔 gap 毫秒送一筆，共 times 筆，回傳收下幾筆
  const flood = (c, times, gap) => { let ok = 0; for (let i = 0; i < times; i++) { c.clock.t += gap; ok += c.post(START) === 'ok'; } return ok; };
  let c = collector({ starts: 20000 });
  check('60 人在 3 秒內開始，全部收到', [flood(c, 60, 50), c.refused()], [60, '']);
  c = collector({ starts: 20000 });
  check('20 秒內送 1,000 筆，只收 300 筆', [flood(c, 1000, 20), c.refused(), c.lock.got === c.lock.freed], [300, '0,0,700,0,0', true]);
  check('「開始」被灌時，「成績」照收', c.post(END), 'ok');
  c.clock.t += 60000;
  check('一分鐘後恢復收件', c.post(START), 'ok');
  check('全新試算表的前 299 筆不受影響', flood(collector(), 299, 0), 299);
  check('一天最多收 40,000 筆', flood(collector(), 57000, 1500), 40000);
  check('一天 37,000 筆全部收到', flood(collector(), 37000, 2300), 37000);

  check('狀態：正常', collector({ data: 14317, starts: 19870 }).status(), '成績收件服務運作正常。資料已使用 9%。');
  check('狀態：八成', collector({ starts: 160000 }).status(), '成績收件服務運作正常。資料已使用 80%，請儘快備份並清除舊資料。');
  check('狀態：已滿', collector({ data: 200000 }).status(), '資料已滿，目前不再收件。處理方式見設定步驟文件。');
  check('狀態：未完成設定', collector({ missing: ['拒收'] }).status(), '尚未完成設定：請回到 Apps Script 執行一次 setup。');
  c = collector({ data: 199999 });
  check('最後一筆收下，下一筆拒收', [c.post(END), c.post(END), c.refused()], ['ok', 'ignored', '0,0,0,1,0']);

  c = collector({ missing: ['拒收'] });
  check('沒有「拒收」工作表仍可收件', [c.post(END), c.post('abc'), c.tabs['成績'].rows.length], ['ok', 'ignored', 1]);
  c = collector({ missing: ['成績'] });
  check('「成績」工作表遺失，記為程式錯誤', [c.post(END), c.refused(), c.logs.length], ['ignored', '0,0,0,0,1', 1]);
  c = collector({ broken: true });
  check('試算表故障時不中斷', [c.post(END), c.logs.length], ['ignored', 2]);
  c = collector({ locked: true });
  check('忙碌時寧可少算拒收筆數', [c.post('abc'), c.refused(), c.lock.freed], ['ignored', '', 0]);
  check('時間欄被清空時照常收件', collector({ data: 14317, blankTime: true }).post(END), 'ok');
  c = collector();
  c.post('abc'); c.post('abc'); c.clock.t += 12.5 * 36e5; c.post({ ...END, n: -1 });
  check('拒收依日期分列', c.refused(), '2,0,0,0,0｜0,1,0,0,0');
});

await group('收件端：重跑 setup 不動到資料', () => {
  // 記錄 setup 對試算表做的每個動作；tabs 為 [名稱, 已使用欄數, 最大欄數, 「語言」欄目前的內容（含標題）]
  let picked = '日文';                 // 「分布」B6 目前的內容
  const run = (...tabs) => {
    const log = [];
    const states = {};
    const chain = (name) => new Proxy(() => {}, {
      get: (_, k) => (...a) => {
        if (k === 'getValues') return [['EMT115A'], [true], ['v2026.12.23'], [picked]];
        log.push([name, k, a]);
        return chain(name);
      },
    });
    const sheet = ([name, used, max, cells = ['', '', '', '']]) => {
      const st = { used, max, cells };
      states[name] = st;
      return new Proxy({}, {
        get: (_, k) => (...a) => {
          if (k === 'getCharts') return [1, 2, 3];
          const known = { getName: name, getLastColumn: st.used, getMaxColumns: st.max, getLastRow: name === '工作表1' ? 0 : 4 };
          if (k in known) return known[k];
          log.push([name, k, a]);
          if (k === 'insertColumnsAfter') st.max += a[1];
          if (k === 'insertColumnAfter') { st.max += 1; st.used += 1; st.cells = ['', '', '', '']; }
          if (k === 'deleteColumns') st.max -= a[1];
          if (k === 'getRange' && a.length === 4 && a[0] === 1 && a[3] === 1) {              // 「語言」欄
            return { getValues: () => st.cells.map((v) => [v]), setValues: (v) => { st.cells = v.map((x) => x[0]); st.used = Math.max(st.used, a[1]); log.push([name, 'fill', [a[1]]]); } };
          }
          return chain(k === 'getRange' ? `${name}!${a.join()}` : name);
        },
      });
    };
    const list = tabs.map(sheet);
    const book = {
      setSpreadsheetTimeZone() {}, setActiveSheet() {}, getSheets: () => list,
      getSheetByName: (n) => list.find((s) => s.getName() === n) || null,
      insertSheet: (n) => { log.push([n, 'insertSheet', []]); list.push(sheet([n, 0, 26])); return list.at(-1); },
      deleteSheet: (s) => log.push([s.getName(), 'deleteSheet', []]),
    };
    const ctx = { SpreadsheetApp: { getActiveSpreadsheet: () => book, newDataValidation: () => chain('選單') } };
    vm.createContext(ctx);
    vm.runInContext(SCRIPT, ctx);
    ctx.setup();
    // 只列出會增刪內容的動作；「分布」本來就會重建，不必列
    const acts = log.filter(([n, k]) => !n.startsWith('分布') && /^(insert\w+|delete\w+|clear\w*|fill)$/.test(k)).map(([n, k, a]) => `${n} ${k} ${a.join()}`.trim());
    return { acts, kept: log.filter(([n, k]) => n === '分布!B3:B6' && k === 'setValues').map((x) => x[2][0]), states, log };
  };
  const zh = ['語言', '中文', '中文', '中文'];
  let r = run(['分布', 4, 26], ['成績', 15, 26], ['開始', 6, 26]);
  check('最早的試算表：補上「語言」與「拒收」，只刪右側空白欄', r.acts, ['成績 fill 16', '成績 deleteColumns 17,10', '開始 fill 7', '開始 deleteColumns 8,19', '拒收 insertSheet', '拒收 deleteColumns 7,20']);
  check('保留原本的篩選條件', r.kept, [[['EMT115A'], [true], ['v2026.12.23'], ['日文']]]);
  check('語言選單', r.log.find(([n, k]) => n === '選單' && k === 'requireValueInList')[2], [['全部', '中文', '英文', '日文', '泰文'], true]);
  const cells = r.log.filter(([n, k]) => n.startsWith('分布!') && k === 'setFormula').map(([n, , [f]]) => [n.slice(3), f]);
  check('公式沒有缺漏', cells.filter(([, f]) => /undefined|null|NaN/.test(f)), []);
  const compare = cells.filter(([n]) => Number(n.split(',')[0]) >= 52);
  check('四種語言對照：12 列 4 欄，不受 B6 影響', [compare.length, compare.some(([, f]) => f.includes('$B$6'))], [48, false]);
  for (const v of ['', 'English']) { picked = v; check(`語言是「${v}」時改為全部`, run(['分布', 4, 26]).kept[0][3], ['全部']); }
  picked = '日文';
  r = run(['分布', 4, 26], ['成績', 15, 15], ['開始', 6, 6], ['拒收', 6, 6]);
  check('目前線上的試算表：加一欄，舊資料補成中文', [r.acts, r.states['成績'].cells, r.states['開始'].cells], [['成績 insertColumnsAfter 15,1', '成績 fill 16', '開始 insertColumnsAfter 6,1', '開始 fill 7'], zh, zh]);
  check('重跑一次：沒有增刪', run(['分布', 4, 26], ['成績', 16, 16, zh], ['開始', 7, 7, zh], ['拒收', 6, 6]).acts, []);
  r = run(['分布', 4, 26], ['成績', 16, 16, ['', '', '英文', '日文']], ['開始', 7, 7, zh], ['拒收', 6, 6]);
  check('先部署、後執行 setup：保留已收到的語言', [r.acts, r.states['成績'].cells], [['成績 fill 16'], ['語言', '中文', '英文', '日文']]);
  r = run(['分布', 4, 26], ['成績', 18, 26, ['備註', '', '重考', '']], ['開始', 7, 7, zh], ['拒收', 6, 6]);
  check('右側有您的筆記時，往右移一欄，不覆蓋也不刪', [r.acts, r.states['成績'].cells], [['成績 insertColumnAfter 15', '成績 fill 16'], zh]);
  r = run(['分布', 4, 26], ['成績', 18, 26, ['', '', '重考', '']], ['開始', 7, 7, zh], ['拒收', 6, 6]);
  check('筆記沒有標題時也一樣', r.acts, ['成績 insertColumnAfter 15', '成績 fill 16']);
  check('全新試算表：只刪空白的預設工作表', run(['工作表1', 0, 26]).acts.filter((x) => x.includes('deleteSheet')), ['工作表1 deleteSheet']);
});

// ---------------------------------------------------------------- 遊戲送件程式的替身
const { LEVELS, RULES } = await load('js/levels.js');
const GAME = 'shengwenhou.github.io';
let visit = 0;

// 模擬在某個網址開啟遊戲；store 是瀏覽器裡已有的內容，傳入 null 代表瀏覽器不允許儲存
async function browser(host, search = '', store = {}) {
  const sent = [];
  const deny = () => { throw new Error('SecurityError'); };
  const put = (k, value) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  put('location', { hostname: host, search });
  put('localStorage', store
    ? { getItem: (k) => (Object.hasOwn(store, k) ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } }
    : { getItem: deny, setItem: deny });
  put('fetch', async (url, o) => { sent.push({ host: new URL(url).hostname, options: o, body: JSON.parse(o.body) }); });
  const { gameStarted, gameEnded } = await load('js/collect.js', `?${visit++}`);
  // 開始的資料會晚幾秒才送，測試時立即送出
  const start = (level) => { const wait = globalThis.setTimeout; globalThis.setTimeout = (f) => f(); try { gameStarted(level); } finally { globalThis.setTimeout = wait; } };
  return { sent, store, start, end: gameEnded };
}
const RESULT = { total: 100, grade: 'A', parts: { rescue: 50, timing: 30, scene: 20 }, died: 0, facts: { early: 0, shared: 9, idleSec: 0 } };
const RECORD = { at: 1766000000000, level: 'hard', levelName: '困難', theme: '車輛不足', total: 88, grade: 'A', parts: {}, bySev: {}, title: '標題', text: '說明', secs: 270, events: [], log: [] };

await group('送件端：只在該送的時候送、只送該送的欄位', async () => {
  const to = async (host, search, store) => {
    const b = await browser(host, search, store);
    b.start(LEVELS.hard); b.end(LEVELS.hard, RESULT);
    return b.sent.map((x) => `${x.host} ${x.body.v}`);
  };
  const google = (v) => [`script.google.com ${v}`, `script.google.com ${v}`];
  check('正式網址', await to(GAME), google(RULES));
  check('正式網址加上 ?collect=，不會改送到別處', await to(GAME, '?collect=https://evil.test/x'), google(RULES));
  check('選擇「不參加」，開始與結束都不送', await to(GAME, '', { mci3d_share: 'off' }), []);
  check('正式網址加上 ?debug=1，不送', await to(GAME, '?debug=1'), []);
  check('他人複製到自己的 github.io，不送', await to('someone-else.github.io'), []);
  check('未列入名單的網域，不送', await to('mci.example.org', '?collect=https://evil.test/x'), []);
  check('假冒內部網路的網域，不送', [await to('10.evil.com'), await to('10.0.0.67.evil.com')], [[], []]);
  check('本機與手機試玩標為「測試」', [await to('localhost'), await to('10.0.0.67')], [google('測試'), google('測試')]);
  check('?collect= 只在本機有效', await to('192.168.1.5', '?collect=https://stub.test/x'), ['stub.test 測試', 'stub.test 測試']);

  const b = await browser(GAME, '?class=EMT115A%3Cimg%3E');
  b.start(LEVELS.easy); b.end(LEVELS.easy, RESULT);
  check('課程代碼去除符號', b.sent.map((x) => x.body.cls), ['EMT115Aimg', 'EMT115Aimg']);
  check('開始時送出的欄位', Object.keys(b.sent[0].body), ['k', 'level', 'n', 'nl', 'cls', 'lang', 'v']);
  check('結束時送出的欄位', Object.keys(b.sent[1].body), ['k', 'level', 'n', 'nl', 'total', 'grade', 'rescue', 'timing', 'scene', 'died', 'early', 'shared', 'idle', 'cls', 'lang', 'v']);
  check('不帶登入資訊與來源網址', b.sent.map(({ options: o }) => [o.credentials, o.referrerPolicy]), [['omit', 'no-referrer'], ['omit', 'no-referrer']]);
});

await group('瀏覽器儲存內容損壞時仍可遊玩', async () => {
  const count = async (store) => { const b = await browser(GAME, '', store); b.start(LEVELS.hard); return [b.sent[0].body.n, b.sent[0].body.nl]; };
  check('沒有任何紀錄', await count({}), [1, 1]);
  check('瀏覽器不允許儲存', await count(null), [1, 1]);
  for (const v of ['{}', '5', 'null', '[null]', '{x']) check(`成績紀錄為 ${v}`, await count({ mci3d_records: v }), [1, 1]);
  for (const v of ['5', '[]', '{x', '{"hard":-9}', '{"hard":"9"}', '{"hard":1.5}']) check(`遊玩次數為 ${v}`, await count({ mci3d_plays: v }), [1, 1]);
  check('接續原本的次數', await count({ mci3d_plays: '{"easy":3,"hard":2}' }), [6, 3]);
  check('由舊成績接續次數', await count({ mci3d_records: JSON.stringify([RECORD, null, RECORD]) }), [3, 3]);

  const { loadRecords } = await load('js/debrief.js');
  const read = async (list) => { await browser(GAME, '', { mci3d_records: JSON.stringify(list) }); return loadRecords().length; };
  check('好壞混雜時只留下正常的紀錄', await read([RECORD, null, 5, { level: 'easy' }, RECORD]), 2);
  check('總分夾帶 HTML 的紀錄不採用', await read([{ ...RECORD, total: '<img src=x onerror=1>' }]), 0);
});

await group('真實規則引擎的成績不會被拒收', async () => {
  const { Sim } = await load('js/sim.js');
  const { score } = await load('js/scoring.js');
  const ready = (s, kinds) => kinds.flatMap((k) => s.onMat(k)).filter((p) => s.isReady(p));
  const bots = {
    重傷優先: (s) => ready(s, ['red', 'yellow', 'green'])[0],
    亂按: (s) => { const l = ready(s, ['black', 'green', 'yellow', 'red']); return l[Math.floor(l.length * ((s.t * 7) % 1))]; },
    什麼都不做: () => null,
  };
  // 用現在的時間：規則版本若忘了更新格式或寫成未來日期，這裡會被拒收
  const c = collector({ data: 14317, starts: 19870, t: Date.now() });
  const grades = new Set();
  const refused = [];
  let games = 0;
  for (const level of Object.values(LEVELS)) {
    for (const [name, bot] of Object.entries(bots)) {
      for (let seed = 1; seed <= 4; seed++) {
        const b = await browser(GAME, '?class=EMT115A');
        const s = new Sim(level, seed * 7919);
        b.start(level);
        for (let next = 1; !s.over;) {
          s.update(0.1);
          if (s.t < next) continue;
          const p = s.parked.length ? bot(s) : null;
          if (p) { s.dispatch(p.id, seed % 2 === 0); next = s.t + 2.2; }
        }
        const r = score(s);
        b.end(level, r);
        games++;
        grades.add(r.grade);
        for (const { body } of b.sent) { c.clock.t += 1000; if (c.post(body) !== 'ok') refused.push(`${level.key} ${name} ${JSON.stringify(body)}`); }
      }
    }
  }
  check('沒有被拒收的成績', refused, []);
  check('開始與成績都寫入', [c.tabs['開始'].rows.length, c.tabs['成績'].rows.length], [games, games]);
  check('四種等級都測到', [...grades].sort(), ['A', 'B', 'C', 'D']);
  const width = (name) => [...new Set(c.tabs[name].rows.map((r) => r.length))];
  check('欄數與標題相同', [width('成績'), width('開始')], [[16], [7]]);

  // 等級分界寫在兩個地方，改了一邊要記得改另一邊
  const cut = (src) => [...src.matchAll(/>= (\d+)(?: \?|\) grade =) '([ABC])'/g)].map((m) => m[2] + m[1]);
  check('等級分界與 js/scoring.js 相同', cut(SCRIPT), cut(text('js/scoring.js')));
});

await group('分享成績：截圖時機、說明文字與貼文', async () => {
  const { Sim } = await load('js/sim.js');
  const { score } = await load('js/scoring.js');
  const { Shutter, caption, postText, SITE } = await load('js/share.js');
  const bot = (s) => ['red', 'yellow', 'green'].flatMap((k) => s.onMat(k)).find((p) => s.isReady(p));
  // 以替身畫布跑完一局；look：畫面上看得到的車
  const play = (level, seed, pick, look) => {
    globalThis.document = { createElement: () => ({ getContext: () => ({ drawImage() {} }) }) };
    const s = new Sim(level, seed);
    const shutter = new Shutter(s);
    const taken = [];
    const step = () => { const key = shutter.due(0.05, () => look(s)); if (key) { shutter.take(key, { width: 8, height: 6 }, { top: 0, bottom: 0 }); taken.push({ key, t: s.t, view: shutter.view }); } };
    for (let next = 1; !s.over;) {
      s.update(0.05);
      const p = s.t >= next && s.parked.length ? pick(s) : null;
      if (p) { s.dispatch(p.id); next = s.t + 2.2; }
      step();
    }
    return { s, shutter, taken, step, r: score(s) };
  };
  const clear = () => ({ coming: 1, others: 0, boarding: 0 });

  const a = play(LEVELS.hard, 11, bot, clear);
  check('困難級：等到車與最後一秒都有留影', Object.keys(a.shutter.shots).sort(), ['end', 'wait']);
  const easy = [1, 2, 3, 4].map((seed) => play(LEVELS.easy, seed, bot, clear).shutter.shots.wait);
  check('還有車可派時，不能算「等到車」', [a.shutter.shots.wait, ...easy].filter((x) => x.view && x.cars).length, 0);
  check('時間到的那張在結束前 1 秒', Math.round(a.shutter.shots.end.t), 269);
  check('說明文字：畫面上沒有其他車', caption('wait', a.shutter.shots.wait)[0].endsWith('車全派出去了，終於等到一台'), true);

  // 畫面上其他車越少越優先：先看到 3 台，後來只剩 1 台，之後又變多
  let n = 0;
  const b = play(LEVELS.hard, 11, bot, () => { n++; return { coming: 1, others: n < 40 ? 3 : n < 80 ? 1 : 5, boarding: 0 }; });
  check('留下其他車最少的那一張', b.shutter.shots.wait.view.others, 1);
  check('說明文字：照畫面上的車數寫', caption('wait', b.shutter.shots.wait)[0].includes('1 台正要離開'), true);

  const c = play(LEVELS.easy, 3, () => null, clear);
  check('整局沒有派車：只留最後一秒', Object.keys(c.shutter.shots), ['end']);

  // 提早結束：先拍一張，等最後一批上車後再補拍一次，之後不再重拍
  let boarding = 3;
  const cover = (s) => { for (const p of s.onMat('black')) s.cover(p.id); return bot(s); };
  const d = play(LEVELS.easy, 3, cover, () => ({ coming: 0, others: 0, boarding }));
  check('這一局提早結束', d.s.t < 269, true);
  for (let i = 0; i < 40; i++) d.step();
  check('還在上車時照實說明', caption('end', d.shutter.shots.end)[1], '最後一批傷患正在上車');
  boarding = 0;
  for (let i = 0; i < 40; i++) d.step();
  check('全部上車後補拍', [caption('end', d.shutter.shots.end)[1], d.taken.filter((x) => x.key === 'end').length], ['紅黃綠都已離開現場', 2]);

  await browser(GAME, '?class=EMT115A');
  const good = postText(a.s, { ...a.r, grade: 'A', total: 90, died: 2 }, LEVELS.hard);
  const poor = postText(a.s, { ...a.r, grade: 'D', total: 30, died: 9 }, LEVELS.hard);
  check('貼文網址是正式網址，不帶課程代碼', [new URL(SITE).hostname, [good, poor].every((x) => x.includes(SITE) && !/class=|EMT115A/.test(x))], [GAME, true]);
  check('貼文帶入等級、分數與難度', ['A（90 分）', '難度：困難', '#大量傷患後送訓練'].filter((x) => !good.includes(x)), []);
  check('成績不理想時不提死亡人數', [good.includes('死亡 2 名'), poor.includes('死亡 9 名')], [true, false]);
  check('分享程式不對外連線，也不載入 Facebook 的程式', text('js/share.js').match(/\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|connect\.facebook|import\(/g), null);
});

await group('四種語言', async () => {
  const { build, LANGS } = await load('tools/pages.mjs');
  const { CALLSIGNS, NOTES } = await load('js/levels.js');
  const all = {};
  for (const k of LANGS) all[k] = (await load(`js/lang/${k}.js`)).default;

  // 結構：每一項的路徑、類型與參數個數都要與中文相同
  const shape = (o, at = '') => Object.entries(o).flatMap(([k, v]) => {
    const here = `${at}.${k}`;
    if (Array.isArray(v)) return [`${here}[${v.length}]`];
    if (v && typeof v === 'object') return shape(v, here);
    return [`${here}:${typeof v}${typeof v === 'function' ? v.length : ''}`];
  }).sort();
  const base = shape(all.zh);
  const other = LANGS.slice(1);
  for (const k of other) {
    const mine = shape(all[k]);
    // 函式少用幾個參數是允許的（例如英文的「即將進場」不分單複數），所以參數只檢查不能更多
    const bare = (x) => x.replace(/(function)\d/, '$1');
    const names = base.map(bare);
    check(`${k}：項目與中文相同`, [names.filter((x) => !mine.map(bare).includes(x)), mine.map(bare).filter((x) => !names.includes(x))], [[], []]);
  }
  const strings = (o) => (typeof o === 'string' ? [o] : typeof o === 'function' ? [o.toString()] : Object.values(o).flatMap(strings));
  for (const k of ['en', 'th']) check(`${k}：沒有漏翻的中文`, strings(all[k]).filter((x) => /[\u3400-\u9fff]/.test(x)), []);
  check('英文沒有容易誤讀的說法（種族、未成年）', strings(all.en).filter((x) => /\b(black|minor) patients?\b|\ba black\b|\bblacks\b/i.test(x)), []);
  check('日文沒有中文專用字', strings(all.ja).filter((x) => /[傷]患|救護車|檢傷|後送|處置|沒有|這/.test(x)), []);
  check('沒有空白的文字', LANGS.map((k) => shape(all[k]).length && Object.entries(all[k].page).filter(([n, v]) => v === '' && !['origin', 'carUnit'].includes(n)).map(([n]) => n)), LANGS.map(() => []));

  const codes = [...Object.values(NOTES).flat(), 'raised', 'worsened', 'died'].sort();
  check('傷情代碼都有敘述', LANGS.filter((k) => JSON.stringify(Object.keys(all[k].notes).sort()) !== JSON.stringify(codes)), []);
  check('英文與泰文的呼號都有拼音', ['en', 'th'].flatMap((k) => CALLSIGNS.map(all[k].car)).filter((x) => !/^[A-Z][a-z]+ 91$/.test(x)), []);

  // 每種檢討都實際產生一次
  const why = { n: 2, at: '1:00', t: '2:00', car: '中正91', sev: 'red', minor: true, died: true, all: 5, grade: 'B' };
  const words = (k) => Object.values(all[k].insight).flatMap((f) => { const x = f(why); return [x, all[k].gradeA(...x, true), all[k].gradeB(...x)]; });
  check('檢討文字完整', LANGS.filter((k) => words(k).some((x) => x.length !== 2 || x.some((v) => typeof v !== 'string' || !v || /undefined|NaN|\[object/.test(v)))), []);

  // 2026-12-28 以前的紀錄只有中文句子，要能還原成代碼。以下句子取自當時上線的版本，不要跟著 zh.js 修改
  const { oldWhy } = await load('js/lang/old.js');
  const took = '1:05 派「中正91」載走 2 名輕傷傷患。1:30 有紅色傷患可以送了，現場卻沒有車，這台車還沒回來。';
  const old = [
    ['B', '大致掌握，但輕傷太早占走了車', `${took}這名傷患後來在等待中死亡。全場共有 5 名輕傷在沒有餘裕時送出。`, { id: 'taken', minor: true, at: '1:05', car: '中正91', n: 2, t: '1:30', sev: 'red', died: true, all: 5, grade: 'B' }],
    ['C', '黑色占走了車', '0:20 派「中正91」載走一名黑色傷患。0:40 有黃色傷患可以送了，現場卻沒有車，這台車還沒回來。', { id: 'taken', minor: false, at: '0:20', car: '中正91', n: 1, t: '0:40', sev: 'yellow', died: false, all: 0 }],
    ['B', '大致掌握，但車輛閒置，輕傷卻還在等', '現場有餘裕的車，累計 95 秒沒有拿來送輕傷。輕傷留在現場同樣占用救護員，車多時就該跟著送。', { id: 'idle', n: 95, grade: 'B' }],
    ['A', '現場救護能量掌握得當', '紅黃都送出了。最值得改進的一點，黑色傷患尚未處理：還有 3 名黑色傷患沒有覆蓋並交給警方。', { id: 'uncovered', n: 3, grade: 'A', allSent: true }],
    ['D', '輕傷送得太早', '有 4 名輕傷是在現場沒有餘裕時送出的。這次沒有直接造成紅黃傷患等車，但下一次未必這麼幸運。', { id: 'rushed', n: 4 }],
    ['C', '黑色不需要救護車', '有 2 台次的救護車載了黑色傷患。這些車次原本可以留給紅色與黃色。', { id: 'waste', n: 2 }],
    ['C', '紅色可以更快送出', '紅色處置完成、現場也有車，合計仍多等了 164 秒。傷患頭上出現勾號，就代表可以送。', { id: 'slowRed', n: 164 }],
    ['C', '先紅後黃', '有 3 次把車給了黃色，當時還有紅色在等車。', { id: 'order', n: 3 }],
    ['B', '後送時機大致正確，但還有重傷留在現場', '結束時仍有 2 名紅黃傷患沒有送出。紅黃處置完成後，要最先使用現場的車。', { id: 'remain', n: 2 }],
    ['A', '現場救護能量掌握得當', '有 1 名傷患在照顧下仍然惡化死亡，當時沒有機會送走，不扣分。檢傷結果會變，持續重新評估才能及早發現。', { id: 'spared', n: 1 }],
    ['B', '後送時機大致正確，但仍有人沒等到車', '盡早送出已處置完成的紅色，並注意現場救護員是否足夠照顧其他人。', { id: 'died' }],
    ['A', '現場救護能量掌握得當', '紅黃都及時送出，輕傷則在車輛有餘裕時才送。', { id: 'perfect' }],
    ['A', '標題', '說明', null],
  ];
  const sorted = (o) => o && Object.fromEntries(Object.entries(o).sort());
  for (const [grade, title, text, want] of old) check(`舊紀錄可以換成其他語言：${title}`, sorted(oldWhy({ grade, title, text })), sorted(want));

  // 網頁
  const pages = await build();
  check('網頁與 tools/page.html、語言檔同步（不符時執行 node tools/pages.mjs）', pages.filter(({ file, html }) => !fs.existsSync(path.join(ROOT, file)) || text(file) !== html).map((x) => x.file), []);
  const part = (re) => new Set(pages.map(({ html }) => JSON.stringify(html.match(re)))).size;
  check('四頁的安全政策、元件核對碼與按鈕編號相同', [part(/Content-Security-Policy" content="[^"]+"/), part(/<script type="importmap">[\s\S]*?<\/script>/), part(/ id="[^"]+"/g)], [1, 1, 1]);
  check('四頁互相連結', pages.map(({ file, html }) => {
    const at = new URL(file.replace('index.html', ''), 'https://x.test/');
    return [...html.match(/<nav id="langs"[\s\S]*?<\/nav>/)[0].matchAll(/href="([^"]+)"/g)].map((m) => new URL(m[1], at).pathname).join();
  }), ['/en/,/ja/,/th/', '/,/ja/,/th/', '/,/en/,/th/', '/,/en/,/ja/']);
  check('預覽圖都在', LANGS.filter((k) => !fs.existsSync(path.join(ROOT, 'assets', all[k].image))), []);
  const css = text('css/game.css');
  check('滑過的樣式只給滑鼠用（手機點過後會殘留，看起來像不能按）', (css.match(/:hover/g) || []).length - (css.match(/@media \(hover: hover\) \{ [^{}]*:hover[^{}]*\{/g) || []).length, 1);     // 1 是說明文字
  check('樣式表的字型與語言檔相同', LANGS.filter((k) => !css.includes(`--font: ${all[k].font};`)), []);
  check('程式裡沒有寫死的中文', ['main', 'debrief', 'share', 'stage', 'collect', 'sim'].filter((f) => text(`js/${f}.js`).split('\n')
    .some((l) => /[\u3400-\u9fff]/.test(l.replace(/(^|\s)\/\/.*$/, '').replace(/\/\*.*?\*\//g, '').replace(/new Error\('[^']*'\)|'測試'/g, '')))), []);
});

const PAGE = text('index.html');
const [, V] = text('js/three.js').match(/const V = '([\d.]+)'/);
const SOURCES = [...text('js/three.js').matchAll(/`(https:[^`]+)`/g)].map((m) => m[1].replace('${V}', V));
const MAP = PAGE.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1];
const PINNED = JSON.parse(MAP).integrity;

await group('網頁安全設定', () => {
  const policy = {};
  for (const part of PAGE.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1].split(';')) {
    const [name, ...values] = part.trim().split(/\s+/);
    policy[name] = values;
  }
  check('預設全部禁止', ['default-src', 'object-src', 'base-uri', 'form-action'].map((k) => policy[k]?.join()), ["'none'", "'none'", "'none'", "'none'"]);
  check('程式來源沒有放寬', policy['script-src'], ["'self'", `'${hash('sha256', MAP)}'`, ...SOURCES]);
  check('three.js 每個來源都有核對碼', Object.keys(PINNED), SOURCES);
  check('各來源的核對碼相同', [new Set(Object.values(PINNED)).size, /^sha384-[\w+/]{64}$/.test(PINNED[SOURCES[0]])], [1, true]);
  check('安全政策寫在所有程式之前', PAGE.indexOf('Content-Security-Policy') < PAGE.indexOf('<script'), true);
  check('網頁裡沒有其他內嵌程式', [(PAGE.match(/<script(?![^>]*\bsrc=)/g) || []).length, (PAGE.match(/<[^>]+\son\w+=/g) || []).length], [1, 0]);
  const collect = new URL(text('js/collect.js').match(/COLLECT_URL = '([^']+)'/)[1]);
  check('收件網址在允許連線的名單內', policy['connect-src'].includes(collect.origin), true);
  const css = [...PAGE.matchAll(/<link href="(https:[^"]+)" rel="stylesheet"/g)].map((m) => new URL(m[1]).origin);
  check('外部樣式都在名單內', css.filter((o) => !policy['style-src'].includes(o)), []);

  // 以下只比對程式文字，防止不小心刪掉；實際畫面仍要用瀏覽器確認
  const main = text('js/main.js');
  check('紀錄以純文字顯示', ['${esc(T.recordTitle(v.level, r.grade, r.total))}', '${esc(T.recordLine(recordDay(r), v.title))}'].filter((x) => !main.includes(x)), []);
  check('紀錄沒有其他顯示方式', (main.match(/\$\{[rv]\.\w+/g) || []), []);
  check('難度參數只接受有效值', main.includes("Object.hasOwn(LEVELS, query.get('level'))"), true);
});

await group('公開的檔案不含私人資料', () => {
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
    .split('\0').filter((f) => f && fs.existsSync(path.join(ROOT, f)));
  check('資安報告、個人設定與環境檔沒有列入', files.filter((f) => /(^|\/)(SECURITY_|settings\.local\.json|\.env)/i.test(f)), []);
  const secrets = {
    信箱: /[\w.%+-]+@[a-z\d-]+(\.[a-z\d-]+)*\.[a-z]{2,}/i,
    試算表網址: /docs\.google\.com\/spreadsheets\/d\/[\w-]{20,}/,
    金鑰: /gh[pousr]_\w{20,}|github_pat_\w{20,}|AIza[\w-]{30,}|sk-[\w-]{20,}|BEGIN [A-Z ]*PRIVATE KEY/,
    個人資料夾路徑: /\/Users\/\w+/,
  };
  const found = [];
  for (const f of files.filter((x) => !/\.(jpg|jpeg|png|webp|glb|bin|mp3|m4a|ogg|wav|woff2?)$/i.test(x))) {
    for (const [what, re] of Object.entries(secrets)) if (re.test(text(f))) found.push(`${f}：${what}`);
  }
  check('沒有信箱、金鑰、試算表網址或個人路徑', found, []);
});

await group('試玩伺服器', async () => {
  const python = ['/opt/homebrew/bin/python3', '/usr/local/bin/python3'].find((p) => fs.existsSync(p)) || 'python3';
  const port = await new Promise((done) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => done(p)); }); });
  const server = spawn(python, [path.join(ROOT, 'server.py'), String(port)], { stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    await new Promise((done, fail) => { server.stdout.once('data', done); server.once('error', fail); server.once('exit', () => fail(new Error('伺服器沒有啟動'))); });
    // 直接送出原始路徑；fetch 會先整理 ..，測不到繞過的寫法
    const get = (url, host = '127.0.0.1') => new Promise((done) => {
      http.get({ host, port, path: url, timeout: 3000 }, (res) => { res.resume(); done(res.statusCode); })
        .on('timeout', function stop() { this.destroy(); }).on('error', () => done('連不上'));
    });
    check('遊戲檔案可以開啟', [await get('/'), await get('/js/main.js')], [200, 200]);
    for (const p of ['/.gitignore', '/%2egitignore', '/js/../.gitignore', '/js/%2e%2e/.gitignore', '/.git/HEAD', '/.claude/launch.json', '/SECURITY_AUDIT.md', '/security_audit.md', '/js/']) {
      check(`不提供 ${p}`, await get(p), 404);
    }
    const lan = Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal);
    if (lan) check('預設模式下，其他裝置連不進來', await get('/', lan.address), '連不上');
  } finally { server.kill(); }
});

if (process.argv.includes('--online')) {
  const https = await import('node:https');               // 前面的測試換掉了 fetch，這裡改用 https 模組
  const request = (url, body) => new Promise((done, fail) => {
    const q = https.request(url, { method: body ? 'POST' : 'GET', timeout: 20000 }, (res) => {
      const parts = [];
      res.on('data', (d) => parts.push(d)).on('end', () => (res.statusCode === 200 ? done(Buffer.concat(parts)) : fail(new Error(`${url} 回應 ${res.statusCode}`))));
    });
    q.on('timeout', () => q.destroy(new Error(`${url} 逾時`))).on('error', fail).end(body);
  });
  await group('連網檢查：three.js', async () => {
    for (const url of SOURCES) check(`${new URL(url).host} 的內容與核對碼相符`, hash('sha384', await request(url)), PINNED[url]);
    const bugs = async (version) => (JSON.parse(await request('https://api.osv.dev/v1/query', JSON.stringify({ package: { name: 'three', ecosystem: 'npm' }, version }))).vulns || []).map((x) => x.id);
    check('查詢方式有效（舊版 0.120.0 應查得到漏洞）', (await bugs('0.120.0')).length > 0, true);
    check(`目前使用的 ${V} 沒有已知漏洞`, await bugs(V), []);
    console.log(`  目前使用 ${V}，最新版為 ${JSON.parse(await request('https://registry.npmjs.org/three/latest')).version}。沒有漏洞時不需要為了版本新而升級。`);
  });
}

console.log(failed ? `\n有 ${failed} 項不符，請先處理再上線。` : `\n全部通過，共 ${passed} 項。`);
process.exitCode = failed ? 1 : 0;
