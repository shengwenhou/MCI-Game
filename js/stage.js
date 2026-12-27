// 場景佈置：街口、街屋、行道樹、地墊與現場設施。只處理「不隨規則變動」的東西。
import T from './three.js';
import { t } from './i18n.js';
import { canvasTex, solidMat, solidPatch, Decals, softTex, boxTex } from './look.js';

// 地墊、旗子、帳篷與白板上的字隨語言改變；街景與車輛是貼圖，維持中文
const TEXT = t.scene;
export const FONT = t.font;
// 設定字型；放不下時縮小到剛好
function fit(c, text, weight, size, max) {
  c.font = `${weight} ${size}px ${FONT}`;
  const w = c.measureText(text).width;
  if (w > max) c.font = `${weight} ${(size * max) / w}px ${FONT}`;
}
const MAT_FILL = { red: '#c4161c', yellow: '#f2b80f', green: '#0f8f45', black: '#1e2125' };

// 橫式與直式畫面使用不同的現場配置，讓手機也看得清楚
export const LAYOUTS = {
  wide: {
    mats: {
      black: { x: -5.15, z: -5.15, w: 9, d: 5.3, cols: 5, rows: 2 },
      green: { x: 5.15, z: -5.15, w: 9, d: 5.3, cols: 6, rows: 3 },
      red: { x: -5.15, z: 1.25, w: 9, d: 5.3, cols: 5, rows: 2 },
      yellow: { x: 5.15, z: 1.25, w: 9, d: 5.3, cols: 6, rows: 2 },
    },
    bayZ: 8.25, bayGap: 2.3, perRow: 10, bays: 10, roadZ: 13.0, outZ: 15.9, triage: [-1.2, -10.1], teams: [[12.3, -1.95], [-10.55, 0.5, -10.5, 4.45]], front: 4.7, mid: -1.95, back: -8.5,
    bus: { x: -13.75, z: -6.6, ry: -0.13, roll: 0.035, door: [-10.9, -9.6] }, officer: [-11.7, 4.6, 0.9], pitch: 0.86, half: 10.1, far: -9.5, near: 9.9, nose: 1.4,
    side: 10.65, lean: -5.4, menu: { t: [-3.0, 2.3, -3.0], yaw: 0.36, pitch: 0.185, dist: 29, shift: 0.42 },
  },
  tall: {
    mats: {
      black: { x: -3.35, z: -6.2, w: 5.9, d: 7.5, cols: 3, rows: 3 },
      green: { x: 3.35, z: -6.2, w: 5.9, d: 7.5, cols: 4, rows: 4 },
      red: { x: -3.35, z: 2.0, w: 5.9, d: 7.5, cols: 3, rows: 3 },
      yellow: { x: 3.35, z: 2.0, w: 5.9, d: 7.5, cols: 4, rows: 3 },
    },
    bayZ: 9.6, bayGap: 2.15, perRow: 6, bays: 12, roadZ: 14.2, outZ: 14.2, triage: [-0.6, -11.9], teams: [[8.2, -2.1], [-7.3, -2.1]], front: 6.4, mid: -2.1, back: -10.6,
    bus: { x: -3.2, z: -17.6, ry: 1.36, roll: 0.0, door: [-1.2, -14.6] }, officer: [-7.8, 7.6, 0.9], pitch: 0.97, half: 6.55, far: -12.6, near: 12.4, nose: 2.4,
    side: 7.1, lean: 0, menu: { t: [0, 1.6, -5], yaw: 0.34, pitch: 0.30, dist: 36, shift: 0 },
  },
};

const CURB = 13.5;      // 南北向街道的半寬
const CZ = 7.0;         // 東西向道路北側路緣
const SZ = 21.4;        // 南側路緣
const FACE = 17.1;      // 街屋立面

// ------------------------------------------------------------ 地面著色
function groundPatch(kind, U) {
  return (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vW=(modelMatrix*vec4(transformed,1.)).xyz;');
    const paint = kind === 'paint';
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vW; uniform sampler2D uMacro,uDetail,uPave,uNoise,uRefl; uniform float uWet,uTime,uReflOn; uniform vec2 uRes;`)
      .replace('#include <map_fragment>', `
        vec2 wp=vW.xz; vec2 muv=vec2((wp.x+40.)/80.,(wp.y+36.)/60.);
        vec2 ed=smoothstep(vec2(0.),vec2(.06),muv)*smoothstep(vec2(0.),vec2(.06),1.-muv);
        vec3 g=mix(vec3(.5+(texture2D(uNoise,wp/37.).r-.5)*.3,.0,.35),texture2D(uMacro,muv).rgb,ed.x*ed.y);
        vec3 d1=texture2D(uDetail,wp/2.4).rgb; vec3 d2=texture2D(uDetail,mat2(.8,-.6,.6,.8)*wp/6.7).rgb;
        float puddle=g.g*uWet; vec2 nn; float rough0; vec3 alb;
        ${kind === 'pave' ? `
          vec3 pv=texture2D(uPave,wp/1.6).rgb; float sp=texture2D(uNoise,wp/19.).r; float sg=texture2D(uNoise,wp/3.1).g;
          alb=mix(vec3(.40,.375,.34),vec3(.36,.30,.27),smoothstep(.45,.62,sp))*(.35+1.15*pv.b)*(.62+.62*sg);
          nn=(pv.rg*2.-1.)*.9; rough0=.88;` : `
          alb=vec3(.150,.150,.153)*(.18+1.62*g.r)*(.45+.55*d1.b+.62*d2.b); nn=(d1.rg*2.-1.)*.85+(d2.rg*2.-1.)*.3; rough0=.95-.10*g.r;`}
        ${paint ? `
          float worn=smoothstep(.40,.74,g.b*vPaint.a+d1.b*.42+(d2.b-.5)*.25); float cover=1.-worn;
          if(cover<.03) discard;
          diffuseColor.a=cover*.94; alb=vPaint.rgb*(.62+.55*d2.b)*(.72+.56*g.r); rough0=.62; nn*=.55;` : ''}
        alb*=mix(1.,.50,uWet*(${paint ? '.45' : '1.'})); rough0=mix(rough0,.46,uWet); rough0=mix(rough0,.13,puddle); float spl=0.; nn*=mix(1.,.30,uWet)*(1.-puddle*.90);
        if(uWet>.5){ // 雨滴漣漪
          vec2 rp=wp*2.6; vec2 ip=floor(rp); float rnd=fract(sin(dot(ip,vec2(12.98,78.23)))*43758.5); float ph=fract(uTime*.9+rnd*7.); vec2 c=fract(rp)-.5-(vec2(fract(rnd*17.),fract(rnd*31.))-.5)*.5;
          float r=length(c); float w=sin((r-ph*.45)*46.)*exp(-abs(r-ph*.45)*16.)*(1.-ph)*step(.35,rnd); nn+=normalize(c+1e-4)*w*(.10+.30*puddle);
          vec2 sp=wp*3.7+5.3; vec2 is=floor(sp); float rs=fract(sin(dot(is,vec2(39.3,11.7)))*24634.6); float ps=fract(uTime*1.35+rs*9.); vec2 cs=fract(sp)-.5-(vec2(fract(rs*23.),fract(rs*41.))-.5)*.6;
          float rr=length(cs); spl=(smoothstep(.05,.0,abs(rr-ps*.30))*.55+smoothstep(.07,.0,rr)*step(ps,.22)*1.6)*(1.-ps)*(1.-ps)*step(.45,rs);
        }
        diffuseColor.rgb=alb;`)
      .replace('#include <color_fragment>', '')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=rough0;')
      .replace('#include <normal_fragment_maps>', 'normal=normalize((viewMatrix*vec4(normalize(vec3(nn.x,1.,-nn.y)),0.)).xyz); vec3 ndx=dFdx(normal),ndy=dFdy(normal); roughnessFactor=sqrt(min(1.,roughnessFactor*roughnessFactor+min(.35,.9*(dot(ndx,ndx)+dot(ndy,ndy)))));')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directSpecular=min(reflectedLight.directSpecular*mix(1.,.22,uWet),vec3(.9));')
      .replace('#include <emissivemap_fragment>', `
        if(uReflOn>.5){ vec2 suv=gl_FragCoord.xy/uRes; vec2 off=nn*vec2(.05,.09); float blur=mix(3.4,.6,puddle);
          vec3 rf=texture2D(uRefl,suv+off,blur).rgb*.5+texture2D(uRefl,suv+off*.5+vec2(0.,.012),blur+1.2).rgb*.5;
          float fr=pow(1.-clamp(dot(normalize(vViewPosition),normal),0.,1.),4.);
          totalEmissiveRadiance+=rf*mix(.10+.5*fr,.30+.70*fr,puddle)*uWet; }
        totalEmissiveRadiance+=vec3(.052,.062,.078)*spl*uWet;`);
    if (paint) {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aPaint; varying vec4 vPaint;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaint=aPaint;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vPaint;');
    }
  };
}

// 貼地標線：累積四邊形後一次輸出
class Paint {
  constructor() { this.p = []; this.c = []; }

  quad(a, b, c, d, col, wear = 1, y = 0.006) {
    for (const v of [a, b, c, a, c, d]) { this.p.push(v[0], y, v[1]); this.c.push(...col, wear); }
  }

  rect(x, z, w, d, col, wear, ry = 0, y) {
    const s = Math.sin(ry); const c = Math.cos(ry);
    const f = (u, v) => [x + u * c + v * s, z - u * s + v * c];
    this.quad(f(-w / 2, d / 2), f(w / 2, d / 2), f(w / 2, -d / 2), f(-w / 2, -d / 2), col, wear, y);
  }

  line(x0, z0, x1, z1, w, col, wear, dash = 0, gap = 0) {
    const L = Math.hypot(x1 - x0, z1 - z0);
    const ry = Math.atan2(x1 - x0, z1 - z0);
    const step = dash ? dash + gap : L;
    for (let s = 0; s < L; s += step) {
      const l = Math.min(dash || L, L - s);
      const k = (s + l / 2) / L;
      this.rect(x0 + (x1 - x0) * k, z0 + (z1 - z0) * k, w, l, col, wear, ry);
    }
  }

  ribbon(pts, o0, o1, col, wear, y) {
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]];
      const f = (p, o) => [p.x - p.nx * o, p.z - p.nz * o];
      const q = [f(a, o0), f(b, o0), f(b, o1), f(a, o1)];
      const area = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]);
      this.quad(...(area < 0 ? q : q.reverse()), col, wear, y);
    }
  }

  build() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(this.p.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('aPaint', new T.Float32BufferAttribute(this.c, 4));
    return g;
  }
}

// 路緣路徑：side=-1 為西側街廓、+1 為東側；n 指向車道
function curbPath(side) {
  const R = 3.6;
  const pts = [{ x: -CURB, z: -86, nx: 1, nz: 0 }];
  for (let i = 0; i <= 14; i++) {
    const a = (i / 14) * Math.PI / 2;
    pts.push({ x: -CURB - R + Math.cos(a) * R, z: CZ - R + Math.sin(a) * R, nx: Math.cos(a), nz: Math.sin(a) });
  }
  pts.push({ x: -80, z: CZ, nx: 0, nz: 1 });
  return side < 0 ? pts : pts.map((p) => ({ ...p, x: -p.x, nx: -p.nx }));
}

// 沿路徑掃出路緣石；prof 為 [向街廓內的位移, 高度]
function sweep(pts, prof, col) {
  const p = []; const c = [];
  for (let i = 1; i < pts.length; i++) {
    for (let k = 1; k < prof.length; k++) {
      const v = (q, [o, y]) => [q.x - q.nx * o, y, q.z - q.nz * o];
      const a = v(pts[i - 1], prof[k - 1]); const b = v(pts[i], prof[k - 1]); const d = v(pts[i], prof[k]); const e = v(pts[i - 1], prof[k]);
      p.push(...a, ...b, ...d, ...a, ...d, ...e);
      for (let j = 0; j < 6; j++) c.push(...col, 0.9);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(c, 4));
  g.computeVertexNormals();
  return g;
}

function merge(list) {
  const out = { position: [], normal: [], uv: [], color: [] };
  const idx = [];
  let base = 0;
  const hasUv = list.every(([g]) => g.attributes.uv);
  const hasCol = list.every(([g]) => g.attributes.color);
  const v = new T.Vector3();
  for (const [g, m] of list) {
    const nm = new T.Matrix3().getNormalMatrix(m);
    const n = g.attributes.position.count;
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(g.attributes.position, i).applyMatrix4(m); out.position.push(v.x, v.y, v.z);
      v.fromBufferAttribute(g.attributes.normal, i).applyMatrix3(nm).normalize(); out.normal.push(v.x, v.y, v.z);
      if (hasUv) out.uv.push(g.attributes.uv.getX(i), g.attributes.uv.getY(i));
      if (hasCol) { const c = g.attributes.color; out.color.push(c.getX(i), c.getY(i), c.getZ(i), c.getW(i)); }
    }
    const ix = g.index ? g.index.array : [...Array(n).keys()];
    for (const i of ix) idx.push(i + base);
    base += n;
  }
  const r = new T.BufferGeometry();
  r.setAttribute('position', new T.Float32BufferAttribute(out.position, 3));
  r.setAttribute('normal', new T.Float32BufferAttribute(out.normal, 3));
  if (hasUv) r.setAttribute('uv', new T.Float32BufferAttribute(out.uv, 2));
  if (hasCol) r.setAttribute('color', new T.Float32BufferAttribute(out.color, 4));
  r.setIndex(idx);
  return r;
}

const M4 = (x, y, z, ry = 0, s = 1, rx = 0, rz = 0) => new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz, 'YXZ')), new T.Vector3(s, s, s));
export { M4 };

export class Stage {
  constructor(A, high) {
    this.A = A;
    this.high = high;
    this.root = new T.Group();
    this.layoutG = new T.Group();
    this.root.add(this.layoutG);
    this.time = { value: 0 };
    this.U = {
      uMacro: { value: A.tex.ground }, uDetail: { value: A.tex.asphalt }, uPave: { value: A.tex.pave }, uNoise: { value: A.tex.noise }, uRefl: { value: null },
      uWet: { value: 0 }, uTime: this.time, uReflOn: { value: 0 }, uRes: { value: new T.Vector2(1, 1) },
    };
    this.solid = solidMat();
    this.noReflect = [];
    this.glow = [];
    this._materials();
    this._ground();
    this._buildings();
    this._street();
  }

  _gm(kind, opt = {}) {
    const m = new T.MeshStandardMaterial({ roughness: 1, metalness: 0, ...opt });
    m.onBeforeCompile = groundPatch(kind, this.U);
    m.customProgramCacheKey = () => `ground-${kind}`;
    return m;
  }

  _materials() {
    const { A } = this;
    // 街屋：B 通道為發光遮罩（<0.45 窗光，>0.55 招牌與店面自體色）
    const m = this.streetMat = new T.MeshStandardMaterial({ map: A.tex.street_c, roughnessMap: A.tex.street_o, aoMap: A.tex.street_o, roughness: 1, metalness: 0 });
    this.uWin = { value: 0 };
    this.uSign = { value: 0 };
    m.onBeforeCompile = (s) => {
      s.uniforms.uWin = this.uWin;
      s.uniforms.uSign = this.uSign;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vL; varying float vH;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL=position; vH=fract(sin(dot(instanceMatrix[3].xz,vec2(12.98,78.2)))*437.585);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uWin,uSign; varying vec3 vL; varying float vH;')
        .replace('#include <emissivemap_fragment>', `float gl=texture2D(roughnessMap,vRoughnessMapUv).b;
          vec2 wc0=floor(vec2(vL.x/1.9+vH*5.,(vL.y-4.4)/3.15)); float wh=fract(sin(dot(wc0,vec2(41.3,289.1))+vH*91.)*4375.85);
          float win=smoothstep(.10,.16,gl)*(1.-smoothstep(.42,.50,gl)); vec3 wc=mix(vec3(1.,.62,.30),vec3(.80,.92,1.),step(.31,gl));
          wc=mix(wc,vec3(1.,.74,.48),step(.7,wh));
          totalEmissiveRadiance+=wc*win*gl*2.0*uWin*(wh<.38?.03:.35+wh)+diffuseColor.rgb*smoothstep(.5,.75,gl)*uSign*(vL.y<3.3?.35+.65*fract(vH*7.3):.8);`);
    };
    m.customProgramCacheKey = () => 'street2';
    // 樹葉
    this.leafMat = new T.MeshStandardMaterial({ map: A.tex.leaf, vertexColors: true, side: T.DoubleSide, alphaTest: 0.42, roughness: 0.72, metalness: 0, envMapIntensity: 0.7 });
    this.uSun = { value: new T.Vector3() };
    this.uSunCol = { value: new T.Color() };
    const wind = (s, lit) => {
      s.uniforms.uTime = this.time;
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nuniform float uTime; ${lit ? '' : 'attribute vec4 color;'} varying float vOut;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 ip=(instanceMatrix*vec4(0.,0.,0.,1.)).xyz; float ph=ip.x*.7+ip.z*.4; vOut=color.a; ${lit ? 'float hv=fract(sin(dot(ip.xz,vec2(7.13,3.71)))*91.7); vColor.rgb*=mix(vec3(.86,.94,.92),vec3(1.12,1.04,.80),hv)*(.90+.18*fract(hv*13.));' : ''}
          float sw=sin(uTime*.9+ph)*.5+sin(uTime*2.1+ph*1.7)*.25; transformed.x+=sw*.045*transformed.y*.28; transformed.z+=cos(uTime*.7+ph)*.03*transformed.y*.28;
          transformed+=vec3(sin(uTime*3.1+position.y*4.+position.x*3.+ph),sin(uTime*2.6+position.x*4.+ph),cos(uTime*2.9+position.z*4.+ph))*.022*color.a;`);
    };
    this.leafMat.onBeforeCompile = (s) => {
      wind(s, true);
      s.uniforms.uSun = this.uSun;
      s.uniforms.uSunCol = this.uSunCol;
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uSun,uSunCol; varying float vOut;')
        .replace('#include <map_fragment>', `vec4 tx=texture2D(map,vMapUv); vec2 dx=dFdx(vMapUv*512.),dy=dFdy(vMapUv*512.); float lod=.5*log2(max(dot(dx,dx),dot(dy,dy)));
          tx.a*=1.+max(0.,lod)*.30; diffuseColor*=tx;`)
        .replace('#include <color_fragment>', 'diffuseColor.rgb*=vColor.rgb;')
        .replace('#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal; float faceDirection=1.;')
        .replace('#include <emissivemap_fragment>', `vec3 sv=normalize((viewMatrix*vec4(uSun,0.)).xyz);
          totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.1,1.25,.55)*uSunCol*(.10+.22*pow(max(0.,dot(normalize(vViewPosition),-sv)),2.))*vOut;`);
    };
    this.leafMat.customProgramCacheKey = () => 'leaf';
    this.leafDepth = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, map: A.tex.leaf, alphaTest: 0.42 });
    this.leafDepth.onBeforeCompile = (s) => wind(s, false);
    this.leafDepth.customProgramCacheKey = () => 'leafdepth';
    this.lampMat = new T.MeshBasicMaterial({ color: '#fff' });
    this.sigMat = new T.MeshBasicMaterial({ vertexColors: true });
  }

  inst(geo, mat, list, { cast = true, receive = true, parent = this.root } = {}) {
    const m = new T.InstancedMesh(geo, mat, list.length);
    list.forEach((x, i) => m.setMatrixAt(i, x));
    m.castShadow = cast;
    m.receiveShadow = receive;
    m.computeBoundingSphere();
    parent.add(m);
    return m;
  }

  _ground() {
    const road = new T.Mesh(new T.PlaneGeometry(420, 420).rotateX(-Math.PI / 2), this._gm('road'));
    road.receiveShadow = true;
    this.noReflect.push(road);
    // 人行道鋪面與路緣石
    const top = [];
    const curb = [];
    const paint = new Paint();
    const W = [0.86, 0.86, 0.83]; const Y = [0.80, 0.52, 0.05]; const RD = [0.50, 0.035, 0.03]; const CON = [0.33, 0.325, 0.31];
    for (const side of [-1, 1]) {
      const pts = curbPath(side);
      const sh = new T.Shape(pts.map((p) => new T.Vector2(p.x - p.nx * 0.18, -(p.z - p.nz * 0.18))).concat([new T.Vector2(side * 80, 86)]));
      top.push([new T.ShapeGeometry(sh).rotateX(-Math.PI / 2), M4(0, 0.16, 0)]);
      curb.push(sweep(pts, [[0, -0.02], [0, 0.135], [0.025, 0.16], [0.19, 0.162]], [0.66, 0.655, 0.63]));
      paint.ribbon(pts, -0.42, 0, CON, 0.25, 0.004);
      paint.ribbon(pts, -0.24, -0.13, RD, 0.95, 0.0075);
    }
    const south = [{ x: -80, z: SZ, nx: 0, nz: -1 }, { x: 80, z: SZ, nx: 0, nz: -1 }];
    top.push([new T.PlaneGeometry(160, 40).rotateX(-Math.PI / 2), M4(0, 0.16, SZ + 20.18)]);
    curb.push(sweep(south, [[0, -0.02], [0, 0.135], [0.025, 0.16], [0.19, 0.162]], [0.66, 0.655, 0.63]));
    paint.ribbon(south, -0.42, 0, CON, 0.25, 0.004);
    paint.ribbon(south, -0.24, -0.13, RD, 0.95, 0.0075);
    const pave = new T.Mesh(merge(top), this._gm('pave', { side: T.DoubleSide }));
    pave.receiveShadow = true;
    const cm = solidMat({ side: T.DoubleSide });
    const curbs = new T.Mesh(merge(curb.map((g) => [g, M4(0, 0, 0)])), cm);
    curbs.receiveShadow = true;

    // 標線（台灣：黃雙線分向、白虛線分道、枕木紋、網狀線）
    for (const s of [-0.13, 0.13]) paint.line(s, -86, s, 2.2, 0.11, Y, 1);
    for (const x of [-9, -4.5, 4.5, 9]) paint.line(x, -86, x, -2, 0.12, W, 1, 4, 6);
    for (const x of [-12.7, 12.7]) paint.line(x, -86, x, 1.5, 0.15, W, 0.9);
    paint.rect(-7.0, 2.0, 11.4, 0.42, W, 0.9);
    for (let x = -12.6; x <= 12.7; x += 0.84) paint.rect(x, 4.9, 0.42, 3.0, W, 1.05);
    for (const s of [-1, 1]) {
      for (let z = 8.0; z < 20.9; z += 0.84) paint.rect(s * 16.2, z, 3.0, 0.42, W, 1.05);
      for (const z of [14.07, 14.33]) paint.line(s * 20, z, s * 80, z, 0.11, Y, 0.9);
      for (const z of [10.6, 17.8]) paint.line(s * 20, z, s * 80, z, 0.12, W, 1, 4, 6);
      paint.rect(s * 19.0, s < 0 ? 17.6 : 10.6, 0.42, 6.4, W, 0.9);
    }
    // 網狀線
    const B = { x0: -10, x1: 10, z0: 9.2, z1: 19.6 };
    for (const [x0, z0, x1, z1] of [[B.x0, B.z0, B.x1, B.z0], [B.x1, B.z0, B.x1, B.z1], [B.x1, B.z1, B.x0, B.z1], [B.x0, B.z1, B.x0, B.z0]]) paint.line(x0, z0, x1, z1, 0.18, Y, 1.1);
    const H = B.z1 - B.z0;
    for (let c = B.x0 - H + 1.6; c < B.x1; c += 2.1) {
      const a = Math.max(B.x0, c); const b = Math.min(B.x1, c + H);
      if (b > a) { paint.line(a, B.z0 + (a - c), b, B.z0 + (b - c), 0.14, Y, 1.15); paint.line(a, B.z1 - (a - c), b, B.z1 - (b - c), 0.14, Y, 1.15); }
    }
    // 車道箭頭
    for (const [x, z, r] of [[-11, -13.5, 0], [-6.8, -13.5, 0], [-2.3, -13.5, 0], [2.3, -24, Math.PI], [6.8, -24, Math.PI], [-6.8, -36, 0], [-2.3, -36, 0]]) {
      const c = Math.cos(r);
      paint.rect(x, z - 0.6 * c, 0.16, 2.6, W, 1);
      const f = (u, v) => [x + u * c, z + v * c];
      const t = [f(-0.45, 0.7), f(0, 2.1), f(0.45, 0.7)];
      paint.quad(t[0], t[1], t[2], t[2], W, 1);
      paint.quad(t[2], t[1], t[0], t[0], W, 1);
    }
    // 機車停車格
    for (let i = 0; i <= 10; i++) paint.rect(12.05, -21.4 + i * 1.05, 2.0, 0.09, W, 0.95);
    paint.rect(11.05, -16.15, 0.09, 10.6, W, 0.95);
    const pm = new T.Mesh(paint.build(), this._gm('paint', { transparent: true, depthWrite: false }));
    pm.receiveShadow = true;
    pm.renderOrder = 0;
    this.noReflect.push(pm, pave, curbs);
    // 人孔蓋
    const mh = new T.MeshStandardMaterial({ map: this.A.tex.manhole, roughness: 0.85, metalness: 0 });
    const cg = new T.CircleGeometry(0.36, 28).rotateX(-Math.PI / 2);
    this.manholes = this.inst(cg, mh, [[0.35, 11.6, 0.4], [-10.9, 13.9, 1.2], [7.2, -11.2, 2], [-3.4, -14.2, 0.2], [10.6, 6.2, 0.7], [-7.3, 17.4, 1.9], [3.0, 19.2, 0.9], [0.4, -1.9, 1.1]].map(([x, z, r]) => M4(x, 0.008, z, r)), { cast: false });
    this.noReflect.push(this.manholes);
    this.root.add(road, pave, curbs, pm);
  }

  _buildings() {
    const g = this.A.street.mesh;
    const W = { b0: 6.6, b1: 5.4, b2: 7.6, b3: 6.2, b4: 5.8, b5: 7.0, b6: 5.6 };
    const H = { b0: 17.1, b1: 20.2, b2: 13.9, b3: 23.3, b4: 17.1, b5: 20.2, b6: 13.9 };
    const at = Object.fromEntries(Object.keys(W).map((k) => [k, []]));
    const box = [];
    const add = (k, x, z, ry, y = 0.16) => {
      at[k].push(M4(x, y, z, ry));
      const n = new T.Vector3(0, 0, -5.5).applyAxisAngle(T.Object3D.DEFAULT_UP, ry);
      box.push({ x: x + n.x, z: z + n.z, w: W[k], h: H[k], ry });
    };
    const row = (list, start, dir, put) => { let s = start; for (const k of list) { put(k, s + (dir * W[k]) / 2); s += dir * W[k]; } };
    const z0 = CZ - 3.6;
    const westN = ['b0', 'b5', 'b1', 'b3', 'b2', 'b4', 'b6', 'b1', 'b0', 'b5', 'b3', 'b4', 'b2', 'b1', 'b0'];
    const eastN = ['b3', 'b4', 'b2', 'b1', 'b5', 'b0', 'b6', 'b3', 'b1', 'b2', 'b4', 'b5', 'b0', 'b3', 'b1'];
    row(westN, z0, -1, (k, z) => add(k, -FACE, z, Math.PI / 2));
    row(eastN, z0, -1, (k, z) => add(k, FACE, z, -Math.PI / 2));
    row(['b0', 'b2', 'b5', 'b1', 'b4', 'b3', 'b6', 'b2'], -FACE + 0.02, -1, (k, x) => add(k, x, z0 - 0.02, 0, 0.14));
    row(['b3', 'b1', 'b6', 'b0', 'b2', 'b5', 'b4', 'b1'], FACE - 0.02, 1, (k, x) => add(k, x, z0 - 0.02, 0, 0.14));
    row(['b2', 'b5', 'b3', 'b1', 'b0', 'b4', 'b2', 'b5'], -26, 1, (k, x) => add(k, x, -92, 0));
    this._signs(at, W);
    this.houses = Object.entries(at).filter(([, l]) => l.length).map(([k, l]) => this.inst(g[k], this.streetMat, l, { cast: false }));
    // 只有靠近現場的街屋投影，用簡單量體代替細部
    const near = box.filter((b) => b.z > -34 && Math.abs(b.x) < 45);
    const pr = this.inst(new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), near.map((b) => new T.Matrix4().compose(new T.Vector3(b.x, 0, b.z), new T.Quaternion().setFromAxisAngle(T.Object3D.DEFAULT_UP, b.ry), new T.Vector3(b.w, b.h, 11))), { receive: false });
    this.noReflect.push(pr);
    // 遠方高樓
    const tex = canvasTex(256, 512, (c, w, h) => {
      c.fillStyle = '#8d959b'; c.fillRect(0, 0, w, h);
      for (let y = 8; y < h; y += 16) for (let x = 6; x < w; x += 20) { c.fillStyle = `hsl(210 14% ${26 + ((x * 7 + y * 13) % 17)}%)`; c.fillRect(x, y, 13, 9); }
    });
    const lit = canvasTex(256, 512, (c, w, h) => {
      c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
      for (let y = 8; y < h; y += 16) for (let x = 6; x < w; x += 20) if ((x * 31 + y * 17 + ((x * y) % 13) * 7) % 10 < 4) { c.fillStyle = (x + y) % 3 ? '#ffc27a' : '#cfe4ff'; c.fillRect(x, y, 13, 9); }
    });
    this.farMat = new T.MeshStandardMaterial({ map: tex, emissiveMap: lit, emissive: '#ffffff', emissiveIntensity: 0, roughness: 0.6 });
    const far = [[-34, -58, 16, 46], [38, -70, 18, 62], [-52, -30, 20, 38], [56, -26, 18, 44], [-8, -128, 26, 70], [22, -120, 18, 52], [-44, -112, 22, 58], [70, -80, 24, 74], [-84, -70, 24, 50], [92, -40, 22, 40], [-100, -20, 26, 44]];
    this.inst(new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), this.farMat, far.map(([x, z, w, h]) => new T.Matrix4().compose(new T.Vector3(x, 0, z), new T.Quaternion(), new T.Vector3(w, h, w * 0.8))), { cast: false, receive: false });
  }

  // 每家店各有招牌：蓋在街屋貼圖的招牌位置上，同一條街不會出現兩家同名的店（店名均為虛構）
  _signs(at, W) {
    const tex = this.A.tex.signs;
    // 直式招牌：[左右側, 高度, 寬, 高]，與街屋模型一致
    const VB = { b0: [1, 2.6, 0.80, 3.3], b1: [-1, 4.4, 0.95, 5.2], b2: [1, 2.2, 0.75, 3.1], b3: [-1, 3.4, 0.9, 4.6], b4: [1, 3.2, 0.9, 4.7], b5: [-1, 2.8, 0.85, 3.6] };
    const p = []; const nr = []; const uv = []; const lit = []; const idx = [];
    const v = new T.Vector3(); const n = new T.Vector3();
    const quad = (m, c, u, w, h, uv4, k) => {
      const b = p.length / 3;
      n.crossVectors(u, T.Object3D.DEFAULT_UP).transformDirection(m);
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, d], i) => {
        v.copy(c).addScaledVector(u, (a * w) / 2); v.y += (d * h) / 2; v.applyMatrix4(m);
        p.push(v.x, v.y, v.z); nr.push(n.x, n.y, n.z); uv.push(...uv4[i]); lit.push(k);
      });
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    };
    const all = Object.entries(at).flatMap(([k, l]) => l.map((m) => ({ k, m, d: Math.hypot(m.elements[12], m.elements[14] + 6) }))).filter((q) => q.d < 130).sort((a, b) => a.d - b.d);
    const cell = (x, y, w, h) => [[x, y + h], [x + w, y + h], [x + w, y], [x, y]].map(([a, b]) => [a / 2048, b / 2048]);
    let iv = 0;
    all.forEach(({ k, m }, i) => {                     // 由近到遠；最近的幾家只出現一次，遠處才重複使用
      const w = W[k] - 0.3;
      const s = i < 32 ? i : i - 28;
      const on = (i * 7) % 11 < 2 ? 0.05 : 0.55 + ((i * 13) % 7) * 0.08;             // 有的店已打烊
      quad(m, new T.Vector3(0, 4.06, 0.150), new T.Vector3(1, 0, 0), w, w * 0.22, cell((s % 4) * 512 + 3, Math.floor(s / 4) * 114 + 2, 506, 110), on);
      if (!VB[k]) return;
      const [side, z, vw, vh] = VB[k];
      const j = iv < 33 ? iv : iv - 29;
      iv++;
      if (i === 3) {                                   // 彩蛋：「純按摩」的布簾，以及旁邊牆上的小廣告
        for (let a = 0; a < 4; a++) quad(m, new T.Vector3((a - 1.5) * (W[k] - 0.6) / 4, 1.46, -3.52), new T.Vector3(1, 0, 0), (W[k] - 0.6) / 4, 2.88, cell(1922, 1820, 116, 222), 1.7);
        quad(m, new T.Vector3(-2.75, 2.32, 0.05), new T.Vector3(1, 0.035, 0), 0.62, 1.7, cell(1921, 1483, 118, 328), 0);
      }
      const c = cell((j % 17) * 120 + 3, 920 + Math.floor(j / 17) * 562, 114, 556);
      const o2 = (iv * 5) % 9 < 2 ? 0.05 : 0.6 + ((iv * 11) % 6) * 0.09;
      for (const f of [-1, 1]) quad(m, new T.Vector3(side * (W[k] / 2 - 0.35) + f * 0.119, 4.7 + z, 0.12 + vw / 2), new T.Vector3(0, 0, -f), vw, vh, c, o2);
    });
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(nr, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setAttribute('aLit', new T.Float32BufferAttribute(lit, 1));
    g.setIndex(idx);
    const mat = new T.MeshStandardMaterial({ map: tex, roughness: 0.42 });
    mat.onBeforeCompile = (s) => {
      s.uniforms.uSign = this.uSign;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aLit; varying float vLit;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLit=aLit;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSign; varying float vLit;')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=diffuseColor.rgb*(vLit>1.5?vLit-1.5:uSign*vLit*.75);');
    };
    mat.customProgramCacheKey = () => 'sign';
    const o = new T.Mesh(g, mat);
    o.receiveShadow = true;
    this.root.add(o);
    // 街角側牆的排水管，遮住兩棟街屋相接的縫
    this.inst(new T.CylinderGeometry(0.075, 0.075, 3.7, 10).translate(0, 1.85, 0), new T.MeshStandardMaterial({ color: '#8b8d88', roughness: 0.6 }), [M4(17.03, 0.16, -4.85, 0), M4(-17.03, 0.16, -4.85, 0)], { cast: false });
  }

  _street() {
    const p = this.A.props.mesh;
    const y = 0.16;
    // 行道樹
    const t0 = []; const t1 = [];
    const T_ = [[-15.0, -14.8], [-15.0, -22.5], [-15.0, -30], [-15.0, -38], [-15.0, -47], [-15.0, -57], [15.0, 1.8], [15.0, -5.4], [15.0, -12.6], [15.0, -20], [15.0, -27.6], [15.0, -36], [15.0, -45], [15.0, -56],
      [-22, 5.5], [-29.5, 5.5], [-38, 5.5], [-48, 5.5], [21.5, 5.5], [29, 5.5], [38, 5.5], [48, 5.5], [-24, 23.2], [-16.5, 23.2], [-9, 23.2], [9.5, 23.2], [17, 23.2], [25, 23.2], [34, 23.2]];
    T_.forEach(([x, z], i) => (i % 3 === 1 ? t1 : t0).push(M4(x, y, z, i * 2.4, 0.92 + ((i * 37) % 10) * 0.022)));
    this.inst(p.tree0_t, this.solid, t0); this.inst(p.tree1_t, this.solid, t1);
    for (const [g, l] of [[p.tree0_l, t0], [p.tree1_l, t1]]) this.inst(g, this.leafMat, l).customDepthMaterial = this.leafDepth;
    this.inst(p.pit, this.solid, T_.map(([x, z]) => M4(x, y, z)), { cast: false });
    // 路燈與號誌
    this.poles = [[-14.0, -17.5, 0], [-14.0, -40, 0], [-14.0, -62, 0], [14.0, -9.2, Math.PI], [14.0, -31, Math.PI], [14.0, -53, Math.PI], [-26, 6.4, -Math.PI / 2], [26, 6.4, -Math.PI / 2], [-13, 22, Math.PI / 2], [13, 22, Math.PI / 2], [38, 22, Math.PI / 2], [-38, 22, Math.PI / 2]];
    const lm = this.poles.map(([x, z, r]) => M4(x, y, z, r));
    this.inst(p.lamp, this.solid, lm);
    this.inst(p.lampface, this.lampMat, lm, { cast: false, receive: false });
    const sg = [[14.35, 5.6, -Math.PI / 2], [-15.2, 21.9, 0.0]].map(([x, z, r]) => M4(x, y, z, r));
    this.inst(p.signal, this.solid, sg);
    this.inst(p.sigdisc, this.sigMat, sg, { cast: false, receive: false });
    this.inst(p.cabinet, this.solid, [M4(16.2, y, 5.2, 0), M4(-19.4, y, 5.0, 0.0), M4(16.3, y, -24, -Math.PI / 2)]);
    this.inst(p.hydrant, this.solid, [M4(14.1, y, -2.0, 0.4), M4(-14.2, y, -26, 0.4)]);
    // 停放的機車
    const sc = { sc_red: [], sc_white: [], sc_blue: [] };
    const names = Object.keys(sc);
    const park = (x, z, r, i, h = 0) => sc[names[(i * 7 + (i >> 1)) % 3]].push(M4(x, h, z, r + (((i * 13) % 7) - 3) * 0.02));
    for (let i = 0; i < 10; i++) if (i !== 4) park(12.15, -20.9 + i * 1.05, -Math.PI / 2, i);
    for (let i = 0; i < 6; i++) park(-16.2, -18.6 - i * 0.82, Math.PI / 2, i + 3, y);
    for (let i = 0; i < 7; i++) park(20.2 + i * 0.84, 4.4, 0, i + 1, y);
    for (let i = 0; i < 7; i++) park(-26.6 - i * 0.84, 4.4, 0, i + 5, y);
    for (const [k, l] of Object.entries(sc)) this.inst(this.A[k].mesh.body, this.A.mat[k], l, { cast: this.high });
    this.scooters = sc;
    // 被擋在北側的車流
    const cars = [['taxi', -2.3, -29.5], ['silver', -6.8, -30.6], ['white', -11, -28.4], ['navy', -2.3, -36.8], ['taxi', -6.9, -37.4], ['silver', -11, -35.6], ['white', -6.8, -44.4], ['navy', -11, -43.0], ['taxi', -2.4, -46.5], ['silver', -2.3, -54]];
    const by = {};
    for (const [k, x, z] of cars) (by[k] ||= []).push([x, z, 0]);
    (by.white ||= []).push([-34, 17.6, Math.PI / 2], [31, 19.4, Math.PI / 2]);
    (by.taxi ||= []).push([-41, 17.7, Math.PI / 2]);
    (by.navy ||= []).push([39, 19.4, Math.PI / 2]);
    this.traffic = by;
    for (const [k, l] of Object.entries(by)) this.vehicle(k, l.map(([x, z, r]) => M4(x, 0, z, r)), { track: 0.80, axles: [1.36, -1.36], wr: 0.315 });
  }

  // 靜止車輛（含輪子）
  vehicle(name, list, { track, axles, wr, steer = 0 }, parent = this.root) {
    const { mesh } = this.A[name];
    const mat = this.A.mat[name];
    const o = { parent };
    this.inst(mesh.body, mat, list, o);
    const w = [];
    for (const m of list) for (const [i, z] of axles.entries()) for (const s of [-1, 1]) w.push(new T.Matrix4().multiplyMatrices(m, M4(s * track, wr, z, (s < 0 ? Math.PI : 0) + (i ? 0 : steer))));
    this.inst(mesh.wheel, mat, w, { ...o, cast: this.high });      // 省電模式：車輪落在車身陰影裡，不另外投影
  }

  // ---------------------------------------------------------- 隨版面變動的現場
  layout(name) {
    const L = this.L = LAYOUTS[name];
    this.layoutG.traverse((o) => { if (o.userData.own) { o.geometry.dispose(); o.material.map?.dispose(); o.material.dispose(); } });
    this.layoutG.clear();
    const G = this.layoutG;
    const g = this.A.gear.mesh;
    const p = this.A.props.mesh;
    const opt = { parent: G };
    this.matMeshes = {};
    this.shade = new Decals(softTex, 160, { opacity: 0.55 });
    this.shadeBox = new Decals(boxTex, 40, { opacity: 0.62 });
    this.shade.begin(); this.shadeBox.begin();
    G.add(this.shade.mesh, this.shadeBox.mesh);
    const bags = [];
    const poles = [];
    for (const [sev, m] of Object.entries(L.mats)) {
      G.add(this._mat(sev, m));
      const s = m.x < 0 ? -1 : 1;
      const px = m.x + s * (m.w / 2 + 0.22);
      const pz = m.z - m.d / 2 + 0.25;
      poles.push(M4(px, 0, pz));
      G.add(this._flag(sev, px, pz, s));
      for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) bags.push(M4(m.x + u * (m.w / 2 - 0.16), 0.02, m.z + v * (m.d / 2 - 0.10), u * v * 0.5 + (u > 0 ? 0.2 : 0)));
    }
    this.inst(g.pole, this.solid, poles, opt);
    this.inst(g.sandbag, this.solid, bags, opt);

    // 事故：公車衝上人行道撞倒路燈，追撞的轎車與倒地機車
    const b = L.bus;
    const busM = M4(b.x, 0.02 + (b.roll ? 0.07 : 0), b.z, b.ry, 1, 0, b.roll);
    this.vehicle('bus', [busM], { track: 1.08, axles: [3.05, -2.55], wr: 0.48, steer: -0.28 }, G);
    const onBus = (x, y, z, ry = 0, rx = 0, rz = 0) => new T.Matrix4().multiplyMatrices(M4(b.x, 0, b.z, b.ry), M4(x, y, z, ry, 1, rx, rz));
    this.shadeBox.put(b.x, b.z, 3.5, 12.8, b.ry);
    this.vehicle('white', [onBus(2.9, 0, 3.4, 0.62)], { track: 0.80, axles: [1.36, -1.36], wr: 0.315, steer: 0.4 }, G);
    this.inst(this.A.sc_red.mesh.body, this.A.mat.sc_red, [onBus(2.35, 0.27, 6.7, 1.9, 0, 1.38)], opt);
    this.inst(this.A.sc_white.mesh.body, this.A.mat.sc_white, [onBus(2.65, 0.27, -3.9, 0.7, 0, -1.40)], opt);
    this.inst(g.debris, this.solid, [onBus(1.2, 0, 6.6, 0.2), onBus(2.6, 0, 1.4, 1.4), onBus(3.6, 0, 5.4, 2.5)], { ...opt, cast: false });
    if (name === 'wide') this.inst(p.lamp, this.solid, [M4(b.x - 0.3, 0.16, b.z + 6.5, 1.9, 1, -0.05, 0.34)], opt);
    this.smokeAt = new T.Vector3(0.1, 1.5, 5.6).applyMatrix4(busM);
    this.busDoor = b.door;

    // 消防車、警車
    const W = name === 'wide';
    const eng = W ? [[-7.4, -15.6, 1.86]] : [[6.0, -17.4, 0.5]];
    this.vehicle('engine', eng.map(([x, z, r]) => M4(x, 0, z, r)), { track: 1.06, axles: [2.55, -1.75], wr: 0.5 }, G);
    const pat = W ? [[2.6, -20.6, 1.75], [9.2, -19.4, 1.35], [-20.5, 10.4, 1.9]] : [[1.5, -23.5, 1.75], [9.2, -21.4, 1.35]];
    this.vehicle('patrol', pat.map(([x, z, r]) => M4(x, 0, z, r)), { track: 0.80, axles: [1.36, -1.36], wr: 0.315 }, G);
    this.beacons = [];
    const lampsOf = (key, list) => {
      const { mesh } = this.A[key];
      for (const part of ['lamp_a', 'lamp_b']) {
        const m = this.inst(mesh[part], new T.MeshBasicMaterial({ color: '#fff' }), list.map(([x, z, r]) => M4(x, 0, z, r)), { ...opt, cast: false, receive: false });
        m.material.userData = { on: key === 'patrol' && part === 'lamp_b' ? [0.25, 0.7, 9] : [9, 0.35, 0.22], off: key === 'patrol' && part === 'lamp_b' ? [0.02, 0.05, 0.3] : [0.32, 0.02, 0.02], ph: part === 'lamp_a' ? 0 : 0.5 };
        this.beacons.push({ mat: m.material, list, h: key === 'engine' ? 2.9 : 1.6, blue: key === 'patrol' && part === 'lamp_b' });
      }
    };
    lampsOf('engine', eng); lampsOf('patrol', pat);
    for (const [x, z, r] of eng) this.shadeBox.put(x, z, 3.4, 9.4, r);
    for (const [x, z, r] of pat) this.shadeBox.put(x, z, 2.5, 5.7, r);
    for (const l of Object.values(this.traffic)) for (const [x, z, r] of l) this.shadeBox.put(x, z, 2.5, 5.7, r);

    // 封鎖線：交通錐、連桿、警示帶
    const cones = []; const bars = [];
    const cx = W ? 11.2 : 7.6;
    // 中央走道的出口不設錐，讓搬運小組進出
    for (const i of [0, 1, 2, 4, 5]) cones.push([cx, (W ? -8.2 : -10) + i * 2.0]);
    for (const i of [0, 1, 4]) bars.push(M4(cx, 0, (W ? -7.2 : -9) + i * 2.0, Math.PI / 2));
    for (let i = 0; i < 12; i++) cones.push([-12.4 + i * 2.25, -24.4]);
    for (const [x, z] of W ? [[-14.4, 9.0], [-14.9, 11.2], [-14.4, 17.2], [12.0, 6.6], [13.6, 7.9]] : [[-8.6, 9], [8.4, 8.4]]) cones.push([x, z]);
    this.inst(g.cone, this.solid, cones.map(([x, z], i) => M4(x, 0, z, i)), opt);
    this.inst(g.bar, this.solid, bars, opt);
    this.inst(p.barrier, this.solid, W ? [M4(12.7, 0, 5.0, 0.7), M4(-12.9, 0, -16.4, 0.15)] : [M4(8.4, 0, -11.6, 0.5)], opt);
    for (const [x, z] of cones) this.shade.put(x, z, 0.8, 0.8);
    G.add(this._tape([[14.3, 1.1, 5.3], [14.05, 1.1, -2.0], [14.0, 1.15, -9.2], [14.35, 1.1, -12.4]]), this._tape([[-12.4, 0.72, -24.4], [-5.65, 0.72, -24.4], [1.1, 0.72, -24.4], [7.85, 0.72, -24.4], [12.35, 0.72, -24.4]]));

    // 檢傷站與指揮站
    const [tx, tz] = L.triage;
    const [ox, oz] = L.officer;
    if (W) {
      this.inst(g.tent2, this.solid, [M4(4.4, 0, -11.2, 0.04)], opt);
      this.inst(g.table, this.solid, [M4(4.4, 0, -11.0, Math.PI), M4(ox - 2.9, 0, oz - 1.95, 0.05)], opt);
      this.inst(g.tent, this.solid, [M4(ox - 2.9, 0, oz - 2.1, 0.05)], opt);
      G.add(this._roofText(TEXT.transport, ox - 2.9, oz - 2.1, 0.05, '#ffffff'));
      this.inst(g.chair, this.solid, [M4(3.9, 0, -11.9, 0.3), M4(4.9, 0, -11.95, -0.2), M4(ox - 3.15, 0, oz - 2.8, 0.3), M4(ox - 2.45, 0, oz - 2.9, -0.4)], opt);
      G.add(this._roofText(TEXT.triage, 4.4, -11.2, 0.04, '#b3201c'));
      this.shade.put(4.4, -11.2, 4.2, 4.2); this.shade.put(ox - 2.9, oz - 2.1, 4.2, 4.2);
    } else {
      this.inst(g.tent2, this.solid, [M4(4.6, 0, -13.2, 0.04)], opt);
      this.inst(g.table, this.solid, [M4(4.6, 0, -13.0, Math.PI)], opt);
      G.add(this._roofText(TEXT.triage, 4.6, -13.2, 0.04, '#b3201c'));
      this.shade.put(4.6, -13.2, 4.2, 4.2);
    }
    this.inst(g.boardstand, this.solid, [M4(ox - 0.15, 0, oz - 0.95, 0.5)], opt);
    G.add(this._board(ox - 0.15, oz - 0.95, 0.5));
    const kits = Object.values(L.mats).flatMap((m, i) => (i === 0 ? [] : [[m.x + Math.sign(m.x) * (m.w / 2 + 0.42), m.z + 0.3 + i * 0.35], [m.x + Math.sign(m.x) * (m.w / 2 + 0.38), m.z + 1.1 + i * 0.4]]));
    this.inst(g.kit, this.solid, kits.map(([x, z], i) => M4(x, 0, z, i * 1.3, 0.9)), opt);
    const rd = L.mats.red;
    this.inst(g.o2, this.solid, [M4(rd.x + rd.w * 0.20, 0.03, rd.z - rd.d / 2 + 0.52, 0.3), M4(rd.x + rd.w * 0.20 + 0.25, 0.03, rd.z - rd.d / 2 + 0.47, 1)], opt);
    this.inst(g.monitor, this.solid, [M4(rd.x + rd.w * 0.20 - 0.42, 0.03, rd.z - rd.d / 2 + 0.50, 0.2), M4(L.mats.yellow.x + L.mats.yellow.w * 0.22, 0.03, L.mats.yellow.z - L.mats.yellow.d / 2 + 0.50, -0.3)], opt);
    for (const [x, z] of kits) this.shade.put(x, z, 0.9, 0.7, 0, null, 0.045);
    // 照明燈車
    this.towers = (W ? [[10.9, -9.7, -0.6], [-9.0, -9.3, 0.7]] : [[7.4, -12.6, -0.5], [-7.6, -11.4, 0.6]]);
    this.inst(g.tower, this.solid, this.towers.map(([x, z, r]) => M4(x, 0, z, r)), opt);
    this.balloon = this.inst(g.balloon, new T.MeshStandardMaterial({ color: '#f3f1ea', roughness: 0.6, emissive: '#ffe9c6', emissiveIntensity: 0 }), this.towers.map(([x, z, r]) => M4(x, 0, z, r)), { ...opt, cast: false });
    for (const [x, z] of this.towers) this.shade.put(x, z, 1.8, 1.8);
    this.shade.put(ox - 0.15, oz - 0.95, 2.2, 0.9, 0.5);
    this.shade.flush(); this.shadeBox.flush();
    if (this.sky) this.setSky(this.sky);
  }

  // 帆布地墊：皺褶、摺痕、收邊、雞眼扣與印字
  _mat(sev, m) {
    const nx = 48; const nz = 30;
    const g = new T.PlaneGeometry(m.w, m.d, nx, nz).rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    const seed = { red: 1.3, yellow: 4.1, green: 7.7, black: 9.2 }[sev];
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i); const z = pos.getZ(i);
      const ex = m.w / 2 - Math.abs(x); const ez = m.d / 2 - Math.abs(z);
      const e = Math.min(ex, ez);
      // 四邊起伏、內部幾乎貼地；邊緣內縮不齊
      const along = ex < ez ? z : x;
      const ruffle = Math.max(0, Math.sin(along * 2.1 + seed * 3) * 0.6 + Math.sin(along * 4.7 + seed) * 0.4) * Math.exp(-e / 0.16) * 0.055;
      const inner = (Math.sin(x * 1.3 + seed) * Math.sin(z * 1.7 + seed * 2) + 1) * 0.0045 + Math.max(0, Math.sin(x * 2.7 + z * 1.1 + seed * 5) * Math.sin(z * 3.1 - x * 0.8 + seed)) * 0.008;
      const k = Math.exp(-e / 0.4) * 0.035;
      pos.setXYZ(i, x + Math.sin(z * 1.9 + seed) * k * (ex < 1 ? 1 : 0), 0.016 + inner + ruffle, z + Math.sin(x * 1.6 + seed * 2) * k * (ez < 1 ? 1 : 0));
    }
    g.computeVertexNormals();
    const res = 176;
    const map = canvasTex(Math.round(m.w * res), Math.round(m.d * res), (c, w, h) => drawMat(c, w, h, sev, res));
    map.anisotropy = 16;
    const mat = new T.MeshStandardMaterial({ map, roughness: 0.55, metalness: 0, envMapIntensity: 0.6 });
    const flip = { red: [1, 1], yellow: [-1, 1], green: [1, -1], black: [-1, -1] }[sev];
    mat.onBeforeCompile = (s) => {
      s.uniforms.uTarp = { value: this.A.tex.tarp };
      s.uniforms.uFlip = { value: new T.Vector2(...flip) };
      s.uniforms.uWet = this.U.uWet;
      s.uniforms.uSheen = { value: sev === 'black' ? 0.35 : 1 };
      s.uniforms.uSize = { value: new T.Vector2(m.w, m.d) };
      s.uniforms.uNoise = this.U.uNoise;
      s.uniforms.uRefl = this.U.uRefl;
      s.uniforms.uReflOn = this.U.uReflOn;
      s.uniforms.uRes = this.U.uRes;
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uTarp,uNoise,uRefl; uniform vec2 uFlip,uSize,uRes; uniform float uWet,uSheen,uReflOn;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          vec3 tp=texture2D(uTarp,(vMapUv-.5)*uFlip+.5).rgb; vec2 tn=(tp.rg*2.-1.)*uFlip*vec2(1.,-1.)/.8;
          diffuseColor.rgb*=.66+.68*tp.b; diffuseColor.rgb+=(diffuseColor.rgb*.5+vec3(.006))*smoothstep(.62,.95,tp.b);
          // 踩踏後的灰塵與水漬；濕布吸水變深，凹處積水
          vec2 mp=(vMapUv-.5)*uSize*uFlip; float n1=texture2D(uNoise,mp/5.3+.17).r; float n2=texture2D(uNoise,mp/1.7+.41).g; float dirt=smoothstep(.50,.78,n1*.62+n2*.48);
          float dl=dot(diffuseColor.rgb,vec3(.3,.59,.11)); diffuseColor.rgb=mix(diffuseColor.rgb,mix(diffuseColor.rgb,vec3(.23,.20,.17),.42)*.80,dirt*.46*(1.-.4*uWet)*uSheen);
          diffuseColor.rgb*=.93+.16*smoothstep(.25,.75,n1);
          float pool=smoothstep(.50,.76,texture2D(uNoise,mp/3.4+.73).r+(.5-tp.b)*.25)*uWet; diffuseColor.rgb*=1.-uWet*(.38+.14*pool);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(mix(roughness+(.5-tp.b)*.25,.36,uWet),.12,pool);')
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directSpecular=min(reflectedLight.directSpecular*(.28+.10*uWet)*uSheen,vec3(mix(4.,.15,uWet))); reflectedLight.indirectSpecular*=uSheen;')
        .replace('#include <normal_fragment_maps>', `vec3 wn=inverseTransformDirection(normal,viewMatrix); wn=normalize(wn+vec3(tn.x,0.,-tn.y)*1.55*(1.-.75*pool)); normal=normalize((viewMatrix*vec4(wn,0.)).xyz); vec3 ndx=dFdx(normal),ndy=dFdy(normal); roughnessFactor=sqrt(min(1.,roughnessFactor*roughnessFactor+min(.35,.9*(dot(ndx,ndx)+dot(ndy,ndy)))));`)
        .replace('#include <emissivemap_fragment>', `if(uReflOn>.5){ vec3 rf=texture2D(uRefl,gl_FragCoord.xy/uRes+wn.xz*vec2(.05,.09),mix(4.6,2.6,pool)).rgb; rf=min(rf,vec3(.55)); float fr=pow(1.-clamp(dot(normalize(vViewPosition),normal),0.,1.),4.); totalEmissiveRadiance+=rf*mix(.05+.16*fr,.16+.24*fr,pool)*uWet; }`);
    };
    mat.customProgramCacheKey = () => 'tarp';
    const o = new T.Mesh(g, mat);
    o.position.set(m.x, 0, m.z);
    o.receiveShadow = true;
    o.castShadow = false;
    o.userData.own = true;
    this.shadeBox.put(m.x, m.z, m.w * 1.085, m.d * 1.16);
    this.matMeshes[sev] = o;
    return o;
  }

  _flag(sev, x, z, s) {
    const w = 1.05; const h = 0.66;
    const g = new T.PlaneGeometry(w, h, 16, 6).translate(w / 2 + 0.02, 0, 0);
    const [a, b] = TEXT.mats[sev];
    const map = canvasTex(420, 264, (c, W, H) => {
      c.fillStyle = MAT_FILL[sev]; c.fillRect(0, 0, W, H);
      c.fillStyle = sev === 'yellow' ? '#2b2205' : '#fff';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      fit(c, a, 900, 128, W - 40); c.fillText(a, W / 2, 104);
      fit(c, b, 700, 52, W - 40); c.fillText(b, W / 2, 210);
    });
    const mat = new T.MeshStandardMaterial({ map, roughness: 0.7, side: T.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.time;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <beginnormal_vertex>', `float fx=position.x; float fp=uTime*3.4-fx*5.2+modelMatrix[3].x; float am=.075*fx; vec3 objectNormal=normalize(vec3(am*5.2*cos(fp),0.,1.));`)
        .replace('#include <begin_vertex>', 'vec3 transformed=position; transformed.z+=sin(fp)*am; transformed.y-=fx*fx*.10+sin(fp*.5)*fx*.02;');
    };
    mat.customProgramCacheKey = () => 'flag';
    const o = new T.Mesh(g, mat);
    o.position.set(x, 2.02, z);
    o.rotation.y = s < 0 ? 0.22 : 0.10;
    o.castShadow = true;
    o.userData.own = true;
    return o;
  }

  // 帳篷前坡的組別字樣
  _roofText(text, x, z, ry, ink) {
    const map = canvasTex(640, 200, (c, w, h) => { c.clearRect(0, 0, w, h); c.fillStyle = ink; c.textAlign = 'center'; c.textBaseline = 'middle'; fit(c, text, 900, 176, w - 16); c.fillText(text, w / 2, h / 2 + 8); });
    const o = new T.Mesh(new T.PlaneGeometry(1.75, 0.55).rotateX(-Math.PI / 2 + 0.46), new T.MeshStandardMaterial({ map, transparent: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 }));
    o.position.set(x + Math.sin(ry) * 1.0, 2.40, z + Math.cos(ry) * 1.0);
    o.rotation.y = ry;
    o.userData.own = true;
    return o;
  }

  _tape(pts) {
    const p = []; const uv = []; const idx = [];
    let u = 0;
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]];
      const L = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const n = 10;
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const sag = Math.sin(Math.PI * t) * L * 0.022;
        for (const s of [0, 1]) { p.push(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag + s * 0.085, a[2] + (b[2] - a[2]) * t + Math.sin(t * 9) * 0.015 * s); uv.push(u + (L * t) / 1.36, 1 - s); }
        if (k < n) { const o = p.length / 3 - 2; idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); }
      }
      u += L / 1.36;
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const o = new T.Mesh(g, new T.MeshStandardMaterial({ map: this.A.tex.tape, side: T.DoubleSide, roughness: 0.5 }));
    o.castShadow = true;
    return o;
  }

  _board(x, z, ry) {
    const map = canvasTex(930, 620, drawBoard);
    this.boardTex = map;
    const o = new T.Mesh(new T.PlaneGeometry(1.78, 1.16), new T.MeshStandardMaterial({ map, roughness: 0.32 }));
    o.position.set(x + Math.sin(ry) * 0.032, 1.36, z + Math.cos(ry) * 0.032);
    o.rotation.y = ry;
    o.userData.own = true;
    return o;
  }

  setSky(s) {
    this.sky = s;
    this.uWin.value = s.windows;
    this.uSign.value = s.signs;
    this.farMat.emissiveIntensity = s.windows * 0.55;
    this.uSun.value.set(...s.dir).normalize();
    this.uSunCol.value.set(s.sun).multiplyScalar(s.sunI);
    this.U.uWet.value = s.wet;
    const L = s.lamps;
    this.lampMat.color.setRGB(0.75 + 6 * L, 0.75 + 4.6 * L, 0.72 + 2.6 * L);
    this.sigMat.color.setScalar(1 + 3 * L);
    if (this.balloon) this.balloon.material.emissiveIntensity = L * 2.6;
  }

  update(t) {
    this.time.value = t;
    for (const b of this.beacons) {
      const { on, off, ph } = b.mat.userData;
      const k = beat(t * 1.15 + ph);
      b.k = k;
      b.mat.color.setRGB(off[0] + on[0] * k, off[1] + on[1] * k, off[2] + on[2] * k);
    }
  }
}

// 警示燈節奏：每半週期快速雙閃，邊緣平滑，避免畫面閃跳
export function beat(t) {
  const u = t - Math.floor(t);
  const f = (c, w) => { const d = Math.abs(u - c) / w; return d < 1 ? (1 - d * d) ** 2 : 0; };
  return Math.min(1, f(0.12, 0.10) + f(0.30, 0.10));
}

function drawMat(g, w, h, sev, res) {
  g.fillStyle = MAT_FILL[sev];
  g.fillRect(0, 0, w, h);
  const ink = sev === 'yellow' ? '#2d2300' : '#ffffff';
  // 收邊：反摺的雙層布邊與車縫線
  const e = res * 0.09;
  g.fillStyle = 'rgba(0,0,0,.16)';
  for (const [x, y, a, b] of [[0, 0, w, e], [0, h - e, w, e], [0, 0, e, h], [w - e, 0, e, h]]) g.fillRect(x, y, a, b);
  g.strokeStyle = 'rgba(255,255,255,.34)';
  g.lineWidth = 2;
  g.setLineDash([9, 7]);
  g.strokeRect(e * 0.82, e * 0.82, w - e * 1.64, h - e * 1.64);
  g.setLineDash([]);
  // 印刷框線與文字
  g.globalAlpha = 0.93;
  g.strokeStyle = ink;
  g.lineWidth = res * 0.045;
  const f = res * 0.20;
  g.strokeRect(f, f, w - 2 * f, h - 2 * f);
  g.fillStyle = ink;
  g.textBaseline = 'middle';
  const [a, b, c] = TEXT.mats[sev];
  let S = res * Math.min(0.72, (w / res) * 0.12);
  // 外文較長：略為縮小；縮太多就省略右側的字，手機上才看得清楚。四塊地墊一致
  const wide = (words) => words.reduce((n, x, i) => { g.font = `900 ${S * (i ? 0.52 : 1)}px ${FONT}`; return n + g.measureText(x).width + (i ? S * 0.34 : 0); }, 0);
  const room = w - 2 * f - res * 0.36;
  const all = Object.values(TEXT.mats).every((x) => wide(x) * 0.8 <= room);
  S *= Math.min(1, room / wide(all ? [a, b, c] : [a, b]));
  const y = f + res * 0.07 + S * 0.58;
  g.textAlign = 'left';
  g.font = `900 ${S}px ${FONT}`;
  g.fillText(a, f + res * 0.18, y);
  const wa = g.measureText(a).width;
  g.font = `900 ${S * 0.52}px ${FONT}`;
  g.fillText(b, f + res * 0.18 + wa + S * 0.34, y + S * 0.16);
  g.textAlign = 'right';
  if (all) g.fillText(c, w - f - res * 0.18, y + S * 0.16);
  g.globalAlpha = 1;
  // 雞眼扣
  const eye = (x, yy) => {
    g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.arc(x + 1.5, yy + 1.5, res * 0.032, 0, 7); g.fill();
    g.fillStyle = '#c9cdcc'; g.beginPath(); g.arc(x, yy, res * 0.030, 0, 7); g.fill();
    g.fillStyle = '#2a2c2e'; g.beginPath(); g.arc(x, yy, res * 0.014, 0, 7); g.fill();
  };
  const n = Math.round(w / res); const k = Math.round(h / res);
  for (let i = 0; i <= n; i++) { const x = e / 2 + ((w - e) * i) / n; eye(x, e / 2); eye(x, h - e / 2); }
  for (let i = 1; i < k; i++) { const yy = e / 2 + ((h - e) * i) / k; eye(e / 2, yy); eye(w - e / 2, yy); }
}

function drawBoard(g, w, h) {
  g.fillStyle = '#f7f9f8'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#1c2f68'; g.textBaseline = 'middle'; fit(g, TEXT.board, 900, 58, w - 56); g.fillText(TEXT.board, 28, 50);
  g.strokeStyle = '#5a7ea8'; g.lineWidth = 3;
  for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(24, 96 + i * 62); g.lineTo(w - 24, 96 + i * 62); g.stroke(); }
  for (const x of [24, 210, 400, 590, w - 24]) { g.beginPath(); g.moveTo(x, 96); g.lineTo(x, 592); g.stroke(); }
  g.fillStyle = '#1c2f68'; g.textAlign = 'center';
  TEXT.boardCols.forEach((x, i) => { fit(g, x, 700, 36, [170, 174, 174, 300][i]); g.fillText(x, [106, 298, 488, 736][i], 129); });
  g.textAlign = 'left';
  const col = ['#c4161c', '#c4161c', '#e2a80d', '#c4161c', '#0f8f45'];
  col.forEach((c, i) => {
    const y = 190 + i * 62;
    g.fillStyle = c; g.fillRect(430, y - 20, 130, 40);
    g.strokeStyle = '#27303a'; g.lineWidth = 5; g.lineCap = 'round';
    for (const [x, l] of [[56, 110], [246, 116], [620, 170 + ((i * 53) % 90)]]) {
      g.beginPath();
      for (let k = 0; k <= l; k += 6) g.lineTo(x + k, y + Math.sin(k * 0.45 + i * 2) * 9 * Math.sin(k * 0.13 + i));
      g.stroke();
    }
  });
}
