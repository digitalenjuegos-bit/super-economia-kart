/* Ranking en vivo para proyectar en clase (ranking.html?ada=<código>).
   Solo con la clave del docente; se actualiza cada 5 s y resalta a quien acaba de terminar. */
import { EXAM } from './exam.js';
import * as L from './ui/logic.js';
import * as Store from './ui/store.js';
import { TEACHER_KEY_HASH } from './config.js';

const $ = id => document.getElementById(id);
const REFRESH_MS = 5000, MAX_ROWS = 30;
const seenAt = new Map();   /* clave del estudiante → cuándo apareció (0 = ya estaba al abrir) */
const FRESH_MS = 20000;
let rows = [], first = true, timer = 0;

async function sha256(t) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
async function keyOk(key) {
  let good = TEACHER_KEY_HASH;
  try { good = (await Store.getTeacherHash()) || TEACHER_KEY_HASH; } catch (e) {}
  return (await sha256(key)) === good;
}

function render() {
  const course = $('lvCourse').value;
  const mine = rows.filter(r => !course || r.course === course);
  const list = L.rankRows(mine);
  renderRecords(mine);
  $('lvCount').textContent = list.length + (list.length === 1 ? ' piloto terminó' : ' pilotos terminaron');
  $('lvEmpty').hidden = list.length > 0;
  $('lvList').innerHTML = list.slice(0, MAX_ROWS).map(x => {
    const k = L.studentKeyOf(x.row), isNew = !seenAt.has(k);
    if (isNew) seenAt.set(k, first ? 0 : Date.now());
    const t = seenAt.get(k), fresh = t > 0 && Date.now() - t < FRESH_MS;
    return '<li class="lv-row' + (x.pos <= 3 ? ' top top' + x.pos : '') + (fresh ? ' fresh' : '') + (fresh && isNew ? ' enter' : '') + '">' +
      '<span class="lv-pos">' + (x.pos <= 3 ? ['🥇', '🥈', '🥉'][x.pos - 1] : x.pos) + '</span>' +
      '<span class="lv-name">' + L.escapeHtml(x.name) + (fresh ? ' <em>¡NUEVO!</em>' : '') + '</span>' +
      '<span class="lv-course">' + L.escapeHtml(x.course) + '</span>' +
      '<span class="lv-time">' + L.fmtMs(x.timeMs) + '</span><span class="lv-best">' + L.fmtMs(x.bestLapMs) + '</span></li>';
  }).join('') + (list.length > MAX_ROWS ? '<li class="lv-more">… y ' + (list.length - MAX_ROWS) + ' más</li>' : '');
  first = false;
}
function renderRecords(list) {
  const rec = L.lapRecords(list), keys = Object.keys(rec).sort();
  $('lvRecords').hidden = !keys.length;
  $('lvRecords').innerHTML = '<span class="lv-rec-k">🏆 RÉCORD DE VUELTA</span>' + keys.map(k =>
    '<span class="lv-rec"><b>' + L.escapeHtml(rec[k].track) + '</b> ' + L.fmtMs(rec[k].ms) + ' · ' + L.escapeHtml(rec[k].name) + '</span>').join('');
}
function fillCourses() {
  const sel = $('lvCourse'), cur = sel.value;
  const cs = [...new Set(rows.filter(L.isCompletedRow).map(r => r.course).filter(Boolean))].sort();
  sel.innerHTML = '<option value="">Todos los cursos</option>' + cs.map(c => '<option>' + L.escapeHtml(c) + '</option>').join('');
  if (cs.includes(cur)) sel.value = cur;
}
async function refresh() {
  try {
    rows = (await Store.listResults(EXAM.examId)) || [];
    fillCourses(); render();
    $('lvUpdated').textContent = 'Actualizado ' + new Date().toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    $('lvUpdated').classList.remove('lv-off');
  } catch (e) {
    $('lvUpdated').textContent = 'Sin conexión: reintentando…'; $('lvUpdated').classList.add('lv-off');
  }
  timer = setTimeout(refresh, REFRESH_MS);
}
function start() {
  $('lvLogin').hidden = true; $('lvBoard').hidden = false; $('lvTools').hidden = false;
  clearTimeout(timer); refresh();
}

$('lvTitle').textContent = EXAM.blocked ? 'ADA no disponible' : (EXAM.custom ? EXAM.title : 'Economía IB');
document.title = 'Ranking en vivo · ' + $('lvTitle').textContent;
$('lvCourse').addEventListener('change', render);
$('lvFull').addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); });
$('lvForm').addEventListener('submit', async e => {
  e.preventDefault();
  const key = $('lvKey').value.trim(); if (!key) return;
  if (!(await keyOk(key))) { $('lvErr').textContent = 'Clave incorrecta.'; return; }
  try { sessionStorage.setItem('kart_docente_sesion', key); } catch (_) {}
  start();
});
(async () => {
  let key = null; try { key = sessionStorage.getItem('kart_docente_sesion'); } catch (_) {}
  if (key && await keyOk(key)) start();
  else { $('lvLogin').hidden = false; $('lvKey').focus(); }
})();
