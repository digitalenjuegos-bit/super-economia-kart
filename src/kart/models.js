// ============================================================================
//  Super Economía Kart — modelos 3D (personajes, karts, ítems, portales, decorado)
//  Three.js 0.160 · todo procedural, sin archivos externos.
//
//  CONVENCIONES
//  · 1 unidad = 1 m, Y arriba.
//  · El kart MIRA HACIA +Z (userData.forward = (0,0,1)). Así Object3D.lookAt(objetivo)
//    deja el morro apuntando al objetivo. Su derecha es −X.
//  · Origen del kart: en el suelo, centrado entre las 4 ruedas.
//  · steer > 0 = girar a la DERECHA (hacia −X); drift +1 = derrape a la derecha.
//
//  RENDIMIENTO
//  · Casi todo usa UN material compartido "atlas" (MeshPhysicalMaterial con colores por
//    vértice + una textura 16×1 que codifica clearcoat/rugosidad/metalicidad por "ranura").
//    Así cada pieza estática se fusiona en una sola malla => un draw call por nodo animado.
//  · Kart + piloto = 11 draw calls (12 con Bú). Geometrías cacheadas por personaje/tema.
//
//  API (contrato SPEC + extras)
//    CHARACTERS, buildKart(id), buildItemBox(), buildCoin(), buildItem(type),
//    buildGateArch(letter, color), buildScenery(type, theme),
//    animateKart(group, {steer, speed, wheelSpin, drift, boost, t, hop}),
//    animateDriver(group, {emotion, t}),
//    updateModels(t)   ← opcional, 1 vez por frame: viento de árboles, banderas, llamas,
//                         lava, giro de cajas/monedas que tengan userData.update.
//    getCharacter(id), SCENERY_TYPES, ITEM_TYPES
// ============================================================================
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const V3 = THREE.Vector3;
const PI = Math.PI, TAU = Math.PI * 2;

// ---------------------------------------------------------------------------
//  ATLAS de propiedades de material
// ---------------------------------------------------------------------------
export const SLOT = {
  PAINT: 0, PLASTIC: 1, RUBBER: 2, CHROME: 3, SKIN: 4, CLOTH: 5, GLOSS: 6, GOLD: 7,
  METAL: 8, MATTE: 9, SHELL: 10, WOOD: 11, STONE: 12, SATIN: 13, LEAF: 14, BLACK: 15,
};
// [clearcoat, roughness, metalness]
const SLOT_PROPS = [
  [1.0, 0.30, 0.20], // PAINT  (carrocería: clearcoat 1, metalness 0.2)
  [0.35, 0.40, 0.0], // PLASTIC
  [0.0, 0.86, 0.0],  // RUBBER
  [0.0, 0.10, 1.0],  // CHROME
  [0.15, 0.50, 0.0], // SKIN
  [0.0, 0.80, 0.0],  // CLOTH
  [1.0, 0.05, 0.0],  // GLOSS (ojos, gemas)
  [0.5, 0.22, 1.0],  // GOLD
  [0.0, 0.32, 0.85], // METAL
  [0.0, 1.0, 0.0],   // MATTE
  [1.0, 0.16, 0.05], // SHELL (caparazones, hongos brillantes)
  [0.0, 0.75, 0.0],  // WOOD
  [0.0, 0.92, 0.0],  // STONE
  [0.25, 0.55, 0.0], // SATIN
  [0.1, 0.62, 0.0],  // LEAF
  [0.6, 0.25, 0.0],  // BLACK (detalles negros brillantes: pupilas, cejas)
];
const ATLAS_W = 16;
const ATLAS = (() => {
  const d = new Uint8Array(ATLAS_W * 4);
  SLOT_PROPS.forEach((p, i) => {
    d[i * 4] = Math.round(p[0] * 255); d[i * 4 + 1] = Math.round(p[1] * 255);
    d[i * 4 + 2] = Math.round(p[2] * 255); d[i * 4 + 3] = 255;
  });
  const t = new THREE.DataTexture(d, ATLAS_W, 1, THREE.RGBAFormat);
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true;
  return t;
})();

const U_TIME = { value: 0 };

function makeAtlasPhysical() {
  return new THREE.MeshPhysicalMaterial({
    vertexColors: true, color: 0xffffff,
    roughness: 1, metalness: 1, roughnessMap: ATLAS, metalnessMap: ATLAS,
    clearcoat: 1, clearcoatMap: ATLAS, clearcoatRoughness: 0.1, envMapIntensity: 1.0,
  });
}
function makeAtlasStandard() {
  return new THREE.MeshStandardMaterial({
    vertexColors: true, color: 0xffffff, roughness: 1, metalness: 1,
    roughnessMap: ATLAS, metalnessMap: ATLAS,
  });
}
// viento: desplaza vértices altos (copas de árbol)
function addWind(mat, minY, amp) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U_TIME;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 wOrg = (modelMatrix * instanceMatrix * vec4(0.0,0.0,0.0,1.0)).xyz;
      #else
        vec3 wOrg = (modelMatrix * vec4(0.0,0.0,0.0,1.0)).xyz;
      #endif
      float wPh = wOrg.x * 0.21 + wOrg.z * 0.17;
      float wH = max(0.0, transformed.y - ${minY.toFixed(2)});
      transformed.x += sin(uTime * 1.6 + wPh) * ${amp.toFixed(3)} * wH;
      transformed.z += cos(uTime * 1.25 + wPh * 1.3) * ${(amp * 0.7).toFixed(3)} * wH;`);
  };
  mat.customProgramCacheKey = () => 'wind' + minY + amp;
  return mat;
}

const MAT = {
  kart: makeAtlasPhysical(),
  std: makeAtlasStandard(),
  wind: addWind(makeAtlasStandard(), 1.2, 0.035),
  glowWarm: new THREE.MeshStandardMaterial({ color: 0xfff1c8, emissive: 0xffd27a, emissiveIntensity: 2.4, roughness: 0.4 }),
  gold: new THREE.MeshStandardMaterial({ color: 0xffc81e, metalness: 1, roughness: 0.2, emissive: 0x6a4200, emissiveIntensity: 0.55 }),
  star: new THREE.MeshPhysicalMaterial({ color: 0xffe14a, emissive: 0xffb300, emissiveIntensity: 1.25, roughness: 0.18, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05 }),
  bubble: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.02, metalness: 0, transparent: true, opacity: 0.35, iridescence: 1, iridescenceIOR: 1.35, iridescenceThicknessRange: [180, 700], clearcoat: 1, depthWrite: false }),
};
MAT.kart.name = 'kartAtlas'; MAT.std.name = 'sceneryAtlas';
// Karts y pilotos modelados en Blender (modelos/karts.py → src/kart/modelos/karts.glb). Se cargan al final del módulo;
// mientras no estén (o con ?codigo en la dirección) todo se arma en código como antes.
let BLENDER = null;

// ---------------------------------------------------------------------------
//  Geometrías base cacheadas
// ---------------------------------------------------------------------------
const GCACHE = new Map();
function cached(key, fn) { let g = GCACHE.get(key); if (!g) { g = fn(); GCACHE.set(key, g); } return g; }
// ExtrudeGeometry no está indexada => normales planas. Soldar y recalcular para un look "juguete" suave.
function smoothGeo(g, tol = 1e-4) {
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  const m = mergeVertices(g, tol); m.computeVertexNormals(); g.dispose(); return m;
}
const G = {
  sphere: (w = 24, h = 16) => cached(`sph${w}_${h}`, () => new THREE.SphereGeometry(1, w, h)),
  hemi: (w = 24, h = 10) => cached(`hemi${w}_${h}`, () => new THREE.SphereGeometry(1, w, h, 0, TAU, 0, PI / 2)),
  sphPart: (t0, tl, w = 24, h = 12) => cached(`sp${t0}_${tl}_${w}_${h}`, () => new THREE.SphereGeometry(1, w, h, 0, TAU, t0, tl)),
  capsule: (r, len, cs = 4, rs = 12) => cached(`cap${r}_${len}_${cs}_${rs}`, () => new THREE.CapsuleGeometry(r, len, cs, rs)),
  cyl: (rt = 1, rb = 1, rs = 16, open = false) => cached(`cyl${rt}_${rb}_${rs}_${open}`, () => new THREE.CylinderGeometry(rt, rb, 1, rs, 1, open)),
  cone: (rs = 12) => cached(`cone${rs}`, () => new THREE.ConeGeometry(1, 1, rs)),
  torus: (tube, rs = 8, ts = 24, arc = TAU) => cached(`tor${tube}_${rs}_${ts}_${arc}`, () => new THREE.TorusGeometry(1, tube, rs, ts, arc)),
  box: () => cached('box', () => new THREE.BoxGeometry(1, 1, 1)),
  rbox: (w, h, d, seg = 2, r = 0.05) => cached(`rb${w}_${h}_${d}_${seg}_${r}`, () => new RoundedBoxGeometry(w, h, d, seg, r)),
  ico: (detail = 1) => cached(`ico${detail}`, () => new THREE.IcosahedronGeometry(1, detail)),
  // arco "sonrisa" (centro hacia −Y) en el plano XY
  halfDisc: () => cached('halfDisc', () => { const g = new THREE.CylinderGeometry(1, 1, 1, 18, 1, false, -PI / 2, PI); g.rotateX(PI / 2); return g; }),
  smile: (arc, tube) => cached(`smile${arc}_${tube}`, () => {
    const g = new THREE.TorusGeometry(1, tube, 6, 14, arc); g.rotateZ(-PI / 2 - arc / 2); return g;
  }),
};

function mergePlain(geos) {
  const list = geos.map((g) => {
    const c = g.index ? g.toNonIndexed() : g.clone();
    for (const k of Object.keys(c.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') c.deleteAttribute(k);
    if (!c.attributes.uv) c.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(c.attributes.position.count * 2), 2));
    return c;
  });
  return mergeGeometries(list, false);
}

// ---------------------------------------------------------------------------
//  Mesher: acumula piezas (color + ranura de material) y las fusiona
// ---------------------------------------------------------------------------
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new V3(), _s = new V3(), _c = new THREE.Color();
function mirrorGeoX(g) {
  const pos = g.attributes.position.array, nor = g.attributes.normal.array;
  for (let i = 0; i < pos.length; i += 3) { pos[i] = -pos[i]; nor[i] = -nor[i]; }
  for (let t = 0; t < pos.length; t += 9) {
    for (let k = 0; k < 3; k++) {
      let a = pos[t + 3 + k]; pos[t + 3 + k] = pos[t + 6 + k]; pos[t + 6 + k] = a;
      a = nor[t + 3 + k]; nor[t + 3 + k] = nor[t + 6 + k]; nor[t + 6 + k] = a;
    }
  }
}
function invertGeo(g) { // caras hacia dentro
  const pos = g.attributes.position.array, nor = g.attributes.normal.array;
  for (let i = 0; i < nor.length; i++) nor[i] = -nor[i];
  for (let t = 0; t < pos.length; t += 9) for (let k = 0; k < 3; k++) {
    let a = pos[t + 3 + k]; pos[t + 3 + k] = pos[t + 6 + k]; pos[t + 6 + k] = a;
    a = nor[t + 3 + k]; nor[t + 3 + k] = nor[t + 6 + k]; nor[t + 6 + k] = a;
  }
}
class Mesher {
  constructor() { this.parts = []; }
  // p: [x,y,z]|Vector3 · r: [rx,ry,rz]|Quaternion · s: número|[sx,sy,sz]
  add(geo, color, slot = SLOT.PAINT, p = null, r = null, s = 1, mirror = false, opts = null) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (r && r.isQuaternion) _q.copy(r); else if (r) _q.setFromEuler(_e.set(r[0], r[1], r[2], r[3] || 'XYZ')); else _q.identity();
    if (typeof s === 'number') _s.set(s, s, s); else _s.set(s[0], s[1], s[2]);
    if (p && p.isVector3) _p.copy(p); else if (p) _p.set(p[0], p[1], p[2]); else _p.set(0, 0, 0);
    _m4.compose(_p, _q, _s);
    g.applyMatrix4(_m4);
    if (mirror) mirrorGeoX(g);
    if (opts && opts.invert) invertGeo(g);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    _c.set(color);
    const u = (slot + 0.5) / ATLAS_W;
    for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; uv[i * 2] = u; uv[i * 2 + 1] = 0.5; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    this.parts.push(g);
    if (globalThis.__MESHER_DEBUG) globalThis.__MESHER_DEBUG.push([n / 3, (new Error().stack.split('\n').slice(2).find((l) => !l.includes('Mesher.')) || '').replace(/.*models\.js\?*[^:]*:/, '')]);
    return this;
  }
  // pieza + su espejo exacto respecto al plano X=0
  sym(geo, color, slot, p, r, s) { this.add(geo, color, slot, p, r, s); this.add(geo, color, slot, p, r, s, true); return this; }
  // une dos puntos con un cilindro/cápsula
  link(geo, color, slot, a, b, radius, mirror = false) {
    const A = a.isVector3 ? a : new V3(...a), B = b.isVector3 ? b : new V3(...b);
    const d = B.clone().sub(A), len = d.length();
    const q = new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), d.normalize());
    return this.add(geo, color, slot, A.clone().add(B).multiplyScalar(0.5), q, [radius, len, radius], mirror);
  }
  linkSym(geo, color, slot, a, b, radius) { this.link(geo, color, slot, a, b, radius); return this.link(geo, color, slot, a, b, radius, true); }
  // piezas modeladas en Blender para este nodo (modelos/karts.py); K = colores del piloto para las de rol kart/kart2/trim.
  // Devuelve false si no hay (archivo sin cargar o ?codigo): entonces se arma en código como siempre.
  // M = matriz opcional para colocar la pieza (público de las gradas).
  blend(nodo, K, M = null) {
    const L = BLENDER && BLENDER[nodo]; if (!L) return false;
    for (const { geo, rol } of L) {
      const g = geo.clone(); g.userData.blender = true; if (M) g.applyMatrix4(M);
      if (rol !== 'fijo' && K && K[rol] != null) { _c.set(K[rol]); const c = g.attributes.color.array; for (let i = 0; i < c.length; i += 3) { c[i] *= _c.r; c[i + 1] *= _c.g; c[i + 2] *= _c.b; } }
      this.parts.push(g);
    }
    return true;
  }
  // ao: [y0, y1, min] oscurece por altura (oclusión barata); las piezas de Blender ya traen su sombra horneada
  build(ao = null) {
    if (ao) for (const p of this.parts) {
      if (p.userData.blender) continue;
      const pos = p.attributes.position.array, col = p.attributes.color.array;
      for (let i = 0; i < pos.length; i += 3) {
        const y = pos[i + 1];
        let k = (y - ao[0]) / (ao[1] - ao[0]); k = Math.min(1, Math.max(0, k)); k = k * k * (3 - 2 * k);
        const f = ao[2] + (1 - ao[2]) * k;
        col[i] *= f; col[i + 1] *= f; col[i + 2] *= f;
      }
    }
    const g = mergeGeometries(this.parts, false);
    this.parts.forEach((p) => p.dispose());
    this.parts = [];
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

// orientación: +Z local apunta a la normal n, manteniendo "arriba" hacia +Y
const _bx = new V3(), _by = new V3(), _bm = new THREE.Matrix4();
function quatFacing(n, roll = 0, up = null) {
  const z = n.clone().normalize();
  _bx.crossVectors(up || new V3(0, 1, 0), z);
  if (_bx.lengthSq() < 1e-6) _bx.set(1, 0, 0);
  _bx.normalize(); _by.crossVectors(z, _bx);
  _bm.makeBasis(_bx, _by, z);
  const q = new THREE.Quaternion().setFromRotationMatrix(_bm);
  if (roll) q.multiply(new THREE.Quaternion().setFromAxisAngle(new V3(0, 0, 1), roll));
  return q;
}
// punto sobre un elipsoide H = { c: Vector3, r: [rx, ry, rz] }
function onSurf(H, az, el, out = 0) {
  const d = new V3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  const n = new V3(d.x / H.r[0], d.y / H.r[1], d.z / H.r[2]).normalize();
  const p = new V3(d.x * H.r[0], d.y * H.r[1], d.z * H.r[2]).add(H.c).addScaledVector(n, out);
  return { p, n, q: quatFacing(n) };
}
const local = (S, x, y, z) => new V3(x, y, z).applyQuaternion(S.q).add(S.p);

// ---------------------------------------------------------------------------
//  Glifos 3D ($, ?) hechos con tubos (relieve redondeado tipo juguete)
// ---------------------------------------------------------------------------
function tubeGlyph(strokes, radius, dots = [], lo = false) {
  const geos = [];
  for (const pts of strokes) {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new V3(p[0], p[1], 0)), false, 'centripetal');
    geos.push(new THREE.TubeGeometry(curve, lo ? Math.max(2, pts.length * 2) : Math.max(8, pts.length * 7), radius, lo ? 4 : 8, false));
    if (!lo) for (const e of [pts[0], pts[pts.length - 1]]) {
      const s = new THREE.SphereGeometry(radius, 8, 6); s.translate(e[0], e[1], 0); geos.push(s);
    }
  }
  for (const d of dots) { const s = new THREE.SphereGeometry(d[2], 12, 8); s.translate(d[0], d[1], 0); s.scale(1, 1, 0.6); geos.push(s); }
  const g = mergePlain(geos); geos.forEach((x) => x.dispose());
  return g;
}
const GLYPH = {
  // altura total ≈ 1.3 (−0.65..0.65)
  dollar: () => cached('g$', () => tubeGlyph([
    [[0.3, 0.33], [0.12, 0.47], [-0.14, 0.46], [-0.31, 0.3], [-0.24, 0.1], [0.0, 0.0], [0.24, -0.1], [0.31, -0.3], [0.14, -0.46], [-0.12, -0.47], [-0.3, -0.33]],
    [[0, 0.66], [0, 0.38]], [[0, -0.38], [0, -0.66]],
  ], 0.1)),
  dollarLo: () => cached('g$lo', () => tubeGlyph([
    [[0.3, 0.33], [0.12, 0.47], [-0.14, 0.46], [-0.31, 0.3], [-0.24, 0.1], [0.0, 0.0], [0.24, -0.1], [0.31, -0.3], [0.14, -0.46], [-0.12, -0.47], [-0.3, -0.33]],
    [[0, 0.66], [0, 0.38]], [[0, -0.38], [0, -0.66]],
  ], 0.1, [], true)),
  question: () => cached('g?', () => tubeGlyph([
    [[-0.32, 0.28], [-0.2, 0.47], [0.05, 0.53], [0.29, 0.4], [0.3, 0.17], [0.1, 0.02], [0.0, -0.12], [0.0, -0.24]],
  ], 0.12, [[0, -0.5, 0.13]])),
  questionLo: () => cached('g?lo', () => tubeGlyph([
    [[-0.32, 0.28], [-0.2, 0.47], [0.05, 0.53], [0.29, 0.4], [0.3, 0.17], [0.1, 0.02], [0.0, -0.12], [0.0, -0.24]],
  ], 0.12, [[0, -0.5, 0.13]], true)),
};

// ---------------------------------------------------------------------------
//  Letras A-D extruidas (portales)
// ---------------------------------------------------------------------------
function letterShape(L) {
  const s = new THREE.Shape();
  if (L === 'A') {
    s.moveTo(-0.95, -1); s.lineTo(-0.3, 1); s.lineTo(0.3, 1); s.lineTo(0.95, -1); s.lineTo(0.45, -1);
    s.lineTo(0.32, -0.55); s.lineTo(-0.32, -0.55); s.lineTo(-0.45, -1); s.closePath();
    const h = new THREE.Path(); h.moveTo(-0.2, -0.12); h.lineTo(0.2, -0.12); h.lineTo(0, 0.52); h.closePath(); s.holes.push(h);
  } else if (L === 'B') {
    s.moveTo(-0.8, -1); s.lineTo(0.2, -1); s.absarc(0.2, -0.47, 0.53, -PI / 2, PI / 2, false);
    s.absarc(0.12, 0.5, 0.5, -PI / 2, PI / 2, false); s.lineTo(-0.8, 1); s.closePath();
    const h1 = new THREE.Path(); h1.moveTo(-0.33, -0.62); h1.lineTo(0.16, -0.62); h1.absarc(0.16, -0.47, 0.15, -PI / 2, PI / 2, false); h1.lineTo(-0.33, -0.32); h1.closePath();
    const h2 = new THREE.Path(); h2.moveTo(-0.33, 0.33); h2.lineTo(0.1, 0.33); h2.absarc(0.1, 0.5, 0.17, -PI / 2, PI / 2, false); h2.lineTo(-0.33, 0.67); h2.closePath();
    s.holes.push(h1, h2);
  } else if (L === 'C') {
    const a0 = 0.72, a1 = TAU - 0.72;
    s.absarc(0, 0, 1, a0, a1, false);
    s.absarc(0, 0, 0.52, a1, a0, true); s.closePath();
  } else { // D
    s.moveTo(-0.8, -1); s.lineTo(0.0, -1); s.absarc(0.0, 0, 1, -PI / 2, PI / 2, false); s.lineTo(-0.8, 1); s.closePath();
    const h = new THREE.Path(); h.moveTo(-0.33, -0.55); h.lineTo(0.0, -0.55); h.absarc(0.0, 0, 0.55, -PI / 2, PI / 2, false); h.lineTo(-0.33, 0.55); h.closePath();
    s.holes.push(h);
  }
  return s;
}

// ---------------------------------------------------------------------------
//  PERSONAJES
// ---------------------------------------------------------------------------
export const CHARACTERS = [
  { id: 'heroe', name: 'Héroe Económico', weight: 'medio', stats: { speed: 3, accel: 3, handling: 3 },
    colors: { main: 0x12a899, second: 0xff7a1a, kart: 0x12a899, kart2: 0xf4f4f4, trim: 0xff7a1a, accent: 0xffc61a } },
  { id: 'gaston', name: 'Gastón Gasto', weight: 'ligero', stats: { speed: 2, accel: 5, handling: 4 },
    colors: { main: 0x8a4f24, second: 0x5a3aa8, kart: 0xff8a1f, kart2: 0x6b3a1c, trim: 0x5a3aa8, accent: 0xffd21a } },
  { id: 'koopa', name: 'Cata Crédito', weight: 'medio', stats: { speed: 3, accel: 4, handling: 3 },
    colors: { main: 0x2357d8, second: 0xffc61a, kart: 0x2357d8, kart2: 0xfafafa, trim: 0xffc61a, accent: 0x7aa8ff } },
  { id: 'rey', name: 'Rey Inflación', weight: 'pesado', stats: { speed: 5, accel: 1, handling: 2 },
    colors: { main: 0xe0302a, second: 0x6a2cb0, kart: 0x26262e, kart2: 0xe0302a, trim: 0xffc21a, accent: 0x6a2cb0 } },
  { id: 'tasa', name: 'Toni Tasa', weight: 'ligero', stats: { speed: 2, accel: 5, handling: 5 },
    colors: { main: 0xdfe4ec, second: 0x2a6fe8, kart: 0x2a6fe8, kart2: 0xffffff, trim: 0xff7a1a, accent: 0x8dffb8 } },
  { id: 'dina', name: 'Dina Dividendo', weight: 'medio', stats: { speed: 3, accel: 3, handling: 4 },
    colors: { main: 0xff9ec4, second: 0x1fb8a8, kart: 0x1fb8a8, kart2: 0xffffff, trim: 0xff7aa8, accent: 0xffc61a } },
  { id: 'princesa', name: 'Ofelia Oferta', weight: 'medio', stats: { speed: 3, accel: 3, handling: 4 },
    colors: { main: 0x8a3fd8, second: 0x22c8a0, kart: 0x8a3fd8, kart2: 0xffffff, trim: 0x22c8a0, accent: 0xffd23a } },
  { id: 'boo', name: 'Burbuja Bursátil', weight: 'ligero', stats: { speed: 4, accel: 3, handling: 3 },
    colors: { main: 0xbfeeff, second: 0x2fc45a, kart: 0xece8ff, kart2: 0x5ad7ff, trim: 0x2fc45a, accent: 0xff7ac0 } },
];
export function getCharacter(id) { return CHARACTERS.find((c) => c.id === id) || CHARACTERS[0]; }

// colores comunes
const C = {
  white: 0xffffff, black: 0x14141a, eyeWhite: 0xfdfdfd, dark: 0x2a2c33, rubber: 0x1d1d22,
  chrome: 0xc9ced8, gold: 0xffc21a, mouth: 0x7a0f22, tongue: 0xff6f8a, glove: 0xfafafa, blush: 0xff8fa3,
};

// ---- rasgos faciales -------------------------------------------------------
function addEye(m, H, az, el, s, iris, variant, o = {}) {
  const w = o.w || 0.68;
  if (variant === 'hit') {
    const S = onSurf(H, az, el, 0.004);
    const cap = G.capsule(0.11, 0.8, 3, 6);
    m.add(cap, C.black, SLOT.BLACK, S.p, S.q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new V3(0, 0, 1), PI / 4)), [s * 0.9, s * 0.7, s * 0.6]);
    m.add(cap, C.black, SLOT.BLACK, S.p, S.q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new V3(0, 0, 1), -PI / 4)), [s * 0.9, s * 0.7, s * 0.6]);
    return;
  }
  if (variant === 'happy') {
    const S = onSurf(H, az, el, 0.002);
    m.add(G.smile(PI * 0.8, 0.2), C.black, SLOT.BLACK, local(S, 0, -s * 0.15, 0), S.q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new V3(0, 0, 1), PI)), [s * 0.42, s * 0.42, s * 0.5]);
    return;
  }
  const S = onSurf(H, az, el, -s * (o.sink ?? 0.18));
  if (o.solid) {
    m.add(G.sphere(12, 8), C.black, SLOT.GLOSS, S.p, S.q, [s * w, s, s * 0.45]);
    m.add(G.sphere(6, 4), C.white, SLOT.GLOSS, local(S, -s * 0.15, s * 0.35, s * 0.4), S.q, [s * 0.16, s * 0.22, s * 0.08]);
    return;
  }
  const lookX = (o.lookX || 0) * s, lookY = (o.lookY || 0) * s;
  m.add(G.sphere(14, 8), o.white || C.eyeWhite, SLOT.GLOSS, S.p, S.q, [s * w, s, s * 0.5]);
  if (iris !== null) m.add(G.sphere(8, 6), iris, SLOT.GLOSS, local(S, lookX * 0.8, -s * 0.12 + lookY, s * 0.36), S.q, [s * w * 0.66, s * 0.66, s * 0.2]);
  const pr = o.pupil || 0.38;
  m.add(G.sphere(8, 5), C.black, SLOT.GLOSS, local(S, lookX, -s * 0.14 + lookY, s * 0.43), S.q, [s * w * pr, s * pr * 1.05, s * 0.14]);
  m.add(G.sphere(6, 4), C.white, SLOT.GLOSS, local(S, -s * 0.18 * Math.sign(az || 1) * 0 - s * 0.14, s * 0.12 + lookY, s * 0.52), S.q, [s * 0.15, s * 0.19, s * 0.06]);
  m.add(G.sphere(5, 3), C.white, SLOT.GLOSS, local(S, s * 0.12, -s * 0.36 + lookY, s * 0.5), S.q, [s * 0.07, s * 0.07, s * 0.04]);
  if (o.lashes) {
    const sgn = Math.sign(az);
    for (let i = 0; i < 2; i++) {
      m.add(G.capsule(0.05, 0.5, 2, 5), C.black, SLOT.BLACK, local(S, sgn * s * (0.28 + i * 0.12), s * (0.82 - i * 0.12), s * 0.18), S.q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new V3(0, 0, 1), -sgn * (0.5 + i * 0.35))), [s * 0.5, s * 0.5, s * 0.5]);
    }
  }
  if (o.lid) { // párpado superior (mirada decidida/enojada)
    m.add(G.sphPart(0, PI * 0.38, 16, 6), o.lid, SLOT.SKIN, local(S, 0, s * 0.02, s * 0.02), S.q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new V3(1, 0, 0), PI / 2 - 0.25)).multiply(new THREE.Quaternion().setFromAxisAngle(new V3(0, 1, 0), 0)), [s * w * 1.08, s * 0.56, s * 1.06]);
  }
}
function addBrow(m, H, az, el, len, thick, tilt, color) {
  const S = onSurf(H, az, el, thick * 0.3);
  const sgn = Math.sign(az) || 1;
  m.add(G.capsule(0.5, 1, 2, 6), color, SLOT.BLACK, S.p, S.q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new V3(0, 0, 1), PI / 2 + sgn * tilt)), [thick, len, thick * 0.7]);
}
function addMouth(m, H, az, el, size, variant, o = {}) {
  const S = onSurf(H, az, el, 0.002);
  if (variant === 'happy') {
    m.add(G.halfDisc(), C.mouth, SLOT.GLOSS, local(S, 0, size * 0.12, -size * 0.04), S.q, [size * 0.62, size * 0.62, size * 0.12]);
    m.add(G.sphere(8, 6), C.tongue, SLOT.SKIN, local(S, 0, -size * 0.3, size * 0.02), S.q, [size * 0.34, size * 0.16, size * 0.08]);
    return;
  }
  if (variant === 'hit') {
    m.add(G.torus(0.28, 5, 12), C.mouth, SLOT.BLACK, S.p, S.q, [size * 0.22, size * 0.28, size * 0.3]);
    return;
  }
  const frown = o.frown ? PI : 0;
  m.add(G.smile(o.arc || PI * 0.7, o.tube || 0.22), o.color || C.mouth, SLOT.BLACK, S.p, S.q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new V3(0, 0, 1), frown)), [size * 0.5, size * 0.5 * (o.sy || 0.8), size * 0.5]);
}
function addBlush(m, H, az, el, s) {
  const S = onSurf(H, az, el, -s * 0.12);
  m.add(G.sphere(6, 4), C.blush, SLOT.SKIN, S.p, S.q, [s, s * 0.6, s * 0.3]);
}
function addOnSurf(m, H, az, el, out, geo, color, slot, scale, roll = 0, extraQ = null) {
  const S = onSurf(H, az, el, out);
  let q = roll ? S.q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new V3(0, 0, 1), roll)) : S.q;
  if (extraQ) q = q.clone().multiply(extraQ);
  m.add(geo, color, slot, S.p, q, scale);
  return S;
}
const qAxis = (x, y, z, a) => new THREE.Quaternion().setFromAxisAngle(new V3(x, y, z).normalize(), a);

// sombrero de hongo (perfil de revolución). R radio, H alto
const CAP_PROFILE = [[0.42, -0.06], [0.7, -0.07], [0.92, -0.02], [1.0, 0.08], [0.99, 0.25], [0.92, 0.46], [0.78, 0.68], [0.56, 0.86], [0.3, 0.97], [0.0, 1.0]];
// mancha sobre la superficie real del sombrero (u: 0 = borde, 1 = cima)
function capSpot(m, base, R, H, az, u, size, color, slot = SLOT.SHELL) {
  const P = CAP_PROFILE, i0 = 3, n = P.length - 1 - i0;
  const f = Math.min(0.999, Math.max(0, u)) * n, i = i0 + Math.floor(f), k = f - Math.floor(f);
  const a = P[i], b = P[i + 1];
  const r = (a[0] + (b[0] - a[0]) * k) * R, y = (a[1] + (b[1] - a[1]) * k) * H;
  const dx = (b[0] - a[0]) * R, dy = (b[1] - a[1]) * H;
  const nr = dy, ny = -dx, l = Math.hypot(nr, ny) || 1;
  const dir = new V3(Math.sin(az), 0, Math.cos(az));
  const nrm = new V3(dir.x * nr / l, ny / l, dir.z * nr / l);
  const p = base.clone().add(new V3(dir.x * r, y, dir.z * r)).addScaledVector(nrm, -size * 0.17);
  m.add(G.sphere(14, 8), color, slot, p, quatFacing(nrm), [size, size, size * 0.25]);
}
function mushroomCapGeo(R, H, seg = 28) {
  return cached(`mcap${R}_${H}_${seg}`, () => {
    const pts = CAP_PROFILE.map(([x, y]) => new THREE.Vector2(x * R, y * H));
    return new THREE.LatheGeometry(pts, seg);
  });
}
// caparazón (domo) R radio, H alto, más borde
function shellDomeGeo(R, H) {
  return cached(`shell${R}_${H}`, () => {
    const pts = [[0.0, 0.0], [0.6, 0.0], [0.9, 0.02], [1.0, 0.12], [0.97, 0.4], [0.85, 0.66], [0.62, 0.88], [0.32, 0.98], [0.0, 1.0]]
      .map(([x, y]) => new THREE.Vector2(x * R, y * H));
    return new THREE.LatheGeometry(pts, 14);
  });
}
// coloca hexágonos sobre un domo (centro c, radios rx, ry; orientado hacia dir)
function addHexPlates(m, center, R, H, color, rim, baseQ) {
  const hex = G.cyl(1, 1, 6);
  const D = { c: new V3(0, 0, 0), r: [R, H, R] };
  const put = (az, el, size) => {
    const S = onSurf(D, az, el, 0.0);
    const q = baseQ.clone().multiply(S.q).multiply(qAxis(1, 0, 0, PI / 2)).multiply(qAxis(0, 1, 0, PI / 6));
    const p = S.p.clone().applyQuaternion(baseQ).add(center);
    m.add(hex, rim, SLOT.SHELL, p, q, [size * 1.12, 0.02, size * 1.12]);
    m.add(hex, color, SLOT.SHELL, p.clone().add(S.n.clone().applyQuaternion(baseQ).multiplyScalar(0.012)), q, [size, 0.02, size]);
  };
  // la "Y" del domo local es la dirección hacia afuera
  put(0, PI / 2 - 0.001, R * 0.3);
  for (let i = 0; i < 6; i++) put(i * PI / 3, 0.62, R * 0.27);
}

// ---------------------------------------------------------------------------
//  Definición por personaje: cabeza (variantes), torso, brazos
//  Espacio del piloto: origen = cadera sobre el asiento, +Z adelante.
//  Pivote de cabeza en (0, 0.33, 0). Hombros en (±0.16, 0.27, 0).
// ---------------------------------------------------------------------------
const NECK = new V3(0, 0.33, 0.0);
const SHOULDER = new V3(0.155, 0.27, 0.0);
const HAND = new V3(0.105, 0.245, 0.30); // agarre del volante (espacio piloto)

function stdTorso(m, o) {
  // torso
  m.add(G.sphere(12, 8), o.shirt, o.shirtSlot ?? SLOT.CLOTH, [0, 0.17, 0], null, [0.165, 0.185, 0.145]);
  // piernas hacia los pedales
  const leg = G.capsule(0.055, 0.2, 2, 6);
  m.sym(leg, o.legs, SLOT.CLOTH, [0.075, 0.055, 0.15], [PI / 2 - 0.15, 0, 0], 1);
  m.sym(G.sphere(8, 6), o.shoes, SLOT.SATIN, [0.08, 0.06, 0.32], [-0.2, 0, 0], [0.065, 0.06, 0.095]);
}
function armGeo(sleeve, glove, o = {}) {
  const m = new Mesher();
  const len = o.len || 0.2;
  m.add(G.capsule(o.r || 0.045, len, 2, 8), sleeve, o.sleeveSlot ?? SLOT.CLOTH, [0, 0, len / 2 + 0.02], [PI / 2, 0, 0]);
  if (o.puff) m.add(G.sphere(8, 6), sleeve, o.sleeveSlot ?? SLOT.CLOTH, [0, 0, 0.03], null, o.puff);
  if (o.cuff) m.add(G.torus(0.4, 5, 10), o.cuff, SLOT.CLOTH, [0, 0, len + 0.035], null, [0.05, 0.05, 0.06]);
  m.add(G.sphere(10, 6), glove, o.gloveSlot ?? SLOT.SATIN, [0, 0, len + 0.075], null, [o.hand || 0.062, (o.hand || 0.062) * 0.9, (o.hand || 0.062) * 1.05]);
  m.add(G.capsule(0.022, 0.03, 2, 6), glove, o.gloveSlot ?? SLOT.SATIN, [0.035, 0.02, len + 0.06], [0.3, 0, -0.9], 1); // pulgar
  return m.build();
}

// ---- Héroe Económico (piloto con casco abierto y gafas) -------------------------
const DEFS = {};
// Con «blender: true» la cabeza y el torso se parten en dos: headBase/torso (lo que modela Blender, en
// modelos/karts.py) y head/torsoDet (rasgos y detalles que siguen en código, iguales con o sin Blender).
DEFS.heroe = {
  blender: true,
  headBase(m) {
    const r = 0.2, c = new V3(0, 0.17, 0.03);
    const H = { c, r: [r * 0.98, r * 0.95, r * 0.95] };
    const skin = 0xe8b48a, hair = 0x2b1a10, teal = 0x12a899, orange = 0xff7a1a;
    m.add(G.sphere(18, 12), skin, SLOT.SKIN, c, null, H.r);
    // flequillo que asoma bajo el casco
    for (const [x, y, z, s] of [[-0.07, 0.29, 0.16, 0.05], [0.0, 0.3, 0.17, 0.055], [0.075, 0.29, 0.155, 0.05]]) m.add(G.sphere(8, 6), hair, SLOT.SATIN, [x, y, z], [0.4, 0, 0], [s, s * 0.7, s * 0.8]);
    // casco abierto (cubre nuca y orejas)
    m.add(G.sphPart(0, PI * 0.56, 20, 10), teal, SLOT.PAINT, [0, 0.19, 0.0], [-0.42, 0, 0], [r * 1.14, r * 1.1, r * 1.16]);
    m.add(G.torus(0.09, 5, 22), orange, SLOT.PAINT, [0, 0.205, 0.0], [PI / 2 - 0.42, 0, 0], [r * 1.12, r * 1.12, r * 0.9]);
    // orejeras
    m.sym(G.cyl(1, 1, 16), orange, SLOT.PAINT, [r * 1.08, 0.15, -0.01], [0, 0, PI / 2], [0.07, 0.03, 0.07]);
    addOnSurf(m, H, 0, -0.08, 0.02, G.sphere(10, 6), 0xd89c74, SLOT.SKIN, [0.04, 0.038, 0.04]);
  },
  head(m, v) {
    const r = 0.2, c = new V3(0, 0.17, 0.03);
    const H = { c, r: [r * 0.98, r * 0.95, r * 0.95] };
    const hair = 0x2b1a10;
    // gafas de piloto sobre la frente
    for (const sx of [-1, 1]) {
      const S = onSurf({ c: new V3(0, 0.19, 0.0), r: [r * 1.14, r * 1.1, r * 1.16] }, sx * 0.32, 0.55, 0.01);
      m.add(G.torus(0.28, 5, 14), 0x2a2c33, SLOT.SATIN, S.p, S.q, 0.05);
      m.add(G.sphere(10, 6), 0x7fd6ff, SLOT.GLOSS, local(S, 0, 0, -0.004), S.q, [0.044, 0.044, 0.02]);
    }
    m.add(G.torus(0.05, 4, 22, PI * 1.1), 0x2a2c33, SLOT.SATIN, [0, 0.27, 0.0], [PI / 2 - 0.42, 0, -PI * 0.05], [r * 1.16, r * 1.18, r * 0.9]);
    addEye(m, H, -0.27, 0.15, 0.075, 0x6b3a1a, v, { w: 0.62 });
    addEye(m, H, 0.27, 0.15, 0.075, 0x6b3a1a, v, { w: 0.62 });
    if (v !== 'hit') { addBrow(m, H, -0.28, 0.45, 0.06, 0.02, 0.05, hair); addBrow(m, H, 0.28, 0.45, 0.06, 0.02, 0.05, hair); }
    addMouth(m, H, 0, -0.42, 0.08, v === 'idle' ? 'happy' : v);
    addBlush(m, H, -0.55, -0.18, 0.028); addBlush(m, H, 0.55, -0.18, 0.028);
  },
  torso(m) {
    stdTorso(m, { shirt: 0x12a899, legs: 0x3a3f4a, shoes: 0xf4f4f4 });
    // cremallera y cuello de la chaqueta
    m.add(G.box(), C.white, SLOT.CLOTH, [0, 0.19, 0.142], [-0.2, 0, 0], [0.018, 0.17, 0.01]);
    m.add(G.torus(0.3, 5, 16), 0xff7a1a, SLOT.CLOTH, [0, 0.31, 0.0], [PI / 2 - 0.2, 0, 0], [0.09, 0.08, 0.06]);
    m.sym(G.sphere(8, 6), 0xff7a1a, SLOT.SATIN, [0.08, 0.04, 0.32], [-0.2, 0, 0], [0.068, 0.022, 0.098]);
  },
  torsoDet(m) {
    // insignia de moneda en el pecho
    m.add(G.cyl(1, 1, 14), C.gold, SLOT.GOLD, [0.075, 0.23, 0.125], [PI / 2 - 0.45, 0, 0.2], [0.03, 0.01, 0.03]);
    m.add(GLYPH.dollarLo(), 0xd98a00, SLOT.GOLD, [0.076, 0.232, 0.132], [-0.45, 0, 0.2], [0.025, 0.025, 0.02]);
  },
  arm: () => armGeo(0x12a899, 0x2a2c33, { cuff: 0xff7a1a }),
};

// ---- Gastón Gasto (billetera con patas, siempre gastando) ----------------------
DEFS.gaston = {
  blender: true,
  headBase(m) {
    const c = new V3(0, 0.14, 0.03), W = 0.36, Hh = 0.26, D = 0.2;
    m.add(G.rbox(W, Hh, D, 3, 0.07), 0x8a4f24, SLOT.SATIN, c);
    m.add(G.rbox(W + 0.01, 0.1, 0.05, 2, 0.03), 0x5a3014, SLOT.SATIN, [0, c.y + Hh / 2 - 0.02, c.z + D / 2 - 0.005], [-0.18, 0, 0]);
  },
  head(m, v) {
    const c = new V3(0, 0.14, 0.03);
    const W = 0.36, Hh = 0.26, D = 0.2;
    const stitch = 0xf2d29a;
    // costura alrededor de la cara frontal
    for (const [x, y, w, h] of [[0, Hh / 2 - 0.035, W - 0.08, 0.008], [0, -Hh / 2 + 0.035, W - 0.08, 0.008], [W / 2 - 0.035, 0, 0.008, Hh - 0.08], [-W / 2 + 0.035, 0, 0.008, Hh - 0.08]]) {
      m.add(G.box(), stitch, SLOT.CLOTH, [c.x + x, c.y + y, c.z + D / 2 + 0.002], null, [w, h, 0.006]);
    }
    // broche dorado de la solapa
    m.add(G.sphere(10, 8), C.gold, SLOT.GOLD, [0, c.y + Hh / 2 - 0.06, c.z + D / 2 + 0.03], null, [0.03, 0.03, 0.02]);
    // billetes que asoman por arriba
    m.add(G.rbox(0.24, 0.1, 0.012, 1, 0.004), 0x5fbf5a, SLOT.CLOTH, [-0.03, c.y + Hh / 2 + 0.03, c.z - 0.02], [0, 0, 0.12]);
    m.add(G.rbox(0.24, 0.1, 0.012, 1, 0.004), 0x4aa84a, SLOT.CLOTH, [0.04, c.y + Hh / 2 + 0.025, c.z - 0.05], [0, 0, -0.1]);
    m.add(G.cyl(1, 1, 12), 0xd7f2c8, SLOT.CLOTH, [-0.03, c.y + Hh / 2 + 0.035, c.z - 0.012], [PI / 2, 0, 0], [0.022, 0.004, 0.022]);
    // cara sobre el frente
    const F = { c: new V3(0, c.y - 0.01, c.z - 0.02), r: [0.17, 0.12, 0.125] };
    if (v !== 'hit') {
      const ang = v === 'happy' ? 0.05 : 0.45;
      addBrow(m, F, -0.36, 0.5, 0.07, 0.03, ang, 0x2a1208);
      addBrow(m, F, 0.36, 0.5, 0.07, 0.03, ang, 0x2a1208);
    }
    addEye(m, F, -0.34, 0.1, 0.06, 0x2a7a3a, v, { w: 0.62, sink: 0.0 });
    addEye(m, F, 0.34, 0.1, 0.06, 0x2a7a3a, v, { w: 0.62, sink: 0.0 });
    addMouth(m, F, 0, -0.45, 0.1, v, v === 'idle' ? { frown: false, arc: PI * 0.5, sy: 0.5 } : {});
  },
  torso(m) {
    stdTorso(m, { shirt: 0x5a3aa8, legs: 0x2e2a3a, shoes: 0x1e1a24 });
    m.add(G.box(), 0xffffff, SLOT.CLOTH, [0, 0.21, 0.13], [-0.25, 0, 0], [0.06, 0.12, 0.01]);
    m.sym(G.sphere(8, 6), 0xffc61a, SLOT.SATIN, [0.03, 0.28, 0.12], [0, 0, 0.3], [0.035, 0.022, 0.02]);
  },
  arm: () => armGeo(0x5a3aa8, C.glove, { cuff: 0xffc61a }),
  neck: new V3(0, 0.3, 0.0),
};

// ---- Cata Crédito (tarjeta de crédito con patas) --------------------------------
DEFS.koopa = {
  blender: true,
  headBase(m) {
    const c = new V3(0, 0.17, 0.02), W = 0.4, Hh = 0.27, D = 0.08;
    m.add(G.rbox(W, Hh, D, 3, 0.035), 0x2357d8, SLOT.PAINT, c);
    // banda magnética atrás
    m.add(G.box(), 0x15151c, SLOT.SATIN, [0, c.y + 0.06, c.z - D / 2 - 0.002], null, [W - 0.02, 0.05, 0.006]);
  },
  head(m, v) {
    const c = new V3(0, 0.17, 0.02);
    const W = 0.4, D = 0.08;
    // franja de brillo
    m.add(G.box(), 0x7aa8ff, SLOT.PAINT, [0, c.y - 0.095, c.z + D / 2 + 0.001], null, [W - 0.06, 0.012, 0.004]);
    // chip dorado
    m.add(G.rbox(0.07, 0.055, 0.012, 1, 0.006), C.gold, SLOT.GOLD, [-0.12, c.y - 0.035, c.z + D / 2 + 0.003]);
    for (const y of [-0.01, 0.01]) m.add(G.box(), 0xb88a10, SLOT.GOLD, [-0.12, c.y - 0.035 + y, c.z + D / 2 + 0.01], null, [0.06, 0.004, 0.004]);
    // "número" de la tarjeta: puntos en fila
    for (let i = 0; i < 4; i++) m.add(G.rbox(0.035, 0.012, 0.006, 1, 0.003), 0xdfe8ff, SLOT.PAINT, [0.02 + i * 0.042, c.y - 0.06, c.z + D / 2 + 0.003]);
    // cara arriba
    const F = { c: new V3(0, c.y + 0.035, c.z - 0.03), r: [0.17, 0.1, 0.075] };
    addEye(m, F, -0.42, 0.05, 0.062, 0x1f9a7a, v, { w: 0.62, sink: 0.0 });
    addEye(m, F, 0.42, 0.05, 0.062, 0x1f9a7a, v, { w: 0.62, sink: 0.0 });
    if (v !== 'hit') { addBrow(m, F, -0.42, 0.75, 0.05, 0.015, -0.1, 0x0d1a40); addBrow(m, F, 0.42, 0.75, 0.05, 0.015, -0.1, 0x0d1a40); }
    addMouth(m, { c: new V3(0.07, c.y - 0.03, c.z - 0.03), r: [0.1, 0.05, 0.075] }, 0, 0.0, 0.07, v === 'idle' ? 'happy' : v);
    // antenita de contacto sin cable
    m.add(G.torus(0.12, 4, 10, PI * 0.6), 0xffffff, SLOT.PAINT, [0.15, c.y + 0.07, c.z + D / 2 + 0.003], [0, 0, -PI * 0.3], 0.025);
    m.add(G.torus(0.12, 4, 10, PI * 0.6), 0xffffff, SLOT.PAINT, [0.15, c.y + 0.07, c.z + D / 2 + 0.003], [0, 0, -PI * 0.3], 0.04);
  },
  torso(m) {
    stdTorso(m, { shirt: 0x1a2a5a, legs: 0x1a2a5a, shoes: 0x14141a });
    m.add(G.box(), C.white, SLOT.CLOTH, [0, 0.22, 0.13], [-0.25, 0, 0], [0.07, 0.12, 0.01]);
    m.add(G.box(), 0xffc61a, SLOT.SATIN, [0, 0.2, 0.14], [-0.25, 0, 0], [0.025, 0.12, 0.012]);
  },
  arm: () => armGeo(0x1a2a5a, C.glove, { cuff: 0xffc61a }),
  neck: new V3(0, 0.3, 0.0),
};

// ---- Rey Inflación (globo real que no para de inflarse) --------------------------
DEFS.rey = {
  blender: true,
  headBase(m) {
    const c = new V3(0, 0.22, 0.03);
    m.add(G.sphere(24, 16), 0xe0302a, SLOT.SHELL, c, null, [0.22, 0.245, 0.22]);
    // nudo del globo
    m.add(G.cone(12), 0xb8201c, SLOT.SHELL, [0, c.y - 0.255, c.z], [PI, 0, 0], [0.04, 0.05, 0.04]);
    m.add(G.torus(0.35, 5, 12), 0xb8201c, SLOT.SHELL, [0, c.y - 0.285, c.z], [PI / 2, 0, 0], 0.03);
    // corona dorada
    const cc = new V3(0, c.y + 0.22, c.z - 0.02);
    m.add(G.cyl(1, 0.9, 14, false), C.gold, SLOT.GOLD, cc, [-0.15, 0, 0.12], [0.1, 0.07, 0.1]);
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * TAU;
      m.add(G.sphere(8, 6), C.gold, SLOT.GOLD, [cc.x + Math.sin(a) * 0.088 + 0.008, cc.y + 0.06, cc.z + Math.cos(a) * 0.088 - 0.012], null, 0.022);
    }
  },
  head(m, v) {
    const c = new V3(0, 0.22, 0.03);
    const H = { c, r: [0.22, 0.245, 0.22] };
    // brillo de globo
    m.add(G.sphere(10, 6), 0xffd0cc, SLOT.GLOSS, [-0.1, c.y + 0.13, c.z + 0.12], [0.5, -0.4, 0.3], [0.045, 0.07, 0.02]);
    // bigote real y cara presumida
    for (const sx of [-1, 1]) addOnSurf(m, H, sx * 0.2, -0.22, 0.004, G.capsule(0.5, 1.2, 3, 8), 0xf4e8d0, SLOT.SATIN, [0.035, 0.05, 0.03], sx * (PI / 2 + 0.35));
    addEye(m, H, -0.28, 0.12, 0.07, 0x3a1a6a, v, { w: 0.62 });
    addEye(m, H, 0.28, 0.12, 0.07, 0x3a1a6a, v, { w: 0.62 });
    if (v !== 'hit') { const a = v === 'happy' ? -0.1 : 0.2; addBrow(m, H, -0.3, 0.5, 0.08, 0.025, a, 0x5a1010); addBrow(m, H, 0.3, 0.5, 0.08, 0.025, a, 0x5a1010); }
    addMouth(m, H, 0.05, -0.42, 0.09, v === 'idle' ? 'happy' : v);
    // gemas de la corona
    const cc = new V3(0, c.y + 0.22, c.z - 0.02);
    m.add(G.sphere(8, 6), 0x8a3fd8, SLOT.GLOSS, [0.012, cc.y + 0.005, cc.z + 0.098], null, [0.026, 0.026, 0.014]);
    m.sym(G.sphere(6, 4), 0x22b8ff, SLOT.GLOSS, [0.07, cc.y + 0.005, cc.z + 0.07], [0, 0.8, 0], [0.018, 0.018, 0.01]);
  },
  torso(m) {
    stdTorso(m, { shirt: 0x6a2cb0, legs: 0x3a1a5a, shoes: 0xffc21a });
    // cuello de armiño y capa
    m.add(G.torus(0.42, 6, 18), 0xfaf6ee, SLOT.CLOTH, [0, 0.3, -0.005], [PI / 2 - 0.15, 0, 0], [0.13, 0.12, 0.1]);
    for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; m.add(G.sphere(6, 4), 0x14141a, SLOT.CLOTH, [Math.sin(a) * 0.15, 0.3 + Math.cos(a) * 0.015, Math.cos(a) * 0.13], null, 0.012); }
    m.add(G.sphPart(0, PI * 0.6, 16, 8), 0xa8141e, SLOT.SATIN, [0, 0.17, -0.03], [-PI / 2 - 0.1, 0, 0], [0.2, 0.08, 0.22]);
  },
  torsoDet(m) {
    // medalla con flecha hacia arriba (precios subiendo)
    m.add(G.cyl(1, 1, 16), C.gold, SLOT.GOLD, [0, 0.2, 0.15], [PI / 2 - 0.3, 0, 0], [0.04, 0.012, 0.04]);
    m.add(G.cone(8), 0xa8141e, SLOT.SATIN, [0, 0.21, 0.162], [-0.3, 0, 0], [0.018, 0.035, 0.006]);
  },
  arm: () => armGeo(0x6a2cb0, C.glove, { cuff: 0xffc21a, r: 0.05, hand: 0.068 }),
  scale: 1.12,
};

// ---- Toni Tasa (calculadora robot) ------------------------------------------------
DEFS.tasa = {
  blender: true,
  headBase(m) {
    const c = new V3(0, 0.16, 0.03), W = 0.29, Hh = 0.32, D = 0.18;
    m.add(G.rbox(W, Hh, D, 3, 0.05), 0xdfe4ec, SLOT.PLASTIC, c);
    m.add(G.cyl(1, 1, 8), 0x9aa2b0, SLOT.METAL, [0.08, c.y + Hh / 2 + 0.04, c.z], null, [0.008, 0.08, 0.008]);   // antena
    m.sym(G.cyl(1, 1, 12), 0x9aa2b0, SLOT.METAL, [W / 2 + 0.01, c.y, c.z], [0, 0, PI / 2], [0.035, 0.02, 0.035]);   // orejas-tornillo
  },
  head(m, v) {
    const c = new V3(0, 0.16, 0.03);
    const W = 0.29, Hh = 0.32, D = 0.18;
    const fz = c.z + D / 2;
    // pantalla
    m.add(G.rbox(W - 0.05, 0.12, 0.02, 2, 0.01), 0x1c3326, SLOT.GLOSS, [0, c.y + 0.07, fz]);
    const glow = 0x8dffb8;
    if (v === 'hit') {
      for (const sx of [-1, 1]) for (const a of [PI / 4, -PI / 4]) m.add(G.capsule(0.008, 0.035, 2, 5), glow, SLOT.GLOSS, [sx * 0.055, c.y + 0.07, fz + 0.012], [0, 0, a], 1);
    } else if (v === 'happy') {
      for (const sx of [-1, 1]) m.add(G.smile(PI * 0.8, 0.22), glow, SLOT.GLOSS, [sx * 0.055, c.y + 0.06, fz + 0.012], [0, 0, PI], [0.028, 0.028, 0.02]);
    } else {
      for (const sx of [-1, 1]) m.add(G.rbox(0.026, 0.05, 0.01, 1, 0.006), glow, SLOT.GLOSS, [sx * 0.055, c.y + 0.07, fz + 0.012]);
    }
    // teclado: 3×3 botones
    const cols = [0xff7a1a, 0x2a6fe8, 0xffffff];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      m.add(G.rbox(0.055, 0.03, 0.02, 1, 0.008), j === 2 ? cols[i] : (i === 2 ? 0xff7a1a : 0x5a6070), SLOT.PLASTIC, [(j - 1) * 0.075, c.y - 0.03 - i * 0.042, fz + 0.004]);
    }
    // luz de la antena
    m.add(G.sphere(10, 6), 0xff4040, SLOT.GLOSS, [0.08, c.y + Hh / 2 + 0.085, c.z], null, 0.022);
  },
  torso(m) {
    stdTorso(m, { shirt: 0x2a6fe8, legs: 0x8a93a3, shoes: 0x3a3f4a, shirtSlot: SLOT.PLASTIC });
    m.add(G.rbox(0.1, 0.06, 0.02, 1, 0.01), 0xffc61a, SLOT.PLASTIC, [0, 0.2, 0.14], [-0.25, 0, 0]);
  },
  torsoDet(m) {
    m.add(G.cyl(1, 1, 12), 0xff4040, SLOT.GLOSS, [0, 0.2, 0.152], [PI / 2 - 0.25, 0, 0], [0.012, 0.01, 0.012]);
  },
  arm: () => armGeo(0x8a93a3, 0xdfe4ec, { r: 0.04, hand: 0.055, sleeveSlot: SLOT.METAL, gloveSlot: SLOT.PLASTIC, cuff: 0x2a6fe8 }),
  neck: new V3(0, 0.3, 0.0),
};

// ---- Dina Dividendo (alcancía-cerdito) ---------------------------------------------
DEFS.dina = {
  blender: true,
  headBase(m) {
    const pink = 0xff9ec4, deep = 0xf27aa8;
    const c = new V3(0, 0.15, 0.03);
    m.add(G.sphere(20, 14), pink, SLOT.SHELL, c, null, [0.2, 0.18, 0.19]);
    m.add(G.cyl(1, 1, 18), deep, SLOT.SHELL, [0, c.y - 0.03, c.z + 0.18], [PI / 2, 0, 0], [0.075, 0.06, 0.06]);   // hocico
    // orejas triangulares
    for (const sx of [-1, 1]) m.add(G.cone(4), deep, SLOT.SHELL, [sx * 0.12, c.y + 0.17, c.z - 0.01], [0.2, PI / 4, sx * -0.35], [0.06, 0.09, 0.03]);
  },
  head(m, v) {
    const c = new V3(0, 0.15, 0.03);
    const H = { c, r: [0.2, 0.18, 0.19] };
    const sz = c.z + 0.18;
    for (const sx of [-1, 1]) m.add(G.sphere(8, 6), 0x8a2a55, SLOT.MATTE, [sx * 0.025, c.y - 0.03, sz + 0.03], null, [0.013, 0.02, 0.006]);
    // ranura para monedas con una moneda a medio entrar
    m.add(G.rbox(0.12, 0.02, 0.03, 1, 0.008), 0x3a1424, SLOT.MATTE, [0, c.y + 0.176, c.z - 0.05]);
    m.add(G.cyl(1, 1, 18), C.gold, SLOT.GOLD, [0, c.y + 0.2, c.z - 0.05], [0, 0, PI / 2], [0.045, 0.012, 0.045]);
    addEye(m, H, -0.28, 0.25, 0.065, 0x1a7a6a, v, { w: 0.62, lashes: v === 'idle' });
    addEye(m, H, 0.28, 0.25, 0.065, 0x1a7a6a, v, { w: 0.62, lashes: v === 'idle' });
    addMouth(m, H, 0, -0.45, 0.07, v === 'idle' ? 'happy' : v);
    addBlush(m, H, -0.6, -0.12, 0.032); addBlush(m, H, 0.6, -0.12, 0.032);
  },
  torso(m) {
    stdTorso(m, { shirt: 0xff9ec4, legs: 0xff9ec4, shoes: 0x8a2a55, shirtSlot: SLOT.SHELL });
    // overol turquesa con bolsillo
    m.add(G.sphPart(PI * 0.42, PI * 0.58, 16, 7), 0x1fb8a8, SLOT.CLOTH, [0, 0.17, 0], null, [0.172, 0.19, 0.152]);
    m.add(G.rbox(0.15, 0.12, 0.05, 1, 0.02), 0x1fb8a8, SLOT.CLOTH, [0, 0.24, 0.115], [-0.25, 0, 0]);
    m.linkSym(G.cyl(1, 1, 8), 0x1fb8a8, SLOT.CLOTH, [0.06, 0.27, 0.13], [0.09, 0.33, -0.02], 0.022);
  },
  torsoDet(m) {
    m.add(G.cyl(1, 1, 14), C.gold, SLOT.GOLD, [0, 0.245, 0.145], [PI / 2 - 0.3, 0, 0], [0.03, 0.01, 0.03]);
  },
  arm: () => armGeo(0xff9ec4, 0xff9ec4, { sleeveSlot: SLOT.SHELL, gloveSlot: SLOT.SHELL, cuff: 0x1fb8a8, r: 0.042, hand: 0.055 }),
  neck: new V3(0, 0.31, 0.02),
};

// ---- Ofelia Oferta (estudiante con moño y lentes) ---------------------------------
DEFS.princesa = {
  blender: true,
  headBase(m) {
    const skin = 0xc98a5e, hair = 0x24160f;
    const c = new V3(0, 0.17, 0.02);
    const H = { c, r: [0.155, 0.17, 0.155] };
    m.add(G.sphere(18, 12), skin, SLOT.SKIN, c, null, H.r);
    addOnSurf(m, H, 0, -0.12, 0.0, G.sphere(8, 6), 0xb87a50, SLOT.SKIN, [0.018, 0.016, 0.014]);   // nariz
    // pelo: casco, flequillo lateral y gran moño rizado arriba
    m.add(G.sphere(14, 10), hair, SLOT.SATIN, [0, 0.19, -0.025], null, [0.168, 0.178, 0.158]);
    m.add(G.sphPart(0, PI * 0.36, 14, 5), hair, SLOT.SATIN, [0.01, 0.17, 0.02], [-0.6, 0, -0.25], [0.166, 0.18, 0.16]);
    const bun = new V3(0, 0.37, -0.04);
    m.add(G.sphere(14, 10), hair, SLOT.SATIN, bun, null, 0.11);
    for (let i = 0; i < 9; i++) { const a = i / 9 * TAU; m.add(G.sphere(8, 6), hair, SLOT.SATIN, [bun.x + Math.cos(a) * 0.09, bun.y + Math.sin(a * 2) * 0.03, bun.z + Math.sin(a) * 0.09], null, 0.05); }
    // diadema turquesa
    m.add(G.torus(0.08, 5, 20, PI), 0x22c8a0, SLOT.SATIN, [0, 0.2, -0.01], [-0.35, 0, 0], [0.172, 0.185, 0.17]);
  },
  head(m, v) {
    const hair = 0x24160f;
    const c = new V3(0, 0.17, 0.02);
    const H = { c, r: [0.155, 0.17, 0.155] };
    // lentes redondos
    if (v !== 'hit') {
      for (const sx of [-1, 1]) { const S = onSurf(H, sx * 0.3, 0.12, 0.03); m.add(G.torus(0.1, 5, 16), 0x6a2cb0, SLOT.SATIN, S.p, S.q, 0.056); }
      const S = onSurf(H, 0, 0.14, 0.03); m.add(G.capsule(0.006, 0.03, 2, 6), 0x6a2cb0, SLOT.SATIN, S.p, S.q.clone().multiply(qAxis(0, 0, 1, PI / 2)), 1);
    }
    addEye(m, H, -0.3, 0.12, 0.062, 0x5a3418, v, { w: 0.6, lashes: v === 'idle' });
    addEye(m, H, 0.3, 0.12, 0.062, 0x5a3418, v, { w: 0.6, lashes: v === 'idle' });
    if (v !== 'hit') { addBrow(m, H, -0.3, 0.44, 0.05, 0.014, 0.15, hair); addBrow(m, H, 0.3, 0.44, 0.05, 0.014, 0.15, hair); }
    addMouth(m, H, 0, -0.42, 0.065, v === 'idle' ? 'happy' : v);
    addBlush(m, H, -0.55, -0.2, 0.024); addBlush(m, H, 0.55, -0.2, 0.024);
  },
  torso(m) {
    stdTorso(m, { shirt: 0x8a3fd8, legs: 0x2a3a6a, shoes: 0xf4f4f4 });
    // camiseta clara bajo la chaqueta y etiqueta de precio colgante
    m.add(G.box(), 0xfff2c8, SLOT.CLOTH, [0, 0.2, 0.135], [-0.22, 0, 0], [0.07, 0.14, 0.01]);
  },
  torsoDet(m) {
    m.add(G.torus(0.1, 4, 16), 0xffc61a, SLOT.GOLD, [0, 0.28, 0.06], [PI / 2 - 0.25, 0, 0], [0.09, 0.08, 0.06]);
    m.add(G.rbox(0.06, 0.04, 0.008, 1, 0.006), 0xffd23a, SLOT.PAINT, [0, 0.22, 0.15], [-0.25, 0, 0.25]);
    m.add(G.cyl(1, 1, 8), 0x8a3fd8, SLOT.PAINT, [-0.02, 0.228, 0.156], [PI / 2 - 0.25, 0, 0], [0.006, 0.004, 0.006]);
  },
  arm: () => armGeo(0x8a3fd8, 0xc98a5e, { r: 0.04, sleeveSlot: SLOT.CLOTH, gloveSlot: SLOT.SKIN, cuff: 0x22c8a0, hand: 0.052 }),
};

// ---- Burbuja Bursátil (burbuja de jabón con gráfica al alza) ---------------------
DEFS.boo = {
  blender: true,
  headBase(m) { m.add(G.sphere(24, 16), 0xbfeeff, SLOT.GLOSS, [0, 0.15, 0.02], null, [0.24, 0.24, 0.24]); },
  head(m, v) {
    const c = new V3(0, 0.15, 0.02);
    const H = { c, r: [0.24, 0.24, 0.24] };
    // reflejo de jabón (arco iris suave en el borde)
    m.add(G.torus(0.03, 4, 30, PI * 0.6), 0xffb8e6, SLOT.GLOSS, [0, c.y, c.z - 0.05], [0, 0, PI * 0.7], [0.235, 0.235, 0.235]);
    m.add(G.sphere(10, 6), C.white, SLOT.GLOSS, [-0.1, c.y + 0.13, c.z + 0.16], [0.5, -0.4, 0.3], [0.05, 0.075, 0.02]);
    m.add(G.sphere(8, 6), C.white, SLOT.GLOSS, [-0.15, c.y + 0.06, c.z + 0.18], null, [0.02, 0.02, 0.012]);
    addEye(m, H, -0.28, 0.15, 0.085, 0x2a6fe8, v, { w: 0.62 });
    addEye(m, H, 0.28, 0.15, 0.085, 0x2a6fe8, v, { w: 0.62 });
    addMouth(m, H, 0, -0.3, 0.12, v === 'idle' ? 'happy' : v);
    addBlush(m, H, -0.6, -0.05, 0.04); addBlush(m, H, 0.6, -0.05, 0.04);
    // flecha bursátil verde sobre la cabeza
    const pts = [[-0.08, 0.43], [-0.03, 0.47], [0.01, 0.45], [0.07, 0.52]];
    for (let i = 0; i < pts.length - 1; i++) m.link(G.cyl(1, 1, 8), 0x2fc45a, SLOT.GLOSS, [pts[i][0], pts[i][1], 0.0], [pts[i + 1][0], pts[i + 1][1], 0.0], 0.012);
    m.add(G.cone(10), 0x2fc45a, SLOT.GLOSS, [0.08, 0.535, 0.0], [0, 0, -0.85], [0.03, 0.05, 0.03]);
  },
  torso(m) { m.add(G.sphere(8, 6), 0xbfeeff, SLOT.GLOSS, [0, 0.1, -0.02], null, [0.1, 0.1, 0.1]); },
  arm: () => armGeo(0xbfeeff, C.glove, { r: 0.04, hand: 0.06, len: 0.17, sleeveSlot: SLOT.GLOSS, gloveSlot: SLOT.SATIN }),
  neck: new V3(0, 0.2, 0.0),
  noLegs: true,
};

// ---------------------------------------------------------------------------
//  KART
// ---------------------------------------------------------------------------
const WHEEL = {
  front: { r: 0.215, w: 0.19, x: 0.43, z: 0.55 },
  rear: { r: 0.255, w: 0.235, x: 0.45, z: -0.5 },
};

function tubShapeGeo() {
  return cached('tub', () => {
    const side = [[0.0, -0.76], [0.18, -0.75], [0.24, -0.64], [0.25, -0.3], [0.27, 0.0], [0.24, 0.3], [0.19, 0.56], [0.12, 0.74], [0.0, 0.8]];
    const pts = [...side, ...side.slice(1, -1).reverse().map(([x, z]) => [-x, z])];
    const shape = new THREE.Shape();
    shape.moveTo(pts[0][0], -pts[0][1]);
    shape.splineThru(pts.slice(1).map(([x, z]) => new THREE.Vector2(x, -z)).concat([new THREE.Vector2(pts[0][0], -pts[0][1])]));
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.14, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.065, bevelSegments: 3, curveSegments: 2 });
    g.rotateX(-PI / 2);
    return smoothGeo(g);
  });
}
function arcFenderGeo(rIn, rOut, a0, a1, width) {
  return cached(`fender${rIn}_${rOut}_${a0}_${a1}_${width}`, () => {
    const s = new THREE.Shape();
    s.absarc(0, 0, rOut, a0, a1, false);
    s.absarc(0, 0, rIn, a1, a0, true);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: width - 0.04, bevelEnabled: true, bevelThickness: 0.016, bevelSize: 0.012, bevelSegments: 1, curveSegments: 4 });
    g.translate(0, 0, -(width - 0.04) / 2);
    g.rotateY(PI / 2); // forma en plano Z-Y, ancho a lo largo de X
    return smoothGeo(g);
  });
}
function wheelGeo(W, hubColor, rimColor, nodo) {
  const m = new Mesher();
  const R = W.r, hw = W.w / 2, ri = R * 0.66;
  if (!m.blend(nodo)) {   // neumático con tacos: de Blender si está, si no en código
  // neumático: perfil redondeado (revolución alrededor de X)
  const prof = [];
  const N = 6;
  for (let i = 0; i <= N; i++) {
    const t = -PI / 2 + (i / N) * PI;
    const cx = Math.cos(t), sy = Math.sin(t);
    const rr = ri + (R - ri) * Math.pow(Math.max(0, cx), 0.42);
    prof.push(new THREE.Vector2(rr, hw * Math.sign(sy) * Math.pow(Math.abs(sy), 0.55)));
  }
  const tire = cached(`tire${R}_${hw}`, () => { const g = new THREE.LatheGeometry(prof, 14); g.rotateZ(-PI / 2); return g; });
  m.add(tire, C.rubber, SLOT.RUBBER);
  // tacos en chevron
  const lugs = 9;
  for (let i = 0; i < lugs; i++) {
    for (const side of [-1, 1]) {
      const a = (i + (side > 0 ? 0.5 : 0)) / lugs * TAU;
      const rr = R * 0.99;
      m.add(G.box(), 0x26262c, SLOT.RUBBER, [side * hw * 0.45, Math.cos(a) * rr, Math.sin(a) * rr], [a, side * 0.5, 0, 'XYZ'], [hw * 0.62, 0.028, 0.05]);
    }
  }
  }
  // llanta metálica (plato)
  const rim = cached(`rim${R}_${hw}`, () => {
    const p = [[0.0, 0.6], [0.2, 0.48], [0.56, 0.42], [0.7, 0.62], [0.72, -0.4], [0.0, -0.4]]
      .map(([r, y]) => new THREE.Vector2(r * R, y * hw));
    const g = new THREE.LatheGeometry(p.reverse(), 12); g.rotateZ(-PI / 2); return g;
  });
  m.add(rim, rimColor, SLOT.CHROME);
  // radios
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * TAU;
    m.add(G.box(), rimColor, SLOT.CHROME, [hw * 0.5, Math.cos(a) * R * 0.33, Math.sin(a) * R * 0.33], [a, 0, 0], [hw * 0.18, R * 0.36, R * 0.11]);
  }
  // tapacubos del color del kart
  m.add(G.sphPart(0, PI / 2, 10, 4), hubColor, SLOT.PAINT, [hw * 0.62, 0, 0], [0, 0, -PI / 2], [R * 0.17, hw * 0.25, R * 0.17]);
  return m.build();
}

// lienzo 256×128: mitad izquierda = disco con número; mitad derecha = piloto trasero rojo.
// Devuelve { map, emissive } (el emissive solo ilumina el piloto).
function numberTexture(n, accent) {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
  const x = cv.getContext('2d');
  const lg = x.createRadialGradient(192, 64, 4, 192, 64, 70); lg.addColorStop(0, '#ffe0d0'); lg.addColorStop(0.35, '#ff3a2a'); lg.addColorStop(1, '#a00810');
  x.fillStyle = lg; x.fillRect(128, 0, 128, 128);
  const ev = document.createElement('canvas'); ev.width = 256; ev.height = 128;
  const ex = ev.getContext('2d'); ex.fillStyle = '#000'; ex.fillRect(0, 0, 256, 128);
  const eg = ex.createRadialGradient(192, 64, 4, 192, 64, 72); eg.addColorStop(0, '#ffffff'); eg.addColorStop(0.4, '#ff4030'); eg.addColorStop(1, '#801010');
  ex.fillStyle = eg; ex.fillRect(128, 0, 128, 128);
  x.fillStyle = '#ffffff'; x.beginPath(); x.arc(64, 64, 60, 0, TAU); x.fill();
  x.lineWidth = 9; x.strokeStyle = '#' + new THREE.Color(accent).getHexString(); x.beginPath(); x.arc(64, 64, 54, 0, TAU); x.stroke();
  x.fillStyle = '#16161c'; x.font = 'bold 82px "Arial Black", Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(String(n), 64, 70);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const e = new THREE.CanvasTexture(ev); e.colorSpace = THREE.SRGBColorSpace;
  return { map: t, emissive: e };
}

const KCACHE = new Map();
function kartAssets(id) {
  if (KCACHE.has(id)) return KCACHE.get(id);
  const ch = getCharacter(id);
  const def = DEFS[ch.id];
  const K = ch.colors;
  const num = CHARACTERS.indexOf(ch) + 1;
  // ---- carrocería
  const m = new Mesher();
  // carrocería de Blender (tina, morro, tablero, pontones, guardabarros, asiento, motor, alerón, parachoques);
  // faros, emblema, brazos de suspensión, escapes, columna y portapilotos traseros siguen en código.
  const kb = m.blend('chassis', K);
  if (!kb) {
  m.add(tubShapeGeo(), K.kart, SLOT.PAINT, [0, 0.135, 0]);
  // línea decorativa lateral (franja)
  // morro / capó
  m.add(G.hemi(16, 6), K.kart, SLOT.PAINT, [0, 0.3, 0.47], [0.12, 0, 0], [0.2, 0.14, 0.32]);
  // tablero (cowl) delante del piloto
  m.add(G.hemi(16, 6), K.kart, SLOT.PAINT, [0, 0.31, 0.22], [0, 0, 0], [0.25, 0.17, 0.2]);
  m.add(G.sphere(12, 6), C.dark, SLOT.SATIN, [0, 0.43, 0.15], [-0.5, 0, 0], [0.13, 0.05, 0.07]);
  m.add(G.torus(0.14, 5, 14, PI), K.trim, SLOT.PAINT, [0, 0.35, 0.115], [0, 0, 0], [0.245, 0.135, 0.1]);
  // pontones laterales
  m.sym(G.capsule(0.12, 0.3, 2, 8), K.kart2, SLOT.PAINT, [0.385, 0.235, 0.04], [PI / 2, 0, 0], [0.88, 1, 0.82]);
  // parachoques delantero y trasero
  m.add(G.torus(0.04 / 0.5, 6, 14, 1.5), C.dark, SLOT.PLASTIC, [0, 0.15, 0.36], [PI / 2, 0, PI / 2 - 0.75], [0.5, 0.5, 0.5]);
  m.linkSym(G.cyl(1, 1, 6), C.dark, SLOT.PLASTIC, [0.12, 0.17, 0.7], [0.14, 0.155, 0.83], 0.025);
  m.add(G.cyl(1, 1, 8), K.kart2, SLOT.PAINT, [0, 0.17, -0.85], [0, 0, PI / 2], [0.05, 0.78, 0.05]);
  m.add(G.box(), K.trim, SLOT.PAINT, [0, 0.13, -0.8], null, [0.3, 0.05, 0.06]); // difusor
  }
  m.sym(G.box(), C.dark, SLOT.PLASTIC, [0.17, 0.25, -0.83], null, [0.125, 0.07, 0.02]);   // portapilotos traseros
  // faros
  for (const sx of [-1, 1]) {
    m.add(G.torus(0.3, 4, 10), C.chrome, SLOT.CHROME, [sx * 0.12, 0.33, 0.74], [-0.35, sx * 0.35, 0], 0.045);
    m.add(G.sphere(6, 4), 0xfff6c0, SLOT.GLOSS, [sx * 0.12, 0.33, 0.735], [-0.35, sx * 0.35, 0], [0.042, 0.042, 0.022]);
  }
  // emblema $ frontal
  const eq = [PI / 2 - 0.6, 0, 0];
  m.add(G.cyl(1, 1, 18), C.white, SLOT.PAINT, [0, 0.4, 0.71], eq, [0.075, 0.016, 0.075]);
  m.add(G.cyl(1, 1, 18), C.gold, SLOT.GOLD, [0, 0.405, 0.715], eq, [0.062, 0.016, 0.062]);
  m.add(GLYPH.dollarLo(), 0xc77700, SLOT.GOLD, [0, 0.412, 0.722], [-0.6, 0, 0], [0.062, 0.062, 0.05]);
  // guardabarros
  if (!kb) {
  const ff = arcFenderGeo(WHEEL.front.r + 0.035, WHEEL.front.r + 0.06, 0.55, PI - 0.25, 0.24);
  m.sym(ff, K.kart, SLOT.PAINT, [WHEEL.front.x, WHEEL.front.r, WHEEL.front.z]);
  const rf = arcFenderGeo(WHEEL.rear.r + 0.03, WHEEL.rear.r + 0.058, 0.2, PI - 0.7, 0.27);
  m.sym(rf, K.kart, SLOT.PAINT, [WHEEL.rear.x, WHEEL.rear.r, WHEEL.rear.z]);
  }
  // brazos de suspensión (cromo) hacia las ruedas
  m.linkSym(G.cyl(1, 1, 8), C.chrome, SLOT.CHROME, [0.18, 0.2, WHEEL.front.z], [WHEEL.front.x - 0.06, WHEEL.front.r, WHEEL.front.z], 0.02);
  m.linkSym(G.cyl(1, 1, 8), C.chrome, SLOT.CHROME, [0.2, 0.22, WHEEL.rear.z], [WHEEL.rear.x - 0.08, WHEEL.rear.r, WHEEL.rear.z], 0.025);
  // asiento
  if (!kb) {
  m.add(G.box(), C.dark, SLOT.SATIN, [0, 0.36, -0.25], null, [0.36, 0.09, 0.3]);
  // respaldo: bajo para personajes con caparazón (que se vea desde la cámara de persecución)
  const seatH = def.lowSeat ? 0.2 : 0.22, seatY = 0.36 + seatH / 2;
  m.add(G.rbox(0.40, seatH, 0.08, 1, 0.04), C.dark, SLOT.SATIN, [0, seatY, -0.47], [-0.38, 0, 0]);
  m.add(G.rbox(0.32, seatH - 0.06, 0.05, 1, 0.025), K.trim, SLOT.PAINT, [0, seatY, -0.44], [-0.38, 0, 0]);
  // motor
  m.add(G.rbox(0.36, 0.2, 0.22, 1, 0.05), 0x3c3f47, SLOT.METAL, [0, 0.36, -0.67]);
  for (let i = 0; i < 4; i++) m.add(G.box(), 0x6a6e78, SLOT.METAL, [0, 0.3 + i * 0.035, -0.68], null, [0.38, 0.018, 0.2]);
  m.sym(G.cyl(1, 1, 10), C.chrome, SLOT.CHROME, [0.1, 0.48, -0.66], [0, 0, 0], [0.06, 0.07, 0.06]);
  }
  // escapes cromados
  const exA = new V3(0.13, 0.36, -0.74), exB = new V3(0.17, 0.44, -0.93);
  m.linkSym(G.cyl(1, 1, 10), C.chrome, SLOT.CHROME, exA, exB, 0.034);
  const tipQ = new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), exB.clone().sub(exA).normalize());
  const tip = cached('exTip', () => new THREE.LatheGeometry([[0.03, 0], [0.045, 0.04], [0.052, 0.07], [0.042, 0.075], [0.03, 0.03]].map(([a, b]) => new THREE.Vector2(a, b)), 10));
  m.add(tip, C.chrome, SLOT.CHROME, exB, tipQ);
  m.add(tip, C.chrome, SLOT.CHROME, exB, tipQ, 1, true);
  // alerón
  if (!kb) {
  m.add(G.rbox(0.96, 0.045, 0.22, 1, 0.02), K.kart, SLOT.PAINT, [0, 0.57, -0.86], [0.14, 0, 0]);
  m.add(G.box(), K.trim, SLOT.PAINT, [0, 0.59, -0.77], [0.14, 0, 0], [0.96, 0.02, 0.06]);
  m.sym(G.rbox(0.04, 0.2, 0.28, 1, 0.018), K.kart2, SLOT.PAINT, [0.48, 0.55, -0.86]);
  m.linkSym(G.cyl(1, 1, 10), C.dark, SLOT.METAL, [0.17, 0.42, -0.74], [0.2, 0.56, -0.86], 0.022);
  }
  // columna de dirección
  m.link(G.cyl(1, 1, 10), C.dark, SLOT.METAL, [0, 0.42, 0.22], [0, 0.585, 0.075], 0.02);
  const bodyGeo = m.build([0.04, 0.32, 0.55]);

  // ---- volante
  const sm = new Mesher();
  sm.add(G.torus(0.2, 4, 14), 0x222228, SLOT.SATIN, null, null, 0.105);
  for (let i = 0; i < 3; i++) { const a = PI / 2 + i * TAU / 3 + PI; sm.add(G.box(), C.chrome, SLOT.CHROME, [Math.cos(a) * 0.05, Math.sin(a) * 0.05, 0], [0, 0, a + PI / 2], [0.022, 0.1, 0.012]); }
  sm.add(G.cyl(1, 1, 10), K.trim, SLOT.PAINT, [0, 0, 0.004], [PI / 2, 0, 0], [0.032, 0.02, 0.032]);
  sm.add(G.cyl(1, 1, 10), C.gold, SLOT.GOLD, [0, 0, 0.012], [PI / 2, 0, 0], [0.018, 0.006, 0.018]);
  const steerGeo = sm.build();

  // ---- ruedas
  const wf = wheelGeo(WHEEL.front, K.kart, C.chrome, 'tireF');
  const wr = wheelGeo(WHEEL.rear, K.kart, C.chrome, 'tireR');

  // ---- piloto
  // con Blender: cuerpo, base de la cabeza y brazo vienen del archivo; rasgos (ojos, boca, cejas…) y detalles, en código
  const pid = ch.id, conB = (n) => !!(def.blender && BLENDER && BLENDER[pid + '-' + n]);
  const tm = new Mesher(); if (!(conB('torso') && tm.blend(pid + '-torso', K))) def.torso(tm); if (def.torsoDet) def.torsoDet(tm);
  const torsoGeo = tm.build();
  const heads = {};
  for (const v of ['idle', 'happy', 'hit']) { const hm = new Mesher(); if (def.headBase && !(conB('head') && hm.blend(pid + '-head', K))) def.headBase(hm); def.head(hm, v); heads[v] = hm.build(); }
  let armGeoR; if (conB('arm')) { const am = new Mesher(); am.blend(pid + '-arm', K); armGeoR = am.build(); } else armGeoR = def.arm();
  // brazo izquierdo = espejo exacto
  const armGeoL = armGeoR.clone(); mirrorGeoX(armGeoL); armGeoL.computeBoundingSphere();

  // ---- número (calcomanía en las placas del alerón)
  const NT = numberTexture(num, K.trim);
  const numMat = new THREE.MeshPhysicalMaterial({ map: NT.map, emissive: 0xffffff, emissiveMap: NT.emissive, emissiveIntensity: 1.5, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.1, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -2 });
  const dm = [];
  const half = (p, right) => { const uv = p.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 0.5 + (right ? 0.5 : 0)); return p; };
  for (const sx of [-1, 1]) {
    const p = half(new THREE.PlaneGeometry(0.17, 0.17)); p.rotateY(sx * PI / 2); p.translate(sx * 0.502, 0.55, -0.86); dm.push(p);
  }
  // número en la cara trasera del motor (bajo el alerón, no tapa al piloto)
  { const p = half(new THREE.PlaneGeometry(0.13, 0.13)); p.rotateY(PI); p.translate(0, 0.37, -0.79); dm.push(p); }
  // pilotos traseros (emisivos)
  for (const sx of [-1, 1]) { const p = half(new THREE.PlaneGeometry(0.1, 0.05), true); p.rotateY(PI); p.translate(sx * 0.17, 0.25, -0.842); dm.push(p); }
  const decalGeo = mergePlain(dm);

  // ---- burbujas (Bú)
  let bubbleGeo = null;
  if (ch.id === 'boo') {
    const bs = [];
    for (const [x, y, z, r] of [[0.3, 0.42, -0.05, 0.07], [-0.28, 0.5, 0.0, 0.05], [0.18, 0.62, -0.18, 0.04], [-0.12, 0.66, -0.25, 0.06]]) {
      const s = new THREE.SphereGeometry(r, 12, 8); s.translate(x, y, z); bs.push(s);
    }
    bubbleGeo = mergePlain(bs);
  }
  const A = { ch, def, bodyGeo, steerGeo, wf, wr, torsoGeo, heads, armGeoR, armGeoL, numMat, decalGeo, bubbleGeo };
  KCACHE.set(id, A);
  return A;
}

function mk(geo, mat, name, shadow = true) {
  const o = new THREE.Mesh(geo, mat); o.name = name; o.castShadow = shadow; o.receiveShadow = true; return o;
}
function aimQuat(from, to) {
  const d = to.clone().sub(from).normalize();
  return new THREE.Quaternion().setFromUnitVectors(new V3(0, 0, 1), d);
}

export function buildKart(characterId) {
  const A = kartAssets(characterId);
  const def = A.def;
  const root = new THREE.Group(); root.name = 'kart_' + A.ch.id;
  const visual = new THREE.Group(); visual.name = 'visual'; root.add(visual);   // hop + yaw de derrape
  const body = new THREE.Group(); body.name = 'body'; visual.add(body);          // suspensión, roll, pitch
  body.add(mk(A.bodyGeo, MAT.kart, 'chassis'));
  body.add(mk(A.decalGeo, A.numMat, 'number', false));
  // volante
  const steerPivot = new THREE.Object3D(); steerPivot.position.set(0, 0.6, 0.06); steerPivot.rotation.x = -0.6; body.add(steerPivot);
  const steering = mk(A.steerGeo, MAT.kart, 'steering'); steerPivot.add(steering);
  // escapes (marcadores en la boca del tubo, −Z = hacia atrás)
  const exhausts = [];
  for (const sx of [-1, 1]) {
    const e = new THREE.Object3D(); e.name = 'exhaust'; e.position.set(sx * 0.18, 0.475, -0.995); e.rotation.x = -0.4; e.userData.dir = new V3(sx * 0.05, 0.32, -0.95).normalize();
    body.add(e); exhausts.push(e);
  }
  // ruedas
  const wheels = [], frontWheels = [];
  const mkWheel = (W, geo, side, front) => {
    const pivot = new THREE.Group(); pivot.position.set(side * W.x, W.r, W.z); visual.add(pivot);
    const w = mk(geo, MAT.kart, front ? 'wheelFront' : 'wheelRear');
    if (side < 0) w.rotation.set(0, PI, 0, 'XYZ');
    pivot.add(w); wheels.push(w); if (front) frontWheels.push(pivot);
    w.userData.side = side; w.userData.radius = W.r;
    return pivot;
  };
  mkWheel(WHEEL.front, A.wf, 1, true); mkWheel(WHEEL.front, A.wf, -1, true);
  mkWheel(WHEEL.rear, A.wr, 1, false); mkWheel(WHEEL.rear, A.wr, -1, false);
  // piloto
  const driver = new THREE.Group(); driver.name = 'driver';
  driver.position.set(0, 0.37, -0.25);
  const sc = def.scale || 1; driver.scale.setScalar(sc);
  body.add(driver);
  const torso = new THREE.Group(); torso.name = 'torso'; driver.add(torso);
  torso.add(mk(A.torsoGeo, MAT.kart, 'torsoMesh'));
  const neck = (def.neck || NECK).clone();
  const head = new THREE.Group(); head.name = 'head'; head.position.copy(neck); head.scale.setScalar(def.headScale || 1.12); torso.add(head);
  const headMeshes = {};
  for (const v of ['idle', 'happy', 'hit']) {
    const hm = mk(A.heads[v], MAT.kart, 'head_' + v); 
    hm.visible = v === 'idle'; head.add(hm); headMeshes[v] = hm;
  }
  if (A.bubbleGeo) { const b = mk(A.bubbleGeo, MAT.bubble, 'bubbles', false); head.add(b); }
  const arms = [];
  for (const side of [1, -1]) {
    const sh = SHOULDER.clone(); sh.x *= side;
    const pivot = new THREE.Group(); pivot.name = side > 0 ? 'armL' : 'armR'; pivot.position.copy(sh);
    const hand = HAND.clone(); hand.x *= side; hand.multiplyScalar(1 / sc).setZ(HAND.z / sc);
    const armLen = (def.armLen || 0.2) + 0.075;
    const target = hand.clone();
    pivot.quaternion.copy(aimQuat(sh, target));
    pivot.userData.baseQ = pivot.quaternion.clone(); pivot.userData.side = side;
    // escala del brazo para alcanzar el volante
    const dist = target.distanceTo(sh);
    pivot.scale.set(1, 1, Math.min(1.35, Math.max(0.8, dist / armLen)));
    pivot.add(mk(side > 0 ? A.armGeoR : A.armGeoL, MAT.kart, 'arm'));
    torso.add(pivot); arms.push(pivot);
  }
  root.traverse((o) => { if (o.isMesh) o.frustumCulled = true; });
  root.userData = {
    characterId: A.ch.id, character: A.ch, forward: new V3(0, 0, 1),
    wheels, frontWheels, driver, head, exhausts, body, visual, steering, torso, arms, headMeshes,
    size: { length: 1.78, width: 1.12, height: 1.25 },
    anim: { t: -1, steerS: 0, driftS: 0, rollS: 0, pitchS: 0, hopS: 0, spin: 0, lastSpeed: 0, emotion: 'idle', emoT: 0 },
  };
  return root;
}

// ---------------------------------------------------------------------------
//  ANIMACIÓN
// ---------------------------------------------------------------------------
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export function animateKart(group, o = {}) {
  const U = group.userData; if (!U || !U.anim) return;
  const S = U.anim;
  const t = o.t ?? 0;
  let dt = S.t < 0 ? 1 / 60 : t - S.t; if (!(dt > 0) || dt > 0.1) dt = 1 / 60; S.t = t;
  const steer = Math.max(-1, Math.min(1, o.steer || 0));
  const speed = o.speed || 0;
  const drift = o.drift || 0;
  S.steerS = damp(S.steerS, steer, 14, dt);
  S.driftS = damp(S.driftS, drift, 7, dt);
  // ruedas delanteras: ±25°
  const steerAng = -S.steerS * 25 * PI / 180 * (drift ? 0.6 : 1) + (drift ? S.driftS * 0.2 : 0);
  for (const fw of U.frontWheels) fw.rotation.y = steerAng;
  // giro de ruedas: wheelSpin = ángulo acumulado (rad); si no viene, se integra con speed (m/s)
  if (typeof o.wheelSpin === 'number') S.spin = o.wheelSpin;
  else S.spin += speed * dt / 0.24;
  for (const w of U.wheels) w.rotation.x = S.spin * (0.24 / w.userData.radius);
  // volante
  if (U.steering) U.steering.rotation.z = S.steerS * 1.1 - S.driftS * 0.3;
  // derrape: yaw visual extra
  U.visual.rotation.y = -S.driftS * 0.32;
  // hop
  const hop = Math.max(0, Math.min(1, o.hop || 0));
  if (S.hopS > 0.05 && hop <= 0.001) S.landT = t; // aterrizaje
  S.hopS = hop;
  const sinceLand = S.landT != null ? t - S.landT : 9;
  const squash = sinceLand < 0.35 ? -Math.sin(sinceLand / 0.35 * PI) * 0.035 : 0;
  U.visual.position.y = hop * 0.28;
  S.spd01 = Math.min(1, Math.abs(speed) / 25);
  // suspensión, roll y pitch
  const spd01 = Math.min(1, Math.abs(speed) / 25);
  const accel = (speed - S.lastSpeed) / dt; S.lastSpeed = speed;
  S.pitchS = damp(S.pitchS, Math.max(-0.06, Math.min(0.06, -accel * 0.004)) + (o.boost ? -0.05 : 0), 6, dt);
  const rollTarget = S.steerS * 0.07 * spd01 + S.driftS * 0.14;
  S.rollS = damp(S.rollS, rollTarget, 8, dt);
  const vib = Math.sin(t * 38) * 0.006 * (0.3 + spd01) + Math.sin(t * 11.3) * 0.008 * spd01 + (o.boost ? Math.sin(t * 61) * 0.006 : 0);
  U.body.position.y = vib + squash + 0.01;
  U.body.rotation.set(S.pitchS + Math.sin(t * 9.1) * 0.006 * spd01, 0, S.rollS, 'YXZ');
  applyDriver(group, t, dt);
}
export function animateDriver(group, o = {}) {
  const U = group.userData && group.userData.anim ? group.userData : (group.parent && group.parent.userData && group.parent.userData.anim ? group.parent.userData : null);
  if (!U) return;
  const em = o.emotion || 'idle';
  if (em !== U.anim.emotion) { U.anim.emotion = em; U.anim.emoT = o.t ?? 0; }
  if (U.anim.t < 0) U.anim.t = o.t ?? 0;
  applyDriver({ userData: U }, o.t ?? U.anim.t, 1 / 60);
}
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _up = new V3();
function applyDriver(group, t, dt) {
  const U = group.userData, S = U.anim;
  const em = S.emotion || 'idle';
  const et = t - S.emoT;
  for (const k in U.headMeshes) U.headMeshes[k].visible = (k === (em === 'happy' ? 'happy' : em === 'hit' ? 'hit' : 'idle'));
  const steer = S.steerS, drift = S.driftS;
  // torso: se inclina hacia la curva
  const spd = S.spd01 ?? 0.5;
  let tRoll = steer * 0.22 + drift * 0.08, tYaw = -steer * 0.12 - drift * 0.1, tPitch = 0.05 + spd * 0.05;
  let hYaw = -steer * 0.4 - drift * 0.25 + Math.sin(t * 0.63) * 0.07, hPitch = Math.sin(t * 2.1) * 0.03 - spd * 0.04, hRoll = steer * 0.12 + Math.sin(t * 1.7) * 0.03;
  let bob = Math.abs(Math.sin(t * PI * 9)) * 0.012 * (0.3 + spd) + Math.sin(t * 2.3) * 0.004;
  const sl = S.landT != null ? t - S.landT : 9;
  if (sl < 0.45) bob += Math.sin(sl / 0.45 * PI) * 0.08; // saltito al aterrizar
  if (S.hopS > 0) bob += S.hopS * 0.03;
  if (em === 'look-back') { hYaw = 2.0; tYaw = 0.45; hPitch = 0.05; hRoll = -0.1; }
  if (em === 'happy') { bob = Math.abs(Math.sin(et * 9)) * 0.05; hPitch = -0.2 + Math.sin(et * 9) * 0.08; hYaw = Math.sin(et * 4) * 0.35; tRoll = Math.sin(et * 4) * 0.1; }
  if (em === 'hit') { hYaw = Math.sin(et * 18) * 0.6 * Math.max(0, 1 - et * 0.6) + Math.sin(et * 5) * 0.2; hRoll = Math.sin(et * 11) * 0.3; tRoll = Math.sin(et * 13) * 0.12; hPitch = 0.1; }
  U.torso.rotation.set(tPitch, tYaw, tRoll, 'YXZ');
  U.torso.position.y = bob;
  U.head.rotation.set(hPitch, hYaw, hRoll, 'YXZ');
  for (const a of U.arms) {
    const side = a.userData.side;
    if (em === 'happy') {
      _up.set(side * 0.45, 1, 0.15).normalize();
      _qa.setFromUnitVectors(new V3(0, 0, 1), _up);
      _qb.setFromAxisAngle(new V3(0, 0, 1), Math.sin(et * 10 + side) * 0.35);
      a.quaternion.copy(_qb.multiply(_qa));
    } else if (em === 'hit') {
      _up.set(side * (0.8 + Math.sin(et * 15 + side * 2) * 0.3), 0.5 + Math.sin(et * 12 + side) * 0.5, 0.3).normalize();
      a.quaternion.setFromUnitVectors(new V3(0, 0, 1), _up);
    } else if (em === 'look-back' && side < 0) {
      _qa.setFromAxisAngle(new V3(0, 1, 0), -0.25);
      a.quaternion.copy(a.userData.baseQ).premultiply(_qa);
    } else {
      // manos siguen el volante
      _qa.setFromAxisAngle(new V3(1, 0, 0), -side * steer * 0.22);
      a.quaternion.copy(a.userData.baseQ).premultiply(_qa);
    }
  }
}

// ---------------------------------------------------------------------------
//  ÍTEMS
// ---------------------------------------------------------------------------
function itemBoxTexture() {
  return cached('tex_itembox', () => {
    const N = 256, cv = document.createElement('canvas'); cv.width = cv.height = N;
    const x = cv.getContext('2d');
    const g = x.createLinearGradient(0, 0, N, N);
    ['#18c8b4', '#6fe6ff', '#ffe23a', '#ffb21a', '#18c8b4'].forEach((c, i, a) => g.addColorStop(i / (a.length - 1), c));
    x.globalAlpha = 0.5; x.fillStyle = g; x.fillRect(0, 0, N, N);
    // borde brillante
    x.globalAlpha = 1; x.lineWidth = 14; x.strokeStyle = 'rgba(255,255,255,0.95)'; x.strokeRect(7, 7, N - 14, N - 14);
    x.lineWidth = 6; x.strokeStyle = 'rgba(255,255,255,0.55)'; x.strokeRect(22, 22, N - 44, N - 44);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  });
}
let ITEMBOX_MATS = null;
function itemBoxMats() {
  if (ITEMBOX_MATS) return ITEMBOX_MATS;
  const map = itemBoxTexture();
  const common = { map, transparent: true, roughness: 0.08, metalness: 0, iridescence: 1, iridescenceIOR: 1.8, iridescenceThicknessRange: [250, 900], clearcoat: 1, clearcoatRoughness: 0.05, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.55, depthWrite: false };
  ITEMBOX_MATS = {
    back: new THREE.MeshPhysicalMaterial({ ...common, side: THREE.BackSide, opacity: 0.7 }),
    front: new THREE.MeshPhysicalMaterial({ ...common, side: THREE.FrontSide, opacity: 0.9 }),
    core: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3b0, emissiveIntensity: 1.2, roughness: 0.3 }),
  };
  return ITEMBOX_MATS;
}
export function buildItemBox() {
  const M = itemBoxMats();
  const g = new THREE.Group(); g.name = 'itemBox';
  const spin = new THREE.Group(); g.add(spin);
  const geo = cached('ibGem', () => { const o = new THREE.OctahedronGeometry(0.72, 0); o.scale(1, 1.25, 1); return o; });
  const b = new THREE.Mesh(geo, M.back); b.renderOrder = 2; spin.add(b);
  const f = new THREE.Mesh(geo, M.front); f.renderOrder = 3; spin.add(f);
  const q = new THREE.Mesh(cached('qcore', () => { const m = new Mesher(); m.add(GLYPH.dollar(), 0xffffff, SLOT.GLOSS, null, null, [0.42, 0.42, 0.42]); return m.build(); }), M.core);
  q.renderOrder = 1; spin.add(q);
  spin.rotation.set(0, 0.6, 0);
  g.position.y = 0;
  spin.position.y = 0.95;
  g.userData = { spin, phase: Math.random() * TAU, update(t) { spin.rotation.y = t * 1.6 + this.phase; spin.rotation.z = Math.sin(t * 1.3 + this.phase) * 0.12; spin.position.y = 0.95 + Math.sin(t * 2.2 + this.phase) * 0.08; q.rotation.y = -t * 2.6; } };
  ANIMATED.add(g);
  return g;
}
function coinGeo() {
  return cached('coin', () => {
    const p = [[0, 0.03], [0.17, 0.03], [0.19, 0.045], [0.235, 0.05], [0.25, 0.035], [0.25, -0.035], [0.235, -0.05], [0.19, -0.045], [0.17, -0.03], [0, -0.03]]
      .map(([r, y]) => new THREE.Vector2(r, y));
    const body = new THREE.LatheGeometry(p.reverse(), 24); body.rotateX(PI / 2);
    const d1 = GLYPH.dollarLo().clone(); d1.scale(0.21, 0.21, 0.12); d1.translate(0, 0, 0.032);
    const d2 = GLYPH.dollarLo().clone(); d2.scale(0.21, 0.21, 0.12); d2.rotateY(PI); d2.translate(0, 0, -0.032);
    const g = mergePlain([body, d1, d2]); body.dispose(); d1.dispose(); d2.dispose();
    return g;
  });
}
export function buildCoin() {
  const g = new THREE.Group(); g.name = 'coin';
  const m = new THREE.Mesh(coinGeo(), MAT.gold); m.castShadow = true; m.position.y = 0.45; g.add(m);
  g.userData = { mesh: m, phase: Math.random() * TAU, update(t) { m.rotation.y = t * 3 + this.phase; } };
  ANIMATED.add(g);
  return g;
}

const ITEM_GEO = {};
// Turbo: botella de nitro azul con rayo
function mushroomGeo() {
  return cached('item_mush', () => {
    const m = new Mesher();
    const pts = [[0, 0], [0.15, 0.0], [0.17, 0.03], [0.17, 0.36], [0.14, 0.42], [0.07, 0.46], [0.065, 0.52], [0, 0.52]].map(([a, b]) => new THREE.Vector2(a, b));
    m.add(cached('nitro', () => new THREE.LatheGeometry(pts, 24)), 0x2a6fe8, SLOT.PAINT);
    m.add(G.cyl(1, 1, 16), C.chrome, SLOT.CHROME, [0, 0.55, 0], null, [0.075, 0.07, 0.075]);
    m.add(G.cyl(1, 1, 16), 0xff7a1a, SLOT.PAINT, [0, 0.6, 0], null, [0.05, 0.04, 0.05]);
    m.add(G.cyl(1, 1, 24, true), C.white, SLOT.PAINT, [0, 0.2, 0], null, [0.172, 0.14, 0.172]);
    // rayo en ambas caras
    const bolt = cached('bolt', () => { const s = new THREE.Shape(); s.moveTo(0.02, 0.09); s.lineTo(-0.05, -0.005); s.lineTo(0.0, -0.005); s.lineTo(-0.02, -0.09); s.lineTo(0.05, 0.015); s.lineTo(0.0, 0.015); s.closePath(); return new THREE.ExtrudeGeometry(s, { depth: 0.01, bevelEnabled: false }); });
    m.add(bolt, 0xffc61a, SLOT.GLOSS, [0, 0.2, 0.172]);
    m.add(bolt, 0xffc61a, SLOT.GLOSS, [0, 0.2, -0.172], [0, PI, 0]);
    return m.build();
  });
}
// Proyectil recto (verde) y rastreador (rojo): engranajes rodantes; el rojo lleva un ojo-radar
function shellGeo(color, plate) {
  return cached('item_shell' + color, () => {
    const m = new Mesher();
    const cog = cached('cog', () => {
      const s = new THREE.Shape(), n = 10;
      for (let i = 0; i < n * 4; i++) {
        const a = i / (n * 4) * TAU, r = (i % 4 === 0 || i % 4 === 1) ? 0.3 : 0.24;
        if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r); else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      s.closePath();
      const h = new THREE.Path(); h.absarc(0, 0, 0.09, 0, TAU, true); s.holes.push(h);
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.02, bevelSegments: 2, curveSegments: 6 });
      g.translate(0, 0, -0.06); g.rotateX(PI / 2); return g;
    });
    m.add(cog, color, SLOT.SHELL, [0, 0.2, 0]);
    m.add(G.cyl(1, 1, 18), plate, SLOT.SHELL, [0, 0.2, 0], null, [0.12, 0.2, 0.12]);
    m.add(G.sphere(14, 10), C.white, SLOT.GLOSS, [0, 0.3, 0], null, [0.08, 0.06, 0.08]);
    m.add(G.sphere(10, 8), C.black, SLOT.GLOSS, [0, 0.31, 0.05], null, [0.035, 0.035, 0.03]);
    return m.build();
  });
}
// Obstáculo: barril de aceite volcado con su charco
function bananaGeo() {
  return cached('item_banana', () => {
    const m = new Mesher();
    m.add(G.cyl(1, 1, 24), 0x16161c, SLOT.GLOSS, [0, 0.012, 0.05], null, [0.4, 0.02, 0.32]);
    m.add(G.sphere(12, 6), 0x16161c, SLOT.GLOSS, [0.2, 0.012, -0.15], null, [0.18, 0.02, 0.14]);
    m.add(G.sphere(12, 6), 0x5a3aa8, SLOT.GLOSS, [-0.08, 0.025, 0.12], null, [0.12, 0.01, 0.07]);
    const bq = [PI / 2, 0, 0.3];
    m.add(G.cyl(1, 1, 20), 0xffc61a, SLOT.PAINT, [-0.05, 0.13, -0.1], bq, [0.12, 0.3, 0.12]);
    for (const z of [-0.08, 0.08]) m.add(G.torus(0.08, 5, 20), 0x14141a, SLOT.PAINT, new V3(-0.05, 0.13, -0.1).add(new V3(0, z, 0).applyEuler(new THREE.Euler(...bq))), [0, -0.3, 0], [0.125, 0.125, 0.125]);
    m.add(G.cyl(1, 1, 16), 0x14141a, SLOT.GLOSS, new V3(-0.05, 0.13, -0.1).add(new V3(0, 0.151, 0).applyEuler(new THREE.Euler(...bq))), bq, [0.1, 0.005, 0.1]);
    return m.build();
  });
}
// Invencible: escudo dorado con $
function starGeo() {
  return cached('item_star', () => {
    const s = new THREE.Shape();
    s.moveTo(0, 0.34); s.bezierCurveTo(0.12, 0.27, 0.22, 0.27, 0.3, 0.28); s.bezierCurveTo(0.3, 0.02, 0.22, -0.2, 0, -0.34);
    s.bezierCurveTo(-0.22, -0.2, -0.3, 0.02, -0.3, 0.28); s.bezierCurveTo(-0.22, 0.27, -0.12, 0.27, 0, 0.34);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.04, bevelSegments: 4, curveSegments: 10 });
    g.translate(0, 0, -0.025);
    const sg = smoothGeo(g);
    const d1 = GLYPH.dollarLo().clone(); d1.scale(0.28, 0.28, 0.2); d1.translate(0, 0, 0.09);
    const d2 = GLYPH.dollarLo().clone(); d2.scale(0.28, 0.28, 0.2); d2.rotateY(PI); d2.translate(0, 0, -0.09);
    const out = mergePlain([sg, d1, d2]); sg.dispose(); d1.dispose(); d2.dispose();
    return out;
  });
}
export const ITEM_TYPES = ['mushroom', 'shellGreen', 'shellRed', 'banana', 'star', 'coin'];
export const ITEM_NAMES = { mushroom: 'Turbo', shellGreen: 'Engranaje', shellRed: 'Engranaje rastreador', banana: 'Derrame de aceite', star: 'Escudo dorado', coin: 'Moneda' };
export function buildItem(type) {
  if (type === 'coin') return buildCoin();
  const g = new THREE.Group(); g.name = 'item_' + type;
  let mesh;
  if (type === 'mushroom') mesh = mk(mushroomGeo(), MAT.kart, 'mushroom');
  else if (type === 'shellGreen') mesh = mk(shellGeo(0x1fb33a, 0x0f6a22), MAT.kart, 'shell');
  else if (type === 'shellRed') mesh = mk(shellGeo(0xe3202a, 0x7a0f14), MAT.kart, 'shell');
  else if (type === 'banana') mesh = mk(bananaGeo(), MAT.kart, 'banana');
  else if (type === 'star') {
    mesh = mk(starGeo(), MAT.star, 'star'); mesh.position.y = 0.42;
    g.userData.update = (t) => { mesh.rotation.y = t * 2.2; mesh.position.y = 0.42 + Math.sin(t * 3) * 0.05; };
    ANIMATED.add(g);
  } else { mesh = mk(shellGeo(0x1fb33a, 0x0f6a22), MAT.kart, 'shell'); }
  g.add(mesh); g.userData.mesh = mesh; g.userData.type = type;
  return g;
}

// ---------------------------------------------------------------------------
//  PORTAL DE PREGUNTA (arco A-D)
// ---------------------------------------------------------------------------
// Arco ×1.5 de alto (k1): columnas 5 m + medio arco elíptico (×1.3 en Y). Letra ENCIMA del arco.
const GATE = { span: 3.5, pillarH: 5.0, archR: 1.75, archSY: 1.3, tube: 0.24, letterScale: 1.4 };
GATE.topY = 0.5 + GATE.pillarH + GATE.archR * GATE.archSY;          // ≈ 7.78
GATE.letterY = GATE.topY + 0.45 + 1.0 * GATE.letterScale;           // ≈ 9.63 (centro de la letra)
function curtainTexture() {
  return cached('tex_curtain', () => {
    const cv = document.createElement('canvas'); cv.width = 8; cv.height = 128;
    const x = cv.getContext('2d'); const g = x.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, 'rgba(255,255,255,0.0)'); g.addColorStop(0.55, 'rgba(255,255,255,0.18)'); g.addColorStop(1, 'rgba(255,255,255,0.6)');
    x.fillStyle = g; x.fillRect(0, 0, 8, 128);
    const t = new THREE.CanvasTexture(cv); return t;
  });
}
function gateFrameGeo(color) {
  return cached('gate2_' + color, () => {
    const m = new Mesher();
    const x0 = GATE.span / 2, H = GATE.pillarH, Rr = GATE.archR, tb = GATE.tube, sy = GATE.archSY;
    const light = new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.45).getHex();
    for (const sx of [-1, 1]) {
      m.add(G.rbox(0.85, 0.5, 0.85, 1, 0.1), C.dark, SLOT.PLASTIC, [sx * x0, 0.25, 0]);
      m.add(G.cyl(1, 1, 14), color, SLOT.PAINT, [sx * x0, 0.5 + H / 2, 0], null, [tb, H, tb]);
      for (let i = 0; i < 6; i++) m.add(G.torus(0.22, 4, 12), i % 2 ? C.white : light, SLOT.PAINT, [sx * x0, 0.85 + i * 0.8, 0], [PI / 2, 0, 0], tb * 1.08);
      m.add(G.sphere(12, 5), C.gold, SLOT.GOLD, [sx * x0, 0.55, 0], null, [tb * 1.25, 0.12, tb * 1.25]);
    }
    // medio arco elíptico
    m.add(G.torus(tb / Rr, 9, 24, PI), color, SLOT.PAINT, [0, 0.5 + H, 0], null, [Rr, Rr * sy, Rr]);
    m.add(G.torus((tb * 0.45) / (Rr + tb * 0.75), 5, 24, PI), light, SLOT.PAINT, [0, 0.5 + H, 0.0], null, [Rr + tb * 0.85, (Rr + tb * 0.85) * sy, Rr + tb * 0.85]);
    // peana dorada para la letra
    m.add(G.rbox(1.1, 0.3, 0.6, 1, 0.1), C.gold, SLOT.GOLD, [0, GATE.topY + 0.1, 0]);
    return m.build([0, 0.6, 0.6]);
  });
}
function gateBulbsGeo() {
  return cached('gate2_bulbs', () => {
    const geos = [];
    const x0 = GATE.span / 2, H = GATE.pillarH, Rr = GATE.archR, sy = GATE.archSY;
    for (let i = 0; i <= 14; i++) {
      const a = (i / 14) * PI;
      for (const z of [-GATE.tube * 0.9, GATE.tube * 0.9]) { const s = new THREE.SphereGeometry(0.08, 5, 3); s.translate(Math.cos(a) * Rr, 0.5 + H + Math.sin(a) * Rr * sy, z); geos.push(s); }
    }
    for (const sx of [-1, 1]) for (let i = 0; i < 7; i++) for (const z of [-GATE.tube * 0.95, GATE.tube * 0.95]) { const s = new THREE.SphereGeometry(0.07, 5, 3); s.translate(sx * x0, 1.25 + i * 0.68, z); geos.push(s); }
    return mergePlain(geos);
  });
}
const GATE_MATS = new Map();
const LETTER_OUTLINE = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.BackSide });
function gateMats(color) {
  if (GATE_MATS.has(color)) return GATE_MATS.get(color);
  const col = new THREE.Color(color);
  const M = {
    // UN solo material por malla (el motor hace material.clone()). Color puro, sin mezcla blanca.
    letter: new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.55, roughness: 0.35, metalness: 0.0 }),
    curtain: new THREE.MeshBasicMaterial({ color: col, map: curtainTexture(), transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false }),
  };
  GATE_MATS.set(color, M);
  return M;
}
// borde = false: versión ligera para el contorno blanco, que solo se ve de silueta
function letterGeo(L, borde = true) {
  return cached('letter' + L + (borde ? '' : '_c'), () => {
    const g = new THREE.ExtrudeGeometry(letterShape(L), { depth: 0.28, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.07, bevelSegments: borde ? 2 : 1, curveSegments: 12 });
    g.translate(0, 0, -0.14); g.clearGroups(); g.computeBoundingSphere();
    return g;
  });
}
export function buildGateArch(letter = 'A', color = 0xe8202a) {
  const L = String(letter).toUpperCase().charAt(0);
  const colorHex = typeof color === 'string' ? new THREE.Color(color).getHex() : color;
  const g = new THREE.Group(); g.name = 'gate_' + L;
  const frame = mk(gateFrameGeo(colorHex), MAT.kart, 'frame'); g.add(frame);
  const bulbs = mk(gateBulbsGeo(), MAT.glowWarm, 'bulbs', false); g.add(bulbs);
  const M = gateMats(colorHex);
  const letterMesh = new THREE.Mesh(letterGeo(L), M.letter); letterMesh.name = 'letter';
  letterMesh.scale.setScalar(GATE.letterScale); letterMesh.position.set(0, GATE.letterY, 0); letterMesh.castShadow = true;
  g.add(letterMesh);
  // contorno blanco (malla aparte, un solo material)
  const outline = new THREE.Mesh(letterGeo(L, false), LETTER_OUTLINE); outline.name = 'letterOutline';
  outline.scale.setScalar(1.08); outline.position.z = -0.05 / GATE.letterScale; letterMesh.add(outline);
  const curtain = new THREE.Mesh(cached('curtainGeo2', () => new THREE.PlaneGeometry(GATE.span - 0.3, GATE.pillarH + 0.5)), M.curtain);
  curtain.position.set(0, (GATE.pillarH + 0.5) / 2, 0); curtain.renderOrder = 4; g.add(curtain);
  const gray = 0x8a8f99;
  g.userData = {
    letter: L, color: colorHex, frame, letterMesh, outline, curtain, bulbs, answered: false,
    width: GATE.span + 0.5, height: GATE.letterY + GATE.letterScale + 0.1, letterY: GATE.letterY, archTop: GATE.topY,
    setAnswered(v) {
      this.answered = !!v;
      const c = v ? gray : colorHex;
      frame.geometry = gateFrameGeo(c);
      const MM = gateMats(c); letterMesh.material = MM.letter; curtain.visible = !v; bulbs.visible = !v;
    },
    update(t) { const k = L.charCodeAt(0); letterMesh.position.y = GATE.letterY + Math.sin(t * 2 + k) * 0.1; letterMesh.rotation.y = Math.sin(t * 1.3 + k) * 0.15; },
  };
  ANIMATED.add(g);
  return g;
}

// ---------------------------------------------------------------------------
//  DECORADO
// ---------------------------------------------------------------------------
export const SCENERY_TYPES = ['tree', 'pipe', 'qblock', 'hill', 'castle', 'mushroomHouse', 'crowd', 'banner', 'crystal', 'torch', 'lavaFall', 'rock', 'flowerBed', 'fence', 'bridge', 'tunnel'];
// Tipos extra (k1): variantes de árbol, piezas de castillo y vapor
export const SCENERY_EXTRA_TYPES = ['pine', 'oak', 'birch', 'castleWall', 'castleTower', 'battlement', 'keep', 'steam'];
const THEMES = {
  sea: { grass: 0x2a9a78, grass2: 0x1f7a62, leaf: [0x2fae7a, 0x56c98a, 0x1f8f6a], trunk: 0x7a6a58, rock: 0x6a8a94, rock2: 0x4f6d78, stone: 0xd8dcc8, stone2: 0xa8b4a8, pipe: 0x18a0a8, pipe2: 0x127880, roof: 0xff7d62, wood: 0x9a8260, accent: 0xffd23f, crystal: 0x7ff0ff, cap: 0xff8ad0, flowers: [0xff9ac0, 0xffe07a, 0xffffff, 0xff8a5a] },
  port: { grass: 0x5bbf4a, grass2: 0x3f9a34, leaf: [0x3fae4a, 0x58c45a, 0x2e8f3e], trunk: 0x9a7448, rock: 0x9aa0a6, rock2: 0x787e86, stone: 0xd8d4c8, stone2: 0xaaa698, pipe: 0x1f6fb8, pipe2: 0x164f86, roof: 0x1f6fb8, wood: 0xb08a5a, accent: 0xff8a1a, crystal: 0x6fe6ff, cap: 0xff8a1a, flowers: [0xff4060, 0xffd21a, 0xffffff, 0xff8a1e] },
  city: { grass: 0x3a7e58, grass2: 0x2a6448, leaf: [0x3f9a6a, 0x52b47e, 0x2f8058], trunk: 0x6a5648, rock: 0x5c637e, rock2: 0x444a62, stone: 0x8c94b4, stone2: 0x666e90, pipe: 0x18a8d8, pipe2: 0x1078a0, roof: 0xff4fb8, wood: 0x6a5a7a, accent: 0x18d8ff, crystal: 0xff4fb8, cap: 0xff4fb8, flowers: [0xff8ad0, 0x8ae0ff, 0xffffff, 0xffe070] },
  overworld: { grass: 0x5bcf3a, grass2: 0x3fae2c, leaf: [0x3fc23f, 0x5ad64a, 0x2ea83a], trunk: 0x8a5a2e, rock: 0xc2ac8a, rock2: 0x9a8668, stone: 0xe6d8bf, stone2: 0xb8a68a, pipe: 0x22b83a, pipe2: 0x14902a, roof: 0xe8312a, wood: 0x9a6634, accent: 0xffd21a, crystal: 0x6fe6ff, cap: 0xe8202a, flowers: [0xff4060, 0xffd21a, 0xffffff, 0xff8a1e] },
  forest: { grass: 0x58a83a, grass2: 0x3e8a2a, leaf: [0xff8a1e, 0xe8552a, 0x5aa83a, 0xffb12a], trunk: 0x6b4022, rock: 0x9a8f7a, rock2: 0x786e5c, stone: 0xb9ab90, stone2: 0x8e8068, pipe: 0x2a9a3a, pipe2: 0x1e7a2a, roof: 0x9a3fd8, wood: 0x7a4a24, accent: 0xffb12a, crystal: 0x9affb0, cap: 0xff7a1a, flowers: [0xff5a3a, 0xffb12a, 0xb04aff, 0xffffff] },
  underground: { grass: 0x3a4a9a, grass2: 0x2a3577, leaf: [0x3fe0ff, 0x9a6bff, 0x3ab0ff], trunk: 0x5a5a8a, rock: 0x5a5f8f, rock2: 0x40446e, stone: 0x6a70a0, stone2: 0x4a4f7a, pipe: 0x2a6fe8, pipe2: 0x1a4ab0, roof: 0x3fd8ff, wood: 0x5a4a6a, accent: 0x7fe9ff, crystal: 0xb36bff, cap: 0x3fd8ff, flowers: [0x3fe0ff, 0xb36bff, 0xff6fd8, 0x7fffd0] },
  castle: { grass: 0x4a3a3a, grass2: 0x332828, leaf: [0x4a4a4a, 0x5a4f46, 0x3a3a3a], trunk: 0x3a2f2a, rock: 0x5a5560, rock2: 0x3f3b45, stone: 0x77727f, stone2: 0x55505c, pipe: 0x7a7a88, pipe2: 0x55556a, roof: 0x9a1a2a, wood: 0x4a3426, accent: 0xff7a1a, crystal: 0xff3a3a, cap: 0x8a2ad8, flowers: [0xff3a1a, 0xff8a1a, 0xffd21a, 0x9a1a2a] },
};
// pseudoaleatorio determinista
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; }; }
function lumpyRock(seed, detail = 2) {
  return cached('rock' + seed + '_' + detail, () => {
    const g = new THREE.IcosahedronGeometry(1, detail);
    const p = g.attributes.position, v = new V3();
    const R = rng(seed * 7919 + 13);
    const k = [R() * 3, R() * 3, R() * 3];
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const n = 1 + 0.16 * Math.sin(v.x * 3.1 + k[0]) * Math.cos(v.y * 2.7 + k[1]) + 0.1 * Math.sin(v.z * 4.3 + k[2] + v.x * 2);
      v.multiplyScalar(n); if (v.y < -0.3) v.y = -0.3 + (v.y + 0.3) * 0.3;
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.deleteAttribute('normal'); const ng = mergeVerticesSafe(g); ng.computeVertexNormals(); return ng;
  });
}
function mergeVerticesSafe(g) {
  // Icosahedron no indexado: soldar vértices para normales suaves
  const pos = g.attributes.position; const map = new Map(); const idx = []; const out = [];
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(4)}_${pos.getY(i).toFixed(4)}_${pos.getZ(i).toFixed(4)}`;
    let j = map.get(key); if (j === undefined) { j = out.length / 3; map.set(key, j); out.push(pos.getX(i), pos.getY(i), pos.getZ(i)); }
    idx.push(j);
  }
  const ng = new THREE.BufferGeometry(); ng.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); ng.setIndex(idx); return ng;
}
const SC_MATS = {};
function lavaTexture() {
  return cached('tex_lava', () => {
    const W = 256, Hh = 512, cv = document.createElement('canvas'); cv.width = W; cv.height = Hh;
    const x = cv.getContext('2d');
    const bg = x.createLinearGradient(0, 0, W, 0); bg.addColorStop(0, '#d8380a'); bg.addColorStop(0.5, '#f25a10'); bg.addColorStop(1, '#d8380a');
    x.fillStyle = bg; x.fillRect(0, 0, W, Hh);
    const R = rng(77);
    const blob = (cx, cy, rx, ry, col) => { for (const ox of [-W, 0, W]) for (const oy of [-Hh, 0, Hh]) { x.beginPath(); x.ellipse(cx + ox, cy + oy, rx, ry, 0, 0, TAU); x.fillStyle = col; x.fill(); } };
    x.filter = 'blur(7px)';
    for (let i = 0; i < 46; i++) blob(R() * W, R() * Hh, 8 + R() * 22, 20 + R() * 60, `rgba(110,18,0,${0.35 + R() * 0.3})`);
    x.filter = 'blur(5px)';
    for (let i = 0; i < 90; i++) blob(R() * W, R() * Hh, 3 + R() * 9, 25 + R() * 90, `rgba(255,${190 + Math.floor(R() * 60)},${60 + Math.floor(R() * 80)},${0.45 + R() * 0.45})`);
    x.filter = 'blur(2px)';
    for (let i = 0; i < 60; i++) blob(R() * W, R() * Hh, 1.5 + R() * 2.5, 6 + R() * 20, 'rgba(255,250,200,0.85)');
    x.filter = 'none';
    const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8;
    return t;
  });
}
function scMat(name) {
  if (SC_MATS[name]) return SC_MATS[name];
  let m;
  if (name === 'lava' || name === 'lavaSheet') { const tex = lavaTexture(); m = new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 1.6, roughness: 0.6, side: name === 'lavaSheet' ? THREE.DoubleSide : THREE.FrontSide }); }
  else if (name === 'flame') {
    m = new THREE.MeshBasicMaterial({ color: 0xffb030, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    m.onBeforeCompile = (sh) => { sh.uniforms.uTime = U_TIME; sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 fo = (modelMatrix * vec4(0.0,0.0,0.0,1.0)).xyz; float fp = fo.x * 1.7 + fo.z * 1.3;
      float fh = max(0.0, transformed.y);
      transformed.x += sin(uTime * 13.0 + fp + fh * 6.0) * 0.12 * fh; transformed.z += cos(uTime * 11.0 + fp) * 0.08 * fh;
      transformed.y *= 1.0 + 0.18 * sin(uTime * 17.0 + fp);`); };
    m.customProgramCacheKey = () => 'flame';
  } else if (name === 'flameCore') { m = new THREE.MeshBasicMaterial({ color: 0xfff2a0, toneMapped: false }); }
  else if (name.startsWith('crystal')) {
    const col = new THREE.Color(parseInt(name.slice(7), 10));
    m = new THREE.MeshPhysicalMaterial({ color: col, emissive: col, emissiveIntensity: 0.9, roughness: 0.06, metalness: 0, clearcoat: 1, transparent: true, opacity: 0.88, iridescence: 0.6, iridescenceIOR: 1.5 });
  } else if (name.startsWith('glow')) {
    const col = new THREE.Color(parseInt(name.slice(4), 10));
    m = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.8, roughness: 0.4 });
  }
  SC_MATS[name] = m; return m;
}
const BANNER_TEXTS = [['BANCO ALCANCÍA', '#e8202a', '#ffffff'], ['SEGUROS ESCUDO', '#1fae4a', '#fff6c0'], ['IMPUESTOS 0%', '#2357d8', '#ffd21a'], ['ECONOMÍA IB', '#ffd21a', '#1a1a2a'], ['MONEDA DORADA', '#8a3fd8', '#ffffff'], ['TURBO AHORRO', '#ff7a1a', '#ffffff']];
let bannerCounter = 0;
function bannerMat(i) {
  const key = 'banner' + i; if (SC_MATS[key]) return SC_MATS[key];
  const [txt, bg, fg] = BANNER_TEXTS[i];
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 192;
  const x = cv.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, 1024, 192);
  x.fillStyle = 'rgba(255,255,255,0.22)'; x.fillRect(0, 0, 1024, 18); x.fillStyle = 'rgba(0,0,0,0.22)'; x.fillRect(0, 174, 1024, 18);
  let fs = 104; x.font = `900 ${fs}px "Arial Black", Arial, sans-serif`;
  while (x.measureText(txt).width > 960 && fs > 40) { fs -= 4; x.font = `900 ${fs}px "Arial Black", Arial, sans-serif`; }
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineWidth = 12; x.strokeStyle = 'rgba(0,0,0,0.35)'; x.strokeText(txt, 512, 104);
  x.fillStyle = fg; x.fillText(txt, 512, 100);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.7, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => { sh.uniforms.uTime = U_TIME; sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    vec3 bo = (modelMatrix * vec4(0.0,0.0,0.0,1.0)).xyz;
    float edge = 1.0 - pow(abs(uv.x * 2.0 - 1.0), 6.0);
    transformed.z += sin(uTime * 3.2 + uv.x * 9.0 + bo.x * 0.3) * 0.12 * edge * (0.5 + uv.y);`); };
  m.customProgramCacheKey = () => 'bannerWave';
  SC_MATS[key] = m; return m;
}

// ---------------------------------------------------------------------------
//  Ayudas de decorado k1: ladrillo, vapor, cristal caliente
// ---------------------------------------------------------------------------
const BRICK = { sea: 0xa8b8b0, port: 0xc8c4b8, city: 0x7a80a0, overworld: 0xd9cdb8, forest: 0xb0a088, underground: 0x5a5f8f, castle: 0x5a5262 };
function brickTexture() {
  return cached('tex_brick', () => {
    const N = 256, cv = document.createElement('canvas'); cv.width = cv.height = N;
    const x = cv.getContext('2d'); const R = rng(4242);
    x.fillStyle = '#7a7a7a'; x.fillRect(0, 0, N, N); // juntas (≈ #2a2630 tras el tinte)
    const rows = 8, bh = N / rows, bw = N / 4;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * bw / 2;
      for (let c = -1; c < 5; c++) {
        const v = 205 + Math.floor(R() * 50), w = Math.floor(R() * 14);
        x.fillStyle = `rgb(${v},${v - w * 0.3},${v - w})`;
        x.fillRect(c * bw + off + 3, r * bh + 3, bw - 6, bh - 6);
        x.fillStyle = 'rgba(255,255,255,0.10)'; x.fillRect(c * bw + off + 3, r * bh + 3, bw - 6, 3);
        x.fillStyle = 'rgba(0,0,0,0.10)'; x.fillRect(c * bw + off + 3, r * bh + bh - 6, bw - 6, 3);
      }
    }
    for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(0,0,0,${R() * 0.08})`; x.fillRect(R() * N, R() * N, 2, 2); }
    const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  });
}
let BRICK_MAT = null;
function brickMat() {
  if (!BRICK_MAT) { BRICK_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, map: brickTexture(), roughness: 0.88, metalness: 0 }); BRICK_MAT.name = 'brick'; }
  return BRICK_MAT;
}
// UV por proyección según la normal dominante (ladrillo a escala real: tile = metros por repetición)
function projUV(g, tile = 2) {
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ay >= ax && ay >= az) { u = p.getX(i); v = p.getZ(i); } else if (ax >= az) { u = p.getZ(i); v = p.getY(i); } else { u = p.getX(i); v = p.getY(i); }
    uv[i * 2] = u / tile; uv[i * 2 + 1] = v / tile;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
// Vapor: bolitas que suben, crecen y se desvanecen (animado por shader con updateModels; funciona instanciado)
function steamGeo(n, spreadX, spreadZ, rise, size, seed) {
  return cached(`steam${n}_${spreadX}_${spreadZ}_${rise}_${size}_${seed}`, () => {
    const R = rng(seed), list = [];
    for (let i = 0; i < n; i++) {
      const s = new THREE.SphereGeometry(1, 8, 6).toNonIndexed(); s.deleteAttribute('uv');
      const c = s.attributes.position.count, ph = R(), bx = (R() - 0.5) * spreadX, bz = (R() - 0.5) * spreadZ, sz = size * (0.7 + R() * 0.6);
      const a1 = new Float32Array(c * 4), a2 = new Float32Array(c * 2);
      for (let k = 0; k < c; k++) { a1.set([bx, 0, bz, sz], k * 4); a2.set([ph, rise * (0.7 + R() * 0.0 + (i % 3) * 0.15)], k * 2); }
      s.setAttribute('aBase', new THREE.BufferAttribute(a1, 4)); s.setAttribute('aMisc', new THREE.BufferAttribute(a2, 2));
      list.push(s);
    }
    const g = mergeGeometries(list, false); list.forEach((x) => x.dispose());
    g.boundingSphere = new THREE.Sphere(new V3(0, rise / 2, 0), Math.max(spreadX, spreadZ, rise));
    return g;
  });
}
function steamMat() {
  if (SC_MATS.steam) return SC_MATS.steam;
  const m = new THREE.MeshBasicMaterial({ color: 0xf6efe8, transparent: true, opacity: 0.42, depthWrite: false });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U_TIME;
    sh.vertexShader = 'uniform float uTime;\nattribute vec4 aBase;\nattribute vec2 aMisc;\nvarying float vFade;\n' + sh.vertexShader.replace('#include <begin_vertex>', `
      float ph = fract(uTime * 0.23 + aMisc.x);
      float grow = aBase.w * (0.45 + ph * 1.5);
      vec3 transformed = position * grow + vec3(aBase.x + sin(ph * 5.0 + aMisc.x * 17.0) * 0.5, ph * aMisc.y, aBase.z + cos(ph * 4.0 + aMisc.x * 9.0) * 0.4);
      vFade = sin(ph * 3.14159) * (1.0 - ph * 0.4);`);
    sh.fragmentShader = 'varying float vFade;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.a *= vFade;');
  };
  m.customProgramCacheKey = () => 'steam';
  SC_MATS.steam = m; return m;
}
function hotCrystalMat(color) {
  const key = 'hotcrystal' + color; if (SC_MATS[key]) return SC_MATS[key];
  const col = new THREE.Color(color);
  const m = new THREE.MeshPhysicalMaterial({ color: col, emissive: col, emissiveIntensity: 1.5, roughness: 0.08, clearcoat: 1, transparent: true, opacity: 0.92 });
  SC_MATS[key] = m; return m;
}
function crystalCluster(list, x, y, z, s, dirY = 1, seed = 1) {
  const R = rng(seed);
  const n = 3 + Math.floor(R() * 3);
  for (let i = 0; i < n; i++) {
    const o = new THREE.OctahedronGeometry(1, 0);
    const h = s * (0.7 + R() * 0.9), w = s * (0.32 + R() * 0.16);
    o.scale(w, h, w); o.rotateZ((R() - 0.5) * 0.9); o.rotateX((R() - 0.5) * 0.9);
    if (dirY < 0) o.rotateX(PI);
    o.translate(x + (R() - 0.5) * s * 0.6, y + dirY * h * 0.6, z + (R() - 0.5) * s * 0.6);
    list.push(o);
  }
}
// Árboles con variantes
const TREE_CYCLE = { forest: ['pine', 'oak', 'birch'], overworld: ['round', 'oak', 'birch'] };
const treeCounter = {};
export const TREE_VARIANTS = ['pine', 'oak', 'birch', 'round'];
function treeVariant(m, T, theme, variant) {
  const autumn = theme === 'forest';
  // tonos claros: la copa de Blender ya trae sus sombras y racimos más oscuros
  const hoja = { pine: autumn ? 0x4f9446 : 0x46cf4a, oak: autumn ? 0x8fae3c : 0x62d650, birch: autumn ? 0xffc63a : 0xcbe45c, round: autumn ? 0xffa03a : 0x55d24c }[variant];
  if (m.blend('arbol-' + variant, { kart: hoja, kart2: variant === 'oak' ? (autumn ? 0x6a4526 : 0x8a5c38) : T.trunk })) return;
  if (variant === 'pine') {
    m.add(G.cyl(0.7, 1, 10), T.trunk, SLOT.WOOD, [0, 1.0, 0], null, [0.35, 2, 0.35]);
    const greens = autumn ? [0x2e6a32, 0x3a7a3a, 0x2a5e2e, 0x4a8a3a, 0x356f34] : [0x2ea83a, 0x3fc23f, 0x279a34, 0x4acb44, 0x30a83a];
    for (let i = 0; i < 5; i++) {
      m.add(cached('pineLayer', () => new THREE.LatheGeometry([[0, 1], [0.35, 0.72], [0.8, 0.28], [1.0, 0.04], [0.92, -0.04], [0.5, 0.02], [0, 0.02]].map(([a, b]) => new THREE.Vector2(a, b)).reverse(), 14)),
        greens[i], SLOT.LEAF, [0, 1.5 + i * 1.05, 0], [0, i * 0.7, 0], [2.5 - i * 0.42, 1.8 - i * 0.12, 2.5 - i * 0.42]);
    }
    m.add(G.cone(8), greens[4], SLOT.LEAF, [0, 7.0, 0], null, [0.35, 1.0, 0.35]);
  } else if (variant === 'oak') {
    const bark = autumn ? 0x5a3a20 : 0x7a5030;
    m.add(G.cyl(0.6, 1, 12), bark, SLOT.WOOD, [0, 1.3, 0], null, [0.5, 2.6, 0.5]);
    m.add(G.sphere(12, 8), bark, SLOT.WOOD, [0, 0.12, 0], null, [0.9, 0.35, 0.9]);
    m.link(G.cyl(0.5, 1, 8), bark, SLOT.WOOD, [0, 2.2, 0], [1.2, 3.4, 0.3], 0.26);
    m.link(G.cyl(0.5, 1, 8), bark, SLOT.WOOD, [0, 2.4, 0], [-1.1, 3.6, -0.4], 0.24);
    const cols = autumn ? [0x3f6b2a, 0x7a9a3a, 0x5a8a32, 0x6f8f30] : [T.leaf[0], T.leaf[1], T.leaf[2], T.leaf[0]];
    const lobes = [[0, 4.6, 0, 2.3], [1.5, 4.0, 0.5, 1.7], [-1.5, 4.1, -0.4, 1.75], [0.2, 4.0, -1.5, 1.6], [-0.3, 5.6, 0.3, 1.5], [0.6, 4.0, 1.4, 1.5]];
    lobes.forEach(([x, y, z, r], i) => m.add(G.sphere(16, 10), cols[i % cols.length], SLOT.LEAF, [x, y, z], null, [r, r * 0.8, r]));
  } else if (variant === 'birch') {
    const bark = 0xe8e0d0;
    m.add(G.cyl(0.8, 1, 10), bark, SLOT.SATIN, [0, 2.6, 0], [0, 0, 0.04], [0.22, 5.2, 0.22]);
    const R = rng(77);
    for (let i = 0; i < 9; i++) { const a = R() * TAU, y = 0.6 + i * 0.55; m.add(G.box(), 0x2a2622, SLOT.MATTE, [Math.sin(a) * 0.2, y, Math.cos(a) * 0.2], [0, a, 0], [0.16, 0.045, 0.06]); }
    m.link(G.cyl(0.6, 1, 6), bark, SLOT.SATIN, [0, 4.0, 0], [0.8, 4.9, 0.2], 0.08);
    const cols = autumn ? [0xffc23a, 0xe8a020, 0xf2d24a] : [0xb8d84a, 0x9ac43a, 0xc8e05a];
    const lobes = [[0, 6.0, 0, 1.1, 1.9], [0.7, 5.0, 0.3, 0.9, 1.4], [-0.6, 5.2, -0.2, 0.95, 1.5], [0.1, 4.3, -0.5, 0.8, 1.2]];
    lobes.forEach(([x, y, z, r, h], i) => m.add(G.sphere(14, 10), cols[i % cols.length], SLOT.LEAF, [x, y, z], null, [r, h, r]));
  } else { // round
    m.add(G.cyl(0.75, 1, 12), T.trunk, SLOT.WOOD, [0, 1.1, 0], null, [0.38, 2.2, 0.38]);
    m.add(G.sphere(12, 8), T.trunk, SLOT.WOOD, [0, 0.1, 0], null, [0.6, 0.3, 0.6]);
    const blobs = [[0, 3.5, 0, 1.9], [1.1, 2.9, 0.4, 1.3], [-1.0, 3.0, -0.3, 1.35], [0.2, 2.8, -1.0, 1.25], [-0.3, 4.6, 0.2, 1.2], [0.4, 2.9, 1.0, 1.15]];
    blobs.forEach(([x, y, z, r], i) => m.add(G.sphere(20, 14), T.leaf[i % T.leaf.length], SLOT.LEAF, [x, y, z], null, [r, r * 0.92, r]));
  }
}
// almenas en fila (a lo largo de X)
function merlonsRow(m, color, x0, x1, y, z, w = 1.1, h = 1.4, d = 0.7, step = 2) {
  for (let x = x0; x <= x1 + 1e-6; x += step) m.add(G.box(), color, SLOT.STONE, [x, y + h / 2, z], null, [w, h, d]);
}

// Público de Blender: seis espectadores (fan-*) repartidos en tres filas; cambian ropa, piel y pelo.
const PELOS = [0x1f1a1c, 0x3a2418, 0x5a3520, 0x2b2b33, 0x7a4a26];
const PIELES = [0xf2c9a0, 0xd9a273, 0xb97f52, 0x8a5a3a, 0xe8b88a];
const ROPAS = [0xe8453a, 0x2f6fe0, 0x23a559, 0xffc531, 0xff7fb0, 0x8f62e8, 0xff8f2a, 0xf4f4f0];
const FILAS_PUBLICO = [
  { fans: ['vendedora', 'estudiante', 'agricultor', 'coletas'], x0: -2.55, dx: 1.7 },
  { fans: ['coletas', 'abuelo', 'estudiante', 'vendedora', 'agricultor'], x0: -2.9, dx: 1.42 },
  { fans: ['estudiante', 'banquera', 'coletas', 'abuelo'], x0: -2.45, dx: 1.62 },
];
function publicoBlender(m, semilla) {
  const R = rng(semilla), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), giro = semilla % 4;
  let antes = -1;
  FILAS_PUBLICO.forEach(({ fans, x0, dx }, r) => fans.forEach((_, i) => {
    const id = fans[(i + giro) % fans.length], s = 1.16 + R() * 0.12;
    let c = Math.floor(R() * ROPAS.length); if (c === antes) c = (c + 3) % ROPAS.length; antes = c;
    const pelo = id === 'abuelo' ? 0xe9e9ee : PELOS[Math.floor(R() * PELOS.length)];
    M.compose(new V3(x0 + i * dx + (R() - 0.5) * 0.14, 0.6 + r * 0.6, 0.02 - r * 1.1), q.setFromEuler(e.set(0, (R() - 0.5) * 0.5, 0)), new V3(s, s, s));
    m.blend('fan-' + id, { kart: ROPAS[c], kart2: PIELES[Math.floor(R() * PIELES.length)], trim: pelo }, M);
  }));
}
// pieza del castillo de Blender apoyada en un muro (origen en el muro, frente +Z); giro alrededor de Y y ladeo en Z
function relieve(m, nodo, x, y, z, s = 1, giro = 0, ladeo = 0) {
  const M = new THREE.Matrix4().makeRotationY(giro).multiply(new THREE.Matrix4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, ladeo)), new V3(s, s, s)));
  return m.blend(nodo, null, M);
}
// luz de una ventana en arco (0,7 × 1,5 m más medio punto)
function luzVentana(list, x, y, z, s = 1, giro = 0) {
  const b = new THREE.BoxGeometry(0.7, 1.5, 0.05), c = new THREE.CylinderGeometry(0.35, 0.35, 0.05, 10, 1, false, 0, PI); c.rotateX(PI / 2); c.rotateZ(PI / 2); c.translate(0, 0.75, 0);
  for (const g of [b, c]) { g.scale(s, s, 1); g.translate(x, y, z); if (giro) g.rotateY(giro); list.push(g); }
}
// Ventanas de la Ciudad: fachada en lienzo; cada unidad de uv es una planta de 4 ventanas
function ventanasMat(i) {
  const key = 'ventanas' + i; if (SC_MATS[key]) return SC_MATS[key];
  const cv = document.createElement('canvas'), ce = document.createElement('canvas'); cv.width = ce.width = 128; cv.height = ce.height = 256;
  const x = cv.getContext('2d'), e = ce.getContext('2d'), R = rng(31 + i * 17), muro = ['#39406a', '#2d4a66'][i], luz = [['#ffe2a0', '#ffc870', '#fff4d8'], ['#a8e8ff', '#ffe2a0', '#7ac8ff']][i];
  x.fillStyle = muro; x.fillRect(0, 0, 128, 256); e.fillStyle = '#000'; e.fillRect(0, 0, 128, 256);
  for (let f = 0; f < 8; f++) for (let k = 0; k < 4; k++) {
    const on = R() < 0.5, c = on ? luz[Math.floor(R() * 3)] : '#1a2038';
    x.fillStyle = c; x.fillRect(6 + k * 32, 6 + f * 32, 20, 20); if (on) { e.fillStyle = c; e.fillRect(6 + k * 32, 6 + f * 32, 20, 20); }
  }
  const t = [cv, ce].map((c) => { const q = new THREE.CanvasTexture(c); q.wrapS = q.wrapT = THREE.RepeatWrapping; q.colorSpace = THREE.SRGBColorSpace; q.anisotropy = 4; return q; });
  return (SC_MATS[key] = new THREE.MeshStandardMaterial({ map: t[0], emissive: 0xffffff, emissiveMap: t[1], emissiveIntensity: 0.85, roughness: 0.5 }));
}
function cajaVentanas(w, h, d, y0 = 0, x = 0, z = 0) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, n = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    if (Math.abs(n.getY(i)) > 0.5) uv.setXY(i, 0.01, 0.01);
    else uv.setXY(i, uv.getX(i) * Math.max(1, Math.round((Math.abs(n.getX(i)) > 0.5 ? d : w) / 6)), uv.getY(i) * Math.max(0.25, Math.round(h / 2) / 8));
  }
  return g.translate(x, y0 + h / 2, z);
}
const LETREROS = [['BOLSA', '▲ 2,4 %', '#5affb0'], ['OFERTA', 'Y DEMANDA', '#18d8ff'], ['ACCIONES', '▲ ▼ ▲', '#ff6ac8'], ['MERCADO', 'ABIERTO', '#ffe070']];
function letreroMat(i) {
  const key = 'letrero' + i; if (SC_MATS[key]) return SC_MATS[key];
  const [a, b, col] = LETREROS[i], cv = document.createElement('canvas'); cv.width = 512; cv.height = 256; const x = cv.getContext('2d');
  x.fillStyle = '#0c1030'; x.fillRect(0, 0, 512, 256); x.strokeStyle = col; x.lineWidth = 10; x.strokeRect(12, 12, 488, 232);
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = col; let s = 96;
  for (const [t, y] of [[a, 88], [b, 176]]) { s = t === a ? 96 : 62; do { x.font = `900 ${s}px "Arial Black", Arial, sans-serif`; s -= 4; } while (x.measureText(t).width > 440); x.fillText(t, 256, y); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return (SC_MATS[key] = new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 1.1, roughness: 0.5 }));
}
let letreroCounter = 0;
// Contenedor de 6 m con nervaduras y puertas
function contenedor(m, col, x, y, z, giro = 0) {
  const g = (dx, dz) => [x + dx * Math.cos(giro) + dz * Math.sin(giro), z - dx * Math.sin(giro) + dz * Math.cos(giro)], osc = new THREE.Color(col).multiplyScalar(0.72).getHex();
  m.add(G.box(), col, SLOT.SATIN, [x, y + 1.3, z], [0, giro, 0], [6, 2.5, 2.4]);
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) { const [a, b] = g(-2.6 + i * 0.65, s * 1.22); m.add(G.box(), osc, SLOT.SATIN, [a, y + 1.3, b], [0, giro, 0], [0.22, 2.2, 0.07]); }
  for (const s of [-1, 1]) for (const h of [0.08, 2.52]) { const [a, b] = g(0, s * 1.2); m.add(G.box(), osc, SLOT.METAL, [a, y + h, b], [0, giro, 0], [6.06, 0.16, 0.16]); }
  for (const s of [-0.55, 0.55]) { const [a, b] = g(3.03, s); m.add(G.box(), 0xe8e8e8, SLOT.METAL, [a, y + 1.3, b], [0, giro, 0], [0.06, 2.1, 0.07]); }
}
const PUERTO_COL = [0xd9432f, 0x1f6fb8, 0xf2a31e, 0x1f9a78, 0xe9e4d6, 0x7a4fa8];
function sceneryParts(type, theme, variant = null) {
  const T = THEMES[theme] || THEMES.overworld;
  const m = new Mesher();
  const extra = []; // [geo, mat, name]
  let mat = MAT.std;
  let brick = 0, lightSpots = null; // brick > 0 => la malla principal usa el material de ladrillo (tile en m)
  const R = rng(type.length * 131 + theme.length * 17);
  switch (type) {
    case 'tree': {
      if (variant) { treeVariant(m, T, theme, variant); if (variant !== 'round' || true) mat = MAT.wind; break; }
      if (theme === 'forest') {
        m.add(G.cyl(0.7, 1, 10), T.trunk, SLOT.WOOD, [0, 1.0, 0], null, [0.35, 2, 0.35]);
        for (let i = 0; i < 4; i++) {
          const col = T.leaf[i % T.leaf.length];
          m.add(cached('pineLayer', () => new THREE.LatheGeometry([[0, 1], [0.35, 0.72], [0.8, 0.28], [1.0, 0.04], [0.92, -0.04], [0.5, 0.02], [0, 0.02]].map(([a, b]) => new THREE.Vector2(a, b)).reverse(), 14)), col, SLOT.LEAF, [0, 1.6 + i * 1.15, 0], [0, i, 0], [2.4 - i * 0.48, 1.9 - i * 0.2, 2.4 - i * 0.48]);
        }
        mat = MAT.wind;
      } else if (theme === 'underground') {
        m.add(G.cyl(0.8, 1, 14), 0xdfe6ff, SLOT.SATIN, [0, 1.8, 0], null, [0.45, 3.6, 0.45]);
        m.add(mushroomCapGeo(2.1, 1.6, 24), T.cap, SLOT.SHELL, [0, 3.4, 0]);
        const CapE = { c: new V3(0, 3.4, 0), r: [2.1, 1.6, 2.1] };
        extra.push([cached('ugGlow', () => { const s = new THREE.SphereGeometry(0.16, 10, 8); const a = []; for (let i = 0; i < 6; i++) { const c = s.clone(); c.translate(Math.cos(i) * 1.6, 3.3, Math.sin(i) * 1.6); a.push(c); } return mergePlain(a); }), scMat('glow' + T.leaf[0]), 'glow']);
      } else if (theme === 'castle') {
        const bark = T.trunk;
        m.add(G.cyl(0.55, 1, 10), bark, SLOT.WOOD, [0, 1.6, 0], null, [0.5, 3.2, 0.5]);
        const br = [[0.0, 2.6, 0, 1.4, 4.0, 0.3], [0, 2.2, 0, -1.6, 3.6, -0.4], [0, 3.0, 0, 0.3, 4.6, -1.3], [0, 2.8, 0, -0.5, 4.3, 1.2]];
        for (const [x1, y1, z1, x2, y2, z2] of br) { m.link(G.cyl(0.4, 1, 8), bark, SLOT.WOOD, [x1, y1, z1], [x2, y2, z2], 0.22); m.add(G.sphere(8, 6), bark, SLOT.WOOD, [x2, y2, z2], null, 0.09); }
        m.add(G.sphere(12, 8), 0x2a2420, SLOT.WOOD, [0, 0.15, 0], null, [0.9, 0.3, 0.9]);
      } else {
        m.add(G.cyl(0.75, 1, 12), T.trunk, SLOT.WOOD, [0, 1.1, 0], null, [0.38, 2.2, 0.38]);
        m.add(G.sphere(12, 8), T.trunk, SLOT.WOOD, [0, 0.1, 0], null, [0.6, 0.3, 0.6]);
        const blobs = [[0, 3.5, 0, 1.9], [1.1, 2.9, 0.4, 1.3], [-1.0, 3.0, -0.3, 1.35], [0.2, 2.8, -1.0, 1.25], [-0.3, 4.6, 0.2, 1.2], [0.4, 2.9, 1.0, 1.15]];
        blobs.forEach(([x, y, z, r], i) => m.add(G.sphere(20, 14), T.leaf[i % T.leaf.length], SLOT.LEAF, [x, y, z], null, [r, r * 0.92, r]));
        mat = MAT.wind;
      }
      break;
    }
    case 'contenedores': {
      contenedor(m, PUERTO_COL[0], 0, 0, -1.35); contenedor(m, PUERTO_COL[1], 0.2, 0, 1.35); contenedor(m, PUERTO_COL[2], -0.15, 2.62, -1.3); contenedor(m, PUERTO_COL[3], 0.1, 2.62, 1.3); contenedor(m, PUERTO_COL[4], 0, 5.24, -1.3);
      break;
    }
    case 'cajas': {
      const caja = (x, y, z, s, c, g) => { m.add(G.box(), c, SLOT.WOOD, [x, y + s / 2, z], [0, g, 0], s); for (const h of [0.08, 0.92]) m.add(G.box(), 0x7a5230, SLOT.WOOD, [x, y + s * h, z], [0, g, 0], [s * 1.05, s * 0.13, s * 1.05]); };
      caja(-0.7, 0, 0, 1.3, 0xc99a5c, 0.1); caja(0.75, 0, 0.2, 1.1, 0xb8874c, -0.2); caja(-0.2, 1.3, 0.05, 1.0, 0xd6a868, 0.4);
      for (const [x, z, c] of [[0.3, -1.3, 0x1f6fb8], [1.25, -1.0, 0xe0572a]]) { m.add(G.cyl(1, 1, 16), c, SLOT.PAINT, [x, 0.6, z], null, [0.42, 1.2, 0.42]); for (const h of [0.3, 0.9]) m.add(G.torus(0.06, 5, 16), 0xe8e8e8, SLOT.METAL, [x, h, z], [PI / 2, 0, 0], 0.43); }
      break;
    }
    case 'palma': {
      let p = [0, 0, 0]; for (let i = 0; i < 6; i++) { const q = [Math.sin(i * 0.3) * 0.75, (i + 1) * 0.95, 0]; m.link(G.cyl(0.85, 1, 9), i % 2 ? 0x8f6a40 : T.trunk, SLOT.WOOD, p, q, 0.27 - i * 0.02); p = q; }
      const hoja = cached('hojaPalma', () => { const g = new THREE.SphereGeometry(1, 8, 5); g.scale(0.32, 0.07, 1.35); g.translate(0, 0, 1.25); const a = g.attributes.position; for (let i = 0; i < a.count; i++) a.setY(i, a.getY(i) - 0.17 * a.getZ(i) ** 2 + 0.28 * a.getZ(i)); g.computeVertexNormals(); return g; });
      for (let i = 0; i < 9; i++) m.add(hoja, T.leaf[i % 3], SLOT.LEAF, [p[0], p[1], p[2]], [0, i / 9 * TAU, 0], 1 + (i % 2) * 0.18);
      for (let i = 0; i < 3; i++) m.add(G.sphere(8, 6), 0x7a5230, SLOT.WOOD, [p[0] + Math.cos(i * 2.1) * 0.25, p[1] - 0.2, Math.sin(i * 2.1) * 0.25], null, 0.18);
      mat = MAT.wind; break;
    }
    case 'coral': {         // coral ramificado
      const cs = [0xff6f8a, 0xff9a4a, 0xc77dff]; let n = 0;
      const rama = (p, an, giro, l, r, k) => { const q = [p[0] + Math.sin(an) * Math.cos(giro) * l, p[1] + Math.cos(an) * l, p[2] + Math.sin(an) * Math.sin(giro) * l]; m.link(G.cyl(0.75, 1, 6), cs[n % 3], SLOT.SATIN, p, q, r); if (!k) { m.add(G.sphere(6, 5), cs[n % 3], SLOT.SATIN, q, null, r * 0.95); return; } for (let i = 0; i < 2 + (k > 1 ? 1 : 0); i++) rama(q, 0.25 + R() * 0.55, giro + i * 2.4 + R(), l * 0.72, r * 0.72, k - 1); };
      for (n = 0; n < 3; n++) rama([Math.cos(n * 2.1) * 0.8, -0.2, Math.sin(n * 2.1) * 0.8], 0.2, n * 2.1, 1.15, 0.24, 2);
      break;
    }
    case 'coralB': {        // esponjas de tubo y coral cerebro
      for (let i = 0; i < 6; i++) { const h = 1 + R() * 1.7, a = i * 1.05, x = Math.cos(a) * 0.75, z = Math.sin(a) * 0.75, c = i % 2 ? 0xffc93a : 0xff8ad0; m.add(G.cyl(1, 0.72, 10), c, SLOT.SATIN, [x, h / 2 - 0.1, z], null, [0.36, h, 0.36]); m.add(G.cyl(1, 1, 10), 0x7a2f58, SLOT.SATIN, [x, h - 0.09, z], null, [0.25, 0.02, 0.25]); }
      m.add(G.sphere(12, 8), 0x4fd6b8, SLOT.SATIN, [1.7, 0.35, 0.4], null, [0.95, 0.75, 0.95]); m.add(G.sphere(10, 7), 0x8f7dff, SLOT.SATIN, [-1.5, 0.25, -0.7], null, [0.75, 0.55, 0.75]);
      break;
    }
    case 'alga': {          // algas altas que se mecen
      const hoja = cached('hojaAlga', () => { const g = new THREE.PlaneGeometry(0.42, 1, 1, 7).translate(0, 0.5, 0), a = g.attributes.position; for (let i = 0; i < a.count; i++) { const y = a.getY(i); a.setX(i, a.getX(i) * (1 - y * y * 0.85) + Math.sin(y * 7) * 0.09); a.setZ(i, Math.cos(y * 6) * 0.07); } const b = g.clone().rotateY(PI); g.computeVertexNormals(); b.computeVertexNormals(); return mergePlain([g, b]); });
      for (let i = 0; i < 9; i++) m.add(hoja, T.leaf[i % 3], SLOT.LEAF, [Math.cos(i * 2.4) * (0.2 + i * 0.09), -0.1, Math.sin(i * 2.4) * (0.2 + i * 0.09)], [0, i * 1.3, 0], [1.3, 3.4 + R() * 3.2, 1.3]);
      mat = MAT.wind; break;
    }
    case 'concha': {        // almeja gigante con perla
      m.add(G.hemi(16, 6), 0xf3dcc4, SLOT.SATIN, [0, 0.55, 0], [PI, 0, 0], [1.5, 0.6, 1.2]); m.add(G.hemi(16, 6), 0xffb6a0, SLOT.SATIN, [0, 0.85, -0.75], [-0.95, 0, 0], [1.5, 0.6, 1.2]);
      for (let i = -2; i <= 2; i++) m.link(G.cyl(1, 1, 5), 0xe59a86, SLOT.SATIN, [i * 0.18, 0.75, -1.25], [i * 0.55, 1.85, -0.55], 0.06);
      m.add(G.sphere(14, 10), 0xffffff, SLOT.GLOSS, [0, 0.85, 0.1], null, 0.4); break;
    }
    case 'pez': {           // pez pequeño, mira hacia +X
      m.add(G.sphere(10, 7), 0xffa62e, SLOT.SATIN, [0, 0, 0], null, [0.75, 0.42, 0.2]); m.add(G.sphere(8, 6), 0xffffff, SLOT.SATIN, [0.12, 0, 0], null, [0.12, 0.42, 0.21]);
      m.add(G.cone(4), 0xff7d3a, SLOT.SATIN, [-0.85, 0, 0], [0, 0, -PI / 2], [0.4, 0.5, 0.06]); m.add(G.cone(4), 0xff7d3a, SLOT.SATIN, [-0.05, 0.46, 0], null, [0.3, 0.3, 0.05]);
      for (const s of [-1, 1]) m.add(G.sphere(6, 5), 0x10202c, SLOT.GLOSS, [0.5, 0.08, s * 0.13], null, 0.07); break;
    }
    case 'grua': {          // grúa pórtico: la pluma sale hacia +Z
      const c = 0xe8472a, b = 0xf4f1e6, L = (p, q, r = 0.28, col = c) => m.link(G.cyl(1, 1, 6), col, SLOT.PAINT, p, q, r);
      for (const x of [-5, 5]) { for (const z of [-4, 4]) { L([x, 0, z], [x, 17, z], 0.42); m.add(G.box(), 0x30343c, SLOT.METAL, [x, 0.4, z], null, [1.8, 0.8, 1.2]); } L([x, 6, -4], [x, 6, 4]); L([x, 6, -4], [x, 17, 4], 0.2); L([x, 17, -4], [x, 17, 4], 0.4); }
      for (const z of [-4, 4]) L([-5, 17, z], [5, 17, z], 0.4);
      for (const x of [-1.6, 1.6]) { m.add(G.box(), c, SLOT.PAINT, [x, 18, 2], null, [0.7, 1.1, 24]); L([x, 18.5, 13], [0, 26, 0], 0.14, b); L([x, 18.5, -9], [0, 26, 0], 0.14, b); L([x * 1.6, 17, 0], [0, 26, 0], 0.3); }
      m.add(G.box(), b, SLOT.PAINT, [0, 20, -7], null, [4.6, 3, 4]); m.add(G.box(), 0x3a6a8a, SLOT.GLOSS, [0, 16.6, 8], null, [1.8, 1.7, 1.8]);
      for (const x of [-0.8, 0.8]) L([x, 17.4, 9.8], [x, 11.6, 9.8], 0.05, 0x22262c);
      contenedor(m, PUERTO_COL[2], 0, 9, 9.8);
      break;
    }
    case 'faro': {
      m.add(G.cyl(0.9, 1, 20), T.stone2, SLOT.STONE, [0, 0.8, 0], null, [3.4, 1.6, 3.4]);
      for (let i = 0; i < 5; i++) m.add(G.cyl((2.2 - (i + 1) * 0.2) / (2.2 - i * 0.2), 1, 22), i % 2 ? 0xd9342a : 0xf6f3ea, SLOT.SATIN, [0, 3 + i * 2.8, 0], null, [2.2 - i * 0.2, 2.8, 2.2 - i * 0.2]);
      m.add(G.cyl(1, 1, 20), 0x2c3440, SLOT.METAL, [0, 15.75, 0], null, [1.9, 0.3, 1.9]); m.add(G.cone(18), 0xd9342a, SLOT.PAINT, [0, 18.4, 0], null, [1.5, 1.3, 1.5]);
      extra.push([cached('faroLuz', () => new THREE.CylinderGeometry(0.95, 0.95, 1.9, 14)), scMat('glow' + 0xffe9a0), 'luz', [0, 16.85, 0]]);
      break;
    }
    case 'barco': {
      const casco = cached('casco', () => { const s = new THREE.Shape(); s.moveTo(-26, -5); s.lineTo(18, -5); s.quadraticCurveTo(27, -4, 31, 0); s.quadraticCurveTo(27, 4, 18, 5); s.lineTo(-26, 5); s.closePath(); const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, curveSegments: 6 }); g.rotateX(-PI / 2); return g; });
      m.add(casco, 0xb8321f, SLOT.PAINT, [0, 0, 0], null, [0.97, 1.6, 0.95]); m.add(casco, 0x1d3a5c, SLOT.PAINT, [0, 1.6, 0], null, [1, 4.4, 1]); m.add(casco, 0xe9e4d6, SLOT.PAINT, [0, 5.9, 0], null, [1.005, 0.35, 1.02]);
      m.add(G.box(), 0xf6f3ea, SLOT.PAINT, [-20, 10, 0], null, [7, 8, 8.4]); m.add(G.box(), 0x27465e, SLOT.GLOSS, [-16.4, 12.6, 0], null, [0.2, 1.3, 7.6]); m.add(G.cyl(1, 1, 14), 0xe8872a, SLOT.PAINT, [-22, 15.4, 0], null, [1.2, 3.4, 1.2]);
      for (let i = 0; i < 5; i++) for (let k = 0; k < 3; k++) for (let h = 0; h < 1 + ((i * 2 + k) % 3); h++) m.add(G.box(), PUERTO_COL[(i * 3 + k + h * 2) % 6], SLOT.SATIN, [-11 + i * 6.3, 7.6 + h * 2.6, -2.8 + k * 2.8], null, [6, 2.5, 2.5]);
      break;
    }
    case 'farola': {
      const p = 0x3a4058; m.add(G.cyl(0.7, 1, 10), p, SLOT.METAL, [0, 0.25, 0], null, [0.32, 0.5, 0.32]); m.add(G.cyl(0.7, 1, 8), p, SLOT.METAL, [0, 3, 0], null, [0.12, 6, 0.12]); m.link(G.cyl(1, 1, 6), p, SLOT.METAL, [0, 5.9, 0], [0, 6.4, 1.5], 0.07); m.add(G.box(), p, SLOT.METAL, [0, 6.45, 1.7], null, [0.42, 0.14, 1.0]);
      extra.push([cached('farolaLuz', () => new THREE.BoxGeometry(0.34, 0.1, 0.86).translate(0, 6.34, 1.7)), theme === 'port' ? MAT.std : scMat('glow' + 0xffe2a8), 'luz']);
      break;
    }
    case 'edificio': case 'edificioB': {
      const B = type === 'edificioB', c = B ? 0x4a5478 : 0x575e8a, neon = scMat('glow' + (B ? 0x18d8ff : 0xff4fb8));
      m.add(G.box(), 0x2a2f48, SLOT.STONE, [0, 1.6, 0], null, [B ? 9.4 : 10.4, 3.2, B ? 9.4 : 10.4]); m.add(G.box(), 0x8fd8f0, SLOT.GLOSS, [0, 1.4, B ? 4.72 : 5.22], null, [6, 2.2, 0.1]);
      if (B) {
        extra.push([cached('edB', () => mergePlain([cajaVentanas(8.6, 16, 8.6, 3.2), cajaVentanas(6.4, 10, 6.4, 19.2), cajaVentanas(4, 6, 4, 29.2)])), ventanasMat(1), 'fachada']);
        for (const [y, w] of [[19.2, 9], [29.2, 6.8], [35.2, 4.4]]) m.add(G.box(), c, SLOT.STONE, [0, y + 0.15, 0], null, [w, 0.45, w]);
        m.add(G.cone(8), 0xc8d0e8, SLOT.METAL, [0, 38.2, 0], null, [0.4, 5.6, 0.4]); extra.push([cached('edBn', () => mergePlain([[19.2, 9.1], [29.2, 6.9]].map(([y, w]) => new THREE.BoxGeometry(w, 0.16, w).translate(0, y + 0.45, 0)))), neon, 'neon']);
      } else {
        extra.push([cached('edA', () => cajaVentanas(9.6, 20, 9.6, 3.2)), ventanasMat(0), 'fachada']);
        m.add(G.box(), c, SLOT.STONE, [0, 23.5, 0], null, [10.2, 0.7, 10.2]); m.add(G.box(), 0x3a4060, SLOT.STONE, [-1.6, 24.9, -1], null, [3, 2.2, 3]); m.add(G.cyl(1, 1, 12), 0x8a90a8, SLOT.METAL, [2.4, 24.8, 1.6], null, [1, 2, 1]);
        extra.push([cached('edAn', () => mergePlain([new THREE.BoxGeometry(10.3, 0.16, 10.3).translate(0, 23.95, 0), new THREE.BoxGeometry(10.5, 0.14, 10.5).translate(0, 3.3, 0)])), neon, 'neon']);
      }
      break;
    }
    case 'letrero': {
      for (const x of [-2.2, 2.2]) m.add(G.cyl(1, 1, 8), 0x3a4058, SLOT.METAL, [x, 1.6, 0], null, [0.14, 3.2, 0.14]);
      m.add(G.box(), 0x20263e, SLOT.PLASTIC, [0, 4.3, -0.08], null, [6.2, 3.2, 0.3]);
      extra.push([cached('letreroPlano', () => new THREE.PlaneGeometry(5.9, 2.95)), letreroMat(variant | 0), 'cartel', [0, 4.3, 0.1]]);
      break;
    }
    case 'bolsa': {          // edificio de la Bolsa: columnas y gráfico de barras que sube
      const st = 0xd8dcf0, s2 = 0xa8aed0;
      for (let i = 0; i < 4; i++) m.add(G.box(), i % 2 ? st : s2, SLOT.STONE, [0, 0.25 + i * 0.5, 0], null, [26 - i * 1.2, 0.5, 16 - i * 1.2]);
      m.add(G.box(), 0x4a5078, SLOT.STONE, [0, 7, -1.6], null, [20, 10, 9]);
      for (let i = 0; i < 8; i++) { const x = -9.4 + i * 2.686; m.add(G.cyl(0.88, 1, 14), st, SLOT.STONE, [x, 6.7, 4.6], null, [0.62, 9.2, 0.62]); for (const y of [2.2, 11.4]) m.add(G.box(), s2, SLOT.STONE, [x, y, 4.6], null, [1.6, 0.45, 1.6]); }
      m.add(G.box(), st, SLOT.STONE, [0, 12.3, 0.6], null, [22.4, 1.4, 11]);
      m.add(cached('fronton', () => { const s = new THREE.Shape(); s.moveTo(-11.6, 0); s.lineTo(11.6, 0); s.lineTo(0, 4.4); s.closePath(); return new THREE.ExtrudeGeometry(s, { depth: 11.4, bevelEnabled: false }).translate(0, 0, -5.7); }), st, SLOT.STONE, [0, 13, 0.6]);
      extra.push([cached('barrasBolsa', () => mergePlain([1, 1.5, 1.25, 2.1, 2.8].map((h, i) => new THREE.BoxGeometry(1, h, 0.25).translate(-3 + i * 1.5, 13.3 + h / 2, 6.45)))), scMat('glow' + 0x5affb0), 'barras']);
      extra.push([cached('puertaBolsa', () => new THREE.BoxGeometry(15, 6.5, 0.1).translate(0, 5.3, 2.95)), scMat('glow' + 0xffc870), 'luz']);
      break;
    }
    case 'pipe': {          // silo de granos (producción agrícola)
      const steel = 0xcfd6e0, band = T.pipe;
      m.add(G.cyl(1, 1, 28), steel, SLOT.METAL, [0, 1.6, 0], null, [1.0, 3.2, 1.0]);
      for (let i = 0; i < 5; i++) m.add(G.torus(0.04, 6, 32), 0xaab2c0, SLOT.METAL, [0, 0.35 + i * 0.62, 0], [PI / 2, 0, 0], [1.01, 1.01, 1.01]);
      m.add(G.cyl(1, 1, 28, true), band, SLOT.PAINT, [0, 2.3, 0], null, [1.015, 0.35, 1.015]);
      m.add(G.hemi(24, 8), 0xc8302a, SLOT.PAINT, [0, 3.2, 0], null, [1.05, 0.7, 1.05]);
      m.add(G.cyl(1, 1, 10), 0x9aa2b0, SLOT.METAL, [0, 3.95, 0], null, [0.15, 0.2, 0.15]);
      // escalera
      m.linkSym(G.cyl(1, 1, 6), 0x6a707c, SLOT.METAL, [0.18, 0.0, 1.05], [0.18, 3.1, 1.05], 0.03);
      for (let i = 0; i < 10; i++) m.add(G.cyl(1, 1, 6), 0x6a707c, SLOT.METAL, [0, 0.25 + i * 0.3, 1.05], [0, 0, PI / 2], [0.025, 0.36, 0.025]);
      break;
    }
    case 'qblock': {        // caja de ahorros flotante (madera con $ dorado)
      const y = 3.2, wood = theme === 'castle' ? 0x7a4a2a : 0xb8783a, dk = 0x6a3a18;
      m.add(G.rbox(1.5, 1.5, 1.5, 2, 0.06), wood, SLOT.WOOD, [0, y, 0]);
      for (const ax of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) for (const sa of [-1, 1]) for (const sb of [-1, 1]) {
        const p = ax[0] ? [0, sa * 0.72, sb * 0.72] : ax[1] ? [sa * 0.72, 0, sb * 0.72] : [sa * 0.72, sb * 0.72, 0];
        m.add(G.box(), dk, SLOT.WOOD, [p[0], y + p[1], p[2]], null, [ax[0] ? 1.52 : 0.14, ax[1] ? 1.52 : 0.14, ax[2] ? 1.52 : 0.14]);
      }
      for (let f = 0; f < 4; f++) {
        const a = f * PI / 2, n = new V3(Math.sin(a), 0, Math.cos(a));
        const q = quatFacing(n), p = n.clone().multiplyScalar(0.77).add(new V3(0, y, 0));
        m.add(G.cyl(1, 1, 20), C.gold, SLOT.GOLD, p, q.clone().multiply(qAxis(1, 0, 0, PI / 2)), [0.45, 0.04, 0.45]);
        m.add(GLYPH.dollarLo(), 0xa86a00, SLOT.GOLD, p.clone().add(n.clone().multiplyScalar(0.03)), q, [0.5, 0.5, 0.3]);
      }
      break;
    }
    case 'hill': {
      m.add(G.hemi(28, 12), T.grass, SLOT.LEAF, [0, -0.1, 0], null, [6, 5, 5]);
      m.add(G.hemi(24, 10), T.grass2, SLOT.LEAF, [3.5, -0.1, 1], null, [3.2, 3.0, 3.0]);
      for (let i = 0; i < 6; i++) { const S = onSurf({ c: new V3(0, -0.1, 0), r: [6, 5, 5] }, R() * TAU, 0.2 + R() * 0.9, -0.1); m.add(G.sphere(10, 8), T.grass2, SLOT.LEAF, S.p, S.q, [0.7, 0.7, 0.25]); }
      break;
    }
    case 'castle': {
      const st = T.stone, st2 = T.stone2, roof = T.roof;
      m.add(G.rbox(9, 6, 6, 2, 0.2), st, SLOT.STONE, [0, 3, 0]);
      for (let i = 0; i < 9; i++) m.add(G.rbox(0.7, 0.8, 6.3, 1, 0.08), st, SLOT.STONE, [-4.2 + i * 1.05, 6.35, 0]);
      m.add(G.rbox(4, 4, 4, 2, 0.15), st, SLOT.STONE, [0, 8, -0.5]);
      for (let i = 0; i < 4; i++) m.add(G.rbox(0.6, 0.7, 4.3, 1, 0.08), st, SLOT.STONE, [-1.5 + i * 1.0, 10.3, -0.5]);
      for (const [x, z] of [[-4.5, 3], [4.5, 3], [-4.5, -3], [4.5, -3]]) {
        m.add(G.cyl(1, 1, 18), st2, SLOT.STONE, [x, 4.5, z], null, [1.35, 9, 1.35]);
        m.add(G.cyl(1.0, 1, 18), st, SLOT.STONE, [x, 9.2, z], null, [1.6, 0.6, 1.6]);
        m.add(G.cone(18), roof, SLOT.SHELL, [x, 11.4, z], null, [1.8, 3.8, 1.8]);
        m.add(G.cyl(1, 1, 6), 0x555555, SLOT.METAL, [x, 13.8, z], null, [0.05, 1.2, 0.05]);
        m.add(G.rbox(0.9, 0.5, 0.05, 1, 0.02), T.accent, SLOT.CLOTH, [x + 0.45, 14.1, z]);
        m.add(G.rbox(0.35, 0.8, 0.2, 1, 0.1), 0x1a1420, SLOT.MATTE, [x, 6.5, z + Math.sign(z) * 1.3]);
      }
      // puerta y ventanas (vx: con marco van un poco más al centro, para no rozar las torres)
      const conMarco = relieve(m, 'portada', 0, 0.02, 3.0, 0.56), vx = conMarco ? 2.4 : 2.8;
      if (conMarco) for (const [x, y, z] of [[-vx, 3.8, 3.0], [vx, 3.8, 3.0], [0, 8.5, 1.5]]) relieve(m, 'ventana', x, y, z, 0.8);
      else { m.add(G.cyl(1, 1, 20), 0x2a1a10, SLOT.WOOD, [0, 1.6, 3.02], [PI / 2, 0, 0], [1.2, 0.1, 1.2]); m.add(G.rbox(2.4, 1.6, 0.2, 1, 0.05), 0x2a1a10, SLOT.WOOD, [0, 0.8, 3.02]); }
      m.add(G.rbox(0.6, 1.0, 0.2, 1, 0.1), 0x1a1420, SLOT.MATTE, [0, 8.5, 1.5]);
      for (const x of [-vx, vx]) m.add(G.rbox(0.7, 1.1, 0.2, 1, 0.1), 0x1a1420, SLOT.MATTE, [x, 3.8, 3.02]);
      m.add(G.cone(16), roof, SLOT.SHELL, [0, 12.2, -0.5], null, [2.2, 3.6, 2.2]);
      if (theme === 'castle') extra.push([cached('castleWin', () => { const a = []; for (const x of [-vx, vx]) { const b = new THREE.BoxGeometry(0.5, 0.85, 0.1); b.translate(x, 3.8, 3.1); a.push(b); } const b2 = new THREE.BoxGeometry(0.45, 0.8, 0.1); b2.translate(0, 8.5, 1.58); a.push(b2); return mergePlain(a); }), scMat('glow' + 0xffa030), 'windows']);
      break;
    }
    case 'mushroomHouse': { // casita-tienda del mercado con toldo a rayas
      const wall = 0xfff1d6, roof = T.cap, wood = 0x8a4a1a;
      if (m.blend('tienda', { kart: roof })) { m.add(GLYPH.dollarLo(), 0xa86a00, SLOT.GOLD, [-1.05, 2.22, 1.72], null, [0.34, 0.34, 0.2]); break; }
      m.add(G.rbox(3.6, 2.6, 3.0, 1, 0.08), wall, SLOT.SATIN, [0, 1.3, 0]);
      const rg = cached('hRoof', () => { const g = new THREE.CylinderGeometry(0, 1, 1, 4, 1); g.rotateY(PI / 4); return g; });
      m.add(rg, roof, SLOT.SHELL, [0, 3.45, 0], null, [3.2, 1.8, 2.8]);
      m.add(G.rbox(0.35, 1.2, 0.35, 1, 0.04), 0xb05030, SLOT.STONE, [0.9, 3.9, -0.4]);
      // puerta y escaparate
      m.add(G.rbox(0.9, 1.5, 0.12, 1, 0.04), wood, SLOT.WOOD, [-0.95, 0.75, 1.52]);
      m.add(G.sphere(8, 6), C.gold, SLOT.GOLD, [-0.65, 0.75, 1.6], null, 0.06);
      m.add(G.rbox(1.6, 0.9, 0.1, 1, 0.03), 0x6fc8ff, SLOT.GLOSS, [0.75, 1.15, 1.52]);
      m.add(G.rbox(1.75, 1.05, 0.08, 1, 0.03), wood, SLOT.WOOD, [0.75, 1.15, 1.5]);
      // toldo a rayas
      for (let i = 0; i < 8; i++) m.add(G.box(), i % 2 ? C.white : roof, SLOT.CLOTH, [-1.575 + i * 0.45, 2.35, 1.85], [0.5, 0, 0], [0.45, 0.05, 0.9]);
      for (let i = 0; i < 8; i++) m.add(G.sphere(8, 4, ), i % 2 ? C.white : roof, SLOT.CLOTH, [-1.575 + i * 0.45, 2.1, 2.24], null, [0.225, 0.12, 0.05]);
      // cartel con $
      m.add(G.cyl(1, 1, 20), C.gold, SLOT.GOLD, [0, 2.7, 1.56], [PI / 2, 0, 0], [0.32, 0.06, 0.32]);
      m.add(GLYPH.dollarLo(), 0xa86a00, SLOT.GOLD, [0, 2.7, 1.6], null, [0.35, 0.35, 0.2]);
      break;
    }
    case 'crowd': {
      if (m.blend('grada', { kart: T.accent })) { publicoBlender(m, variant === 'B' ? 7919 : 104729); break; }
      const w = 9;
      for (let r = 0; r < 3; r++) m.add(G.rbox(w, 0.6, 1.1, 1, 0.08), r % 2 ? 0x2357d8 : 0xe8e8f0, SLOT.PLASTIC, [0, 0.3 + r * 0.6, -r * 1.1]);
      m.add(G.rbox(w + 0.4, 0.25, 0.25, 1, 0.08), T.accent, SLOT.PAINT, [0, 2.5, -2.6]);
      const caps = [0xe8202a, 0x2357d8, 0x1fae4a, 0xffc21a, 0xff6fae, 0x9a6bff, 0xff8a1e];
      for (let r = 0; r < 3; r++) for (let i = 0; i < 9; i++) {
        const x = -w / 2 + 0.55 + i * 0.98 + (r % 2) * 0.3, y = 0.6 + r * 0.6, z = -r * 1.1 + 0.05;
        const cc = caps[Math.floor(R() * caps.length)];
        m.add(G.sphere(8, 5), cc, SLOT.CLOTH, [x, y + 0.32, z], null, [0.28, 0.32, 0.24]);
        m.add(G.sphere(8, 6), 0xffd9b8, SLOT.SKIN, [x, y + 0.85, z + 0.02], null, 0.26);
        m.add(G.hemi(8, 3), PELOS[(i * 3 + r * 5) % PELOS.length], SLOT.SATIN, [x, y + 0.9, z - 0.02], [-0.35, 0, 0], [0.3, 0.28, 0.3]);
        for (const sx of [-1, 1]) m.add(G.sphere(4, 3), C.black, SLOT.GLOSS, [x + sx * 0.08, y + 0.88, z + 0.25], null, [0.035, 0.06, 0.02]);
        const armUp = R() > 0.5;
        if (armUp) m.add(G.capsule(0.06, 0.35, 1, 5), 0xffd9b8, SLOT.SKIN, [x + 0.28, y + 0.85, z], [0, 0, -0.4]);
      }
      break;
    }
    case 'banner': {
      m.sym(G.cyl(1, 1, 10), 0xe8e8f0, SLOT.CHROME, [3.1, 1.9, 0], null, [0.08, 3.8, 0.08]);
      m.sym(G.sphere(10, 8), T.accent, SLOT.SHELL, [3.1, 3.85, 0], null, 0.16);
      const idx = (bannerCounter++) % BANNER_TEXTS.length;
      extra.push([cached('bannerCloth', () => new THREE.PlaneGeometry(6, 1.3, 24, 4).translate(0, 3.0, 0)), bannerMat(idx), 'cloth']);
      break;
    }
    case 'crystal': {
      m.add(lumpyRock(3, 1), T.rock2, SLOT.STONE, [0, 0.1, 0], null, [1.5, 0.7, 1.3]);
      const cg = [];
      const list = [[0, 0, 0, 0.45, 3.2, 0, 0], [0.7, 0, 0.2, 0.32, 2.2, 0, -0.35], [-0.6, 0, 0.3, 0.3, 2.0, 0.2, 0.4], [0.2, 0, -0.6, 0.28, 1.7, -0.4, 0.1], [-0.3, 0, -0.4, 0.22, 1.3, -0.3, 0.5]];
      for (const [x, y, z, r, h, rx, rz] of list) {
        const b = new THREE.CylinderGeometry(r, r * 1.05, h, 6); b.translate(0, h / 2, 0);
        const t = new THREE.ConeGeometry(r, r * 1.6, 6); t.translate(0, h + r * 0.8, 0);
        const g = mergePlain([b, t]); g.rotateX(rx); g.rotateZ(rz); g.translate(x, y + 0.2, z); cg.push(g);
      }
      extra.push([mergePlain(cg), scMat('crystal' + T.crystal), 'crystals']);
      break;
    }
    case 'torch': {
      m.add(G.rbox(0.8, 0.5, 0.8, 1, 0.08), T.stone2, SLOT.STONE, [0, 0.25, 0]);
      m.add(G.cyl(0.8, 1, 10), T.stone, SLOT.STONE, [0, 1.5, 0], null, [0.28, 2.1, 0.28]);
      const bowl = [[0, 0], [0.3, 0.02], [0.55, 0.22], [0.62, 0.42], [0.55, 0.44], [0.45, 0.3], [0, 0.25]].map(([a, b]) => new THREE.Vector2(a, b));
      m.add(cached('torchBowl', () => new THREE.LatheGeometry(bowl, 16)), 0x3a3a44, SLOT.METAL, [0, 2.55, 0]);
      m.add(G.sphere(10, 8), 0x2a1a10, SLOT.MATTE, [0, 2.85, 0], null, [0.42, 0.12, 0.42]);
      const fl = cached('flameGeo', () => new THREE.LatheGeometry([[0, 0], [0.38, 0.15], [0.42, 0.45], [0.28, 0.9], [0.1, 1.3], [0, 1.45]].map(([a, b]) => new THREE.Vector2(a, b)), 12));
      extra.push([fl, scMat('flame'), 'flame', [0, 2.85, 0], 1]);
      extra.push([fl, scMat('flameCore'), 'flameCore', [0, 2.85, 0], 0.55]);
      break;
    }
    case 'lavaFall': {
      // Cascada de lava real: muro almenado + boca de dragón + lámina que cae + charco + salpicaduras + vapor. 8 m × ~11 m.
      const st = BRICK[theme] || BRICK.castle, st2 = new THREE.Color(st).multiplyScalar(0.7).getHex();
      m.add(G.box(), st2, SLOT.STONE, [0, 0.5, -0.4], null, [8.4, 1.0, 2.8]);
      m.add(G.box(), st, SLOT.STONE, [0, 4.6, -0.6], null, [8, 9.2, 2.2]);
      m.add(G.box(), st2, SLOT.STONE, [0, 9.4, -0.6], null, [8.3, 0.5, 2.6]);
      merlonsRow(m, st, -3.2, 3.2, 9.65, 0.3, 1.1, 1.3, 0.6, 1.6);
      brick = 2.0;
      const t = new Mesher(), dk = 0x2e2a30;
      // boca de dragón (piedra oscura) sobre la cascada
      t.add(G.rbox(1.8, 1.3, 1.6, 1, 0.3), dk, SLOT.STONE, [0, 8.0, 0.9]);
      t.add(G.rbox(1.3, 0.55, 1.2, 1, 0.2), dk, SLOT.STONE, [0, 8.05, 1.95], [-0.15, 0, 0]);
      t.add(G.rbox(1.2, 0.35, 1.0, 1, 0.15), dk, SLOT.STONE, [0, 7.25, 1.85], [0.35, 0, 0]);
      for (const sx of [-1, 1]) {
        t.add(G.cone(8), 0xe8dcc0, SLOT.SHELL, [sx * 0.6, 8.9, 0.6], [-0.5, 0, -sx * 0.5], [0.22, 0.9, 0.22]);
        for (let i = 0; i < 3; i++) t.add(G.cone(5), 0xf2ead8, SLOT.GLOSS, [sx * (0.18 + i * 0.16), 7.6, 2.38 - i * 0.12], [PI, 0, 0], [0.06, 0.18, 0.06]);
      }
      // rocas del borde del charco
      for (let i = 0; i < 7; i++) { const a = PI * (0.05 + i * 0.15); t.add(lumpyRock(60 + i, 1), dk, SLOT.STONE, [Math.cos(a) * 2.9, 0.25, 3.0 + Math.sin(a) * 2.1], null, [0.75, 0.55, 0.65]); }
      extra.push([t.build(), MAT.std, 'dragon']);
      // ojos del dragón
      extra.push([cached('lfEyes', () => { const a = []; for (const sx of [-1, 1]) { const s = new THREE.SphereGeometry(0.14, 8, 6); s.translate(sx * 0.42, 8.4, 1.72); a.push(s); } return mergePlain(a); }), scMat('glow' + 0xffd040), 'eyes']);
      // lámina de lava: sale de la boca, se curva hacia fuera y cae
      extra.push([cached('lavaSheet', () => {
        const g = new THREE.PlaneGeometry(1.5, 1, 6, 24), p = g.attributes.position, uv = g.attributes.uv;
        for (let i = 0; i < p.count; i++) {
          const k = 0.5 - p.getY(i); // 0 = arriba, 1 = abajo
          const y = 7.35 - k * 7.3, z = 2.35 + Math.sin(Math.min(1, k * 2.2) * PI / 2) * 0.9;
          const x = p.getX(i) * (0.85 + k * 0.6) + Math.sin(k * 9) * 0.04;
          p.setXYZ(i, x, y, z); uv.setY(i, (1 - k) * 3.2); uv.setX(i, uv.getX(i) * 0.6);
        }
        g.computeVertexNormals(); return g;
      }), scMat('lavaSheet'), 'lava']);
      extra.push([cached('lavaPool2', () => { const g = new THREE.CircleGeometry(2.5, 28); g.rotateX(-PI / 2); g.scale(1, 1, 0.75); g.translate(0, 0.12, 3.2); return g; }), scMat('lava'), 'pool']);
      extra.push([cached('lavaSplash', () => {
        const a = []; const tr = new THREE.TorusGeometry(0.9, 0.16, 6, 18); tr.rotateX(PI / 2); tr.translate(0, 0.2, 3.25); a.push(tr);
        const R = rng(9); for (let i = 0; i < 9; i++) { const s = new THREE.SphereGeometry(0.1 + R() * 0.1, 6, 4); const ang = R() * TAU; s.translate(Math.cos(ang) * (0.6 + R() * 0.8), 0.4 + R() * 0.9, 3.25 + Math.sin(ang) * 0.6); a.push(s); }
        return mergePlain(a);
      }), scMat('glow' + 0xffb030), 'splash']);
      extra.push([steamGeo(12, 3.4, 1.8, 6.5, 0.9, 7), steamMat(), 'steam', [0, 0.3, 3.2]]);
      break;
    }
    case 'rock': {
      if (m.blend('roca', { kart: T.rock, kart2: T.rock2 })) { if (theme === 'overworld' || theme === 'forest') m.blend('roca-musgo', { trim: T.grass }); break; }
      m.add(lumpyRock(5, 2), T.rock, SLOT.STONE, [0, 0.9, 0], [0, 0.5, 0], [1.6, 1.3, 1.4]);
      m.add(lumpyRock(6, 1), T.rock2, SLOT.STONE, [1.5, 0.4, 0.6], null, [0.75, 0.6, 0.7]);
      m.add(lumpyRock(7, 1), T.rock, SLOT.STONE, [-1.2, 0.3, 0.8], null, [0.5, 0.4, 0.5]);
      if (theme === 'overworld' || theme === 'forest') m.add(G.sphere(14, 6), T.grass, SLOT.LEAF, [0, 1.9, 0.1], null, [1.0, 0.25, 0.9]);
      break;
    }
    case 'flowerBed': {
      m.add(G.hemi(24, 6), theme === 'castle' ? 0x3a2a24 : 0x6b4022, SLOT.MATTE, [0, 0, 0], null, [2.2, 0.35, 1.6]);
      m.add(G.hemi(24, 6), T.grass, SLOT.LEAF, [0, 0.02, 0], null, [2.1, 0.42, 1.5]);
      for (let i = 0; i < 9; i++) {
        const a = R() * TAU, d = Math.sqrt(R()) * 1.4, x = Math.cos(a) * d * 1.2, z = Math.sin(a) * d * 0.85;
        const y = 0.38 * Math.sqrt(Math.max(0, 1 - (x / 2.1) ** 2 - (z / 1.5) ** 2));
        const h = 0.35 + R() * 0.25, col = T.flowers[i % T.flowers.length];
        m.add(G.cyl(1, 1, 5), 0x2e8a2a, SLOT.LEAF, [x, y + h / 2, z], null, [0.03, h, 0.03]);
        m.add(G.sphere(5, 3), 0x3fae2c, SLOT.LEAF, [x + 0.08, y + h * 0.4, z], [0, 0, -0.6], [0.1, 0.03, 0.05]);
        for (let p = 0; p < 5; p++) { const pa = p / 5 * TAU; m.add(G.sphere(6, 3), col, SLOT.SATIN, [x + Math.cos(pa) * 0.1, y + h, z + Math.sin(pa) * 0.1 + 0.02], [0.4, 0, 0], [0.08, 0.035, 0.08]); }
        m.add(G.sphere(6, 4), 0xffe14a, SLOT.SATIN, [x, y + h + 0.02, z + 0.03], null, 0.05);
      }
      break;
    }
    case 'fence': {
      const wood = theme === 'castle' ? 0x2a2a30 : theme === 'underground' ? 0x6a5a7a : T.wood;
      const slot = theme === 'castle' ? SLOT.METAL : SLOT.WOOD;
      for (let i = 0; i < 5; i++) {
        const x = -2 + i;
        if (theme === 'castle') { m.add(G.cyl(1, 1, 8), wood, slot, [x, 0.75, 0], null, [0.06, 1.5, 0.06]); m.add(G.cone(8), wood, slot, [x, 1.6, 0], null, [0.09, 0.25, 0.09]); }
        else { m.add(G.rbox(0.2, 1.3, 0.2, 1, 0.05), wood, slot, [x, 0.65, 0]); m.add(G.cone(4), wood, slot, [x, 1.38, 0], [0, PI / 4, 0], [0.15, 0.18, 0.15]); }
      }
      for (const y of [0.45, 1.0]) m.add(G.rbox(4.3, 0.14, 0.08, 1, 0.03), wood, slot, [0, y, 0.12]);
      if (theme === 'overworld') m.add(G.hemi(16, 4), T.grass2, SLOT.LEAF, [0, 0, 0], null, [2.3, 0.2, 0.4]);
      break;
    }
    case 'bridge': {
      // paso elevado decorativo que cruza sobre la pista: vano a lo largo de X (22 m), libre 7 m
      const st = theme === 'forest' ? T.wood : T.stone, st2 = theme === 'forest' ? 0x5a3418 : T.stone2;
      const geo = cached('bridgeArch', () => {
        const s = new THREE.Shape(); s.moveTo(-13, 0); s.lineTo(13, 0); s.lineTo(13, 9); s.lineTo(-13, 9); s.closePath();
        const h = new THREE.Path(); h.moveTo(-10.5, 0); h.lineTo(10.5, 0); h.lineTo(10.5, 3); h.absellipse(0, 3, 10.5, 4.5, 0, PI, false); h.lineTo(-10.5, 0); s.holes.push(h);
        const g = new THREE.ExtrudeGeometry(s, { depth: 4.4, bevelEnabled: true, bevelThickness: 0.2, bevelSize: 0.2, bevelSegments: 2, curveSegments: 20 }); g.translate(0, 0, -2.2); return g;
      });
      m.add(geo, st, theme === 'forest' ? SLOT.WOOD : SLOT.STONE);
      m.add(G.rbox(27, 0.5, 5.2, 1, 0.15), st2, SLOT.STONE, [0, 9.2, 0]);
      for (const z of [-2.4, 2.4]) { m.add(G.rbox(26.5, 0.25, 0.3, 1, 0.08), st2, SLOT.STONE, [0, 10.5, z]); for (let i = 0; i < 14; i++) m.add(G.cyl(1, 1, 8), st, SLOT.STONE, [-12.4 + i * 1.9, 9.95, z], null, [0.14, 1.0, 0.14]); }
      for (let i = 0; i < 9; i++) { const a = PI * (0.08 + i * 0.105); m.add(G.rbox(0.9, 0.6, 4.7, 1, 0.1), st2, SLOT.STONE, [Math.cos(a) * 10.7, 3 + Math.sin(a) * 4.7, 0], [0, 0, a - PI / 2]); }
      break;
    }
    case 'tunnel': {
      // portal de túnel: la pista pasa por el eje Z; vano 20 m, alto 8.5 m, 10 m de profundidad
      const ug = theme === 'underground', cas = theme === 'castle';
      const st = ug ? 0x2a2050 : cas ? BRICK.castle : theme === 'overworld' ? T.rock : T.stone, st2 = ug ? 0x3a2c6a : T.stone2;
      const geo = cached('tunnelFace', () => {
        const s = new THREE.Shape(); s.moveTo(-14, 0); s.lineTo(14, 0); s.lineTo(14, 12); s.lineTo(-14, 12); s.closePath();
        const h = new THREE.Path(); h.moveTo(-10, 0); h.lineTo(10, 0); h.lineTo(10, 3.5); h.absellipse(0, 3.5, 10, 5, 0, PI, false); h.lineTo(-10, 0); s.holes.push(h);
        const g = new THREE.ExtrudeGeometry(s, { depth: 1.6, bevelEnabled: true, bevelThickness: 0.3, bevelSize: 0.3, bevelSegments: 2, curveSegments: 20 }); return g;
      });
      const inner = ug ? 0x241a44 : 0x2a2630;
      m.add(geo, st, SLOT.STONE, [0, 0, 0]);
      const tube = cached('tunnelTube', () => { const g = new THREE.CylinderGeometry(1, 1, 1, 28, 1, true, -PI / 2, PI); g.rotateX(-PI / 2); return g; });
      m.add(tube, inner, SLOT.STONE, [0, 3.5, -5], null, [10, 5, 10], false, { invert: true });
      for (const sx of [-1, 1]) m.add(G.rbox(0.4, 3.5, 10, 1, 0.1), inner, SLOT.STONE, [sx * 10.1, 1.75, -5]);
      for (let i = 0; i < 9; i++) { const a = PI * (0.06 + i * 0.11); m.add(G.rbox(1.6, 1.0, 2.0, 1, 0.12), ug ? (i % 2 ? 0x4a3a8a : 0x3a2c6a) : st2, SLOT.STONE, [Math.cos(a) * 10.6, 3.5 + Math.sin(a) * 5.5, 0.9], [0, 0, a - PI / 2]); }
      for (let i = 0; i < 4; i++) m.add(lumpyRock(40 + i, 1), ug ? 0x30245a : T.rock2, SLOT.STONE, [-12 + i * 8, 12, -1], null, [4, 2.2, 3]);
      if (cas) brick = 2.4;
      if (ug) {
        // túnel de cristal: vetas emisivas + racimos de octaedros cian/violeta en la boca y por dentro
        const veins = [];
        const R = rng(31);
        for (let i = 0; i < 6; i++) { const sx = i % 2 ? -1 : 1, bx = sx * (11.2 + R() * 1.8), by = 2 + R() * 7; let px = bx, py = by; for (let k = 0; k < 3; k++) { const len = 0.6 + R() * 0.7, a = (R() - 0.5) * 1.4; const b = new THREE.BoxGeometry(0.1, len, 0.06); b.rotateZ(a); b.translate(px, py + len / 2, 1.93); veins.push(b); px += -Math.sin(a) * len; py += Math.cos(a) * len; } }
        for (let i = 0; i < 10; i++) { const b = new THREE.BoxGeometry(0.14, 0.14, 2.5 + R() * 2); const a = PI * (0.1 + R() * 0.8); b.translate(Math.cos(a) * 9.7, 3.5 + Math.sin(a) * 4.85, -1.5 - R() * 7); veins.push(b); }
        extra.push([cached('tunVeins', () => mergePlain(veins)), scMat('glow' + 0x5a3ab0), 'veins']);
        const cy = [], vi = [];
        const ring = [[-10.6, 0.2, 1.4, 2.2, 1], [10.6, 0.2, 1.4, 2.0, 1], [-9.2, 6.4, 1.6, 1.2, -1], [9.0, 6.6, 1.6, 1.3, -1], [-4.5, 8.3, 1.6, 1.1, -1], [4.8, 8.4, 1.6, 1.0, -1], [0.3, 8.7, 1.7, 1.2, -1], [-12.5, 9.5, 1.8, 1.6, 1], [12.2, 10.0, 1.8, 1.5, 1]];
        ring.forEach(([x, y, z, s, d], i) => crystalCluster(i % 2 ? vi : cy, x, y, z, s, d, 100 + i));
        for (let i = 0; i < 4; i++) for (const sx of [-1, 1]) crystalCluster((i + (sx > 0 ? 1 : 0)) % 2 ? vi : cy, sx * 9.6, 0.1, -1.5 - i * 2.6, 1.1, 1, 200 + i * 2 + (sx > 0 ? 1 : 0));
        extra.push([cached('tunCy', () => mergePlain(cy)), hotCrystalMat(0x6fe6ff), 'crystalsCyan']);
        extra.push([cached('tunVi', () => mergePlain(vi)), hotCrystalMat(0xc070ff), 'crystalsViolet']);
        lightSpots = [[-8.5, 3, -1.5, 0x6fe6ff], [8.5, 3, -6.5, 0xc070ff], [0, 7.5, 1.5, 0x9a8aff]];
      } else if (cas) {
        const t = new Mesher();
        for (const sx of [-1, 1]) { t.add(G.cyl(0.6, 1, 8), 0x2a2a30, SLOT.METAL, [sx * 11.8, 4.2, 2.1], null, [0.25, 1.4, 0.25]); t.add(cached('torchBowl2', () => new THREE.LatheGeometry([[0, 0], [0.3, 0.02], [0.55, 0.22], [0.62, 0.42], [0.55, 0.44], [0.45, 0.3], [0, 0.25]].map(([a, b]) => new THREE.Vector2(a, b)), 12)), 0x3a3a44, SLOT.METAL, [sx * 11.8, 4.9, 2.1]); }
        t.add(G.box(), 0xb01a26, SLOT.CLOTH, [0, 10.3, 2.0], null, [2.2, 3.2, 0.08]);
        t.add(GLYPH.dollarLo(), C.gold, SLOT.GOLD, [0, 10.5, 2.06], null, [1.2, 1.2, 0.4]);
        extra.push([t.build(), MAT.std, 'trim']);
        const fl = cached('flameGeo', () => new THREE.LatheGeometry([[0, 0], [0.38, 0.15], [0.42, 0.45], [0.28, 0.9], [0.1, 1.3], [0, 1.45]].map(([a, b]) => new THREE.Vector2(a, b)), 12));
        for (const sx of [-1, 1]) extra.push([fl, scMat('flame'), 'flame', [sx * 11.8, 5.15, 2.1], 0.9]);
      } else {
        extra.push([cached('tunnelLamps', () => { const a = []; for (let i = 0; i < 4; i++) for (const sx of [-1, 1]) { const s = new THREE.SphereGeometry(0.22, 10, 8); s.translate(sx * 9.4, 4.2, -1.5 - i * 2.4); a.push(s); } return mergePlain(a); }), MAT.glowWarm, 'lamps']);
      }
      break;
    }
    case 'castleWall': {
      // tramo de muralla: 12 m en X, 11 m de alto, 2.4 m de grueso. Repetible cada 12 m.
      const st = BRICK[theme] || BRICK.castle, st2 = new THREE.Color(st).multiplyScalar(0.72).getHex();
      m.add(G.box(), st2, SLOT.STONE, [0, 0.6, 0], null, [12.2, 1.2, 2.9]);
      m.add(G.box(), st, SLOT.STONE, [0, 5.0, 0], null, [12, 8.8, 2.4]);
      m.add(G.box(), st2, SLOT.STONE, [0, 9.55, 0], null, [12.3, 0.5, 3.0]);
      for (const z of [1.15, -1.15]) merlonsRow(m, st, -5, 5, 9.8, z);
      for (const x of [-6, 6]) m.add(G.box(), st2, SLOT.STONE, [x, 5.2, 0], null, [0.8, 9.4, 2.7]); // pilastras
      brick = 2.2;
      const glow = []; for (const x of [-3, 3]) { luzVentana(glow, x, 6.2, 1.235); luzVentana(glow, -x, 6.2, 1.235, 1, PI); }
      extra.push([cached('cwGlow', () => mergePlain(glow)), scMat('glow' + 0xffa030), 'windows']);
      const t = new Mesher();
      if (BLENDER && BLENDER.ventana) for (const x of [-3, 3]) for (const a of [0, PI]) relieve(t, 'ventana', x, 6.2, 1.2, 1, a);
      else for (const x of [-3, 3]) for (const z of [1.205, -1.205]) t.add(G.box(), 0x1a1418, SLOT.MATTE, [x, 6.4, z], null, [0.95, 2.0, 0.04]);
      extra.push([t.build(), MAT.std, 'frames']);
      break;
    }
    case 'battlement': {
      const st = BRICK[theme] || BRICK.castle, st2 = new THREE.Color(st).multiplyScalar(0.72).getHex();
      m.add(G.box(), st2, SLOT.STONE, [0, 0.25, 0], null, [6.2, 0.5, 1.3]);
      merlonsRow(m, st, -2, 2, 0.5, 0, 1.15, 1.1, 1.2);
      brick = 1.6;
      break;
    }
    case 'castleTower': {
      const st = BRICK[theme] || BRICK.castle, st2 = new THREE.Color(st).multiplyScalar(0.72).getHex();
      m.add(G.cyl(1, 1, 20), st2, SLOT.STONE, [0, 0.6, 0], null, [3.4, 1.2, 3.4]);
      m.add(G.cyl(1, 1, 20), st, SLOT.STONE, [0, 7.6, 0], null, [3, 13.6, 3]);
      m.add(G.cyl(1, 0.86, 20), st2, SLOT.STONE, [0, 14.6, 0], null, [3.55, 0.9, 3.55]);
      for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; m.add(G.box(), st, SLOT.STONE, [Math.sin(a) * 3.2, 15.75, Math.cos(a) * 3.2], [0, a, 0], [1.1, 1.4, 0.6]); }
      brick = 2.4;
      const t = new Mesher();
      t.add(G.cone(18), T.roof, SLOT.SHELL, [0, 18.2, 0], null, [3.3, 5.6, 3.3]);
      t.add(G.cyl(1, 1, 6), 0x555555, SLOT.METAL, [0, 21.6, 0], null, [0.06, 1.6, 0.06]);
      t.add(G.box(), theme === 'castle' ? 0xd9262e : T.accent, SLOT.CLOTH, [0.55, 22.0, 0], null, [1.1, 0.6, 0.05]);
      t.add(G.sphere(8, 6), C.gold, SLOT.GOLD, [0, 22.45, 0], null, 0.14);
      // estandarte colgante con $
      const tela = relieve(t, 'estandarte', 0, 13.3, 2.98, 0.8);
      if (!tela) t.add(G.box(), 0xb01a26, SLOT.CLOTH, [0, 11.2, 3.05], null, [1.4, 3.6, 0.06]);
      t.add(GLYPH.dollarLo(), C.gold, SLOT.GOLD, [0, 11.6, tela ? 3.24 : 3.1], null, [0.9, 0.9, 0.3]);
      const VT = [[0.75, 6], [2.4, 9.5], [4.2, 6.5], [5.4, 12]];
      for (const [a, y] of VT) relieve(t, 'ventana', 0, y, 2.93, 0.87, a);
      extra.push([t.build(), MAT.std, 'roof']);
      const glow = []; for (const [a, y] of VT) luzVentana(glow, 0, y, 3.0, 0.87, a);
      extra.push([cached('ctGlow', () => mergePlain(glow)), scMat('glow' + 0xffa030), 'windows']);
      break;
    }
    case 'keep': {
      // Torreón del Rey Inflación (~22 m de ancho × 34 m de alto). Frente = +Z.
      const st = BRICK[theme] || BRICK.castle, st2 = new THREE.Color(st).multiplyScalar(0.7).getHex();
      m.add(G.box(), st2, SLOT.STONE, [0, 1, 0], null, [15, 2, 15]);
      m.add(G.box(), st, SLOT.STONE, [0, 12, 0], null, [12, 20, 12]);
      m.add(G.box(), st2, SLOT.STONE, [0, 22.3, 0], null, [13, 0.8, 13]);
      for (const z of [6.1, -6.1]) merlonsRow(m, st, -5.5, 5.5, 22.7, z, 1.2, 1.6, 0.8, 2.2);
      for (const x of [6.1, -6.1]) for (let zz = -5.5; zz <= 5.5; zz += 2.2) m.add(G.box(), st, SLOT.STONE, [x, 23.5, zz], null, [0.8, 1.6, 1.2]);
      for (const [x, z] of [[-6.5, 6.5], [6.5, 6.5], [-6.5, -6.5], [6.5, -6.5]]) {
        m.add(G.cyl(1, 1, 16), st, SLOT.STONE, [x, 13, z], null, [2.4, 26, 2.4]);
        m.add(G.cyl(1, 0.85, 16), st2, SLOT.STONE, [x, 26.4, z], null, [2.8, 0.8, 2.8]);
      }
      brick = 2.6;
      const t = new Mesher();
      for (const [x, z] of [[-6.5, 6.5], [6.5, 6.5], [-6.5, -6.5], [6.5, -6.5]]) { t.add(G.cone(16), T.roof, SLOT.SHELL, [x, 29.6, z], null, [2.9, 5.6, 2.9]); t.add(G.sphere(8, 6), C.gold, SLOT.GOLD, [x, 32.6, z], null, 0.3); }
      // corona dorada gigante
      t.add(G.cyl(1, 0.92, 24, true), C.gold, SLOT.GOLD, [0, 24.6, 0], null, [5.2, 3.0, 5.2]);
      t.add(G.torus(0.06, 6, 28), 0xffe14a, SLOT.GOLD, [0, 23.2, 0], [PI / 2, 0, 0], 5.2);
      for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; t.add(G.cone(8), C.gold, SLOT.GOLD, [Math.sin(a) * 4.9, 27.6, Math.cos(a) * 4.9], null, [0.75, 3.2, 0.75]); t.add(G.sphere(8, 6), i % 2 ? 0xe8101e : 0x22b8ff, SLOT.GLOSS, [Math.sin(a) * 5.25, 24.6, Math.cos(a) * 5.25], null, 0.5); }
      // puerta con rastrillo: con relieve, contrafuertes y escalones si está el modelo de Blender
      const conRelieve = relieve(t, 'portada', 0, 2, 6.0, 0.95);
      if (conRelieve) relieve(t, 'escalones', 0, 0, 7.45);
      else {
        t.add(G.box(), 0x140e10, SLOT.MATTE, [0, 3.0, 6.03], null, [4.2, 4.2, 0.1]);
        t.add(G.cyl(1, 1, 16, false), 0x140e10, SLOT.MATTE, [0, 5.1, 6.03], [PI / 2, 0, 0], [2.1, 0.1, 2.1]);
        for (let i = -2; i <= 2; i++) t.add(G.box(), 0x3a3a44, SLOT.METAL, [i * 0.8, 3.6, 6.1], null, [0.14, 5.2, 0.14]);
        for (let j = 0; j < 4; j++) t.add(G.box(), 0x3a3a44, SLOT.METAL, [0, 1.6 + j * 1.3, 6.12], null, [4.0, 0.14, 0.14]);
      }
      // estandartes rojos con $ y emblema (entre las torres, a la vista)
      if (conRelieve) for (const x of [-2.95, 2.95]) { relieve(t, 'estandarte', x, 15.3, 6.0); t.add(GLYPH.dollarLo(), C.gold, SLOT.GOLD, [x, 12.6, 6.34], null, [1.25, 1.25, 0.4]); }
      else for (const x of [-4.2, 4.2]) { t.add(G.box(), 0xb01a26, SLOT.CLOTH, [x, 13, 6.08], null, [2.0, 7.5, 0.08]); t.add(GLYPH.dollarLo(), C.gold, SLOT.GOLD, [x, 14, 6.16], null, [1.3, 1.3, 0.4]); t.add(G.cone(3), 0xb01a26, SLOT.CLOTH, [x, 8.9, 6.08], [PI, PI / 6, 0], [1.15, 0.9, 0.08]); }
      const yM = conRelieve ? 11.2 : 9.3, rM = conRelieve ? 1.45 : 1.6;
      t.add(G.cyl(1, 1, 24), C.gold, SLOT.GOLD, [0, yM, 6.1], [PI / 2, 0, 0], [rM, 0.2, rM]);
      t.add(GLYPH.dollarLo(), 0xb06a00, SLOT.GOLD, [0, yM, 6.25], null, [rM, rM, 0.5]);
      if (conRelieve) { for (const sx of [-1, 1]) relieve(t, 'ojo', sx * 2.3, 17.6, 6.0, 0.88, 0, sx * 0.32); for (const x of [-6.5, 6.5]) for (const y of [10, 17]) relieve(t, 'ventana', x, y, 8.83); }
      extra.push([t.build(), MAT.std, 'trim']);
      // ojos-ventana furiosos + ventanas de torretas
      const glow = [];
      for (const sx of [-1, 1]) { const k = conRelieve ? 0.88 : 1, b = new THREE.BoxGeometry(2.4 * k, 1.1 * k, 0.1); b.rotateZ(sx * 0.32); b.translate(sx * (conRelieve ? 2.3 : 2.5), conRelieve ? 17.6 : 16.5, 6.05); glow.push(b); }
      for (const x of [-6.5, 6.5]) for (const y of [10, 17]) luzVentana(glow, x, y, 8.92);
      extra.push([cached('keepGlow', () => mergePlain(glow)), scMat('glow' + 0xffa030), 'windows']);
      break;
    }
    case 'steam': {
      extra.push([steamGeo(9, 2.2, 2.2, 4.5, 0.8, 11), steamMat(), 'steam']);
      m.add(G.sphere(6, 4), T.rock2, SLOT.STONE, [0, -0.2, 0], null, [0.6, 0.25, 0.6]);
      break;
    }
    default:
      m.add(lumpyRock(9, 1), T.rock, SLOT.STONE, [0, 0.6, 0]);
  }
  let geo = m.build(type === 'tree' || type === 'hill' || type === 'crowd' || brick ? null : [0, 1.2, 0.7]);
  if (brick) { projUV(geo, brick); mat = brickMat(); }
  return { geo, mat, extra, lightSpots };
}
const SCACHE = new Map();
// opts: { variant?: 'pine'|'oak'|'birch'|'round' } (árboles). Tipos 'pine'|'oak'|'birch' = 'tree' con esa variante.
export function buildScenery(type, theme = 'overworld', opts = {}) {
  if (!THEMES[theme]) theme = 'overworld';
  let variant = (opts && opts.variant) || null;
  if (type === 'pine' || type === 'oak' || type === 'birch') { variant = type; type = 'tree'; }
  if (type === 'crowdB') { type = 'crowd'; variant = 'B'; }   // segunda grada, con la gente en otro orden
  if (type === 'tree' && !variant && TREE_CYCLE[theme]) { const c = TREE_CYCLE[theme]; treeCounter[theme] = (treeCounter[theme] || 0) + 1; variant = c[treeCounter[theme] % c.length]; }
  if (type === 'letrero') variant = String(letreroCounter++ % LETREROS.length);
  let key = type + '|' + theme + (variant ? '|' + variant : '');
  if (type === 'banner') key += '|' + (bannerCounter % BANNER_TEXTS.length);
  let P = SCACHE.get(key);
  if (!P) { P = sceneryParts(type, theme, variant); SCACHE.set(key, P); } else if (type === 'banner') bannerCounter++;
  const g = new THREE.Group(); g.name = 'scenery_' + type;
  const main = mk(P.geo, P.mat, type); g.add(main);
  for (const [geo, mat, name, pos, sc] of P.extra) {
    const e = mk(geo, mat, name, !(mat.transparent || mat.blending === THREE.AdditiveBlending));
    if (pos) e.position.set(...pos); if (sc) e.scale.setScalar(sc);
    g.add(e);
  }
  g.userData = { type, theme, variant, lightSpots: P.lightSpots || null };
  if (type === 'qblock') { g.userData.update = (t) => { main.position.y = Math.sin(t * 2 + g.id) * 0.12; }; ANIMATED.add(g); }
  return g;
}

// ---------------------------------------------------------------------------
//  Actualización global (opcional, 1 vez por frame)
// ---------------------------------------------------------------------------
const ANIMATED = new Set();
export function updateModels(t) {
  U_TIME.value = t;
  const lava = GCACHE.get('tex_lava'); if (lava) lava.offset.y = -t * 0.35;
  for (const o of ANIMATED) {
    if (!o.parent) { continue; }
    if (o.userData.update) o.userData.update(t);
  }
}
// Libera del registro de animación objetos retirados de la escena (opcional)
export function forgetModel(o) { ANIMATED.delete(o); }
export function triangleCount(obj) {
  let n = 0; obj.traverse((o) => { if (o.isMesh && o.visible) { const g = o.geometry; n += (g.index ? g.index.count : g.attributes.position.count) / 3; } }); return Math.round(n);
}
export function drawCallCount(obj) { let n = 0; obj.traverse((o) => { if (o.isMesh && o.visible) n += Array.isArray(o.material) ? Math.max(1, o.geometry.groups.length) : 1; }); return n; }

// ---------------------------------------------------------------------------
//  Karts y pilotos de Blender: se cargan una vez, antes del primer buildKart
//  (espera de nivel superior: quien importa este módulo recibe los modelos listos).
//  Piezas «nodo__RANURA__rol__n»; colores RGBA de Blender → RGB; ranura → uv del atlas.
//  Si el archivo falla o tarda más de 8 s, queda todo en código; si llega tarde, sirve para la próxima carrera.
// ---------------------------------------------------------------------------
export const BLENDER_URL = new URL('./modelos/karts.glb', import.meta.url).href;
const SOLO_CODIGO = typeof location !== 'undefined' && /[?&]codigo(=|&|$)/.test(location.search);
function leerBlender(gltf) {
  const B = {};
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const [nodo, ranura, rol] = o.name.split('__');
    const src = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
    const n = src.attributes.position.count, c = src.attributes.color;
    const col = new Float32Array(n * 3), uv = new Float32Array(n * 2), u = ((SLOT[ranura] ?? SLOT.PAINT) + 0.5) / ATLAS_W;
    for (let i = 0; i < n; i++) {
      col[i * 3] = c ? c.getX(i) : 1; col[i * 3 + 1] = c ? c.getY(i) : 1; col[i * 3 + 2] = c ? c.getZ(i) : 1;
      uv[i * 2] = u; uv[i * 2 + 1] = 0.5;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(src.attributes.position.array), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from(src.attributes.normal.array), 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    (B[nodo] ||= []).push({ geo: g, rol: rol || 'fijo' });
  });
  return B;
}
export const blenderListo = (SOLO_CODIGO || typeof document === 'undefined') ? Promise.resolve(false) : new Promise((res) => {
  const t = setTimeout(() => res(false), 8000);
  new GLTFLoader().load(BLENDER_URL, (gltf) => {
    try { BLENDER = leerBlender(gltf); KCACHE.clear(); } catch (e) { console.warn('[kart] modelos de Blender ilegibles; quedan los de código', e); BLENDER = null; }
    clearTimeout(t); res(!!BLENDER);
  }, undefined, (e) => { console.warn('[kart] modelos de Blender no cargaron; quedan los de código', e); clearTimeout(t); res(false); });
});
export const usaBlender = () => !!BLENDER;
await blenderListo;
