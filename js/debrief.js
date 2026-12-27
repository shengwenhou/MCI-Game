// 結算檢討：先講這一局的關鍵決策，再用時間軸把「派車」與「現場剩幾台車」對起來看。
import { DURATION } from './levels.js';
import { roughWidth, t as T } from './i18n.js';
import { oldWhy } from './lang/old.js';

export const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

// 一車載了誰：綠色多名、黃綠同車
const chip = (sev) => `<span class="sw ${sev}">${T.tag4[sev]}</span>`;
const loadChips = (d) => `${chip(d.sev)}${d.n < 2 ? '' : d.sev === 'green' ? T.debrief.heads(d.n) : chip('green')}`;

// 這一局扣最多分的原因。只回傳代碼與數字，存進紀錄後可以用任何語言顯示
export function diagnose(sim, r) {
  const f = r.facts;
  const left = sim.patients.filter((p) => p.state === 'mat' && (p.sev === 'red' || p.sev === 'yellow')).length;
  // 挑後果最重的一次：後來死亡 > 紅色 > 黃色
  const fate = (b) => (sim.patients.find((p) => p.id === b.pid).diedAt ? 4 : b.sev === 'red' ? 2 : 1);
  const [hit, b] = sim.dispatches.filter((d) => d.verdict !== 'good').flatMap((d) => d.blocked.map((x) => [d, x]))
    .sort((x, y) => fate(y[1]) - fate(x[1]) || x[1].t - y[1].t)[0] || [];
  const list = [
    [r.cost.early + (hit ? r.died * 3 : 0), () => (hit ? {
      id: 'taken', minor: hit.sev === 'green', at: mmss(hit.t), car: hit.car, n: hit.n, t: mmss(b.t), sev: b.sev, died: fate(b) === 4, all: f.rushed > hit.n ? f.rushed : 0,
    } : { id: 'rushed', n: f.rushed })],
    [r.cost.waste, () => ({ id: 'waste', n: f.waste })],
    [r.cost.idle, () => ({ id: 'idle', n: f.idleSec })],
    [r.cost.redDelay, () => ({ id: 'slowRed', n: f.redDelay })],
    [r.cost.order * 1.2, () => ({ id: 'order', n: f.order })],
    [f.uncovered * 1.5, () => ({ id: 'uncovered', n: f.uncovered })],
  ].sort((x, y) => y[0] - x[0]);
  // 分數高卻只看到缺失，會讓人不知道自己做得好不好，所以記下等級，說明時先講整體表現
  if (list[0][0] >= 3) return { ...list[0][1](), grade: r.grade, allSent: !left && !r.died };
  if (left) return { id: 'remain', n: left };
  if (r.died && r.died === f.sparedDead) return { id: 'spared', n: r.died };
  if (r.died) return { id: 'died' };
  return { id: 'perfect' };
}

// 轉成看得懂的 [標題, 說明]
export function explain(why) {
  const [title, text] = T.insight[why.id](why.car ? { ...why, car: T.car(why.car) } : why);
  if (why.grade === 'A') return T.gradeA(title, text, why.allSent);
  if (why.grade === 'B') return T.gradeB(title, text);
  return [title, text];
}
export const insight = (sim, r) => explain(diagnose(sim, r));

// 傷情變化：說明哪些惡化不是玩家的責任
function changes(r) {
  const f = r.facts;
  const list = [['raised', f.raised], ['worsened', f.worsened], ['died', r.died]].filter(([, n]) => n).map(([k, n]) => T.debrief[k](n));
  return list.length ? `<p class="fine">${T.debrief.changes(list, f.spared)}</p>` : '';
}

const row = (cells, tag = 'td') => `<tr>${cells.map((c) => `<${tag}>${c}</${tag}>`).join('')}</tr>`;

export function renderDebrief(root, sim, r, level) {
  const D = T.debrief;
  const [title, text] = insight(sim, r);
  const part = (name, v, max) => `<div><p><span>${name}</span><span>${v} / ${max}</span></p><div class="track"><i style="width:${(100 * v) / max}%"></i></div></div>`;
  const cell = (n, bad) => `<td class="n${bad && n ? ' no' : ''}">${n}</td>`;
  root.innerHTML = `
    <div class="verdict">
      <div class="grade">${r.grade}<small>${D.points(r.total)}</small></div>
      <div><h2>${title}</h2><p>${text}</p></div>
    </div>
    <div class="parts">
      ${part(D.rescue, r.parts.rescue, 50)}${part(D.timing, r.parts.timing, 30)}${part(D.scene, r.parts.scene, 20)}
    </div>
    <h3>${D.plot}</h3>
    <div class="plot" id="plot"></div>
    <h3>${D.results}</h3>
    <div class="scroll"><table>
      ${row(D.cols, 'th')}
      ${['red', 'yellow', 'green', 'black'].map((s) => {
    const b = r.bySev[s];
    return `<tr><td>${chip(s)}</td>${cell(b.total)}${cell(b.sent, s === 'black')}${cell(b.stay, s === 'red')}${s === 'black' ? '<td class="n">－</td>' : cell(b.died, true)}${cell(b.left, true)}</tr>`;
  }).join('')}
    </table></div>
    ${changes(r)}
    <details><summary>${D.board(sim.dispatches.length, r.facts.shared)}</summary>
      <div class="scroll"><table>
        ${row(D.boardCols, 'th')}
        ${sim.dispatches.map((d) => `<tr><td class="n">${mmss(d.t)}</td><td>${T.car(d.car)}</td><td>${loadChips(d)}</td>
          <td>${D.left(d.carsLeft, d.staffLeft)}</td><td class="${d.verdict === 'good' ? '' : 'no'}">${T.verdict[d.verdict]}</td></tr>`).join('')}
      </table></div>
    </details>
    <p class="takeaway">${T.levels[level.key].takeaway}</p>
    <div class="actions pinned">
      <button type="button" class="btn primary" data-again>${D.again}</button>
      <button type="button" class="btn" data-post>${D.share}</button>
      <button type="button" class="btn" data-home>${D.levels}</button>
      <button type="button" class="btn" data-save>${D.download}</button>
    </div>`;
  drawPlot(root.querySelector('#plot'), sim);
}

// 時間軸：上方是現場車輛數，下方每種顏色一列，標出每次派車
export function drawPlot(box, sim) {
  const W = Math.max(300, box.clientWidth);
  const narrow = W < 520;
  const S = sim.samples;
  const end = Math.max(sim.t, 60);
  const lanes = ['red', 'yellow', 'green'].concat(sim.dispatches.some((d) => d.sev === 'black') ? ['black'] : []);
  const x0 = Math.max(34, Math.ceil(Math.max(...lanes.map((k) => roughWidth(T.sev[k], 12)))) + 14);
  const x1 = W - 6;
  const evH = narrow ? 56 : 40;
  const aH = 118;
  const top = evH;
  const laneH = 29;
  const H = top + aH + 14 + lanes.length * laneH + 24;
  const maxCars = Math.max(3, ...S.map((s) => s.cars));
  const X = (t) => x0 + ((x1 - x0) * t) / end;
  const Y = (n) => top + aH - (aH * n) / maxCars;
  const step = maxCars > 6 ? 2 : 1;

  let path = `M${X(0)},${Y(0)}`;
  S.forEach((s, i) => { path += `L${X(s.t)},${Y(s.cars)}L${X(S[i + 1] ? S[i + 1].t : end)},${Y(s.cars)}`; });
  const line = path.replace(/^M[^L]*L/, 'M');
  const area = `${path}L${X(end)},${Y(0)}Z`;

  // 紅黃等不到車的時段
  const gaps = [];
  for (const s of S) {
    if (!s.stuck) continue;
    const g = gaps[gaps.length - 1];
    if (g && s.t - g[1] < 2.2) g[1] = s.t + 1; else gaps.push([s.t, s.t + 1]);
  }
  const rowEnd = [-99, -99, -99];
  const events = sim.history.map((e) => {
    const x = X(e.announced);
    const label = T.debrief.event[e.type](e.n);
    const w = roughWidth(label, 12.5) + 8;
    const flip = x + w > W;
    const lx = flip ? x - w : x;
    let row = rowEnd.findIndex((v) => lx > v);
    if (row < 0) row = rowEnd.indexOf(Math.min(...rowEnd));
    rowEnd[row] = lx + w;
    const ty = 13 + row * 16;
    return `<line x1="${x}" x2="${x}" y1="${ty - 10}" y2="${top + aH}" stroke="#8fa3b0" stroke-width="1"/>
      <text x="${flip ? x - 5 : x + 5}" y="${ty}" text-anchor="${flip ? 'end' : 'start'}" class="strong">${label}</text>`;
  }).join('');
  const fill = { red: '#cf2823', yellow: '#eeb71a', green: '#1e8a45', black: '#3a4046' };
  // 時間太接近的圓點上下錯開，不會疊成月牙形
  const seen = {};
  const nudge = (d) => { const p = seen[d.sev] || { x: -99, k: 0 }; const x = X(d.t); const k = x - p.x < 13 ? (p.k + 1) % 3 : 0; seen[d.sev] = { x, k }; return [0, -7, 7][k]; };
  const laneY = (i) => top + aH + 14 + laneH * (i + 0.5);

  box.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="${T.debrief.plotAria}">
      ${gaps.map(([a, b]) => `<rect x="${X(a)}" y="${top}" width="${Math.max(2, X(Math.min(b, end)) - X(a))}" height="${aH}" fill="#cf2823" opacity=".17"/>`).join('')}
      ${Array.from({ length: Math.floor(maxCars / step) + 1 }, (_, i) => i * step).map((n) => `<line x1="${x0}" x2="${x1}" y1="${Y(n)}" y2="${Y(n)}" stroke="#d6dfe4"/><text x="${x0 - 8}" y="${Y(n) + 4}" text-anchor="end">${n}</text>`).join('')}
      <path d="${area}" fill="#1c5ea6" opacity=".14"/>
      <path d="${line}" fill="none" stroke="#1c5ea6" stroke-width="2" stroke-linejoin="round"/>
      ${events}
      ${lanes.map((s, i) => `<line x1="${x0}" x2="${x1}" y1="${laneY(i)}" y2="${laneY(i)}" stroke="#d6dfe4"/><text x="${x0 - 10}" y="${laneY(i) + 4}" text-anchor="end" class="strong">${T.sev[s]}</text>`).join('')}
      ${sim.dispatches.map((d) => {
    const bad = d.verdict !== 'good';
    const dot = (sev, n) => {
      const y = laneY(lanes.indexOf(sev)) + nudge({ sev, t: d.t });
      return `<circle cx="${X(d.t)}" cy="${y}" r="${n > 1 ? 7.5 : bad ? 6.5 : 5}" fill="${fill[sev]}" stroke="${bad ? '#18242e' : '#f7f9f8'}" stroke-width="${bad ? 2.5 : 2}"/>`
        + (n > 1 ? `<text x="${X(d.t)}" y="${y + 3.6}" text-anchor="middle" style="fill:#fff;font-size:10.5px;font-weight:900">${n}</text>` : '');
    };
    return d.sev === 'green' || d.n < 2 ? dot(d.sev, d.n) : dot(d.sev, 1) + dot('green', 1);
  }).join('')}
      ${Array.from({ length: Math.floor(end / 60) + 1 }, (_, m) => `<text x="${X(m * 60)}" y="${H - 5}" text-anchor="${m ? 'middle' : 'start'}">${m}:00</text>`).join('')}
      <line id="cross" y1="${top}" y2="${H - 22}" stroke="#18242e" stroke-width="1" opacity="0"/>
      <rect id="hit" x="${x0}" y="0" width="${x1 - x0}" height="${H}" fill="transparent"/>
    </svg>
    <div class="tip"></div>
    <p class="fine">${T.debrief.plotNote(gaps.length > 0, sim.dispatches.some((d) => d.verdict !== 'good'), sim.dispatches.some((d) => d.sev === 'green' && d.n > 1))}</p>`;

  const tip = box.querySelector('.tip');
  const cross = box.querySelector('#cross');
  const hit = box.querySelector('#hit');
  const move = (ev) => {
    const b = hit.getBoundingClientRect();
    const t = Math.max(0, Math.min(end, ((ev.clientX - b.left) / b.width) * end));
    const s = S.reduce((a, c) => (Math.abs(c.t - t) < Math.abs(a.t - t) ? c : a), S[0]);
    const near = sim.dispatches.filter((d) => Math.abs(X(d.t) - X(t)) < 9)
      .sort((a, c) => Math.abs(a.t - t) - Math.abs(c.t - t))[0];
    tip.innerHTML = T.debrief.tip(s, mmss(t))
      + (near ? `<br>${T.debrief.tipSent(mmss(near.t), T.car(near.car), T.load(near.sev, near.n), T.verdict[near.verdict])}` : '');
    const x = X(t);
    cross.setAttribute('x1', x); cross.setAttribute('x2', x); cross.setAttribute('opacity', 0.5);
    tip.style.opacity = 1;
    tip.style.left = `${Math.max(0, Math.min(W - tip.offsetWidth, x + 12 + tip.offsetWidth > W ? x - tip.offsetWidth - 12 : x + 12))}px`;
  };
  hit.addEventListener('pointermove', move);
  hit.addEventListener('pointerdown', move);
  hit.addEventListener('pointerleave', () => { tip.style.opacity = 0; cross.setAttribute('opacity', 0); });
}

// ---------- 紀錄與匯出 ----------
const KEY = 'mci3d_records';
// 同網域的其他網頁也能改寫瀏覽器裡的紀錄，內容也可能損壞；格式不對的略過，才不會卡住遊戲
const isRecord = (r) => !!r && typeof r === 'object' && [r.at, r.total, r.secs].every(Number.isFinite)
  && [r.level, r.levelName, r.theme, r.grade, r.title, r.text].every((v) => typeof v === 'string')
  && !!r.parts && !!r.bySev && Array.isArray(r.events) && Array.isArray(r.log);
export function loadRecords() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(list) ? list.filter(isRecord) : [];
  } catch { return []; }
}

export function saveRecord(sim, r, level) {
  const why = diagnose(sim, r);
  const [title, text] = explain(why);
  // why 供其他語言重新產生說明；文字也存一份，讀不懂 why 時就直接顯示文字
  const rec = {
    at: Date.now(), level: level.key, levelName: T.levels[level.key].name, theme: T.levels[level.key].theme, why, total: r.total, grade: r.grade, parts: r.parts,
    bySev: r.bySev, title, text, secs: Math.round(Math.min(sim.t, DURATION)),
    events: sim.history.filter((e) => e.type !== 'clear').map((e) => ({ t: e.announced, type: e.type, n: e.n })),
    log: sim.dispatches.map((d) => ({ t: d.t, car: d.car, sev: d.sev, n: d.n, left: d.carsLeft, staff: d.staffLeft, v: d.verdict })),
  };
  try { localStorage.setItem(KEY, JSON.stringify([rec, ...loadRecords()].slice(0, 10))); } catch { /* 無痕模式不儲存 */ }
  return rec;
}

const stamp = (ms) => {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return { day: `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`, file: `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}` };
};
export const recordDay = (rec) => stamp(rec.at).day;

// 紀錄用目前網頁的語言顯示；內容不完整時，退回當時存下的文字
export function readable(rec) {
  const L = Object.hasOwn(T.levels, rec.level) ? T.levels[rec.level] : { name: rec.levelName, theme: rec.theme };
  let words = [rec.title, rec.text];
  try { const why = rec.why || oldWhy(rec); if (why) words = explain(why); } catch { /* 用原本的文字 */ }
  return { level: L.name, theme: L.theme, title: String(words[0]), text: String(words[1]) };
}

export function downloadRecord(rec) {
  const F = T.file;
  const v = readable(rec);
  const line = (cells) => `| ${cells.join(' | ')} |`;
  const table = (cols, rows) => [line(cols), `|${'---|'.repeat(cols.length)}`, ...rows.map(line)];
  const md = [
    F.title, '',
    ...F.head({ day: recordDay(rec), level: v.level, theme: v.theme, time: mmss(rec.secs), total: rec.total, grade: rec.grade, ...rec.parts }), '',
    F.review, `**${v.title}**`, '', v.text, '',
    F.results, ...table(F.resultCols, Object.entries(rec.bySev).map(([s, b]) => [T.tag4[s], b.total, b.sent, b.stay, b.died, b.left])), '',
    F.events, ...rec.events.map((e) => F.eventLine(mmss(e.t), F.event[e.type], e.n)), '',
    F.log, ...table(F.logCols, rec.log.map((d) => [mmss(d.t), T.car(d.car), T.load(d.sev, d.n || 1), d.left, d.staff, T.verdict[d.v]])), '',
  ].join('\n');
  const url = URL.createObjectURL(new Blob([md], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${T.name}_${v.level}_${stamp(rec.at).file}.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
