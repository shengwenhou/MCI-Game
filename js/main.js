// 主程式：畫面切換、操作、遊戲中介面
import { LEVELS, DURATION } from './levels.js';
import { Sim } from './sim.js';
import { score } from './scoring.js';
import { audio } from './audio.js';
import { bindNotice, gameEnded, gameStarted } from './collect.js';
import { renderDebrief, drawPlot, saveRecord, loadRecords, downloadRecord, recordDay, mmss, SEV } from './debrief.js';
import { Shutter, openShare } from './share.js';

const $ = (id) => document.getElementById(id);
const SEVS = ['red', 'yellow', 'green', 'black'];
const query = new URLSearchParams(location.search);
// 瀏覽器裡的紀錄不一定是本遊戲寫的，插入畫面前先轉成純文字
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const CAR = '<svg viewBox="0 0 36 22" aria-hidden="true"><path d="M1.5 5.2A1.7 1.7 0 0 1 3.2 3.5h18.3v13.2H1.5z" fill="#fff"/><path d="M22.5 5.5h4.7c.7 0 1.3.3 1.7.9l3 4.4 2 .8c.7.3 1.1.9 1.1 1.6v3.5H22.5z" fill="#fff"/><path d="M24.3 7.3h2.7l2.5 3.8h-5.2z" fill="#27333d"/><path d="M1.5 11h20v2.7h-20z" fill="#d8322b"/><path d="M8.7 5h2.1v1.6h1.6v2h-1.6v1.6H8.7V8.6H7.1v-2h1.6z" fill="#d8322b"/><path d="M14.5 1.2h5.4v2.3h-5.4z" fill="#ff5a4c"/><g fill="#27333d" stroke="#fff" stroke-width="1.5"><circle cx="8" cy="17.4" r="2.9"/><circle cx="28" cy="17.4" r="2.9"/></g></svg>';
const ICON = {
  pause: '<svg viewBox="0 0 24 24"><path d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z" fill="currentColor"/></svg>',
  on: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" fill="currentColor" stroke-linejoin="round"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.6a8 8 0 0 1 0 10.8"/></svg>',
  view: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5"/><path d="M4.3 3.8v3.9h3.9"/></svg>',
  off: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" fill="currentColor" stroke-linejoin="round"/><path d="m16 9.5 5 5m0-5-5 5"/></svg>',
};

let world;
let sim = null;
let level = null;
let mode = 'menu';      // menu | brief | count | play | done
let paused = false;
let selected = null;
let result = null;
let record = null;
let shutter = null;     // 這一局自動留下的畫面，供分享成績使用
let demo = null;
let countT = 0;

// ---------------------------------------------------------------- 畫面切換
function show(name) {
  document.body.dataset.screen = name;
  const el = { title: $('btn-enter'), brief: $('btn-go'), debrief: $('debrief-body') }[name];
  if (name === 'debrief' || name === 'share') $(name).scrollTop = 0;
  if (el && el.focus) el.focus({ preventScroll: true });
}

function goMenu() {
  audio.music('theme');
  mode = 'menu';
  paused = false;
  $('pause').hidden = true;
  $('radio').innerHTML = '';
  $('toasts').innerHTML = '';
  $('count').innerHTML = '';
  select(null);
  sim = null;
  shutter = null;
  renderLevels();
  startDemo();
  show('menu');
}

// 選單背景：由系統自動示範一局
function startDemo() {
  const lv = LEVELS.medium;
  demo = { sim: new Sim(lv), next: 2 };
  world.menuMode = true;
  world.bind(demo.sim, lv);
  for (let i = 0; i < 280; i++) { stepDemo(0.1); world.update(0.1); }
}

function stepDemo(dt) {
  const s = demo.sim;
  s.update(dt);
  if (s.over) return startDemo();
  if (s.t < demo.next || !s.parked.length) return undefined;
  const ready = (sev) => s.onMat(sev).find((p) => s.isReady(p));
  const p = ready('red') || ready('yellow') || (s.assessGreen() === 'good' ? ready('green') : null);
  if (p) { s.dispatch(p.id, true); demo.next = s.t + 2.5; }
  return undefined;
}

function renderLevels() {
  const best = {};
  for (const r of loadRecords()) if (!best[r.level] || r.total > best[r.level].total) best[r.level] = r;
  const extra = { easy: '陸續到場', medium: '途中會增援，也會調走', hard: '每一趟都要算' };
  $('levels').innerHTML = Object.values(LEVELS).map((L) => `
    <button type="button" class="level" data-level="${L.key}">
      <h3>${L.name}</h3>
      <span class="theme">${L.theme}</span>
      <span class="cars" aria-label="${L.fleet} 台救護車">${CAR.repeat(L.fleet)}</span>
      <small>${L.fleet} 台車，${extra[L.key]}${best[L.key] ? `。最佳成績 ${esc(best[L.key].grade)}（${best[L.key].total} 分）` : ''}</small>
    </button>`).join('');
}

function openBrief(key) {
  level = LEVELS[key];
  mode = 'brief';
  $('brief-title').textContent = `${level.name}：${level.theme}`;
  $('brief-text').textContent = level.brief;
  audio.music('theme');
  show('brief');
}

// ---------------------------------------------------------------- 一局
function startGame(seed) {
  audio.init();
  audio.calm();
  audio.music('play', true);
  demo = null;
  result = null;
  sim = new Sim(level, seed ?? Math.floor(Math.random() * 1e9));
  gameStarted(level);
  shutter = new Shutter(sim);
  world.bind(sim, level);
  world.menuMode = false;
  resetView();
  $('radio').innerHTML = '';
  $('toasts').innerHTML = '';
  select(null);
  wire(sim);
  show('play');
  drawHud();
  measureInsets();
  mode = 'count';
  countT = 3.2;
  lastCount = 0;
}

function wire(s) {
  s.on('carArrives', () => audio.car())
    .on('alert', (a) => radio(a))
    .on('alertHit', (a) => {
      if (a.type === 'recall') toast(`${a.n} 台救護車已調離，現場能量下降`, 'warn');
    })
    .on('allClear', () => radio({ type: 'clear' }))
    .on('turn', ({ p }) => {
      audio.turn();
      if (p.cared) toast(`一名${SEV[p.sev]}色傷患病情突然變差，圈圈會繼續減少`, 'bad');
    })
    .on('worsen', ({ from, cared }) => {
      if (from === 'green') { toast('一名綠色傷患症狀加重，改列黃色', 'warn'); audio.warn(); } else if (from === 'yellow') {
        toast(cared ? '一名黃色傷患病情惡化，改列紅色' : '一名黃色傷患無人照顧，惡化為紅色', 'bad');
        audio.warn();
      } else {
        toast('一名紅色傷患在等待中死亡', 'bad');
        audio.loss();
        document.body.classList.remove('loss');
        void document.body.offsetWidth;
        document.body.classList.add('loss');
      }
    })
    .on('left', () => toast('一名輕傷無人看顧，自行離開現場', 'warn'))
    .on('noCar', ({ p, cause }) => {
      audio.noCar();
      const d = cause[0];
      const c = d && s.cars[d.carId];
      const back = c ? Math.ceil(c.timer + (c.state === 'loading' ? s.tripTime(c.load.length - 1) : 0)) : 0;
      toast(`${SEV[p.sev]}色傷患可以送了，現場沒有車${d ? `。「${d.car}」正載著${d.sev === 'green' ? '輕傷' : '黑色'}，約 ${back} 秒後返回` : ''}`, 'bad nocar', 4600);
    })
    .on('end', finish);
}

function finish() {
  mode = 'done';
  select(null);
  audio.music(null);
  audio.end();
  result = score(sim);
  record = saveRecord(sim, result, level);
  gameEnded(level, result);
  setTimeout(() => {
    if (mode !== 'done') return;
    show('debrief');
    renderDebrief($('debrief-body'), sim, result, level);
  }, 1300);
}

// ---------------------------------------------------------------- 無線電與提示
const CALLS = {
  wave: (a) => ['搜救組', `車廂內還有 ${a.n} 名受困傷患，即將送出，紅色與黃色為主。`, 'bad'],
  recall: (a) => ['派遣員', `他處發生重大事故，現場將調走 ${a.n} 台救護車。`, 'bad'],
  reinforce: (a) => ['派遣員', `增援救護車 ${a.n} 台已出發，即將抵達。`, 'good'],
  clear: () => ['搜救組', '傷患已全部救出，後續不會再有新傷患。', 'good'],
};

function radio(a) {
  const [who, text, tone] = CALLS[a.type](a);
  const el = document.createElement('div');
  el.className = `call ${tone}`;
  el.innerHTML = `<b>${who}：</b>${text}${a.lead ? ' <span class="eta"></span><i class="bar"></i>' : ''}`;
  $('radio').prepend(el);
  audio.radio();
  el.alert = a.lead ? a : null;
  el.until = sim.t + (a.lead ? a.lead + 1 : 6);
}

function tickRadio() {
  for (const el of [...$('radio').children]) {
    if (sim.t > el.until) { el.remove(); continue; }
    if (!el.alert) continue;
    const left = Math.max(0, el.alert.at - sim.t);
    el.querySelector('.eta').textContent = left > 0 ? `${Math.ceil(left)} 秒` : '';
    el.querySelector('.bar').style.transform = `scaleX(${left / el.alert.lead})`;
  }
}

// 一次只留一則；內容相同就累計次數，不重複堆疊
function toast(text, tone = '', ms = 2800) {
  const box = $('toasts');
  const old = box.lastElementChild;
  const n = old && old.dataset.text === text ? Number(old.dataset.n) + 1 : 1;
  const el = document.createElement('div');
  el.className = `toast ${tone}`;
  el.dataset.text = text;
  el.dataset.n = n;
  el.textContent = n > 1 ? `${text} ×${n}` : text;
  box.replaceChildren(el);
  setTimeout(() => el.remove(), ms);
}

// ---------------------------------------------------------------- 操作
function select(id) {
  selected = id;
  if (world) world.select(id);
  if (sim) drawCard();
}

// 同色之中優先挑「可以送」且最危急的；重複按則輪到下一位
function pickNext(sev) {
  const list = sim.onMat(sev).filter((p) => sev !== 'black' || !p.covered)
    .sort((a, b) => (sim.isReady(b) - sim.isReady(a)) || (a.health - b.health) || (a.id - b.id));
  if (!list.length) return;
  const at = list.findIndex((p) => p.id === selected);
  audio.select();
  const { id } = list[(at + 1) % list.length];
  select(id);
  world.follow(id);
}

const stock = (d) => `現場還有 ${d.carsLeft} 台車${d.soon ? `，${d.soon} 台即將到場` : ''}`;
const PRAISE = {
  good: (d) => (d.sev === 'green' ? [`時機適當，${d.n > 1 ? `${d.n} 名同車，` : ''}${stock(d)}`, 'good'] : [`${SEV[d.sev]}色${d.n > 1 ? '與 1 名綠色同車' : ''}送出`, 'good']),
  tight: (d) => [`偏緊：送走輕傷後，現場只剩 ${d.carsLeft} 台車`, 'warn'],
  early: (d) => [`過早：${d.urgent ? `還有 ${d.urgent} 名紅黃傷患，` : ''}現場只剩 ${d.carsLeft} 台車${sim.waveAlert ? '，第二波就要到了' : ''}`, 'bad'],
  late: () => ['紅色送出，但有車之後仍等了一段時間', 'warn'],
  order: () => ['還有紅色在等車，這台車先給了黃色', 'warn'],
  waste: () => ['黑色占用了一台救護車與兩名救護員', 'bad'],
};

// share：綠色坐滿一車，或讓黃色多帶一名綠色
function dispatch(share = false) {
  if (mode !== 'play' || paused || selected === null) return;
  const res = sim.dispatch(selected, share);
  if (!res.ok) { audio.error(); return; }
  const [text, tone] = PRAISE[res.verdict](res.rec);
  toast(text, tone);
  if (tone === 'good') audio.dispatch(); else audio.warn();
  select(null);
}

function act() {
  const p = sim && sim.patients.find((x) => x.id === selected);
  if (!p || mode !== 'play' || paused) return;
  if (p.sev === 'black') {
    if (sim.cover(p.id)) { audio.cover(); toast('已覆蓋，交由警方處理', 'good'); }
    select(null);
  } else dispatch();
}

// 視角偏離預設時才出現「回正」按鈕
function showView() { $('btn-view').hidden = !world.turned; }
function resetView() { world.home(); showView(); }

function setPaused(v) {
  if (mode !== 'play' && mode !== 'count') return;
  paused = v;
  $('pause').hidden = !v;
  audio.hush(v);
  if (v) $('btn-resume').focus();
}

// 配樂的緊張程度：隨時間緩升，再看缺多少照顧人手、等不到車的紅黃傷患，以及最後 30 秒
function tension() {
  const gap = sim.demand - sim.staffOnScene;
  const stuck = ['red', 'yellow'].reduce((n, v) => n + sim.onMat(v).filter((p) => sim.isReady(p)).length, 0) - sim.parked.length;
  const x = Math.max(0.1 + 0.35 * sim.t / DURATION, sim.demand ? 0.5 + 0.1 * gap : 0, stuck > 0 ? 0.45 + 0.13 * stuck : 0, DURATION - sim.t < 30 ? 0.85 : 0);
  return Math.max(0, Math.min(1, x));
}

// ---------------------------------------------------------------- 介面更新
const memo = {};
function put(id, v) { if (memo[id] !== v) { memo[id] = v; $(id).textContent = v; } }
function html(id, v) { if (memo[`h${id}`] !== v) { memo[`h${id}`] = v; $(id).innerHTML = v; } }

const aloneAt = new Map();          // 傷患 → 開始無人照顧的時間
function drawHud() {
  const left = Math.max(0, DURATION - sim.t);
  put('clock', mmss(Math.ceil(left)));
  $('clock').parentElement.classList.toggle('late', left < 30);

  put('cars-n', String(sim.parked.length));
  if (sim.parked.length) $('toasts').querySelector('.nocar')?.remove();      // 車到了，「沒有車」的提示就收掉
  const eta = (c) => (c.state === 'enroute' ? c.timer - sim.t : c.state === 'away' ? c.timer : 0);
  const rank = { parked: 0, loading: 1, arriving: 2, away: 3, enroute: 3 };
  // 車子實際駛離前都標示「上車」，與畫面看到的車輛數一致
  const boarding = (c) => c.state === 'loading' || (c.state === 'away' && world.fleet.loading(c.id));
  const order = (c) => (boarding(c) ? 1 : rank[c.state]);
  let seen = false;
  const moving = {};                // 已派車、畫面上還沒離開的傷患
  for (const c of world.fleet.cars.values()) if (c.phase === 'parked' && c.patient && (c.busy || c.leaving)) {
    moving[c.patient.sev] = (moving[c.patient.sev] || 0) + 1;
    if (c.riders.length) moving.green = (moving.green || 0) + c.riders.length;
  }
  const line = sim.fleet.sort((a, b) => order(a) - order(b) || eta(a) - eta(b));
  // 直式或較窄的畫面放不下整排車時，同狀態的車合併成一格
  const few = (world.layoutName === 'tall' || innerWidth < 1021) && line.length > 6;
  const nP = sim.parked.length;
  const nB = line.filter(boarding).length;
  let k = 0;
  html('pips', line.map((c) => {
    if (few && (c.state === 'parked' || boarding(c))) {
      const n = c.state === 'parked' ? nP : nB;
      const first = k === 0 || (c.state !== 'parked' && k === nP);
      k++;
      return first ? `<li class="${c.state === 'parked' ? 'here' : 'load'} sum">${CAR}<span>${c.state === 'parked' ? '可派' : '上車'} ${n}</span></li>` : '';
    }
    if (c.state === 'parked') return `<li class="here">${CAR}<span>可派</span></li>`;
    if (boarding(c)) return `<li class="load">${CAR}<span>上車</span></li>`;
    const away = c.state !== 'arriving';
    const next = !seen;
    seen = true;
    return `<li class="away${next ? ' next' : ''}">${CAR}<span>${away ? `${Math.max(1, Math.ceil(eta(c)))} 秒` : '進場'}</span></li>`;
  }).join(''));

  const staff = sim.staffOnScene;
  const need = sim.demand;
  put('staff-n', String(staff));
  put('need-n', String(need));
  const load = staff ? need / staff : need ? 2 : 0;
  const state = load > 1 ? 'over' : load > 0.75 ? 'tight' : 'ok';
  $('care').dataset.state = state;
  put('care-state', { ok: '充裕', tight: '吃緊', over: '不足' }[state]);
  $('gauge').style.width = `${Math.min(100, load * 100)}%`;

  html('chips', SEVS.map((s, i) => {
    const list = sim.onMat(s).filter((p) => s !== 'black' || !p.covered);
    const ready = list.filter((p) => sim.isReady(p)).length;
    // 剛放下的傷患，救護員還在走過去，不急著示警
    for (const p of list) if (p.cared) aloneAt.delete(p.id); else if (!aloneAt.has(p.id)) aloneAt.set(p.id, sim.t);
    const alone = s !== 'black' && list.some((p) => !p.cared && sim.t - aloneAt.get(p.id) > 2);
    const sub = !list.length ? (moving[s] ? `上車中 ${moving[s]}` : '無') : s === 'black' ? '待覆蓋' : alone ? '無人照顧' : `可送 ${ready}`;
    return `<button type="button" class="chip${alone ? ' alert' : ''}" data-sev="${s}" style="--sev:var(--${s})" ${list.length ? '' : 'disabled'}
      title="選取${SEV[s]}色傷患（${i + 1}）"><i>${SEV[s]}</i><b>${list.length}</b><span>${sub}</span></button>`;
  }).join(''));
  const onlyBlack = sim.allClear && !sim.patients.some((p) => p.sev !== 'black' && ['mat', 'incoming'].includes(p.state))
    && sim.onMat('black').some((p) => !p.covered);
  put('card-empty', onlyBlack ? '只剩黑色傷患，請覆蓋並交由警方' : '點選地墊上的傷患，或按顏色選取最急的一位');
  drawCard();
}

function drawCard() {
  const p = selected === null ? null : sim.patients.find((x) => x.id === selected);
  if (p && p.state !== 'mat') { selected = null; world.select(null); drawCard(); return; }
  if ($('card').hidden !== !p) { $('card').hidden = !p; $('card-empty').hidden = !!p; measureInsets(); }
  if (!p) { world.mates = []; return; }
  const card = $('card');
  card.dataset.sev = p.sev;
  card.style.setProperty('--sev', `var(--${p.sev})`);
  put('card-sev', `${SEV[p.sev]}色`);
  put('card-note', p.note);
  const car = sim.nextCar;
  const after = sim.after();
  const btn = $('btn-act');
  const alt = $('btn-alt');
  // 共乘按鈕：黃、綠一律顯示，不能用時只變灰，主按鈕才不會在點下去的瞬間移位
  const riders = car && sim.isReady(p) ? sim.riders(p) : [];
  world.mates = riders.map((q) => q.id);
  alt.hidden = p.sev === 'red';

  if (p.sev === 'black') {
    html('card-after', '不占用後送能量，覆蓋後由警方接手。');
    html('btn-act', '覆蓋，交由警方');
    btn.disabled = false;
    html('btn-alt', '派車後送');
    alt.disabled = !car;
    return;
  }
  const n = riders.length;
  const late = n ? `晚 ${Math.round(sim.extraTime(n))} 秒回來` : !car || p.prep > 0 ? '同車後送' : p.sev === 'yellow' ? '現場沒有綠色' : '沒有其他綠色';
  html('btn-alt', `${p.sev === 'yellow' ? '加 1 名綠色' : n ? `${n + 1} 名一起送` : '一起送'}<small>${late}</small>`);
  alt.disabled = !n;
  let tail = `派車後，現場剩 <b>${after.cars}</b> 台車、<b>${after.staff}</b> 名救護員。`;
  if (p.sev === 'green' && car && level.key === 'easy') {
    tail += { good: '有餘裕，可以送。', tight: '會偏緊。', early: '現在送太早。' }[sim.assessGreen()];
  }
  if (!p.cared && p.sev !== 'green') tail = `<b class="no">沒有救護員照顧，傷情正在惡化。</b>${tail}`;
  else if (p.unstable) tail = `<b class="no">病情不穩，${p.sev === 'red' ? '可能死亡' : `可能轉${p.sev === 'green' ? '黃' : '紅'}`}。</b>${tail}`;
  if (p.prep > 0) {
    html('card-after', p.cared ? '救護員正在處置，完成後才能搬運。' : '<b class="no">沒有救護員可以處置，傷情正在惡化。</b>');
    html('btn-act', `處置中<small>還要 ${Math.ceil(p.prep)} 秒</small>`);
    btn.disabled = true;
  } else if (!car) {
    const eta = sim.cars.filter((c) => !c.recalled && ['away', 'arriving', 'enroute'].includes(c.state))
      .map((c) => (c.state === 'enroute' ? c.timer - sim.t : c.timer));
    html('card-after', '現場沒有救護車，傷患只能在地墊上等。');
    html('btn-act', `無車可派${eta.length ? `<small>最快 ${Math.max(1, Math.ceil(Math.min(...eta)))} 秒後到場</small>` : ''}`);
    btn.disabled = true;
  } else {
    html('card-after', tail);
    html('btn-act', `派車後送<small>${car.name}</small>`);
    btn.disabled = false;
  }
}

function measureInsets() {
  const top = $('top').getBoundingClientRect();
  const dock = $('dock').getBoundingClientRect();
  if (!top.height) return;
  document.documentElement.style.setProperty('--top-h', `${top.bottom}px`);
  document.documentElement.style.setProperty('--dock-h', `${innerHeight - dock.top + 12}px`);
  // 以卡片展開時的高度預留，避免選取時鏡頭跳動
  const reserve = innerWidth <= 760 ? 118 : innerHeight <= 480 ? 58 : 84;
  world.setInsets({ top: top.bottom + (innerHeight <= 480 ? 2 : 8), bottom: Math.min(innerHeight * 0.3, reserve), left: 8, right: 8 });
}

// ---------------------------------------------------------------- 事件
function bindInput() {
  bindNotice();
  new ResizeObserver(measureInsets).observe($('dock'));      // 傷情卡文字換行時，提示跟著往上移
  document.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.level) { audio.init(); audio.select(); openBrief(t.dataset.level); } else if ('home' in t.dataset) goMenu();
    else if ('again' in t.dataset) startGame();
    else if ('save' in t.dataset) downloadRecord(record);
    else if ('post' in t.dataset) { settle(); show('share'); openShare($('share-body'), sim, result, level, shutter); }
    else if ('back' in t.dataset) { show('debrief'); drawPlot($('plot'), sim); }
    else if (t.dataset.sev && mode === 'play' && !paused) pickNext(t.dataset.sev);
    else if (t.dataset.rec) downloadRecord(loadRecords()[Number(t.dataset.rec)]);
  });
  $('btn-go').onclick = () => startGame();
  $('btn-act').onclick = act;
  $('btn-alt').onclick = () => dispatch(true);
  $('btn-pause').innerHTML = ICON.pause;
  $('btn-view').innerHTML = `${ICON.view}回正`;
  $('btn-view').onclick = resetView;
  $('btn-pause').onclick = () => setPaused(true);
  $('btn-resume').onclick = () => setPaused(false);
  const mute = () => {
    for (const b of document.querySelectorAll('[data-mute]')) {
      b.innerHTML = audio.on ? ICON.on : ICON.off;
      b.setAttribute('aria-label', audio.on ? '關閉聲音' : '開啟聲音');
    }
  };
  mute();
  const tune = () => { $('btn-music').textContent = `配樂：${audio.musicOn ? '開' : '關'}`; };
  tune();
  $('btn-music').onclick = () => { audio.toggleMusic(paused); tune(); };
  for (const b of document.querySelectorAll('[data-mute]')) b.onclick = () => { audio.toggle(); mute(); };
  $('btn-records').onclick = () => {
    const list = loadRecords();
    $('records-list').innerHTML = list.length ? list.map((r, i) => `<div class="rec"><div><b>${esc(r.levelName)} ${esc(r.grade)}（${r.total} 分）</b><br><span class="fine">${recordDay(r)}，${esc(r.title)}</span></div>
      <button type="button" class="btn" data-rec="${i}">下載</button></div>`).join('') : '<p style="margin-top:14px">還沒有紀錄，先玩一局吧。</p>';
    show('records');
  };

  // 單指：點選傷患，左右拖曳轉動視角，上下拖曳調整俯角。兩指：張合縮放，同時移動可平移
  const cv = $('stage');
  const live = () => mode === 'play' || mode === 'count';
  const touch = new Map();
  let down = null;
  let pinch = null;
  const spread = () => { const [a, b] = [...touch.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) }; };
  cv.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    if (e.isPrimary) touch.clear();
    touch.set(e.pointerId, { x: e.clientX, y: e.clientY });
    down = touch.size === 1 ? { x: e.clientX, y: e.clientY, drag: false } : null;
    pinch = null;
    if (touch.size === 2 && live()) { const m = spread(); pinch = { ...m, grip: world.grab(m.x, m.y) }; }
  });
  addEventListener('pointermove', (e) => {
    const p = touch.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX; p.y = e.clientY;
    if (!live()) return;
    if (pinch) {
      const m = spread();
      world.zoom(pinch.grip, m.x, m.y, m.d / pinch.d);
      showView();
      return;
    }
    if (!down) return;
    if (!down.drag) {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < 14) return;
      down = { x: e.clientX, y: e.clientY, drag: true, yaw: world.yawGoal, tilt: world.tiltGoal };     // 從這裡起算，畫面才不會跳一下
    }
    world.orbit(down.yaw - (e.clientX - down.x) * 0.0022, down.tilt + (e.clientY - down.y) * 0.003);
    showView();
  });
  const lift = (e) => {
    if (!touch.delete(e.pointerId)) return;
    if (down && !down.drag && e.type === 'pointerup' && e.target === cv && mode === 'play' && !paused) {
      const id = world.pick(e.clientX, e.clientY);
      if (id !== null && id !== selected) audio.select();
      select(id);
    }
    down = pinch = null;                // 縮放後先離開一指時，留著的那一指不會誤轉畫面，也不會誤選傷患
  };
  addEventListener('pointerup', lift);
  addEventListener('pointercancel', lift);
  // 電腦：滾輪，或觸控板兩指張合（Chrome、Edge、Firefox 會送出帶 ctrlKey 的滾輪事件，Safari 則是 gesture 事件）
  const zoomAt = (x, y, k) => { world.zoom(world.grab(x, y), x, y, k); showView(); };
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (!live() || paused) return;
    const dy = Math.max(-160, Math.min(160, e.deltaY * (e.deltaMode === 1 ? 16 : 1)));
    zoomAt(e.clientX, e.clientY, Math.exp(-dy * (e.ctrlKey ? 0.012 : 0.0016)));
  }, { passive: false });
  let scale0 = 1;
  for (const k of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(k, (e) => {
    if (!live()) return;                // 說明頁與檢討頁仍可用瀏覽器本身的放大功能
    e.preventDefault();
    if (k === 'gesturechange' && !touch.size && !paused && e.target === cv) zoomAt(e.clientX, e.clientY, e.scale / scale0);
    scale0 = k === 'gesturestart' ? 1 : e.scale;
  }, { passive: false });

  addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.key === 'm' || e.key === 'M') $('btn-mute').click();
    if (mode !== 'play') return;
    if (e.key === 'p' || e.key === 'P') setPaused(!paused);
    if (paused) return;
    if (e.key === 'r' || e.key === 'R') resetView();
    const i = ['1', '2', '3', '4'].indexOf(e.key);
    if (i >= 0) pickNext(SEVS[i]);
    if (e.key === 'Escape') select(null);
    if ((e.key === 'g' || e.key === 'G') && selected !== null && !$('btn-alt').hidden) { if (!$('btn-alt').disabled) dispatch(true); else audio.error(); }
    if ((e.key === 'Enter' || e.key === ' ') && selected !== null && !document.activeElement.closest?.('#top')) {
      e.preventDefault();
      if (!$('btn-act').disabled) act(); else audio.error();
    }
  });
  addEventListener('resize', refit);
  new ResizeObserver(checkSize).observe(cv);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (mode === 'play') setPaused(true); audio.sleep(); } else audio.wake();
  });
  for (const k of ['pointerdown', 'click', 'keydown']) addEventListener(k, (e) => audio.wake(e.isTrusted), true);       // iPhone 接完電話後也要再碰一下畫面才能恢復聲音
}

function refit() {
  world.resize();
  if (sim) measureInsets();
  showView();
  if (mode === 'done' && $('plot')) drawPlot($('plot'), sim);
}

// 手機從其他 App 跳轉過來、轉向或收合網址列時，resize 通知可能漏掉，或在版面更新前就送出，
// 因此直接比對畫布的實際大小，不一致就重算；否則畫面會被拉長，鏡頭也會退得太遠
function checkSize() {
  const { clientWidth: w, clientHeight: h } = $('stage');
  if (w && h && (w !== world.w || h !== world.h)) refit();
}

// ---------------------------------------------------------------- 主迴圈
let last = 0;
let frames = 0;
let hudT = 0;
let lastCount = 0;

function advance(dt) {
  if (mode === 'count') {
    countT -= dt;
    const n = Math.ceil(countT);
    if (countT <= 0) { mode = 'play'; $('count').innerHTML = ''; audio.go(); } else if (n !== lastCount && n <= 3) {
      lastCount = n;
      $('count').innerHTML = `<span>${n}</span>`;
      audio.tick();
    }
  } else if (mode === 'play') {
    sim.update(dt);
    tickRadio();
    hudT -= dt;
    if (hudT <= 0 && sim) { hudT = 0.1; drawHud(); audio.tension(tension()); }
  } else if (demo) stepDemo(dt);
}

function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - last) / 1000;
  last = now;
  const dt = Math.min(raw, 0.1);
  if (++frames % 20 === 0) checkSize();
  if (!paused) { advance(dt); world.update(dt); }
  world.render();
  if (!paused) shoot(dt);
  if (raw < 0.25) world.tune(raw * 1000);
}

// 提早結束時，規則上已全部送出，畫面卻可能還在上車：分享前快轉到最後一批上車，圖片才與成績一致
function settle() {
  const end = shutter.shots.end;
  if (end && !(end.over && end.view.boarding)) return;
  for (let i = 0; i < 2400 && world.fleet.inView(world.camera, { top: 0, bottom: 0 }).boarding; i++) world.update(0.05);
  world.render();           // 手機的陰影隔格更新：先畫一次，拍的時候影子才對得上
  shoot(1, false);
}

// 到了該留影的時刻，把剛畫好的 3D 畫面存一份；不含上下的操作面板
function shoot(dt, fresh = true) {
  if (!shutter || (mode !== 'play' && mode !== 'done')) return;
  // 裁掉被面板蓋住的上緣；直式畫面的下緣多半是空的路面，也裁掉一些
  const crop = { top: world.insets.top / world.h, bottom: world.w > world.h ? 0 : (world.insets.bottom * 0.5) / world.h };
  const key = shutter.due(dt, () => world.fleet.inView(world.camera, crop));
  if (!key) return;
  if (!fresh) world.render();
  shutter.take(key, $('stage'), crop);
}

(async function boot() {
  audio.init();             // 先下載片頭音樂；真正發聲要等使用者點過畫面
  try {
    const { STAGE_TEXT } = await import('./stage.js');
    const { World } = await import('./world.js');
    if (document.fonts) await Promise.race([Promise.all([document.fonts.load('900 40px "Noto Sans TC"', STAGE_TEXT), document.fonts.load('700 40px "Noto Sans TC"', STAGE_TEXT)]), new Promise((r) => { setTimeout(r, 2500); })]);
    world = await World.create($('stage'), (k) => { const b = $('load-bar'); if (b) b.style.transform = `scaleX(${k})`; });
  } catch (err) {
    console.error(err);
    // 分清楚是網路問題還是裝置問題，使用者才知道該怎麼辦
    const gl = (() => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; } })();
    const text = !gl || typeof DecompressionStream === 'undefined'
      ? '這台裝置的瀏覽器無法顯示 3D 畫面。請更新瀏覽器，或改用 Chrome、Safari、Edge 開啟。'
      : err.message === 'THREE_UNAVAILABLE'
        ? '無法下載 3D 元件。請確認網路可連到 cdn.jsdelivr.net，再重新載入。'
        : '現場素材沒有下載完成，可能是網路中斷。請確認連線後重新載入。';
    $('loading').innerHTML = `<p>${text}</p><button type="button" class="btn primary">重新載入</button>`;
    $('loading').querySelector('button').onclick = () => location.reload();
    return;
  }
  bindInput();
  goMenu();
  const enter = () => { if (Object.hasOwn(LEVELS, query.get('level'))) openBrief(query.get('level')); else show('menu'); };
  // 瀏覽器在第一次點擊前不能出聲，所以先停在片頭，點了之後音樂與選單一起進場
  $('btn-enter').onclick = () => { audio.init(); audio.music('theme', true); enter(); };
  if (audio.waiting) show('title'); else enter();
  if (query.has('debug')) {
    window.__mci = {
      get sim() { return sim; }, get world() { return world; }, get mode() { return mode; },
      start(key, seed) { level = LEVELS[key]; startGame(seed); countT = 0.01; },
      // 快轉：用固定打法推進到指定秒數，供檢查畫面使用
      run(to, policy) {
        let next = sim.t;
        while (mode !== 'done' && sim.t < to) {
          advance(0.05); world.update(0.05); shoot(0.05, false);
          if (policy && mode === 'play' && sim.t >= next && sim.parked.length) {
            const o = policy(sim);           // 回傳傷患，或 { p, share: true } 表示共乘
            if (o) { select((o.p || o).id); dispatch(!!o.share); next = sim.t + 2.2; }
          }
        }
        drawHud(); world.render();
      },
    };
  }
  requestAnimationFrame((t) => { last = t; frame(t); });
}());
