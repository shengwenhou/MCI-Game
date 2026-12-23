// 規則引擎：純邏輯，不碰 DOM 與 3D，可用 Node 直接跑（見 tools/balance.mjs）。
// 核心概念：車輛停在現場 = 有車可送 + 有 2 名救護員在照顧傷患。車開走，兩者一起離開。

import {
  DURATION, RESERVE, BASE_STAFF, STAFF_PER_CAR, CARE, SEATS, SHARE, DECAY, TURN, CALLSIGNS, NOTES,
} from './levels.js';

export const WALK_IN = 6.5;      // 傷患從事故點送到地墊
export const LOAD_TIME = 4.2;  // 上擔架、推上車
export const DRIVE_IN = 3.2;   // 救護車進場

const SOON = 10;             // 幾秒內到場的車視為「即將可用」
const URGENT = { red: true, yellow: true };

export function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Sim {
  constructor(level, seed = Date.now()) {
    this.level = level;
    this.rng = makeRng(seed);
    this.dice = makeRng(seed ^ 0x5bd1e995);   // 病情突變另用一組亂數，不影響傷患與車輛的排程
    this.findSlot = null;    // 由 3D 場景提供：在新地墊上找離傷患最近的空位
    this.carReady = null;    // 由 3D 場景提供：這台車在畫面上是否已經停妥
    this.t = 0;
    this.over = false;
    this.patients = [];
    this.cars = [];
    this.staff = [];
    this.dispatches = [];
    this.samples = [];
    this.alerts = [];        // 已宣布、尚未發生的突發狀況
    this.history = [];       // 已宣布的狀況（結算用）
    this.allClear = false;
    this.listeners = {};
    this.idleSec = 0;        // 車輛有餘裕、輕傷卻沒送的累計秒數
    this._idleRun = 0;
    this._sampleT = 0;
    this._nextId = 1;
    this._names = shuffle([...CALLSIGNS], this.rng);

    for (let i = 0; i < BASE_STAFF; i++) this._addStaff(null);
    this._planArrivals();
    this._planEvents();
    for (let i = 0; i < level.fleet; i++) {
      const parked = i < level.startCars;
      this._addCar(parked ? 0 : 8 + (i - level.startCars) * level.carInterval, parked);
    }
  }

  on(type, fn) { (this.listeners[type] ||= []).push(fn); return this; }
  emit(type, data) { for (const fn of this.listeners[type] || []) fn(data); }

  // ---------- 開局排程 ----------
  _planArrivals() {
    const L = this.level;
    this.script = L.scripts[Math.floor(this.rng() * L.scripts.length)]
      .map((e) => ({ ...e, t: e.t + (this.rng() - 0.5) * 12 }));
    const left = { ...L.patients };
    const waves = [];
    for (const e of this.script) {
      if (e.type !== 'wave') continue;
      left.red -= e.red; left.yellow -= e.yellow;
      const list = shuffle([...Array(e.red).fill('red'), ...Array(e.yellow).fill('yellow')], this.rng);
      list.forEach((sev, i) => waves.push({ t: e.t + e.lead + i * 2.2, sev }));
    }
    // 能走的先出來：綠色偏早、紅色與黑色偏晚（受困者較慢救出）
    const bias = { green: [0, 0.8], yellow: [0.1, 1], red: [0.12, 1], black: [0.3, 0.9] };
    const pool = [];
    for (const sev of Object.keys(left)) {
      for (let i = 0; i < left[sev]; i++) {
        const [a, b] = bias[sev];
        // 分層抽樣，避免同色全部擠在同一時段
        const u = (i + this.rng()) / left[sev];
        pool.push({ sev, k: a + (b - a) * u });
      }
    }
    pool.sort((x, y) => x.k - y.k);
    const n = pool.length;
    const { opening } = L;
    this.queue = pool.map((p, i) => ({
      sev: p.sev,
      t: i < opening ? 0.5 + i * 1.1
        : 6 + ((i - opening + 0.4 + this.rng() * 0.5) / (n - opening)) * (L.lastArrival - 6),
    })).concat(waves).sort((a, b) => a.t - b.t);
    this.totalPatients = this.queue.length;
  }

  _planEvents() {
    this.pending = [...this.script].sort((a, b) => a.t - b.t);
  }

  _addStaff(carId) {
    const s = { id: this.staff.length, carId, onScene: carId === null, task: null };
    this.staff.push(s);
    return s;
  }

  _addCar(arriveAt, parked = false) {
    const car = {
      id: this.cars.length,
      name: this._names[this.cars.length % this._names.length],
      state: parked ? 'parked' : 'enroute',   // enroute | arriving | parked | loading | away | gone
      timer: arriveAt,
      slot: -1,
      load: null,
      recalled: false,
      trips: 0,
    };
    this.cars.push(car);
    for (let i = 0; i < STAFF_PER_CAR; i++) this._addStaff(car.id);
    if (parked) { car.slot = this._freeSlot(); this._setCrew(car, true); }
    return car;
  }

  _freeSlot() {
    const used = new Set(this.cars.filter((c) => ['arriving', 'parked', 'loading'].includes(c.state)).map((c) => c.slot));
    let i = 0;
    while (used.has(i)) i++;
    return i;
  }

  _setCrew(car, onScene) {
    for (const s of this.staff) if (s.carId === car.id) { s.onScene = onScene; if (!onScene) s.task = null; }
  }

  // ---------- 查詢 ----------
  get fleet() { return this.cars.filter((c) => c.state !== 'gone' && !c.recalled); }
  get parked() { return this.cars.filter((c) => c.state === 'parked'); }
  // 下一台要派的車：優先挑畫面上已經停妥的，傷患才不必等車子倒車入庫
  get nextCar() {
    const list = this.parked.sort((a, b) => a.slot - b.slot);
    return (this.carReady && list.find((c) => this.carReady(c))) || list[0];
  }
  get staffOnScene() { return this.staff.filter((s) => s.onScene).length; }
  onMat(sev) { return this.patients.filter((p) => p.sev === sev && p.state === 'mat'); }
  demandWith(red, yellow, green) {
    return red + Math.ceil(yellow / CARE.yellow) + Math.ceil(green / CARE.green);
  }
  get demand() {
    return this.demandWith(this.onMat('red').length, this.onMat('yellow').length, this.onMat('green').length);
  }
  isReady(p) { return p.state === 'mat' && p.prep <= 0; }
  // 已在現場或正被抬過來、還沒上車的紅黃傷患
  get urgentCount() {
    return this.patients.filter((p) => URGENT[p.sev] && (p.state === 'mat' || p.state === 'incoming')).length;
  }
  get waveAlert() { return this.alerts.find((a) => a.type === 'wave') || null; }

  // 送出一名傷患後，現場會剩下什麼
  after() {
    return {
      cars: Math.max(0, this.parked.length - 1),
      staff: Math.max(0, this.staffOnScene - STAFF_PER_CAR),
    };
  }

  // 可以同車的綠色：先挑圈圈剩最少的
  riders(p) {
    return this.onMat('green').filter((q) => q !== p && this.isReady(q))
      .sort((a, b) => a.health - b.health || a.id - b.id).slice(0, SEATS[p.sev]);
  }

  // 多載 n 人時的平均往返秒數，以及比單獨載一人晚幾秒回來
  tripTime(n = 0) { return this.level.cycle * (1 + SHARE.trip * n); }
  extraTime(n) { return n * SHARE.load + this.tripTime(n) - this.tripTime(); }

  // 十秒內就會到場的車（進場中、返程將到、增援將到），也算可掌握的能量
  get soonCars() {
    return this.cars.filter((c) => !c.recalled && (c.state === 'arriving'
      || (c.state === 'enroute' && c.timer - this.t <= SOON) || (c.state === 'away' && c.timer <= SOON))).length;
  }

  // 此刻送輕傷是否妥當：good（有餘裕）/ tight（偏緊）/ early（過早）
  assessGreen() {
    const recall = this.alerts.filter((a) => a.type === 'recall').reduce((n, a) => n + a.n, 0);
    const left = this.parked.length - 1 + this.soonCars - recall - this.urgentCount;
    if (this.allClear) return left >= 0 ? 'good' : 'early';
    const wave = this.waveAlert;
    const need = Math.min(RESERVE, Math.max(1, this.fleet.length - 1)) + (wave ? Math.min(2, wave.n) : 0);
    // 為了輕傷把現場清空，就算有車快到了也只算偏緊
    if (left >= need && this.parked.length >= 2) return 'good';
    return left >= 1 && !wave ? 'tight' : 'early';
  }

  // ---------- 玩家動作 ----------
  // share：綠色坐滿一車，或讓黃色多帶一名綠色
  dispatch(pid, share = false) {
    const p = this.patients.find((x) => x.id === pid);
    if (!p || p.state !== 'mat') return { ok: false, reason: 'gone' };
    if (p.prep > 0) return { ok: false, reason: 'prep' };
    const car = this.nextCar;
    if (!car) return { ok: false, reason: 'nocar' };

    let verdict;
    if (p.sev === 'red') verdict = p.carWait > 14 ? 'late' : 'good';
    else if (p.sev === 'yellow') {
      const redReady = this.onMat('red').filter((r) => this.isReady(r)).length;
      verdict = redReady >= this.parked.length ? 'order' : 'good';
    } else if (p.sev === 'green') verdict = this.assessGreen();
    else verdict = 'waste';

    const riders = share ? this.riders(p) : [];
    const rec = {
      n: 1 + riders.length, i: this.dispatches.length, t: this.t, sev: p.sev, orig: p.orig, pid, car: car.name,
      carId: car.id, verdict, carsLeft: this.parked.length - 1,
      staffLeft: this.staffOnScene - STAFF_PER_CAR, soon: this.soonCars, urgent: this.urgentCount, blocked: [],
    };
    this.dispatches.push(rec);

    for (const q of [p, ...riders]) {
      q.state = 'loading';
      q.dispatchedAt = this.t;
      q.carId = car.id;
    }
    car.state = 'loading';
    car.timer = LOAD_TIME + riders.length * SHARE.load;
    car.load = [p, ...riders];
    car.lastDispatch = rec;
    this._setCrew(car, false);
    this._assignCare();
    this.emit('dispatch', { p, car, rec, riders });
    return { ok: true, verdict, rec };
  }

  // 黑色：覆蓋並交由警方，不占用車輛
  cover(pid) {
    const p = this.patients.find((x) => x.id === pid);
    if (!p || p.sev !== 'black' || p.state !== 'mat' || p.covered) return false;
    p.covered = true;
    this.emit('cover', { p });
    return true;
  }

  // ---------- 時間推進 ----------
  update(dt) {
    if (this.over) return;
    this.t += dt;
    this._events();
    this._arrivals();
    this._cars(dt);
    this._assignCare();
    this._patients(dt);
    this._measure(dt);
    if (this.t >= DURATION || this._everyoneDone()) this._finish();
  }

  _everyoneDone() {
    if (!this.allClear || this.queue.length) return false;
    return !this.patients.some((p) => ['incoming', 'loading'].includes(p.state)
      || (p.state === 'mat' && (p.sev !== 'black' || !p.covered)));
  }

  _finish() {
    this.over = true;
    this.emit('end', {});
  }

  _events() {
    while (this.pending.length && this.pending[0].t <= this.t) {
      const e = this.pending.shift();
      const a = { ...e, at: this.t + e.lead, announced: this.t };
      this.alerts.push(a);
      this.history.push(a);
      this.emit('alert', a);
    }
    for (const a of [...this.alerts]) {
      if (this.t < a.at) continue;
      this.alerts.splice(this.alerts.indexOf(a), 1);
      if (a.type === 'reinforce') {
        for (let i = 0; i < a.n; i++) this._addCar(this.t + i * 1.6);
      } else if (a.type === 'recall') {
        // 先調走停在現場的車，不足則由返程中的車直接轉派
        const order = [...this.parked.sort((x, y) => y.slot - x.slot),
          ...this.cars.filter((c) => c.state === 'away' && !c.recalled).sort((x, y) => y.timer - x.timer),
          ...this.cars.filter((c) => c.state === 'loading' && !c.recalled),
          ...this.cars.filter((c) => c.state === 'enroute')];
        for (const c of order.slice(0, a.n)) {
          if (c.state === 'parked') {
            c.state = 'gone';
            this._setCrew(c, false);
            this.emit('carRecalled', { car: c });
          } else if (c.state === 'enroute') c.state = 'gone';
          else c.recalled = true;
        }
      }
      this.emit('alertHit', a);
    }
    if (!this.allClear && !this.queue.length && !this.pending.some((e) => e.type === 'wave')
        && !this.patients.some((p) => p.state === 'incoming')) {
      this.allClear = true;
      this.clearAt = this.t;
      this.history.push({ type: 'clear', announced: this.t });
      this.emit('allClear', {});
    }
  }

  _arrivals() {
    while (this.queue.length && this.queue[0].t <= this.t) {
      const { sev } = this.queue.shift();
      const r = this.rng();
      // 多數紅黃需要先處置才能搬運；處置只在有人照顧時推進
      const prep = sev === 'red' ? (r < 0.35 ? 0 : r < 0.7 ? 6 : 10)
        : sev === 'yellow' ? (r < 0.5 ? 0 : 6) : 0;
      const notes = NOTES[sev];
      const p = {
        id: this._nextId++, sev, orig: sev, state: 'incoming', timer: WALK_IN,
        prep, prepTotal: prep, health: 1, cared: false, covered: false,
        note: notes[Math.floor(this.rng() * notes.length)],
        slot: this._matSlot(sev), arrivedAt: this.t, matAt: null, dispatchedAt: null,
        carWait: 0, noCarWait: 0, aloneSec: 0, carId: null,
        unstable: false, luck: [],       // luck：在照顧下仍惡化、玩家也沒有機會送走的那幾次
      };
      this.patients.push(p);
      this.emit('arrive', { p });
    }
  }

  _usedSlots(sev) {
    return new Set(this.patients
      .filter((p) => p.sev === sev && ['incoming', 'mat', 'loading'].includes(p.state)).map((p) => p.slot));
  }

  _matSlot(sev) {
    const used = this._usedSlots(sev);
    let i = 0;
    while (used.has(i)) i++;
    return i;
  }

  _cars(dt) {
    for (const c of this.cars) {
      if (c.state === 'enroute') {
        if (this.t >= c.timer) this._carArrives(c);
      } else if (c.state === 'arriving') {
        c.timer -= dt;
        if (c.timer <= 0) {
          c.state = 'parked';
          this._setCrew(c, true);
          this.emit('carParked', { car: c });
        }
      } else if (c.state === 'loading') {
        c.timer -= dt;
        if (c.timer <= 0) {
          for (const p of c.load) p.state = 'gone';
          c.state = 'away';
          c.timer = this.tripTime(c.load.length - 1) * (0.92 + this.rng() * 0.16);
          c.load = null;
          c.trips++;
          this.emit('carLeaves', { car: c });
        }
      } else if (c.state === 'away') {
        c.timer -= dt;
        if (c.timer <= 0) {
          if (c.recalled) c.state = 'gone';
          else this._carArrives(c);
        }
      }
    }
  }

  _carArrives(c) {
    c.slot = this._freeSlot();
    c.state = 'arriving';
    c.timer = DRIVE_IN;
    this.emit('carArrives', { car: c });
  }

  // 依「紅 → 黃 → 綠」自動分派現場救護員，盡量維持原本的照顧關係
  _assignCare() {
    let left = this.staffOnScene;
    const keep = (a, b) => (b.cared - a.cared) || (a.health - b.health) || (a.id - b.id);
    const tasks = [];
    const reds = this.onMat('red').sort(keep);
    reds.forEach((p) => {
      const has = left > 0;
      if (has) { left--; tasks.push({ key: `r${p.id}`, pids: [p.id] }); }
      p.cared = has;
    });
    for (const sev of ['yellow', 'green']) {
      const list = this.onMat(sev).sort((a, b) => (b.cared - a.cared) || (a.id - b.id));
      for (let i = 0; i < list.length; i += CARE[sev]) {
        const group = list.slice(i, i + CARE[sev]);
        const has = left > 0;
        if (has) { left--; tasks.push({ key: `${sev[0]}${i}`, pids: group.map((p) => p.id) }); }
        group.forEach((p) => { p.cared = has; });
      }
    }
    // 對應到個別救護員（給 3D 場景用）
    const open = new Map(tasks.map((k) => [k.key, k]));
    const idle = [];
    for (const s of this.staff) {
      if (!s.onScene) { s.task = null; continue; }
      if (s.task && open.has(s.task.key)) { s.task = open.get(s.task.key); open.delete(s.task.key); } else idle.push(s);
    }
    const rest = [...open.values()];
    for (const s of idle) s.task = rest.shift() || null;
  }

  _patients(dt) {
    const hasCar = this.parked.length > 0;
    for (const p of this.patients) {
      if (p.state === 'incoming') {
        p.timer -= dt;
        if (p.timer <= 0) { p.state = 'mat'; p.matAt = this.t; this.emit('onMat', { p }); }
        continue;
      }
      if (p.state !== 'mat' || p.sev === 'black') continue;

      if (p.cared) {
        if (p.prep > 0) {
          p.prep = Math.max(0, p.prep - dt);
          if (p.prep === 0) this.emit('ready', { p });
        }
        // 有人照顧時，黃、綠會慢慢回穩；發生過突變的不會
        if (!DECAY[p.sev].cared && !p.unstable) p.health = Math.min(1, p.health + dt / 60);
      } else if (p.sev !== 'green') p.aloneSec += dt;

      const turn = TURN[p.sev];
      if (this.t - p.matAt > TURN.grace && this.dice() < dt / (p.cared ? turn.cared : turn.alone)) this._turn(p);
      const rate = !p.cared ? DECAY[p.sev].alone : p.unstable ? turn.fall : DECAY[p.sev].cared;
      if (rate) p.health -= dt / rate;

      if (p.sev !== 'green' && p.prep <= 0) {
        if (hasCar) p.carWait += dt;
        else {
          if (p.noCarWait === 0) this._blame(p);
          p.noCarWait += dt;
        }
      }
      if (p.health <= 0) this._worsen(p);
    }
  }

  // 紅黃要送卻沒車：找出此刻正被輕傷（或黑色）占用的車
  _blame(p) {
    const cause = this.dispatches.filter((d) => {
      if (d.sev !== 'green' && d.sev !== 'black') return false;
      const c = this.cars[d.carId];
      return c.lastDispatch === d && (c.state === 'loading' || c.state === 'away') && !c.recalled;
    });
    for (const d of cause) d.blocked.push({ pid: p.id, sev: p.sev, t: this.t });
    this.emit('noCar', { p, cause });
  }

  // 病情突變：只讓圈圈少一截，變色仍要等圈圈歸零，玩家才來得及反應
  _turn(p) {
    p.unstable = true;
    p.turnedAt = this.t;
    p.health = Math.min(p.health, Math.max(TURN.floor, p.health - TURN.drop));
    this.emit('turn', { p });
  }

  _worsen(p) {
    const from = p.sev;
    const { cared } = p;
    if (from === 'green' && !cared && this.dice() >= TURN.greenUp) {
      p.state = 'left';
      this.emit('left', { p });
      return;
    }
    // 突變後在照顧下仍惡化，而且不是有車卻放著不送：玩家盡力了，評分不追究
    if (cared && p.unstable && p.carWait <= 8) p.luck.push(from);
    if (from === 'green') {
      p.sev = 'yellow';
      p.health = 0.75;
      p.note = '重新檢傷：症狀加重，無法自行行走';
      p.raisedAt = this.t;
    } else if (from === 'yellow') {
      p.sev = 'red';
      p.health = 0.75;
      p.note = '傷情惡化：脈搏細速，意識變差';
      p.worsenedAt = this.t;
    } else {
      p.sev = 'black';
      p.health = 0;
      p.prep = 0;
      p.note = '等待期間死亡';
      p.diedAt = this.t;
    }
    p.cared = false;
    p.unstable = false;
    p.carWait = 0;
    p.slot = -1;
    p.slot = this.findSlot?.(p, this._usedSlots(p.sev)) ?? this._matSlot(p.sev);
    this.emit('worsen', { p, from, cared });
  }

  _measure(dt) {
    // 車輛閒置：明明有餘裕，輕傷卻持續沒送。前 6 秒視為正常反應時間
    const greens = this.onMat('green').length;
    if (greens && this.assessGreen() === 'good') {
      this._idleRun += dt;
      if (this._idleRun > 6) this.idleSec += dt;
    } else this._idleRun = 0;

    if (this.t >= this._sampleT) {
      this.samples.push({
        t: this.t, cars: this.parked.length, fleet: this.fleet.length,
        staff: this.staffOnScene, demand: this.demand,
        red: this.onMat('red').length, yellow: this.onMat('yellow').length, green: greens,
        stuck: !this.parked.length && [...this.onMat('red'), ...this.onMat('yellow')].some((p) => this.isReady(p)),
      });
      this._sampleT += 1;
    }
  }
}

function shuffle(a, rng) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
