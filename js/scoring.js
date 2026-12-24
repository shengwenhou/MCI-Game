// 評分：看「救到誰、何時送、現場有沒有顧好」，不再以送出比例為主。
// 重傷救治 50 分／後送時機 30 分／現場管理 20 分

export function score(sim) {
  const P = sim.patients;
  const D = sim.dispatches;
  const L = sim.level;
  const isSent = (p) => p.state === 'gone' || p.state === 'loading';

  // ----- 1. 重傷救治（50）-----
  let got = 0;
  let max = 0;
  for (const p of P) {
    if (p.orig !== 'red' && p.orig !== 'yellow') continue;
    const w = p.orig === 'red' ? 3 : 2;
    if (p.sev === 'black' && p.luck.includes('red')) continue;    // 照顧下仍死亡，玩家沒有機會送走：不列入
    max += w;
    if (p.sev === 'black') continue;                              // 死亡
    if (isSent(p)) got += p.orig === 'yellow' && p.sev === 'red' && !p.luck.includes('yellow') ? w * 0.5 : w;
    else got += w * (p.sev === 'yellow' ? 0.5 : 0.25);            // 結束時仍滯留現場
  }
  const rescue = max ? 50 * (got / max) : 50;

  // ----- 2. 後送時機（30）-----
  // 過早送出按人數計：一次送走 3 名就算 3 次。黃色順便帶走的綠色沒有多占一台車，不算過早
  const green = (v) => D.filter((d) => d.sev === 'green' && d.verdict === v);
  const heads = (list) => list.reduce((n, d) => n + d.n, 0);
  const early = heads(green('early'));
  const tight = green('tight').length;
  const order = D.filter((d) => d.verdict === 'order').length;
  const waste = D.filter((d) => d.sev === 'black').length;
  // 只追究「當下就看得出不該送」的派車；判斷正確但事後運氣不好，不扣分
  const blocked = D.filter((d) => d.blocked.length && d.verdict !== 'good').length;
  const redDelay = P.filter((p) => p.orig === 'red' || p.sev === 'red')
    .reduce((s, p) => s + Math.max(0, p.carWait - 8), 0);
  const cost = {
    early: early * 3.5 + tight * 1 + blocked * 1.5,
    order: order * 2,
    waste: waste * 5,
    idle: Math.min(16, sim.idleSec * 0.14),
    redDelay: Math.min(14, redDelay * 0.2),
  };
  const timing = Math.max(0, 30 - Object.values(cost).reduce((a, b) => a + b, 0));

  // ----- 3. 現場管理（20）：輕傷 14、黑色 6 -----
  const greens = P.filter((p) => p.orig === 'green');
  let g = 0;
  for (const p of greens) {
    if (isSent(p)) g += 1;
    else if (p.state !== 'left' && p.sev !== 'black') g += L.greenHold;
  }
  const blacks = P.filter((p) => p.sev === 'black');
  const covered = blacks.filter((p) => p.covered).length;
  const scene = (greens.length ? 14 * (g / greens.length) : 14)
    + (blacks.length ? 6 * (covered / blacks.length) : 6);

  const total = Math.round(Math.min(100, rescue + timing + scene));
  const count = (f) => P.filter(f).length;
  const died = count((p) => p.sev === 'black' && p.orig !== 'black');
  let grade = 'D';                                               // 分界若更動，tools/collector.gs 也要一起改並重新發布
  if (total >= 85) grade = 'A';
  else if (total >= 70) grade = 'B';
  else if (total >= 55) grade = 'C';

  const bySev = {};
  for (const s of ['red', 'yellow', 'green', 'black']) {
    bySev[s] = {
      total: count((p) => p.orig === s),
      sent: count((p) => p.orig === s && isSent(p) && (s === 'black' || p.sev !== 'black')),
      died: s === 'black' ? 0 : count((p) => p.orig === s && p.sev === 'black'),
      left: count((p) => p.orig === s && p.state === 'left'),
    };
    bySev[s].stay = bySev[s].total - bySev[s].sent - bySev[s].died - bySev[s].left;
  }

  return {
    total, grade, died, bySev, cost,
    parts: { rescue: Math.round(rescue), timing: Math.round(timing), scene: Math.round(scene) },
    facts: {
      early, tight, order, waste, blocked,
      rushed: early + heads(green('tight')),                      // 沒有餘裕時送出的輕傷人數
      shared: D.filter((d) => d.n > 1).length,                    // 共乘的車次
      worsened: count((p) => p.worsenedAt),
      raised: count((p) => p.raisedAt),
      spared: count((p) => p.luck.length),                        // 照顧下仍惡化，不扣分的人數
      sparedDead: count((p) => p.sev === 'black' && p.luck.includes('red')),
      idleSec: Math.round(sim.idleSec),
      redDelay: Math.round(redDelay),
      uncovered: blacks.length - covered,
    },
  };
}
