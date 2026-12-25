/* Panel docente: clave, notas por ADA (tabla, filtro por curso, promedios, eliminar, borrar, CSV)
   y creación de ADAs desde un banco Aiken. */
import { EXAM_ID, TEACHER_KEY_HASH } from '../config.js';
import * as Store from './store.js';
import * as I from '../intentos.js';
import { resumen as salidasDe, fmtFuera, leer as leerSalidas } from '../salidas.js';
import { calificarIntento } from '../cierre.js';
import { botonCerrarIntentos } from '../cerrar-intentos.js';
import { iniciarIdukay } from './idukay-panel.js';
import { buildResultRow, computeGrade, escapeHtml, isCompletedRow, courseAverages, toCSV, parseAiken, splitIntoWorlds, slugify, toAiken, totalQuestions, parseRosterText, courseName, periodKey, rankRows, raceTimeMs, bestLapMs, fmtMs, itemAnalysis } from './logic.js';
import { QUESTION_BANK } from '../bank.js';
import { ROSTER as ROSTER_START, ROSTER_INFO } from '../rosterLive.js';
import { ROSTER as ROSTER_BUILTIN } from '../roster.js';
let ROSTER = ROSTER_START;   /* se actualiza al cambiar el periodo activo desde la pestaña NÓMINAS */
import { getSala } from '../sala/store.js';
import { iniciarTareas } from '../tareas/tareas-panel.js';
import { toca } from '../tareas/tareas.js';
import { enlazarLibreta } from '../resguardo.js';
import { puerta, salirGoogle } from '../acceso.js';
import { fmtFecha } from '../tareas/tareas.js';
import { ORIGINAL } from '../tareas/store.js';
import { cuidarSala } from '../sala/olvido.js';
import { trazado } from '../sala/circuito.js';
import { TRACKS } from '../tracks.js';
import { CIRCUITOS, pistasDe, limpiarLibres, sonDeSiempre, indiceDe, darPase } from '../circuitos.js';
import { EXAM, RESULT_PREFIX, LEVELS, listBanks, uploadBank, deleteBank, shortLink, longLink, gameBaseUrl } from '../exam.js';

const $ = id => document.getElementById(id);
let authenticated = false;
let allRows = [];
let sampleMode = false;
let lastFocus = null;
let examId = EXAM.examId;      /* evaluación que se está viendo en NOTAS */
let banks = [];                /* ADAs subidas y, con b.tarea, las tareas para la casa */
let pestTareas = null;
const tareaDe = code => (banks.find(b => b.code === code) || {}).tarea || null;

/* Confirmación por doble clic (nunca confirm(), que se bloquea en los iframes). */
export function armButton(btn, fn, label) {
  const original = label || btn.dataset.label || btn.textContent;
  btn.dataset.label = original;
  if (btn.dataset.armed === '1') {
    btn.dataset.armed = '0';
    btn.classList.remove('armed');
    btn.textContent = original;
    fn();
    return;
  }
  btn.dataset.armed = '1';
  btn.classList.add('armed');
  btn.textContent = '¿CONFIRMAR?';
  setTimeout(() => {
    if (btn.dataset.armed === '1') { btn.dataset.armed = '0'; btn.classList.remove('armed'); btn.textContent = original; }
  }, 3000);
}

function filteredRows() {
  const f = $('teacherFilter').value;
  return f ? allRows.filter(r => (r.course || '1BGU') === f) : allRows;
}

function setMsg(html, cls) {
  $('teacherTableWrap').innerHTML = '<p class="t-msg ' + (cls || '') + '">' + html + '</p>';
}

function renderAverages() {
  const box = $('teacherAverages');
  const avgs = courseAverages(allRows);
  if (!avgs.length) { box.innerHTML = ''; return; }
  const total = allRows.reduce((s, r) => s + I.nota1(r), 0) / allRows.length;
  box.innerHTML = avgs.map(a =>
    '<div class="avg-chip"><span class="avg-c">' + escapeHtml(a.course) + '</span><span class="avg-v">' + a.avg.toFixed(2) +
    '</span><span class="avg-n">' + a.n + ' nota' + (a.n === 1 ? '' : 's') + '</span></div>').join('') +
    '<div class="avg-chip all"><span class="avg-c">GENERAL</span><span class="avg-v">' + total.toFixed(2) + '</span><span class="avg-n">' + allRows.length + ' en total</span></div>';
}

function renderFilterOptions() {
  const sel = $('teacherFilter');
  const cur = sel.value;
  const courses = [...new Set(allRows.map(r => r.course || '1BGU'))].sort();
  sel.innerHTML = '<option value="">Todos los cursos</option>' + courses.map(c => '<option>' + escapeHtml(c) + '</option>').join('');
  if (courses.includes(cur)) sel.value = cur;
}

let extras = {};
async function cargarExtras() { const ex = examId, x = await Store.listExtras(ex).catch(() => ({})); if (ex === examId) extras = x; }
function renderTable() {
  const rows = filteredRows();
  $('teacherCount').textContent = rows.length ? rows.length + ' registro(s)' : '';
  if (!rows.length) {
    const otras = conNotas ? [...$('teacherExam').options].filter(o => o.value !== examId && tieneNotas(o.value)).map(o => o.textContent.replace(' · CON NOTAS', '')) : [];
    setMsg(allRows.length ? 'No hay notas de este curso en esta evaluación.' : 'No hay notas guardadas en esta evaluación.' + (otras.length ? '<br>Tienen notas: <b>' + otras.map(escapeHtml).join('</b>, <b>') + '</b>. Elígela arriba, en la lista de evaluaciones.' : ''));
    return;
  }
  const place = new Map(rankRows(rows).map(x => [x.row, x.pos]));
  let html = '<table><thead><tr><th>Nombre</th><th>Apellido</th><th>Nota final /10</th><th>Primera nota</th><th>Carrera extra</th><th>Curso</th><th>Correctas</th><th>Total</th>' +
    '<th>Lugar</th><th>Tiempo total</th><th>Mejor vuelta</th><th title="Veces que salió de la página mientras corría y tiempo fuera">Salidas</th><th>Fecha</th><th></th></tr></thead><tbody>';
  rows.forEach(r => {
    const date = r.timestamp || r.created_at || '';
    const g = I.notaFinal(r), s2 = r.intento2;
    const cls = g >= 7 ? 'g-ok' : (g >= 5 ? 'g-mid' : 'g-low');
    html += '<tr><td class="c-name">' + escapeHtml(r.student_name || '') + '</td><td class="c-last">' + escapeHtml(r.student_lastname || '') + '</td>' +
      '<td class="c-grade"><strong class="grade-pill ' + cls + '">' + I.fmtNota(g) + '</strong>' + (I.conDescuento(r) ? '<small class="tar-menos">−1 por cambiar de pestaña</small>' : '') + '</td><td class="c-extra">' + I.fmtNota(I.nota1(r)) + '</td><td class="c-extra">' + (s2 ? I.fmtNota(I.nota2(r)) : I.puedeRepetir(r, extras[Store.studentKey(r)]) ? '<span class="t-good">✔ Habilitada</span> <button class="mk-btn mk-ghost mk-xs" data-extra-no="' + escapeHtml(String(r.id)) + '">QUITAR</button>' : '<button class="mk-btn mk-blue mk-xs" data-extra-si="' + escapeHtml(String(r.id)) + '" title="Este estudiante podrá jugar una vez más, con otras preguntas del mismo tema">HABILITAR</button>') + '</td>' +
      '<td class="c-extra">' + escapeHtml(r.course || '1BGU') + '</td><td class="c-extra c-hide-m">' + (r.score || 0) + (s2 ? ' · ' + (s2.score || 0) : '') + '</td><td class="c-extra c-hide-m">' + (r.total || 0) + (r.answers && r.answers.incompleto ? '<br><small title="Calificada por el docente con lo respondido">incompleta · ' + (r.answers.respondidas || 0) + ' resp.</small>' : '') + '</td>' +
      '<td class="c-extra">' + (place.get(r) || '—') + '</td>' +
      '<td class="c-extra nowrap">' + fmtMs(raceTimeMs(r)) + '</td><td class="c-extra c-hide-m nowrap">' + fmtMs(bestLapMs(r)) + '</td>' +
      '<td class="c-extra sal">' + celdaSalidas(r.answers && r.answers.salidas) + (s2 ? '<small>Extra:</small>' + celdaSalidas(s2.answers && s2.answers.salidas) : '') + '</td>' +
      '<td class="c-extra c-hide-m">' + (date ? new Date(date).toLocaleString('es-EC') : '-') + '</td>' +
      '<td class="c-del nowrap"><button class="del-btn" data-del="' + escapeHtml(String(r.id)) + '" title="Eliminar (doble clic para confirmar)" aria-label="Eliminar nota de ' + escapeHtml(r.student_name || '') + '">🗑</button></td></tr>';
  });
  html += '</tbody></table>';
  $('teacherTableWrap').innerHTML = html;
  /* Carrera extra: solo para quien el docente elija */
  const conExtra = (b, f, msg) => { b.disabled = true; f().then(() => toastT(msg), e => toastT('No se pudo (' + e.message + ')')).then(() => cargarExtras().then(renderTable)); };
  $('teacherTableWrap').querySelectorAll('[data-extra-si]').forEach(b => b.addEventListener('click', () => { const r = allRows.find(x => String(x.id) === b.dataset.extraSi); if (r) conExtra(b, () => Store.saveExtra(examId, Store.studentKey(r), I.nuevaExtra(r)), '✔ ' + (r.student_name || '') + ' ya puede entrar con su nombre a su carrera extra.'); }));
  $('teacherTableWrap').querySelectorAll('[data-extra-no]').forEach(b => b.addEventListener('click', () => { const r = allRows.find(x => String(x.id) === b.dataset.extraNo); if (r) conExtra(b, () => Store.deleteExtra(examId, Store.studentKey(r)), 'Carrera extra quitada.'); }));
  $('teacherTableWrap').querySelectorAll('[data-del]').forEach(btn => {
    btn.addEventListener('click', function () {
      const id = this.getAttribute('data-del');
      const row = allRows.find(r => String(r.id) === id);
      if (!row || row.id == null) return;
      armButton(this, () => {
        if (sampleMode) { allRows = allRows.filter(r => r !== row); refresh(); return; }
        Store.deleteResults(examId, [row.id]).then(load).catch(load);
      }, '🗑');
    });
  });
}

/* Veces y tiempo fuera de la página, con el detalle al tocar. «—» = nota anterior a este registro */
function celdaSalidas(s) {
  const x = salidasDe(s); if (!x) return '—';
  const extra = (x.pregunta ? '<small class="preg">' + x.pregunta + ' con pregunta abierta</small>' : '') + (x.fuera ? '<small class="preg">Salió a las ' + new Date(x.fuera.t).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' }) + ' y no ha vuelto</small>' : '');
  return x.n ? '<details><summary>' + x.texto + '</summary>' + x.lista.map(t => '<small>' + escapeHtml(t) + '</small>').join('') + '</details>' + extra : (x.fuera ? '' : x.texto) + extra;
}
/* Cursos de la evaluación con su lista completa y la nota final de cada uno: lo usan el Excel, NO HAN RENDIDO e Idukay */
function filasPeriodo() { const per = ROSTER_INFO.period || ''; return allRows.filter(r => !per || !(r.answers && r.answers.periodo) || r.answers.periodo === per); }
function cursosEvaluacion(rowsP) {
  const info = examInfo(), con = [...new Set(rowsP.map(r => r.course || '1BGU'))], cs = Object.keys(ROSTER).filter(c => info.cursos ? info.cursos.includes(c) : info.level ? c.indexOf(info.level) === 0 : con.includes(c));
  con.forEach(c => { if (!cs.includes(c)) cs.push(c); }); return cs.sort();
}
let aMedias = [];
function listasCurso() {
  const tar = examInfo().tarea, rowsP = filasPeriodo(), por = new Map(), medio = new Set(aMedias.map(a => a.id));
  rowsP.forEach(r => { const k = Store.studentKey(r), p = por.get(k); if (!p || String(r.timestamp) > String(p.timestamp)) por.set(k, r); });
  return cursosEvaluacion(rowsP).map(course => {
    const vistos = new Set(), lista = (ROSTER[course] || []).map(full => { const p = L_parse(full), k = Store.studentKey({ course, student_lastname: p.lastname, student_name: p.name }), r = por.get(k); vistos.add(k);
      return { nombre: p.lastname + ', ' + p.name, nota: r ? I.notaFinal(r) : null, estado: medio.has(k) ? 'A medias' : tar && !toca(tar, course, k) ? 'No asignada' : 'Sin intento' }; });
    por.forEach((r, k) => { if ((r.course || '1BGU') === course && !vistos.has(k)) lista.push({ nombre: (r.student_lastname || '') + ', ' + (r.student_name || ''), nota: I.notaFinal(r), estado: '' }); });
    return { course, lista };
  });
}
function renderFaltan() {
  if (!$('faltanWrap')) return;
  const f = $('teacherFilter').value, cs = listasCurso().filter(c => (!f || c.course === f) && (ROSTER[c.course] || []).length).map(c => ({ course: c.course, lista: c.lista.filter(x => x.estado !== 'No asignada' || x.nota != null) })).map(c => ({ course: c.course, total: c.lista.length, l: c.lista.filter(x => x.nota == null) }));
  $('faltanCount').textContent = cs.length ? '(' + cs.reduce((n, c) => n + c.l.length, 0) + ')' : '';
  $('faltanWrap').innerHTML = !cs.length ? '<p class="t-msg">No hay una nómina cargada para esta evaluación.</p>' : cs.map(c => '<div class="fal-curso"><b>' + escapeHtml(c.course) + ' · ' + (c.l.length ? 'faltan ' + c.l.length + ' de ' + c.total : 'todos rindieron (' + c.total + ')') + '</b>' +
    c.l.map(x => '<span class="' + (x.estado === 'A medias' ? 'medio' : '') + '">' + escapeHtml(x.nombre) + (x.estado === 'A medias' ? ' · a medias' : '') + '</span>').join('') + '</div>').join('');
}
let idukay = null;
/* Con plantillas de Idukay de hoy: trae las notas nuevas sin que el docente pulse ACTUALIZAR. Solo vuelve a pintar si algo cambió */
const marcaNotas = l => l.map(r => Store.studentKey(r) + (r.timestamp || '') + I.notaFinal(r) + (r.intento2 ? 2 : 1)).sort().join('|');
async function revisarNuevas() {
  if (sampleMode || !authenticated || $('teacherPanel').hidden || $('paneNotas').hidden || document.querySelector('.armed')) return;
  const ex = examId; let rows; try { rows = (await Store.listResults(ex)).filter(isCompletedRow); } catch (e) { return; }
  if (ex !== examId || marcaNotas(rows) === marcaNotas(allRows)) return;
  allRows = rows.sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp))); refresh(); loadEnCurso();   /* sin load(): no pisa los ajustes que esté editando */
}
function refresh() { renderFilterOptions(); renderAverages(); renderTable(); renderItems(); updateClearBtn(); renderFaltan(); if (idukay) idukay.refrescar(); }
function renderItems() {
  const a = itemAnalysis(filteredRows());
  $('itemsCount').textContent = a.length ? '(' + a.length + ' preguntas)' : '';
  if (!a.length) { $('itemsWrap').innerHTML = '<p class="t-msg">Aún no hay respuestas para analizar.</p>'; return; }
  const cls = p => p >= 70 ? 'g-ok' : (p >= 50 ? 'g-mid' : 'g-low');
  $('itemsWrap').innerHTML = '<table><thead><tr><th>#</th><th>Pregunta</th><th>Aciertos</th><th>Respondieron</th><th>Respuesta correcta</th><th>Error más común</th></tr></thead><tbody>' +
    a.map((x, i) => '<tr><td>' + (i + 1) + '</td><td class="it-q">' + escapeHtml(x.question) + '</td>' +
      '<td><strong class="grade-pill ' + cls(x.pct) + '">' + x.pct + ' %</strong></td><td>' + x.ok + ' de ' + x.n + '</td>' +
      '<td class="it-o">' + escapeHtml(x.correctText) + '</td>' +
      '<td class="it-o">' + (x.topWrongN ? escapeHtml(x.topWrong) + ' <small>(' + x.topWrongN + ')</small>' : '—') + '</td></tr>').join('') + '</tbody></table>';
}
function updateClearBtn() { const b = $('btnClearAll'); if (b.dataset.armed === '1') return; b.textContent = clearLabel(); b.dataset.label = b.textContent; b.disabled = !filteredRows().length; }

function load() {
  if (sampleMode) { refresh(); return; }
  if (!Store.STORE_CONFIGURED) { allRows = []; setMsg('El servidor no está configurado (config.js).', 'err'); return; }
  setMsg('Cargando notas…'); aMedias = [];
  loadSettingsUI();
  extras = {};
  Promise.all([Store.listResults(examId), cargarExtras()])
    .then(([rows]) => { allRows = (rows || []).filter(isCompletedRow).sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));
      if (conNotas) { const k = Store.fbKey(examId), c = conNotas.includes(k); if (c !== !!(rows || []).length) { conNotas = c ? conNotas.filter(x => x !== k) : conNotas.concat(k); renderExamOptions(); } }
      refresh(); loadEnCurso(); })
    .catch(() => { allRows = []; refresh(); setMsg('Error de conexión con el servidor. Verifica que el proyecto esté activo.', 'err'); });
}

/* Intentos empezados y sin terminar: quién va por dónde. Por estudiante: DEJAR TERMINAR (puede volver a entrar
   aunque la ADA esté cerrada, el juego inactivo o la sala cerrada), CALIFICAR COMO ESTÁ (nota con lo respondido;
   lo que falta cuenta como no respondido) y REINICIAR INTENTO. */
const DIAS_PERMISO = 7;
let avisoCierre = '';
async function loadEnCurso() {
  const ex = examId, box = $('cursoWrap'); let av, perm = {};
  try { [av, perm] = await Promise.all([Store.listAvances(ex), Store.listPermisos(ex).catch(() => ({}))]); } catch (e) { box.innerHTML = '<p class="t-msg">No se pudieron leer los intentos en curso.</p>'; return; }
  if (ex !== examId) return;
  const list = I.enCurso(av, allRows, Store.studentKey); aMedias = list; renderFaltan();
  $('cursoCount').textContent = '(' + list.length + ')';
  const fecha = t => new Date(t).toLocaleString('es-EC', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  box.innerHTML = !list.length ? '<p class="t-msg">No hay intentos a medias.</p>' :
    '<p class="t-help"><b>DEJAR TERMINAR</b>: el estudiante puede volver a entrar con su nombre y continuar donde iba durante ' + DIAS_PERMISO + ' días, aunque la ADA esté cerrada, el juego inactivo o la sala cerrada (para quien perdió la conexión). <b>CALIFICAR COMO ESTÁ</b>: pone la nota con lo que respondió; las preguntas que faltan cuentan como no respondidas. <b>SOBRE LO RESPONDIDO</b>: la nota es aciertos entre preguntas respondidas, sobre 10 (por ejemplo, si se acabó la hora).</p>' +
    '<table><thead><tr><th>Nombre</th><th>Apellido</th><th>Curso</th><th>Intento</th><th>Respondidas</th><th>Salidas</th><th>Última vez</th><th></th></tr></thead><tbody>' + list.map(a => {
      const p = perm[a.id], ok = Store.permisoVigente(p);
      return '<tr><td>' + escapeHtml(a.student_name) + '</td><td>' + escapeHtml(a.student_lastname) + '</td><td>' + escapeHtml(a.course) + '</td><td>' + (a.intento || 1) + '</td><td>' + (a.respondidas || 0) + ' / ' + (a.total || 0) + '</td><td class="sal">' + celdaSalidas((I.desempaquetar(a) || {}).salidas) + '</td><td>' +
        (a.actualizado ? new Date(a.actualizado).toLocaleString('es-EC') : '') + '</td><td class="nowrap">' +
        (ok ? '<span class="t-good">✔ Puede terminar hasta el ' + escapeHtml(fecha(p.hasta)) + '</span> <button class="mk-btn mk-xs" data-quitar="' + escapeHtml(a.id) + '">QUITAR PERMISO</button> '
          : tareaDe(examId.slice(RESULT_PREFIX.length)) ? '' : '<button class="mk-btn mk-green mk-xs" data-dejar="' + escapeHtml(a.id) + '">DEJAR TERMINAR</button> ') +
        '<button class="mk-btn mk-yellow mk-xs" data-calif="' + escapeHtml(a.id) + '">CALIFICAR COMO ESTÁ</button> ' + ((a.respondidas || 0) ? '<button class="mk-btn mk-yellow mk-xs" data-calif="' + escapeHtml(a.id) + '" data-sobre="respondidas">SOBRE LO RESPONDIDO</button> ' : '') +
        '<button class="mk-btn mk-red mk-xs" data-rei="' + escapeHtml(a.id) + '">REINICIAR INTENTO</button></td></tr>';
    }).join('') + '</tbody></table>';
  const porId = id => list.find(a => a.id === id);
  botonCerrarIntentos({ caja: box, lista: list, curso: $('teacherFilter').value, examId: ex, clases: { abrir: 'mk-btn mk-red', ok: 'mk-btn mk-red', no: 'mk-btn mk-blue' }, esc: escapeHtml, nota: computeGrade, releer: () => Store.listAvances(ex), permiso: a => Store.permisoVigente(perm[a.id]),
    calificar: (a, sobre) => calificarComoEsta(ex, a, sobre), borrar: a => Store.reiniciarIntento(ex, a.id).then(() => Store.deletePermiso(ex, a.id).catch(() => {})), alTerminar: t => { avisoCierre = t; load(); } });
  if (avisoCierre) { const p = document.createElement('p'); p.id = 'ciHecho'; p.className = 't-help'; p.setAttribute('role', 'status'); p.textContent = avisoCierre; box.prepend(p); avisoCierre = ''; }
  box.querySelectorAll('[data-rei]').forEach(b => b.addEventListener('click', () => armButton(b, () => {
    Store.reiniciarIntento(ex, b.dataset.rei).then(() => Store.deletePermiso(ex, b.dataset.rei).catch(() => {})).then(() => toastT('✔ Intento reiniciado: el estudiante debe recargar la página.'), e => toastT('No se pudo (' + e.message + ')')).then(loadEnCurso);
  }, 'REINICIAR INTENTO')));
  box.querySelectorAll('[data-dejar]').forEach(b => b.addEventListener('click', () => {
    const a = porId(b.dataset.dejar); if (!a) return;
    Store.savePermiso(ex, a.id, { hasta: Date.now() + DIAS_PERMISO * 864e5, intento: a.intento || 1, dado: new Date().toISOString() })
      .then(() => toastT('✔ ' + (a.student_name || '') + ' puede volver a entrar y terminar.'), e => toastT('No se pudo (' + e.message + ')')).then(loadEnCurso);
  }));
  box.querySelectorAll('[data-quitar]').forEach(b => b.addEventListener('click', () => {
    Store.deletePermiso(ex, b.dataset.quitar).then(() => toastT('Permiso quitado.'), e => toastT('No se pudo (' + e.message + ')')).then(loadEnCurso);
  }));
  box.querySelectorAll('[data-calif]').forEach(b => b.addEventListener('click', () => armButton(b, async () => {
    const a = porId(b.dataset.calif); if (!a) return;
    try { const f = await calificarComoEsta(ex, a, b.dataset.sobre); toastT('✔ Nota registrada: ' + I.fmtNota(f.intento2 ? I.nota2(f) : I.nota1(f)) + ' (' + (a.respondidas || 0) + ' de ' + (a.total || 0) + ' respondidas).'); }
    catch (e) { toastT('No se pudo calificar (' + e.message + ')'); }
    load();
  }, b.textContent)));
}
function calificarComoEsta(ex, a, sobre) {
  const code = ex === EXAM_ID ? '' : ex.slice(RESULT_PREFIX.length), b = banks.find(x => x.code === code);
  return calificarIntento({ examId: ex, avance: a, titulo: b ? b.title : '', periodo: (ROSTER_INFO && ROSTER_INFO.period) || '', sobre });
}

/* ══════════ Estado del juego (activo / inactivo) ══════════ */
let estado = null;
function pintarEstado() {
  if (!estado || !$('estBar')) return;
  const on = Store.estaActivo(estado), hora = t => new Date(t).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' });
  $('estBar').classList.toggle('on', on); $('estBar').classList.toggle('off', !on);
  $('estTxt').textContent = on ? 'JUEGO ACTIVO' : 'JUEGO INACTIVO';
  $('estSub').textContent = on ? 'Se cierra solo a las ' + hora(estado.hasta) + ', también para quien esté corriendo. Si necesitas más tiempo, reinicia los 45 minutos.'
    : (estado.activo && estado.hasta ? 'Se cerró solo (' + hora(estado.hasta) + '). ' : '') + 'Nadie puede empezar ni retomar una carrera, aunque tenga el enlace. A quien estaba corriendo se le detiene la carrera y su avance queda guardado. Solo entra quien tenga tu permiso de DEJAR TERMINAR. Esto no afecta a las tareas: ellas siguen su propio plazo.';
  $('estOn').textContent = on ? 'REINICIAR LOS 45 MIN' : 'ACTIVAR 45 MIN';
}
async function cargarEstado() { try { estado = await Store.getEstado(); pintarEstado(); } catch (e) { $('estTxt').textContent = 'No se pudo leer el estado del juego'; } }
async function cambiarEstado(activo) {
  try { estado = await Store.activarJuego(activo); pintarEstado(); toastT(activo ? 'Juego activado por 45 minutos.' : 'Juego desactivado.'); }
  catch (e) { toastT('No se pudo cambiar el estado: ' + e.message); }
}
enlazarLibreta($('lnkLibreta'), true);
if ($('estBar')) {
  $('estOn').addEventListener('click', () => cambiarEstado(true));
  $('estOff').addEventListener('click', () => cambiarEstado(false));
  setInterval(pintarEstado, 20000);
}

function showPanel() {
  if (!sampleMode) cargarEstado();
  if ($('btnLogout')) $('btnLogout').hidden = sampleMode;
  $('teacherLogin').hidden = true;
  $('teacherPanel').hidden = false;
  renderExamOptions();
  load();
  if (!sampleMode) refreshBanks().then(abrirEnSala);
}
/* Si hay una sala en línea reciente y el panel no se abrió con ?ada=, NOTAS muestra la evaluación de esa sala
   (antes abría el tema en juego o el banco original y parecía que las notas de la sala no habían llegado). */
let salaVista = false, conNotas = null;   /* conNotas: claves de evaluaciones con alguna nota */
const tieneNotas = id => !conNotas || conNotas.includes(Store.fbKey(id));
async function abrirEnSala() {
  try { conNotas = await Store.examsWithGrades(); renderExamOptions(); } catch (e) { conNotas = null; }
  if (salaVista || new URLSearchParams(location.search).get('ada')) return;
  salaVista = true;
  let v = null; try { v = await getSala(); } catch (e) {}
  const existe = id => id === EXAM_ID || banks.some(b => RESULT_PREFIX + b.code === id);
  if (v && v.ada && Math.abs(Date.now() - Number(v.latido || 0)) < 6 * 3600e3) {
    const id = v.ada === 'original' ? EXAM_ID : RESULT_PREFIX + v.ada;
    if (id !== examId && existe(id)) { examId = id; $('teacherFilter').value = ''; renderExamOptions(); load(); toastT('Mostrando las notas de la sala en línea' + (v.curso ? ' (' + v.curso + ')' : '')); }
    return;
  }
  /* Sin sala: si la evaluación que se abrió no tiene notas, se muestra la que tenga la nota más reciente */
  if (!conNotas || tieneNotas(examId)) return;
  const ids = [EXAM_ID].concat(banks.map(b => RESULT_PREFIX + b.code)).filter(id => tieneNotas(id));
  let mejor = null, t = '';
  await Promise.all(ids.map(async id => { try { (await Store.listResults(id)).filter(isCompletedRow).forEach(r => { const ts = String(r.timestamp || ''); if (ts > t) { t = ts; mejor = id; } }); } catch (e) {} }));
  if (!mejor || mejor === examId) return;
  examId = mejor; $('teacherFilter').value = ''; renderExamOptions(); load();
  toastT('Mostrando la evaluación con las notas más recientes');
}

export function openTeacher(opts = {}) {
  lastFocus = document.activeElement;
  const m = $('modal-teacher');
  m.hidden = false;
  requestAnimationFrame(() => m.classList.add('open'));
  if (opts.sampleRows) { sampleMode = true; authenticated = true; allRows = opts.sampleRows.slice(); }
  if (authenticated) showPanel();
  else if (!opts.sampleRows) puerta({ caja: $('teacherLogin'), entrar: () => { authenticated = true; showPanel(); }, conClave: async () => { if (!await restoreSession()) showLogin(); } });
  else showLogin();
}
function showLogin() {
  {
    $('teacherLogin').hidden = false; $('teacherPanel').hidden = true;
    $('teacherKeyError').classList.remove('show');
    $('teacherKeyInput').value = '';
    setTimeout(() => $('teacherKeyInput').focus(), 50);
  }
}
export function closeTeacher() {
  if (document.body.classList.contains('docente-page')) { window.close(); return; }   /* ventana aparte */
  const m = $('modal-teacher');
  m.classList.remove('open');
  m.hidden = true;
  if (lastFocus && lastFocus.focus) try { lastFocus.focus(); } catch (e) {}
}
export function isTeacherOpen() { return !$('modal-teacher').hidden; }

/* ── Clave: se compara la huella SHA-256 (la del servidor, si el docente la cambió; si no, la de config.js) ── */
const SESSION_KEY = 'kart_docente_sesion';
async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function currentHash() {
  try { return (await Store.getTeacherHash()) || TEACHER_KEY_HASH; } catch (e) { return TEACHER_KEY_HASH; }
}
async function validateKey() {
  const key = $('teacherKeyInput').value.trim();
  const err = $('teacherKeyError');
  if (!key) return;
  const [h, good] = await Promise.all([sha256(key), currentHash()]);
  if (h !== good) { err.textContent = 'Clave incorrecta.'; err.classList.add('show'); $('teacherKeyInput').select(); return; }
  err.classList.remove('show');
  try { sessionStorage.setItem(SESSION_KEY, key); } catch (e) {}   /* la clave escrita (no la huella pública): solo vive en esta pestaña */
  authenticated = true;
  showPanel();
}
async function restoreSession() {
  let key = null; try { key = sessionStorage.getItem(SESSION_KEY); } catch (e) {}
  if (key && (await sha256(key)) === await currentHash()) { authenticated = true; showPanel(); return true; }
  return false;
}
async function logout() {
  try { sessionStorage.removeItem(SESSION_KEY); } catch (e) {}
  await salirGoogle();
  authenticated = false; location.reload();
}
async function changeKey() {
  const a = $('newKey1').value.trim(), b = $('newKey2').value.trim(), msg = $('keyMsg');
  if (a.length < 6) { msg.className = 't-bad'; msg.textContent = 'La clave nueva debe tener al menos 6 caracteres.'; return; }
  if (a !== b) { msg.className = 't-bad'; msg.textContent = 'Las dos claves no coinciden.'; return; }
  if (sampleMode) { msg.className = 't-good'; msg.textContent = '✔ (modo de muestra) Clave cambiada.'; return; }
  try {
    const h = await sha256(a);
    await Store.saveTeacherHash(h);
    try { sessionStorage.setItem(SESSION_KEY, a); } catch (e) {}
    $('newKey1').value = $('newKey2').value = '';
    msg.className = 't-good'; msg.textContent = '✔ Clave cambiada. Desde ahora el panel solo se abre con la clave nueva.';
  } catch (e) { msg.className = 't-bad'; msg.textContent = 'No se pudo guardar la clave (' + e.message + ').'; }
}

/* Borra exactamente las notas que se ven (todas o las del curso filtrado) */
function clearAll() {
  const rows = filteredRows();
  if (!rows.length) return;
  armButton($('btnClearAll'), () => {
    if (sampleMode) { allRows = allRows.filter(r => !rows.includes(r)); refresh(); return; }
    const p = $('teacherFilter').value ? Store.deleteResults(examId, rows.map(r => r.id)) : Store.deleteAllResults(examId);
    p.then(load).catch(load);
  }, clearLabel());
}
/* Borra las notas de todas las evaluaciones de golpe (pide escribir BORRAR) */
async function clearEvery() {
  const btn = $('btnClearEvery');
  if (sampleMode) { allRows = []; refresh(); return; }
  btn.disabled = true;
  try {
    const n = await Store.countEveryResult();
    if (!n) { toastT('No hay notas guardadas en ninguna evaluación.'); return; }
    const ok = prompt('Se borrarán ' + n + ' nota' + (n === 1 ? '' : 's') + ' de TODAS las evaluaciones y cursos. Quedarán 30 días en la papelera de LIBRETA Y RESPALDO.\n\nExporta antes el Excel si lo necesitas. Para confirmar, escribe BORRAR:');
    if ((ok || '').trim().toUpperCase() !== 'BORRAR') { toastT('No se borró nada.'); return; }
    await Store.deleteEveryResult();
    toastT('✔ Se borraron ' + n + ' notas de todas las evaluaciones.');
    load();
  } catch (e) { toastT('No se pudieron borrar las notas (' + e.message + ')'); }
  finally { btn.disabled = false; }
}
function clearLabel() {
  const n = filteredRows().length, f = $('teacherFilter').value;
  return 'BORRAR ' + n + ' NOTA' + (n === 1 ? '' : 'S') + (f ? ' DE ' + f : '');
}

function exportCSV() {
  const rows = filteredRows();
  if (!rows.length) { $('teacherCount').textContent = 'No hay notas para exportar.'; return; }
  const blob = new Blob([toCSV(rows)], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const f = $('teacherFilter').value;
  a.download = 'notas_' + (examId === EXAM_ID ? 'kart_1bgu' : examId) + (f ? '_' + f.replace(/\s+/g, '_') : '') + '.csv';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ══════════ Excel por curso (para pasar notas a Idukay) ══════════
   Hoja «Resumen» + una hoja por paralelo con la lista COMPLETA del curso en orden
   alfabético: quien no jugó queda con la nota vacía y «Sin intento». */
function examInfo() {
  if (examId === EXAM_ID) return { title: 'Banco original · Introducción a la Economía', level: '1BGU', file: 'kart_banco_original' };
  const code = examId.slice(RESULT_PREFIX.length), b = banks.find(x => x.code === code);
  return { title: b ? b.title : code, cursos: b && b.tarea ? b.tarea.cursos : null, tarea: (b && b.tarea) || null, level: (b && b.level) || (EXAM.examId === examId ? EXAM.level : ''), file: 'kart_' + code };
}
async function exportXLSX() {
  const btn = $('btnExportXlsx'), label = btn.textContent;
  btn.disabled = true; btn.textContent = 'GENERANDO…';
  try {
    const XLSX = await import('../vendor/xlsx.mjs');
    const info = examInfo(), f = $('teacherFilter').value;
    const per = ROSTER_INFO.period || '';
    const rowsP = allRows.filter(r => !per || !(r.answers && r.answers.periodo) || r.answers.periodo === per);   /* notas de otro periodo, fuera */
    const byKey = new Map();
    rowsP.forEach(r => {   /* si hubiera dos filas del mismo estudiante, gana la más reciente */
      const k = Store.studentKey(r), prev = byKey.get(k);
      if (!prev || String(r.timestamp) > String(prev.timestamp)) byKey.set(k, r);
    });
    const rowCourses = [...new Set(rowsP.map(r => r.course || '1BGU'))];
    let courses = Object.keys(ROSTER).filter(c => info.cursos ? info.cursos.includes(c) : info.level ? c.indexOf(info.level) === 0 : rowCourses.includes(c));
    rowCourses.forEach(c => { if (!courses.includes(c)) courses.push(c); });
    if (f) courses = courses.filter(c => c === f);
    courses.sort();
    const wb = XLSX.utils.book_new(), resumen = [], used = new Set(), esTarea = /-tarea-/.test(examId), mas = esTarea ? ['Descuento'] : [];
    const fecha = r => r && r.timestamp ? new Date(r.timestamp).toLocaleString('es-EC') : '';
    const place = new Map(rankRows([...byKey.values()]).map(x => [x.row, x.pos]));
    const tiempos = r => r ? [fmtMs(raceTimeMs(r)), fmtMs(bestLapMs(r)), place.get(r) || ''] : ['', '', ''];
    courses.forEach(course => {
      const lista = (ROSTER[course] || []).map(full => { const p = L_parse(full); return { lastname: p.lastname, name: p.name }; }).filter(s => !info.tarea || toca(info.tarea, course, Store.studentKey({ course, student_lastname: s.lastname, student_name: s.name })));
      /* estudiantes que jugaron pero no están en la lista del curso: al final */
      rowsP.filter(r => (r.course || '1BGU') === course).forEach(r => {
        if (!lista.some(s => Store.studentKey({ course, student_lastname: s.lastname, student_name: s.name }) === Store.studentKey(r)))
          lista.push({ lastname: r.student_lastname || '', name: r.student_name || '', extra: true });
      });
      const aoa = [['Nº', 'Apellidos', 'Nombres', 'Nota /10', 'Correctas', 'Preguntas', 'Estado', 'Fecha', 'Tiempo total', 'Mejor vuelta', 'Lugar ranking', 'Intento 1', 'Intento 2', 'Correctas 2', 'Salidas', 'Tiempo fuera', 'Salidas con pregunta abierta'].concat(mas)];
      lista.forEach((s, i) => {
        const k = Store.studentKey({ course, student_lastname: s.lastname, student_name: s.name }), r = byKey.get(k);
        if (r) used.add(k);
        const row = [i + 1, s.lastname, s.name, r ? I.notaFinal(r) : '', r ? (r.score || 0) : '', r ? (r.total || 0) : '',
          r ? 'Completado' : 'Sin intento', fecha(r)].concat(tiempos(r), r ? [I.nota1(r), r.intento2 ? I.nota2(r) : '', r.intento2 ? r.intento2.score || 0 : ''] : ['', '', ''], salidasExcel(r), esTarea ? [r ? -(I.restado(r) + I.restado(r.intento2)) || 0 : ''] : []);
        aoa.push(row);
        resumen.push([course].concat(row.slice(1)));
      });
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws['!cols'] = [{ wch: 4 }, { wch: 26 }, { wch: 24 }, { wch: 9 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 20 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 12 }];
      for (let i = 1; i < aoa.length; i++) for (const k of [3, 11, 12]) { const c = ws[XLSX.utils.encode_cell({ r: i, c: k })]; if (c && c.t === 'n') c.z = '0.00'; }
      XLSX.utils.book_append_sheet(wb, ws, course.slice(0, 31));
    });
    const head = [['Super Economía Kart · ' + info.title], ['Exportado: ' + new Date().toLocaleString('es-EC') + (f ? ' · ' + f : '') + (per ? ' · Periodo ' + per : '')], [],
      ['Curso', 'Apellidos', 'Nombres', 'Nota /10', 'Correctas', 'Preguntas', 'Estado', 'Fecha', 'Tiempo total', 'Mejor vuelta', 'Lugar ranking', 'Intento 1', 'Intento 2', 'Correctas 2', 'Salidas', 'Tiempo fuera', 'Salidas con pregunta abierta'].concat(mas)];
    const wsR = XLSX.utils.aoa_to_sheet(head.concat(resumen));
    wsR['!cols'] = [{ wch: 9 }, { wch: 26 }, { wch: 24 }, { wch: 9 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 20 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 12 }];
    for (let i = head.length; i < head.length + resumen.length; i++) for (const k of [3, 11, 12]) { const c = wsR[XLSX.utils.encode_cell({ r: i, c: k })]; if (c && c.t === 'n') c.z = '0.00'; }
    XLSX.utils.book_append_sheet(wb, wsR, 'Resumen');
    const ia = itemAnalysis([...byKey.values()].filter(r => !f || (r.course || '1BGU') === f));
    if (ia.length) {
      const wsI = XLSX.utils.aoa_to_sheet([['Nº', 'Pregunta', '% aciertos', 'Aciertos', 'Respondieron', 'Respuesta correcta', 'Error más común', 'Veces']]
        .concat(ia.map((x, i) => [i + 1, x.question, x.pct, x.ok, x.n, x.correctText, x.topWrong || '', x.topWrongN || ''])));
      wsI['!cols'] = [{ wch: 4 }, { wch: 70 }, { wch: 10 }, { wch: 9 }, { wch: 12 }, { wch: 40 }, { wch: 40 }, { wch: 7 }];
      XLSX.utils.book_append_sheet(wb, wsI, 'Por pregunta');
    }
    wb.SheetNames.splice(wb.SheetNames.indexOf('Resumen'), 1); wb.SheetNames.unshift('Resumen');   /* «Resumen» primero */
    const done = resumen.filter(r => r[6] === 'Completado').length;
    XLSX.writeFile(wb, 'notas_' + info.file + (f ? '_' + f.replace(/\s+/g, '_') : '') + '.xlsx');
    $('teacherCount').textContent = 'Excel listo: ' + done + ' con nota de ' + resumen.length + ' estudiantes.';
  } catch (e) {
    console.warn('[excel]', e);
    $('teacherCount').textContent = 'No se pudo generar el Excel (' + e.message + ').';
  } finally { btn.disabled = false; btn.textContent = label; }
}
/* Suma de los dos intentos; vacío si la nota es anterior a este registro */
function salidasExcel(r) {
  const l = r ? [r.answers && r.answers.salidas, r.intento2 && r.intento2.answers && r.intento2.answers.salidas].filter(Boolean).map(leerSalidas) : [];
  return l.length ? [l.reduce((n, x) => n + x.n, 0), fmtFuera(l.reduce((n, x) => n + x.ms, 0)), l.reduce((n, x) => n + x.p, 0)] : ['', '', ''];
}
function L_parse(full) {
  const s = String(full).trim(), i = s.indexOf(',');
  return i > 0 ? { lastname: s.slice(0, i).trim(), name: s.slice(i + 1).trim() } : { lastname: s, name: '' };
}

/* ══════════ NÓMINAS por periodo lectivo ══════════ */
let periods = [], activePeriod = null, nomParsed = null;
function nomCourse() { return courseName($('nomLevel').value, $('nomPar').value); }
function nomInvalidate() { nomParsed = null; $('btnNomSave').disabled = true; }
function renderNomNow() {
  const p = periods.find(x => x.key === activePeriod);
  $('nomNow').innerHTML = p
    ? 'Periodo en uso en el juego: <b>' + escapeHtml(p.label) + '</b> · ' + p.courses.length + ' curso(s), ' + p.courses.reduce((s, c) => s + c.students.length, 0) + ' estudiantes'
    : 'El juego usa las <b>listas incluidas</b> (' + Object.keys(ROSTER_BUILTIN).join(', ') + '). Carga las nóminas de un periodo y pulsa <b>USAR ESTE PERIODO</b>.';
}
function renderNomList() {
  const box = $('nomList');
  $('nomPeriodList').innerHTML = periods.map(p => '<option value="' + escapeHtml(p.label) + '">').join('');
  if (!periods.length) {
    box.innerHTML = '<p class="t-help">Todavía no hay nóminas guardadas. <button class="mk-btn mk-blue mk-xs" id="btnNomSeed">COPIAR LAS LISTAS INCLUIDAS A UN PERIODO</button></p>';
    $('btnNomSeed').addEventListener('click', seedPeriod);
    return;
  }
  box.innerHTML = periods.map(p => {
    const on = p.key === activePeriod;
    return '<div class="nm-period' + (on ? ' on' : '') + '"><div class="nm-ph"><b>' + escapeHtml(p.label) + '</b>' + (on ? '<span class="nm-badge">EN USO</span>' : '') +
      '<span class="nm-sp"></span>' +
      (on ? '<button class="mk-btn mk-blue mk-xs" data-nom-off="1">VOLVER A LAS LISTAS INCLUIDAS</button>' : '<button class="mk-btn mk-green mk-xs" data-nom-use="' + escapeHtml(p.key) + '">USAR ESTE PERIODO</button>') +
      '<button class="mk-btn mk-red mk-xs" data-nom-delp="' + escapeHtml(p.key) + '">BORRAR PERIODO</button></div>' +
      (p.courses.length ? '<table class="nm-t"><tbody>' + p.courses.map(c =>
        '<tr><td><b>' + escapeHtml(c.course) + '</b></td><td>' + c.students.length + ' estudiantes</td>' +
        '<td class="nm-act"><button class="link-btn" data-nom-edit="' + escapeHtml(p.key) + '|' + escapeHtml(c.course) + '">ver / editar</button> · ' +
        '<button class="link-btn nm-del" data-nom-delc="' + escapeHtml(p.key) + '|' + escapeHtml(c.course) + '">borrar</button></td></tr>').join('') + '</tbody></table>'
        : '<p class="t-help">Sin cursos.</p>') + '</div>';
  }).join('');
  box.querySelectorAll('[data-nom-use]').forEach(b => b.addEventListener('click', () => usePeriod(b.dataset.nomUse)));
  box.querySelectorAll('[data-nom-off]').forEach(b => b.addEventListener('click', () => usePeriod(null)));
  box.querySelectorAll('[data-nom-delp]').forEach(b => b.addEventListener('click', () => armButton(b, () => delPeriod(b.dataset.nomDelp), 'BORRAR PERIODO')));
  box.querySelectorAll('[data-nom-delc]').forEach(b => b.addEventListener('click', () => armButton(b, () => { const [k, c] = b.dataset.nomDelc.split('|'); delCourse(k, c); }, 'borrar')));
  box.querySelectorAll('[data-nom-edit]').forEach(b => b.addEventListener('click', () => { const [k, c] = b.dataset.nomEdit.split('|'); editCourse(k, c); }));
}
function refreshPeriods() {
  if (sampleMode) { renderNomNow(); renderNomList(); return Promise.resolve(); }
  return Promise.all([Store.listPeriods(), Store.getActivePeriod()]).then(([ps, a]) => {
    periods = ps; activePeriod = a;
    if (!$('nomPeriod').value) $('nomPeriod').value = (periods.find(p => p.key === a) || periods[0] || { label: defaultPeriod() }).label;
    renderNomNow(); renderNomList();
  }).catch(e => { $('nomNow').textContent = 'No se pudieron leer las nóminas (' + e.message + ').'; });
}
function defaultPeriod() { const d = new Date(), y = d.getFullYear(); return d.getMonth() >= 3 ? y + '-' + (y + 1) : (y - 1) + '-' + y; }
async function applyActiveRoster() {   /* el Excel y la lista del panel usan el periodo nuevo sin recargar */
  const p = periods.find(x => x.key === activePeriod);
  if (!p) { ROSTER = ROSTER_BUILTIN; Object.assign(ROSTER_INFO, { source: 'builtin', period: '', periodKey: '' }); renderActiveCourse(); return; }
  const r = {}; p.courses.forEach(c => { if (c.students.length) r[c.course] = c.students.slice(); });
  ROSTER = r; Object.assign(ROSTER_INFO, { source: 'server', period: p.label, periodKey: p.key });
  renderActiveCourse();
}
async function usePeriod(key) {
  try {
    if (!sampleMode) await Store.setActivePeriod(key);
    activePeriod = key; await applyActiveRoster();
    renderNomNow(); renderNomList();
    toastT(key ? '✔ El juego usa ahora las nóminas de ' + (periods.find(p => p.key === key) || {}).label : '✔ El juego usa las listas incluidas');
  } catch (e) { toastT('No se pudo cambiar el periodo (' + e.message + ')'); }
}
async function delPeriod(key) {
  try {
    if (key === activePeriod) { await Store.setActivePeriod(null); activePeriod = null; }
    await Store.deletePeriod(key); await refreshPeriods(); await applyActiveRoster();
    toastT('✔ Periodo borrado');
  } catch (e) { toastT('No se pudo borrar (' + e.message + ')'); }
}
async function delCourse(key, course) {
  try { await Store.deleteCourseRoster(key, course); await refreshPeriods(); await applyActiveRoster(); toastT('✔ Nómina de ' + course + ' borrada'); }
  catch (e) { toastT('No se pudo borrar (' + e.message + ')'); }
}
function editCourse(key, course) {
  const p = periods.find(x => x.key === key), c = p && p.courses.find(x => x.course === course);
  if (!c) return;
  $('nomPeriod').value = p.label;
  const m = course.match(/^(\dBGU)(?:\s+(\S+))?$/);
  if (m) { $('nomLevel').value = m[1]; $('nomPar').value = m[2] || ''; }
  $('nomText').value = c.students.join('\n');
  checkNomina();
  $('nomText').scrollIntoView({ behavior: 'smooth', block: 'center' });
}
async function seedPeriod() {
  const label = ($('nomPeriod').value || defaultPeriod()).trim(), key = periodKey(label);
  try {
    for (const [course, students] of Object.entries(ROSTER_BUILTIN)) await Store.saveCourseRoster(key, label, course, students);
    await refreshPeriods();
    toastT('✔ Listas copiadas a ' + label + '. Revisa y pulsa USAR ESTE PERIODO.');
  } catch (e) { toastT('No se pudo copiar (' + e.message + ')'); }
}
function checkNomina() {
  nomInvalidate();
  const label = $('nomPeriod').value.trim(), course = nomCourse();
  const { students, skipped, dupes } = parseRosterText($('nomText').value);
  const out = [];
  if (!label) out.push('<p class="t-bad">Escribe el periodo lectivo (por ejemplo 2026-2027).</p>');
  if (!students.length) out.push('<p class="t-bad">No encontré nombres. Pega la lista o sube el archivo.</p>');
  if (dupes.length) out.push('<p class="t-warn">Nombres repetidos que se omiten: ' + dupes.map(d => escapeHtml(d.full)).join('; ') + '. Si son dos estudiantes distintos, agrega el segundo nombre a uno de ellos.</p>');
  if (skipped.length) out.push('<p class="t-help">Líneas ignoradas: ' + skipped.slice(0, 8).map(s => 'línea ' + s.line + ' (' + escapeHtml(s.why) + ')').join(', ') + (skipped.length > 8 ? '…' : '') + '</p>');
  if (students.length) {
    const p = periods.find(x => x.key === periodKey(label)), prev = p && p.courses.find(c => c.course === course);
    out.push('<p class="t-good"><b>' + students.length + ' estudiantes</b> para <b>' + escapeHtml(course) + '</b> · periodo <b>' + escapeHtml(label) + '</b>. Revisa que apellidos y nombres estén bien separados:</p>' +
      '<div class="nm-prev"><table class="nm-t"><thead><tr><th>Nº</th><th>Apellidos</th><th>Nombres</th></tr></thead><tbody>' +
      students.map((s, i) => { const k = s.indexOf(','); return '<tr><td>' + (i + 1) + '</td><td>' + escapeHtml(k > 0 ? s.slice(0, k) : s) + '</td><td>' + escapeHtml(k > 0 ? s.slice(k + 1).trim() : '') + '</td></tr>'; }).join('') +
      '</tbody></table></div>' +
      (prev ? '<p class="t-warn">Ya hay una nómina de ' + escapeHtml(course) + ' en ' + escapeHtml(p.label) + ' (' + prev.students.length + ' estudiantes). Si guardas, se reemplaza.</p>' : '') +
      '<p class="t-help">Si un nombre quedó mal separado, escríbelo como <b>APELLIDOS, NOMBRES</b> (con coma) y vuelve a revisar.</p>');
  }
  $('nomReport').innerHTML = out.join('');
  if (label && students.length) { nomParsed = { label, key: periodKey(label), course, students }; $('btnNomSave').disabled = false; }
}
async function saveNomina() {
  if (!nomParsed) return;
  const p = nomParsed, btn = $('btnNomSave');
  btn.disabled = true; btn.textContent = 'GUARDANDO…';
  try {
    if (!sampleMode) await Store.saveCourseRoster(p.key, p.label, p.course, p.students);
    await refreshPeriods(); await applyActiveRoster();
    const inUse = p.key === activePeriod;
    $('nomReport').innerHTML = '<p class="t-good"><b>✔ Nómina guardada:</b> ' + escapeHtml(p.course) + ' · ' + escapeHtml(p.label) + ' · ' + p.students.length + ' estudiantes.' +
      (inUse ? ' Ya aparece en el juego.' : ' Este periodo <b>no está en uso</b>: cuando termines de cargar todos los cursos, pulsa <b>USAR ESTE PERIODO</b>.') + '</p>';
    $('nomText').value = ''; $('nomFile').value = ''; nomParsed = null;
  } catch (e) { $('nomReport').insertAdjacentHTML('beforeend', '<p class="t-bad">No se pudo guardar (' + escapeHtml(e.message) + ').</p>'); }
  btn.textContent = 'GUARDAR NÓMINA'; btn.disabled = !nomParsed;
}
async function readRosterFile(f) {
  if (/\.xlsx?$/i.test(f.name)) {
    const XLSX = await import('../vendor/xlsx.mjs');
    const wb = XLSX.read(await f.arrayBuffer());
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
    return rows.map(r => r.map(c => String(c).trim()).filter(Boolean).join('\t')).filter(Boolean).join('\n');
  }
  return readFileSmart(f);
}
function initNominas() {
  ['nomPeriod', 'nomLevel', 'nomPar', 'nomText'].forEach(id => $(id).addEventListener(id === 'nomText' || id === 'nomPeriod' ? 'input' : 'change', nomInvalidate));
  $('nomFile').addEventListener('change', function () {
    const f = this.files && this.files[0]; if (!f) return;
    readRosterFile(f).then(t => { $('nomText').value = t; checkNomina(); })
      .catch(e => { $('nomReport').innerHTML = '<p class="t-bad">No se pudo leer el archivo (' + escapeHtml(e.message) + ').</p>'; });
  });
  $('btnNomCheck').addEventListener('click', checkNomina);
  $('btnNomSave').addEventListener('click', saveNomina);
}

export function initTeacher() {
  if (new URLSearchParams(location.search).get('shot') == null) cuidarSala();   /* cierra la sala que quedó olvidada */
  if ($('teacherTrigger')) $('teacherTrigger').addEventListener('click', () => openTeacher());
  if ($('btnLogout')) $('btnLogout').addEventListener('click', logout);
  if ($('btnChangeKey')) $('btnChangeKey').addEventListener('click', changeKey);
  $('btnCloseTeacher').addEventListener('click', closeTeacher);
  $('btnValidateKey').addEventListener('click', validateKey);
  $('teacherKeyInput').addEventListener('keydown', e => { if (e.key === 'Enter') validateKey(); });
  $('btnExport').addEventListener('click', exportCSV);
  if ($('btnExportXlsx')) $('btnExportXlsx').addEventListener('click', exportXLSX);
  $('btnClearAll').addEventListener('click', clearAll);
  if ($('btnClearEvery')) $('btnClearEvery').addEventListener('click', clearEvery);
  $('btnReloadTeacher').addEventListener('click', load);
  $('teacherFilter').addEventListener('change', () => { renderTable(); updateClearBtn(); renderFaltan(); });
  if ($('btnIdukay')) idukay = iniciarIdukay({ boton: $('btnIdukay'), archivo: $('iduFile'), caja: $('iduBox'), cursos: listasCurso, evaluacion: () => examInfo().title, evalId: () => examId, fmt: I.fmtNota, avisar: toastT, recargar: revisarNuevas });
  initAiken();
  initSettings();
  $('modal-teacher').addEventListener('click', function (e) { if (e.target === this) closeTeacher(); });
}

/* ══════════ Evaluaciones (banco original + ADAs subidas) ══════════ */
function examLabel(b) { return (b.level ? b.level + ' · ' : '') + (b.title || b.code) + (b.tarea ? ' · ' + b.tarea.cursos.join(', ') + ' · cierra ' + fmtFecha(b.tarea.fin) : ''); }
/* ─── Tema en juego (lo que abre el enlace general) ─── */
let activeCode = null;          /* null = banco original */
function activeLabel() {
  if (!activeCode) return 'Banco original · 1BGU · Introducción a la Economía';
  const b = banks.find(x => x.code === activeCode);
  return b ? examLabel(b) : activeCode + ' (no encontrado)';
}
function renderActive() {
  if (!$('activeName')) return;
  $('activeName').textContent = activeLabel();
  const sel = selectedCode() || null;
  const btn = $('btnSetActive');
  btn.disabled = sel === activeCode || !!tareaDe(sel); if ($('btnSala')) $('btnSala').disabled = !!tareaDe(sel);   /* una tarea no se juega en clase */
  btn.textContent = sel === activeCode ? '⭐ ESTE ES EL TEMA EN JUEGO' : '⭐ PONER COMO TEMA EN JUEGO';
}
function loadActive() {
  if (sampleMode) { renderActive(); return Promise.resolve(); }
  return Store.getActive().then(c => { activeCode = c; renderExamOptions(); }).catch(() => { $('activeName').textContent = 'no se pudo leer'; });
}
async function setActive(code) {
  const btn = $('btnSetActive'); btn.disabled = true; btn.textContent = 'GUARDANDO…';
  try {
    if (!sampleMode) await Store.saveActive(code || null);
    activeCode = code || null; renderExamOptions();
    toastT('✔ Tema en juego: ' + activeLabel());
  } catch (e) { toastT('No se pudo cambiar el tema (' + e.message + ')'); renderActive(); }
}
/* ─── Curso habilitado: el único curso que aparece en el juego ─── */
let activeCourse = null;         /* null = todos los cursos */
function renderActiveCourse() {
  const sel = $('activeCourse'); if (!sel) return;
  const list = Object.keys(ROSTER).sort();
  if (activeCourse && !list.includes(activeCourse)) list.push(activeCourse);
  sel.innerHTML = '<option value="">Todos los cursos</option>' +
    list.map(c => '<option value="' + escapeHtml(c) + '">' + escapeHtml(c) + (ROSTER[c] ? ' (' + ROSTER[c].length + ')' : ' (sin nómina)') + '</option>').join('');
  sel.value = activeCourse || '';
}
function loadActiveCourse() {
  if (sampleMode) { renderActiveCourse(); return Promise.resolve(); }
  return Store.getActiveCourse().then(c => { activeCourse = c; renderActiveCourse(); }).catch(() => renderActiveCourse());
}
async function setActiveCourse(course) {
  const sel = $('activeCourse'); sel.disabled = true;
  try {
    if (!sampleMode) await Store.saveActiveCourse(course || null);
    activeCourse = course || null;
    toastT(activeCourse ? '✔ Solo aparece el curso ' + activeCourse : '✔ Aparecen todos los cursos');
  } catch (e) { toastT('No se pudo cambiar el curso (' + e.message + ')'); }
  sel.disabled = false; renderActiveCourse();
}
function toastT(msg) { const t = $('toast'); if (!t) return; t.textContent = msg; t.classList.add('show'); clearTimeout(toastT.h); toastT.h = setTimeout(() => t.classList.remove('show'), 2600); }
const deletedCodes = new Set();   /* ADAs borradas en esta sesión: no se vuelven a listar aunque el enlace las nombre */
function renderExamOptions() {
  const sel = $('teacherExam');
  const opts = [{ id: EXAM_ID, label: (activeCode ? '' : '⭐ ') + 'Banco original · 1BGU · Introducción a la Economía (20 preguntas)' }]
    .concat(banks.map(b => ({ id: RESULT_PREFIX + b.code, label: (b.code === activeCode ? '⭐ ' : '') + examLabel(b) + (b.tarea ? '' : ' (' + b.total + ' preguntas)'), code: b.code })));
  if (EXAM.custom && !EXAM.blocked && !deletedCodes.has(EXAM.code) && !opts.some(o => o.id === EXAM.examId)) opts.push({ id: EXAM.examId, label: examLabel(EXAM), code: EXAM.code });
  sel.innerHTML = opts.map(o => '<option value="' + escapeHtml(o.id) + '"' + (o.code ? ' data-code="' + escapeHtml(o.code) + '"' : '') + '>' + escapeHtml(o.label) + (conNotas && tieneNotas(o.id) ? ' · CON NOTAS' : '') + '</option>').join('');
  sel.value = examId;
  if (sel.value !== examId) { examId = sel.value; }
  const op = sel.options[sel.selectedIndex];
  $('btnCopyExamLink').hidden = !(op && op.dataset.code);
  renderActive();
}
function refreshBanks() {
  return Promise.all([listBanks(), sampleMode ? [] : Store.listTareas().catch(() => banks.filter(b => b.tarea).map(b => b.tarea))]).then(([b, ts]) => { banks = b.concat(ts.map(t => ({ code: t.id, title: 'Tarea · ' + t.titulo, level: t.nivel, total: t.total, tarea: t }))); renderExamOptions(); loadSettingsUI(); return Promise.all([loadActive(), loadActiveCourse()]); }).catch(() => {});
}
function copyText(text, btn) {
  const done = () => { const t = btn.textContent; btn.textContent = '¡COPIADO!'; setTimeout(() => { btn.textContent = t; }, 1500); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
  else fallbackCopy(text, done);
}
function fallbackCopy(text, done) {
  const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); done(); } catch (e) {}
  ta.remove();
}

/* ══════════ Nueva ADA desde Aiken ══════════ */
let parsed = null;
function setTab(which) {
  if ($('estBar')) $('estBar').hidden = which === 'tareas';   /* las tareas no dependen de ACTIVAR 45 MIN */
  [['notas', 'tabNotas', 'paneNotas'], ['tareas', 'tabTareas', 'pTareas'], ['aiken', 'tabAiken', 'paneAiken'], ['nominas', 'tabNominas', 'paneNominas'], ['clave', 'tabClave', 'paneClave']].forEach(([k, t, p]) => {
    if (!$(t)) return;
    const on = k === which;
    $(p).hidden = !on; $(t).classList.toggle('active', on); $(t).setAttribute('aria-selected', String(on));
  });
}
function autoCode() {
  if ($('aikCode').dataset.touched === '1') return;
  const t = $('aikTitle').value.trim();
  $('aikCode').value = t ? slugify($('aikLevel').value + ' ' + t) : '';
}
function invalidate() { parsed = null; $('btnAikPublish').disabled = true; $('aikResult').hidden = true; }

function readFileSmart(file) {
  return file.arrayBuffer().then(buf => {
    let txt = new TextDecoder('utf-8').decode(buf);
    if (txt.indexOf('�') >= 0) { try { txt = new TextDecoder('windows-1252').decode(buf); } catch (e) {} }
    return txt;
  });
}

function checkAiken() {
  invalidate();
  const rep = $('aikReport');
  const title = $('aikTitle').value.trim();
  const code = slugify($('aikCode').value || ($('aikLevel').value + ' ' + title));
  const { questions, errors } = parseAiken($('aikText').value);
  const out = [];
  if (!title) out.push('<p class="t-bad">Escribe el nombre de la ADA.</p>');
  if (!code) out.push('<p class="t-bad">Escribe un código para el enlace.</p>');
  if (code === 'original') out.push('<p class="t-bad">El código «original» está reservado. Elige otro.</p>');
  if (!questions.length && !errors.length) out.push('<p class="t-bad">No hay preguntas. Sube el archivo .txt o pega el texto.</p>');
  if (errors.length) {
    out.push('<p class="t-bad"><b>' + errors.length + ' pregunta(s) con problemas</b> (corrígelas o bórralas y vuelve a revisar):</p><ul class="t-errs">' +
      errors.slice(0, 30).map(e => '<li>Pregunta ' + e.n + (e.line ? ' (línea ' + e.line + ')' : '') + ': ' + escapeHtml(e.msg) + (e.stem ? '<br><i>«' + escapeHtml(e.stem) + '…»</i>' : '') + '</li>').join('') +
      (errors.length > 30 ? '<li>… y ' + (errors.length - 30) + ' más.</li>' : '') + '</ul>');
  }
  if (questions.length) {
    const target = (code === selectedCode() && Number($('setQuestions').value)) || null;   /* ajuste ya guardado de esta ADA */
    const worlds = splitIntoWorlds(questions, target);
    const played = worlds.reduce((s, w) => s + w.draw, 0);
    const fixed = questions.filter(q => q.noShuffle).length;
    out.push('<p class="t-good"><b>' + questions.length + ' pregunta(s) válidas.</b> ' + worlds.length + ' pista(s): ' +
      worlds.map(w => 'P' + w.id + ' = preguntas ' + w.from + '–' + w.to + (w.draw < w.questions.length ? ' (' + w.draw + ' al azar)' : '')).join(' · ') +
      '. Cada estudiante responde <b>' + played + '</b>' + (target ? ' (según el ajuste «Preguntas por estudiante»)' : '') + '; la nota es sobre 10.' +
      (fixed ? ' ' + fixed + ' pregunta(s) con «todas/ninguna de las anteriores» mantienen el orden de sus opciones.' : '') + '</p>');
    if (banks.some(b => b.code === code)) out.push('<p class="t-warn">Ya existe una ADA con el código <b>' + escapeHtml(code) + '</b>. Si publicas, se reemplazan sus preguntas; las notas ya guardadas se conservan.</p>');
  }
  rep.innerHTML = out.join('');
  if (title && code && code !== 'original' && questions.length && !errors.length) {
    parsed = { title, code, level: LEVELS.includes($('aikLevel').value) ? $('aikLevel').value : '1BGU', questions };
    $('aikCode').value = code;
    $('btnAikPublish').disabled = false;
  }
}

async function publishAiken() {
  if (!parsed) return;
  const p = parsed, btn = $('btnAikPublish'), res = $('aikResult');
  btn.disabled = true; btn.textContent = 'PUBLICANDO…';
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || location.protocol === 'file:';
  const warnLocal = local ? '<p class="t-warn">Estás usando el juego desde este computador (' + escapeHtml(location.host || 'archivo local') + '). Para compartir con los estudiantes, crea el enlace desde la página publicada del juego.</p>' : '';
  let html = '';
  try {
    if (sampleMode) throw new Error('modo de muestra');
    await uploadBank(p);
    const link = shortLink(p.code);
    html = '<p class="t-good"><b>¡ADA publicada!</b> Comparte este enlace con ' + escapeHtml(p.level) + ' (Hyperclass, Moodle o WhatsApp):</p>' +
      '<div class="t-link"><input readonly value="' + escapeHtml(link) + '"><button class="mk-btn mk-blue mk-xs" data-copy="' + escapeHtml(link) + '">COPIAR</button>' +
      '<a class="mk-btn mk-green mk-xs" href="' + escapeHtml(link) + '" target="_blank" rel="noopener">PROBAR</a></div>' +
      '<p class="t-help">O, más fácil: <button class="mk-btn mk-green mk-xs" data-active="' + escapeHtml(p.code) + '">⭐ PONER COMO TEMA EN JUEGO</button> y los estudiantes solo abren el enlace general del juego.</p>' +
      '<p class="t-help">Las notas aparecen en la pestaña NOTAS al elegir «' + escapeHtml(p.level + ' · ' + p.title) + '».</p>';
    examId = RESULT_PREFIX + p.code;
    refreshBanks().then(load);
  } catch (e) {
    const link = await longLink(p);
    html = '<p class="t-warn">No se pudo guardar el banco en el servidor (' + escapeHtml(e.message) + '). Puedes usar este <b>enlace largo</b>, que lleva las preguntas dentro y no necesita servidor (' + link.length + ' caracteres):</p>' +
      '<div class="t-link"><input readonly value="' + escapeHtml(link) + '"><button class="mk-btn mk-blue mk-xs" data-copy="' + escapeHtml(link) + '">COPIAR</button>' +
      '<a class="mk-btn mk-green mk-xs" href="' + escapeHtml(link) + '" target="_blank" rel="noopener">PROBAR</a></div>';
  }
  res.innerHTML = warnLocal + html; res.hidden = false;
  res.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', () => copyText(b.dataset.copy, b)));
  res.querySelectorAll('[data-active]').forEach(b => b.addEventListener('click', () => { setActive(b.dataset.active).then(() => { b.textContent = '✔ TEMA EN JUEGO'; b.disabled = true; }); }));
  btn.textContent = 'PUBLICAR Y CREAR ENLACE'; btn.disabled = false;
}

function initAiken() {
  $('tabNotas').addEventListener('click', () => setTab('notas'));
  $('tabAiken').addEventListener('click', () => setTab('aiken'));
  pestTareas = iniciarTareas({ anclas: { pestana: '#tabNotas', panel: '#paneNotas', clase: 't-tab' }, bancos: () => banks.filter(b => !b.tarea).concat(ORIGINAL), tareas: () => banks.filter(b => b.tarea).map(b => b.tarea), nomina: () => ({ roster: ROSTER, clave: ROSTER_INFO.periodKey }), refrescar: refreshBanks,
    arm: armButton, copy: copyText, avisar: toastT, ver: id => { setTab('notas'); examId = RESULT_PREFIX + id; $('teacherFilter').value = ''; renderExamOptions(); load(); } });
  $('tabTareas').addEventListener('click', () => { setTab('tareas'); pestTareas.abrir(); });
  if ($('tabClave')) $('tabClave').addEventListener('click', () => setTab('clave'));
  if ($('tabNominas')) { $('tabNominas').addEventListener('click', () => { setTab('nominas'); refreshPeriods(); }); initNominas(); }
  $('teacherExam').addEventListener('change', function () {
    examId = this.value; $('teacherFilter').value = '';
    const op = this.options[this.selectedIndex]; $('btnCopyExamLink').hidden = !(op && op.dataset.code);
    renderActive();
    load();
  });
  if ($('btnSetActive')) $('btnSetActive').addEventListener('click', () => setActive(selectedCode()));
  if ($('activeCourse')) $('activeCourse').addEventListener('change', function () { setActiveCourse(this.value); });
  if ($('btnCopyGameLink')) $('btnCopyGameLink').addEventListener('click', function () {   /* con un curso habilitado, el enlace lo lleva: ?curso=2BGU */
    const c = $('activeCourse') && $('activeCourse').value;
    copyText(gameBaseUrl() + (c ? '?curso=' + encodeURIComponent(c.replace(/\s+/g, '-')) : ''), this);
  });
  if ($('btnLiveRanking')) $('btnLiveRanking').addEventListener('click', () => {
    const code = selectedCode(), q = new URLSearchParams();
    q.set('ada', code || 'original');
    const db = new URLSearchParams(location.search).get('db'); if (db) q.set('db', db);
    window.open(gameBaseUrl() + 'ranking.html' + (q.toString() ? '?' + q : ''), 'kart-ranking');   /* hereda la clave del docente */
  });
  if ($('btnSala')) $('btnSala').addEventListener('click', () => {
    const q = new URLSearchParams(); q.set('ada', selectedCode() || 'original');
    const db = new URLSearchParams(location.search).get('db'); if (db) q.set('db', db);
    window.open(gameBaseUrl() + 'sala.html?' + q, '_blank');
  });
  if ($('btnTestGame')) $('btnTestGame').addEventListener('click', () => {
    const code = selectedCode(), q = new URLSearchParams();
    q.set('ada', code || 'original');
    q.set('prueba', '1');
    const db = new URLSearchParams(location.search).get('db'); if (db) q.set('db', db);
    window.open(gameBaseUrl() + '?' + q.toString(), '_blank');   /* la nueva pestaña hereda la sesión del docente */
  });
  $('btnCopyExamLink').addEventListener('click', function () {
    const op = $('teacherExam').options[$('teacherExam').selectedIndex];
    if (op && op.dataset.code) copyText(shortLink(op.dataset.code), this);
  });
  $('aikTitle').addEventListener('input', () => { autoCode(); invalidate(); });
  $('aikLevel').addEventListener('change', () => { autoCode(); invalidate(); });
  $('aikCode').addEventListener('input', function () { this.dataset.touched = this.value ? '1' : '0'; invalidate(); });
  $('aikText').addEventListener('input', invalidate);
  $('aikFile').addEventListener('change', function () {
    const f = this.files && this.files[0]; if (!f) return;
    readFileSmart(f).then(t => {
      $('aikText').value = t;
      if (!$('aikTitle').value.trim()) { $('aikTitle').value = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '); autoCode(); }
      checkAiken();
    });
  });
  $('btnAikCheck').addEventListener('click', checkAiken);
  $('btnAikPublish').addEventListener('click', publishAiken);
}

/* ══════════ Ajustes de la evaluación y eliminar ADA ══════════ */
function selectedCode() { const op = $('teacherExam').options[$('teacherExam').selectedIndex]; return op && op.dataset.code ? op.dataset.code : ''; }
function loadSettingsUI() {
  $('btnDeleteExam').hidden = !selectedCode();
  $('setSaved').textContent = '';
  if (sampleMode) return;
  const code = selectedCode(), bank = banks.find(b => b.code === code);
  $('setQWrap').hidden = !code;
  $('setQuestions').max = String(Math.min(20, (bank && bank.total) || 20));
  $('setQuestions').placeholder = 'todas (' + Math.min(20, (bank && bank.total) || 20) + ')';
  $('setQuestions').disabled = $('btnEditBank').disabled = !!tareaDe(code);   /* la tarea tiene su propia copia del banco */
  $('btnEditBank').textContent = code ? 'EDITAR PREGUNTAS' : 'COPIAR COMO NUEVA ADA';
  const pedido = examId; elegidas = null; $('circSel').textContent = '';
  Promise.all([Store.getSettings(examId), leerLibres()]).then(([st]) => {
    if (pedido !== examId) return;
    elegidas = pistasDe(st.pistas, libres);
    $('setRanking').value = st.ranking === 'off' ? 'off' : 'puntos';
    $('setOpen').value = st.open === false ? '0' : '1';
    $('setLaps').value = String(st.laps || 3);
    $('setPowers').value = st.powers === false ? '0' : '1';
    $('setQuestions').value = st.questions ? String(st.questions) : '';
    pintarCircuitos();
  }).catch(() => { $('setSaved').textContent = 'No se pudieron leer los ajustes.'; });
}
function saveSettingsUI() {
  const st = { ranking: $('setRanking').value, open: $('setOpen').value === '1', laps: Number($('setLaps').value), powers: $('setPowers').value === '1', questions: Number($('setQuestions').value) || null, pistas: elegidas && !sonDeSiempre(elegidas) ? elegidas : null };
  if (sampleMode) { $('setSaved').textContent = '✔ Guardado'; return; }
  $('setSaved').textContent = 'Guardando…';
  Store.saveSettings(examId, st).then(() => { $('setSaved').textContent = '✔ Guardado'; })
    .catch(e => { $('setSaved').textContent = 'No se pudo guardar (' + e.message + ').'; });
}
/* ── Circuitos: cuáles se corren en esta ADA y cuáles de los nuevos están desbloqueados ── */
let elegidas = null, libres = [];
async function leerLibres() { try { libres = limpiarLibres(await Store.getPistasLibres()); } catch (e) { libres = libres || []; $('circMsg').textContent = 'No se pudo leer qué circuitos están desbloqueados. Revisa el internet y recarga.'; } }
/* Una pista por cada 5 preguntas, hasta 4 */
function pistasQueUsa() {
  const bank = banks.find(b => b.code === selectedCode()), total = Math.min(20, (bank && bank.total) || 20), q = Number($('setQuestions').value) || total;
  return Math.max(1, Math.min(4, Math.ceil(Math.min(q, total) / 5)));
}
function pintarCircuitos() {
  const caja = $('circSel'), n = pistasQueUsa(); caja.textContent = ''; if (!elegidas) return;
  const hay = CIRCUITOS.filter(c => !c.nuevo || libres.includes(c.code));
  for (let i = 0; i < n; i++) {
    const l = document.createElement('label'), w = document.createElement('div'), s = document.createElement('select');
    l.append(n === 1 ? 'Pista única' : 'Pista ' + (i + 1)); w.className = 'select-wrap sm'; s.dataset.puesto = i;
    hay.forEach(c => { const o = document.createElement('option'); o.value = c.code; o.textContent = c.name; s.append(o); }); s.value = elegidas[i];
    /* si ya estaba en otro puesto, se intercambian: nunca se repite una pista */
    s.addEventListener('change', () => { const j = elegidas.indexOf(s.value), antes = elegidas[i]; if (j >= 0) elegidas[j] = antes; elegidas[i] = s.value; pintarCircuitos(); saveSettingsUI(); });
    w.append(s); l.append(w); caja.append(l);
  }
  const nue = $('circNuevos'); nue.textContent = '';
  CIRCUITOS.filter(c => c.nuevo).forEach(c => {
    const on = libres.includes(c.code), d = document.createElement('div'); d.className = 't-circ-card' + (on ? ' on' : '');
    const p = trazado(TRACKS[indiceDe(c.code)], 120).map(v => (8 + v[0] * 84).toFixed(1) + ' ' + (8 + v[1] * 84).toFixed(1)).join('L');
    d.innerHTML = '<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M' + p + 'Z"/></svg><div><b></b><span></span><div class="t-circ-b"><button type="button" class="mk-btn mk-xs"></button><a class="mk-btn mk-blue mk-xs" target="_blank" rel="noopener">VER</a></div></div>';
    d.querySelector('b').textContent = c.name; d.querySelector('span').textContent = on ? 'Desbloqueado' : '🔒 Bloqueado';
    d.querySelector('a').href = 'index.html?shot=race&w=0&t=0.98&pista=' + c.code; d.querySelector('a').addEventListener('click', () => darPase(c.code)); d.querySelector('a').title = 'Mira el circuito en piloto automático, sin preguntas';
    const b = d.querySelector('button'); b.textContent = on ? 'BLOQUEAR' : 'DESBLOQUEAR'; b.classList.add(on ? 'mk-yellow' : 'mk-green'); b.addEventListener('click', () => cambiarLibre(c, !on, b)); nue.append(d);
  });
}
async function cambiarLibre(c, abrir, b) {
  b.disabled = true; const m = $('circMsg');
  try {
    /* se relee antes de guardar, por si el panel está abierto en otro equipo */
    const l = sampleMode ? libres : limpiarLibres(await Store.getPistasLibres()), n = abrir ? [...new Set([...l, c.code])] : l.filter(x => x !== c.code);
    if (!sampleMode) await Store.savePistasLibres(n); libres = n;
    const usaba = !abrir && elegidas && elegidas.slice(0, pistasQueUsa()).includes(c.code); elegidas = pistasDe(elegidas, libres);
    if (usaba) saveSettingsUI();
    m.textContent = abrir ? '✔ «' + c.name + '» está desbloqueado. Elígelo arriba para que se corra en esta ADA.' : '✔ «' + c.name + '» quedó bloqueado. Donde estaba elegido se correrá una pista de siempre.';
  } catch (e) { m.textContent = 'No se pudo guardar (' + e.message + '). Inténtalo otra vez.'; }
  pintarCircuitos();
}
function deleteExam() {
  const code = selectedCode(); if (!code) return;
  armButton($('btnDeleteExam'), async () => {
    $('setSaved').textContent = 'Eliminando ADA…';
    try {
      if (!sampleMode) {
        if (code === activeCode) { await Store.saveActive(null); activeCode = null; }   /* el enlace general vuelve al banco original */
        await Store.deleteAllResults(RESULT_PREFIX + code); await Store.deleteSettings(RESULT_PREFIX + code); await (tareaDe(code) ? Store.deleteTarea(code) : deleteBank(code));
      }
      banks = banks.filter(b => b.code !== code); deletedCodes.add(code);
      examId = EXAM_ID; renderExamOptions(); load();
      $('setSaved').textContent = '✔ ADA eliminada con todas sus notas';
    } catch (e) { $('setSaved').textContent = 'No se pudo eliminar (' + e.message + ').'; }
  }, 'ELIMINAR ADA');
}
function initSettings() {
  $('setRanking').addEventListener('change', saveSettingsUI);
  $('setOpen').addEventListener('change', saveSettingsUI);
  $('setLaps').addEventListener('change', saveSettingsUI);
  $('setPowers').addEventListener('change', saveSettingsUI);
  $('setQuestions').addEventListener('change', () => { saveSettingsUI(); pintarCircuitos(); });
  $('btnEditBank').addEventListener('click', editBank);
  $('btnDeleteExam').addEventListener('click', deleteExam);
}

/* Editar las preguntas de una ADA publicada (o copiar el banco original como ADA nueva):
   se cargan en la pestaña NUEVA ADA como texto Aiken; al publicar con el mismo código se reemplazan. */
async function editBank() {
  const code = selectedCode();
  let title, level, questions, keepCode;
  if (code) {
    $('setSaved').textContent = 'Cargando preguntas…';
    let b = null;
    try { b = await Store.getBank(code); } catch (e) {}
    if (!b) { $('setSaved').textContent = 'No se pudieron leer las preguntas de esta ADA.'; return; }
    title = b.title; level = b.level; questions = b.questions; keepCode = code;
  } else {
    title = 'Banco original 1BGU (copia)'; level = '1BGU'; keepCode = '';
    questions = QUESTION_BANK.worlds.flatMap(w => w.questions);
  }
  $('setSaved').textContent = '';
  setTab('aiken');
  $('aikTitle').value = title || '';
  $('aikLevel').value = LEVELS.includes(level) ? level : '1BGU';
  $('aikCode').value = keepCode || slugify($('aikLevel').value + ' ' + title);
  $('aikCode').dataset.touched = keepCode ? '1' : '0';
  $('aikText').value = toAiken(questions);
  checkAiken();
  $('aikReport').insertAdjacentHTML('afterbegin', code
    ? '<p class="t-warn">Estás editando <b>' + escapeHtml(title) + '</b>. Cambia, agrega o borra preguntas y pulsa PUBLICAR: se reemplaza el banco con el mismo enlace y las notas ya guardadas se conservan. Quien tenga una carrera a medias la empezará de nuevo.</p>'
    : '<p class="t-warn">Copia del banco original. Cambia el nombre y el curso, edita lo que quieras y publícalo como una ADA nueva.</p>');
}
