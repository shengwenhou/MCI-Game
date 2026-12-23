// 人群繪製：同一款人物只用一次繪製指令，骨架動作存在貼圖裡，由頂點著色器取樣。
import T from './three.js';

let boneTex = null;
export const anim = { clips: {}, bones: [], rest: [], fps: 20, mats: null, frames: 0 };

export function initAnim(pack) {
  Object.assign(anim, pack.extra);
  anim.mats = pack.arr(pack.extra.blobs.mats);
  const w = anim.bones.length * 3;
  const half = new Uint16Array(w * anim.frames * 4);
  for (let i = 0; i < half.length; i++) half[i] = T.DataUtils.toHalfFloat(anim.mats[i]);
  boneTex = new T.DataTexture(half, w, anim.frames, T.RGBAFormat, T.HalfFloatType);
  // 縱向線性取樣等同於兩格之間的內插
  boneTex.minFilter = boneTex.magFilter = T.LinearFilter;
  boneTex.needsUpdate = true;
}

const HEAD = `
  attribute vec4 skinIndex; attribute vec4 skinWeight;
  attribute vec3 aAnim; attribute vec3 aTint;
  uniform highp sampler2D uBones; uniform vec2 uBoneSize;
  varying vec3 vTint;
  mat4 boneAt(float b, float f){
    float y=(f+.5)/uBoneSize.y; float x=b*3.;
    vec4 r0=textureLod(uBones,vec2((x+.5)/uBoneSize.x,y),0.), r1=textureLod(uBones,vec2((x+1.5)/uBoneSize.x,y),0.), r2=textureLod(uBones,vec2((x+2.5)/uBoneSize.x,y),0.);
    return mat4(r0.x,r1.x,r2.x,0., r0.y,r1.y,r2.y,0., r0.z,r1.z,r2.z,0., r0.w,r1.w,r2.w,1.);
  }
  mat4 skinAt(float f){
    mat4 m=boneAt(skinIndex.x,f)*skinWeight.x;
    if(skinWeight.y>0.) m+=boneAt(skinIndex.y,f)*skinWeight.y;
    if(skinWeight.z>0.) m+=boneAt(skinIndex.z,f)*skinWeight.z;
    if(skinWeight.w>0.) m+=boneAt(skinIndex.w,f)*skinWeight.w;
    return m;
  }
  #include <common>`;
const SKIN = 'mat4 sk=skinAt(aAnim.x); if(aAnim.z>.001) sk=sk*(1.-aAnim.z)+skinAt(aAnim.y)*aAnim.z;';

function patch(mat, lit) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.uBones = { value: boneTex };
    s.uniforms.uBoneSize = { value: new T.Vector2(boneTex.image.width, boneTex.image.height) };
    s.vertexShader = s.vertexShader.replace('#include <common>', HEAD);
    if (lit) {
      s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', `${SKIN} vec3 objectNormal=normalize(mat3(sk)*normal); vTint=aTint;`)
        .replace('#include <begin_vertex>', 'vec3 transformed=(sk*vec4(position,1.)).xyz;');
      if (lit === 'tint') {
        s.fragmentShader = s.fragmentShader.replace('#include <common>', 'varying vec3 vTint;\n#include <common>')
          .replace('#include <map_fragment>', `#include <map_fragment>
            float topMask=texture2D(roughnessMap,vRoughnessMapUv).b;
            diffuseColor.rgb*=mix(vec3(1.),vTint,smoothstep(.3,.7,topMask));`);
      } else {
        s.fragmentShader = s.fragmentShader.replace('#include <common>', 'varying vec3 vTint;\n#include <common>')
          .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb*=vTint;');
        mat.userData.rough?.(s);
      }
    } else {
      s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `${SKIN} vec3 transformed=(sk*vec4(position,1.)).xyz;`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal=vec3(normal);');
    }
  };
  mat.customProgramCacheKey = () => `crowd-${lit || 'depth'}`;
  return mat;
}

const depthMat = () => patch(new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking }), null);
const M = new T.Matrix4();

// 一種外觀的所有實例。每格由外部依序 push，最後 flush。
export class Troop {
  constructor(geo, mat, cap, kind = 'tint') {
    const g = geo.clone();
    this.aAnim = new T.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(T.DynamicDrawUsage);
    this.aTint = new T.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3).setUsage(T.DynamicDrawUsage);
    g.setAttribute('aAnim', this.aAnim);
    g.setAttribute('aTint', this.aTint);
    this.mesh = new T.InstancedMesh(g, patch(mat, kind), cap);
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.mesh.customDepthMaterial = depthMat();
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.cap = cap;
    this.n = 0;
  }

  begin() { this.n = 0; }

  push(matrix, pose, tint) {
    if (this.n >= this.cap) return;
    const i = this.n++;
    this.mesh.setMatrixAt(i, matrix);
    this.aAnim.setXYZ(i, pose.a, pose.b, pose.k);
    if (tint) this.aTint.setXYZ(i, tint.r, tint.g, tint.b); else this.aTint.setXYZ(i, 1, 1, 1);
  }

  flush() {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.aAnim.needsUpdate = true;
    this.aTint.needsUpdate = true;
  }
}

// 單一角色的動作狀態：切換動作時以短暫混合銜接
export class Motion {
  constructor(clip = 'idle', phase = Math.random()) {
    this.clip = clip;
    this.t = phase;
    this.prev = null;
    this.pt = 0;
    this.mix = 0;
    this.a = this.b = this.k = 0;
    this.fade = 0.28;
  }

  play(clip, { fade = 0.28, at } = {}) {
    if (clip === this.clip) return;
    this.prev = this.clip;
    this.pt = this.t;
    this.clip = clip;
    // 步行類動作彼此銜接時保留相位，腳步不會跳動
    if (at !== undefined) this.t = at; else if (!(anim.clips[clip].stride && anim.clips[this.prev].stride)) this.t = Math.random();
    this.mix = fade > 0 ? 1 : 0;
    this.fade = fade;
  }

  // v：移動速度（公尺／秒），步幅決定播放速度，避免滑步
  update(dt, v = 0, scale = 1) {
    const c = anim.clips[this.clip];
    const rate = c.stride ? v / (c.stride * scale) : anim.fps / c.n;
    if (this.hold !== undefined && this.clip === 'lift') this.t = this.hold; else this.t = c.once ? Math.min(0.999, this.t + dt * rate) : (this.t + dt * rate + 1) % 1;
    this.a = c.at + this.t * c.n;
    if (this.mix > 0) {
      const p = anim.clips[this.prev];
      this.pt = (this.pt + dt * (p.stride ? 0.4 : anim.fps / p.n)) % 1;
      this.mix = Math.max(0, this.mix - dt / this.fade);
      this.b = p.at + this.pt * p.n;
      this.k = this.mix * this.mix * (3 - 2 * this.mix);
    } else this.k = 0;
  }
}

// 取得某骨頭在目前動作下的矩陣，供外掛物件或查詢手的位置
export function boneMatrix(bone, pose, out = M) {
  const w = anim.bones.length * 12;
  const read = (f, k, acc) => {
    const i = Math.floor(f);
    const u = f - i;
    for (const [fr, wt] of [[i, (1 - u) * k], [Math.min(i + 1, anim.frames - 1), u * k]]) {
      const o = fr * w + bone * 12;
      for (let j = 0; j < 12; j++) acc[j] += anim.mats[o + j] * wt;
    }
  };
  const a = new Float32Array(12);
  read(pose.a, 1 - pose.k, a);
  if (pose.k > 0) read(pose.b, pose.k, a);
  return out.set(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], a[8], a[9], a[10], a[11], 0, 0, 0, 1);
}

// 某個動作下的身體表面高度圖（由上往下看，取最高點）；供覆蓋用布單貼合人形
export function heightField(geos, clip, W, D, nx, nz) {
  const out = new Float32Array((nx + 1) * (nz + 1));
  const f = anim.clips[clip].at;
  const bones = anim.bones.map((_, b) => boneMatrix(b, { a: f, b: 0, k: 0 }, new T.Matrix4()).elements);
  for (const g of geos) {
    const { position: P, skinIndex: I, skinWeight: S } = g.attributes;
    const q = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i); const y = P.getY(i); const z = P.getZ(i);
      for (let c = 0; c < 4; c++) {
        const w = S.getComponent(i, c);
        if (!w) continue;
        const m = bones[I.getComponent(i, c)];
        for (let k = 0; k < 3; k++) q[i * 3 + k] += w * (m[k] * x + m[4 + k] * y + m[8 + k] * z + m[12 + k]);
      }
    }
    const ix = g.index;
    for (let t = 0; t < ix.count; t += 3) {
      const [a, b, c] = [ix.getX(t) * 3, ix.getX(t + 1) * 3, ix.getX(t + 2) * 3];
      for (let u = 0; u <= 5; u++) for (let v = 0; v <= 5 - u; v++) {
        const r = u / 5; const s = v / 5; const o = 1 - r - s;
        const i = Math.round(((q[a] * o + q[b] * r + q[c] * s) / W + 0.5) * nx);
        const j = Math.round(((q[a + 2] * o + q[b + 2] * r + q[c + 2] * s) / D + 0.5) * nz);
        if (i < 0 || j < 0 || i > nx || j > nz) continue;
        const h = q[a + 1] * o + q[b + 1] * r + q[c + 1] * s;
        if (h > out[j * (nx + 1) + i]) out[j * (nx + 1) + i] = h;
      }
    }
  }
  return out;
}
