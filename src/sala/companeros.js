/* Compañeros de sala dentro de la carrera: dónde van en el minimapa, quién va delante y detrás, y a quién se acaba de pasar.
   Solo adorno: no toca la carrera ni la nota. */
const primero = n => String(n).split(/\s+/)[0];
const MARGEN = 8, DURA = 4000;                  /* puntos de ventaja para contar un adelantamiento (1000 = una pista) · ms del aviso */
export const COLORES = ['#ffd23f', '#ff7ab8', '#7cf2a8', '#ffa14a', '#c9a2ff', '#8be0ff'];

export function crearCompaneros(sala, chip) {
  const m = new Map(), linea = document.createElement('p'); linea.className = 'sala-cerca'; chip.append(linea);
  let yo = null, orden = new Map(), aviso = '', hasta = 0;
  const cerca = () => {
    const l = [...m.values()].filter(x => !x.llego && x.activo), del = l.filter(x => x.puntos > yo.puntos).sort((a, b) => a.puntos - b.puntos)[0], atr = l.filter(x => x.puntos < yo.puntos).sort((a, b) => b.puntos - a.puntos)[0];
    return [del && '▲ ' + del.nombre, atr && '▼ ' + atr.nombre].filter(Boolean).join('   ');
  };
  const pintar = () => { const ok = performance.now() < hasta; linea.textContent = ok ? aviso : yo ? cerca() : ''; linea.classList.toggle('paso', ok); };
  sala.alCambiar(s => {
    if (!s || !s.yo || s.estado === 'fin') { m.clear(); orden.clear(); yo = null; pintar(); return; }
    const t = performance.now(), vistos = new Set(), pase = [], mePasan = []; yo = s.yo;
    s.jugadores.forEach((j, i) => {
      if (j.id === yo.id) return; vistos.add(j.id);
      const v = m.get(j.id), dt = v ? (t - v.t) / 1000 : 0, igual = v && v.seq === j.seq;
      let h = 0; for (const x of j.id) h = (h * 31 + x.charCodeAt(0)) % 997;
      const x = igual ? Object.assign(v, { activo: j.activo }) : { nombre: j.nombre, ini: primero(j.nombre).slice(0, 2).toUpperCase(), color: COLORES[h % COLORES.length], lugar: j.lugar, puntos: j.puntos, activo: j.activo, llego: j.llegada > 0, seq: j.seq, t,
        vel: v && v.lugar === j.lugar && dt > 0.5 ? Math.max(0, Math.min(30, (j.puntos - v.puntos) / dt)) : 0 };
      m.set(j.id, x);
      const d = yo.puntos - j.puntos, antes = orden.get(j.id), ahora = d > MARGEN ? 1 : d < -MARGEN ? -1 : antes || 0;
      if (antes && ahora !== antes && !x.llego && !(yo.llegada > 0) && j.activo) (ahora > 0 ? pase : mePasan).push(j); orden.set(j.id, ahora);
    });
    [...m.keys()].forEach(k => { if (!vistos.has(k)) { m.delete(k); orden.delete(k); } });
    const texto = (l, uno, varios) => l.length === 1 ? uno(primero(l[0].nombre)) : varios(primero(l[0].nombre), l.length - 1);
    if (pase.length) aviso = texto(pase, a => '¡Pasaste a ' + a + '!', (a, n) => '¡Pasaste a ' + a + ' y ' + n + ' más!');
    else if (mePasan.length) aviso = texto(mePasan, a => a + ' te pasó', (a, n) => a + ' y ' + n + ' más te pasaron');
    if (pase.length || mePasan.length) { hasta = t + DURA; setTimeout(pintar, DURA + 50); }
    pintar();
  });
  /* Los de la misma pista, con su parte recorrida estimada entre lectura y lectura (como mucho 3 s). Primero los más cercanos */
  return { enPista(lugar) {
    const t = performance.now(), mio = yo ? yo.puntos : 0;
    return [...m.values()].filter(x => x.lugar === lugar && x.activo && !x.llego).sort((a, b) => Math.abs(a.puntos - mio) - Math.abs(b.puntos - mio)).slice(0, 8)
      .map(x => ({ ini: x.ini, color: x.color, parte: Math.max(0, Math.min(0.999, (x.puntos + x.vel * Math.min(3, (t - x.t) / 1000)) / 1000 - lugar)) }));
  } };
}
