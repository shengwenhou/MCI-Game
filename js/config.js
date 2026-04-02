// 遊戲設定常數與預設值

export const DEFAULTS = {
  totalPatients: 50,
  patientInterval: 10,
  ambulanceInterval: 8,
  totalAmbulances: 10,
  severityDistribution: 'medium',
  initialPatients: 1
};

// 各設定的可選值
export const OPTIONS = {
  totalPatients: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100],
  patientInterval: [10, 15, 20, 30, 40, 50, 60],
  ambulanceInterval: [8, 10, 12, 15],
  totalAmbulances: [5, 10, 15, 20, 25],
  initialPatients: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
};

// 25 台救護車呼號
export const AMBULANCE_NAMES = [
  '中正91', '泉州91', '華山91', '城中91', '忠孝91',
  '古亭91', '雙園91', '龍山91', '萬芳91', '木柵91',
  '景美91', '信義91', '板橋91', '新店91', '永和91',
  '三重91', '淡水91', '鹿港91', '員林91', '豐原91',
  '大里91', '新營91', '永康91', '歸仁91', '安平91'
];

// 嚴重度分布權重（加總不必為 100，用作相對權重）
export const SEVERITY_WEIGHTS = {
  heavy: { red: 30, yellow: 15, green: 10, black: 28 },
  medium: { red: 22, yellow: 35, green: 22, black: 8 },
  light: { red: 12, yellow: 22, green: 45, black: 5 }
};

// 救護車返回所需的間隔倍數
export const AMBULANCE_RETURN_MULTIPLIER = 5;
