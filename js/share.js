// 分享成績：遊戲中自動留下兩張畫面，結束後連同成績卡做成可上傳的圖片，並寫好貼文。
// 圖片只在玩家的裝置上產生，不會上傳，也不載入 Facebook 的程式；最後由玩家自己貼上並發布。
import { DURATION } from './levels.js';
import { SEV, insight, mmss } from './debrief.js';

export const SITE = 'https://shengwenhou.github.io/MCI-Game/';
const NAME = '大量傷患後送訓練';
const NOTE = '訓練遊戲畫面，非真實事故';        // 圖片可能被單獨轉傳，每張都要標示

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

const people = (o) => Object.entries(o).filter(([, n]) => n).map(([sev, n]) => `${SEV[sev]} ${n}`).join('、');

// 截圖下方的說明，要與畫面上看得到的車輛一致
export function caption(key, shot) {
  if (key === 'end') {
    const rest = people(shot.left);
    return [shot.over ? `提早 ${mmss(DURATION - shot.t)} 完成後送` : '最後 1 秒',
      rest ? `還在現場：${rest}${shot.view.boarding ? '，另有傷患正在上車' : ''}` : shot.view.boarding ? '最後一批傷患正在上車' : '紅黃綠都已離開現場'];
  }
  const rest = people(shot.waiting);
  const who = rest ? `等車的傷患：${rest}` : '沒有紅黃傷患在等車';
  if (!shot.view) return [`${mmss(shot.t)}　全場車最少的一刻：${shot.cars ? `只剩 ${shot.cars} 台可派` : '沒有車可派'}`, who];
  const { others } = shot.view;
  return [`${mmss(shot.t)}　${others ? `車都派出去了（${others} 台正要離開），下一台剛到` : '車全派出去了，終於等到一台'}`, who];
}

// ---------------------------------------------------------------- 貼文範本
export function postText(sim, r, level) {
  const [title] = insight(sim, r);
  const sent = r.bySev.red.sent + r.bySev.yellow.sent;
  const good = r.grade === 'A' || r.grade === 'B';
  const died = r.died ? `死亡 ${r.died} 名` : '沒有人在等待中死亡';
  return [
    good ? `我當了 5 分鐘的後送官，拿到 ${r.grade}（${r.total} 分）🚑` : `我當了 5 分鐘的後送官，拿到 ${r.grade}（${r.total} 分）。決定誰先送，比想像中難。`,
    `難度：${level.name}｜送出紅黃傷患 ${sent} 名${good ? `，${died}` : ''}`,
    `這局的回饋：${title}`,
    '',
    '車一開走，救護員也跟著離開。換你來，會先送誰？',
    '免費、免安裝，一局約 5 分鐘：',
    SITE,
    '',
    `#${NAME} #後送官挑戰 #緊急救護 #EMS`,
  ].join('\n');
}

// ---------------------------------------------------------------- 繪圖
const INK = '#18242e';
const INK2 = '#51626e';
const RULE = '#c6d2d9';
const BOARD = '#f7f9f8';
const MARKER = '#1c5ea6';
const FILL = { red: '#cf2823', yellow: '#eeb71a', green: '#1e8a45', black: '#3a4046' };
const font = (weight, size) => `${weight} ${size}px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif`;

function put(g, text, x, y, { size = 30, weight = 500, color = INK, align = 'left', max } = {}) {
  g.font = font(weight, size);
  g.fillStyle = color;
  g.textAlign = align;
  if (max) g.fillText(text, x, y, max); else g.fillText(text, x, y);
  return g.measureText(text).width;
}

// 中文換行：標點不放在行首；放不下時以刪節號結尾
function lines(g, text, width, most) {
  const out = [''];
  for (const ch of text) {
    const now = out[out.length - 1];
    if (g.measureText(now + ch).width <= width || '，。、；：！？）」'.includes(ch)) out[out.length - 1] = now + ch;
    else out.push(ch);
  }
  if (out.length <= most) return out;
  const cut = out.slice(0, most);
  cut[most - 1] = `${cut[most - 1].slice(0, -1)}…`;
  return cut;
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
  const w = g.measureText(NOTE).width;
  box(g, 20, 20, w + 36, 50, 8, 'rgb(13 19 25 / .82)');
  put(g, NOTE, 38, 54, { size: 26, weight: 700, color: '#fff' });

  g.fillStyle = INK;
  g.fillRect(0, H, W, strip);
  const [head, text] = caption(key, shot);
  put(g, head, 36, H + 62, { size: 42, weight: 900, color: '#fff', max: W - 72 });
  put(g, text, 36, H + 114, { size: 30, weight: 500, color: '#dfe7eb', max: W - 72 });
  put(g, `${NAME}　${SITE.replace('https://', '')}`, 36, H + 150, { size: 22, weight: 500, color: '#aebbc4', max: W - 72 });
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
  put(g, NAME, M + 68, 73, { size: 40, weight: 900, color: '#fff' });
  put(g, `${level.name}：${level.theme.split('，')[0]}`, W - M, 72, { size: 30, weight: 700, color: '#dfe7eb', align: 'right' });

  // 等級、總分、一句話評語
  put(g, r.grade, M, 330, { size: 230, weight: 900, color: MARKER });
  g.font = font(900, 230);
  const x = M + Math.max(170, g.measureText(r.grade).width) + 44;
  const wide = W - M - x;
  const n = put(g, String(r.total), x, 214, { size: 76, weight: 900, color: INK });
  put(g, '分', x + n + 10, 212, { size: 36, weight: 700, color: INK2 });
  const [title, text] = insight(sim, r);
  g.font = font(900, 44);
  lines(g, title, wide, 2).forEach((s, i) => put(g, s, x, 280 + i * 56, { size: 44, weight: 900 }));
  g.font = font(500, 29);
  const body = lines(g, text, W - M * 2, 4);
  body.forEach((s, i) => put(g, s, M, 408 + i * 44, { size: 29, color: '#2c3b47' }));

  // 三項得分
  let y = 408 + body.length * 44 + 28;
  const gap = 36;
  const bw = (W - M * 2 - gap * 2) / 3;
  [['重傷救治', r.parts.rescue, 50], ['後送時機', r.parts.timing, 30], ['現場管理', r.parts.scene, 20]].forEach(([name, v, max], i) => {
    const bx = M + i * (bw + gap);
    put(g, name, bx, y, { size: 28, weight: 700 });
    put(g, `${v} / ${max}`, bx + bw, y, { size: 28, weight: 700, align: 'right' });
    box(g, bx, y + 16, bw, 16, 5, '#e0e7ea');
    if (v) box(g, bx, y + 16, (bw * v) / max, 16, 5, MARKER);
  });

  // 底部由下往上排，剩下的空間留給時間軸
  const foot = H - 132;
  g.fillStyle = INK;
  g.fillRect(0, foot, W, 132);
  put(g, '換你來當後送官，一局約 5 分鐘', M, foot + 56, { size: 36, weight: 900, color: '#fff' });
  put(g, SITE.replace('https://', ''), M, foot + 100, { size: 28, weight: 700, color: '#9cc4f2' });
  put(g, '訓練遊戲，非真實事故', W - M, foot + 100, { size: 24, color: '#aebbc4', align: 'right' });

  const row = foot - 52;
  let rx = M;
  for (const sev of ['red', 'yellow', 'green']) {
    const b = r.bySev[sev];
    box(g, rx, row - 34, 46, 46, 7, FILL[sev]);
    put(g, SEV[sev], rx + 23, row, { size: 30, weight: 900, color: sev === 'yellow' ? '#2b2205' : '#fff', align: 'center' });
    rx += 60;
    rx += put(g, `送出 ${b.sent} / ${b.total}`, rx, row, { size: 30, weight: 700 }) + 40;
  }
  put(g, `死亡 ${r.died} 名`, W - M, row, { size: 30, weight: 700, color: r.died ? '#b3201c' : INK, align: 'right' });

  y += 92;
  put(g, '現場還有幾台車，我在什麼時候送了誰', M, y, { size: 30, weight: 900 });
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
  const x0 = x + 50;
  const X = (t) => x0 + ((w - 50 - 10) * t) / end;
  const most = Math.max(3, ...S.map((s) => s.cars));
  const Y = (n) => y + top - ((top - 12) * n) / most;

  for (let n = 0; n <= most; n += most > 6 ? 2 : 1) {
    g.fillStyle = '#d6dfe4';
    g.fillRect(x0, Y(n) - 1, w - 60, 2);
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
  for (const [a, b] of gaps) g.fillRect(X(a), y + 12, Math.max(3, X(Math.min(b, end)) - X(a)), top - 12);

  const step = new Path2D();
  S.forEach((s, i) => {
    if (i) step.lineTo(X(s.t), Y(s.cars)); else step.moveTo(X(0), Y(s.cars));
    step.lineTo(X(S[i + 1] ? S[i + 1].t : end), Y(s.cars));
  });
  const area = new Path2D(step);
  area.lineTo(X(end), Y(0));
  area.lineTo(X(0), Y(0));
  g.fillStyle = 'rgb(28 94 166 / .14)';
  g.fill(area);
  g.strokeStyle = MARKER;
  g.lineWidth = 4;
  g.lineJoin = 'round';
  g.stroke(step);

  const rowY = (i) => y + top + 14 + lane * (i + 0.5);
  lanes.forEach((sev, i) => {
    g.fillStyle = '#d6dfe4';
    g.fillRect(x0, rowY(i) - 1, w - 60, 2);
    put(g, SEV[sev], x0 - 16, rowY(i) + 9, { size: 25, weight: 700, align: 'right' });
  });
  // 時間太接近的圓點上下錯開
  const seen = {};
  const dot = (sev, d, count) => {
    const i = lanes.indexOf(sev);
    if (i < 0) return;
    const bad = d.verdict !== 'good';
    const cx = X(d.t);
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
  for (let m = 0; m * 60 <= end; m++) put(g, `${m}:00`, X(m * 60), y + h - 2, { size: 22, color: INK2, align: m ? 'center' : 'left' });
}

// ---------------------------------------------------------------- 分享頁
const jpeg = (canvas) => new Promise((done, fail) => { canvas.toBlob((b) => (b ? done(b) : fail(new Error('無法產生圖片'))), 'image/jpeg', 0.92); });
// 用 data: 而不是 blob:，安全政策不必放寬，App 內建瀏覽器長按儲存也比較可靠
const dataUrl = (blob) => new Promise((done) => { const f = new FileReader(); f.onload = () => done(f.result); f.readAsDataURL(blob); });
const INAPP = /FBAN|FBAV|FB_IAB|Instagram|\bLine\//i;

// 三張圖：成績卡、等到車的一刻、最後一秒
export async function makeImages(sim, r, level, shutter) {
  const shots = shutter?.shots || {};
  const need = `0123456789/:${NAME}${NOTE}${postText(sim, r, level)}${insight(sim, r).join('')}${level.theme}${Object.keys(shots).flatMap((k) => caption(k, shots[k])).join('')}重傷救治後送時機現場管理換你來當局約分鐘死亡名還有幾台車我在什麼時候了誰紅黃綠`;
  // 網頁字型依文字分批下載；畫到圖上之前要先備齊，連不上時改用裝置內建字型
  if (document.fonts) await Promise.race([Promise.all([500, 700, 900].map((w) => document.fonts.load(font(w, 40), need))), new Promise((ok) => { setTimeout(ok, 2500); })]).catch(() => {});
  const list = [{ key: 'card', label: '成績卡', canvas: drawCard(sim, r, level) }];
  if (shots.wait) list.push({ key: 'wait', label: shots.wait.view ? '等到車了' : '車最少時', canvas: drawShot('wait', shots.wait) });
  if (shots.end) list.push({ key: 'end', label: shots.end.over ? '完成後送' : '最後一秒', canvas: drawShot('end', shots.end) });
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
  root.innerHTML = '<h2>分享成績</h2><p class="lead">圖片製作中</p><div class="actions"><button type="button" class="btn" data-back>回檢討</button></div>';
  let list;
  try { list = await makeImages(sim, r, level, shutter); } catch (e) {
    console.error(e);
    const p = root.querySelector('.lead');
    if (p) p.textContent = '這台裝置無法製作圖片，可能是記憶體不足。請關閉其他分頁後再試一次。';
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
    <h2>分享成績</h2>
    <p class="fine">圖片只在您的裝置上產生，不會自動上傳。</p>
    <h3>${hold ? '長按圖片，儲存到手機' : '選擇圖片'}</h3>
    <div class="picks">${list.map((x, i) => `<figure><img src="${x.url}" alt="${x.label}">${hold ? `<figcaption>${x.label}</figcaption>` : `<button type="button" class="pick" role="checkbox" aria-checked="true" data-pick="${i}">${x.label}</button>`}</figure>`).join('')}</div>
    <h3>貼文內容</h3>
    <p class="fine">可以先修改。Facebook 不允許網頁代填貼文，請複製後自己貼上。</p>
    <textarea id="post" rows="11" spellcheck="false" aria-label="貼文內容"></textarea>
    <div class="actions pinned">
      <p class="done" role="status" hidden></p>
      ${hold ? '' : `<button type="button" class="btn primary" data-send></button>`}
      <button type="button" class="btn${hold ? ' primary' : ''}" data-copy>複製貼文</button>
      ${touch ? '' : '<a class="btn" href="https://www.facebook.com/" target="_blank" rel="noopener noreferrer">開啟 Facebook</a>'}
      <button type="button" class="btn" data-back>回檢討</button>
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
    send.textContent = n ? `${canShare ? '分享' : '下載'} ${n} 張圖片` : '請先選圖片';
  };
  const flip = (i) => { list[i].on = !list[i].on; draw(); };
  if (!hold) root.querySelectorAll('.picks figure').forEach((el, i) => { el.onclick = () => flip(i); });     // 點圖片或按鈕都可以
  root.querySelector('[data-copy]').onclick = async () => say(await copy(post.value) ? '貼文已複製，到 Facebook 發文時貼上即可。' : '這個瀏覽器無法自動複製，請長按上方文字，自行全選並複製。');
  if (send) {
    send.onclick = async () => {
      const copied = copy(post.value);              // 先複製再開分享選單；兩者都必須緊接在點擊之後
      if (canShare) {
        try {
          await navigator.share({ files: chosen().map((x) => x.file) });
          say(await copied ? '貼文已複製。在 Facebook 的貼文欄位長按貼上，就可以發布。' : '請再按「複製貼文」，到 Facebook 貼上。');
        } catch (e) {
          if (e.name !== 'AbortError') say('無法開啟分享選單。請長按上方的圖片儲存，再到 Facebook 發文。');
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
      say(await copied ? '圖片已下載，貼文也已複製。到 Facebook 發文時加入圖片並貼上文字。' : '圖片已下載。請再按「複製貼文」，到 Facebook 貼上。');
    };
  }
  draw();
}
