/* Circuitos: qué pista se corre en cada puesto de la evaluación (hasta 4).
   Los de siempre están libres. Los nuevos empiezan bloqueados: el docente los desbloquea en su panel y los pone en una ADA.
   El estudiante solo ve las pistas que le tocan; nada en el juego menciona las bloqueadas. */
import { TRACKS } from './tracks.js';
export const DE_SIEMPRE = Object.freeze(['P-1', 'P-2', 'P-3', 'P-4']);
export const CIRCUITOS = TRACKS.map(t => ({ code: t.code, name: t.name, nuevo: !DE_SIEMPRE.includes(t.code) }));
const existe = c => CIRCUITOS.some(x => x.code === c), esNuevo = c => !DE_SIEMPRE.includes(c);
export const indiceDe = c => TRACKS.findIndex(t => t.code === c);
/* Lista guardada → códigos nuevos desbloqueados, sin basura */
export const limpiarLibres = v => [...new Set((Array.isArray(v) ? v : Object.values(v || {})).filter(c => existe(c) && esNuevo(c)))];
/* 4 pistas distintas y permitidas. Lo que falte, se repita o esté bloqueado se cambia por la primera de siempre que no esté en uso.
   libres = null: no se pudo leer la lista; se respeta lo que eligió el docente. */
export function pistasDe(elegidas, libres) {
  const vale = c => existe(c) && (libres == null || !esNuevo(c) || libres.includes(c));
  const l = Array.isArray(elegidas) ? elegidas : [], r = [0, 1, 2, 3].map(i => vale(l[i]) && l.indexOf(l[i]) === i ? l[i] : null);
  const orden = [0, 1, 2, 3].map(i => DE_SIEMPRE[i]);
  return r.map((c, i) => { if (c) return c; const x = !r.includes(orden[i]) ? orden[i] : orden.find(o => !r.includes(o)); return (r[i] = x); });
}
/* VER en el panel: pase de un minuto en este navegador. Sin él, ?shot=…&pista=… no abre un circuito bloqueado */
const PASE = 'kart-ver-circuito';
export const darPase = c => { try { localStorage.setItem(PASE, c + '|' + (Date.now() + 60000)); } catch (e) { /* sin almacenamiento: se verá la pista de siempre */ } };
export const tienePase = c => { try { const [k, t] = (localStorage.getItem(PASE) || '').split('|'); return existe(c) && (!esNuevo(c) || (k === c && +t > Date.now()) || /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).get('qa') === '1'); } catch (e) { return false; } };
export const sonDeSiempre = p => DE_SIEMPRE.every((c, i) => p[i] === c);
