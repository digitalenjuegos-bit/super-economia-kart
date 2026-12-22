/* Sala en línea dentro del juego: recuadro con el lugar y los primeros, y tarjeta para la pantalla final.
     const hud = tableroSala(sala, { alTerminar: s => avisar(textoFin(s)) });  …  hud.quitar();  tarjetaSala(s)
   Solo adorno: no lee ni cambia la nota. */
import { JUEGO } from './config.js';
const el = (tag, cls, t) => { const e = document.createElement(tag); if (cls) e.className = cls; if (t != null) e.textContent = t; return e; };
/* JUEGO.sala.valor(j): cómo se lee el avance en este juego (si no, puntos + unidad). JUEGO.sala.rotulo: título del recuadro */
export const valor = j => JUEGO.sala && JUEGO.sala.valor ? JUEGO.sala.valor(j) : j.puntos + ((JUEGO.sala && JUEGO.sala.unidad) || '');

/* Reloj de la competencia, el mismo en todas las pantallas: corre desde la salida y no se detiene aunque alguien pause o
   cambie de ventana. Solo en juegos con JUEGO.sala.reloj: 'visible'. Devuelve cómo pararlo */
export function relojSala(sala, e) {
  e.hidden = true; if (!JUEGO.sala || JUEGO.sala.reloj !== 'visible' || !sala || !sala.hora) return () => {};
  const ver = () => { const s = Math.max(0, Math.floor((sala.hora() - sala.inicio) / 1000)); e.hidden = false; e.textContent = '⏱ ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  ver(); const h = setInterval(ver, 250); sala.alCambiar(s => { if (s && s.estado === 'fin') clearInterval(h); });
  return () => clearInterval(h);
}

export function tableroSala(sala, { alTerminar } = {}) {
  const caja = el('div', 'sala-chip'), lugar = el('b'), tiempo = el('time', 'sala-tiempo'), ol = el('ol'); caja.append(lugar, tiempo, ol); caja.hidden = true; document.body.append(caja);
  let fin = null; const parar = relojSala(sala, tiempo);
  sala.alCambiar(s => {
    const js = s ? s.jugadores : [], yo = s && s.yo; caja.hidden = js.length < 2; if (!s) return;
    lugar.textContent = yo ? '👥 ' + ((JUEGO.sala && JUEGO.sala.rotulo) || 'Vas') + ' ' + yo.pos + '.º de ' + js.length : '👥 ' + js.length + ' en la sala';
    const ver = js.slice(0, 3); if (yo && !ver.includes(yo)) ver.push(yo);
    ol.textContent = ''; ver.forEach(j => { const li = el('li', j === yo ? 'yo' : null); li.append(el('span', null, j.pos + '. ' + j.nombre), el('em', null, j.llegada > 0 ? '🏁' : valor(j))); ol.append(li); });
    if (s.estado === 'fin' && !fin) { fin = s; if (alTerminar) alTerminar(s); }
  });
  return { caja, get fin() { return fin; }, quitar() { parar(); caja.remove(); } };
}
export const textoFin = s => (s.yo && s.jugadores.length > 1 ? 'La competencia terminó: quedaste ' + s.yo.pos + '.º de ' + s.jugadores.length + '. ' : 'La competencia terminó. ') + 'Sigue a tu ritmo: tu nota depende de tus respuestas.';
export const textoCerrada = (hechas, total) => 'Tu docente cerró la sala. Tu avance quedó guardado: respondiste ' + hechas + ' de ' + total + ' preguntas. Todavía no tienes nota; si tu docente te lo indica, vuelve a entrar con tu nombre y continúas donde ibas.';
/* Tarjeta de la pantalla final. Con la sala como segundo dato se mantiene al día: quien termina primero en su equipo
   puede perder el puesto después, y al final ve el podio. */
export function tarjetaSala(s, sala) {
  if (!sala && (!s || !s.yo || s.jugadores.length < 2)) return null;
  const t = el('div', 'ev-card sala-fin'); let ultima = null;
  const pintar = x => {
    const cierre = !x; if (x) ultima = x; const u = ultima;
    t.hidden = !u || !u.yo || u.jugadores.length < 2; if (t.hidden) return;
    const corren = u.jugadores.filter(j => !j.fin && !(j.llegada > 0) && j.activo).length, listo = u.estado === 'fin' || (!corren && cierre);
    t.textContent = '';
    t.append(el('h3', null, '👥 Tu sala' + (u.estado === 'fin' ? ' · Resultado final' : '')),
      el('p', null, (listo ? 'Quedaste ' : cierre ? 'La sala se cerró cuando ibas ' : 'Por ahora vas ') + u.yo.pos + '.º de ' + u.jugadores.length + (u.yo.llegada > 0 ? ': ¡llegaste a la meta!' : ', con ' + valor(u.yo) + '.')));
    if (!listo && !cierre && corren) t.append(el('p', null, (corren === 1 ? 'Todavía juega 1 compañero' : 'Todavía juegan ' + corren + ' compañeros') + ': tu puesto puede cambiar.'));
    if (listo) { const ol = el('ol', 'sala-top'); u.jugadores.slice(0, 3).forEach(j => ol.append(el('li', j === u.yo ? 'yo' : null, (['🥇', '🥈', '🥉'][j.pos - 1] || j.pos + '.') + ' ' + j.nombre))); t.append(ol); }
    t.append(el('p', null, 'La competencia es solo por diversión: tu nota depende únicamente de tus respuestas.'));
  };
  pintar(s);
  if (sala && sala.seguir && !(s && s.estado === 'fin')) sala.seguir(pintar, () => t.isConnected);
  return t;
}
