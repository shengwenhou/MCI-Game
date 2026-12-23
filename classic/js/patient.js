// 病人類別 — 管理病人狀態與 DOM 元素

import { SEVERITY_WEIGHTS } from './config.js';

let nextId = 0;

export class Patient {
  constructor(severity) {
    this.id = nextId++;
    this.severity = severity; // 'red' | 'yellow' | 'green' | 'black'
    this.state = 'waiting';   // 'waiting' | 'treating' | 'ready' | 'dispatched'
    this.treatmentDetermined = false;
    this.treatmentRemaining = 0;   // 剩餘治療秒數
    this.treatmentTotal = 0;       // 治療總秒數（用於顯示）
    this.dispatchOrder = null;     // 被送走的順序（用於評分）
    this.ambulanceUsed = null;     // 使用的救護車呼號
    this.generatedAt = 0;          // 生成時的遊戲秒數
    this.dispatchedAt = null;      // 送走時的遊戲秒數
    this.element = null;
  }

  // 建立 DOM 元素
  createElement() {
    const el = document.createElement('div');
    el.className = `patient patient-${this.severity}`;
    el.dataset.patientId = this.id;
    el.innerHTML = this._getSVG();
    this.element = el;
    return el;
  }

  // 第一次點擊時決定是否需要治療
  determineTreatment(patientInterval) {
    if (this.treatmentDetermined) return;
    this.treatmentDetermined = true;

    // 綠色和黑色不需要治療
    if (this.severity === 'green' || this.severity === 'black') {
      this.state = 'ready';
      return;
    }

    const roll = Math.random() * 100;

    if (this.severity === 'red') {
      if (roll < 33) {
        this.state = 'treating';
        this.treatmentRemaining = 3 * patientInterval;
        this.treatmentTotal = this.treatmentRemaining;
      } else if (roll < 66) {
        this.state = 'treating';
        this.treatmentRemaining = 2 * patientInterval;
        this.treatmentTotal = this.treatmentRemaining;
      } else {
        this.state = 'ready';
      }
    } else if (this.severity === 'yellow') {
      if (roll < 50) {
        this.state = 'treating';
        this.treatmentRemaining = 1 * patientInterval;
        this.treatmentTotal = this.treatmentRemaining;
      } else {
        this.state = 'ready';
      }
    }
  }

  // 更新治療倒數（每秒呼叫）
  updateTreatment(deltaSeconds) {
    if (this.state !== 'treating') return;
    this.treatmentRemaining -= deltaSeconds;
    if (this.treatmentRemaining <= 0) {
      this.treatmentRemaining = 0;
      this.state = 'ready';
      this._updateTreatmentDisplay();
      return;
    }
    this._updateTreatmentDisplay();
  }

  // 更新治療中的顯示
  _updateTreatmentDisplay() {
    if (!this.element) return;
    let overlay = this.element.querySelector('.treatment-overlay');

    if (this.state === 'treating') {
      if (!overlay) {
        overlay = document.createElement('div');
        overlay.className = 'treatment-overlay';
        this.element.appendChild(overlay);
      }
      overlay.innerHTML = `<span class="treatment-text">治療中</span><span class="treatment-timer">${Math.ceil(this.treatmentRemaining)}</span>`;
    } else {
      // 治療結束，移除 overlay
      if (overlay) overlay.remove();
    }
  }

  // 治療中被點擊的彈跳動畫
  playTreatmentBounce() {
    if (!this.element) return;
    const overlay = this.element.querySelector('.treatment-overlay');
    if (!overlay) return;
    overlay.classList.remove('bounce');
    // 觸發 reflow 以重新啟動動畫
    void overlay.offsetWidth;
    overlay.classList.add('bounce');
  }

  // 送走病人
  dispatch(ambulanceName, order, gameTime) {
    this.state = 'dispatched';
    this.ambulanceUsed = ambulanceName;
    this.dispatchOrder = order;
    this.dispatchedAt = gameTime;
    if (this.element) {
      this.element.classList.add('dispatching');
      setTimeout(() => {
        if (this.element && this.element.parentNode) {
          this.element.parentNode.removeChild(this.element);
        }
      }, 300);
    }
  }

  // 產生病人的 SVG 圖形
  _getSVG() {
    switch (this.severity) {
      case 'red': return this._lyingSVG('#fff', '#f0d9b5');
      case 'yellow': return this._sittingSVG('#fff', '#f0d9b5');
      case 'green': return this._standingSVG('#fff', '#f0d9b5');
      case 'black': return this._lyingSVG('#444', '#999');
      default: return '';
    }
  }

  // 站立病人（綠色）
  _standingSVG(bandageColor, skinColor) {
    return `<svg viewBox="0 0 32 52" class="patient-svg">
      <!-- 頭 -->
      <circle cx="16" cy="9" r="8" fill="${skinColor}" stroke="#ccc" stroke-width="0.8"/>
      <!-- 繃帶 -->
      <line x1="8" y1="7" x2="24" y2="7" stroke="${bandageColor}" stroke-width="2.5" opacity="0.85"/>
      <line x1="8" y1="12" x2="24" y2="12" stroke="${bandageColor}" stroke-width="2.5" opacity="0.85"/>
      <!-- 眼睛（睜開） -->
      <circle cx="13" cy="9" r="1.5" fill="#333"/>
      <circle cx="19" cy="9" r="1.5" fill="#333"/>
      <!-- 微笑 -->
      <path d="M13 13 Q16 15.5 19 13" stroke="#666" stroke-width="0.8" fill="none"/>
      <!-- 身體 -->
      <rect x="10" y="18" width="12" height="17" rx="3" fill="${skinColor}" stroke="#ccc" stroke-width="0.6"/>
      <line x1="10" y1="22" x2="22" y2="22" stroke="${bandageColor}" stroke-width="2.2" opacity="0.85"/>
      <line x1="10" y1="27" x2="22" y2="27" stroke="${bandageColor}" stroke-width="2.2" opacity="0.85"/>
      <line x1="10" y1="32" x2="22" y2="32" stroke="${bandageColor}" stroke-width="2.2" opacity="0.85"/>
      <!-- 腳 -->
      <rect x="11" y="36" width="4" height="13" rx="2" fill="${skinColor}" stroke="#ccc" stroke-width="0.5"/>
      <rect x="17" y="36" width="4" height="13" rx="2" fill="${skinColor}" stroke="#ccc" stroke-width="0.5"/>
    </svg>`;
  }

  // 坐著的病人（黃色）
  _sittingSVG(bandageColor, skinColor) {
    return `<svg viewBox="0 0 36 42" class="patient-svg">
      <!-- 頭 -->
      <circle cx="18" cy="9" r="8" fill="${skinColor}" stroke="#ccc" stroke-width="0.8"/>
      <line x1="10" y1="7" x2="26" y2="7" stroke="${bandageColor}" stroke-width="2.5" opacity="0.85"/>
      <line x1="10" y1="12" x2="26" y2="12" stroke="${bandageColor}" stroke-width="2.5" opacity="0.85"/>
      <!-- 眼睛（睜開） -->
      <circle cx="15" cy="9" r="1.5" fill="#333"/>
      <circle cx="21" cy="9" r="1.5" fill="#333"/>
      <!-- 嘴（平） -->
      <line x1="15" y1="13" x2="21" y2="13" stroke="#666" stroke-width="0.8"/>
      <!-- 身體（坐姿，較短） -->
      <rect x="12" y="18" width="12" height="12" rx="3" fill="${skinColor}" stroke="#ccc" stroke-width="0.6"/>
      <line x1="12" y1="22" x2="24" y2="22" stroke="${bandageColor}" stroke-width="2.2" opacity="0.85"/>
      <line x1="12" y1="27" x2="24" y2="27" stroke="${bandageColor}" stroke-width="2.2" opacity="0.85"/>
      <!-- 腳（向前伸） -->
      <rect x="8" y="30" width="13" height="4" rx="2" fill="${skinColor}" stroke="#ccc" stroke-width="0.5"/>
      <rect x="15" y="34" width="13" height="4" rx="2" fill="${skinColor}" stroke="#ccc" stroke-width="0.5"/>
    </svg>`;
  }

  // 躺著的病人（紅色 / 黑色）
  _lyingSVG(bandageColor, skinColor) {
    return `<svg viewBox="0 0 52 24" class="patient-svg patient-svg-lying">
      <!-- 頭 -->
      <circle cx="8" cy="12" r="7" fill="${skinColor}" stroke="#ccc" stroke-width="0.8"/>
      <line x1="2" y1="10" x2="14" y2="10" stroke="${bandageColor}" stroke-width="2.2" opacity="0.85"/>
      <line x1="2" y1="14" x2="14" y2="14" stroke="${bandageColor}" stroke-width="2.2" opacity="0.85"/>
      <!-- 眼睛（閉上） -->
      <path d="M5 11 Q6.5 12.5 8 11" stroke="#666" stroke-width="0.8" fill="none"/>
      <path d="M8 11 Q9.5 12.5 11 11" stroke="#666" stroke-width="0.8" fill="none"/>
      <!-- 身體（橫躺） -->
      <rect x="16" y="6" width="24" height="12" rx="4" fill="${skinColor}" stroke="#ccc" stroke-width="0.6"/>
      <line x1="16" y1="10" x2="40" y2="10" stroke="${bandageColor}" stroke-width="2.2" opacity="0.85"/>
      <line x1="16" y1="14" x2="40" y2="14" stroke="${bandageColor}" stroke-width="2.2" opacity="0.85"/>
      <!-- 腳 -->
      <rect x="41" y="7" width="9" height="4" rx="2" fill="${skinColor}" stroke="#ccc" stroke-width="0.5"/>
      <rect x="41" y="13" width="9" height="4" rx="2" fill="${skinColor}" stroke="#ccc" stroke-width="0.5"/>
    </svg>`;
  }
}

// 根據嚴重度權重隨機抽出一名病人的嚴重度
export function randomSeverity(distribution) {
  const weights = SEVERITY_WEIGHTS[distribution];
  if (!weights) return 'green';

  // 加入亂數擾動 ±20%
  const perturbed = {};
  let total = 0;
  for (const [key, base] of Object.entries(weights)) {
    const factor = 0.8 + Math.random() * 0.4; // 0.8 ~ 1.2
    perturbed[key] = base * factor;
    total += perturbed[key];
  }

  const roll = Math.random() * total;
  let cumulative = 0;
  for (const [key, w] of Object.entries(perturbed)) {
    cumulative += w;
    if (roll <= cumulative) return key;
  }
  return 'green';
}

// 重設 ID 計數器（新遊戲時呼叫）
export function resetPatientId() {
  nextId = 0;
}
