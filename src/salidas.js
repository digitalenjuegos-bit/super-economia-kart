/* Salidas de la página durante la evaluación. Informa al docente; en clase no cambia la nota ni detiene nada.
   Cuenta como salida cambiar de pestaña, minimizar, pasar a otra ventana o cerrar la página.
   En las tareas, la segunda salida resta 1 punto (ver descuentoDe en intentos.js). Cuentan la página oculta (otra pestaña,
   minimizar, otra app) y usar otra ventana al lado del juego 3 s o más. Un clic breve fuera o cerrar la página no restan.
   { v: salidas que cuentan para el descuento, n: veces, ms: tiempo fuera, p: veces con una pregunta abierta, c: veces que cerró la página, l: últimas [{t, s, q, c, o, v, r}], f: fuera ahora {t, q} }
   o: 1 ocultó el juego, 0 usó otra ventana con el juego a la vista · v: 1 si contó · r: lo primero que respondió al volver {t, q, ok}
   Evidencia de las tareas: reg = horas en que aceptó las reglas · ent = [{t, v}] cuándo pulsó ENTENDIDO en cada aviso
   cop = [{t, q}] intentos de copiar texto (se bloquean y no restan) */
export const MINIMO = 1500;            /* un aviso del equipo que roba el foco un instante no cuenta */
export const VENTANA = 3000;            /* el juego sigue a la vista, pero se usa otra ventana (una IA al lado, por ejemplo) */
const GUARDAR = 20;
export const vacias = () => ({ v: 0, n: 0, ms: 0, p: 0, c: 0, l: [] });
export const leer = s => Object.assign(vacias(), s && typeof s === 'object' ? s : null, { l: Array.isArray(s && s.l) ? s.l.slice() : [] });
/* pregunta: número de la pregunta abierta, 0 si no había */
export function salir(s, ahora, pregunta, oculta) {
  const h = oculta ? { h: ahora } : null;
  return !s.f ? Object.assign({}, s, { f: Object.assign({ t: ahora, q: pregunta || 0 }, h) }) : h && !s.f.h ? Object.assign({}, s, { f: Object.assign({}, s.f, h) }) : s;
}
/* La página se ve otra vez, aunque todavía no tenga el foco: aquí se sabe si de verdad estuvo oculta */
export function mostrar(s, ahora) {
  if (!s.f || !s.f.h) return s; const { h, ...f } = s.f;
  return Object.assign({}, s, { f: ahora - h >= MINIMO ? Object.assign(f, { v: 1 }) : f });
}
/* cerro: volvió abriendo la página de nuevo; no se sabe cuánto estuvo fuera de verdad, así que no suma tiempo */
export function volver(s, ahora, cerro) {
  if (!s.f) return s;
  if (!cerro) s = mostrar(s, ahora);
  const { f, ...r } = s, ms = Math.max(0, ahora - f.t), va = f.v || (!cerro && ms >= VENTANA) ? 1 : 0;
  if (!cerro && ms < MINIMO) return r;
  return Object.assign(r, { v: (r.v || 0) + va, n: r.n + 1, ms: r.ms + (cerro ? 0 : ms), p: r.p + (f.q ? 1 : 0), c: r.c + (cerro ? 1 : 0),
    l: recortar(r.l.concat({ t: f.t, s: cerro ? 0 : Math.round(ms / 1000), q: f.q, c: cerro ? 1 : 0, o: f.v ? 1 : 0, v: va })) });
}
/* Si hay demasiadas, se olvidan primero las que no contaron */
function recortar(l) { while (l.length > GUARDAR) { const i = l.findIndex(e => !e.v); l.splice(i < 0 ? 2 : i, 1); } return l; }
export const reglas = (s, ahora) => Object.assign({}, s, { reg: (s.reg || []).concat(ahora).slice(0, 10) });
export const entendido = (s, ahora, v) => Object.assign({}, s, { ent: (s.ent || []).concat({ t: ahora, v }).slice(0, 4) });
export const copio = (s, ahora, q) => Object.assign({}, s, { cop: (s.cop || []).concat({ t: ahora, q: q || 0 }).slice(0, 15) });
/* Primera respuesta después de volver: se anota junto a esa salida */
export function respondio(s, ahora, q, ok) {
  const l = s.l || [], u = l[l.length - 1]; if (s.f || !u || u.c || u.r) return s;
  return Object.assign({}, s, { l: l.slice(0, -1).concat(Object.assign({}, u, { r: { t: ahora, q, ok: ok ? 1 : 0 } })) });
}
export const fmtFuera = ms => { const s = Math.round(ms / 1000); return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + String(s % 60).padStart(2, '0') + ' s'; };
/* Textos para el panel. null = nota anterior a este registro */
export function resumen(s) {
  if (!s) return null; const x = leer(s);
  return { n: x.n, texto: x.n ? x.n + (x.n === 1 ? ' vez' : ' veces') + (x.ms ? ' · ' + fmtFuera(x.ms) : '') : 'Ninguna', pregunta: x.p, cerro: x.c, fuera: x.f || null,
    lista: x.l.map(e => new Date(e.t).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' }) + ' · ' + (e.c ? 'cerró la página' : fmtFuera(e.s * 1000) + (e.o ? ' · ocultó el juego' : e.o === 0 ? ' · usó otra ventana' : '')) + (e.q ? ' · con la pregunta ' + e.q + ' abierta' : '')) };
}
/* Vigila la página. activa() = se está evaluando · pregunta() = número de la abierta · leer/poner = dónde vive el registro.
   La ventana puede seguir a la vista y no tener el foco (otra ventana al lado): por eso también se mira blur. */
export function vigilar({ activa, pregunta, tomar, poner, avisar, alCambiar, ahora = Date.now }) {
  const fuera = () => { if (!activa()) return; const s = tomar(), x = salir(s, ahora(), pregunta(), document.hidden); if (x === s) return; poner(x); avisar(); };
  const dentro = () => { if (document.hidden || !document.hasFocus() || !tomar().f) return; const v = tomar().v || 0; poner(volver(tomar(), ahora(), false)); avisar(); const y = tomar().v || 0; if (alCambiar && y > v && activa()) alCambiar(y); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) return fuera(); poner(mostrar(tomar(), ahora())); setTimeout(dentro, 60); });
  addEventListener('blur', () => setTimeout(() => { if (document.hidden || !document.hasFocus()) fuera(); }, 60));
  addEventListener('focus', dentro); addEventListener('pagehide', fuera); addEventListener('pointerdown', dentro, true); addEventListener('keydown', dentro, true);
}
