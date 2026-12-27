// 分享成績：遊戲中自動留下兩張畫面，結束後連同成績卡做成可上傳的圖片，並寫好貼文。
// 圖片只在玩家的裝置上產生，不會上傳，也不載入 Facebook 的程式；最後由玩家自己貼上並發布。
import { DURATION } from './levels.js';
import { insight, mmss } from './debrief.js';
import { lang, t as T } from './i18n.js';

const X = T.share;
export const SITE = `https://shengwenhou.github.io/MCI-Game/${T.path}`;      // 分享的連結會開啟同一種語言
const SHOWN = SITE.replace('https://', '');

// ---------------------------------------------------------------- 快門
// 每格畫面問一次 due()，該拍時由主程式把畫面交給 take()。只留最好的一張，不會越拍越多
export class Shutter {
  constructor(sim) {
    this.sim = sim;
    this.shots = {};
    this.rank = 0;
    this.fewest = Infinity;
    this.view = null;
    this.overFor = 0;
  }

  // look：回傳畫面上看得到的車，只在需要時才算
  due(dt, look) {
    const s = this.sim;
    if (s.over) {
      // 提早結束無法預知前一秒：先拍一張，等畫面上最後一批傷患都上了車再補拍（此時玩家正在看檢討）
      const end = this.shots.end;
      this.overFor += dt;
      if (this.overFor < 0.5 || (end && !(end.over && end.view.boarding))) return null;
      this.view = look();
      return end && this.view.boarding ? null : 'end';
    }
    if (s.t >= DURATION - 1 && !this.shots.end) { this.view = look(); return 'end'; }
    if (!s.dispatches.length) return null;

    const here = s.parked.length;
    let rank = 0;
    this.view = null;
    if (!here && s.cars.some((c) => c.state === 'arriving')) {
      // 車已派光、下一台剛入鏡：畫面上其他車越少越好，其次是等車的紅黃傷患越多越好
      const view = look();
      if (view.coming) {
        this.view = view;
        const { red, yellow } = this.waiting();
        rank = 1000 - Math.min(9, view.others) * 100 + Math.min(90, red * 9 + yellow * 4);
      }
    } else if (s.t > 20 && here < this.fewest) {
      this.fewest = here;
      rank = 50 - here;            // 車一直很多的局（多半是簡單級），留下可派車輛最少的一刻
    }
    if (rank <= this.rank) return null;
    this.rank = rank;
    return 'wait';
  }

  // 處置完成、可以送卻沒有車的紅黃傷患
  waiting() {
    const n = (sev) => this.sim.onMat(sev).filter((p) => this.sim.isReady(p)).length;
    return { red: n('red'), yellow: n('yellow') };
  }

  // 必須在畫面剛畫完時呼叫，否則 3D 畫布的內容可能已被瀏覽器清掉。top、bottom 是要裁掉的比例
  take(key, source, { top, bottom }) {
    const s = this.sim;
    const canvas = this.shots[key]?.canvas || document.createElement('canvas');
    canvas.width = source.width;
    canvas.height = source.height;
    canvas.getContext('2d').drawImage(source, 0, 0);
    this.shots[key] = {
      canvas, top, bottom, t: s.t, over: s.over, cars: s.parked.length, view: this.view, waiting: this.waiting(),
      left: { red: s.onMat('red').length, yellow: s.onMat('yellow').length, green: s.onMat('green').length },
    };
  }
}

const people = (o) => X.list(Object.entries(o).filter(([, n]) => n).map(([sev, n]) => X.item(sev, n)));

// 截圖下方的說明，要與畫面上看得到的車輛一致
export function caption(key, shot) {
  if (key === 'end') {
    const rest = people(shot.left);
    return [shot.over ? X.endEarly(mmss(DURATION - shot.t)) : X.endTime,
      rest ? X.remain(rest, shot.view.boarding > 0) : shot.view.boarding ? X.lastBoarding : X.allGone];
  }
  const rest = people(shot.waiting);
  const who = rest ? X.waiting(rest) : X.nobody;
  if (!shot.view) return [X.fewest(mmss(shot.t), shot.cars), who];
  return [X.arrived(mmss(shot.t), shot.view.others), who];
}

// ---------------------------------------------------------------- 貼文範本
export function postText(sim, r, level) {
  const [title] = insight(sim, r);
  return X.post({
    grade: r.grade, total: r.total, level: T.levels[level.key].name, sent: r.bySev.red.sent + r.bySev.yellow.sent, died: r.died,
    title, good: r.grade === 'A' || r.grade === 'B', site: SITE,
  }).join('\n');
}

// ---------------------------------------------------------------- 繪圖
const INK = '#18242e';
const INK2 = '#51626e';
const RULE = '#c6d2d9';
const BOARD = '#f7f9f8';
const MARKER = '#1c5ea6';
const FILL = { red: '#cf2823', yellow: '#eeb71a', green: '#1e8a45', black: '#3a4046' };
const font = (weight, size) => `${weight} ${size}px ${T.font}`;

// max：可用寬度，放不下就縮小字級
function put(g, text, x, y, { size = 30, weight = 500, color = INK, align = 'left', max = Infinity } = {}) {
  g.font = font(weight, size);
  g.fillStyle = color;
  g.textAlign = align;
  const w = g.measureText(text).width;
  if (w > max) g.font = font(weight, (size * max) / w);
  g.fillText(text, x, y);
  return Math.min(w, max);
}

// 可以換行的位置：英文與泰文以詞為單位（泰文的詞之間沒有空格），中文與日文逐字
function pieces(text) {
  if (lang === 'zh' || lang === 'ja') return [...text];
  if (lang === 'th' && globalThis.Intl?.Segmenter) {
    const words = [];
    for (const { segment } of new Intl.Segmenter('th', { granularity: 'word' }).segment(text)) {
      if (words.at(-1) === 'สี') words[words.length - 1] += segment; else words.push(segment);     // 「สี」後面接顏色，不拆開
    }
    return words;
  }
  return text.split(/(?<=\s)/);
}

// 換行：標點不放在行首；放不下時以刪節號結尾
function lines(g, text, width, most) {
  const out = [''];
  for (const ch of pieces(text)) {
    const now = out[out.length - 1];
    if (g.measureText((now + ch).trimEnd()).width <= width || '，。、；：！？）」』ー々っゃゅょッャュョ.,;:!?)ๆฯ'.includes(ch)) out[out.length - 1] = now + ch;
    else out.push(ch.trimStart());
  }
  if (out.length <= most) return out;
  const cut = out.slice(0, most);
  const last = pieces(cut[most - 1]);
  do last.pop(); while (last.length && g.measureText(`${last.join('').trimEnd()}…`).width > width);
  cut[most - 1] = `${last.join('').trimEnd()}…`;
  return cut;
}

// 標題最多兩行；較長的語言改用較小的字
function headline(g, text, width) {
  for (const size of [44, 40, 36, 32]) {
    g.font = font(900, size);
    const out = lines(g, text, width, 9);
    if (out.length <= 2 || size === 32) return { size, out: out.length > 2 ? lines(g, text, width, 2) : out };
  }
  return null;
}

function box(g, x, y, w, h, r, color) {
  g.fillStyle = color;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
}

function badge(g, x, y, s) {
  [[FILL.black, 0, 0], [FILL.green, 1, 0], [FILL.red, 0, 1], [FILL.yellow, 1, 1]].forEach(([c, i, j]) => { g.fillStyle = c; g.fillRect(x + (i * s) / 2, y + (j * s) / 2, s / 2, s / 2); });
}

const blank = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.textBaseline = 'alphabetic';
  g.imageSmoothingQuality = 'high';
  return [c, g];
};

// 遊戲畫面：裁掉被面板遮住的上下緣，底部加說明
function drawShot(key, shot) {
  const src = shot.canvas;
  const y0 = Math.round(src.height * shot.top);
  const cut = src.height - y0 - Math.round(src.height * shot.bottom);
  const W = src.width > src.height ? 1200 : 1080;
  const H = Math.round((W * cut) / src.width);
  const strip = 168;
  const [c, g] = blank(W, H + strip);
  g.drawImage(src, 0, y0, src.width, cut, 0, 0, W, H);

  g.font = font(700, 26);
  const w = g.measureText(X.note).width;
  box(g, 20, 20, w + 36, 50, 8, 'rgb(13 19 25 / .82)');
  put(g, X.note, 38, 54, { size: 26, weight: 700, color: '#fff' });

  g.fillStyle = INK;
  g.fillRect(0, H, W, strip);
  const [head, text] = caption(key, shot);
  put(g, head, 36, H + 62, { size: 42, weight: 900, color: '#fff', max: W - 72 });
  put(g, text, 36, H + 114, { size: 30, weight: 500, color: '#dfe7eb', max: W - 72 });
  put(g, `${T.name}　${SHOWN}`, 36, H + 150, { size: 22, weight: 500, color: '#aebbc4', max: W - 72 });
  return c;
}

// 成績卡：4:5 直式，手機上滑到時佔的版面最大
function drawCard(sim, r, level) {
  const W = 1080;
  const H = 1350;
  const M = 60;
  const [c, g] = blank(W, H);
  g.fillStyle = BOARD;
  g.fillRect(0, 0, W, H);

  g.fillStyle = INK;
  g.fillRect(0, 0, W, 116);
  badge(g, M, 34, 48);
  const L = T.levels[level.key];
  const right = put(g, T.title(L.name, L.short), W - M, 72, { size: 30, weight: 700, color: '#dfe7eb', align: 'right', max: 360 });
  put(g, T.name, M + 68, 73, { size: 40, weight: 900, color: '#fff', max: W - M * 2 - 68 - right - 30 });

  // 等級、總分、一句話評語
  put(g, r.grade, M, 330, { size: 230, weight: 900, color: MARKER });
  g.font = font(900, 230);
  const x = M + Math.max(170, g.measureText(r.grade).width) + 44;
  const wide = W - M - x;
  const n = put(g, String(r.total), x, 214, { size: 76, weight: 900, color: INK });
  put(g, X.points, x + n + 10, 212, { size: 36, weight: 700, color: INK2 });
  const [title, text] = insight(sim, r);
  const head = headline(g, title, wide);
  head.out.forEach((s, i) => put(g, s, x, 280 + i * 56, { size: head.size, weight: 900 }));
  g.font = font(500, 29);
  const body = lines(g, text, W - M * 2, 5);
  body.forEach((s, i) => put(g, s, M, 408 + i * 44, { size: 29, color: '#2c3b47' }));

  // 三項得分
  let y = 408 + body.length * 44 + 28;
  const gap = 36;
  const bw = (W - M * 2 - gap * 2) / 3;
  const scores = [[T.debrief.rescue, r.parts.rescue, 50], [T.debrief.timing, r.parts.timing, 30], [T.debrief.scene, r.parts.scene, 20]];
  g.font = font(700, 28);
  // 三個名稱用同樣的字級，以最長的為準
  const shrink = Math.min(1, ...scores.map(([name, v, max]) => (bw - g.measureText(`${v} / ${max}`).width - 12) / g.measureText(name).width));
  scores.forEach(([name, v, max], i) => {
    const bx = M + i * (bw + gap);
    put(g, `${v} / ${max}`, bx + bw, y, { size: 28, weight: 700, align: 'right' });
    put(g, name, bx, y, { size: 28 * shrink, weight: 700 });
    box(g, bx, y + 16, bw, 16, 5, '#e0e7ea');
    if (v) box(g, bx, y + 16, (bw * v) / max, 16, 5, MARKER);
  });

  // 底部由下往上排，剩下的空間留給時間軸
  const foot = H - 132;
  g.fillStyle = INK;
  g.fillRect(0, foot, W, 132);
  put(g, X.invite, M, foot + 56, { size: 36, weight: 900, color: '#fff', max: W - M * 2 });
  const url = put(g, SHOWN, M, foot + 100, { size: 28, weight: 700, color: '#9cc4f2' });
  put(g, X.noteCard, W - M, foot + 100, { size: 24, color: '#aebbc4', align: 'right', max: W - M * 2 - url - 24 });

  const row = foot - 52;
  const died = put(g, X.died(r.died), W - M, row, { size: 30, weight: 700, color: r.died ? '#b3201c' : INK, align: 'right' });
  g.font = font(900, 30);
  const tags = ['red', 'yellow', 'green'].map((sev) => ({ sev, w: Math.max(46, g.measureText(T.sev[sev]).width + 20), text: X.sent(r.bySev[sev].sent, r.bySev[sev].total) }));
  // 三組人數排不下時，一起縮小字級與間隔
  let size = 30;
  let space = 40;
  const long = () => { g.font = font(700, size); return tags.reduce((n, o) => n + o.w + 14 + g.measureText(o.text).width, 0) + space * 3; };
  while (long() > W - M * 2 - died && size > 18) { size -= 1; space = 22; }
  let rx = M;
  for (const { sev, w, text: sent } of tags) {
    box(g, rx, row - 34, w, 46, 7, FILL[sev]);
    put(g, T.sev[sev], rx + w / 2, row, { size: 30, weight: 900, color: sev === 'yellow' ? '#2b2205' : '#fff', align: 'center' });
    rx += w + 14;
    rx += put(g, sent, rx, row, { size, weight: 700 }) + space;
  }

  y += 92;
  put(g, X.plot, M, y, { size: 30, weight: 900, max: W - M * 2 });
  drawTimeline(g, sim, M, y + 26, W - M * 2, row - 66 - (y + 26));
  return c;
}

// 時間軸：與檢討頁相同的資料，上方是現場車輛數，下方每種顏色一列
function drawTimeline(g, sim, x, y, w, h) {
  const S = sim.samples;
  const end = Math.max(sim.t, 60);
  const lanes = ['red', 'yellow', 'green'];
  const axis = 34;
  const lane = Math.min(44, (h - axis) * 0.16);
  const top = h - axis - lane * lanes.length - 14;
  g.font = font(700, 25);
  const side = Math.max(50, ...lanes.map((k) => g.measureText(T.sev[k]).width + 24));      // 左側放顏色名稱
  const x0 = x + side;
  const at = (sec) => x0 + ((w - side - 10) * sec) / end;
  const most = Math.max(3, ...S.map((s) => s.cars));
  const Y = (n) => y + top - ((top - 12) * n) / most;

  for (let n = 0; n <= most; n += most > 6 ? 2 : 1) {
    g.fillStyle = '#d6dfe4';
    g.fillRect(x0, Y(n) - 1, w - side - 10, 2);
    put(g, String(n), x0 - 16, Y(n) + 8, { size: 22, color: INK2, align: 'right' });
  }
  // 紅黃傷患等不到車的時段
  const gaps = [];
  for (const s of S) {
    if (!s.stuck) continue;
    const last = gaps[gaps.length - 1];
    if (last && s.t - last[1] < 2.2) last[1] = s.t + 1; else gaps.push([s.t, s.t + 1]);
  }
  g.fillStyle = 'rgb(207 40 35 / .17)';
  for (const [a, b] of gaps) g.fillRect(at(a), y + 12, Math.max(3, at(Math.min(b, end)) - at(a)), top - 12);

  const step = new Path2D();
  S.forEach((s, i) => {
    if (i) step.lineTo(at(s.t), Y(s.cars)); else step.moveTo(at(0), Y(s.cars));
    step.lineTo(at(S[i + 1] ? S[i + 1].t : end), Y(s.cars));
  });
  const area = new Path2D(step);
  area.lineTo(at(end), Y(0));
  area.lineTo(at(0), Y(0));
  g.fillStyle = 'rgb(28 94 166 / .14)';
  g.fill(area);
  g.strokeStyle = MARKER;
  g.lineWidth = 4;
  g.lineJoin = 'round';
  g.stroke(step);

  const rowY = (i) => y + top + 14 + lane * (i + 0.5);
  lanes.forEach((sev, i) => {
    g.fillStyle = '#d6dfe4';
    g.fillRect(x0, rowY(i) - 1, w - side - 10, 2);
    put(g, T.sev[sev], x0 - 16, rowY(i) + 9, { size: 25, weight: 700, align: 'right' });
  });
  // 時間太接近的圓點上下錯開
  const seen = {};
  const dot = (sev, d, count) => {
    const i = lanes.indexOf(sev);
    if (i < 0) return;
    const bad = d.verdict !== 'good';
    const cx = at(d.t);
    const near = seen[sev] && cx - seen[sev].x < 24 ? (seen[sev].k + 1) % 3 : 0;
    seen[sev] = { x: cx, k: near };
    const cy = rowY(i) + [0, -10, 10][near];
    g.beginPath();
    g.arc(cx, cy, count > 1 ? 13 : bad ? 11 : 9, 0, Math.PI * 2);
    g.fillStyle = FILL[sev];
    g.fill();
    g.lineWidth = bad ? 4 : 3;
    g.strokeStyle = bad ? INK : BOARD;
    g.stroke();
    if (count > 1) put(g, String(count), cx, cy + 7, { size: 19, weight: 900, color: '#fff', align: 'center' });
  };
  for (const d of sim.dispatches) {
    dot(d.sev, d, d.sev === 'green' ? d.n : 1);
    if (d.sev !== 'green' && d.n > 1) dot('green', d, 1);
  }
  for (let m = 0; m * 60 <= end; m++) put(g, `${m}:00`, at(m * 60), y + h - 2, { size: 22, color: INK2, align: m ? 'center' : 'left' });
}

// ---------------------------------------------------------------- 分享頁
const jpeg = (canvas) => new Promise((done, fail) => { canvas.toBlob((b) => (b ? done(b) : fail(new Error('無法產生圖片'))), 'image/jpeg', 0.92); });
// 用 data: 而不是 blob:，安全政策不必放寬，App 內建瀏覽器長按儲存也比較可靠
const dataUrl = (blob) => new Promise((done) => { const f = new FileReader(); f.onload = () => done(f.result); f.readAsDataURL(blob); });
const INAPP = /FBAN|FBAV|FB_IAB|Instagram|\bLine\//i;

// 三張圖：成績卡、等到車的一刻、最後一秒
export async function makeImages(sim, r, level, shutter) {
  const shots = shutter?.shots || {};
  // 圖上會用到的字：各種句型都先套一次
  const need = JSON.stringify([X, T.debrief, T.name, T.sev, T.levels, postText(sim, r, level), insight(sim, r), Object.keys(shots).map((k) => caption(k, shots[k])),
    [X.sent, X.died, T.title].map((f) => f(0, 0)), '0123456789/:…']);
  // 網頁字型依文字分批下載；畫到圖上之前要先備齊，連不上時改用裝置內建字型
  if (document.fonts) await Promise.race([Promise.all([500, 700, 900].map((w) => document.fonts.load(font(w, 40), need))), new Promise((ok) => { setTimeout(ok, 2500); })]).catch(() => {});
  const list = [{ key: 'card', label: X.cards.card, canvas: drawCard(sim, r, level) }];
  if (shots.wait) list.push({ key: 'wait', label: shots.wait.view ? X.cards.wait : X.cards.fewest, canvas: drawShot('wait', shots.wait) });
  if (shots.end) list.push({ key: 'end', label: shots.end.over ? X.cards.done : X.cards.end, canvas: drawShot('end', shots.end) });
  for (const [i, it] of list.entries()) {
    const blob = await jpeg(it.canvas);
    it.file = new File([blob], `mci-${i + 1}-${it.key}.jpg`, { type: 'image/jpeg' });
    it.url = await dataUrl(blob);
    it.canvas = null;
    it.on = true;
  }
  return list;
}

// 複製文字：正式網站用剪貼簿功能；區域網路試玩（非 https）與舊瀏覽器改用選取後複製
async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* 改用下面的做法 */ }
  const el = document.createElement('textarea');
  el.value = text;
  el.readOnly = true;                    // 避免手機跳出鍵盤
  el.style.cssText = 'position:fixed;top:0;opacity:0';
  document.body.append(el);
  el.select();
  el.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* 回報失敗 */ }
  el.remove();
  return ok;
}

export async function openShare(root, sim, r, level, shutter) {
  root.innerHTML = `<h2>${X.title}</h2><p class="lead">${X.making}</p><div class="actions"><button type="button" class="btn" data-back>${X.back}</button></div>`;
  let list;
  try { list = await makeImages(sim, r, level, shutter); } catch (e) {
    console.error(e);
    const p = root.querySelector('.lead');
    if (p) p.textContent = X.failed;
    return;
  }
  if (!root.querySelector('[data-back]')) return;
  const inapp = INAPP.test(navigator.userAgent);
  const touch = matchMedia('(pointer: coarse)').matches;
  // 電腦的分享選單裡沒有 Facebook，只在手機與平板使用；電腦改為下載
  let canShare = false;
  try { canShare = touch && !!navigator.canShare && navigator.canShare({ files: list.map((x) => x.file) }); } catch { /* 不支援 */ }
  const hold = inapp || (touch && !canShare);         // 只能長按圖片儲存

  root.innerHTML = `
    <h2>${X.title}</h2>
    <p class="fine">${X.local}</p>
    <h3>${hold ? X.hold : X.choose}</h3>
    <div class="picks">${list.map((x, i) => `<figure><img src="${x.url}" alt="${x.label}">${hold ? `<figcaption>${x.label}</figcaption>` : `<button type="button" class="pick" role="checkbox" aria-checked="true" data-pick="${i}">${x.label}</button>`}</figure>`).join('')}</div>
    <h3>${X.text}</h3>
    <p class="fine">${X.textNote}</p>
    <textarea id="post" rows="11" spellcheck="false" aria-label="${X.text}"></textarea>
    <div class="actions pinned">
      <p class="done" role="status" hidden></p>
      ${hold ? '' : `<button type="button" class="btn primary" data-send></button>`}
      <button type="button" class="btn${hold ? ' primary' : ''}" data-copy>${X.copy}</button>
      ${touch ? '' : `<a class="btn" href="https://www.facebook.com/" target="_blank" rel="noopener noreferrer">${X.open}</a>`}
      <button type="button" class="btn" data-back>${X.back}</button>
    </div>`;
  const post = root.querySelector('#post');
  post.value = postText(sim, r, level);
  const send = root.querySelector('[data-send]');
  const say = (text) => { const el = root.querySelector('.done'); el.textContent = text; el.hidden = false; };
  const chosen = () => list.filter((x) => x.on);
  const draw = () => {
    for (const b of root.querySelectorAll('[data-pick]')) b.setAttribute('aria-checked', String(list[b.dataset.pick].on));
    if (!send) return;
    const n = chosen().length;
    send.disabled = !n;
    send.textContent = n ? (canShare ? X.send : X.save)(n) : X.pickFirst;
  };
  const flip = (i) => { list[i].on = !list[i].on; draw(); };
  if (!hold) root.querySelectorAll('.picks figure').forEach((el, i) => { el.onclick = () => flip(i); });     // 點圖片或按鈕都可以
  root.querySelector('[data-copy]').onclick = async () => say(await copy(post.value) ? X.copied : X.copyFailed);
  if (send) {
    send.onclick = async () => {
      const copied = copy(post.value);              // 先複製再開分享選單；兩者都必須緊接在點擊之後
      if (canShare) {
        try {
          await navigator.share({ files: chosen().map((x) => x.file) });
          say(await copied ? X.sentCopied : X.sentOnly);
        } catch (e) {
          if (e.name !== 'AbortError') say(X.sendFailed);
        }
        return;
      }
      for (const x of chosen()) {
        const a = document.createElement('a');
        a.href = x.url;
        a.download = x.file.name;
        a.click();
        await new Promise((ok) => { setTimeout(ok, 350); });     // 連續下載太快會被瀏覽器略過
      }
      say(await copied ? X.savedCopied : X.savedOnly);
    };
  }
  draw();
}
