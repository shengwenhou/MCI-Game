// 音效：全部以 Web Audio 合成，不需音檔。必須在使用者點擊後才啟動。
class Audio {
  constructor() {
    this.ctx = null;
    this.on = true;
    try { this.on = localStorage.getItem('mci3d_sound') !== 'off'; } catch { /* 無痕模式 */ }
  }

  init() {
    if (!this.ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return;
      this.ctx = new C();
      this.out = this.ctx.createGain();
      this.out.gain.value = this.on ? 0.8 : 0;
      this.out.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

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
  warn() { this.tone(330, 262, 0, 0.2, 0.2, 'triangle'); }
  error() { this.tone(220, 180, 0, 0.14, 0.16, 'square'); }
  car() { this.tone(720, 930, 0, 0.22, 0.07); this.tone(930, 720, 0.22, 0.24, 0.07); }
  radio() { this.noise(0, 0.16, 0.22, 1900); this.tone(1250, 1250, 0.14, 0.09, 0.14, 'square'); this.tone(1250, 1250, 0.28, 0.09, 0.14, 'square'); }
  noCar() { for (let i = 0; i < 2; i++) this.tone(494, 494, i * 0.17, 0.12, 0.2, 'square'); }
  loss() { this.tone(300, 110, 0, 0.9, 0.3, 'sawtooth'); }
  cover() { this.noise(0, 0.3, 0.16, 500); }
  tick() { this.tone(880, 880, 0, 0.09, 0.2); }
  go() { this.tone(880, 1320, 0, 0.3, 0.24); }
  end() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, f, i * 0.16, 0.34, 0.18, 'triangle')); }
}

export const audio = new Audio();
