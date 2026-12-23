// 遊戲設定畫面邏輯

import { DEFAULTS, OPTIONS } from './config.js';

// 目前的設定值（會被 game.js 讀取）
export const currentSettings = { ...DEFAULTS };

// 初始化設定畫面的互動
export function initSettings() {
  // 數值增減按鈕
  document.querySelectorAll('.adj-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.setting;
      const dir = parseInt(btn.dataset.dir);
      adjustSetting(key, dir);
    });
  });

  // 嚴重度分布按鈕
  document.querySelectorAll('.sev-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.sev-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentSettings.severityDistribution = btn.dataset.sev;
    });
  });

  // 顯示預設值
  updateAllDisplays();
}

function adjustSetting(key, direction) {
  const options = OPTIONS[key];
  if (!options) return;

  const currentIndex = options.indexOf(currentSettings[key]);
  const newIndex = currentIndex + direction;

  if (newIndex < 0 || newIndex >= options.length) return;

  currentSettings[key] = options[newIndex];
  updateDisplay(key);
}

function updateDisplay(key) {
  const el = document.getElementById(`val-${key}`);
  if (el) el.textContent = currentSettings[key];
}

function updateAllDisplays() {
  for (const key of Object.keys(OPTIONS)) {
    updateDisplay(key);
  }
  // 嚴重度按鈕
  document.querySelectorAll('.sev-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.sev === currentSettings.severityDistribution);
  });
}

// 重設為預設值
export function resetSettings() {
  Object.assign(currentSettings, DEFAULTS);
  updateAllDisplays();
}
