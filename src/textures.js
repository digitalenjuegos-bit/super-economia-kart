// =====================================================================
//  Super Economía Kart — textures.js
//  Texturas procedurales (canvas) de pistas, carteles y portales.
//  Todo el arte es original y se dibuja por código.
// =====================================================================
import * as THREE from 'three';

export const PX = 16;
export const THEMES = ['overworld', 'forest', 'underground', 'castle', 'port', 'city', 'sea'];

// ---------------------------------------------------------------------
//  Utilidades
// ---------------------------------------------------------------------
const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + 0.5) / 16);
const bayer = (x, y) => B4[((y & 3) << 2) + (x & 3)];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
function hash(x, y, s = 0) {
  let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function hexToRgb(h) {
  h = h.replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
}
function mix(a, b, t) {
  const A = hexToRgb(a), B = hexToRgb(b);
  return rgbToHex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t);
}
/** elige un color de una rampa (oscuro→claro) con dithering ordenado */
function ramp(cols, v, x, y) {
  v = clamp(v, 0, 0.9999);
  const f = v * (cols.length - 1);
  let i = Math.floor(f);
  if (f - i > bayer(x, y)) i++;
  return cols[Math.min(i, cols.length - 1)];
}

function makeCanvas(w, h) {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  throw new Error('textures.js: no hay canvas disponible');
}

// Grilla de colores (null = transparente)
class Pix {
  constructor(w, h) { this.w = w; this.h = h; this.d = new Array(w * h).fill(null); }
  get(x, y) { return (x < 0 || y < 0 || x >= this.w || y >= this.h) ? undefined : this.d[y * this.w + x]; }
  set(x, y, c) { if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.d[y * this.w + x] = c; }
  map(rows, pal, ox = 0, oy = 0) {
    for (let y = 0; y < rows.length; y++) for (let x = 0; x < rows[y].length; x++) {
      const ch = rows[y][x];
      if (ch === '.' || ch === ' ') continue;
      const c = pal[ch];
      if (c) this.set(ox + x, oy + y, c);
    }
    return this;
  }
  toCanvas(scale = 1) {
    const c = makeCanvas(this.w * scale, this.h * scale);
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      const col = this.d[y * this.w + x];
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(x * scale, y * scale, scale, scale);
    }
    return c;
  }
  /** contorno exterior: píxeles vacíos con vecino 4-conexo opaco */
  outline(col, { skipBottom = false, diag = false } = {}) {
    const add = [];
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      if (this.get(x, y)) continue;
      const n = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      if (diag) n.push([1, 1], [-1, 1], [1, -1], [-1, -1]);
      for (const [dx, dy] of n) {
        if (skipBottom && dy === -1 && y === this.h - 1) continue;
        if (this.get(x + dx, y + dy)) { add.push([x, y]); break; }
      }
    }
    for (const [x, y] of add) this.set(x, y, col);
    return this;
  }
}

function tex(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

// Glifos (1 = relleno)
const GLYPH = {
  q: [
    '.1111.',
    '11..11',
    '11..11',
    '....11',
    '...11.',
    '..11..',
    '..11..',
    '......',
    '..11..',
  ],
  dollar: [
    '...11...',
    '.111111.',
    '11.11.11',
    '11.11...',
    '.11111..',
    '..11111.',
    '...11.11',
    '11.11.11',
    '.111111.',
    '...11...',
  ],
  dollarS: [
    '.1.',
    '111',
    '1..',
    '111',
    '..1',
    '111',
    '.1.',
  ],
};
function stampGlyph(p, g, ox, oy, fill, shadow, outline) {
  const on = (x, y) => y >= 0 && y < g.length && x >= 0 && x < g[0].length && g[y][x] === '1';
  if (outline) {
    for (let y = -1; y <= g.length; y++) for (let x = -1; x <= g[0].length; x++) {
      if (on(x, y)) continue;
      let near = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (on(x + dx, y + dy)) near = true;
      if (near) p.set(ox + x, oy + y, outline);
    }
  }
  if (shadow) for (let y = 0; y < g.length; y++) for (let x = 0; x < g[0].length; x++)
    if (on(x, y) && !on(x + 1, y + 1)) p.set(ox + x + 1, oy + y + 1, shadow);
  for (let y = 0; y < g.length; y++) for (let x = 0; x < g[0].length; x++)
    if (on(x, y)) p.set(ox + x, oy + y, typeof fill === 'function' ? fill(x, y) : fill);
}

// =====================================================================
//  KART — texturas de alta resolución (estilo juguete propio)
//  Todas tileables (RepeatWrapping), sRGB, mipmaps + anisotropía.
// =====================================================================
let KANISO = 1;
const _kartAll = new Set();
/** Fija la anisotropía para todas las texturas kart (ya creadas y futuras). */
export function setAnisotropy(n) {
  KANISO = Math.max(1, n | 0);
  for (const t of _kartAll) { t.anisotropy = KANISO; t.needsUpdate = true; }
}
function ktex(canvas, { repeat = true, srgb = true } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = KANISO;
  t.needsUpdate = true;
  _kartAll.add(t);
  return t;
}

// --- ruido tileable -------------------------------------------------
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = t => t * t * (3 - 2 * t);
function vnoise(x, y, p, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const m = v => ((v % p) + p) % p;
  const h = (a, b) => hash(m(a), m(b), seed);
  const u = smooth(xf), v = smooth(yf);
  return lerp(lerp(h(xi, yi), h(xi + 1, yi), u), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), u), v);
}
/** fbm periódico: (u,v) en [0,1), periodo base p celdas */
function fbm(u, v, p, oct = 5, seed = 0) {
  let a = 0.5, s = 0, n = 0, f = 1;
  for (let i = 0; i < oct; i++) { s += a * vnoise(u * p * f, v * p * f, p * f, seed + i * 17); n += a; a *= 0.5; f *= 2; }
  return s / n;
}
/** Voronoi periódico: devuelve {f1,f2,id,cx,cy} en unidades de celda */
function voronoi(u, v, p, seed = 0) {
  const x = u * p, y = v * p, xi = Math.floor(x), yi = Math.floor(y);
  let f1 = 9, f2 = 9, id = 0, cx = 0, cy = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const gx = xi + i, gy = yi + j, mx = ((gx % p) + p) % p, my = ((gy % p) + p) % p;
    const px = gx + 0.15 + 0.7 * hash(mx, my, seed), py = gy + 0.15 + 0.7 * hash(mx, my, seed + 1);
    const d = Math.hypot(x - px, y - py);
    if (d < f1) { f2 = f1; f1 = d; id = my * p + mx; cx = px - x; cy = py - y; } else if (d < f2) f2 = d;
  }
  return { f1, f2, id, cx, cy };
}
const rgb = h => hexToRgb(h);
const mixA = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
function rampA(stops, t) { // stops: [[t, [r,g,b]]...]
  t = clamp(t, 0, 1);
  for (let i = 1; i < stops.length; i++) if (t <= stops[i][0]) {
    const [t0, c0] = stops[i - 1], [t1, c1] = stops[i];
    return mixA(c0, c1, (t - t0) / Math.max(1e-6, t1 - t0));
  }
  return stops[stops.length - 1][1];
}
/** pinta un canvas píxel a píxel: fn(u,v,x,y) → [r,g,b,(a)] ; opcional altura para normal map */
function pixCanvas(w, h, fn) {
  const c = makeCanvas(w, h), ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h), d = img.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const col = fn(x / w, y / h, x, y), i = (y * w + x) * 4;
    d[i] = clamp(col[0], 0, 255); d[i + 1] = clamp(col[1], 0, 255); d[i + 2] = clamp(col[2], 0, 255);
    d[i + 3] = col.length > 3 ? clamp(col[3], 0, 255) : 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}
function normalFromHeight(hf, w, h, strength = 2.5) {
  return pixCanvas(w, h, (u, v, x, y) => {
    const H = (xx, yy) => hf[(((yy % h) + h) % h) * w + (((xx % w) + w) % w)];
    const dx = (H(x + 1, y) - H(x - 1, y)) * strength, dy = (H(x, y + 1) - H(x, y - 1)) * strength;
    const n = Math.hypot(dx, dy, 1);
    return [(-dx / n * 0.5 + 0.5) * 255, (dy / n * 0.5 + 0.5) * 255, (1 / n * 0.5 + 0.5) * 255];
  });
}
/** dibuja con envoltura (para que formas que cruzan el borde aparezcan del otro lado) */
function wrapDraw(w, h, x, y, r, fn) {
  for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) {
    if (x + ox + r < 0 || x + ox - r > w || y + oy + r < 0 || y + oy - r > h) continue;
    fn(x + ox, y + oy);
  }
}
const FONT = "'Arial Black', 'Arial Rounded MT Bold', 'Helvetica Neue', Impact, sans-serif";

// --- paletas por tema -------------------------------------------------
const KP = {
  sea: {
    asphalt: '#3a4a66', grain: 1, road: 'road', curb: ['#ff7d62', '#fff6e4'], curbStyle: 'paint',
    grass: { base: ['#1f7a62', '#2a9a78', '#46b892'], blades: ['#1a6a54', '#248a6a', '#38a884', '#5ac8a0', '#8ae0bc'], flowers: ['#ff9ac0', '#ffe07a', '#ffffff', '#ff8a5a'] },
    sand: ['#c8b888', '#ddcf9f', '#f0e6bf'], rock: ['#4a6672', '#5f7f8b', '#7f9fa8'], dirt: ['#7a6e58', '#948870', '#b0a688'],
    crystal: ['#2be0ff', '#ff8ad0', '#d8fffa'],
    sky: [[0, '#58dcea'], [0.55, '#0e86c0'], [1, '#0a5c98']], fog: '#0d679f', sun: '#eafff4',
    crowdShirts: ['#ff7d62', '#ffd23f', '#ffffff', '#18c8c0', '#ff8ad0', '#4a7aff', '#8a5cff'],
  },
  port: {
    asphalt: '#596069', grain: 1, road: 'road', curb: ['#1f6fb8', '#f7f4ea'], curbStyle: 'paint',
    grass: { base: ['#2f8f2a', '#49b234', '#7ad24a'], blades: ['#2a7d22', '#3fa52c', '#5cc23a', '#8ee05a', '#b6f07a'], flowers: ['#ffffff', '#ffe23a', '#ff6f9c', '#ff4040'] },
    sand: ['#a9a69c', '#bab7ac', '#cbc8bc'], rock: ['#7a7f86', '#959aa0', '#b2b6ba'], dirt: ['#7a6a58', '#94836c', '#b09c80'],
    crystal: ['#2bc8ff', '#7a5cff', '#c8f4ff'],
    sky: [[0, '#1f78d8'], [0.55, '#6fc0f0'], [1, '#ffe9c4']], fog: '#cfe6ee', sun: '#fff0c8',
    crowdShirts: ['#1f6fb8', '#ff8a1a', '#ffffff', '#fbd000', '#e52521', '#1fb8a8', '#2a4a8a'],
  },
  city: {
    asphalt: '#3c4152', grain: 0.9, road: 'road', curb: ['#ff4fb8', '#f4f8ff'], curbStyle: 'paint',
    grass: { base: ['#1e4a3a', '#2a6448', '#3a7e58'], blades: ['#1a4232', '#26583e', '#347450', '#4a9468', '#66b484'], flowers: ['#ff8ad0', '#8ae0ff', '#ffffff', '#ffe070'] },
    sand: ['#4a4e62', '#5c6078', '#70758e'], rock: ['#3a3f54', '#4a5068', '#5c637e'], dirt: ['#3a3a4a', '#4c4c5e', '#606074'],
    crystal: ['#18d8ff', '#ff4fb8', '#e0fbff'],
    sky: [[0, '#070a26'], [0.55, '#2a2468'], [1, '#d0589a']], fog: '#3a2f6a', sun: '#ffd0e8',
    crowdShirts: ['#ff4fb8', '#18d8ff', '#ffffff', '#ffe070', '#8a5cff', '#5affb0', '#ff8a1a'],
  },
  overworld: {
    asphalt: '#4e535e', grain: 1, road: 'road', curb: ['#e52521', '#f4f4f4'], curbStyle: 'paint',
    grass: { base: ['#2f8f2a', '#49b234', '#7ad24a'], blades: ['#2a7d22', '#3fa52c', '#5cc23a', '#8ee05a', '#b6f07a'], flowers: ['#ffffff', '#ffe23a', '#ff6f9c', '#ff4040'] },
    sand: ['#d9b46a', '#ecd093', '#fff0c4'], rock: ['#6c6a72', '#8d8a90', '#b6b2b4'], dirt: ['#6a4426', '#8c5a32', '#b07a48'],
    crystal: ['#2bc8ff', '#7a5cff', '#c8f4ff'],
    sky: [[0, '#2f7cf0'], [0.55, '#64b2ff'], [1, '#d6f0ff']], fog: '#bfe2ff', sun: '#fff6d8',
    crowdShirts: ['#e52521', '#049cd8', '#43b047', '#fbd000', '#ffffff', '#ff8a1a', '#a050d8'],
  },
  forest: {
    asphalt: '#565049', grain: 1, road: 'road', curb: ['#8a5428', '#43b047'], curbStyle: 'wood',
    grass: { base: ['#4a6a1e', '#6a8a26', '#9aa83a'], blades: ['#3c5a16', '#56781e', '#7c9a2a', '#b4b23a', '#e0c050'], flowers: ['#ffb040', '#ff6a3a', '#ffe070', '#f0a0ff'] },
    sand: ['#c49058', '#dcae74', '#f2d4a0'], rock: ['#5e5048', '#7e6a5c', '#a88e78'], dirt: ['#5a3418', '#7a4a24', '#a0683a'],
    crystal: ['#ffb43c', '#e0506a', '#fff0b0'],
    sky: [[0, '#2c1e6a'], [0.35, '#8a3a8e'], [0.62, '#ec6a6a'], [0.85, '#ffa848'], [1, '#ffd884']], fog: '#f0a070', sun: '#ffb050',
    crowdShirts: ['#e85a1a', '#ffd040', '#8a3a8e', '#43b047', '#ffffff', '#d03040', '#ff9a60'],
  },
  underground: {
    asphalt: '#3e4558', grain: 0.8, road: 'cave', curb: ['#16d6f0', '#e8fbff'], curbStyle: 'glow',
    grass: { base: ['#0e4a5a', '#16707a', '#22a0a0'], blades: ['#0c3e4c', '#126474', '#1a9098', '#36c8c0', '#8af0e0'], flowers: ['#7af0ff', '#c08cff', '#ffffff', '#5affb0'] },
    sand: ['#5a6a80', '#7a8ca2', '#a8bccc'], rock: ['#222c44', '#34446a', '#566c9a'], dirt: ['#2c3448', '#3e4a62', '#5a6a86'],
    crystal: ['#18d8ff', '#8a4cff', '#e0fbff'],
    sky: [[0, '#02030a'], [0.6, '#081430'], [1, '#14305a']], fog: '#0e2a4a', sun: '#7af0ff',
    crowdShirts: ['#16d6f0', '#8a4cff', '#ffffff', '#5affb0', '#049cd8', '#ff6ad0', '#fbd000'],
  },
  castle: {
    asphalt: '#52413f', grain: 1, road: 'cobble', curb: ['#6e6a74', '#ff7a14'], curbStyle: 'stone',
    grass: { base: ['#2a2224', '#3a2e2c', '#4e3a32'], blades: ['#241c1e', '#3a2c2a', '#523a30', '#6a4632', '#8a5a34'], flowers: ['#ff5a10', '#ffb030', '#ff2a10', '#ffe060'] },
    sand: ['#2a2426', '#3e3434', '#5a4a46'], rock: ['#2a2630', '#423c48', '#6a6070'], dirt: ['#2e221e', '#44302a', '#5e4236'],
    crystal: ['#ff3a2a', '#a01aff', '#ffd0a0'],
    sky: [[0, '#04040e'], [0.5, '#140c2c'], [0.82, '#3a1430'], [1, '#7a2414']], fog: '#2a1424', sun: '#ff6a2a',
    crowdShirts: ['#ff7a14', '#a8264a', '#6e6a74', '#ffd21e', '#ffffff', '#5a2a8a', '#e52521'],
  },
};

// --- texturas -----------------------------------------------------------
function kAsphalt(P, normal) {
  if (P.road === 'cobble') return kCobble(P, normal);
  const S = 512, base = rgb(P.asphalt), hf = new Float32Array(S * S), cave = P.road === 'cave';
  const vein = rgb('#5ad8ff');
  const col = pixCanvas(S, S, (u, v, x, y) => {
    const big = fbm(u, v, 4, 4, 3);            // variación grande
    const mid = fbm(u, v, 32, 3, 9);           // textura media
    const fine = fbm(u, v, 128, 2, 13);        // grano suave (sin puntos sueltos)
    let k = 0.86 + (big - 0.5) * 0.22 + (mid - 0.5) * 0.14 + (fine - 0.5) * 0.12 * P.grain;
    let ht = mid * 0.6 + fine * 0.4;
    if (cave) { // losas de roca pulida, sin purpurina
      const vo = voronoi(u, v, 4, 19);
      k += (hash(vo.id, 7, 19) - 0.5) * 0.10;
      if (vo.f2 - vo.f1 < 0.035) { k *= 0.82; ht -= 0.3; }
    }
    let c = base.map(ch => ch * k);
    const g = hash(x, y, 41);
    if (!cave && g > 0.995) { c = mixA(c, [200, 200, 205], 0.3); ht += 0.12; }        // áridos aislados
    if (g < 0.012) { c = c.map(ch => ch * 0.75); ht -= 0.12; }                        // poros
    const stain = fbm(u, v, 3, 3, 77);
    if (stain > 0.62) c = c.map(ch => ch * (1 - (stain - 0.62) * 0.7));             // manchas de aceite
    // marcas de neumático: bandas oscuras discontinuas a lo largo de V
    for (const tu of [0.27, 0.73]) {
      const d = Math.abs(u - tu - (fbm(0.5, v, 4, 2, 88) - 0.5) * 0.04);
      if (d < 0.035) {
        const on = clamp((fbm(tu, v, 6, 3, 89) - 0.45) * 3, 0, 1);
        c = c.map(ch => ch * (1 - on * 0.13 * (1 - d / 0.035)));
      }
    }
    if (cave) { // vetas cian muy tenues
      const r = 1 - Math.abs(fbm(u, v, 5, 4, 55) - 0.5) * 2;
      if (r > 0.94) c = mixA(c, vein, (r - 0.94) / 0.06 * 0.15);
    }
    hf[y * S + x] = ht;
    return c;
  });
  return { asphalt: col, asphaltNormal: normal ? normalFromHeight(hf, S, S, 6) : null };
}

/** Adoquín de castillo: piedras redondeadas #4a3a3a–#5a4848 con juntas oscuras */
function kCobble(P, normal) {
  const S = 512, hf = new Float32Array(S * S);
  const A = rgb('#4a3a3a'), B = rgb('#5a4848'), J = rgb('#2c2020'), HI = rgb('#8a7270');
  const col = pixCanvas(S, S, (u, v, x, y) => {
    const vo = voronoi(u, v, 8, 23);
    const e = vo.f2 - vo.f1;
    const n = fbm(u, v, 48, 3, 24);
    let ht, c;
    if (e < 0.07) { c = J.map(q => q * (0.85 + n * 0.3)); ht = 0; }
    else {
      const dome = clamp((e - 0.07) * 4, 0, 1);
      ht = 0.35 + dome * 0.5 + (n - 0.5) * 0.15;
      c = mixA(A, B, 0.45 + hash(vo.id, 1, 25) * 0.55 + (n - 0.5) * 0.4);
      const lit = clamp(-(vo.cx * 0.6 + vo.cy * 0.8) * 1.6, -1, 1);              // luz arriba-izq.
      c = lit > 0 ? mixA(c, HI, lit * 0.45 * dome) : c.map(q => q * (1 + lit * 0.18));
      if (e < 0.11) c = c.map(q => q * 0.8);                                         // bisel junto a la junta
      c = c.map(q => q * (0.94 + hash(x, y, 26) * 0.08));
    }
    hf[y * S + x] = ht;
    return c;
  });
  return { asphalt: col, asphaltNormal: normal ? normalFromHeight(hf, S, S, 5) : null };
}

/** Cascada de lava vertical 256×512 (tileable en V; animar offset.y) */
function kLavaFall() {
  const stops = [[0, [120, 14, 4]], [0.3, [220, 50, 6]], [0.6, [255, 120, 12]], [0.85, [255, 214, 70]], [1, [255, 250, 210]]];
  return pixCanvas(256, 512, (u, v) => {
    const w = fbm(u, v, 4, 3, 301) - 0.5;
    const streams = fbm((u + w * 0.15 + 1) % 1, v, 8, 4, 302);                     // corrientes estiradas
    const s2 = vnoise(((u + w * 0.1 + 1) % 1) * 16, v * 2, 16, 303);
    const t = clamp(streams * 0.7 + s2 * 0.45 - 0.1, 0, 1);
    return rampA(stops, t);
  });
}
const _lavaFallTex = { t: null };
/** Textura de cascada de lava para models.js (256×512, mipmaps, RepeatWrapping, sRGB). */
export function getLavaFallTexture() {
  if (!_lavaFallTex.t) _lavaFallTex.t = ktex(kLavaFall());
  return _lavaFallTex.t;
}

function kCurb(P) {
  const W = 192, H = 128, A = rgb(P.curb[0]), B = rgb(P.curb[1]);
  return pixCanvas(W, H, (u, v, x, y) => {
    const blk = Math.floor(x / 96) % 2, lx = x % 96;
    let c = blk ? B : A;
    const n = fbm(u, v, 8, 4, 5);
    if (P.curbStyle === 'wood') {
      const grain = Math.sin((y * 0.35 + fbm(u, v, 4, 3, 2) * 18) * 1.3) * 0.5 + 0.5;
      c = blk ? mixA(B, [255, 255, 255], 0.08) : mixA(A.map(q => q * 0.8), A.map(q => Math.min(255, q * 1.25)), grain);
      if (!blk && (lx === 8 || lx === 87) && (y % 32 > 12 && y % 32 < 18)) c = [60, 40, 30];      // clavos
    } else if (P.curbStyle === 'stone') {
      if (!blk) { const vv = voronoi(u, v, 4, 8); c = mixA(A.map(q => q * 0.8), A, vv.f1); if (vv.f2 - vv.f1 < 0.08) c = A.map(q => q * 0.5); }
      else c = mixA(B, [255, 220, 120], Math.max(0, n - 0.5) * 1.4);                               // piedra incandescente
    } else if (P.curbStyle === 'glow') {
      c = blk ? B : mixA(A, [200, 255, 255], Math.pow(Math.max(0, 1 - Math.abs(lx - 48) / 48), 3) * 0.6);
    }
    // bisel cilíndrico: luz arriba, sombra abajo
    const s = 0.72 + 0.42 * Math.sin(Math.PI * (y + 6) / (H + 12)) - (y > H - 10 ? (y - (H - 10)) * 0.04 : 0);
    c = c.map(q => q * s);
    if (y < 10) c = mixA(c, [255, 255, 255], (10 - y) / 10 * 0.35);                           // brillo superior
    if (lx === 0 || lx === 95) c = c.map(q => q * 0.55);                                        // junta
    c = c.map(q => q * (0.94 + (n - 0.5) * 0.18));                                              // desgaste
    return c;
  });
}

function kStartGrid() {
  const W = 512, H = 128, sq = 32;
  return pixCanvas(W, H, (u, v, x, y) => {
    const on = (Math.floor(x / sq) + Math.floor(y / sq)) % 2 === 0;
    const n = fbm(u, v, 16, 4, 12), g = hash(x, y, 3);
    let c = on ? [236, 236, 232] : [26, 26, 30];
    c = c.map(q => q * (0.9 + (n - 0.5) * 0.25 + (g - 0.5) * 0.08));
    if (on && n < 0.36) c = mixA(c, [90, 92, 100], 0.55);                       // pintura gastada
    if (x % sq === 0 || y % sq === 0) c = c.map(q => q * 0.8);
    return c;
  });
}

function kGrass(P) {
  const S = 512, G = P.grass, b = G.base.map(rgb);
  const c = pixCanvas(S, S, (u, v, x, y) => {
    const n = fbm(u, v, 6, 5, 21), m = fbm(u, v, 24, 3, 22);
    const col = rampA([[0, b[0]], [0.5, b[1]], [1, b[2]]], n * 0.8 + m * 0.35 - 0.1);
    return col.map(q => q * (0.9 + hash(x, y, 2) * 0.15));
  });
  const ctx = c.getContext('2d');
  ctx.lineCap = 'round';
  for (let i = 0; i < 9000; i++) {
    const x = hash(i, 1, 51) * S, y = hash(i, 2, 51) * S, len = 5 + hash(i, 3, 51) * 9;
    const ang = -Math.PI / 2 + (hash(i, 4, 51) - 0.5) * 1.1;
    const shade = fbm(x / S, y / S, 6, 3, 21);
    const ci = clamp(Math.floor(shade * 3 + hash(i, 5, 51) * 2.5), 0, G.blades.length - 1);
    ctx.strokeStyle = G.blades[ci]; ctx.lineWidth = 1.2 + hash(i, 6, 51) * 1.2;
    wrapDraw(S, S, x, y, len, (X, Y) => { ctx.beginPath(); ctx.moveTo(X, Y); ctx.quadraticCurveTo(X + Math.cos(ang) * len * 0.5 + 2, Y + Math.sin(ang) * len * 0.5, X + Math.cos(ang) * len, Y + Math.sin(ang) * len); ctx.stroke(); });
  }
  for (let i = 0; i < 26; i++) { // grupos de flores
    const cx = hash(i, 7, 52) * S, cy = hash(i, 8, 52) * S, col = G.flowers[i % G.flowers.length];
    for (let j = 0; j < 5; j++) {
      const fx = cx + (hash(i, j, 53) - 0.5) * 30, fy = cy + (hash(j, i, 54) - 0.5) * 30, r = 2.6 + hash(i, j, 55) * 1.6;
      wrapDraw(S, S, fx, fy, r * 3, (X, Y) => {
        ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.arc(X + 1.5, Y + 1.5, r * 1.7, 0, 7); ctx.fill();
        ctx.fillStyle = col;
        for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; ctx.beginPath(); ctx.arc(X + Math.cos(a) * r, Y + Math.sin(a) * r, r * 0.85, 0, 7); ctx.fill(); }
        ctx.fillStyle = '#ffd21e'; ctx.beginPath(); ctx.arc(X, Y, r * 0.6, 0, 7); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.beginPath(); ctx.arc(X - r * 0.2, Y - r * 0.25, r * 0.25, 0, 7); ctx.fill();
      });
    }
  }
  return c;
}

function kSand(P) {
  const s = P.sand.map(rgb);
  return pixCanvas(512, 512, (u, v, x, y) => {
    const w = fbm(u, v, 4, 4, 31);
    const rip = Math.sin((v * 22 + w * 3.2 + fbm(u, v, 8, 2, 32) * 0.8) * Math.PI * 2) * 0.5 + 0.5;
    let c = rampA([[0, s[0]], [0.55, s[1]], [1, s[2]]], 0.25 + rip * 0.45 + (w - 0.5) * 0.5);
    const g = hash(x, y, 33);
    c = c.map(q => q * (0.93 + g * 0.12));
    if (g > 0.996) c = [255, 255, 245];
    return c;
  });
}

function kRock(P) {
  const r = P.rock.map(rgb);
  return pixCanvas(512, 512, (u, v) => {
    const vo = voronoi(u, v, 6, 61), n = fbm(u, v, 16, 5, 62);
    const tone = hash(vo.id, 3, 63);
    const light = clamp(0.55 + (vo.cx * -0.6 + vo.cy * -0.8) * 0.9, 0, 1);  // facetas iluminadas arriba-izq
    let c = rampA([[0, r[0]], [0.5, r[1]], [1, r[2]]], light * 0.6 + tone * 0.25 + (n - 0.5) * 0.5);
    const e = vo.f2 - vo.f1;
    if (e < 0.06) c = r[0].map(q => q * 0.45);
    else if (e < 0.12) c = c.map(q => q * 0.78);
    return c;
  });
}

function kLava() {
  const stops = [[0, [30, 6, 4]], [0.35, [70, 14, 6]], [0.55, [190, 30, 4]], [0.72, [255, 110, 10]], [0.88, [255, 210, 60]], [1, [255, 250, 210]]];
  return pixCanvas(512, 512, (u, v) => {
    const wx = fbm(u, v, 3, 4, 71), wy = fbm(u, v, 3, 4, 72);
    const n = fbm((u + wx * 0.35) % 1, (v + wy * 0.35) % 1, 4, 5, 73);
    const vo = voronoi(u, v, 5, 74);
    const crack = clamp(1 - (vo.f2 - vo.f1) * 5, 0, 1);              // ríos brillantes entre placas de costra
    const t = clamp(n * 0.75 + crack * 0.6 - 0.12, 0, 1);
    return rampA(stops, t);
  });
}

function kCrystal(P) {
  const k = P.crystal.map(rgb);
  return pixCanvas(512, 512, (u, v) => {
    const vo = voronoi(u, v, 5, 81);
    const h = hash(vo.id, 1, 82), a = hash(vo.id, 2, 82) * Math.PI * 2;
    const lit = clamp(0.5 + (vo.cx * Math.cos(a) + vo.cy * Math.sin(a)) * 1.4, 0, 1);
    let c = mixA(k[0], k[1], h);
    c = mixA(c.map(q => q * 0.45), mixA(c, k[2], 0.35), lit);
    const e = vo.f2 - vo.f1;
    if (e < 0.04) c = k[2];
    else if (e < 0.1) c = mixA(c, k[2], (0.1 - e) / 0.06 * 0.6);
    const sp = fbm(u, v, 32, 2, 83);
    if (sp > 0.7) c = mixA(c, [255, 255, 255], (sp - 0.7) * 1.5);
    return c;
  });
}

function kDirt(P) {
  const d = P.dirt.map(rgb);
  const c = pixCanvas(512, 512, (u, v, x, y) => {
    const n = fbm(u, v, 5, 5, 91), m = fbm(u, v, 40, 2, 92);
    let col = rampA([[0, d[0]], [0.5, d[1]], [1, d[2]]], n * 0.9 + (m - 0.5) * 0.4);
    // surcos de neumáticos a lo largo de V
    const rut = Math.abs(((u * 4) % 1) - 0.5);
    if (rut < 0.06) col = col.map(q => q * (0.82 + rut * 2));
    return col.map(q => q * (0.92 + hash(x, y, 93) * 0.14));
  });
  const ctx = c.getContext('2d');
  for (let i = 0; i < 160; i++) { // guijarros
    const x = hash(i, 1, 94) * 512, y = hash(i, 2, 94) * 512, r = 1.5 + hash(i, 3, 94) * 3.5;
    wrapDraw(512, 512, x, y, r * 2, (X, Y) => {
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(X + 1, Y + 1.2, r * 1.2, r, 0, 0, 7); ctx.fill();
      ctx.fillStyle = P.rock[1]; ctx.beginPath(); ctx.ellipse(X, Y, r * 1.2, r, 0, 0, 7); ctx.fill();
      ctx.fillStyle = P.rock[2]; ctx.beginPath(); ctx.ellipse(X - r * 0.3, Y - r * 0.3, r * 0.5, r * 0.4, 0, 0, 7); ctx.fill();
    });
  }
  return c;
}

function kBoostPad() {
  const S = 256, c = makeCanvas(S, S), g = c.getContext('2d');
  const bg = g.createLinearGradient(0, 0, S, 0);
  bg.addColorStop(0, '#1a1d2e'); bg.addColorStop(0.5, '#2c3350'); bg.addColorStop(1, '#1a1d2e');
  g.fillStyle = bg; g.fillRect(0, 0, S, S);
  // placa metálica con remaches
  for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(255,255,255,${hash(i, 1, 5) * 0.05})`; g.fillRect(hash(i, 2, 5) * S, hash(i, 3, 5) * S, 2, 1); }
  // bordes laterales con franjas
  for (const x0 of [0, S - 18]) {
    g.fillStyle = '#ffb000'; g.fillRect(x0, 0, 18, S);
    g.save(); g.beginPath(); g.rect(x0, 0, 18, S); g.clip(); g.fillStyle = '#1a1a1a';
    for (let y = -40; y < S + 40; y += 32) { g.beginPath(); g.moveTo(x0, y); g.lineTo(x0 + 18, y - 14); g.lineTo(x0 + 18, y + 2); g.lineTo(x0, y + 16); g.fill(); }
    g.restore();
  }
  // tres chevrones (apuntan hacia -V = hacia delante); periodo S/2 para tileado vertical
  const chevron = (cy) => {
    g.save();
    const path = () => { g.beginPath(); g.moveTo(40, cy + 34); g.lineTo(128, cy - 30); g.lineTo(216, cy + 34); g.lineTo(216, cy + 64); g.lineTo(128, cy); g.lineTo(40, cy + 64); g.closePath(); };
    g.shadowColor = '#ff8a00'; g.shadowBlur = 22; path();
    const gr = g.createLinearGradient(0, cy - 30, 0, cy + 64); gr.addColorStop(0, '#fff3a0'); gr.addColorStop(0.35, '#ffc21a'); gr.addColorStop(1, '#ff6a00');
    g.fillStyle = gr; g.fill(); g.shadowBlur = 0;
    g.lineWidth = 4; g.strokeStyle = '#a03a00'; g.stroke();
    g.beginPath(); g.moveTo(52, cy + 36); g.lineTo(128, cy - 18); g.lineTo(204, cy + 36);
    g.lineWidth = 5; g.strokeStyle = 'rgba(255,255,255,0.75)'; g.stroke();
    g.restore();
  };
  for (const cy of [-96, 32, 160]) chevron(cy);
  return c;
}

function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function shadeHex(hex, f) { const c = rgb(hex); return rgbToHex(...(f >= 0 ? mixA(c, [255, 255, 255], f) : c.map(q => q * (1 + f)))); }

const lum0 = h => { const c = rgb(h); return 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]; };
const _gateCache = new Map();
/** Cartel/arco con letra gigante biselada. color = '#e52521' (A), '#049cd8' (B), '#43b047' (C), '#fbd000' (D) */
export function gateBanner(letter = 'A', color = '#e52521') {
  const key = letter + color;
  if (_gateCache.has(key)) return _gateCache.get(key);
  const W = 512, H = 256, c = makeCanvas(W, H), g = c.getContext('2d');
  // marco dorado
  roundRect(g, 4, 4, W - 8, H - 8, 34);
  let gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#fff2a0'); gr.addColorStop(0.45, '#ffc21a'); gr.addColorStop(1, '#b86a00');
  g.fillStyle = gr; g.fill(); g.lineWidth = 6; g.strokeStyle = '#5a3000'; g.stroke();
  // panel de color
  roundRect(g, 20, 20, W - 40, H - 40, 24);
  gr = g.createLinearGradient(0, 20, 0, H - 20);
  gr.addColorStop(0, shadeHex(color, 0.35)); gr.addColorStop(0.5, color); gr.addColorStop(1, shadeHex(color, -0.45));
  g.fillStyle = gr; g.fill();
  g.save(); g.clip();
  // rayos radiales sutiles
  g.globalAlpha = 0.12; g.fillStyle = '#ffffff';
  for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; g.beginPath(); g.moveTo(W / 2, H / 2); g.arc(W / 2, H / 2, 400, a, a + 0.12); g.fill(); }
  g.globalAlpha = 1;
  // damero en los costados
  for (const x0 of [20, W - 68]) for (let y = 20; y < H - 20; y += 16) for (let x = 0; x < 48; x += 16) {
    g.fillStyle = ((x + y) / 16) % 2 ? 'rgba(255,255,255,0.85)' : 'rgba(0,0,0,0.55)'; g.fillRect(x0 + x, y, 16, 16);
  }
  g.restore();
  g.lineWidth = 5; g.strokeStyle = 'rgba(255,255,255,0.8)'; roundRect(g, 26, 26, W - 52, H - 52, 20); g.stroke();
  // letra con extrusión 3D
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `900 210px ${FONT}`;
  const cx = W / 2, cy = H / 2 + 12;
  for (let i = 12; i > 0; i--) { g.fillStyle = lum0(color) > 150 ? '#5a3000' : shadeHex(color, -0.65 + i * 0.01); g.fillText(letter, cx + i * 0.6, cy + i); }
  const lum = (c => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2])(rgb(color));
  g.lineJoin = 'round'; g.lineWidth = lum > 150 ? 22 : 18; g.strokeStyle = lum > 150 ? '#5a3000' : shadeHex(color, -0.7); g.strokeText(letter, cx, cy);
  gr = g.createLinearGradient(0, cy - 90, 0, cy + 90);
  gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.5, '#ffffff'); gr.addColorStop(0.52, '#e8eef8'); gr.addColorStop(1, '#c4d0e4');
  g.fillStyle = gr; g.fillText(letter, cx, cy);
  g.lineWidth = 4; g.strokeStyle = 'rgba(255,255,255,0.9)'; g.strokeText(letter, cx - 1, cy - 2);
  // brillo vidriado superior
  g.save(); roundRect(g, 20, 20, W - 40, H - 40, 24); g.clip();
  gr = g.createLinearGradient(0, 20, 0, H * 0.55); gr.addColorStop(0, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.beginPath(); g.ellipse(W / 2, 10, W * 0.62, H * 0.42, 0, 0, 7); g.fill();
  g.restore();
  // remaches del marco
  for (const [x, y] of [[14, 14], [W - 14, 14], [14, H - 14], [W - 14, H - 14]]) {
    gr = g.createRadialGradient(x - 2, y - 2, 1, x, y, 7); gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#8a5a00');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill();
  }
  const t = ktex(c, { repeat: false });
  _gateCache.set(key, t);
  return t;
}

function kItemBoxFace() {
  const S = 256, c = makeCanvas(S, S), g = c.getContext('2d');
  roundRect(g, 6, 6, S - 12, S - 12, 36); g.save(); g.clip();
  const gr = g.createLinearGradient(0, 0, S, S);
  ['#18c8b4', '#6fe6ff', '#ffe23a', '#ffb21a', '#18c8b4'].forEach((col, i, a) => gr.addColorStop(i / (a.length - 1), col));
  g.globalAlpha = 0.55; g.fillStyle = gr; g.fillRect(0, 0, S, S);
  g.globalAlpha = 1;
  const rg = g.createRadialGradient(S * 0.5, S * 0.5, 10, S * 0.5, S * 0.5, S * 0.75);
  rg.addColorStop(0, 'rgba(255,255,255,0.35)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rg; g.fillRect(0, 0, S, S);
  // reflejo diagonal
  g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.moveTo(0, 70); g.lineTo(70, 0); g.lineTo(110, 0); g.lineTo(0, 110); g.fill();
  g.restore();
  // borde blanco brillante
  g.lineWidth = 12; g.strokeStyle = 'rgba(255,255,255,0.95)'; g.shadowColor = '#ffffff'; g.shadowBlur = 14;
  roundRect(g, 10, 10, S - 20, S - 20, 32); g.stroke(); g.shadowBlur = 0;
  // "?"
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `900 170px ${FONT}`;
  g.lineJoin = 'round'; g.lineWidth = 14; g.strokeStyle = 'rgba(40,20,90,0.55)'; g.strokeText('$', S / 2 + 4, S / 2 + 18);
  g.shadowColor = 'rgba(255,255,255,0.9)'; g.shadowBlur = 16; g.fillStyle = '#ffffff'; g.fillText('$', S / 2, S / 2 + 12); g.shadowBlur = 0;
  // destellos
  const star = (x, y, r) => { g.fillStyle = '#ffffff'; g.beginPath(); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2, rr = i % 2 ? r * 0.25 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.fill(); };
  star(196, 58, 14); star(60, 200, 10); star(210, 196, 7);
  return c;
}

// --- patrocinadores (marcas inventadas) ---------------------------------
const SPONSORS = [
  { name: 'BANCO ALCANCÍA', tag: 'Ahorra hoy, crece mañana', bg: ['#e52521', '#8a0c0a'], fg: '#ffffff', icon: 'coin' },
  { name: 'SEGUROS ESCUDO', tag: 'Tu respaldo financiero', bg: ['#43b047', '#14601c'], fg: '#fff6c8', icon: 'bars' },
  { name: 'OFERTA & DEMANDA', tag: 'El precio justo', bg: ['#049cd8', '#06386e'], fg: '#ffffff', icon: 'curves' },
  { name: 'TASA CERO', tag: 'Crédito 0% de interés*', bg: ['#fbd000', '#c07800'], fg: '#2a1400', icon: 'zero' },
  { name: 'BOLSA ESTRELLA', tag: 'Invierte con cabeza', bg: ['#7a3cd8', '#2c1066'], fg: '#ffe23a', icon: 'star' },
  { name: 'PIB+', tag: 'Producción que suma', bg: ['#ff8a1a', '#a03a00'], fg: '#ffffff', icon: 'bars' },
  { name: 'COSTO DE OPORTUNIDAD', tag: 'Elige bien, elige ya', bg: ['#1c2440', '#06080e'], fg: '#7af0ff', icon: 'scale' },
  { name: 'MONEDA DE ORO', tag: 'Casa de cambio', bg: ['#ffffff', '#c8d0e0'], fg: '#1c2a5a', icon: 'coin' },
];
function drawIcon(g, kind, x, y, r, fg) {
  g.save(); g.translate(x, y); g.lineJoin = 'round'; g.lineCap = 'round';
  // disco base
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill();
  g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,0.35)'; g.stroke();
  const k = r / 40;
  g.scale(k, k);
  switch (kind) {
    case 'mushroom':
      g.fillStyle = '#e52521'; g.beginPath(); g.arc(0, 2, 30, Math.PI, 0); g.closePath(); g.fill();
      g.fillStyle = '#ffffff'; for (const [a, b, c] of [[-14, -12, 8], [12, -14, 7], [0, -24, 5]]) { g.beginPath(); g.arc(a, b, c, 0, 7); g.fill(); }
      g.fillStyle = '#fff0d0'; roundRect(g, -14, 2, 28, 24, 8); g.fill(); g.strokeStyle = '#2a0a04'; g.lineWidth = 3; g.stroke();
      g.fillStyle = '#2a0a04'; g.fillRect(-7, 8, 4, 9); g.fillRect(4, 8, 4, 9); break;
    case 'shell':
      g.fillStyle = '#fff2c4'; g.beginPath(); g.ellipse(0, 12, 32, 10, 0, 0, 7); g.fill();
      g.fillStyle = '#2eb432'; g.beginPath(); g.arc(0, 10, 28, Math.PI, 0); g.fill();
      g.strokeStyle = '#14601c'; g.lineWidth = 4; g.beginPath(); g.moveTo(-10, 10); g.lineTo(-6, -8); g.lineTo(6, -8); g.lineTo(10, 10); g.moveTo(-6, -8); g.lineTo(-18, -2); g.moveTo(6, -8); g.lineTo(18, -2); g.stroke(); break;
    case 'curves':
      g.lineWidth = 7; g.strokeStyle = '#049cd8'; g.beginPath(); g.moveTo(-26, -24); g.quadraticCurveTo(-4, 14, 26, 24); g.stroke();
      g.strokeStyle = '#e52521'; g.beginPath(); g.moveTo(-26, 24); g.quadraticCurveTo(4, 14, 26, -24); g.stroke();
      g.fillStyle = '#fbd000'; g.beginPath(); g.arc(0, 8, 7, 0, 7); g.fill(); g.strokeStyle = '#2a1400'; g.lineWidth = 3; g.stroke(); break;
    case 'zero':
      g.fillStyle = '#c07800'; g.font = `900 34px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('0%', 0, 3); break;
    case 'star':
      g.fillStyle = '#ffd21e'; g.strokeStyle = '#a06000'; g.lineWidth = 4; g.beginPath();
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? 13 : 32; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr + 3); }
      g.closePath(); g.fill(); g.stroke();
      g.fillStyle = '#2a1400'; g.fillRect(-7, -4, 4, 9); g.fillRect(3, -4, 4, 9); break;
    case 'bars':
      [[-24, 10, '#43b047'], [-8, -4, '#049cd8'], [8, -16, '#fbd000']].forEach(([bx, by, col]) => { g.fillStyle = col; g.fillRect(bx, by, 14, 28 - by); });
      g.strokeStyle = '#e52521'; g.lineWidth = 6; g.beginPath(); g.moveTo(-26, 4); g.lineTo(-2, -12); g.lineTo(24, -28); g.stroke();
      g.fillStyle = '#e52521'; g.beginPath(); g.moveTo(28, -32); g.lineTo(14, -30); g.lineTo(24, -20); g.fill(); break;
    case 'scale':
      g.strokeStyle = '#1c2440'; g.lineWidth = 5; g.beginPath(); g.moveTo(0, -26); g.lineTo(0, 26); g.moveTo(-28, -14); g.lineTo(28, -14); g.moveTo(-14, 26); g.lineTo(14, 26); g.stroke();
      g.fillStyle = '#7af0ff'; g.beginPath(); g.arc(-22, 2, 11, 0, Math.PI); g.fill(); g.fillStyle = '#ffd21e'; g.beginPath(); g.arc(22, 2, 11, 0, Math.PI); g.fill();
      g.beginPath(); g.moveTo(-28, -14); g.lineTo(-33, 2); g.moveTo(-28, -14); g.lineTo(-11, 2); g.moveTo(28, -14); g.lineTo(11, 2); g.moveTo(28, -14); g.lineTo(33, 2); g.lineWidth = 2; g.stroke(); break;
    case 'coin':
      g.fillStyle = '#ffc21a'; g.beginPath(); g.ellipse(0, 0, 26, 32, 0, 0, 7); g.fill(); g.strokeStyle = '#a06000'; g.lineWidth = 5; g.stroke();
      g.fillStyle = '#a06000'; g.font = `900 40px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('$', 0, 2); break;
  }
  g.restore();
}
function kSponsor(sp) {
  const W = 512, H = 128, c = makeCanvas(W, H), g = c.getContext('2d');
  let gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, sp.bg[0]); gr.addColorStop(1, sp.bg[1]);
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  // franjas diagonales decorativas
  g.save(); g.globalAlpha = 0.14; g.fillStyle = '#ffffff';
  for (let x = -60; x < W; x += 46) { g.beginPath(); g.moveTo(x, H); g.lineTo(x + 22, H); g.lineTo(x + 82, 0); g.lineTo(x + 60, 0); g.fill(); }
  g.restore();
  // ribete
  g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillRect(0, 6, W, 4); g.fillRect(0, H - 10, W, 4);
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 0, W, 6); g.fillRect(0, H - 6, W, 6);
  drawIcon(g, sp.icon, 66, H / 2, 42, sp.fg);
  // nombre (ajustado al ancho)
  const maxW = W - 140;
  let size = 52; g.font = `italic 900 ${size}px ${FONT}`;
  while (g.measureText(sp.name).width > maxW && size > 20) { size -= 2; g.font = `italic 900 ${size}px ${FONT}`; }
  g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  const tx = 122, ty = H / 2 + size * 0.3 - 8;
  g.lineJoin = 'round'; g.lineWidth = 8; g.strokeStyle = 'rgba(0,0,0,0.45)'; g.strokeText(sp.name, tx + 3, ty + 3);
  g.fillStyle = sp.fg; g.fillText(sp.name, tx, ty);
  g.font = `700 18px ${FONT}`; g.fillStyle = sp.fg; g.globalAlpha = 0.85; g.fillText(sp.tag, tx + 2, H - 22); g.globalAlpha = 1;
  // brillo superior
  gr = g.createLinearGradient(0, 0, 0, H / 2); gr.addColorStop(0, 'rgba(255,255,255,0.28)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, W, H / 2);
  return c;
}

function kCrowd(P) {
  const W = 512, H = 256, c = makeCanvas(W, H), g = c.getContext('2d');
  let gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#2a2e3e'); gr.addColorStop(1, '#4a5068');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  const skins = ['#ffd8b0', '#f0b888', '#c88858', '#8a5a3a', '#ffe0c8', '#b8f0a0', '#a0d0ff'];
  const rows = 4, rowH = H / rows;
  for (let r = 0; r < rows; r++) {
    const baseY = (r + 1) * rowH;
    g.fillStyle = r % 2 ? '#5a6078' : '#646a84'; g.fillRect(0, baseY - 12, W, 12);   // grada
    g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(0, baseY - 12, W, 2);
    const n = 13, step = W / n;
    for (let i = 0; i < n; i++) {
      const seed = r * 31 + i;
      const x = i * step + step / 2 + (hash(seed, 1, 101) - 0.5) * 10 + (r % 2) * step / 2;
      const scale = 0.85 + hash(seed, 2, 101) * 0.3;
      const shirt = P.crowdShirts[Math.floor(hash(seed, 3, 101) * P.crowdShirts.length)];
      const skin = skins[Math.floor(hash(seed, 4, 101) * skins.length)];
      const armsUp = hash(seed, 5, 101) > 0.5;
      const flag = hash(seed, 6, 101) > 0.82;
      wrapDraw(W, H, x, baseY, 40, (X) => {
        const by = baseY - 12, bw = 22 * scale, bh = 30 * scale;
        // brazos
        g.strokeStyle = shadeHex(shirt, -0.15); g.lineWidth = 6 * scale; g.lineCap = 'round';
        g.beginPath();
        if (armsUp) { g.moveTo(X - bw * 0.4, by - bh * 0.8); g.lineTo(X - bw * 0.75, by - bh * 1.55); g.moveTo(X + bw * 0.4, by - bh * 0.8); g.lineTo(X + bw * 0.75, by - bh * 1.55); }
        else { g.moveTo(X - bw * 0.45, by - bh * 0.8); g.lineTo(X - bw * 0.6, by - bh * 0.25); g.moveTo(X + bw * 0.45, by - bh * 0.8); g.lineTo(X + bw * 0.6, by - bh * 0.25); }
        g.stroke();
        if (armsUp) { g.fillStyle = '#ffffff'; for (const s of [-1, 1]) { g.beginPath(); g.arc(X + s * bw * 0.75, by - bh * 1.58, 3.6 * scale, 0, 7); g.fill(); } }
        // cuerpo
        const sg = g.createLinearGradient(X - bw / 2, 0, X + bw / 2, 0); sg.addColorStop(0, shadeHex(shirt, 0.25)); sg.addColorStop(1, shadeHex(shirt, -0.3));
        g.fillStyle = sg; roundRect(g, X - bw / 2, by - bh, bw, bh, 9 * scale); g.fill();
        // cabeza
        const hy = by - bh - 9 * scale;
        const hg = g.createRadialGradient(X - 3, hy - 3, 1, X, hy, 11 * scale); hg.addColorStop(0, shadeHex(skin, 0.3)); hg.addColorStop(1, shadeHex(skin, -0.2));
        g.fillStyle = hg; g.beginPath(); g.arc(X, hy, 10 * scale, 0, 7); g.fill();
        // gorra / pelo
        g.fillStyle = hash(seed, 7, 101) > 0.5 ? shirt : '#3a2414';
        g.beginPath(); g.arc(X, hy - 2 * scale, 10 * scale, Math.PI * 1.05, Math.PI * 1.95); g.fill();
        // ojos
        g.fillStyle = '#1a1020'; g.fillRect(X - 4 * scale, hy, 2 * scale, 3 * scale); g.fillRect(X + 2 * scale, hy, 2 * scale, 3 * scale);
        if (flag) {
          g.strokeStyle = '#dddddd'; g.lineWidth = 2; g.beginPath(); g.moveTo(X + bw * 0.75, by - bh * 1.55); g.lineTo(X + bw * 0.75, by - bh * 2.6); g.stroke();
          g.fillStyle = P.crowdShirts[(i + r) % P.crowdShirts.length]; g.beginPath(); g.moveTo(X + bw * 0.75, by - bh * 2.6); g.lineTo(X + bw * 0.75 + 22, by - bh * 2.35); g.lineTo(X + bw * 0.75, by - bh * 2.1); g.fill();
        }
      });
    }
  }
  return c;
}

function kSkyTop(P) {
  const c = makeCanvas(4, 512), g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 512);
  for (const [t, col] of P.sky) gr.addColorStop(t, col);
  g.fillStyle = gr; g.fillRect(0, 0, 4, 512);
  return c;
}

const _kartCache = {};
/**
 * Texturas para el juego de karts. `renderer` opcional: si se pasa, usa su anisotropía máxima.
 * Devuelve { asphalt, asphaltNormal, curb, startGrid, grass, sand, rock, lava, crystal, dirt, boostPad,
 *            gateBanner(letter,color), itemBoxFace, sponsorBanners:[...], crowd, skyTop, skyColors }
 */
export function getKartTextures(theme = 'overworld', renderer = null) {
  if (renderer && renderer.capabilities) setAnisotropy(renderer.capabilities.getMaxAnisotropy());
  if (!KP[theme]) theme = 'overworld';
  if (_kartCache[theme]) return _kartCache[theme];
  const P = KP[theme];
  const a = kAsphalt(P, true);
  const res = {
    asphalt: ktex(a.asphalt),
    asphaltNormal: ktex(a.asphaltNormal, { srgb: false }),   // normal map: datos lineales (NoColorSpace)
    curb: ktex(kCurb(P)),
    startGrid: ktex(kStartGrid()),
    grass: ktex(kGrass(P)),
    sand: ktex(kSand(P)),
    rock: ktex(kRock(P)),
    lava: ktex(kLava()),                    // animar con lava.offset.x/y += dt*k
    lavaFall: getLavaFallTexture(),         // 256×512 vertical (cascadas), animar offset.y
    crystal: ktex(kCrystal(P)),
    dirt: ktex(kDirt(P)),
    boostPad: ktex(kBoostPad()),
    gateBanner,
    itemBoxFace: ktex(kItemBoxFace(), { repeat: false }),
    sponsorBanners: SPONSORS.map(sp => ktex(kSponsor(sp))),
    sponsorNames: SPONSORS.map(sp => sp.name),
    crowd: ktex(kCrowd(P)),
    skyTop: ktex(kSkyTop(P), { repeat: false }),
    skyColors: { stops: P.sky.map(s => s[1]), top: P.sky[0][1], horizon: P.sky[P.sky.length - 1][1], fog: P.fog, sun: P.sun },
  };
  _kartCache[theme] = res;
  return res;
}
