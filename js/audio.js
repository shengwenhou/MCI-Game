// 音效以 Web Audio 即時合成；配樂為音檔。瀏覽器規定要等使用者點過畫面才能發聲。
// 每套配樂由數條等長、同步循環的音軌組成；遊戲中的三條（底層、推進、警戒）依現場能量疊加。
// 音檔頭尾各多錄 0.25 秒，循環點落在中段才不會有接縫。
const SETS = {
  theme: { files: ['theme'], loop: [0.25, 60.25] },                       // 片頭、主選單、說明頁
  play: { files: ['base', 'drive', 'alarm'], loop: [0.25, 30.25] },       // 遊戲中
};
const MUSIC = 0.95;                             // 配樂相對音效的音量

class Audio {
  constructor() {
    this.ctx = null;
    this.on = true;
    this.musicOn = true;
    this.bufs = {};
    this.now = null;          // 播放中的配樂：{ name, layers }
    this.want = null;         // 應該播放哪一套（音檔可能還在下載）
    this.mix = [1, 0, 0];
    try {
      this.on = localStorage.getItem('mci3d_sound') !== 'off';
      this.musicOn = localStorage.getItem('mci3d_music') !== 'off';
    } catch { /* 無痕模式 */ }
  }

  init() {
    if (!this.ctx && !this.build()) return;
    this.wake();
  }

  build() {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return false;
    this.session();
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
    if (!this.loading) this.loading = this.load('theme').then(() => this.load('play'));
    return true;
  }

  // iPhone 切到靜音時，網頁合成的聲音預設會一起被關掉；宣告為「播放」才會出聲。
  // 玩家在遊戲裡關掉聲音後改回一般類型，不妨礙其他 App 的聲音
  session() { try { if (navigator.audioSession) navigator.audioSession.type = this.on ? 'playback' : 'ambient'; } catch { /* 舊版瀏覽器 */ } }

  // byUser：由玩家的點擊觸發。從其他 App 跳轉過來時，iPhone 偶爾會讓聲音停在無法恢復的狀態：
  // 點過之後時間仍沒有前進，就在下一次點擊時重建
  wake(byUser = false) {
    if (!this.ctx) return;
    if (byUser && this.stuck) this.renew();
    const c = this.ctx;
    if (c.state !== 'running') c.resume().catch(() => {});
    if (!byUser || this.probe) return;
    const t = c.currentTime;
    this.probe = setTimeout(() => { this.probe = 0; this.stuck = !document.hidden && this.ctx === c && c.currentTime === t; }, 1500);
  }

  renew() {
    const old = this.ctx;
    this.stuck = false;
    this.now = null;
    this.build();
    old.close().catch(() => {});
    this.music(this.want);
  }

  sleep() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {}); }

  // ---------------------------------------------------------------- 配樂
  // 下載失敗時照常遊玩，只是沒有配樂
  async load(name) {
    try {
      const D = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      const dec = new D(1, 1, this.ctx.sampleRate);     // 解碼不經過播放用的裝置，重建後仍可沿用
      this.bufs[name] = await Promise.all(SETS[name].files.map(async (k) => {
        const res = await fetch(new URL(`../assets/music_${k}.mp3`, import.meta.url));
        if (!res.ok) throw new Error(`music ${res.status}`);
        const raw = await res.arrayBuffer();
        return new Promise((ok, no) => { dec.decodeAudioData(raw, ok, no); });
      }));
      if (this.want === name) this.music(name);
    } catch (err) { console.warn('配樂未載入', err); }
  }

  // 還不能發聲時（使用者尚未點過畫面）為 true；自行關掉聲音的人不算
  get waiting() { return !!this.ctx && this.on && this.musicOn && this.ctx.state !== 'running'; }

  ramp(param, v, tau) {
    const t = this.ctx.currentTime;
    param.cancelScheduledValues(t);
    param.setValueAtTime(param.value, t);
    param.setTargetAtTime(v, t, tau);
  }

  // 播放指定的配樂，null 為停止；restart 時從頭播放
  music(name, restart = false) {
    this.want = name;
    if (!this.ctx) return;
    if (this.now && (this.now.name !== name || restart)) {
      const same = this.now.name === name;
      const t = this.ctx.currentTime;
      for (const l of this.now.layers) { this.ramp(l.g.gain, 0, same ? 0.06 : name ? 0.3 : 0.5); l.s.stop(t + (same ? 0.4 : 3)); }
      this.now = null;
    }
    if (!name || this.now || !this.bufs[name]) return;
    const at = this.ctx.currentTime + 0.06;
    const { loop } = SETS[name];
    this.now = { name, layers: this.bufs[name].map((buf, i) => {
      const s = this.ctx.createBufferSource();
      const g = this.ctx.createGain();
      s.buffer = buf;
      s.loop = true;
      [s.loopStart, s.loopEnd] = loop;
      const to = name === 'play' ? this.mix[i] : 1;
      g.gain.value = name === 'play' ? 0 : to;          // 片頭第一拍就是重擊，不淡入
      s.connect(g).connect(this.soft);
      s.start(at, loop[0]);
      if (name === 'play') this.ramp(g.gain, to, 0.25);
      return { s, g };
    }) };
    this.hush(false);
  }

  // 調整遊戲配樂各層的音量
  blend(to, tau) {
    this.mix = to;
    if (this.now?.name === 'play') this.now.layers.forEach((l, i) => this.ramp(l.g.gain, to[i], tau));
  }

  // 緊張程度 0 至 1：0.5 以前逐步加入鼓組，之後加入高音弦樂與銅管。
  // 升得快、降得慢，避免數字跳動時忽大忽小
  tension(x) {
    const ease = (a, b) => { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
    const to = [1, 0.6 + 0.4 * ease(0.1, 0.55), ease(0.5, 0.9)];
    if (to.every((v, i) => Math.abs(v - this.mix[i]) < 0.02)) return;
    const up = to[1] + to[2] > this.mix[1] + this.mix[2];
    this.blend(to, up ? 0.5 : 1.6);
  }

  calm() { this.blend([0.8, 0, 0], 0.4); }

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
    this.session();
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
  turn() { this.duck(0.3, 0.6); this.tone(587, 440, 0, 0.13, 0.17, 'triangle'); this.tone(440, 330, 0.13, 0.2, 0.17, 'triangle'); }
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
