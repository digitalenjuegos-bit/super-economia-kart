/* Página del panel docente (docente.html): se abre en una ventana aparte, nunca dentro del juego.
   ?ada=<código> selecciona esa ADA · ?sample=1 muestra datos de ejemplo (capturas de QA). */
import { initTeacher, openTeacher } from './ui/teacher.js';
import { EXAM } from './exam.js';
import * as L from './ui/logic.js';

const params = new URLSearchParams(location.search);
function sampleRows() {
  const names = [['ALBAN ALTAMIRANO', 'IVANNA', '1BGU A', 18], ['ARTEAGA PLAZA', 'MARIA', '1BGU A', 15], ['CARRILLO PEREZ', 'MIGUEL', '1BGU A', 11],
    ['AGUILAR BANCHON', 'FELIPE', '1BGU B', 20], ['DARQUEA GUERRERO', 'ISABELLA', '1BGU B', 9], ['ALAVA PONCE', 'ISABELLA', '1BGU C', 16]];
  return names.map((n, i) => ({
    id: 'muestra-' + i, student_lastname: n[0], student_name: n[1], course: n[2], exam_id: EXAM.examId, score: n[3], total: 20,
    grade: L.computeGrade(n[3], 20), timestamp: new Date(Date.UTC(2026, 9, 20, 14, 5 + i * 7)).toISOString(), attempt: 1,
    answers: { completed: true, score_game: 30 + i * 4, items: [] }
  }));
}
initTeacher();
openTeacher(params.get('sample') === '1' ? { sampleRows: sampleRows() } : {});
