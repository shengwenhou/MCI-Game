// 評分系統 — 評估玩家是否優先後送重症病人

// 計算評分結果
export function calculateScore(patients, settings) {
  const dispatched = patients.filter(p => p.state === 'dispatched');
  const total = patients.length;
  const dispatchedCount = dispatched.length;

  if (total === 0) {
    return { score: 0, grade: 'D', comment: '沒有病人。' };
  }

  // ===== 1. 後送率分數 (0~45) =====
  const dispatchRate = dispatchedCount / total;
  const rateScore = Math.round(dispatchRate * 45);

  // ===== 2. 優先順序分數 (0~40) =====
  // 理想順序：紅 > 黃 > 黑 > 綠（黑色雖已死亡但仍需後送）
  // 用送走順序的平均值來評估各顏色是否被優先處理
  const severityPriority = { red: 4, yellow: 3, black: 2, green: 1 };
  let priorityScore = 0;

  if (dispatchedCount > 0) {
    // 計算每種顏色的平均送走順序（正規化到 0~1）
    const avgOrder = {};
    const countBySev = {};
    for (const p of dispatched) {
      if (!avgOrder[p.severity]) {
        avgOrder[p.severity] = 0;
        countBySev[p.severity] = 0;
      }
      avgOrder[p.severity] += p.dispatchOrder;
      countBySev[p.severity]++;
    }
    for (const sev of Object.keys(avgOrder)) {
      avgOrder[sev] = avgOrder[sev] / countBySev[sev] / dispatchedCount;
    }

    // 比較各顏色的平均順序是否符合優先原則
    // 紅色平均順序越小越好（越早送走）
    let pairScore = 0;
    let pairCount = 0;
    const sevs = ['red', 'yellow', 'black', 'green'];

    for (let i = 0; i < sevs.length; i++) {
      for (let j = i + 1; j < sevs.length; j++) {
        const higher = sevs[i]; // 應該更早送
        const lower = sevs[j];  // 應該更晚送
        if (avgOrder[higher] !== undefined && avgOrder[lower] !== undefined) {
          // 如果高優先的平均順序確實比低優先的小，得分
          if (avgOrder[higher] < avgOrder[lower]) {
            pairScore += 1;
          } else if (avgOrder[higher] === avgOrder[lower]) {
            pairScore += 0.5;
          }
          pairCount++;
        }
      }
    }

    if (pairCount > 0) {
      priorityScore = Math.round((pairScore / pairCount) * 40);
    } else {
      priorityScore = 20; // 只有一種顏色被送走，給中等分
    }

    // 額外加分：紅色送走率高
    const redTotal = patients.filter(p => p.severity === 'red').length;
    const redDispatched = dispatched.filter(p => p.severity === 'red').length;
    if (redTotal > 0) {
      const redRate = redDispatched / redTotal;
      priorityScore = Math.min(40, priorityScore + Math.round(redRate * 5));
    }
  }

  // ===== 3. 效率分數 (0~15) =====
  // 有送走就有分，送越多越高
  const efficiencyScore = Math.round(dispatchRate * 15);

  // ===== 總分 =====
  const score = Math.min(100, rateScore + priorityScore + efficiencyScore);

  // ===== 等級 =====
  let grade;
  if (score >= 80) grade = 'A';
  else if (score >= 60) grade = 'B';
  else if (score >= 40) grade = 'C';
  else grade = 'D';

  // ===== 評語 =====
  const comment = generateComment(patients, dispatched, score, grade);

  return { score, grade, comment };
}

function generateComment(patients, dispatched, score, grade) {
  const lines = [];
  const total = patients.length;
  const dCount = dispatched.length;

  // 各顏色統計
  const stats = {};
  for (const sev of ['red', 'yellow', 'green', 'black']) {
    stats[sev] = {
      total: patients.filter(p => p.severity === sev).length,
      dispatched: dispatched.filter(p => p.severity === sev).length
    };
  }

  // 整體評價
  if (grade === 'A') {
    lines.push('表現優異！後送效率高，且能適當優先處理重症病人。');
  } else if (grade === 'B') {
    lines.push('表現良好。後送作業大致順暢，但仍有改善空間。');
  } else if (grade === 'C') {
    lines.push('表現尚可。建議加強對重症病人的優先後送。');
  } else {
    lines.push('表現需要加強。後送效率偏低，或未能優先處理重症病人。');
  }

  // 紅色分析
  if (stats.red.total > 0) {
    const rate = stats.red.dispatched / stats.red.total;
    if (rate >= 0.8) {
      lines.push(`紅色病人後送率 ${Math.round(rate * 100)}%，處理得當。`);
    } else if (rate >= 0.5) {
      lines.push(`紅色病人後送率 ${Math.round(rate * 100)}%，仍有部分危急病人未能及時後送。`);
    } else {
      lines.push(`紅色病人後送率僅 ${Math.round(rate * 100)}%，應最優先後送紅色病人。`);
    }
  }

  // 黃色分析
  if (stats.yellow.total > 0) {
    const rate = stats.yellow.dispatched / stats.yellow.total;
    if (rate < 0.5 && stats.green.dispatched > stats.yellow.dispatched) {
      lines.push('黃色病人後送率偏低，卻送出較多綠色病人，建議調整優先順序。');
    }
  }

  // 綠色過度優先
  if (stats.green.dispatched > 0 && dCount > 0) {
    const greenRatio = stats.green.dispatched / dCount;
    const greenFirst = dispatched.filter(p => p.severity === 'green' && p.dispatchOrder < dCount * 0.3).length;
    if (greenRatio > 0.5 && stats.red.dispatched < stats.red.total * 0.5) {
      lines.push('綠色病人佔送出比例過高，重症病人卻未被充分後送。');
    }
  }

  return lines.join('\n');
}
