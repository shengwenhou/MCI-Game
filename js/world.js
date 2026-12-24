// 3D 場景：把規則引擎的狀態畫出來。只讀取 sim，不改動規則。
// 規則引擎的時間是抽象的（上車 4.2 秒）；畫面上的人車以合理速度走完動作，兩者各自推進。
import T from './three.js';
import { loadPack, loadPBR, loadTex, progress } from './assets.js';
import { initAnim, anim, Troop, Motion, heightField } from './crowd.js';
import { SKIES, Post, Sky, Decals, softTex, boxTex, beamTex, solidPatch, carPatch, canvasTex } from './look.js';
import { Stage, LAYOUTS, FONT } from './stage.js';
import { V, clamp01, ease, angleLerp, hash, Rail, Agent } from './walk.js';
import { NOTES } from './levels.js';
import { Fleet } from './fleet.js';

const TAG = { red: new T.Color('#d3161c'), yellow: new T.Color('#f7bd12'), green: new T.Color('#12964a'), black: new T.Color('#15171a') };
const WHITE = new T.Color(1, 1, 1);
const KEEP = 0.38;      // 抬擔架與步行者靠右行走的距離
const LOOKS = ['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'];
const ROLES = ['emt', 'emt2', 'fire', 'police', 'officer', 'triage', ...LOOKS];
const WORN = ['collar', 'bandage', 'oxygen', 'wrapArm', 'splint', 'clipboard', 'phone', 'tag', 'tagc', 'bvm'];
// 依傷患姿勢可做的處置；站位與朝向由動作檔提供，手會落在傷患身上
const CARE = {
  lie: ['c_vital', 'c_press', 'c_note'], pain: ['c_press', 'c_vital', 'c_note'], dead: ['c_vital'], recline: ['c_recl', 'c_note'],
  sit: ['c_sit', 'c_note'], sitHead: ['c_head', 'c_note'], standArm: ['c_arm', 'write'],
};
// 民眾上衣換色，讓同一款人物不會一眼看出重複
const TINTS = ['#ffffff', '#e8d6c0', '#c4d4e4', '#d8c0c0', '#c2d0b4', '#f0e2b8', '#b8b8c4', '#dcc8dc'].map((c) => new T.Color(c));

const _m = new T.Matrix4();
const _q = new T.Quaternion();
const _e = new T.Euler(0, 0, 0, 'YXZ');
const _s = V();

// 傷患頭上的狀態標記：外圈是剩餘時間，中心是狀態（救護車＝可以送、十字＝處置中、驚嘆號＝無人照顧）
const iconTex = canvasTex(512, 128, (g) => {
  g.fillStyle = g.strokeStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineCap = g.lineJoin = 'round';
  // 0 待覆蓋：平躺的人
  g.beginPath(); g.arc(29, 56, 17, 0, 7); g.fill();
  g.lineWidth = 27; g.beginPath(); g.moveTo(66, 61); g.lineTo(104, 61); g.stroke();
  g.lineWidth = 11; g.beginPath(); g.moveTo(14, 94); g.lineTo(114, 94); g.stroke();
  // 1 無人照顧
  g.font = `900 112px ${FONT}`;
  g.fillText('!', 192, 70);
  // 2 可以送：救護車側面
  g.beginPath(); g.moveTo(262, 30); g.lineTo(336, 30); g.lineTo(336, 44); g.lineTo(356, 44); g.lineTo(378, 70); g.lineTo(378, 96); g.lineTo(262, 96); g.closePath(); g.fill();
  g.globalCompositeOperation = 'destination-out';
  g.beginPath(); g.moveTo(343, 52); g.lineTo(353, 52); g.lineTo(367, 70); g.lineTo(343, 70); g.closePath(); g.fill();
  for (const x of [287, 351]) { g.beginPath(); g.arc(x, 97, 18, 0, 7); g.fill(); }
  g.globalCompositeOperation = 'source-over';
  for (const x of [287, 351]) { g.beginPath(); g.arc(x, 97, 11, 0, 7); g.fill(); }
  // 3 處置中
  g.fillRect(434, 26, 28, 76); g.fillRect(410, 50, 76, 28);
});
const MARK = {
  v: `attribute vec4 aData; attribute vec3 aRing; attribute vec3 aFace; attribute vec4 aAt; uniform vec2 uPx; varying vec2 vUv; varying vec4 vD; varying vec3 vR,vF;
    void main(){ vUv=uv; vD=aData; vR=aRing; vF=aFace; vec4 c=projectionMatrix*viewMatrix*vec4(aAt.xyz,1.); c.xy+=(position.xy+vec2(0.,.5))*aAt.w*uPx*c.w; gl_Position=c; }`,
  f: `varying vec2 vUv; varying vec4 vD; varying vec3 vR,vF; uniform sampler2D uMap;
    void main(){
      vec2 u=vUv*2.-1.; vec2 p=(u-vec2(0.,.16))/.82; float r=length(p); float aa=fwidth(r)*1.1;
      float tail=u.y+1.-abs(u.x)*1.5; float ta=fwidth(tail);
      float body=max(1.-smoothstep(.98-aa,.98,r), smoothstep(0.,ta,tail)*step(u.y,-.4)*step(abs(u.x),.34));
      float ang=fract(atan(p.x,p.y)/6.2831853+1.);
      vec3 ink=vec3(.008,.012,.018);
      vec3 ring=mix(ink*3.,vR,step(ang,vD.x));
      vec3 c=mix(vF,ink,smoothstep(.66,.66+aa,r));
      if(vD.w>.5) c=mix(c,ring,smoothstep(.72,.72+aa,r)*(1.-smoothstep(.90,.90+aa,r)));
      vec2 q=p*(vD.y<.5||(vD.y>1.5&&vD.y<2.5)?.86:.70)+.5;
      if(q.x>0. && q.x<1. && q.y>0. && q.y<1. && r<.7) c=mix(c,vD.z>.5?ink:vec3(1.),texture2D(uMap,vec2((q.x+vD.y)/4.,q.y)).a);
      if(body<.01) discard;
      c=mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c)); gl_FragColor=vec4(c,body);
    }`,
};
const FACE = { ready: new T.Color('#2673e8'), treat: new T.Color('#f2f5f6'), alone: new T.Color('#d5251e'), leave: new T.Color('#c77700') };

const FOV = 28;
const PITCH = { wide: [0.524, 1.309], tall: [0.733, 1.309] };     // 俯角 30 至 75 度；直式從 42 度起，再低地墊會縮得太小
// 左右轉過 29 度後，鏡頭逐漸壓低、視野變廣，帶出兩側的商家與事故現場。
// max 是能轉到的角度（弧度），再多就被大樓擋住；其餘是轉到底時的預設俯角、最低俯角、視野，以及地墊往下讓出多少畫面。
// 左側的近處有行道樹與號誌桿，鏡頭要比右側高
const FREE = 0.5;
const STREET = {
  wide: { right: { max: 1.02, mid: 0.31, low: 0.20, fov: 40, drop: 0.7 }, left: { max: 0.87, mid: 0.50, low: 0.42, fov: 40, drop: 0.7 } },
  tall: { right: { max: 0.88, mid: 0.56, low: 0.28, fov: 40, drop: 0.35 }, left: { max: 0.87, mid: 0.56, low: 0.46, fov: 40, drop: 0.35 } },
};
const ZOOM = 3;                           // 最多放大到 3 倍
const LOWEST = 3.4;                       // 放大後鏡頭離地至少這麼高，不會鑽進車子裡
const SHOPS = 17;                         // 兩側商家立面的位置（x）
const CORNER = 4;                         // 街角大樓的南緣（z），再往北兩側都是大樓
const lerp = (a, b, k) => a + (b - a) * k;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class World {
  static async create(canvas, onProgress) {
    progress.on = onProgress;
    const A = { tex: {}, mat: {} };
    const pbr = async (k, opt) => { A.mat[k] = await loadPBR(k, opt); };
    const pk = async (k, as = k) => { A[as] = await loadPack(k); };
    const tex = async (k, o) => { A.tex[k] = await loadTex(`${k}.webp`, o); };
    const V_ = ['ambulance', 'bus', 'engine', 'patrol', 'taxi', 'silver', 'white', 'navy', 'sc_red', 'sc_white', 'sc_blue'];
    const nrm = {};
    await Promise.all([
      pk('anim'), pk('street'), pk('props'), pk('gear'),
      tex('ground', { aniso: 8 }), tex('asphalt', { wrap: true, aniso: 8 }), tex('pave', { wrap: true, aniso: 8 }), tex('noise', { wrap: true }), tex('tarp', { aniso: 8 }),
      tex('leaf', { srgb: true }), tex('manhole', { srgb: true }), tex('tape', { srgb: true, wrap: true }), tex('signs', { srgb: true, aniso: 8 }), tex('street_c', { srgb: true }), tex('street_o'),
      ...V_.flatMap((k) => [pk(k), pbr(k)]),
      ...ROLES.flatMap((k) => [pk(k, `role_${k}`), pbr(`${k}`, { metalness: 0, metalnessMap: null }), loadTex(`${k}_n.webp`).then((t) => { nrm[k] = t; })]),
    ]);
    for (const k of ROLES) { A.mat[k].normalMap = nrm[k]; A.mat[k].normalScale.set(1, -1); }
    for (const k of V_) { A.mat[k].onBeforeCompile = carPatch; A.mat[k].customProgramCacheKey = () => 'car'; }
    return new World(canvas, A);
  }

  constructor(canvas, A) {
    this.canvas = canvas;
    this.A = A;
    const q = new URLSearchParams(location.search).get('q');
    const phone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900;
    this.tier = q || (phone ? 'mid' : 'high');
    const high = this.high = this.tier === 'high';
    this.renderer = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = T.LinearSRGBColorSpace;   // 色彩轉換由後製最後一步處理
    this.renderer.toneMapping = T.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFSoftShadowMap;
    this.renderer.info.autoReset = false;
    this.dpr = Math.min(window.devicePixelRatio || 1, high ? 2 : 1.6);
    this.post = new Post(this.renderer, { samples: 4, levels: high ? 6 : 5 });

    this.scene = new T.Scene();
    this.scene.fog = new T.Fog('#b9d4e2', 40, 200);
    this.camera = new T.PerspectiveCamera(FOV, 1, 1, 420);
    this.insets = { top: 0, bottom: 0, left: 0, right: 0 };
    this.yaw = this.yawGoal = 0;            // 左右旋轉
    this.tilt = this.tiltGoal = 0;          // 俯仰：相對於預設俯角的增減
    this.basePitch = 0.86;
    this.flat = 0;                          // 畫面扁平的程度：0 為一般電腦螢幕，1 為手機橫式
    this.near = this.nearGoal = 1;          // 縮放：鏡頭距離的比例，1 為全景，1/3 為放大 3 倍
    this.pan = V();                         // 放大後的平移，相對於全景的中心
    this.panGoal = V();
    this.time = 0;
    this.menuMode = true;
    this.fleetMax = 10;
    this.selected = null;
    this.slow = 0;

    initAnim(A.anim);
    anim.clips.signal.once = true;

    this.sky = new Sky(A.tex.noise);
    this.scene.add(this.sky.mesh);
    this.sun = new T.DirectionalLight();
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(high ? 4096 : 2048, high ? 4096 : 2048);
    Object.assign(this.sun.shadow.camera, { left: -24, right: 24, top: 40, bottom: -40, near: 5, far: 190 });
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.022;
    this.sun.shadow.radius = 2.2;
    this.sun.target.position.set(0, 0, -16);
    this.fill = new T.HemisphereLight('#ffffff', '#555555', 0);
    this.spots = [0, 1].map(() => { const l = new T.SpotLight('#ffe9c8', 0, 0, 0.62, 1, 0); this.scene.add(l, l.target); return l; });
    this.scene.add(this.sun, this.sun.target, this.fill);

    this.stage = new Stage(A, high);
    this.scene.add(this.stage.root);
    this._troops();
    this._fx();
    this.fleet = new Fleet(this);
    this.envs = {};
    this.layoutName = '';
    this.setSky('day');
    this.resize();
  }

  // ---------------------------------------------------------- 人群與器材的繪製批次
  _troops() {
    const { A } = this;
    this.troops = {};
    const cap = { emt: 20, emt2: 20, fire: 22, police: 6, officer: 2, triage: 3 };
    for (const k of ROLES) {
      const t = this.troops[k] = new Troop(A[`role_${k}`].mesh.body, A.mat[k], cap[k] || 14);
      this.scene.add(t.mesh);
    }
    for (const k of WORN) {
      const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, side: k === 'oxygen' ? T.DoubleSide : T.FrontSide });
      m.userData.rough = solidPatch;
      const t = this.troops[k] = new Troop(A.gear.mesh[k], m, 44, 'solid');
      if (k.startsWith('tag')) t.mesh.castShadow = false;
      this.scene.add(t.mesh);
    }
    // 不隨骨架變形的器材
    const solid = this.stage.solid;
    this.props = {};
    const add = (k, geo, mat, cap_) => {
      const m = new T.InstancedMesh(geo, mat, cap_);
      m.instanceMatrix.setUsage(T.DynamicDrawUsage);
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      m.count = 0;
      this.scene.add(m);
      this.props[k] = m;
    };
    add('board', A.gear.mesh.board, solid, 16);
    for (const k of ['stretcher', 'legs', 'wheels', 'carry']) add(k, A.gear.mesh[k], solid, 14);
    add('straps', A.gear.mesh.straps, solid, 14);
    add('iv', A.gear.mesh.iv, solid, 14);
    const cloth = new T.MeshStandardMaterial({ color: '#b9c1c4', roughness: 0.92, side: T.DoubleSide, vertexColors: true });
    cloth.onBeforeCompile = sheetPatch;
    cloth.customProgramCacheKey = () => 'sheet';
    add('sheet', sheetGeo(LOOKS.map((k) => A[`role_${k}`].mesh.body)), cloth, 14);
    const deep = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking });
    deep.onBeforeCompile = sheetPatch;
    this.props.sheet.customDepthMaterial = deep;
    this.shade = new Decals(softTex, 420, { opacity: 0.5, y: 0.03 });
    this.shadeBox = new Decals(boxTex, 16, { opacity: 0.66, y: 0.014 });
    this.pools = new Decals(softTex, 90, { add: true, y: 0.02, order: 3 });
    this.beams = new Decals(beamTex, 14, { add: true, y: 0.022, order: 3 });
    this.batches = [this.shade, this.shadeBox, this.pools, this.beams];
    for (const b of this.batches) this.scene.add(b.mesh);
    add('kit', A.gear.mesh.kit, solid, 24);
  }

  prop(k, x, y, z, ry = 0, s = 1, rx = 0, rz = 0, sy = s) {
    const m = this.props[k];
    if (m.count >= m.instanceMatrix.count) return;
    m.setMatrixAt(m.count++, _m.compose(_s.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), V(s, sy, s)));
  }

  _fx() {
    // 狀態圓標
    const g = new T.PlaneGeometry(1, 1);
    const n = 48;
    this.mk = { n: 0, geo: g };
    for (const [k, s] of [['aData', 4], ['aRing', 3], ['aFace', 3], ['aAt', 4]]) { const a = new T.InstancedBufferAttribute(new Float32Array(n * s), s).setUsage(T.DynamicDrawUsage); g.setAttribute(k, a); this.mk[k] = a; }
    this.markers = new T.InstancedMesh(g, new T.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, uniforms: { uMap: { value: iconTex }, uPx: { value: new T.Vector2() } }, vertexShader: MARK.v, fragmentShader: MARK.f }), n);
    this.markers.frustumCulled = false;
    this.overlay = new T.Scene();
    this.overlay.add(this.markers);
    // 選取光圈
    this.ring = new T.Mesh(new T.PlaneGeometry(2.6, 2.6).rotateX(-Math.PI / 2), new T.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, uK: { value: 1 }, uA: { value: 1 } },
      vertexShader: 'varying vec2 u; void main(){ u=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec2 u; uniform float t,uK,uA; void main(){ float r=length(u); float a=atan(u.y,u.x)/6.2831853; float w=fwidth(r);
        float band=smoothstep(.70-w,.70,r)*(1.-smoothstep(.77,.77+w,r)); float gap=smoothstep(.10,.14,abs(fract(a*4.+t*.18)-.5)); float glow=exp(-abs(r-.735)*11.)*.45+(1.-smoothstep(.0,.74,r))*.16;
        float o=max(band*gap,glow*step(r,1.)*(1.-smoothstep(.86,1.,r))); gl_FragColor=vec4(vec3(1.35)*uK,o*uA); }`,
    }));
    this.ring.renderOrder = 4;
    this.ring.visible = false;
    this.scene.add(this.ring);
    // 共乘時會一起走的綠色：較小、較淡的光圈
    const mate = this.ring.material.clone();
    mate.uniforms = { t: this.ring.material.uniforms.t, uK: this.ring.material.uniforms.uK, uA: { value: 0.42 } };
    this.mateRings = [0, 1].map(() => { const r = new T.Mesh(this.ring.geometry, mate); r.renderOrder = 4; r.visible = false; this.scene.add(r); return r; });
    this.mates = [];
    // 煙與水蒸氣
    const sg = new T.PlaneGeometry(1, 1);
    const sn = 26;
    const rnd = new Float32Array(sn * 4);
    for (let i = 0; i < sn; i++) rnd.set([i / sn, hash(i), hash(i + 50), hash(i + 90)], i * 4);
    sg.setAttribute('aR', new T.InstancedBufferAttribute(rnd, 4));
    this.smoke = new T.InstancedMesh(sg, new T.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uT: { value: 0 }, uAt: { value: V() }, uNoise: { value: this.A.tex.noise }, uLit: { value: new T.Color() }, uDark: { value: new T.Color() } },
      vertexShader: `attribute vec4 aR; uniform float uT; uniform vec3 uAt; varying vec2 vUv; varying float vA; varying vec3 vR;
        void main(){ float k=fract(aR.x+uT*.075); vUv=uv; vR=aR.yzw; vA=smoothstep(0.,.10,k)*pow(1.-k,1.5);
          vec3 c=uAt+vec3((aR.y-.5)*.9+k*k*3.4+sin(k*5.+aR.z*6.)*.35*k,k*6.4+.1,(aR.z-.5)*.6-k*1.2);
          float s=.8+k*4.2; float r=aR.w*6.28+uT*.12*(aR.y-.5); vec2 p=mat2(cos(r),-sin(r),sin(r),cos(r))*position.xy*s;
          vec4 q=viewMatrix*vec4(c,1.); q.xy+=p; gl_Position=projectionMatrix*q; }`,
      fragmentShader: `varying vec2 vUv; varying float vA; varying vec3 vR; uniform sampler2D uNoise; uniform float uT; uniform vec3 uLit,uDark;
        void main(){ vec2 p=vUv-.5; float r=length(p)*2.; vec2 w=texture2D(uNoise,vUv*.5+vR.xy+uT*.012).rg-.5; float n=texture2D(uNoise,vUv*.42+vR.xy*3.+w*.18+vec2(0.,-uT*.02)).b;
          float d=smoothstep(1.,.15,r+w.x*.5)*smoothstep(.18,.85,n+.28*(1.-r)); float l=clamp(.45+(vUv.y-.5)*.5+(n-.5)*.9,0.,1.);
          gl_FragColor=vec4(mix(uDark,uLit,l),d*vA*.34); }`,
    }), sn);
    this.smoke.frustumCulled = false;
    this.smoke.renderOrder = 6;
    this.scene.add(this.smoke);
    // 雨
    const rn = this.high ? 5200 : 2200;
    const rp = new Float32Array(rn * 6);
    const re = new Float32Array(rn * 2);
    for (let i = 0; i < rn; i++) { const p = [hash(i) * 60, hash(i + 0.31) * 24, hash(i + 0.67) * 56]; rp.set([...p, ...p], i * 6); re.set([0, 1], i * 2); }
    const rg = new T.BufferGeometry();
    rg.setAttribute('position', new T.BufferAttribute(rp, 3));
    rg.setAttribute('aE', new T.BufferAttribute(re, 1));
    this.rain = new T.LineSegments(rg, new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { uT: { value: 0 } },
      vertexShader: `attribute float aE; uniform float uT; varying float vA; void main(){ vec3 p=position; float r=fract(p.x*7.); float v=15.+r*4.; p.y=mod(p.y-uT*v,24.); p.x=mod(p.x+uT*1.6-p.y*.10,60.)-30.; p.z-=30.; p.y+=aE*.62; p.x-=aE*.065; vA=((1.-aE)*.9+.1)*(.45+.95*fract(r*17.)); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      fragmentShader: 'varying float vA; void main(){ gl_FragColor=vec4(vec3(.52,.58,.68)*.17*vA,1.); }',
    }));
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 7;
    this.scene.add(this.rain);
  }

  // ---------------------------------------------------------- 環境
  setSky(name) {
    this.skyName = name;
    const s = this.look = SKIES[name];
    this.night = name === 'night';
    this.sky.set(s);
    this.scene.fog.color.set(s.fog);
    this.scene.fog.near = s.fogNear;
    this.scene.fog.far = s.fogFar;
    this.sun.color.set(s.sun);
    this.sun.intensity = s.sunI;
    this.sun.shadow.intensity = s.sh;
    this.sun.position.set(...s.dir).normalize().multiplyScalar(95).add(this.sun.target.position);
    this.envs[name] ||= this.sky.bakeEnv(this.renderer);
    this.scene.environment = this.envs[name].texture;
    this.scene.environmentIntensity = s.env;
    this.scene.add(this.sky.mesh);
    this.post.setLook(s);
    this.stage.setSky(s);
    this._towers();
    this.rain.visible = this.night;
    const day = name === 'day';
    this.smoke.material.uniforms.uLit.value.set(day ? '#d9dcdd' : name === 'dusk' ? '#d8b9a0' : '#3c4354');
    this.smoke.material.uniforms.uDark.value.set(day ? '#6d7072' : name === 'dusk' ? '#5f5557' : '#12151d');
    const k = 1 / s.exposure;
    this.ring.material.uniforms.uK.value = k * 1.6;
  }

  // 照明燈車的光：從兩側高處對打，人物正面才有光
  _towers() {
    if (!this.L) return;
    const { mats } = this.L;
    const mid = (mats.red.z + mats.green.z) / 2;
    this.spots.forEach((l, i) => {
      const s = i ? -1 : 1;
      l.position.set(s * 17, 19, mid + (i ? 9 : 5));
      l.target.position.set(s * 1.2, 0, mid + 1.2);
      l.intensity = this.look.lamps > 0.9 ? (i ? 1.15 : 1.5) : 0;
    });
  }

  // ---------------------------------------------------------- 版面
  _layout(name) {
    this.layoutName = name;
    const L = this.L = LAYOUTS[name];
    this.stage.layout(name);
    this._towers();
    this.body = name === 'tall' ? 1.12 : 1.05;
    this.smoke.material.uniforms.uAt.value.copy(this.stage.smokeAt);
    this._extras();
    this.fleet.layout();
    if (this.pats) for (const e of this.pats.values()) if (e.mode === 'mat') { this.slotPos(e.p.sev, e.p.slot, e.pos); }
    if (this.crew) for (const c of this.crew.values()) { c.path = []; c.key = ''; }
    return L;
  }

  slotPos(sev, slot, out = V()) {
    const m = this.L.mats[sev];
    const n = m.cols * m.rows;
    const over = Math.floor(slot / n);
    const s = slot % n;
    // 由中央往兩側排，人少時也不會全擠在墊子一角
    const k = s % m.cols;
    const c = Math.floor((m.cols - 1) / 2) + (k % 2 ? 1 : -1) * Math.ceil(k / 2);
    const r = m.rows - 1 - Math.floor(s / m.cols);   // 從靠近救護車的一側排起
    const head = 1.18;                     // 地墊遠端留給區名
    const depth = m.d - head - 0.28;
    return out.set(
      m.x + ((c + 0.5) / m.cols - 0.5) * (m.w - 0.7) - 0.16 + over * 0.5, 0,
      m.z - m.d / 2 + head + ((r + 0.5) / m.rows) * depth + over * 0.35,
    );
  }

  // 惡化後要換到的地墊上，走過去最近的空位
  _nearSlot(p, used) {
    const e = this.pats.get(p.id);
    if (!e || e.mode !== 'mat') return undefined;
    const m = this.L.mats[p.sev];
    let best;
    let bd = 1e9;
    for (let s = 0; s < m.cols * m.rows; s++) {
      if (used.has(s)) continue;
      const d = this.route(e.pos, this.slotPos(p.sev, s)).dist;
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  // 走道路線：地墊內沿欄間直行，地墊之間走橫向與中央走道
  // far：從地墊遠側（靠檢傷站）進出，抬擔架時用，頭朝遠側放下即可，不必在墊上迴轉
  route(a, b, far = false) {
    const { L } = this;
    const inMat = (p) => Object.values(L.mats).find((m) => Math.abs(p.x - m.x) < m.w / 2 + 0.05 && Math.abs(p.z - m.z) < m.d / 2 + 0.05);
    const ma = inMat(a);
    const mb = inMat(b);
    if (ma && ma === mb) return [b.clone()];
    const { side } = L;
    const ends = (p, m) => {
      if (!m) return [{ x: p.x, z: p.z < L.back ? L.back : p.z > L.front ? L.front : [L.back, L.mid, L.front].reduce((u, v) => (Math.abs(v - p.z) < Math.abs(u - p.z) ? v : u)), pts: [] }];
      const cw = (m.w - 0.7) / m.cols;
      const k = Math.round((p.x - (m.x - (m.w - 0.7) / 2)) / cw);
      const lx = m.x - (m.w - 0.7) / 2 + k * cw - 0.02;
      return (m.z < L.mid ? [L.back, L.mid] : [L.mid, L.front]).slice(0, far ? 1 : 2).map((z) => ({ x: lx, z, pts: [V(lx, 0, p.z)] }));
    };
    let best = null;
    for (const u of ends(a, ma)) {
      for (const v of ends(b, mb)) {
        for (const c of u.z === v.z ? [null] : [0, side]) {
          const d = Math.abs(a.x - u.x) + Math.abs(a.z - u.z) + Math.abs(b.x - v.x) + Math.abs(b.z - v.z) + (c === null ? Math.abs(u.x - v.x) : Math.abs(u.x - c) + Math.abs(v.x - c) + Math.abs(u.z - v.z));
          if (!best || d < best.d) best = { d, u, v, c };
        }
      }
    }
    const { u, v, c } = best;
    const out = [...u.pts, V(u.x, 0, u.z)];
    if (c !== null) out.push(V(c, 0, u.z), V(c, 0, v.z));
    out.push(V(v.x, 0, v.z), ...v.pts, b.clone());
    out.enter = mb ? Math.abs(v.z - b.z) + Math.abs(v.x - b.x) : 0;
    out.leave = ma ? Math.abs(u.z - a.z) + Math.abs(u.x - a.x) : 0;
    out.dirIn = mb ? Math.sign(b.z - v.z) : 0;        // 進、出地墊時往 z 的哪一側走
    out.dirOut = ma ? Math.sign(u.z - a.z) : 0;
    out.dist = best.d;
    return out;
  }

  // 抬擔架與傷患的軌道：地墊內走欄間正中，墊外才靠右
  _rail(from, to, far, tail = [], pre = []) {
    const r = this.route(pre[0] || from, to, far);
    const o = new Rail([from, ...pre, ...r, ...tail]);
    o.z0 = r.leave; o.z1 = tail.length ? 0 : r.enter;
    o.enter = r.enter; o.leave = r.leave; o.dirIn = r.dirIn; o.dirOut = r.dirOut;
    return o;
  }

  // 最後一段若會穿過傷患，就從旁邊繞過去
  _skirt(from, path, p) {
    const b = path[path.length - 1];
    const a = path.length > 1 ? path[path.length - 2] : from;
    const dx = b.x - a.x; const dz = b.z - a.z; const L2 = dx * dx + dz * dz;
    if (L2 < 0.09) return path;
    const t = clamp01(((p.x - a.x) * dx + (p.z - a.z) * dz) / L2);
    const nx = a.x + dx * t - p.x; const nz = a.z + dz * t - p.z;
    const d = Math.hypot(nx, nz);
    if (t < 0.05 || t > 0.95 || d > 0.5) return path;
    // 從離落點較近的一側繞行
    const L = Math.sqrt(L2); let ox = -dz / L; let oz = dx / L;
    if (ox * (b.x - p.x) + oz * (b.z - p.z) < 0) { ox = -ox; oz = -oz; }
    path.splice(path.length - 1, 0, V(p.x + ox * 0.78, 0, p.z + oz * 0.78));
    return path;
  }

  // 徒步路線的中間點往右偏，來回的人錯身而過
  _aside(from, pts) {
    const all = [from, ...pts];
    return pts.map((p, i) => {
      const n = all[i + 2];
      if (!n || this._matH(p)) return p;
      const a = all[i];
      const l = Math.hypot(n.x - a.x, n.z - a.z) || 1;
      return V(p.x - ((n.z - a.z) / l) * 0.3, 0, p.z + ((n.x - a.x) / l) * 0.3);
    });
  }

  // 固定崗位的人員與圍觀民眾
  _extras() {
    const { L } = this;
    const wide = this.layoutName === 'wide';
    const list = [];
    const add = (role, x, z, yaw, rest, worn = [], y = 0) => {
      const a = new Agent(role, 200 + list.length * 3.7);
      a.place(x, z, yaw);
      a.rest = rest; a.face = yaw; a.worn = worn; a.y = y;
      a.motion.play(rest, { fade: 0 });
      a.tint = LOOKS.includes(role) ? TINTS[list.length % 8] : WHITE;
      list.push(a);
      return a;
    };
    const [tx, tz] = L.triage;
    const [ox, oz, or] = L.officer;
    this.officer = add('officer', ox + 0.62, oz + 0.15, or, 'write', ['clipboard']);
    add('triage', tx + 0.85, tz - 0.55, -0.7, 'write', ['clipboard']);
    const bk = L.mats.black;
    // 黑區員警：玩家按下「覆蓋」後過去把布單攤開
    this.cop = add('police', bk.x - bk.w / 2 - 0.55, bk.z + 0.5, 0.9, 'folded');
    this.cop.home = this.cop.pos.clone();
    this.cop.job = null;
    list.pop();
    if (wide) {
      add('emt2', 4.0, -10.2, Math.PI - 0.3, 'hips');
      add('fire', -10.6, -6.2, -1.2, 'hips'); add('fire', -10.9, -4.3, -2.0, 'folded');
      add('police', 12.9, 3.4, 1.35, 'hips'); add('police', 13.3, -7.8, 1.2, 'folded');
      add('police', 0.6, -19.0, 0.3, 'radio');
      [[15.6, 4.2, 'p0', 'phone'], [16.3, 3.3, 'p4', 'folded'], [15.5, 2.5, 'p6', 'idle'], [16.6, 0.4, 'p1', 'phone'], [15.7, -0.7, 'p7', 'folded'], [16.4, -1.7, 'p2', 'idle'], [15.4, -3.1, 'p5', 'phone'], [16.4, -4.2, 'p3', 'hips'], [15.7, -7.4, 'p0', 'folded'], [16.2, -9.3, 'p4', 'phone']]
        .forEach(([x, z, r, c], i) => add(r, x, z, -Math.PI / 2 + (hash(i) - 0.5) * 0.5, c, c === 'phone' ? ['phone'] : [], 0.16));
      [[-17.0, 4.9, 'p5', 'folded'], [-17.9, 5.3, 'p2', 'phone'], [-19.1, 5.0, 'p7', 'idle']].forEach(([x, z, r, c], i) => add(r, x, z, 1.3 + i * 0.1, c, c === 'phone' ? ['phone'] : [], 0.16));
    } else {
      add('emt2', 4.0, -12.0, Math.PI - 0.3, 'hips');
      add('fire', 1.6, -16.0, -2.4, 'hips'); add('fire', 0.4, -15.6, 2.8, 'folded');
      add('police', 8.3, -4.0, 1.35, 'folded');
      [[-12.2, -14.8, 'p1', 'phone'], [10.4, -17.2, 'p4', 'folded']].forEach(([x, z, r, c]) => add(r, x, z, x < 0 ? 0.9 : -0.7, c, c === 'phone' ? ['phone'] : []));
    }
    this.extras = list;
    // 兩組搬運小組在地墊左右兩側待命，把惡化的傷患移到隔壁地墊
    this.teams = L.teams.map(([x, z, gx, gz], i) => ({ home: V(x, 0, z), gate: gz ? V(gx, 0, gz) : null, pos: V(x, 0, z), out: Math.sign(x), yaw: 0, flip: false, job: null, rail: null, d: 0, phase: 0, hold: 0, a: new Agent('fire', 401 + i * 2), b: new Agent('fire', 402 + i * 2) }));
  }

  // ---------------------------------------------------------- 每局
  bind(sim, level) {
    this.sim = sim;
    this.level = level;
    this.pats = new Map();
    this.crew = new Map();
    this.pre = [];
    this.returns = [];
    this.moves = [];
    this.mates = [];
    this.selected = null;
    if (level.sky !== this.skyName) this.setSky(level.sky);
    this.fleetMax = level.fleet;
    this._fitted = false;
    this.fleet.reset(sim);
    for (const t of this.teams) { t.job = null; t.rail = null; t.phase = 0; t.hold = 0; t.pos.copy(t.home); }
    sim.findSlot = (p, used) => this._nearSlot(p, used);
    sim.carReady = (car) => this.fleet.ready(car.id);
    this.covers = [];
    this.cop.job = null;
    this.cop.place(this.cop.home.x, this.cop.home.z, 0.9);
    sim.on('cover', ({ p }) => { const e = this.pats.get(p.id); if (e) { e.sheet = 0; this.covers.push(e); } });
    sim.on('arrive', ({ p }) => this._arrive(p))
      .on('worsen', ({ p }) => { const e = this.pats.get(p.id); if (e) { this._dress(e); if (e.mode === 'mat' && !this.moves.includes(e) && !this.teams.some((t) => t.job === e)) this.moves.push(e); } })
      .on('dispatch', ({ p, car, riders }) => {
        this.officer.motion.play('signal', { fade: 0.2, at: 0 });
        this.officer.rest = 'signal';
        const e = this.pats.get(p.id);
        if (e) this.fleet.dispatch(car, e, riders.map((q) => this.pats.get(q.id)).filter(Boolean));
      })
      .on('carRecalled', ({ car }) => this.fleet.recall(car));
  }

  _person(i) {
    // 八種外觀輪流出場，衣色以不同步距輪替：相鄰傷患不會長得一樣
    const role = LOOKS[(i * 3 + Math.floor(i / 8)) % 8];
    return { role, motion: new Motion('idle', hash(i)), size: 0.95 + hash(i + 9) * 0.09, tint: TINTS[(i * 5 + Math.floor(i / 8) * 3) % 8], pos: V(), yaw: 0, y: 0, worn: [] };
  }

  _spawn(sev) {
    this.serial = (this.serial || 0) + 1;
    const n = this.serial;
    const e = { ...this._person(n), n, sev, mode: 'pre', p: null, lift: 0 };
    e.walks = sev === 'green';
    if (!e.walks) e.helpers = [new Agent('fire', n * 2 + 11), new Agent('fire', n * 2 + 12)];
    e.motion.play(e.walks ? 'walk' : 'lie', { fade: 0 });
    return e;
  }

  // 傷情外觀：依檢傷顏色配上不同的處置
  _dress(e) {
    const { sev } = e.p || e;
    const h = NOTES[sev].indexOf(e.p?.note);
    if (h >= 0 || !e.gear) {
      e.gear = ({
        red: [['splint'], [], ['collar', 'bandage'], ['collar'], ['bandage'], ['wrapArm']],
        yellow: [['splint'], ['wrapArm'], ['collar'], ['wrapArm', 'bandage'], [], ['splint']],
        green: [[], ['wrapArm'], ['bandage'], [], ['wrapArm'], []],
      }[sev] || [])[Math.max(0, h)] || [];
      e.pose = {
        red: ['lie', 'pain', 'lie', 'lie', 'pain', 'pain'], yellow: ['recline', 'sit', 'lie', 'sitHead', 'pain', 'recline'],
        green: ['sit', 'standArm', 'sitHead', 'sitHead', 'standArm', 'sit'], black: ['dead'],
      }[sev][Math.max(0, h)];
    } else e.pose = sev === 'black' ? 'dead' : 'lie';       // 惡化：保留原本的固定與包紮，改為平躺
    if (sev === 'green' && e.pose === 'standArm' && e.p && e.p.slot < this.L.mats.green.cols) e.pose = 'sit';   // 前排坐著，才不會擋住後排
    e.worn = e.p ? ['tag', 'tagc', ...(sev === 'red' ? ['oxygen'] : []), ...e.gear] : [];
    e.turn = sev === 'green' ? (hash(e.n * 2.2) - 0.5) * 1.5 : (hash(e.n * 2.2) - 0.5) * 0.16;
  }

  _busRail() {
    const [dx, dz] = this.stage.busDoor;
    const [tx, tz] = this.L.triage;
    const b = this.L.bus;
    return this.layoutName === 'wide'
      ? new Rail([V(b.x - 1.8, 0, b.z - 1), V(b.x - 1.2, 0, b.z - 7.4), V(dx, 0, dz - 3.4), V(tx, 0, tz)])
      : new Rail([V(b.x - 8.6, 0, b.z - 3.4), V(b.x - 7.7, 0, b.z - 0.2), V(b.x - 5.6, 0, b.z + 1.9), V(b.x - 0.8, 0, b.z + 2.9), V(tx - 1.2, 0, tz - 1.4), V(tx, 0, tz)]);
  }

  _arrive(p) {
    const e = this.pre.shift() || this._spawn(p.sev);
    e.p = p;
    e.sev = p.sev;
    e.mode = 'in';
    const [tx, tz] = this.L.triage;
    const from = e.pos.lengthSq() ? e.pos.clone() : V(tx, 0, tz);
    e.goal = this.slotPos(p.sev, p.slot);
    const way = this.route(V(tx, 0, tz), e.goal, !e.walks);
    e.rail = new Rail([from, ...way]);
    e.rail.z1 = way.enter;
    this._dress(e);
    this.pats.set(p.id, e);
  }

  // 抬擔架前進：兩人一前一後，擔架在中間
  _carry(e, dt, v, yaw) {
    e.yaw = angleLerp(e.yaw, yaw, 1 - Math.exp(-dt * 6));
    const s = Math.sin(e.yaw); const c = Math.cos(e.yaw);
    const h = 0.80 * this.body * (1 - ease(e.lift));
    e.y = h + 0.03;
    this.prop('board', e.pos.x, h + 0.02, e.pos.z, e.yaw + (e.flip ? Math.PI : 0), this.body);
    e.helpers.forEach((f, i) => {
      const off = (i ? -1.20 : 1.16) * this.body;
      f.pos.set(e.pos.x + s * off, 0, e.pos.z + c * off);
      f.yaw = f.yaw === undefined || !e.flip ? e.yaw : angleLerp(f.yaw, e.yaw, 1 - Math.exp(-dt * 9));
      f.motion.play(e.lift > 0.02 ? 'kneel' : Math.abs(v) < 0.2 ? 'idle' : i ? 'carryR' : 'carryF', { fade: 0.3 });
      f.motion.update(dt, v, this.body);
      this.draw(f, f.role);
    });
  }

  _updatePatients(dt) {
    const S = this.sim;
    // 還在事故點、即將抵達檢傷站的傷患
    const PRE = 7.5;
    const need = S.queue.filter((q) => q.t - S.t < PRE).length;
    while (this.pre.length < need) this.pre.push(this._spawn(S.queue[this.pre.length].sev));
    let front = 1e9;
    this.pre.forEach((e, i) => {
      const q = S.queue[i];
      if (!q) return;
      e.rail ||= this._busRail();
      const left = Math.max(0.01, q.t - S.t);
      const d0 = e.d ?? e.rail.len * (1 - left / PRE);
      const v = (e.rail.len - d0) / left;
      e.d = Math.max(d0, Math.min(d0 + v * dt, front));
      front = e.d - (e.walks ? 1.1 : 3.1);
      const yaw = e.rail.at(e.d, e.pos, KEEP);
      if (e.walks) { e.yaw = angleLerp(e.yaw, yaw, 1 - Math.exp(-dt * 8)); e.motion.play(v > 2.6 ? 'run' : 'walk'); e.motion.update(dt, v, this.body * e.size); } else { this._carry(e, dt, v, yaw); e.motion.update(dt); }
      this.draw(e, e.role, e.tint);
    });

    for (const [id, e] of this.pats) {
      const { p } = e;
      if (e.mode === 'in') {
        const { rail } = e;
        const settle = e.walks ? 0 : 0.9;
        const left = Math.max(0.01, p.timer - settle);
        e.di ??= 0;
        const v = p.timer > settle ? (rail.len - e.di) / left : 0;
        e.di = Math.min(rail.len, e.di + v * dt);
        const yaw = rail.at(e.di, e.pos, KEEP);
        e.soft = e.walks && v > 0.5;
        if (e.walks) {
          e.yaw = angleLerp(e.yaw, yaw, 1 - Math.exp(-dt * 8));
          e.motion.play(v > 2.6 ? 'run' : 'walk');
          e.motion.update(dt, v, this.body * e.size);
        } else {
          e.lift = p.timer < settle ? 1 - p.timer / settle : 0;
          this._carry(e, dt, v, rail.len - e.di < 1.1 ? 0 : yaw);
          e.motion.play(e.pose === 'recline' ? 'lie' : e.pose, { fade: 0.4 });
          e.motion.update(dt);
        }
        if (p.state !== 'incoming') {
          if (e.helpers) { this.returns.push({ a: [e.helpers[1], e.helpers[0]], pos: e.pos.clone(), yaw: Math.PI, d: 0, rail: null, wait: 0.45, fresh: true }); e.helpers = null; }
          e.mode = 'mat';
          e.soft = false;
          e.lift = 0;
        }
      } else if (e.mode === 'mat') {
        if (p.state === 'left') { e.mode = 'left'; e.agent = null; } else {
          if (!e.moving) e.yaw = angleLerp(e.yaw, e.turn, 1 - Math.exp(-dt * 4));
          e.y += (0.022 - e.y) * (1 - Math.exp(-dt * 6));
          e.motion.play(e.pose, { fade: 0.5 });
          e.motion.update(dt);
          if (p.covered) {
            if (e.sheet > 0.5) e.worn = [];
            if (e.sheet > 0) {
              const { aU } = this.props.sheet.geometry.attributes;
              aU.setX(this.props.sheet.count, ease(e.sheet));
              aU.needsUpdate = true;
              this.prop('sheet', e.pos.x, 0.02, e.pos.z, e.yaw, this.body * e.size);
            }
          }
          if (p.cared && !e.packed && (p.sev === 'red' || (p.sev === 'yellow' && e.n % 2))) this.prop('kit', e.pos.x + 0.52 * this.body, 0.03, e.pos.z + 0.42, 0.5 + (e.n % 5) * 0.4, 0.92);
          if (p.sev === 'red' && p.cared && !e.packed && e.n % 2) this.prop('iv', e.pos.x - 0.52, 0.02, e.pos.z - 0.62, e.n);
        }
      } else if (e.mode === 'left') {
        const goal = V((this.L.half + 13) * (e.pos.x < 0 ? -1 : 1), 0, e.pos.z - 4);
        if (!e.agent) { e.agent = Object.assign(new Agent(e.role, e.n), { pos: e.pos, yaw: e.yaw, size: e.size, motion: e.motion }); e.agent.path = [...this.route(e.pos, V(this.L.side * Math.sign(goal.x), 0, e.pos.z < this.L.mid ? this.L.mid : this.L.front)), goal]; }
        const done = e.agent.walk(dt, 1.7);
        e.yaw = e.agent.yaw;
        e.y *= 0.9;
        if (done) { this._drop(id); continue; }
      } else if (e.mode === 'gone') { this._drop(id); continue; }
      if (e.mode !== 'hidden' && !(p.covered && e.sheet >= 1 && e.mode === 'mat')) this.draw(e, e.role, e.tint);
      this._marker(e);
    }
    this._teams(dt);
    this._police(dt);
  }

  // 放下傷患後，搬運人員抬著空長背板回事故點；另一組專責換墊
  _teams(dt) {
    this.returns = this.returns.filter((r) => {
      if (r.fresh) { r.fresh = false; return true; }     // 這一格已在放下傷患時畫過
      r.wait -= dt;
      r.rail ||= this._rail(r.pos, V(this.L.triage[0] - 0.6, 0, this.L.triage[1]), true, this._busRail().p.slice().reverse().slice(3));
      const v = r.wait > 0 ? 0 : Math.min(2.7, -r.wait * 3);
      r.d += v * dt;
      const yaw = r.rail.at(r.d, r.pos, KEEP);
      const o = { pos: r.pos, yaw: r.yaw, lift: Math.max(0, Math.min(1, r.wait / 0.45)), helpers: r.a, flip: true };
      this._carry(o, dt, v, r.d < 1.0 ? Math.PI : yaw);
      r.yaw = o.yaw;
      return r.d < r.rail.len - 0.1;
    });
    // 由走過去最近的一組接手
    while (this.moves.length) {
      const e = this.moves[0];
      if (e.mode !== 'mat' || e.p.state !== 'mat') { this.moves.shift(); continue; }
      const far = (t) => { const g = this._gate(t); return this.route(g || t.pos, e.pos).dist + (g ? g.distanceTo(t.pos) : 0); };
      const [t] = this.teams.filter((x) => !x.job).sort((x, y) => far(x) - far(y));
      if (!t) break;
      this.moves.shift();
      t.job = e;
      this._go(t, 0, e.pos);
      t.flip = t.rail.dirIn < 0;
    }
    for (const t of this.teams) this._team(t, dt);
  }

  // 左側待命處旁邊停著事故車，要先繞到前方走道
  _gate(t) { return t.gate && t.pos.distanceTo(t.home) < t.gate.distanceTo(t.home) ? t.gate : null; }

  // 小組出發：0 走向傷患、1 抬著傷患、2 回待命處
  _go(t, phase, to) {
    const g = phase === 0 && this._gate(t);
    t.phase = phase;
    t.rail = phase === 2 && t.gate ? this._rail(t.pos, t.gate, false, [to]) : this._rail(t.pos, to, false, [], g ? [g] : []);
    t.d = 0;
    t.hold = phase ? t.hold : 0;
    if (t.rail.dirOut && (t.rail.dirOut < 0) !== t.flip && phase) this._turnAbout(t);     // 面向要走出去的那一側
  }

  _team(t, dt) {
    const e = t.job;
    let v = 0;
    let yaw = t.yaw;
    let lift = 1;
    let back = false;
    if (t.rail && e && (e.mode !== 'mat' || e.p.state !== 'mat')) { e.moving = false; t.job = null; t.hold = 0; this._go(t, 2, t.home); }
    if (t.rail) {
      const r = t.rail;
      lift = 0;
      if (t.hold > 0) { t.hold -= dt; lift = clamp01(1 - Math.abs(t.hold / 0.4 - 1)); } else { v = t.phase === 1 ? 2.9 : 3.4; t.d += v * dt; yaw = r.at(t.d, t.pos, KEEP); }
      // 在地墊上板子維持頭朝遠側：走出去與走進來的方向相反時，改為倒退進去
      const dir = t.d < r.leave ? r.dirOut : r.len - t.d < r.enter ? r.dirIn : 0;
      if (dir) { yaw = t.flip ? Math.PI : 0; back = (dir > 0) === t.flip; }
      if (t.job && t.phase === 1) { e.moving = true; e.pos.copy(t.pos); e.yaw = t.yaw + (t.flip ? Math.PI : 0); e.y = 0.80 * this.body * (1 - lift) + 0.03; }
      if (v && t.d >= r.len) {
        if (t.phase === 0) { t.hold = 0.8; this._go(t, 1, this.slotPos(e.p.sev, e.p.slot)); } else if (t.phase === 1) {
          e.moving = false; e.y = 0.1; t.job = null; t.hold = 0.8;
          if (e.pos.distanceTo(this.slotPos(e.p.sev, e.p.slot)) > 0.3) this.moves.push(e);      // 搬運途中又惡化
          this._go(t, 2, t.home);
        } else { t.rail = null; t.phase = 0; }
      }
    }
    if (t.rail) {
      const o = { pos: t.pos, yaw: t.yaw, lift, helpers: [t.a, t.b], flip: t.flip };
      this._carry(o, dt, back ? -v : v, yaw);
      t.yaw = o.yaw;
      return;
    }
    // 待命：板子放在地上，兩人站在外側看著地墊
    t.yaw = angleLerp(t.yaw, 0, 1 - Math.exp(-dt * 3));
    this.prop('board', t.pos.x, 0.03, t.pos.z, t.yaw, this.body);
    [t.a, t.b].forEach((f, i) => {
      const g = V(t.home.x + t.out * 0.65, 0, t.home.z + (i ? 0.7 : -0.7));
      f.face = -t.out * (Math.PI / 2 + (i ? 0.25 : -0.2));
      f.rest = i ? 'hips' : 'idle';
      f.path = f.pos.distanceTo(g) > 0.2 ? [g] : [];
      f.walk(dt, 1.4);
      this.draw(f, f.role);
    });
  }

  // 員警走到遺體旁蹲下，由腳端往頭端攤開布單
  _police(dt) {
    const c = this.cop;
    if (!c.job && this.covers.length) {
      const e = c.job = this.covers.shift();
      const s = c.pos.x < e.pos.x ? -1 : 1;
      c.path = [V(e.pos.x + s * 0.84 * this.body, 0, e.pos.z + 0.30)];
      c.face = -s * Math.PI / 2;
      c.rest = 'kneel';
      c.t = 0;
    }
    const e = c.job;
    if (e && (e.mode !== 'mat' || e.moving)) { e.sheet = 1; c.job = null; }
    if (c.job && !c.path.length) {
      c.t += dt;
      if (c.t > 0.35) e.sheet = Math.min(1, e.sheet + dt / (this.covers.length ? 0.9 : 1.5));
      if (e.sheet >= 1) { c.job = null; if (!this.covers.length) { c.path = [c.home.clone()]; c.face = 0.9; c.rest = 'folded'; } }
    }
    c.walk(dt, this.covers.length || c.job ? 3.2 : 1.7);
    c.y = this._matH(c.pos);
    this.draw(c, c.role);
  }

  // 兩人原地轉身、前後對調，板子不動
  _turnAbout(t) {
    [t.a, t.b] = [t.b, t.a];
    t.yaw += Math.PI;
    t.flip = !t.flip;
  }

  _drop(id) {
    this.pats.delete(id);
    if (this.selected === id) this.selected = null;
  }

  // 現場救護員：依規則引擎的分派走到傷患身邊
  _updateCrew(dt) {
    const S = this.sim;
    for (const s of S.staff) {
      let c = this.crew.get(s.id);
      if (!c) {
        c = new Agent(s.id % 2 ? 'emt2' : 'emt', s.id * 5 + 1);
        c.on = false;
        c.side = s.id % 2 ? 1 : -1;
        this.crew.set(s.id, c);
      }
      const car = s.carId === null ? null : this.fleet.cars.get(s.carId);
      if (car && car.busy) { c.soft = false; continue; }                 // 上車流程由車隊模組控制
      if (car && car.phase !== 'parked') { c.on = false; continue; }
      if (!s.onScene && !c.on) continue;
      if (!c.on) {
        c.on = true;
        c.key = '';
        if (car) c.place(car.bx + c.side * 0.42, car.rearZ + car.rear * 0.5, car.rear < 0 ? Math.PI : 0); else c.place(this.L.side - 0.35, this.L.mats.yellow.z + (s.id % 4) * 0.85, -Math.PI / 2);
      }
      const list = s.task ? s.task.pids.map((id) => this.pats.get(id)).filter((e) => e && e.mode === 'mat' && !e.moving) : [];
      let v = 3.4;
      if (list.length) {
        // 照顧多人時輪流查看；只有一人時每隔一段時間換一種處置
        const turn = Math.floor(this.time / (list.length > 1 ? 8 : 14) + s.id * 0.37);
        const e = list[turn % list.length];
        const key = `p${e.p.id}:${e.p.slot}:${e.p.sev}:${turn}`;
        if (c.key !== key) {
          c.key = key;
          const acts = e.p.sev === 'red' ? ['c_bvm', 'c_press', 'c_bvm', 'c_vital'] : CARE[e.pose] || CARE.lie;
          c.rest = acts[(e.n + (list.length > 1 ? Math.floor(turn / list.length) : turn)) % acts.length];
          const [ox, oz, ry] = anim.clips[c.rest].spot || [0.78, 0.18, -Math.PI / 2 - 0.2];
          const k = this.body * e.size; const sn = Math.sin(e.yaw) * k; const cs = Math.cos(e.yaw) * k;
          c.at = V(e.pos.x + ox * cs + oz * sn, 0, e.pos.z - ox * sn + oz * cs);
          c.path = this._skirt(c.pos, c.pos.distanceTo(c.at) < 1.6 ? [c.at.clone()] : this._aside(c.pos, this.route(c.pos, c.at)), e.pos);
          c.face = e.yaw + ry;
          c.hold = c.rest === 'c_note' || c.rest === 'write' ? ['clipboard'] : c.rest === 'c_bvm' ? ['bvm'] : [];
        }
      } else if (c.key !== 'idle') {
        c.key = 'idle';
        c.at = null;
        c.hold = [];
        const g = car ? V(car.bx + c.side * 0.5, 0, car.rearZ + car.rear * 0.75) : V(this.L.side - 0.35, 0, this.L.mats.yellow.z + (s.id % 4) * 0.85);
        c.path = this._aside(c.pos, this.route(c.pos, g));
        c.face = car ? (car.rear > 0 ? 0 : Math.PI) - c.side * 0.35 : -Math.PI / 2 + c.side * 0.3;
        c.rest = ['idle', 'hips', 'folded', 'idle'][s.id % 4];
        v = 2.2;
      }
      c.walk(dt, v);
      if (c.at && !c.path.length) c.pos.lerp(c.at, 1 - Math.exp(-dt * 8));
      c.worn = c.path.length ? [] : c.hold || [];
      c.soft = c.vel.length() > 0.5;
      c.y = this._matH(c.pos);
      this.draw(c, c.role);
    }
  }

  _matH(p) {
    for (const m of Object.values(this.L.mats)) if (Math.abs(p.x - m.x) < m.w / 2 && Math.abs(p.z - m.z) < m.d / 2) return 0.02;
    return 0;
  }

  // 畫一個人：本體、身上配件與腳下接觸陰影
  draw(a, role, tint = WHITE) {
    const s = a.size * this.body;
    // 走動時與旁人保持距離：只偏移畫面位置，不影響路線
    let px = 0; let pz = 0;
    if (a.soft) {
      for (const b of this.folk0) {
        if (b.a === a) continue;
        const dx = a.pos.x - b.x; const dz = a.pos.z - b.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.85 && d > 0.001) { const k = ((0.85 - d) / d) * 0.8; px += dx * k - dz * k * 0.35; pz += dz * k + dx * k * 0.35; }
      }
      const l = Math.hypot(px, pz); if (l > 0.6) { px *= 0.6 / l; pz *= 0.6 / l; }
    }
    if (a.soft || a.ox) {
      const k = 1 - Math.exp(-this.dt * 6);
      a.ox = (a.ox || 0) + (px - (a.ox || 0)) * k; a.oz = (a.oz || 0) + (pz - (a.oz || 0)) * k;
      if (!a.soft && Math.abs(a.ox) + Math.abs(a.oz) < 0.004) a.ox = a.oz = 0;
    }
    const X = a.pos.x + (a.ox || 0); const Z = a.pos.z + (a.oz || 0);
    this.folk.push({ a, x: a.pos.x, z: a.pos.z });
    _m.compose(_s.set(X, a.y || 0, Z), _q.setFromAxisAngle(T.Object3D.DEFAULT_UP, a.yaw), V(s, s, s));
    this.troops[role].push(_m, a.motion, tint);
    if (a.worn) for (const w of a.worn) this.troops[w].push(_m, a.motion, w === 'tagc' ? TAG[a.p ? a.p.sev : 'green'] : WHITE);
    const c = a.motion.clip;
    const h = Math.max(0, 1 - (a.y || 0) * 1.4);
    if (h > 0.05) {
      const long = c === 'lie' || c === 'dead' || c === 'pain' || c === 'recline';
      const y = 0.042 + (a.y > 0.1 ? a.y : 0);
      this.shade.put(X, Z, (long ? 1.0 : 0.80) * h, (long ? 2.2 : 0.80) * h, a.yaw, null, y);
      // 貼身的第二層：腳底、膝蓋、臀部與地面接觸處
      if (long) { this.shade.put(X, Z, 0.62 * h, 1.75 * h, a.yaw, null, y); } else {
        const low = c === 'sit' || c === 'sitHead'; const kn = c[0] === 'k' || c === 'cpr' || c[0] === 'c' && c[1] === '_';
        const f = kn ? 0.02 : low ? -0.05 : 0;
        const wd = low ? 0.52 : kn ? 0.50 : 0.46; const dp = low ? 0.70 : kn ? 0.86 : 0.38;
        for (let k = 0; k < 2; k++) this.shade.put(X + Math.sin(a.yaw) * f, Z + Math.cos(a.yaw) * f, wd * h, dp * h, a.yaw, null, y);
      }
    }
  }

  _marker(e) {
    const { p } = e;
    e.mark = null;
    if (e.mode !== 'mat' || this.menuMode || p.state !== 'mat' || e.moving) return;
    if (p.covered || (p.sev === 'green' && p.cared && p.health > 0.98) || this.mk.n >= 48) return;
    const icon = p.sev === 'black' ? 0 : !p.cared ? 1 : p.sev !== 'green' && this.sim.isReady(p) ? 2 : 3;
    const face = icon === 1 ? (p.sev === 'green' ? FACE.leave : FACE.alone) : icon === 2 ? FACE.ready : FACE.treat;
    const i = this.mk.n++;
    const { aData, aRing, aFace, aAt } = this.mk;
    aData.setXYZW(i, p.health, icon, icon === 0 || icon === 3 ? 1 : 0, p.sev === 'black' ? 0 : 1);
    _c.set(p.health < 0.35 ? '#ff4a3c' : p.health < 0.65 ? '#ffc23d' : '#ffffff'); aRing.setXYZ(i, _c.r, _c.g, _c.b);
    aFace.setXYZ(i, face.r, face.g, face.b);
    const since = p.turnedAt === undefined ? 9 : this.sim.t - p.turnedAt;       // 病情突變的當下，圈圈放大閃兩下
    const pulse = (icon === 1 ? 1 + Math.sin(this.time * 7) * 0.09 : 1) * (since < 1.6 ? 1 + 0.45 * Math.abs(Math.sin(since * 3.93)) * (1 - since / 1.6) : 1);
    const up = { lie: 0.40, pain: 0.48, dead: 0.36, recline: 0.98, sit: 1.08, sitHead: 1.06, standArm: 1.86 }[e.pose] || 1.1;
    const px = (this.layoutName === 'tall' ? 33 : Math.max(28, Math.min(40, this.h * 0.040))) * (this.selected === p.id ? 1.25 : 1) * Math.min(1.45, this.near ** -0.35);
    e.mark = { x: e.pos.x, y: up * this.body, z: e.pos.z - (['lie', 'dead', 'pain'].includes(e.pose) ? 0.95 : e.pose === 'recline' ? 0.34 : 0.1), px };
    aAt.setXYZW(i, e.mark.x, e.mark.y, e.mark.z, px * pulse);
  }

  _ambient(dt) {
    for (const a of this.extras) {
      if (a === this.officer && a.motion.clip === 'signal' && a.motion.t > 0.97) { a.rest = 'write'; a.motion.play('write', { fade: 0.35 }); }
      a.motion.update(dt);
      this.draw(a, a.role, a.tint);
    }
    const s = this.look;
    // 夜間光斑：路燈、照明燈車、警示燈
    if (s.lamps > 0) {
      const L = s.lamps;
      for (const [x, z, r] of this.stage.poles) this.pools.put(x + Math.cos(r) * 2.4, z - Math.sin(r) * 2.4, 13, 13, 0, [1.7 * L, 1.15 * L, 0.55 * L]);
    }
    const w = this.skyName === 'day' ? 0.22 : this.skyName === 'dusk' ? 1.3 : 4.5;
    for (const b of this.stage.beacons) for (const [x, z] of b.list) this.pools.put(x, z, 11, 11, 0, b.blue ? [0.08 * w * b.k, 0.26 * w * b.k, 1.1 * w * b.k] : [0.9 * w * b.k, 0.06 * w * b.k, 0.04 * w * b.k]);
  }

  // ---------------------------------------------------------- 選取
  select(pid) { this.selected = pid; }

  screenPos(e) {
    const v = V(e.pos.x, 0.5, e.pos.z).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.w, y: (-v.y * 0.5 + 0.5) * this.h };
  }

  // 圈圈與身體都能點。差不多近時算圈圈的：它浮在最上層，玩家多半是看著它點，才不會選到後排的人
  pick(x, y) {
    const reach = Math.max(28, this.w / 28) * Math.min(2, 1 / this.near);
    let best = null;
    let bd = 1e9;
    for (const [id, e] of this.pats) {
      if (e.p.state !== 'mat' || e.mode !== 'mat') continue;
      const s = this.screenPos(e);
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < reach && d < bd) { bd = d; best = id; }
      if (!e.mark) continue;
      const v = V(e.mark.x, e.mark.y, e.mark.z).project(this.camera);
      const r = Math.hypot((v.x * 0.5 + 0.5) * this.w - x, (-v.y * 0.5 + 0.5) * this.h - e.mark.px / 2 - y);
      if (r < e.mark.px * 0.75 && r * 0.6 <= bd) { bd = r * 0.6; best = id; }
    }
    return best;
  }

  // ---------------------------------------------------------- 鏡頭
  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.w = w;
    this.h = h;
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(w, h, false);
    const W = Math.round(w * this.dpr);
    const H = Math.round(h * this.dpr);
    this.post.setSize(W, H);
    this.stage.U.uRes.value.set(W, H);
    this.markers.material.uniforms.uPx.value.set(2 / w, 2 / h);
    this.camera.aspect = w / h;
    const name = w / h < 0.95 ? 'tall' : 'wide';
    if (name !== this.layoutName) { this._layout(name); this.home(); }       // 手機轉向後場地重排，視角一併回正
    this._fitted = false;
  }

  setInsets(i) { this.insets = i; this._fitted = false; }

  // 看向街景的那一側，以及程度：29 度以內為 0，轉到底為 1
  _side(yaw) { return STREET[this.layoutName][yaw > 0 ? 'left' : 'right']; }

  _street(yaw) { return ease(clamp01((Math.abs(yaw) - FREE) / (this._side(yaw).max - FREE))); }

  // 某個旋轉角度下的俯角：[預設, 最低, 最高]
  _pitches(yaw) {
    const [lo, hi] = PITCH[this.layoutName];
    const { mid, low } = this._side(yaw);
    const k = this._street(yaw);
    return [lerp(this.basePitch, mid - this.flat * 0.07, k), lerp(lo, low, k), hi];
  }

  // 玩家調整視角；yaw 為正是往左看，tilt 是相對於預設俯角的增減
  orbit(yaw, tilt) {
    this.yawGoal = clamp(yaw, -STREET[this.layoutName].right.max, STREET[this.layoutName].left.max);
    const [mid, lo, hi] = this._pitches(this.yawGoal);
    this.tiltGoal = clamp(mid + tilt, lo, hi) - mid;
    this._panTo(this.panGoal);
  }

  home() {
    this.yawGoal = this.tiltGoal = 0;
    this.nearGoal = 1;
    this.panGoal.set(0, 0, 0);
  }

  get turned() { return Math.abs(this.yawGoal) > 0.03 || Math.abs(this.tiltGoal) > 0.03 || this.nearGoal < 0.98; }

  // 縮放到某個比例時的鏡頭：放得越大，畫面中心越接近可視範圍的正中央。
  // 鏡頭靠近東側行道樹時抬高到樹冠以上，畫面才不會被樹葉塞滿
  _view(near, pan) {
    const f = this.fit;
    const dist = f.dist * near;
    const low = lerp(LOWEST, 8.5, clamp01((pan.x + Math.sin(this.yaw) * dist * 0.8 - 8) / 3));
    return { dist, pitch: Math.max(this.pitch, Math.asin(Math.min(0.95, Math.max(0, low - pan.y) / dist))), sx: lerp(f.cx, f.sx, near), sy: lerp(f.cy, f.sy, near) };
  }

  // 穿過螢幕上一點的視線：o 是鏡頭位置（相對於畫面中心），d 是方向
  _ray(x, y, near) {
    const { dist, pitch, sx, sy } = this._view(near, this.panGoal);
    const t = Math.tan(T.MathUtils.degToRad(this.fit.fov) / 2);
    const a = ((x / this.w) * 2 - 1 - sx) * t * (this.w / this.h);
    const b = (1 - (y / this.h) * 2 - sy) * t;
    const [sp, cp, sw, cw] = [Math.sin(pitch), Math.cos(pitch), Math.sin(this.yaw), Math.cos(this.yaw)];
    return { o: V(sw * cp, sp, cw * cp).multiplyScalar(dist), d: V(a * cw - sw * cp - b * sw * sp, b * cp - sp, -a * sw - cw * cp - b * cw * sp) };
  }

  // 平移範圍隨放大倍率增加；全景時固定在正中央。轉到兩側時可以一路移到商家門口，也能往上看招牌
  _panTo({ x, y, z }) {
    const { L, fit } = this;
    const k = 1 - this.nearGoal;
    const r = this._street(this.yawGoal);
    const c = fit ? fit.target.z : 0;
    const wide = lerp(L.half, SHOPS, r);
    const g = this.panGoal.set(clamp(x, -(this.yawGoal > 0 ? wide : L.half) * k, (this.yawGoal > 0 ? L.half : wide) * k), clamp(y, 0, 9 * r * k), clamp(z, (L.far - c - 14 * r) * k, (L.near - c) * k));
    if (!fit || k < 0.02) return;
    // 鏡頭與畫面中心之間不能隔著街角大樓：往街心或往南挪，取移動較少的一邊
    const { dist, pitch } = this._view(this.nearGoal, g);
    const ox = Math.sin(this.yawGoal) * Math.cos(pitch) * dist;
    const oz = Math.cos(this.yawGoal) * Math.cos(pitch) * dist;
    const s = Math.sign(ox);
    const over = s * (g.x + ox) - (SHOPS - 1);
    const lack = CORNER - (c + g.z + oz * (1 - over / Math.abs(ox)));
    if (over > 0 && lack > 0) { if (over < lack) g.x -= s * over; else g.z += lack; }
  }

  // 抓住螢幕上的一點：通常是地面，看向兩側時也可能是商家的立面。之後 zoom() 讓這一點跟著手指走。
  // 接近地平線時改抓近一點的位置，畫面才不會暴衝
  grab(x, y) {
    const { o, d } = this._ray(x, y, this.nearGoal);
    const c = o.add(this.fit.target).add(this.panGoal);
    const wall = ((this.yawGoal > 0 ? -SHOPS : SHOPS) - c.x) / d.x;
    let t = c.y / Math.max(0.2, -d.y);
    const shop = this._street(this.yawGoal) > 0.2 && wall > 0 && wall < c.y / Math.max(1e-3, -d.y) && c.z + d.z * wall < CORNER;
    if (shop) t = wall;
    return { at: c.addScaledVector(d, t), t, near: this.nearGoal, shop };
  }

  zoom(grip, x, y, scale) {
    const near = this.nearGoal = clamp(grip.near / scale, 1 / ZOOM, 1);
    const { o, d } = this._ray(x, y, near);
    const t = grip.shop ? grip.t * near / grip.near : (o.y + this.panGoal.y) / Math.max(0.2, -d.y);
    const p = grip.at.clone().addScaledVector(d, -t).sub(o).sub(this.fit.target);
    if (!grip.shop) p.y = this.panGoal.y;
    this._panTo(p);
  }

  // 放大時選到畫面外的傷患：把畫面移過去
  follow(id) {
    const e = this.pats.get(id);
    if (!e || this.nearGoal > 0.98) return;
    const { x, y } = this.screenPos(e);
    const { top, bottom } = this.insets;
    if (x > 40 && x < this.w - 40 && y > top + 50 && y < this.h - bottom - 30) return;
    this._panTo(V(e.pos.x - this.fit.target.x, 0, e.pos.z - this.fit.target.z));
  }

  _place(dist, yaw, pitch, target) {
    const cp = Math.cos(pitch);
    this.camera.position.set(target.x + Math.sin(yaw) * cp * dist, target.y + Math.sin(pitch) * dist, target.z + Math.cos(yaw) * cp * dist);
    this.camera.lookAt(target);
    this.camera.updateMatrixWorld();
  }

  // 找出讓地墊與停車格剛好填滿可視範圍（扣掉上下介面）的距離
  _fit() {
    const { L } = this;
    const rowB = this.layoutName === 'tall' && this.fleetMax > L.perRow;
    const nearZ = rowB ? L.near + 3.2 : L.near;
    const pts = [];
    for (const x of [-L.half, L.half]) pts.push(V(x, 0, L.far), V(x * 0.8, 1.8, L.far), V(x, 0, nearZ - 1.2), V(x * 0.7, 0, nearZ));
    const bx = (Math.min(this.fleetMax, L.perRow) * L.bayGap) / 2 - 0.3;
    for (const x of [-bx, bx]) pts.push(V(x, 0, L.bayZ + L.nose), V(x, 2.2, L.bayZ));
    const { top, bottom, left, right } = this.insets;
    const safe = { x0: (left / this.w) * 2 - 1, x1: 1 - (right / this.w) * 2, y0: (bottom / this.h) * 2 - 1, y1: 1 - (top / this.h) * 2 };
    const target = V(0, 0, (L.far + nearZ) / 2);
    // 畫面越扁，鏡頭壓得越低，場景才不會縮得太小
    const flat = (this.w - left - right) / Math.max(1, this.h - top - bottom);
    this.basePitch = L.pitch - Math.max(0, Math.min(0.26, (flat - 2) * 0.2));
    this.flat = clamp01(flat - 2);
    const turn = this._street(this.yaw);
    const side = this._side(this.yaw);
    const [mid, low, high] = this._pitches(this.yaw);
    this.pitch = clamp(mid + this.tilt, low, high);
    const fov = this.camera.fov = lerp(FOV, side.fov, turn);
    const q = V();
    const measure = (d, set = pts, yaw = 0) => {
      this.camera.updateProjectionMatrix();
      this._place(d, yaw, this.pitch, target);
      const b = { x0: 9, x1: -9, y0: 9, y1: -9 };
      for (const p of set) {
        q.copy(p).project(this.camera);
        b.x0 = Math.min(b.x0, q.x); b.x1 = Math.max(b.x1, q.x);
        b.y0 = Math.min(b.y0, q.y); b.y1 = Math.max(b.y1, q.y);
      }
      return b;
    };
    const nearest = (set, yaw) => {
      let lo = 12;
      let hi = 160;
      for (let i = 0; i < 22; i++) {
        const mid = (lo + hi) / 2;
        const b = measure(mid, set, yaw);
        if (b.x1 - b.x0 > (safe.x1 - safe.x0) * 0.985 || b.y1 - b.y0 > (safe.y1 - safe.y0) * 0.985) lo = mid; else hi = mid;
      }
      return hi;
    };
    let dist = nearest(pts, 0);
    const box = measure(dist);
    // 左右有餘裕時，把畫面往事故現場一側偏移
    const spare = Math.max(0, (safe.x1 - safe.x0) - (box.x1 - box.x0));
    const bias = L.lean ? Math.min(spare * 0.36, 0.2) : 0;
    let sx = (safe.x0 + safe.x1) / 2 - (box.x0 + box.x1) / 2 + bias;
    let sy = (safe.y0 + safe.y1) / 2 - (box.y0 + box.y1) / 2;
    // 轉動後地墊的角落會往外伸：必要時略為拉遠、平移，四塊地墊才不會被切掉
    if (Math.abs(this.yaw) > 1e-3) {
      const mats = [];
      for (const m of Object.values(L.mats)) for (const i of [-1, 1]) for (const j of [-1, 1]) mats.push(V(m.x + i * m.w / 2, 0, m.z + j * m.d / 2));
      dist = Math.max(dist, nearest(mats, this.yaw));
      const b = measure(dist, mats, this.yaw);
      sx = Math.max(safe.x0 - b.x0, Math.min(safe.x1 - b.x1, sx));
      sy = lerp(Math.max(safe.y0 - b.y0, Math.min(safe.y1 - b.y1, sy)), safe.y0 - b.y0, turn * lerp(side.drop, 1, this.flat));      // 看向街景時地墊移到下方，上方留給店面
    }
    this.fit = { dist, target, sx, sy, fov, cx: (safe.x0 + safe.x1) / 2, cy: (safe.y0 + safe.y1) / 2 };
    this._fitted = true;
  }

  _camera(dt) {
    if (this.debugCam) {          // 檢查畫面用的自由鏡頭
      const { p, t } = this.debugCam;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(...p);
      this.camera.lookAt(...t);
      this.camera.updateMatrixWorld();
      return;
    }
    // 視角改變時重新取景，地墊與停車格才會一直留在可視範圍內
    if (Math.abs(this.tiltGoal - this.tilt) > 1e-4 || Math.abs(this.yawGoal - this.yaw) > 1e-4) {
      const k = 1 - Math.exp(-dt * 7);
      this.tilt += (this.tiltGoal - this.tilt) * k;
      this.yaw += (this.yawGoal - this.yaw) * k;
      this._fitted = false;
    }
    if (!this._fitted) { this._fit(); this._panTo(this.panGoal); }
    const kz = 1 - Math.exp(-dt * 14);
    this.near += (this.nearGoal - this.near) * kz;
    this.pan.lerp(this.panGoal, kz);
    const f = this.fit;
    const v = this._view(this.near, this.pan);
    const want = this.menuMode ? 1 : 0;
    this.menuK = this.menuK === undefined ? want : this.menuK + (want - this.menuK) * (1 - Math.exp(-dt * 2.2));
    const m = ease(this.menuK);
    const M = this.L.menu;
    const sway = Math.sin(this.time * 0.09) * 0.16;
    const yaw = this.yaw * (1 - m) + (M.yaw + sway) * m;
    const pitch = v.pitch * (1 - m) + (M.pitch + Math.sin(this.time * 0.07 + 1) * 0.02) * m;
    const t = V(...M.t).multiplyScalar(m).addScaledVector(f.target, 1 - m).addScaledVector(this.pan, 1 - m);
    const far = v.dist * (1 - m) + M.dist * m;
    this.scene.fog.near = this.look.fogNear + far - 30;
    this.scene.fog.far = this.look.fogFar + far - 30;
    this.camera.fov = lerp(f.fov, FOV, m);
    this.camera.updateProjectionMatrix();
    this._place(far, yaw, pitch, t);
    const e = this.camera.projectionMatrix.elements;
    e[8] -= v.sx * (1 - m) + (M.shift || 0) * m;
    e[9] -= v.sy * (1 - m);
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
  }

  update(dt) {
    this.dt = dt;
    this.folk0 = this.folk || [];
    this.folk = [];
    this.time += dt;
    const t = this.time;
    for (const x of Object.values(this.troops)) x.begin();
    for (const x of Object.values(this.props)) x.count = 0;
    for (const b of this.batches) b.begin();
    this.mk.n = 0;
    this._camera(dt);
    this.stage.update(t);
    this.sky.u.time.value = t;
    this.smoke.material.uniforms.uT.value = t;
    this.rain.material.uniforms.uT.value = t;
    this._ambient(dt);
    if (this.sim) {
      this.fleet.update(dt);
      this._updatePatients(dt);
      this._updateCrew(dt);
    }
    for (const x of Object.values(this.troops)) x.flush();
    for (const x of Object.values(this.props)) { x.visible = x.count > 0; x.instanceMatrix.needsUpdate = true; }
    for (const b of this.batches) b.flush();
    this.markers.count = this.mk.n;
    this.markers.visible = this.mk.n > 0;
    for (const k of ['aData', 'aRing', 'aFace', 'aAt']) this.mk[k].needsUpdate = true;
    const e = this.selected !== null && this.pats ? this.pats.get(this.selected) : null;
    this.ring.visible = !!e && e.p.state === 'mat' && e.mode === 'mat';
    if (this.ring.visible) {
      this.ring.position.set(e.pos.x, 0.05, e.pos.z);
      this.ring.material.uniforms.t.value = t;
      this.ring.scale.setScalar((['lie', 'pain', 'dead', 'recline'].includes(e.pose) ? 1.0 : 0.78) * (1 + Math.sin(t * 5) * 0.025));
    }
    this.mateRings.forEach((r, i) => {
      const m = this.ring.visible && this.pats.get(this.mates[i]);
      r.visible = !!m && m.mode === 'mat' && m.p.state === 'mat';
      if (r.visible) { r.position.set(m.pos.x, 0.05, m.pos.z); r.scale.setScalar(0.6); }
    });
  }

  // 濕地倒影：以路面為鏡面，從地下的對稱視角再畫一次
  _reflect() {
    const on = this.night && !this.noMirror;
    this.stage.U.uReflOn.value = on ? 1 : 0;
    if (!on) return;
    const k = this.high ? 0.5 : 0.33;
    const w = Math.max(64, Math.round(this.w * this.dpr * k));
    const h = Math.max(64, Math.round(this.h * this.dpr * k));
    if (!this.mirror) {
      this.mirror = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter });
      this.mcam = new T.PerspectiveCamera();
      this.stage.U.uRefl.value = this.mirror.texture;
      this.stage.U.uReflM = { value: new T.Matrix4() };
    } else if (this.mirror.width !== w || this.mirror.height !== h) this.mirror.setSize(w, h);
    const c = this.camera;
    const m = this.mcam;
    m.matrixAutoUpdate = false;
    // 以 y=0 為鏡面：位置與朝向都對稱，影像左右相反，於取樣時還原
    const dir = V(0, 0, -1).applyQuaternion(c.quaternion);
    const up = V(0, 1, 0).applyQuaternion(c.quaternion);
    m.position.set(c.position.x, -c.position.y, c.position.z);
    m.up.set(up.x, -up.y, up.z);
    m.lookAt(c.position.x + dir.x, -c.position.y - dir.y, c.position.z + dir.z);
    m.updateMatrix();
    m.updateMatrixWorld(true);
    m.projectionMatrix.copy(c.projectionMatrix);
    m.projectionMatrix.elements[8] *= -1;
    m.projectionMatrixInverse.copy(m.projectionMatrix).invert();
    const hide = [...this.stage.noReflect, ...Object.values(this.stage.matMeshes), ...this.batches.map((b) => b.mesh), this.stage.shade.mesh, this.stage.shadeBox.mesh, this.ring, ...this.mateRings, this.rain];
    const was = hide.map((o) => o.visible);
    hide.forEach((o) => { o.visible = false; });
    this.renderer.setRenderTarget(this.mirror);
    this.renderer.clear();
    this.renderer.render(this.scene, m);
    hide.forEach((o, i) => { o.visible = was[i]; });
    this.renderer.setRenderTarget(null);
  }

  render() {
    this.renderer.info.reset();
    // 陰影貼圖每格只畫一次；手機隔格更新，人車移動不快，看不出差別
    this.tick = (this.tick || 0) + 1;
    const fresh = this.high || this.tick % 2 === 1 || !!this.debugCam;     // 必須是布林值：three 只認 false
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = fresh;
    this._reflect();
    this.renderer.shadowMap.needsUpdate = fresh && !(this.night && !this.noMirror);
    this.post.render(this.scene, this.camera, this.time);
    if (this.markers.visible) {
      this.renderer.autoClear = false;
      this.renderer.render(this.overlay, this.camera);
      this.renderer.autoClear = true;
    }
  }

  // 掉格時逐步降低解析度，維持手機順暢
  tune(ms) {
    // 剛載入時的著色器編譯、分頁在背景時固定 100ms 的節流，都不是效能不足
    if (this.time < 4 || (ms > 94 && ms < 106)) return;
    this.slow = this.slow * 0.96 + Math.min(ms, 160) * 0.04;
    if (this.slow < 42 ||   // 門檻高於 33ms，避免把省電模式的 30fps 上限誤判為掉格
       this.time - (this.lastTune || 0) < 3) return;
    this.lastTune = this.time;
    if (this.dpr > 1.25) { this.dpr = Math.max(1.2, this.dpr - 0.35); this.resize(); } else if (this.night && !this.noMirror) this.noMirror = true; else if (this.high) this.high = false; else if (this.dpr > 0.8) { this.dpr = Math.max(0.8, this.dpr - 0.25); this.resize(); } else if (this.sun.shadow.mapSize.x > 1024) {
      this.sun.shadow.mapSize.set(1024, 1024);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.slow = 16;
  }
}
const _c = new T.Color();

// 覆蓋遺體的布單：依平躺人形起伏，兩側垂到地面並堆出皺褶。顏色存頂點遮蔽。
const SW = 1.24; const SD = 2.20;
function sheetGeo(geos) {
  const nx = 44; const nz = 72;
  const g = new T.PlaneGeometry(SW, SD, nx, nz).rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  const n = p.count;
  // 實際人體表面高度，外擴一格讓布面完整包住
  const raw = heightField(geos, 'dead', SW, SD, nx, nz);
  const hard = raw.slice();
  for (let j = 1; j < nz; j++) for (let i = 1; i < nx; i++) { let m = 0; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) m = Math.max(m, raw[(j + v) * (nx + 1) + i + u]); hard[j * (nx + 1) + i] = m > 0 ? m + 0.012 : 0; }
  let y = hard.slice();
  // 布料被人形撐起、往四周繃緊下垂：反覆取「鄰點平均」與「人形高度」的較大者
  const at = (i, j) => j * (nx + 1) + i;
  for (let k = 0; k < 26; k++) {
    const q = y.slice();
    for (let j = 1; j < nz; j++) for (let i = 1; i < nx; i++) y[at(i, j)] = Math.max(hard[at(i, j)], ((q[at(i - 1, j)] + q[at(i + 1, j)]) * 0.27 + (q[at(i, j - 1)] + q[at(i, j + 1)]) * 0.23) * 0.965);
  }
  for (let k = 0; k < 2; k++) {
    const q = y.slice();
    for (let j = 1; j < nz; j++) for (let i = 1; i < nx; i++) y[at(i, j)] = q[at(i, j)] * 0.4 + (q[at(i - 1, j)] + q[at(i + 1, j)] + q[at(i, j - 1)] + q[at(i, j + 1)]) * 0.15;
  }
  for (let i = 0; i < n; i++) {
    const x = p.getX(i); const z = p.getZ(i);
    const side = Math.abs(x) / (SW / 2);
    const end = Math.abs(z) / (SD / 2);
    // 側邊的放射狀褶：越靠地面越明顯，頻率不規則
    const s = z * 7.1 + Math.sin(z * 3.3 + (x > 0 ? 1.7 : 0)) * 1.9;
    const amp = Math.max(0, side - 0.45) * 1.5;
    const fold = (Math.pow(0.5 + 0.5 * Math.sin(s * 1.6), 2.2) * 0.050 + Math.pow(0.5 + 0.5 * Math.sin(s * 3.1 + 1), 3) * 0.022) * amp;
    const tail = Math.max(0, end - 0.86) * 5 * Math.pow(0.5 + 0.5 * Math.sin(x * 15 + z * 2), 2) * 0.030;
    const pull = Math.sin(x * 9 + z * 5.2 + Math.sin(z * 4) * 1.4) * 0.0045 + Math.sin(z * 17 - x * 6) * 0.0025;
    p.setY(i, Math.max(0.008, y[i] + 0.012 + fold + tail + pull));
    p.setX(i, x * (1 - 0.055 * side * side * (1 + Math.sin(s * 0.8))));
    p.setZ(i, z + Math.max(0, end - 0.8) * Math.sin(x * 4.1 + 0.6) * 0.18);
  }
  g.computeVertexNormals();
  // 遮蔽：低於周圍平均高度的地方較暗
  const col = new Float32Array(n * 3);
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    let m = 0; let c = 0;
    for (let b = -3; b <= 3; b++) for (let a_ = -3; a_ <= 3; a_++) { const u = i + a_; const v = j + b; if (u < 0 || v < 0 || u > nx || v > nz) continue; m += p.getY(at(u, v)); c++; }
    const o = Math.max(0.52, Math.min(1.04, 1 - (m / c - p.getY(at(i, j))) * 9));
    col.set([o, o, o], at(i, j) * 3);
  }
  g.setAttribute('color', new T.BufferAttribute(col, 3));
  g.setAttribute('aU', new T.InstancedBufferAttribute(new Float32Array(14).fill(1), 1).setUsage(T.DynamicDrawUsage));
  return g;
}
// aU：由腳端攤到頭端的比例；還沒攤開的部分捲在前緣
function sheetPatch(sh) {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aU;')
    .replace('#include <begin_vertex>', `vec3 transformed=position;
      { float zf=mix(${(SD / 2 + 0.1).toFixed(2)},${(-SD / 2 - 0.25).toFixed(2)},aU); float over=zf-transformed.z;
        float r=.045+.030*clamp(zf+.9,0.,1.6); float lead=smoothstep(.34,0.,-over);
        transformed.y+=lead*r*1.1*step(aU,.995);
        if(over>0.){ float a=min(over/r,18.); float rr=r*(1.-a*.022); transformed.z=zf-sin(a)*rr; transformed.y=max(transformed.y,.05)*.0+r*1.3+.20*smoothstep(1.0,.4,abs(zf+.1))+(1.-cos(a))*rr*.9; } }`);
}
