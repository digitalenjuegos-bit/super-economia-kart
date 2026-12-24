/* Construcción de la pista desde TRACKS[i]: spline Catmull-Rom centrípeta cerrada → TrackData muestreada (1 m),
 * calzada con UVs a lo largo, bordillos, líneas blancas, arcenes, taludes, muros/vallas instanciados con patrocinadores,
 * peralte, línea de meta con pórtico y semáforo, placas turbo y suelo/lava. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { TrackData, pwLinear, CURB_W, CURB_H, SHOULDER_W } from './trackdata.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler();

export const THEME_LOOK = {
  overworld: { wall: 'tires', wallA: 0xe8322a, wallB: 0xf4f4f4, off: 'grass', ground: 0x5cae3a },
  forest: { wall: 'wood', wallA: 0x8a5a2b, wallB: 0x6e4420, off: 'dirt', ground: 0x4c7a2a },
  underground: { wall: 'crystal', wallA: 0x5a4aa8, wallB: 0x3b8fd8, off: 'rock', ground: 0x2a2440 },
  port: { wall: 'barrera', wallA: 0xf2b81e, wallB: 0x26303c, off: 'sand', ground: 0x9aa0a4 },
  city: { wall: 'barrera', wallA: 0x5a6484, wallB: 0x454e6c, off: 'rock', ground: 0x2c3046 },
  sea: { wall: 'barrera', wallA: 0xff7d62, wallB: 0xfff1dc, off: 'sand', ground: 0xcdbf94 },
  castle: { wall: 'stone', wallA: 0x6d6a78, wallB: 0x58556a, off: 'lava', ground: 0x2a1a1a },
};

/** Construye TrackData + mallas. */
export function buildTrackData(def, theme) {
  const look = THEME_LOOK[theme] || THEME_LOOK.overworld;
  const offType = def.offroad || look.off;
  const pts = def.points.map((p) => new THREE.Vector3(p[0], p[1] || 0, p[2]));
  const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
  const len = curve.getLength();
  const N = Math.max(200, Math.round(len / 1.0));
  const sp = curve.getSpacedPoints(N);
  const T = new TrackData(N, len / N);
  for (let i = 0; i < N; i++) { T.px[i] = sp[i].x; T.py[i] = sp[i].y; T.pz[i] = sp[i].z; }
  T.finalize();
  const W0 = def.width || 16;
  const bankKeys = (def.banking || []).map((b) => ({ t: b.t, v: b.deg }));
  const widthKeys = (def.widthVar || []).map((w) => ({ t: w.t, v: w.width }));
  const gates = (def.questionGates || []).map((g) => g.t);
  const lavaWorld = offType === 'lava';
  // tramos elevados (puente sobre otra parte de la pista): núcleo + rampa suave de 24 muestras
  const core = new Uint8Array(N);
  if (!lavaWorld) {
    for (let i = 0; i < N; i += 3) for (let j = 0; j < N; j += 3) {
      if (Math.abs(i - j) < 80 || Math.abs(i - j) > N - 80) continue;
      if (T.py[i] - T.py[j] > 3.5 && (T.px[i] - T.px[j]) ** 2 + (T.pz[i] - T.pz[j]) ** 2 < 70 * 70) { for (let k = -45; k <= 45; k++) core[T.wrap(i + k)] = 1; break; }
    }
    const RAMP = 24;
    for (let i = 0; i < N; i++) {
      if (core[i]) { T.over[i] = 1; continue; }
      let best = 0;
      for (let k = 1; k <= RAMP; k++) if (core[T.wrap(i + k)] || core[T.wrap(i - k)]) { best = 1 - k / (RAMP + 1); break; }
      T.over[i] = best * best * (3 - 2 * best);
    }
  }
  for (let i = 0; i < N; i++) {
    const t = i / N;
    T.hw[i] = pwLinear(widthKeys, t, W0) / 2;
    // peralte: deg > 0 = curva a la izquierda → el lado derecho (exterior) sube
    T.bk[i] = Math.tan(THREE.MathUtils.degToRad(pwLinear(bankKeys, t, 0)));
    // sobre el puente el tablero es estrecho: arcén de 0,9 m y barandilla
    let wall = T.hw[i] + CURB_W + SHOULDER_W + (0.9 - SHOULDER_W) * T.over[i], fall = Infinity;
    if (lavaWorld) {
      const seg = Math.floor((i * T.step) / 140) % 3;
      if (seg === 1) { wall = Infinity; fall = T.hw[i] + CURB_W + 2.2; }
      else wall = T.hw[i] + CURB_W + 2.0;
    }
    // zonas de portal y de salida: siempre con muros (embudo)
    const nearGate = gates.some((gt) => { let d = (t - gt) * T.length; d = ((d % T.length) + T.length * 1.5) % T.length - T.length / 2; return d > -170 && d < 25; });
    let ds = t * T.length - (def.startT || 0) * T.length; ds = ((ds % T.length) + T.length * 1.5) % T.length - T.length / 2;
    if (nearGate || (ds > -60 && ds < 40)) { if (!isFinite(wall)) wall = T.hw[i] + CURB_W + 2.0; fall = Infinity; }
    T.wallL[i] = wall; T.wallR[i] = wall; T.fall[i] = fall;
  }
  T.startIndex = Math.round(((def.startT || 0) % 1) * N) % N;
  return { T, curve, N, W0, lavaWorld, look, offType };
}

export function buildTrack(def, tex, theme, opts = {}) {
  const { T, curve, N, W0, lavaWorld, look, offType } = buildTrackData(def, theme);
  const group = new THREE.Group();
  const disposables = [];
  const res = { data: T, group, curve, disposables, look, offType, boostPads: [], startLights: null, animated: [] };

  // ------------------------------------------------------------------ helpers de cinta
  function ribbon(latA, latB, mat, o = {}) {
    const cols = o.cols || 2, n = o.range ? o.range[1] : N, i0 = o.range ? o.range[0] : 0, step = o.step || 1;
    const rows = Math.ceil(n / step) + 1;
    const pos = new Float32Array(rows * cols * 3), uv = new Float32Array(rows * cols * 2);
    const col = o.alphaFn ? new Float32Array(rows * cols * 4).fill(1) : null;
    const idx = [];
    let r = 0;
    for (let q = 0; q <= n; q += step) {
      const ii = i0 + q, i = ii % N;
      const a = typeof latA === 'function' ? latA(i) : latA, b = typeof latB === 'function' ? latB(i) : latB;
      for (let c = 0; c < cols; c++) {
        const lat = a + (b - a) * (c / (cols - 1));
        const k = (r * cols + c);
        const x = T.px[i] + T.rx[i] * lat, z = T.pz[i] + T.rz[i] * lat;
        let y = o.yFn ? o.yFn(i, lat, c) : T.surfaceY(i, 0, lat);
        if (col) col[k * 4 + 3] = o.alphaFn(i, c);
        y += o.dy || 0;
        pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
        uv[k * 2] = o.uWorld ? lat / o.uWorld : c / (cols - 1) * (o.uRep || 1);
        uv[k * 2 + 1] = (ii * T.step) / (o.vLen || 8);
      }
      if (r > 0) for (let c = 0; c < cols - 1; c++) {
        const a0 = (r - 1) * cols + c, a1 = a0 + 1, b0 = r * cols + c, b1 = b0 + 1;
        idx.push(a0, a1, b0, a1, b1, b0);
      }
      r++;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 4));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true; m.castShadow = !!o.cast;
    if (o.renderOrder) m.renderOrder = o.renderOrder;
    group.add(m); disposables.push(g);
    return m;
  }
  const rep = (t, rx = 1, ry = 1) => { if (!t) return null; const c = t.clone(); c.wrapS = c.wrapT = THREE.RepeatWrapping; c.repeat.set(rx, ry); c.needsUpdate = true; disposables.push(c); return c; };
  const mat = (o) => { const m = new THREE.MeshStandardMaterial(o); disposables.push(m); return m; };

  // ------------------------------------------------------------------ calzada
  const asphalt = mat({ map: tex.asphalt || null, normalMap: tex.asphaltNormal || null, color: tex.asphalt ? 0xffffff : 0x55565e, roughness: 0.82, metalness: 0.0 });
  if (theme === 'castle' && tex.asphalt) asphalt.color.setRGB(1.12, 1.1, 1.22);   /* de noche el camino se confundía con el fondo */
  if (asphalt.normalMap) asphalt.normalScale.set(0.6, 0.6);
  const hw = (i) => T.hw[i];
  res.road = ribbon((i) => -hw(i), hw, asphalt, { cols: 5, vLen: W0 / 2.5, uRep: 2.5 });
  // líneas de borde (0,4 m) y línea central discontinua (3 m de raya cada 6 m)
  const LC = { overworld: [0xf4f4ee, 0], forest: [0xf6ead0, 0], underground: [0xbfeeff, 0.22], castle: [0xffd8a8, 0.34], port: [0xfff6dc, 0], city: [0xd8f4ff, 0.42], sea: [0xeafffb, 0.3] }[theme] || [0xf2f2ea, 0];
  const lineM = mat({ color: LC[0], emissive: LC[0], emissiveIntensity: LC[1], roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  ribbon((i) => -hw(i) + 0.25, (i) => -hw(i) + 0.65, lineM, { dy: 0.012 });
  ribbon((i) => hw(i) - 0.65, (i) => hw(i) - 0.25, lineM, { dy: 0.012 });
  const dashT = canvasTex(8, 64, (x) => { x.clearRect(0, 0, 8, 64); x.fillStyle = '#fff'; x.fillRect(0, 2, 8, 30); });
  disposables.push(dashT);
  const dashM = mat({ color: LC[0], emissive: LC[0], emissiveIntensity: LC[1], map: dashT, alphaTest: 0.5, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  ribbon(-0.16, 0.16, dashM, { dy: 0.012, vLen: 6 });
  // marcas de neumático en el exterior de las curvas cerradas y frenada antes de ellas
  const skidT = canvasTex(128, 256, (x) => {
    x.clearRect(0, 0, 128, 256);
    const R = mulberry(5);
    for (let k = 0; k < 9; k++) {
      const cx = 8 + R() * 112, w = 3 + R() * 5, a = 0.25 + R() * 0.35;
      x.strokeStyle = `rgba(0,0,0,${a})`; x.lineWidth = w; x.beginPath(); x.moveTo(cx, 0);
      for (let y = 0; y <= 256; y += 16) x.lineTo(cx + Math.sin(y * 0.02 + k) * 6, y);
      x.stroke();
    }
  });
  disposables.push(skidT);
  const skidM = new THREE.MeshBasicMaterial({ color: 0x000000, map: skidT, transparent: true, opacity: theme === 'underground' || theme === 'castle' ? 0.35 : 0.5, depthWrite: false, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, fog: true });
  disposables.push(skidM);
  {
    const sm = new Float32Array(N);
    for (let i = 0; i < N; i++) { let a = 0; for (let k = -10; k <= 10; k++) a += T.curv[T.wrap(i + k)]; sm[i] = a / 21; }
    const runs = [];
    let st = -1;
    for (let i = 0; i < N; i++) {
      const on = Math.abs(sm[i]) > 0.011;
      if (on && st < 0) st = i;
      if ((!on || i === N - 1) && st >= 0) { if (i - st > 12) runs.push([st, i]); st = -1; }
    }
    for (const [a0, a1] of runs) {
      const pre = 26, i0 = a0 - pre, n = a1 - a0 + pre + 10, sgn = sm[T.wrap((a0 + a1) >> 1)] > 0 ? -1 : 1; // curva a la derecha → exterior a la izquierda
      const fade = (i) => { let q = i - i0; q = ((q % N) + N) % N; return Math.min(1, q / 14, (n - q) / 14); };
      ribbon((i) => sgn * (T.hw[i] - 4.2), (i) => sgn * (T.hw[i] - 0.9), skidM, { range: [T.wrap(i0), n], dy: 0.008, cols: 2, vLen: 9, alphaFn: fade });
      // frenada (dos trazas) en la trazada interior antes de la curva
      ribbon((i) => -sgn * 1.5, (i) => -sgn * 3.6, skidM, { range: [T.wrap(i0 - 18), 34], dy: 0.008, cols: 2, vLen: 7, alphaFn: (i) => { let q = i - (i0 - 18); q = ((q % N) + N) % N; return Math.min(1, q / 8, (34 - q) / 8) * 0.8; } });
    }
  }
  // bordillos elevados: suben del borde de la calzada a CURB_H en el exterior, con labio vertical
  const curbM = mat({ map: tex.curb || null, color: tex.curb ? 0xffffff : 0xd03030, roughness: 0.5 });
  if (theme === 'castle' && tex.curb) { curbM.emissive.setHex(0xffffff); curbM.emissiveMap = tex.curb; curbM.emissiveIntensity = 0.3; }
  if (theme === 'city' && tex.curb) { curbM.emissive.setHex(0xffffff); curbM.emissiveMap = tex.curb; curbM.emissiveIntensity = 0.4; }
  const curbY = (i, lat) => { const a = Math.min(1, Math.max(0, (Math.abs(lat) - T.hw[i]) / CURB_W)); return T.surfaceY(i, 0, Math.sign(lat) * Math.min(Math.abs(lat), T.hw[i] + CURB_W)) + CURB_H * Math.min(1, a * 1.6); };
  ribbon((i) => -hw(i) - CURB_W, (i) => -hw(i), curbM, { cols: 4, vLen: 4, yFn: curbY });
  ribbon(hw, (i) => hw(i) + CURB_W, curbM, { cols: 4, vLen: 4, yFn: curbY });
  const lipM = mat({ side: THREE.DoubleSide, color: theme === 'castle' ? 0x2a2026 : theme === 'underground' ? 0x2a2450 : 0x8a8a90, roughness: 0.8 });
  const edgeLat = (i) => T.hw[i] + CURB_W;
  for (const sd of [-1, 1]) ribbon((i) => sd * edgeLat(i), (i) => sd * (edgeLat(i) + 0.01), lipM, { cols: 2, vLen: 4, yFn: (i, lat, c) => T.surfaceY(i, 0, sd * edgeLat(i)) + (c === (sd < 0 ? 1 : 0) ? CURB_H : -0.05) });

  // ------------------------------------------------------------------ arcenes / taludes / suelo
  const offTex = { grass: tex.grass, sand: tex.sand, rock: tex.rock, dirt: tex.dirt || tex.grass, lava: tex.rock }[offType] || tex.grass;
  const offM = mat({ map: rep(offTex, 1, 1), color: offTex ? 0xffffff : look.ground, roughness: 0.95 });
  const edge = (i) => T.hw[i] + CURB_W;
  const OV = T.over;
  const swFull = (i) => Math.min(SHOULDER_W + 0.6, isFinite(T.fall[i]) ? T.fall[i] - T.hw[i] - CURB_W + 0.3 : SHOULDER_W + 0.6);
  const shoulderW = (i) => swFull(i) + (1.3 - swFull(i)) * OV[i];
  const grassW = (i) => (OV[i] >= 0.5 ? 0 : shoulderW(i));
  ribbon((i) => -edge(i) - grassW(i), (i) => -edge(i), offM, { cols: 3, uWorld: 6, vLen: 6, dy: -0.01 });
  ribbon(edge, (i) => edge(i) + grassW(i), offM, { cols: 3, uWorld: 6, vLen: 6, dy: -0.01 });
  let minY = Infinity, maxY = -Infinity, cx = 0, cz = 0;
  for (let i = 0; i < N; i++) { minY = Math.min(minY, T.py[i]); maxY = Math.max(maxY, T.py[i]); cx += T.px[i]; cz += T.pz[i]; }
  cx /= N; cz /= N;
  res.center = new THREE.Vector3(cx, (minY + maxY) / 2, cz); res.minY = minY; res.maxY = maxY;
  let radius = 0; for (let i = 0; i < N; i++) radius = Math.max(radius, Math.hypot(T.px[i] - cx, T.pz[i] - cz));
  res.radius = radius;
  if (!lavaWorld) {
    // taludes hasta el suelo; se anulan en tramos elevados (puentes) para no tapar la calzada inferior
    res.overpass = OV;
    const skirtW = (i) => 46 * (1 - OV[i]) * (OV[i] > 0.85 ? 0 : 1);
    const sy = (i, lat) => T.surfaceY(i, 0, lat);
    ribbon((i) => -edge(i) - shoulderW(i) - skirtW(i) + 0.01, (i) => -edge(i) - shoulderW(i) + 0.01, offM, { cols: 4, uWorld: 6, vLen: 6, yFn: (i, lat) => Math.max(minY - 1.5, sy(i, lat)) - 0.02 });
    ribbon((i) => edge(i) + shoulderW(i) - 0.01, (i) => edge(i) + shoulderW(i) + skirtW(i) - 0.01, offM, { cols: 4, uWorld: 6, vLen: 6, yFn: (i, lat) => Math.max(minY - 1.5, sy(i, lat)) - 0.02 });
    const mar = theme === 'port' ? marTex() : null; if (mar) disposables.push(mar);   /* el Puerto está rodeado de agua */
    const gT = mar ? rep(mar, 2400 / 34, 2400 / 34) : rep(offTex, 2000 / 6, 2000 / 6); if (mar) res.lavaTex = gT;
    const gM = mar ? mat({ map: gT, color: 0xffffff, roughness: 0.28, metalness: 0.05 }) : mat({ map: gT, color: offTex ? 0xd8d8d8 : look.ground, roughness: 1 });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400).rotateX(-Math.PI / 2), gM);
    ground.position.set(cx, minY - (mar ? 3.2 : 1.55), cz); ground.receiveShadow = true;
    group.add(ground); disposables.push(ground.geometry);
    buildDeck(T, theme, ribbon, mat, rep, tex, edge, shoulderW, group, disposables, minY - 1.55);
  } else {
    // mar de lava
    const lt = rep(tex.lava, 2400 / 24, 2400 / 24);
    const lm = mat({ map: lt, emissiveMap: lt, emissive: lt ? 0xffffff : 0xff4010, emissiveIntensity: 0.85, color: lt ? 0xffffff : 0xff5a10, roughness: 0.55 });
    const lava = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400).rotateX(-Math.PI / 2), lm);
    lava.position.set(cx, minY - 4, cz);
    group.add(lava); disposables.push(lava.geometry);
    res.lavaTex = lt; res.lavaY = minY - 4;
    // muro de soporte de la calzada: sillares de piedra con resplandor de lava en la base
    const rockM = mat({ map: rep(tex.rock, 1, 1), color: tex.rock ? 0x8a7a80 : 0x5a4a48, roughness: 0.95, emissive: 0xff4a10, emissiveIntensity: 0.0 });
    const down = (i, lat) => (Math.abs(lat) > edge(i) + shoulderW(i) + 0.5 ? minY - 6 : T.surfaceY(i, 0, lat) - 0.02);
    ribbon((i) => -edge(i) - shoulderW(i) - 1.2, (i) => -edge(i) - shoulderW(i), rockM, { cols: 2, uWorld: 4, vLen: 4, yFn: down });
    ribbon((i) => edge(i) + shoulderW(i), (i) => edge(i) + shoulderW(i) + 1.2, rockM, { cols: 2, uWorld: 4, vLen: 4, yFn: down });
    // franja incandescente donde la roca toca la lava
    const glowM = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.6, 0.12), transparent: true, opacity: 0.85, vertexColors: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    disposables.push(glowM);
    for (const sd of [-1, 1]) ribbon((i) => sd * (edge(i) + shoulderW(i) + 1.25), (i) => sd * (edge(i) + shoulderW(i) + 1.26), glowM, { cols: 2, vLen: 4, yFn: (i, lat, c) => minY - 4 + (c ? 0.02 : 2.4), alphaFn: (i, c) => (c ? 1 : 0) });
  }

  // ------------------------------------------------------------------ muros instanciados
  buildWalls(T, look, theme, group, disposables, tex);

  // ------------------------------------------------------------------ línea de meta + pórtico + semáforo
  const sd = T.startIndex * T.step;
  const gridT = rep(tex.startGrid, 1, 1);
  const gm = mat({ map: gridT, color: gridT ? 0xffffff : 0xeeeeee, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const sl = stripAt(T, sd - 1.2, sd + 1.2, (i) => -T.hw[i], (i) => T.hw[i], 0.015, gm, Math.max(4, Math.round(W0 / 2.4)), 1);
  group.add(sl); disposables.push(sl.geometry);
  // marcas de parrilla
  for (let g = 0; g < 8; g++) {
    const d = sd - 8 - g * 6.5, lat = (g % 2 ? 1 : -1) * W0 * 0.22;
    const mk = stripAt(T, d - 0.15, d + 0.15, () => lat - 1.4, () => lat + 1.4, 0.014, lineM, 1, 1);
    group.add(mk); disposables.push(mk.geometry);
  }
  res.startLights = buildGantry(T, sd, W0, group, disposables, tex);

  // ------------------------------------------------------------------ placas turbo
  const bpT = tex.boostPad || null;
  const bpM = mat({ map: bpT, color: bpT ? 0xffffff : 0xff9a20, emissive: 0xff8a20, emissiveMap: bpT, emissiveIntensity: 1.3, roughness: 0.4, transparent: !!bpT, alphaTest: 0.05, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  res.boostMat = bpM;
  for (const b of def.boostPads || []) {
    const d = T.dAtT(b.t), lat = -(b.offset || 0) * (W0 / 2 - 2.2);
    const m = stripAt(T, d - 2.6, d + 2.6, () => lat - 1.6, () => lat + 1.6, 0.02, bpM, 1, 1, true);
    group.add(m); disposables.push(m.geometry);
    res.boostPads.push({ d: T.wrapDist(d), lat, hl: 2.6, hw: 1.6 });
  }
  res.dispose = () => { for (const d of disposables) d.dispose && d.dispose(); group.traverse((o) => { if (o.isInstancedMesh) o.dispose(); }); };
  return res;
}

/** Tira transversal entre distancias d0..d1 (con uv 0..1 por defecto). */
export function stripAt(T, d0, d1, latA, latB, dy, mat, uRep = 1, vRep = 1, flipV = false) {
  const n = Math.max(2, Math.ceil((d1 - d0) / 0.5) + 1), cols = 4;
  const pos = [], uv = [], idx = [];
  const o = {};
  for (let r = 0; r < n; r++) {
    const d = d0 + (d1 - d0) * (r / (n - 1));
    for (let c = 0; c < cols; c++) {
      T.pointAt(d, 0, o);
      const i = o.i, a = latA(i), b = latB(i), lat = a + (b - a) * (c / (cols - 1));
      T.pointAt(d, lat, o);
      pos.push(o.x, o.y + dy, o.z);
      const v = (r / (n - 1)) * vRep;
      uv.push((c / (cols - 1)) * uRep, flipV ? vRep - v : v);
      if (r > 0 && c < cols - 1) { const a0 = (r - 1) * cols + c, b0 = r * cols + c; idx.push(a0, a0 + 1, b0, a0 + 1, b0 + 1, b0); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true;
  return m;
}

function buildWalls(T, look, theme, group, disposables, tex) {
  const segs = [];
  const SEG = 2.0;
  for (const side of [-1, 1]) {
    for (let d = 0; d < T.length; d += SEG) {
      const i = Math.floor(d / T.step) % T.N;
      const w = side < 0 ? T.wallL[i] : T.wallR[i];
      if (!isFinite(w)) continue;
      const lat = side * (w + 0.25);
      const o = T.pointAt(d + SEG / 2, lat, {});
      segs.push({ x: o.x, y: o.y, z: o.z, yaw: Math.atan2(o.tx, o.tz), k: Math.floor(d / SEG), side, d });
    }
  }
  if (!segs.length) return;
  const c = new THREE.Color();
  const add = (geo, m, list, fn, cast = true, colFn = null) => {
    if (!list.length) return null;
    const im = new THREE.InstancedMesh(geo, m, list.length);
    list.forEach((s, j) => { fn(s, j); im.setMatrixAt(j, _m); if (colFn) { colFn(s, j); im.setColorAt(j, c); } });
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.castShadow = cast; im.receiveShadow = true; im.frustumCulled = false; group.add(im);
    disposables.push(geo, m); return im;
  };
  const put = (s, dx, dy, sx = 1, sy = 1, sz = 1, yawOff = 0) => {
    _p.set(s.x + Math.sin(s.yaw) * dx, s.y + dy, s.z + Math.cos(s.yaw) * dx);
    _q.setFromEuler(_e.set(0, s.yaw + yawOff, 0)); _s.set(sx, sy, sz); _m.compose(_p, _q, _s);
  };
  const colA = new THREE.Color(look.wallA), colB = new THREE.Color(look.wallB);
  if (theme === 'overworld') {
    // tramos de 40 m que alternan: neumáticos rojo/blanco, seto recortado y valla blanca de madera
    const sec = (s) => Math.floor((s.d + (s.side > 0 ? 20 : 0)) / 40) % 3;
    const hOf = (s) => 0.85 + 0.45 * (((Math.floor(s.d / 40) * 7 + (s.side > 0 ? 3 : 0)) % 5) / 4);
    const tires = segs.filter((s) => sec(s) === 0), hedge = segs.filter((s) => sec(s) === 1), fence = segs.filter((s) => sec(s) === 2);
    const tm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
    const tg = new THREE.TorusGeometry(0.36, 0.17, 6, 14).rotateX(Math.PI / 2).translate(0, 0.17, 0);
    const TL = []; for (const s of tires) for (let k = 0; k < 2; k++) for (let h = 0; h < 3; h++) TL.push({ s, k, h });
    add(tg, tm, TL, (o) => put(o.s, (o.k - 0.5) * 0.98, o.h * 0.3), true, (o) => { c.copy((Math.floor(o.s.k / 2) % 2) ? colA : colB); if (o.h === 1) c.multiplyScalar(0.85); });
    const hg = roundedBox(0.95, 1, SEG * 1.04, 0.3).translate(0, 0.5, 0);
    const hmT = leafTex(); disposables.push(hmT);
    const hm = new THREE.MeshStandardMaterial({ color: 0xffffff, map: hmT, roughness: 0.95 });
    add(hg, hm, hedge, (s) => put(s, 0, 0, 1, hOf(s), 1), true, (s) => c.setHSL(0.30 + ((s.k * 13) % 7) * 0.004, 0.55, 0.30 + ((s.k * 7) % 5) * 0.012));
    const fm = new THREE.MeshStandardMaterial({ color: 0xf6f2e8, roughness: 0.6 });
    const post = new THREE.BoxGeometry(0.16, 1.15, 0.16).translate(0, 0.575, -SEG / 2);
    const rail = new THREE.BoxGeometry(0.07, 0.16, SEG * 1.02);
    const rails = mergeG([rail.clone().translate(0.06, 0.45, 0), rail.clone().translate(0.06, 0.9, 0), post]);
    add(rails, fm, fence, (s) => put(s, 0, 0));
  } else if (theme === 'castle') {
    // parapeto de sillares con almenas y braseros cada 25 m
    const tx = tex.rock ? tex.rock.clone() : null; if (tx) { tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.needsUpdate = true; disposables.push(tx); }
    const sm = new THREE.MeshStandardMaterial({ color: 0xffffff, map: tx, roughness: 0.9 });
    add(new THREE.BoxGeometry(0.9, 1.15, SEG * 1.02).translate(0, 0.575, 0), sm, segs, (s) => put(s, 0, 0), true, (s) => c.copy(s.k % 2 ? colA : colB));
    const mer = segs.filter((s) => s.k % 2 === 0);
    add(new THREE.BoxGeometry(1.0, 0.55, 1.0).translate(0, 1.15 + 0.275, 0), sm.clone(), mer, (s) => put(s, 0, 0));
    const br = segs.filter((s) => s.k % 12 === 6);
    const bowlG = new THREE.CylinderGeometry(0.5, 0.28, 0.4, 12).translate(0, 1.75, 0);
    const bm = new THREE.MeshStandardMaterial({ color: 0x2a2228, metalness: 0.6, roughness: 0.5 });
    add(bowlG, bm, br, (s) => put(s, 0, 0));
    const fg = new THREE.ConeGeometry(0.42, 1.2, 10, 1, true).translate(0, 2.45, 0);
    const flm = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.3, 0.3), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    add(fg, flm, br, (s) => put(s, 0, 0), false);
    // charco de luz cálida en la calzada junto a cada brasero (luz falsa, sin coste de luces)
    const gT = canvasTex(64, 64, (x) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,170,80,0.55)'); g.addColorStop(0.5, 'rgba(255,110,30,0.18)'); g.addColorStop(1, 'rgba(255,80,20,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); });
    const pm = new THREE.MeshBasicMaterial({ map: gT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    disposables.push(gT);
    add(new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2), pm, br, (s) => { put(s, 0, 0.06); _p.x -= Math.cos(s.yaw) * s.side * 3.2; _p.z += Math.sin(s.yaw) * s.side * 3.2; _m.compose(_p, _q, _s); }, false);
  } else {
    let geo, m;
    if (look.wall === 'barrera') {
      // barrera de hormigón de perfil inclinado; en la Ciudad lleva un filo de luz
      const p = new THREE.Shape([[-0.42, 0], [0.42, 0], [0.42, 0.16], [0.2, 0.42], [0.14, 1.0], [-0.14, 1.0], [-0.2, 0.42], [-0.42, 0.16]].map(([x, y]) => new THREE.Vector2(x, y)));
      geo = new THREE.ExtrudeGeometry(p, { depth: SEG * 1.02, bevelEnabled: false }).translate(0, 0, -SEG * 0.51);
      m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75 });
      if (theme === 'city') add(new THREE.BoxGeometry(0.16, 0.12, SEG * 1.02).translate(0, 1.05, 0), new THREE.MeshBasicMaterial({ color: 0xffffff }), segs, (s) => put(s, 0, 0), false, (s) => (Math.floor(s.k / 10) % 2 ? c.setRGB(0.25, 1.5, 2.0) : c.setRGB(1.9, 0.45, 1.5)));
    } else if (look.wall === 'wood') {
      // valla de troncos: tablón + poste redondo en cada tramo
      geo = mergeG([new THREE.BoxGeometry(0.22, 0.95, SEG * 1.02).translate(0, 0.55, 0), new THREE.CylinderGeometry(0.17, 0.2, 1.35, 8).translate(0, 0.675, -SEG / 2)]);
      m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 });
    } else {
      geo = new THREE.BoxGeometry(0.6, 1.1, SEG * 1.02).translate(0, 0.55, 0);
      m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, emissive: 0x2a1a6a, emissiveIntensity: 0.8 });
    }
    add(geo, m, segs, (s) => put(s, 0, 0), true, (s) => c.copy(s.k % 2 ? colA : colB));
  }
  // carteles de patrocinadores sobre el muro
  const banners = tex.sponsorBanners || [];
  if (banners.length) {
    const bg = new THREE.PlaneGeometry(6, 1.5);
    disposables.push(bg);
    const mats = banners.map((t) => { const mm = new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, side: THREE.DoubleSide }); disposables.push(mm); return mm; });
    const lists = mats.map(() => []);
    let k = 0;
    for (const s of segs) {
      if (s.k % 22 !== 0) continue;
      lists[k++ % mats.length].push(s);
    }
    lists.forEach((L, j) => {
      if (!L.length) return;
      const bm = new THREE.InstancedMesh(bg, mats[j], L.length);
      L.forEach((s, q) => {
        _p.set(s.x, s.y + 1.95, s.z);
        // mirando hacia la pista
        _q.setFromEuler(_e.set(0, s.yaw + (s.side > 0 ? Math.PI / 2 : -Math.PI / 2), 0)); _s.set(1, 1, 1);
        _m.compose(_p, _q, _s); bm.setMatrixAt(q, _m);
      });
      bm.castShadow = true; bm.frustumCulled = false; group.add(bm);
      // postes
    });
  }
}

function buildGantry(T, sd, W0, group, disposables, tex) {
  const o = T.pointAt(sd, 0, {});
  const g = new THREE.Group();
  g.position.set(o.x, o.y, o.z); g.rotation.y = Math.atan2(o.tx, o.tz);
  const hw = W0 / 2 + 1.6;
  const pm = new THREE.MeshStandardMaterial({ color: 0x2b2f3a, metalness: 0.6, roughness: 0.35 });
  const pg = new THREE.BoxGeometry(0.7, 7.5, 0.7).translate(0, 3.75, 0);
  for (const sx of [-1, 1]) { const p = new THREE.Mesh(pg, pm); p.position.x = sx * hw; p.castShadow = true; g.add(p); }
  const bc = document.createElement('canvas'); bc.width = 1024; bc.height = 128;
  const x = bc.getContext('2d');
  const gr = x.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, '#e8262a'); gr.addColorStop(1, '#a3121a');
  x.fillStyle = gr; x.fillRect(0, 0, 1024, 128);
  x.fillStyle = '#ffd23a'; x.fillRect(0, 0, 1024, 10); x.fillRect(0, 118, 1024, 10);
  x.font = '64px "Press Start 2P", monospace'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillStyle = '#3a0508'; x.fillText('SUPER ECONOMÍA KART', 516, 70);
  x.fillStyle = '#ffffff'; x.fillText('SUPER ECONOMÍA KART', 512, 66);
  const bt = new THREE.CanvasTexture(bc); bt.colorSpace = THREE.SRGBColorSpace; bt.anisotropy = 4;
  const bm = new THREE.MeshStandardMaterial({ map: bt, roughness: 0.5, emissive: 0xffffff, emissiveMap: bt, emissiveIntensity: 0.25 });
  const beam = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 0.7, 1.9, 0.6), [pm, pm, pm, pm, bm, bm]);
  beam.position.y = 7.2; beam.castShadow = true; g.add(beam);
  // semáforo: 4 luces (3 rojas + verde)
  const lg = new THREE.SphereGeometry(0.42, 20, 14);
  const housing = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.3, 0.7), pm); housing.position.set(0, 5.6, 0.1); g.add(housing);
  const lights = [];
  for (let k = 0; k < 4; k++) {
    const lm = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: k === 3 ? 0x20ff40 : 0xff2020, emissiveIntensity: 0.05, roughness: 0.3 });
    const l = new THREE.Mesh(lg, lm); l.position.set(-1.8 + k * 1.2, 5.6, -0.3); g.add(l);
    const l2 = new THREE.Mesh(lg, lm); l2.position.set(-1.8 + k * 1.2, 5.6, 0.5); g.add(l2);
    lights.push(lm); disposables.push(lm);
  }
  group.add(g);
  disposables.push(pm, pg, bt, bm, beam.geometry, lg, housing.geometry);
  return lights;
}

// ------------------------------------------------------------------ utilidades
function mulberry(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function canvasTex(w, h, draw) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'));
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}
function mergeG(list) { const g = mergeGeometries(list.map((x) => (x.index ? x.toNonIndexed() : x)), false); list.forEach((x) => x.dispose()); return g; }
function roundedBox(w, h, d, r) { return new RoundedBoxGeometry(w, h, d, 2, r); }
function marTex() {
  return canvasTex(256, 256, (x) => {
    x.fillStyle = '#1f7fa8'; x.fillRect(0, 0, 256, 256);
    const R = mulberry(41);
    for (let k = 0; k < 150; k++) {
      const X = R() * 256, Y = R() * 256, w = 10 + R() * 34, claro = R() < 0.42;
      x.strokeStyle = claro ? `rgba(150,220,235,${0.15 + R() * 0.3})` : `rgba(10,70,110,${0.2 + R() * 0.25})`; x.lineWidth = 1.5 + R() * 3; x.lineCap = 'round';
      for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) { x.beginPath(); x.moveTo(X + ox - w / 2, Y + oy); x.quadraticCurveTo(X + ox, Y + oy - 5 - w * 0.1, X + ox + w / 2, Y + oy); x.stroke(); }
    }
  });
}
function leafTex() {
  return canvasTex(128, 128, (x) => {
    x.fillStyle = '#b8c8a0'; x.fillRect(0, 0, 128, 128);
    const R = mulberry(11);
    for (let k = 0; k < 420; k++) { const v = 150 + R() * 105 | 0; x.fillStyle = `rgba(${v - 40},${v},${v - 70},0.8)`; x.beginPath(); x.ellipse(R() * 128, R() * 128, 2 + R() * 4, 1.5 + R() * 2.5, R() * 3, 0, 6.283); x.fill(); }
    for (let k = 0; k < 140; k++) { x.fillStyle = 'rgba(30,50,20,0.35)'; x.beginPath(); x.arc(R() * 128, R() * 128, 1 + R() * 2.5, 0, 6.283); x.fill(); }
  });
}
function plankTex() {
  return canvasTex(256, 256, (x) => {
    const R = mulberry(23);
    for (let b = 0; b < 8; b++) {
      const v = 0.85 + R() * 0.25; x.fillStyle = `rgb(${150 * v | 0},${100 * v | 0},${60 * v | 0})`; x.fillRect(b * 32, 0, 32, 256);
      for (let k = 0; k < 18; k++) { x.strokeStyle = `rgba(60,30,10,${0.12 + R() * 0.2})`; x.lineWidth = 1; x.beginPath(); const xx = b * 32 + R() * 32; x.moveTo(xx, 0); x.lineTo(xx + (R() - 0.5) * 6, 256); x.stroke(); }
      x.fillStyle = 'rgba(30,14,4,0.9)'; x.fillRect(b * 32, 0, 2, 256);
      const cut = R() * 256; x.fillRect(b * 32, cut, 32, 2);
      x.fillStyle = 'rgba(40,40,40,0.8)'; for (const yy of [cut - 8, cut + 10]) { x.beginPath(); x.arc(b * 32 + 8, yy, 1.6, 0, 6.283); x.arc(b * 32 + 24, yy, 1.6, 0, 6.283); x.fill(); }
    }
  });
}

/** Tablero del puente en tramos elevados: arcén de tablones, cara inferior, frentes, pilares cada 12 m y travesaños. */
function buildDeck(T, theme, ribbon, mat, rep, tex, edge, shoulderW, group, disposables, groundY) {
  const N = T.N, OV = T.over;
  const runs = [];
  let start = -1;
  for (let q = 0; q < N; q++) if (OV[q] > 0.01 && OV[T.wrap(q - 1)] <= 0.01) start = q;
  if (start < 0) return;
  for (let q = 0; q < N; q++) {
    if (OV[q] > 0.01 && OV[T.wrap(q - 1)] <= 0.01) { let n = 0; while (n < N && OV[T.wrap(q + n)] > 0.01) n++; runs.push([q, n]); }
  }
  const pt = plankTex(); disposables.push(pt);
  const wood = theme === 'forest';
  const plankM = mat({ map: pt, color: wood ? 0xffffff : 0xc8c0b8, roughness: 0.75 });
  const underM = mat({ map: rep(pt, 1, 1), color: wood ? 0xd8b088 : 0xb0a8a0, roughness: 0.9, side: THREE.DoubleSide, emissive: 0x5a3010, emissiveIntensity: 0.35 });
  const fasciaM = mat({ color: wood ? 0x6e4420 : 0x7a7068, roughness: 0.8, side: THREE.DoubleSide, emissive: 0x2a1406, emissiveIntensity: 0.3 });
  const DECK = 1.15;
  const outer = (i) => edge(i) + shoulderW(i);
  const plankW = (i) => (OV[i] >= 0.5 ? shoulderW(i) : 0);
  for (const [s0, n] of runs) {
    for (const sd of [-1, 1]) {
      ribbon((i) => sd * edge(i), (i) => sd * (edge(i) + plankW(i)), plankM, { range: [s0, n], cols: 2, uWorld: 2, vLen: 4, dy: -0.005 });
      ribbon((i) => sd * outer(i), (i) => sd * (outer(i) + 0.001), fasciaM, { range: [s0, n], cols: 2, vLen: 4, yFn: (i, lat, c) => T.surfaceY(i, 0, sd * outer(i)) - (c ? DECK : 0) });
    }
    ribbon((i) => outer(i), (i) => -outer(i), underM, { range: [s0, n], cols: 3, uWorld: 3, vLen: 3, yFn: (i, lat) => T.surfaceY(i, 0, Math.sign(lat) * Math.min(Math.abs(lat), edge(i))) - DECK });
  }
  // pilares cada 12 m (evitando la calzada inferior) + travesaño bajo el tablero
  const pil = [], beams = [];
  const o = {};
  const clearOfLower = (x, z, y) => {
    for (let j = 0; j < N; j++) {
      if (y - T.py[j] < 3) continue;
      const lim = Math.max(T.wallL[j], T.wallR[j]); const L = (isFinite(lim) ? lim : T.hw[j] + 8) + 1.6;
      if ((x - T.px[j]) ** 2 + (z - T.pz[j]) ** 2 < L * L) return false;
    }
    return true;
  };
  for (const [s0, n] of runs) {
    for (let q = 6; q < n - 2; q += 12) {
      const i = T.wrap(s0 + q);
      if (OV[i] < 0.6) continue;
      const top = T.py[i] - DECK;
      if (top - groundY < 2) continue;
      let anyPil = false;
      for (const sd of [-1, 1]) {
        T.pointAt(i * T.step, sd * (outer(i) - 0.7), o);
        if (!clearOfLower(o.x, o.z, T.py[i])) continue;
        pil.push({ x: o.x, z: o.z, y0: groundY, y1: T.surfaceY(i, 0, sd * Math.min(outer(i), edge(i))) - DECK, yaw: Math.atan2(o.tx, o.tz) }); anyPil = true;
      }
      if (anyPil) { T.pointAt(i * T.step, 0, o); beams.push({ x: o.x, z: o.z, y: T.py[i] - DECK - 0.45, yaw: Math.atan2(o.tx, o.tz), w: outer(i) * 2 }); }
    }
  }
  const stoneT = rep(tex.rock, 1, 3);
  const pm = mat({ map: stoneT, color: wood ? 0xb09a82 : 0x9a9090, roughness: 0.95 });
  if (pil.length) {
    const g = new THREE.CylinderGeometry(0.75, 0.95, 1, 14).translate(0, 0.5, 0); disposables.push(g);
    const im = new THREE.InstancedMesh(g, pm, pil.length);
    pil.forEach((p, j) => { _p.set(p.x, p.y0, p.z); _q.identity(); _s.set(1, Math.max(0.5, p.y1 - p.y0), 1); _m.compose(_p, _q, _s); im.setMatrixAt(j, _m); });
    im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false; group.add(im);
    const cg = new THREE.BoxGeometry(2.4, 0.6, 2.4); disposables.push(cg);
    const ci = new THREE.InstancedMesh(cg, pm, pil.length);
    pil.forEach((p, j) => { _p.set(p.x, p.y1 - 0.3, p.z); _q.setFromEuler(_e.set(0, p.yaw, 0)); _s.set(1, 1, 1); _m.compose(_p, _q, _s); ci.setMatrixAt(j, _m); });
    ci.castShadow = true; ci.frustumCulled = false; group.add(ci);
  }
  if (beams.length) {
    const bg = new THREE.BoxGeometry(1, 0.9, 0.9); disposables.push(bg);
    const bi = new THREE.InstancedMesh(bg, fasciaM, beams.length);
    beams.forEach((b, j) => { _p.set(b.x, b.y, b.z); _q.setFromEuler(_e.set(0, b.yaw, 0)); _s.set(b.w, 1, 1); _m.compose(_p, _q, _s); bi.setMatrixAt(j, _m); });
    bi.castShadow = true; bi.frustumCulled = false; group.add(bi);
  }
}
