/* Pestaña TAREAS del panel: crear tareas con plazo, seguirlas y ampliar el plazo a un estudiante.
   La lógica y los datos están en tareas.js. Solo aparece en juegos con JUEGO.tareas. */
import { JUEGO } from './config.js';
import * as Store from './store.js';
import * as L from './logic.js';
import * as T from './tareas.js';
import * as I from './intentos.js';
import { ahora } from './candado.js';
import { RESULT_PREFIX, shortLink } from './exam.js';

const esc = L.escapeHtml, DIA = 24 * 3600000;
const ETAPA = { programada: 'PROGRAMADA', abierta: 'ABIERTA', ampliada: 'ABIERTA SOLO CON PLAZO AMPLIADO', cerrada: 'CERRADA' };

/* ctx.anclas (opcional) = { pestana, panel, clase }: dónde colocar la pestaña en un panel con otra estructura.
   ctx = { bancos(), tareas(), nomina() → { roster, periodo, clave }, refrescar(), ver(id), arm, copy, avisar } */
export function iniciarTareas(ctx) {
  T.estilos(); const an = ctx.anclas || { pestana: '.ev-tab[data-tab="notas"]', panel: '[data-pane="notas"]', clase: 'ev-tab' };
  document.querySelector(an.pestana).insertAdjacentHTML('afterend', '<button class="' + an.clase + '" data-tab="tareas" id="tabTareas" type="button">TAREAS</button>');
  document.querySelector(an.panel).insertAdjacentHTML('afterend', '<section data-pane="tareas" id="pTareas" hidden>' +
    '<p class="ev-help">Una tarea se hace <b>fuera de clase</b>, con fecha de inicio y de fin y <b>un solo intento</b>. El estudiante abre el enlace, elige su nombre y escribe su <b>código personal</b>: así nadie entra con el nombre de otro. <b>No hace falta ACTIVAR 45 MIN</b> ni abrir la sala: manda solo su plazo, y su nota queda aparte de la nota de clase. Si el estudiante cambia de pestaña o usa otra ventana, aunque esté al lado del juego, la primera vez recibe una advertencia y la segunda pierde 1 punto. En VER RESULTADOS puedes devolvérselo o descargar la EVIDENCIA, con la hora y la duración de cada salida y los intentos de copiar las preguntas. Las horas son de Ecuador.</p>' +
    '<h3>Nueva tarea</h3><div class="ev-form"><label>Tema<select id="tarTema"></select></label><label>Preguntas por estudiante<input type="number" id="tarCuantas" min="1" step="1"></label><label>Se abre<input type="datetime-local" id="tarIni"></label><label>Se cierra<input type="datetime-local" id="tarFin"></label></div>' +
    '<div class="tar-cursos" id="tarCursos" role="group" aria-label="Cursos"></div><div id="tarQuienes"></div><p class="ev-help">«Se abre» empieza a las 00:00 del día (algunos navegadores lo muestran como 12:00 AM). Si esa hora ya pasó, la tarea queda abierta apenas la creas.</p>' +
    '<div class="ev-row"><button class="ev-btn verde" id="tarCrear" type="button">CREAR TAREA</button></div><div id="tarMsg" role="status"></div>' +
    '<h3>Tareas creadas</h3><div id="tarLista"></div>' +
    '<h3>Códigos personales</h3><p class="ev-help">Se crean solos al crear una tarea. Cada estudiante usa siempre el mismo, en todos los juegos: basta entregarlo una vez. <b>Los números se ven solo en este navegador</b>, así que guarda una copia. Si alguien pierde el suyo, dale uno nuevo. No los muestres en el proyector.</p>' +
    '<div class="ev-bar"><label>Curso <select id="codCurso"></select></label><button class="ev-btn verde xs" id="codGenerar" type="button">GENERAR LOS QUE FALTAN</button><button class="ev-btn azul xs" id="codImprimir" type="button">IMPRIMIR</button><button class="ev-btn azul xs" id="codCopiar" type="button">COPIAR LISTA</button><button class="ev-btn gris xs" id="codVer" type="button" aria-pressed="false">MOSTRAR NÚMEROS</button><span id="codMsg" class="ev-help" role="status"></span></div><div class="ev-table" id="codTabla"></div></section>');
  const $ = id => document.getElementById(id), nota = (html, mal) => { $('tarMsg').innerHTML = '<p class="' + (mal ? 'ev-bad' : 'ev-good') + '">' + html + '</p>'; };
  const falla = e => ctx.avisar('No se pudo (' + e.message + ')');
  const claveDe = (course, full) => { const p = L.parseName(full); return Store.studentKey({ course, student_lastname: p.lastname, student_name: p.name }); };
  const alumnos = cursos => { const r = ctx.nomina().roster; return cursos.flatMap(c => (r[c] || []).map(n => ({ key: claveDe(c, n), nombre: n, curso: c }))); };
  const asignados = t => alumnos(t.cursos).filter(a => T.toca(t, a.curso, a.key));

  /* ─── Quiénes la hacen: por cada curso, todos o solo algunos ─── */
  function pintarQuienes(caja, cursos, t) {
    const antes = {}; caja.querySelectorAll('.tar-quien').forEach(d => { antes[d.dataset.curso] = { algunos: d.querySelector('select').value === 'algunos', si: new Set([...d.querySelectorAll('input:checked')].map(i => i.value)) }; });
    caja.innerHTML = cursos.map(c => { const l = alumnos([c]), a = antes[c] || (t && t.parcial.includes(c) ? { algunos: true, si: new Set(Object.keys(t.solo)) } : { algunos: false, si: new Set() });
      return '<div class="tar-quien" data-curso="' + esc(c) + '"><label><b>' + esc(c) + '</b> <select aria-label="Quiénes de ' + esc(c) + '"><option value="todos">Todos (' + l.length + ')</option><option value="algunos"' + (a.algunos ? ' selected' : '') + '>Solo algunos…</option></select></label> <span data-c></span><div class="tar-nombres"' + (a.algunos ? '' : ' hidden') + '>' + l.map(x => '<label><input type="checkbox" value="' + esc(x.key) + '"' + (a.si.has(x.key) ? ' checked' : '') + '> ' + esc(x.nombre) + '</label>').join('') + '</div></div>'; }).join('');
    caja.querySelectorAll('.tar-quien').forEach(d => { const s = d.querySelector('select'), cuenta = () => { const n = d.querySelectorAll('input:checked').length; d.querySelector('.tar-nombres').hidden = s.value !== 'algunos'; d.querySelector('[data-c]').textContent = s.value === 'algunos' ? n + (n === 1 ? ' elegido' : ' elegidos') : ''; }; d.addEventListener('change', cuenta); cuenta(); });
  }
  /* → { parcial, solo } para guardar, o { mal } */
  function leerQuienes(caja) {
    const parcial = [], solo = {}; let mal = '';
    caja.querySelectorAll('.tar-quien').forEach(d => { if (d.querySelector('select').value !== 'algunos') return; const si = [...d.querySelectorAll('input:checked')]; if (!si.length) mal = mal || 'Elige al menos un estudiante de ' + d.dataset.curso + ', o cambia a «Todos».'; parcial.push(d.dataset.curso); si.forEach(i => { solo[i.value] = true; }); });
    return { mal, parcial: parcial.length ? parcial : null, solo: parcial.length ? solo : null };
  }

  /* ─── Crear ─── */
  const quienesNueva = () => pintarQuienes($('tarQuienes'), [...$('tarCursos').querySelectorAll('input:checked')].map(i => i.value));
  function cursosDelTema() { const b = ctx.bancos().find(x => x.code === $('tarTema').value), r = ctx.nomina().roster, marcados = new Set([...$('tarCursos').querySelectorAll('input:checked')].map(i => i.value));
    const cs = Object.keys(r).sort((a, c) => (c.startsWith(b && b.level || '-') - a.startsWith(b && b.level || '-')) || a.localeCompare(c, 'es', { numeric: true }));
    $('tarCursos').innerHTML = cs.length ? cs.map(c => '<label><input type="checkbox" value="' + esc(c) + '"' + (marcados.has(c) ? ' checked' : '') + '> ' + esc(c) + ' (' + r[c].length + ')</label>').join('') : 'Primero carga las nóminas.'; quienesNueva();
    const max = Math.min(JUEGO.maxPreguntas, (b && b.total) || JUEGO.maxPreguntas); $('tarCuantas').max = String(max); if (!$('tarCuantas').value || +$('tarCuantas').value > max) $('tarCuantas').value = String(Math.min(15, max)); }
  function formulario() {
    const v = $('tarTema').value; const bs = ctx.bancos();   /* por nivel; dentro de cada uno, primero lo último que se subió */
    $('tarTema').innerHTML = [...new Set(bs.map(b => b.level || ''))].sort((a, b) => !a - !b || a.localeCompare(b)).map(n => '<optgroup label="' + esc(n || 'Sin nivel') + '">' + bs.filter(b => (b.level || '') === n).map(b => '<option value="' + esc(b.code) + '">' + esc((n ? n + ' · ' : '') + b.title) + '</option>').join('') + '</optgroup>').join(''); if (v) $('tarTema').value = v;
    if (!$('tarIni').value) { const h = ahora(); $('tarIni').value = T.aCampo(h).slice(0, 11) + '00:00'; $('tarFin').value = T.aCampo(h + 3 * DIA).slice(0, 11) + '23:59'; }   /* desde las 00:00 de hoy: la tarea nace abierta */
    cursosDelTema();
  }
  async function crear() {
    const ada = $('tarTema').value, cursos = [...$('tarCursos').querySelectorAll('input:checked')].map(i => i.value), inicio = T.deCampo($('tarIni').value), fin = T.deCampo($('tarFin').value), n = Math.round(+$('tarCuantas').value), q = leerQuienes($('tarQuienes'));
    const mal = !ada ? 'Elige un tema.' : !cursos.length ? 'Marca al menos un curso.' : q.mal ? esc(q.mal) : !inicio || !fin ? 'Completa las dos fechas.' : fin <= inicio ? 'La fecha de cierre debe ser posterior a la de inicio.' : fin <= ahora() ? 'La fecha de cierre ya pasó.' : !(n >= 1 && n <= +$('tarCuantas').max) ? 'Las preguntas deben estar entre 1 y ' + $('tarCuantas').max + '.' : '';
    if (mal) { nota(mal, true); return; }
    $('tarCrear').disabled = true; nota('Creando la tarea…');
    try {
      const b = await Store.getBank(ada); if (!b) throw new Error('no se pudo leer el banco');
      const solo = q.solo || {}, parcial = q.parcial || [], nuevos = await asegurar(alumnos(cursos).filter(a => T.toca({ parcial, solo }, a.curso, a.key)));
      const id = T.nuevoId(), st = await Store.getSettings(RESULT_PREFIX + ada);
      await Store.saveSettings(RESULT_PREFIX + id, Object.assign({}, st, { questions: n, open: true }));
      await Store.crearTarea(id, { titulo: b.title, ada, nivel: b.level || '', cursos, codigo: true, parcial: q.parcial, solo: q.solo, cuantas: n, total: b.questions.length, inicio, fin, sorteo: id + Date.now().toString(36), creada: new Date().toISOString() }, b.questions);
      await ctx.refrescar(); nota('✔ Tarea creada. <button class="ev-btn azul xs" type="button" id="tarEnlace">COPIAR ENLACE</button> y envíalo a tus estudiantes.' + (nuevos ? ' <b>' + (nuevos === 1 ? 'Se creó 1 código personal' : 'Se crearon ' + nuevos + ' códigos personales') + ':</b> entrégalos desde «Códigos personales», más abajo.' : ' Entran con el código personal que ya tienen.')); $('tarEnlace').addEventListener('click', ev => ctx.copy(shortLink(id), ev.currentTarget));
      $('tarCursos').querySelectorAll('input').forEach(i => { i.checked = false; }); quienesNueva();
    } catch (e) { nota('No se pudo crear la tarea (' + esc(e.message) + ').', true); }
    $('tarCrear').disabled = false; lista();
  }

  /* ─── Códigos ─── */
  let huellas = {}, leidas = false, ver = false;
  const LOCAL = () => 'eco_codigos_' + ctx.nomina().clave, conocidos = () => { try { return JSON.parse(localStorage.getItem(LOCAL()) || '{}'); } catch (e) { return {}; } };
  /* El número guardado aquí vale solo si es el del servidor: pudo cambiarse desde otra computadora */
  const vigente = (a, l) => l[a.key] && huellas[a.key] && l[a.key].s === huellas[a.key].s ? l[a.key].c : '';
  const delCurso = () => alumnos($('codCurso').value ? [$('codCurso').value] : []);
  async function codigos() {
    const cs = Object.keys(ctx.nomina().roster).sort((a, b) => a.localeCompare(b, 'es', { numeric: true })), v = $('codCurso').value; $('codCurso').innerHTML = cs.map(c => '<option>' + esc(c) + '</option>').join(''); if (cs.includes(v)) $('codCurso').value = v;
    try { huellas = await Store.listCodigos(ctx.nomina().clave); leidas = true; } catch (e) { $('codTabla').innerHTML = '<p class="ev-bad">No se pudieron leer los códigos.</p>'; return; }
    pintarCodigos();
  }
  function pintarCodigos() {
    const l = conocidos(), g = delCurso(), faltan = g.filter(a => !huellas[a.key]).length; $('codGenerar').disabled = !faltan; $('codImprimir').disabled = $('codCopiar').disabled = !g.some(a => vigente(a, l));
    $('codGenerar').textContent = faltan ? 'GENERAR LOS QUE FALTAN (' + faltan + ')' : 'TODOS TIENEN CÓDIGO';
    $('codTabla').innerHTML = '<table><thead><tr><th>Estudiante</th><th>Código</th><th></th></tr></thead><tbody>' + g.map(a => { const c = vigente(a, l); return '<tr><td>' + esc(a.nombre) + '</td><td>' + (c ? '<span class="tar-cod">' + (ver ? c : '••••') + '</span>' : huellas[a.key] ? 'Tiene código, creado en otro navegador o computadora' : 'Sin código') + '</td><td>' + (huellas[a.key] ? '<button class="ev-btn amarillo xs" type="button" data-nuevo="' + esc(a.key) + '">DAR UNO NUEVO</button>' : '') + '</td></tr>'; }).join('') + '</tbody></table>';
    $('codTabla').querySelectorAll('[data-nuevo]').forEach(b => b.addEventListener('click', () => ctx.arm(b, () => generar(g.filter(a => a.key === b.dataset.nuevo)))));
  }
  /* Crea los que falten a estos estudiantes. Devuelve cuántos creó; si falla, lanza el error */
  async function asegurar(quienes) {
    const per = ctx.nomina().clave; if (!per) throw new Error('primero carga la nómina del periodo en NÓMINAS');
    huellas = await Store.listCodigos(per); const sin = quienes.filter(a => !huellas[a.key]); if (sin.length) await generar(sin, true); return sin.length;
  }
  async function generar(quienes, lanzar) {
    const per = ctx.nomina().clave; if (!per || !quienes.length) return;
    $('codGenerar').disabled = true; let n = 0;
    try { for (const a of quienes) { const c = T.nuevoCodigo(), g = await T.guardable(c, a.key); await Store.saveCodigo(per, a.key, g); huellas[a.key] = g;
      const l = conocidos(); l[a.key] = { c, s: g.s }; localStorage.setItem(LOCAL(), JSON.stringify(l)); $('codMsg').textContent = 'Generando ' + (++n) + ' de ' + quienes.length + '…'; }
      $('codMsg').textContent = quienes.length === 1 ? '✔ Código nuevo listo. El anterior ya no sirve.' : '✔ ' + n + ' códigos listos. Entrégalos con IMPRIMIR o COPIAR LISTA.'; if (quienes.length === 1) { ver = true; $('codVer').textContent = 'OCULTAR NÚMEROS'; }
    } catch (e) { $('codMsg').textContent = 'Se generaron ' + n + ' de ' + quienes.length + ' (' + e.message + '). Vuelve a intentarlo.'; if (lanzar) throw e; }
    pintarCodigos();
  }
  function imprimir() {
    const l = conocidos(), g = delCurso().map(a => ({ n: a.nombre, c: vigente(a, l) })), hay = g.filter(x => x.c), f = document.createElement('iframe'); f.id = 'codHoja'; f.style.cssText = 'position:fixed;width:0;height:0;border:0'; f.title = 'Códigos para imprimir';
    f.srcdoc = '<!doctype html><meta charset="utf-8"><title>Códigos ' + esc($('codCurso').value) + '</title><style>body{font:14px sans-serif;margin:10mm}h1{font-size:16px}main{display:grid;grid-template-columns:1fr 1fr}div{border:1px dashed #888;padding:10px;break-inside:avoid}b{display:block;font-size:26px;letter-spacing:6px;margin-top:4px}small{color:#444}</style><h1>Códigos personales · ' + esc($('codCurso').value) + '. Recorta y entrega cada uno a su dueño.</h1><main>' + hay.map(x => '<div>' + esc(x.n) + '<b>' + x.c + '</b><small>Tu código para las tareas de Economía. No lo compartas.</small></div>').join('') + '</main>';
    f.addEventListener('load', () => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) {} setTimeout(() => f.remove(), 60000); });
    document.getElementById('codHoja')?.remove(); document.body.append(f); $('codMsg').textContent = hay.length < g.length ? 'Salen ' + hay.length + ' de ' + g.length + ': los demás no tienen código o se generó en otro navegador.' : '';
  }

  /* ─── Lista ─── */
  let vuelta = 0;
  function lista() {
    const ts = ctx.tareas(), yo = ++vuelta;
    $('tarLista').innerHTML = ts.length ? '' : '<p class="ev-help">Todavía no hay tareas.</p>';
    ts.forEach(t => {
      const d = document.createElement('div'), e = T.etapa(t), gente = asignados(t), amp = Object.entries(t.plazos).map(([k, ms]) => ({ k, ms, a: gente.find(x => x.key === k) }));
      d.className = 'tar-item ' + e; d.dataset.tarea = t.id;
      d.innerHTML = '<h4>' + esc(t.titulo) + '<span class="tar-est">' + ETAPA[e] + '</span></h4><p>' + esc(t.cursos.map(c => t.parcial.includes(c) ? c + ' (' + (n => n + (n === 1 ? ' elegido' : ' elegidos'))(gente.filter(a => a.curso === c).length) + ')' : c).join(', ')) + ' · ' + t.cuantas + ' preguntas</p><p>Del <b>' + esc(T.fmtFecha(t.inicio)) + '</b> al <b>' + esc(T.fmtFecha(t.fin)) + '</b></p><p data-n>Contando…</p>' + (n => n ? '<p class="ev-bad"><b>' + n + (n === 1 ? ' estudiante no tiene' : ' estudiantes no tienen') + ' código</b> para entrar. Pulsa GENERAR LOS QUE FALTAN, más abajo.</p>' : '')(t.codigo && leidas && e !== 'cerrada' ? gente.filter(a => !huellas[a.key]).length : 0) +
        (amp.length ? '<p>Plazo ampliado: ' + amp.map(x => esc(x.a ? x.a.nombre : x.k) + ', hasta el ' + esc(T.fmtFecha(x.ms)) + ' <button class="ev-link" type="button" data-quitar="' + esc(x.k) + '">quitar</button>').join(' · ') + '</p>' : '') +
        '<div class="tar-btns"><button class="ev-btn azul xs" data-a="copiar" type="button">COPIAR ENLACE</button><button class="ev-btn verde xs" data-a="res" type="button">VER RESULTADOS</button>' + (e === 'programada' ? '<button class="ev-btn amarillo xs" data-a="abrir" type="button">ABRIR AHORA</button>' : '') + '</div><details class="tar-mas"><summary>Más opciones</summary><div class="tar-btns"><button class="ev-btn gris xs" data-a="ver" type="button">NOTAS, EXCEL E IDUKAY</button><button class="ev-btn amarillo xs" data-a="fechas" type="button">CAMBIAR FECHAS</button><button class="ev-btn amarillo xs" data-a="ampliar" type="button">AMPLIAR A UN ESTUDIANTE</button><button class="ev-btn amarillo xs" data-a="quien" type="button">QUIÉNES LA HACEN</button>' +
        (e === 'cerrada' ? '' : '<button class="ev-btn rojo xs" data-a="cerrar" type="button">CERRAR AHORA</button>') + '</div><div class="tar-sub" hidden></div></details>';
      $('tarLista').append(d);
      const b = a => d.querySelector('[data-a=' + a + ']'), sub = d.querySelector('.tar-sub'), listo = m => { ctx.avisar(m); return ctx.refrescar().then(lista); };
      b('copiar').addEventListener('click', ev => ctx.copy(shortLink(t.id), ev.currentTarget));
      if (b('abrir')) b('abrir').addEventListener('click', async () => { try { await Store.saveTareaCampo(t.id, 'inicio', Math.floor(ahora()) - 60000); await listo('✔ La tarea ya está abierta.'); } catch (x) { falla(x); } });
      b('res').addEventListener('click', () => resultados(t));
      b('ver').addEventListener('click', () => ctx.ver(t.id));
      if (b('cerrar')) b('cerrar').addEventListener('click', ev => ctx.arm(ev.currentTarget, async () => { try { const h = Math.floor(ahora()); await Store.saveTareaCampo(t.id, 'plazos', null); if (t.inicio >= h) await Store.saveTareaCampo(t.id, 'inicio', h - 1000); await Store.saveTareaCampo(t.id, 'fin', h); await listo('Tarea cerrada para todos.'); } catch (x) { falla(x); } }));
      d.querySelectorAll('[data-quitar]').forEach(q => q.addEventListener('click', () => Store.saveTareaCampo(t.id, 'plazos/' + q.dataset.quitar, null).then(() => listo('Plazo ampliado quitado.'), falla)));
      b('fechas').addEventListener('click', () => {
        sub.hidden = false; sub.innerHTML = '<label>Se abre<input type="datetime-local" data-i></label><label>Se cierra<input type="datetime-local" data-f></label><button class="ev-btn verde xs" type="button">GUARDAR</button>' + (e === 'cerrada' ? '<p>Esta tarea ya se cerró. Para darle más tiempo a todos es más seguro crear una tarea nueva.</p>' : '');
        const i = sub.querySelector('[data-i]'), f = sub.querySelector('[data-f]'); i.value = T.aCampo(t.inicio); f.value = T.aCampo(t.fin);
        sub.querySelector('button').addEventListener('click', async () => { const a = T.deCampo(i.value), z = T.deCampo(f.value); if (!a || !z || z <= a) { ctx.avisar('La fecha de cierre debe ser posterior a la de inicio.'); return; } try { await Store.saveTareaCampo(t.id, 'inicio', a); await Store.saveTareaCampo(t.id, 'fin', z); await listo('✔ Fechas guardadas.'); } catch (x) { falla(x); } });
      });
      b('quien').addEventListener('click', () => {
        sub.hidden = false; sub.innerHTML = '<div class="tar-quienes"></div><button class="ev-btn verde xs" type="button">GUARDAR</button><p>Quien quites ya no podrá entrar, pero si ya tiene nota se conserva.</p>';
        const caja = sub.querySelector('.tar-quienes'); pintarQuienes(caja, t.cursos, t);
        sub.querySelector('button').addEventListener('click', async () => { const q = leerQuienes(caja); if (q.mal) { ctx.avisar(q.mal); return; } try { if (t.codigo) await asegurar(alumnos(t.cursos).filter(a => T.toca({ parcial: q.parcial || [], solo: q.solo || {} }, a.curso, a.key))); await Store.saveTareaCampo(t.id, 'solo', q.solo); await Store.saveTareaCampo(t.id, 'parcial', q.parcial); await listo('✔ Lista de estudiantes guardada.'); } catch (x) { falla(x); } });
      });
      b('ampliar').addEventListener('click', () => {
        sub.hidden = false; sub.innerHTML = '<label>Estudiante<select>' + gente.map(a => '<option value="' + esc(a.key) + '">' + esc(a.nombre + ' · ' + a.curso) + '</option>').join('') + '</select></label><label>Hasta<input type="datetime-local"></label><button class="ev-btn verde xs" type="button">AMPLIAR</button>';
        const f = sub.querySelector('input'); f.value = T.aCampo(Math.max(t.fin, ahora()) + DIA);
        sub.querySelector('button').addEventListener('click', async () => { const z = T.deCampo(f.value); if (z <= Math.max(t.fin, ahora())) { ctx.avisar('El plazo nuevo debe ser posterior al cierre de la tarea y a este momento.'); return; } try { await Store.saveTareaCampo(t.id, 'plazos/' + sub.querySelector('select').value, z); await listo('✔ Plazo ampliado solo para ese estudiante.'); } catch (x) { falla(x); } });
      });
      Promise.all([Store.quienes('notas', RESULT_PREFIX + t.id), Store.quienes('avances', RESULT_PREFIX + t.id)]).then(([n, a]) => { if (yo !== vuelta) return; const ya = new Set(n), medio = a.filter(k => !ya.has(k)).length;
        d.querySelector('[data-n]').innerHTML = '<b>' + ya.size + '</b> terminaron · <b>' + medio + '</b> a medias · <b>' + Math.max(0, gente.length - ya.size - medio) + '</b> sin empezar, de ' + gente.length; }, () => { d.querySelector('[data-n]').textContent = 'No se pudo contar quién la hizo.'; });
    });
  }

  /* ─── Ventana de resultados: toda la lista, también quien no la ha empezado ─── */
  function resultados(t) {
    const ov = document.createElement('div'); ov.className = 'ev-overlay'; ov.id = 'tarRes'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', 'Resultados de la tarea');
    ov.innerHTML = '<div class="ev-card tar-res"><button class="ev-x" type="button" aria-label="Cerrar">×</button><h2>Resultados · ' + esc(t.titulo) + '</h2><p class="ev-help">Del ' + esc(T.fmtFecha(t.inicio)) + ' al ' + esc(T.fmtFecha(t.fin)) + '</p><div class="ev-bar"><label>Curso <select>' + (t.cursos.length > 1 ? '<option value="">Todos</option>' : '') + t.cursos.map(c => '<option>' + esc(c) + '</option>').join('') + '</select></label><button class="ev-btn azul xs" type="button" data-r>ACTUALIZAR</button><span data-s role="status"></span></div><div class="ev-table" data-t></div></div>';
    const q = s => ov.querySelector(s), tecla = e => { if (e.key === 'Escape') cerrar(); }, cerrar = () => { ov.remove(); document.removeEventListener('keydown', tecla); }; document.addEventListener('keydown', tecla);
    let filas = [], banco = null;
    /* Salidas registradas, por intento: de la nota o, si va a medias, del avance */
    const partesDe = f => (f.r ? [[f.r.intento2 ? 'primer intento' : '', f.r], ['carrera extra', f.r.intento2]].filter(([, x]) => x && x.answers).map(([nombre, x]) => ({ nombre, salidas: x.answers.salidas, descuento: I.restado(x) }))
      : f.a ? [{ nombre: 'intento a medias', aMedias: true, salidas: (I.desempaquetar(f.a) || {}).salidas, descuento: 0 }] : []).filter(p => T.haySalidas(p.salidas));
    const pintar = () => { const c = q('select').value, l = filas.filter(f => !c || f.curso === c), con = l.filter(f => f.r), medio = l.filter(f => f.a && !f.r);
      q('[data-s]').innerHTML = '<b>' + con.length + '</b> terminaron · <b>' + medio.length + '</b> a medias · <b>' + (l.length - con.length - medio.length) + '</b> sin empezar' + (con.length ? ' · promedio <b>' + I.fmtNota(con.reduce((n, f) => n + I.notaFinal(f.r), 0) / con.length) + '</b>' : '');
      q('[data-t]').innerHTML = '<table><thead><tr><th>Estudiante</th><th>Curso</th><th>Estado</th><th>Nota /10</th><th>Aciertos</th><th>Entregó</th><th>Retroalimentación</th><th></th></tr></thead><tbody>' + l.map(f => { const r = f.r, g = r ? I.notaFinal(r) : 0, u = r && r.intento2 ? r.intento2 : r;
        return '<tr><td>' + esc(f.nombre) + '</td><td>' + esc(f.curso) + '</td><td>' + (r ? (r.answers.incompleto ? 'Calificada incompleta' : 'Terminó') : f.a ? 'A medias: ' + (f.a.respondidas || 0) + ' de ' + (f.a.total || t.cuantas) : 'Sin empezar') + (!r && t.plazos[f.key] > Math.max(t.fin, ahora()) ? '<small class="tar-reab">Reabierta hasta el ' + esc(T.fmtFecha(t.plazos[f.key])) + '</small>' : '') + '</td><td>' + (r ? '<b class="ev-pill ' + (g >= 7 ? 'ok' : g >= 5 ? 'mid' : 'low') + '">' + I.fmtNota(g) + '</b>' + (I.conDescuento(r) ? '<small class="tar-menos">−1 por salir del juego</small>' + '<button class="ev-link" type="button" data-perdonar="' + esc(f.key) + '">quitar descuento</button>' : '') : '—') + '</td><td>' + (r ? (u.score || 0) + ' de ' + (u.total || 0) : '—') + '</td><td>' + (r ? esc(new Date(u.timestamp).toLocaleString('es-EC', { timeZone: 'America/Guayaquil', dateStyle: 'short', timeStyle: 'short' })) : '—') + '</td><td>' + (r ? '<button class="ev-btn azul xs" type="button" data-pdf="' + esc(f.key) + '" title="Incluye las respuestas correctas">PDF</button>' : '') + (partesDe(f).length ? ' <button class="ev-btn gris xs" type="button" data-evid="' + esc(f.key) + '" title="Registro de salidas del juego, con hora y duración">EVIDENCIA</button>' : '') + '</td><td>' + (r || f.a ? '<button class="ev-btn amarillo xs" type="button" data-otra="' + esc(f.key) + '" title="Borra lo que hizo en esta tarea y le permite empezar de nuevo, con otras preguntas">DEVOLVER INTENTO</button> ' : '') + (!r && f.toca && ahora() >= T.plazoDe(t, f.key) ? '<button class="ev-btn verde xs" type="button" data-reabrir="' + esc(f.key) + '" title="Le da un plazo nuevo solo a este estudiante">REABRIR</button>' : '') + '</td></tr>'; }).join('') + '</tbody></table>';
      ov.querySelectorAll('[data-otra]').forEach(b => b.addEventListener('click', () => ctx.arm(b, async () => { const f = filas.find(x => x.key === b.dataset.otra), ex = RESULT_PREFIX + t.id; try { if (f.r) await Store.deleteResults(ex, [f.r.id]); await Store.reiniciarIntento(ex, f.key); ctx.avisar(ahora() < T.plazoDe(t, f.key) ? '✔ ' + f.nombre + ' puede empezar de nuevo.' : '✔ Intento devuelto. Pulsa REABRIR para darle un plazo a ' + f.nombre + '.'); lista(); } catch (e) { falla(e); } cargar(); })));
      ov.querySelectorAll('[data-reabrir]').forEach(b => b.addEventListener('click', () => { const f = filas.find(x => x.key === b.dataset.reabrir), d = document.createElement('div'); d.className = 'tar-reabrir';
        d.innerHTML = '<label>Nuevo plazo<input type="datetime-local"></label><button class="ev-btn verde xs" type="button">GUARDAR</button>'; const i = d.querySelector('input'); i.value = T.aCampo(ahora() + DIA).slice(0, 11) + '23:59'; b.replaceWith(d); i.focus();
        d.querySelector('button').addEventListener('click', async () => { const z = T.deCampo(i.value); if (z <= ahora()) { ctx.avisar('El plazo nuevo debe ser posterior a este momento.'); return; }
          try { await Store.saveTareaCampo(t.id, 'plazos/' + f.key, z); t.plazos[f.key] = z; ctx.avisar('✔ Reabierta para ' + f.nombre + '. Entra con el mismo enlace.'); pintar(); ctx.refrescar().then(lista); } catch (e) { falla(e); } }); }));
      ov.querySelectorAll('[data-perdonar]').forEach(b => b.addEventListener('click', () => ctx.arm(b, async () => { const f = filas.find(x => x.key === b.dataset.perdonar), { id, ...r } = f.r, sin = x => Object.assign({}, x, { answers: Object.assign({}, x.answers, { descuento: 0 }) });
        try { await Store.saveResult(Object.assign(sin(r), r.intento2 ? { intento2: sin(r.intento2) } : null)); ctx.avisar('✔ Descuento quitado a ' + f.nombre + '.'); } catch (e) { falla(e); } cargar(); })));
      ov.querySelectorAll('[data-evid]').forEach(b => b.addEventListener('click', async () => { b.disabled = true; const f = filas.find(x => x.key === b.dataset.evid), r = f.r;
        try { await T.pdfEvidencia({ fila: r || f.a, partes: partesDe(f), t, juego: document.title.replace(/^Panel docente · /, ''), nota: r ? I.fmtNota(I.notaFinal(r)).replace('.', ',') + ' sobre 10' + (I.conDescuento(r) ? ', con el punto menos incluido' : '') : 'Todavía sin nota' }); } catch (e) { falla(e); } b.disabled = false; }));
      ov.querySelectorAll('[data-pdf]').forEach(b => b.addEventListener('click', async () => { b.disabled = true; try { banco = banco || await Store.getTareaBanco(t.id); await T.pdfDeNota(filas.find(f => f.key === b.dataset.pdf).r, t, banco, false); } catch (e) { falla(e); } b.disabled = false; })); };
    const cargar = async () => { q('[data-s]').textContent = 'Cargando…'; try { const ex = RESULT_PREFIX + t.id, [rs, av] = await Promise.all([Store.listResults(ex), Store.listAvances(ex)]), por = new Map(rs.filter(L.isCompletedRow).map(r => [Store.studentKey(r), r])), med = new Map(av.map(a => [a.id, a])), g = asignados(t), en = new Set(g.map(a => a.key));
        /* quien ya no está en la nómina pero tiene nota también sale */
        por.forEach((r, k) => { if (!en.has(k)) g.push({ key: k, nombre: (r.student_lastname || '') + ', ' + (r.student_name || ''), curso: r.course }); }); filas = g.map(a => Object.assign(a, { toca: en.has(a.key), r: por.get(a.key), a: med.get(a.key) })); pintar(); } catch (e) { q('[data-s]').textContent = 'No se pudieron leer los resultados (' + e.message + ').'; } };
    q('.ev-x').addEventListener('click', cerrar); q('[data-r]').addEventListener('click', cargar); q('select').addEventListener('change', pintar); document.body.append(ov); q('.ev-x').focus(); cargar();
  }

  $('codCurso').addEventListener('change', () => { $('codMsg').textContent = ''; pintarCodigos(); }); $('codGenerar').addEventListener('click', () => generar(delCurso().filter(a => !huellas[a.key])).then(lista));
  $('codImprimir').addEventListener('click', imprimir); $('codVer').addEventListener('click', () => { ver = !ver; $('codVer').textContent = ver ? 'OCULTAR NÚMEROS' : 'MOSTRAR NÚMEROS'; $('codVer').setAttribute('aria-pressed', String(ver)); pintarCodigos(); });
  $('codCopiar').addEventListener('click', ev => { const l = conocidos(); ctx.copy(delCurso().filter(a => vigente(a, l)).map(a => a.nombre + '\t' + vigente(a, l)).join('\n'), ev.currentTarget); });
  $('tarCursos').addEventListener('change', quienesNueva); $('tarTema').addEventListener('change', cursosDelTema); $('tarCrear').addEventListener('click', crear);
  return { async abrir() { await ctx.refrescar(); formulario(); await codigos(); lista(); } };
}
