/* Plantilla de notas de Idukay: la lee, empareja los nombres y escribe las notas en el MISMO archivo.
   Cada estudiante se identifica por un código oculto en la columna A, por eso nunca se crea un archivo nuevo ni se
   vuelve a generar la hoja: solo se cambian las celdas de nota dentro del XML. Todo ocurre en el equipo del docente. */
const ID = /^[0-9a-f]{24}$/i;
const ent = s => s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|quot|apos|amp);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(/x/i.test(e[1]) ? parseInt(e.slice(2), 16) : +e.slice(1)) : ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[e.toLowerCase()]);
const textos = x => [...x.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => ent(m[1])).join('');
const attr = (s, k) => { const m = s.match(new RegExp('(?:^|\\s)' + k + '="([^"]*)"')); return m ? m[1] : null; };
const RE_FILA = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g, RE_CELDA = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
const colNum = c => [...c].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0);
const u8 = c => c instanceof Uint8Array ? c : Uint8Array.from(c), dec = c => new TextDecoder().decode(u8(c));

function celdas(xml, ss) {
  const o = new Map();
  for (const f of xml.matchAll(RE_FILA)) for (const c of (f[2] || '').matchAll(RE_CELDA)) {
    const r = attr(c[1], 'r'), t = attr(c[1], 't'), v = (c[2] || '').match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/);
    o.set(r, { v: t === 's' ? (v ? ss[+v[1]] : '') : t === 'inlineStr' ? textos(c[2] || '') : v ? (t === 'str' ? ent(v[1]) : Number(v[1])) : '', s: attr(c[1], 's') });
  }
  return o;
}
/* Momento en que Idukay generó el archivo (docProps/core.xml); 0 si no se sabe */
function creada(z) { const i = z.FullPaths.findIndex(p => /docProps\/core\.xml$/i.test(p)), m = i < 0 ? null : dec(z.FileIndex[i].content).match(/<dcterms:created[^>]*>([^<]+)</); return m ? Date.parse(m[1]) || 0 : 0; }
function abrir(CFB, bytes) {
  let z; try { z = CFB.read(bytes, { type: 'array' }); } catch (e) { throw new Error('el archivo no es un Excel .xlsx'); }
  const i = z.FullPaths.findIndex(p => /xl\/worksheets\/sheet\d*\.xml$/i.test(p)), j = z.FullPaths.findIndex(p => /xl\/sharedStrings\.xml$/i.test(p));
  if (i < 0) throw new Error('el archivo no es un Excel .xlsx');
  const ss = j < 0 ? [] : [...dec(z.FileIndex[j].content).matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map(m => textos(m[1] || ''));
  const w = z.FullPaths.findIndex(p => /xl\/workbook\.xml$/i.test(p)), h = w < 0 ? null : dec(z.FileIndex[w].content).match(/<sheet\b[^>]*>/);
  const xml = dec(z.FileIndex[i].content); return { z, i, xml, hoja: h ? ent(attr(h[0], 'name') || '') : '', creada: creada(z), celdas: celdas(xml, ss) };
}
/* «His.-B01-A» → { nivel: 1, paralelo: 'A' } · «Ec-02-ABC» (los tres juntos) → nivel 2, sin paralelo · «1BGU A» → igual. Lo que no se reconoce queda en null */
export function cursoDe(t) {
  const s = String(t).trim(), h = s.match(/(?:^|\D)0([1-3])\s*-\s*([A-Z]+)$/i), g = s.match(/^([1-3])\s*BGU(?:\s+([A-Z]))?$/i), m = h || g;
  return { nivel: m ? +m[1] : null, paralelo: m && m[2] && m[2].length === 1 ? m[2].toUpperCase() : null };
}
/* ¿La plantilla dice ser de otro nivel o paralelo que el curso reconocido por los nombres? */
export function contradice(hoja, curso) { const a = cursoDe(hoja), b = cursoDe(curso); return !!((a.nivel && b.nivel && a.nivel !== b.nivel) || (a.paralelo && b.paralelo && a.paralelo !== b.paralelo)); }
/* → { hoja, titulo, columnas: [{col, codigo, nombre}], estudiantes: [{fila, nombre, notas: {C: 9}}] } */
export function leerPlantilla(CFB, bytes) {
  const { celdas: c, hoja, creada: cuando } = abrir(CFB, bytes), val = k => c.has(k) ? c.get(k).v : '', no = m => { throw new Error('no parece la plantilla de Idukay (' + m + '). Descárgala de nuevo y no la modifiques'); };
  const filas = [...new Set([...c.keys()].map(k => +k.replace(/\D/g, '')))].sort((a, b) => a - b);
  const cab = filas.find(r => String(val('B' + r)).trim().toLowerCase() === 'nombres'); if (!cab) no('falta el encabezado «Nombres»');
  const est = filas.filter(r => r > cab && ID.test(String(val('A' + r)))); if (!est.length) no('faltan los códigos de los estudiantes');
  const col = [...c.keys()].filter(k => k.endsWith(String(cab - 1)) && +k.replace(/\D/g, '') === cab - 1 && ID.test(String(c.get(k).v))).map(k => k.replace(/\d/g, '')).filter(k => k !== 'A');
  if (!col.length) no('faltan las columnas de notas');
  if (Number(val('A' + cab)) !== est.length || Number(val('B' + (cab - 1))) !== col.length) no('el número de estudiantes o de columnas no coincide');
  const ley = new Map(filas.filter(r => r > est[est.length - 1] && val('B' + r) !== '').map(r => [String(val('B' + r)).trim(), String(val('C' + r)).trim()]));
  return { hoja, creada: cuando, periodo: String(val('A' + (cab - 1))), titulo: String(val('B1')).replace(/\s+/g, ' ').trim(), columnas: col.map(k => { const cod = String(val(k + cab)).trim(); return { col: k, id: String(val(k + (cab - 1))), codigo: cod, nombre: ley.get(cod) || cod }; }),
    estudiantes: est.map(r => { const notas = {}; col.forEach(k => { const v = val(k + r); if (v !== '' && v != null) notas[k] = v; }); return { fila: r, codigo: String(val('A' + r)), nombre: String(val('B' + r)).replace(/\s+/g, ' ').trim(), notas }; }) };
}

/* ─── Nombres ─── «FIALLOS, BRUNO» = «FIALLOS CONSTANTE, BRUNO GABRIEL» · «DEL SALTO PALACIOS, MA.» = «…, MARIA DEL MAR»
   Se acepta que a uno le falten palabras al final, nunca que haya una distinta. */
const pal = s => String(s).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z ]/g, ' ').trim().split(/\s+/).filter(Boolean);
const igual = (a, b) => a === b || (Math.min(a.length, b.length) <= 3 && Math.min(a.length, b.length) > 1 && (a.startsWith(b) || b.startsWith(a)));
const prefijo = (a, b, eq) => { const n = Math.min(a.length, b.length); if (!n) return -1; for (let i = 0; i < n; i++) if (!eq(a[i], b[i])) return -1; return n; };
export function parecido(a, b) {
  const [aa, an] = a.split(',').concat(''), [ba, bn] = b.split(',').concat(''), x = prefijo(pal(aa), pal(ba), (p, q) => p === q), y = prefijo(pal(an), pal(bn), igual);
  return x < 0 || y < 0 ? 0 : x * 10 + y;
}
/* idu y juego: listas de «APELLIDOS, NOMBRES». Solo parejas únicas en los dos sentidos → Map índice de idu → índice de juego */
export function emparejar(idu, juego) {
  const P = idu.map(a => juego.map(b => parecido(a, b))), mejor = l => { const m = Math.max(0, ...l); return m && l.filter(v => v === m).length === 1 ? l.indexOf(m) : -1; };
  const de = P.map(mejor), a = juego.map((_, j) => mejor(P.map(f => f[j]))), r = new Map();
  de.forEach((j, i) => { if (j >= 0 && a[j] === i) r.set(i, j); }); return r;
}

/* cambios: Map fila → nota. Devuelve el archivo con solo esas celdas cambiadas; si algo más cambió, falla. */
export function llenar(CFB, bytes, col, cambios) {
  const a = abrir(CFB, bytes), n = colNum(col), conNota = [...a.celdas].find(([k, c]) => typeof c.v === 'number' && c.s && +k.replace(/\D/g, '') > 3 && !/^[AB]\d/.test(k)), s = conNota ? conNota[1].s : null;
  const hechas = new Set(), xml = a.xml.replace(RE_FILA, (todo, at, dentro) => {
    const r = +attr(at, 'r'); if (!cambios.has(r)) return todo;
    const v = Number(cambios.get(r)); if (!Number.isFinite(v) || v < 0 || v > 10) throw new Error('hay una nota fuera de 0 a 10');
    let puesta = false, sal = '';
    const nueva = est => { puesta = true; hechas.add(r); return '<c r="' + col + r + '"' + (est ? ' s="' + est + '"' : '') + '><v>' + Math.round(v * 100) / 100 + '</v></c>'; };
    for (const c of (dentro || '').matchAll(RE_CELDA)) { const k = colNum(attr(c[1], 'r').replace(/\d/g, '')); if (k === n) { sal += nueva(attr(c[1], 's') || s); continue; } if (k > n && !puesta) sal += nueva(s); sal += c[0]; }
    if (!puesta) sal += nueva(s);
    return '<row' + at + '>' + sal + '</row>';
  });
  if (hechas.size !== cambios.size) throw new Error('no se encontraron todas las filas');
  const f = a.z.FileIndex[a.i]; f.content = new TextEncoder().encode(xml); f.size = f.content.length;
  const out = u8(CFB.write(a.z, { fileType: 'zip', type: 'array', compression: true })), b = abrir(CFB, out);
  for (const k of new Set([...a.celdas.keys(), ...b.celdas.keys()])) {
    const r = +k.replace(/\D/g, ''), esta = k === col + r && cambios.has(r), x = (a.celdas.get(k) || {}).v, y = (b.celdas.get(k) || {}).v;
    if (esta ? y !== Math.round(Number(cambios.get(r)) * 100) / 100 : x !== y) throw new Error('la comprobación del archivo falló en ' + k);
  }
  if (a.xml.replace(/<sheetData[\s\S]*<\/sheetData>/, '') !== b.xml.replace(/<sheetData[\s\S]*<\/sheetData>/, '')) throw new Error('la comprobación del archivo falló');
  return out;
}

/* ─── ¿Qué ADA de Idukay es esta evaluación? ───
   vinculos: [{ id, nombre, titulo, eval }] de las que el docente ya eligió. Orden: mismo código de Idukay → misma ADA y parcial en otro
   paralelo → número de ADA en el nombre de la evaluación → mismo nombre. Con dos candidatas no se adivina. → { col, por } o null */
const llano = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const numAda = s => { const m = llano(s).match(/\bada (?:n |no |nro )?0*(\d+)\b/); return m ? +m[1] : null; };
export function reconocerAda(P, evalId, tituloEval, vinculos) {
  const una = (f, por) => { const l = P.columnas.filter(f); return l.length === 1 ? { col: l[0].col, por } : null; }, mios = vinculos.filter(v => v.eval === evalId);
  const ajena = c => vinculos.some(v => v.id === c.id && v.eval !== evalId), n = numAda(tituloEval), t = llano(tituloEval);
  return una(c => mios.some(v => v.id === c.id), 'ya la habías elegido') || una(c => mios.some(v => v.titulo === P.titulo && llano(v.nombre) === llano(c.nombre)), 'es la misma que elegiste en otro paralelo') ||
    (n ? una(c => numAda(c.nombre) === n && !ajena(c), 'por el número de ADA') : null) || una(c => { const k = llano(c.nombre); return k.length >= 8 && !ajena(c) && (t.includes(k) || k.includes(t)); }, 'por el nombre');
}
/* Después de cargar: compara lo que se envió con una plantilla nueva. → { bien, faltan: [nombre], otras: [{ ada, nombre, antes, ahora }] } */
export function comparar(CFB, enviado, nuevo, idAda, filas) {
  const A = leerPlantilla(CFB, enviado), B = leerPlantilla(CFB, nuevo), id = P => { const m = new Map(); P.estudiantes.forEach(e => m.set(e.codigo, e)); return m; }, a = id(A), b = id(B), colB = new Map(B.columnas.map(c => [c.id, c.col])), r = { bien: 0, faltan: [], otras: [] };
  if (!colB.has(idAda)) throw new Error('la plantilla nueva no trae esa ADA');
  a.forEach((e, k) => A.columnas.forEach(c => {
    const x = c.col in e.notas ? Number(e.notas[c.col]) : null, f = b.get(k), kB = colB.get(c.id), y = f && kB && kB in f.notas ? Number(f.notas[kB]) : null;
    if (c.id === idAda && filas.includes(e.fila)) { if (x === y) r.bien++; else r.faltan.push(e.nombre); } else if (x !== y) r.otras.push({ ada: c.nombre, nombre: e.nombre, antes: x, ahora: y });
  }));
  return r;
}
