/* Panel docente: plantillas de Idukay precargadas con las notas de la evaluación.
   Las plantillas quedan SOLO en este navegador (localStorage), para tenerlas listas al terminar la carrera; nunca van a Firebase.
   Protecciones: solo se escribe la columna de la ADA ligada a la evaluación; la plantilla debe ser de hoy, porque trae también las notas de las
   otras ADAs y una vieja las devolvería; tras cargar, COMPROBAR compara con una plantilla nueva. */
import { leerPlantilla, emparejar, llenar, contradice, reconocerAda, comparar } from '../idukay.js';
import { escapeHtml as esc } from './logic.js';
const GP = 'idukay_plantillas_v1', GV = 'idukay_adas_v1';
const leerLS = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } }, ponerLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
const a64 = b => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); }, de64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const hora = t => new Date(t).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' }), deHoy = t => new Date(t).toDateString() === new Date().toDateString();

/* cursos() → [{ course, lista: [{ nombre: 'APELLIDOS, NOMBRES', nota: 8.5 | null, estado }] }] de la evaluación que se ve en NOTAS */
export function iniciarIdukay({ boton, archivo, caja, cursos, evaluacion, evalId, fmt, avisar, recargar }) {
  let CFB = null, todas = [], ver = '', aviso = '', extension = false;   /* todas: [{ clave, nombre, b64, recibida, enviado?, P, bytes, + estado de pantalla }] */
  const guardar = () => { if (!ponerLS(GP, todas.map(t => ({ clave: t.clave, nombre: t.nombre, b64: t.b64, recibida: t.recibida, enviado: t.enviado })))) avisar('No se pudo guardar la plantilla en este navegador: vuelve a elegirla la próxima vez.'); };
  const nueva = (nombre, bytes, recibida, enviado) => { const P = leerPlantilla(CFB, bytes); return { clave: [P.hoja, P.titulo, P.columnas[0].id].join('|'), nombre, b64: a64(bytes), recibida, enviado, P, bytes, fecha: P.creada || recibida, col: null, mano: new Map(), curso: '', reemplazar: new Set(), seguro: false }; };
  const cargarCFB = async () => { CFB = CFB || (await import('../vendor/xlsx.mjs')).CFB; };

  boton.addEventListener('click', () => archivo.click());
  archivo.addEventListener('change', async () => {
    const fs = [...archivo.files]; archivo.value = ''; if (!fs.length) return; aviso = '';
    await cargarCFB();
    for (const f of fs) try {
      const b = new Uint8Array(await f.arrayBuffer()), t = nueva(f.name.replace(/ \(\d+\)(?=\.xlsx$)/i, ''), b, f.lastModified || Date.now()), i = todas.findIndex(x => x.clave === t.clave), v = i < 0 ? null : todas[i];
      if (v && v.enviado) {
        if (v.enviado.b64 === t.b64 || t.fecha <= v.enviado.fecha) { aviso = '<p class="t-bad idu-msg">Ese archivo no es más nuevo que el que llenaste. Para comprobar la carga, descarga otra vez la plantilla desde Idukay.</p>'; ver = v.clave; continue; }
        aviso = informe(comparar(CFB, de64(v.enviado.b64), b, v.enviado.id, v.enviado.filas), v.enviado, t.P);
      }
      if (i < 0) todas.push(t); else todas[i] = t; ver = t.clave;
    } catch (e) { console.warn(e); aviso = '<p class="t-bad idu-msg">No se pudo usar «' + esc(f.name) + '»: ' + esc(e.message) + '.</p>'; }
    guardar(); pintar(true); caja.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
  function informe(r, env, P) {
    const ok = !r.faltan.length && !r.otras.length;
    return '<div class="' + (ok ? 't-good' : 't-bad') + ' idu-msg idu-inf"><b>' + (ok ? '✔ Carga comprobada' : '⚠ Revisa la carga') + ' · ' + esc(env.course) + ' · ' + esc(env.ada) + '</b><br>' + r.bien + ' de ' + env.filas.length + ' notas están en Idukay tal como se enviaron.' +
      (r.faltan.length ? '<br>No coinciden: ' + r.faltan.map(esc).join('; ') + '.' : '') + '<br>' + (r.otras.length ? 'Fuera de lo enviado cambió: ' + r.otras.slice(0, 12).map(o => esc(o.nombre + ' (' + o.ada + ': ' + (o.antes == null ? 'vacía' : fmt(o.antes)) + ' → ' + (o.ahora == null ? 'vacía' : fmt(o.ahora)) + ')')).join('; ') + '. Puede ser un cambio hecho en Idukay después de descargar la plantilla.' : 'Las demás ADAs quedaron exactamente igual.') + '</div>';
  }

  /* El curso se reconoce por los nombres: debe calzar al menos la mitad de la plantilla */
  function calcular(T) {
    const P = T.P, idu = P.estudiantes.map(e => e.nombre), cs = cursos().map(c => ({ c, m: emparejar(idu, c.lista.map(x => x.nombre)) })).sort((a, b) => b.m.size - a.m.size), g = cs[0];
    if (!g || g.m.size * 2 < idu.length) return null;
    const ev = evalId(); if (T.curso !== ev + g.c.course) { T.curso = ev + g.c.course; T.mano = new Map(); T.reemplazar = new Set(); T.col = null; T.seguro = false; }
    const vin = leerLS(GV, []), auto = reconocerAda(P, ev, evaluacion(), vin); if (T.col == null) { T.col = auto ? auto.col : ''; }
    const col = T.col, C = P.columnas.find(c => c.col === col), ajena = C && vin.find(v => v.id === C.id && v.eval !== ev), m = new Map(g.m); T.mano.forEach((j, i) => { if (j < 0) m.delete(i); else m.set(i, j); });
    const usados = new Set(m.values()), filas = P.estudiantes.map((e, i) => {
      const j = m.has(i) ? m.get(i) : -1, x = j >= 0 ? g.c.lista[j] : null, hay = col && col in e.notas ? e.notas[col] : null, nota = x && x.nota != null ? x.nota : null;
      const igual = hay != null && nota != null && Number(hay) === nota, cero = nota === 0 && !igual, escribe = !!col && nota != null && !igual && !cero && (hay == null || T.reemplazar.has(e.fila));
      return { e, i, x, hay, nota, igual, cero, escribe, dudoso: !g.m.has(i) };
    });
    /* Sin nota en su paralelo, pero con nota guardada en otro: se avisa y no se escribe */
    filas.forEach(f => { if (f.nota != null) return; for (const o of cs) { if (o === g || !o.m.has(f.i)) continue; const y = o.c.lista[o.m.get(f.i)]; if (y.nota != null) f.otro = { course: o.c.course, nota: y.nota }; } });
    const guardada = leerLS(GP, []).find(x => x.clave === T.clave && x.b64 === T.b64), env = (guardada && guardada.enviado) || T.enviado, usada = !!(C && env && env.id !== C.id) && env;   /* ya se llenó para otra ADA: esta copia no trae esas notas */
    const vieja = !deHoy(T.fecha), choca = contradice(P.hoja, g.c.course), n = filas.filter(f => f.escribe).length;
    return { T, P, g, filas, col, C, por: auto && auto.col === col ? auto.por : '', ajena, vieja, usada, choca, n, lista: n > 0 && !vieja && !usada && (!(choca || ajena) || T.seguro), otros: filas.filter(f => f.otro).length, libres: g.c.lista.map((x, j) => ({ x, j })).filter(o => !usados.has(o.j)) };
  }
  let previo = '';
  function pintar(forzar) {
    if (!todas.length && !aviso) { caja.hidden = true; caja.innerHTML = ''; previo = ''; return; }
    const RS = todas.map(t => ({ t, R: calcular(t) })), de = RS.filter(x => x.R);
    if (!de.some(x => x.t.clave === ver) && !(forzar && ver)) ver = de.length ? de[0].t.clave : '';
    const act = RS.find(x => x.t.clave === ver);
    if (!act && !aviso) { caja.hidden = true; caja.innerHTML = ''; previo = ''; return; }
    const html = aviso + (de.length ? '<div class="idu-chips">' + de.map(({ t, R }) => { const f = R.g.c.lista.filter(x => x.nota == null).length; return '<button data-ver="' + esc(t.clave) + '" class="' + (t.clave === ver ? 'on ' : '') + (R.vieja || R.usada ? 'vieja' : R.n ? 'lista' : '') + '"><b>Idukay ' + esc(R.g.c.course) + '</b> ' + (R.vieja ? 'plantilla de otro día' : R.usada ? 'descárgala otra vez' : !R.col ? 'elige la ADA' : R.n + (R.n === 1 ? ' nota lista' : ' notas listas') + (f ? ' · faltan ' + f : '')) + '</button>'; }).join('') + '</div>' : '') + (act ? cuerpo(act) : '') +
      '<div class="t-actions"><button class="mk-btn mk-xs" data-idu="ocultar">CERRAR AVISO</button></div>'.repeat(aviso ? 1 : 0);
    caja.hidden = false; if (!forzar && html === previo) return; previo = html; caja.innerHTML = html; enlazar(act && act.R, act && act.t);
  }
  function cuerpo({ t: T, R }) {
    const P = T.P, quitar = '<button class="mk-btn mk-xs" data-idu="quitar" title="La borra de este navegador">QUITAR PLANTILLA</button>';
    if (!R) return '<p class="t-bad idu-msg">Los nombres de esta plantilla (' + esc(P.titulo) + ') no corresponden a ningún curso de la evaluación que estás viendo: <b>' + esc(evaluacion()) + '</b>. Elige arriba la evaluación correcta.</p>' + quitar;
    const chocan = R.filas.filter(f => f.hay != null && f.nota != null && !f.igual && !f.cero), ceros = R.filas.filter(f => f.cero).length, sinNota = R.filas.filter(f => f.x && f.nota == null).length, sinPareja = R.filas.filter(f => !f.x).length, otras = P.columnas.filter(c => c.col !== R.col).map(c => c.nombre), reemp = R.filas.filter(f => f.escribe && f.hay != null).length;
    return '<h3 class="nm-h">Plantilla de Idukay · ' + esc(P.titulo) + '</h3>' +
      '<p class="t-help">Notas de <b>' + esc(evaluacion()) + '</b>. La plantilla se guarda solo en este navegador; no la uses en un equipo compartido.</p>' +
      '<p class="idu-par">Las notas van a: <b>' + esc(R.g.c.course) + '</b> <b class="idu-ada">' + (R.C ? esc(R.C.nombre) : 'elige la ADA') + '</b> <span>' + R.g.m.size + ' de ' + P.estudiantes.length + ' nombres coinciden' + (P.hoja ? ' · hoja de Idukay: ' + esc(P.hoja) : '') + ' · descargada ' + (R.vieja ? 'el ' + new Date(T.fecha).toLocaleDateString('es-EC') : 'hoy a las ' + hora(T.fecha)) + '</span></p>' +
      (R.vieja ? '<p class="t-bad idu-msg"><b>Descarga la plantilla otra vez.</b> Esta es de otro día y también trae las notas de las demás ADAs: si allí cambiaste alguna después, se perdería el cambio.</p>' : '') +
      (R.usada && !R.vieja ? '<p class="t-bad idu-msg"><b>Descarga la plantilla otra vez.</b> Con esta ya llenaste «' + esc(R.usada.ada) + '». Si la usas también para «' + esc(R.C.nombre) + '», las notas de la primera podrían perderse, porque esta copia no las trae.</p>' : '') +
      (R.choca ? '<p class="t-bad idu-msg"><b>Revisa el paralelo.</b> Los nombres son de ' + esc(R.g.c.course) + ', pero la hoja de Idukay dice «' + esc(P.hoja) + '».</p>' : '') +
      (R.ajena ? '<p class="t-bad idu-msg"><b>Revisa la ADA.</b> «' + esc(R.C.nombre) + '» de Idukay ya la usaste para otra evaluación del juego: ' + esc(R.ajena.tituloEval || R.ajena.eval) + '.</p>' : '') +
      (R.choca || R.ajena ? '<label class="idu-todas"><input type="checkbox" id="iduSeguro"' + (T.seguro ? ' checked' : '') + '> Ya lo revisé: es correcto</label>' : '') +
      (R.otros ? '<p class="t-bad idu-msg">' + R.otros + (R.otros === 1 ? ' estudiante tiene' : ' estudiantes tienen') + ' la nota guardada en otro curso o paralelo. No se escribe: revísalo en la tabla.</p>' : '') +
      (ceros ? '<p class="t-bad idu-msg">Idukay no carga ceros desde un archivo: los toma como «sin nota». ' + (ceros === 1 ? 'Hay 1 estudiante' : 'Hay ' + ceros + ' estudiantes') + ' con 0: escríbelo directamente en Idukay.</p>' : '') +
      '<div class="t-actions"><label class="idu-col">ADA de Idukay <select id="iduCol"><option value="">Elige…</option>' + P.columnas.map(c => '<option value="' + c.col + '"' + (c.col === R.col ? ' selected' : '') + '>' + esc(c.codigo + ' · ' + c.nombre) + '</option>').join('') + '</select></label>' +
      '<button class="mk-btn mk-green mk-sm" data-idu="bajar"' + (R.lista ? '' : ' disabled') + '>DESCARGAR LLENA (' + R.n + (R.n === 1 ? ' NOTA)' : ' NOTAS)') + '</button>' +
      (extension ? '<button class="mk-btn mk-blue mk-sm" data-idu="llevar"' + (R.lista ? '' : ' disabled') + '>LLEVAR A IDUKAY</button>' : '') + quitar + '</div>' +
      (R.C ? '<p class="idu-seg">🔒 Solo cambia <b>' + esc(R.C.nombre) + '</b>' + (R.por ? ' (reconocida: ' + esc(R.por) + ')' : '') + '.' + (otras.length ? ' No se toca: ' + otras.map(esc).join(', ') + '.' : '') + '</p>' : '') +
      '<p class="idu-res">' + (R.col ? [R.n + ' por escribir' + (reemp ? ' (' + reemp + ' reemplazan)' : ''), sinNota + ' sin rendir (quedan vacías)', chocan.length + ' ya tenían otra nota', sinPareja + ' sin reconocer'].join(' · ') : 'Elige la ADA una vez: las próximas veces se reconoce sola.') + '</p>' +
      (T.enviado ? '<p class="t-help idu-comp"><b>Después de cargarla:</b> descarga otra vez la plantilla desde Idukay y elígela con LLENAR PLANTILLA DE IDUKAY. El panel comprueba que entraron las ' + T.enviado.filas.length + ' notas y que las demás ADAs no cambiaron.</p>' : '') +
      (chocan.length ? '<label class="idu-todas"><input type="checkbox" id="iduTodas"' + (chocan.every(f => T.reemplazar.has(f.e.fila)) ? ' checked' : '') + '> Reemplazar todas las notas que ya existen en esta ADA (' + chocan.length + ')</label>' : '') +
      '<div class="table-wrap idu-tabla"><table><thead><tr><th>Estudiante en Idukay</th><th>En el juego</th><th>Nota en Idukay</th><th>Nota del juego</th><th>Resultado</th></tr></thead><tbody>' + R.filas.map(f =>
        '<tr class="' + (f.escribe ? 'idu-si' : !f.x ? 'idu-no' : '') + '"><td>' + esc(f.e.nombre) + '</td><td>' + (f.dudoso
          ? '<select data-mano="' + f.i + '"><option value="-1">No reconocido: elige…</option>' + (f.x ? '<option selected value="' + R.g.c.lista.indexOf(f.x) + '">' + esc(f.x.nombre) + '</option>' : '') + R.libres.map(o => '<option value="' + o.j + '">' + esc(o.x.nombre) + '</option>').join('') + '</select>' : esc(f.x ? f.x.nombre : '')) + '</td><td>' +
        (f.hay != null ? esc(typeof f.hay === 'number' ? fmt(f.hay) : f.hay) : '—') + '</td><td>' + (f.nota != null ? fmt(f.nota) : esc(f.x ? f.x.estado : '—') + (f.otro ? ' <b class="idu-otro">Tiene ' + fmt(f.otro.nota) + ' en ' + esc(f.otro.course) + '</b>' : '')) + '</td><td>' +
        (!R.col ? '' : f.igual ? 'Ya está igual' : f.cero ? '<b class="idu-otro">Escribe el 0 a mano en Idukay</b>' : f.hay != null && f.nota != null ? '<label><input type="checkbox" data-reem="' + f.e.fila + '"' + (T.reemplazar.has(f.e.fila) ? ' checked' : '') + '> Reemplazar</label>' : f.escribe ? '✔ Se escribe ' + fmt(f.nota) : f.hay != null ? 'Se conserva' : 'Queda vacía') + '</td></tr>').join('') + '</tbody></table></div>';
  }
  /* Llena, comprueba y recuerda lo enviado para la comprobación posterior */
  function preparar(R) {
    const T = R.T, cambios = new Map(R.filas.filter(f => f.escribe).map(f => [f.e.fila, f.nota])), out = llenar(CFB, T.bytes, R.col, cambios), ev = evalId(), vin = leerLS(GV, []).filter(v => !(v.id === R.C.id && v.eval === ev));
    vin.push({ id: R.C.id, nombre: R.C.nombre, titulo: R.P.titulo, eval: ev, tituloEval: evaluacion() }); ponerLS(GV, vin.slice(-300));
    T.enviado = { b64: a64(out), id: R.C.id, ada: R.C.nombre, course: R.g.c.course, filas: [...cambios.keys()], fecha: T.fecha, t: Date.now() }; guardar(); return out;
  }
  function enlazar(R, T) {
    const q = s => caja.querySelector(s), on = (s, e, f) => { const x = q(s); if (x) x.addEventListener(e, f); };
    caja.querySelectorAll('[data-ver]').forEach(b => b.addEventListener('click', () => { ver = b.dataset.ver; pintar(true); })); on('[data-idu=ocultar]', 'click', () => { aviso = ''; pintar(true); });
    on('[data-idu=quitar]', 'click', () => { todas = todas.filter(x => x !== T); ver = ''; aviso = ''; guardar(); pintar(true); }); if (!R) return;
    on('#iduCol', 'change', function () { T.col = this.value; T.reemplazar = new Set(); T.seguro = false; pintar(true); }); on('#iduSeguro', 'change', function () { T.seguro = this.checked; pintar(true); });
    on('#iduTodas', 'change', function () { R.filas.forEach(f => { if (f.hay != null && f.nota != null && !f.igual && !f.cero) T.reemplazar[this.checked ? 'add' : 'delete'](f.e.fila); }); pintar(true); });
    caja.querySelectorAll('[data-reem]').forEach(c => c.addEventListener('change', () => { T.reemplazar[c.checked ? 'add' : 'delete'](+c.dataset.reem); pintar(true); }));
    caja.querySelectorAll('[data-mano]').forEach(s => s.addEventListener('change', () => { T.mano.set(+s.dataset.mano, +s.value); pintar(true); }));
    /* Se vuelve a calcular al pulsar: pudo cambiar el día o llegar otra nota desde que se pintó */
    const hacer = f => () => { try { const r = calcular(T); if (!r || !r.lista || r.n !== R.n) { pintar(true); avisar('Las notas cambiaron: revisa la lista y pulsa otra vez.'); return; } f(r, preparar(r)); pintar(true); } catch (e) { console.warn(e); aviso = '<p class="t-bad idu-msg">No se pudo llenar: ' + esc(e.message) + '. No se descargó nada.</p>'; pintar(true); } };
    on('[data-idu=bajar]', 'click', hacer((r, out) => {
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); a.download = T.nombre; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      avisar('✔ ' + r.n + (r.n === 1 ? ' nota' : ' notas') + ' de ' + r.g.c.course + ' en ' + r.C.nombre + '. Súbela a Idukay.');
    }));
    on('[data-idu=llevar]', 'click', hacer((r, out) => postMessage({ hoja: r.P.hoja, periodo: r.P.periodo, adaId: r.C.id, adas: Object.fromEntries(r.P.columnas.map(c => [c.id, c.nombre])), nombres: Object.fromEntries(r.P.estudiantes.map(e => [e.codigo, e.nombre])),
      antes: Object.fromEntries(r.P.columnas.map(c => [c.id, Object.fromEntries(r.P.estudiantes.map(e => [e.codigo, c.col in e.notas ? Number(e.notas[c.col]) : null]))])), cambios: Object.fromEntries(r.filas.filter(f => f.escribe).map(f => [f.e.codigo, f.nota])),
       idukayKart: 'llevar', nombre: T.nombre, b64: a64(out), course: r.g.c.course, ada: r.C.nombre, titulo: r.P.titulo, n: r.n }, location.origin)));
  }
  addEventListener('message', e => {
    if (e.source !== window || !e.data) return;
    if (e.data.idukayKart === 'extension' && !extension) { extension = true; pintar(true); }
    if (e.data.idukayKart === 'recibido') avisar('✔ Archivo listo en la pestaña de Idukay.');
    if (e.data.idukayKart === 'fallo') avisar('No se pudo pasar el archivo a Idukay. Usa DESCARGAR LLENA.');
  });
  /* Otro panel abierto (de este u otro juego) cambió las plantillas: se releen para no pisarlas */
  addEventListener('storage', async e => { if (e.key !== GP) return; await cargarCFB(); todas = leerLS(GP, []).map(x => { const y = todas.find(t => t.clave === x.clave && t.b64 === x.b64); if (y) { y.enviado = x.enviado; return y; } try { return nueva(x.nombre, de64(x.b64), x.recibida, x.enviado); } catch (er) { return null; } }).filter(Boolean); pintar(); });
  postMessage({ idukayKart: 'hola' }, location.origin);
  /* Plantillas de otras veces: se abren solas. Las de hace más de 7 días se borran */
  (async () => {
    const g = leerLS(GP, []).filter(x => Date.now() - x.recibida < 7 * 864e5); if (!g.length) { ponerLS(GP, []); return; }
    await cargarCFB(); todas = todas.concat(g.map(x => { try { return nueva(x.nombre, de64(x.b64), x.recibida, x.enviado); } catch (e) { return null; } }).filter(x => x && !todas.some(y => y.clave === x.clave))); guardar(); pintar();
    /* Con una plantilla de hoy abierta, las notas se actualizan solas a medida que terminan */
  })();
  setInterval(() => { if (!document.hidden && todas.some(t => deHoy(t.fecha))) recargar(); }, 15000);
  return { refrescar: () => pintar() };
}
