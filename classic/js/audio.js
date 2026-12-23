// 音效管理模組 — 使用 Web Audio API 合成音效

class AudioManager {
  constructor() {
    this.ctx = null;
    this.enabled = true;
  }

  // 必須在使用者互動後呼叫（瀏覽器政策）
  init() {
    if (this.ctx) return;
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
  }

  // 救護車到場音效：短促的雙音警笛
  playSiren() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;

    // 第一聲
    this._playTone(600, 800, now, 0.25, 0.2);
    // 第二聲
    this._playTone(800, 600, now + 0.28, 0.25, 0.2);
  }

  // 派車成功音效：短促上升音
  playDispatch() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    this._playTone(400, 700, now, 0.15, 0.15);
  }

  // 錯誤/無法派車音效
  playError() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    this._playTone(300, 200, now, 0.15, 0.12);
  }

  // 倒數音效
  playCountdown() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    this._playTone(880, 880, now, 0.08, 0.15);
  }

  // 遊戲結束音效
  playGameOver() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    this._playTone(523, 523, now, 0.2, 0.2);
    this._playTone(659, 659, now + 0.25, 0.2, 0.2);
    this._playTone(784, 784, now + 0.5, 0.2, 0.2);
    this._playTone(1047, 1047, now + 0.75, 0.4, 0.25);
  }

  // 內部工具：播放一個頻率掃描音
  _playTone(freqStart, freqEnd, startTime, duration, volume) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freqStart, startTime);
    osc.frequency.linearRampToValueAtTime(freqEnd, startTime + duration);
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.linearRampToValueAtTime(0, startTime + duration);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.05);
  }
}

export const audio = new AudioManager();
