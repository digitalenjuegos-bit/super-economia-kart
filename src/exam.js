/* ══════════════════════════════════════════════════════════════════════════
   ¿Qué evaluación se juega?
   · Sin parámetros: el TEMA ACTIVO que el docente eligió en el panel
     (kart_economia/activa). Si no hay ninguno, el banco original (bank.js),
     con el mismo exam_id y la misma clave local de siempre.
   · ?ada=original: fuerza el banco original aunque haya un tema activo.
   · ?ada=<código>: banco Aiken que el docente subió desde el panel (se guarda
     en Supabase como una fila especial con exam_id "kartbanco-<código>").
   · ?ada=tarea-xxxxxx: una tarea para la casa, con su plazo y su copia del banco (tareas/tareas.js).
   · #k=<datos>: banco Aiken comprimido dentro del propio enlace (no necesita
     servidor; sirve de respaldo si la subida falla).
   Las notas de cada ADA se guardan con exam_id "kart-<código>".
   ══════════════════════════════════════════════════════════════════════════ */
import { pistasDe, limpiarLibres } from './circuitos.js';
import { EXAM_ID, LS_KEY } from './config.js';
import { QUESTION_BANK } from './bank.js';
import * as L from './ui/logic.js';
import * as Store from './ui/store.js';
import { esTarea } from './tareas/tareas.js';

export const LEVELS = ['1BGU', '2BGU', '3BGU'];
export const RESULT_PREFIX = 'kart-';
export const ORIGINAL_CODE = 'original';   /* reservado: ?ada=original abre el banco original */

const DEFAULT = Object.freeze({
  custom: false, bank: QUESTION_BANK, examId: EXAM_ID, lsKey: LS_KEY, level: '1BGU',
  code: '', title: QUESTION_BANK.title || 'Super Economía Kart',
  subtitle: QUESTION_BANK.subtitle || 'Economía IB', error: null
});

/* ─── Compresión para enlaces sin servidor ─── */
function b64url(bytes) {
  let s = ''; for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64url(str) {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
async function pipe(bytes, stream) {
  const r = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(r).arrayBuffer());
}
export async function encodePayload(p) {
  const json = JSON.stringify({ v: 1, t: p.title, c: p.code, n: p.level, q: p.questions.map(q => [q.q, ...q.options, q.answer, q.explanation || '', q.noShuffle ? 1 : 0]) });
  return b64url(await pipe(new TextEncoder().encode(json), new CompressionStream('deflate-raw')));
}
async function decodePayload(str) {
  const bytes = await pipe(unb64url(str), new DecompressionStream('deflate-raw'));
  const o = JSON.parse(new TextDecoder().decode(bytes));
  return {
    title: o.t, code: o.c, level: o.n,
    questions: (o.q || []).map((a, i) => {
      const q = { id: String(i + 1), q: a[0], options: a.slice(1, 5), answer: a[5] };
      if (a[6]) q.explanation = a[6];
      if (a[7]) q.noShuffle = true;
      return q;
    })
  };
}

/* ─── Servidor (Firebase o Supabase, ver ui/store.js) ─── */
export const uploadBank = p => Store.saveBank(p);
export const listBanks = () => Store.listBanks();
export const deleteBank = code => Store.deleteBank(code);
const fetchBank = code => Store.getBank(code);

/* ─── Enlaces ─── */
/* Siempre la página del juego (index), aunque se llame desde docente.html */
export function gameBaseUrl() { return location.origin + location.pathname.replace(/[^/]*\.html$/, ''); }
export function shortLink(code) { return gameBaseUrl() + '?ada=' + encodeURIComponent(code); }
export async function longLink(p) { return gameBaseUrl() + '#k=' + await encodePayload(p); }

/* ─── Banco del juego a partir de preguntas Aiken ─── */
export function examFromPayload(p, settings) {
  const level = LEVELS.includes(p.level) ? p.level : '1BGU';
  const code = L.slugify(p.code || p.title) || 'ada';
  const questions = (p.questions || []).filter(q => q && q.q && Array.isArray(q.options) && q.options.length === 4 && q.answer >= 0 && q.answer < 4);
  if (!questions.length) throw new Error('el banco no tiene preguntas válidas');
  const title = String(p.title || code).trim();
  const worlds = L.splitIntoWorlds(questions, settings && settings.questions).map(w => Object.assign(w, { subtopic: title + ' · preguntas ' + w.from + ' a ' + w.to }));
  const bank = { exam_id: RESULT_PREFIX + code, title: 'Super Economía Kart', subtitle: 'Economía IB · ' + title, worlds };
  return {
    custom: true, bank, examId: RESULT_PREFIX + code, level, code, title, subtitle: bank.subtitle,
    lsKey: LS_KEY + '_' + code + '_' + L.hashStr(JSON.stringify(questions) + '|' + L.totalQuestions(worlds)), error: null, bankSize: questions.length,
    settings: Object.assign({}, Store.DEFAULT_SETTINGS, settings || {})
  };
}

/* Ajustes del docente (vueltas, preguntas, ranking, abierta/cerrada). Sin servidor: valores por defecto. */
async function loadSettings(examId) {
  if (!Store.STORE_CONFIGURED) return Object.assign({}, Store.DEFAULT_SETTINGS);
  const timeout = new Promise(res => setTimeout(() => res(null), 6000));
  /* un circuito que el docente volvió a bloquear no aparece aunque la ADA lo tenga elegido */
  const leer = async () => { const [s, libres] = await Promise.all([Store.getSettings(examId), Store.getPistasLibres().then(limpiarLibres, () => null)]); if (s && s.pistas) s.pistas = pistasDe(s.pistas, libres); return s; };
  try { return (await Promise.race([leer(), timeout])) || Object.assign({}, Store.DEFAULT_SETTINGS, { offline: true }); }
  catch (e) { return Object.assign({}, Store.DEFAULT_SETTINGS, { offline: true }); }
}

async function resolve() {
  const params = new URLSearchParams(location.search);
  let ada = params.get('ada');
  const hash = location.hash.indexOf('#k=') === 0 ? location.hash.slice(3) : null;
  const qa = params.get('shot') != null;
  const original = async () => Object.assign({}, DEFAULT, { settings: qa ? Object.assign({}, Store.DEFAULT_SETTINGS) : await loadSettings(EXAM_ID) });
  if (ada && L.slugify(ada) === ORIGINAL_CODE) return original();
  if (ada && !hash && esTarea(ada)) return resolverTarea(ada);
  /* Sin enlace de ADA: el tema activo del panel. Si no se puede leer, se bloquea:
     nunca se cae al banco original, para que nadie rinda el tema equivocado. */
  if (!ada && !hash && !qa && Store.STORE_CONFIGURED) {
    const hint = document.getElementById('startHint'); if (hint) hint.textContent = 'Cargando el tema…';
    try {
      const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('tiempo de espera agotado')), 10000));
      ada = await Promise.race([Store.getActive(), timeout]);
    } catch (e) {
      console.warn('[exam] tema activo', e);
      return Object.assign({}, DEFAULT, { settings: Object.assign({}, Store.DEFAULT_SETTINGS), blocked: true,
        error: 'No se pudo cargar el tema de hoy (sin conexión con el servidor). Revisa tu internet y recarga la página.' });
    }
    if (ada) {
      const ex = await resolveCode(ada);
      if (ex.blocked && /No existe/.test(ex.error || '')) ex.error = 'El tema que eligió tu docente ya no está disponible. Avísale para que elija otro.';
      return Object.assign(ex, { active: true });
    }
  }
  if (!ada && !hash) return original();
  if (!hash) return resolveCode(ada);
  try {
    let p = null;
    if (hash) p = await decodePayload(hash);
    else {
      const hint = document.getElementById('startHint'); if (hint) hint.textContent = 'Cargando la ADA…';
      const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('tiempo de espera agotado')), 12000));
      p = await Promise.race([fetchBank(L.slugify(ada)), timeout]);
      if (!p) return Object.assign({}, DEFAULT, { error: 'No existe ninguna ADA con el código «' + ada + '». Revisa el enlace que te dio tu docente.', blocked: true, settings: Object.assign({}, Store.DEFAULT_SETTINGS) });
    }
    const code = L.slugify(p.code || p.title) || 'ada';
    return examFromPayload(p, await loadSettings(RESULT_PREFIX + code));
  } catch (e) {
    console.warn('[exam]', e);
    return Object.assign({}, DEFAULT, {
      settings: Object.assign({}, Store.DEFAULT_SETTINGS),
      error: hash ? 'El enlace de esta ADA está incompleto o dañado. Pídele a tu docente que lo vuelva a compartir.'
                  : 'No se pudo cargar la ADA (sin conexión con el servidor). Revisa tu internet y recarga la página.',
      blocked: true
    });
  }
}

async function resolverTarea(id) {
  const no = error => Object.assign({}, DEFAULT, { settings: Object.assign({}, Store.DEFAULT_SETTINGS), blocked: true, error });
  try {
    const hint = document.getElementById('startHint'); if (hint) hint.textContent = 'Cargando la tarea…';
    const [t, questions] = await Promise.race([Promise.all([Store.getTarea(id), Store.getTareaBanco(id)]), new Promise((_, rej) => setTimeout(() => rej(new Error('tiempo de espera agotado')), 12000))]);
    if (!t || !questions.length) return no('Esta tarea ya no está disponible. Pídele a tu docente el enlace correcto.');
    return Object.assign(examFromPayload({ title: 'Tarea · ' + t.titulo, code: id, level: t.nivel, questions }, Object.assign({}, await loadSettings(RESULT_PREFIX + id), { questions: t.cuantas, open: true })), { tarea: t });
  } catch (e) { console.warn('[tarea]', e); return no('No se pudo cargar la tarea (sin conexión con el servidor). Revisa tu internet y recarga la página.'); }
}

async function resolveCode(ada) {
  try {
    const hint = document.getElementById('startHint'); if (hint) hint.textContent = 'Cargando la ADA…';
    const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('tiempo de espera agotado')), 12000));
    const p = await Promise.race([fetchBank(L.slugify(ada)), timeout]);
    if (!p) return Object.assign({}, DEFAULT, { error: 'No existe ninguna ADA con el código «' + ada + '». Revisa el enlace que te dio tu docente.', blocked: true, settings: Object.assign({}, Store.DEFAULT_SETTINGS) });
    const code = L.slugify(p.code || p.title) || 'ada';
    return examFromPayload(p, await loadSettings(RESULT_PREFIX + code));
  } catch (e) {
    console.warn('[exam]', e);
    return Object.assign({}, DEFAULT, { settings: Object.assign({}, Store.DEFAULT_SETTINGS), blocked: true,
      error: 'No se pudo cargar la ADA (sin conexión con el servidor). Revisa tu internet y recarga la página.' });
  }
}

export const EXAM = await resolve();
