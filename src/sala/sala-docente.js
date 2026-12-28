/* Página del docente para la sala en línea (sala.html), pensada para proyectar.
   Abrir → lista de espera → EMPEZAR → posiciones en vivo → TERMINAR → podio → CERRAR.
   Mientras esta página esté abierta «late»; si se cierra, los estudiantes siguen jugando sin sala. */
import { JUEGO } from './config.js';
import * as L from './logic.js';
import * as Store from './store.js';
import { ahora, MINUTOS } from './candado.js';
import { reglaDe, crearLector, idJugador, relojComun, ADELANTO, PODIO_EN, aLaHora, alistarPodio } from './sala.js';
import { GRACIA, cerrarOlvidada } from './olvido.js';
import { loadNomina } from './nomina.js';
import { gameBaseUrl } from './exam.js';
import { puerta } from './acceso.js';
import { keyOk, sessionOk, setSessionKey } from './clave.js';

const $ = id => document.getElementById(id), esc = L.escapeHtml, PARAMS = new URLSearchParams(location.search);
const U = (JUEGO.sala && JUEGO.sala.unidad) || '', PLURAL = JUEGO.palabraJugadores || 'jugadores';

const FLECHA_MS = 5000;   /* lo que dura la flecha de subió o bajó */
/* podio (opcional): ceremonia propia del juego encima del podio sencillo → { preparar(), pintar(jugadores, {ada, curso}), limpiar() } */
/* calificador (opcional): pone nota a quienes no terminaron → { listar({ada,curso,desde,jugadores}), registrar(ada, item) } */
/* mapa (opcional): dibujo propio del juego en lugar de la ladera → { montar(caja), pintar(jugadores, sala, tono), limpiar() } */
export function iniciarSalaDocente({ color, mapa, calificador, podio } = {}) {
  const tono = j => (color && color(j.personaje)) || 'hsl(' + (parseInt(L.hashStr(j.id), 36) % 360 || 200) + ' 75% 55%)';
  let banks = [], activa = '', sala = null, lector = null, miId = '', latidoT = 0, ocupado = false, marcas = new Map(), filas = new Map(), filasSala = '', roster = {}, estado = null, estadoT = 0;
  let todosT = 0, ceremonia = false;                    /* podio a la vista después de cerrar la sala */
  const hora = JUEGO.sala && JUEGO.sala.reloj ? relojComun() : null; const relojPodio = hora || relojComun(); let porSalir = false; let horaYa = null; if (hora) hora.then(h => { horaYa = h; });
  /* Partidas con duración fija: segundos según los ajustes del tema y las preguntas que le tocan a cada uno. 0 = sin duración */
  /* Juegos con JUEGO.sala.tiempos: el docente elige al abrir cuánto dura la partida. tiempos = { campos: [{ clave, etiqueta, opciones: [[valor, texto]], defecto }],
     calcular(valores, ajustes, preguntas) → { dura, final, texto } } en segundos; `final` es lo que dura la última parte */
  const TT = JUEGO.sala && JUEGO.sala.tiempos, tiempos = {}; if (TT) TT.campos.forEach(c => {
    const l = document.createElement('label'), s = document.createElement('select'); s.id = 'sT_' + c.clave; l.append(c.etiqueta + ' ', s); c.opciones.forEach(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; s.append(o); }); s.value = c.defecto; tiempos[c.clave] = s; $('sListo').before(l); s.addEventListener('change', () => { avisos(); });
  });
  async function tiempoDe(ada) { if (!TT || !ada) return null; const b = banks.find(x => x.code === ada), aj = (await Store.getSettings('ada-' + ada).catch(() => null)) || {}; return TT.calcular(Object.fromEntries(Object.entries(tiempos).map(([k, s]) => [k, Number(s.value)])), aj, L.clampTarget(aj.questions, (b && b.total) || JUEGO.maxPreguntas, JUEGO.maxPreguntas)); }
  async function duraDe(ada) { if (!JUEGO.sala || !JUEGO.sala.duracion || !ada) return 0; const b = banks.find(x => x.code === ada), aj = (await Store.getSettings('ada-' + ada).catch(() => null)) || {}; return JUEGO.sala.duracion(aj, L.clampTarget(aj.questions, (b && b.total) || JUEGO.maxPreguntas, JUEGO.maxPreguntas)); }
  const detalle = j => JUEGO.sala && JUEGO.sala.detalle ? JUEGO.sala.detalle(j) : j.puntos + U;   /* avance que se proyecta */
  const nombreAda = c => { const b = banks.find(x => x.code === c); return b ? b.title : c; };
  const error = t => { $('sErr').textContent = t || ''; $('sErr').hidden = !t; };

  /* Opciones de la sala (JUEGO.sala.opciones): apagadas al empezar; se prenden o apagan en cualquier momento de la carrera */
  const OPS = (JUEGO.sala && JUEGO.sala.opciones) || []; let elegidas = {};
  function pintarOpciones(e) {
    if (!OPS.length) return; let c = $('sOpciones');
    if (!c) { c = document.createElement('div'); c.id = 'sOpciones'; c.className = 'sala-opciones'; $('sAbrir').before(c);
      OPS.forEach(o => { const b = document.createElement('button'); b.type = 'button'; b.dataset.op = o.clave; b.className = 'ev-btn'; b.title = o.ayuda || ''; const t = document.createElement('small'); t.textContent = o.ayuda || ''; b.addEventListener('click', accion(async () => { const v = (sala ? sala.op : elegidas)[o.clave] === 'si' ? 'no' : 'si'; if (sala) { await Store.saveSalaCampo('op/' + o.clave, v); sala.op = Object.assign({}, sala.op, { [o.clave]: v }); } else elegidas[o.clave] = v; })); c.append(b, t); }); }
    c.hidden = e === 'fin'; const op = sala ? sala.op : elegidas;
    c.querySelectorAll('button').forEach(b => { const o = OPS.find(x => x.clave === b.dataset.op), si = op[o.clave] === 'si', t = o.etiqueta + ': ' + (si ? 'SÍ' : 'NO'); if (b.textContent !== t) b.textContent = t; b.classList.toggle('verde', si); b.classList.toggle('gris', !si); b.setAttribute('aria-pressed', si); });
  }

  function pintar() {
    const e = sala ? sala.estado : 'nada', js = sala ? sala.jugadores : [], on = js.filter(j => j.activo);
    $('sAbrir').hidden = e !== 'nada'; $('sEspera').hidden = e !== 'espera'; $('sVivo').hidden = e !== 'jugando' && e !== 'fin';
    $('sEmpezar').hidden = e !== 'espera'; $('sTerminar').hidden = e !== 'jugando' || !podio; $('sCerrar').hidden = e === 'nada' || (e === 'jugando' && !!podio); if (podio && $('sTerminar').dataset.a !== '1') $('sTerminar').textContent = 'MOSTRAR PODIO Y CERRAR'; if ($('sCerrar').dataset.a !== '1') $('sCerrar').textContent = e === 'espera' ? 'CERRAR SALA' : calificador ? 'TERMINAR Y CALIFICAR' : 'DETENER A TODOS';
    bNueva.hidden = e !== 'fin'; bAnterior.hidden = e !== 'nada' || !aparte;
    pintarReloj(); pintarFaltan(e, js); pintarOpciones(e);
    if (podio) { if (e === 'fin') podio.pintar(js, { ada: nombreAda(sala.ada), curso: sala.curso || '' }); else { if (!ceremonia || e !== 'nada') { ceremonia = false; podio.limpiar(); } if (e === 'jugando') podio.preparar(); } }
    $('sTitulo').textContent = sala ? nombreAda(sala.ada) + (sala.curso ? ' · ' + sala.curso : '') : 'Sala en línea';
    if (e === 'espera') {
      $('sN').textContent = on.length; $('sNtxt').textContent = on.length === 1 ? (JUEGO.palabraJugador || 'jugador') + ' en la sala' : PLURAL + ' en la sala';
      $('sEmpezar').disabled = !on.length;
      $('sNombres').innerHTML = on.slice().sort((a, b) => a.nombre.localeCompare(b.nombre)).map(j => '<span style="--c:' + tono(j) + '">' + esc(j.nombre) + '</span>').join('');
    }
    if (e === 'jugando' || e === 'fin') {
      const llegaron = js.filter(j => j.llegada > 0).length;
      $('sResumen').textContent = js.length + ' ' + (js.length === 1 ? JUEGO.palabraJugador || 'jugador' : PLURAL) + (llegaron ? ' · ' + llegaron + (llegaron === 1 ? ' llegó' : ' llegaron') + ' a la meta' : '') + (e === 'fin' ? ' · RESULTADO FINAL' : '');
      $('sRegla').textContent = e === 'jugando' ? reglaDe(sala.op) : '';
      $('sPodio').hidden = e !== 'fin';
      abierta().hidden = e !== 'fin';
      if (e === 'fin') $('sPodio').innerHTML = js.slice(0, 3).map((j, i) => '<div class="p' + (i + 1) + '"><i style="--c:' + tono(j) + '"></i><b>' + esc(j.nombre) + '</b><span>' + (['🥇', '🥈', '🥉'][j.pos - 1] || j.pos) + '</span></div>').join('');
      pintarTabla(js, e);
      subir(js);
    }
  }
  /* Tabla de la carrera: cada fila se conserva y se desliza a su nuevo puesto; la flecha dice cuántos puestos subió o bajó en los últimos segundos */
  function pintarTabla(js, e) {
    const caja = $('sTabla'), t = Date.now(), vistos = new Set(js.map(j => j.id)); if (filasSala !== sala.id) { filasSala = sala.id; filas.clear(); caja.textContent = ''; }
    filas.forEach((f, k) => { if (!vistos.has(k)) { f.li.remove(); filas.delete(k); } });
    const cambia = js.some((j, i) => { const f = filas.get(j.id); return !f || caja.children[i] !== f.li; }), antes = new Map(), alto = caja.scrollTop;
    if (cambia) filas.forEach((f, k) => antes.set(k, f.li.getBoundingClientRect().top));
    js.forEach((j, i) => {
      let f = filas.get(j.id);
      if (!f) { const li = document.createElement('li'); li.innerHTML = '<span></span><u></u><i></i><b></b><em></em>'; const [n, u, c, b, em] = li.children; f = { li, n, u, c, b, em, pos: j.pos, de: j.pos, hasta: 0, corrio: false }; filas.set(j.id, f); }
      if (f.pos !== j.pos) { if (t > f.hasta) f.de = f.pos; f.hasta = f.corrio && e === 'jugando' ? t + FLECHA_MS : 0; f.pos = j.pos; }
      f.corrio = f.corrio || j.puntos > 0;             /* en la salida todos empatan: ahí nadie sube ni baja */
      const d = t < f.hasta && e === 'jugando' ? f.de - j.pos : 0, pon = (x, v) => { if (x.textContent !== v) x.textContent = v; };
      pon(f.n, String(j.pos)); pon(f.u, d ? (d > 0 ? '▲' : '▼') + Math.abs(d) : ''); f.u.className = d > 0 ? 'sube' : d < 0 ? 'baja' : ''; f.c.style.setProperty('--c', tono(j)); pon(f.b, j.nombre);
      pon(f.em, (j.llegada > 0 ? '🏁 ' + Math.floor(j.llegada / 60) + ':' + String(j.llegada % 60).padStart(2, '0') : detalle(j) + (j.fin ? ' ✔' : '')) + (j.activo ? '' : ' · sin señal'));
      f.li.className = (j.pos <= 3 ? 'top' + j.pos : '') + (j.activo ? '' : ' off') + (d > 0 ? ' subio' : '');
      if (caja.children[i] !== f.li) caja.insertBefore(f.li, caja.children[i] || null);
    });
    if (!cambia) return;
    caja.scrollTop = alto; if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ahoraEn = js.map(j => { const f = filas.get(j.id); if (f.anim) f.anim.cancel(); return f; }).map(f => f.li.getBoundingClientRect().top);
    js.forEach((j, i) => { const f = filas.get(j.id), dy = antes.has(j.id) ? antes.get(j.id) - ahoraEn[i] : 0; if (Math.abs(dy) > 1) f.anim = f.li.animate([{ transform: 'translateY(' + dy + 'px)' }, { transform: 'none' }], { duration: 700, easing: 'cubic-bezier(.3,.8,.3,1)' }); });
  }
  /* Tiempo que le queda al juego (candado de clase). Se relee del servidor cada 20 s */
  function pintarReloj() {
    const r = $('sReloj'), falta = estado ? (Store.estaActivo(estado) ? Math.max(0, estado.hasta - ahora()) : 0) : null;
    r.hidden = falta === null; $('sRenovar').hidden = !sala || falta === null; if (falta === null) return;
    const m = Math.ceil(falta / 60000);
    r.textContent = falta > 0 ? '⏱ ' + (m === 1 ? 'Queda 1 min' : 'Quedan ' + m + ' min') : '⏱ JUEGO CERRADO'; r.classList.toggle('poco', falta < 300000);
    $('sRenovar').textContent = (falta > 0 ? 'RENOVAR A ' : 'ACTIVAR ') + MINUTOS + ' MIN';
  }
  const leerEstado = async () => { estadoT = Date.now(); estado = await Store.getEstado(); };
  /* Sala olvidada: GRACIA después de terminar el tiempo se cierra sola, igual que con el botón. Renovar el tiempo lo evita */
  let sinTiempo = 0, avisada = false;
  async function porTiempo() {
    if (!sala || !estado) { sinTiempo = 0; return; }
    if (Store.estaActivo(estado)) { sinTiempo = 0; if (avisada) { avisada = false; avisoHecho(''); } if (estado.sorteo && sala.sorteo !== estado.sorteo) { sala.sorteo = estado.sorteo; await Store.saveSalaCampo('sorteo', estado.sorteo); } return; }
    sinTiempo = sinTiempo || (estado.activo && estado.hasta ? Math.min(ahora(), estado.hasta) : ahora()); const falta = GRACIA - (ahora() - sinTiempo);
    if (falta > 0) { if ($('sCerrar').dataset.a !== '1') { avisada = true; avisoHecho('⏱ Se acabó el tiempo de la clase. La sala se cerrará sola en ' + (falta > 60000 ? Math.ceil(falta / 60000) + ' minutos' : 'menos de 1 minuto') + '. Para seguir, pulsa ACTIVAR ' + MINUTOS + ' MIN.', true); } return; }
    await leerEstado(); if (Store.estaActivo(estado)) return;          /* por si acaba de renovarse desde el panel */
    sinTiempo = 0; avisada = false; ocupado = true; try { await cerrarLaSala(true); } finally { ocupado = false; }
  }
  /* Quién falta por entrar: nómina del curso de la sala; con «Todos los cursos», solo los cursos de los que ya entró alguien */
  function pintarFaltan(e, js) {
    const caja = $('sFaltan'), dentro = new Set(js.map(j => j.id)); caja.hidden = true; if (e !== 'espera' && e !== 'jugando') return;
    const falta = [];
    Object.keys(roster).filter(c => !sala.curso || c === sala.curso).forEach(c => {
      const l = roster[c].map(n => { const p = L.parseName(n); return { id: idJugador(c, p.lastname, p.name), nombre: L.shortName({ student_name: p.name, student_lastname: p.lastname }) }; });
      if (sala.curso || l.some(x => dentro.has(x.id))) falta.push(...l.filter(x => !dentro.has(x.id)));
    });
    if (!falta.length) return;
    caja.hidden = false;
    caja.innerHTML = '<b>' + (falta.length === 1 ? 'Falta 1' : 'Faltan ' + falta.length) + ' por entrar</b> ' + falta.sort((a, b) => a.nombre.localeCompare(b.nombre)).map(x => '<span>' + esc(x.nombre) + '</span>').join('');
  }
  /* Tras TERMINAR la sala sigue abierta y los estudiantes siguen jugando: se avisa en grande */
  function abierta() {
    let p = $('sAbierta');
    if (!p) { p = document.createElement('p'); p.id = 'sAbierta'; p.className = 'lv-warn'; p.hidden = true; p.textContent = '⚠ La sala sigue ABIERTA: los estudiantes todavía pueden jugar. Para detener el juego pulsa ' + (calificador ? 'TERMINAR Y CALIFICAR' : 'DETENER A TODOS') + ' y confírmalo.'; $('sVivo').prepend(p); }
    return p;
  }
  function avisoHecho(t, fijo) {
    let p = $('sHecho');
    if (!p) { p = document.createElement('p'); p.id = 'sHecho'; p.className = 'lv-warn sala-hecho'; $('sCuerpo').prepend(p); }
    p.textContent = t; p.hidden = !t; clearTimeout(avisoHecho.h); if (t && !fijo) avisoHecho.h = setTimeout(() => { p.hidden = true; }, 15000);
  }
  /* Todos sobre la misma ladera: la altura es el avance; a lo ancho, repartidos para que no se tapen */
  function subir(js) {
    if (mapa) { if (!subir.listo) { subir.listo = true; mapa.montar($('sMonte')); } return mapa.pintar(js, sala, tono); }
    const caja = $('sMonte'), ids = js.map(j => j.id).sort(), vistos = new Set();
    js.forEach(j => {
      vistos.add(j.id); let m = marcas.get(j.id);
      if (!m) { m = document.createElement('div'); m.className = 'sala-marca'; m.innerHTML = '<i></i><span></span>'; m.style.left = (6 + 88 * (ids.indexOf(j.id) + 0.5) / ids.length) + '%'; caja.append(m); marcas.set(j.id, m); }
      m.style.left = (6 + 88 * (ids.indexOf(j.id) + 0.5) / ids.length) + '%'; m.style.bottom = (2 + j.prog * 86) + '%'; m.style.setProperty('--c', tono(j));
      m.querySelector('span').textContent = j.nombre; m.classList.toggle('off', !j.activo); m.classList.toggle('mudo', js.indexOf(j) >= 8); m.classList.toggle('primero', j.pos === 1 && j.puntos > 0);
    });
    marcas.forEach((m, k) => { if (!vistos.has(k)) { m.remove(); marcas.delete(k); } });
  }

  /* Equipos (JUEGO.sala.equipos): al empezar se reparte a todos; después, a quien llega tarde. Solo escribe esta página */
  async function repartirEquipos(todos) {
    const f = JUEGO.sala && JUEGO.sala.equipos; if (!f || !sala) return; if (todos) sala = (await lector.leer()) || sala;
    const js = sala.jugadores.filter(j => j.activo && !(sala.eq || {})[j.id]); if (!js.length) return;
    const nuevos = f(js.concat(sala.jugadores.filter(j => !js.includes(j))), sala.eq || {});
    if (todos && !Object.keys(sala.eq || {}).length) await Store.saveSalaCampo('eq', nuevos); else for (const k in nuevos) await Store.saveSalaCampo('eq/' + k, nuevos[k]);
    sala.eq = Object.assign({}, sala.eq, nuevos);
  }

  /* ══════════ Equipo ganador (JUEGO.sala.premio) ══════════
     Al salir el podio se decide una sola vez y queda en sala/viva/premio. El punto se suma a la nota que cada integrante
     guardó en ESTA sala (answers.sala); si su nota llega más tarde, se le suma al llegar, mientras la página siga abierta */
  let prem = null, finT = 0, revisoT = 0;
  const cinta = document.createElement('div'); cinta.className = 'sala-premio'; cinta.hidden = true; cinta.setAttribute('role', 'status'); document.body.append(cinta);
  function verPremio() { const ver = !!prem && !porSalir && (ceremonia || (!!sala && sala.id === prem.id && sala.estado === 'fin')); cinta.hidden = !ver; if (ver && cinta.dataset.id !== prem.id) { cinta.dataset.id = prem.id; cinta.innerHTML = '<b></b><span></span>'; cinta.firstChild.textContent = '🏆 EQUIPO GANADOR: ' + prem.nombres.join(', '); cinta.lastChild.textContent = prem.puntos + ' puntos en promedio · +1 punto en la nota para cada integrante'; } }
  async function fijarPremio(s) {
    if (!JUEGO.sala || !JUEGO.sala.premio || !s || (prem && prem.id === s.id)) return; let g = null;
    if (s.premio) { try { g = JSON.parse(s.premio); } catch (e) {} } else { g = JUEGO.sala.premio(s.jugadores, s.eq || {}); if (sala && sala.id === s.id) await Store.saveSalaCampo('premio', JSON.stringify(g || { ids: [] })); }
    prem = g && g.ids.length ? { ...g, id: s.id, ada: s.ada, faltan: new Set(g.ids), hasta: Date.now() + 30 * 60000 } : null; if (!prem) finT = Infinity; revisoT = 0;
  }
  async function premiar() {
    if (sala && sala.estado === 'fin' && JUEGO.sala && JUEGO.sala.premio) { if (!finT) finT = Date.now(); if (sala.premio || Date.now() - finT > 4000) await fijarPremio(sala); } else if (sala && sala.estado !== 'fin') finT = 0;
    verPremio(); if (!prem || !prem.faltan.size || Date.now() > prem.hasta || Date.now() - revisoT < 5000) return; revisoT = Date.now();
    for (const r of (await Store.listResults('ada-' + prem.ada)).filter(L.isCompletedRow)) {
      const id = idJugador(r.course, r.student_lastname, r.student_name); if (!prem.faltan.has(id)) continue; const dos = !!(r.intento2 && r.intento2.answers && r.intento2.answers.sala === prem.id); if (!dos && r.answers.sala !== prem.id) continue;
      if (!Number((dos ? r.intento2 : r).premio)) await Store.savePremio(r, true, dos); prem.faltan.delete(id);
    }
  }
  /* Presentar el podio y cerrar es un solo paso: la sala se borra, el juego se desactiva y solo entonces se puede abrir otra */
  async function presentar() { ocupado = true; try { if (podio) await cerrarLaSala(false, true); else { await Store.saveSalaCampo('estado', 'fin'); sala.estado = 'fin'; } } finally { ocupado = false; } }
  async function vuelta() {
    if (Date.now() - estadoT > 20000) leerEstado().catch(() => {});
    if (!ocupado) {
      try {
        let s = await lector.leer(); if (s && s.id === aparte) s = null;   /* partida terminada que el docente dejó atrás */
        if (s && miId && s.id === miId && Date.now() - latidoT > 5000) { latidoT = Date.now(); Store.saveSalaCampo('latido', latidoT).catch(() => {}); }
        if (!ocupado) { if (s) { miId = s.id; sala = s; } else { sala = null; miId = ''; } 
          /* Todos llegaron: la carrera terminó y el podio sale solo (juegos con ceremonia). Se espera un poco por si alguien se une */
          const fin = podio && sala && sala.estado === 'jugando' && sala.jugadores.length > 1 && sala.jugadores.every(j => j.fin || j.llegada > 0);
          /* Reloj en cero: se esperan unos segundos a las últimas posiciones y sale el podio */
          if (sala && sala.estado === 'jugando' && sala.dura && sala.inicio && horaYa && horaYa() > sala.inicio + sala.dura * 1000 + 6000) { await presentar(); }
          todosT = fin ? todosT || Date.now() : 0; if (todosT && Date.now() - todosT > 4000) { todosT = 0; await presentar(); }
          if (!ocupado && sala && sala.estado === 'jugando') await repartirEquipos();
          /* Todos respondieron (JUEGO.sala.listos(activos, segundos desde la salida) → «turno|…» o ''): se avisa una vez por turno */
          if (!ocupado && sala && sala.estado === 'jugando' && sala.inicio && horaYa && JUEGO.sala.listos) { const x = JUEGO.sala.listos(sala.jugadores.filter(j => j.activo && !j.fin), (horaYa() - sala.inicio) / 1000); if (x && x.split('|')[0] !== sala.ya.split('|')[0]) { sala.ya = x; await Store.saveSalaCampo('ya', x); } }
          if (!ocupado && sala) await porTiempo();
          pintar(); }
        await premiar();
        $('sRed').textContent = 'Actualizado ' + new Date().toLocaleTimeString('es-EC'); $('sRed').classList.remove('off');
      } catch (e) { $('sRed').textContent = 'Sin conexión: reintentando…'; $('sRed').classList.add('off'); }
    }
    setTimeout(vuelta, 1500);
  }
  const accion = f => async () => { if (ocupado) return; ocupado = true; error(''); try { await f(); } catch (e) { error(/^falta/.test(e.message) ? 'Falta elegir el tema de evaluación.' : 'No se pudo: ' + e.message + '. Revisa el internet e inténtalo otra vez.'); } ocupado = false; pintar(); };
  /* Una sala terminada sigue guardada para que todos vean el podio. Para empezar otra no hace falta cerrarla: se deja aparte y al abrir la nueva se reemplaza */
  let aparte = '', previa = null;   /* previa = { id, curso } de la última partida: quienes sigan conectados pasan a la nueva */
  const bNueva = document.createElement('button'), bAnterior = document.createElement('button');
  bNueva.id = 'sNueva'; bNueva.type = 'button'; bNueva.className = 'ev-btn verde'; bNueva.hidden = true; bNueva.textContent = 'NUEVA PARTIDA'; $('sCerrar').before(bNueva);
  bAnterior.id = 'sAnterior'; bAnterior.type = 'button'; bAnterior.className = 'ev-btn gris'; bAnterior.hidden = true; bAnterior.textContent = 'VER PODIO ANTERIOR'; $('sBtnAbrir').after(bAnterior);
  function dejarAparte(v) {
    const faltan = v.jugadores.filter(j => !j.fin).length; aparte = v.id; previa = { id: v.id, curso: v.curso || '' }; if ([...$('sCurso').options].some(o => o.value === previa.curso)) $('sCurso').value = previa.curso; sala = null; miId = ''; ceremonia = false; marcas.forEach(m => m.remove()); marcas.clear(); if (mapa) mapa.limpiar(); avisos(); pintarEnlace();
    avisoHecho('La partida anterior ya terminó. Elige el tema y abre la siguiente: quienes sigan conectados entran solos, con su mismo nombre. Si repites el tema, quien ya tiene nota juega sin que cambie.' + (faltan ? ' ' + (faltan === 1 ? '1 estudiante no terminó' : faltan + ' estudiantes no terminaron') + ' sus preguntas: al abrir la siguiente pasan a ella. Para calificarlos antes, pulsa VER PODIO ANTERIOR y TERMINAR Y CALIFICAR, o hazlo después en el panel, en INTENTOS EN CURSO.' : ''), true); pintar();
  }
  bNueva.addEventListener('click', () => { if (sala && sala.estado === 'fin' && !ocupado) dejarAparte(sala); });
  bAnterior.addEventListener('click', accion(async () => { aparte = ''; avisoHecho(''); sala = await lector.leer(); if (sala) miId = sala.id; }));
  async function avisos() {
    const ada = $('sAda').value, t = [];
    await leerEstado().catch(() => {}); const inactivo = !!estado && !Store.estaActivo(estado);
    if (inactivo) t.push('El juego está inactivo. Al abrir la sala se activa por ' + MINUTOS + ' minutos.');
    $('sBtnAbrir').textContent = inactivo ? 'ACTIVAR Y ABRIR SALA' : 'ABRIR SALA'; pintarReloj();
    const curso = $('sCurso').value, b = banks.find(x => x.code === ada); $('sListo').textContent = ada ? 'Al abrir la sala quedan listos: ' + (b ? b.title : ada) + (b && b.total ? ' (' + b.total + ' preguntas)' : '') + ' · ' + (curso || 'todos los cursos') + '. Los estudiantes entran con el enlace de siempre.' : 'Elige el tema de evaluación.';
    const tt = await tiempoDe(ada), dura = tt ? 0 : await duraDe(ada); if (tt && $('sAda').value === ada) $('sListo').textContent += ' ' + tt.texto;
    if (dura && $('sAda').value === ada) $('sListo').textContent += ' La partida dura ' + Math.round(dura / 60) + ' minutos y termina para todos cuando el reloj llega a cero.';
    if (activa && ada && activa !== ada) t.push('Ahora está en juego «' + nombreAda(activa) + '». Al abrir la sala se cambia por el que elegiste; quien ya tenía abierta la página del juego debe recargarla.');
    const n = nivelDe(curso); if (b && n && b.level && !String(b.level).includes(n)) t.push('Este tema es de ' + b.level + ' y el curso es ' + curso + '. Revisa que sea el correcto.');
    if (ada) { const st = await Store.getSettings('ada-' + ada).catch(() => null); if (st && st.open === false) t.push('Esta ADA está cerrada en el panel: no acepta intentos.'); }
    $('sAvisos').innerHTML = t.map(x => '<p>⚠ ' + esc(x) + '</p>').join('');
  }
  /* Los temas del nivel del curso elegido van primero; el que está en juego lleva ⭐ */
  const nivelDe = c => (String(c || '').match(/^\d\s*BGU/i) || [''])[0].replace(/\s/g, '').toUpperCase();
  function pintarTemas(elegido) {
    const n = nivelDe($('sCurso').value), op = x => '<option value="' + esc(x.code) + '">' + (x.code === activa ? '⭐ ' : '') + esc((x.level ? x.level + ' · ' : '') + x.title) + '</option>', mio = x => n && String(x.level || '').includes(n), si = banks.filter(mio), no = banks.filter(x => !mio(x));
    $('sAda').innerHTML = '<option value="">Elige el tema…</option>' + (si.length ? '<optgroup label="Temas de ' + n + '">' + si.map(op).join('') + '</optgroup>' + (no.length ? '<optgroup label="Otros temas">' + no.map(op).join('') + '</optgroup>' : '') : banks.map(op).join(''));
    $('sAda').value = banks.some(x => x.code === elegido) ? elegido : '';
  }
  const enlace = (ada, curso) => gameBaseUrl() + '?ada=' + encodeURIComponent(ada) + (curso ? '&curso=' + encodeURIComponent(curso.replace(/\s+/g, '-')) : '');
  const pintarEnlace = () => { const a = sala ? sala.ada : $('sAda').value, c = sala ? sala.curso : $('sCurso').value; document.querySelectorAll('.sEnlace').forEach(x => { x.textContent = a ? enlace(a, c) : ''; }); };

  async function start() {
    $('sLogin').hidden = true; $('sCuerpo').hidden = false;
    const [b, a, c, nom] = await Promise.all([Store.listBanks().catch(() => []), Store.getActive().catch(() => ''), Store.getActiveCourse().catch(() => ''), loadNomina().catch(() => ({ roster: {} }))]);
    banks = b; activa = a || ''; roster = nom.roster || {};
    $('sCurso').innerHTML = '<option value="">Todos los cursos</option>' + Object.keys(nom.roster).sort().map(x => '<option>' + esc(x) + '</option>').join(''); $('sCurso').value = c || ''; if ($('sCurso').selectedIndex < 0) $('sCurso').value = '';
    const pedida = L.slugify(PARAMS.get('ada') || ''); pintarTemas(banks.some(x => x.code === pedida) ? pedida : activa);
    $('sCurso').addEventListener('change', () => pintarTemas($('sAda').value));
    ['sAda', 'sCurso'].forEach(id => $(id).addEventListener('change', () => { error(''); avisos(); pintarEnlace(); }));
    /* Una sala de otra clase que quedó abierta no se retoma: se cierra y se avisa */
    try { const v = await cerrarOlvidada(); if (v) avisoHecho('La sala anterior (' + nombreAda(v.ada) + (v.curso ? ' · ' + v.curso : '') + ') había quedado abierta y se cerró sola. Si alguien no terminó, está en el panel, en INTENTOS EN CURSO.', true); } catch (e) {}
    avisos(); lector = crearLector(); try { const v = await lector.leer(); if (v && v.estado === 'fin') dejarAparte(v); } catch (e) {} await vuelta(); pintarEnlace();
  }
  /* Sumar o quitar minutos con la partida en marcha: llega a todos con la siguiente lectura de la sala */
  function botonesMinutos(r) {
    const m = document.createElement('div'); m.className = 'sala-minutos';
    [[-1, '− 1 MIN'], [1, '+ 1 MIN']].forEach(([n, t]) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'ev-btn gris'; b.textContent = t; b.setAttribute('aria-label', n > 0 ? 'Aumentar un minuto a la partida' : 'Quitar un minuto a la partida');
      b.addEventListener('click', accion(async () => {
        if (!sala || sala.estado !== 'jugando' || !sala.dura) return; const queda = sala.dura - ((await hora)() - sala.inicio) / 1000; if (n < 0 ? queda <= 75 : queda <= 8) return;
        const de = sala.dura, nueva = de + n * 60; if (!sala.conDura0) { await Store.saveSalaCampo('dura0', sala.dura0 || de); sala.conDura0 = true; } await Store.saveSalaCampo('dura', nueva); sala.dura = nueva;
        if (estado && Store.estaActivo(estado) && estado.hasta - ahora() < (queda + n * 60) * 1000) avisoHecho('La partida ya dura más que el tiempo de la sala. Pulsa RENOVAR A ' + MINUTOS + ' MIN para que no se cierre antes.', true);
      })); m.append(b); });
    r.after(m); return m;
  }
  /* Reloj de la carrera, el mismo que ven los estudiantes */
  if (hora) hora.then(h => setInterval(() => {
    const e = sala && sala.inicio ? sala.estado : '', x = $('sResumen'); let r = x.previousElementSibling; if (r && r.classList.contains('sala-minutos')) r = r.previousElementSibling; if (!r || !r.classList.contains('sala-crono')) { r = document.createElement('p'); r.className = 'sala-crono'; x.before(r); }
    if (e === 'fin') return; const s = Math.floor((h() - (sala ? sala.inicio : 0)) / 1000); r.hidden = e !== 'jugando';
    const q = sala && sala.dura ? Math.max(0, sala.dura - Math.max(0, s)) : -1; r.classList.toggle('poco', e === 'jugando' && q >= 0 && q <= 60);
    let m = r.nextElementSibling; if (!m || !m.classList.contains('sala-minutos')) m = botonesMinutos(r); m.hidden = e !== 'jugando' || q <= 8; m.firstElementChild.disabled = q <= 75;
    if (!r.hidden) r.textContent = s < 0 ? 'Salida en ' + -s : q === 0 ? '⏳ 0:00 · ¡TIEMPO!' : q > 0 ? '⏳ ' + Math.floor(q / 60) + ':' + String(q % 60).padStart(2, '0') : '⏱ ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }, 250));
  $('sRenovar').addEventListener('click', accion(async () => { estado = await Store.activarJuego(true); estadoT = Date.now(); }));
  $('sBtnAbrir').addEventListener('click', accion(async () => {
    const ada = $('sAda').value; if (!ada) throw new Error('falta elegir el tema de evaluación');
    const viva = { id: 's' + Date.now().toString(36), ada, estado: 'espera', latido: Date.now() }, curso = $('sCurso').value; if (curso) viva.curso = curso; if (previa && previa.curso === curso) viva.de = previa.id;
    const tt = await tiempoDe(ada), dura = tt ? tt.dura : await duraDe(ada); if (dura) viva.dura = dura; if (tt && tt.final) viva.final = tt.final;
    if (OPS.some(o => elegidas[o.clave] === 'si')) viva.op = Object.assign({}, elegidas);
    /* El tema y el curso quedan en juego antes de activar: así los estudiantes entran con el enlace de siempre y ven lo correcto */
    if (ada !== activa) { await Store.saveActive(ada); activa = ada; pintarTemas(ada); }
    await Store.saveActiveCourse(curso);
    await leerEstado(); if (!Store.estaActivo(estado)) { estado = await Store.activarJuego(true); estadoT = Date.now(); } else await Store.cambiarSorteo();   /* cada sala, preguntas sorteadas de nuevo */
    try { viva.sorteo = (await Store.getEstado()).sorteo; } catch (e) {}   /* de qué clase es esta sala (olvido.js) */
    avisoHecho(''); await Store.abrirSala(viva); aparte = ''; previa = null; latidoT = Date.now(); miId = viva.id; lector = crearLector(); marcas.forEach(m => m.remove()); marcas.clear(); if (mapa) mapa.limpiar(); sala = await lector.leer(); pintarEnlace();
  }));
  $('sEmpezar').addEventListener('click', accion(async () => { if (hora) await Store.saveSalaCampo('inicio', Math.round((await hora)() + ADELANTO)); await repartirEquipos(true); await Store.saveSalaCampo('estado', 'jugando'); sala = await lector.leer(); }));
  /* Doble pulsación: la primera solo pide confirmar (5 s) */
  const doble = (b, f, pide, alArmar) => { let t = ''; b.addEventListener('click', () => { clearTimeout(b._h); if (b.dataset.a !== '1') t = b.textContent; if (b.dataset.a === '1') { b.dataset.a = ''; b.textContent = t; f(); } else { b.dataset.a = '1'; b.textContent = pide; if (alArmar) alArmar(); b._h = setTimeout(() => { b.dataset.a = ''; b.textContent = t; if (alArmar && !['sTerminar', 'sCerrar'].some(k => $(k).dataset.a === '1')) avisoHecho(''); }, 8000); } }); };
  /* Antes de cerrar: quién no ha terminado (y quién está sin señal), para decidir si esperar */
  function faltan() {
    const js = (sala ? sala.jugadores : []).filter(j => !j.fin && !(j.llegada > 0));
    if (!js.length) { avisoHecho(sala && sala.jugadores.length ? 'Todos terminaron. Pulsa otra vez para cerrar la sala.' : ''); return; }
    const n = js.map(j => j.nombre + (j.activo ? '' : ' (sin señal)'));
    avisoHecho('⚠ ' + (js.length === 1 ? '1 estudiante no ha terminado: ' : js.length + ' estudiantes no han terminado: ') + n.join(', ').replace(/\.$/, '') + '. Si cierras, lo respondido queda guardado pero todavía no tienen nota' + (calificador ? '; enseguida podrás ponérsela sobre lo que respondieron' : (JUEGO.sala && JUEGO.sala.ayudaCierre) || '') + '. Pulsa otra vez el botón para detenerlos.', true);
  }
  doble($('sTerminar'), accion(() => cerrarLaSala(false, true)), '¿TERMINAR PARA TODOS? PULSA OTRA VEZ', faltan);
  async function cerrarLaSala(sola, conPodio) {
    /* Los puestos finales quedan escritos para que cada participante vea el mismo podio; se borran al rato */
    const deja = (sala && sala.estado !== 'espera' && await lector.leer().catch(() => null)) || sala, corrio = !!deja && deja.estado !== 'espera' && deja.jugadores.length > 0;
    if (corrio) await fijarPremio(deja).catch(() => {});
    /* Hora común del podio: todas las pantallas, y esta, lo sacan a la vez */
    const reloj = await relojPodio, conCeremonia = !!podio && corrio && deja.estado === 'jugando', a = conCeremonia ? Math.round(reloj()) + PODIO_EN : 0;
    await Store.cerrarSala(corrio ? { id: deja.id, a, j: deja.jugadores.map(({ id, nombre, personaje, pos, puntos, llegada, lugar }) => ({ id, nombre, personaje: personaje || '', pos, puntos, llegada, lugar })) } : null);
    if (corrio) setTimeout(async () => { try { const c = await Store.getSalaCierre(); if (c && c.id === deja.id) await Store.borrarSalaCierre(); } catch (e) {} }, 600000);   /* diez minutos, por si alguien tenía la pantalla apagada */
    if (await Store.getSalaId().catch(() => null)) throw new Error('la sala no se borró');
    /* Cerrar la sala cierra el juego entero: también se detiene quien jugaba fuera de ella (otro tema, otro curso o sin sala) y nadie vuelve a entrar. ABRIR SALA lo activa otra vez */
    let apagado = false; for (let k = 0; k < 3 && !apagado; k++) { try { estado = await Store.activarJuego(false); estadoT = Date.now(); apagado = true; } catch (e) { await new Promise(r => setTimeout(r, 1000)); } }
    if (corrio) previa = { id: deja.id, curso: deja.curso || '' };
    elegidas = {}; sala = null; miId = ''; marcas.forEach(m => m.remove()); marcas.clear(); if (mapa) mapa.limpiar(); avisos(); pintarEnlace();
    if (conCeremonia) { ceremonia = porSalir = true; alistarPodio(deja.jugadores); const info = { ada: nombreAda(deja.ada), curso: deja.curso || '', salir: 'CONTINUAR' }; aLaHora(a, relojPodio).then(() => { porSalir = false; if (ceremonia && !sala) podio.pintar(deja.jugadores, info); }); }
    avisoHecho((sola ? '✔ La sala se cerró sola porque se acabó el tiempo. ' : conPodio && corrio ? (deja.jugadores.some(j => j.puntos > 0 || j.llegada > 0) ? '✔ Sala cerrada: el podio sale en todas las pantallas a la vez, en unos segundos. ' : '✔ Sala cerrada. Nadie alcanzó a sumar puntos, así que no hay podio. ') : '✔ Sala cerrada. ') + (apagado ? 'El juego quedó desactivado: se detiene para todos en unos segundos y nadie puede volver a entrar. ' : '⚠ No se pudo desactivar el juego por un fallo de internet: desactívalo en el panel. ') + 'Lo respondido quedó guardado y quien terminó todas las preguntas ya tiene su nota.');
    if (calificador && deja && deja.estado !== 'espera') cierreDe(deja);
  }
  doble($('sCerrar'), accion(() => cerrarLaSala()), '¿SEGURO? PULSA OTRA VEZ', faltan);
  /* Después de terminar: nota para quienes no acabaron, sobre lo respondido. Las notas no se muestran hasta pedirlas, porque esta página se proyecta */
  let cierre = null, ESPERA_AVANCES = 6000;
  async function cierreDe(s) {
    const caja = document.getElementById('sCierre') || document.createElement('section'); caja.id = 'sCierre'; caja.className = 'ev-card sala-cierre'; $('sAbrir').before(caja);
    const c = cierre = { id: s.id, ada: s.ada, curso: s.curso, desde: parseInt(String(s.id).slice(1), 36) || Date.now(), jugadores: s.jugadores.map(j => j.id), fuera: new Set(), dentro: new Set(), lista: [], ver: false, hechas: 0 };
    caja.innerHTML = '<h2>NOTAS DE QUIENES NO TERMINARON</h2><p class="sc-txt" aria-live="polite">Reuniendo las últimas respuestas…</p><div class="sc-lista" hidden></div><div class="ev-row"><button class="ev-btn verde" data-c="ok" type="button" disabled></button><button class="ev-btn gris" data-c="ver" type="button">VER NOTAS</button><button class="ev-btn gris" data-c="no" type="button">AHORA NO</button></div>';
    const q = x => caja.querySelector(x), ok = q('[data-c=ok]'), ver = q('[data-c=ver]'), no = q('[data-c=no]'); ok.hidden = ver.hidden = true;
    const leer = async () => { c.lista = await calificador.listar(c); };
    /* Mínimo: la mitad de las preguntas de la ADA. Con menos queda desmarcado (1 de 1 daría 10) y solo lleva nota si el docente lo marca */
    const poco = x => x.respondidas * 2 < x.total, va = x => x.nota !== null && !c.fuera.has(x.id) && (!poco(x) || c.dentro.has(x.id)), van = () => c.lista.filter(va);
    const rotulo = n => { ok.disabled = !n; ok.textContent = !n ? 'NINGUNA NOTA MARCADA' : n === 1 ? 'REGISTRAR 1 NOTA' : 'REGISTRAR ' + n + ' NOTAS'; };
    const pintarCierre = nota => {
      const con = c.lista.filter(x => x.nota !== null), sin = c.lista.length - con.length, pocas = con.filter(x => poco(x) && !c.dentro.has(x.id)).length;
      ok.hidden = !con.length; rotulo(van().length); ver.hidden = !con.length; ver.textContent = c.ver ? 'OCULTAR NOTAS' : 'VER NOTAS'; no.textContent = con.length ? 'AHORA NO' : 'LISTO';
      q('.sc-txt').textContent = (nota ? nota + ' ' : '') + (!con.length ? (nota ? '' : 'No quedó nadie a medias con respuestas: no hay notas por poner.') : (con.length === 1 ? '1 estudiante no terminó. Su' : con.length + ' estudiantes no terminaron. Su') + ' nota sería aciertos entre preguntas respondidas, sobre 10.' + (pocas ? ' ' + pocas + (pocas === 1 ? ' respondió menos de la mitad y queda desmarcado' : ' respondieron menos de la mitad y quedan desmarcados') + ': no se registra su nota, salvo que ' + (pocas === 1 ? 'lo marques' : 'los marques') + ' en VER NOTAS. Su avance sigue guardado.' : '')) + (sin ? ' ' + sin + (sin === 1 ? ' no respondió ninguna pregunta y queda' : ' no respondieron ninguna pregunta y quedan') + ' sin nota.' : '');
      const l = q('.sc-lista'); l.hidden = !c.ver || !con.length;
      l.innerHTML = con.map(x => '<label class="' + (poco(x) ? 'pocas' : '') + '"><input type="checkbox" value="' + esc(x.id) + '"' + (va(x) ? ' checked' : '') + '> <b>' + esc(x.nombre) + '</b><span>' + esc(x.curso) + (x.intento === 2 ? ' · 2.º intento' : '') + '</span><span>' + x.aciertos + ' de ' + x.respondidas + ' respondidas (la ADA tiene ' + x.total + ')</span><strong>' + x.nota.toFixed(1) + '</strong></label>').join('');
      l.querySelectorAll('input').forEach(i => i.addEventListener('change', () => { if (i.checked) { c.fuera.delete(i.value); c.dentro.add(i.value); } else { c.fuera.add(i.value); c.dentro.delete(i.value); } pintarCierre(); caja.querySelector('input[value="' + CSS.escape(i.value) + '"]')?.focus(); }));
    };
    const cargar = async nota => { try { await leer(); if (cierre === c) pintarCierre(nota); } catch (e) { q('.sc-txt').textContent = 'No se pudieron leer los intentos. Revisa el internet.'; ver.hidden = false; ver.textContent = 'REINTENTAR'; c.falla = true; } };
    ver.addEventListener('click', () => { if (c.falla) { c.falla = false; cargar(); return; } c.ver = !c.ver; pintarCierre(); });
    no.addEventListener('click', () => { if (cierre === c) cierre = null; caja.remove(); });
    ok.addEventListener('click', async () => {
      ok.disabled = ver.disabled = no.disabled = true; let bien = 0; const mal = [];
      try {
        const quiero = new Set(van().map(x => x.id)); await leer();                /* por si llegó otra respuesta mientras tanto */
        for (const x of c.lista.filter(y => quiero.has(y.id) && y.nota !== null)) { ok.textContent = 'REGISTRANDO… ' + (bien + 1); try { await calificador.registrar(c.ada, x, c.id); bien++; revisoT = 0; } catch (e) { if (!/ya tenía nota/.test(e.message)) mal.push(x.nombre + ' (' + e.message + ')'); } }
      } catch (e) { mal.push(e.message); }
      ver.disabled = no.disabled = false; c.ver = false;
      await cargar((bien === 1 ? '✔ 1 nota registrada.' : '✔ ' + bien + ' notas registradas.') + (mal.length ? ' No se pudo con: ' + mal.join(', ') + '. Vuelve a intentarlo.' : ''));
    });
    await new Promise(r => setTimeout(r, ESPERA_AVANCES)); if (cierre === c) cargar();
  }
  /* Cerrar la pestaña no cierra la sala: se avisa antes */
  addEventListener('beforeunload', e => { if (sala && sala.estado !== 'nada') { e.preventDefault(); e.returnValue = ''; } });
  $('sCopiar').addEventListener('click', () => { const t = document.querySelector('.sEnlace').textContent; navigator.clipboard && navigator.clipboard.writeText(t).then(() => { $('sCopiar').textContent = '¡COPIADO!'; setTimeout(() => { $('sCopiar').textContent = 'COPIAR ENLACE'; }, 1500); }); });
  $('sPantalla').addEventListener('click', () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {}));
  $('sLogin').addEventListener('submit', async e => { e.preventDefault(); const k = $('sKey').value.trim(); if (!(await keyOk(k))) { $('sKeyErr').textContent = 'Clave incorrecta.'; return; } setSessionKey(k); start(); });
  $('sJuego').textContent = JUEGO.titulo.toUpperCase(); document.title = 'Sala en línea · ' + JUEGO.titulo;
  puerta({ caja: $('sLogin'), entrar: start, conClave: async () => { if (await sessionOk()) start(); else { $('sLogin').hidden = false; $('sKey').focus(); } } });
}
