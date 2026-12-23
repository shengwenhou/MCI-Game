// 主程式入口 — 畫面切換與事件綁定

import { initSettings, currentSettings } from './settings.js';
import { initGameDOM, startGame, stopGame } from './game.js';
import { getRecords, downloadMarkdown } from './storage.js';

// ===== 畫面管理 =====
const screens = {};
let currentScreen = 'menu';

function initScreens() {
  document.querySelectorAll('.screen').forEach(el => {
    const id = el.id.replace('screen-', '');
    screens[id] = el;
  });
}

function showScreen(name) {
  if (screens[currentScreen]) {
    screens[currentScreen].classList.remove('active');
  }
  currentScreen = name;
  if (screens[name]) {
    screens[name].classList.add('active');
  }
}

// ===== 初始化 =====
function init() {
  initScreens();
  initSettings();
  initGameDOM();
  bindMainMenu();
  bindBackButtons();
  bindResultButtons();
}

// ===== 主選單按鈕 =====
function bindMainMenu() {
  document.getElementById('btn-instructions').addEventListener('click', () => {
    showScreen('instructions');
  });

  document.getElementById('btn-start').addEventListener('click', () => {
    showScreen('game');
    startGame(currentSettings, onGameEnd);
  });

  document.getElementById('btn-settings').addEventListener('click', () => {
    showScreen('settings');
  });

  document.getElementById('btn-export').addEventListener('click', () => {
    renderExportList();
    showScreen('export');
  });

  document.getElementById('btn-exit').addEventListener('click', () => {
    showScreen('exit');
  });

  document.getElementById('btn-exit-back').addEventListener('click', () => {
    showScreen('menu');
  });
}

// ===== 返回主選單按鈕（各畫面共用） =====
function bindBackButtons() {
  document.querySelectorAll('.btn-back').forEach(btn => {
    btn.addEventListener('click', () => {
      stopGame();
      showScreen('menu');
    });
  });
}

// ===== 結算畫面按鈕 =====
function bindResultButtons() {
  document.getElementById('btn-replay').addEventListener('click', () => {
    showScreen('game');
    startGame(currentSettings, onGameEnd);
  });

  document.getElementById('btn-result-menu').addEventListener('click', () => {
    showScreen('menu');
  });
}

// ===== 遊戲結束回呼 =====
function onGameEnd(results) {
  renderResults(results);
  showScreen('result');
}

// ===== 渲染結算畫面 =====
function renderResults(r) {
  const sevLabel = { heavy: '重', medium: '中', light: '輕' };
  const s = currentSettings;

  const html = `
    <div class="result-score">
      <span class="score-number">${r.score}</span>
      <span class="score-grade grade-${r.grade}">${r.grade}</span>
    </div>

    <div class="result-comment">${r.comment.replace(/\n/g, '<br>')}</div>

    <h3 style="margin-top:1rem;color:var(--primary);font-size:1rem;">後送統計</h3>
    <table class="result-table">
      <tr><th>顏色</th><th>送出</th><th>剩餘</th></tr>
      <tr><td style="color:#e53935;">紅色（危急）</td><td>${r.dispatched.red}</td><td>${r.remaining.red}</td></tr>
      <tr><td style="color:#fdd835;">黃色（急）</td><td>${r.dispatched.yellow}</td><td>${r.remaining.yellow}</td></tr>
      <tr><td style="color:#43a047;">綠色（輕）</td><td>${r.dispatched.green}</td><td>${r.remaining.green}</td></tr>
      <tr><td style="color:#999;">黑色（死亡）</td><td>${r.dispatched.black}</td><td>${r.remaining.black}</td></tr>
      <tr style="font-weight:700;"><td>合計</td><td>${r.totalDispatched}</td><td>${r.remaining.red + r.remaining.yellow + r.remaining.green + r.remaining.black}</td></tr>
    </table>

    <h3 style="margin-top:1rem;color:var(--primary);font-size:1rem;">遊戲資訊</h3>
    <table class="result-table">
      <tr><th>項目</th><th>數值</th></tr>
      <tr><td>總共生成病人</td><td>${r.totalGenerated}</td></tr>
      <tr><td>送出百分比</td><td>${r.dispatchRate}%</td></tr>
      <tr><td>遊戲總時長</td><td>${r.totalTime}</td></tr>
      <tr><td>病人總人數</td><td>${s.totalPatients}</td></tr>
      <tr><td>病人送出間隔</td><td>${s.patientInterval} 秒</td></tr>
      <tr><td>救護車抵達間隔</td><td>${s.ambulanceInterval} 秒</td></tr>
      <tr><td>救護車數量</td><td>${s.totalAmbulances} 台</td></tr>
      <tr><td>嚴重度分布</td><td>${sevLabel[s.severityDistribution] || s.severityDistribution}</td></tr>
      <tr><td>開局病人數</td><td>${s.initialPatients}</td></tr>
    </table>
  `;

  document.getElementById('result-content').innerHTML = html;
}

// ===== 渲染匯出列表 =====
function renderExportList() {
  const records = getRecords();
  const container = document.getElementById('export-list');

  if (records.length === 0) {
    container.innerHTML = '<p class="empty-msg">尚無遊戲紀錄</p>';
    return;
  }

  container.innerHTML = '';
  for (const record of records) {
    const item = document.createElement('div');
    item.className = 'export-item';
    item.innerHTML = `
      <div>
        <div class="export-item-title">${record.datetime}</div>
        <div style="font-size:0.75rem;color:var(--text-dim);">
          得分 ${record.results.score} (${record.results.grade}) ｜
          送出 ${record.results.totalDispatched}/${record.results.totalGenerated}
        </div>
      </div>
      <button class="export-download-btn">下載</button>
    `;
    item.querySelector('.export-download-btn').addEventListener('click', () => {
      downloadMarkdown(record);
    });
    container.appendChild(item);
  }
}

// ===== 啟動 =====
document.addEventListener('DOMContentLoaded', init);
