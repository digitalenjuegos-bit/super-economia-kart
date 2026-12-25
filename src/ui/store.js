/* ══════════════════════════════════════════════════════════════════════════
   Almacenamiento en línea: notas, bancos de ADA y ajustes.
   Dos servidores posibles (se elige en config.js con BACKEND):
   · 'firebase': Realtime Database por REST (sin librerías). No se pausa por
     inactividad. Rutas bajo FIREBASE_ROOT:
       bancos/<código>                 banco Aiken de una ADA
       notas/<examen>/<estudiante>     una nota por estudiante y examen
       ajustes/<examen>                { ranking, open }
   · 'supabase': tabla quiz_results (filas especiales para bancos y ajustes).
   Todas las funciones devuelven promesas y lanzan Error si el servidor falla.
   ══════════════════════════════════════════════════════════════════════════ */
import { BACKEND, FIREBASE_DB_URL, FIREBASE_ROOT } from '../config.js';
import { SUPABASE_CONFIGURED, supabaseGetWithRetry, supabaseSend } from './supabase.js';
import { slugify } from './logic.js';
import { aPapelera } from '../resguardo.js';
import { firmar, errorDe } from '../acceso.js';
import { ajustarHora, leerEstado, nuevoEstado, nuevoSorteo, estaActivo } from '../candado.js';

export const STORE_KIND = BACKEND === 'supabase' ? 'supabase' : 'firebase';
export const STORE_CONFIGURED = STORE_KIND === 'supabase' ? SUPABASE_CONFIGURED : /^https?:\/\/.+/.test(FIREBASE_DB_URL || '');
/* ranking: 'off' | 'puntos' (visible con tiempos; un 'nota' antiguo se trata como 'puntos') · laps: vueltas por pista (1–5) · questions: preguntas por estudiante (null = todas, máx. 20) */
export const DEFAULT_SETTINGS = Object.freeze({ ranking: 'puntos', open: true, laps: 3, questions: null, powers: true, segundo: true, pistas: null });

/* Claves seguras para Firebase (sin . # $ [ ] /) */
export function fbKey(s) { return slugify(s) || 'x'; }
export function studentKey(row) { return fbKey((row.course || '') + ' ' + (row.student_lastname || '') + ' ' + (row.student_name || '')); }

/* ─── Firebase REST ─── */
/* Una red «colgada» no da error: sin este límite la petición no terminaría nunca */
const LIMITE = () => (AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined);
async function fb(path, method = 'GET', body, extra) {
  const url = FIREBASE_DB_URL.replace(/\/+$/, '') + '/' + FIREBASE_ROOT + '/' + path + '.json';
  const r = await fetch(await firmar(url), Object.assign({ method, cache: 'no-store', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body !== undefined ? JSON.stringify(body) : undefined, signal: LIMITE() }, extra || {}));
  if (!r.ok) {
    let msg = '';
    try { const j = await r.json(); msg = (j && j.error) || ''; } catch (e) {}
    throw errorDe(r, msg);
  }
  return r.status === 204 ? null : r.json();
}
async function fbRetry(path) { try { return await fb(path); } catch (e) { if (e.negado) throw e; return fb(path); } }

/* ─── Supabase: filas especiales ─── */
const SB_BANK = 'kartbanco-', SB_SET = 'kartajustes';

/* ══════════ Notas ══════════ */
/* Evaluaciones que tienen alguna nota guardada (lectura ligera: solo los nombres, con shallow) */
export async function examsWithGrades() {
  if (STORE_KIND !== 'firebase') return null;
  const url = FIREBASE_DB_URL.replace(/\/+$/, '') + '/' + FIREBASE_ROOT + '/notas.json?shallow=true';
  const r = await fetch(await firmar(url), { cache: 'no-store', signal: LIMITE() });
  if (!r.ok) throw errorDe(r);
  return Object.keys((await r.json()) || {});
}
export async function listResults(examId) {
  if (STORE_KIND === 'firebase') {
    const o = await fbRetry('notas/' + fbKey(examId));
    return Object.entries(o || {}).map(([k, v]) => Object.assign({}, v, { id: k }));
  }
  const rows = await supabaseGetWithRetry('quiz_results?exam_id=eq.' + encodeURIComponent(examId) + '&select=*&order=timestamp.desc', 2);
  return rows || [];
}
/* La nota de un estudiante (row trae exam_id, curso, apellidos y nombres) o null */
export async function getResult(row) {
  if (STORE_KIND === 'firebase') return fbRetry('notas/' + fbKey(row.exam_id) + '/' + studentKey(row));
  return (await listResults(row.exam_id)).find(r => studentKey(r) === studentKey(row)) || null;
}
export async function saveResult(row) {
  if (STORE_KIND === 'firebase') { await fb('notas/' + fbKey(row.exam_id) + '/' + studentKey(row), 'PUT', row); return true; }
  const r = await supabaseSend('quiz_results?on_conflict=exam_id,student_name,student_lastname', 'POST', row, 'resolution=merge-duplicates,return=minimal');
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return true;
}
/* El segundo intento va aparte: con las reglas cerradas el estudiante no puede tocar su primera nota */
export const saveIntento2 = row => STORE_KIND === 'firebase' ? fb('notas/' + fbKey(row.exam_id) + '/' + studentKey(row) + '/intento2', 'PUT', row.intento2) : saveResult(row);
export async function deleteResults(examId, ids) {   /* antes, copia en la papelera */
  if (STORE_KIND === 'firebase') { const filas = {}; for (const id of ids) filas[fbKey(id)] = await fbRetry('notas/' + fbKey(examId) + '/' + fbKey(id)); await aPapelera(fb, 'kart', fbKey(examId), filas); }
  for (const id of ids) {
    if (STORE_KIND === 'firebase') { await fb('notas/' + fbKey(examId) + '/' + fbKey(id), 'DELETE'); await deleteAvance(examId, id); }
    else { const r = await supabaseSend('quiz_results?id=eq.' + encodeURIComponent(id) + '&exam_id=eq.' + encodeURIComponent(examId), 'DELETE'); if (!r.ok) throw new Error('HTTP ' + r.status); }
  }
}
export async function deleteAllResults(examId) {
  if (STORE_KIND === 'firebase') { await aPapelera(fb, 'kart', fbKey(examId), await fbRetry('notas/' + fbKey(examId))); for (const n of ['notas/', 'avances/', 'reinicios/', 'extra/']) await fb(n + fbKey(examId), 'DELETE'); return; }
  const r = await supabaseSend('quiz_results?exam_id=eq.' + encodeURIComponent(examId), 'DELETE');
  if (!r.ok) throw new Error('HTTP ' + r.status);
}

/* Todas las notas de todas las evaluaciones: cuántas hay y borrarlas de golpe */
export async function countEveryResult() {
  if (STORE_KIND !== 'firebase') return null;
  const all = (await fb('notas')) || {};
  return Object.values(all).reduce((n, ex) => n + Object.keys(ex || {}).length, 0);
}
export async function deleteEveryResult() {
  if (STORE_KIND !== 'firebase') throw new Error('solo disponible con Firebase');
  for (const [ex, filas] of Object.entries((await fbRetry('notas')) || {})) await aPapelera(fb, 'kart', ex, filas);
  for (const n of ['notas', 'avances', 'reinicios', 'extra']) await fb(n, 'DELETE');
}

/* ══════════ Avance de los intentos en curso (solo Firebase) ══════════
   avances/<examen>/<estudiante>: ver empaquetar() en intentos.js.
   reinicios/<examen>/<estudiante> = marca; un avance empezado antes de la marca ya no vale. */
const FB = STORE_KIND === 'firebase';
export const getAvance = async (examId, key) => FB ? fbRetry('avances/' + fbKey(examId) + '/' + key) : null;
/* keepalive: para que llegue aunque se esté cerrando la página (el navegador lo limita a 64 KB) */
export async function saveAvance(examId, key, av, cerrando) {
  if (!FB) throw new Error('solo disponible con Firebase');
  return fb('avances/' + fbKey(examId) + '/' + key, 'PUT', av, cerrando && JSON.stringify(av).length < 30000 ? { keepalive: true } : null);
}
export const getSesion = (examId, key) => fbRetry('avances/' + fbKey(examId) + '/' + key + '/ses');
export const deleteAvance = async (examId, key) => FB ? fb('avances/' + fbKey(examId) + '/' + key, 'DELETE') : null;
export async function listAvances(examId) {
  const o = FB ? await fbRetry('avances/' + fbKey(examId)) : null;
  return Object.entries(o || {}).map(([k, v]) => Object.assign({}, v, { id: k }));
}
/* Carrera extra que el docente habilita a un estudiante: ver puedeRepetir() en intentos.js */
export const getExtra = async (examId, key) => FB ? fbRetry('extra/' + fbKey(examId) + '/' + key) : null;
export const listExtras = async examId => (FB ? await fbRetry('extra/' + fbKey(examId)) : null) || {};
export const saveExtra = (examId, key, v) => fb('extra/' + fbKey(examId) + '/' + key, 'PUT', v);
export const deleteExtra = (examId, key) => fb('extra/' + fbKey(examId) + '/' + key, 'DELETE');
export async function getReinicio(examId, key) {
  const v = FB ? await fbRetry('reinicios/' + fbKey(examId) + '/' + key) : null;
  return typeof v === 'string' && v ? v : null;
}
/* permisos/<examen>/<estudiante> = { hasta, intento }: el docente deja terminar a un estudiante aunque la
   ADA esté cerrada, el juego inactivo o la sala cerrada (p. ej. porque perdió la conexión) */
export const getPermiso = async (examId, key) => FB ? fbRetry('permisos/' + fbKey(examId) + '/' + key) : null;
export const listPermisos = async examId => (FB ? await fbRetry('permisos/' + fbKey(examId)) : null) || {};
export const savePermiso = (examId, key, v) => fb('permisos/' + fbKey(examId) + '/' + key, 'PUT', v);
export const deletePermiso = async (examId, key) => FB ? fb('permisos/' + fbKey(examId) + '/' + key, 'DELETE') : null;
export const permisoVigente = (p, ahora = Date.now()) => !!(p && Number(p.hasta) > ahora);
export async function reiniciarIntento(examId, key) {
  if (!FB) throw new Error('solo disponible con Firebase');
  await fb('reinicios/' + fbKey(examId) + '/' + key, 'PUT', 'r' + Date.now().toString(36));
  await deleteAvance(examId, key);
}

/* ══════════ Bancos de ADA ══════════ */
export async function getBank(code) {
  if (STORE_KIND === 'firebase') {
    const b = await fbRetry('bancos/' + fbKey(code));
    return b && Array.isArray(b.questions) ? b : null;
  }
  const rows = await supabaseGetWithRetry('quiz_results?exam_id=eq.' + encodeURIComponent(SB_BANK + code) + '&select=answers,course&limit=1', 2);
  const a = rows && rows[0] && rows[0].answers;
  return a && a.kind === 'kart-bank' && Array.isArray(a.questions) ? Object.assign({ level: rows[0].course }, a) : null;
}
export async function saveBank(p) {
  const bank = { kind: 'kart-bank', v: 1, title: p.title, code: p.code, level: p.level, total: p.questions.length, timestamp: new Date().toISOString(), questions: p.questions };
  if (STORE_KIND === 'firebase') await fb('bancos/' + fbKey(p.code), 'PUT', bank);
  else {
    const row = { student_name: 'BANCO', student_lastname: p.code, course: p.level, exam_id: SB_BANK + p.code, score: 0, total: bank.total, grade: 0, timestamp: bank.timestamp, attempt: 1, answers: bank };
    const r = await supabaseSend('quiz_results?on_conflict=exam_id,student_name,student_lastname', 'POST', row, 'resolution=merge-duplicates,return=minimal');
    if (!r.ok) throw new Error('HTTP ' + r.status);
  }
  const back = await getBank(p.code);   /* se comprueba releyendo lo guardado */
  if (!back || back.questions.length !== p.questions.length) throw new Error('la verificación de la subida no coincidió');
  return true;
}
export async function listBanks() {
  if (STORE_KIND === 'firebase') {
    const o = await fbRetry('bancos');
    return Object.values(o || {}).filter(b => b && b.code)
      .map(b => ({ code: b.code, level: b.level, total: b.total || (b.questions || []).length, title: b.title, timestamp: b.timestamp }))
      .sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));
  }
  const rows = await supabaseGetWithRetry('quiz_results?exam_id=like.' + SB_BANK + '*&select=*&order=timestamp.desc', 2);
  return (rows || []).map(r => ({ code: r.exam_id.slice(SB_BANK.length), level: r.course, total: r.total, title: r.answers && r.answers.title, timestamp: r.timestamp }));
}
export async function deleteBank(code) {
  if (STORE_KIND === 'firebase') return fb('bancos/' + fbKey(code), 'DELETE');
  const r = await supabaseSend('quiz_results?exam_id=eq.' + encodeURIComponent(SB_BANK + code), 'DELETE');
  if (!r.ok) throw new Error('HTTP ' + r.status);
}

/* ══════════ Ajustes por evaluación (ranking y abierta/cerrada) ══════════ */
export async function getSettings(examId) {
  let s = null;
  if (STORE_KIND === 'firebase') s = await fbRetry('ajustes/' + fbKey(examId));
  else {
    const rows = await supabaseGetWithRetry('quiz_results?exam_id=eq.' + SB_SET + '&student_lastname=eq.' + encodeURIComponent(examId) + '&select=answers&limit=1', 2);
    s = rows && rows[0] && rows[0].answers;
  }
  return Object.assign({}, DEFAULT_SETTINGS, s || {});
}
export async function saveSettings(examId, settings) {
  const laps = Math.max(1, Math.min(5, Math.round(Number(settings.laps)) || 3));
  const q = Math.round(Number(settings.questions));
  const s = { ranking: settings.ranking === 'off' ? 'off' : 'puntos', open: settings.open !== false, laps, questions: q >= 1 ? Math.min(20, q) : null, powers: settings.powers !== false, segundo: settings.segundo !== false, pistas: Array.isArray(settings.pistas) ? settings.pistas.slice(0, 4).map(String) : null };
  if (STORE_KIND === 'firebase') return fb('ajustes/' + fbKey(examId), 'PUT', s);
  const row = { student_name: 'AJUSTES', student_lastname: examId, course: '', exam_id: SB_SET, score: 0, total: 0, grade: 0, timestamp: new Date().toISOString(), attempt: 1, answers: s };
  const r = await supabaseSend('quiz_results?on_conflict=exam_id,student_name,student_lastname', 'POST', row, 'resolution=merge-duplicates,return=minimal');
  if (!r.ok) throw new Error('HTTP ' + r.status);
}
/* Circuitos nuevos desbloqueados, para todas las ADAs: ['P-5'] */
export async function getPistasLibres() { return STORE_KIND === 'firebase' ? await fbRetry('pistas_libres') : null; }
export async function savePistasLibres(l) {
  if (STORE_KIND !== 'firebase') throw new Error('solo disponible con Firebase');
  return l && l.length ? fb('pistas_libres', 'PUT', l) : fb('pistas_libres', 'DELETE');
}
export async function deleteSettings(examId) {
  if (STORE_KIND === 'firebase') return fb('ajustes/' + fbKey(examId), 'DELETE');
  await supabaseSend('quiz_results?exam_id=eq.' + SB_SET + '&student_lastname=eq.' + encodeURIComponent(examId), 'DELETE');
}

/* ══════════ Estado del juego: activo / inactivo, siempre con hora de cierre (ver candado.js) ══════════
   estado_juego = { activo: bool, hasta: ms }. Sin dato o sin hora de cierre: INACTIVO. */
export async function getEstado() {
  if (STORE_KIND !== 'firebase') return leerEstado(nuevoEstado(true));
  const [v] = await Promise.all([fbRetry('estado_juego'), ajustarHora()]); return anotar(leerEstado(v));
}
export async function activarJuego(activo) {
  if (STORE_KIND !== 'firebase') throw new Error('solo disponible con Firebase');
  await ajustarHora(); let previo = null; try { previo = leerEstado(await fb('estado_juego')); } catch (err) {}
  const e = nuevoEstado(activo, undefined, activo && estaActivo(previo) && previo.sorteo ? previo.sorteo : undefined); await fb('estado_juego', 'PUT', e); return leerEstado(e);
}
export { estaActivo };
/* Sorteo de la clase leído la última vez; sin dato (sin red), el día */
let sorteo = ''; const anotar = e => { sorteo = e.sorteo || ''; return e; };
export const sorteoActual = () => sorteo || new Date().toDateString();
export async function cambiarSorteo() { await fb('estado_juego/sorteo', 'PUT', nuevoSorteo()); }

/* ══════════ Tema activo: la ADA que abre el enlace general del juego ══════════ */
export async function getActive() {
  if (STORE_KIND !== 'firebase') return null;
  const v = await fbRetry('activa');
  return typeof v === 'string' && v ? v : null;
}
export async function saveActive(code) {
  if (STORE_KIND !== 'firebase') throw new Error('solo disponible con Firebase');
  return code ? fb('activa', 'PUT', code) : fb('activa', 'DELETE');
}

/* ══════════ Curso habilitado: el único curso que ve el estudiante ══════════
   curso_activo = '1BGU B', '2BGU'… Sin él, los cursos del nivel del tema. */
export async function getActiveCourse() {
  if (STORE_KIND !== 'firebase') return null;
  const v = await fbRetry('curso_activo');
  return typeof v === 'string' && v ? v : null;
}
export async function saveActiveCourse(course) {
  if (STORE_KIND !== 'firebase') throw new Error('solo disponible con Firebase');
  return course ? fb('curso_activo', 'PUT', course) : fb('curso_activo', 'DELETE');
}

/* ══════════ Tareas para la casa: ver tareas/tareas.js ══════════
   juegos/super-economia-kart/tareas y tareas_banco (como los demás juegos); notas y avances, con los del kart */
const G = 'juegos/super-economia-kart/';
const conId = (id, t) => t && t.fin ? Object.assign({}, t, { id, cursos: Object.values(t.cursos || {}), plazos: t.plazos || {}, parcial: Object.values(t.parcial || {}), solo: t.solo || {} }) : null;
export async function getTarea(id) { const [t] = await Promise.all([fbRetry(G + 'tareas/' + fbKey(id)), ajustarHora()]); return conId(id, t); }
export async function listTareas() { if (!FB) return []; const [o] = await Promise.all([fbRetry(G + 'tareas'), ajustarHora()]); return Object.entries(o || {}).map(([k, t]) => conId(k, t)).filter(Boolean).sort((a, b) => b.inicio - a.inicio); }
export const getTareaBanco = async id => Object.values((await fbRetry(G + 'tareas_banco/' + fbKey(id))) || {});
export async function crearTarea(id, t, preguntas) {
  await fb(G + 'tareas_banco/' + fbKey(id), 'PUT', preguntas);
  if ((await getTareaBanco(id)).length !== preguntas.length) throw new Error('la verificación de las preguntas no coincidió');
  await fb(G + 'tareas/' + fbKey(id), 'PUT', t);
}
export const saveTareaCampo = (id, campo, v) => v == null ? fb(G + 'tareas/' + fbKey(id) + '/' + campo, 'DELETE') : fb(G + 'tareas/' + fbKey(id) + '/' + campo, 'PUT', v);
export async function deleteTarea(id) { await fb(G + 'tareas/' + fbKey(id), 'DELETE'); await fb(G + 'tareas_banco/' + fbKey(id), 'DELETE'); }
/* Códigos personales de las tareas, compartidos por todos los juegos: solo la huella (tareas.js) */
export const getCodigo = (periodo, key) => fbRetry('codigos/' + fbKey(periodo) + '/' + key);
export const listCodigos = async periodo => (await fbRetry('codigos/' + fbKey(periodo))) || {};
export const saveCodigo = (periodo, key, v) => fb('codigos/' + fbKey(periodo) + '/' + key, 'PUT', v);
/* Solo quiénes, sin bajar las respuestas */
export async function quienes(rama, examId) {
  const r = await fetch(await firmar(FIREBASE_DB_URL.replace(/\/+$/, '') + '/' + FIREBASE_ROOT + '/' + rama + '/' + fbKey(examId) + '.json?shallow=true'), { cache: 'no-store', signal: LIMITE() });
  if (!r.ok) throw new Error('HTTP ' + r.status); return Object.keys((await r.json()) || {});
}

/* ══════════ Nóminas por periodo lectivo ══════════
   nominas/<periodo>/{ label, cursos: { <curso>: { course, students[], updated } } }
   nominas_activo = <periodo> que usa el juego (sin él: listas incluidas en roster.js) */
export async function getActivePeriod() {
  if (STORE_KIND !== 'firebase') return null;
  const v = await fbRetry('nominas_activo'); return typeof v === 'string' && v ? v : null;
}
export async function setActivePeriod(key) {
  if (STORE_KIND !== 'firebase') throw new Error('solo disponible con Firebase');
  return key ? fb('nominas_activo', 'PUT', key) : fb('nominas_activo', 'DELETE');
}
export async function listPeriods() {
  if (STORE_KIND !== 'firebase') return [];
  const o = await fbRetry('nominas');
  return Object.entries(o || {}).map(([key, p]) => ({ key, label: (p && p.label) || key,
    courses: Object.values((p && p.cursos) || {}).filter(c => c && c.course).map(c => ({ course: c.course, students: c.students || [], updated: c.updated }))
      .sort((a, b) => a.course.localeCompare(b.course)) })).sort((a, b) => b.label.localeCompare(a.label));
}
export async function getPeriod(key) {
  const p = await fbRetry('nominas/' + fbKey(key));
  if (!p) return null;
  return { key, label: p.label || key, courses: Object.values(p.cursos || {}).filter(c => c && c.course) };
}
export async function saveCourseRoster(key, label, course, students) {
  if (STORE_KIND !== 'firebase') throw new Error('solo disponible con Firebase');
  await fb('nominas/' + fbKey(key) + '/label', 'PUT', label);
  await fb('nominas/' + fbKey(key) + '/cursos/' + fbKey(course), 'PUT', { course, students, updated: new Date().toISOString() });
  const back = await fb('nominas/' + fbKey(key) + '/cursos/' + fbKey(course));
  if (!back || (back.students || []).length !== students.length) throw new Error('la verificación de la subida no coincidió');
}
export async function deleteCourseRoster(key, course) { return fb('nominas/' + fbKey(key) + '/cursos/' + fbKey(course), 'DELETE'); }
export async function deletePeriod(key) { return fb('nominas/' + fbKey(key), 'DELETE'); }

/* ══════════ Clave del panel docente (solo la huella SHA-256) ══════════ */
export async function getTeacherHash() {
  if (STORE_KIND === 'firebase') { const v = await fbRetry('docente/claveHash'); return typeof v === 'string' ? v : null; }
  const rows = await supabaseGetWithRetry('quiz_results?exam_id=eq.' + SB_SET + '&student_lastname=eq.__docente__&select=answers&limit=1', 2);
  return (rows && rows[0] && rows[0].answers && rows[0].answers.claveHash) || null;
}
export async function saveTeacherHash(hash) {
  if (STORE_KIND === 'firebase') return fb('docente/claveHash', 'PUT', hash);
  const row = { student_name: 'AJUSTES', student_lastname: '__docente__', course: '', exam_id: SB_SET, score: 0, total: 0, grade: 0, timestamp: new Date().toISOString(), attempt: 1, answers: { claveHash: hash } };
  const r = await supabaseSend('quiz_results?on_conflict=exam_id,student_name,student_lastname', 'POST', row, 'resolution=merge-duplicates,return=minimal');
  if (!r.ok) throw new Error('HTTP ' + r.status);
}
