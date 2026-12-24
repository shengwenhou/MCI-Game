// three.js（MIT 授權）由公開 CDN 載入，版本固定；第一個來源失敗時改用備援。
// 內容核對碼寫在 index.html；更換版本時要一起更新，否則會拒絕載入（做法見 README「資安設定」）。
const V = '0.170.0';
const SOURCES = [
  `https://cdn.jsdelivr.net/npm/three@${V}/build/three.module.min.js`,
  `https://unpkg.com/three@${V}/build/three.module.min.js`,
];

let lib = null;
for (const url of SOURCES) {
  try { lib = await import(url); break; } catch (e) { console.warn('3D 函式庫來源無法連線：', url); }
}
if (!lib) throw new Error('THREE_UNAVAILABLE');
export default lib;
