/* Sala en línea del kart. sala.js, sala-hud.js, sala-docente.js, clave.js y base.css son COPIA EXACTA de
   ~/Desktop/base-juegos-economia/base: no editarlos aquí. Los demás archivos de esta carpeta los conectan con el kart. */
export { FIREBASE_DB_URL, FIREBASE_ROOT, TEACHER_KEY_HASH } from '../config.js';
export const SESSION_KEY = 'kart_docente_sesion';
export const JUEGO = { id: 'super-economia-kart', titulo: 'Super Economía Kart', palabraJugador: 'piloto', palabraJugadores: 'pilotos', sala: {
  /* lugar = pista (0…), dx = segundos de carrera, dy = portales respondidos (los manda posicionSala en app.js) */
  unidad: ' pts', rotulo: 'En tu curso vas',
  valor: j => Math.floor(j.prog * 100) + ' %',
  detalle: j => 'Pista ' + (j.lugar + 1) + ' · ' + j.dy + (j.dy === 1 ? ' portal' : ' portales') + ' · ' + Math.floor(j.dx / 60) + ':' + String(Math.floor(j.dx % 60)).padStart(2, '0'),
  regla: 'Durante la carrera se ordena por quién va más adelante. Entre quienes llegan a la meta gana el menor tiempo de carrera, y la pausa para leer cada pregunta no cuenta.',
  ayudaCierre: ': en el panel docente, INTENTOS EN CURSO, puedes DEJAR TERMINAR o CALIFICAR COMO ESTÁ' } };   /* 1000 puntos por pista recorrida */
