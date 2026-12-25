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
    '<p class="ev-help">Una tarea se hace <b>fuera de clase</b>, con fecha de inicio y de fin y <b>un solo intento</b>. El estudiante solo necesita el enlace: entra y elige su nombre. <b>No hace falta ACTIVAR 45 MIN</b> ni abrir la sala: manda solo su plazo, y su nota queda aparte de la nota de clase. Si el estudiante cambia de pestaña, la primera vez recibe una advertencia y la segunda pierde 1 punto, que puedes devolverle en VER RESULTADOS. Las horas son de Ecuador.</p>' +
    '<h3>Nueva tarea</h3><div class="ev-form"><label>Tema<select id="tarTema"></select></label><label>Preguntas por estudiante<input type="number" id="tarCuantas" min="1" step="1"></label><label>Se abre<input type="datetime-local" id="tarIni"></label><label>Se cierra<input type="datetime-local" id="tarFin"></label></div>' +
    '<div class="tar-cursos" id="tarCursos" role="group" aria-label="Cursos"></div><p class="ev-help">«Se abre» empieza a las 00:00 del día (algunos navegadores lo muestran como 12:00 AM). Si esa hora ya pasó, la tarea queda abierta apenas la creas.</p>' +
    '<div class="ev-row"><button class="ev-btn verde" id="tarCrear" type="button">CREAR TAREA</button></div><div id="tarMsg" role="status"></div>' +
    '<h3>Tareas creadas</h3><div id="tarLista"></div></section>');
  const $ = id => document.getElementById(id), nota = (html, mal) => { $('tarMsg').innerHTML = '<p class="' + (mal ? 'ev-bad' : 'ev-good') + '">' + html + '</p>'; };
  const falla = e => ctx.avisar('No se pudo (' + e.message + ')');
  const claveDe = (course, full) => { const p = L.parseName(full); return Store.studentKey({ course, student_lastname: p.lastname, student_name: p.name }); };
  const alumnos = cursos => { const r = ctx.nomina().roster; return cursos.flatMap(c => (r[c] || []).map(n => ({ key: claveDe(c, n), nombre: n, curso: c }))); };

  /* ─── Crear ─── */
  function cursosDelTema() { const b = ctx.bancos().find(x => x.code === $('tarTema').value), r = ctx.nomina().roster, marcados = new Set([...$('tarCursos').querySelectorAll('input:checked')].map(i => i.value));
    const cs = Object.keys(r).sort((a, c) => (c.startsWith(b && b.level || '-') - a.startsWith(b && b.level || '-')) || a.localeCompare(c, 'es', { numeric: true }));
    $('tarCursos').innerHTML = cs.length ? cs.map(c => '<label><input type="checkbox" value="' + esc(c) + '"' + (marcados.has(c) ? ' checked' : '') + '> ' + esc(c) + ' (' + r[c].length + ')</label>').join('') : 'Primero carga las nóminas.';
    const max = Math.min(JUEGO.maxPreguntas, (b && b.total) || JUEGO.maxPreguntas); $('tarCuantas').max = String(max); if (!$('tarCuantas').value || +$('tarCuantas').value > max) $('tarCuantas').value = String(Math.min(15, max)); }
  function formulario() {
    const v = $('tarTema').value; const bs = ctx.bancos();   /* por nivel; dentro de cada uno, primero lo último que se subió */
    $('tarTema').innerHTML = [...new Set(bs.map(b => b.level || ''))].sort((a, b) => !a - !b || a.localeCompare(b)).map(n => '<optgroup label="' + esc(n || 'Sin nivel') + '">' + bs.filter(b => (b.level || '') === n).map(b => '<option value="' + esc(b.code) + '">' + esc((n ? n + ' · ' : '') + b.title) + '</option>').join('') + '</optgroup>').join(''); if (v) $('tarTema').value = v;
    if (!$('tarIni').value) { const h = ahora(); $('tarIni').value = T.aCampo(h).slice(0, 11) + '00:00'; $('tarFin').value = T.aCampo(h + 3 * DIA).slice(0, 11) + '23:59'; }   /* desde las 00:00 de hoy: la tarea nace abierta */
    cursosDelTema();
  }
  async function crear() {
    const ada = $('tarTema').value, cursos = [...$('tarCursos').querySelectorAll('input:checked')].map(i => i.value), inicio = T.deCampo($('tarIni').value), fin = T.deCampo($('tarFin').value), n = Math.round(+$('tarCuantas').value);
    const mal = !ada ? 'Elige un tema.' : !cursos.length ? 'Marca al menos un curso.' : !inicio || !fin ? 'Completa las dos fechas.' : fin <= inicio ? 'La fecha de cierre debe ser posterior a la de inicio.' : fin <= ahora() ? 'La fecha de cierre ya pasó.' : !(n >= 1 && n <= +$('tarCuantas').max) ? 'Las preguntas deben estar entre 1 y ' + $('tarCuantas').max + '.' : '';
    if (mal) { nota(mal, true); return; }
    $('tarCrear').disabled = true; nota('Creando la tarea…');
    try {
      const b = await Store.getBank(ada); if (!b) throw new Error('no se pudo leer el banco');
      const id = T.nuevoId(), st = await Store.getSettings(RESULT_PREFIX + ada);
      await Store.saveSettings(RESULT_PREFIX + id, Object.assign({}, st, { questions: n, open: true }));
      await Store.crearTarea(id, { titulo: b.title, ada, nivel: b.level || '', cursos, cuantas: n, total: b.questions.length, inicio, fin, sorteo: id + Date.now().toString(36), creada: new Date().toISOString() }, b.questions);
      await ctx.refrescar(); nota('✔ Tarea creada. <button class="ev-btn azul xs" type="button" id="tarEnlace">COPIAR ENLACE</button> y envíalo a tus estudiantes: solo necesitan ese enlace.'); $('tarEnlace').addEventListener('click', ev => ctx.copy(shortLink(id), ev.currentTarget));
      $('tarCursos').querySelectorAll('input').forEach(i => { i.checked = false; });
    } catch (e) { nota('No se pudo crear la tarea (' + esc(e.message) + ').', true); }
    $('tarCrear').disabled = false; lista();
  }

  /* ─── Lista ─── */
  let vuelta = 0;
  function lista() {
    const ts = ctx.tareas(), yo = ++vuelta;
    $('tarLista').innerHTML = ts.length ? '' : '<p class="ev-help">Todavía no hay tareas.</p>';
    ts.forEach(t => {
      const d = document.createElement('div'), e = T.etapa(t), gente = alumnos(t.cursos), amp = Object.entries(t.plazos).map(([k, ms]) => ({ k, ms, a: gente.find(x => x.key === k) }));
      d.className = 'tar-item ' + e; d.dataset.tarea = t.id;
      d.innerHTML = '<h4>' + esc(t.titulo) + '<span class="tar-est">' + ETAPA[e] + '</span></h4><p>' + esc(t.cursos.join(', ')) + ' · ' + t.cuantas + ' preguntas</p><p>Del <b>' + esc(T.fmtFecha(t.inicio)) + '</b> al <b>' + esc(T.fmtFecha(t.fin)) + '</b></p><p data-n>Contando…</p>' +
        (amp.length ? '<p>Plazo ampliado: ' + amp.map(x => esc(x.a ? x.a.nombre : x.k) + ', hasta el ' + esc(T.fmtFecha(x.ms)) + ' <button class="ev-link" type="button" data-quitar="' + esc(x.k) + '">quitar</button>').join(' · ') + '</p>' : '') +
        '<div class="tar-btns"><button class="ev-btn azul xs" data-a="copiar" type="button">COPIAR ENLACE</button><button class="ev-btn verde xs" data-a="res" type="button">VER RESULTADOS</button>' + (e === 'programada' ? '<button class="ev-btn amarillo xs" data-a="abrir" type="button">ABRIR AHORA</button>' : '') + '</div><details class="tar-mas"><summary>Más opciones</summary><div class="tar-btns"><button class="ev-btn gris xs" data-a="ver" type="button">NOTAS, EXCEL E IDUKAY</button><button class="ev-btn amarillo xs" data-a="fechas" type="button">CAMBIAR FECHAS</button><button class="ev-btn amarillo xs" data-a="ampliar" type="button">AMPLIAR A UN ESTUDIANTE</button>' +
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
        sub.hidden = false; sub.innerHTML = '<label>Se abre<input type="datetime-local" data-i></label><label>Se cierra<input type="datetime-local" data-f></label><button class="ev-btn verde xs" type="button">GUARDAR</button>' + (e === 'cerrada' ? '<p>Esta tarea ya se cerró: quien entró después pudo ver las respuestas correctas. Para darle más tiempo a todos es más seguro crear una tarea nueva.</p>' : '');
        const i = sub.querySelector('[data-i]'), f = sub.querySelector('[data-f]'); i.value = T.aCampo(t.inicio); f.value = T.aCampo(t.fin);
        sub.querySelector('button').addEventListener('click', async () => { const a = T.deCampo(i.value), z = T.deCampo(f.value); if (!a || !z || z <= a) { ctx.avisar('La fecha de cierre debe ser posterior a la de inicio.'); return; } try { await Store.saveTareaCampo(t.id, 'inicio', a); await Store.saveTareaCampo(t.id, 'fin', z); await listo('✔ Fechas guardadas.'); } catch (x) { falla(x); } });
      });
      b('ampliar').addEventListener('click', () => {
        sub.hidden = false; sub.innerHTML = '<label>Estudiante<select>' + gente.map(a => '<option value="' + esc(a.key) + '">' + esc(a.nombre + ' · ' + a.curso) + '</option>').join('') + '</select></label><label>Hasta<input type="datetime-local"></label><button class="ev-btn verde xs" type="button">AMPLIAR</button><p>Mientras alguien tenga plazo, nadie verá las respuestas correctas.' + (e === 'cerrada' ? ' Esta tarea ya se cerró: puede que algunos ya las hayan visto.' : '') + '</p>';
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
    const pintar = () => { const c = q('select').value, l = filas.filter(f => !c || f.curso === c), con = l.filter(f => f.r), medio = l.filter(f => f.a && !f.r);
      q('[data-s]').innerHTML = '<b>' + con.length + '</b> terminaron · <b>' + medio.length + '</b> a medias · <b>' + (l.length - con.length - medio.length) + '</b> sin empezar' + (con.length ? ' · promedio <b>' + I.fmtNota(con.reduce((n, f) => n + I.notaFinal(f.r), 0) / con.length) + '</b>' : '');
      q('[data-t]').innerHTML = '<table><thead><tr><th>Estudiante</th><th>Curso</th><th>Estado</th><th>Nota /10</th><th>Aciertos</th><th>Entregó</th><th>Retroalimentación</th><th></th></tr></thead><tbody>' + l.map(f => { const r = f.r, g = r ? I.notaFinal(r) : 0, u = r && r.intento2 ? r.intento2 : r;
        return '<tr><td>' + esc(f.nombre) + '</td><td>' + esc(f.curso) + '</td><td>' + (r ? (r.answers.incompleto ? 'Calificada incompleta' : 'Terminó') : f.a ? 'A medias: ' + (f.a.respondidas || 0) + ' de ' + (f.a.total || t.cuantas) : 'Sin empezar') + '</td><td>' + (r ? '<b class="ev-pill ' + (g >= 7 ? 'ok' : g >= 5 ? 'mid' : 'low') + '">' + I.fmtNota(g) + '</b>' + (I.conDescuento(r) ? '<small class="tar-menos">−1 por cambiar de pestaña</small>' + '<button class="ev-link" type="button" data-perdonar="' + esc(f.key) + '">quitar descuento</button>' : '') : '—') + '</td><td>' + (r ? (u.score || 0) + ' de ' + (u.total || 0) : '—') + '</td><td>' + (r ? esc(new Date(u.timestamp).toLocaleString('es-EC', { timeZone: 'America/Guayaquil', dateStyle: 'short', timeStyle: 'short' })) : '—') + '</td><td>' + (r ? '<button class="ev-btn azul xs" type="button" data-pdf="' + esc(f.key) + '" title="Incluye las respuestas correctas">PDF</button>' : '') + '</td><td>' + (r || f.a ? '<button class="ev-btn amarillo xs" type="button" data-otra="' + esc(f.key) + '" title="Borra lo que hizo en esta tarea y le permite empezar de nuevo, con otras preguntas">DEVOLVER INTENTO</button>' : '') + '</td></tr>'; }).join('') + '</tbody></table>';
      ov.querySelectorAll('[data-otra]').forEach(b => b.addEventListener('click', () => ctx.arm(b, async () => { const f = filas.find(x => x.key === b.dataset.otra), ex = RESULT_PREFIX + t.id; try { if (f.r) await Store.deleteResults(ex, [f.r.id]); await Store.reiniciarIntento(ex, f.key); ctx.avisar('✔ ' + f.nombre + ' puede empezar de nuevo.'); lista(); } catch (e) { falla(e); } cargar(); })));
      ov.querySelectorAll('[data-perdonar]').forEach(b => b.addEventListener('click', () => ctx.arm(b, async () => { const f = filas.find(x => x.key === b.dataset.perdonar), { id, ...r } = f.r, sin = x => Object.assign({}, x, { answers: Object.assign({}, x.answers, { descuento: 0 }) });
        try { await Store.saveResult(Object.assign(sin(r), r.intento2 ? { intento2: sin(r.intento2) } : null)); ctx.avisar('✔ Descuento quitado a ' + f.nombre + '.'); } catch (e) { falla(e); } cargar(); })));
      ov.querySelectorAll('[data-pdf]').forEach(b => b.addEventListener('click', async () => { b.disabled = true; try { banco = banco || await Store.getTareaBanco(t.id); await T.pdfDeNota(filas.find(f => f.key === b.dataset.pdf).r, t, banco, false); } catch (e) { falla(e); } b.disabled = false; })); };
    const cargar = async () => { q('[data-s]').textContent = 'Cargando…'; try { const ex = RESULT_PREFIX + t.id, [rs, av] = await Promise.all([Store.listResults(ex), Store.listAvances(ex)]), por = new Map(rs.filter(L.isCompletedRow).map(r => [Store.studentKey(r), r])), med = new Map(av.map(a => [a.id, a])), g = alumnos(t.cursos), en = new Set(g.map(a => a.key));
        /* quien ya no está en la nómina pero tiene nota también sale */
        por.forEach((r, k) => { if (!en.has(k)) g.push({ key: k, nombre: (r.student_lastname || '') + ', ' + (r.student_name || ''), curso: r.course }); }); filas = g.map(a => Object.assign(a, { r: por.get(a.key), a: med.get(a.key) })); pintar(); } catch (e) { q('[data-s]').textContent = 'No se pudieron leer los resultados (' + e.message + ').'; } };
    q('.ev-x').addEventListener('click', cerrar); q('[data-r]').addEventListener('click', cargar); q('select').addEventListener('change', pintar); document.body.append(ov); q('.ev-x').focus(); cargar();
  }

  $('tarTema').addEventListener('change', cursosDelTema); $('tarCrear').addEventListener('click', crear);
  return { async abrir() { await ctx.refrescar(); formulario(); lista(); } };
}
