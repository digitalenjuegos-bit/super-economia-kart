/* Botón TODOS de la pantalla en vivo: pantalla dividida con la partida de cada participante (en-vivo.js, y Desterrado y el kart con su propia pantalla).
   Mientras está abierta, sala/viva/mira = "*|contador|ancho|ms" y cada equipo manda una imagen pequeña a sala/vistas/<jid> (en-vivo-envio.js).
   Con más jugadores se piden más pequeñas y más espaciadas, para no cargar el internet del colegio. Nunca lleva preguntas ni respuestas. */
import { saveSalaCampo, oirVistas, borrarVistas } from './store.js';
const LATIDO = 7000, HUECO = 6, medida = n => n <= 4 ? [480, 1000] : n <= 9 ? [360, 1500] : n <= 16 ? [300, 2000] : [256, 2500];
/* elegir(id): se tocó una pantalla */
export function crearTodos(elegir) {
  const nodo = document.createElement('div'), T = new Map(); nodo.className = 'ev-todos'; nodo.hidden = true;
  let js = [], deja = null, reloj = 0, latido = 0, cont = Date.now() % 1e6, abierto = 0, pedido = '';
  const pon = (e, t) => { if (e.textContent !== t) e.textContent = t; }, talla = () => medida(js.length).join('|');
  nodo.addEventListener('click', e => { const b = e.target.closest('[data-id]'); if (b) elegir(b.dataset.id); });
  function acomodar() {
    const n = T.size, W = nodo.clientWidth - 12, H = nodo.clientHeight - 12; if (!n || W < 1 || H < 1) return; let c = 1, ancho = 0;
    for (let k = 1; k <= n; k++) { const f = Math.ceil(n / k), w = Math.min((W - HUECO * (k - 1)) / k, (H - HUECO * (f - 1)) / f * 16 / 9); if (w > ancho) { ancho = w; c = k; } }
    if (ancho < 120) { c = Math.max(2, Math.floor((W + HUECO) / 156)); ancho = (W - HUECO * (c - 1)) / c - 1; }          /* pantallas chicas: se desliza hacia abajo */
    ancho = Math.floor(ancho); nodo.style.gridTemplateColumns = `repeat(${c}, ${ancho}px)`; nodo.style.gridAutoRows = Math.floor(ancho * 9 / 16) + 'px'; nodo.style.setProperty('--letra', Math.max(10, Math.min(20, ancho / 13)) + 'px');
  }
  new ResizeObserver(acomodar).observe(nodo);
  const pedir = () => { latido = Date.now(); pedido = talla(); saveSalaCampo('mira', '*|' + (++cont) + '|' + pedido).catch(() => {}); };
  function llega(id, txt) {
    const t = T.get(id), a = String(txt || '').split('|'); if (!t || a.length !== 3 || !a[2].startsWith('data:image/jpeg;base64,')) return;
    const i = new Image(); i.onload = () => { const c = t.c; if (c.width !== i.width || c.height !== i.height) { c.width = i.width; c.height = i.height; } c.getContext('2d').drawImage(i, 0, 0); t.hora = Date.now(); t.fase = a[1]; rotular(); }; i.src = a[2];
  }
  function rotular() {
    const tope = medida(js.length)[1] * 3 + 5000;
    js.forEach(j => { const t = T.get(j.id); if (!t) return; const fin = j.fin || j.llegada > 0, viejo = Date.now() - (t.hora || abierto) > tope; pon(t.n, (j.pos ? j.pos + '.º ' : '') + j.nombre);
      pon(t.e, fin ? 'Ya terminó' : !j.activo ? 'Sin señal' : !t.hora ? (viejo ? 'Sin imagen' : 'Conectando…') : viejo ? 'Sin imagen' : t.fase === 'lee' ? 'Lee o responde' : ''); t.b.classList.toggle('vieja', !t.hora || viejo || !j.activo); t.b.setAttribute('aria-label', 'Ver en grande a ' + j.nombre + (t.e.textContent ? ': ' + t.e.textContent : '')); });
  }
  /* El lugar de cada pantalla no cambia con el ranking: va por nombre, para encontrar siempre a cada quien en el mismo sitio */
  function pintar(l) {
    js = l; const van = new Set(l.map(j => j.id)); let cambia = false; T.forEach((t, id) => { if (!van.has(id)) { t.b.remove(); T.delete(id); cambia = true; } });
    l.forEach(j => { if (T.has(j.id)) return; const b = document.createElement('button'); b.type = 'button'; b.dataset.id = j.id; b.innerHTML = '<canvas width="256" height="144"></canvas><span></span><em></em>'; T.set(j.id, { b, c: b.firstChild, n: b.children[1], e: b.lastChild, hora: 0, fase: '' }); cambia = true; });
    if (cambia) { nodo.append(...l.slice().sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')).map(j => T.get(j.id).b)); acomodar(); } rotular(); if (!nodo.hidden && pedido !== talla()) pedir();
  }
  return { nodo, pintar, get abierto() { return !nodo.hidden; },
    abrir() { if (!nodo.hidden) return; nodo.hidden = false; abierto = Date.now(); T.forEach(t => { t.hora = 0; }); if (!deja) deja = oirVistas(llega); pedir(); rotular(); acomodar(); reloj = setInterval(() => { if (!document.hidden && Date.now() - latido > LATIDO) pedir(); rotular(); }, 1000); },
    /* avisa = false: quien llama ya va a pedir otra imagen */
    cerrar(avisa = true) { if (nodo.hidden) return; nodo.hidden = true; clearInterval(reloj); if (deja) deja(); deja = null; if (avisa) saveSalaCampo('mira', '').catch(() => {}); this.limpiar(); },
    /* no queda guardada ninguna imagen, ni las que venían en camino */
    limpiar() { [3000, 9000].forEach(ms => setTimeout(() => { if (nodo.hidden) borrarVistas().catch(() => {}); }, ms)); } };
}
