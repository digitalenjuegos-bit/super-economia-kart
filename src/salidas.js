/* Salidas de la página durante la evaluación. Informa al docente; en clase no cambia la nota ni detiene nada.
   Cuenta como salida cambiar de pestaña, minimizar, pasar a otra ventana o cerrar la página.
   En las tareas, el segundo cambio de pestaña resta 1 punto (ver descuentoDe en intentos.js). Solo cuenta la página oculta
   (otra pestaña, minimizar, otra app): un clic en la barra del navegador, otra ventana al lado o cerrar la página no restan.
   { v: cambios de pestaña, n: veces, ms: tiempo fuera, p: veces con una pregunta abierta, c: veces que cerró la página, l: últimas [{t, s, q, c}], f: fuera ahora {t, q} } */
export const MINIMO = 1500;            /* un aviso del equipo que roba el foco un instante no cuenta */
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
  const { f, ...r } = s, ms = Math.max(0, ahora - f.t);
  if (!cerro && ms < MINIMO) return r;
  return Object.assign(r, { v: (r.v || 0) + (f.v ? 1 : 0), n: r.n + 1, ms: r.ms + (cerro ? 0 : ms), p: r.p + (f.q ? 1 : 0), c: r.c + (cerro ? 1 : 0),
    l: r.l.concat({ t: f.t, s: cerro ? 0 : Math.round(ms / 1000), q: f.q, c: cerro ? 1 : 0 }).slice(-GUARDAR) });
}
export const fmtFuera = ms => { const s = Math.round(ms / 1000); return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + String(s % 60).padStart(2, '0') + ' s'; };
/* Textos para el panel. null = nota anterior a este registro */
export function resumen(s) {
  if (!s) return null; const x = leer(s);
  return { n: x.n, texto: x.n ? x.n + (x.n === 1 ? ' vez' : ' veces') + (x.ms ? ' · ' + fmtFuera(x.ms) : '') : 'Ninguna', pregunta: x.p, cerro: x.c, fuera: x.f || null,
    lista: x.l.map(e => new Date(e.t).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' }) + ' · ' + (e.c ? 'cerró la página' : fmtFuera(e.s * 1000)) + (e.q ? ' · con la pregunta ' + e.q + ' abierta' : '')) };
}
/* Vigila la página. activa() = se está evaluando · pregunta() = número de la abierta · leer/poner = dónde vive el registro.
   La ventana puede seguir a la vista y no tener el foco (otra ventana al lado): por eso también se mira blur. */
export function vigilar({ activa, pregunta, tomar, poner, avisar, alCambiar }) {
  const fuera = () => { if (!activa()) return; const s = tomar(), x = salir(s, Date.now(), pregunta(), document.hidden); if (x === s) return; poner(x); avisar(); };
  const dentro = () => { if (document.hidden || !document.hasFocus() || !tomar().f) return; const v = tomar().v || 0; poner(volver(tomar(), Date.now(), false)); avisar(); const y = tomar().v || 0; if (alCambiar && y > v && activa()) alCambiar(y); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) return fuera(); poner(mostrar(tomar(), Date.now())); setTimeout(dentro, 60); });
  addEventListener('blur', () => setTimeout(() => { if (document.hidden || !document.hasFocus()) fuera(); }, 60));
  addEventListener('focus', dentro); addEventListener('pagehide', fuera); addEventListener('pointerdown', dentro, true); addEventListener('keydown', dentro, true);
}
