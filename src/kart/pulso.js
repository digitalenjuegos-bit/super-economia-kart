/* Pulso que sigue latiendo con la pestaña oculta. El navegador detiene el dibujo y frena los temporizadores de las
   ventanas que no se ven (hasta 1 vez por minuto); un Worker no se frena. Lo usa la carrera en línea, que no se detiene. */
const oyentes = new Set(); let encendido = false;
const latir = () => oyentes.forEach(f => { try { f(); } catch (e) { console.warn('[pulso]', e); } });
function encender() {
  if (encendido) return; encendido = true;
  try { const w = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),200)'], { type: 'text/javascript' }))); w.onmessage = latir; w.onerror = () => { w.terminate(); setInterval(latir, 200); }; }
  catch (e) { setInterval(latir, 200); }
}
/* devuelve cómo dejar de escuchar */
export function cadaPulso(f) { encender(); oyentes.add(f); return () => oyentes.delete(f); }
export const dormirOculto = ms => new Promise(r => { const t = performance.now(), fin = cadaPulso(() => { if (performance.now() - t >= ms) { fin(); r(); } }); });
