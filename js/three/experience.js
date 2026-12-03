// Stickybuns Cafe — immersive opening experience.
// An original, conceptual tropical café scene: a dry landscaped channel fills with water,
// the water travels to a reflecting pool and the café architecture rises as it passes.
// This is NOT a representation of the real café premises.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const easeOutBack = (x) => { const c1 = 1.4, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp01 = (x) => Math.min(1, Math.max(0, x));

export function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch { return false; }
}

const WATER_VERT = /* glsl */`
  varying vec2 vUv; varying vec3 vWorld;
  void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

const WATER_FRAG = /* glsl */`
  uniform float uTime; uniform float uFlow; uniform vec3 uSun; uniform vec3 uSky; uniform vec3 uHorizon;
  uniform vec3 uDeep; uniform vec3 uShallow; uniform float uLengthScale;
  varying vec2 vUv; varying vec3 vWorld;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
  float noise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),u.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x), u.y); }
  float height(vec2 p){
    float t = uTime;
    float h = 0.0;
    h += sin(p.y*1.7 + t*2.4) * 0.08;
    h += sin(p.y*3.1 - p.x*1.3 + t*3.2) * 0.05;
    h += (noise(p*2.2 + vec2(0.0, t*1.6)) - 0.5) * 0.18;
    h += (noise(p*6.0 + vec2(t*0.7, t*2.8)) - 0.5) * 0.06;
    return h;
  }
  void main(){
    // Leading edge: a soft tongue of water, ahead in the middle, wobbling as it advances.
    float across = abs(vUv.y - 0.5) * 2.0;
    float front = uFlow + 0.006 * (1.0 - across*across) + 0.003 * sin(vUv.y*14.0 + uTime*4.0);
    float d = vUv.x - front;
    if (d > 0.0) discard;

    vec2 p = vec2(vUv.y * 3.0, vUv.x * uLengthScale);
    float e = 0.04;
    float hx = height(p + vec2(e,0.0)) - height(p - vec2(e,0.0));
    float hz = height(p + vec2(0.0,e)) - height(p - vec2(0.0,e));
    vec3 N = normalize(vec3(-hx*2.2, 1.0, -hz*2.2));
    vec3 V = normalize(cameraPosition - vWorld);
    float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    vec3 R = reflect(-V, N);
    vec3 refl = mix(uHorizon, uSky, smoothstep(-0.05, 0.6, R.y));
    vec3 base = mix(uShallow, uDeep, smoothstep(0.0, 1.0, 1.0 - across*0.6));
    vec3 col = mix(base, refl, 0.25 + 0.65*fres);
    vec3 H = normalize(normalize(uSun) + V);
    col += vec3(1.0,0.93,0.78) * pow(max(dot(N,H),0.0), 180.0) * 1.6;

    float foamFront = smoothstep(-0.018, 0.0, d);
    float foamEdge = smoothstep(0.86, 1.0, across) * (0.35 + 0.4*noise(p*5.0 + uTime));
    float foam = clamp(foamFront * (0.6 + 0.4*noise(p*8.0 + uTime*3.0)) + foamEdge, 0.0, 1.0);
    col = mix(col, vec3(0.96,0.95,0.9), foam*0.85);
    float alpha = mix(0.86, 0.97, fres) ;
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export class CafeExperience {
  constructor(canvas, { quality = 'high', reducedMotion = false, onProgress } = {}) {
    this.canvas = canvas;
    this.quality = quality;
    this.reducedMotion = reducedMotion;
    this.onProgress = onProgress || (() => {});
    this.progress = 0;        // 0 → 1 channel flow, 1 → 1.35 pool fill + café reveal
    this.scroll = 0;          // 0 → 1 camera journey after intro
    this.mode = 'intro';      // 'intro' | 'explore'
    this.running = false;
    this.revealables = [];
    this.clock = new THREE.Clock();
    this.pointer = new THREE.Vector2();
    this._build();
  }

  _build() {
    const low = this.quality === 'low';
    this.onProgress(0.1, 'Preparing the scene');
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: !low, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio, low ? 1.25 : 1.75));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = !low;
    r.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = this.scene = new THREE.Scene();
    const sky = new THREE.Color('#f3d9b1'), skyTop = new THREE.Color('#9fc4cf');
    scene.fog = new THREE.Fog('#efd7b4', 60, 190);
    scene.background = this._skyTexture(skyTop, sky);
    const pmrem = new THREE.PMREMGenerator(r);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.55;

    this.camera = new THREE.PerspectiveCamera(48, 1, 0.1, 400);

    // Light: low tropical afternoon sun.
    const sunDir = new THREE.Vector3(-0.55, 0.62, 0.55).normalize();
    const sun = new THREE.DirectionalLight('#ffe2b8', 2.6);
    sun.position.copy(sunDir).multiplyScalar(80);
    sun.castShadow = !low;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 200 });
    sun.shadow.bias = -0.0004;
    scene.add(sun);
    scene.add(new THREE.HemisphereLight('#cfe6ee', '#6b5236', 0.9));

    this.onProgress(0.3, 'Shaping the landscape');
    this._buildGround();
    this._buildChannel(sunDir, skyTop, sky);
    this.onProgress(0.55, 'Raising the café');
    this._buildCafe();
    this._buildSeating();
    this.onProgress(0.75, 'Planting the garden');
    this._buildGarden();
    this._buildCameraPaths();
    this.onProgress(0.95, 'Almost ready');
    this.resize();
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
    this._onPointer = (e) => { if (this.reducedMotion) return; this.pointer.set(e.clientX / innerWidth - 0.5, e.clientY / innerHeight - 0.5); };
    window.addEventListener('pointermove', this._onPointer, { passive: true });
  }

  _skyTexture(top, bottom) {
    const c = document.createElement('canvas'); c.width = 4; c.height = 256;
    const g = c.getContext('2d'); const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#' + top.getHexString()); grad.addColorStop(0.62, '#' + bottom.getHexString()); grad.addColorStop(1, '#e9c99a');
    g.fillStyle = grad; g.fillRect(0, 0, 4, 256);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }

  _mat(color, opts = {}) { return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...opts }); }

  _buildGround() {
    const g = new THREE.PlaneGeometry(320, 320, 120, 120);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const dist = Math.hypot(x * 0.8, z - 10);
      const h = dist < 34 ? 0 : (Math.sin(x * 0.05) * Math.cos(z * 0.04) * 2.2 + Math.sin(x * 0.13 + z * 0.07)) * smooth(34, 70, dist);
      pos.setY(i, h - 0.02);
    }
    g.computeVertexNormals();
    const ground = new THREE.Mesh(g, this._mat('#7c8a4f', { roughness: 1 }));
    ground.receiveShadow = true;
    this.scene.add(ground);
    // Stone terrace around the pool and café, with an opening for the pool and the channel's last stretch.
    const outer = new THREE.Shape();
    outer.moveTo(-17, 9); outer.lineTo(17, 9); outer.lineTo(17, -21); outer.lineTo(-17, -21); outer.closePath();
    const hole = new THREE.Path();
    // Pool (with rim) spans x ±8.6, z -6.4..5.8; channel enters at x ±2.7 from z 5.8 to 9.
    hole.moveTo(-8.6, 5.8); hole.lineTo(-2.7, 5.8); hole.lineTo(-2.7, 9.01); hole.lineTo(2.7, 9.01); hole.lineTo(2.7, 5.8);
    hole.lineTo(8.6, 5.8); hole.lineTo(8.6, -6.4); hole.lineTo(-8.6, -6.4); hole.closePath();
    outer.holes.push(hole);
    const tg = new THREE.ExtrudeGeometry(outer, { depth: 0.3, bevelEnabled: false });
    tg.rotateX(Math.PI / 2); // shape y → world z, extrusion goes downward
    tg.computeVertexNormals();
    const terrace = new THREE.Mesh(tg, this._mat('#d9c7a6', { roughness: 0.9, side: THREE.DoubleSide }));
    terrace.position.y = 0.15;
    terrace.receiveShadow = true;
    this.scene.add(terrace);
  }

  _ribbon(points, a, b, y, uvScale = 1) {
    const n = points.length, verts = [], uvs = [], idx = [];
    for (let i = 0; i < n; i++) {
      const p = points[i], q = points[Math.min(n - 1, i + 1)], o = points[Math.max(0, i - 1)];
      const t = new THREE.Vector3().subVectors(q, o).normalize();
      const nrm = new THREE.Vector3(-t.z, 0, t.x);
      const L = p.clone().addScaledVector(nrm, a), R = p.clone().addScaledVector(nrm, b);
      verts.push(L.x, y, L.z, R.x, y, R.z);
      uvs.push((i / (n - 1)) * uvScale, 0, (i / (n - 1)) * uvScale, 1);
      if (i < n - 1) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
  }

  _wall(points, off, y0, y1) {
    const n = points.length, verts = [], idx = [];
    for (let i = 0; i < n; i++) {
      const p = points[i], q = points[Math.min(n - 1, i + 1)], o = points[Math.max(0, i - 1)];
      const t = new THREE.Vector3().subVectors(q, o).normalize();
      const P = p.clone().addScaledVector(new THREE.Vector3(-t.z, 0, t.x), off);
      verts.push(P.x, y0, P.z, P.x, y1, P.z);
      if (i < n - 1) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
  }

  _buildChannel(sunDir, skyTop, sky) {
    this.curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-6, 0, 92), new THREE.Vector3(4, 0, 72), new THREE.Vector3(-5, 0, 52),
      new THREE.Vector3(5, 0, 32), new THREE.Vector3(-2, 0, 16), new THREE.Vector3(0, 0, 5.2),
    ], false, 'centripetal');
    const pts = this.points = this.curve.getSpacedPoints(260);
    this.channelLength = this.curve.getLength();
    const stone = this._mat('#cbb89a', { roughness: 0.95, side: THREE.DoubleSide });
    const dry = this._mat('#a68f70', { roughness: 1, side: THREE.DoubleSide });
    const floor = new THREE.Mesh(this._ribbon(pts, -2.1, 2.1, 0.03), dry); floor.receiveShadow = true;
    const coping = new THREE.Group();
    for (const [a, b] of [[-2.7, -2.1], [2.1, 2.7]]) {
      const m = new THREE.Mesh(this._ribbon(pts, a, b, 0.7), stone); m.receiveShadow = true; coping.add(m);
    }
    const wallMat = this._mat('#b9a585', { roughness: 0.95, side: THREE.DoubleSide });
    for (const off of [-2.1, 2.1]) coping.add(new THREE.Mesh(this._wall(pts, off, 0.03, 0.7), wallMat));
    for (const off of [-2.7, 2.7]) coping.add(new THREE.Mesh(this._wall(pts, off, -0.05, 0.7), wallMat));
    this.scene.add(floor, coping);

    const uniforms = {
      uTime: { value: 0 }, uFlow: { value: 0 }, uSun: { value: sunDir }, uSky: { value: skyTop.clone() },
      uHorizon: { value: sky.clone() }, uDeep: { value: new THREE.Color('#1f4b4a') }, uShallow: { value: new THREE.Color('#4f8a80') },
      uLengthScale: { value: this.channelLength / 1.5 },
    };
    this.waterMat = new THREE.ShaderMaterial({ uniforms, vertexShader: WATER_VERT, fragmentShader: WATER_FRAG, transparent: true, side: THREE.DoubleSide });
    const water = new THREE.Mesh(this._ribbon(pts, -2.1, 2.1, 0.42), this.waterMat);
    water.renderOrder = 2;
    this.scene.add(water);

    // Reflecting pool in front of the café; water spreads from the channel inlet toward the café.
    const poolW = 16, poolD = 11, poolZ = -0.3;
    const basin = new THREE.Group();
    const basinFloor = new THREE.Mesh(new THREE.PlaneGeometry(poolW, poolD).rotateX(-Math.PI / 2), dry);
    basinFloor.position.set(0, 0.17, poolZ); basinFloor.receiveShadow = true;
    basin.add(basinFloor);
    const rim = this._mat('#e2d3b5', { roughness: 0.8 });
    const rimPieces = [[poolW + 1.2, 0.6, 0, poolZ + poolD / 2 + 0.3], [poolW + 1.2, 0.6, 0, poolZ - poolD / 2 - 0.3]];
    for (const [w, d, x, z] of rimPieces) {
      // The inlet side leaves a gap where the channel arrives.
      if (z > poolZ) {
        for (const sx of [-1, 1]) {
          const seg = new THREE.Mesh(new THREE.BoxGeometry(w / 2 - 2.7, 0.7, d), rim);
          seg.position.set(sx * (2.7 + (w / 2 - 2.7) / 2), 0.37, z); seg.castShadow = seg.receiveShadow = true; basin.add(seg);
        }
      } else {
        const seg = new THREE.Mesh(new THREE.BoxGeometry(w, 0.7, d), rim);
        seg.position.set(x, 0.37, z); seg.castShadow = seg.receiveShadow = true; basin.add(seg);
      }
    }
    for (const sx of [-1, 1]) {
      const seg = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.7, poolD), rim);
      seg.position.set(sx * (poolW / 2 + 0.3), 0.37, poolZ); seg.castShadow = seg.receiveShadow = true; basin.add(seg);
    }
    this.scene.add(basin);
    const poolGeo = new THREE.PlaneGeometry(poolW, poolD, 1, 1).rotateX(-Math.PI / 2);
    // uv.x runs from the inlet (near the camera) to the far edge, so uFlow fills the pool toward the café.
    const uv = poolGeo.attributes.uv, pp = poolGeo.attributes.position;
    for (let i = 0; i < uv.count; i++) {
      const x = pp.getX(i), z = pp.getZ(i);
      uv.setXY(i, (poolD / 2 - z) / poolD, (x + poolW / 2) / poolW);
    }
    this.poolMat = this.waterMat.clone();
    this.poolMat.uniforms = THREE.UniformsUtils.clone(uniforms);
    this.poolMat.uniforms.uSun.value = sunDir;
    this.poolMat.uniforms.uLengthScale.value = 7;
    this.pool = new THREE.Mesh(poolGeo, this.poolMat);
    this.pool.position.set(0, 0.42, poolZ);
    this.pool.renderOrder = 2;
    this.scene.add(this.pool);
    this.poolZ = poolZ; this.poolD = poolD;
  }

  _reveal(obj, at, { rise = 1.2, span = 0.09 } = {}) {
    obj.userData.scaleBase = obj.scale.clone();
    obj.userData.reveal = { at, rise, span };
    obj.scale.y = 0.0001; obj.visible = false;
    this.revealables.push(obj);
    return obj;
  }

  _uAt(x, z) {
    // Nearest position along the channel (0..1) for staggering reveals with the water front.
    let best = 0, bd = Infinity;
    for (let i = 0; i < this.points.length; i += 4) {
      const p = this.points[i]; const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best / (this.points.length - 1);
  }

  _buildCafe() {
    const cafe = new THREE.Group();
    cafe.position.set(0, 0.15, -16);
    const concrete = this._mat('#e8dcc6', { roughness: 0.75 });
    const wood = this._mat('#8a5a3b', { roughness: 0.6 });
    const darkWood = this._mat('#5a3a26', { roughness: 0.55 });
    const glass = new THREE.MeshPhysicalMaterial({ color: '#f4e6cf', roughness: 0.05, metalness: 0, transparent: true, opacity: 0.28, envMapIntensity: 1.4 });
    const add = (mesh, at, opts) => { mesh.castShadow = mesh.receiveShadow = true; cafe.add(mesh); this._reveal(mesh, at, opts); return mesh; };

    const W = 20, D = 11, H = 4.4;
    add(new THREE.Mesh(new THREE.BoxGeometry(W + 2, 0.5, D + 3), concrete), 1.02).position.set(0, 0.05, 0.6);
    // Back wall in warm plaster and a timber feature wall.
    add(new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.4), concrete), 1.06).position.set(0, H / 2 + 0.3, -D / 2);
    add(new THREE.Mesh(new THREE.BoxGeometry(0.4, H, D), concrete), 1.07).position.set(-W / 2, H / 2 + 0.3, 0);
    const feature = add(new THREE.Mesh(new THREE.BoxGeometry(0.4, H, D), wood), 1.08); feature.position.set(W / 2, H / 2 + 0.3, 0);
    // Slender columns along the glazed front.
    for (let i = 0; i <= 5; i++) {
      add(new THREE.Mesh(new THREE.BoxGeometry(0.22, H, 0.22), darkWood), 1.08 + i * 0.012).position.set(-W / 2 + i * (W / 5), H / 2 + 0.3, D / 2);
    }
    const front = new THREE.Mesh(new THREE.BoxGeometry(W - 0.4, H - 0.2, 0.06), glass);
    front.position.set(0, H / 2 + 0.3, D / 2); cafe.add(front); this._reveal(front, 1.14);
    // Floating roof with a deep overhang and timber soffit.
    add(new THREE.Mesh(new THREE.BoxGeometry(W + 4, 0.35, D + 5), concrete), 1.16).position.set(0, H + 0.5, 0.9);
    add(new THREE.Mesh(new THREE.BoxGeometry(W + 3.6, 0.08, D + 4.6), wood), 1.16).position.set(0, H + 0.29, 0.9);
    // Timber louvers on the sunny side.
    const louverGeo = new THREE.BoxGeometry(0.08, H - 0.4, 0.5);
    const louvers = new THREE.InstancedMesh(louverGeo, darkWood, 14);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 14; i++) { m4.makeRotationY(0.5); m4.setPosition(W / 2 + 1.4, H / 2 + 0.3, -D / 2 + 0.6 + i * 0.85); louvers.setMatrixAt(i, m4); }
    louvers.castShadow = true; cafe.add(louvers); this._reveal(louvers, 1.18);
    // Interior: counter, shelves, pendants.
    add(new THREE.Mesh(new THREE.BoxGeometry(8, 1.1, 1.2), wood), 1.12).position.set(-2, 0.85, -2.6);
    add(new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.08, 1.4), concrete), 1.12).position.set(-2, 1.42, -2.6);
    add(new THREE.Mesh(new THREE.BoxGeometry(7, 0.08, 0.5), darkWood), 1.13).position.set(-2, 2.6, -D / 2 + 0.5);
    add(new THREE.Mesh(new THREE.BoxGeometry(7, 0.08, 0.5), darkWood), 1.13).position.set(-2, 3.3, -D / 2 + 0.5);
    this.pendants = [];
    const bulb = new THREE.MeshStandardMaterial({ color: '#fff1d6', emissive: '#ffb35c', emissiveIntensity: 0 });
    for (let i = 0; i < 5; i++) {
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), bulb);
      p.position.set(-6 + i * 2, H - 0.6, -2.6 + (i % 2) * 0.4); cafe.add(p); this.pendants.push(p);
    }
    this.bulbMat = bulb;
    this.interiorLights = [];
    if (this.quality !== 'low') {
      for (const x of [-4, 3]) {
        const l = new THREE.PointLight('#ffb766', 0, 16, 1.6); l.position.set(x, H - 1, -1); cafe.add(l); this.interiorLights.push(l);
      }
    }
    // Sign on the plaster wall (original wordmark for this concept).
    const c = document.createElement('canvas'); c.width = 1024; c.height = 256;
    const g = c.getContext('2d'); g.fillStyle = '#e8dcc6'; g.fillRect(0, 0, 1024, 256);
    g.fillStyle = '#3a2418'; g.font = '600 120px "Young Serif", Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('Stickybuns', 512, 120); g.font = '400 42px Figtree, sans-serif'; g.fillText('cafe in Guindulman', 512, 210);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; this.signTexture = tex; this.signCanvas = c;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 1.4), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
    sign.position.set(-W / 2 - 0.22, 3.2, 1.5); sign.rotation.y = -Math.PI / 2; cafe.add(sign); this._reveal(sign, 1.2);
    this.scene.add(cafe);
    this.cafe = cafe;
  }

  _buildSeating() {
    const wood = this._mat('#9a6a45', { roughness: 0.6 });
    const metal = this._mat('#2b2724', { roughness: 0.4, metalness: 0.6 });
    const spots = [[-11, 0, -5], [-11, 0, 1], [11, 0, -5], [11, 0, 1], [-6.5, 0, -10.2], [6.5, 0, -10.2]];
    spots.forEach(([x, , z], i) => {
      const set = new THREE.Group(); set.position.set(x, 0.15, z);
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.07, 28), wood); top.position.y = 0.78;
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.76, 8), metal); leg.position.y = 0.38;
      set.add(top, leg);
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 + i;
        const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.24, 0.48, 16), wood);
        stool.position.set(Math.cos(a) * 1.25, 0.24, Math.sin(a) * 1.25); set.add(stool);
      }
      set.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
      this.scene.add(set);
      this._reveal(set, 1.0 + (i % 4) * 0.03, { rise: 0.4 });
    });
    // Parasols over two of the tables.
    const canvasMat = this._mat('#f1e4cc', { side: THREE.DoubleSide, roughness: 0.9 });
    for (const [x, z] of [[-11, -2], [11, -2]]) {
      const p = new THREE.Group(); p.position.set(x, 0.15, z);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.8, 8), metal); pole.position.y = 1.4;
      const shade = new THREE.Mesh(new THREE.ConeGeometry(2.2, 0.7, 8, 1, true), canvasMat); shade.position.y = 2.9;
      shade.castShadow = true; p.add(pole, shade); this.scene.add(p); this._reveal(p, 1.05, { rise: 0.6 });
    }
  }

  _palm(height, lean, rng) {
    const g = new THREE.Group();
    const trunkCurve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(lean * 0.4, height * 0.55, 0), new THREE.Vector3(lean, height, 0));
    const trunk = new THREE.Mesh(new THREE.TubeGeometry(trunkCurve, 14, 0.22, 7), this.trunkMat);
    trunk.castShadow = true; g.add(trunk);
    const top = trunkCurve.getPoint(1);
    for (let i = 0; i < 9; i++) {
      const frond = new THREE.Mesh(this.frondGeo, this.frondMat);
      frond.position.copy(top);
      frond.rotation.set(0, (i / 9) * Math.PI * 2 + rng() * 0.3, 0);
      frond.rotateX(0.2 + rng() * 0.35);
      frond.castShadow = true;
      g.add(frond);
    }
    return g;
  }

  _buildGarden() {
    let seed = 7; const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    this.trunkMat = this._mat('#7a6148', { roughness: 1 });
    this.frondMat = this._mat('#3f6b35', { roughness: 0.8, side: THREE.DoubleSide });
    // A frond: a long, drooping, tapered leaf.
    const fg = new THREE.PlaneGeometry(0.9, 4.2, 1, 10);
    fg.translate(0, 2.1, 0); fg.rotateX(-Math.PI / 2);
    const fp = fg.attributes.position;
    for (let i = 0; i < fp.count; i++) {
      const z = -fp.getZ(i); const t = z / 4.2;
      fp.setX(i, fp.getX(i) * Math.sin(Math.PI * Math.min(1, t * 1.1 + 0.05)));
      fp.setY(i, -t * t * 1.8);
      fp.setZ(i, -z);
    }
    fg.computeVertexNormals();
    this.frondGeo = fg;

    const palms = [];
    for (let i = 0; i < 9; i++) {
      const pt = this.points[Math.floor((i / 9) * 230) + 8];
      const side = i % 2 ? 1 : -1;
      const px = pt.x + side * (5 + rng() * 5), pz = pt.z + rng() * 4;
      if (pz < 20 && Math.abs(px) < 16) continue;
      palms.push([px, pz]);
    }
    palms.push([-15, -18], [15, -20], [-17, -6], [17, -9], [-19, 15], [20, 5]);
    for (const [x, z] of palms) {
      const p = this._palm(6 + rng() * 4, (rng() - 0.5) * 2.4, rng);
      p.position.set(x, 0, z);
      p.rotation.y = rng() * Math.PI * 2;
      this.scene.add(p);
      this._reveal(p, Math.min(1.08, this._uAt(x, z) + 0.02), { rise: 0.2, span: 0.12 });
    }
    // Shrubs along the channel and terrace edges (instanced).
    const count = this.quality === 'low' ? 90 : 220;
    const shrubGeo = new THREE.IcosahedronGeometry(1, 1);
    const shrubMat = this._mat('#4d7a3e', { roughness: 0.9, flatShading: true });
    this.shrubs = new THREE.InstancedMesh(shrubGeo, shrubMat, count);
    this.shrubs.castShadow = this.quality !== 'low';
    this.shrubData = [];
    const color = new THREE.Color();
    for (let i = 0; i < count; i++) {
      let x, z;
      if (i < count * 0.7) {
        const pt = this.points[Math.floor(rng() * 250)];
        const side = rng() > 0.5 ? 1 : -1;
        x = pt.x + side * (3.2 + rng() * 4); z = pt.z + (rng() - 0.5) * 3;
      } else {
        const a = rng() * Math.PI * 2; x = Math.cos(a) * (18 + rng() * 6); z = -6 + Math.sin(a) * (16 + rng() * 5);
      }
      const s = 0.5 + rng() * 0.9;
      this.shrubData.push({ x, z, s, at: Math.min(1.1, this._uAt(x, z)) });
      color.setHSL(0.24 + rng() * 0.08, 0.35 + rng() * 0.2, 0.25 + rng() * 0.12);
      this.shrubs.setColorAt(i, color);
    }
    this.scene.add(this.shrubs);
    this._updateShrubs(0);
  }

  _updateShrubs(P) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    this.shrubData.forEach((d, i) => {
      const k = easeOutBack(smooth(d.at, d.at + 0.08, P));
      s.set(d.s * Math.max(k, 0.001), d.s * 0.8 * Math.max(k, 0.001), d.s * Math.max(k, 0.001));
      p.set(d.x, d.s * 0.4 * k, d.z);
      m.compose(p, q, s); this.shrubs.setMatrixAt(i, m);
    });
    this.shrubs.instanceMatrix.needsUpdate = true;
  }

  _buildCameraPaths() {
    const v = (x, y, z) => new THREE.Vector3(x, y, z);
    // After the intro, scroll moves the camera through these viewpoints.
    this.explorePos = new THREE.CatmullRomCurve3([v(16, 7.5, 20), v(-12, 3.4, 9), v(7, 2.3, -1), v(1.5, 2.1, -9.5), v(20, 13, 14)]);
    this.exploreTarget = new THREE.CatmullRomCurve3([v(0, 2, -12), v(0, 1.2, -5), v(-1, 2.2, -15), v(-2, 1.8, -19), v(0, 0, -6)]);
  }

  resize() {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 62 : 48;
    this.camera.updateProjectionMatrix();
  }

  setProgress(P) { this.progress = P; }
  setScroll(s) { this.scroll = clamp01(s); }

  _applyProgress(P) {
    this.waterMat.uniforms.uFlow.value = clamp01(P) * 1.01;
    const fill = smooth(0.97, 1.28, P);
    this.poolMat.uniforms.uFlow.value = fill * 1.02;
    this.pool.visible = fill > 0.001;
    for (const o of this.revealables) {
      const { at, rise, span } = o.userData.reveal;
      if (!o.userData.base) o.userData.base = o.position.clone();
      const k = smooth(at, at + span, P);
      o.visible = k > 0.001;
      o.scale.y = o.userData.scaleBase.y * Math.max(0.0001, easeOutBack(k));
      o.position.y = o.userData.base.y - rise * (1 - k);
    }
    this._updateShrubs(P);
    const glow = smooth(1.15, 1.32, P);
    this.bulbMat.emissiveIntensity = glow * 2.4;
    this.interiorLights.forEach((l) => (l.intensity = glow * 14));
  }

  _introCamera(P) {
    const cam = this.camera;
    if (P <= 1) {
      const u = clamp01(P);
      const front = this.curve.getPointAt(Math.min(0.999, u + 0.015));
      const behind = this.curve.getPointAt(Math.max(0, u - 0.09));
      const tangent = this.curve.getTangentAt(Math.max(0.001, Math.min(0.999, u)));
      const side = new THREE.Vector3(-tangent.z, 0, tangent.x);
      const lift = 3.2 + (1 - u) * 3;
      const pos = behind.clone().addScaledVector(side, 3.2).add(new THREE.Vector3(0, lift, 0));
      if (P < 0.04) pos.lerp(new THREE.Vector3(14, 16, 104), 1 - P / 0.04);
      cam.position.copy(pos);
      cam.lookAt(front.x, 0, front.z);
    } else {
      const k = smooth(1.0, 1.35, P);
      const from = this.curve.getPointAt(0.91).add(new THREE.Vector3(3.2, 3.2, 0));
      cam.position.lerpVectors(from, this.explorePos.getPointAt(0), k);
      const t0 = new THREE.Vector3(0, 0, 4), t1 = this.exploreTarget.getPointAt(0);
      cam.lookAt(t0.lerp(t1, k));
    }
  }

  _exploreCamera(dt) {
    const s = this.scroll;
    const pos = this.explorePos.getPointAt(s);
    const target = this.exploreTarget.getPointAt(s);
    // Gentle parallax from the pointer so the scene feels alive while reading.
    pos.x += this.pointer.x * 1.2; pos.y -= this.pointer.y * 0.6;
    this.camera.position.lerp(pos, Math.min(1, dt * 4));
    this._lookTarget = this._lookTarget ? this._lookTarget.lerp(target, Math.min(1, dt * 4)) : target;
    this.camera.lookAt(this._lookTarget);
  }

  finishIntro() { this.mode = 'explore'; this.progress = 1.35; }

  renderFrame() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.elapsedTime;
    this.waterMat.uniforms.uTime.value = t;
    this.poolMat.uniforms.uTime.value = t * 0.6;
    this._applyProgress(this.progress);
    if (this.mode === 'intro') this._introCamera(this.progress); else this._exploreCamera(dt);
    this.renderer.render(this.scene, this.camera);
    this._trackFps(dt);
  }

  _trackFps(dt) {
    // Adaptive quality: lower resolution if the device struggles.
    this._fpsN = (this._fpsN || 0) + 1; this._fpsT = (this._fpsT || 0) + dt;
    if (this._fpsT > 2) {
      const fps = this._fpsN / this._fpsT; this._fpsN = 0; this._fpsT = 0;
      const pr = this.renderer.getPixelRatio();
      if (fps < 38 && pr > 0.8) { this.renderer.setPixelRatio(Math.max(0.75, pr - 0.25)); this.resize(); }
      if (fps < 30 && this.renderer.shadowMap.enabled) { this.renderer.shadowMap.enabled = false; this.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); }
    }
  }

  start() {
    if (this.running) return;
    this.running = true; this.clock.getDelta();
    const loop = () => { if (!this.running) return; this.renderFrame(); this._raf = requestAnimationFrame(loop); };
    this._raf = requestAnimationFrame(loop);
  }
  stop() { this.running = false; cancelAnimationFrame(this._raf); }

  dispose() {
    this.stop();
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('pointermove', this._onPointer);
    this.scene.traverse((o) => { o.geometry?.dispose?.(); if (o.material) [].concat(o.material).forEach((m) => { m.map?.dispose?.(); m.dispose?.(); }); });
    this.renderer.dispose();
  }
}
