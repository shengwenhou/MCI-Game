// 素材載入：模型為自訂的壓縮封包（.pack），由 Blender 專案匯出；貼圖為 WebP。
import T from './three.js';

const BASE = new URL('../assets/', import.meta.url);
const loader = new T.TextureLoader();
let done = 0;
let total = 0;
export const progress = { on: null };
const tick = (p) => {
  total++;
  return p.then((v) => { done++; progress.on?.(done / total); return v; });
};

// 封包格式：gzip(uint32 標頭長度 + JSON 標頭 + 各緩衝區)
async function readPack(name) {
  const res = await fetch(new URL(`${name}.pack`, BASE));
  if (!res.ok) throw new Error(`ASSET_MISSING ${name}`);
  const buf = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const n = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
  const at = 4 + n;
  const TYPES = { f4: Float32Array, i2: Int16Array, u2: Uint16Array, u4: Uint32Array, i1: Int8Array, u1: Uint8Array };
  const arr = (d) => new TYPES[d.t](buf, at + d.o, d.n);
  return { head, arr };
}

function toGeometry(m, arr) {
  const g = new T.BufferGeometry();
  // 位置以 16 位元整數儲存，載入時還原成浮點，實例化與陰影都不必再處理縮放
  const q = arr(m.pos);
  const p = new Float32Array(q.length);
  for (let i = 0; i < q.length; i += 3) for (let k = 0; k < 3; k++) p[i + k] = q[i + k] * m.s[k] + m.c[k];
  g.setAttribute('position', new T.BufferAttribute(p, 3));
  g.setAttribute('normal', new T.BufferAttribute(arr(m.nor), 4, true));
  if (m.uv) g.setAttribute('uv', new T.BufferAttribute(arr(m.uv), 2, true));
  if (m.uv1) g.setAttribute('uv1', new T.BufferAttribute(arr(m.uv1), 2, true));
  if (m.col) g.setAttribute('color', new T.BufferAttribute(arr(m.col), 4, true));
  if (m.si) { g.setAttribute('skinIndex', new T.BufferAttribute(arr(m.si), 4)); g.setAttribute('skinWeight', new T.BufferAttribute(arr(m.sw), 4, true)); }
  g.setIndex(new T.BufferAttribute(arr(m.idx), 1));
  g.computeBoundingSphere();
  return g;
}

export const loadPack = (name) => tick(readPack(name).then(({ head, arr }) => {
  const out = { extra: head.extra || {}, arr, mesh: {} };
  for (const m of head.meshes) out.mesh[m.name] = toGeometry(m, arr);
  return out;
}));

export const loadTex = (file, { srgb = false, wrap = false, aniso = 8 } = {}) => tick(loader.loadAsync(new URL(file, BASE).href).then((t) => {
  t.flipY = false;
  if (srgb) t.colorSpace = T.SRGBColorSpace;
  if (wrap) t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = aniso;
  return t;
}));

export async function loadPBR(name, opt = {}) {
  const [map, orm] = await Promise.all([loadTex(`${name}_c.webp`, { srgb: true }), loadTex(`${name}_o.webp`, { aniso: 4 })]);
  return new T.MeshStandardMaterial({ map, roughnessMap: orm, metalnessMap: orm, aoMap: orm, roughness: 1, metalness: 1, ...opt });
}
