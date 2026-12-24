/* Efectos: sistemas de partículas en GPU (Points con shader, pool sin allocations), líneas de velocidad,
 * pase de postproceso (viñeta + desenfoque radial en turbo). */
import * as THREE from 'three';

const VS = `
attribute float size; attribute vec4 pcolor; attribute float spin;
varying vec4 vC; varying float vSpin;
uniform float uScale;
void main(){
  vC = pcolor; vSpin = spin;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = size * uScale / max(0.1, -mv.z);
}`;
const FS_SOFT = `
varying vec4 vC;
void main(){
  vec2 p = gl_PointCoord - 0.5; float d = length(p);
  float a = smoothstep(0.5, 0.0, d); a *= a;
  if (vC.a * a < 0.004) discard;
  gl_FragColor = vec4(vC.rgb, vC.a * a);
}`;
const FS_SPARK = `
varying vec4 vC;
void main(){
  vec2 p = gl_PointCoord - 0.5; float d = length(p);
  float core = smoothstep(0.5, 0.0, d);
  float a = core * core * (0.6 + 0.4 * smoothstep(0.25, 0.0, d));
  gl_FragColor = vec4(vC.rgb * (1.0 + 2.0 * smoothstep(0.2, 0.0, d)), vC.a * a);
}`;
const FS_SQUARE = `
varying vec4 vC; varying float vSpin;
void main(){
  vec2 p = gl_PointCoord - 0.5;
  float c = cos(vSpin), s = sin(vSpin);
  vec2 q = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  if (abs(q.x) > 0.38 || abs(q.y) > 0.22 * (0.3 + 0.7 * abs(cos(vSpin * 1.7)))) discard;
  gl_FragColor = vC;
}`;

class Pool {
  constructor(scene, max, fs, blending, depthWrite = false) {
    this.max = max; this.n = 0; this.cur = 0;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.size = new Float32Array(max); this.spin = new Float32Array(max);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('spin', new THREE.BufferAttribute(this.spin, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms: { uScale: { value: 400 } }, transparent: true, depthWrite, blending });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false; this.pts.renderOrder = 5;
    scene.add(this.pts);
    // estado
    this.vx = new Float32Array(max); this.vy = new Float32Array(max); this.vz = new Float32Array(max);
    this.life = new Float32Array(max); this.max0 = new Float32Array(max);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max);
    this.r = new Float32Array(max); this.g = new Float32Array(max); this.b = new Float32Array(max); this.a = new Float32Array(max);
    this.drag = new Float32Array(max); this.grav = new Float32Array(max); this.vs = new Float32Array(max); this.floor = new Float32Array(max);
    this.geo = g;
  }
  spawn(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag = 0, grav = 0, floor = -1e9) {
    const i = this.cur; this.cur = (this.cur + 1) % this.max;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz; this.life[i] = life; this.max0[i] = life;
    this.s0[i] = s0; this.s1[i] = s1; this.r[i] = r; this.g[i] = g; this.b[i] = b; this.a[i] = a;
    this.drag[i] = drag; this.grav[i] = grav; this.spin[i] = Math.random() * 6.28; this.vs[i] = (Math.random() - 0.5) * 14; this.floor[i] = floor;
  }
  update(dt) {
    const P = this.pos, C = this.col;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { if (this.size[i] !== 0) { this.size[i] = 0; C[i * 4 + 3] = 0; } continue; }
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.max0[i]);
      const dr = Math.max(0, 1 - this.drag[i] * dt);
      this.vx[i] *= dr; this.vy[i] = this.vy[i] * dr - this.grav[i] * dt; this.vz[i] *= dr;
      P[i * 3] += this.vx[i] * dt; P[i * 3 + 1] += this.vy[i] * dt; P[i * 3 + 2] += this.vz[i] * dt;
      if (P[i * 3 + 1] < this.floor[i]) { P[i * 3 + 1] = this.floor[i]; this.vy[i] *= -0.3; this.vx[i] *= 0.7; this.vz[i] *= 0.7; }
      this.size[i] = this.s1[i] + (this.s0[i] - this.s1[i]) * k;
      this.spin[i] += this.vs[i] * dt;
      C[i * 4] = this.r[i]; C[i * 4 + 1] = this.g[i]; C[i * 4 + 2] = this.b[i];
      C[i * 4 + 3] = this.a[i] * Math.min(1, k * 3) * (k > 0.85 ? (1 - k) / 0.15 * 0.7 + 0.3 : 1);
    }
    const a = this.geo.attributes;
    a.position.needsUpdate = true; a.pcolor.needsUpdate = true; a.size.needsUpdate = true; a.spin.needsUpdate = true;
  }
  clear() { this.life.fill(0); this.update(0); }
  dispose(scene) { scene.remove(this.pts); this.geo.dispose(); this.mat.dispose(); }
}

// chispas de derrape por nivel: 0 amarillo-blanco (cargando), 1 azul, 2 naranja, 3 morado (valores HDR → bloom)
const DRIFT_COL = [[1.6, 1.35, 0.7], [0.35, 0.75, 3.2], [3.2, 1.15, 0.2], [2.4, 0.5, 3.4]];
const _c = new THREE.Color();

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.add = new Pool(scene, 6000, FS_SPARK, THREE.AdditiveBlending);
    this.soft = new Pool(scene, 2600, FS_SOFT, THREE.NormalBlending);
    this.conf = new Pool(scene, 900, FS_SQUARE, THREE.NormalBlending, true);
    this.pools = [this.add, this.soft, this.conf];
    this.ambient = null;
  }
  setScale(h, fov) {
    const s = h / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
    this._scale = s;
    for (const p of this.pools) p.mat.uniforms.uScale.value = s;
    if (this.ambient) this.ambient.mat.uniforms.uScale.value = s;
  }

  /** Chorro de chispas de una rueda trasera en derrape (n por frame). Grandes y saturadas, estilo MK8. */
  driftSparks(x, y, z, lv, sx, sz, n = 6) {
    const c = DRIFT_COL[lv] || DRIFT_COL[0];
    const big = lv ? 0.38 : 0.26;
    for (let k = 0; k < n; k++) {
      const sp = 3 + Math.random() * 5;
      this.add.spawn(x, y + 0.06, z, sx * sp + (Math.random() - 0.5) * 3, 1.2 + Math.random() * 3.6, sz * sp + (Math.random() - 0.5) * 3,
        0.25 + Math.random() * 0.2, big * (0.7 + Math.random() * 0.6), 0.04, c[0], c[1], c[2], 1, 1.2, 16, y + 0.02);
    }
  }
  /** Destello fijo pegado a la rueda mientras dura el derrape (1 por frame). */
  driftGlow(x, y, z, lv) {
    const c = DRIFT_COL[lv] || DRIFT_COL[0];
    const s = lv ? 0.95 : 0.55;
    this.add.spawn(x, y + 0.14, z, 0, 0, 0, 0.05, s, s * 0.8, c[0] * 0.55, c[1] * 0.55, c[2] * 0.55, lv ? 0.95 : 0.6);
  }
  smoke(x, y, z, vx = 0, vz = 0, col = 0xd8d8d8, a = 0.35, size = 0.9) {
    _c.set(col);
    this.soft.spawn(x, y + 0.2, z, vx + (Math.random() - 0.5) * 0.8, 0.8 + Math.random() * 0.8, vz + (Math.random() - 0.5) * 0.8, 0.7 + Math.random() * 0.5, size * 0.5, size * 2.2, _c.r, _c.g, _c.b, a, 1.6, -0.6);
  }
  dust(x, y, z, vx, vz, col = 0x9a7a4a) {
    _c.set(col);
    this.soft.spawn(x, y + 0.15, z, vx * 0.3 + (Math.random() - 0.5) * 2, 1 + Math.random() * 1.5, vz * 0.3 + (Math.random() - 0.5) * 2, 0.6 + Math.random() * 0.4, 0.5, 1.8, _c.r, _c.g, _c.b, 0.55, 2, 2);
  }
  /** Polvo/humo leve que levantan las ruedas a velocidad (a = alfa). */
  kick(x, y, z, vx, vz, col = 0xd8d8d8, a = 0.14, size = 0.4) {
    _c.set(col);
    this.soft.spawn(x + (Math.random() - 0.5) * 0.2, y + 0.08, z + (Math.random() - 0.5) * 0.2, vx + (Math.random() - 0.5) * 0.8, 0.35 + Math.random() * 0.6, vz + (Math.random() - 0.5) * 0.8,
      0.35 + Math.random() * 0.25, size, size * 3.2, _c.r, _c.g, _c.b, a, 2.5, -0.3);
  }
  flame(x, y, z, vx, vy, vz, kind = 0) {
    // kind 0 turbo naranja, 1 azul (mini-turbo), 3 morado; núcleo azul-blanco siempre
    const c = kind === 1 ? [0.25, 0.5, 1.9] : kind === 3 ? [1.2, 0.3, 1.9] : [1.9, 0.72, 0.14];
    /* pocas y breves: antes se acumulaban en una nube blanca que tapaba el kart y el camino */
    for (let j = 0; j < 2; j++) {
      const r = Math.random();
      this.add.spawn(x, y, z, vx * (0.7 + r * 0.4) + (Math.random() - 0.5) * 1.2, vy + Math.random() * 0.9, vz * (0.7 + r * 0.4) + (Math.random() - 0.5) * 1.2,
        0.07 + Math.random() * 0.07, 0.3, 0.08, c[0], c[1], c[2], 0.8, 3);
    }
    this.add.spawn(x, y, z, vx * 0.5, vy * 0.5, vz * 0.5, 0.04, 0.22, 0.1, 0.8, 1.1, 1.6, 0.8, 3);
  }
  burst(x, y, z, col = 0xffd040, n = 60, power = 9) {
    _c.set(col);
    for (let k = 0; k < n; k++) {
      const a = Math.random() * 6.283, b = Math.acos(2 * Math.random() - 1), sp = power * (0.4 + Math.random() * 0.8);
      this.add.spawn(x, y, z, Math.sin(b) * Math.cos(a) * sp, Math.abs(Math.cos(b)) * sp * 0.8 + 2, Math.sin(b) * Math.sin(a) * sp, 0.6 + Math.random() * 0.6, 0.35, 0.05, _c.r * 2.4, _c.g * 2.4, _c.b * 2.4, 1, 1.4, 6);
    }
  }
  confetti(x, y, z, n = 160) {
    const cols = [0xffd23a, 0xff4a4a, 0x4ad0ff, 0x6aff6a, 0xff7ad8, 0xffffff];
    for (let k = 0; k < n; k++) {
      _c.set(cols[k % cols.length]);
      const a = Math.random() * 6.283, sp = 3 + Math.random() * 9;
      this.conf.spawn(x + (Math.random() - 0.5) * 2, y + Math.random(), z + (Math.random() - 0.5) * 2, Math.cos(a) * sp, 6 + Math.random() * 9, Math.sin(a) * sp, 2.2 + Math.random() * 1.5, 0.45, 0.4, _c.r, _c.g, _c.b, 1, 1.8, 7);
    }
  }
  firework(x, y, z, hue) {
    _c.setHSL(hue, 1, 0.6);
    for (let k = 0; k < 110; k++) {
      const a = Math.random() * 6.283, b = Math.acos(2 * Math.random() - 1), sp = 13 + Math.random() * 3;
      this.add.spawn(x, y, z, Math.sin(b) * Math.cos(a) * sp, Math.cos(b) * sp, Math.sin(b) * Math.sin(a) * sp, 1.3 + Math.random() * 0.6, 1.1, 0.2, _c.r * 3, _c.g * 3, _c.b * 3, 1, 1.3, 5);
    }
    this.add.spawn(x, y, z, 0, 0, 0, 0.25, 9, 2, 3, 3, 2.6, 1);
  }
  spark(x, y, z, col = 0xffe080, n = 12, power = 6, size = 0.25) {
    _c.set(col);
    for (let k = 0; k < n; k++) { const a = Math.random() * 6.283, sp = power * (0.3 + Math.random()); this.add.spawn(x, y, z, Math.cos(a) * sp, Math.random() * sp, Math.sin(a) * sp, 0.3 + Math.random() * 0.3, size, 0.04, _c.r * 2, _c.g * 2, _c.b * 2, 1, 2, 12); }
  }
  lavaBubble(x, y, z) {
    this.add.spawn(x, y, z, (Math.random() - 0.5), 4 + Math.random() * 4, (Math.random() - 0.5), 0.8 + Math.random() * 0.5, 0.6, 0.2, 2.6, 0.8, 0.12, 1, 0.3, 10);
  }
  /** Partículas de ambiente por tema (brasas, motas de cristal, luciérnagas, polen) alrededor de la cámara. */
  setAmbient(theme) {
    if (this.ambient) { this.ambient.dispose(this.scene); this.ambient = null; }
    const cfg = AMBIENT[theme]; if (!cfg) return;
    this.ambient = new Ambient(this.scene, cfg);
    if (this._scale) this.ambient.mat.uniforms.uScale.value = this._scale;
  }
  update(dt, focus, t) {
    for (const p of this.pools) p.update(dt);
    if (this.ambient && focus) this.ambient.update(dt, focus, t || 0);
  }
  clear() { for (const p of this.pools) p.clear(); if (this.ambient) { this.ambient.dispose(this.scene); this.ambient = null; } }
  dispose() { for (const p of this.pools) p.dispose(this.scene); if (this.ambient) this.ambient.dispose(this.scene); }
}

// ---------------------------------------------------------------- ambiente
// n partículas en una caja (hx,hy,hz) centrada en el foco; vel = deriva media; col HDR; blink = parpadeo.
const AMBIENT = {
  sea:         { n: 170, hx: 30, hy: 9, hz: 30, y0: -1, vy: [0.7, 1.8], wob: 0.7, size: [0.06, 0.15], cols: [[1.1, 1.7, 1.8], [1.4, 1.8, 1.8]], a: 0.6, blink: 0.5 },
  port:        { n: 70, hx: 30, hy: 7, hz: 30, y0: 0, vy: [-0.1, 0.1], wob: 1.1, size: [0.05, 0.08], cols: [[1.3, 1.35, 1.4]], a: 0.45, blink: 0.4 },
  city:        { n: 150, hx: 32, hy: 10, hz: 32, y0: 0, vy: [-0.05, 0.3], wob: 0.5, size: [0.05, 0.1], cols: [[0.5, 1.6, 2.4], [2.4, 0.6, 1.8], [2.2, 1.9, 0.8]], a: 0.7, blink: 2 },
  castle:      { n: 340, hx: 34, hy: 9, hz: 34, y0: -1, vy: [0.5, 1.5], wob: 0.9, size: [0.09, 0.17], cols: [[3.2, 1.0, 0.18], [3.0, 0.55, 0.1], [3.4, 1.6, 0.4]], a: 1, blink: 3 },
  underground: { n: 260, hx: 32, hy: 10, hz: 32, y0: -1, vy: [-0.1, 0.25], wob: 0.5, size: [0.07, 0.14], cols: [[0.6, 1.6, 2.6], [1.8, 0.7, 2.6], [0.8, 2.4, 1.6]], a: 0.9, blink: 2 },
  forest:      { n: 120, hx: 30, hy: 6, hz: 30, y0: 0, vy: [-0.15, 0.2], wob: 0.8, size: [0.08, 0.13], cols: [[2.6, 2.2, 0.6], [2.2, 2.6, 0.7]], a: 0.85, blink: 1.2 },
  overworld:   { n: 90, hx: 30, hy: 7, hz: 30, y0: 0, vy: [-0.25, 0.05], wob: 0.7, size: [0.05, 0.09], cols: [[1.3, 1.3, 1.15], [1.4, 1.1, 1.2]], a: 0.55, blink: 0.4 },
};
class Ambient {
  constructor(scene, cfg) {
    this.cfg = cfg; const n = cfg.n;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 4); this.size = new Float32Array(n);
    this.vy = new Float32Array(n); this.ph = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      this.pos[i * 3] = (Math.random() * 2 - 1) * cfg.hx; this.pos[i * 3 + 1] = cfg.y0 + Math.random() * cfg.hy; this.pos[i * 3 + 2] = (Math.random() * 2 - 1) * cfg.hz;
      const c = cfg.cols[i % cfg.cols.length]; this.col[i * 4] = c[0]; this.col[i * 4 + 1] = c[1]; this.col[i * 4 + 2] = c[2]; this.col[i * 4 + 3] = cfg.a;
      this.size[i] = cfg.size[0] + Math.random() * (cfg.size[1] - cfg.size[0]);
      this.vy[i] = cfg.vy[0] + Math.random() * (cfg.vy[1] - cfg.vy[0]); this.ph[i] = Math.random() * 100;
    }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('spin', new THREE.BufferAttribute(new Float32Array(n), 1));
    this.mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS_SPARK, uniforms: { uScale: { value: 400 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false; this.pts.renderOrder = 4;
    this.geo = g; scene.add(this.pts);
    this.c = null;
  }
  /** Coordenadas absolutas; se recicla lo que sale de la caja (da paralaje y sensación de velocidad). */
  update(dt, f, t) {
    const C = this.cfg, P = this.pos, n = C.n;
    if (!this.c) { this.c = { x: f.x, y: f.y, z: f.z }; for (let i = 0; i < n; i++) { P[i * 3] += f.x; P[i * 3 + 1] += f.y; P[i * 3 + 2] += f.z; } }
    for (let i = 0; i < n; i++) {
      const ph = this.ph[i];
      P[i * 3] += Math.sin(t * 0.9 + ph) * C.wob * dt;
      P[i * 3 + 1] += this.vy[i] * dt;
      P[i * 3 + 2] += Math.cos(t * 0.7 + ph * 1.3) * C.wob * dt;
      let rx = P[i * 3] - f.x, ry = P[i * 3 + 1] - f.y - C.y0, rz = P[i * 3 + 2] - f.z;
      if (rx > C.hx) P[i * 3] -= 2 * C.hx; else if (rx < -C.hx) P[i * 3] += 2 * C.hx;
      if (rz > C.hz) P[i * 3 + 2] -= 2 * C.hz; else if (rz < -C.hz) P[i * 3 + 2] += 2 * C.hz;
      if (ry > C.hy) P[i * 3 + 1] -= C.hy; else if (ry < 0) P[i * 3 + 1] += C.hy;
      ry = P[i * 3 + 1] - f.y - C.y0;
      // fundido en los bordes de la caja para que no "aparezcan"
      const e = Math.min(1, (C.hy - ry) / 1.5, ry / 1.5 + 0.2);
      this.col[i * 4 + 3] = C.a * Math.max(0, e) * (1 - 0.5 * C.blink / 3 + 0.5 * C.blink / 3 * Math.sin(t * (2 + C.blink * 2) + ph * 7));
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.pcolor.needsUpdate = true;
  }
  dispose(scene) { scene.remove(this.pts); this.geo.dispose(); this.mat.dispose(); }
}

/** Líneas de velocidad (overlay pegado a la cámara). */
export class SpeedLines {
  constructor(camera) {
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uA: { value: 0 }, uCol: { value: new THREE.Color(1, 1, 1) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `varying vec2 vUv; uniform float uT, uA; uniform vec3 uCol;
        float h(float n){ return fract(sin(n) * 43758.5453); }
        void main(){
          vec2 p = vUv * 2.0 - 1.0; p.x *= 1.6;
          float r = length(p), a = atan(p.y, p.x);
          float id = floor(a * 38.0 / 6.2831 * 4.0);
          float rnd = h(id);
          float band = smoothstep(0.35, 0.0, abs(fract(a * 38.0 / 6.2831 * 4.0) - 0.5) - 0.18);
          float run = fract(r * 0.8 - uT * (1.6 + rnd * 1.8) + rnd * 10.0);
          float streak = smoothstep(0.0, 0.25, run) * smoothstep(0.75, 0.3, run);
          float m = band * streak * smoothstep(0.85, 1.45, r) * step(0.62 - 0.22 * min(uA, 1.0), rnd);
          gl_FragColor = vec4(uCol, m * uA * 0.3);
        }`,
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 999;
    camera.add(this.mesh);
  }
  update(t, a) { this.mat.uniforms.uT.value = t; this.mat.uniforms.uA.value = a; this.mesh.visible = a > 0.01; }
  dispose() { this.mesh.parent && this.mesh.parent.remove(this.mesh); this.mesh.geometry.dispose(); this.mat.dispose(); }
}

/** Pase final: viñeta suave + desenfoque radial (velocidad/turbo) + desaturación y viñeta tintada (cámara lenta del portal). */
export const LookShader = {
  uniforms: { tDiffuse: { value: null }, uBlur: { value: 0 }, uVig: { value: 0.32 }, uCenter: { value: new THREE.Vector2(0.5, 0.55) },
    uSat: { value: 1 }, uTint: { value: new THREE.Color(0.05, 0.08, 0.3) }, uTintA: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uBlur, uVig, uSat, uTintA; uniform vec3 uTint; uniform vec2 uCenter; varying vec2 vUv;
    void main(){
      vec2 d = vUv - uCenter;
      vec4 c = texture2D(tDiffuse, vUv);
      if (uBlur > 0.001) {
        float w = smoothstep(0.12, 0.6, length(d));
        vec4 acc = c; float tot = 1.0;
        for (int i = 1; i <= 6; i++) { float s = float(i) / 6.0 * uBlur * w; acc += texture2D(tDiffuse, vUv - d * s); tot += 1.0; }
        c = acc / tot;
      }
      if (uSat < 0.999) { float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722)); c.rgb = mix(vec3(l), c.rgb, uSat); }
      float v = smoothstep(0.95, 0.25, length(d * vec2(1.0, 1.25)));
      c.rgb *= mix(1.0 - uVig, 1.0, v);
      c.rgb = mix(c.rgb, uTint, uTintA * (1.0 - v));
      gl_FragColor = c;
    }`,
};
