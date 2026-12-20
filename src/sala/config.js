/* Sala en línea del kart. sala.js, sala-hud.js, sala-docente.js, clave.js y base.css son COPIA EXACTA de
   ~/Desktop/base-juegos-economia/base: no editarlos aquí. Los demás archivos de esta carpeta los conectan con el kart. */
export { FIREBASE_DB_URL, FIREBASE_ROOT, TEACHER_KEY_HASH } from '../config.js';
export const SESSION_KEY = 'kart_docente_sesion';
export const JUEGO = { id: 'super-economia-kart', titulo: 'Super Economía Kart', palabraJugador: 'piloto', palabraJugadores: 'pilotos', sala: { unidad: ' pts', ayudaCierre: ': en el panel docente, INTENTOS EN CURSO, puedes DEJAR TERMINAR o CALIFICAR COMO ESTÁ' } };   /* 1000 puntos por pista recorrida */
