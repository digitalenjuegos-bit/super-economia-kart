/* Salas olvidadas: si el docente no cierra la sala, se cierra sola cuando se acaba el tiempo de la clase (candado de 45 minutos).
   - Con la página del docente abierta la cierra ella, GRACIA después de la hora (sala-docente.js), con podio y tarjeta de notas.
   - Si esa página ya no está, la borra cualquier página del juego que esté abierta o se abra después (cuidarSala).
   Nunca toca notas ni avances: lo respondido sigue en INTENTOS EN CURSO. Mismo archivo en la base y en src/sala del kart. */
import * as Store from './store.js';
import { ahora } from './candado.js';

export const GRACIA = 180000;                       /* tras la hora de cierre: tiempo para que el docente renueve o cierre a mano */
const DE_OTROS = GRACIA + 120000, VIEJA = 600000;   /* las demás páginas esperan más, para que el podio alcance a verse */
/* ¿La clase de esta sala ya terminó? viva null = solo quedó el podio guardado */
export function vencida(viva, estado, t, margen = DE_OTROS) {
  if (!estado) return false; const callada = !viva || Math.abs(t - Number(viva.latido || 0)) > VIEJA;
  if (Store.estaActivo(estado, t)) return !!viva && callada && !!viva.sorteo && !!estado.sorteo && viva.sorteo !== estado.sorteo;   /* el juego se activó de nuevo para otra clase */
  return estado.activo && estado.hasta ? t - estado.hasta > margen : callada && !!viva;   /* desactivado a mano: además, que el docente ya no dé señal */
}
/* Borra la sala si quedó olvidada. Devuelve la sala que borró, o null */
export async function cerrarOlvidada() {
  const viva = await Store.getSala(), cierre = viva && viva.id ? null : await Store.getSalaCierre(); if (!(viva && viva.id) && !cierre) return null;
  const estado = await Store.getEstado(); if (!vencida(viva, estado, ahora())) return null;
  if (viva && viva.id && (await Store.getSalaId()) !== viva.id) return null;   /* el docente acaba de abrir otra */
  await Store.cerrarSala(null); return viva || null;
}
/* Al abrir la página y cada pocos minutos. Sin red no pasa nada: se intenta en la vuelta siguiente */
export function cuidarSala() {
  const mirar = () => cerrarOlvidada().catch(() => {}); setTimeout(mirar, 3000 + Math.random() * 3000); setInterval(mirar, 240000 + Math.random() * 60000);
}
