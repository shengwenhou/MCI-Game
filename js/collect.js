// 匿名成績統計：把每局的難度、分數與決策數字送到後送官教學用的 Google 試算表。
// 不送姓名、帳號、裝置識別碼；玩家可在說明頁或成績紀錄頁關閉。收件程式見 tools/collector.gs。
import { LEVELS, RULES } from './levels.js';
import { loadRecords } from './debrief.js';

// 收件網址（Apps Script 部署後取得）；留白就完全不啟用
const COLLECT_URL = 'https://script.google.com/macros/s/AKfycbzF9sslAp-GcsS10ZL-aJ62wqf3a0jf-LLYL0gkAPVdvtlQaCGasSluYI9CLhEk9iek/exec';

const query = new URLSearchParams(location.search);
// 正式網址；日後改用其他網域時要加在這裡，否則不會送出成績
const OFFICIAL = ['shengwenhou.github.io'].includes(location.hostname);
// 本機與區域網路試玩的資料標為「測試」，不列入統計
const LOCAL = /^(localhost|\[::1\]|127(\.\d+){3}|10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2})$/.test(location.hostname);
const url = (LOCAL && query.get('collect')) || COLLECT_URL;      // ?collect= 只在本機有效，供測試用
const active = !!url && (OFFICIAL || LOCAL) && (!query.has('debug') || (LOCAL && query.has('collect')));
// 課程代碼：網址加上 ?class=代碼，只留文字、數字、底線與連字號
const cls = (query.get('class') || '').replace(/[^\p{L}\p{N}_-]/gu, '').replace(/^[-_]+/, '').slice(0, 20);

const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* 無痕模式不儲存 */ } };
const joined = () => read('mci3d_share') !== 'off';

let now = { n: 0, nl: 0 };          // 這一局是這台裝置的第幾局、這個難度的第幾次

function send(data) {
  if (!active || !joined()) return;
  // 不帶 Google 登入資訊；送不出去也不影響遊戲
  fetch(url, {
    method: 'POST', mode: 'no-cors', credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: true,
    body: JSON.stringify({ ...data, cls, v: LOCAL ? '測試' : RULES }),
  }).catch(() => {});
}

export function gameStarted(level) {
  let saved;
  try { saved = JSON.parse(read('mci3d_plays')); } catch { /* 內容壞了就重算 */ }
  const plays = {};
  // 舊玩家沒有次數紀錄：從已有的成績接著算，才不會誤認成第一次
  const past = saved && typeof saved === 'object' ? null : loadRecords();
  for (const k of Object.keys(LEVELS)) {
    const v = past ? past.filter((r) => r.level === k).length : saved[k];
    plays[k] = Number.isInteger(v) && v > 0 ? v : 0;
  }
  plays[level.key]++;
  write('mci3d_plays', JSON.stringify(plays));
  now = { n: Object.values(plays).reduce((a, b) => a + b, 0), nl: plays[level.key] };
  const data = { k: 'start', level: level.key, ...now };
  setTimeout(() => send(data), Math.random() * 3000);      // 全班同時按開始時，稍微錯開
}

export function gameEnded(level, r) {
  send({
    k: 'end', level: level.key, ...now, total: r.total, grade: r.grade, ...r.parts,
    died: r.died, early: r.facts.early, shared: r.facts.shared, idle: r.facts.idleSec,
  });
}

// 告知與關閉選項；沒有啟用收件時不顯示
export function bindNotice() {
  const notes = [...document.querySelectorAll('[data-share]')];
  const draw = () => {
    for (const el of notes) {
      const on = joined();
      const what = el.dataset.share === 'full'
        ? `每局會匿名送出難度、分數、決策統計與這台裝置玩過的次數${cls ? `，以及課程代碼 ${cls}` : ''}，供教學檢討；不含姓名、帳號與裝置識別碼。`
        : `成績會匿名統計${cls ? `（課程代碼 ${cls}）` : ''}，不含姓名與帳號。`;
      el.querySelector('span').textContent = on ? what : '這台裝置的成績不會送出。';
      el.querySelector('button').textContent = on ? '不參加' : '改為參加';
      el.hidden = !active;
    }
  };
  for (const el of notes) el.querySelector('button').onclick = () => { write('mci3d_share', joined() ? 'off' : 'on'); draw(); };
  draw();
}
