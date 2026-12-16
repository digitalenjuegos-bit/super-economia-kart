/* ══════════════════════════════════════════════════════════════════════════
   Nómina que usa el juego: la del periodo lectivo activo que el docente cargó
   en el panel (pestaña NÓMINAS). Si no hay periodo activo, las listas
   incluidas en roster.js. Si el servidor no responde, la última copia
   guardada en este navegador o, en último caso, roster.js.
   ══════════════════════════════════════════════════════════════════════════ */
import { ROSTER as BUILTIN } from './roster.js';
import * as Store from './ui/store.js';

const CACHE = 'kart_nomina_cache';
export const ROSTER_INFO = { source: 'builtin', period: '', periodKey: '' };

function toRoster(p) {
  const out = {};
  p.courses.slice().sort((a, b) => a.course.localeCompare(b.course)).forEach(c => { if ((c.students || []).length) out[c.course] = c.students.slice(); });
  return out;
}
async function load() {
  const qa = typeof location !== 'undefined' && new URLSearchParams(location.search).get('shot') != null;
  if (!Store.STORE_CONFIGURED || qa) return BUILTIN;
  try {
    const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('tiempo de espera agotado')), 7000));
    const res = await Promise.race([(async () => {
      const key = await Store.getActivePeriod();
      if (!key) return null;
      const p = await Store.getPeriod(key);
      return p && p.courses.length ? p : null;
    })(), timeout]);
    if (!res) { try { localStorage.removeItem(CACHE); } catch (e) {} return BUILTIN; }
    const roster = toRoster(res);
    Object.assign(ROSTER_INFO, { source: 'server', period: res.label, periodKey: res.key });
    try { localStorage.setItem(CACHE, JSON.stringify({ label: res.label, key: res.key, roster })); } catch (e) {}
    return roster;
  } catch (e) {
    console.warn('[nómina]', e);
    try {
      const c = JSON.parse(localStorage.getItem(CACHE) || 'null');
      if (c && c.roster) { Object.assign(ROSTER_INFO, { source: 'cache', period: c.label, periodKey: c.key }); return c.roster; }
    } catch (_) {}
    return BUILTIN;
  }
}
export const ROSTER = await load();
