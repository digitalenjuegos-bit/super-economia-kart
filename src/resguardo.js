/* Papelera de notas y enlace a la libreta del curso. Es el mismo archivo en la base y en el kart.
   papelera/<juego>/<id> = { borrada, examen, filas: { <estudiante>: nota } } · juego = 'kart' o el id del juego.
   Antes de borrar una nota se copia aquí; si la copia falla, no se borra nada. La libreta la muestra, la restaura
   y elimina lo que tiene más de DIAS días. No guarda avances a medias, solo notas. */
export const DIAS = 30;
export async function aPapelera(fb, juego, examen, filas) {
  const l = Object.entries(filas || {}).filter(([, f]) => f && typeof f === 'object'); if (!l.length) return;
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  await fb('papelera/' + juego + '/' + id, 'PUT', { borrada: new Date().toISOString(), examen, filas: Object.fromEntries(l) });
}
/* La página vive en el repositorio del kart y sirve para todos los juegos. rel=opener: así conserva la clave ya escrita en esta pestaña */
export function enlazarLibreta(a, enKart) {
  if (!a) return; const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname), db = local && new URLSearchParams(location.search).get('db');
  a.href = (enKart ? 'src/libreta/' : local ? '/kart/src/libreta/' : '../super-economia-kart/src/libreta/') + (db ? '?db=' + encodeURIComponent(db) : ''); a.target = '_blank'; a.rel = 'opener';
}
