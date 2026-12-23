/* Lógica pura de evaluación (sin DOM): réplica de la versión de referencia.
   Se puede probar con Node (qa/ui/logic-test.mjs). */

import { notaFinal, nota1, nota2, fmtNota, primeroNuevas, repartir } from '../intentos.js';

export const LETTERS = ['A', 'B', 'C', 'D'];
export const HINT_COST = 2;          /* monedas por pista (igual que la referencia) */
export const DEFAULT_POINTS = 0.5;   /* 20 preguntas → nota sobre 10 */

/* ─── Normalización del banco ─── */
export function normalizeBank(raw) {
  if (!raw) return null;
  let obj = raw;
  if (Array.isArray(raw)) {
    if (raw.length === 0) return null;
    if (raw[0] && typeof raw[0] === 'object' && Array.isArray(raw[0].worlds)) obj = raw[0];
    else if (raw.every(x => x && typeof x === 'object' && Array.isArray(x.questions))) obj = { worlds: raw };
    else return null;
  }
  if (!obj || !Array.isArray(obj.worlds)) return null;
  const worlds = obj.worlds.filter(w => w && Array.isArray(w.questions) && w.questions.length > 0);
  if (!worlds.length) return null;
  return Object.assign({}, obj, { worlds });
}

/* Preguntas que se juegan en un mundo: todas, o `draw` al azar si el banco es más grande. */
export function drawCount(w) {
  const n = (w && w.questions) ? w.questions.length : 0;
  return (w && w.draw > 0) ? Math.min(w.draw, n) : n;
}
export function totalQuestions(worlds) {
  return worlds.reduce((s, w) => s + drawCount(w), 0);
}
export function pointsPerQuestion(total) {
  return total > 0 ? 10 / total : DEFAULT_POINTS;
}
/* Nota sobre 10, redondeada a 1 decimal (igual que endGame de la referencia). */
export function computeGrade(correct, total) {
  return Math.round(Math.min(10, Math.max(0, correct * pointsPerQuestion(total))) * 10) / 10;
}

/* ─── Utilidades ─── */
export function shuffle(arr, rnd = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}
/* Baraja las opciones y devuelve el nuevo índice de la respuesta correcta. */
export function shuffleWithOptions(opts, correctIdx, rnd = Math.random) {
  const order = shuffle(opts.map((_, i) => i), rnd);
  return { options: order.map(i => opts[i]), answerIdx: order.indexOf(correctIdx), order };
}
export function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
export function normalizeName(s) { return String(s || '').toUpperCase().trim().replace(/\s+/g, ' '); }

/* Separación de apellidos y nombres (igual que la referencia). */
export function parseName(fullName) {
  const s = String(fullName).trim();
  if (s.includes(',')) {
    const parts = s.split(',').map(x => x.trim());
    if (parts.length === 2) return { lastname: parts[0], name: parts[1] };
  }
  const tokens = s.split(/\s+/);
  let split = 2;
  if (tokens.length <= 2) split = 1;
  else if (tokens.length === 3) split = 2;
  else if (tokens.length === 5) split = 3;
  else if (tokens.length >= 6) split = 3;
  else split = 2;
  return { lastname: tokens.slice(0, split).join(' '), name: tokens.slice(split).join(' ') };
}

/* Render de la explicación con etiquetas explícitas (Mecanismo, Límite 1, ...). */
export function renderExplanation(text) {
  if (!text) return '';
  const lines = String(text).split(/\n+/).map(s => s.trim()).filter(Boolean);
  return lines.map(line => {
    const m = line.match(/^(Mecanismo|Límite\s*\d+|Limite\s*\d+|Explicación|Explicacion|Concepto|Tema|Dato|Causa|Efecto)\s*:\s*(.+)$/i);
    if (m) return '<div class="exp-row"><span class="exp-label">' + escapeHtml(m[1]) + '</span><span class="exp-text">' + escapeHtml(m[2]) + '</span></div>';
    return '<div class="exp-row"><span class="exp-text">' + escapeHtml(line) + '</span></div>';
  }).join('');
}

/* ─── Plan de preguntas (prepareAllQuestions) ───
   Por cada mundo: baraja el orden de sus preguntas y las opciones de cada una.
   Se guarda solo como índices para que quepa en localStorage y la reanudación sea consistente. */
export function correctIndexOf(q) {
  return (q.answer != null) ? Number(q.answer) : Number(q.correct);
}
/* vistas (Set de enunciados): en el segundo intento se eligen primero las preguntas que no salieron */
/* reparto ({turno, semilla}): sin preguntas vistas ni reinicio, a cada estudiante le toca su parte del banco (repartir en intentos.js) */
export function buildPlan(worlds, rnd = Math.random, vistas = null, reparto = null) {
  return worlds.map((w, wi) => shuffle((!vistas && repartir((w.questions || []).length, drawCount(w), reparto && { turno: reparto.turno, semilla: reparto.semilla + '|' + wi })) || primeroNuevas((w.questions || []).map((_, i) => i), i => w.questions[i].q, vistas, a => shuffle(a, rnd)).slice(0, drawCount(w)), rnd).map(qi => {
    const q = w.questions[qi];
    if (q.noShuffle) { const order = (q.options || []).map((_, i) => i); return { qi, order, answerIdx: correctIndexOf(q) }; }
    const sh = shuffleWithOptions(q.options || [], correctIndexOf(q), rnd);
    return { qi, order: sh.order, answerIdx: sh.answerIdx };
  }));
}
export function isValidPlan(plan, worlds) {
  if (!Array.isArray(plan) || plan.length !== worlds.length) return false;
  return plan.every((p, wi) => Array.isArray(p) && p.length === drawCount(worlds[wi]) &&
    p.every(e => e && Number.isInteger(e.qi) && Array.isArray(e.order) && e.order.length === (worlds[wi].questions[e.qi] || {options: []}).options.length));
}
export function emptySlotMap(n) { return Array.from({ length: n }, () => ({})); }

/* Mapeo slot→pregunta: el bloque 'E' número `slot` del mundo `wi` recibe la siguiente
   pregunta del plan que aún no esté asignada. Si ya tenía una, se reutiliza. */
export function assignSlot(slotMap, plan, wi, slot) {
  if (!plan[wi]) return null;
  if (!slotMap[wi]) slotMap[wi] = {};
  const map = slotMap[wi];
  if (map[slot] != null) return map[slot];
  const used = new Set(Object.values(map).map(Number));
  for (let p = 0; p < plan[wi].length; p++) {
    if (!used.has(p)) { map[slot] = p; return p; }
  }
  return null;
}
/* Vista de una pregunta del plan: enunciado, opciones ya barajadas, índice correcto. */
export function questionView(worlds, plan, wi, pos) {
  const w = worlds[wi]; const e = plan[wi][pos]; const q = w.questions[e.qi];
  return {
    id: q.id, q: q.q, options: e.order.map(i => q.options[i]), answerIdx: e.answerIdx,
    subtopic: q.subtopic || w.subtopic || '', explanation: q.explanation || '', difficulty: q.difficulty || 1
  };
}

/* ─── Intentos (gate de un solo intento) ─── */
export function recordMatches(rec, normFull, course) {
  const a = normalizeName(((rec.student_lastname || '') + ' ' + (rec.student_name || '')).trim());
  const b = normalizeName(((rec.student_name || '') + ' ' + (rec.student_lastname || '')).trim());
  const c = normalizeName(((rec.student_lastname || '') + ', ' + (rec.student_name || '')).trim());
  if (!(a === normFull || b === normFull || c === normFull)) return false;
  if (course && rec.course && normalizeName(rec.course) !== normalizeName(course)) return false;
  return true;
}
export function isCompletedRow(r) {
  return !!(r && r.answers && r.answers.completed === true);
}

/* ─── Fila de Supabase (mismo esquema que la referencia + score_game) ─── */
export function buildResultRow({ studentName, studentLastname, course, examId, answered, total, coins, scoreGame, worlds, grade, timestamp, extra }) {
  const correct = answered.filter(a => a.ok).length;
  return {
    student_name: studentName,
    student_lastname: studentLastname,
    course: course,
    exam_id: examId,
    score: correct,
    total: total,
    grade: parseFloat(grade != null ? grade : computeGrade(correct, total)),
    timestamp: timestamp || new Date().toISOString(),
    attempt: 1,
    answers: Object.assign({}, extra || {}, {
      completed: true,
      coins: coins,
      score_game: scoreGame,
      items: answered.map(a => ({
        qi: a.qi, wi: a.wi, slot: a.slot, id: a.id,
        world: (worlds[a.wi] && worlds[a.wi].code) || '',
        question: a.q, options: a.options, correct: a.correctIdx, selected: a.selectedIdx,
        ok: a.ok, topic: a.subtopic, difficulty: a.difficulty, hint: !!a.hint
      }))
    })
  };
}

/* ─── Panel docente: promedios y CSV ─── */
export function courseAverages(rows) {
  const acc = {};
  rows.forEach(r => {
    const c = r.course || '1BGU';
    if (!acc[c]) acc[c] = { course: c, n: 0, sum: 0 };
    acc[c].n++; acc[c].sum += notaFinal(r);
  });
  return Object.values(acc).sort((a, b) => a.course.localeCompare(b.course))
    .map(x => ({ course: x.course, n: x.n, avg: Math.round((x.sum / x.n) * 100) / 100 }));
}
export function toCSV(rows) {
  const header = ['Nombre', 'Apellido', 'Curso', 'Correctas', 'Total', 'Nota /10', 'Puntos GP', 'Personaje', 'Fecha', 'Intento 1', 'Intento 2'];
  const esc = v => { const s = String(v == null ? '' : v); return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const lines = [header.join(',')];
  rows.forEach(r => {
    lines.push([
      esc(r.student_name || ''), esc(r.student_lastname || ''), esc(r.course || '1BGU'),
      r.score || 0, r.total || 0, fmtNota(notaFinal(r)),
      (r.answers && r.answers.score_game) || 0,
      esc((r.answers && r.answers.character) || ''),
      esc(r.timestamp ? new Date(r.timestamp).toLocaleString('es-EC') : ''),
      fmtNota(nota1(r)), r.intento2 ? fmtNota(nota2(r)) : ''
    ].join(','));
  });
  return '﻿' + lines.join('\r\n');
}

/* ─── Bancos en formato Aiken (como en Moodle) ───
   Pregunta (puede ocupar varias líneas)
   A. opción        (también "A)")
   B. opción
   C. opción
   D. opción
   ANSWER: B
   Extensión opcional del juego (Moodle no la usa): una línea "EXPLICACION: ..." después de ANSWER. */
const OPT_RE = /^([A-Za-z])\s*[.)]\s*(.*)$/;
const ANS_RE = /^ANSWER\s*:\s*([A-Za-z])\s*$/i;
const EXP_RE = /^(EXPLICACI[OÓ]N|EXPLICACION|FEEDBACK|RETROALIMENTACI[OÓ]N)\s*:\s*(.*)$/i;
const FIXED_RE = /\b(todas|ninguna|ambas|las\s+dos|las\s+tres)\b|\banteriores\b|\b(la\s+)?[a-d]\s+y\s+(la\s+)?[a-d]\b|\btanto\s+(la\s+)?[a-d]\s+como\b|\b(opci[oó]n|literal)\s+[a-d]\b|\ball of the above|\bnone of the above|\bboth\b/i;

export function parseAiken(text) {
  const lines = String(text || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n').map(l => l.replace(/\s+$/, ''));
  const questions = [], errors = [];
  let cur = null, n = 0, lastQ = null;
  const startQ = (line, ln) => { n++; cur = { n, line: ln, stem: [line.trim()], opts: [], letters: [] }; };
  const fail = (q, msg) => errors.push({ n: q ? q.n : n, line: q ? q.line : 0, msg, stem: q ? q.stem.join(' ').slice(0, 90) : '' });
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i], line = raw.trim(), ln = i + 1;
    if (!line) { if (cur && cur.opts.length) { fail(cur, 'falta la línea ANSWER: al final de la pregunta.'); cur = null; } continue; }
    const am = line.match(ANS_RE);
    if (am) {
      if (!cur) { errors.push({ n, line: ln, msg: 'hay una línea ANSWER: sin pregunta antes.', stem: '' }); continue; }
      const L2 = am[1].toUpperCase(), idx = cur.letters.indexOf(L2);
      if (cur.opts.length !== 4) fail(cur, 'tiene ' + cur.opts.length + ' opciones y el juego necesita exactamente 4 (A, B, C y D), una por carril.');
      else if (idx < 0) fail(cur, 'la respuesta "' + L2 + '" no es ninguna de las opciones.');
      else {
        const q = { id: String(cur.n), q: cur.stem.join(' ').replace(/\s+/g, ' ').trim(), options: cur.opts.slice(), answer: idx };
        if (cur.opts.some(o => FIXED_RE.test(o))) q.noShuffle = true;
        questions.push(q); lastQ = q;
      }
      cur = null; continue;
    }
    const em = line.match(EXP_RE);
    if (em && !cur) { if (lastQ) lastQ.explanation = em[2].trim(); continue; }
    const om = line.match(OPT_RE);
    if (cur && om && cur.stem.length) {
      const letter = om[1].toUpperCase(), expected = String.fromCharCode(65 + cur.opts.length);
      if (letter === expected) { cur.opts.push(om[2].trim()); cur.letters.push(letter); continue; }
    }
    if (cur && cur.opts.length) { cur.opts[cur.opts.length - 1] += ' ' + line; continue; }   /* opción en varias líneas */
    if (cur) { cur.stem.push(line); continue; }
    startQ(line, ln);
  }
  if (cur) fail(cur, cur.opts.length ? 'falta la línea ANSWER: al final de la pregunta.' : 'no tiene opciones A, B, C, D ni ANSWER:.');
  questions.forEach(q => { if (!q.q) errors.push({ n: Number(q.id), line: 0, msg: 'el enunciado está vacío.', stem: '' }); });
  return { questions: questions.filter(q => q.q), errors };
}

/* Reparte el banco, en orden, en hasta 4 pistas (máx. 5 portales por pista).
   `target` = preguntas que juega cada estudiante (por defecto, todas hasta 20).
   Si el banco es mayor que `target`, cada pista sortea sus preguntas de su bloque. */
export const GATES_PER_TRACK = 5, MAX_TRACKS = 4, MAX_PLAYED = GATES_PER_TRACK * MAX_TRACKS;
export function clampTarget(target, n) {
  const max = Math.min(MAX_PLAYED, n);
  const t = Math.round(Number(target));
  return t >= 1 ? Math.min(t, max) : max;
}
export function splitIntoWorlds(questions, target) {
  const N = questions.length;
  if (!N) return [];
  const T = clampTarget(target, N);
  const W = Math.min(MAX_TRACKS, Math.ceil(T / GATES_PER_TRACK));
  const worlds = []; let start = 0;
  for (let w = 0; w < W; w++) {
    const size = Math.floor(N / W) + (w < N % W ? 1 : 0);
    const draw = Math.floor(T / W) + (w < T % W ? 1 : 0);
    const qs = questions.slice(start, start + size);
    worlds.push({ id: w + 1, code: 'Pista ' + (w + 1), name: '', subtopic: '', questions: qs, draw: Math.min(GATES_PER_TRACK, draw, size), from: start + 1, to: start + size });
    start += size;
  }
  return worlds;
}

/* Banco → texto Aiken (para editar un banco ya publicado) */
export function toAiken(questions) {
  const one = t => String(t == null ? '' : t).replace(/\s*\n+\s*/g, ' ').trim();
  return (questions || []).map(q => {
    const ans = 'ABCD'.charAt(correctIndexOf(q));
    return [one(q.q)].concat((q.options || []).map((o, i) => 'ABCD'.charAt(i) + '. ' + one(o)), 'ANSWER: ' + ans)
      .concat(q.explanation ? ['EXPLICACION: ' + one(q.explanation)] : []).join('\n');
  }).join('\n\n') + '\n';
}

/* Identificadores de ADA */
export function slugify(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
}
export function hashStr(s) {
  let h = 0x811c9dc5;
  const t = String(s);
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

/* ─── Ranking ───
   Orden: aciertos (la nota, que no se muestra) ↓, tiempo total ↑, mejor vuelta ↑.
   El ranking que ven los estudiantes solo muestra lugar, nombre, curso,
   tiempo total y mejor vuelta; la nota queda para el docente. */
function racesOf(r) { return (r && r.answers && Array.isArray(r.answers.races)) ? r.answers.races : []; }
export function raceTimeMs(r) {
  return racesOf(r).reduce((s, x) => s + (Number(x && x.timeMs) || 0), 0);
}
export function lapsOf(race) {
  return (race && Array.isArray(race.lapsMs) ? race.lapsMs : []).map(Number).filter(x => x > 0);
}
export function bestLapMs(r) {
  const all = racesOf(r).flatMap(lapsOf);
  return all.length ? Math.min(...all) : 0;
}
export function shortName(r) {
  const first = String(r.student_name || '').trim().split(/\s+/)[0] || '';
  const ini = String(r.student_lastname || '').trim().charAt(0);
  return (first + (ini ? ' ' + ini + '.' : '')).trim() || 'Piloto';
}
export function rankRows(rows) {
  const list = (rows || []).filter(isCompletedRow).map(r => ({
    row: r, name: shortName(r), course: r.course || '', grade: r.answers.incompleto && r.answers.preguntas_ada ? computeGrade(Number(r.score || 0), r.answers.preguntas_ada) : Number(r.grade || 0),   /* incompleta: cuenta sobre todas las preguntas */
    points: Number((r.answers && r.answers.score_game) || 0), timeMs: raceTimeMs(r), bestLapMs: bestLapMs(r)
  }));
  const t = v => v > 0 ? v : Infinity;
  const cmp = (a, b) => (b.grade - a.grade) || (t(a.timeMs) - t(b.timeMs)) || (t(a.bestLapMs) - t(b.bestLapMs));
  list.sort((a, b) => cmp(a, b) || a.name.localeCompare(b.name));
  let prev = null;
  list.forEach((x, i) => { x.pos = prev && cmp(prev, x) === 0 ? prev.pos : i + 1; prev = x; });
  return list;
}
/* Récord de vuelta por pista (código de pista → { ms, name, course }) */
export function lapRecords(rows) {
  const rec = {};
  (rows || []).filter(isCompletedRow).forEach(r => racesOf(r).forEach(race => {
    const laps = lapsOf(race); if (!laps.length) return;
    const ms = Math.min(...laps), key = race.track || '?';
    if (!rec[key] || ms < rec[key].ms) rec[key] = { ms, name: shortName(r), course: r.course || '', track: race.trackName || key };
  }));
  return rec;
}
/* 1:23.456 (milésimas, para que los empates se vean distintos) */
export function fmtMs(ms) {
  if (!(ms > 0)) return '—';
  const t = Math.round(ms), m = Math.floor(t / 60000), s = Math.floor(t / 1000) % 60;
  return m + ':' + String(s).padStart(2, '0') + '.' + String(t % 1000).padStart(3, '0');
}
export function studentKeyOf(r) { return normalizeName((r.student_lastname || '') + ', ' + (r.student_name || '')); }


/* ─── Análisis por pregunta (solo para el docente) ───
   Las opciones se barajan por estudiante: se agrupa por el texto de la
   pregunta y de la opción elegida, nunca por el índice. */
export function itemAnalysis(rows) {
  const map = new Map();
  (rows || []).filter(isCompletedRow).forEach(r => (r.answers.items || []).forEach(it => {
    const q = String(it.question || '').trim(); if (!q) return;
    const opts = Array.isArray(it.options) ? it.options : [];
    let e = map.get(q);
    if (!e) { e = { question: q, topic: it.topic || '', correctText: opts[it.correct] != null ? String(opts[it.correct]) : '', n: 0, ok: 0, wrong: new Map() }; map.set(q, e); }
    e.n++;
    if (it.ok) e.ok++;
    else { const t = opts[it.selected] != null ? String(opts[it.selected]) : '(sin respuesta)'; e.wrong.set(t, (e.wrong.get(t) || 0) + 1); }
  }));
  return [...map.values()].map(e => {
    const top = [...e.wrong.entries()].sort((a, b) => b[1] - a[1])[0] || null;
    return { question: e.question, topic: e.topic, correctText: e.correctText, n: e.n, ok: e.ok, pct: e.n ? Math.round(e.ok / e.n * 100) : 0,
      topWrong: top ? top[0] : '', topWrongN: top ? top[1] : 0 };
  }).sort((a, b) => a.pct - b.pct || b.n - a.n || a.question.localeCompare(b.question));
}

/* ─── Nóminas: texto pegado (Word, Excel, PDF) → "APELLIDOS, NOMBRES" ───
   Quita números de fila, cédulas, correos y encabezados. Con dos columnas de
   texto toma la 1.ª como apellidos y la 2.ª como nombres; con una sola usa
   la coma o, sin coma, los dos primeros nombres como apellidos. */
const HEADER_RE = /^(n[º°o]?\.?|#|apellidos?|nombres?|apellidos? y nombres?|nombres? y apellidos?|estudiantes?|alumnos?|c[eé]dula|correo|email|curso|paralelo)$/i;
export function parseRosterText(text) {
  const students = [], skipped = [], seen = new Map(), dupes = [];
  String(text || '').split(/\r?\n/).forEach((raw, i) => {
    let line = raw.replace(/ /g, ' ').trim();
    if (!line) return;
    let cells = /[\t;]/.test(line) ? line.split(/[\t;]/) : [line];
    cells = cells.map(c => c.trim().replace(/^"|"$/g, '').trim())
      .map(c => c.replace(/^\d{1,3}\s*[.)\-–]?\s+(?=\D)/, ''))          /* "12. PÉREZ…" */
      .map(c => c.replace(/\S+@\S+/g, '').replace(/\b\d{9,13}\b/g, '').trim())   /* correos y cédulas */
      .filter(c => c && !/^[\d.,\-–\s]+$/.test(c));
    if (!cells.length) return;
    if (cells.every(c => HEADER_RE.test(c.replace(/[:.]$/, '')))) { skipped.push({ line: i + 1, text: raw.trim(), why: 'encabezado' }); return; }
    let lastname, name;
    if (cells.length >= 2) { lastname = cells[0]; name = cells[1]; if (lastname.includes(',')) { const p = parseName(lastname); lastname = p.lastname; name = p.name || name; } }
    else { const p = parseName(cells[0]); lastname = p.lastname; name = p.name; }
    lastname = normalizeName(lastname).replace(/,/g, ''); name = normalizeName(name).replace(/,/g, '');
    if (!lastname || !/[A-ZÁÉÍÓÚÑÜ]/.test(lastname)) { skipped.push({ line: i + 1, text: raw.trim(), why: 'sin nombre' }); return; }
    const full = name ? lastname + ', ' + name : lastname;
    const key = slugify(full);
    if (seen.has(key)) { dupes.push({ line: i + 1, full }); return; }
    seen.set(key, true);
    students.push(full);
  });
  return { students, skipped, dupes };
}
export const PARALELOS = ['', 'A', 'B', 'C', 'D', 'E', 'F'];
export function courseName(level, paralelo) { return paralelo ? level + ' ' + paralelo : level; }
export function periodKey(label) { return slugify(label) || 'periodo'; }
