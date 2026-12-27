// 三級難度與共用常數。難度的差別不在操作速度，而在「車輛資源」：
// 簡單＝車多（該放手送輕傷）、中等＝車況多變（要一直重新評估）、困難＝車少（輕傷要壓後）。

export const RULES = 'v2026.12.23'; // 規則版本：改動參數、規則或評分時一併更新，成績統計才不會混在一起。
                                    // 格式固定為 v年.月.日（同一天第二次改動加小寫字母，如 v2026.12.23b），否則收件程式會拒收
export const DURATION = 270;        // 一局 4 分 30 秒，加上簡報與檢討約 5 分鐘
export const RESERVE = 2;           // 送輕傷時，現場建議保留的車輛餘裕
export const BASE_STAFF = 2;        // 不隨車離開的常駐救護員
export const STAFF_PER_CAR = 2;     // 每台車帶來的救護員
export const CARE = { yellow: 3, green: 5 };  // 照顧比：紅 1:1、黃 1:3、綠 1:5

// 共乘：主要傷患之外，還能再坐幾名綠色。紅色一車一名、黃色可加 1 名綠色、綠色一車最多 3 名
export const SEATS = { red: 0, yellow: 1, green: 2, black: 0 };
// 每多載一人的代價：上車多幾秒、往返時間多幾成
export const SHARE = { load: 3, trip: 0.15 };

// 惡化時間（秒）：從滿格到歸零
export const DECAY = {
  red: { cared: 120, alone: 34 },     // 紅色即使有人照顧仍需儘速後送
  yellow: { cared: 0, alone: 42 },    // 0 ＝ 有人照顧就不惡化
  green: { cared: 0, alone: 60 },     // 無人看顧過久會自行離開，或加重為黃色
};

// 病情突變：圈圈突然少一截，之後即使有人照顧也不會回穩，會繼續往下掉。
// cared、alone 是平均幾秒發生一次，數字越小越常發生；fall 是突變後有人照顧時從滿格到歸零的秒數
export const TURN = {
  grace: 8,            // 剛放到地墊上的幾秒內不會突變
  drop: 0.3,           // 一次少掉的圈圈
  floor: 0.2,          // 突變最多掉到這裡，留時間給玩家反應
  red: { cared: 180, alone: 35, fall: 110 },
  yellow: { cared: 260, alone: 35, fall: 110 },
  green: { cared: 2000, alone: 100, fall: 120 },
  greenUp: 0.25,       // 無人照顧的綠色歸零時，加重為黃色的比例；其餘自行離開
};

// 難度名稱與說明等文字在 js/lang/
export const LEVELS = {
  easy: {
    key: 'easy', sky: 'day',
    fleet: 10, startCars: 4, carInterval: 5, cycle: 40, opening: 6,
    patients: { red: 6, yellow: 8, green: 25, black: 2 },
    lastArrival: 212,
    greenHold: 0.3,       // 結束時仍留在現場、有人照顧的綠色可得的分數比例
    scripts: [
      [{ t: 88, type: 'wave', n: 4, red: 2, yellow: 2, lead: 20 }],
      [{ t: 120, type: 'wave', n: 4, red: 2, yellow: 2, lead: 20 }],
    ],
  },
  medium: {
    key: 'medium', sky: 'dusk',
    fleet: 5, startCars: 3, carInterval: 8, cycle: 60, opening: 4,
    patients: { red: 8, yellow: 9, green: 17, black: 2 },
    lastArrival: 192,
    greenHold: 0.45,
    scripts: [
      [
        { t: 52, type: 'recall', n: 2, lead: 10 },
        { t: 98, type: 'reinforce', n: 4, lead: 18 },
        { t: 158, type: 'wave', n: 4, red: 2, yellow: 2, lead: 20 },
      ],
      [
        { t: 45, type: 'reinforce', n: 3, lead: 18 },
        { t: 105, type: 'recall', n: 4, lead: 10 },
        { t: 150, type: 'wave', n: 4, red: 2, yellow: 2, lead: 20 },
      ],
    ],
  },
  hard: {
    key: 'hard', sky: 'night',
    fleet: 4, startCars: 2, carInterval: 9, cycle: 50, opening: 4,
    patients: { red: 7, yellow: 7, green: 18, black: 3 },
    lastArrival: 195,
    greenHold: 0.75,
    scripts: [
      [
        { t: 62, type: 'wave', n: 4, red: 2, yellow: 2, lead: 20 },
        { t: 118, type: 'recall', n: 1, lead: 10 },
        { t: 150, type: 'wave', n: 3, red: 2, yellow: 1, lead: 20 },
        { t: 200, type: 'reinforce', n: 2, lead: 15 },
      ],
      [
        { t: 48, type: 'recall', n: 1, lead: 10 },
        { t: 88, type: 'wave', n: 4, red: 2, yellow: 2, lead: 20 },
        { t: 130, type: 'reinforce', n: 1, lead: 15 },
        { t: 160, type: 'wave', n: 3, red: 2, yellow: 1, lead: 20 },
      ],
    ],
  },
};

// 救護車呼號；各語言顯示的寫法在 js/lang/ 的 car
export const CALLSIGNS = [
  '中正91', '泉州91', '華山91', '城中91', '忠孝91', '古亭91', '雙園91', '龍山91',
  '萬芳91', '木柵91', '景美91', '信義91', '板橋91', '新店91', '永和91', '三重91',
];

// 傷情代碼：敘述在 js/lang/ 的 notes；順序對應 js/world.js 的包紮與姿勢，不能調換
export const NOTES = {
  red: ['tourniquet', 'chest', 'altered', 'pelvis', 'airwayBurn', 'abdomen'],
  yellow: ['femur', 'forearm', 'back', 'burn', 'belly', 'leg'],
  green: ['knees', 'wrist', 'forehead', 'hyperventilation', 'arm', 'ankle'],
  black: ['apnea'],
};
