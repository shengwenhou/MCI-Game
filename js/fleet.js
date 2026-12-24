// 救護車隊：進場、倒車入庫、推床接傷患、上車、離場。
// 規則引擎只關心「幾秒後可用」；這裡以真實的行車與步行速度，把同一件事演出來。
import T from './three.js';
import { V, ease, angleLerp, hash, Rail, Agent } from './walk.js';
import { beat } from './stage.js';

const S = 0.9;                              // 救護車縮放（讓停車格排得下）
const RA = 1.62 * S;                        // 車體中心到後輪軸
const FA = 1.74 * S;
const WB = RA + FA;
const WR = 0.345 * S;
const TAIL = 2.66 * S;
const FLOOR = 0.56 * S;
const HINGE = [0.87, -2.42];               // 與 ambulance.py 的 HINGE 一致
const OPEN = 1.80;                          // 後門開啟角度
const PARTS = ['body', 'door_l', 'door_r', 'lamp_a', 'lamp_b', 'lamp_head'];

const m1 = new T.Matrix4();
const m2 = new T.Matrix4();
const m3 = new T.Matrix4();
const q1 = new T.Quaternion();
const e1 = new T.Euler(0, 0, 0, 'YXZ');
const one = new T.Vector3(1, 1, 1);
const size = new T.Vector3(S, S, S);

// 後輪軸的行車軌跡；每一段有方向（1 前進、-1 倒車）與速限
class Track {
  constructor(x, z, h) { this.x = x; this.z = z; this.h = h; this.legs = []; }

  leg(dir, v, stop = true) { this.cur = { dir, v, stop, p: [[this.x, this.z, this.h, 0, 0]], len: 0 }; this.legs.push(this.cur); return this; }

  _add(ds, k) {
    const { cur } = this;
    cur.len += ds;
    cur.p.push([this.x, this.z, this.h, cur.len, k]);
  }

  line(L) {
    if (L < 0.01) return this;
    this.x += Math.sin(this.h) * L * this.cur.dir;
    this.z += Math.cos(this.h) * L * this.cur.dir;
    this._add(L, 0);
    return this;
  }

  // 轉 90 度，橫向與縱向各移動 D；曲率由 0 漸增再漸減，等同方向盤慢慢打
  turn(dh, D) {
    const n = 28;
    const th = (u) => u - Math.sin(2 * Math.PI * u) / (2 * Math.PI) * 0.8;
    let sx = 0;
    for (let i = 0; i < n; i++) sx += Math.cos(th((i + 0.5) / n) * Math.PI / 2);
    const L = D / (sx / n);
    const h0 = this.h;
    for (let i = 1; i <= n; i++) {
      const h = h0 + dh * th((i - 0.5) / n);
      const ds = L / n;
      this.x += Math.sin(h) * ds * this.cur.dir;
      this.z += Math.cos(h) * ds * this.cur.dir;
      const prev = this.h;
      this.h = h0 + dh * th(i / n);
      this._add(ds, (this.h - prev) / (ds * this.cur.dir));
    }
    return this;
  }
}

function sample(leg, s, out) {
  const { p } = leg;
  const x = Math.max(0, Math.min(leg.len, s));
  let i = 1;
  while (i < p.length - 1 && p[i][3] < x) i++;
  if (p.length < 2) { [out.x, out.z, out.h] = p[0]; out.k = 0; return out; }
  const a = p[i - 1]; const b = p[i];
  const u = (x - a[3]) / Math.max(1e-6, b[3] - a[3]);
  out.x = a[0] + (b[0] - a[0]) * u;
  out.z = a[1] + (b[1] - a[1]) * u;
  out.h = a[2] + (b[2] - a[2]) * u;
  out.k = b[4];
  return out;
}

export class Fleet {
  constructor(world) {
    this.w = world;
    const { mesh } = world.A.ambulance;
    const mat = world.A.mat.ambulance;
    const cap = 14;
    this.mesh = {};
    for (const k of [...PARTS, 'wheel']) {
      const lamp = k.startsWith('lamp');
      // 車燈是罩在燈殼外的薄層，以加亮方式疊上：熄燈時看到的就是燈殼本身
      const o = new T.InstancedMesh(mesh[k], lamp ? new T.MeshBasicMaterial({ color: '#fff', blending: T.AdditiveBlending, transparent: true, depthWrite: false, fog: false }) : mat, k === 'wheel' ? cap * 4 : cap);
      o.instanceMatrix.setUsage(T.DynamicDrawUsage);
      if (lamp) o.instanceColor = new T.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(T.DynamicDrawUsage);
      o.castShadow = o.receiveShadow = !lamp;
      o.frustumCulled = false;
      o.count = 0;
      world.scene.add(o);
      this.mesh[k] = o;
    }
    this.cars = new Map();
    this.order = 0;
  }

  // ------------------------------------------------------ 停車格
  layout() {
    const { L } = this.w;
    const n = this.w.fleetMax;
    const row = Math.min(n, L.perRow);
    this.bays = [];
    const wide = Math.max(row, 6);
    for (let r = 0; r * L.perRow < Math.max(n, 9); r++) {
      if (r && this.w.layoutName === 'wide') break;
      const k = r ? L.perRow : Math.max(wide, Math.min(L.perRow, 10));
      for (let i = 0; i < k; i++) this.bays.push({ x: (i - (k - 1) / 2) * L.bayGap, z: r ? 2 * L.roadZ - L.bayZ : L.bayZ, row: r });
    }
    this.bays.sort((a, b) => a.row - b.row || Math.abs(a.x + 0.1) - Math.abs(b.x + 0.1));
    for (const c of this.cars.values()) this._relayout(c);
  }

  // 手機轉向時直接就定位，不演完未完成的動作
  _relayout(c) {
    if (c.job && c.patient) for (const e of [c.patient, ...c.riders]) e.mode = 'gone';
    for (const [e, riders] of c.next) for (const x of [e, ...riders]) x.mode = 'gone';
    c.next = [];
    c.job = null;
    c.riders = [];
    c.walkers = [];
    c.busy = false;
    c.patient = null;
    c.st = null;
    if (c.phase === 'parked' && !c.leaving) { c.bay = this._free(c); this._settle(c); } else { c.phase = 'none'; c.bay = null; }
  }

  _free(self) {
    const used = new Set([...this.cars.values()].filter((c) => c !== self && c.bay).map((c) => c.bay));
    return this.bays.find((b) => !used.has(b)) || this.bays[0];
  }

  reset(sim) {
    this.sim = sim;
    this.cars.clear();
    this.layout();
    this.jobs = 0;
    for (const car of sim.cars) this._car(car);
  }

  _car(car) {
    const c = {
      car, id: car.id, phase: 'none', busy: false, bay: null, legs: [], s: 0, v: 0, a: 0, x: 0, z: 0, h: 0, steer: 0, spin: hash(car.id) * 6,
      pitch: 0, roll: 0, door: 0, wait: 0, bx: 0, rearZ: 0, rear: -1, st: null, job: null, next: [], patient: null, riders: [], walkers: [], call: false, clear: false, climb: null, order: 0, ph: hash(car.id + 5), lit: 1, gear: 0,
    };
    this.cars.set(car.id, c);
    if (car.state === 'parked') { c.bay = this._free(c); this._settle(c); }
    return c;
  }

  _settle(c) {
    c.phase = 'parked';
    c.x = c.bay.x; c.z = c.bay.z - RA; c.h = 0;
    c.v = c.steer = c.pitch = c.roll = 0;
    c.legs = [];
    c.door = 1;
    this._parked(c);
  }

  _parked(c) {
    c.phase = 'parked';
    c.bx = c.bay.x;
    c.rearZ = c.bay.z - TAIL;
    c.st = { k: 1, pos: V(c.bx, 0, c.rearZ - 1.2), yaw: Math.PI, spread: 0 };
  }

  // ------------------------------------------------------ 路線
  _in(bay, far) {
    const { L } = this.w;
    const z1 = bay.z - RA;                 // 停妥時後輪軸的位置
    const side = this.w.layoutName === 'wide' ? 34 : 24;
    const t = new Track(Math.max(side, bay.x + 14) + far, L.roadZ, -Math.PI / 2);
    if (bay.row) {
      const D = Math.min(3.2, z1 - L.roadZ - 0.1);
      return t.leg(1, 10, false).line(t.x - (bay.x + D) - 5).leg(1, 3.2).line(5).turn(Math.PI / 2, D).line(z1 - t.z).legs;
    }
    const D = Math.min(4.6, L.roadZ - z1 - 0.3);
    t.leg(1, 10).line(t.x - (bay.x - D));
    return t.leg(-1, 2.5).turn(Math.PI / 2, D).line(t.z - z1).legs;
  }

  _out(c) {
    const { L } = this.w;
    const t = new Track(c.x, c.z, c.h);
    if (c.bay && c.bay.row) {
      const D = Math.min(3.2, c.z - L.roadZ - 0.1);
      t.leg(-1, 2.2).line(c.z - L.roadZ - D).turn(-Math.PI / 2, D);
      return t.leg(1, 11, false).line(t.x + 60).legs;
    }
    const D = 4.4;
    t.leg(1, 4.6, false).line(Math.max(0, L.outZ - c.z - D)).turn(-Math.PI / 2, D);
    return t.leg(1, 11, false).line(t.x + 60).legs;
  }

  _time(legs) {
    const c = { legs: legs.slice(), s: 0, v: 9, gear: 0 };
    let t = 0;
    while (c.legs.length && t < 40) { this._advance(c, 0.1, false); t += 0.1; }
    return t;
  }

  _advance(c, dt, blocked) {
    const leg = c.legs[0];
    if (!leg) return;
    if (c.gear > 0) { c.gear -= dt; c.v = 0; c.a = 0; return; }
    const next = c.legs[1];
    const ve = leg.stop || !next ? (next || leg.stop ? 0 : leg.v) : next.v;
    let vt = Math.min(leg.v, Math.sqrt(ve * ve + 2 * 3.4 * Math.max(0, leg.len - c.s - 0.02)));
    if (blocked) vt = 0;
    const a = Math.max(blocked ? -8 : -5.5, Math.min(2.9, (vt - c.v) / dt));
    c.a = (c.a || 0) + (a - (c.a || 0)) * Math.min(1, dt * 8);
    c.v = Math.max(blocked ? 0 : 0.04, c.v + a * dt);
    c.s += c.v * dt;
    if (c.s >= leg.len - 0.03) {
      c.s = leg.stop ? 0 : c.s - leg.len;
      c.legs.shift();
      if (leg.stop) { c.v = 0; c.gear = c.legs.length ? 0.32 : 0; }
    }
  }

  // ------------------------------------------------------ 會車禮讓：依先後順序，後到者停讓
  _spots(c, ahead) {
    const out = [];
    let s = c.s + ahead;
    let i = 0;
    while (c.legs[i + 1] && s > c.legs[i].len) { s -= c.legs[i].len; i++; }
    const p = c.legs[i] ? sample(c.legs[i], s, {}) : c;
    for (const o of [-0.2, 1.4, 3.1]) out.push([p.x + Math.sin(p.h) * o, p.z + Math.cos(p.h) * o]);
    return out;
  }

  _blocked(c) {
    for (const o of this.cars.values()) {
      if (o === c || !o.legs.length || o.order > c.order) continue;
      if (Math.abs(o.x - c.x) > 22) continue;
      const mine = [0.7, 1.8, 3.2, ...(c.v > 4 ? [5.5, 8] : [])].flatMap((d) => this._spots(c, d));
      const theirs = [0, 1.6, 3.2].flatMap((d) => this._spots(o, d));
      for (const [ax, az] of mine) for (const [bx, bz] of theirs) if ((ax - bx) ** 2 + (az - bz) ** 2 < 3.1) return true;
    }
    return false;
  }

  // ------------------------------------------------------ 事件
  dispatch(car, e, riders = []) {
    const c = this.cars.get(car.id) || this._car(car);
    // 畫面進度落後：前一位還沒載完或車還沒駛離，就先排隊，否則前一位會被留在地墊上
    if (c.job || c.leaving || c.phase === 'leave') c.next.push([e, riders]); else this._begin(c, e, riders);
  }

  _begin(c, e, riders) {
    c.patient = e;
    c.riders = riders;
    c.call = c.clear = false;      // call：可以出發了；clear：車尾沒有擋住，可以上車
    c.climb = null;                // 正在上車的人
    c.walkers = riders.map((r, i) => { const g = this._rider(c, r, i); g.next(); return g; });
    c.busy = true;
    c.job = this._load(c, e);
  }

  recall(car) {
    const c = this.cars.get(car.id);
    if (!c) return;
    c.quit = true;
    if (c.phase === 'parked' && !c.job) { c.busy = true; c.job = this._pack(c); }
  }

  // 畫面上已經停妥、可以馬上接傷患
  ready(id) {
    const c = this.cars.get(id);
    return !!c && c.phase === 'parked' && !c.busy && !c.leaving;
  }

  // 留影用：畫面範圍內有幾台車。規則上已離開的車，畫面上可能還在上車或正駛離
  // coming：正要進場且整台都已入鏡；others：其餘還看得到的車；boarding：還有傷患正在上車的車
  inView(camera, { top, bottom }) {
    const out = { coming: 0, others: 0, boarding: 0 };
    const seen = (c, d) => {
      const p = V(c.x + Math.sin(c.h) * d, 1, c.z + Math.cos(c.h) * d).project(camera);
      return Math.abs(p.x) < 0.97 && p.y < 1 - top * 2 && p.y > -0.97 + bottom * 2;
    };
    for (const c of this.cars.values()) {
      if (c.job || c.riders.length || c.next.length) out.boarding++;
      if (c.phase === 'none') continue;
      const rear = seen(c, RA - TAIL);
      const front = seen(c, RA + TAIL);
      if (c.phase === 'in' && c.car.state === 'arriving') { if (rear && front) out.coming++; } else if (rear || front) out.others++;
    }
    return out;
  }

  // 已派出但車還沒駛離
  loading(id) {
    const c = this.cars.get(id);
    return !!c && c.phase === 'parked' && (c.busy || c.leaving);
  }

  _crew(c) {
    const list = this.sim.staff.filter((s) => s.carId === c.id).map((s) => this.w.crew.get(s.id)).filter(Boolean);
    for (const [i, a] of list.entries()) {
      if (!a.on) { a.on = true; a.place(c.bx + (i ? 0.42 : -0.42), c.rearZ - 0.5, Math.PI); }
      a.key = ''; a.worn = []; a.rest = 'idle'; a.y = 0;
    }
    return list;
  }

  // ---- 動作腳本：每次 yield 交還一格，回傳該格的 dt
  * _go(list, stop) {
    for (let t = 0; t < 14; ) {
      const dt = yield;
      t += dt;
      let all = true;
      for (const [a, v] of list) { if (!a.walk(dt, v)) all = false; a.soft = a.vel.length() > 1.5; this.w.draw(a, a.role); }
      if (stop ? stop(dt) : all) return;
    }
  }

  // 共乘的輕傷：自己走到車尾，推床或前一人正在上車時先在旁邊等
  * _rider(c, e, i) {
    const { w } = this;
    while (!c.call) yield;
    for (let t = 0; t < 0.15 + i * 0.55;) t += yield;
    const g = Object.assign(new Agent(e.role, e.n), { pos: e.pos, yaw: e.yaw, y: e.y, size: e.size, motion: e.motion, worn: e.worn, p: e.p, soft: true });
    const spot = V(c.bx + (i ? 0.95 : -0.9), 0, c.rearZ - 1.25);      // 車門外側，不擋住車尾正中
    g.path = w._aside(e.pos, w.route(e.pos, spot));
    g.face = i ? -0.7 : 0.7;
    e.mode = 'hidden';
    w.draw(g, e.role, e.tint);          // 交接的這一格也要畫，否則會閃一下
    const step = (dt, v) => { g.walk(dt, v); g.y *= 0.9; w.draw(g, e.role, e.tint); };
    while (g.pos.distanceTo(spot) > 0.9 || !c.clear || c.climb) {
      const bed = c.st && c.st.load && c.st.k < 1 && g.pos.distanceTo(c.st.pos) < 1.8;      // 推床經過時先讓
      step(yield, bed ? 0 : 2.3);
    }
    c.climb = e;
    const door = V(c.bx, 0, c.rearZ - 0.3);
    g.path = [V(c.bx, 0, c.rearZ - 1.05), door];
    g.face = 0;
    for (let t = 0; t < 3 && g.pos.distanceTo(door) > 0.2;) { const dt = yield; t += dt; step(dt, 1.9); }
    g.soft = false;
    for (let t = 0; t < 0.95;) { const dt = yield; t += dt; this._climb(c, g, t / 0.95, dt, 'push', e.role, e.tint); }
    c.climb = null;
    e.mode = 'gone';
    c.riders = c.riders.filter((r) => r !== e);
  }

  // 等共乘的輕傷都上車；救護員在門邊協助，最後才上。seated：駕駛已經回到駕駛座
  * _help(c, a, b, seated) {
    const { w } = this;
    c.clear = true;
    a.path = [V(c.bx - 0.62, 0, c.rearZ - 0.6)]; a.face = Math.PI / 2; a.rest = 'idle';
    for (let t = 0; c.riders.length && t < 16;) {
      const dt = yield;
      t += dt;
      a.walk(dt, 2.4); w.draw(a, a.role);
      if (b.path.length || !seated) { b.walk(dt, 3.6); if (b.path.length || !seated) w.draw(b, b.role); }
    }
    for (const r of c.riders) r.mode = 'gone';
    c.riders = []; c.walkers = [];
    a.path = [];
  }

  * _load(c, e) {
    const { w } = this;
    while (!this.sim.staff.some((s) => s.carId === c.id && w.crew.has(s.id))) yield;
    while (c.phase !== 'parked') yield;
    while (c.door < 1) c.door = Math.min(1, c.door + (yield) / 0.55);
    const crew = this._crew(c);
    const { p } = e;
    const walks = p.sev === 'green' && e.pose !== 'lie';
    const out = V(c.bx, 0, c.rearZ - 1.2);
    // 離車近的人負責推床，另一人直接到傷患身邊
    crew.sort((a, b) => a.pos.distanceToSquared(out) - b.pos.distanceToSquared(out));
    const [a, b] = crew;
    const run = 4.2;

    if (walks) {
      const g = V(e.pos.x - 0.62, 0, e.pos.z + 0.1);
      c.call = c.clear = true;
      b.path = w._aside(b.pos, w.route(b.pos, V(c.bx + 0.62, 0, c.rearZ - 0.55))); b.face = 0;
      a.path = w._aside(a.pos, w.route(a.pos, g)); a.face = Math.PI / 2;
      yield* this._go([[a, run], [b, 3]], () => a.path.length === 0);
      e.mode = 'hidden';
      w.draw(e, e.role, e.tint);          // 交接的這一格也要畫，否則會閃一下
      const rail = new Rail([e.pos.clone(), ...w.route(e.pos, V(c.bx, 0, c.rearZ - 0.15))]);
      const back = V();
      let d = 0;
      let v = 0;
      a.path = [];
      a.soft = false;
      let side = -Math.PI / 2;       // 陪同者相對傷患的方位：先在左手邊，再隨行進方向轉
      while (d < rail.len) {
        const dt = yield;
        v = Math.min(2.35, v + dt * 3, Math.sqrt(2 * 3 * Math.max(0.02, rail.len - d)));
        c.clear = rail.len - d > 3.4;                                    // 快到車尾了，其他人先別上車
        if (c.climb && rail.len - d < 1.5) v = 0;                        // 前一人還在上車，先等一下
        d += v * dt;
        if (rail.len - d < 0.03) d = rail.len;
        e.yaw = angleLerp(e.yaw, rail.at(d, e.pos), 1 - Math.exp(-dt * 8));
        e.y *= 0.9;
        e.motion.play(v ? 'walkArm' : 'idle', { fade: 0.3 });
        e.motion.update(dt, v, w.body * e.size);
        w.draw(e, e.role, e.tint);
        // 陪同者走在斜後方扶著
        const yb = rail.at(Math.max(0, d - 0.3), back);
        side = angleLerp(side, yb - Math.PI / 2, 1 - Math.exp(-dt * 4));
        a.path = [V(back.x + Math.sin(side) * 0.56, 0, back.z + Math.cos(side) * 0.56)];
        a.walk(dt, 3.4); w.draw(a, a.role);
        b.walk(dt, 3); w.draw(b, b.role);
      }
      // 上車：踏上後保險桿進入車廂
      if (c.riders.length) {
        for (let t = 0; t < 0.95;) {
          const dt = yield;
          t += dt;
          this._climb(c, e, t / 0.95, dt, 'push', e.role, e.tint);
          for (const g of [a, b]) { g.walk(dt, 2.4); w.draw(g, g.role); }
        }
        yield* this._help(c, a, b, false);
        b.path = this._cab(c, b);
        yield* this._board(c, [[a, 0, 'push', a.role]], b);
      } else {
        b.path = this._cab(c, b);
        yield* this._board(c, [[e, 0, 'push', e.role, e.tint], [a, 0.55, 'push', a.role]], b);
      }
    } else {
      const st = c.st;
      const g = V(e.pos.x + 0.69, 0, e.pos.z);        // 停在傷患右側走道；左側是隔壁救護員的位置
      a.path = w._aside(a.pos, w.route(a.pos, V(c.bx, 0, c.rearZ - 2.35))); a.face = 0;
      b.path = w._skirt(b.pos, w._aside(b.pos, w.route(b.pos, V(e.pos.x, 0, e.pos.z - 1.06 * w.body))), e.pos); b.face = 0; b.rest = 'kneel2';
      yield* this._go([[a, run], [b, run]], () => { if (!b.path.length) e.packed = true; return a.path.length === 0; });
      // 拉出擔架床，腳架落地
      while (st.k > 0) {
        const dt = yield;
        st.k = Math.max(0, st.k - dt / 0.75);
        a.rest = 'pull'; a.motion.play('pull', { fade: 0.15 }); a.motion.update(dt, 1.2, w.body); w.draw(a, a.role);
        b.walk(dt, run); w.draw(b, b.role);
      }
      a.rest = 'idle';
      yield* this._roll(c, new Rail([out, ...this._bay(w.route(out, g), g, -3)]), a, b, 3.5, false);
      // 床面降低，兩人分站傷患頭腳兩端
      const R = 1.37 * w.body;
      a.path = [V(e.pos.x, 0, e.pos.z + R)]; a.face = Math.PI; a.rest = 'lift';
      b.path = [V(e.pos.x, 0, e.pos.z - R)]; b.face = 0; b.rest = 'lift';
      a.motion.hold = b.motion.hold = 0;
      yield* this._go([[a, 2.6], [b, 3]], (dt) => { st.yaw = angleLerp(st.yaw, 0, 1 - Math.exp(-dt * 9)); st.low = Math.min(1, (st.low || 0) + dt / 0.5); return a.path.length === 0 && b.path.length === 0 && st.low >= 1; });
      e.packed = true;
      const from = e.pos.clone();
      const y0 = e.y;
      const yaw0 = e.yaw;
      e.mode = 'hidden';
      w.draw(e, e.role, e.tint);          // 交接的這一格也要畫，否則會閃一下
      // 蹲下握住搬運布 → 一起抬起 → 側移到床上 → 放下
      const grip = (k) => (0.10 + 0.58 * k) * w.body;                 // lift 動作在 k 時的手部高度
      const kTop = 0.82;
      const kBed = 0.60;
      const hold = (dt, k, x, z) => {
        for (const [g, s] of [[a, 1], [b, -1]]) {
          g.motion.hold = k;
          g.pos.x += (x - g.pos.x) * (1 - Math.exp(-dt * 22)); g.pos.z += (z + s * R - g.pos.z) * (1 - Math.exp(-dt * 14));
          g.yaw = angleLerp(g.yaw, s > 0 ? Math.PI : 0, 1 - Math.exp(-dt * 12));
          g.motion.play('lift', { fade: 0.25 }); g.motion.update(dt, 0, w.body); w.draw(g, g.role);
        }
      };
      for (let t = 0; t < 1.75; ) {
        const dt = yield;
        t += dt;
        const up = ease((t - 0.35) / 0.5);
        const side = ease((t - 0.62) / 0.72);
        const down = ease((t - 1.32) / 0.38);
        const k = kTop * up + (kBed - kTop) * down;
        e.pos.set(from.x + (st.pos.x - from.x) * side, 0, from.z + (st.pos.z - from.z) * side);
        const cloth = Math.max(y0 - 0.02, grip(k) - 0.045 * w.body);
        e.y = cloth + 0.02;
        e.yaw = angleLerp(yaw0, st.yaw, side);
        e.motion.play('lie', { fade: 0.4 }); e.motion.update(dt);
        w.draw(e, e.role, e.tint);
        w.prop('carry', e.pos.x, cloth, e.pos.z, e.yaw, w.body * (0.6 + 0.4 * ease(t / 0.3)));
        hold(dt, k, e.pos.x, e.pos.z);
      }
      st.load = e;
      c.call = true;
      // 升起床面，兩人扶著床頭床尾
      while (st.low > 0) {
        const dt = yield;
        st.low = Math.max(0, st.low - dt / 0.55);
        hold(dt, kBed + (1 - kBed) * ease(1 - st.low), st.pos.x, st.pos.z);
      }
      a.motion.hold = b.motion.hold = undefined;
      a.rest = b.rest = 'idle';
      a.path = []; b.path = [];
      yield* this._roll(c, new Rail([st.pos.clone(), ...this._bay(w.route(st.pos, out), st.pos, 0)]), a, b, 3.1, true);
      // 推進車廂
      b.path = this._cab(c, b);
      b.go = true;
      while (st.k < 1) {
        const dt = yield;
        st.yaw = angleLerp(st.yaw, Math.PI, 1 - Math.exp(-dt * 14));
        st.k = Math.min(1, st.k + dt / 1.15);
        const k = ease(st.k);
        a.pos.set(c.bx, 0, c.rearZ - 2.5 + k * 1.95); a.yaw = angleLerp(a.yaw, 0, 1 - Math.exp(-dt * 10));
        a.motion.play('push', { fade: 0.2 }); a.motion.update(dt, 1.7, w.body); w.draw(a, a.role);
        if (b.path.length || b.pos.z < c.rearZ + 3.4) { b.walk(dt, 3.6); if (b.path.length) w.draw(b, b.role); }
      }
      if (c.riders.length) yield* this._help(c, a, b, true);
      yield* this._board(c, [[a, 0, 'push', a.role]], b);
    }
    e.mode = 'gone';
    c.patient = null;
    this._leave(c);
  }

  // 被調走：救護員回車上，關門離開
  * _pack(c) {
    const { w } = this;
    while (c.phase !== 'parked') yield;
    const [a, b] = this._crew(c);
    a.path = w.route(a.pos, V(c.bx, 0, c.rearZ - 0.2)); a.face = 0;
    b.path = w.route(b.pos, V(c.bx + 0.7, 0, c.rearZ - 0.6)); b.face = 0;
    yield* this._go([[a, 4], [b, 4]]);
    b.path = this._cab(c, b);
    yield* this._board(c, [[a, 0, 'push', a.role]], b);
    this._leave(c);
  }

  // 從車尾繞到駕駛座
  _cab(c, b) {
    const s = 1.13;
    return [V(c.bx + s, 0, c.rearZ - (b.pos.x > c.bx ? 0.1 : 0.9)), V(c.bx + s, 0, c.rearZ + 3.5)];
  }

  // 踏上後保險桿、走進車廂；u 由 0 到 1，進到車廂內就被車體遮住，不必再畫
  _climb(c, a, k, dt, clip, role, tint) {
    if (k >= 1) return;
    const u = Math.max(0, k);
    a.pos.x += (c.bx - a.pos.x) * Math.min(1, dt * 6);
    if (k > 0) a.pos.z = Math.max(a.pos.z, c.rearZ - 0.5 + u * 1.5);
    a.y = ease((u - 0.12) / 0.4) * FLOOR * 0.8;
    a.yaw = angleLerp(a.yaw, 0, 1 - Math.exp(-dt * 10));
    a.motion.play(k > 0 ? clip : 'idle', { fade: 0.2 });
    a.motion.update(dt, k > 0 ? 1.5 : 0, this.w.body);
    if (u < 0.66) this.w.draw(a, role, tint);
  }

  // 走進車廂、關後門，駕駛同時就位
  * _board(c, list, b) {
    const { w } = this;
    let t = 0;
    const span = 0.95 + Math.max(...list.map((x) => x[1]));
    while (t < span + 0.5 || b.path.length) {
      const dt = yield;
      t += dt;
      for (const [a, delay, clip, role, tint] of list) this._climb(c, a, (t - delay) / 0.95, dt, clip, role, tint);
      if (t > span - 0.25) c.door = Math.max(0, c.door - dt / 0.5);
      if (b.path.length) { b.walk(dt, 3.6); if (b.path.length) w.draw(b, b.role); }
      if (t > 9) break;
    }
    c.door = 0;
  }

  // 擔架床進出地墊時直線對準停靠位置，不在最後一步橫移（床會跟著打斜）
  _bay(pts, g, from) {
    const i = from < 0 ? Math.max(0, pts.length + from) : from;
    for (let k = i; k < Math.min(pts.length, i + 2); k++) if (Math.abs(pts[k].x - g.x) < 0.75) pts[k].x = g.x;
    return pts;
  }

  // 推床：床頭（傷患頭側）在地墊內朝北、走道上朝行進方向、上車時朝車頭
  * _roll(c, rail, a, b, vmax, both) {
    const { w } = this;
    const st = c.st;
    let d = 0;
    let v = 0;
    const p = V();
    const { L } = w;
    while (d < rail.len) {
      const dt = yield;
      v = Math.min(vmax, v + dt * 4, Math.sqrt(2 * 4 * Math.max(0.02, rail.len - d)));
      d += v * dt;
      if (rail.len - d < 0.03) d = rail.len;
      const dir = rail.at(d, st.pos);
      const ahead = rail.at(Math.min(rail.len, d + 0.8), p);
      const along = Math.abs(Math.sin(ahead)) > 0.7;               // 橫向走道
      const dock = st.pos.z > L.front - 0.6 && Math.abs(st.pos.x - c.bx) < 0.9;
      const goal = along ? ahead + Math.PI : dock ? Math.PI : 0;
      st.yaw = angleLerp(st.yaw, goal, 1 - Math.exp(-dt * 6.5));
      const head = V(-Math.sin(st.yaw), 0, -Math.cos(st.yaw));      // 床頭方向
      const lead = head.x * Math.sin(dir) + head.z * Math.cos(dir) > 0;
      const s = 1.30 * w.body;
      const put = (g, k, front) => {
        const to = V(st.pos.x + head.x * s * k, 0, st.pos.z + head.z * s * k);
        g.pos.lerp(to, 1 - Math.exp(-dt * 16));
        g.yaw = angleLerp(g.yaw, dir, 1 - Math.exp(-dt * 10));
        g.motion.play(v < 0.25 ? 'idle' : front ? 'pull' : 'push', { fade: 0.2 });
        g.motion.update(dt, v, w.body);
        w.draw(g, g.role);
      };
      put(a, -1, !lead);
      if (both) put(b, 1, lead); else { b.walk(dt, 4.2); w.draw(b, b.role); }
    }
    a.path = []; if (both) b.path = [];
    a.vel.set(0, 0, 0);
  }

  _leave(c) {
    c.leaving = true;
    c.job = null;
    c.door = 0;
    for (const s of this.sim.staff) if (s.carId === c.id) { const a = this.w.crew.get(s.id); if (a) { a.on = false; a.key = ''; } }
    c.busy = false;
    c.hold = 0;
  }

  // ------------------------------------------------------ 每格更新
  update(dt) {
    const { sim } = this;
    for (const car of sim.cars) if (!this.cars.has(car.id)) this._car(car);
    for (const c of this.cars.values()) {
      const { car } = c;
      if (c.job) { if (!c.started) { c.job.next(); c.started = true; } if (c.job && c.job.next(dt).done) c.job = null; }
      if (!c.job) c.started = false;
      c.walkers = c.walkers.filter((g) => !g.next(dt).done);
      if (c.phase === 'none') {
        if (c.next.length && !c.job) this._begin(c, ...c.next.shift());
        // 有傷患在等這台車（畫面進度落後）就立刻進場
        const t = c.job ? 0 : car.state === 'enroute' ? car.timer - sim.t + 3.2 : car.state === 'away' && !car.recalled ? car.timer + 3.2 : car.state === 'arriving' ? car.timer : car.state === 'parked' ? 0 : 1e9;
        if (t < 14) {
          const bay = this._free(c);
          const legs = this._in(bay, 0);
          if (t <= this._time(legs) + 0.4) {
            Object.assign(c, { phase: 'in', bay, legs, s: 0, v: 9, a: 0, door: 0, st: null, order: ++this.order, quit: false, leaving: false, gear: 0 });
            Object.assign(c, sample(legs[0], 0, {}));
          }
        }
      } else if (c.phase === 'in') {
        this._drive(c, dt, this._blocked(c));
        if (car.state === 'gone') c.quit = true;
        if (!c.legs.length) {
          this._parked(c);
          c.arrived = 0;
          if (c.quit && !c.job) this._leave(c);
        }
      } else if (c.phase === 'parked') {
        if (c.leaving) {
          // 起步前確認車道淨空
          c.legs = this._out(c);
          c.s = 0;
          c.order = this.order + 0.5;
          c.hold += dt;
          if (c.hold > 5 || !this._blocked(c)) { c.phase = 'leave'; c.order = ++this.order; c.gear = 0; c.v = 0; c.st = null; } else c.legs = [];
        } else if (c.door < 1 && !c.busy) c.door = Math.min(1, c.door + dt / 0.55);
        else if (c.busy && c.door < 1 && !c.job) c.door = 1;
      } else if (c.phase === 'leave') {
        this._drive(c, dt, c.legs.length > 1 && this._blocked(c));
        if (c.bay && (c.legs.length < 2 || c.z > c.bay.z + 4)) c.bay = null;
        if (!c.legs.length || c.x < -46) { c.phase = 'none'; c.legs = []; c.leaving = false; c.bay = null; }
      }
    }
    this._draw(dt);
  }

  _drive(c, dt, blocked) {
    const n0 = c.legs[0];
    this._advance(c, dt, blocked);
    const leg = c.legs[0];
    const p = leg ? sample(leg, c.s, {}) : sample(n0, n0.len, {});
    c.x = p.x; c.z = p.z; c.h = p.h;
    const dir = (leg || n0).dir;
    c.dir = dir;
    const steer = Math.max(-0.62, Math.min(0.62, Math.atan(WB * p.k) * 1.05));
    c.steer += (steer - c.steer) * (1 - Math.exp(-dt * 7));
    c.spin += (c.v * dir * dt) / WR;
    // 車身隨加減速前傾後仰、過彎側傾
    const tp = Math.max(-0.028, Math.min(0.022, -c.a * dir * 0.0052));
    const tr = Math.max(-0.03, Math.min(0.03, c.v * c.v * p.k * dir * 0.006));
    c.pitch += (tp - c.pitch) * (1 - Math.exp(-dt * 5));
    c.roll += (tr - c.roll) * (1 - Math.exp(-dt * 5));
  }

  _draw(dt) {
    const { mesh, w } = this;
    const t = w.time;
    const night = w.look.lamps;
    let n = 0;
    let nw = 0;
    for (const c of this.cars.values()) {
      if (c.phase === 'none') continue;
      if (c.phase === 'parked') { c.pitch *= 0.9; c.roll *= 0.9; c.steer *= 0.96; }
      const cx = c.x + Math.sin(c.h) * RA;
      const cz = c.z + Math.cos(c.h) * RA;
      m1.compose(V(cx, 0, cz), q1.setFromEuler(e1.set(0, c.h, 0)), size);
      m2.compose(V(0, 0, 0), q1.setFromEuler(e1.set(c.pitch, 0, c.roll)), one);
      m2.premultiply(m1);
      mesh.body.setMatrixAt(n, m2);
      for (const [k, s] of [['door_l', 1], ['door_r', -1]]) {
        const a = -s * ease(c.door) * OPEN;
        m3.makeRotationY(a).setPosition(s * HINGE[0], 0, HINGE[1]);
        m3.multiply(new T.Matrix4().makeTranslation(-s * HINGE[0], 0, -HINGE[1])).premultiply(m2);
        mesh[k].setMatrixAt(n, m3);
      }
      const moving = c.phase !== 'parked';
      const go = moving || c.busy || c.leaving;       // 待命車熄燈；已派出的車閃燈，一眼分得出現場還剩幾台
      for (const [k, ph] of [['lamp_a', 0], ['lamp_b', 0.5]]) {
        mesh[k].setMatrixAt(n, m2);
        const b = go ? beat(t * 1.25 + ph + c.ph) : 0;
        mesh[k].instanceColor.setXYZ(n, 5.5 * b, 0.12 * b, 0.07 * b);
        if (go) {
          const g = (night > 0.9 ? 4.2 : night > 0 ? 1.2 : 0.18) * b;
          w.pools.put(cx + Math.cos(c.h) * (ph ? -0.8 : 0.8), cz, 8, 8, 0, [0.9 * g, 0.05 * g, 0.03 * g]);
        }
      }
      mesh.lamp_head.setMatrixAt(n, m2);
      const hl = go ? 1.8 + 7 * night : 0;
      mesh.lamp_head.instanceColor.setXYZ(n, hl, hl * 0.94, hl * 0.82);
      if (moving && night > 0) w.beams.put(cx + Math.sin(c.h) * 7.1, cz + Math.cos(c.h) * 7.1, 6.4, 9.8, c.h + Math.PI, [3.6 * night * night, 3.3 * night * night, 2.7 * night * night]);
      n++;
      for (const [z, st] of [[1.74, c.steer], [-1.62, 0]]) {
        for (const s of [-1, 1]) {
          m3.compose(V(s * 0.815, 0.345, z), q1.setFromEuler(e1.set(0, st + (s < 0 ? Math.PI : 0), 0)), one);
          m3.multiply(new T.Matrix4().makeRotationX(s * c.spin)).premultiply(m1);
          mesh.wheel.setMatrixAt(nw++, m3);
        }
      }
      w.shadeBox.put(cx, cz, 2.5, 6.0, c.h);
      if (c.st && c.door > 0.02) this._stretcher(c, dt);
    }
    for (const [k, o] of Object.entries(mesh)) {
      o.count = k === 'wheel' ? nw : n;
      o.visible = n > 0;
      o.instanceMatrix.needsUpdate = true;
      if (o.instanceColor) o.instanceColor.needsUpdate = true;
    }
  }

  // 擔架床：k=1 在車廂內（腳架收起），k=0 完全落地
  _stretcher(c, dt) {
    const { w } = this;
    const st = c.st;
    const k = ease(st.k);
    const bodyS = w.body;
    let { x, z } = st.pos;
    let y = 0;
    let sy = 1;
    if (st.k > 0) {
      x = c.bx;
      z = c.rearZ - 1.2 + k * 2.65;
      const up = ease((k - 0.08) / 0.42);
      y = up * FLOOR;
      sy = 1 - up * 0.52;
      st.pos.set(c.bx, 0, c.rearZ - 1.2);
    }
    sy -= ease(st.low || 0) * 0.46;
    // 輪組固定、X 型腳架壓低、床面隨之升降
    const top = 0.735 * sy;
    w.prop('wheels', x, y, z, st.yaw, bodyS);
    w.prop('legs', x, y + 0.15 * bodyS, z, st.yaw, bodyS, 0, 0, bodyS * (top - 0.15) / 0.585);
    w.prop('stretcher', x, y + top * bodyS, z, st.yaw, bodyS);
    const bed = y + (top + 0.095) * bodyS;
    if (st.load) w.prop('carry', x, bed - 0.012, z, st.yaw, bodyS);
    if (st.k < 1 || c.door > 0.6) w.shade.put(x, z, 1.0, 2.3, st.yaw);
    const e = st.load;
    if (!e) return;
    e.pos.set(x, 0, z);
    e.yaw = st.yaw;
    e.y = bed;
    e.motion.play('lie');
    e.motion.update(dt);
    w.draw(e, e.role, e.tint);
    w.prop('straps', x, bed, z, st.yaw, bodyS);
  }
}
