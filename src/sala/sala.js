/* ══════════════════════════════════════════════════════════════════════════
   Sala en línea: el curso entra a la vez, espera en una lista, arranca junto y
   se ve en vivo. Es SOLO competencia: nunca lee ni escribe notas, y si algo falla
   el estudiante juega como siempre, sin sala.

   Datos (se borran al abrir otra sala o al cerrarla):
     juegos/<id>/sala/viva   = { id, ada, curso, estado: 'espera'|'jugando'|'fin', latido, p: { <jid>: "…" } }
     juegos/<id>/sala/viva/op = { <clave>: 'si' }   opciones que el docente prende para esta sala (JUEGO.sala.opciones)
     juegos/<id>/sala/viva/ev = { <jid>: "…" }     un aviso corto por jugador; el formato es de cada juego (sala.evento)
     juegos/<id>/sala/viva/eq = { <jid>: "arena|lugar|color" }   reparto en equipos (solo juegos con JUEGO.sala.equipos); lo escribe la página del docente
     juegos/<id>/sala/viva/ya = "…"   aviso de que todos respondieron (JUEGO.sala.listos); lo escribe la página del docente
     juegos/<id>/sala/arena/<n>/… = batalla en directo de cada arena, a cargo del juego (se borra con la sala)
     juegos/<id>/sala/viva/dura = segundos que dura la partida (solo juegos con JUEGO.sala.duracion(ajustes, preguntas)): al llegar a cero termina para todos. El docente puede sumar o quitar minutos: cambia dura, y dura0 guarda la duración con la que empezó
     juegos/<id>/sala/quien  = { <jid>: "nombre|curso|personaje" }   (aparte: solo se pide si hay alguien nuevo)
   Cada posición es un texto corto (ver codificar) porque el plan gratuito de Firebase
   limita la descarga diaria y cada equipo pide la lista completa cada 2,5 s.

   No se comparan relojes de equipos distintos (en el colegio suelen estar mal): que algo
   siga vivo se sabe porque su contador cambia, medido con el reloj propio.

   En el juego:   const sala = await entrarSala({ sesion, personaje });   // null = sin sala
                  if (sala && sala.salida) await cuentaAtras();
                  sala.mover(() => ({ lugar, dx, dy, puntos, prog, llegada }));
   ══════════════════════════════════════════════════════════════════════════ */
import { JUEGO } from './config.js';
import * as L from './logic.js';
import * as Store from './store.js';

export const CADA = 2500, ESPERA_CADA = 1500;
const SIN_SENAL = 45000;          /* un compañero sin cambios: se atenúa y deja de verse en el juego */
const SIN_DOCENTE = 150000;       /* la página del docente no late (en segundo plano late cada minuto) */
const limpio = s => String(s == null ? '' : s).replace(/[|\s]+/g, ' ').trim();
const entero = v => { const n = Math.round(Number(v)); return Number.isFinite(n) ? n : 0; };
const dec = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

/* ══════════ Lógica pura ══════════ */
export function codificar(m, seq) {
  return [entero(m.lugar), +dec(m.dx).toFixed(1), +dec(m.dy).toFixed(1), entero(m.puntos), entero(Math.max(0, Math.min(1, dec(m.prog))) * 1000), entero(m.llegada), m.fin ? 1 : 0, seq].join('|');
}
export function decodificar(s) {
  if (typeof s !== 'string') return null;
  const a = s.split('|'); if (a.length < 8) return null;
  return { lugar: Math.max(0, entero(a[0])), dx: dec(a[1]), dy: dec(a[2]), puntos: entero(a[3]), prog: Math.max(0, Math.min(1, dec(a[4]) / 1000)), llegada: entero(a[5]), fin: a[6] === '1', seq: a[7] };
}
export const codificarQuien = q => [limpio(q.nombre).slice(0, 24), limpio(q.curso).slice(0, 12), limpio(q.personaje).slice(0, 16)].join('|');
export function decodificarQuien(s) { const a = String(s || '').split('|'); return { nombre: (a[0] || 'Jugador').slice(0, 24), curso: (a[1] || '').slice(0, 12), personaje: (a[2] || '').slice(0, 16) }; }
/* Primero quienes llegaron a la meta (el que tardó menos desde SU salida); luego por puntos. Mismos puntos, mismo lugar. */
export function ordenar(jugadores) {
  if (JUEGO.sala && JUEGO.sala.orden === 'puntos') {   /* opción de config.js: solo por puntos; llegar antes no da ventaja */
    const l = jugadores.slice().sort((a, b) => b.puntos - a.puntos || a.nombre.localeCompare(b.nombre));
    let pos = 0, prev = null; l.forEach((j, i) => { if (prev === null || j.puntos !== prev) { pos = i + 1; prev = j.puntos; } j.pos = pos; }); return l;
  }
  const cmp = (a, b) => (a.llegada > 0 ? a.llegada : Infinity) === (b.llegada > 0 ? b.llegada : Infinity) ? (a.llegada > 0 ? 0 : b.puntos - a.puntos) : (a.llegada > 0 ? a.llegada : Infinity) - (b.llegada > 0 ? b.llegada : Infinity);
  const l = jugadores.slice().sort((a, b) => cmp(a, b) || a.nombre.localeCompare(b.nombre));
  let prev = null; l.forEach((x, i) => { x.pos = prev && cmp(prev, x) === 0 ? prev.pos : i + 1; prev = x; });
  return l;
}
export function salaPara(viva, { ada, curso, prueba }, estados = ['espera', 'jugando']) {
  if (!viva || !viva.id || !estados.includes(viva.estado) || viva.ada !== ada) return false;
  return !viva.curso || viva.curso === curso || !!prueba;
}
/* Recuerda cuándo cambió por última vez el contador de cada uno, con el reloj de este equipo */
export function crearVigia(limite) {
  const v = new Map();
  return {
    ver(k, valor, ahora) { const x = v.get(k); if (!x) v.set(k, { valor, t: ahora, cambio: false }); else if (x.valor !== valor) { x.valor = valor; x.t = ahora; x.cambio = true; } },
    vivo(k, ahora) { const x = v.get(k); return !!x && ahora - x.t < limite; },
    cambio(k) { const x = v.get(k); return !!x && x.cambio; }
  };
}
export const idJugador = (curso, apellido, nombre) => 'j' + L.hashStr(Store.studentKey({ course: curso, student_lastname: apellido, student_name: nombre }));
const conLimite = (p, ms = 8000) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('tiempo de espera agotado')), ms))]);
const dormir = ms => new Promise(r => setTimeout(r, ms));

/* Reloj común (JUEGO.sala.reloj): cuánto difiere este equipo de la hora del servidor. De tres consultas vale la más rápida.
   Sin red se usa la hora del equipo. Devuelve una función: hora() en ms */
export const ADELANTO = (JUEGO.sala && JUEGO.sala.adelanto) || 9000;          /* de EMPEZAR a la salida: alcanza para que todos se enteren y carguen */
export async function relojComun() {
  let dif = 0, mejor = Infinity;
  for (let k = 0; k < 3; k++) { try { const t = Date.now(), v = Number(await conLimite(Store.horaServidor(), 4000)), ida = Date.now() - t; if (v > 0 && ida < mejor) { mejor = ida; dif = v + ida / 2 - Date.now(); } } catch (e) {} }
  return () => Date.now() + dif;
}

/* ══════════ El mismo podio, a la misma hora, en todas las pantallas ══════════
   Al cerrar, la página del docente deja escrita la hora del podio (sala/cierre.a, reloj del servidor), PODIO_EN ms después: da tiempo a que
   todos se enteren y carguen las imágenes. Quien ya no está dentro del juego (recargó, o volvió al inicio tras su nota) lo ve en la portada:
   este equipo recuerda en qué sala estuvo (DENTRO) hasta que su podio sale. */
export const PODIO_EN = 9000;
const DENTRO = 'sala_dentro_' + (JUEGO.id || 'kart'); let enSalaYa = false;
const recuerdo = { leer() { try { const r = JSON.parse(localStorage.getItem(DENTRO) || 'null'); return r && Date.now() - r.t < 7200000 ? r : null; } catch (e) { return null; } }, poner(r) { try { r ? localStorage.setItem(DENTRO, JSON.stringify(r)) : localStorage.removeItem(DENTRO); } catch (e) {} } };
export async function aLaHora(a, reloj) { if (!(a > 0)) return; const h = await Promise.race([reloj, dormir(5000).then(() => Date.now)]), f = a - h(); if (f > 0) await dormir(Math.min(f, PODIO_EN + 3000)); }
export const alistarPodio = js => dispatchEvent(new CustomEvent('sala-podio', { detail: js }));   /* podio.js va cargando las imágenes */
/* Para la portada: mostrar(jugadores, yo, { ada, curso }) cuando se cierre la sala en la que estuvo este equipo. Se detiene si entra a jugar */
export async function podioPendiente(mostrar) {
  let r = recuerdo.leer(); if (!r) return; const reloj = relojComun(), id = r.id;
  while (!enSalaYa && (r = recuerdo.leer()) && r.id === id) {
    try {
      if ((await conLimite(Store.getSalaId())) !== id) {
        const c = await conLimite(Store.getSalaCierre()); if (enSalaYa) return;
        if (c && c.id === id && Array.isArray(c.j) && c.j.length) { alistarPodio(c.j); await aLaHora(Number(c.a), reloj); if (enSalaYa) return; mostrar(c.j, c.j.find(j => j.id === r.yo) || null, r); }
        recuerdo.poner(null); return;
      }
    } catch (err) {}
    await dormir(2500);
  }
}

/* Regla de la sala más la de cada opción prendida (JUEGO.sala.opciones) */
export const reglaDe = op => [(JUEGO.sala && JUEGO.sala.regla) || '', ...((JUEGO.sala && JUEGO.sala.opciones) || []).filter(o => op && op[o.clave] === 'si').map(o => o.regla || '')].filter(Boolean).join(' ');

/* ══════════ Lectura común (estudiante y docente) ══════════ */
/* Quien repite personaje lleva otro color: «kora» pasa a «kora-1» */
const conColor = (q, lugar) => { const c = Number(String(lugar || '').split('|')[2]) || 0; return c > 0 && q.personaje ? Object.assign({}, q, { personaje: q.personaje + '-' + c }) : q; };
export function crearLector() {
  const quien = new Map(), vigia = crearVigia(SIN_SENAL); let pedidoQuien = 0;
  return {
    async leer() {
      const viva = await conLimite(Store.getSala()), ahora = Date.now();
      if (!viva || !viva.id) return null;
      const ids = Object.keys(viva.p || {});
      if (ids.some(k => !quien.has(k)) && ahora - pedidoQuien > 3000) {
        pedidoQuien = ahora;
        try { Object.entries((await conLimite(Store.getSalaQuien())) || {}).forEach(([k, v]) => quien.set(k, decodificarQuien(v))); } catch (e) {}
      }
      const jugadores = ids.filter(k => quien.has(k)).map(k => { const m = decodificar(viva.p[k]); if (!m) return null; vigia.ver(k, m.seq, ahora); return Object.assign({ id: k, activo: m.fin || vigia.vivo(k, ahora) }, conColor(quien.get(k), viva.eq && viva.eq[k]), m); }).filter(Boolean);
      return { id: viva.id, de: viva.de || '', ada: viva.ada, curso: viva.curso || '', estado: viva.estado, inicio: Number(viva.inicio) || 0, dura: Number(viva.dura) || 0, dura0: Number(viva.dura0) || Number(viva.dura) || 0, final: Number(viva.final) || 0, latido: viva.latido, sorteo: viva.sorteo || '', op: viva.op || {}, ev: viva.ev || {}, eq: viva.eq || {}, ya: viva.ya || '', premio: viva.premio || '', jugadores: ordenar(jugadores) };
    }
  };
}

/* ══════════ Estudiante ══════════ */
/* Otra partida con los mismos participantes: la sala nueva dice de cuál viene (viva.de). Quien siga conectado a la anterior,
   aunque ya vea su nota, pasa solo: la página se recarga y entra con el mismo nombre. Lo respondido ya está guardado. */
export const PASAR = 'sala_pasar';
let pasando = false;
export function pasarA(viva, nombre, personaje = '') {
  if (pasando) return; pasando = true; let s = 8;
  try { sessionStorage.setItem(PASAR, JSON.stringify({ id: viva.id, nombre, personaje, t: Date.now() })); } catch (e) {}
  const ov = document.createElement('div'); ov.className = 'ev-overlay sala-pasa'; ov.style.zIndex = 100000; ov.setAttribute('role', 'alertdialog'); ov.setAttribute('aria-modal', 'true');
  ov.innerHTML = '<div class="ev-card"><h2>¡NUEVA PARTIDA!</h2><p>Tu docente abrió otra partida con los mismos participantes. Lo que ya respondiste quedó guardado.</p><p class="sala-pasa-n" aria-live="polite"></p><div class="ev-row"><button class="ev-btn verde" type="button">ENTRAR YA</button></div></div>';
  document.body.append(ov); const n = ov.querySelector('.sala-pasa-n'), ir = () => location.reload();
  n.textContent = 'Entras en ' + s + ' s.'; ov.querySelector('button').addEventListener('click', ir); ov.querySelector('button').focus();
  const h = setInterval(() => { s--; n.textContent = 'Entras en ' + Math.max(0, s) + ' s.'; if (s <= 0) { clearInterval(h); ir(); } }, 1000);
}
export let personajePrevio = '';   /* el que usaba en la partida anterior: los juegos no lo vuelven a preguntar */
/* Para la página de entrada: el nombre con que debe entrar solo, o '' (se usa una vez y caduca a los 2 minutos) */
export function venia() { try { const v = JSON.parse(sessionStorage.getItem(PASAR) || 'null'); sessionStorage.removeItem(PASAR); if (!v || Date.now() - v.t >= 120000) return ''; personajePrevio = v.personaje || ''; return v.nombre; } catch (e) { return ''; } }
/* Sigue mirando hasta que haya una sala que venga de esta, también después de cerrarla */
function esperarOtra(id, nombre, personaje, ms = 5000) {
  (async () => { while (!pasando) { await dormir(ms); try { const v = await conLimite(Store.getSalaId()); if (!v || v === id) continue; const viva = await conLimite(Store.getSala()); if (viva && viva.de === id) return pasarA(viva, nombre, personaje); if (viva && viva.id !== id) return; } catch (err) {} } })();
}
async function lateTodavia(viva) {
  const ov = document.createElement('div'); ov.className = 'ev-overlay sala-espera'; ov.innerHTML = '<div class="ev-card"><h2>BUSCANDO LA SALA…</h2><p>Un momento, por favor.</p></div>'; document.body.append(ov);
  try { for (let k = 0; k < 6; k++) { await dormir(2000); const v = await conLimite(Store.getSala(), 5000).catch(() => null); if (v && v.id === viva.id && v.latido !== viva.latido) return true; } return false; }
  finally { ov.remove(); }
}
export async function entrarSala({ sesion, personaje = '' }) {
  if (!JUEGO.sala) return null;
  const e = sesion.estudiante, para = { ada: sesion.examen.codigo, curso: e.curso, prueba: sesion.prueba };
  /* Un pedido perdido no deja a nadie fuera: se insiste hasta 8 s. Sin red se juega igual, atento por si hay sala */
  let viva; const t0 = Date.now();
  for (;;) { try { viva = await conLimite(Store.getSala(), Math.max(1500, 8000 - (Date.now() - t0))); break; } catch (err) { if (Date.now() - t0 > 5000) return soloCierre(null, para); await dormir(700); } }
  /* Carrera ya terminada pero sala sin cerrar: juega por su cuenta, y el cierre también lo detiene */
  if (salaPara(viva, para, ['fin'])) esperarOtra(viva.id, e.completo || '', personaje);
  if (salaPara(viva, para, ['fin'])) return Math.abs(Date.now() - Number(viva.latido || 0)) > 600000 ? null : soloCierre(viva.id);
  if (!salaPara(viva, para)) return null;
  /* Latido de hace más de 10 min: o es una sala olvidada o este equipo tiene mal la hora. Se comprueba si late de verdad */
  if (Math.abs(Date.now() - Number(viva.latido || 0)) > 600000 && !(await lateTodavia(viva))) return null;
  /* El docente en modo prueba entra con un nombre inventado, distinto en cada pestaña */
  const azar = Math.random().toString(36).slice(2, 6);
  const yo = sesion.prueba ? { id: 'prueba' + azar, nombre: 'Docente ' + azar.toUpperCase(), curso: 'PRUEBA' }
    : { id: idJugador(e.curso, e.apellido, e.nombre), nombre: L.shortName({ student_name: e.nombre, student_lastname: e.apellido }), curso: e.curso };
  const id = viva.id, lector = crearLector(), latido = crearVigia(SIN_DOCENTE); esperarOtra(id, e.completo || '', personaje);
  const anterior = decodificar((viva.p || {})[yo.id]);          /* al recargar la página sigue donde iba */
  let cerrada = false, seq = Date.now() % 100000, fuera = false, ultima = null, oyentes = [], leerPos = null, ultimoTxt = '', ultimoEnvio = 0, enVuelo = null, acabada = false, alCerrar = null, alPodio = null, podioDado = false;
  const pos = () => (leerPos && leerPos()) || anterior || { lugar: 0, dx: 0, dy: 0, puntos: 0, prog: 0, llegada: 0 };
  const presentarse = () => conLimite(Store.saveSalaQuien(yo.id, codificarQuien(Object.assign({ personaje }, yo))));
  const enviar = (extra) => { const m = Object.assign({}, pos(), extra); ultimoTxt = codificar(m, 0); ultimoEnvio = Date.now(); return conLimite(Store.saveSalaPos(yo.id, codificar(m, ++seq))); };
  for (let k = 0; ; k++) { try { await presentarse(); await enviar(); break; } catch (err) { if (k === 2) return soloCierre(id); await dormir(700); } }

  enSalaYa = true; if (!sesion.prueba) recuerdo.poner({ id, yo: yo.id, ada: sesion.examen.titulo || '', curso: e.curso, t: Date.now() });

  let previos = null;
  const avisar = () => oyentes.forEach(f => { try { f(ultima); } catch (err) { console.warn('[sala]', err); } });
  /* true = la sala sigue siendo la nuestra */
  async function mirar() {
    const s = await lector.leer(), ahora = Date.now();
    if (s && s.id !== id && s.de === id) pasarA(s, e.completo || '', personaje);
    if (!s || s.id !== id) return false;
    latido.ver('d', s.latido, ahora);
    previos = s.jugadores; ultima = Object.assign(s, { yo: s.jugadores.find(j => j.id === yo.id) || null, yoId: yo.id, docente: latido.vivo('d', ahora) });
    return true;
  }
  const relojPodio = relojComun(), reloj = JUEGO.sala.reloj ? relojPodio : null;   /* se averigua durante la espera */
  let salida = false, inicio = Number(viva.inicio) || 0;
  if (viva.estado === 'espera') {
    const r = await salaDeEspera();
    if (r === 'cerrada') { avisoCerrada('Tu docente cerró la sala antes de empezar. No perdiste ningún intento.'); return new Promise(() => {}); }
    if (r === 'solo') { fuera = true; Store.deleteSalaJugador(yo.id).catch(() => {}); return soloCierre(id); }
    salida = r === 'salida';
  }
  const hora = reloj ? await reloj : Date.now;
  if (salida && ultima) inicio = ultima.inicio;
  if (!inicio) inicio = hora() + (salida ? ADELANTO : 0);          /* página del docente anterior a este cambio */
  /* Lista de espera: nunca deja a nadie atrapado. Si el docente cierra la sala, se avisa y se vuelve al
     inicio; si su página deja de dar señal o no hay internet, se juega sin sala; y pasado un rato aparece el botón para jugar sin sala. */
  function salaDeEspera() {
    return new Promise(listo => {
      const ov = document.createElement('div'); ov.className = 'ev-overlay sala-espera'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
      ov.innerHTML = '<div class="ev-card"><h2>SALA DE ESPERA</h2><p class="sala-sub">Estás dentro como <b></b> Todos empiezan a la vez cuando tu docente lo indique.</p><p class="sala-regla"></p>' +
        '<p class="sala-n" aria-live="polite"></p><div class="sala-lista"></div><p class="sala-aviso" hidden></p><button class="ev-btn gris" type="button" hidden>JUGAR SIN SALA</button></div>';
      document.body.append(ov);
      ov.querySelector('b').textContent = yo.nombre + '.'; ov.querySelector('.sala-regla').textContent = reglaDe(viva.op);
      const n = ov.querySelector('.sala-n'), lista = ov.querySelector('.sala-lista'), aviso = ov.querySelector('.sala-aviso'), boton = ov.querySelector('button');
      let fin = false, fallos = 0, bien = Date.now(), latidoVal, latidoT = Date.now();
      const cerrar = r => { if (fin) return; fin = true; ov.remove(); listo(r); };
      boton.addEventListener('click', () => cerrar('solo'));
      (async () => {
        while (!fin) {
          try {
            const es = await mirar(); if (fin) return;
            if (!es || ultima.estado === 'fin') return cerrar('cerrada');
            if (ultima.estado === 'jugando') return cerrar('salida');
            fallos = 0; bien = Date.now();
            if (ultima.latido !== latidoVal) { latidoVal = ultima.latido; latidoT = Date.now(); }
            if (!ultima.yo) await presentarse();          /* alguien borró la lista: volver a anotarse */
            const js = ultima.jugadores.filter(j => j.activo), regla = reglaDe(ultima.op), cajaRegla = ov.querySelector('.sala-regla'); if (cajaRegla.textContent !== regla) cajaRegla.textContent = regla;
            n.textContent = js.length === 1 ? '1 en la sala' : js.length + ' en la sala';
            lista.textContent = ''; js.sort((a, b) => a.nombre.localeCompare(b.nombre)).forEach(j => { const c = document.createElement('span'); c.textContent = j.nombre; if (j.id === yo.id) c.className = 'yo'; lista.append(c); });
            if (Date.now() - ultimoEnvio > 15000) await enviar();
          } catch (err) { fallos++; }
          const sinRed = Date.now() - bien, sinDoc = Date.now() - latidoT;
          if (sinRed > 40000 || sinDoc > SIN_DOCENTE) return cerrar('solo');
          aviso.hidden = !(fallos > 2 || sinDoc > 75000); boton.hidden = aviso.hidden;
          aviso.textContent = fallos > 2 ? 'No hay conexión con la sala. Seguimos intentando; también puedes jugar sin ella.' : 'La página de tu docente no responde. Puedes esperar o jugar sin sala.';
          await dormir(ESPERA_CADA);
        }
      })();
    });
  }

  /* Podio para cada participante, una sola vez por sala. Con la carrera terminada se relee a los 3 s, cuando ya llegaron las
     últimas posiciones; con la sala cerrada se usan los puestos que dejó escritos la página del docente: todos ven el mismo. */
  async function darPodio(cerro) {
    if (podioDado || !alPodio) return; podioDado = true;
    let js = ultima ? ultima.jugadores : previos, a = 0;
    if (!cerro) { await dormir(3000); try { if (await mirar()) js = ultima.jugadores; else cerro = true; } catch (err) {} }
    if (cerro) for (let k = 0; k < 3; k++) { try { const c = await conLimite(Store.getSalaCierre(), 5000); if (c && c.id === id && Array.isArray(c.j)) { js = c.j; a = Number(c.a) || 0; } break; } catch (err) { await dormir(1000); } }
    if (js && js.length) { alistarPodio(js); await aLaHora(a, relojPodio); recuerdo.poner(null); alPodio(js, js.find(j => j.id === yo.id) || null); }
  }
  /* Durante el juego: una lectura y, si algo cambió, un envío por vuelta. Todo fallo se ignora. */
  async function vuelta(siempre) {
    let espera = CADA; const pausa = siempre || dormir;
    while (!fuera) {
      await pausa(espera); if (fuera) return;
      if (document.hidden && !siempre) continue;           /* la pestaña oculta también pausa el juego */
      try {
        if (!acabada && leerPos && (codificar(pos(), 0) !== ultimoTxt || Date.now() - ultimoEnvio > 15000)) { enVuelo = enviar(); try { await enVuelo; } catch (err) { if (!err.negado) throw err; } enVuelo = null; }   /* negado = la sala ya no existe: se lee abajo */
        if (fuera) return;
        const es = await mirar(); if (fuera) return;
        /* El docente la cerró a propósito (un fallo de internet no llega aquí: lanza error) */
        if (!es) { fuera = true; cerrada = true; ultima = null; avisar(); if (alCerrar) alCerrar(); darPodio(true); return; }
        /* Carrera terminada: posiciones congeladas; solo queda atento al cierre */
        if (ultima.estado === 'fin') { if (!acabada) { acabada = true; avisar(); darPodio(); } espera = 4000; continue; }
        if (!ultima.docente) ultima = null;               /* sala olvidada: no mostrar a nadie; si revive, vuelve sola */
        espera = ultima ? CADA : 10000; avisar();
      } catch (err) { enVuelo = null; espera = Math.min(15000, espera * 1.6); }
    }
  }
  return {
    id, salida, inicio, hora, dura: Number(viva.dura) || 0, dura0: Number(viva.dura0) || Number(viva.dura) || 0, final: Number(viva.final) || 0, yoId: yo.id, llegadaPrevia: anterior ? anterior.llegada : 0,
    alCambiar(f) { oyentes.push(f); if (ultima) f(ultima); },
    alCerrarse(f) { alCerrar = f; },
    /* Aviso corto de este jugador para los demás (les llega en su próxima lectura, en s.ev). Falla en silencio: devuelve si salió */
    async evento(txt) { if (fuera || !ultima || ultima.estado !== 'jugando') return false; try { await conLimite(Store.saveSalaCampo('ev/' + yo.id, txt), 5000); return true; } catch (err) { return false; } },
    /* f(jugadores, yo) al terminar la carrera o cerrarse la sala, también si este jugador ya había acabado (mientras use seguir) */
    alPodio(f) { alPodio = f; },
    /* siempre: espera(ms) que no se frena con la pestaña oculta, para los juegos que siguen corriendo sin verse */
    mover(f, siempre) { leerPos = f; vuelta(siempre); },
    /* Al acabar la partida: último envío y lugar en la sala. Con límite de tiempo: no puede demorar la pantalla final */
    async terminar() {
      if (fuera) return ultima;
      /* Tras TERMINAR ya no se mandan posiciones, pero sí que este jugador llegó al final (para el aviso de cierre) */
      /* con la posición congelada: el podio ya proyectado no cambia porque alguien termine después */
      if (acabada) { fuera = true; try { await conLimite(enviar(Object.assign({}, decodificar(ultimoTxt), { fin: true })), 5000); } catch (err) {} return ultima; }
      fuera = true;
      try { return await conLimite((async () => { if (enVuelo) await enVuelo.catch(() => {}); await enviar({ fin: true }); if (!(await mirar())) return null; if (ultima.estado === 'fin') darPodio(); return ultima; })(), 5000); } catch (err) { return null; }
    },
    /* Después de terminar(): sigue mirando para que el puesto de la pantalla final no quede viejo. f(sala) en cada cambio y
       f(null) si el docente la cierra. Se detiene con el podio, con el cierre, o cuando sigue() dice que ya no hace falta. */
    async seguir(f, sigue = () => true) {
      let avisada = false;
      while (!cerrada) {
        await dormir(4000); if (!sigue()) return;
        try {
          if (!(await mirar())) { f(null); darPodio(true); return; }
          f(ultima); if (ultima.estado === 'fin') { darPodio(); return; }
          /* El último envío pudo perderse sin internet: se repite hasta que la sala lo tenga */
          if (!(ultima.yo && ultima.yo.fin) && !avisada) { avisada = true; await enviar({ fin: true }).catch(() => { avisada = false; }); }
        } catch (err) {}
      }
    }
  };
}

/* Juega por su cuenta (sin puesto ni compañeros), pero si el docente cierra la sala también se detiene.
   Con id null no se sabe aún si hay sala: al volver la red se averigua. Misma forma que la sala completa. */
function soloCierre(id, para) {
  let alCerrar = null, parar = () => {}, on = true;
  const vigilar = () => { parar = vigilarCierre(id, () => { if (on && alCerrar) alCerrar(); }); };
  return {
    get id() { return id; }, solo: true, salida: false, yoId: '', llegadaPrevia: 0,
    alCambiar() {}, alPodio() {}, alCerrarse(f) { alCerrar = f; },
    mover() {
      if (id) return vigilar();
      (async () => { while (on) { await dormir(5000); if (!on) return; try { const v = await conLimite(Store.getSala()); if (!salaPara(v, para, ['espera', 'jugando', 'fin'])) return; id = v.id; if (on) vigilar(); return; } catch (err) {} } })();
    },
    async terminar() { on = false; parar(); return null; },
    async seguir() {}
  };
}

/* Para quien ya entregó y sigue en un modo libre: avisa cuando el docente cierra la sala. Devuelve cómo dejar de mirar */
export function vigilarCierre(id, f) {
  let on = true;
  (async () => { while (on) { try { const v = await conLimite(Store.getSalaId()); if (on && v !== id) { on = false; f(); } } catch (err) {} if (on) await dormir(5000); } })();
  return () => { on = false; };
}

/* Pantalla de sala cerrada. El avance ya está guardado: si vuelve a entrar, continúa donde iba */
export function avisoCerrada(texto) {
  const ov = document.createElement('div'); ov.className = 'ev-overlay sala-cerrada'; ov.setAttribute('role', 'alertdialog'); ov.setAttribute('aria-modal', 'true');
  ov.innerHTML = '<div class="ev-card"><h2>LA SALA SE CERRÓ</h2><p></p><div class="ev-row"><button class="ev-btn azul" type="button">VOLVER AL INICIO</button></div></div>';
  ov.querySelector('p').textContent = texto; ov.querySelector('button').addEventListener('click', () => location.reload());
  document.body.append(ov); ov.querySelector('button').focus();
}

/* Salida a la hora común: todos los equipos dicen 3 · 2 · 1 en el mismo instante. Quien se entera tarde entra de una vez */
export async function salidaComun(sala, al = () => {}) {
  const falta = () => sala.inicio - sala.hora(); if (falta() < 300) return;
  const d = document.createElement('div'); d.className = 'sala-cuenta'; d.setAttribute('aria-live', 'assertive'); document.body.append(d);
  let antes = '';
  while (falta() > 0) { const n = Math.ceil(falta() / 1000), x = n > 3 ? 'listos' : String(n); if (x !== antes) { antes = x; d.innerHTML = n > 3 ? '<b class="listos">¿LISTOS?</b>' : '<b>' + x + '</b>'; if (n <= 3) al(x); } await dormir(30); }
  d.innerHTML = '<b>¡YA!</b>'; al('ya'); setTimeout(() => d.remove(), 700);
}
/* 3 · 2 · 1 en cada equipo, al enterarse de la salida */
export async function cuentaAtras(al = () => {}) {
  const d = document.createElement('div'); d.className = 'sala-cuenta'; d.setAttribute('aria-live', 'assertive'); document.body.append(d);
  for (const x of ['3', '2', '1']) { d.innerHTML = '<b>' + x + '</b>'; al(x); await dormir(900); }
  d.innerHTML = '<b>¡YA!</b>'; al('ya'); setTimeout(() => d.remove(), 700);
}
