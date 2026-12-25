/* ══════════════════════════════════════════════════════════════════════════
   Tareas para la casa: un tema, uno o varios cursos, fecha de inicio y de fin, y un solo intento.
   Solo en los juegos con JUEGO.tareas en config.js. El enlace es ?ada=tarea-xxxxxx.

   · La tarea es una evaluación aparte (examId «ada-tarea-xxxxxx»): su nota no se mezcla con la de clase.
   · No depende de ACTIVAR 45 MIN ni de la sala: manda su plazo, siempre con fecha de fin.
   · Lleva copia del banco y su propio sorteo: editar el banco a media semana no reinicia intentos.
   · Se entra con el enlace, el nombre y un código personal de 4 cifras (decisión del docente, 25 dic 2026: que nadie
     entre como otro). Solo en tareas con codigo: true; las creadas antes siguen sin código. En el servidor queda la
     huella; los números, solo en el navegador del docente que los generó.
   · Al fallar se muestra la respuesta correcta, igual que en clase (decisión del docente).

   juegos/<id>/tareas/<tarea>  { titulo, ada, nivel, cursos, cuantas, total, inicio, fin, sorteo, creada, plazos: { <estudiante>: ms }, parcial, solo, codigo }
     parcial = cursos en los que se eligió solo a algunos; solo = { <estudiante>: true } de esos cursos. Sin parcial, la hacen todos los del curso
   juegos/<id>/tareas_banco/<tarea>  [preguntas]      codigos/<periodo>/<estudiante>  { s, h }  (sirven para todos los juegos)
   ══════════════════════════════════════════════════════════════════════════ */
import { ahora } from './candado.js';
import * as I from './intentos.js';
import { descargarPDF } from './retro.js';

const ZONA = 'America/Guayaquil';   /* Ecuador no cambia de hora: siempre UTC−5 */
export const esTarea = code => /^tarea-[a-z0-9]{6}$/.test(String(code || ''));
export const nuevoId = () => { const l = 'abcdefghjkmnpqrstuvwxyz23456789'; return 'tarea-' + [...crypto.getRandomValues(new Uint8Array(6))].map(n => l[n % l.length]).join(''); };
export const fmtFecha = ms => new Date(ms).toLocaleString('es-EC', { timeZone: ZONA, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false }).replace(/\b24:/, '00:');
/* Para <input type="datetime-local">, siempre en hora de Ecuador */
export const aCampo = ms => new Date(ms - 5 * 3600000).toISOString().slice(0, 16);
export const deCampo = v => { const t = Date.parse(v + ':00-05:00'); return t > 0 ? t : 0; };

/* ¿Le toca la tarea a este estudiante? */
export const toca = (t, curso, key) => !Object.values(t.parcial || {}).includes(curso) || !!(t.solo || {})[key];

/* ─── Código personal ─── */
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function huella(codigo, sal, quien) {
  const te = new TextEncoder(), k = await crypto.subtle.importKey('raw', te.encode(codigo), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode(sal + '|' + quien), iterations: 120000 }, k, 256));
}
export function nuevoCodigo() { let n; do n = String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, '0'); while (/^(\d)\1{3}$/.test(n) || '0123456789 9876543210'.includes(n)); return n; }
export async function guardable(codigo, quien) { const s = hex(crypto.getRandomValues(new Uint8Array(8))); return { s, h: await huella(codigo, s, quien) }; }
export const codigoBien = async (codigo, reg, quien) => !!reg && !!reg.h && (await huella(codigo, reg.s, quien)) === reg.h;

/* Cinco códigos errados seguidos hacen esperar un minuto (en ese equipo) */
export function crearFreno(clave) {
  const leer = () => { try { return JSON.parse(localStorage.getItem(clave)) || { n: 0, t: 0 }; } catch (e) { return { n: 0, t: 0 }; } }, poner = v => { try { v ? localStorage.setItem(clave, JSON.stringify(v)) : localStorage.removeItem(clave); } catch (e) {} };
  return { espera() { const f = leer(); return f.n >= 5 ? Math.max(0, Math.ceil((f.t + 60000 - Date.now()) / 1000)) : 0; }, fallo() { const f = leer(); poner({ n: f.n >= 5 ? 1 : f.n + 1, t: Date.now() }); }, bien() { poner(null); } };
}
export const CAMPO_CODIGO = '<label class="tar-codigo" id="tarCodigoWrap">Tu código personal<input id="tarCodigo" type="text" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="····"></label>';
/* Antes de leer nada del estudiante: '' si puede seguir, o el aviso. Lanza un error si no hay internet */
export async function revisarCodigo(Store, periodo, key, nombre) {
  const campo = document.getElementById('tarCodigo'), c = campo ? campo.value.trim() : '', freno = crearFreno('eco_freno_' + key), s = freno.espera();
  if (!/^\d{4}$/.test(c)) { if (campo) campo.focus(); return 'Escribe tu código personal de 4 cifras. Si no lo tienes, pídeselo a tu docente.'; }
  if (s) return 'Demasiados códigos equivocados. Espera ' + s + ' segundos y vuelve a intentarlo.';
  const reg = await Store.getCodigo(periodo, key);
  if (!reg) return 'Todavía no tienes un código personal. Pídeselo a tu docente.';
  if (!(await codigoBien(c, reg, key))) { freno.fallo(); campo.value = ''; campo.focus(); return 'El código no corresponde a ' + nombre + '. Elige tu propio nombre y escribe tu código.'; }
  freno.bien(); return '';
}

/* ─── Plazos ─── */
export const plazoDe = (t, key) => Math.max(Number(t.fin) || 0, Number((t.plazos || {})[key]) || 0);
export const cierreFinal = t => Math.max(Number(t.fin) || 0, ...Object.values(t.plazos || {}).map(Number));
export const etapa = (t, h = ahora()) => h < t.inicio ? 'programada' : h < t.fin ? 'abierta' : h < cierreFinal(t) ? 'ampliada' : 'cerrada';

/* ─── Pantallas del estudiante ─── */
export function estilos() {
  if (document.getElementById('tar-css')) return;
  const l = document.createElement('link'); l.id = 'tar-css'; l.rel = 'stylesheet'; l.href = new URL('./tareas.css', import.meta.url).href; document.head.append(l);
}
/* Se acabó el plazo a media partida */
export function avisoPlazo(hechas, total) {
  const p = document.getElementById('tarPestana'); if (p) p.querySelector('button').click();
  const ov = document.createElement('div'); ov.className = 'ev-overlay sala-cerrada'; ov.setAttribute('role', 'alertdialog'); ov.setAttribute('aria-modal', 'true');
  ov.innerHTML = '<div class="ev-card"><h2>EL TIEMPO TERMINÓ</h2><p></p><div class="ev-row"><button class="ev-btn azul" type="button">VOLVER AL INICIO</button></div></div>';
  ov.querySelector('p').textContent = 'Terminó el plazo de la tarea. Quedó guardado lo que respondiste: ' + hechas + ' de ' + total + ' preguntas. Ponte en contacto con tu docente para saber cómo seguir.';
  ov.querySelector('button').addEventListener('click', () => location.reload());
  document.body.append(ov); ov.querySelector('button').focus();
}
/* Lo primero que se lee en las reglas de una tarea */
export const REGLA_PESTANA = '<p class="tar-regla"><strong>⚠ No cambies de pestaña mientras juegas.</strong> La primera vez recibirás una advertencia. La segunda vez se te restará <strong>1 punto</strong> de la nota final. En celular también cuenta pasar a otra aplicación.</p>';
/* Cambió de pestaña: la primera vez se advierte, la segunda se anuncia el punto menos. Después ya no interrumpe.
   parar/seguir = pausa del juego mientras lee */
export function avisoPestana(veces, { parar, seguir } = {}) {
  if (veces > I.CAMBIOS_MAX) return;
  estilos();
  const resta = veces === I.CAMBIOS_MAX; let ov = document.getElementById('tarPestana');
  if (!ov) {
    ov = document.createElement('div'); ov.className = 'ev-overlay tar-pestana'; ov.id = 'tarPestana'; ov.setAttribute('role', 'alertdialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-labelledby', 'tarPestanaT');
    ov.innerHTML = '<div class="ev-card"><h2 id="tarPestanaT"></h2><p></p><div class="ev-row"><button class="ev-btn azul" type="button">ENTENDIDO</button></div></div>';
    const b = ov.querySelector('button'), tecla = e => { e.stopImmediatePropagation(); if (e.key === 'Tab') { e.preventDefault(); b.focus(); } };   /* las teclas no llegan al juego */
    addEventListener('keydown', tecla, true); if (parar) parar();
    b.addEventListener('click', () => { removeEventListener('keydown', tecla, true); ov.remove(); if (seguir) seguir(); });
    document.body.append(ov);
  }
  ov.classList.toggle('resta', resta);
  ov.querySelector('h2').textContent = resta ? 'SE TE RESTÓ 1 PUNTO' : 'ADVERTENCIA';
  ov.querySelector('p').textContent = resta ? 'Ya se te había advertido y cambiaste de pestaña por segunda vez: tu nota final tendrá 1 punto menos. Quédate en esta página hasta terminar.'
    : 'Cambiaste de pestaña durante la tarea. Por esta vez no pierdes nada, pero si vuelves a hacerlo se te restará 1 punto de la nota final.';
  setTimeout(() => ov.querySelector('button').focus(), 80);
}
/* PDF de retroalimentación hecho con la nota guardada: sirve otro día, en otro equipo o desde el panel. */
export function pdfDeNota(fila, t, preguntas) {
  const dos = !!fila.intento2, u = dos ? fila.intento2 : fila, a = u.answers || {}, texto = x => String(x || '').trim();
  const respondidas = (a.items || []).map((x, pos) => ({ pos, q: x.question, options: x.options || [], correctIdx: x.correct, selectedIdx: x.selected, ok: !!x.ok, subtopic: x.topic || '', explanation: (preguntas.find(q => texto(q.q) === texto(x.question)) || {}).explanation || '' }));
  return descargarPDF({ nota: dos ? I.nota2(fila) : I.nota1(fila), bruta: Number(u.grade) || 0, descuento: I.restado(u), correctas: u.score || 0, total: u.total || 0, respondidas, intento: dos ? 2 : 1, nota1: I.nota1(fila), notaFinal: I.notaFinal(fila) },
    { estudiante: { nombre: fila.student_name, apellido: fila.student_lastname, curso: fila.course }, examen: { titulo: 'Tarea · ' + t.titulo }, extras: [], fecha: u.timestamp });
}
/* Respuestas correctas, ya cerrada la tarea. fila = nota guardada; preguntas = banco de la tarea (trae las explicaciones) */
export function mostrarRevision(fila, preguntas, { esc, explicar }) {
  const partes = [fila.answers, fila.intento2 && fila.intento2.answers].filter(Boolean), ov = document.createElement('div'); ov.className = 'ev-overlay'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
  ov.innerHTML = '<div class="ev-card tar-rev"><h2>REVISIÓN DE LA TAREA</h2>' + partes.map((p, k) => (partes.length > 1 ? '<h3>' + (k ? 'Oportunidad extra' : 'Primer intento') + '</h3>' : '') + (p.items || []).map((a, i) => {
    const q = preguntas.find(x => String(x.q).trim() === String(a.question).trim()), ex = q && q.explanation, o = a.options || [];
    return '<div class="ev-rq ' + (a.ok ? 'ok' : 'bad') + '"><b>' + (a.ok ? '✔ ' : '✖ ') + (i + 1) + '. ' + esc(a.question) + '</b><div>Tu respuesta: ' + esc(o[a.selected] ?? '—') + '</div>' + (a.ok ? '' : '<div>Correcta: ' + esc(o[a.correct] ?? '') + '</div>') + (ex ? '<div class="ev-exp">' + explicar(ex) + '</div>' : '') + '</div>';
  }).join('')).join('') + '<div class="ev-row"><button class="ev-btn azul" type="button">CERRAR</button></div></div>';
  ov.querySelector('.ev-row button').addEventListener('click', () => ov.remove()); document.body.append(ov); ov.querySelector('.ev-row button').focus();
}
