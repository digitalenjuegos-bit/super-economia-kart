/* Datos muestreados de la pista (puro, sin three.js → testeable en node).
 * Muestras equiespaciadas (≈1 m) a lo largo de la curva cerrada. Para cada muestra:
 *   centro (px,py,pz), tangente horizontal (tx,tz), derecha horizontal (rx,rz) = tangente × arriba,
 *   pendiente lateral por peralte (bk = tan(peralte)), semiancho de calzada (hw),
 *   muros por lado (wallL/wallR: distancia lateral del muro, Infinity = sin muro),
 *   caída (fall: distancia lateral a partir de la cual se cae a lava/vacío, Infinity = no).
 * Convención: lateral > 0 = derecha (sentido de carrera). */

export const CURB_W = 1.6;       // ancho del bordillo (dientes rojo/blanco legibles desde la cámara)
export const CURB_H = 0.12;      // altura del borde exterior del bordillo (solo visual)
export const SHOULDER_W = 6.5;   // franja fuera de pista transitable antes del muro

export class TrackData {
  constructor(n, step) {
    this.N = n; this.step = step; this.length = n * step;
    const F = () => new Float32Array(n);
    this.px = F(); this.py = F(); this.pz = F();
    this.tx = F(); this.ty = F(); this.tz = F();
    this.rx = F(); this.rz = F(); this.bk = F(); this.hw = F();
    this.wallL = F(); this.wallR = F(); this.fall = F(); this.curv = F();
    this.over = F();   // 0..1: tramo elevado que pasa sobre otra parte de la pista (puente)
    this.startIndex = 0;
    this._p = { i: 0, f: 0, lat: 0, along: 0, d: 0, y: 0, dist2: 0 };
  }

  wrap(i) { const n = this.N; return ((i % n) + n) % n; }

  /** Calcula tangentes, derechas y curvatura a partir de los centros. */
  finalize() {
    const n = this.N;
    for (let i = 0; i < n; i++) {
      const a = this.wrap(i - 1), b = this.wrap(i + 1);
      let dx = this.px[b] - this.px[a], dy = this.py[b] - this.py[a], dz = this.pz[b] - this.pz[a];
      const lh = Math.hypot(dx, dz) || 1, l3 = Math.hypot(dx, dy, dz) || 1;
      this.tx[i] = dx / lh; this.tz[i] = dz / lh; this.ty[i] = dy / l3;
      // derecha = tangente × arriba = (-tz, 0, tx)
      this.rx[i] = -this.tz[i]; this.rz[i] = this.tx[i];
    }
    for (let i = 0; i < n; i++) {
      const a = this.wrap(i - 3), b = this.wrap(i + 3);
      const ang = Math.atan2(this.tx[a] * this.tz[b] - this.tz[a] * this.tx[b], this.tx[a] * this.tx[b] + this.tz[a] * this.tz[b]);
      this.curv[i] = ang / (6 * this.step); // rad/m (signo: >0 gira a la derecha)
    }
  }

  /** Proyecta (x,z) sobre la pista. hint = índice previo (búsqueda local) o -1 (global). */
  project(x, z, hint = -1, y = null) {
    const n = this.N;
    let best = 0, bd = Infinity;
    if (hint < 0) {
      for (let i = 0; i < n; i += 2) {
        const dx = x - this.px[i], dz = z - this.pz[i];
        let d = dx * dx + dz * dz;
        if (y != null) { const dy = y - this.py[i]; d += dy * dy * 4; }
        if (d < bd) { bd = d; best = i; }
      }
      hint = best;
    }
    bd = Infinity;
    for (let k = -30; k <= 30; k++) {
      const i = this.wrap(hint + k);
      const dx = x - this.px[i], dz = z - this.pz[i];
      let d = dx * dx + dz * dz;
      if (y != null) { const dy = y - this.py[i]; d += dy * dy * 4; }
      if (d < bd) { bd = d; best = i; }
    }
    // fracción entre best y su vecino siguiente/anterior
    let i0 = best;
    const dxp = x - this.px[i0], dzp = z - this.pz[i0];
    const along0 = dxp * this.tx[i0] + dzp * this.tz[i0];
    if (along0 < 0) i0 = this.wrap(i0 - 1);
    const i1 = this.wrap(i0 + 1);
    const sx = this.px[i1] - this.px[i0], sz = this.pz[i1] - this.pz[i0];
    const sl2 = sx * sx + sz * sz || 1;
    let f = ((x - this.px[i0]) * sx + (z - this.pz[i0]) * sz) / sl2;
    f = Math.min(1, Math.max(0, f));
    const cx = this.px[i0] + sx * f, cz = this.pz[i0] + sz * f;
    const rx = this.rx[i0] + (this.rx[i1] - this.rx[i0]) * f, rz = this.rz[i0] + (this.rz[i1] - this.rz[i0]) * f;
    const rl = Math.hypot(rx, rz) || 1;
    const lat = ((x - cx) * rx + (z - cz) * rz) / rl;
    const p = this._p;
    p.i = i0; p.f = f; p.lat = lat; p.dist2 = bd;
    p.d = (i0 + f) * this.step;                                   // distancia desde la muestra 0
    p.along = this.wrapDist(p.d - this.startIndex * this.step);  // distancia desde la línea de meta
    p.y = this.surfaceY(i0, f, lat);
    return p;
  }

  wrapDist(d) { const L = this.length; return ((d % L) + L) % L; }

  lerp(arr, i0, f) { const i1 = this.wrap(i0 + 1); return arr[i0] + (arr[i1] - arr[i0]) * f; }

  /** Altura de la superficie en una muestra fraccionaria y lateral. */
  surfaceY(i0, f, lat) {
    const cy = this.lerp(this.py, i0, f), bk = this.lerp(this.bk, i0, f), hw = this.lerp(this.hw, i0, f);
    const edge = hw + CURB_W;
    const a = Math.abs(lat);
    if (a <= edge) return cy + lat * bk;
    // fuera de la calzada: arcén plano a la altura del borde y luego talud
    const ey = cy + Math.sign(lat) * edge * bk;
    const out = a - edge - SHOULDER_W;
    if (out <= 0) return ey;
    return ey - Math.min(out * 0.35, 30);
  }

  /** Punto de la pista a distancia d (desde muestra 0) y lateral lat → out {x,y,z,tx,tz,rx,rz,i,f} */
  pointAt(d, lat, out) {
    const L = this.length;
    d = ((d % L) + L) % L;
    const s = d / this.step, i0 = Math.floor(s) % this.N, f = s - Math.floor(s);
    const i1 = this.wrap(i0 + 1);
    const tx = this.tx[i0] + (this.tx[i1] - this.tx[i0]) * f, tz = this.tz[i0] + (this.tz[i1] - this.tz[i0]) * f;
    const tl = Math.hypot(tx, tz) || 1;
    out.tx = tx / tl; out.tz = tz / tl; out.rx = -out.tz; out.rz = out.tx;
    out.x = this.px[i0] + (this.px[i1] - this.px[i0]) * f + out.rx * lat;
    out.z = this.pz[i0] + (this.pz[i1] - this.pz[i0]) * f + out.rz * lat;
    out.y = this.surfaceY(i0, f, lat);
    out.i = i0; out.f = f;
    return out;
  }

  /** distancia (desde muestra 0) de una fracción t∈[0,1) del recorrido */
  dAtT(t) { return this.wrapDist(t * this.length); }
}

/** Interpolación suave de claves {t, v} cíclicas (para peralte/ancho). Cada clave es una "campana" de semiancho hw. */
export function bumpField(keys, t, base, hwT = 0.035) {
  let v = base;
  for (const k of keys) {
    let d = Math.abs(t - k.t); d = Math.min(d, 1 - d);
    if (d < hwT) { const x = d / hwT; const w = 0.5 + 0.5 * Math.cos(Math.PI * x); v += (k.v - base) * w; }
  }
  return v;
}

/** Interpolación lineal por tramos de claves {t, v} cíclicas (t ∈ [0,1)). */
export function pwLinear(keys, t, base) {
  if (!keys || !keys.length) return base;
  const k = keys.slice().sort((a, b) => a.t - b.t);
  if (k.length === 1) return k[0].v;
  for (let j = 0; j < k.length; j++) {
    const a = k[j], b = k[(j + 1) % k.length];
    const ta = a.t, tb = j + 1 < k.length ? b.t : b.t + 1;
    let tt = t; if (tt < ta) tt += 1;
    if (tt >= ta && tt <= tb) { const f = tb > ta ? (tt - ta) / (tb - ta) : 0; return a.v + (b.v - a.v) * f; }
  }
  return k[0].v;
}
