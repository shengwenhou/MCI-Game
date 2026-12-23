// 本機存檔與 Markdown 匯出模組

const STORAGE_KEY = 'mci_game_records';
const MAX_RECORDS = 10;

// 儲存一局遊戲紀錄
export function saveRecord(record) {
  const records = getRecords();
  records.unshift(record);
  if (records.length > MAX_RECORDS) records.pop();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
}

// 取得所有遊戲紀錄
export function getRecords() {
  try {
    const data = localStorage.getItem(STORAGE_KEY);
    return data ? JSON.parse(data) : [];
  } catch {
    return [];
  }
}

// 產生 Markdown 內容
export function generateMarkdown(record) {
  const s = record.settings;
  const r = record.results;
  const lines = [
    '# 大量傷患後送訓練 — 遊戲紀錄',
    '',
    `## 遊戲時間`,
    record.datetime,
    '',
    '## 本局設定',
    `| 項目 | 值 |`,
    `|------|-----|`,
    `| 病人總人數 | ${s.totalPatients} |`,
    `| 病人送出間隔 | ${s.patientInterval} 秒 |`,
    `| 救護車抵達間隔 | ${s.ambulanceInterval} 秒 |`,
    `| 救護車數量 | ${s.totalAmbulances} 台 |`,
    `| 嚴重度分布 | ${severityLabel(s.severityDistribution)} |`,
    `| 開局病人數 | ${s.initialPatients} |`,
    '',
    '## 遊戲結果',
    `| 項目 | 數量 |`,
    `|------|------|`,
    `| 總共生成病人 | ${r.totalGenerated} |`,
    `| 送出紅色病人 | ${r.dispatched.red} |`,
    `| 送出黃色病人 | ${r.dispatched.yellow} |`,
    `| 送出綠色病人 | ${r.dispatched.green} |`,
    `| 送出黑色病人 | ${r.dispatched.black} |`,
    `| 送出病人總數 | ${r.totalDispatched} |`,
    `| 送出百分比 | ${r.dispatchRate}% |`,
    '',
    '## 結束時剩餘病人',
    `| 顏色 | 剩餘 |`,
    `|------|------|`,
    `| 紅色 | ${r.remaining.red} |`,
    `| 黃色 | ${r.remaining.yellow} |`,
    `| 綠色 | ${r.remaining.green} |`,
    `| 黑色 | ${r.remaining.black} |`,
    '',
    `## 遊戲總時長`,
    `${r.totalTime}`,
    '',
    '## 評分',
    `| 項目 | 結果 |`,
    `|------|------|`,
    `| 分數 | ${r.score} / 100 |`,
    `| 等級 | ${r.grade} |`,
    '',
    '## 評語',
    r.comment,
    '',
    '---',
    '*此紀錄由「大量傷患後送訓練」遊戲自動產生*',
  ];
  return lines.join('\n');
}

// 產生下載用的檔名
export function generateFilename(record) {
  const dt = record.datetime.replace(/[\/\s:]/g, '').replace(/-/g, '');
  // 格式：大量傷患後送訓練_YYYYMMDD_HHMMSS.md
  const d = new Date(record.timestamp);
  const pad = (n) => String(n).padStart(2, '0');
  const name = `大量傷患後送訓練_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.md`;
  return name;
}

// 觸發瀏覽器下載
export function downloadMarkdown(record) {
  const content = generateMarkdown(record);
  const filename = generateFilename(record);
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function severityLabel(key) {
  const map = { heavy: '重', medium: '中', light: '輕' };
  return map[key] || key;
}
