// 走動：沿路線行進的人、軌道取樣與共用小工具
import T from './three.js';
import { Motion } from './crowd.js';

export const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const ease = (x) => { const k = clamp01(x); return k * k * (3 - 2 * k); };
export const angleLerp = (a, b, k) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
};
export const hash = (n) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

const _a = V();

// 沿折線行進的軌道：先把轉角磨圓，再以弧長取樣
export class Rail {
  constructor(pts, round = 2) {
    let p = pts.map((q) => q.clone().setY(0)).filter((q, i, a) => !i || q.distanceTo(a[i - 1]) > 0.05);
    for (let k = 0; k < round && p.length > 2; k++) {
      const n = [p[0]];
      for (let i = 0; i < p.length - 1; i++) {
        const l = p[i].distanceTo(p[i + 1]);
        const r = Math.min(0.25, 0.9 / Math.max(l, 0.01));
        if (i) n.push(p[i].clone().lerp(p[i + 1], r));
        if (i < p.length - 2) n.push(p[i].clone().lerp(p[i + 1], 1 - r));
      }
      n.push(p[p.length - 1]);
      p = n;
    }
    this.p = p;
    this.s = [0];
    for (let i = 1; i < p.length; i++) this.s.push(this.s[i - 1] + p[i].distanceTo(p[i - 1]));
    this.len = this.s[p.length - 1] || 0;
    // 各頂點的右側方向，供靠右行走
    this.r = p.map((q, i) => { const a = p[Math.max(0, i - 1)]; const b = p[Math.min(p.length - 1, i + 1)]; const l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return [-(b.z - a.z) / l, (b.x - a.x) / l]; });
  }

  // keep：靠右偏移的公尺數，來回兩個方向的人才不會迎面相撞；起訖點仍在原位
  at(d, out, keep = 0) {
    const { p, s } = this;
    if (p.length < 2) { out.copy(p[0]); return 0; }
    const x = Math.min(this.len, Math.max(0, d));
    let i = 1;
    while (i < p.length - 1 && s[i] < x) i++;
    const u = (x - s[i - 1]) / Math.max(1e-6, s[i] - s[i - 1]);
    out.lerpVectors(p[i - 1], p[i], u);
    if (keep) {
      const w = keep * ease((Math.min(x - (this.z0 || 0), this.len - (this.z1 || 0) - x)) / 1.6);
      const { r } = this;
      out.x += (r[i - 1][0] + (r[i][0] - r[i - 1][0]) * u) * w;
      out.z += (r[i - 1][1] + (r[i][1] - r[i - 1][1]) * u) * w;
    }
    return Math.atan2(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z);
  }
}

// 會走路的人：給一串路徑點，以加速度限制前進，動作依速度切換
export class Agent {
  constructor(role, seed) {
    this.role = role;
    this.seed = seed;
    this.pos = V();
    this.vel = V();
    this.yaw = 0;
    this.path = [];
    this.motion = new Motion('idle', hash(seed));
    this.size = 0.965 + hash(seed + 3) * 0.07;
    this.y = 0;
    this.worn = [];
    this.on = true;
    this.rest = 'idle';
    this.face = null;
  }

  place(x, z, yaw = 0) { this.pos.set(x, 0, z); this.vel.set(0, 0, 0); this.yaw = yaw; this.path = []; }

  walk(dt, vmax, fade = 0.25) {
    let want = null;
    while (this.path.length > 1 && this.pos.distanceTo(this.path[0]) < 0.45) this.path.shift();
    let speed = 0;
    if (this.path.length) {
      want = _a.copy(this.path[0]).sub(this.pos);
      want.y = 0;
      const d = want.length();
      const last = this.path.length === 1;
      speed = last ? Math.min(vmax, Math.sqrt(2 * 5.5 * d)) : vmax;
      if (last && d < 0.06) { this.pos.copy(this.path[0]); this.path = []; speed = 0; }
      want.multiplyScalar(speed / Math.max(d, 1e-5));
    } else want = _a.set(0, 0, 0);
    const k = 1 - Math.exp(-dt * 9);
    this.vel.lerp(want, k);
    if (!this.path.length && this.vel.length() < 0.25) this.vel.multiplyScalar(0.6);
    this.pos.addScaledVector(this.vel, dt);
    const v = Math.hypot(this.vel.x, this.vel.z);
    if (v > 0.35) {
      this.yaw = angleLerp(this.yaw, Math.atan2(this.vel.x, this.vel.z), 1 - Math.exp(-dt * 10));
      this.motion.play(v > 2.7 ? 'run' : 'walk', { fade: 0.18 });
    } else {
      if (this.face !== null) this.yaw = angleLerp(this.yaw, this.face, 1 - Math.exp(-dt * 7));
      this.motion.play(this.rest, { fade });
    }
    this.motion.update(dt, v, this.size);
    return !this.path.length && v < 0.3;
  }
}
