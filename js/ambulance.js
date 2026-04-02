// 救護車類別 — 管理救護車狀態與 DOM 元素

import { AMBULANCE_RETURN_MULTIPLIER } from './config.js';

export class Ambulance {
  constructor(name, arrivalTime) {
    this.name = name;
    this.state = 'available';  // 'available' | 'dispatched' | 'returning'
    this.arrivalTime = arrivalTime;     // 到場的遊戲秒數
    this.returnCountdown = 0;           // 返回倒數秒數
    this.element = null;
  }

  // 建立 DOM 元素
  createElement() {
    const el = document.createElement('div');
    el.className = 'ambulance';
    el.dataset.name = this.name;
    el.innerHTML = `
      ${this._getSVG()}
      <span class="ambulance-label">${this.name}</span>
    `;
    this.element = el;
    return el;
  }

  // 派出救護車
  dispatch(ambulanceInterval) {
    this.state = 'dispatched';
    this.returnCountdown = AMBULANCE_RETURN_MULTIPLIER * ambulanceInterval;
    if (this.element && this.element.parentNode) {
      this.element.classList.add('dispatching');
      setTimeout(() => {
        if (this.element && this.element.parentNode) {
          this.element.parentNode.removeChild(this.element);
        }
      }, 300);
    }
  }

  // 更新返回倒數
  updateReturn(deltaSeconds) {
    if (this.state !== 'dispatched') return false;
    this.returnCountdown -= deltaSeconds;
    if (this.returnCountdown <= 0) {
      this.state = 'returning';
      this.returnCountdown = 0;
      return true; // 表示已返回
    }
    return false;
  }

  // 重新到場
  arrive(parkingContainer) {
    this.state = 'available';
    this.element = null;
    const el = this.createElement();
    parkingContainer.appendChild(el);
  }

  // 救護車俯視圖 SVG
  _getSVG() {
    return `<svg viewBox="0 0 70 36" class="ambulance-svg">
      <!-- 車身 -->
      <rect x="2" y="4" width="66" height="28" rx="6" fill="#fff" stroke="#ccc" stroke-width="1.2"/>
      <!-- 紅色車頂燈 -->
      <rect x="6" y="8" width="8" height="5" rx="2" fill="#e53935"/>
      <rect x="56" y="8" width="8" height="5" rx="2" fill="#e53935"/>
      <!-- 紅十字 -->
      <rect x="31" y="10" width="8" height="16" rx="1" fill="#e53935"/>
      <rect x="27" y="14" width="16" height="8" rx="1" fill="#e53935"/>
      <!-- 輪子 -->
      <circle cx="14" cy="6" r="3.5" fill="#555"/>
      <circle cx="56" cy="6" r="3.5" fill="#555"/>
      <circle cx="14" cy="30" r="3.5" fill="#555"/>
      <circle cx="56" cy="30" r="3.5" fill="#555"/>
    </svg>`;
  }
}

// 從 25 台中隨機抽出指定數量的救護車名稱
export function pickAmbulanceNames(allNames, count) {
  const shuffled = [...allNames].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, count);
}
