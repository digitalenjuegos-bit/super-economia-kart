/* Circuito de la sala: las pistas del kart en plano, con cada piloto donde va. Lo usa la pantalla que proyecta el docente.
   No carga three.js: repite la misma curva (Catmull-Rom centrípeta cerrada) con los puntos de ../tracks.js. */
import { TRACKS } from '../tracks.js';
import { getSettings, getPistasLibres } from './store.js';
import { DE_SIEMPRE, pistasDe, limpiarLibres, indiceDe } from '../circuitos.js';

const NS = 'http://www.w3.org/2000/svg', LADO = 300, BORDE = 26;
const svg = (t, a = {}, x) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); if (x != null) e.textContent = x; return e; };

/* Un punto del tramo p1→p2 (misma cuenta que CatmullRomCurve3 'centripetal') */
function punto(p0, p1, p2, p3, t) {
  const d = (a, b) => Math.pow((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2, 0.25);
  let d1 = d(p1, p2), d0 = d(p0, p1), d2 = d(p2, p3);
  if (d1 < 1e-4) d1 = 1; if (d0 < 1e-4) d0 = d1; if (d2 < 1e-4) d2 = d1;
  return [0, 1, 2].map(k => {
    const a = p0[k], b = p1[k], c = p2[k], e = p3[k];
    const m1 = ((b - a) / d0 - (c - a) / (d0 + d1) + (c - b) / d1) * d1, m2 = ((c - b) / d1 - (e - b) / (d1 + d2) + (e - c) / d2) * d1;
    return b + m1 * t + (-3 * b + 3 * c - 2 * m1 - m2) * t * t + (2 * b - 2 * c + m1 + m2) * t * t * t;
  });
}
/* n puntos a igual distancia desde la línea de meta, de 0 a 1 como en el minimapa */
export function trazado(def, n = 240) {
  const P = def.points.map(p => [p[0], p[1] || 0, p[2]]), N = P.length, fino = [], K = 40;
  for (let i = 0; i < N; i++) for (let k = 0; k < K; k++) fino.push(punto(P[(i + N - 1) % N], P[i], P[(i + 1) % N], P[(i + 2) % N], k / K));
  fino.push(fino[0]);
  const ac = [0]; for (let i = 1; i < fino.length; i++) ac.push(ac[i - 1] + Math.hypot(...fino[i].map((v, k) => v - fino[i - 1][k])));
  const L = ac[ac.length - 1], ini = (def.startT || 0) % 1, l = []; 
  for (let i = 0; i < n; i++) { const d = ((i / n + ini) % 1) * L; let a = 0, b = ac.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (ac[m] <= d) a = m; else b = m; } const f = (d - ac[a]) / (ac[b] - ac[a] || 1); l.push([fino[a][0] + (fino[b][0] - fino[a][0]) * f, fino[a][2] + (fino[b][2] - fino[a][2]) * f]); }
  const xs = l.map(p => p[0]), zs = l.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), s = Math.max(x1 - x0, z1 - z0);
  return l.map(([x, z]) => [(x - (x0 + x1) / 2) / s + 0.5, (z - (z0 + z1) / 2) / s + 0.5]);
}
/* Punto a la fracción f de la vuelta, corrido hacia un lado para que los pilotos juntos no se tapen del todo */
export function enTrazado(tr, f, lado = 0) {
  const n = tr.length, x = (((f % 1) + 1) % 1) * n, i = Math.floor(x) % n, a = tr[i], b = tr[(i + 1) % n], u = x - Math.floor(x), dx = b[0] - a[0], dz = b[1] - a[1], h = Math.hypot(dx, dz) || 1;
  return [a[0] + dx * u - dz / h * lado, a[1] + dz * u + dx / h * lado];
}
/* Pista y parte recorrida (0 a 1). puntos = 1000 por pista (posicionSala en app.js) */
export const dondeVa = j => { const av = j.puntos / 1000; return { pista: j.lugar, parte: Math.max(0, Math.min(1, av - j.lugar)) }; };
const iniciales = n => { const p = String(n).split(/\s+/); return ((p[0] || '')[0] || '') + ((p[1] || '')[0] || ''); };

export function crearCircuito() {
  let caja = null, tarjetas = [], marcas = new Map(), vueltas = 3, pistas = DE_SIEMPRE.slice(), ada = '', cuadro = 0, ultimo = 0;
  const px = v => BORDE + v * (LADO - 2 * BORDE);
  function montar(c) {
    caja = c; c.classList.add('circuito'); c.textContent = '';
    tarjetas = pistas.map((code, i) => {
      const def = TRACKS[indiceDe(code)];
      const tr = trazado(def), div = document.createElement('div'), s = svg('svg', { viewBox: `0 0 ${LADO} ${LADO}` }), d = 'M' + tr.map(p => px(p[0]).toFixed(1) + ' ' + px(p[1]).toFixed(1)).join('L') + 'Z';
      div.className = 'pista'; div.innerHTML = '<h3></h3><span></span>'; div.querySelector('h3').textContent = (i + 1) + ' · ' + def.name;
      s.append(svg('path', { d, class: 'orilla' }), svg('path', { d, class: 'via' }));
      const m = enTrazado(tr, 0, 0.045), k = enTrazado(tr, 0, -0.045); s.append(svg('line', { x1: px(m[0]), y1: px(m[1]), x2: px(k[0]), y2: px(k[1]), class: 'meta' }));
      const g = svg('g'); s.append(g); div.append(s); c.append(div);
      return { div, tr, g, cuenta: div.querySelector('span') };
    });
  }
  /* Vueltas y circuitos que el docente eligió para esta ADA. Si cambian los circuitos, se vuelven a dibujar */
  async function leerAjustes(esta) {
    try {
      const s = await getSettings('ada-' + esta); let libres = null; if (s && s.pistas) try { libres = limpiarLibres(await getPistasLibres()); } catch (e) { /* se respeta lo elegido */ }
      if (esta !== ada || !s) return;
      vueltas = Math.max(1, Math.min(5, s.laps | 0 || 3)); const l = pistasDe(s.pistas, libres);
      if (l.join() !== pistas.join()) { pistas = l; if (caja) { marcas.clear(); montar(caja); } }
    } catch (e) { /* sin conexión: quedan las de siempre */ }
  }
  function nueva(j) {
    const g = svg('g', { class: 'piloto' }); g.append(svg('circle', { r: 15 }), svg('text', { y: 5.5 }, iniciales(j.nombre)), svg('text', { y: -20, class: 'nombre' }, j.nombre));
    let h = 0; for (const x of j.id) h = (h * 31 + x.charCodeAt(0)) % 997;
    return { g, av: j.puntos / 1000, meta: j.puntos / 1000, lado: (h % 5 - 2) * 0.02, pista: -1 };
  }
  /* Entre lectura y lectura los pilotos avanzan por la pista, no en línea recta */
  function animar(t) {
    cuadro = 0; if (!caja || !caja.isConnected) return;
    const dt = Math.min(0.2, (t - ultimo) / 1000); ultimo = t; let mueve = false;
    marcas.forEach(m => {
      const falta = m.meta - m.av; if (Math.abs(falta) > 0.35 || falta < 0) m.av = m.meta; else if (falta > 1e-5) { m.av += falta * Math.min(1, dt * 1.6); mueve = true; }
      colocar(m);
    });
    if (mueve) cuadro = requestAnimationFrame(animar);
  }
  function colocar(m) {
    const av = Math.max(m.lugar, Math.min(m.lugar + 1, m.av)), T = tarjetas[Math.min(tarjetas.length - 1, m.lugar)]; if (m.pista !== T) { T.g.append(m.g); m.pista = T; }
    const [x, y] = enTrazado(T.tr, (av - m.lugar) * vueltas, m.lado); m.g.setAttribute('transform', `translate(${px(x).toFixed(1)} ${px(y).toFixed(1)})`);
  }
  function pintar(js, sala, tono) {
    if (sala.ada !== ada) { const esta = ada = sala.ada; vueltas = 3; leerAjustes(esta); }
    /* Una ADA corta usa menos pistas: se deduce de quien más ha avanzado */
    const guia = js.reduce((a, j) => j.prog > (a ? a.prog : 0.05) ? j : a, null), total = guia ? Math.max(1, Math.min(tarjetas.length, Math.round(guia.puntos / 1000 / guia.prog))) : tarjetas.length;
    const vistos = new Set(), cuenta = tarjetas.map(() => 0);
    js.forEach(j => {
      if (j.llegada > 0) return;                     /* ya en la meta: aparece en la tabla */
      vistos.add(j.id); let m = marcas.get(j.id); if (!m) { m = nueva(j); marcas.set(j.id, m); }
      const w = dondeVa(j); m.lugar = Math.min(tarjetas.length - 1, w.pista); m.meta = m.lugar + w.parte; cuenta[m.lugar]++;
      m.g.style.setProperty('--c', tono(j)); m.g.setAttribute('class', 'piloto' + (j.activo ? '' : ' off') + (j.pos <= 3 && j.puntos > 0 ? ' top' : '') + (j.pos === 1 && j.puntos > 0 ? ' primero' : ''));
      colocar(m);
    });
    /* El primero, encima de los demás */
    js.slice(0, 3).reverse().forEach(j => { const m = marcas.get(j.id); if (m && m.pista && m.pista.g.lastChild !== m.g) m.pista.g.append(m.g); });
    marcas.forEach((m, k) => { if (!vistos.has(k)) { m.g.remove(); marcas.delete(k); } });
    /* Solo se dibujan grandes las pistas con gente; las vacías quedan como un rótulo, para que se lea desde el fondo del aula */
    const conGente = cuenta.filter(Boolean).length; caja.dataset.n = conGente;
    tarjetas.forEach((T, i) => { T.div.hidden = i >= total; T.div.classList.toggle('vacia', conGente > 0 && !cuenta[i]); T.cuenta.textContent = cuenta[i] ? cuenta[i] + (cuenta[i] === 1 ? ' piloto' : ' pilotos') : ''; });
    if (!cuadro) { ultimo = performance.now(); cuadro = requestAnimationFrame(animar); }
  }
  return { montar, pintar, limpiar() { marcas.forEach(m => m.g.remove()); marcas.clear(); } };
}
