/* Panel, INTENTOS EN CURSO: cerrar de una vez los intentos a medias. Es el mismo archivo en la base y en el kart.
   Con respuestas → se registra la nota. Sin respuestas → el intento vacío se borra, sin nota.
   Nada se cierra sin revisarlo antes. Quedan sin marcar: quien respondió menos de la mitad, quien no respondió nada,
   quien envió algo hace poco (puede estar jugando) y quien tiene permiso para terminar otro día. */
import * as I from './intentos.js';

const RECIENTE = 5 * 60000;
const respuestas = a => ((I.desempaquetar(a) || {}).answered || []).filter(x => x && typeof x === 'object');
const CSS_ = '.ci-caja{margin:12px 0;padding:14px;border:3px solid #14203c;border-radius:12px;background:#fff;color:#14203c;font-size:15px;line-height:1.45}.ci-caja p{margin:0 0 10px;color:#14203c}.ci-caja h3{margin:0 0 8px;font-size:18px;color:#14203c}' +
  '.ci-op{display:flex;flex-wrap:wrap;gap:10px 18px;margin-bottom:10px}.ci-op select{font:inherit;padding:6px 8px;max-width:100%}.ci-lista{max-height:46vh;overflow:auto;margin:8px 0 12px}' +
  '.ci-lista label{display:grid;grid-template-columns:24px minmax(0,1.4fr) minmax(0,1.6fr) 64px;gap:4px 10px;align-items:center;padding:7px 4px;border-top:1px solid #d5dbe8}.ci-lista label.ci-ojo{background:#fff4cf}.ci-lista strong{text-align:right}.ci-lista small{display:block}.ci-bot{display:flex;flex-wrap:wrap;gap:10px}';

/* clases: {ok, no, abrir} · curso: el filtro del panel · nota(aciertos, total) · calificar(avance, sobre) · borrar(avance) · releer() → avances de ahora · permiso(avance) → bool · alTerminar(mensaje) */
export function botonCerrarIntentos({ caja, lista, curso = '', examId = '', clases, esc, nota, releer, calificar, borrar, permiso = () => false, alTerminar }) {
  if (!lista.length) return;
  if (!document.getElementById('ci-css')) { const s = document.createElement('style'); s.id = 'ci-css'; s.textContent = CSS_; document.head.append(s); }
  const abrir = document.createElement('button'); abrir.type = 'button'; abrir.id = 'ciAbrir'; abrir.className = clases.abrir; abrir.textContent = 'CERRAR INTENTOS';
  const c = document.createElement('div'); c.className = 'ci-caja'; c.id = 'ciCaja'; c.hidden = true; caja.prepend(abrir, c);
  const todos = lista.map(a => {
    const r = respuestas(a), n = r.length, total = Number(a.total) || n;
    const hace = Date.now() - Date.parse(a.actualizado || 0), porque = permiso(a) ? 'tiene tu permiso para terminar' : hace < RECIENTE ? 'puede estar jugando ahora' : !n ? 'no respondió nada' : n * 2 < total ? 'respondió menos de la mitad' : '';
    return { a, id: a.id, nombre: ((a.student_lastname || '') + ' ' + (a.student_name || '')).trim(), curso: a.course || '', intento: a.intento || 1, n, total, ok: r.filter(x => x.ok).length, menos: I.descuentoDe(examId, (I.desempaquetar(a) || {}).salidas), porque, va: !porque };
  }).sort((x, y) => x.curso.localeCompare(y.curso) || x.nombre.localeCompare(y.nombre));
  const cursos = [...new Set(todos.map(x => x.curso))]; let de = cursos.includes(curso) ? curso : '', sobre = 'respondidas', armado = 0, ocupado = false;
  const lleva = x => x.n ? I.restar(nota(x.ok, sobre === 'respondidas' ? x.n : x.total), x.menos) : null, vista = () => todos.filter(x => !de || x.curso === de), van = () => vista().filter(x => x.va);
  c.innerHTML = '<h3>Cerrar intentos</h3><p>Se registra la nota de los estudiantes marcados y ya no podrán continuar ese intento. A quien no marques, su avance le queda guardado.</p>' +
    '<div class="ci-op"><label>Curso <select data-ci="curso"><option value="">Todos</option>' + cursos.map(k => '<option' + (k === de ? ' selected' : '') + '>' + esc(k) + '</option>').join('') + '</select></label>' +
    '<label>Nota <select data-ci="sobre"><option value="respondidas">Aciertos entre preguntas respondidas</option><option value="total">Aciertos entre todas las preguntas</option></select></label></div>' +
    '<p class="ci-txt" aria-live="polite"></p><div class="ci-lista"></div><div class="ci-bot"><button type="button" class="' + clases.ok + '" data-ci="ok"></button><button type="button" class="' + clases.no + '" data-ci="no">CANCELAR</button></div>';
  const q = x => c.querySelector(x), ok = q('[data-ci=ok]');
  const desarmar = () => { clearTimeout(armado); armado = 0; };
  function rotulo() {
    const v = van(), notas = v.filter(x => x.n).length, vacios = v.length - notas, fuera = vista().length - v.length;
    ok.disabled = !v.length; ok.textContent = !v.length ? 'NINGUNO MARCADO' : v.length === 1 ? 'CERRAR 1 INTENTO' : 'CERRAR ' + v.length + ' INTENTOS';
    q('.ci-txt').textContent = (notas === 1 ? 'Se registrará 1 nota.' : 'Se registrarán ' + notas + ' notas.') + (vacios ? ' ' + (vacios === 1 ? 'Se borrará 1 intento vacío, sin nota.' : 'Se borrarán ' + vacios + ' intentos vacíos, sin nota.') : '') + (fuera ? ' ' + (fuera === 1 ? '1 queda' : fuera + ' quedan') + ' sin marcar.' : '');
  }
  function pintar() {
    desarmar();
    q('.ci-lista').innerHTML = vista().map(x => { const g = lleva(x); return '<label class="' + (x.porque ? 'ci-ojo' : '') + '"><input type="checkbox" value="' + esc(x.id) + '"' + (x.va ? ' checked' : '') + '><b>' + esc(x.nombre) + '</b><span>' + esc(x.curso) + (x.intento === 2 ? ' · 2.º intento' : '') + ' · ' + x.ok + (x.ok === 1 ? ' acierto, ' : ' aciertos, ') + x.n + ' de ' + x.total + ' respondidas' + (x.porque ? '<small>⚠ ' + x.porque + '</small>' : '') + '</span><strong>' + (g === null ? 'sin nota' : g.toFixed(1)) + '</strong></label>'; }).join('');
    q('.ci-lista').querySelectorAll('input').forEach(i => i.addEventListener('change', () => { todos.find(x => x.id === i.value).va = i.checked; desarmar(); rotulo(); }));
    rotulo();
  }
  abrir.addEventListener('click', () => { if (ocupado) return; c.hidden = !c.hidden; if (!c.hidden) pintar(); else desarmar(); });
  q('[data-ci=no]').addEventListener('click', () => { desarmar(); c.hidden = true; });
  q('[data-ci=curso]').addEventListener('change', e => { de = e.target.value; pintar(); });
  q('[data-ci=sobre]').addEventListener('change', e => { sobre = e.target.value; pintar(); });
  ok.addEventListener('click', async () => {
    if (ocupado) return;
    if (!armado) { ok.textContent = '¿SEGURO? PULSA OTRA VEZ'; armado = setTimeout(() => { armado = 0; rotulo(); }, 8000); return; }
    desarmar(); ocupado = true; c.querySelectorAll('button,select,input').forEach(x => { x.disabled = true; });
    let notas = 0, vacios = 0; const mal = [], v = van(); let ahora;
    /* Se cierra con lo que hay guardado en este momento: pudo llegar otra respuesta desde que se abrió la lista */
    try { ahora = Object.fromEntries((await releer()).map(a => [a.id, a])); } catch (e) { alTerminar('No se pudo cerrar ninguno: revisa el internet e inténtalo otra vez.'); return; }
    for (const x of v) {
      ok.textContent = 'CERRANDO… ' + (notas + vacios + mal.length + 1) + ' de ' + v.length;
      try {
        const a = ahora[x.id]; if (!a) throw new Error('ya no está en curso');
        if (x.n) { await calificar(Object.assign({}, a, { id: x.id }), sobre); notas++; }
        else if (respuestas(a).length || a.respondidas > 0) throw new Error('ya tiene respuestas: revísalo otra vez');
        else { await borrar(x.a); vacios++; }
      } catch (e) { mal.push(x.nombre + ' (' + e.message + ')'); }
    }
    alTerminar((notas + vacios ? '✔ ' : '⚠ ') + (notas === 1 ? '1 nota registrada' : notas || !vacios ? notas + ' notas registradas' : '') + (vacios ? (notas ? ' y ' : '') + (vacios === 1 ? '1 intento vacío borrado' : vacios + ' intentos vacíos borrados') : '') + '.' + (mal.length ? ' No se pudo con: ' + mal.join(', ') + '.' : ''));
  });
}
