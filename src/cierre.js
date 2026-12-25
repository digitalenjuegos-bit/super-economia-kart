/* Poner nota a un intento sin terminar, desde el panel (INTENTOS EN CURSO) o al terminar la carrera en la sala.
   sobre 'total': lo que falta cuenta como no respondido · sobre 'respondidas': aciertos ÷ respondidas × 10 */
import { EXAM_ID } from './config.js';
import * as Store from './ui/store.js';
import * as I from './intentos.js';
import { buildResultRow, isCompletedRow, bestLapMs, computeGrade } from './ui/logic.js';
import { volver } from './salidas.js';

const RESULT_PREFIX = 'kart-';   /* el mismo de exam.js, que no se importa aquí porque al cargarse abre la evaluación del estudiante */

const respuestas = a => { const rec = I.desempaquetar(a); return rec ? (rec.answered || []).filter(x => x && typeof x === 'object') : []; };

export async function calificarIntento({ examId, avance: a, titulo = '', periodo = '', sobre = 'total' }) {
  const rec = I.desempaquetar(a); if (!rec) throw new Error('el avance no se pudo leer');
  const answered = respuestas(a), ada = Number(a.total) || answered.length, total = sobre === 'respondidas' ? answered.length : ada;
  if (sobre === 'respondidas' && !total) throw new Error('no respondió ninguna pregunta');
  const gp = Array.isArray(rec.gp) ? rec.gp : [], code = examId === EXAM_ID ? '' : examId.slice(RESULT_PREFIX.length);
  const fila = buildResultRow({
    studentName: a.student_name, studentLastname: a.student_lastname, course: a.course, examId, answered, total,
    coins: (rec.carry && rec.carry.coins) || 0, scoreGame: rec.gameScore || 0, worlds: [],
    extra: { game: 'kart', salidas: rec.salidas ? volver(rec.salidas, Date.now(), true) : undefined, descuento: I.descuentoDe(examId, rec.salidas && volver(rec.salidas, Date.now(), true)) || undefined, periodo, exam_title: titulo || code || 'Banco original', exam_code: code, character: rec.characterId || '',
      incompleto: answered.length < ada, respondidas: answered.length, preguntas_ada: ada, nota_sobre: sobre, calificado_por_docente: new Date().toISOString(),
      races: gp.map(r => ({ track: '', trackName: '', position: r.position, timeMs: r.timeMs, points: r.points, lapsMs: r.lapsMs || [] })), best_lap_ms: bestLapMs({ answers: { races: gp } }) }
  });
  let final = fila;
  if ((a.intento || 1) === 2) {
    const base = (await Store.listResults(examId)).filter(isCompletedRow).find(r => Store.studentKey(r) === a.id);
    if (!base) throw new Error('no se encontró la nota del primer intento');
    final = I.combinar(base, fila);
  }
  const r = await I.guardarNota(Store, final);
  if (!r.nueva) throw new Error('ese intento ya tenía nota');
  await Store.deleteAvance(examId, a.id).catch(() => {});
  await Store.deletePermiso(examId, a.id).catch(() => {});
  return r.fila;
}

/* Para la sala: quién quedó a medias y qué nota le toca sobre lo respondido */
export function crearCalificador({ idJugador, nombreAda }) {
  const examen = ada => ada === 'original' ? EXAM_ID : RESULT_PREFIX + ada;
  /* Solo quienes estuvieron en la sala, o los de ese curso que jugaron sin ella mientras estuvo abierta. No toca intentos de otros días */
  async function listar({ ada, curso, desde, jugadores }) {
    const ex = examen(ada), [av, filas] = await Promise.all([Store.listAvances(ex), Store.listResults(ex)]), en = new Set(jugadores);
    return I.enCurso(av, filas.filter(isCompletedRow), Store.studentKey)
      .filter(a => en.has(idJugador(a.course, a.student_lastname, a.student_name)) || (curso && a.course === curso && Date.parse(a.actualizado) >= desde))
      .map(a => { const r = respuestas(a), ok = r.filter(x => x.ok).length;
        return { id: a.id, nombre: ((a.student_lastname || '') + ' ' + (a.student_name || '')).trim(), curso: a.course, intento: a.intento || 1, respondidas: r.length, aciertos: ok, total: Number(a.total) || r.length, nota: r.length ? computeGrade(ok, r.length) : null, avance: a }; })
      .sort((x, y) => x.nombre.localeCompare(y.nombre));
  }
  const registrar = async (ada, x, periodo) => calificarIntento({ examId: examen(ada), avance: x.avance, titulo: ada === 'original' ? '' : nombreAda(ada), periodo, sobre: 'respondidas' });
  return { listar, registrar };
}
