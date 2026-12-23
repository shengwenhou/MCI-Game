// 音效以 Web Audio 即時合成；配樂是三條等長、同步循環的音軌，依現場能量疊加。
// 兩者都必須在使用者點擊後才啟動。
const LAYERS = ['base', 'drive', 'alarm'];      // 底層、推進、警戒
const LOOP = [0.25, 30.25];                     // 音檔頭尾各多錄 0.25 秒，循環點落在中段才不會有接縫
const MUSIC = 0.95;                             // 配樂相對音效的音量

class Audio {
  constructor() {
    this.ctx = null;
    this.on = true;
    this.musicOn = true;
    this.layers = null;       // 播放中的音軌
    this.want = false;        // 是否應該播放（音檔可能還在下載）
    this.mix = [1, 0, 0];
    try {
      this.on = localStorage.getItem('mci3d_sound') !== 'off';
      this.musicOn = localStorage.getItem('mci3d_music') !== 'off';
    } catch { /* 無痕模式 */ }
  }

  init() {
    if (!this.ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return;
      this.ctx = new C();
      this.out = this.ctx.createGain();
      this.out.gain.value = this.on ? 0.8 : 0;
      this.out.connect(this.ctx.destination);
      this.soft = this.ctx.createBiquadFilter();        // 暫停時把配樂悶住
      this.soft.type = 'lowpass';
      this.soft.frequency.value = 18000;
      this.bed = this.ctx.createGain();                 // 開關與淡入淡出
      this.bed.gain.value = 0;
      this.dip = this.ctx.createGain();                 // 重要音效響起時讓路
      this.soft.connect(this.bed).connect(this.dip).connect(this.out);
      this.load();
    }
    this.wake();
  }

  wake() { if (this.ctx && this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); }
  sleep() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {}); }

  // ---------------------------------------------------------------- 配樂
  // 下載失敗時照常遊玩，只是沒有配樂
  async load() {
    try {
      this.bufs = await Promise.all(LAYERS.map(async (k) => {
        const res = await fetch(new URL(`../assets/music_${k}.mp3`, import.meta.url));
        if (!res.ok) throw new Error(`music ${res.status}`);
        const raw = await res.arrayBuffer();
        return new Promise((ok, no) => { this.ctx.decodeAudioData(raw, ok, no); });
      }));
      if (this.want) this.music(true);
    } catch (err) { console.warn('配樂未載入', err); }
  }

  ramp(param, v, tau) {
    const t = this.ctx.currentTime;
    param.cancelScheduledValues(t);
    param.setValueAtTime(param.value, t);
    param.setTargetAtTime(v, t, tau);
  }

  // 開始或結束配樂；restart 時從頭播放
  music(play, restart = false) {
    this.want = play;
    if (!this.ctx || !this.bufs) return;
    if ((!play || restart) && this.layers) {
      const old = this.layers;
      this.layers = null;
      const t = this.ctx.currentTime;
      for (const l of old) { this.ramp(l.g.gain, 0, play ? 0.06 : 0.5); l.s.stop(t + (play ? 0.4 : 3)); }
    }
    if (!play || this.layers) return;
    const at = this.ctx.currentTime + 0.06;
    this.layers = this.bufs.map((buf, i) => {
      const s = this.ctx.createBufferSource();
      const g = this.ctx.createGain();
      s.buffer = buf;
      s.loop = true;
      [s.loopStart, s.loopEnd] = LOOP;
      g.gain.value = 0;
      s.connect(g).connect(this.soft);
      s.start(at, LOOP[0]);
      this.ramp(g.gain, this.mix[i], 0.25);
      return { s, g };
    });
    this.hush(false);
  }

  // 緊張程度 0 至 1：0.5 以前逐步加入鼓組，之後加入高音弦樂與銅管。
  // 升得快、降得慢，避免數字跳動時忽大忽小
  tension(x) {
    const ease = (a, b) => { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
    const to = [1, 0.6 + 0.4 * ease(0.1, 0.55), ease(0.5, 0.9)];
    if (to.every((v, i) => Math.abs(v - this.mix[i]) < 0.02)) return;
    const up = to[1] + to[2] > this.mix[1] + this.mix[2];
    this.mix = to;
    if (this.layers) this.layers.forEach((l, i) => this.ramp(l.g.gain, to[i], up ? 0.5 : 1.6));
  }

  calm() { this.mix = [0.8, 0, 0]; if (this.layers) this.layers.forEach((l, i) => this.ramp(l.g.gain, this.mix[i], 0.4)); }

  hush(v) {
    if (!this.ctx) return;
    this.ramp(this.soft.frequency, v ? 420 : 18000, 0.12);
    this.ramp(this.bed.gain, this.musicOn ? MUSIC * (v ? 0.5 : 1) : 0, 0.12);
  }

  duck(dur, depth = 0.4) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.ramp(this.dip.gain, depth, 0.03);
    this.dip.gain.setTargetAtTime(1, t + dur, 0.25);
  }

  toggleMusic(hushed) {
    this.musicOn = !this.musicOn;
    try { localStorage.setItem('mci3d_music', this.musicOn ? 'on' : 'off'); } catch { /* 略 */ }
    this.hush(hushed);
    return this.musicOn;
  }

  // ---------------------------------------------------------------- 音效

  toggle() {
    this.on = !this.on;
    if (this.out) this.out.gain.value = this.on ? 0.8 : 0;
    try { localStorage.setItem('mci3d_sound', this.on ? 'on' : 'off'); } catch { /* 略 */ }
    return this.on;
  }

  tone(f0, f1, at, dur, vol, type = 'sine') {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + at;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.linearRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  noise(at, dur, vol, freq) {
    if (!this.ctx) return;
    const n = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = this.ctx.createBufferSource();
    const f = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    s.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; g.gain.value = vol;
    s.connect(f).connect(g).connect(this.out);
    s.start(this.ctx.currentTime + at);
  }

  select() { this.tone(620, 700, 0, 0.07, 0.1, 'triangle'); }
  dispatch() { this.tone(392, 523, 0, 0.12, 0.2, 'triangle'); this.tone(659, 784, 0.1, 0.18, 0.18, 'triangle'); this.noise(0.05, 0.12, 0.12, 900); }
  warn() { this.duck(0.25, 0.55); this.tone(330, 262, 0, 0.2, 0.2, 'triangle'); }
  error() { this.tone(220, 180, 0, 0.14, 0.16, 'square'); }
  car() { this.duck(0.4, 0.65); this.tone(720, 930, 0, 0.22, 0.14); this.tone(930, 720, 0.22, 0.24, 0.14); }
  radio() { this.duck(0.6); this.noise(0, 0.16, 0.22, 1900); this.tone(1250, 1250, 0.14, 0.09, 0.14, 'square'); this.tone(1250, 1250, 0.28, 0.09, 0.14, 'square'); }
  noCar() { this.duck(0.45); for (let i = 0; i < 2; i++) this.tone(494, 494, i * 0.17, 0.12, 0.2, 'square'); }
  loss() { this.duck(1.1, 0.25); this.tone(300, 110, 0, 0.9, 0.3, 'sawtooth'); }
  cover() { this.noise(0, 0.3, 0.16, 500); }
  tick() { this.duck(0.12, 0.6); this.tone(880, 880, 0, 0.09, 0.2); }
  go() { this.tone(880, 1320, 0, 0.3, 0.24); }
  end() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, f, i * 0.16, 0.34, 0.18, 'triangle')); }
}

export const audio = new Audio();
