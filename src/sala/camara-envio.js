/* Cámara del docente, lado del estudiante. Mientras el docente lo mira desde la sala, este equipo manda dónde van los karts
   de su pista (5 veces por segundo, en un envío cada segundo). Si nadie lo mira no manda nada.
   Solo adorno: nunca lleva preguntas ni respuestas, y un fallo de red se ignora.
     viva/mira  = "<jid>|<contador>"   lo escribe el docente; el contador cambia mientras su cámara sigue abierta
     sala/vista = '{"id","n","fase","pista","puesto","piloto","m":[[t, giro, volante, derrape, avance, lado, …×8], …]}' */
import { alMirar, saveVista } from './store.js';
import { atender } from './en-vivo-envio.js';   /* TODOS: imagen chica cuando el docente ve a todos */
import { cadaPulso, dormirOculto } from '../kart/pulso.js';
const OLVIDO = 20000, ENVIO = 1000, GUARDA = 2600;

export function transmitirCamara(yoId, estado) {
  let mira = '', visto = 0, activa = false, seq = 0;
  const vigente = () => mira.split('|')[0] === yoId && performance.now() - visto < OLVIDO;
  alMirar(v => { v = String(v || ''); if (v !== mira) { mira = v; visto = performance.now(); } if (vigente() && !activa) emitir(); atender(v.startsWith('*|') ? v : '', yoId, () => { try { return estado().fase === 'lee'; } catch (x) { return false; } }); });
  async function emitir() {
    activa = true; let l = [], clave = '', ult = null;
    const quitar = cadaPulso(() => {
      try {
        const e = ult = estado(), c = [e.pista, e.puesto, e.piloto].join(); if (!e.karts) return;
        const t = Math.round(performance.now()); if (c !== clave) { clave = c; l = []; }
        const k = e.karts; l.push([t, k.g, k.v, k.d, ...k.r.flat()]); while (l.length && l[0][0] < t - GUARDA) l.shift();
      } catch (x) { ult = null; }
    });
    try {
      while (vigente()) {
        await dormirOculto(ENVIO); if (!ult || !vigente()) continue;
        const { karts, ...e } = ult;
        try { await saveVista(JSON.stringify(Object.assign({ id: yoId, n: ++seq }, e, { m: karts ? l : [] }))); } catch (x) { await dormirOculto(2000); }
        if (e.fase === 'fin') break;
      }
    } finally { quitar(); activa = false; if (ult && ult.fase === 'fin') mira = ''; }
  }
}
