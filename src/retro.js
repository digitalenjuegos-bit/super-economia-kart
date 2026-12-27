/* ══════════════════════════════════════════════════════════════
   Retroalimentación al terminar: textos (qué hizo bien, qué mejorar)
   y PDF descargable con los datos del estudiante y cada pregunta.
   El PDF se arma en el navegador con jsPDF (vendor/jspdf.umd.min.js),
   que solo se carga cuando el estudiante pulsa el botón.
   ══════════════════════════════════════════════════════════════ */
const JUEGO = { id: 'kart', titulo: 'Super Economía Kart', subtitulo: 'Economía IB' };
import { fmtNota } from './intentos.js';

/* Las fuentes del PDF solo tienen los caracteres de Windows-1252: se reemplazan los demás */
const EQUIV = { '−': '-', '×': 'x', '÷': '/', '≤': '<=', '≥': '>=', '≠': '!=', '≈': '~', '→': '->', '←': '<-', '↑': 'sube', '↓': 'baja', '⇒': '=>', '∆': 'Δ', 'Δ': 'Delta ', '√': 'raíz de ', '∞': 'infinito', '✔': '', '✘': '', '✖': '' };
const WIN = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const pdfTxt = t => [...t].map(c => EQUIV[c] ?? (c.charCodeAt(0) < 256 || WIN.includes(c) ? c : '')).join('');
const orden = a => a.pos ?? a.qi ?? 0;
const ordenadas = r => r.respondidas.slice().sort((a, b) => orden(a) - orden(b));
export const limpio = t => pdfTxt(String(t ?? '').replace(/\*\*/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()).replace(/\s+/g, ' ').trim();
const lista = arr => arr.length <= 1 ? arr.join('') : arr.slice(0, -1).join(', ') + ' y ' + arr[arr.length - 1];

/* Banda de la nota → mensaje general */
function banda(nota) {
  if (nota >= 9) return { titulo: '¡EXCELENTE!', frase: 'Dominas este tema: respondiste bien casi todo.' };
  if (nota >= 7) return { titulo: '¡MUY BIEN!', frase: 'Buen trabajo: entiendes la mayor parte del tema.' };
  if (nota >= 5) return { titulo: 'VAS POR BUEN CAMINO', frase: 'Ya tienes una base, pero todavía hay ideas que debes reforzar.' };
  return { titulo: 'SIGUE PRACTICANDO', frase: 'Este tema todavía necesita repaso. Las explicaciones de abajo te ayudarán.' };
}

/* Textos de «lo que hiciste bien» y «lo que debes mejorar», a partir de las respuestas */
/* r.ocultar: todavía puede usar el segundo intento, así que no se muestran las respuestas correctas */
export function textosRetro(r) {
  const res = ordenadas(r);
  const bien = res.filter(a => a.ok), mal = res.filter(a => !a.ok);
  let racha = 0, mejor = 0; res.forEach(a => { racha = a.ok ? racha + 1 : 0; mejor = Math.max(mejor, racha); });
  /* Subtemas, si el banco los trae */
  const sub = {}; res.forEach(a => { if (!a.subtopic) return; const s = sub[a.subtopic] = sub[a.subtopic] || { ok: 0, n: 0 }; s.n++; if (a.ok) s.ok++; });
  const pasadas = r.pasadas || [], sinVer = Math.max(0, (r.total || 0) - res.length - pasadas.length);   /* pasadas: le aparecieron y no respondió */
  pasadas.forEach(a => { if (a.subtopic) (sub[a.subtopic] = sub[a.subtopic] || { ok: 0, n: 0 }).n++; });
  const fuertes = Object.entries(sub).filter(([, s]) => s.ok / s.n >= 0.75).map(([k]) => k);
  const debiles = Object.entries(sub).filter(([, s]) => s.ok / s.n < 0.6).map(([k]) => k);
  const b = banda(r.bruta ?? r.nota);   /* la frase habla de lo que sabe, sin el descuento */
  if (r.ocultar) b.frase = b.frase.replace(' Las explicaciones de abajo te ayudarán.', '');
  const hiciste = [];
  if (bien.length) hiciste.push('Acertaste ' + bien.length + ' de ' + r.total + ' preguntas.');
  else hiciste.push('Completaste la evaluación de principio a fin; ese ya es un primer paso.');
  if (mejor >= 3) hiciste.push('Tu mejor racha fue de ' + mejor + ' aciertos seguidos.');
  if (fuertes.length) hiciste.push('Te fue bien en ' + lista(fuertes) + '.');
  const mejorar = [];
  if (pasadas.length) mejorar.push('Dejaste pasar ' + pasadas.length + (pasadas.length === 1 ? ' pregunta, que cuenta' : ' preguntas, que cuentan') + ' como error: en el PDF tienes la respuesta correcta.');
  if (sinVer) mejorar.push('No alcanzaste a responder ' + sinVer + (sinVer === 1 ? ' pregunta.' : ' preguntas.'));
  if (!mal.length && !pasadas.length && !sinVer) mejorar.push('No tuviste errores. Para seguir creciendo, intenta explicar con tus palabras por qué cada respuesta es la correcta.');
  else if (mal.length || (r.bruta ?? r.nota) < 7) {
    if (mal.length) mejorar.push('Revisa ' + (mal.length === 1 ? 'la pregunta que fallaste' : 'las ' + mal.length + ' preguntas que fallaste') + (r.ocultar ? ' y busca en tus apuntes por qué. Verás las respuestas correctas ' + (r.verDesde || 'cuando termines tu segundo intento.') : ': en el PDF tienes la respuesta correcta y su explicación.'));
    if (debiles.length) mejorar.push('Repasa especialmente ' + lista(debiles) + '.');
    if ((r.bruta ?? r.nota) < 7) mejorar.push('Vuelve a leer tus apuntes del tema y practica con ejercicios parecidos antes de ' + (r.ocultar && !r.verDesde ? 'usar tu segundo intento.' : 'la próxima evaluación.'));
    else mejorar.push('Fíjate en los detalles de cada opción: varios errores suelen venir de leer muy rápido.');
  }
  return { ...b, hiciste, mejorar, bien, mal, pasadas, mejorRacha: mejor };
}

/* Carga jsPDF una sola vez */
let cargaPDF = null;
export function jsPDFListo() {
  if (window.jspdf) return Promise.resolve(window.jspdf.jsPDF);
  if (!cargaPDF) cargaPDF = new Promise((ok, mal) => {
    const s = document.createElement('script'); s.src = new URL('./vendor/jspdf.umd.min.js', import.meta.url).href;
    s.onload = () => ok(window.jspdf.jsPDF); s.onerror = () => { cargaPDF = null; mal(new Error('No se pudo cargar el generador de PDF.')); };
    document.head.append(s);
  });
  return cargaPDF;
}

/* PDF de retroalimentación.
   datos = { estudiante:{nombre,apellido,curso}, examen:{titulo}, preguntas (vistas con explanation), extras:[[etiqueta, valor]], prueba } */
export async function descargarPDF(r, datos) {
  const jsPDF = await jsPDFListo();
  const t = textosRetro(r);
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = 210, M = 16, ancho = W - 2 * M; let y = 0;
  const azul = [47, 125, 225], verde = [33, 122, 69], rojo = [179, 38, 30], gris = [90, 93, 110], tinta = [35, 36, 58];
  const nuevaPagina = () => { doc.addPage(); y = 18; };
  const espacio = h => { if (y + h > 280) nuevaPagina(); };
  const parrafo = (txt, { tam = 10.5, color = tinta, estilo = 'normal', sangria = 0, despues = 1.5 } = {}) => {
    doc.setFont('helvetica', estilo); doc.setFontSize(tam); doc.setTextColor(...color);
    const lineas = doc.splitTextToSize(limpio(txt), ancho - sangria);
    lineas.forEach(l => { espacio(tam * 0.45); doc.text(l, M + sangria, y); y += tam * 0.45; });
    y += despues;
  };
  const titulo = (txt, color = azul) => { espacio(14); y += 3; doc.setFillColor(...color); doc.rect(M, y - 4.5, 3, 6.5, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(...color); doc.text(txt, M + 6, y); y += 7; };

  /* Encabezado */
  doc.setFillColor(...azul); doc.rect(0, 0, W, 30, 'F');
  doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.text('Retroalimentación', M, 13);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(11); doc.text(limpio((datos.juego || JUEGO.titulo) + ' · ' + (datos.examen.titulo || JUEGO.subtitulo || '')), M, 21);
  y = 40;

  /* Datos del estudiante y nota */
  const e = datos.estudiante, fecha = new Date(datos.fecha || Date.now()).toLocaleString('es-EC', { dateStyle: 'long', timeStyle: 'short' });
  const filas = [['Estudiante', limpio((e.apellido ? e.apellido + ', ' : '') + (e.nombre || ''))], ['Curso', e.curso || '—'], ['Fecha', fecha],
    ['Aciertos', r.correctas + ' de ' + r.total],
    ...(r.premio ? [['Punto extra', '1 punto por quedar en el equipo del primer lugar (la nota no pasa de 10)']] : []),
    ...(r.descuento ? [['Descuento', '1 punto menos por salir del juego (' + fmtNota(r.bruta).replace('.', ',') + ' a ' + fmtNota(r.nota).replace('.', ',') + ')']] : []),
    ...(r.intento === 2 ? [['Primer intento', fmtNota(r.nota1).replace('.', ',')], ['Segundo intento', fmtNota(r.nota).replace('.', ',')]] : []), ...(datos.extras || []).map(([k, v]) => [k, String(v)])];
  /* La columna de valores empieza después de la etiqueta más larga, y lo que no cabe baja de línea (sin tapar la nota) */
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5);
  const col = M + 9 + Math.min(80, Math.max(36, ...filas.map(([k]) => doc.getTextWidth(k))));
  doc.setFont('helvetica', 'normal'); let alto = 0;
  const puestas = filas.map(([k, v]) => { const l = doc.splitTextToSize(limpio(v), W - M - (alto < 24 ? 40 : 5) - col), f = { k, l, y: alto }; alto += 6.5 + (l.length - 1) * 4.8; return f; });
  doc.setDrawColor(215, 218, 230); doc.setFillColor(247, 248, 252); doc.roundedRect(M, y - 6, ancho, alto + 6, 3, 3, 'FD');
  puestas.forEach(f => { doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.setTextColor(...gris); doc.text(f.k, M + 5, y + f.y);
    doc.setFont('helvetica', 'normal'); doc.setTextColor(...tinta); f.l.forEach((x, i) => doc.text(x, col, y + f.y + i * 4.8)); });
  /* Nota en grande a la derecha */
  const grande = r.notaFinal ?? r.nota;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(30); doc.setTextColor(...(grande >= 7 ? verde : grande >= 5 ? azul : rojo));
  doc.text(fmtNota(grande).replace('.', ','), W - M - 6, y + 8, { align: 'right' });
  doc.setFontSize(10); doc.setTextColor(...gris); doc.text(r.intento === 2 ? 'nota final / 10' : 'sobre 10', W - M - 6, y + 14, { align: 'right' });
  y += alto + 6;
  if (datos.prueba) parrafo('Modo prueba del docente: esta nota no se guardó.', { tam: 9.5, color: rojo, estilo: 'italic' });

  /* Resumen */
  titulo(t.titulo);
  parrafo(t.frase, { estilo: 'bold' });
  titulo('Lo que hiciste bien', verde); t.hiciste.forEach(x => parrafo('•  ' + x, { sangria: 2 }));
  titulo('Lo que debes mejorar', rojo); t.mejorar.forEach(x => parrafo('•  ' + x, { sangria: 2 }));

  /* Preguntas */
  const expl = a => { const v = datos.preguntas && datos.preguntas[a.pos]; return limpio((v && v.explanation) || a.explanation || ''); };
  const lista0 = ordenadas(r), numero = a => lista0.indexOf(a) + 1;
  if (t.mal.length) {
    titulo('Preguntas que fallaste (' + t.mal.length + ')', rojo);
    t.mal.forEach(a => {
      espacio(24);
      parrafo('Pregunta ' + numero(a) + '. ' + a.q, { estilo: 'bold', despues: 1 });
      parrafo('Tu respuesta: ' + (a.options[a.selectedIdx] ?? '(sin respuesta)'), { color: rojo, sangria: 4, despues: 0.5 });
      if (!r.ocultar) parrafo('Respuesta correcta: ' + a.options[a.correctIdx], { color: verde, sangria: 4, despues: 0.5 });
      const x = r.ocultar ? '' : expl(a); if (x) parrafo('Por qué: ' + x, { tam: 9.5, color: gris, sangria: 4, despues: 0.5 });
      y += 2.5;
    });
  }
  if (t.pasadas.length && !r.ocultar) {
    titulo('Preguntas que dejaste pasar (' + t.pasadas.length + ')', rojo);
    t.pasadas.forEach(a => {
      espacio(20);
      parrafo('•  ' + a.q, { estilo: 'bold', despues: 1 });
      parrafo('Respuesta correcta: ' + (a.options[a.correctIdx] ?? ''), { color: verde, sangria: 4, despues: 0.5 });
      if (a.explanation) parrafo('Por qué: ' + limpio(a.explanation), { tam: 9.5, color: gris, sangria: 4, despues: 0.5 });
      y += 2.5;
    });
  }
  if (t.bien.length) {
    titulo('Preguntas que acertaste (' + t.bien.length + ')', verde);
    t.bien.forEach(a => {
      espacio(16);
      parrafo('Pregunta ' + numero(a) + '. ' + a.q, { estilo: 'bold', despues: 1 });
      parrafo('Tu respuesta (correcta): ' + a.options[a.correctIdx], { color: verde, sangria: 4, despues: 0.5 });
      const x = expl(a); if (x) parrafo(x, { tam: 9.5, color: gris, sangria: 4, despues: 0.5 });
      y += 2.5;
    });
  }

  /* Pie de página en todas las hojas */
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...gris);
    doc.text('Documento generado desde el juego. La nota oficial es la que registra tu docente.', M, 290);
    doc.text('Página ' + i + ' de ' + n, W - M, 290, { align: 'right' });
  }
  const nombreArchivo = ('Retroalimentacion_' + (e.apellido || '') + '_' + (e.nombre || '') + '_' + (datos.examen.titulo || datos.juego || JUEGO.id))
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 90) + '.pdf';
  doc.save(nombreArchivo);
  return nombreArchivo;
}
