// 遊戲核心邏輯 — 計時、生成、狀態管理、玩家操作

import { AMBULANCE_NAMES } from './config.js';
import { Patient, randomSeverity, resetPatientId } from './patient.js';
import { Ambulance, pickAmbulanceNames } from './ambulance.js';
import { calculateScore } from './scoring.js';
import { saveRecord } from './storage.js';
import { audio } from './audio.js';

// ===== 遊戲狀態 =====
let state = null;
let gameIntervalId = null;
let lastTimestamp = 0;
const TICK_MS = 100; // 每 100ms 更新一次

// DOM 參考
const dom = {};

// 初始化 DOM 參考（遊戲畫面載入後呼叫一次）
export function initGameDOM() {
  dom.timer = document.getElementById('game-timer');
  dom.generated = document.getElementById('game-generated');
  dom.total = document.getElementById('game-total');
  dom.dispatched = document.getElementById('game-dispatched');
  dom.zones = {
    red: document.querySelector('#zone-red .zone-patients'),
    yellow: document.querySelector('#zone-yellow .zone-patients'),
    green: document.querySelector('#zone-green .zone-patients'),
    black: document.querySelector('#zone-black .zone-patients'),
  };
  dom.parking = document.getElementById('ambulance-parking');
  dom.dispatchMenu = document.getElementById('dispatch-menu');
  dom.dispatchList = document.getElementById('dispatch-list');
  dom.dispatchCancel = document.getElementById('dispatch-cancel');
  dom.toast = document.getElementById('toast');
  dom.countdownOverlay = document.getElementById('countdown-overlay');
  dom.countdownNumber = document.getElementById('countdown-number');
  dom.tutorialOverlay = document.getElementById('tutorial-overlay');
  dom.tutorialClose = document.getElementById('tutorial-close');
  dom.allPatientsMsg = document.getElementById('all-patients-msg');

  // 綁定事件
  dom.dispatchCancel.addEventListener('click', hideDispatchMenu);

  // 點擊遊戲區域外的地方關閉選單
  document.getElementById('screen-game').addEventListener('click', (e) => {
    if (!dom.dispatchMenu.classList.contains('hidden') &&
        !dom.dispatchMenu.contains(e.target) &&
        !e.target.closest('.patient')) {
      hideDispatchMenu();
    }
  });
}

// ===== 開始新遊戲 =====
export function startGame(settings, onGameEnd) {
  resetPatientId();
  audio.init();

  state = {
    settings: { ...settings },
    phase: 'tutorial',     // 'tutorial' | 'countdown' | 'playing' | 'allIn' | 'ended'
    elapsedTime: 0,
    patients: [],
    ambulances: [],
    ambulanceNames: pickAmbulanceNames(AMBULANCE_NAMES, settings.totalAmbulances),
    nextAmbulanceIdx: 0,   // 下一台要到場的救護車索引
    totalGenerated: 0,
    totalDispatched: 0,
    dispatchLog: [],
    // 計時器
    patientTimer: 0,        // 下一名病人生成倒數
    ambulanceTimer: 0,      // 下一台救護車到場倒數
    allPatientsShown: false,
    endTimer: 0,            // 全部進場後的結束倒數
    selectedPatient: null,
    onGameEnd,
  };

  // 清空畫面
  for (const zone of Object.values(dom.zones)) {
    zone.innerHTML = '';
    zone.className = 'zone-patients';
  }
  dom.parking.innerHTML = '';
  hideDispatchMenu();
  dom.allPatientsMsg.classList.add('hidden');

  // 更新 header
  dom.total.textContent = settings.totalPatients;
  dom.generated.textContent = '0';
  dom.dispatched.textContent = '0';
  dom.timer.textContent = '00:00';

  // 顯示教學提示
  showTutorial();
}

// ===== 教學提示 =====
function showTutorial() {
  dom.tutorialOverlay.classList.remove('hidden');
  dom.tutorialClose.onclick = () => {
    dom.tutorialOverlay.classList.add('hidden');
    startCountdown();
  };
}

// ===== 倒數動畫 =====
function startCountdown() {
  state.phase = 'countdown';
  dom.countdownOverlay.classList.remove('hidden');
  let count = 3;
  dom.countdownNumber.textContent = count;
  audio.playCountdown();

  const interval = setInterval(() => {
    count--;
    if (count > 0) {
      dom.countdownNumber.textContent = count;
      audio.playCountdown();
    } else {
      clearInterval(interval);
      dom.countdownOverlay.classList.add('hidden');
      beginPlaying();
    }
  }, 1000);
}

// ===== 正式開始遊玩 =====
function beginPlaying() {
  state.phase = 'playing';
  lastTimestamp = performance.now();

  // 生成開局病人
  for (let i = 0; i < state.settings.initialPatients && state.totalGenerated < state.settings.totalPatients; i++) {
    generatePatient();
  }

  // 設定計時器初始值
  state.patientTimer = state.settings.patientInterval;
  state.ambulanceTimer = state.settings.ambulanceInterval;

  // 啟動遊戲迴圈（使用 setInterval 確保背景分頁也能運作）
  lastTimestamp = Date.now();
  gameIntervalId = setInterval(gameLoop, TICK_MS);
}

// ===== 遊戲主迴圈 =====
function gameLoop() {
  if (!state || state.phase === 'ended') return;

  const now = Date.now();
  const delta = (now - lastTimestamp) / 1000; // 秒
  lastTimestamp = now;

  // 避免切分頁回來時的大跳躍
  const dt = Math.min(delta, 1.0);

  state.elapsedTime += dt;

  // 更新計時器顯示
  updateTimerDisplay();

  if (state.phase === 'playing' || state.phase === 'allIn') {
    // 1. 生成病人
    updatePatientGeneration(dt);

    // 2. 生成救護車
    updateAmbulanceArrival(dt);

    // 3. 更新治療倒數
    updateTreatments(dt);

    // 4. 更新救護車返回
    updateAmbulanceReturns(dt);

    // 5. 檢查是否全部進場
    checkAllPatientsIn();

    // 6. 檢查結束
    if (state.phase === 'allIn') {
      state.endTimer -= dt;
      if (state.endTimer <= 0) {
        endGame();
        return;
      }
    }
  }
}

// ===== 生成病人 =====
function updatePatientGeneration(dt) {
  if (state.totalGenerated >= state.settings.totalPatients) return;
  if (state.phase !== 'playing') return;

  state.patientTimer -= dt;
  if (state.patientTimer <= 0) {
    generatePatient();
    state.patientTimer = state.settings.patientInterval;
  }
}

function generatePatient() {
  if (state.totalGenerated >= state.settings.totalPatients) return;

  const severity = randomSeverity(state.settings.severityDistribution);
  const patient = new Patient(severity);
  patient.generatedAt = state.elapsedTime;
  state.patients.push(patient);
  state.totalGenerated++;

  // 加入 DOM
  const el = patient.createElement();
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    onPatientClick(patient);
  });
  dom.zones[severity].appendChild(el);

  // 更新 header
  dom.generated.textContent = state.totalGenerated;

  // 更新尺寸
  updateZoneSize(severity);
}

// ===== 生成救護車 =====
function updateAmbulanceArrival(dt) {
  if (state.nextAmbulanceIdx >= state.ambulanceNames.length) return;

  state.ambulanceTimer -= dt;
  if (state.ambulanceTimer <= 0) {
    arriveAmbulance();
    state.ambulanceTimer = state.settings.ambulanceInterval;
  }
}

function arriveAmbulance() {
  if (state.nextAmbulanceIdx >= state.ambulanceNames.length) return;

  const name = state.ambulanceNames[state.nextAmbulanceIdx];
  state.nextAmbulanceIdx++;

  const amb = new Ambulance(name, state.elapsedTime);
  state.ambulances.push(amb);

  const el = amb.createElement();
  dom.parking.appendChild(el);

  // 播放音效
  audio.playSiren();
}

// ===== 更新治療倒數 =====
function updateTreatments(dt) {
  for (const p of state.patients) {
    if (p.state === 'treating') {
      p.updateTreatment(dt);
    }
  }
}

// ===== 更新救護車返回 =====
function updateAmbulanceReturns(dt) {
  for (const amb of state.ambulances) {
    if (amb.state === 'dispatched') {
      const returned = amb.updateReturn(dt);
      if (returned) {
        amb.arrive(dom.parking);
        audio.playSiren();
      }
    }
  }
}

// ===== 檢查是否全部病人已進場 =====
function checkAllPatientsIn() {
  if (state.allPatientsShown) return;
  if (state.totalGenerated >= state.settings.totalPatients) {
    state.allPatientsShown = true;
    state.phase = 'allIn';
    state.endTimer = state.settings.patientInterval; // 再過 Y 秒結束

    // 顯示訊息
    dom.allPatientsMsg.classList.remove('hidden');
    setTimeout(() => {
      dom.allPatientsMsg.classList.add('hidden');
    }, 2800);
  }
}

// ===== 玩家點擊病人 =====
function onPatientClick(patient) {
  if (state.phase === 'ended') return;
  if (patient.state === 'dispatched') return;

  // 先關閉現有選單
  hideDispatchMenu();

  // 第一次點擊：決定是否需要治療
  if (!patient.treatmentDetermined) {
    patient.determineTreatment(state.settings.patientInterval);
  }

  // 治療中 → 顯示動畫
  if (patient.state === 'treating') {
    patient.playTreatmentBounce();
    patient._updateTreatmentDisplay();
    return;
  }

  // ready → 顯示派車選單
  if (patient.state === 'ready' || patient.state === 'waiting') {
    // 綠色和黑色永遠直接 ready
    if (patient.state === 'waiting') {
      patient.state = 'ready';
    }
    showDispatchMenu(patient);
  }
}

// ===== 派車選單 =====
function showDispatchMenu(patient) {
  const available = state.ambulances
    .filter(a => a.state === 'available')
    .sort((a, b) => a.arrivalTime - b.arrivalTime);

  if (available.length === 0) {
    showToast('無救護車可派', patient.element);
    audio.playError();
    return;
  }

  state.selectedPatient = patient;

  // 建立選單項目
  dom.dispatchList.innerHTML = '';
  for (const amb of available) {
    const btn = document.createElement('button');
    btn.className = 'dispatch-option';
    btn.textContent = amb.name;
    btn.addEventListener('click', () => {
      dispatchPatient(patient, amb);
    });
    dom.dispatchList.appendChild(btn);
  }

  // 定位選單（在病人旁邊）
  const rect = patient.element.getBoundingClientRect();
  const menuEl = dom.dispatchMenu;
  menuEl.classList.remove('hidden');

  // 先顯示才能量測尺寸
  const menuRect = menuEl.getBoundingClientRect();
  let left = rect.right + 8;
  let top = rect.top;

  // 防止超出螢幕
  if (left + menuRect.width > window.innerWidth) {
    left = rect.left - menuRect.width - 8;
  }
  if (top + menuRect.height > window.innerHeight) {
    top = window.innerHeight - menuRect.height - 8;
  }
  if (top < 0) top = 8;

  menuEl.style.left = left + 'px';
  menuEl.style.top = top + 'px';
}

function hideDispatchMenu() {
  dom.dispatchMenu.classList.add('hidden');
  state && (state.selectedPatient = null);
}

// ===== 執行派車 =====
function dispatchPatient(patient, ambulance) {
  hideDispatchMenu();

  state.totalDispatched++;
  patient.dispatch(ambulance.name, state.totalDispatched, state.elapsedTime);
  ambulance.dispatch(state.settings.ambulanceInterval);

  state.dispatchLog.push({
    severity: patient.severity,
    order: state.totalDispatched,
    time: state.elapsedTime,
    ambulance: ambulance.name,
  });

  // 更新顯示
  dom.dispatched.textContent = state.totalDispatched;
  updateZoneSize(patient.severity);

  audio.playDispatch();
}

// ===== Toast 提示 =====
function showToast(message, anchorEl) {
  const toast = dom.toast;
  toast.textContent = message;
  toast.classList.remove('hidden');

  if (anchorEl) {
    const rect = anchorEl.getBoundingClientRect();
    toast.style.left = rect.left + 'px';
    toast.style.top = (rect.top - 40) + 'px';
  } else {
    toast.style.left = '50%';
    toast.style.top = '50%';
    toast.style.transform = 'translate(-50%, -50%)';
  }

  // 移除並重新加入以重啟動畫
  const clone = toast.cloneNode(true);
  toast.parentNode.replaceChild(clone, toast);
  dom.toast = clone;
}

// ===== 更新區域病人尺寸 =====
function updateZoneSize(severity) {
  const zone = dom.zones[severity];
  const count = zone.children.length;

  zone.classList.remove('size-sm', 'size-xs', 'size-xxs');
  if (count > 30) {
    zone.classList.add('size-xxs');
  } else if (count > 20) {
    zone.classList.add('size-xs');
  } else if (count > 10) {
    zone.classList.add('size-sm');
  }
}

// ===== 更新計時器顯示 =====
function updateTimerDisplay() {
  const totalSec = Math.floor(state.elapsedTime);
  const min = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const sec = String(totalSec % 60).padStart(2, '0');
  dom.timer.textContent = `${min}:${sec}`;
}

// ===== 遊戲結束 =====
function endGame() {
  state.phase = 'ended';
  if (gameIntervalId) clearInterval(gameIntervalId);
  hideDispatchMenu();

  audio.playGameOver();

  // 計算結果
  const patients = state.patients;
  const dispatched = patients.filter(p => p.state === 'dispatched');
  const remaining = patients.filter(p => p.state !== 'dispatched');

  const countBySev = (arr, sev) => arr.filter(p => p.severity === sev).length;

  const totalSec = Math.floor(state.elapsedTime);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  const timeStr = `${min} 分 ${sec} 秒`;

  const dispatchRate = state.settings.totalPatients > 0
    ? Math.round((dispatched.length / state.settings.totalPatients) * 100)
    : 0;

  const { score, grade, comment } = calculateScore(patients, state.settings);

  const results = {
    totalGenerated: state.totalGenerated,
    dispatched: {
      red: countBySev(dispatched, 'red'),
      yellow: countBySev(dispatched, 'yellow'),
      green: countBySev(dispatched, 'green'),
      black: countBySev(dispatched, 'black'),
    },
    remaining: {
      red: countBySev(remaining, 'red'),
      yellow: countBySev(remaining, 'yellow'),
      green: countBySev(remaining, 'green'),
      black: countBySev(remaining, 'black'),
    },
    totalDispatched: dispatched.length,
    dispatchRate,
    totalTime: timeStr,
    score,
    grade,
    comment,
  };

  // 存檔
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const datetime = `${now.getFullYear()}/${pad(now.getMonth() + 1)}/${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

  const record = {
    timestamp: now.getTime(),
    datetime,
    settings: { ...state.settings },
    results,
  };

  saveRecord(record);

  // 回呼主程式顯示結算畫面
  if (state.onGameEnd) {
    state.onGameEnd(results);
  }
}

// ===== 停止遊戲（強制） =====
export function stopGame() {
  if (gameIntervalId) clearInterval(gameIntervalId);
  gameIntervalId = null;
  state = null;
}
