/* Sala en línea dentro del juego: recuadro con el lugar y los primeros, y tarjeta para la pantalla final.
     const hud = tableroSala(sala, { alTerminar: s => avisar(textoFin(s)) });  …  hud.quitar();  tarjetaSala(s)
   Solo adorno: no lee ni cambia la nota. */
import { JUEGO } from './config.js';
const el = (tag, cls, t) => { const e = document.createElement(tag); if (cls) e.className = cls; if (t != null) e.textContent = t; return e; };
const valor = j => j.puntos + ((JUEGO.sala && JUEGO.sala.unidad) || '');

export function tableroSala(sala, { alTerminar } = {}) {
  const caja = el('div', 'sala-chip'), lugar = el('b'), ol = el('ol'); caja.append(lugar, ol); caja.hidden = true; document.body.append(caja);
  let fin = null;
  sala.alCambiar(s => {
    const js = s ? s.jugadores : [], yo = s && s.yo; caja.hidden = js.length < 2; if (!s) return;
    lugar.textContent = yo ? '👥 Vas ' + yo.pos + '.º de ' + js.length : '👥 ' + js.length + ' en la sala';
    const ver = js.slice(0, 3); if (yo && !ver.includes(yo)) ver.push(yo);
    ol.textContent = ''; ver.forEach(j => { const li = el('li', j === yo ? 'yo' : null); li.append(el('span', null, j.pos + '. ' + j.nombre), el('em', null, j.llegada > 0 ? '🏁' : valor(j))); ol.append(li); });
    if (s.estado === 'fin' && !fin) { fin = s; if (alTerminar) alTerminar(s); }
  });
  return { caja, get fin() { return fin; }, quitar() { caja.remove(); } };
}
export const textoFin = s => (s.yo && s.jugadores.length > 1 ? 'La competencia terminó: quedaste ' + s.yo.pos + '.º de ' + s.jugadores.length + '. ' : 'La competencia terminó. ') + 'Sigue a tu ritmo: tu nota depende de tus respuestas.';
export const textoCerrada = (hechas, total) => 'Tu docente cerró la sala. Tu avance quedó guardado: respondiste ' + hechas + ' de ' + total + ' preguntas. Todavía no tienes nota; si tu docente te lo indica, vuelve a entrar con tu nombre y continúas donde ibas.';
export function tarjetaSala(s) {
  if (!s || !s.yo || s.jugadores.length < 2) return null;
  const t = el('div', 'ev-card sala-fin');
  t.append(el('h3', null, '👥 Tu sala'), el('p', null, (s.estado === 'fin' ? 'Quedaste ' : 'Por ahora vas ') + s.yo.pos + '.º de ' + s.jugadores.length + (s.yo.llegada > 0 ? ': ¡llegaste a la meta!' : ', con ' + valor(s.yo) + '.')),
    el('p', null, 'La competencia es solo por diversión: tu nota depende únicamente de tus respuestas.'));
  return t;
}
