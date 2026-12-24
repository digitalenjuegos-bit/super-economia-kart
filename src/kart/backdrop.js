/* Cielo (cúpula con degradado/sol/estrellas), nubes de billboards, montañas lejanas, cueva, decorado denso instanciado. */
import * as THREE from 'three';
import { Instanced } from './instancer.js';
import { CURB_W } from './trackdata.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler();
const _o = {};

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export const SKY = {
  sea: { stops: ['#58dcea', '#0e86c0', '#0a5c98'], fog: '#0d679f', sun: '#eafff4', sunDir: [0.25, 0.92, 0.2], fogNear: 45, fogFar: 340, hemiSky: 0xa8e4ff, hemiGround: 0x3f6f8a, hemi: 1.15, sunI: 2.5, exposure: 1.0 },
  overworld: { stops: ['#2f7fe8', '#6fb4ff', '#cfe9ff'], fog: '#bfe0ff', sun: '#fff4d6', sunDir: [0.45, 0.62, 0.35], fogNear: 120, fogFar: 950, hemiSky: 0xcfe6ff, hemiGround: 0x6a8a40, hemi: 1.2, sunI: 3.4, exposure: 1.0 },
  forest: { stops: ['#3a2a7a', '#c4588a', '#ffb27a'], fog: '#f0a888', sun: '#ffc078', sunDir: [-0.55, 0.22, 0.5], fogNear: 90, fogFar: 760, hemiSky: 0xffc8a8, hemiGround: 0x4a3a40, hemi: 1.0, sunI: 3.2, exposure: 1.05 },
  underground: { stops: ['#05040e', '#140f32', '#2a1d5a'], fog: '#1c1440', sun: '#a8b8ff', sunDir: [0.2, 0.9, 0.3], fogNear: 60, fogFar: 420, hemiSky: 0x8a90ff, hemiGround: 0x2a1a3a, hemi: 1.1, sunI: 1.6, exposure: 1.15 },
  port: { stops: ['#1f78d8', '#6fc0f0', '#ffe9c4'], fog: '#cfe6ee', sun: '#fff0c8', sunDir: [-0.5, 0.5, -0.45], fogNear: 130, fogFar: 900, hemiSky: 0xd4ecff, hemiGround: 0x7a8a94, hemi: 1.15, sunI: 3.3, exposure: 1.0 },
  city: { stops: ['#070a26', '#2a2468', '#d0589a'], fog: '#3a2f6a', sun: '#ffd0e8', sunDir: [0.4, 0.7, 0.45], fogNear: 90, fogFar: 720, hemiSky: 0xb4b8ff, hemiGround: 0x5a3a6a, hemi: 1.75, sunI: 1.9, exposure: 1.2 },
  castle: { stops: ['#03030c', '#140a2a', '#4a1416'], fog: '#2a0e14', sun: '#c8d0ff', sunDir: [0.35, 0.75, -0.4], fogNear: 70, fogFar: 600, hemiSky: 0x9aa2ec, hemiGround: 0x7a2c18, hemi: 1.7, sunI: 2.4, exposure: 1.25 },
};

const SKY_VS = 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * w; gl_Position.z = gl_Position.w; }';
const SKY_FS = `
varying vec3 vW; uniform vec3 c0, c1, c2, sunC, sunD; uniform float stars, t, sunSize;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
void main(){
  vec3 d = normalize(vW);
  float y = d.y;
  vec3 col = y > 0.15 ? mix(c1, c0, smoothstep(0.15, 0.85, y)) : mix(c2, c1, smoothstep(-0.05, 0.15, y));
  if (y < -0.05) col = c2 * 0.9;
  float sd = max(0.0, dot(d, normalize(sunD)));
  col += sunC * (pow(sd, 900.0 / sunSize) * 6.0 + pow(sd, 18.0) * 0.35 + pow(sd, 4.0) * 0.12);
  if (stars > 0.0 && y > 0.05) {
    vec2 g = vec2(atan(d.z, d.x) * 120.0, y * 160.0);
    vec2 id = floor(g); vec2 f = fract(g) - 0.5;
    float r = h(id);
    if (r > 0.985) { float tw = 0.6 + 0.4 * sin(t * (2.0 + r * 5.0) + r * 40.0); col += vec3(1.0, 0.95, 0.9) * smoothstep(0.18, 0.0, length(f)) * tw * stars * (r - 0.985) * 120.0; }
  }
  gl_FragColor = vec4(col, 1.0);
}`;

function cloudTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d');
  const R = rng(7);
  for (let k = 0; k < 26; k++) {
    const px = 50 + R() * 156, py = 90 + R() * 90 - (Math.abs(px - 128) / 128) * 30, r = 26 + R() * 46;
    const g = x.createRadialGradient(px, py - r * 0.35, r * 0.1, px, py, r);
    g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.55, 'rgba(244,247,255,0.85)'); g.addColorStop(0.85, 'rgba(205,218,240,0.45)'); g.addColorStop(1, 'rgba(200,215,240,0)');
    x.fillStyle = g; x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.fill();
  }
  // sombreado inferior
  const gb = x.createLinearGradient(0, 120, 0, 230); gb.addColorStop(0, 'rgba(150,165,200,0)'); gb.addColorStop(1, 'rgba(120,135,175,0.55)');
  x.globalCompositeOperation = 'source-atop'; x.fillStyle = gb; x.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Backdrop {
  constructor(G, def, theme, trackRes, models, tex) {
    this.G = G; this.theme = theme; this.T = trackRes.data;
    this.group = new THREE.Group(); G.scene.add(this.group);
    this.disposables = []; this.inst = [];
    const S = this.S = { ...(SKY[theme] || SKY.overworld) };
    const sc = tex && tex.skyColors;
    if (sc && sc.stops && sc.stops.length >= 2) { S.stops = [sc.stops[0], sc.stops[Math.floor(sc.stops.length / 2)], sc.stops[sc.stops.length - 1]]; if (sc.fog) S.fog = sc.fog; if (sc.sun) S.sun = sc.sun; }
    const center = trackRes.center, R0 = trackRes.radius;
    this.center = center;
    const Rr = rng(99 + theme.length * 13);

    // ---------- cúpula de cielo
    const sunDir = new THREE.Vector3(...S.sunDir).normalize();
    this.sunDir = sunDir;
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { c0: { value: new THREE.Color(S.stops[0]) }, c1: { value: new THREE.Color(S.stops[1]) }, c2: { value: new THREE.Color(S.stops[2]) }, sunC: { value: new THREE.Color(S.sun) }, sunD: { value: sunDir }, stars: { value: theme === 'castle' ? 1 : theme === 'city' ? 0.6 : theme === 'forest' ? 0.25 : 0 }, t: { value: 0 }, sunSize: { value: theme === 'castle' ? 2.5 : 1 } },
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(2000, 48, 24), this.skyMat);
    this.sky.renderOrder = -10; this.sky.frustumCulled = false;
    this.group.add(this.sky); this.disposables.push(this.sky.geometry, this.skyMat);

    // ---------- nubes
    if (theme !== 'underground' && theme !== 'sea') {
      const ct = cloudTexture(); this.disposables.push(ct);
      const cols = { overworld: 0xffffff, forest: 0xffc0b0, castle: 0x3a3050, city: 0x5a4a8a };
      const cm = new THREE.SpriteMaterial({ map: ct, color: cols[theme] || 0xffffff, fog: false, depthWrite: false, transparent: true, opacity: theme === 'castle' || theme === 'city' ? 0.5 : 0.95 });
      this.disposables.push(cm);
      this.clouds = [];
      const n = theme === 'castle' ? 14 : 28;
      for (let k = 0; k < n; k++) {
        const a = Rr() * Math.PI * 2, r = R0 + 350 + Rr() * 700;
        const cl = new THREE.Group();
        cl.position.set(center.x + Math.cos(a) * r, 110 + Rr() * 150, center.z + Math.sin(a) * r);
        const puffs = 3 + Math.floor(Rr() * 4), w = 90 + Rr() * 120;
        for (let j = 0; j < puffs; j++) {
          const s = new THREE.Sprite(cm); const sz = w * (0.6 + Rr() * 0.6);
          s.scale.set(sz, sz * 0.62, 1); s.position.set((j - puffs / 2) * w * 0.38 + Rr() * 20, Rr() * 18, Rr() * 30);
          cl.add(s);
        }
        cl.userData.sp = 1 + Rr() * 2; cl.userData.a = a; cl.userData.r = r;
        this.group.add(cl); this.clouds.push(cl);
      }
    }

    // ---------- montañas lejanas (anillo low-poly)
    const mcol = { overworld: 0x6f8fb8, forest: 0x6a4a7a, underground: 0x231a40, castle: 0x1e1424, port: 0x7f9fb4, city: 0x2a2450, sea: 0x14688e }[theme];
    const mg = new THREE.ConeGeometry(1, 1, 7, 1).translate(0, 0.5, 0);
    const mm = new THREE.MeshStandardMaterial({ color: mcol, roughness: 1, flatShading: true });
    this.disposables.push(mg, mm);
    const nm = theme === 'underground' || theme === 'city' || theme === 'sea' ? 0 : theme === 'port' ? 26 : 46;
    if (nm) {
      const im = new THREE.InstancedMesh(mg, mm, nm);
      for (let k = 0; k < nm; k++) {
        const a = (k / nm) * Math.PI * 2 + Rr() * 0.12, r = R0 + 520 + Rr() * 420;
        const h = 90 + Rr() * 210, w = 120 + Rr() * 160;
        _p.set(center.x + Math.cos(a) * r, trackRes.minY - 6, center.z + Math.sin(a) * r);
        _q.setFromEuler(_e.set(0, Rr() * 6, 0)); _s.set(w, h, w * (0.7 + Rr() * 0.5));
        _m.compose(_p, _q, _s); im.setMatrixAt(k, _m);
      }
      im.frustumCulled = false; this.group.add(im);
      // nieve en las cimas (overworld)
      if (theme === 'overworld') {
        const snow = new THREE.InstancedMesh(mg, new THREE.MeshStandardMaterial({ color: 0xf4f8ff, roughness: 0.9, flatShading: true }), nm);
        for (let k = 0; k < nm; k++) { im.getMatrixAt(k, _m); _m.decompose(_p, _q, _s); _p.y += _s.y * 0.68; _s.multiplyScalar(0.33); _m.compose(_p, _q, _s); snow.setMatrixAt(k, _m); }
        snow.frustumCulled = false; this.group.add(snow); this.disposables.push(snow.material);
      }
    }
    // colinas cercanas (overworld / forest)
    if (theme === 'overworld' || theme === 'forest') {
      const hg = new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2);
      const hm = new THREE.MeshStandardMaterial({ color: theme === 'forest' ? 0x3f6a2a : 0x56a83a, roughness: 1 });
      const nh = 34, ih = new THREE.InstancedMesh(hg, hm, nh);
      for (let k = 0; k < nh; k++) {
        const a = Rr() * Math.PI * 2, r = R0 + 120 + Rr() * 260;
        _p.set(center.x + Math.cos(a) * r, trackRes.minY - 3, center.z + Math.sin(a) * r);
        _q.identity(); const w = 50 + Rr() * 90; _s.set(w, 18 + Rr() * 40, w * (0.6 + Rr() * 0.6));
        _m.compose(_p, _q, _s); ih.setMatrixAt(k, _m);
      }
      ih.receiveShadow = true; ih.frustumCulled = false; this.group.add(ih); this.disposables.push(hg, hm);
    }
    // ---------- cueva: techo con estalactitas y cristales brillantes
    if (theme === 'underground') this._cave(trackRes, Rr);
    if (theme === 'castle') this._castle(trackRes, Rr, models);
    if (theme === 'port') this._puerto(trackRes, Rr, models);
    if (theme === 'city') this._ciudad(trackRes, Rr, models);
    if (theme === 'sea') this._arrecife(trackRes, Rr, models);

    // ---------- decorado de la pista + decorado denso
    this._scenery(def, trackRes, models, Rr);
  }

  _cave(tr, Rr) {
    const T = this.T, c = this.center;
    const sg = new THREE.ConeGeometry(1, 1, 6, 1).rotateX(Math.PI).translate(0, -0.5, 0);
    const sm = new THREE.MeshStandardMaterial({ color: 0x3a2f62, roughness: 0.9, flatShading: true });
    const n = 700, im = new THREE.InstancedMesh(sg, sm, n);
    for (let k = 0; k < n; k++) {
      let x, z;
      if (k < 420) { const i = Math.floor(Rr() * T.N); const lat = (Rr() - 0.5) * 120; x = T.px[i] + T.rx[i] * lat; z = T.pz[i] + T.rz[i] * lat; }
      else { const a = Rr() * 6.283, r = Rr() * (tr.radius + 200); x = c.x + Math.cos(a) * r; z = c.z + Math.sin(a) * r; }
      const h = 4 + Rr() * 22, w = 1.5 + Rr() * 4;
      _p.set(x, tr.maxY + 34 + Rr() * 10, z); _q.setFromEuler(_e.set(0, Rr() * 6, 0)); _s.set(w, h, w);
      _m.compose(_p, _q, _s); im.setMatrixAt(k, _m);
    }
    im.frustumCulled = false; this.group.add(im);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1a1430, roughness: 1 }));
    ceil.position.set(c.x, tr.maxY + 44, c.z); this.group.add(ceil);
    this.disposables.push(sg, sm, ceil.geometry, ceil.material);
    // cristales gigantes en las paredes lejanas
    const cg = new THREE.OctahedronGeometry(1, 0);
    const colors = [new THREE.Color(0.3, 1.2, 2.2), new THREE.Color(1.6, 0.4, 2.4), new THREE.Color(0.4, 2.0, 1.2)];
    this.crystalMats = [];
    for (let j = 0; j < 3; j++) {
      const cm = new THREE.MeshStandardMaterial({ color: 0x223355, emissive: colors[j], emissiveIntensity: 0.8, roughness: 0.2, metalness: 0.2, flatShading: true });
      const cnt = 90, ci = new THREE.InstancedMesh(cg, cm, cnt);
      for (let k = 0; k < cnt; k++) {
        const a = Rr() * 6.283, r = tr.radius + 40 + Rr() * 160;
        const h = 6 + Rr() * 26, w = 2 + Rr() * 5;
        _p.set(c.x + Math.cos(a) * r, tr.minY - 2 + h * 0.4, c.z + Math.sin(a) * r);
        _q.setFromEuler(_e.set((Rr() - 0.5) * 0.6, Rr() * 6, (Rr() - 0.5) * 0.6)); _s.set(w, h, w);
        _m.compose(_p, _q, _s); ci.setMatrixAt(k, _m);
      }
      ci.frustumCulled = false; this.group.add(ci); this.crystalMats.push(cm); this.disposables.push(cm);
    }
    this.disposables.push(cg);
    // luces de cristal (pocas) que siguen al jugador
    this.caveLights = [0x5ad0ff, 0xc060ff].map((col) => { const l = new THREE.PointLight(col, 0, 60, 1.5); this.group.add(l); return l; });
  }

  _castle(tr, Rr, models) {
    // luna
    const mm = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.2, 2.0), fog: false });
    const moon = new THREE.Mesh(new THREE.CircleGeometry(40, 48), mm);
    const d = this.sunDir.clone().multiplyScalar(1500);
    moon.position.copy(this.center).add(d); moon.lookAt(this.center);
    this.group.add(moon); this.moon = moon;
    const hm = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.28, 0.6), fog: false, transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending });
    const halo = new THREE.Mesh(new THREE.CircleGeometry(110, 48), hm); halo.position.z = -1; moon.add(halo);
    this.disposables.push(mm, moon.geometry, hm, halo.geometry);
    // volcán lejano con resplandor
    const vg = new THREE.ConeGeometry(1, 1, 9, 1, true).translate(0, 0.5, 0);
    const vm = new THREE.MeshStandardMaterial({ color: 0x241418, roughness: 1, flatShading: true });
    const v = new THREE.Mesh(vg, vm); const a = Rr() * 6.28, r = tr.radius + 600;
    v.position.set(this.center.x + Math.cos(a) * r, tr.minY - 5, this.center.z + Math.sin(a) * r); v.scale.set(260, 230, 260);
    this.group.add(v);
    // resplandor del cráter: cono abierto emisivo en la boca
    const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.04, 9, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.7, 0.15), side: THREE.DoubleSide }));
    glow.position.set(0, 0.98, 0); v.add(glow);
    this.disposables.push(vg, vm, glow.geometry, glow.material);
    // torreón del Rey Inflación y murallas con torres en el horizonte (k1)
    if (models && models.buildScenery) {
      const put = (type, ang, dist, sc) => {
        let o; try { o = models.buildScenery(type, 'castle'); } catch (e) { return; }
        if (!o) return;
        o.position.set(this.center.x + Math.cos(ang) * dist, tr.minY - 2, this.center.z + Math.sin(ang) * dist);
        o.rotation.y = Math.atan2(this.center.x - o.position.x, this.center.z - o.position.z);
        o.scale.setScalar(sc); this.group.add(o);
      };
      const a0 = a + Math.PI * 0.9, r0 = tr.radius + 170;
      put('keep', a0, r0 + 40, 3.2);
      for (let j = -4; j <= 4; j++) { if (j === 0) continue; put('castleWall', a0 + j * 0.09, r0, 2.2); }
      for (const j of [-4.5, -2.5, 2.5, 4.5]) put('castleTower', a0 + j * 0.09, r0 + 4, 2.2);
    }
  }

  /* Puerto: barcos fondeados alrededor, lejos de la calzada */
  _puerto(tr, Rr, models) {
    const proto = this._protoFor('barco', 'port', models); if (!proto) return;
    const T = this.T, sitios = [];
    for (let k = 0; k < 60 && sitios.length < 9; k++) {
      const a = Rr() * 6.283, r = tr.radius * (0.25 + Rr() * 1.15), x = this.center.x + Math.cos(a) * r, z = this.center.z + Math.sin(a) * r, p = T.project(x, z, -1);
      if (Math.abs(p.lat) < 100 || sitios.some((s) => Math.hypot(s[0] - x, s[1] - z) < 90)) continue;
      sitios.push([x, z, Rr() * 6.283, 0.9 + Rr() * 0.5]);
    }
    if (!sitios.length) return;
    const inst = new Instanced(proto, sitios.length, this.group);
    sitios.forEach(([x, z, g, s], j) => { _p.set(x, tr.minY - 3.4, z); _q.setFromEuler(_e.set(0, g, 0)); _s.set(s, s, s); _m.compose(_p, _q, _s); inst.set(j, _m); });
    inst.commit(); this.inst.push(inst);
  }

  /* Arrecife: superficie del agua vista desde abajo, barco hundido y cardúmenes que giran */
  _arrecife(tr, Rr, models) {
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); x.fillStyle = '#2fa8d0'; x.fillRect(0, 0, 256, 256);
    for (let k = 0; k < 90; k++) { const X = Rr() * 256, Y = Rr() * 256, w = 14 + Rr() * 34; x.strokeStyle = `rgba(240,255,255,${0.2 + Rr() * 0.5})`; x.lineWidth = 1 + Rr() * 3; for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) { x.beginPath(); x.ellipse(X + ox, Y + oy, w * 0.5, w * 0.28, k, 0, 4.4); x.stroke(); } }
    const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.repeat.set(26, 26);
    const mt = new THREE.MeshBasicMaterial({ map: tx, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false }), pl = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400).rotateX(-Math.PI / 2), mt);
    pl.position.set(this.center.x, tr.maxY + 48, this.center.z); this.group.add(pl); this.disposables.push(tx, mt, pl.geometry); this.agua = tx;
    const T = this.T, lejos = (r0, r1, min) => { for (let k = 0; k < 80; k++) { const a = Rr() * 6.283, r = tr.radius * (r0 + Rr() * (r1 - r0)), px = this.center.x + Math.cos(a) * r, pz = this.center.z + Math.sin(a) * r; if (Math.abs(T.project(px, pz, -1).lat) > min) return [px, pz]; } return null; };
    const barco = this._protoFor('barco', 'port', models), s = lejos(0.1, 1.0, 38);
    if (barco && s) { barco.position.set(s[0], tr.minY - 2.5, s[1]); barco.rotation.set(0.32, Rr() * 6.28, 0.1); barco.scale.setScalar(0.85); this.group.add(barco); }
    const pez = this._protoFor('pez', 'sea', models); this.peces = []; if (!pez) return;
    for (let k = 0; k < 10; k++) {
      T.pointAt((k + 0.3 + Rr() * 0.4) / 10 * T.length, (k % 2 ? 1 : -1) * (15 + Rr() * 9), _o); const g = new THREE.Group(), n = 14, inst = new Instanced(pez, n, g), R = 7 + Rr() * 6;
      g.position.set(_o.x, _o.y + 7.5 + Rr() * 4, _o.z); this.group.add(g);
      for (let j = 0; j < n; j++) { const a = j / n * 2.2 + Rr() * 0.12, r = R + (Rr() - 0.5) * 4; _p.set(Math.cos(a) * r, (Rr() - 0.5) * 3, Math.sin(a) * r); _q.setFromEuler(_e.set(0, -a - Math.PI / 2, 0)); const z = 1.3 + Rr() * 0.8; _s.set(z, z, z); _m.compose(_p, _q, _s); inst.set(j, _m); }
      inst.commit(); this.inst.push(inst); this.peces.push({ g, v: 0.18 + Rr() * 0.2, y: g.position.y, f: Rr() * 6 });
    }
  }

  /* Ciudad: anillo de edificios altos con ventanas encendidas */
  _ciudad(tr, Rr, models) {
    for (const [tipo, n, r0, r1, alto] of [['edificio', 44, 70, 230, 2.0], ['edificioB', 44, 90, 330, 2.6]]) {
      const proto = this._protoFor(tipo, 'city', models); if (!proto) continue;
      const inst = new Instanced(proto, n, this.group);
      for (let k = 0; k < n; k++) {
        const a = (k + Rr() * 0.8) / n * 6.283, r = tr.radius + r0 + Rr() * (r1 - r0), s = 1.7 + Rr() * 1.3;
        _p.set(this.center.x + Math.cos(a) * r, tr.minY - 2, this.center.z + Math.sin(a) * r); _q.setFromEuler(_e.set(0, -a + (Rr() - 0.5) * 0.4, 0)); _s.set(s, s * (0.7 + Rr() * alto), s);
        _m.compose(_p, _q, _s); inst.set(k, _m);
      }
      inst.commit(); this.inst.push(inst);
    }
  }

  _protoFor(type, theme, models) {
    try { return models.buildScenery(type, theme); } catch (e) { console.warn('[kart] buildScenery', type, e); return null; }
  }

  _scenery(def, tr, models, Rr) {
    const T = this.T, theme = this.theme;
    const place = []; // {type, x, y, z, yaw, s}
    const wallAt = (i, side) => { const w = side > 0 ? T.wallR[i] : T.wallL[i]; return isFinite(w) ? w : T.hw[i] + CURB_W + 2.5; };
    const radius = {};
    const radOf = (type) => {
      if (radius[type] != null) return radius[type];
      const pr = this._protoFor(type, theme, models); let r = 1;
      if (pr) { const b = new THREE.Box3().setFromObject(pr); r = Math.max(Math.abs(b.min.x), Math.abs(b.max.x), Math.abs(b.min.z), Math.abs(b.max.z)); }
      return (radius[type] = r);
    };
    const clear = (x, z, r) => { const p = T.project(x, z, -1); const ww = Math.max(T.wallL[p.i], T.wallR[p.i]); return Math.abs(p.lat) - r >= (isFinite(ww) ? ww : T.hw[p.i] + 4) + 0.6; };
    for (const s of def.scenery || []) {
      if (s.type === 'bridge' || s.type === 'tunnel') { this._span(s, tr, models); continue; }
      const d = T.dAtT(s.t);
      T.pointAt(d, 0, _o);
      const i = _o.i;
      const side = -(s.side || 1); // contrato: +1 = izquierda; aquí lateral + = derecha
      const sc = s.scale || 1, thin = s.type === 'banner' || s.type === 'fence' || s.type === 'crowd';
      const r = thin ? 0.4 : radOf(s.type) * sc;
      let lat = side * (T.hw[i] + (s.dist || 2) + (thin ? 0 : r));
      const minL = wallAt(i, side) + 0.6 + r;
      if (Math.abs(lat) < minL) lat = side * minL;
      let ok = false;
      for (let tries = 0; tries < 6 && !ok; tries++) { T.pointAt(d, lat, _o); ok = clear(_o.x, _o.z, r); if (!ok) lat += side * Math.max(3, r * 0.5); }
      if (!ok) continue;
      const yaw = Math.atan2(_o.tx, _o.tz) + (side > 0 ? Math.PI / 2 : -Math.PI / 2);
      place.push({ type: s.type, x: _o.x, y: Math.max(_o.y, T.py[i] - 0.5), z: _o.z, yaw, s: sc });
    }
    // decorado denso procedural
    const fill = { sea: ['coral', 'alga', 'coralB', 'alga', 'rock', 'coral', 'concha'], overworld: ['tree', 'tree', 'tree', 'flowerBed', 'rock', 'tree'], forest: ['tree', 'tree', 'tree', 'tree', 'rock', 'flowerBed'], underground: ['crystal', 'rock', 'crystal', 'rock'], castle: ['rock', 'torch', 'rock', 'lavaFall'], port: ['contenedores', 'cajas', 'palma', 'cajas', 'contenedores', 'palma'], city: ['edificio', 'tree', 'edificioB', 'tree', 'farola'] }[theme] || ['tree'];
    const step = theme === 'forest' ? 5 : theme === 'sea' ? 8 : theme === 'port' || theme === 'city' ? 10 : 7;
    for (let d = 0; d < T.length; d += step) {
      for (const side of [-1, 1]) {
        if (Rr() < 0.35) continue;
        T.pointAt(d, 0, _o); const i = _o.i;
        const base = wallAt(i, side) + 3 + Rr() * (theme === 'castle' ? 6 : 34);
        T.pointAt(d + Rr() * step, side * base, _o);
        // evita otras partes de la pista
        const type = fill[Math.floor(Rr() * fill.length)];
        const sc2 = (0.75 + Rr() * 0.6) * (theme === 'sea' ? 1.5 : 1);
        if (!clear(_o.x, _o.z, radOf(type) * sc2 * 0.8)) continue;
        if (theme === 'castle') { const p = T.project(_o.x, _o.z, -1); if (Math.abs(p.lat) > T.hw[p.i] + 14) continue; }
        place.push({ type, x: _o.x, y: theme === 'castle' ? tr.lavaY + 0.5 : Math.max(tr.minY - 1.5, _o.y - 0.1), z: _o.z, yaw: theme === 'port' || theme === 'city' ? Math.atan2(_o.tx, _o.tz) + Math.round(Rr() * 4) * 1.5708 : Rr() * 6.28, s: sc2, fill: true });
      }
    }
    // público en tribunas junto a la meta
    const sd = T.startIndex * T.step;
    for (const side of [-1, 1]) for (let k = -3; k <= 3; k++) {
      T.pointAt(sd + k * 7, 0, _o); const i = _o.i;
      T.pointAt(sd + k * 7, side * (wallAt(i, side) + 3.5), _o);
      place.push({ type: k % 2 ? 'crowdB' : 'crowd', x: _o.x, y: _o.y, z: _o.z, yaw: Math.atan2(_o.tx, _o.tz) + (side > 0 ? Math.PI / 2 : -Math.PI / 2), s: 1 });
    }
    // agrupar por tipo → instanciar
    const byType = {};
    for (const p of place) (byType[p.type] = byType[p.type] || []).push(p);
    for (const type in byType) {
      const L = byType[type];
      const proto = this._protoFor(type, theme, models);
      if (!proto) continue;
      const inst = new Instanced(proto, L.length, this.group);
      L.forEach((p, j) => { _p.set(p.x, p.y, p.z); _q.setFromEuler(_e.set(0, p.yaw, 0)); _s.set(p.s, p.s, p.s); _m.compose(_p, _q, _s); inst.set(j, _m); });
      inst.commit(); this.inst.push(inst);
      this.protos = this.protos || []; this.protos.push(proto);
    }
  }

  _wind(proto) {
    const u = this.windU || (this.windU = { value: 0 });
    proto.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material;
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uWind = u;
        sh.vertexShader = 'uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          #ifdef USE_INSTANCING
            float ph = instanceMatrix[3].x * 0.21 + instanceMatrix[3].z * 0.17;
          #else
            float ph = 0.0;
          #endif
          float hgt = max(0.0, position.y - 1.5);
          transformed.x += sin(uWind * 1.6 + ph) * 0.045 * hgt;
          transformed.z += cos(uWind * 1.3 + ph * 1.3) * 0.03 * hgt;`);
      };
      m.needsUpdate = true;
    });
  }

  /** puente / túnel: piezas de models.js centradas sobre la calzada (orientadas con la tangente) + tubo continuo en túneles */
  _span(s, tr, models) {
    const T = this.T, len = s.len || 60, d0 = T.dAtT(s.t) - len / 2, d1 = d0 + len;
    const proto = this._protoFor(s.type, this.theme, models);
    const place = [];
    const at = (d, flip) => {
      T.pointAt(d, 0, _o); const i = _o.i;
      const wl = isFinite(T.wallL[i]) ? T.wallL[i] : T.hw[i] + CURB_W + 2;
      return { x: _o.x, y: T.py[i] - 0.06, z: _o.z, yaw: Math.atan2(_o.tx, _o.tz) + (flip ? Math.PI : 0), wl };
    };
    if (s.type === 'tunnel') { place.push(at(d0, true), at(d1, false)); this._tube(d0 + 8, d1 - 8, s); }
    else place.push(at(d0 + 4, false), at((d0 + d1) / 2, false), at(d1 - 4, false));
    if (proto) {
      const box = new THREE.Box3().setFromObject(proto);
      const width = Math.max(4, box.max.x - box.min.x);
      const inst = new Instanced(proto, place.length, this.group);
      place.forEach((p, j) => {
        const sx = Math.max(1, (2 * (p.wl + 0.8)) / (width * (s.type === 'tunnel' ? 0.66 : 0.8)));
        _p.set(p.x, p.y, p.z); _q.setFromEuler(_e.set(0, p.yaw, 0)); _s.set(sx, Math.min(1.3, sx), 1);
        _m.compose(_p, _q, _s); inst.set(j, _m);
      });
      inst.commit(); this.inst.push(inst);
    }
    if (s.type === 'tunnel') { this.tunnels = this.tunnels || []; this.tunnels.push({ d0, d1 }); }
  }

  /** bóveda continua del túnel siguiendo la curva */
  _tube(d0, d1, s) {
    const T = this.T, segA = 18, rows = Math.max(2, Math.ceil((d1 - d0) / 2));
    const pos = [], uv = [], idx = [];
    for (let r = 0; r <= rows; r++) {
      const d = d0 + (d1 - d0) * (r / rows);
      T.pointAt(d, 0, _o); const i = _o.i;
      const R = (isFinite(T.wallL[i]) ? T.wallL[i] : T.hw[i] + 4) + 1.2;
      const cx = _o.x, cz = _o.z, cy = T.py[i] - 0.3, rx = _o.rx, rz = _o.rz;
      for (let a = 0; a <= segA; a++) {
        const th = Math.PI * (a / segA);
        const lat = Math.cos(th) * R, h = Math.sin(th) * R * 0.55;
        pos.push(cx + rx * lat, cy + h, cz + rz * lat);
        uv.push(a / segA * 6, d / 6);
        if (r > 0 && a > 0) { const q0 = (r - 1) * (segA + 1) + a - 1, q1 = r * (segA + 1) + a - 1; idx.push(q0, q1, q0 + 1, q0 + 1, q1, q1 + 1); }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    const mar = this.theme === 'sea', tx = !mar && this.G.tex && this.G.tex.rock ? this.G.tex.rock.clone() : null;
    if (tx) { tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.needsUpdate = true; this.disposables.push(tx); }
    const m = mar ? new THREE.MeshStandardMaterial({ color: 0xbff6ff, transparent: true, opacity: 0.2, roughness: 0.08, metalness: 0.1, side: THREE.DoubleSide, depthWrite: false })   /* túnel de cristal: se ve el mar */
      : new THREE.MeshStandardMaterial({ map: tx, color: this.theme === 'underground' ? 0x6a5a9a : 0x8a7a6a, roughness: 0.95, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = !mar; this.group.add(mesh);
    this.disposables.push(g, m);
    if (mar) {   /* costillas que sostienen el cristal */
      const rg = new THREE.TorusGeometry(1, 0.03, 6, 26, Math.PI), rm = new THREE.MeshStandardMaterial({ color: 0xf4fbff, roughness: 0.4, emissive: 0x2fb8d8, emissiveIntensity: 0.25 }), nr = Math.floor((d1 - d0) / 12) + 1, ri = new THREE.InstancedMesh(rg, rm, nr);
      for (let k = 0; k < nr; k++) { T.pointAt(d0 + k * 12, 0, _o); const i = _o.i, R = (isFinite(T.wallL[i]) ? T.wallL[i] : T.hw[i] + 4) + 1.2; _p.set(_o.x, T.py[i] - 0.3, _o.z); _q.setFromEuler(_e.set(0, Math.atan2(_o.tx, _o.tz), 0)); _s.set(R, R * 0.55, 6); _m.compose(_p, _q, _s); ri.setMatrixAt(k, _m); }
      ri.frustumCulled = false; this.group.add(ri); this.disposables.push(rg, rm);
    }
    // lámparas en el techo
    const lg = new THREE.BoxGeometry(0.5, 0.18, 1.6), lm = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.0, 1.4) });
    const n = Math.floor((d1 - d0) / 7), li = new THREE.InstancedMesh(lg, lm, Math.max(1, n * 2));
    let c = 0;
    for (let k = 0; k < n; k++) for (const side of [-1, 1]) {
      const d = d0 + k * 7 + 3.5; T.pointAt(d, 0, _o); const i = _o.i;
      const R = (isFinite(T.wallL[i]) ? T.wallL[i] : T.hw[i] + 4) + 1.2;
      const th = Math.PI / 2 + side * 0.45, lat = Math.cos(th) * R, h = Math.sin(th) * R * 0.55 - 0.3;
      T.pointAt(d, lat, _o);
      _p.set(_o.x, T.py[i] - 0.3 + h - 0.15, _o.z); _q.setFromEuler(_e.set(0, Math.atan2(_o.tx, _o.tz), 0)); _s.set(1, 1, 1);
      _m.compose(_p, _q, _s); li.setMatrixAt(c++, _m);
    }
    li.count = c; li.frustumCulled = false; this.group.add(li);
    this.disposables.push(lg, lm);
  }

  update(dt, t, focus) {
    if (this.agua) { this.agua.offset.set(t * 0.012, t * 0.008); for (const c of this.peces) { c.g.rotation.y = -t * c.v; c.g.position.y = c.y + Math.sin(t * 0.7 + c.f) * 0.8; } }
    this.skyMat.uniforms.t.value = t;
    if (this.moon) this.moon.lookAt(this.G.cam.cam.position);
    this.sky.position.copy(this.G.cam.cam.position);
    if (this.windU) this.windU.value = t;
    if (this.clouds) for (const c of this.clouds) { c.userData.a += dt * 0.0015 * c.userData.sp; c.position.x = this.center.x + Math.cos(c.userData.a) * c.userData.r; c.position.z = this.center.z + Math.sin(c.userData.a) * c.userData.r; }
    if (this.crystalMats) this.crystalMats.forEach((m, j) => { m.emissiveIntensity = 0.7 + 0.35 * Math.sin(t * 1.3 + j * 2); });
    if (this.caveLights && focus) { this.caveLights.forEach((l, j) => { l.position.set(focus.x + (j ? 18 : -18), focus.y + 10, focus.z + (j ? -12 : 12)); l.intensity = 600 + 200 * Math.sin(t * 2 + j); }); }
  }

  dispose() {
    this.G.scene.remove(this.group);
    for (const i of this.inst) i.dispose();
    for (const d of this.disposables) d.dispose && d.dispose();
    this.group.traverse((o) => { if (o.isInstancedMesh) o.dispose(); });
  }
}
