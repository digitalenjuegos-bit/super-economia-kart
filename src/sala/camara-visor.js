/* Visor de la cámara (dentro de camara.html, en un marco de la sala). Vuelve a pintar en 3D la pista del jugador con los datos
   que manda su equipo. Va unos 2,5 s detrás para que el movimiento sea continuo. Aislado: sin teclas, sin sonido, sin datos propios. */
import { KartGame } from '../kart/game.js';
import { TRACKS } from '../tracks.js';
const DEMORA = 2500, G = new KartGame(document.getElementById('v'), {});
/* Pantalla del docente: buen aspecto, pero sin gastar de más; si va lenta, baja sola y no se guarda como ajuste del juego */
G.calidad.nivel = 1; G.calidad.quieta = false; G.calidad.guardar = () => {};
let l = [], reloj = 0, llegada = 0, salto = true, clave = '', cargando = false, pend = null;
const mezcla = (a, b, u) => a + (b - a) * u;
G.setVisor(dt => {
  if (!l.length) return null;
  const fin = l[l.length - 1][0], meta = fin + (performance.now() - llegada) - DEMORA, dif = meta - reloj; let s = salto;
  if (salto || Math.abs(dif) > 4000) { reloj = meta; s = true; } else reloj += dt * 1000 * (1 + Math.max(-0.4, Math.min(0.4, dif / 2000)));
  salto = false; reloj = Math.min(reloj, fin);
  let i = l.length - 1; while (i > 0 && l[i][0] > reloj) i--;
  const a = l[i], b = l[i + 1] || a, u = b === a ? 0 : Math.max(0, Math.min(1, (reloj - a[0]) / (b[0] - a[0]))), r = [];
  for (let k = 4; k < a.length; k += 2) { const lejos = Math.abs(b[k] - a[k]) > 40; if (lejos && k === 14) s = s || u > 0.9; r.push(lejos ? [a[k], a[k + 1]] : [mezcla(a[k], b[k], u), mezcla(a[k + 1], b[k + 1], u)]); }
  return { g: mezcla(a[1], b[1], u), v: mezcla(a[2], b[2], u), d: a[3], r, salto: s };
});
async function poner(v) {
  const c = [v.id, v.pista, v.puesto, v.piloto].join('|');
  if (c !== clave) {
    const p = TRACKS.findIndex(t => t.code === v.pista); if (p < 0) return;
    if (cargando) { pend = v; return; }
    cargando = true; l = []; salto = true; clave = c;
    try { await G.loadRace(0, { pista: p, characterId: v.piloto, powers: false }); } catch (e) { clave = ''; console.warn('[camara]', e); }
    cargando = false; if (pend) { const x = pend; pend = null; return poner(x); }
  }
  const ult = l.length ? l[l.length - 1][0] : -Infinity, nuevas = v.m.filter(x => x[0] > ult);
  if (v.m.length && v.m[v.m.length - 1][0] < ult - 5000) { l = v.m.slice(); salto = true; llegada = performance.now(); }   /* recargó la página: su reloj empezó de nuevo */
  else if (nuevas.length) { l.push(...nuevas); llegada = performance.now(); }
  while (l.length > 60) l.shift();
}
addEventListener('message', e => { if (e.source === parent && e.origin === location.origin && e.data && Array.isArray(e.data.m) && e.data.m.length) poner(e.data).then(() => parent.postMessage({ camara: 'lista', id: e.data.id }, location.origin)); });
window.__visor = { G, get reloj() { return reloj; }, get l() { return l; } };
parent.postMessage({ camara: 'abierta' }, location.origin);
