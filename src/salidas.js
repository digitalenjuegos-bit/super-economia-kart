/* Salidas de la página durante la evaluación. Solo informa al docente: no cambia la nota ni detiene nada.
   Cuenta como salida cambiar de pestaña, minimizar, pasar a otra ventana o cerrar la página.
   { n: veces, ms: tiempo fuera, p: veces con una pregunta abierta, c: veces que cerró la página, l: últimas [{t, s, q, c}], f: fuera ahora {t, q} } */
export const MINIMO = 1500;            /* un aviso del equipo que roba el foco un instante no cuenta */
const GUARDAR = 20;
export const vacias = () => ({ n: 0, ms: 0, p: 0, c: 0, l: [] });
export const leer = s => Object.assign(vacias(), s && typeof s === 'object' ? s : null, { l: Array.isArray(s && s.l) ? s.l.slice() : [] });
/* pregunta: número de la pregunta abierta, 0 si no había */
export function salir(s, ahora, pregunta) { return s.f ? s : Object.assign({}, s, { f: { t: ahora, q: pregunta || 0 } }); }
/* cerro: volvió abriendo la página de nuevo; no se sabe cuánto estuvo fuera de verdad, así que no suma tiempo */
export function volver(s, ahora, cerro) {
  if (!s.f) return s;
  const { f, ...r } = s, ms = Math.max(0, ahora - f.t);
  if (!cerro && ms < MINIMO) return r;
  return Object.assign(r, { n: r.n + 1, ms: r.ms + (cerro ? 0 : ms), p: r.p + (f.q ? 1 : 0), c: r.c + (cerro ? 1 : 0),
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
export function vigilar({ activa, pregunta, tomar, poner, avisar }) {
  const fuera = () => { if (!activa() || tomar().f) return; poner(salir(tomar(), Date.now(), pregunta())); avisar(); };
  const dentro = () => { if (document.hidden || !document.hasFocus() || !tomar().f) return; poner(volver(tomar(), Date.now(), false)); avisar(); };
  document.addEventListener('visibilitychange', () => document.hidden ? fuera() : setTimeout(dentro, 60));
  addEventListener('blur', () => setTimeout(() => { if (document.hidden || !document.hasFocus()) fuera(); }, 60));
  addEventListener('focus', dentro); addEventListener('pagehide', fuera); addEventListener('pointerdown', dentro, true); addEventListener('keydown', dentro, true);
}
