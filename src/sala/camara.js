/* Cámara del docente en la sala: ocupa el lugar del circuito y sigue al piloto elegido. Envuelve el dibujo del circuito, que es
   por donde la sala entrega los jugadores, para no tocar la sala común. El 3D vive en un marco aparte (camara.html) que solo
   existe mientras la cámara está abierta. Se enciende sola al empezar la carrera y en AUTO pasa de un piloto a otro. */
import { saveSalaCampo, getVista } from './store.js';
import { crearTodos } from './en-vivo-todos.js';
const LEER = 800, LATIDO = 6000, TURNO = 25000, $ = id => document.getElementById(id);

export function conCamara(mapa) {
  let js = [], monte = null, barra = null, caja = null, marco = null, yo = '', cont = 0, vuelta = 0, latido = 0, n = -1, cambio = 0, lista = false, auto = true, desde = 0, abierta = '';
  const todos = crearTodos(id => { auto = false; if (document.fullscreenElement) document.exitFullscreen(); mirar(id); });
  /* TODOS: en vez de la cámara 3D, una imagen chica de cada piloto (en-vivo-todos.js) */
  function dividir() { cerrar(); if (!todos.nodo.parentElement) { const d = document.createElement('div'); d.className = 'cam-caja cam-todos'; d.append(todos.nodo); monte.before(d); } todos.nodo.parentElement.hidden = false; monte.parentElement.classList.add('con-camara'); todos.pintar(js); todos.abrir(); pintarBarra(); }
  function juntar(avisa) { if (!todos.abierto) return; todos.cerrar(avisa); todos.nodo.parentElement.hidden = true; if (document.fullscreenElement) document.exitFullscreen(); monte.parentElement.classList.remove('con-camara'); pintarBarra(); }
  const sirven = () => js.filter(j => !(j.llegada > 0) && !j.fin), nombre = () => (js.find(j => j.id === yo) || {}).nombre || '';
  function montarBarra() {
    barra = document.createElement('div'); barra.className = 'cam-barra';
    barra.innerHTML = '<button class="ev-btn azul xs" type="button" data-c="ver">🎥 VER CÁMARA</button><span class="cam-elige" hidden><button class="ev-btn azul xs" type="button" data-c="-1" aria-label="Piloto anterior">◀</button><b></b><button class="ev-btn azul xs" type="button" data-c="1" aria-label="Piloto siguiente">▶</button><button class="ev-btn xs" type="button" data-c="auto"></button><button class="ev-btn gris xs" type="button" data-c="cerrar">VOLVER AL CIRCUITO</button></span><button class="ev-btn azul xs" type="button" data-c="todos"></button><button class="ev-btn azul xs" type="button" data-c="gran" hidden>AMPLIAR</button><small></small>';
    monte.parentElement.before(barra);
    barra.addEventListener('click', e => { const c = e.target.dataset.c; if (!c) return; if (c === 'auto') { auto = !auto; desde = performance.now(); return pintarBarra(); } if (c === 'todos') { if (todos.abierto) { juntar(); const l = sirven(); if (l.length) mirar(l[0].id); } else dividir(); return; } if (c === 'gran') { todos.nodo.parentElement.requestFullscreen().catch(() => {}); return; } if (c === 'ver') { const l = sirven(); if (l.length) mirar(l[0].id); } else if (c === 'cerrar') { juntar(); salir(); } else { auto = false; pasar(+c); } });
    setInterval(() => { if (caja && auto && performance.now() - desde > TURNO && sirven().length > 1) pasar(1); }, 1000);
    /* Las filas de la tabla están en el mismo orden que los jugadores */
    $('sTabla').addEventListener('click', e => { const li = e.target.closest('li'), j = li && js[[...$('sTabla').children].indexOf(li)]; if (j && !(j.llegada > 0) && !j.fin) { auto = false; mirar(j.id); } });
  }
  function pasar(d) { const l = sirven(); if (!l.length) return; const i = l.findIndex(j => j.id === yo); mirar(l[(i < 0 ? 0 : i + d + l.length) % l.length].id); }
  const avisar = t => { if (caja) { const p = caja.querySelector('p'); p.textContent = t; p.hidden = !t; } };
  const pedir = () => { latido = performance.now(); return saveSalaCampo('mira', yo ? yo + '|' + (++cont) : null).catch(() => {}); };
  function mirar(id) {
    if (!monte || !js.some(j => j.id === id)) return;
    juntar(false); yo = id; n = -1; cambio = desde = performance.now(); lista = false;
    if (!caja) {
      caja = document.createElement('div'); caja.className = 'cam-caja'; caja.innerHTML = '<iframe title="Cámara del piloto" tabindex="-1" src="' + new URL('./camara.html', import.meta.url).href + '"></iframe><div class="cam-nombre"></div><p></p>';
      marco = caja.querySelector('iframe'); monte.before(caja); monte.parentElement.classList.add('con-camara'); const v = ++vuelta; leer(v);
    }
    caja.classList.add('cambia'); avisar('Conectando con ' + nombre() + '…'); pedir(); pintarBarra();
  }
  function cerrar() {
    if (!caja) return; vuelta++; yo = ''; caja.remove(); caja = marco = null; monte.parentElement.classList.remove('con-camara'); pintarBarra();
  }
  const salir = () => { const estaba = !!caja; cerrar(); if (estaba) pedir(); };
  addEventListener('message', e => { if (marco && e.source === marco.contentWindow && e.data.camara === 'lista' && e.data.id === yo) { lista = true; caja.classList.remove('cambia'); } });
  async function leer(v) {
    while (v === vuelta) {
      if (performance.now() - latido > LATIDO) pedir();
      try {
        const x = JSON.parse((await getVista()) || 'null'); if (v !== vuelta) return;
        if (x && x.id === yo && x.n !== n) { n = x.n; cambio = performance.now(); if (x.m && x.m.length) marco.contentWindow.postMessage(x, location.origin); avisar(x.fase === 'lee' ? 'Leyendo una pregunta' : x.fase === 'entre' ? 'Preparando la siguiente pista' : x.fase === 'fin' ? 'Terminó su carrera' : lista ? '' : 'Conectando con ' + nombre() + '…'); }
        else if (performance.now() - cambio > 12000) avisar('Sin imagen de ' + nombre() + '. Puede que no tenga internet o deba recargar el juego.');
      } catch (e) { if (performance.now() - cambio > 12000) avisar('Sin conexión con la sala'); }
      await new Promise(r => setTimeout(r, LEER));
    }
  }
  function pintarBarra() {
    if (!barra) return; const hay = sirven().length > 0; barra.hidden = !caja && !hay && !todos.abierto; const T = todos.abierto;
    barra.querySelector('[data-c=ver]').hidden = !!caja || T; barra.querySelector('.cam-elige').hidden = !caja && !T; barra.querySelectorAll('.cam-elige > :not([data-c=cerrar])').forEach(b => { b.hidden = T; }); barra.querySelector('[data-c=gran]').hidden = !T; barra.querySelector('[data-c=todos]').textContent = T ? 'VER UNO' : 'TODOS'; barra.querySelector('b').textContent = nombre();
    const ba = barra.querySelector('[data-c=auto]'); ba.textContent = auto ? 'AUTO: SÍ' : 'AUTO: NO'; ba.classList.toggle('verde', auto); ba.classList.toggle('gris', !auto); ba.setAttribute('aria-pressed', auto);
    barra.querySelector('small').textContent = T ? 'Toca una pantalla para verla en grande' : caja ? 'También puedes pulsar un nombre de la tabla' : 'o pulsa un nombre de la tabla';
    if (caja) { const j = js.find(x => x.id === yo); caja.querySelector('.cam-nombre').textContent = j ? j.pos + '.º  ' + j.nombre : ''; }
    [...$('sTabla').children].forEach((li, i) => li.classList.toggle('en-camara', !!caja && !!js[i] && js[i].id === yo));
  }
  return {
    montar(c) { monte = c; mapa.montar(c); montarBarra(); },
    pintar(l, sala, tono) {
      js = l; mapa.pintar(l, sala, tono); if (todos.abierto) todos.pintar(l);
      if (sala.estado === 'fin') { juntar(false); salir(); barra.hidden = true; return; }
      /* una sola vez por carrera: si el docente vuelve al circuito, se respeta */
      if (sala.estado === 'jugando' && abierta !== sala.id && sirven().length) { abierta = sala.id; auto = true; if (!caja && !todos.abierto) mirar(sirven()[0].id); }
      if (caja && auto && !sirven().some(j => j.id === yo) && sirven().length) pasar(1);
      if (caja && !js.some(j => j.id === yo)) salir(); else setTimeout(pintarBarra);          /* la tabla se ordena después del mapa */
    },
    limpiar() { js = []; juntar(false); cerrar(); if (barra) barra.hidden = true; mapa.limpiar(); }          /* sala cerrada: no se escribe nada en ella */
  };
}
