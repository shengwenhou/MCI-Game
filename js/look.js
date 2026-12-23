// 畫面風格：天空與環境光、材質共用修補、後製（泛光、色調、暗角）。
import T from './three.js';

// 三種時段。dir 為太陽（夜間為照明燈車）方向；色彩為線性空間前的 sRGB 值
export const SKIES = {
  day: {
    top: '#2f6fc0', horizon: '#c9dcea', ground: '#6b6a66', glow: '#fff1d6', glowI: 0.55, cloud: 0.62, cloudCol: '#ffffff', cloudDark: '#a9b6c4',
    dir: [-0.42, 0.86, 0.56], sun: '#fff0d9', sunI: 3.7, env: 1.18, fog: '#bfd2de', fogNear: 55, fogFar: 240,
    exposure: 1.04, lamps: 0, windows: 0.10, signs: 0.12, wet: 0, bloom: 0.05, tint: [1.0, 1.0, 1.0], sat: 1.03, con: 1.03, sh: 0.86,
  },
  dusk: {
    top: '#6d8cb8', horizon: '#f3d2ae', ground: '#746a60', glow: '#ffa860', glowI: 1.1, cloud: 0.58, cloudCol: '#ffd3ab', cloudDark: '#93908f',
    dir: [0.40, 0.46, -0.79], sun: '#ffd3a6', sunI: 4.1, env: 1.3, fog: '#dcbd9f', fogNear: 45, fogFar: 210,
    exposure: 1.42, lamps: 0.45, windows: 0.8, signs: 0.9, wet: 0, bloom: 0.07, tint: [1.0, 1.0, 0.99], sat: 1.02, con: 1.04, sh: 0.86,
  },
  night: {
    top: '#0a1124', horizon: '#2b3348', ground: '#15171c', glow: '#54618a', glowI: 0.10, cloud: 0.85, cloudCol: '#3b4562', cloudDark: '#12182a',
    dir: [0.34, 0.80, -0.46], sun: '#c3cfe6', sunI: 1.35, env: 0.46, fog: '#1b2233', fogNear: 30, fogFar: 150,
    exposure: 1.55, lamps: 1.0, windows: 1.5, signs: 1.7, wet: 1, bloom: 0.13, tint: [1.0, 1.0, 1.02], sat: 1.02, con: 1.05, sh: 0.82,
  },
};

const FS_V = 'varying vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }';
const tri = new T.BufferGeometry();
tri.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const pass = (fragmentShader, uniforms, extra = {}) => {
  const m = new T.Mesh(tri, new T.ShaderMaterial({ vertexShader: FS_V, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra }));
  m.frustumCulled = false;
  return m;
};

// ------------------------------------------------------------ 後製
export class Post {
  constructor(renderer, { samples = 4, levels = 5 } = {}) {
    this.r = renderer;
    this.cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.samples = samples;
    const opt = { type: T.HalfFloatType, format: T.RGBAFormat, minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: false };
    this.main = new T.WebGLRenderTarget(8, 8, { ...opt, depthBuffer: true, samples });
    this.mips = Array.from({ length: levels }, () => new T.WebGLRenderTarget(4, 4, opt));
    this.pre = pass(`varying vec2 vUv; uniform sampler2D tex; uniform vec2 px;
      vec3 s(vec2 o){ vec3 c=min(texture2D(tex,vUv+o*px).rgb,vec3(12.)); float l=max(c.r,max(c.g,c.b)); return c*smoothstep(1.15,2.6,l)/(1.+l*.12); }
      void main(){ gl_FragColor=vec4((s(vec2(-1.,-1.))+s(vec2(1.,-1.))+s(vec2(-1.,1.))+s(vec2(1.,1.)))*.25,1.); }`, { tex: { value: null }, px: { value: new T.Vector2() } });
    this.down = pass(`varying vec2 vUv; uniform sampler2D tex; uniform vec2 px;
      void main(){ vec3 c=texture2D(tex,vUv).rgb*.25;
      for(int i=0;i<4;i++){ vec2 o=vec2(i==0||i==3?-1.:1.,i<2?-1.:1.); c+=texture2D(tex,vUv+o*px*1.1).rgb*.125; c+=texture2D(tex,vUv+vec2(i<2?o.x*2.:0.,i<2?0.:(i==2?2.:-2.))*px).rgb*.0625; }
      gl_FragColor=vec4(c,1.); }`, { tex: { value: null }, px: { value: new T.Vector2() } });
    this.up = pass(`varying vec2 vUv; uniform sampler2D tex; uniform vec2 px; uniform float k;
      void main(){ vec3 c=texture2D(tex,vUv).rgb*4.;
      c+=(texture2D(tex,vUv+vec2(px.x,0.)).rgb+texture2D(tex,vUv-vec2(px.x,0.)).rgb+texture2D(tex,vUv+vec2(0.,px.y)).rgb+texture2D(tex,vUv-vec2(0.,px.y)).rgb)*2.;
      c+=texture2D(tex,vUv+px).rgb+texture2D(tex,vUv-px).rgb+texture2D(tex,vUv+vec2(px.x,-px.y)).rgb+texture2D(tex,vUv+vec2(-px.x,px.y)).rgb;
      gl_FragColor=vec4(c/16.*k,1.); }`, { tex: { value: null }, px: { value: new T.Vector2() }, k: { value: 1 } }, { blending: T.AdditiveBlending, transparent: true });
    this.final = pass(`varying vec2 vUv; uniform sampler2D tex, glow; uniform float bloom, sat, con, vig, time, dim; uniform vec3 tint;
      #include <tonemapping_pars_fragment>
      float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233))+time)*43758.5453); }
      void main(){
        vec3 c=texture2D(tex,vUv).rgb; vec3 b=texture2D(glow,vUv).rgb;
        c=c+b*bloom; c*=tint;
        c=NeutralToneMapping(c);
        float l=dot(c,vec3(.2126,.7152,.0722));
        c=max(vec3(0.),mix(vec3(l),c,sat));
        c=pow(c/.18,vec3(con))*.18*.97;
        vec2 q=vUv-.5; c*=1.-vig*smoothstep(.10,.62,dot(q,q)*1.35);
        c*=dim;
        c=mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c));
        c+=(h(gl_FragCoord.xy)-.5)/255.;
        gl_FragColor=vec4(c,1.); }`, {
      tex: { value: null }, glow: { value: null }, bloom: { value: 0.06 }, sat: { value: 1.2 }, con: { value: 1.1 }, vig: { value: 0.30 },
      time: { value: 0 }, dim: { value: 1 }, tint: { value: new T.Color(1, 1, 1) }, toneMappingExposure: { value: 1 },
    });
  }

  setSize(w, h) {
    this.main.setSize(w, h);
    this.mips.forEach((m, i) => m.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
  }

  setLook(s) {
    const u = this.final.material.uniforms;
    u.toneMappingExposure.value = s.exposure;
    u.sat.value = s.sat;
    u.con.value = s.con;
    u.tint.value.setRGB(...s.tint);
    u.bloom.value = s.bloom;
  }

  _blit(q, tex, src, dst, k) {
    const u = q.material.uniforms;
    u.tex.value = tex;
    u.px.value.set(1 / src.width, 1 / src.height);
    if (k !== undefined) u.k.value = k;
    this.r.setRenderTarget(dst);
    this.r.render(q, this.cam);
  }

  render(scene, camera, time) {
    const { r, mips } = this;
    r.setRenderTarget(this.main);
    r.clear();
    r.render(scene, camera);
    r.autoClear = false;
    this._blit(this.pre, this.main.texture, this.main, mips[0]);
    for (let i = 1; i < mips.length; i++) this._blit(this.down, mips[i - 1].texture, mips[i - 1], mips[i]);
    for (let i = mips.length - 1; i > 0; i--) this._blit(this.up, mips[i].texture, mips[i], mips[i - 1], 0.9);
    const u = this.final.material.uniforms;
    u.tex.value = this.main.texture;
    u.glow.value = mips[0].texture;
    u.time.value = time % 10;
    r.setRenderTarget(null);
    r.render(this.final, this.cam);
    r.autoClear = true;
  }
}

// ------------------------------------------------------------ 天空
export class Sky {
  constructor(noise) {
    const c = () => ({ value: new T.Color() });
    this.u = {
      top: c(), horizon: c(), ground: c(), glow: c(), cloudCol: c(), cloudDark: c(), glowI: { value: 1 }, cloud: { value: 0.5 },
      sun: { value: new T.Vector3(0, 1, 0) }, noise: { value: noise }, time: { value: 0 }, env: { value: 0 }, win: { value: 0 },
    };
    this.mesh = new T.Mesh(new T.SphereGeometry(300, 40, 24), new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false, fog: false, uniforms: this.u,
      vertexShader: 'varying vec3 p; void main(){ p=position; vec4 q=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=q.xyww; }',
      fragmentShader: `varying vec3 p; uniform vec3 top,horizon,ground,glow,cloudCol,cloudDark,sun; uniform float glowI,cloud,time,env,win; uniform sampler2D noise;
        void main(){
          vec3 d=normalize(p); float h=max(d.y,0.); float s=max(dot(d,sun),0.);
          vec3 c=mix(horizon,top,1.-pow(1.-min(1.,h*1.5),2.2));
          c+=glow*glowI*(pow(s,6.)*.35*(1.-h*.6)+pow(s,48.)*.8);
          vec2 uv=d.xz/(d.y+.16)*.16; vec2 w=vec2(time*.0016,time*.0006);
          float n=texture2D(noise,uv+w).r*.62+texture2D(noise,uv*2.7-w*1.4).r*.26+texture2D(noise,uv*7.1+w).g*.12;
          float a=smoothstep(1.-cloud,1.18-cloud*.72,n)*smoothstep(.02,.22,d.y);
          float n2=texture2D(noise,uv+w+sun.xz*.035).r;
          vec3 cc=mix(cloudCol,cloudDark,clamp(.35+(n2-.45)*1.6+(n-.55)*.9,0.,1.))+glow*glowI*pow(s,5.)*.35;
          c=mix(c,cc,a*.88);
          if(env>.5){       // 供反射用：地平線附近以街屋剪影與地面填補
            float az=atan(d.x,d.z); float roof=.20+.10*fract(sin(floor(az*7.)*91.7)*43758.);
            float street=smoothstep(.0,.35,abs(sin(az)));
            vec3 wall=mix(ground*1.35,horizon*.55,.35); float g=step(.55,fract(az*22.))*step(.45,fract(d.y*26.));
            wall=mix(wall,vec3(1.,.72,.42)*win,g*.55*step(.4,fract(sin(floor(az*22.)*17.+floor(d.y*26.)*7.)*4375.)));
            c=mix(c,wall,step(d.y,roof*street));
            c=mix(ground,c,smoothstep(-.02,.02,d.y));
          }
          c=mix(horizon,c,smoothstep(-.05,.04,max(d.y,env-1.+d.y)));
          gl_FragColor=vec4(c,1.);
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
  }

  set(s) {
    for (const k of ['top', 'horizon', 'ground', 'glow', 'cloudCol', 'cloudDark']) this.u[k].value.set(s[k]);
    this.u.glowI.value = s.glowI;
    this.u.cloud.value = s.cloud;
    this.u.sun.value.set(...s.dir).normalize();
    this.u.win.value = s.windows;
  }

  bakeEnv(renderer) {
    const pm = new T.PMREMGenerator(renderer);
    const sc = new T.Scene();
    const parent = this.mesh.parent;
    this.u.env.value = 1;
    sc.add(this.mesh);
    const rt = pm.fromScene(sc, 0.01, 1, 400);
    this.u.env.value = 0;
    if (parent) parent.add(this.mesh);
    pm.dispose();
    return rt;
  }
}

// ------------------------------------------------------------ 共用材質
// 頂點色材質：RGB 以 sRGB 儲存，A 為粗糙度
export function solidPatch(s) {
  s.fragmentShader = s.fragmentShader
    .replace('#include <color_fragment>', 'diffuseColor.rgb*=pow(clamp(vColor.rgb,0.,1.),vec3(2.2));')
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(roughness*vColor.a,.08,1.);');
}
// 車體烤漆與車窗：貼圖中又黑又光滑的部分就是玻璃，提高反射率才看得到天空與街屋倒影
export function carPatch(s) {
  s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_fragment>', `
    float gGlass=smoothstep(.13,.08,roughnessFactor)*(1.-smoothstep(.012,.03,max(diffuseColor.r,max(diffuseColor.g,diffuseColor.b))))*(1.-metalnessFactor);
    #include <lights_physical_fragment>
    material.specularColor=mix(material.specularColor,vec3(.17,.185,.20),gGlass);
    material.specularF90=1.;`);
}
export function solidMat(opt = {}) {
  const m = new T.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 1, ...opt });
  m.onBeforeCompile = solidPatch;
  m.customProgramCacheKey = () => 'solid';
  return m;
}

const cv = (w, h, draw) => {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  return c;
};
export function canvasTex(w, h, draw, { srgb = true, flipY = true } = {}) {
  const t = new T.CanvasTexture(cv(w, h, draw));
  if (srgb) t.colorSpace = T.SRGBColorSpace;
  t.flipY = flipY;
  t.anisotropy = 8;
  return t;
}

// 柔邊圓點與矩形：接觸陰影、光斑共用
export const softTex = canvasTex(128, 128, (g) => {
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let i = 0; i <= 10; i++) { const k = i / 10; r.addColorStop(k, `rgba(255,255,255,${(1 - k) ** 2 * (1 + 2 * k)})`); }
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
}, { srgb: false });
export const boxTex = canvasTex(128, 256, (g, w, h) => {
  const im = g.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = Math.max(0, Math.abs(x - w / 2 + 0.5) - w * 0.29) / (w * 0.21);
      const dy = Math.max(0, Math.abs(y - h / 2 + 0.5) - h * 0.38) / (h * 0.12);
      const d = Math.min(1, Math.hypot(dx, dy));
      const i = (y * w + x) * 4;
      im.data[i] = im.data[i + 1] = im.data[i + 2] = 255;
      im.data[i + 3] = 255 * (1 - d * d * (3 - 2 * d));
    }
  }
  g.putImageData(im, 0, 0);
}, { srgb: false });

export const beamTex = canvasTex(128, 256, (g, w, h) => {
  const im = g.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = 1 - y / h;                       // 0 為車頭、1 為遠端
      let v = 0;
      for (const s of [-0.17, 0.17]) { const u = (x / w - 0.5 - s * (0.55 + d * 0.5)) / (0.07 + d * 0.26); v += Math.exp(-u * u * 1.6); }
      const fall = Math.min(1, d * 9) * (1 - d) ** 1.7;
      const i = (y * w + x) * 4;
      im.data[i] = im.data[i + 1] = im.data[i + 2] = 255;
      im.data[i + 3] = Math.min(255, 190 * v * fall);
    }
  }
  g.putImageData(im, 0, 0);
}, { srgb: false });

// 貼地面片的批次：接觸陰影（黑），或光斑（以乘法加亮地面，標線與花紋都會保留）
export class Decals {
  constructor(tex, cap, { add = false, opacity = 1, order = 1, y = 0.012 } = {}) {
    const g = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.mesh = new T.InstancedMesh(g, new T.MeshBasicMaterial({
      map: tex, transparent: true, depthWrite: false, opacity, color: add ? '#fff' : '#000', blending: add ? T.CustomBlending : T.NormalBlending, blendSrc: T.DstColorFactor, blendDst: T.OneFactor,
      fog: !add,
    }), cap);
    if (add) this.mesh.material.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', 'gl_FragColor=vec4(outgoingLight*diffuseColor.a,1.);'); };
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    if (add) this.mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(T.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.add = add;
    this.y = y;
    this.cap = cap;
    this.n = 0;
    this.m = new T.Matrix4();
    this.q = new T.Quaternion();
    this.p = new T.Vector3();
    this.s = new T.Vector3();
  }

  begin() { this.n = 0; }

  put(x, z, w, d, ry = 0, color = null, y = this.y) {
    if (this.n >= this.cap) return;
    this.q.setFromAxisAngle(T.Object3D.DEFAULT_UP, ry);
    this.mesh.setMatrixAt(this.n, this.m.compose(this.p.set(x, y, z), this.q, this.s.set(w, 1, d)));
    if (this.add) this.mesh.instanceColor.setXYZ(this.n, color[0], color[1], color[2]);
    this.n++;
  }

  flush() {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.add) this.mesh.instanceColor.needsUpdate = true;
  }
}
