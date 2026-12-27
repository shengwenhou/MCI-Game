// 平衡測試：用幾種「固定打法」的模擬玩家各玩多局，確認規則真的獎勵正確觀念。
// 用法：node tools/balance.mjs [局數] [每個動作幾秒] [難度]
import { LEVELS, SEATS } from '../js/levels.js';
import { Sim } from '../js/sim.js';
import { score } from '../js/scoring.js';
import zh from '../js/lang/zh.js';

const N = Number(process.argv[2]) || 300;
const REACT = Number(process.argv[3]) || 2.2; // 模擬玩家每 2.2 秒才能做一個動作
const TICK = 0.1;

const ready = (s, sev) => s.onMat(sev).filter((p) => s.isReady(p))
  .sort((a, b) => a.health - b.health || a.id - b.id)[0];
const urgent = (s) => ready(s, 'red') || ready(s, 'yellow');
const cover = (s) => {
  const b = s.onMat('black').find((p) => !p.covered);
  return b ? s.cover(b.id) : false;
};

// 共乘：紅色之外都坐滿
const full = (p) => p && { p, share: true };
const three = (s) => { const g = ready(s, 'green'); return g && s.riders(g).length === SEATS.green ? full(g) : null; };

const BOTS = [
  ['評估能量，共乘', (s) => full(urgent(s) || (s.assessGreen() === 'good' ? ready(s, 'green') : null))],
  ['評估能量，一車一人', (s) => urgent(s) || (s.assessGreen() === 'good' ? ready(s, 'green') : null)],
  ['有車就送綠，共乘', (s) => full(urgent(s) || ready(s, 'green'))],
  ['有車就送綠', (s) => urgent(s) || ready(s, 'green')],
  ['湊滿三名綠就送', (s) => full(urgent(s)) || three(s)],
  ['綠只搭黃的便車', (s) => full(urgent(s))],
  ['先到先送', (s) => ['red', 'yellow', 'green'].flatMap((k) => s.onMat(k)).filter((p) => s.isReady(p))
    .sort((a, b) => a.matAt - b.matAt)[0]],
  ['先送綠，好送的先走', (s) => ready(s, 'green') || urgent(s)],
  ['完全不送綠', (s) => urgent(s)],
  ['什麼都不做', null],
];

function play(level, bot, seed) {
  const s = new Sim(level, seed);
  let next = 1;
  while (!s.over) {
    s.update(TICK);
    if (!bot || s.t < next) continue;
    const p = s.parked.length ? bot(s) : null;
    if (p) { s.dispatch((p.p || p).id, !!p.share); next = s.t + REACT; } else if (cover(s)) next = s.t + REACT;
  }
  return { r: score(s), t: s.t };
}

for (const L of Object.values(LEVELS).filter((x) => !process.argv[4] || x.key === process.argv[4])) {
  console.log(`\n【${zh.levels[L.key].name}】${zh.levels[L.key].theme}`);
  console.log(`${'打法'.padEnd(12, '　')} 總分   A率  救治 時機 現場  死亡  黃轉紅 綠轉黃 照顧中惡化 送綠  過早  共乘  閒置秒  時長`);
  for (const [name, bot] of BOTS) {
    const a = Array.from({ length: N }, (_, i) => play(L, bot, i * 7919 + 13));
    const m = (f) => a.reduce((x, y) => x + f(y), 0) / N;
    const cols = [
      [m((x) => x.r.total), 0, 4], [100 * m((x) => (x.r.grade === 'A' ? 1 : 0)), 0, 5],
      [m((x) => x.r.parts.rescue), 0, 5], [m((x) => x.r.parts.timing), 0, 4], [m((x) => x.r.parts.scene), 0, 4],
      [m((x) => x.r.died), 1, 6], [m((x) => x.r.facts.worsened), 1, 6], [m((x) => x.r.facts.raised), 1, 6], [m((x) => x.r.facts.spared), 1, 8], [m((x) => x.r.bySev.green.sent), 1, 5],
      [m((x) => x.r.facts.early), 1, 5], [m((x) => x.r.facts.shared), 1, 5], [m((x) => x.r.facts.idleSec), 0, 6], [m((x) => x.t), 0, 6],
    ];
    console.log(name.padEnd(12, '　') + cols.map(([v, d, w]) => v.toFixed(d).padStart(w)).join(' '));
  }
}
