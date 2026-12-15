/* Cámara de persecución con muelle, FOV dinámico con la velocidad (66→78), mirar atrás, modos cinematográficos
 * y anti-oclusión: si un decorado/obstáculo se interpone entre el kart y la cámara, ésta se acerca al kart. */
import * as THREE from 'three';

const _v = new THREE.Vector3(), _t = new THREE.Vector3(), _o = {};
const _m = new THREE.Matrix4(), _b = new THREE.Box3();

export const CAM = {
  dist0: 3.3, distK: 0.014, distBoost: 0.55,   // distancia tras el kart (m) = dist0 + v·distK (+ turbo)
  h0: 1.42, hK: 0.006,                          // altura de la cámara sobre el kart
  lookAhead: 6, lookY: 0.95,                    // punto de mira
  fov0: 66, fovSpeed: 8, fovBoost: 4,           // 66 en reposo → 74 a vmax → 78 en turbo
};

export class ChaseCamera {
  constructor(aspect) {
    this.cam = new THREE.PerspectiveCamera(CAM.fov0, aspect, 0.1, 3000);
    this.pos = new THREE.Vector3(0, 5, -10); this.vel = new THREE.Vector3();
    this.look = new THREE.Vector3(); this.lookVel = new THREE.Vector3();
    this.fov = CAM.fov0; this.mode = 'chase'; this.t = 0; this.shakeA = 0;
    this.yawS = 0; this.lean = 0; this.occ = 1;
  }
  setAspect(a) { this.cam.aspect = a; this.cam.updateProjectionMatrix(); }
  shake(a) { this.shakeA = Math.max(this.shakeA, a); }

  /** muelle críticamente amortiguado */
  static spring(x, v, target, w, dt) {
    const f = 1 + 2 * dt * w, oo = w * w, hoo = dt * oo, hhoo = dt * hoo;
    const det = 1 / (f + hhoo);
    const nx = (f * x + dt * v + hhoo * target) * det;
    const nv = (v + hoo * (target - x)) * det;
    return [nx, nv];
  }
  _springVec(p, v, target, w, dt) {
    for (const a of ['x', 'y', 'z']) { const r = ChaseCamera.spring(p[a], v[a], target[a], w, dt); p[a] = r[0]; v[a] = r[1]; }
  }

  snapBehind(k) {
    this.off = null; this.lookOff = null; this._wasCine = false; this.mode = 'chase'; this.occ = 1;
    const fx = Math.sin(k.yaw), fz = Math.cos(k.yaw);
    this.pos.set(k.x - fx * 4, k.y + 1.6, k.z - fz * 4); this.vel.set(0, 0, 0);
    this.look.set(k.x + fx * CAM.lookAhead, k.y + CAM.lookY, k.z + fz * CAM.lookAhead); this.lookVel.set(0, 0, 0);
    this.yawS = k.yaw;
  }

  /** Persecución normal. k: kart visual {x,y,z,yaw,fwd,boost,drift,steer}.
   *  opt: { lookBack, groundY, occlude(ax,ay,az,bx,by,bz)→fracción 0..1 del primer choque, fovAdd } */
  chase(k, dt, opt = {}) {
    // el rumbo de la cámara sigue al kart con algo de retraso (más en derrape)
    let dy = k.yaw - this.yawS; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.yawS += dy * Math.min(1, dt * (k.drift ? 4.5 : 6.5));
    const speed = Math.max(0, k.fwd);
    const dist = CAM.dist0 + speed * CAM.distK + (k.boost ? CAM.distBoost : 0);
    const h = CAM.h0 + speed * CAM.hK;
    const yaw = this.yawS;
    const back = opt.lookBack ? -1 : 1;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    _t.set(k.x - fx * dist * back, k.y + h, k.z - fz * dist * back);
    // lateral leve en derrape (enseña el costado del kart y las chispas)
    if (k.drift) { _t.x += -Math.cos(yaw) * k.drift * 0.55; _t.z += Math.sin(yaw) * k.drift * 0.55; }
    // el muelle actúa sobre el desfase relativo al kart (sin retraso por velocidad)
    _t.x -= k.x; _t.y -= k.y; _t.z -= k.z;
    if (!this.off) { this.off = new THREE.Vector3().copy(this.pos).sub(_v.set(k.x, k.y, k.z)); this.offV = new THREE.Vector3(); }
    if (this.mode !== 'chase') { this.off.copy(this.pos).sub(_v.set(k.x, k.y, k.z)); this.offV.set(0, 0, 0); this.mode = 'chase'; }
    if (opt.lookBack) { this.off.copy(_t); this.offV.set(0, 0, 0); }
    else this._springVec(this.off, this.offV, _t, 8, dt);
    // anti-oclusión: rayo pivote del kart → cámara; acercar rápido, alejar despacio
    let occT = 1;
    if (opt.occlude) {
      const ay = k.y + 1.0;
      const hit = opt.occlude(k.x, ay, k.z, k.x + this.off.x, k.y + this.off.y, k.z + this.off.z);
      if (hit < 1) { const len = Math.hypot(this.off.x, this.off.y + k.y - ay, this.off.z) || 1; occT = Math.max(0.3, hit - 0.45 / len); }
    }
    this.occ = occT < this.occ ? occT : this.occ + (occT - this.occ) * Math.min(1, dt * 2.5);
    const s = this.occ;
    this.pos.set(k.x + this.off.x * s, k.y + 1.0 + (this.off.y - 1.0) * s + (1 - s) * 0.5, k.z + this.off.z * s);
    // nunca por debajo del suelo de la pista
    if (opt.groundY != null && this.pos.y < opt.groundY + 0.9) this.pos.y = opt.groundY + 0.9;
    _t.set(fx * CAM.lookAhead * back, CAM.lookY, fz * CAM.lookAhead * back);
    if (!this.lookOff) { this.lookOff = new THREE.Vector3().copy(_t); this.lookOffV = new THREE.Vector3(); }
    if (this._wasCine) { this.lookOff.copy(this.look).sub(_v.set(k.x, k.y, k.z)); this.lookOffV.set(0, 0, 0); this._wasCine = false; }
    if (opt.lookBack) this.lookOff.copy(_t); else this._springVec(this.lookOff, this.lookOffV, _t, 16, dt);
    this.look.set(k.x + this.lookOff.x, k.y + this.lookOff.y, k.z + this.lookOff.z);
    const fovT = CAM.fov0 + Math.min(1, speed / 25) * CAM.fovSpeed + (k.boost ? CAM.fovBoost : 0) + (opt.fovAdd || 0);
    this.fov += (fovT - this.fov) * Math.min(1, dt * 3.3);
    this.lean += ((k.steer || 0) * -0.035 - this.lean) * Math.min(1, dt * 4);
    this._apply(dt);
  }

  /** Cinemático: posición y punto de mira directos con suavizado. */
  cine(pos, look, dt, w = 3, fov = 55) {
    if (this.mode === 'chase') this.mode = 'cine';
    this._wasCine = true;
    if (dt <= 0) { this.pos.copy(pos); this.look.copy(look); this.vel.set(0, 0, 0); this.lookVel.set(0, 0, 0); }
    else { this._springVec(this.pos, this.vel, pos, w, dt); this._springVec(this.look, this.lookVel, look, w * 1.4, dt); }
    this.fov += (fov - this.fov) * (dt <= 0 ? 0.08 : Math.min(1, dt * 2));
    this.lean *= 0.9;
    this._apply(dt);
  }

  _apply(dt) {
    this.t += dt;
    const c = this.cam;
    c.position.copy(this.pos);
    if (this.shakeA > 0.001) {
      c.position.x += Math.sin(this.t * 87) * this.shakeA; c.position.y += Math.cos(this.t * 71) * this.shakeA;
      this.shakeA *= Math.exp(-dt * 6);
    }
    c.lookAt(this.look);
    c.rotateZ(this.lean);
    if (Math.abs(c.fov - this.fov) > 0.01) { c.fov = this.fov; c.updateProjectionMatrix(); }
    c.updateMatrixWorld();
  }
}

/**
 * Oclusores estáticos para la cámara: AABB mundiales (encogidos un 15 % en horizontal) de cada instancia de
 * decorado de `root`. Se descartan las piezas enormes (montañas, colinas, cielo) y las que cubren la calzada
 * (puentes, túneles, arcos), porque la cámara debe atravesarlas por dentro.
 * Devuelve { boxes: Float32Array(6n), n, grid } con una rejilla de 24 m para consultas rápidas.
 */
export function collectOccluders(root, T) {
  const list = [];
  const push = (b) => {
    const sx = b.max.x - b.min.x, sy = b.max.y - b.min.y, sz = b.max.z - b.min.z;
    if (!(sx > 0.4 && sz > 0.4 && sy > 0.8) || sx > 36 || sz > 36 || sy > 60) return;
    const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
    if (T) { const p = T.project(cx, cz, -1, (b.min.y + b.max.y) / 2); if (Math.abs(p.lat) < T.hw[p.i] + 0.5 && b.min.y < T.py[p.i] + 3) return; }
    const kx = sx * 0.075, kz = sz * 0.075;
    list.push(b.min.x + kx, b.min.y, b.min.z + kz, b.max.x - kx, b.max.y, b.max.z - kz);
  };
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry || o.material && (o.material.transparent || o.material.depthWrite === false)) return;
    const g = o.geometry; if (!g.boundingBox) g.computeBoundingBox();
    if (o.isInstancedMesh) {
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, _m); if (Math.abs(_m.determinant()) < 1e-9) continue;
        _m.premultiply(o.matrixWorld); _b.copy(g.boundingBox).applyMatrix4(_m); push(_b);
      }
    } else { _b.copy(g.boundingBox).applyMatrix4(o.matrixWorld); push(_b); }
  });
  const boxes = new Float32Array(list), n = list.length / 6;
  const grid = new Map(), C = 24;
  for (let j = 0; j < n; j++) {
    const x0 = Math.floor(boxes[j * 6] / C), x1 = Math.floor(boxes[j * 6 + 3] / C), z0 = Math.floor(boxes[j * 6 + 2] / C), z1 = Math.floor(boxes[j * 6 + 5] / C);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) { const key = x * 65536 + z; let a = grid.get(key); if (!a) grid.set(key, a = []); a.push(j); }
  }
  return { boxes, n, grid, C };
}

/** Primer choque (fracción 0..1) del segmento a→b contra AABB [x0,y0,z0,x1,y1,z1]; 1 si no hay. */
export function segBox(ax, ay, az, bx, by, bz, B, o) {
  let t0 = 0, t1 = 1;
  const d = [bx - ax, by - ay, bz - az], a = [ax, ay, az];
  for (let k = 0; k < 3; k++) {
    const lo = B[o + k], hi = B[o + 3 + k];
    if (Math.abs(d[k]) < 1e-9) { if (a[k] < lo || a[k] > hi) return 1; continue; }
    let u = (lo - a[k]) / d[k], w = (hi - a[k]) / d[k];
    if (u > w) { const s = u; u = w; w = s; }
    if (u > t0) t0 = u; if (w < t1) t1 = w;
    if (t0 > t1) return 1;
  }
  return t0 > 0 ? t0 : 1; // si el pivote ya está dentro, no se considera oclusión
}

export function occludeQuery(occ, ax, ay, az, bx, by, bz) {
  if (!occ || !occ.n) return 1;
  const C = occ.C, x0 = Math.floor(Math.min(ax, bx) / C), x1 = Math.floor(Math.max(ax, bx) / C), z0 = Math.floor(Math.min(az, bz) / C), z1 = Math.floor(Math.max(az, bz) / C);
  let best = 1;
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
    const a = occ.grid.get(x * 65536 + z); if (!a) continue;
    for (const j of a) { const h = segBox(ax, ay, az, bx, by, bz, occ.boxes, j * 6); if (h < best) best = h; }
  }
  return best;
}

/** Utilidad: punto de la pista a distancia d con lateral y altura extra. */
export function trackPoint(T, d, lat, up, out = new THREE.Vector3()) {
  T.pointAt(d, lat, _o); out.set(_o.x, _o.y + up, _o.z); return out;
}
export { _v };
