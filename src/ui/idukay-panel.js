/* Panel docente: LLENAR PLANTILLA DE IDUKAY. El archivo se abre, se llena y se descarga en este equipo; nada se envía ni se guarda. */
import { leerPlantilla, emparejar, llenar, contradice } from '../idukay.js';
import { escapeHtml as esc } from './logic.js';
/* cursos() → [{ course, lista: [{ nombre: 'APELLIDOS, NOMBRES', nota: 8.5 | null, estado }] }] de la evaluación que se ve en NOTAS */
export function iniciarIdukay({ boton, archivo, caja, cursos, evaluacion, fmt, avisar }) {
  let CFB = null, bytes = null, P = null, nombre = '', curso = '', col = '', mano = new Map(), reemplazar = new Set(), seguro = false;
  const cerrar = () => { P = bytes = null; caja.hidden = true; caja.innerHTML = ''; };
  const error = m => { cerrar(); caja.hidden = false; caja.innerHTML = '<p class="t-bad idu-msg">No se pudo usar el archivo: ' + esc(m) + '.</p>'; };
  boton.addEventListener('click', () => archivo.click());
  archivo.addEventListener('change', async () => {
    const f = archivo.files[0]; archivo.value = ''; if (!f) return;
    try {
      CFB = CFB || (await import('../vendor/xlsx.mjs')).CFB; bytes = new Uint8Array(await f.arrayBuffer()); P = leerPlantilla(CFB, bytes);
      nombre = f.name; col = P.columnas.length === 1 ? P.columnas[0].col : ''; mano = new Map(); reemplazar = new Set(); curso = ''; seguro = false; pintar(); caja.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } catch (e) { console.warn(e); error(e.message); }
  });
  /* El curso se reconoce por los nombres: debe calzar al menos la mitad de la plantilla */
  function calcular() {
    const idu = P.estudiantes.map(e => e.nombre), cs = cursos().map(c => ({ c, m: emparejar(idu, c.lista.map(x => x.nombre)) })).sort((a, b) => b.m.size - a.m.size), g = cs[0];
    if (!g || g.m.size * 2 < idu.length) return null;
    if (curso !== g.c.course) { curso = g.c.course; mano = new Map(); }
    const m = new Map(g.m); mano.forEach((j, i) => { if (j < 0) m.delete(i); else m.set(i, j); });
    const usados = new Set(m.values()), filas = P.estudiantes.map((e, i) => {
      const j = m.has(i) ? m.get(i) : -1, x = j >= 0 ? g.c.lista[j] : null, hay = col && col in e.notas ? e.notas[col] : null, nota = x && x.nota != null ? x.nota : null;
      const igual = hay != null && nota != null && Number(hay) === nota, escribe = nota != null && !igual && (hay == null || reemplazar.has(e.fila));
      return { e, i, x, hay, nota, igual, escribe, dudoso: !g.m.has(i) };
    });
    /* Sin nota en su paralelo, pero con nota guardada en otro: se avisa y no se escribe */
    filas.forEach(f => { if (f.nota != null) return; for (const o of cs) { if (o === g || !o.m.has(f.i)) continue; const y = o.c.lista[o.m.get(f.i)]; if (y.nota != null) f.otro = { course: o.c.course, nota: y.nota }; } });
    return { g, filas, choca: contradice(P.hoja, g.c.course), otros: filas.filter(f => f.otro).length, libres: g.c.lista.map((x, j) => ({ x, j })).filter(o => !usados.has(o.j)) };
  }
  function pintar() {
    if (!P) return; const R = calcular(); caja.hidden = false;
    if (!R) { caja.innerHTML = '<p class="t-bad idu-msg">Los nombres de esta plantilla (' + esc(P.titulo) + ') no corresponden a ningún curso de la evaluación que estás viendo: <b>' + esc(evaluacion()) + '</b>. Elige arriba la evaluación correcta o revisa que la plantilla sea de ese curso.</p><button class="mk-btn mk-xs" data-idu="cerrar">CERRAR</button>'; enlazar(); return; }
    const n = R.filas.filter(f => f.escribe).length, chocan = R.filas.filter(f => f.hay != null && f.nota != null && !f.igual), sinNota = R.filas.filter(f => f.x && f.nota == null).length, sinPareja = R.filas.filter(f => !f.x).length;
    caja.innerHTML = '<h3 class="nm-h">Plantilla de Idukay · ' + esc(P.titulo) + '</h3>' +
      '<p class="t-help">Notas de <b>' + esc(evaluacion()) + '</b>. El paralelo se reconoce por los nombres. El archivo se llena en este equipo: no se envía ni se guarda en internet.</p>' +
      '<p class="idu-par">Las notas van a: <b>' + esc(R.g.c.course) + '</b> <span>' + R.g.m.size + ' de ' + P.estudiantes.length + ' nombres coinciden' + (P.hoja ? ' · hoja de Idukay: ' + esc(P.hoja) : '') + '</span></p>' +
      (R.choca ? '<p class="t-bad idu-msg"><b>Revisa el paralelo.</b> Los nombres son de ' + esc(R.g.c.course) + ', pero la hoja de Idukay dice «' + esc(P.hoja) + '». <label><input type="checkbox" id="iduSeguro"' + (seguro ? ' checked' : '') + '> Ya lo revisé: es la plantilla correcta</label></p>' : '') +
      (R.otros ? '<p class="t-bad idu-msg">' + R.otros + (R.otros === 1 ? ' estudiante tiene' : ' estudiantes tienen') + ' la nota guardada en otro curso o paralelo. No se escribe: revísalo en la tabla.</p>' : '') +
      '<div class="t-actions"><label class="idu-col">¿En qué columna van? <select id="iduCol"><option value="">Elige…</option>' + P.columnas.map(c => '<option value="' + c.col + '"' + (c.col === col ? ' selected' : '') + '>' + esc(c.codigo + ' · ' + c.nombre) + '</option>').join('') + '</select></label>' +
      '<button class="mk-btn mk-green mk-sm" data-idu="bajar"' + (n && (!R.choca || seguro) ? '' : ' disabled') + '>DESCARGAR LLENA (' + n + (n === 1 ? ' NOTA)' : ' NOTAS)') + '</button><button class="mk-btn mk-xs" data-idu="cerrar">CERRAR</button></div>' +
      (col ? '<p class="idu-res">' + [n + ' por escribir', sinNota + ' sin rendir (quedan vacías)', chocan.length + ' ya tenían otra nota', sinPareja + ' sin reconocer'].join(' · ') + '</p>' : '<p class="idu-res">Elige la columna para ver qué se va a escribir.</p>') +
      (chocan.length ? '<label class="idu-todas"><input type="checkbox" id="iduTodas"' + (chocan.every(f => reemplazar.has(f.e.fila)) ? ' checked' : '') + '> Reemplazar todas las notas que ya existen (' + chocan.length + ')</label>' : '') +
      '<div class="table-wrap idu-tabla"><table><thead><tr><th>Estudiante en Idukay</th><th>En el juego</th><th>Nota en la plantilla</th><th>Nota del juego</th><th>Resultado</th></tr></thead><tbody>' + R.filas.map(f =>
        '<tr class="' + (f.escribe ? 'idu-si' : !f.x ? 'idu-no' : '') + '"><td>' + esc(f.e.nombre) + '</td><td>' + (f.dudoso
          ? '<select data-mano="' + f.i + '"><option value="-1">No reconocido: elige…</option>' + (f.x ? '<option selected value="' + R.g.c.lista.indexOf(f.x) + '">' + esc(f.x.nombre) + '</option>' : '') + R.libres.map(o => '<option value="' + o.j + '">' + esc(o.x.nombre) + '</option>').join('') + '</select>' : esc(f.x ? f.x.nombre : '')) + '</td><td>' +
        (f.hay != null ? esc(typeof f.hay === 'number' ? fmt(f.hay) : f.hay) : '—') + '</td><td>' + (f.nota != null ? fmt(f.nota) : esc(f.x ? f.x.estado : '—') + (f.otro ? ' <b class="idu-otro">Tiene ' + fmt(f.otro.nota) + ' en ' + esc(f.otro.course) + '</b>' : '')) + '</td><td>' +
        (!col ? '' : f.igual ? 'Ya está igual' : f.hay != null && f.nota != null ? '<label><input type="checkbox" data-reem="' + f.e.fila + '"' + (reemplazar.has(f.e.fila) ? ' checked' : '') + '> Reemplazar</label>' : f.escribe ? '✔ Se escribe ' + fmt(f.nota) : f.hay != null ? 'Se conserva' : 'Queda vacía') + '</td></tr>').join('') + '</tbody></table></div>';
    enlazar(R);
  }
  function enlazar(R) {
    caja.querySelector('[data-idu=cerrar]').addEventListener('click', cerrar); if (!R) return;
    caja.querySelector('#iduCol').addEventListener('change', function () { col = this.value; reemplazar = new Set(); pintar(); });
    const q = caja.querySelector('#iduSeguro'); if (q) q.addEventListener('change', () => { seguro = q.checked; pintar(); });
    const t = caja.querySelector('#iduTodas'); if (t) t.addEventListener('change', () => { R.filas.forEach(f => { if (f.hay != null && f.nota != null && !f.igual) reemplazar[t.checked ? 'add' : 'delete'](f.e.fila); }); pintar(); });
    caja.querySelectorAll('[data-reem]').forEach(c => c.addEventListener('change', () => { reemplazar[c.checked ? 'add' : 'delete'](+c.dataset.reem); pintar(); }));
    caja.querySelectorAll('[data-mano]').forEach(s => s.addEventListener('change', () => { mano.set(+s.dataset.mano, +s.value); pintar(); }));
    caja.querySelector('[data-idu=bajar]').addEventListener('click', () => {
      try {
        const cambios = new Map(R.filas.filter(f => f.escribe).map(f => [f.e.fila, f.nota])), out = llenar(CFB, bytes, col, cambios), a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); a.download = nombre; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        avisar('✔ Plantilla llena con ' + cambios.size + (cambios.size === 1 ? ' nota' : ' notas') + ' de ' + R.g.c.course + '. Súbela a Idukay.');
      } catch (e) { console.warn(e); error(e.message); }
    });
  }
  return { refrescar: pintar };
}
