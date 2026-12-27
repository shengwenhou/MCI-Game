// 2026-12-28 以前的成績紀錄只存了中文句子。這裡把句子還原成代碼與數字，外文版才能用自己的語言顯示。
// 句型以當時上線的版本為準，之後修改 zh.js 不必更動這裡
const SEV = { 紅: 'red', 黃: 'yellow', 綠: 'green' };
const TITLES = {
  輕傷送得太早: 'rushed', 黑色不需要救護車: 'waste', '車輛閒置，輕傷卻還在等': 'idle', 紅色可以更快送出: 'slowRed', 先紅後黃: 'order',
  黑色傷患尚未處理: 'uncovered', '後送時機大致正確，但還有重傷留在現場': 'remain',
};

// 認不出來就回傳 null，照原本的文字顯示
export function oldWhy({ grade, title, text }) {
  const praised = grade === 'A' && /^(紅黃都送出了。)?最值得改進的一點，([^：]+)：([^]+)$/.exec(text);
  const mostly = grade === 'B' && /^大致掌握，但(.+)$/.exec(title);
  const [head, body] = praised ? [praised[2], praised[3]] : [mostly ? mostly[1] : title, text];
  const extra = { ...(praised || mostly ? { grade } : {}), ...(praised ? { allSent: !!praised[1] } : {}) };

  if (head === '輕傷太早占走了車' || head === '黑色占走了車') {
    const m = /^(\d+:\d\d) 派「(.+?)」載走(?: (\d+) |一)名(輕傷|黑色)傷患。(\d+:\d\d) 有([紅黃綠])色傷患可以送了/.exec(body);
    if (!m) return null;
    return {
      id: 'taken', minor: m[4] === '輕傷', at: m[1], car: m[2], n: Number(m[3] || 1), t: m[5], sev: SEV[m[6]],
      died: body.includes('這名傷患後來在等待中死亡。'), all: Number(/全場共有 (\d+) 名/.exec(body)?.[1] || 0), ...extra,
    };
  }
  if (title === '後送時機大致正確，但仍有人沒等到車') return { id: 'died' };
  const n = Number(/\d+/.exec(body)?.[0]);
  if (title === '現場救護能量掌握得當' && !praised) {
    if (body.startsWith('紅黃都及時送出')) return { id: 'perfect' };
    return n && body.includes('在照顧下仍然惡化死亡') ? { id: 'spared', n } : null;
  }
  return n && Object.hasOwn(TITLES, head) ? { id: TITLES[head], n, ...extra } : null;
}
