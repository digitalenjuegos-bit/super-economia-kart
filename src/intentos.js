/* ══════════════════════════════════════════════════════════════════════════
   Intentos: segundo intento promediado y avance guardado en el servidor.
   Este archivo es idéntico en la base y en el kart (src/intentos.js).

   Reglas (decididas por el docente, dic 2026):
   · Hay un solo intento. La carrera extra (segundo intento) la habilita el docente en el panel, estudiante por
     estudiante; el juego no se la menciona a nadie más. Trae preguntas que no salieron en la primera.
   · Si el segundo supera al primero, la nota final es el promedio; si no, queda la primera.
   · El ranking y el análisis por pregunta usan solo el primer intento.

   La fila de notas conserva el primer intento en sus campos de siempre (grade,
   score, answers…) y el segundo va aparte en `intento2`. La nota final nunca se
   guarda: siempre se calcula con notaFinal(fila).
   ══════════════════════════════════════════════════════════════════════════ */
export const NOTA_MINIMA = 7;

const r2 = n => Math.round(n * 100 + 1e-6) / 100;
/* Tareas: el segundo cambio de pestaña resta 1 punto, una sola vez por intento. grade guarda la nota por aciertos y
   descuento lo que se resta: así el docente puede quitarlo. En clase no hay descuento, aunque haya salidas. */
export const CAMBIOS_MAX = 2, RESTA = 1;
export const descuentoDe = (examId, salidas) => /(^|-)tarea-[a-z0-9]{6}$/.test(String(examId || '')) && salidas && Number(salidas.v) >= CAMBIOS_MAX ? RESTA : 0;
export const restado = f => Number(f && (f.descuento != null ? f.descuento : f.answers && f.answers.descuento)) || 0;
export const restar = (nota, d) => Math.max(0, r2(Number(nota || 0) - d));
export const conDescuento = f => restado(f) + restado(f && f.intento2) > 0;
/* Sala: 1 punto extra para todo el equipo que queda en primer lugar (JUEGO.sala.premio). Va en `premio`, aparte de la nota por aciertos; la nota nunca pasa de 10 */
export const PREMIO = 1;
export const premiado = f => (Number(f && f.premio) > 0 ? PREMIO : 0);
export const conPremio = f => premiado(f) + premiado(f && f.intento2) > 0;
const neta = f => { const n = restar(f && f.grade, restado(f)), p = premiado(f); return p ? Math.min(10, r2(n + p)) : n; };
export const nota1 = fila => neta(fila);
export const nota2 = fila => (fila && fila.intento2 ? neta(fila.intento2) : null);
export function promediar(a, b) { return b != null && b > a ? r2((a + b) / 2) : a; }
export const notaFinal = fila => promediar(nota1(fila), nota2(fila));
/* 7 → «7.0» · 6.25 → «6.25» */
export function fmtNota(n) { const v = r2(Number(n || 0)); return Math.abs(v * 10 - Math.round(v * 10)) < 1e-6 ? v.toFixed(1) : v.toFixed(2); }

/* extra/<examen>/<estudiante> = { de, dado }. Vale solo para la nota con la que se dio (de = su fecha): si el docente borra esa nota, deja de valer */
export const nuevaExtra = fila => ({ de: String(fila.timestamp || ''), dado: new Date().toISOString() });
export const puedeRepetir = (fila, extra) => !!fila && !fila.intento2 && !!extra && !!extra.de && extra.de === String(fila.timestamp || '');
/* Primera fila + fila del segundo intento → una sola fila */
export function combinar(primera, segunda) {
  const f = Object.assign({}, primera); delete f.id;
  f.intento2 = { score: segunda.score, total: segunda.total, grade: segunda.grade, timestamp: segunda.timestamp, answers: segunda.answers };
  return f;
}
/* Textos de las preguntas que ya salieron en el primer intento */
export function preguntasVistas(fila) { return new Set(((fila && fila.answers && fila.answers.items) || []).map(i => String(i.question || '').trim())); }
/* Ordena índices: primero las preguntas no vistas. `barajar` mantiene el azar en cada grupo. */
export function primeroNuevas(indices, textoDe, vistas, barajar) {
  if (!vistas || !vistas.size) return barajar(indices);
  const nuevas = indices.filter(i => !vistas.has(String(textoDe(i) || '').trim())), ya = indices.filter(i => vistas.has(String(textoDe(i) || '').trim()));
  return barajar(nuevas).concat(barajar(ya));
}

/* ─── Preguntas distintas para cada estudiante ───
   El banco se reparte como una baraja, por turno (lugar en la nómina): en cada ronda, los siguientes k estudiantes
   reciben preguntas sin ninguna en común, con k = banco ÷ preguntas de la carrera. Al agotarse, se baraja otra vez.
   null si no alcanza para dos estudiantes o no se sabe el turno: entonces se sortea al azar. */
function azarDe(texto) {
  let h = 2166136261; for (const c of String(texto)) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  return () => { h = (h + 0x6D2B79F5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function repartir(total, cuantas, reparto) {
  const k = cuantas > 0 ? Math.floor(total / cuantas) : 0;
  if (!reparto || !(reparto.turno >= 0) || k < 2) return null;
  const rnd = azarDe(reparto.semilla + '|' + Math.floor(reparto.turno / k)), l = Array.from({ length: total }, (_, i) => i);
  for (let i = total - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
  const de = (reparto.turno % k) * cuantas; return l.slice(de, de + cuantas);
}

/* ─── Guardar una nota sin pisar nunca un intento ya registrado ───
   Devuelve { fila, nueva }: nueva=false si el servidor ya tenía ese intento. */
export async function guardarNota(Store, fila) {
  const previa = await Store.getResult(fila);
  const hay = !!(previa && previa.answers && previa.answers.completed === true);
  if (hay && (!fila.intento2 || previa.intento2)) return { fila: previa, nueva: fila.intento2 ? previa.intento2.timestamp === fila.intento2.timestamp : previa.timestamp === fila.timestamp };
  const final = hay ? Object.assign({}, previa, { intento2: fila.intento2 }) : fila;
  delete final.id;
  await (hay && Store.saveIntento2 ? Store.saveIntento2(final) : Store.saveResult(final));
  return { fila: final, nueva: true };
}

/* ─── Avance ───
   `datos` viaja como texto JSON: Firebase borra las listas vacías y los null, y
   convierte en listas los objetos con claves numéricas. */
export function empaquetar(rec, { lsKey, nombre, apellido, curso, total }) {
  return { intento: rec.intento || 1, lsKey, rei: rec.rei || '', respondidas: (rec.answered || []).length, total,
    student_name: nombre, student_lastname: apellido, course: curso, actualizado: rec.act || new Date().toISOString(), datos: JSON.stringify(rec) };
}
export function desempaquetar(av) {
  if (!av || typeof av.datos !== 'string') return null;
  try { const r = JSON.parse(av.datos); return r && typeof r === 'object' ? Object.assign(r, { sync: true }) : null; } catch (e) { return null; }
}
/* ¿Con qué avance se continúa? Entre el de este equipo y el del servidor, el que tenga más
   respuestas. Se descartan los de otro intento, los de un banco distinto y los que el docente
   reinició: un avance que ya llegó al servidor (sync) no vale si allí ya no está o cambió el reinicio. */
export function elegirAvance({ local, remoto, reinicio, intento, lsKey, valido }) {
  const rei = reinicio || '';
  const otroBanco = !!(remoto && remoto.lsKey !== lsKey);
  const sirve = r => !!r && !r.completed && (r.intento || 1) === intento && valido(r) && !(r.sync && (r.rei || '') !== rei);
  let l = sirve(local) ? local : null;
  if (l && l.sync && !remoto) l = null;
  const d = !otroBanco ? desempaquetar(remoto) : null, r = sirve(d) ? d : null;
  if (!l || !r) return l || r;
  const n = (r.answered || []).length - (l.answered || []).length;
  return n > 0 || (n === 0 && String(r.act || '') > String(l.act || '')) ? r : l;
}
/* Avances que de verdad siguen abiertos, para la lista «en curso» del panel */
export function enCurso(avances, filas, claveDe) {
  const por = new Map((filas || []).map(f => [claveDe(f), f]));
  return (avances || []).filter(a => { const f = por.get(a.id); return a.datos && (f ? !f.intento2 && a.intento === 2 : a.intento !== 2); })
    .sort((a, b) => String(b.actualizado).localeCompare(String(a.actualizado)));
}

/* ─── Envío del avance sin frenar el juego ───
   Una sola petición a la vez. urgente = ya (tras cada respuesta); si no, como mucho cada `cada` ms. */
export function crearSync(enviar, cada = 10000) {
  let sucio = false, prisa = false, enVuelo = null, reloj = 0, cerrado = false, ultimo = 0;
  function programar() {
    clearTimeout(reloj);
    if (cerrado || enVuelo || !sucio) return;
    reloj = setTimeout(lanzar, prisa ? 0 : Math.max(0, cada - (Date.now() - ultimo)));
  }
  function lanzar() {
    if (cerrado || enVuelo || !sucio) return;
    sucio = false; prisa = false; ultimo = Date.now();
    enVuelo = Promise.resolve().then(() => enviar(false)).catch(() => { sucio = true; }).then(() => { enVuelo = null; programar(); });
  }
  const alSalir = () => { if (!cerrado && (sucio || enVuelo)) { sucio = false; Promise.resolve().then(() => enviar(true)).catch(() => { sucio = true; programar(); }); } };
  const oculto = () => { if (document.hidden) alSalir(); };
  if (typeof document !== 'undefined') { addEventListener('pagehide', alSalir); document.addEventListener('visibilitychange', oculto); }
  return {
    marcar(urgente) { if (cerrado) return; sucio = true; if (urgente) prisa = true; programar(); },
    /* Deja de enviar y espera a que termine lo que ya salió (para poder borrar el avance después) */
    async cerrar() {
      cerrado = true; clearTimeout(reloj);
      if (typeof document !== 'undefined') { removeEventListener('pagehide', alSalir); document.removeEventListener('visibilitychange', oculto); }
      if (enVuelo) await Promise.race([enVuelo, new Promise(r => setTimeout(r, 3000))]);
    }
  };
}

/* Envío del avance con marca de sesión. El último equipo que entra se queda con el intento: si la página
   vieja sigue abierta en otro, o el docente reinició el intento, deja de enviar y avisa (alPerder). */
export function sincronizar({ Store, examId, key, paquete, alGuardar, alPerder }) {
  const ses = Math.random().toString(36).slice(2, 12); let mio = false;
  const sync = crearSync(async cerrando => {
    if (mio && !cerrando && (await Store.getSesion(examId, key)) !== ses) { sync.cerrar(); alPerder(); return; }
    await Store.saveAvance(examId, key, Object.assign(paquete(), { ses }), cerrando);
    if (!mio) { mio = true; alGuardar(); }
  });
  return sync;
}
export const AVISO_PERDIDO = 'Este intento se abrió en otro equipo o tu docente lo reinició. Cierra esta página y continúa allí, o recárgala.';
