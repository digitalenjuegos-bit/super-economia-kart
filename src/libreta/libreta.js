/* Libreta del curso, papelera y respaldo: reúne las notas de todos los juegos. Página del docente, con la misma clave de los paneles.
   La tabla solo lee. Escribe en dos casos: restaurar una nota (nunca encima de otra) y vaciar de la papelera lo de más de 30 días. */
import { FIREBASE_DB_URL, FIREBASE_ROOT, TEACHER_KEY_HASH } from '../config.js';
import { fbKey } from '../ui/store.js';
import { escapeHtml as esc } from '../ui/logic.js';
import { notaFinal, fmtNota, conDescuento } from '../intentos.js';
import { DIAS } from '../resguardo.js';
import { firmar, puerta } from '../acceso.js';

const $ = id => document.getElementById(id), SESION = 'kart_docente_sesion', FUERA = 'libreta_fuera_v1';
const JUEGOS = [['kart', 'Super Economía Kart', '', 'juegos/super-economia-kart/'], ['cumbre-crecimiento', 'Cumbre'], ['isla-productiva', 'Isla'], ['huerto-inflacion', 'Huerto'], ['carrera-inflacion', 'Carrera'], ['truekes', 'Truekes'], ['cavernomia', 'Cavernomía'], ['mi-cuadra', 'Cripto Cuadra'], ['megachoque', 'Megachoque']]
  .map(([id, nombre, notas, tareas]) => ({ id, nombre: id === 'kart' ? 'Kart' : nombre, notas: notas ?? 'juegos/' + id + '/', tareas: tareas ?? 'juegos/' + id + '/' }));
const juego = id => JUEGOS.find(j => j.id === id);
async function fb(ruta, metodo = 'GET', cuerpo, q = '') {
  const r = await fetch(await firmar(FIREBASE_DB_URL.replace(/\/+$/, '') + '/' + FIREBASE_ROOT + (ruta ? '/' + ruta : '') + '.json' + q), { method: metodo, cache: 'no-store', body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo), headers: cuerpo === undefined ? undefined : { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout ? AbortSignal.timeout(30000) : undefined });
  if (!r.ok) throw new Error('HTTP ' + r.status); return r.status === 204 ? null : r.json();
}
const avisar = t => { $('aviso').textContent = t; };
const fecha = ms => ms ? new Date(ms).toLocaleDateString('es-EC', { timeZone: 'America/Guayaquil', day: 'numeric', month: 'short' }) : '';
const nombreDe = f => ((f.student_lastname || '') + ' ' + (f.student_name || '')).trim();

/* ══════════ Clave ══════════ */
async function claveBien(k) {
  if (!k) return false; const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(k)), h = [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  return h === ((await fb('docente/claveHash')) || TEACHER_KEY_HASH);
}
async function entrar(k, callado) {
  try { if (!await claveBien(k)) { if (!callado) $('errClave').textContent = 'Clave incorrecta.'; return; } } catch (e) { $('errClave').textContent = 'No se pudo comprobar la clave: revisa el internet.'; return; }
  try { sessionStorage.setItem(SESION, k); } catch (e) {}
  await abrir();
}
async function abrir() { $('entrada').hidden = true; $('cuerpo').hidden = false; await cargar(); }

/* ══════════ Datos ══════════ */
let NOTAS = {}, TAREAS = {}, MEDIAS = {}, CURSOS = [], PERIODO = '', PAPELERA = {};
async function cargar() {
  avisar('Cargando las notas de todos los juegos…'); $('actualizar').disabled = $('excel').disabled = true;
  try {
    const per = await fb('nominas_activo');
    const [nom, pap, ...x] = await Promise.all([per ? fb('nominas/' + fbKey(per)) : null, fb('papelera'), ...JUEGOS.flatMap(j => [fb(j.notas + 'notas'), fb(j.tareas + 'tareas')])]);
    PERIODO = (nom && nom.label) || per || ''; CURSOS = Object.values((nom && nom.cursos) || {}).filter(c => c && c.course).map(c => ({ course: c.course, students: Object.values(c.students || {}) }));
    JUEGOS.forEach((j, i) => { NOTAS[j.id] = x[i * 2] || {}; TAREAS[j.id] = x[i * 2 + 1] || {}; });
    const med = {}; await Promise.all(JUEGOS.flatMap(j => Object.keys(TAREAS[j.id]).map(async t => { const ex = (j.id === 'kart' ? 'kart-' : 'ada-') + t; med[j.id + '|' + ex] = new Set(Object.keys((await fb(j.notas + 'avances/' + ex, 'GET', undefined, '?shallow=true')) || {})); }))); MEDIAS = med;
    PAPELERA = await limpiar(pap || {});
    const con = new Set(CURSOS.map(c => c.course)); columnas().forEach(c => Object.values(c.filas).forEach(f => { if (f.course && !con.has(f.course)) { con.add(f.course); CURSOS.push({ course: f.course, students: [] }); } }));
    CURSOS.sort((a, b) => a.course.localeCompare(b.course)); const antes = $('curso').value;
    $('curso').innerHTML = CURSOS.map(c => '<option>' + esc(c.course) + '</option>').join(''); if (CURSOS.some(c => c.course === antes)) $('curso').value = antes;
    avisar(''); $('excel').disabled = false; pintar(); pintarPapelera();
  } catch (e) { avisar('No se pudieron leer las notas (' + e.message + '). Revisa el internet y pulsa ACTUALIZAR.'); }
  $('actualizar').disabled = false;
}
/* Una columna por evaluación que tenga notas de este periodo, y por cada tarea que ya empezó */
function columnas() {
  const cs = [], hoy = Date.now();
  JUEGOS.forEach(j => {
    const exs = new Set([...Object.keys(NOTAS[j.id]), ...Object.entries(TAREAS[j.id]).filter(([, t]) => t && t.inicio <= hoy).map(([k]) => (j.id === 'kart' ? 'kart-' : 'ada-') + k)]);
    exs.forEach(ex => {
      const cod = ex.replace(/^(kart|ada)-/, ''), t = TAREAS[j.id][cod] || null, filas = Object.fromEntries(Object.entries(NOTAS[j.id][ex] || {}).filter(([, f]) => f && f.answers && f.answers.completed === true && (!PERIODO || !f.answers.periodo || f.answers.periodo === PERIODO)));
      const l = Object.values(filas); if (!l.length && !t) return;
      const tit = (t && t.titulo) || (l.find(f => f.answers.exam_title) || { answers: {} }).answers.exam_title || cod;
      cs.push({ id: j.id + '|' + ex, juego: j, titulo: tit.replace(/^Tarea · /, ''), tarea: !!t || /^tarea-/.test(cod), t, filas, cuando: t ? t.fin : Math.max(...l.map(f => Date.parse(f.timestamp) || 0)) });
    });
  });
  return cs.sort((a, b) => a.cuando - b.cuando);
}
const fuera = () => { try { return new Set(JSON.parse(localStorage.getItem(FUERA) || '[]')); } catch (e) { return new Set(); } };
/* Todo lo que muestra la tabla y el Excel sale de aquí */
export function armar(curso, { tipo = '', cero = false } = {}) {
  const no = fuera(), nom = (CURSOS.find(c => c.course === curso) || { students: [] }).students, est = new Map(nom.map(n => [fbKey(curso + ' ' + n), { nombre: n }]));
  const cols = columnas().filter(c => (!tipo || (tipo === 'tarea') === c.tarea) && ((c.t && Object.values(c.t.cursos || {}).includes(curso)) || Object.values(c.filas).some(f => f.course === curso))).map(c => Object.assign(c, { cuenta: !no.has(c.id) }));
  cols.forEach(c => Object.entries(c.filas).forEach(([k, f]) => { if (f.course === curso && !est.has(k)) est.set(k, { nombre: nombreDe(f), extra: true }); }));
  const ahora = Date.now(), filas = [...est.entries()].map(([k, e]) => {
    const celdas = cols.map(c => { const f = c.filas[k]; if (f) return { nota: notaFinal(f), menos: conDescuento(f), inc: !!f.answers.incompleto };
      if (!c.t || !Object.values(c.t.cursos || {}).includes(curso) || (Object.values(c.t.parcial || {}).includes(curso) && !(c.t.solo || {})[k])) return { t: '' };
      const abierta = ahora < Math.max(c.t.fin, Number((c.t.plazos || {})[k]) || 0), medio = MEDIAS[c.id] && MEDIAS[c.id].has(k); return { t: medio ? 'A medias' : abierta ? 'Pendiente' : 'No entregó', falta: !abierta }; });
    const v = celdas.map((x, i) => !cols[i].cuenta ? null : x.nota != null ? x.nota : cero && x.t === 'No entregó' ? 0 : null).filter(x => x != null);
    const prom = v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length * 100) / 100 : null, faltan = celdas.filter((x, i) => cols[i].cuenta && x.falta).length;
    return { k, nombre: e.nombre, extra: e.extra, celdas, prom, faltan, atencion: (prom != null && prom < 7) || faltan > 0 };
  }).sort((a, b) => a.nombre.localeCompare(b.nombre));
  return { cols, filas };
}
const opciones = () => ({ tipo: $('tipo').value, cero: $('cero').checked });
const estado = f => [f.prom != null && f.prom < 7 ? 'Bajo 7' : '', f.faltan ? f.faltan + (f.faltan === 1 ? ' tarea sin entregar' : ' tareas sin entregar') : '', f.prom == null && !f.faltan ? 'Sin notas' : ''].filter(Boolean).join(' · ');
function pintar() {
  const { cols, filas } = armar($('curso').value, opciones()), con = filas.filter(f => f.prom != null), bajo = con.filter(f => f.prom < 7).length, deben = filas.filter(f => f.faltan).length, ver = $('atencion').checked ? filas.filter(f => f.atencion) : filas;
  $('resumen').innerHTML = !cols.length ? '' : 'Promedio del curso: <b>' + (con.length ? fmtNota(con.reduce((n, f) => n + f.prom, 0) / con.length) : '—') + '</b> · ' + bajo + ' bajo 7 · ' + deben + ' con tareas sin entregar · ' + filas.length + ' estudiantes';
  $('tabla').innerHTML = !cols.length ? '<p>Este curso todavía no tiene notas ni tareas' + ($('tipo').value ? ' de este tipo' : '') + '.</p>' : '<table><thead><tr><th class="n">Estudiante</th><th>Promedio</th><th>Atención</th>' +
    cols.map(c => '<th class="' + (c.cuenta ? '' : 'fuera') + '"><label title="Incluir en el promedio"><input type="checkbox" data-col="' + esc(c.id) + '"' + (c.cuenta ? ' checked' : '') + '> ' + esc(c.titulo) + '</label><small>' + esc(c.juego.nombre) + ' · ' + (c.tarea ? 'Tarea' : 'Clase') + '<br>' + (c.t ? 'cierra ' : '') + esc(fecha(c.cuando)) + '</small></th>').join('') + '</tr></thead><tbody>' +
    ver.map(f => '<tr><td class="n">' + esc(f.nombre) + (f.extra ? '<small class="gris">fuera de la nómina</small>' : '') + '</td><td class="prom ' + (f.prom != null && f.prom < 7 ? 'rojo' : '') + '">' + (f.prom == null ? '—' : fmtNota(f.prom)) + '</td><td class="' + (f.atencion ? 'am' : 'gris') + '">' + esc(estado(f)) + '</td>' +
      f.celdas.map((x, i) => '<td class="' + (cols[i].cuenta ? '' : 'fuera ') + (x.nota != null ? (x.nota < 7 ? 'rojo' : '') : x.falta ? 'am' : 'gris') + '">' + (x.nota != null ? fmtNota(x.nota) + (x.menos ? '<small>−1 salida</small>' : '') + (x.inc ? '<small>incompleta</small>' : '') : esc(x.t)) + '</td>').join('') + '</tr>').join('') + '</tbody></table>' + (ver.length ? '' : '<p>Nadie necesita atención con estas opciones.</p>');
  $('tabla').querySelectorAll('[data-col]').forEach(i => i.addEventListener('change', () => { const s = fuera(); i.checked ? s.delete(i.dataset.col) : s.add(i.dataset.col); try { localStorage.setItem(FUERA, JSON.stringify([...s])); } catch (e) {} pintar(); }));
}
async function excel() {
  const b = $('excel'); b.disabled = true; try {
    const X = await import('../vendor/xlsx.mjs'), wb = X.utils.book_new();
    CURSOS.forEach(({ course }) => { const { cols, filas } = armar(course, opciones()); if (!cols.length) return;
      const ws = X.utils.aoa_to_sheet([['Nº', 'Estudiante', 'Promedio', 'Atención', ...cols.map(c => c.titulo)], ['', '', '', '', ...cols.map(c => c.juego.nombre + ' · ' + (c.tarea ? 'Tarea' : 'Clase') + ' · ' + fecha(c.cuando) + (c.cuenta ? '' : ' · no cuenta'))], ...filas.map((f, i) => [i + 1, f.nombre, f.prom ?? '', estado(f), ...f.celdas.map(x => x.nota != null ? x.nota : x.t)])]);
      ws['!cols'] = [{ wch: 4 }, { wch: 38 }, { wch: 10 }, { wch: 26 }, ...cols.map(() => ({ wch: 24 }))];
      for (const c in ws) if (ws[c] && ws[c].t === 'n' && !/^A\d/.test(c)) ws[c].z = '0.00';
      X.utils.book_append_sheet(wb, ws, course.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31)); });
    if (!wb.SheetNames.length) avisar('Todavía no hay notas para exportar.'); else { X.writeFile(wb, 'libreta_' + new Date().toISOString().slice(0, 10) + '.xlsx'); avisar('Excel listo: una hoja por curso.'); }
  } catch (e) { avisar('No se pudo generar el Excel (' + e.message + ').'); } b.disabled = false;
}

/* ══════════ Papelera y respaldo ══════════ */
async function limpiar(p) {
  const tope = Date.now() - DIAS * 864e5;
  for (const j in p) for (const id in p[j]) { const b = Date.parse(p[j][id] && p[j][id].borrada); if (b > 0 && b < tope) { try { await fb('papelera/' + j + '/' + id, 'DELETE'); } catch (e) {} delete p[j][id]; } }
  return p;
}
const enPapelera = () => Object.entries(PAPELERA).flatMap(([j, l]) => Object.entries(l || {}).flatMap(([id, e]) => Object.entries(e.filas || {}).map(([k, fila]) => ({ j, id, ex: e.examen, k, fila, cuando: Date.parse(e.borrada) })))).filter(x => juego(x.j)).sort((a, b) => b.cuando - a.cuando);
/* Nunca encima de una nota que ya existe */
async function restaurar(x) {
  const ruta = juego(x.j).notas + 'notas/' + x.ex + '/' + x.k; if (await fb(ruta)) throw new Error('ya tiene otra nota en esa evaluación');
  const { id, ...fila } = x.fila; await fb(ruta, 'PUT', fila); const v = await fb(ruta); if (!v || v.grade !== fila.grade) throw new Error('no se pudo comprobar');
  if (x.id) await fb('papelera/' + x.j + '/' + x.id + '/filas/' + x.k, 'DELETE');
}
function lista(caja, l, vacio, alFin) {
  caja.innerHTML = !l.length ? '<p>' + vacio + '</p>' : '<p><button type="button" class="b" data-todas>RESTAURAR LAS ' + l.length + '</button></p><table><thead><tr><th class="n">Estudiante</th><th>Curso</th><th>Evaluación</th><th>Nota</th>' + (l[0].cuando ? '<th>Borrada</th>' : '') + '<th></th></tr></thead><tbody>' + l.map((x, i) => '<tr><td class="n">' + esc(nombreDe(x.fila)) + '</td><td>' + esc(x.fila.course || '') + '</td><td>' + esc(((x.fila.answers || {}).exam_title || x.ex) + ' · ' + juego(x.j).nombre) + '</td><td>' + fmtNota(notaFinal(x.fila)) + '</td>' + (x.cuando ? '<td>' + esc(fecha(x.cuando)) + '</td>' : '') + '<td><button type="button" class="b azul" data-i="' + i + '">RESTAURAR</button></td></tr>').join('') + '</tbody></table>';
  const hacer = async cuales => { caja.querySelectorAll('button').forEach(b => { b.disabled = true; }); let bien = 0; const mal = []; for (const x of cuales) { avisar('Restaurando ' + (bien + mal.length + 1) + ' de ' + cuales.length + '…'); try { await restaurar(x); bien++; } catch (e) { mal.push(nombreDe(x.fila) + ' (' + e.message + ')'); } }
    await cargar(); if (alFin) alFin(); avisar((bien ? '✔ ' + bien + (bien === 1 ? ' nota restaurada.' : ' notas restauradas.') : '') + (mal.length ? ' No se pudo con: ' + mal.join(', ') + '.' : '')); };
  caja.querySelectorAll('[data-i]').forEach(b => b.addEventListener('click', () => hacer([l[b.dataset.i]])));
  const t = caja.querySelector('[data-todas]'); if (t) t.addEventListener('click', () => { if (!t.dataset.seguro) { t.dataset.seguro = '1'; const x = t.textContent; t.textContent = '¿SEGURO? PULSA OTRA VEZ'; setTimeout(() => { delete t.dataset.seguro; t.textContent = x; }, 6000); return; } hacer(l); });
}
function pintarPapelera() { const l = enPapelera(); $('nPap').textContent = l.length ? '(' + l.length + ')' : ''; lista($('tPapelera'), l, 'La papelera está vacía.'); }
const RAMAS = ['bancos', 'nominas', 'nominas_activo', 'activa', 'curso_activo', 'pistas_libres', 'ajustes', 'notas', 'avances', 'extra', 'permisos', 'papelera', 'juegos'];
async function bajar() {
  const b = $('bajar'); b.disabled = true; avisar('Preparando el respaldo…');
  try {
    const v = await Promise.all(RAMAS.map(r => fb(r))), datos = Object.fromEntries(RAMAS.map((r, i) => [r, v[i]]).filter(([, x]) => x != null)), a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ tipo: 'respaldo-juegos-economia', v: 1, fecha: new Date().toISOString(), datos })], { type: 'application/json' })); a.download = 'respaldo_juegos_' + new Date().toISOString().slice(0, 10) + '.json'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    const n = JUEGOS.reduce((s, j) => s + Object.values(ramaNotas(datos, j)).reduce((m, x) => m + Object.keys(x || {}).length, 0), 0); avisar('✔ Respaldo descargado: ' + n + (n === 1 ? ' nota.' : ' notas.'));
  } catch (e) { avisar('No se pudo descargar el respaldo (' + e.message + ').'); } b.disabled = false;
}
const ramaNotas = (d, j) => (j.id === 'kart' ? d.notas : ((d.juegos || {})[j.id] || {}).notas) || {};
let abierto = null;
function comparar() {
  if (!abierto) return; const l = JUEGOS.flatMap(j => Object.entries(ramaNotas(abierto, j)).flatMap(([ex, fs]) => Object.entries(fs || {}).filter(([k, f]) => f && f.answers && !(NOTAS[j.id][ex] || {})[k]).map(([k, fila]) => ({ j: j.id, ex, k, fila }))));
  lista($('tRespaldo'), l, 'No falta ninguna nota: todas las del archivo están en línea.', comparar);
}
async function leerArchivo() {
  const f = $('archivo').files[0]; if (!f) return; abierto = null; $('tRespaldo').innerHTML = '';
  try { const x = JSON.parse(await f.text()); if (x.tipo !== 'respaldo-juegos-economia' || !x.datos) throw new Error('no es un respaldo de estos juegos'); await cargar(); abierto = x.datos; comparar(); } catch (e) { avisar('No se pudo leer el archivo: ' + e.message + '.'); }
}

/* ══════════ Arranque ══════════ */
$('entrada').addEventListener('submit', e => { e.preventDefault(); $('errClave').textContent = ''; entrar($('clave').value); });
document.querySelectorAll('[data-ver]').forEach(b => b.addEventListener('click', () => { avisar(''); document.querySelectorAll('[data-ver]').forEach(x => { x.setAttribute('aria-selected', String(x === b)); $('v-' + x.dataset.ver).hidden = x !== b; }); }));
['curso', 'tipo', 'cero', 'atencion'].forEach(i => $(i).addEventListener('change', pintar));
$('actualizar').addEventListener('click', cargar); $('excel').addEventListener('click', excel); $('bajar').addEventListener('click', bajar); $('archivo').addEventListener('change', leerArchivo);
puerta({ caja: $('entrada'), entrar: abrir, conClave: async () => { let k = null; try { k = sessionStorage.getItem(SESION); } catch (e) {} if (k) await entrar(k, true); } });
