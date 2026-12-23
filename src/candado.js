/* ══════════════════════════════════════════════════════════════════════════
   Candado de clase: ningún juego queda abierto más de 45 minutos.
   - Toda activación tiene hora de cierre (ahora + MINUTOS). Sin hora de cierre, o sin dato, el juego está CERRADO.
   - Al llegar la hora, o si el docente lo desactiva, también se detiene a quien está jugando (vigilar).
   Este archivo es el mismo en la base y en el kart (src/candado.js): cambiarlo en los dos.
   ══════════════════════════════════════════════════════════════════════════ */
export const MINUTOS = 45;
const CADA = 20000;   /* cada cuánto se pregunta si el docente cerró o renovó el tiempo */

/* Hora confiable: la del servidor de la página, porque los equipos del colegio suelen tener mal el reloj.
   Se toma la mayor de dos cuentas: atrasar el reloj del equipo no alarga la partida, y suspenderlo tampoco. */
const mono = () => performance.now();
let desfase = 0, base = Date.now(), marca = mono(), pedido = null;
export const ahora = () => Math.max(Date.now() + desfase, base + (mono() - marca));
export function ajustarHora() {
  return pedido || (pedido = (async () => {
    try {
      const r = await fetch(location.pathname + '?hora=' + Date.now(), { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout ? AbortSignal.timeout(4000) : undefined });
      const t = Date.parse(r.headers.get('date') || ''); if (!(t > 0)) return;
      desfase = Math.abs(t - Date.now()) < 3000 ? 0 : t - Date.now(); base = Date.now() + desfase; marca = mono();
    } catch (e) { pedido = null; }   /* sin red: se usa el reloj del equipo y se vuelve a intentar */
  })());
}

export const leerEstado = v => ({ activo: !!v && v.activo !== false, hasta: v && Number(v.hasta) > 0 ? Number(v.hasta) : null, sorteo: String((v && v.sorteo) || ''), configurado: !!v });
export const estaActivo = (e, t = ahora()) => !!e && !!e.activo && Number(e.hasta) > t;
export const nuevoEstado = (activo, t = ahora(), sorteo = nuevoSorteo()) => ({ activo: !!activo, hasta: activo ? Math.round(t + MINUTOS * 60000) : null, sorteo });
/* Sorteo de preguntas: un valor al azar por clase. Cambia al activar el juego o abrir una sala; renovar los 45 minutos lo conserva.
   Es común a todos para que los vecinos de lista no compartan preguntas (repartir en intentos.js). */
export const nuevoSorteo = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/* Acompaña una partida: avisa a los 5 y al minuto del final, y llama a alCerrar una sola vez.
   leer() devuelve el estado (o lanza error sin red: entonces manda la última hora conocida). */
export function vigilar({ leer, alCerrar, avisar = () => {} }) {
  let on = true, hasta = ahora() + MINUTOS * 60000, conocido = false, ultima = 0, leyendo = false, avisado = 9;
  const parar = () => { on = false; clearInterval(reloj); document.removeEventListener('visibilitychange', paso); };
  const cerrar = () => { if (!on) return; parar(); alCerrar(); };
  async function revisar() {
    if (leyendo) return; leyendo = true; ultima = mono();
    try { const e = await leer(); if (!on) return; if (!estaActivo(e)) return cerrar(); if (e.hasta !== hasta) { hasta = e.hasta; avisado = 9; } conocido = true; } catch (err) {}
    finally { leyendo = false; }
  }
  async function paso() {
    if (!on) return;
    const falta = hasta - ahora();
    if (falta <= 0) {   /* por si el docente acaba de renovar el tiempo, se mira una vez más, sin esperar más de 5 s */
      if (!paso.fin) { paso.fin = true; await Promise.race([revisar(), new Promise(r => setTimeout(r, 5000))]); paso.fin = false; if (on && hasta - ahora() <= 0) cerrar(); }
      return;
    }
    if (conocido) { const m = falta <= 60000 ? 1 : falta <= 300000 ? 5 : 9; if (m < avisado) { avisado = m; avisar(m === 1 ? 'Queda menos de 1 minuto: el juego se cerrará solo y tu avance se guardará.' : 'Quedan menos de 5 minutos de juego.'); } }
    if (mono() - ultima > CADA) revisar();
  }
  const reloj = setInterval(paso, 1000); document.addEventListener('visibilitychange', paso);
  ajustarHora().then(() => { if (!conocido) hasta = ahora() + MINUTOS * 60000; revisar(); });
  return parar;
}

/* Pantalla que tapa el juego cuando se acaba el tiempo */
export function avisoTiempo(hechas, total) {
  const ov = document.createElement('div'); ov.className = 'ev-overlay sala-cerrada'; ov.setAttribute('role', 'alertdialog'); ov.setAttribute('aria-modal', 'true');
  ov.innerHTML = '<div class="ev-card"><h2>EL JUEGO SE CERRÓ</h2><p></p><div class="ev-row"><button class="ev-btn azul" type="button">VOLVER AL INICIO</button></div></div>';
  ov.querySelector('p').textContent = 'Terminó el tiempo de juego de la clase. Tu avance quedó guardado: respondiste ' + hechas + ' de ' + total + ' preguntas. Todavía no tienes nota: cuando tu docente vuelva a activar el juego, entra con tu nombre y continúas donde ibas.';
  ov.querySelector('button').addEventListener('click', () => location.reload());
  document.body.append(ov); ov.querySelector('button').focus();
}
