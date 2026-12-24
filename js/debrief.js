// 結算檢討：先講這一局的關鍵決策，再用時間軸把「派車」與「現場剩幾台車」對起來看。
import { DURATION } from './levels.js';

export const SEV = { red: '紅', yellow: '黃', green: '綠', black: '黑' };
export const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

// 一車載了誰：綠色多名、黃綠同車
export const loadName = (sev, n = 1) => (n < 2 ? SEV[sev] : sev === 'green' ? `綠 ${n} 名` : `${SEV[sev]}＋綠`);
const loadChips = (d) => `<span class="sw ${d.sev}">${SEV[d.sev]}</span>${d.n < 2 ? '' : d.sev === 'green' ? `${d.n} 名` : '<span class="sw green">綠</span>'}`;

const VERDICT = {
  early: '過早，現場沒有餘裕', tight: '偏緊', late: '有車卻送得慢', order: '還有紅色在等車', waste: '不需派車', good: '時機適當',
};

// 這一局扣最多分的原因，轉成一段看得懂的檢討
export function insight(sim, r) {
  const f = r.facts;
  const left = sim.patients.filter((p) => p.state === 'mat' && (p.sev === 'red' || p.sev === 'yellow')).length;
  // 挑後果最重的一次：後來死亡 > 紅色 > 黃色
  const fate = (b) => (sim.patients.find((p) => p.id === b.pid).diedAt ? 4 : b.sev === 'red' ? 2 : 1);
  const [hit, b] = sim.dispatches.filter((d) => d.verdict !== 'good').flatMap((d) => d.blocked.map((x) => [d, x]))
    .sort((x, y) => fate(y[1]) - fate(x[1]) || x[1].t - y[1].t)[0] || [];
  const list = [
    [r.cost.early + (hit ? r.died * 3 : 0), () => {
      if (!hit) {
        return ['輕傷送得太早', `有 ${f.rushed} 名輕傷是在現場沒有餘裕時送出的。這次沒有直接造成紅黃傷患等車，但下一次未必這麼幸運。`];
      }
      const what = hit.sev === 'green' ? '輕傷傷患' : '黑色傷患';
      const n = f.rushed;
      return [hit.sev === 'green' ? '輕傷太早占走了車' : '黑色占走了車',
        `${mmss(hit.t)} 派「${hit.car}」載走 ${hit.n} 名${what}。${mmss(b.t)} 有${SEV[b.sev]}色傷患可以送了，現場卻沒有車，這台車還沒回來。${fate(b) === 4 ? '這名傷患後來在等待中死亡。' : ''}`
        + (n > hit.n ? `全場共有 ${n} 名輕傷在沒有餘裕時送出。` : '')];
    }],
    [r.cost.waste, () => ['黑色不需要救護車', `有 ${f.waste} 台次的救護車載了黑色傷患。這些車次原本可以留給紅色與黃色。`]],
    [r.cost.idle, () => ['車輛閒置，輕傷卻還在等', `現場有餘裕的車，累計 ${f.idleSec} 秒沒有拿來送輕傷。輕傷留在現場同樣占用救護員，車多時就該跟著送。`]],
    [r.cost.redDelay, () => ['紅色可以更快送出', `紅色處置完成、現場也有車，合計仍多等了 ${f.redDelay} 秒。傷患頭上出現勾號，就代表可以送。`]],
    [r.cost.order * 1.2, () => ['先紅後黃', `有 ${f.order} 次把車給了黃色，當時還有紅色在等車。`]],
    [f.uncovered * 1.5, () => ['黑色傷患尚未處理', `還有 ${f.uncovered} 名黑色傷患沒有覆蓋並交給警方。`]],
  ].sort((a, b) => b[0] - a[0]);
  if (list[0][0] >= 3) {
    const [title, text] = list[0][1]();
    // 標題先講整體表現，再講最值得改的一件事；分數高卻只看到缺失，會讓人不知道自己做得好不好
    if (r.grade === 'A') return ['現場救護能量掌握得當', `${left || r.died ? '' : '紅黃都送出了。'}最值得改進的一點，${title}：${text}`];
    if (r.grade === 'B') return [`大致掌握，但${title}`, text];
    return [title, text];
  }
  if (left) return ['後送時機大致正確，但還有重傷留在現場', `結束時仍有 ${left} 名紅黃傷患沒有送出。紅黃處置完成後，要最先使用現場的車。`];
  if (r.died && r.died === f.sparedDead) return ['現場救護能量掌握得當', `有 ${r.died} 名傷患在照顧下仍然惡化死亡，當時沒有機會送走，不扣分。檢傷結果會變，持續重新評估才能及早發現。`];
  if (r.died) return ['後送時機大致正確，但仍有人沒等到車', '盡早送出已處置完成的紅色，並注意現場救護員是否足夠照顧其他人。'];
  return ['現場救護能量掌握得當', '紅黃都及時送出，輕傷則在車輛有餘裕時才送。'];
}

const TAKEAWAY = {
  easy: '車多時，留著車不用才是浪費：紅黃送出後，輕傷也要跟著送，現場才能收得乾淨。同樣的送法放到「困難」，結果會完全相反。',
  medium: '能量是會變的。聽到增援就可以放手送輕傷；聽到車輛調走或第二波傷患，就先把車留住。黃色上車時順便帶走一名輕傷，不必多派一台車。',
  hard: '車少時，不要為輕傷多派一台車，先留在綠區照顧；黃色上車時，可以順便帶走一名。等搜救組確認全部救出、紅黃也都上車之後，再讓輕傷坐滿一車送走。',
};

// 傷情變化：說明哪些惡化不是玩家的責任
function changes(r) {
  const f = r.facts;
  const list = [[f.raised, '綠轉黃'], [f.worsened, '黃轉紅'], [r.died, '死亡']].filter(([n]) => n).map(([n, name]) => `${name} ${n} 名`);
  if (!list.length) return '';
  return `<p class="fine">表格依最初的檢傷顏色統計。現場的傷情變化：${list.join('、')}。${f.spared ? `其中 ${f.spared} 名在照顧下仍然惡化，當時也沒有機會送走，不扣分。` : ''}</p>`;
}

export function renderDebrief(root, sim, r, level) {
  const [title, text] = insight(sim, r);
  const part = (name, v, max) => `<div><p><span>${name}</span><span>${v} / ${max}</span></p><div class="track"><i style="width:${(100 * v) / max}%"></i></div></div>`;
  const cell = (n, bad) => `<td class="n${bad && n ? ' no' : ''}">${n}</td>`;
  root.innerHTML = `
    <div class="verdict">
      <div class="grade">${r.grade}<small>${r.total} 分</small></div>
      <div><h2>${title}</h2><p>${text}</p></div>
    </div>
    <div class="parts">
      ${part('重傷救治', r.parts.rescue, 50)}${part('後送時機', r.parts.timing, 30)}${part('現場管理', r.parts.scene, 20)}
    </div>
    <h3>現場還有幾台車，你在什麼時候送了誰</h3>
    <div class="plot" id="plot"></div>
    <h3>傷患結果</h3>
    <div class="scroll"><table>
      <tr><th>檢傷</th><th>總數</th><th>後送</th><th>留置</th><th>死亡</th><th>離開</th></tr>
      ${['red', 'yellow', 'green', 'black'].map((s) => {
    const b = r.bySev[s];
    return `<tr><td><span class="sw ${s}">${SEV[s]}</span></td>${cell(b.total)}${cell(b.sent, s === 'black')}${cell(b.stay, s === 'red')}${s === 'black' ? '<td class="n">－</td>' : cell(b.died, true)}${cell(b.left, true)}</tr>`;
  }).join('')}
    </table></div>
    ${changes(r)}
    <details><summary>大傷白板：${sim.dispatches.length} 筆後送紀錄${r.facts.shared ? `，其中 ${r.facts.shared} 車共乘` : ''}</summary>
      <div class="scroll"><table>
        <tr><th>時間</th><th>救護車</th><th>檢傷</th><th>派出後現場剩餘</th><th>時機</th></tr>
        ${sim.dispatches.map((d) => `<tr><td class="n">${mmss(d.t)}</td><td>${d.car}</td><td>${loadChips(d)}</td>
          <td>${d.carsLeft} 台車、${d.staffLeft} 名救護員</td><td class="${d.verdict === 'good' ? '' : 'no'}">${VERDICT[d.verdict]}</td></tr>`).join('')}
      </table></div>
    </details>
    <p class="takeaway">${TAKEAWAY[level.key]}</p>
    <div class="actions pinned">
      <button type="button" class="btn primary" data-again>再玩一次</button>
      <button type="button" class="btn" data-post>分享成績</button>
      <button type="button" class="btn" data-home>換難度</button>
      <button type="button" class="btn" data-save>下載紀錄</button>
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
  const x0 = 34;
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
  const evName = (e) => ({ wave: `第二波 ${e.n} 名`, recall: `調走 ${e.n} 台`, reinforce: `增援 ${e.n} 台`, clear: '全部救出' }[e.type]);
  const rowEnd = [-99, -99, -99];
  const events = sim.history.map((e) => {
    const x = X(e.announced);
    const label = evName(e);
    const w = label.length * 12.5 + 8;
    const flip = x + w > W;
    const lx = flip ? x - w : x;
    let row = rowEnd.findIndex((v) => lx > v);
    if (row < 0) row = 0;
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
    <svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="現場車輛數與派車時間軸，詳細數字見下方大傷白板">
      ${gaps.map(([a, b]) => `<rect x="${X(a)}" y="${top}" width="${Math.max(2, X(Math.min(b, end)) - X(a))}" height="${aH}" fill="#cf2823" opacity=".17"/>`).join('')}
      ${Array.from({ length: Math.floor(maxCars / step) + 1 }, (_, i) => i * step).map((n) => `<line x1="${x0}" x2="${x1}" y1="${Y(n)}" y2="${Y(n)}" stroke="#d6dfe4"/><text x="${x0 - 8}" y="${Y(n) + 4}" text-anchor="end">${n}</text>`).join('')}
      <path d="${area}" fill="#1c5ea6" opacity=".14"/>
      <path d="${line}" fill="none" stroke="#1c5ea6" stroke-width="2" stroke-linejoin="round"/>
      ${events}
      ${lanes.map((s, i) => `<line x1="${x0}" x2="${x1}" y1="${laneY(i)}" y2="${laneY(i)}" stroke="#d6dfe4"/><text x="${x0 - 10}" y="${laneY(i) + 4}" text-anchor="end" class="strong">${SEV[s]}</text>`).join('')}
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
    <p class="fine">藍線是停在現場的車輛數${gaps.length ? '；紅底是紅黃傷患等不到車的時段' : ''}${sim.dispatches.some((d) => d.verdict !== 'good') ? '。粗框圓點是時機不理想的派車' : '。每個圓點是一次派車，這局沒有時機不理想的派車'}${sim.dispatches.some((d) => d.sev === 'green' && d.n > 1) ? '。圓點裡的數字是同車的輕傷人數' : ''}。</p>`;

  const tip = box.querySelector('.tip');
  const cross = box.querySelector('#cross');
  const hit = box.querySelector('#hit');
  const move = (ev) => {
    const b = hit.getBoundingClientRect();
    const t = Math.max(0, Math.min(end, ((ev.clientX - b.left) / b.width) * end));
    const s = S.reduce((a, c) => (Math.abs(c.t - t) < Math.abs(a.t - t) ? c : a), S[0]);
    const near = sim.dispatches.filter((d) => Math.abs(X(d.t) - X(t)) < 9)
      .sort((a, c) => Math.abs(a.t - t) - Math.abs(c.t - t))[0];
    tip.innerHTML = `${mmss(t)}　現場 ${s.cars} 台車、${s.staff} 名救護員<br>待送：紅 ${s.red}、黃 ${s.yellow}、綠 ${s.green}`
      + (near ? `<br>${mmss(near.t)} ${near.car} 送${loadName(near.sev, near.n)}：${VERDICT[near.verdict]}` : '');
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
  const [title, text] = insight(sim, r);
  const rec = {
    at: Date.now(), level: level.key, levelName: level.name, theme: level.theme, total: r.total, grade: r.grade, parts: r.parts,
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

export function downloadRecord(rec) {
  const ev = { wave: '第二波傷患', recall: '車輛調走', reinforce: '增援抵達' };
  const md = [
    '# 大量傷患後送訓練：遊戲紀錄', '',
    `- 時間：${stamp(rec.at).day}`, `- 難度：${rec.levelName}（${rec.theme}）`, `- 用時：${mmss(rec.secs)}`,
    `- 總分：${rec.total}／100（${rec.grade}）`,
    `- 重傷救治 ${rec.parts.rescue}／50，後送時機 ${rec.parts.timing}／30，現場管理 ${rec.parts.scene}／20`, '',
    '## 檢討重點', `**${rec.title}**`, '', rec.text, '',
    '## 傷患結果', '| 原檢傷 | 總數 | 已後送 | 留在現場 | 死亡 | 自行離開 |', '|---|---|---|---|---|---|',
    ...Object.entries(rec.bySev).map(([s, b]) => `| ${SEV[s]} | ${b.total} | ${b.sent} | ${b.stay} | ${b.died} | ${b.left} |`), '',
    '## 突發狀況', ...rec.events.map((e) => `- ${mmss(e.t)} ${ev[e.type]}（${e.n}）`), '',
    '## 後送紀錄', '| 時間 | 救護車 | 檢傷 | 派出後剩餘車輛 | 派出後剩餘救護員 | 時機 |', '|---|---|---|---|---|---|',
    ...rec.log.map((d) => `| ${mmss(d.t)} | ${d.car} | ${loadName(d.sev, d.n)} | ${d.left} | ${d.staff} | ${VERDICT[d.v]} |`), '',
  ].join('\n');
  const url = URL.createObjectURL(new Blob([md], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `大量傷患後送訓練_${rec.levelName}_${stamp(rec.at).file}.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
