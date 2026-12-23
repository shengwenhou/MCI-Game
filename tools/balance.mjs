// 平衡測試：用幾種「固定打法」的模擬玩家各玩多局，確認規則真的獎勵正確觀念。
// 用法：node tools/balance.mjs [局數]
import { LEVELS } from '../js/levels.js';
import { Sim } from '../js/sim.js';
import { score } from '../js/scoring.js';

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

const BOTS = [
  ['評估能量再送綠', (s) => urgent(s) || (s.assessGreen() === 'good' ? ready(s, 'green') : null)],
  ['紅黃優先，有車就送綠', (s) => urgent(s) || ready(s, 'green')],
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
    if (p) { s.dispatch(p.id); next = s.t + REACT; } else if (cover(s)) next = s.t + REACT;
  }
  return { r: score(s), t: s.t };
}

for (const L of Object.values(LEVELS)) {
  console.log(`\n【${L.name}】${L.theme}`);
  console.log(`${'打法'.padEnd(12, '　')} 總分   A率  救治 時機 現場  死亡  黃轉紅 綠轉黃 照顧中惡化 送綠  過早  閒置秒  時長`);
  for (const [name, bot] of BOTS) {
    const a = Array.from({ length: N }, (_, i) => play(L, bot, i * 7919 + 13));
    const m = (f) => a.reduce((x, y) => x + f(y), 0) / N;
    const cols = [
      [m((x) => x.r.total), 0, 4], [100 * m((x) => (x.r.grade === 'A' ? 1 : 0)), 0, 5],
      [m((x) => x.r.parts.rescue), 0, 5], [m((x) => x.r.parts.timing), 0, 4], [m((x) => x.r.parts.scene), 0, 4],
      [m((x) => x.r.died), 1, 6], [m((x) => x.r.facts.worsened), 1, 6], [m((x) => x.r.facts.raised), 1, 6], [m((x) => x.r.facts.spared), 1, 8], [m((x) => x.r.bySev.green.sent), 1, 5],
      [m((x) => x.r.facts.early), 1, 5], [m((x) => x.r.facts.idleSec), 0, 6], [m((x) => x.t), 0, 6],
    ];
    console.log(name.padEnd(12, '　') + cols.map(([v, d, w]) => v.toFixed(d).padStart(w)).join(' '));
  }
}
