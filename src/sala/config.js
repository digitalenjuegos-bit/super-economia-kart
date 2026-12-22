/* Sala en línea del kart. sala.js, sala-hud.js, sala-docente.js, clave.js y base.css son COPIA EXACTA de
   ~/Desktop/base-juegos-economia/base: no editarlos aquí. Los demás archivos de esta carpeta los conectan con el kart. */
export { FIREBASE_DB_URL, FIREBASE_ROOT, TEACHER_KEY_HASH } from '../config.js';
export const SESSION_KEY = 'kart_docente_sesion';
export const JUEGO = { id: 'super-economia-kart', titulo: 'Super Economía Kart', palabraJugador: 'piloto', palabraJugadores: 'pilotos', sala: { reloj: true,
  /* lugar = pista (0…), dx = segundos conduciendo, dy = portales respondidos (los manda posicionSala en app.js) */
  unidad: ' pts', rotulo: 'En tu curso vas',
  valor: j => Math.floor(j.prog * 100) + ' %',
  detalle: j => 'Pista ' + (j.lugar + 1) + ' · ' + j.dy + (j.dy === 1 ? ' portal' : ' portales'),
  regla: 'Durante la carrera se ordena por quién va más adelante. El reloj es el mismo para todos y no se detiene, ni al leer las preguntas ni al cambiar de ventana: gana quien llega primero a la meta.',
  ayudaCierre: ': en el panel docente, INTENTOS EN CURSO, puedes DEJAR TERMINAR o CALIFICAR COMO ESTÁ' } };   /* 1000 puntos por pista recorrida */
