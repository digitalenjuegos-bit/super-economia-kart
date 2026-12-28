/* ══════════════════════════════════════════════════════════════════════════
   Super Economía Kart — Orquestador de UI, evaluación y Supabase.
   La lógica de evaluación (banco, barajado, nota, un intento, reanudación,
   guardado y panel docente) es la misma de la versión de referencia; aquí se
   conecta con el motor de karts (src/kart/game.js) mediante los hooks del SPEC.
   ══════════════════════════════════════════════════════════════════════════ */
import { EXAM } from './exam.js';
import { LS_KEY as BASE_LS_KEY, TEACHER_KEY_HASH } from './config.js';
import { ROSTER, ROSTER_INFO } from './rosterLive.js';
import * as L from './ui/logic.js';
import * as Store from './ui/store.js';
import { hayGoogle } from './acceso.js';
import * as I from './intentos.js';
import * as Circuitos from './circuitos.js';
import * as Salidas from './salidas.js';
import { textosRetro, descargarPDF } from './retro.js';
import { getSala } from './sala/store.js';
import { entrarSala, avisoCerrada, venia, personajePrevio, podioPendiente } from './sala/sala.js';
import { transmitirCamara } from './sala/camara-envio.js';
import { vigilar, avisoTiempo, ahora } from './candado.js';
import * as Tareas from './tareas/tareas.js';
import { crearCompaneros } from './sala/companeros.js';
import { dormirOculto } from './kart/pulso.js';
import { crearPodio } from './sala/podio.js';
import { tableroSala, tarjetaSala, textoFin, textoCerrada } from './sala/sala-hud.js';

const $ = id => document.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ─── Banco ─── */
/* EXAM decide el banco: el original de 1BGU o una ADA en Aiken (?ada=código o #k=...) */
const EXAM_ID = EXAM.examId, LS_KEY = EXAM.lsKey;
/* Tarea para la casa: manda su plazo (no el candado de clase ni la sala) */
const TAREA = EXAM.tarea || null;
const BANK = L.normalizeBank(EXAM.bank);
const WORLDS = BANK.worlds;
const TOTAL_QUESTIONS = L.totalQuestions(WORLDS);
const GP_POINTS = [15, 12, 10, 9, 8, 7, 6, 5];
const LETTERS = L.LETTERS;

/* Datos de reserva (si tracks.js / models.js aún no existen) */
const FALLBACK_TRACKS = [
  { name: 'Circuito Aldea de los Pícaros', code: 'P-1', music: 'raceOverworld', laps: 3, intro: 'Los deseos son infinitos y los recursos, escasos: cada curva que eliges es otra que dejas.' },
  { name: 'Bosque de las Decisiones', code: 'P-2', music: 'raceForest', laps: 3, intro: '¿Qué, cómo y para quién producir? El bosque te obliga a decidir a toda velocidad.' },
  { name: 'Caverna de las Tres Leyes', code: 'P-3', music: 'raceCave', laps: 3, intro: 'Libre mercado, planificación o economía mixta: tres caminos de cristal bajo tierra.' },
  { name: 'Castillo de la CPP', code: 'P-4', music: 'raceCastle', laps: 3, intro: 'La frontera de posibilidades marca el límite. El Rey Inflación te espera entre la lava.' }
];
const FALLBACK_CHARS = [
  { id: 'heroe', name: 'Héroe Económico', weight: 'medio', stats: { speed: 3, accel: 3, handling: 3 }, colors: { a: '#12a899', b: '#ff7a1a' } },
  { id: 'gaston', name: 'Gastón Gasto', weight: 'ligero', stats: { speed: 2, accel: 5, handling: 4 }, colors: { a: '#8a4f24', b: '#5a3aa8' } },
  { id: 'koopa', name: 'Cata Crédito', weight: 'medio', stats: { speed: 3, accel: 3, handling: 4 }, colors: { a: '#2357d8', b: '#ffc61a' } },
  { id: 'rey', name: 'Rey Inflación', weight: 'pesado', stats: { speed: 5, accel: 1, handling: 2 }, colors: { a: '#e0302a', b: '#6a2cb0' } },
  { id: 'tasa', name: 'Toni Tasa', weight: 'ligero', stats: { speed: 2, accel: 4, handling: 5 }, colors: { a: '#dfe4ec', b: '#2a6fe8' } },
  { id: 'dina', name: 'Dina Dividendo', weight: 'medio', stats: { speed: 4, accel: 3, handling: 2 }, colors: { a: '#ff9ec4', b: '#1fb8a8' } },
  { id: 'princesa', name: 'Ofelia Oferta', weight: 'ligero', stats: { speed: 3, accel: 4, handling: 3 }, colors: { a: '#8a3fd8', b: '#22c8a0' } },
  { id: 'boo', name: 'Burbuja Bursátil', weight: 'ligero', stats: { speed: 2, accel: 5, handling: 3 }, colors: { a: '#bfeeff', b: '#2fc45a' } }
];

/* ─── Modo captura (QA) ─── */
const PARAMS = new URLSearchParams(location.search);
const SHOT = PARAMS.get('shot');
const NO_WRITE = SHOT != null;   /* en modo captura nunca se escribe en Supabase ni en localStorage */
/* Modo prueba del docente: ?prueba=1 y la clave del docente en esta pestaña (la pone el panel al abrir
   «PROBAR COMO DOCENTE»). Juega como «PROFESOR, PRUEBA»: no guarda nota, no gasta intentos, no guarda avance. */
const TEST_NAME = 'PROFESOR, PRUEBA';
let TEST_MODE = false;
async function checkTeacherTest() {
  if (PARAMS.get('prueba') !== '1' || NO_WRITE) return false;
  let key = null; try { key = sessionStorage.getItem('kart_docente_sesion'); } catch (e) {}
  return key || hayGoogle() ? teacherKeyOk(key) : false;
}
async function teacherKeyOk(key) {
  if (hayGoogle()) return true;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  const h = [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  let good = TEACHER_KEY_HASH;
  try { good = (await Promise.race([Store.getTeacherHash(), sleep(5000).then(() => null)])) || TEACHER_KEY_HASH; } catch (e) {}
  return h === good;
}
/* Solo QA en localhost: ?mockEngine=1 sustituye el motor por qa/ui/mock-kart.js */
const MOCK_ENGINE = PARAMS.get('mockEngine') === '1' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);

/* ─── Módulos opcionales con fallback ─── */
const mods = { KartGame: null, Sound: null, models: null, TRACKS: null, THREE: null };
let localMuted = false;
try { localMuted = localStorage.getItem(BASE_LS_KEY + '_muted') === '1'; } catch (e) {}
const Sound = {};
['init', 'playMusic', 'setMusicSpeed', 'stopMusic', 'sfx', 'setMuted', 'duck'].forEach(fn => {
  Sound[fn] = (...a) => { try { return mods.Sound && mods.Sound[fn] ? mods.Sound[fn](...a) : undefined; } catch (e) { console.warn('Sound.' + fn, e); } };
});
let audioReady = false;
function initAudio() {
  if (audioReady || !mods.Sound) return;
  audioReady = true;
  Sound.init();
  Sound.setMuted(localMuted);
}
const tracks = () => (mods.TRACKS && mods.TRACKS.length ? mods.TRACKS : FALLBACK_TRACKS);
/* i = puesto en la evaluación (0 a 3); el circuito que toca ahí lo eligió el docente (src/circuitos.js) */
const indicePista = i => { const k = S.pistas && S.pistas[i] ? Circuitos.indiceDe(S.pistas[i]) : i; return k >= 0 ? k : i; };
function track(i) { const k = indicePista(i); return Object.assign({}, FALLBACK_TRACKS[k] || {}, tracks()[k] || {}); }
const chars = () => (mods.models && Array.isArray(mods.models.CHARACTERS) && mods.models.CHARACTERS.length ? mods.models.CHARACTERS : FALLBACK_CHARS);
function charById(id) { return chars().find(c => c.id === id) || chars()[0]; }
function charColors(c) {
  const fb = FALLBACK_CHARS.find(f => f.id === c.id) || FALLBACK_CHARS[0];
  const vals = c.colors && typeof c.colors === 'object' ? Object.values(c.colors).filter(v => typeof v === 'string' && /^#|rgb|hsl/.test(v)) : [];
  return [vals[0] || fb.colors.a, vals[1] || fb.colors.b];
}

/* ══════════ ESTADO ══════════ */
const S = {
  full: '', name: '', lastname: '', course: '', heroName: 'PILOTO', characterId: 'heroe',
  plan: null, slotMap: L.emptySlotMap(WORLDS.length), answered: [],
  worldIndex: 0, clearedWorlds: [], gp: [], lapRec: {}, completed: false, finished: false, starting: false,
  carry: { coins: 0 },
  hud: { lap: 1, laps: 3, position: 8, coins: 0, item: null, itemRolling: false, speedKmh: 0, answered: 0, totalQ: 5, raceTimeMs: 0, finalLap: false },
  coinsSpent: 0, pendingName: '', pendingCourse: ''
};
let mode = 'title';   /* 'title' | 'select' | 'sala' | 'cerrada' | 'play' | 'shot' | 'results' | 'final' */
let game = null;
let pauseOpen = false, lastPauseToggle = 0;
let cardOpen = false;

/* ══════════ UTILIDADES ══════════ */
let toastTimer = 0;
function showToast(msg, ms) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms || 3000);
}
/* Red de seguridad: si el timeline no avanza (pestaña sin frames, headless, equipo lento), termina las animaciones */
function finishAnims(root, delay) {
  setTimeout(() => { try { (root.getAnimations ? root.getAnimations({ subtree: true }) : []).forEach(a => { try { if (a.effect && a.effect.getTiming().iterations !== Infinity) a.finish(); } catch (_) {} }); } catch (_) {} }, delay || 700);
}
function fmtTime(ms) {
  ms = Math.max(0, Math.floor(ms || 0));
  const m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60, r = ms % 1000;
  return m + ':' + String(s).padStart(2, '0') + '.' + String(r).padStart(3, '0');
}
function setBodyMode(m) {
  document.body.classList.toggle('is-title', m === 'title');
  document.body.classList.toggle('is-select', m === 'select');
  document.body.classList.toggle('is-playing', m === 'play' || m === 'shot');
}
function showScreen(id) {
  ['screen-title', 'screen-select', 'screen-results', 'screen-final'].forEach(s => $(s).classList.toggle('active', s === id));
  if (id) finishAnims($(id), 1600);
}
/* Iconos animados de los pilotos (modelos/iconos.py, Blender): una fila por piloto, 20 cuadros. Mientras no cargan, van las iniciales */
const ICONOS = ['heroe', 'gaston', 'koopa', 'rey', 'tasa', 'dina', 'princesa', 'boo'], ICONOS_URL = new URL('./kart/modelos/pilotos.webp', import.meta.url).href;
let iconosImg = null;
function cargarIconos() { if (iconosImg) return; iconosImg = new Image(); iconosImg.onload = () => { document.documentElement.style.setProperty('--pilotos', 'url("' + ICONOS_URL + '")'); document.body.classList.add('con-iconos'); }; iconosImg.onerror = () => { iconosImg = null; }; iconosImg.src = ICONOS_URL; }
function iconoHTML(c, i) { const f = ICONOS.indexOf(c.id); return f < 0 ? '' : '<i class="piloto3d" aria-hidden="true" style="--f:' + f + ';--d:' + (-0.37 * i).toFixed(2) + 's"></i>'; }
function emblemHTML(c, big) {
  const [a, b] = charColors(c);
  const ini = (c.name || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  return '<span class="emblem' + (big ? ' big' : '') + '" style="--a:' + a + ';--b:' + b + '">' + L.escapeHtml(ini) + '</span>';
}

/* ══════════ ICONOS DE ÍTEM (canvas) ══════════ */
const ITEM_TYPES = ['mushroom', 'shellGreen', 'shellRed', 'banana', 'star', 'coin'];
function drawItem(ctx, type, size) {
  const s = size, c = s / 2;
  ctx.clearRect(0, 0, s, s);
  if (!type) return;
  ctx.save();
  ctx.lineWidth = s * 0.04; ctx.strokeStyle = '#0b1236'; ctx.lineJoin = 'round';
  const circle = (x, y, r, fill) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); ctx.stroke(); };
  if (type === 'mushroom') {          /* Turbo: botella de nitro */
    ctx.beginPath(); ctx.roundRect(c - s * .17, c - s * .2, s * .34, s * .5, s * .08); ctx.fillStyle = '#2a6fe8'; ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.roundRect(c - s * .07, c - s * .34, s * .14, s * .14, s * .03); ctx.fillStyle = '#ff7a1a'; ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(c + s * .03, c - s * .12); ctx.lineTo(c - s * .08, c + s * .06); ctx.lineTo(c, c + s * .06); ctx.lineTo(c - s * .04, c + s * .22);
    ctx.lineTo(c + s * .08, c + s * .02); ctx.lineTo(c, c + s * .02); ctx.closePath(); ctx.fillStyle = '#ffd400'; ctx.fill(); ctx.lineWidth = s * .02; ctx.stroke();
  } else if (type === 'shellGreen' || type === 'shellRed') {   /* Engranaje (rojo = rastreador) */
    const col = type === 'shellGreen' ? '#2fb24a' : '#e52521';
    ctx.beginPath();
    for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2, r = (i % 4 < 2) ? s * .36 : s * .28; ctx.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r); }
    ctx.closePath(); ctx.fillStyle = col; ctx.fill(); ctx.stroke();
    circle(c, c, s * .13, '#fff');
    ctx.fillStyle = '#0b1236'; ctx.beginPath(); ctx.arc(c, c + s * .02, s * .055, 0, Math.PI * 2); ctx.fill();
  } else if (type === 'banana') {      /* Derrame de aceite */
    ctx.beginPath(); ctx.ellipse(c, c + s * .18, s * .36, s * .13, 0, 0, Math.PI * 2); ctx.fillStyle = '#16161c'; ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.roundRect(c - s * .16, c - s * .3, s * .32, s * .42, s * .05); ctx.fillStyle = '#ffc61a'; ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#0b1236'; ctx.fillRect(c - s * .16, c - s * .16, s * .32, s * .04); ctx.fillRect(c - s * .16, c - s * .01, s * .32, s * .04);
  } else if (type === 'star') {        /* Escudo dorado */
    ctx.beginPath(); ctx.moveTo(c, c - s * .36); ctx.bezierCurveTo(c + s * .14, c - s * .28, c + s * .24, c - s * .28, c + s * .32, c - s * .29);
    ctx.bezierCurveTo(c + s * .32, c, c + s * .22, c + s * .22, c, c + s * .36); ctx.bezierCurveTo(c - s * .22, c + s * .22, c - s * .32, c, c - s * .32, c - s * .29);
    ctx.bezierCurveTo(c - s * .24, c - s * .28, c - s * .14, c - s * .28, c, c - s * .36); ctx.closePath(); ctx.fillStyle = '#ffd400'; ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#9a5a00'; ctx.font = '900 ' + Math.round(s * .36) + 'px Nunito, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('$', c, c + s * .02);
  } else {
    circle(c, c, s * .3, '#ffcc22');
    ctx.fillStyle = '#9a5a00'; ctx.font = '900 ' + Math.round(s * .36) + 'px Nunito, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('$', c, c + s * .02);
  }
  ctx.restore();
}
let rollTimer = 0, rollIdx = 0, lastItem = undefined, lastRolling = false;
function drawEmptyItem(ctx, s) {
  ctx.clearRect(0, 0, s, s);
  ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.font = '900 ' + Math.round(s * .55) + 'px Nunito, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('?', s / 2, s / 2 + s * .03);
}
function renderItem(item, rolling) {
  const cv = $('itemCanvas'), ctx = cv.getContext('2d'), ring = cv.parentElement;
  ring.classList.toggle('has-item', !!item && !rolling);
  if (rolling && !lastRolling) {
    ring.classList.add('rolling');
    clearInterval(rollTimer);
    rollTimer = setInterval(() => { drawItem(ctx, ITEM_TYPES[rollIdx++ % ITEM_TYPES.length], cv.width); }, 75);
  }
  if (!rolling) {
    if (lastRolling) { clearInterval(rollTimer); ring.classList.remove('rolling'); ring.classList.remove('got'); void ring.offsetWidth; ring.classList.add('got'); }
    if (item !== lastItem || lastRolling) { if (item) drawItem(ctx, item, cv.width); else drawEmptyItem(ctx, cv.width); }
  }
  lastItem = item; lastRolling = rolling;
}

/* ══════════ HUD ══════════ */
function currentCoins() {
  const engineHandles = !!(game && typeof game.addCoins === 'function');
  return Math.max(0, (S.hud.coins || 0) - (engineHandles ? 0 : S.coinsSpent));
}
function answeredInWorld(wi) { return S.answered.filter(a => a.wi === wi).length; }
let lastPos = null, finalLapShown = false;
function renderHud() {
  const h = S.hud;
  const pos = Math.max(1, Math.min(8, h.position || 1));
  const pe = $('hudPos');
  if (pos !== lastPos) {
    $('hudPosNum').textContent = pos; pe.dataset.pos = pos;
    if (lastPos != null) { pe.classList.remove('pop'); void pe.offsetWidth; pe.classList.add('pop'); }
    lastPos = pos;
  }
  $('hudLap').textContent = Math.min(h.lap || 1, h.laps || 3);
  $('hudLaps').textContent = h.laps || 3;
  $('hudCoins').textContent = currentCoins();
  $('qCoins').textContent = currentCoins();
  $('hudTime').textContent = fmtTime(enLinea() ? tiempoSala() : h.raceTimeMs);
  $('hudLapTime').textContent = L.fmtMs(h.lapTimeMs);
  $('hudBest').textContent = L.fmtMs(h.bestLapMs);
  $('hudRecWrap').hidden = !(h.lapRecordMs > 0);
  $('hudRecord').textContent = L.fmtMs(h.lapRecordMs);
  const kmh = Math.round(h.speedKmh || 0);
  $('hudSpeed').textContent = kmh;
  const p = Math.min(1, kmh / 150);
  const arc = $('speedoArc'); arc.style.setProperty('--p', p.toFixed(3)); arc.style.setProperty('--c', p > .85 ? '#ff7a2a' : (p > .6 ? '#ffd400' : '#6fc3ff'));
  const totalQ = L.drawCount(WORLDS[S.worldIndex]) || 5;
  const ans = mode === 'play' ? answeredInWorld(S.worldIndex) : (h.answered || 0);
  const g = $('hudGates'), box = $('hudGatesBox');
  const txt = ans + '/' + totalQ;
  if (g.textContent !== txt) { g.textContent = txt; box.classList.remove('bump'); void box.offsetWidth; box.classList.add('bump'); }
  box.classList.toggle('done', ans >= totalQ);
  renderItem(h.item || null, !!h.itemRolling);
  if (h.finalLap && !finalLapShown) {
    finalLapShown = true;
    const b = $('finalLapBanner'); b.hidden = false;
    const sp = b.querySelector('span'); sp.style.animation = 'none'; void sp.offsetWidth; sp.style.animation = '';
    setTimeout(() => { b.hidden = true; }, 2700);
  }
  updateHintBtn();
}
function showHud(on) { $('hud').hidden = !on; }
/* ══════════ Superpoderes: recuadro transparente con 3 opciones ══════════ */
let powerKey = '';
function showPowerOffer(o) {
  const box = $('powerBox');
  const key = o.choices.map(c => c.id).join(',');
  if (key !== powerKey) {
    powerKey = key;
    $('pwChoices').innerHTML = o.choices.map((c, i) =>
      '<button class="pw-card" data-i="' + i + '"><span class="pw-k">' + (i + 1) + '</span><span class="pw-ico">' + c.icon + '</span>' +
      '<b>' + c.name + '</b><small>' + c.desc + '</small></button>').join('');
    box.hidden = false; box.classList.remove('pop'); void box.offsetWidth; box.classList.add('pop');
  }
  $('pwBar').style.width = Math.max(0, Math.min(100, o.ttl / o.ttlMax * 100)).toFixed(1) + '%';
  const t = o.target;
  $('pwTarget').textContent = t ? '🎯 Rival más cercano: ' + t.name + ' · ' + t.dist + ' m ' + (t.ahead ? 'delante' : 'detrás') : 'No hay rivales cerca';
}
function hidePowerOffer() { powerKey = ''; $('powerBox').hidden = true; }
function choosePower(i) {
  if (!game || $('powerBox').hidden || mode !== 'play' || pauseOpen || cardOpen) return false;
  game.choosePower(i);
  return true;
}
function announcePower(r) {
  const p = r.power, t = r.target;
  showToast(p.icon + ' ' + p.name + (t ? ' → ' + t.name : ' · sin rival cerca') + (r.detail ? ' (' + r.detail + ')' : ''), 2600);
}

function resetHudForRace() {
  hidePowerOffer();
  lastPos = null; finalLapShown = false; lastItem = undefined; lastRolling = false; clearInterval(rollTimer);
  $('itemCanvas').parentElement.classList.remove('rolling');
  /* mmPath no se borra aquí: cada pista envía su trazado al cargarse, justo antes de este reinicio */
  Object.assign(S.hud, { lap: 1, laps: LAPS, position: 8, item: null, itemRolling: false, speedKmh: 0, raceTimeMs: 0, finalLap: false });
}

/* Minimapa */
let mmPath = null;
function drawMinimap(data) {
  const cv = $('minimap'), ctx = cv.getContext('2d'), W = cv.width, P = 18;
  if (data && data.path && data.path.length) mmPath = data.path;
  ctx.clearRect(0, 0, W, W);
  if (!mmPath) return;
  const map = ([x, z]) => [P + x * (W - 2 * P), P + z * (W - 2 * P)];
  const path = () => { ctx.beginPath(); mmPath.forEach((pt, i) => { const [x, y] = map(pt); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath(); };
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  path(); ctx.strokeStyle = 'rgba(7,18,54,.85)'; ctx.lineWidth = 16; ctx.stroke();
  path(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 11; ctx.stroke();
  path(); ctx.strokeStyle = '#8fa3c8'; ctx.lineWidth = 6; ctx.stroke();
  const [sx, sy] = map(mmPath[0]); ctx.fillStyle = '#fff'; ctx.fillRect(sx - 6, sy - 2, 12, 4); ctx.fillStyle = '#000'; ctx.fillRect(sx - 6, sy - 2, 3, 2); ctx.fillRect(sx, sy - 2, 3, 2); ctx.fillRect(sx - 3, sy, 3, 2); ctx.fillRect(sx + 3, sy, 3, 2);
  const racers = (data && data.racers) || lastRacers || [];
  lastRacers = racers;
  /* En sala: los compañeros van con sus iniciales; los rivales de la computadora, pequeños y tenues */
  const juntos = amigos && mode === 'play' && game && game.T && game._mm && game.worldIndex === S.worldIndex && !S.clearedWorlds.includes(S.worldIndex) ? amigos.enPista(S.worldIndex) : null;
  const bola = r => {
    const [x, y] = map([r.x, r.z]);
    ctx.globalAlpha = juntos && !r.isPlayer ? 0.45 : 1;
    ctx.beginPath(); ctx.arc(x, y, r.isPlayer ? 8 : juntos ? 4 : 5.5, 0, Math.PI * 2);
    ctx.fillStyle = r.color || '#ccc'; ctx.fill(); ctx.lineWidth = r.isPlayer ? 3.5 : 2; ctx.strokeStyle = r.isPlayer ? '#fff' : '#0b1236'; ctx.stroke();
    if (r.isPlayer) { ctx.beginPath(); ctx.arc(x, y, 11.5, 0, Math.PI * 2); ctx.lineWidth = 2; ctx.strokeStyle = '#0b1236'; ctx.stroke(); }
    ctx.globalAlpha = 1;
  };
  racers.forEach(r => { if (!r.isPlayer) bola(r); });
  if (juntos) {
    /* Letra de tamaño constante en pantalla: en un mapa chico (celular) caben menos compañeros, pero se leen */
    if (performance.now() - mmMedido > 2000) { mmMedido = performance.now(); mmAncho = cv.clientWidth || W; }
    const T = game.T, mm = game._mm, letra = 10.5 * W / mmAncho, radio = letra * 0.86;
    ctx.font = '900 ' + letra.toFixed(1) + 'px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    juntos.slice(0, mmAncho < 140 ? 3 : 6).reverse().forEach(a => {   /* los más cercanos, encima */
      const i = T.wrap(T.startIndex + Math.floor(a.parte * game.laps % 1 * T.N)), [x, y] = map([(T.px[i] - mm.cx) / mm.s + 0.5, (T.pz[i] - mm.cz) / mm.s + 0.5]);
      ctx.beginPath(); ctx.arc(x, y, radio, 0, Math.PI * 2); ctx.fillStyle = a.color; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#0b1236'; ctx.stroke();
      ctx.fillStyle = '#0b1236'; ctx.fillText(a.ini, x, y + 1);
    });
  }
  racers.forEach(r => { if (r.isPlayer) bola(r); });   /* uno mismo, siempre visible */
}
let mmMedido = -1e9, mmAncho = 220;
let lastRacers = null;

/* ══════════ ROSTER Y SELECCIÓN DE ESTUDIANTE ══════════ */
/* Solo los paralelos del nivel de la ADA (1BGU, 2BGU o 3BGU) */
/* Con nóminas cargadas por el docente no se muestran cursos de otro nivel: si falta la del nivel, se avisa */
/* Curso pedido en el enlace (?curso=2BGU, ?curso=1BGU-B): acepta mayúsculas, guiones o espacios */
const URL_COURSE = (() => {
  const raw = new URLSearchParams(location.search).get('curso');
  if (!raw) return null;
  const norm = x => String(x).toUpperCase().replace(/[^0-9A-Z]/g, '');
  return Object.keys(ROSTER).find(c => norm(c) === norm(raw)) || String(raw).toUpperCase();
})();
function courses() {
  if (TAREA) return TAREA.cursos.filter(c => ROSTER[c]);
  const only = URL_COURSE || ROSTER_INFO.activeCourse;   /* curso del enlace o el habilitado en el panel: solo ese */
  if (only) return ROSTER[only] ? [only] : [];
  return Object.keys(ROSTER).sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));   /* sin curso habilitado: todos los cursos de todos los niveles */
}
/* Si el docente cambia el curso o el tema mientras esta portada está abierta, se actualiza sola (cada 10 s y al volver a la pestaña) */
let temaAlEntrar, mirandoCambios = false;
async function mirarCambios() {
  if (mirandoCambios || document.hidden || TAREA || TEST_MODE || EXAM.blocked || mode !== 'title') return; mirandoCambios = true;
  try {
    const [c, tema] = await Promise.all([URL_COURSE ? null : Store.getActiveCourse(), new URLSearchParams(location.search).get('ada') ? '' : Store.getActive()]);
    if (temaAlEntrar === undefined) temaAlEntrar = tema || '';
    if (mode !== 'title' || TEST_MODE || $('studentSelect').disabled || !$('modal-rules').hidden || /VERIFICANDO/.test($('btnStart').textContent)) return;
    if ((tema || '') !== temaAlEntrar) { try { if ($('studentSelect').value) sessionStorage.setItem(ELEGIDO, JSON.stringify([selectedCourse(), $('studentSelect').value])); } catch (e) {} location.reload(); return; }
    if (!URL_COURSE && (c || null) !== (ROSTER_INFO.activeCourse || null) && (!c || ROSTER[c])) {
      const full = $('studentSelect').value, antes = full ? selectedCourse() : ''; ROSTER_INFO.activeCourse = c || null;
      $('courseSelect').innerHTML = '<option value="">Todos los cursos</option>'; $('studentSelect').value = ''; buildRoster();
      if (full) { const op = [...$('studentSelect').options].find(o => o.value === full && o.parentNode.label === antes); if (op) { op.selected = true; onStudentChange(); } } }
  } catch (e) { /* sin red: se queda como estaba */ } finally { mirandoCambios = false; }
}
function buildRoster() {
  const csel = $('courseSelect');
  courses().forEach(c => { const o = document.createElement('option'); o.value = c; o.textContent = c; csel.appendChild(o); });
  const only = (TAREA || URL_COURSE || ROSTER_INFO.activeCourse) && courses().length === 1 ? courses()[0] : '';
  if (only) { csel.innerHTML = ''; const o = document.createElement('option'); o.value = only; o.textContent = only; csel.appendChild(o); csel.value = only; }
  fillStudents(only);
}
const claveAlumno = (full, course) => { const p = L.parseName(full); return Store.studentKey({ course, student_lastname: p.lastname, student_name: p.name }); };
function fillStudents(course) {
  const sel = $('studentSelect');
  const cur = sel.value;
  sel.innerHTML = '<option value="">Elige tu nombre</option>';
  courses().forEach(curso => {
    if (course && curso !== course) return;
    const og = document.createElement('optgroup');
    og.label = curso;
    ROSTER[curso].filter(n => !TAREA || TEST_MODE || Tareas.toca(TAREA, curso, claveAlumno(n, curso))).forEach(nombre => { const op = document.createElement('option'); op.value = nombre; op.textContent = nombre; og.appendChild(op); });
    sel.appendChild(og);
  });
  if (cur && [...sel.options].some(o => o.value === cur)) sel.value = cur;
  onStudentChange();
}
function selectedCourse() {
  const sel = $('studentSelect');
  const op = sel.options[sel.selectedIndex];
  if (op && op.parentNode && op.parentNode.tagName === 'OPTGROUP') return op.parentNode.label;
  return $('courseSelect').value || EXAM.level;
}

/* ══════════ PERSISTENCIA LOCAL ══════════ */
function getLocalAll() { try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch (e) { return {}; } }
function getLocalRecord(fullName) { return getLocalAll()[L.normalizeName(fullName)] || null; }
function saveLocalRecord(rec) {
  if (NO_WRITE || TEST_MODE || S.practica) return;
  const all = getLocalAll();
  all[L.normalizeName(rec.full)] = rec;
  try { localStorage.setItem(LS_KEY, JSON.stringify(all)); } catch (e) {}
}
function forgetLocalRecord(fullName) {
  if (NO_WRITE || TEST_MODE) return;
  const all = getLocalAll(); delete all[L.normalizeName(fullName)];
  try { localStorage.setItem(LS_KEY, JSON.stringify(all)); } catch (e) {}
}
/* Guarda la nota (sin pisar un intento ya registrado) y borra el avance, que ya no hace falta */
async function enviarNota(row) {
  const g = await I.guardarNota(Store, row);
  if (g.nueva) Store.deleteAvance(row.exam_id, Store.studentKey(row)).catch(() => {});
  return g.nueva;
}
/* Notas que no llegaron al servidor: se reenvían solas (misma clave del estudiante, no se duplican) */
const PENDING_KEY = 'kart_notas_pendientes_v1';
function getPending() { try { return JSON.parse(localStorage.getItem(PENDING_KEY) || '{}') || {}; } catch (e) { return {}; } }
function setPending(p) { try { if (Object.keys(p).length) localStorage.setItem(PENDING_KEY, JSON.stringify(p)); else localStorage.removeItem(PENDING_KEY); } catch (e) {} }
function addPending(row) { const p = getPending(); p[row.exam_id + '|' + Store.studentKey(row)] = row; setPending(p); schedulePendingRetry(); }
let pendingTimer = 0, pendingBusy = false;
function schedulePendingRetry(ms) { clearTimeout(pendingTimer); pendingTimer = setTimeout(flushPending, ms || 30000); }
async function flushPending() {
  if (pendingBusy || !Store.STORE_CONFIGURED || NO_WRITE) return;
  const p = getPending(), keys = Object.keys(p); if (!keys.length) return;
  pendingBusy = true; let sent = 0;
  for (const k of keys) {
    /* Se relee al borrar cada una: mientras se envía puede haberse agregado otra */
    try { if (await enviarNota(p[k])) sent++; const q = getPending(); if (q[k] && q[k].timestamp === p[k].timestamp) delete q[k]; setPending(q); } catch (e) { /* sigue sin conexión */ }
  }
  pendingBusy = false; const quedan = Object.keys(getPending()).length;
  if (sent) {
    showToast(sent === 1 ? '✔ Se envió al docente un resultado que había quedado pendiente.' : '✔ Se enviaron al docente ' + sent + ' resultados pendientes.');
    const st = $('saveStatus'); if (st && st.classList.contains('warn') && !quedan) { st.className = 'save-status ok'; st.textContent = '✔ Resultado guardado correctamente. ¡Buen trabajo!'; }
  }
  if (quedan) schedulePendingRetry();
}
addEventListener('online', () => schedulePendingRetry(1500));
function correctCount() { return S.answered.filter(a => a.ok).length; }
function gpPoints() { return S.gp.reduce((s, r) => s + (r.points || 0), 0); }
/* Avance: en este equipo y, además, en el servidor, para continuar en cualquier otro.
   urgente = enviar ya (tras cada respuesta); si no, como mucho cada 10 s. */
function progressRecord() {
  return {
    full: S.full, course: S.course, characterId: S.characterId,
    worldIndex: S.worldIndex, questionIndex: S.answered.length,
    plan: S.plan, slotMap: S.slotMap, pistas: S.pistas,
    correct: correctCount(), answered: S.answered, clearedWorlds: S.clearedWorlds, gp: S.gp,
    carry: S.carry, gameScore: gpPoints(), coins: currentCoins(), raceClock: S.raceClock || null,
    completed: S.completed, score: correctCount(), total: TOTAL_QUESTIONS,
    grade: L.computeGrade(correctCount(), TOTAL_QUESTIONS),
    timestamp: new Date().toISOString(), act: new Date().toISOString(),
    intento: S.intento, base: S.base || undefined, rei: S.rei, sync: S.synced || undefined, salidas: S.salidas
  };
}
function saveProgress(urgente) {
  if (!S.full) return;
  saveLocalRecord(progressRecord());
  if (S.sync && !S.completed) S.sync.marcar(urgente === true);
}
function startSync() {
  if (S.sync) S.sync.cerrar();
  S.sync = null;
  if (NO_WRITE || TEST_MODE || S.practica || Store.STORE_KIND !== 'firebase') return;
  const key = Store.studentKey({ course: S.course, student_lastname: S.lastname, student_name: S.name });
  S.sync = I.sincronizar({ Store, examId: EXAM_ID, key,
    paquete: () => I.empaquetar(progressRecord(), { lsKey: LS_KEY, nombre: S.name, apellido: S.lastname, curso: S.course, total: TOTAL_QUESTIONS }),
    alGuardar: () => { if (!S.synced) { S.synced = true; if (!S.completed) saveLocalRecord(progressRecord()); } },
    alPerder: () => { if (!S.completed && !S.cerrada) showToast(I.AVISO_PERDIDO, 15000); } });
}

/* ══════════ INTENTOS (fail-open: sin servidor se puede jugar) ══════════
   Decide si puede jugar, qué intento es y desde dónde continúa. Reglas en intentos.js. */
const validRec = r => L.isValidPlan(r.plan, WORLDS);
function checkExistingAttempt(fullName, course) {
  if (TEST_MODE) return Promise.resolve({ blocked: false, reason: 'prueba', intento: 1, rec: null });
  const pn = L.parseName(fullName);
  const key = Store.studentKey({ course, student_lastname: pn.lastname, student_name: pn.name });
  const enCola = () => getPending()[EXAM_ID + '|' + key];
  if (enCola()) return flushPending().then(() => enCola() ? { blocked: true, reason: 'cola', record: enCola(), enCola: true } : checkExistingAttempt(fullName, course));
  const local = getLocalRecord(fullName);
  if (!Store.STORE_CONFIGURED) return Promise.resolve(local && local.completed ? { blocked: true, reason: 'local', record: local } : { blocked: false, reason: 'sin-backend', intento: 1, rec: local && validRec(local) ? local : null });
  /* El servidor manda: si el docente borró la nota, el estudiante puede volver a jugar */
  return Promise.all([Store.getResult({ exam_id: EXAM_ID, course, student_lastname: pn.lastname, student_name: pn.name }), Store.getAvance(EXAM_ID, key), Store.getReinicio(EXAM_ID, key), Store.getExtra(EXAM_ID, key)])
    .then(([nota, remoto, reinicio, extra]) => {
      const found = nota && L.isCompletedRow(nota) ? nota : null;
      if (found && !I.puedeRepetir(found, extra)) return { blocked: true, reason: 'servidor', record: found };
      const intento = found ? 2 : 1;
      const rec = I.elegirAvance({ local, remoto, reinicio, intento, lsKey: LS_KEY, valido: validRec });
      if (local && local !== rec) forgetLocalRecord(fullName);
      return { blocked: false, reason: 'ok', intento, base: found || null, reinicio: reinicio || '', rec };
    })
    .catch(err => {
      if (local && local.completed) return { blocked: true, reason: 'local', record: local, sinRed: true };
      if (err.negado) return { aviso: 'El servidor no permitió verificar tu intento. Recarga la página y, si sigue igual, avísale a tu docente.' };
      console.warn('No se pudo verificar intento en Supabase:', err);
      const sigue = local && validRec(local) ? local : null;
      return { blocked: false, reason: 'sin-conexion-permitido', error: err, intento: (sigue && sigue.intento) || 1, base: (sigue && sigue.base) || null, rec: sigue };
    });
}

/* ══════════ INICIO ══════════ */
function showNameError(html, warn) { const el = $('nameError'); el.innerHTML = html; el.className = 'msg ' + (warn ? 'msg-warn' : 'msg-err') + ' show'; }
function hideNameError() { if (EXAM.blocked || $('btnStart').dataset.closed === '1') return; $('nameError').className = 'msg msg-err'; }
function onStudentChange() {
  hideNameError();
  const v = $('studentSelect').value.trim();
  const local = v ? getLocalRecord(v) : null;
  const box = $('resumeBox');
  if (local && !local.completed && ((local.answered && local.answered.length) || (local.clearedWorlds && local.clearedWorlds.length))) {
    box.hidden = false;
    const w = Math.min(local.worldIndex || 0, WORLDS.length - 1);
    box.innerHTML = '<b>¡Carrera guardada!</b> Tienes un Gran Premio a medias en este dispositivo: continúas en la pista <b>' + 'P-' + (w + 1) +
      '</b> con ' + (local.answered || []).length + ' de ' + TOTAL_QUESTIONS + ' portales respondidos.';
  } else box.hidden = true;
  $('btnStart').disabled = !v || $('btnStart').dataset.closed === '1';
  $('startHint').hidden = !!v;
  revisarPermiso(v);
}
/* Con la ADA cerrada o el juego inactivo, quien tiene permiso del docente (DEJAR TERMINAR) puede entrar igual */
S.permiso = null;
function revisarPermiso(v) {
  S.permiso = null;
  if ($('btnStart').dataset.closed !== '1' || !v || TEST_MODE || NO_WRITE || EXAM.blocked) return;
  if (TAREA) { showNameError(S.msgCierre); return; }
  if (S.msgCierre) showNameError(S.msgCierre);
  const pn = L.parseName(v), key = Store.studentKey({ course: selectedCourse(), student_lastname: pn.lastname, student_name: pn.name });
  Store.getPermiso(EXAM_ID, key).then(p => {
    if ($('studentSelect').value.trim() !== v || !Store.permisoVigente(p)) return;
    S.permiso = { nombre: v, key, intento: p.intento || 1 };
    $('btnStart').disabled = false;
    showNameError('✔ Tu docente te dejó <b>terminar tu intento</b>. Pulsa COMENZAR y continúas donde ibas.', true);
  }).catch(() => {});
}
const conPermiso = nombre => !!(S.permiso && S.permiso.nombre === nombre);
const MSG_INACTIVO = 'El juego <b>no está activo</b> en este momento. Tu docente lo activa durante la clase: quédate aquí y la página se abrirá sola.';
function cerrarPorInactivo() { S.msgCierre = MSG_INACTIVO; if (conPermiso($('studentSelect').value.trim())) return; showNameError(MSG_INACTIVO); $('btnStart').dataset.closed = '1'; $('btnStart').disabled = true; esperarActivacion(); }
/* Con el juego inactivo se pregunta cada 10 s y, al activarse, se recarga sola: así llegan también el tema y la nómina del momento */
const ELEGIDO = 'kart_elegido';
let esperando = false;
async function esperarActivacion() {
  if (esperando || TEST_MODE || NO_WRITE) return; esperando = true;
  for (;;) {
    await sleep(9000 + Math.random() * 2000);   /* repartido, para que el curso no recargue a la vez */
    if (mode !== 'title' || S.starting || TEST_MODE || !$('modal-rules').hidden || !$('modal-tkey').hidden || conPermiso($('studentSelect').value.trim())) continue;
    let activo = false; try { activo = Store.estaActivo(await Store.getEstado()); } catch (e) {}
    if (!activo || mode !== 'title' || S.starting) continue;
    try { sessionStorage.setItem(ELEGIDO, JSON.stringify([selectedCourse(), $('studentSelect').value])); } catch (e) {}
    location.reload(); return;
  }
}
let entraSolo = false;
/* Viene de otra partida de la misma sala: entra con el mismo nombre, sin volver a elegirlo */
function entrarDePaso() {
  const n = TAREA ? '' : venia(); if (!n || EXAM.blocked) return;
  if (!TEST_MODE) { const o = [...$('studentSelect').options].find(x => x.value === n); if (!o) return; o.selected = true; onStudentChange(); }
  setTimeout(() => { entraSolo = true; onStartClick(); }, 300);
}
function recuperarElegido() {
  let v = null; try { v = JSON.parse(sessionStorage.getItem(ELEGIDO) || 'null'); sessionStorage.removeItem(ELEGIDO); } catch (e) {}
  if (!v || !v[1]) return;
  const o = [...$('studentSelect').options].find(x => x.value === v[1] && x.parentNode.label === v[0]);
  if (o) { o.selected = true; onStudentChange(); }
}
/* Entrada a una tarea: internet y plazo. Devuelve lo mismo que checkExistingAttempt, o { aviso } si no puede entrar */
async function entrarTarea(fullName, course) {
  let t; try { t = await Store.getTarea(TAREA.id); } catch (e) { return { aviso: 'Para entrar a la tarea necesitas internet. Revisa tu conexión e inténtalo otra vez.' }; }
  if (!t) return { aviso: 'Esta tarea ya no está disponible. Avísale a tu docente.' };
  Object.assign(TAREA, t);
  const key = claveAlumno(fullName, course); if (!Tareas.toca(TAREA, course, key)) return { aviso: 'Esta tarea no está asignada a tu nombre. Revisa que lo hayas elegido bien o ponte en contacto con tu docente.' };
  /* el código, antes de leer su nota o su avance */
  if (TAREA.codigo) { let mal; try { mal = await Tareas.revisarCodigo(Store, ROSTER_INFO.periodKey, key, fullName); } catch (e) { mal = 'Para entrar a la tarea necesitas internet. Revisa tu conexión e inténtalo otra vez.'; } if (mal) return { aviso: L.escapeHtml(mal) }; }
  const res = await checkExistingAttempt(fullName, course), fin = Tareas.plazoDe(TAREA, key);
  if (res.blocked) return res;
  if (ahora() >= fin) { const n = res.rec ? (res.rec.answered || []).length : 0; return { aviso: 'El tiempo para esta tarea terminó el ' + L.escapeHtml(Tareas.fmtFecha(fin)) + '. ' + (n ? 'Quedó guardado lo que respondiste: ' + n + ' de ' + TOTAL_QUESTIONS + ' preguntas. Ponte en contacto con tu docente para saber cómo seguir.' : 'No tenemos respuestas tuyas. Ponte en contacto con tu docente para conversarlo.') }; }
  /* Sin saber qué hay en el servidor no se empieza: en casa permitiría jugar varias veces */
  if (res.reason === 'sin-conexion-permitido') return { aviso: 'No se pudo verificar tu intento. Revisa tu internet e inténtalo otra vez.' };
  return Object.assign(res, { plazo: fin });
}
/* Tarea ya hecha: volver a bajar el PDF y ver las respuestas */
function botonesTarea(rec) {
  if (!rec.answers) return;
  const preguntas = WORLDS.flatMap(w => w.questions), d = document.createElement('div'); d.className = 'modal-actions';
  d.innerHTML = '<button class="mk-btn mk-green mk-xs" id="tarPdf" type="button">DESCARGAR MI PDF</button><button class="mk-btn mk-blue mk-xs" id="tarRev" type="button">VER LAS RESPUESTAS</button>';
  $('nameError').append(d);
  $('tarPdf').addEventListener('click', async ev => { const b = ev.currentTarget, x = b.textContent; b.disabled = true; b.textContent = 'PREPARANDO…'; try { await Tareas.pdfDeNota(rec, TAREA, preguntas); b.textContent = '✔ PDF DESCARGADO'; } catch (e) { b.textContent = 'NO SE PUDO, INTÉNTALO OTRA VEZ'; } setTimeout(() => { b.disabled = false; b.textContent = x; }, 3000); });
  $('tarRev').addEventListener('click', () => Tareas.mostrarRevision(rec, preguntas, { esc: L.escapeHtml, explicar: L.renderExplanation }));
}
function onStartClick() {
  initAudio();
  const sel = $('studentSelect');
  const fullName = sel.value.trim();
  if (S.starting || EXAM.blocked || ($('btnStart').dataset.closed === '1' && !conPermiso(fullName))) return;
  const permiso = conPermiso(fullName) && $('btnStart').dataset.closed === '1' ? S.permiso : null;
  if (!fullName) { showNameError('Elige tu nombre de la lista para comenzar.'); sel.focus(); return; }
  hideNameError();
  S.starting = true;
  const btn = $('btnStart');
  btn.disabled = true; btn.textContent = 'VERIFICANDO…';
  const course = selectedCourse();
  (TEST_MODE || NO_WRITE || permiso || TAREA ? Promise.resolve(true) : Store.getEstado().then(e => Store.estaActivo(e), () => true)).then(activo => {
    if (!activo) { S.starting = false; btn.textContent = 'COMENZAR CARRERA'; cerrarPorInactivo(); return { blocked: false, inactivo: true }; }
    return TAREA && !TEST_MODE ? entrarTarea(fullName, course) : checkExistingAttempt(fullName, course);
  }).then(async res => {
    /* Ya tiene nota, pero su docente abrió otra partida con los mismos participantes: corre sin que su nota cambie */
    S.practica = false; const solo = entraSolo; entraSolo = false;
    if (res.blocked && !TAREA && !res.enCola && Store.STORE_KIND === 'firebase') try { const v = await getSala(); if (v && v.de && v.ada === (EXAM.code || 'original') && (v.estado === 'espera' || v.estado === 'jugando') && (!v.curso || v.curso === course)) { S.practica = true; res = { blocked: false, reason: 'practica', intento: 1, base: null, vistas: res.record, rec: null }; } } catch (e) {}
    if (res.inactivo) return;
    S.starting = false;
    btn.textContent = 'COMENZAR CARRERA';
    if (res.aviso) { btn.disabled = false; showNameError(res.aviso); Sound.sfx('wrong'); return; }
    /* El permiso vale solo para el intento que quedó a medias */
    if (permiso && !res.blocked && res.intento !== permiso.intento) { showNameError(S.msgCierre || 'Esta evaluación está cerrada.'); return; }
    S.usaPermiso = permiso;
    if (res.reason === 'sin-conexion-permitido') showNameError('No se pudo verificar el servidor, pero puedes continuar. Tu progreso se guardará localmente.', true);
    if (res.blocked) {
      btn.disabled = false;
      const rec = res.record || {};
      const nota = I.fmtNota(I.notaFinal(rec));
      const aciertos = rec.score != null ? rec.score : '?';
      const total = rec.total || TOTAL_QUESTIONS;
      const ts = rec.timestamp || res.timestamp;
      const fecha = ts ? new Date(ts).toLocaleString('es-EC') : 'fecha desconocida';
      showNameError('Ya completaste esta evaluación. Tu nota ' + (rec.intento2 ? 'final ' : '') + 'es <strong>' + nota + '</strong> sobre 10' + (rec.intento2
        ? ' (primer intento ' + I.fmtNota(I.nota1(rec)) + ', carrera extra ' + I.fmtNota(I.nota2(rec)) + ').'
        : ' (' + aciertos + ' de ' + total + ' aciertos), registrada el ' + fecha + '.') + (I.conDescuento(rec) ? ' Incluye 1 punto menos por salir del juego.' : '') +
        (res.enCola || res.sinRed ? ' No hay conexión con el servidor: revisa tu internet.' : ''));
      if (TAREA) botonesTarea(rec);
      else if (rec.answers && rec.answers.items) { const d = document.createElement('div'); d.className = 'modal-actions'; d.append(Tareas.botonPDF(rec, { titulo: EXAM.title, clase: true }, WORLDS.flatMap(w => w.questions), 'mk-btn mk-green mk-xs')); $('nameError').append(d); }
      Sound.sfx('wrong');
      return;
    }
    Sound.sfx('select');
    S.pendingAttempt = res; S.vistas = res.vistas || null;
    if (S.practica) showToast('Partida adicional: tu nota de este tema ya está guardada y no cambia.', 7000);
    openRulesModal(fullName, course);
    if (solo || S.practica) { $('rulesCheck').checked = true; $('btnAcceptRules').disabled = false; $('btnAcceptRules').click(); }
  });
}
function openRulesModal(fullName, course) {
  S.pendingName = fullName; S.pendingCourse = course;
  $('rulesCount').textContent = TOTAL_QUESTIONS;
  $('rulesWorlds').textContent = WORLDS.length; $('rulesWorldsNum').textContent = WORLDS.length;
  $('rulesLaps').textContent = LAPS + (LAPS === 1 ? ' vuelta' : ' vueltas');
  $('rulesWorldsWord').textContent = WORLDS.length === 1 ? 'pista' : 'pistas';
  { const per = WORLDS.map(w => L.drawCount(w)), mx = Math.max.apply(null, per), mn = Math.min.apply(null, per);
    $('rulesPerTrack').textContent = mn === mx ? String(mx) : mn + ' o ' + mx;
    $('rulesPts').textContent = (Math.round(L.pointsPerQuestion(TOTAL_QUESTIONS) * 100) / 100).toString().replace('.', ',');
    $('rulesHint').hidden = !!TAREA || !WORLDS.some(w => w.questions.some(q => q.explanation)); }
  { const a = S.pendingAttempt || {}, hechas = a.rec ? (a.rec.answered || []).length : 0;
    $('rulesTitle').textContent = a.intento === 2 ? 'CARRERA EXTRA' : 'REGLAS DE LA EVALUACIÓN';
    $('rulesIntentoN').textContent = '1';
    $('rulesIntento').innerHTML = (a.intento === 2
      ? 'Tu docente te habilitó esta carrera, con otras preguntas del mismo tema. En la primera sacaste <strong>' + I.fmtNota(I.nota1(a.base)) + '</strong>. Si ahora sacas más, tu nota final será el <strong>promedio</strong> de los dos; si no, se queda la primera. El ranking cuenta solo el primero.'
      : '<strong>Solo hay un intento.</strong>') +
      (TAREA ? (TEST_MODE ? '' : ' Vas a entrar como <strong>' + L.escapeHtml(fullName) + '</strong>: si no eres tú, pulsa MEJOR NO.') + ' Puedes hacerla por partes, también desde otro equipo, hasta el <strong>' + L.escapeHtml(Tareas.fmtFecha((S.pendingAttempt || {}).plazo || TAREA.fin)) + '</strong>: a esa hora se cierra, aunque estés jugando. Al fallar verás cuál era la respuesta correcta.'
        : ' Si se cierra la página, vuelve a entrar con tu nombre y continúas donde ibas, también desde otro equipo.') +
      (hechas ? ' <strong>Ahora continúas con ' + hechas + ' de ' + TOTAL_QUESTIONS + ' portales respondidos.</strong>' : ''); }
  { const n = $('notaSalidas'); if (n && TAREA) n.innerHTML = '👀 <b>No cambies de pestaña ni uses otra ventana mientras juegas.</b> La primera vez recibirás una advertencia; la segunda se te restará <b>1 punto</b> de la nota final. En celular también cuenta pasar a otra aplicación.'; }
  if (TAREA && !document.querySelector('#modal-rules .tar-regla')) { Tareas.estilos(); $('rulesBody').insertAdjacentHTML('beforebegin', Tareas.REGLA_PESTANA); }
  $('rulesCheck').checked = false;
  $('btnAcceptRules').disabled = true;
  $('modal-rules').hidden = false;
  $('btnStart').disabled = true;
  setTimeout(() => { $('rulesCheck').focus({ preventScroll: !!TAREA }); if (TAREA) document.querySelector('#modal-rules .modal-card').scrollTop = $('modal-rules').scrollTop = 0; }, 60);   /* en una tarea se lee primero la regla de la pestaña */
}
function closeRulesModal() { $('modal-rules').hidden = true; $('btnStart').disabled = !$('studentSelect').value; }

/* ══════════ MOTOR ══════════ */
const hooks = {
  onQuestionRead: (w, slot) => mode === 'play' ? onQuestionRead(w, slot) : Promise.resolve(),
  onQuestionAnswer: (w, slot, lane) => mode === 'play' ? onQuestionAnswer(w, slot, lane) : Promise.resolve(true),
  onHud: h => {
    if (!h) return;
    Object.assign(S.hud, h);
    if (mode === 'play' && h.coins != null) S.carry.coins = currentCoins();
    if (mode === 'play' && h.raceTimeMs > 0 && !S.clearedWorlds.includes(S.worldIndex)) {
      const pt = game && game.punto ? game.punto() : null; S.raceClock = Object.assign({ w: S.worldIndex, ms: h.raceTimeMs }, pt);
      if (h.raceTimeMs - (S._clockSaved || 0) > 3000) { S._clockSaved = h.raceTimeMs; saveProgress(); }
    }
    if (mode === 'play' || mode === 'shot') renderHud();
  },
  onMinimap: m => { if (m && m.path && m.path.length) mmPath = m.path; /* el trazado llega al cargar la pista, antes de pasar a modo carrera */ if (mode === 'play' || mode === 'shot') drawMinimap(m); },
  onToast: t => { if (mode === 'play' || mode === 'shot') showToast(t); },
  onRaceFinished: (w, res) => mode === 'play' ? onRaceFinished(w, res) : Promise.resolve(),
  onPauseRequest: () => { if (mode === 'play') togglePause(); },
  onGateLane: (lane, locked) => { if (mode === 'play' || mode === 'shot') onGateLane(lane, locked); },
  onPowerOffer: o => { if (mode === 'play' || mode === 'shot') showPowerOffer(o); },
  onPowerEnd: r => { hidePowerOffer(); if (r && mode === 'play') announcePower(r); }
};
function showEngineError(err) {
  const el = $('engineError');
  el.hidden = false;
  el.innerHTML = '<b>MOTOR DE CARRERAS NO DISPONIBLE</b>No se pudo cargar el motor 3D (' + L.escapeHtml(String(err && err.message || err)).slice(0, 160) +
    '). Puedes rendir la evaluación igual: las preguntas se mostrarán en modo cuestionario.';
  console.error('Motor:', err);
}
function ensureGame() {
  if (game) return game;
  if (!mods.KartGame) return null;
  try { game = new mods.KartGame($('game-root'), hooks); }
  catch (e) { mods.KartGame = null; showEngineError(e); return null; }
  return game;
}
const call = (fn, ...a) => { try { return game && typeof game[fn] === 'function' ? game[fn](...a) : undefined; } catch (e) { console.warn('game.' + fn, e); } };
function pauseGame() { if (game && !(game.isPaused && game.isPaused())) call('pause'); }
function resumeGame() { if (game && (!game.isPaused || game.isPaused())) call('resume'); }
/* loadRace resuelve tras el primer frame; si el navegador frena requestAnimationFrame no bloqueamos más de 5 s */
async function loadRaceSafe(i, opts) {
  if (!ensureGame()) return false;
  try { await Promise.race([game.loadRace(i, Object.assign({ pista: indicePista(i) }, opts)), sleep(5000)]); return true; }
  catch (e) { showEngineError(e); return false; }
}
function isTouch() { return ('ontouchstart' in window) || navigator.maxTouchPoints > 0 || matchMedia('(pointer:coarse)').matches; }

async function startAttract() {
  if (!ensureGame()) return;
  call('setTouchControls', false);
  const ok = await loadRaceSafe(0, { answeredSlots: [], characterId: 'heroe', coins: 0 });
  if (!ok) return;
  call('setAttractMode', true);
  resumeGame();
}

/* ══════════ SELECCIÓN DE PERSONAJE ══════════ */
const sel3d = { renderer: null, scene: null, camera: null, kart: null, raf: 0, thumbs: {}, ready: false };
let selIndex = 0, selResolve = null;
async function setup3D() {
  if (sel3d.ready || !mods.models || !mods.THREE || typeof mods.models.buildKart !== 'function') return false;
  try {
    const T = mods.THREE;
    const canvas = $('selCanvas');
    const r = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    r.outputColorSpace = T.SRGBColorSpace; r.toneMapping = T.ACESFilmicToneMapping;
    const scene = new T.Scene();
    scene.add(new T.HemisphereLight(0xffffff, 0x6a7aa0, 1.6));
    const dl = new T.DirectionalLight(0xffffff, 2.4); dl.position.set(3, 6, 4); scene.add(dl);
    const rim = new T.DirectionalLight(0x88bbff, 1.2); rim.position.set(-4, 3, -4); scene.add(rim);
    const disc = new T.Mesh(new T.CylinderGeometry(1.6, 1.6, 0.12, 48), new T.MeshStandardMaterial({ color: 0xffffff, roughness: .4, metalness: .1 }));
    disc.position.y = -0.06; scene.add(disc);
    const cam = new T.PerspectiveCamera(32, 1.3, 0.1, 50); cam.position.set(0, 1.4, 4.2); cam.lookAt(0, 0.55, 0);
    Object.assign(sel3d, { renderer: r, scene, camera: cam, ready: true, disc });
    /* miniaturas: una foto de cada kart */
    for (const c of chars()) {
      try {
        const k = mods.models.buildKart(c.id); k.rotation.y = -0.6; scene.add(k);
        r.setSize(320, 240, false); cam.aspect = 320 / 240; cam.updateProjectionMatrix();
        r.render(scene, cam);
        sel3d.thumbs[c.id] = canvas.toDataURL('image/png');
        scene.remove(k);
      } catch (e) { console.warn('thumb', c.id, e); }
    }
    return true;
  } catch (e) { console.warn('Vista 3D no disponible', e); sel3d.ready = false; return false; }
}
function setPreview(c) {
  const flat = $('selFlat');
  if (sel3d.ready) {
    flat.innerHTML = '';
    if (sel3d.kart) sel3d.scene.remove(sel3d.kart);
    try { sel3d.kart = mods.models.buildKart(c.id); sel3d.scene.add(sel3d.kart); } catch (e) { sel3d.kart = null; flat.innerHTML = emblemHTML(c, true); }
  } else flat.innerHTML = emblemHTML(c, true);
  $('selName').textContent = c.name;
  $('selWeight').textContent = 'PESO ' + String(c.weight || 'medio').toUpperCase();
  const all = chars().flatMap(x => Object.values(x.stats || {})).filter(v => typeof v === 'number');
  const max = Math.max(5, ...all);
  const st = c.stats || {};
  const rows = [['VELOCIDAD', st.speed], ['ACELERACIÓN', st.accel], ['MANEJO', st.handling]];
  $('selStats').innerHTML = rows.map(([k, v]) => '<div class="stat-row"><span>' + k + '</span><span class="stat-bar"><i style="width:' + Math.round(((v || 0) / max) * 100) + '%"></i></span></div>').join('');
}
function loop3D() {
  if (!sel3d.ready || mode !== 'select') return;
  const canvas = $('selCanvas'), w = canvas.clientWidth || 400, h = canvas.clientHeight || 300;
  if (canvas.width !== Math.round(w * sel3d.renderer.getPixelRatio())) { sel3d.renderer.setSize(w, h, false); sel3d.camera.aspect = w / h; sel3d.camera.updateProjectionMatrix(); }
  const t = performance.now() / 1000;
  if (sel3d.kart) {
    sel3d.kart.rotation.y = t * 0.9;
    try { mods.models.animateKart && mods.models.animateKart(sel3d.kart, { steer: Math.sin(t * 1.3) * .4, speed: 0, wheelSpin: t * 4, drift: 0, boost: false, t, hop: 0 }); } catch (e) {}
    try { mods.models.animateDriver && mods.models.animateDriver(sel3d.kart, { emotion: 'happy', t }); } catch (e) {}
  }
  sel3d.renderer.render(sel3d.scene, sel3d.camera);
  sel3d.raf = requestAnimationFrame(loop3D);
}
function pickChar(i, sound) {
  const list = chars();
  selIndex = (i + list.length) % list.length;
  [...$('selGrid').children].forEach((el, k) => { el.setAttribute('aria-selected', String(k === selIndex)); el.tabIndex = k === selIndex ? 0 : -1; });
  setPreview(list[selIndex]);
  if (sound) Sound.sfx('select');
}
async function showSelect(preselect) {
  mode = 'select'; setBodyMode('select');
  showScreen('screen-select');
  pauseGame();
  Sound.playMusic('select');
  await setup3D();
  const list = chars();
  $('selGrid').innerHTML = list.map((c, i) =>
    '<button class="char-card" role="option" style="--i:' + i + '" data-i="' + i + '" aria-label="' + L.escapeHtml(c.name) + '">' +
    '<span class="char-thumb">' + (sel3d.thumbs[c.id] ? '<img alt="" src="' + sel3d.thumbs[c.id] + '">' : emblemHTML(c)) + '</span>' +
    '<span class="char-name">' + L.escapeHtml(c.name) + '</span></button>').join('');
  $('selGrid').querySelectorAll('.char-card').forEach(b => {
    b.addEventListener('click', () => pickChar(+b.dataset.i, true));
    b.addEventListener('dblclick', () => confirmSelect());
  });
  const idx = Math.max(0, list.findIndex(c => c.id === preselect));
  pickChar(idx, false);
  setTimeout(() => { const b = $('selGrid').children[selIndex]; if (b) b.focus({ preventScroll: true }); }, 80);
  cancelAnimationFrame(sel3d.raf); loop3D();
  return new Promise(res => { selResolve = res; });
}
function confirmSelect() {
  if (mode !== 'select' || !selResolve) return;
  const c = chars()[selIndex];
  Sound.sfx('powerup');
  const r = selResolve; selResolve = null;
  cancelAnimationFrame(sel3d.raf);
  r(c.id);
}
function selectKey(e) {
  const k = e.key, cols = 4;
  if (k === 'ArrowRight') pickChar(selIndex + 1, true);
  else if (k === 'ArrowLeft') pickChar(selIndex - 1, true);
  else if (k === 'ArrowDown') pickChar(selIndex + cols, true);
  else if (k === 'ArrowUp') pickChar(selIndex - cols, true);
  else if (k === 'Enter' || k === ' ') { if (document.activeElement === $('btnSelBack')) return; e.preventDefault(); confirmSelect(); return; }
  else if (k === 'Escape') { backToTitle(); return; }
  else return;
  e.preventDefault();
  const b = $('selGrid').children[selIndex]; if (b) b.focus({ preventScroll: true });
}
function backToTitle() {
  if (mode !== 'select') return;
  selResolve = null; cancelAnimationFrame(sel3d.raf);
  mode = 'title'; setBodyMode('title'); showScreen('screen-title');
  resumeGame(); Sound.playMusic('kartTitle');
  $('btnStart').disabled = !$('studentSelect').value;
}

/* ══════════ LANZAMIENTO DEL GRAN PREMIO ══════════ */
let dejarDeVigilar = null;
/* Justo antes de correr: el docente pudo cerrar el juego, cambiar el tema o abrir una sala con otro tema mientras se leían las reglas */
async function vigente(fullName, course) {
  if (TEST_MODE || NO_WRITE || TAREA || conPermiso(fullName) || Store.STORE_KIND !== 'firebase') return true;
  const yo = EXAM.code || 'original', otra = () => { try { sessionStorage.setItem(ELEGIDO, JSON.stringify([course || selectedCourse(), fullName])); } catch (e) {} };
  try {
    const u = new URL(location.href), [e, v, tema] = await Promise.all([Store.getEstado(), getSala().catch(() => null), u.searchParams.get('ada') ? null : Store.getActive()]);
    if (!Store.estaActivo(e)) { cerrarPorInactivo(); return false; }
    if (v && v.id && (v.estado === 'espera' || v.estado === 'jugando') && (!v.curso || v.curso === course) && v.ada && v.ada !== yo && Math.abs(ahora() - Number(v.latido || 0)) < 600000) { otra(); u.searchParams.set('ada', v.ada); location.replace(u.href); return false; }
    if (tema && tema !== yo) { otra(); location.reload(); return false; }
  } catch (e) {}   /* sin red: se corre igual, como siempre */
  return true;
}
async function launchGame(fullName, course) {
  if (!(await vigente(fullName, course))) return;
  if (!fullName || !String(fullName).trim()) { showNameError('Elige tu nombre de la lista para comenzar.'); $('btnStart').disabled = !$('studentSelect').value; return; }
  S.full = fullName;
  const parsed = L.parseName(fullName);
  S.lastname = parsed.lastname; S.name = parsed.name;
  S.heroName = (String(parsed.name).trim().split(/\s+/)[0] || 'PILOTO').toUpperCase();
  S.course = course || selectedCourse();
  S.worldIndex = 0; S.answered = []; S.clearedWorlds = []; S.gp = []; S.salidas = Salidas.vacias(); S.completed = false; S.finished = false; S.llegadaSala = 0; S.raceClock = null; S._clockSaved = 0;
  S.slotMap = L.emptySlotMap(WORLDS.length); S.plan = null; S.pistas = Circuitos.pistasDe(S.settings.pistas, null); S.coinsSpent = 0; S.carry = { coins: 0 };
  const at = S.pendingAttempt || { intento: 1 }, local = at.rec;
  S.intento = at.intento || 1; S.base = S.intento === 2 ? at.base : null;
  S.synced = !!(local && local.sync); S.rei = at.reinicio != null ? at.reinicio : (local && local.rei);
  let resumed = false;
  if (local && !local.completed && validRec(local)) {
    S.plan = local.plan; S.pistas = Circuitos.pistasDe(local.pistas || null, null);   /* quien ya empezó termina en las pistas con las que empezó */
    S.slotMap = Array.isArray(local.slotMap) && local.slotMap.length === WORLDS.length ? local.slotMap : L.emptySlotMap(WORLDS.length);
    S.answered = local.answered || [];
    S.clearedWorlds = local.clearedWorlds || [];
    S.gp = local.gp || [];
    S.salidas = Salidas.volver(Salidas.leer(local.salidas), ahora(), true);   /* si quedó una salida abierta, había cerrado la página */
    S.worldIndex = Math.min(local.worldIndex || 0, WORLDS.length - 1);
    S.characterId = local.characterId || 'heroe';
    if (local.carry) S.carry = Object.assign(S.carry, local.carry);
    S.raceClock = local.raceClock || null;
    resumed = S.answered.length > 0 || S.clearedWorlds.length > 0;
  }
  if (TAREA) Tareas.protegerTexto(true);
  if (TAREA) S.salidas = Salidas.reglas(S.salidas, ahora());   /* acaba de aceptar las reglas */
  if (!S.plan) S.plan = L.buildPlan(WORLDS, Math.random, S.base || S.vistas ? I.preguntasVistas(S.base || S.vistas) : null,
    TEST_MODE || S.practica || S.rei ? null : { turno: (ROSTER[S.course] || []).indexOf(S.full), semilla: ['kart', EXAM_ID, S.course, TAREA ? TAREA.sorteo : Store.sorteoActual()].join('|') });   /* prepareAllQuestions */
  initAudio();
  const chosen = personajePrevio && !TAREA && chars().some(c => c.id === personajePrevio) ? personajePrevio : await showSelect(S.characterId);
  if (!chosen) return;
  S.characterId = chosen;
  startSync();
  saveProgress(true);
  /* Candado de clase: al acabarse los 45 minutos, o si el docente desactiva el juego, se detiene la carrera.
     No aplica a quien entró con permiso del docente (DEJAR TERMINAR) */
  if (dejarDeVigilar) dejarDeVigilar();
  dejarDeVigilar = NO_WRITE || TEST_MODE || S.usaPermiso ? null : vigilar({ leer: TAREA ? plazoTarea : Store.getEstado, avisar: t => { if (!detenido()) showToast(t, 6000); }, alCerrar: () => { if (sala) setTimeout(() => alCerrarSala(true), 6000); else alCerrarSala(true); } });   /* en sala, su propio aviso (con podio) sale antes */
  call('setAttractMode', false);
  if (S.clearedWorlds.length >= WORLDS.length && S.answered.length >= TOTAL_QUESTIONS) { endGame(); return; }   /* se cerró justo al terminar: solo faltaba guardar */
  /* Los controles se ven siempre antes del primer circuito, mientras se entra a la sala. Con la salida ya dada
     nadie espera por ellos: la pista carga debajo y la ventana se cierra al empezar el semáforo. */
  const visto = !S.clearedWorlds.length && !(S.raceClock && S.raceClock.p) ? verControles() : null;
  await unirseASala();
  if (visto && !(sala && sala.salida)) await visto;
  await startRace(S.worldIndex);
  if (resumed) showToast('Continúas tu Gran Premio: ' + S.answered.length + ' de ' + TOTAL_QUESTIONS + ' portales respondidos.', 4200);
}

async function plazoTarea() {
  const t = await Store.getTarea(TAREA.id); if (t) Object.assign(TAREA, t);
  return { activo: !!t, hasta: t ? Tareas.plazoDe(t, Store.studentKey({ course: S.course, student_lastname: S.lastname, student_name: S.name })) : null };
}

/* ══════════ CONTROLES ANTES DEL PRIMER CIRCUITO ══════════ */
let cerrarControles = null;
function verControles() {
  const m = $('modal-controles'), b = $('btnControles');
  m.classList.toggle('tactil', matchMedia('(pointer:coarse)').matches); m.hidden = false; $('ctSala').hidden = true;
  b.disabled = true; setTimeout(() => { b.disabled = false; if (!m.hidden && $('modal-tkey').hidden) b.focus({ preventScroll: true }); }, 600);   /* el ENTER con que se eligió piloto no debe cerrarla */
  return new Promise(ok => { cerrarControles = () => { cerrarControles = null; m.hidden = true; ok(); }; });
}

/* ══════════ SALA EN LÍNEA (src/sala) ══════════
   Si el docente abrió una, aquí se espera la salida; si no, se juega como siempre. La salida la da el semáforo
   de la primera pista. Solo competencia: la nota no depende de la sala. */
let sala = null, tablero = null, amigos = null;
/* Carrera en línea en marcha: todos con el reloj de la sala, que nadie puede detener. Con el podio ya mostrado, cada uno sigue a su ritmo */
const enLinea = () => !!sala && !sala.solo && !(tablero && tablero.fin) && !S.finished;
const tiempoSala = () => sala && !sala.solo ? Math.max(0, sala.hora() - sala.inicio) : 0;
/* Podio en la pantalla de cada participante, al terminar la carrera o cerrarse la sala. A quien todavía corre se le detiene
   el juego mientras lo ve y luego sigue respondiendo; si está leyendo una pregunta, se le dan unos segundos para cerrarla. */
let podioMio = null;
async function verPodio(js, yo) {
  for (let k = 0; k < 40 && !detenido() && (cardOpen || !$('screen-transition').hidden); k++) await sleep(250);   /* como mucho 10 s: una ventana sola con la pregunta abierta también lo muestra */
  const corre = mode === 'play' && !detenido(), n = js.length;
  podioMio = crearPodio({ alumno: true, alSalir: () => { if (corre && mode === 'play' && !detenido() && !pauseOpen) resumeGame(); } });
  podioMio.pintar(js, { ada: EXAM.title || '', curso: S.course, mio: yo, salir: corre ? 'SEGUIR RESPONDIENDO' : 'CONTINUAR', yo: yo && n > 1 ? 'Quedaste ' + yo.pos + '.º de ' + n : '' });
  if (corre) { for (let k = 0; k < 40 && !podioMio.abierto; k++) await sleep(150); if (podioMio.abierto && mode === 'play' && !detenido()) pauseGame(); }
}
function marcarLlegada() { if (enLinea() && !S.llegadaSala && S.clearedWorlds.length >= WORLDS.length) S.llegadaSala = Math.max(1, Math.round(tiempoSala() / 1000)); }
async function unirseASala() {
  mode = 'sala';
  if (NO_WRITE || TAREA || Store.STORE_KIND !== 'firebase') return;
  const avisar = setInterval(() => { if (document.querySelector('.sala-espera .sala-n')) { $('ctSala').hidden = false; clearInterval(avisar); } }, 300);
  sala = await entrarSala({ personaje: S.characterId, sesion: { prueba: TEST_MODE, examen: { codigo: EXAM.code || 'original', titulo: EXAM.title || '' }, estudiante: { completo: S.full, curso: S.course, nombre: S.name, apellido: S.lastname } } });
  clearInterval(avisar); if (!sala || !sala.salida) $('ctSala').hidden = true;
  if (!sala) return;
  tablero = tableroSala(sala, { alTerminar: s => { call('setEnVivo', false); if (!S.finished) showToast(textoFin(s), 7000); } });
  if (!sala.solo) amigos = crearCompaneros(sala, tablero.caja);
  document.body.classList.toggle('en-sala', !sala.solo);
  sala.alCerrarse(() => alCerrarSala());
  if (!sala.solo) sala.alPodio(verPodio);
  sala.mover(posicionSala, dormirOculto);
  if (!sala.solo) transmitirCamara(sala.yoId, estadoCamara);
  if (!sala.solo) { ensureGame(); call('setEnVivo', true); setInterval(() => { if (enLinea() && mode === 'play') $('hudTime').textContent = fmtTime(tiempoSala()); }, 100); }
}
/* Lo que ve la cámara del docente: solo dónde van los karts. Nada de la pregunta ni de la respuesta */
function estadoCamara() {
  if (!enLinea() || S.finished) return { fase: 'fin' };
  const corre = mode === 'play' && game && game.track && game.worldIndex === S.worldIndex && $('screen-transition').hidden && !S.clearedWorlds.includes(S.worldIndex);
  if (!corre) return { fase: S.clearedWorlds.length >= WORLDS.length ? 'fin' : 'entre' };
  return { fase: game.freeze || cardOpen ? 'lee' : 'corre', pista: track(S.worldIndex).code, puesto: S.worldIndex, piloto: S.characterId, karts: call('paraCamara') };
}
/* Parte recorrida de la pista actual (0 a 1). En el motor, la vuelta 1 empieza en progress = largo de la pista */
function parteDePista() {
  const i = S.worldIndex; if (S.clearedWorlds.includes(i)) return 0;
  if (!game || !game.player || !game.T || game.worldIndex !== i || mode !== 'play') return mods.KartGame ? 0 : answeredInWorld(i) / (L.drawCount(WORLDS[i]) || 1);
  return Math.max(0, Math.min(0.999, (game.player.k.progress / game.T.length - 1) / game.laps)) || 0;
}
function posicionSala() {
  const hechas = S.clearedWorlds.length, av = hechas + parteDePista();
  marcarLlegada();   /* llega primero quien cruza antes la última meta, con el reloj común */
  const enPista = game && game.worldIndex === S.worldIndex && !S.gp.some(r => r.w === S.worldIndex) ? game.raceTime || 0 : 0;
  return { lugar: S.worldIndex, dx: (S.gp.reduce((s, r) => s + (r.timeMs || 0), 0) + enPista) / 1000, dy: S.answered.length, puntos: Math.round(av * 1000), prog: av / WORLDS.length, llegada: S.llegadaSala || 0 };
}
/* El docente cerró la sala o se acabó el tiempo de clase (porHora): se detiene la carrera. Con todo respondido se registra la nota; si faltan portales,
   el avance queda guardado sin nota y sin gastar el intento. */
function alCerrarSala(porHora) {
  if (tablero) tablero.quitar();
  if (detenido()) return;
  const completo = S.answered.length >= TOTAL_QUESTIONS, i = S.worldIndex;
  if (completo && !S.clearedWorlds.includes(i) && !S.gp.some(r => r.w === i)) {
    /* Pista sin terminar: se anota el tiempo que habría hecho a su propio ritmo, para que cortar la carrera no dé ventaja en el ranking */
    const f = parteDePista(), ms = game && game.worldIndex === i ? game.raceTime || 0 : (S.raceClock && S.raceClock.ms) || 0, pos = (game && game.player && game.player.position) || 8;
    if (ms > 0) S.gp.push({ w: i, position: pos, timeMs: Math.round(ms / Math.max(0.1, f)), points: GP_POINTS[pos - 1] || 0, lapsMs: ((game && game.lapTimes) || []).slice() });
  }
  if (!completo) saveProgress(true);
  mode = 'cerrada'; S.cerrada = true; if (cerrarControles) cerrarControles();
  pauseGame(); call('setTouchControls', false); hidePowerOffer(); hideBanner(); hideResultToast(); Sound.duck(false); Sound.stopMusic();
  card = null; cardOpen = false; pauseOpen = false; document.body.classList.remove('card-open');
  ['modal-question', 'modal-pause', 'modal-howto', 'screen-transition'].forEach(id => { $(id).hidden = true; });
  if (completo) { endGame(); return; }
  showHud(false);
  if (porHora && TAREA) Tareas.avisoPlazo(S.answered.length, TOTAL_QUESTIONS); else if (porHora) avisoTiempo(S.answered.length, TOTAL_QUESTIONS); else { avisoCerrada(textoCerrada(S.answered.length, TOTAL_QUESTIONS).replace(/Todavía no tienes nota.*$/, S.answered.length ? 'Deja abierta esta página: si tu docente te pone la nota ahora, aparecerá aquí.' : 'Todavía no tienes nota.')); if (S.answered.length) esperarNota(); }
}
/* Carrera terminada por el docente: la nota que registre aparece sola en la pantalla del estudiante */
async function esperarNota() {
  const fila = { exam_id: EXAM_ID, course: S.course, student_lastname: S.lastname, student_name: S.name }; if (NO_WRITE || TEST_MODE) return;
  if (S.practica) { const a = document.querySelector('.sala-cerrada p'); if (a) a.textContent = 'Tu docente terminó la partida adicional. Tu nota de este tema ya estaba guardada y no cambia.'; return; }
  for (let k = 0; k < 90; k++) {
    await sleep(k < 30 ? 4000 : 10000); const p = document.querySelector('.sala-cerrada p'); if (!p) return;
    try { const r = await Store.getResult(fila), este = r && (S.intento === 2 ? r.intento2 : r); if (!este || !este.answers || este.answers.completed !== true) continue;
      p.textContent = 'Tu docente terminó la carrera y registró tu nota: ' + I.fmtNota(este.grade) + ' sobre 10. Acertaste ' + (este.score || 0) + ' de ' + (este.total || 0) + (este.answers.nota_sobre === 'respondidas' ? ' preguntas respondidas.' : ' preguntas.') + (S.intento === 2 ? ' Tu nota final es ' + I.fmtNota(I.notaFinal(r)) + '.' : '');
      forgetLocalRecord(S.full);   /* ya tiene nota: no ofrecer la carrera a medias */
      { const v = document.querySelector('.sala-cerrada button'), d = document.createElement('div'); d.style.margin = '10px 0'; d.append(Tareas.botonPDF(r, { titulo: EXAM.title, clase: true }, WORLDS.flatMap(w => w.questions), v ? v.className : 'mk-btn mk-green mk-xs')); p.after(d); } return; } catch (e) {}
  }
}
const detenido = () => S.cerrada || S.finished;

/* Presentación de la pista + carga + semáforo */
async function startRace(i) {
  cargarIconos();
  if (detenido()) return;
  S.worldIndex = i; S.coinsSpent = 0;
  saveProgress();
  mode = 'play'; setBodyMode('play');
  showScreen(null); showHud(false); hideBanner();
  const tr = track(i), c = charById(S.characterId);
  $('trCode').textContent = 'PISTA P-' + (i + 1);   /* el orden en que se corre, no el código del circuito */
  if ($('trLaps')) $('trLaps').textContent = LAPS + (LAPS === 1 ? ' VUELTA' : ' VUELTAS');
  $('trName').textContent = tr.name;
  $('trIntro').textContent = (EXAM.custom ? WORLDS[i].subtopic : tr.intro) || WORLDS[i].subtopic || '';
  const left = L.drawCount(WORLDS[i]) - answeredInWorld(i);
  $('trGates').textContent = left > 0 ? left + ' PORTALES' : 'PORTALES COMPLETOS';
  $('trChar').textContent = String(c.name).toUpperCase();
  $('screen-transition').hidden = false;
  Sound.stopMusic();
  const t0 = performance.now();
  let ok = false;
  if (ensureGame()) {
    call('setAttractMode', false);
    ok = await loadRaceSafe(i, { answeredSlots: S.answered.filter(a => a.wi === i).map(a => a.slot), gateCount: L.drawCount(WORLDS[i]), laps: LAPS, powers: S.settings.powers !== false, characterId: S.characterId, coins: S.carry.coins || 0, lapRecordMs: (S.lapRec[track(i).code || ''] || {}).ms || 0,
      startTimeMs: S.raceClock && S.raceClock.w === i && !TEST_MODE ? S.raceClock.ms : 0,
      retomar: S.raceClock && S.raceClock.w === i && !TEST_MODE ? S.raceClock : null });
    S._clockSaved = S.raceClock && S.raceClock.w === i ? S.raceClock.ms : 0;
    if (ok) pauseGame();
  }
  const wait = 2600 - (performance.now() - t0);
  if (wait > 0) await sleep(wait);
  if (detenido()) { pauseGame(); return; }
  $('screen-transition').hidden = true;
  resetHudForRace();
  showHud(true); renderHud();
  if (cerrarControles) { const f = ok && enLinea() ? (sala.inicio - sala.hora()) / 1000 - 4.6 : 0; if (f > 0.2) setTimeout(() => { if (cerrarControles) cerrarControles(); }, f * 1000); else cerrarControles(); }
  if (ok) {
    call('setTouchControls', isTouch());
    resumeGame();
    /* En línea la primera salida es a la misma hora para todos; quien llega tarde o retoma la pista sale con un semáforo corto */
    const faltan = enLinea() && !sala.salio ? (sala.inicio - sala.hora()) / 1000 : null, retoma = !!(S.raceClock && S.raceClock.w === i && S.raceClock.p);
    if (sala) sala.salio = true;
    call('startCountdown', retoma ? 0 : faltan);
    Sound.playMusic(tr.music || 'raceOverworld');
  } else runQuizFallback(i);
}

/* Sin motor: los portales se responden en secuencia como cuestionario */
async function runQuizFallback(i) {
  showHud(false);
  const n = L.drawCount(WORLDS[i]);
  for (let s = 0; s < n; s++) {
    if (detenido()) return;
    if (S.answered.some(a => a.wi === i && a.slot === s)) continue;
    const pos = L.assignSlot(S.slotMap, S.plan, i, s);
    if (pos == null) continue;
    saveProgress();
    await openCard('quiz', { wi: i, slot: s, pos, view: L.questionView(WORLDS, S.plan, i, pos), number: S.answered.length + 1 });
  }
  if (detenido()) return;
  if (!S.clearedWorlds.includes(i)) S.clearedWorlds.push(i);
  saveProgress();
  afterRace(i);
}

/* ══════════ PORTALES DE PREGUNTA ══════════ */
let active = null;   /* { wi, slot, pos, view, number } */
function onQuestionRead(wi, slot) {
  if (S.finished) return Promise.resolve();
  if (S.answered.some(a => a.wi === wi && a.slot === slot)) return Promise.resolve();
  const pos = L.assignSlot(S.slotMap, S.plan, wi, slot);
  if (pos == null) return Promise.resolve();
  saveProgress();   /* el mapeo slot→pregunta queda persistido */
  active = { wi, slot, pos, view: L.questionView(WORLDS, S.plan, wi, pos), number: S.answered.length + 1 };
  return openCard('read', active).then(() => showBanner(active));
}
function onQuestionAnswer(wi, slot, lane) {
  hideBanner();
  const prev = S.answered.find(a => a.wi === wi && a.slot === slot);
  if (prev) return Promise.resolve(prev.ok);
  const pos = L.assignSlot(S.slotMap, S.plan, wi, slot);
  if (pos == null) return Promise.resolve(true);
  const ctx = (active && active.wi === wi && active.slot === slot) ? active : { wi, slot, pos, view: L.questionView(WORLDS, S.plan, wi, pos), number: S.answered.length + 1 };
  active = null;
  const idx = Math.max(0, Math.min(3, lane | 0));
  const ok = recordAnswer(ctx, idx);
  showResultToast(ctx, idx, ok);   /* aviso transparente: la carrera NO se detiene */
  return Promise.resolve(ok);
}
/* Resultado del portal sin pausar: panel semitransparente que no recibe clics y se va solo */
let resultTimer = 0;
function showResultToast(ctx, selectedIdx, ok) {
  const { view } = ctx, c = view.answerIdx, el = $('qResult');
  const exp = view.explanation ? String(view.explanation).split('\n').map(s => s.trim()).filter(Boolean).join(' ') : '';
  el.className = ok ? 'ok' : 'bad';
  el.innerHTML = '<div class="qr-head"><b>' + (ok ? '¡CORRECTO!' : '¡INCORRECTO!') + '</b><span>' +
    (ok ? 'Mega turbo y 3 monedas' : 'Elegiste ' + LETTERS[selectedIdx]) + '</span></div>' +
    (ok ? '' : '<div class="qr-line">La correcta era la <b>' + LETTERS[c] + '</b>: ' + L.escapeHtml(view.options[c]) + '</div>') +
    (exp ? '<div class="qr-exp">' + L.escapeHtml(exp) + '</div>' : '');
  el.hidden = false;
  el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
  Sound.sfx(ok ? 'correct' : 'wrong');
  clearTimeout(resultTimer);
  const ms = ok ? (exp ? 4500 : 2500) : (exp ? 7000 : 5000);
  resultTimer = setTimeout(hideResultToast, ms);
}
function hideResultToast() { clearTimeout(resultTimer); const el = $('qResult'); if (el) el.hidden = true; }
function recordAnswer(ctx, selectedIdx) {
  const { view } = ctx, w = WORLDS[ctx.wi];
  const ok = selectedIdx === view.answerIdx;
  if (ctx.record !== false) {
    S.answered.push({
      qi: S.answered.length, wi: ctx.wi, slot: ctx.slot, id: view.id,
      q: view.q, options: view.options, correctIdx: view.answerIdx, selectedIdx, ok,
      subtopic: view.subtopic || w.subtopic || '', difficulty: view.difficulty || 1,
      explanation: view.explanation || '', hint: !!ctx.hint
    });
    if (TAREA) S.salidas = Salidas.respondio(S.salidas, ahora(), S.answered.length, ok);
    saveProgress(true);
  }
  return ok;
}

/* Banner compacto mientras conduce */
let enCamino = 0;   /* pregunta a la vista mientras conduce hacia el portal */
function showBanner(ctx) {
  hideResultToast(); enCamino = ctx.number;
  $('qbTag').innerHTML = 'PORTAL ' + ((ctx.slot | 0) + 1) + '/' + L.drawCount(WORLDS[ctx.wi]) + '<small>· P' + ctx.number + '/' + TOTAL_QUESTIONS + '</small>';
  $('qBanner').classList.remove('has-lane', 'locked');
  $('qbLane').textContent = '¡ELIGE TU CARRIL!';
  $('qbText').textContent = ctx.view.q;
  $('qbOpts').innerHTML = ctx.view.options.map((o, i) => '<div class="qb-opt"><b>' + LETTERS[i] + '</b><span>' + L.escapeHtml(o) + '</span></div>').join('');
  $('qBanner').hidden = false;
  document.body.classList.add('has-banner');
}
function hideBanner() { enCamino = 0; $('qBanner').hidden = true; document.body.classList.remove('has-banner'); }
/* El motor informa el carril actual frente al portal y si ya quedó bloqueado */
function onGateLane(lane, locked) {
  if ($('qBanner').hidden) return;
  const b = $('qBanner'), opts = [...$('qbOpts').children];
  const valid = lane != null && lane >= 0 && lane < opts.length;
  b.classList.toggle('has-lane', valid);
  b.classList.toggle('locked', !!locked && valid);
  opts.forEach((o, i) => { o.classList.toggle('active', valid && i === lane); o.classList.toggle('locked', !!locked && valid && i === lane); });
  if (valid) $('qbLane').textContent = locked ? '🔒 CARRIL ' + LETTERS[lane] + ' BLOQUEADO' : 'ESTÁS EN EL CARRIL ' + LETTERS[lane] + ' · ¡ELIGE TU CARRIL!';
}

/* Tarjeta: modos 'read' (leer antes del portal), 'feedback' (tras cruzar), 'quiz' (sin motor: se responde con clic) */
let card = null;
function openCard(kind, ctx, selectedIdx) {
  return new Promise(resolve => {
    card = { kind, ctx, resolve, answered: kind === 'feedback', focus: 0 };
    cardOpen = true;
    const { view } = ctx, w = WORLDS[ctx.wi], tr = track(ctx.wi);
    $('qMeta').textContent = 'Pregunta ' + ctx.number + ' de ' + TOTAL_QUESTIONS + ' · Pista P-' + (ctx.wi + 1) + ' · ' + tr.name;
    $('qTopic').textContent = view.subtopic || w.subtopic || 'Economía';
    $('qText').textContent = view.q;
    const wrap = $('qOptions');
    const tag = kind === 'quiz' ? 'button' : 'div';
    wrap.innerHTML = view.options.map((o, i) =>
      '<' + tag + (tag === 'button' ? ' type="button"' : ' role="listitem"') + ' class="opt" data-i="' + i + '" aria-label="Opción ' + LETTERS[i] + ': ' + L.escapeHtml(o) + '">' +
      '<span class="letter" aria-hidden="true">' + LETTERS[i] + '</span><span class="otext">' + L.escapeHtml(o) + '</span></' + tag + '>').join('');
    if (kind === 'quiz') wrap.querySelectorAll('button.opt').forEach(b => {
      b.addEventListener('click', () => quizAnswer(+b.dataset.i));
      b.addEventListener('focus', () => { if (card) card.focus = +b.dataset.i; });
    });
    $('qHint').hidden = true; $('qHint').innerHTML = '';
    $('qFeedback').hidden = true; $('qFeedback').className = 'q-feedback';
    $('qInstr').hidden = kind !== 'read';
    $('btnGo').hidden = kind !== 'read';
    $('btnContinue').hidden = true;
    if (kind === 'feedback') showFeedback(selectedIdx);
    updateHintBtn();
    $('qCoins').textContent = currentCoins();
    const m = $('modal-question');
    $('qCard').classList.remove('closing');
    m.hidden = false;
    document.body.classList.add('card-open');
    m.scrollTop = 0; $('qCard').querySelector('.q-body').scrollTop = 0;
    m.querySelectorAll('.q-flash, .q-card').forEach(el => { el.style.animation = 'none'; void el.offsetWidth; el.style.animation = ''; });
    finishAnims(m, 700);
    Sound.duck(true);
    if (kind === 'read') Sound.sfx('gateOpen');
    setTimeout(() => {
      const f = kind === 'read' ? $('btnGo') : (kind === 'quiz' ? wrap.querySelector('.opt') : $('btnContinue'));
      if (f) f.focus({ preventScroll: true });
    }, 360);
  });
}
function showFeedback(selectedIdx) {
  const { view } = card.ctx;
  const correctIdx = view.answerIdx, ok = selectedIdx === correctIdx;
  card.answered = true;
  $('qOptions').querySelectorAll('.opt').forEach((b, i) => {
    if (b.tagName === 'BUTTON') b.disabled = true;
    if (i === correctIdx) { b.classList.add('correct'); b.insertAdjacentHTML('beforeend', '<span class="mark" aria-hidden="true">✔</span>'); }
    else if (i === selectedIdx) { b.classList.add('wrong'); b.insertAdjacentHTML('beforeend', '<span class="mark" aria-hidden="true">✖</span>'); }
    else b.classList.add('dim');
  });
  const fb = $('qFeedback');
  fb.className = 'q-feedback ' + (ok ? 'ok' : 'bad');
  fb.innerHTML = '<div class="fb-title">' + (ok ? '¡CORRECTO!' : '¡INCORRECTO!') +
    '<span class="fb-sub">' + (ok ? '¡Mega turbo y 3 monedas!' : 'La correcta era la ' + LETTERS[correctIdx]) + '</span></div>' +
    '<div class="fb-pick">Elegiste el carril <b>' + LETTERS[selectedIdx] + '</b>: ' + L.escapeHtml(view.options[selectedIdx]) + '</div>' +
    '<div class="exp-block"><span class="exp-head">EXPLICACIÓN</span>' + L.renderExplanation(view.explanation) + '</div>';
  fb.hidden = false;
  $('qInstr').hidden = true; $('btnGo').hidden = true;
  Sound.sfx(ok ? 'correct' : 'wrong');
  updateHintBtn();
  $('btnContinue').hidden = false;
  finishAnims(fb, 500);
  setTimeout(() => { $('btnContinue').focus({ preventScroll: true }); const body = $('qCard').querySelector('.q-body'); body.scrollTo({ top: Math.max(0, fb.offsetTop - 8), behavior: 'smooth' }); }, 120);
}
function quizAnswer(i) {
  if (!card || card.kind !== 'quiz' || card.answered) return;
  recordAnswer(card.ctx, i);
  showFeedback(i);
}
function closeCard() {
  if (!card) return;
  if (card.kind !== 'read' && !card.answered) return;
  const st = card; card = null;
  $('qCard').classList.add('closing');
  Sound.sfx(st.kind === 'read' ? 'boost' : 'select');
  setTimeout(() => { $('modal-question').hidden = true; document.body.classList.remove('card-open'); cardOpen = false; Sound.duck(false); st.resolve(); }, 260);
}
function updateHintBtn() {
  const b = $('btnHint');
  if (!card) return;
  const enough = currentCoins() >= L.HINT_COST;
  b.hidden = !!TAREA || !card.ctx.view.explanation || card.answered;
  b.disabled = !enough || !!card.ctx.hint;
  b.title = card.ctx.hint ? 'Ya usaste la pista' : (enough ? 'Gasta 2 monedas para ver una pista' : 'Necesitas 2 monedas para una pista');
}
function useHint() {
  if (TAREA || !card || card.answered || card.ctx.hint || !card.ctx.view.explanation) return;
  if (currentCoins() < L.HINT_COST) { showToast('No tienes suficientes monedas para una pista.'); Sound.sfx('wallBump'); return; }
  if (game && typeof game.addCoins === 'function') { call('addCoins', -L.HINT_COST); S.hud.coins = Math.max(0, (S.hud.coins || 0) - L.HINT_COST); }
  else S.coinsSpent += L.HINT_COST;
  card.ctx.hint = true;
  Sound.sfx('coin');
  const hint = $('qHint');
  hint.innerHTML = '<b>PISTA</b>' + L.escapeHtml(String(card.ctx.view.explanation).split('\n')[0]);
  hint.hidden = false;
  renderHud(); updateHintBtn();
}
function cardKey(e) {
  const k = e.key;
  if (!card) return;
  const lk = k.length === 1 ? k.toLowerCase() : k;
  if (lk === 'h' && !card.answered) { e.preventDefault(); useHint(); return; }
  if (card.kind === 'quiz' && !card.answered) {
    const map = { '1': 0, '2': 1, '3': 2, '4': 3, 'a': 0, 'b': 1, 'c': 2, 'd': 3 };
    if (lk in map && !e.ctrlKey && !e.metaKey) { e.preventDefault(); quizAnswer(map[lk]); return; }
    const opts = [...$('qOptions').children], cols = matchMedia('(max-width:760px)').matches ? 1 : 2;
    let f = Math.max(0, opts.indexOf(document.activeElement));
    if (k === 'ArrowDown') f = Math.min(3, f + cols); else if (k === 'ArrowUp') f = Math.max(0, f - cols);
    else if (k === 'ArrowRight') f = Math.min(3, f + 1); else if (k === 'ArrowLeft') f = Math.max(0, f - 1);
    else if (k === 'Enter' || k === ' ') { if (opts.includes(document.activeElement)) { e.preventDefault(); quizAnswer(opts.indexOf(document.activeElement)); } return; }
    else return;
    e.preventDefault(); opts[f].focus(); return;
  }
  if (k === 'Enter' || (k === ' ' && card.answered)) {
    if (document.activeElement === $('btnHint')) return;
    e.preventDefault(); closeCard();
  }
}

/* ══════════ RESULTADOS DE CARRERA ══════════ */
function onRaceFinished(w, res) {
  res = res || {};
  const pos = Math.max(1, Math.min(8, res.position || 8));
  S.gp = S.gp.filter(r => r.w !== w);
  const lapsMs = Array.isArray(res.lapsMs) ? res.lapsMs.map(x => Math.round(x)).filter(x => x > 0) : [];
  S.gp.push({ w, position: pos, timeMs: res.timeMs || 0, points: GP_POINTS[pos - 1] || 0, lapsMs });
  S.raceClock = null; S._clockSaved = 0;
  const tc = track(w).code || '', best = lapsMs.length ? Math.min(...lapsMs) : 0;
  if (best && (!S.lapRec[tc] || best < S.lapRec[tc].ms)) S.lapRec[tc] = { ms: best, name: 'TÚ', track: track(w).name };
  if (!S.clearedWorlds.includes(w)) S.clearedWorlds.push(w);
  marcarLlegada();
  S.carry.coins = currentCoins();
  saveProgress(true);
  hideBanner(); hideResultToast();
  return showResults(w, res).then(() => { setTimeout(() => afterRace(w), 0); });
}
function showResults(w, res) {
  return new Promise(resolve => {
    mode = 'results'; setBodyMode('results');
    showHud(false);
    const tr = track(w);
    $('resTrack').textContent = 'P-' + (w + 1) + ' · ' + String(tr.name).toUpperCase();
    let rows = Array.isArray(res.results) && res.results.length ? res.results.slice() : [{ characterId: S.characterId, name: charById(S.characterId).name, timeMs: res.timeMs, position: res.position || 1 }];
    rows.sort((a, b) => (a.position || 99) - (b.position || 99));
    $('resTable').innerHTML = rows.map((r, i) => {
      const c = charById(r.characterId) || { name: r.name };
      const me = (r.position === res.position) || (res.position == null && r.characterId === S.characterId);
      return '<li class="res-row' + (me ? ' me' : '') + '" style="--i:' + i + '">' +
        '<span class="res-pos">' + (r.position || i + 1) + 'º</span>' +
        '<span class="res-av">' + emblemHTML(Object.assign({}, c, { name: r.name || c.name })) + iconoHTML(c, i) + '</span>' +
        '<span class="res-name">' + (me ? L.escapeHtml(S.heroName || 'TÚ') + '<small>' + L.escapeHtml(r.name || c.name) + '</small>' : L.escapeHtml(r.name || c.name)) + '</span>' +
        '<span class="res-time">' + (r.timeMs ? fmtTime(r.timeMs) : '--:--.---') + '</span>' +
        '<span class="res-pts">+' + (GP_POINTS[(r.position || i + 1) - 1] || 0) + '</span></li>';
    }).join('');
    const ans = S.answered.filter(a => a.wi === w);
    const myLaps = ((S.gp.find(r => r.w === w) || {}).lapsMs) || [];
    const bestI = myLaps.length ? myLaps.indexOf(Math.min(...myLaps)) : -1;
    const rec = S.lapRec[tr.code || ''];
    $('resLaps').innerHTML = myLaps.length ? 'Tus vueltas: ' + myLaps.map((ms, i) => '<span class="' + (i === bestI ? 'best' : '') + '">V' + (i + 1) + ' ' + L.fmtMs(ms) + '</span>').join(' ') +
      (rec ? ' · Récord de la pista: <b>' + L.fmtMs(rec.ms) + '</b> (' + L.escapeHtml(rec.name) + ')' : '') : '';
    $('resGates').innerHTML = 'Portales respondidos en esta pista: <b>' + ans.length + '/' + L.drawCount(WORLDS[w]) + '</b> · Puntos del Gran Premio: <b>' + gpPoints() + '</b>';
    $('btnResNext').textContent = w + 1 < WORLDS.length ? 'SIGUIENTE PISTA ▶' : 'VER MI NOTA ▶';
    showScreen('screen-results');
    Sound.playMusic('results');
    setTimeout(() => $('btnResNext').focus({ preventScroll: true }), 400);
    $('btnResNext').onclick = () => { $('btnResNext').onclick = null; Sound.sfx('select'); showScreen(null); resolve(); };
  });
}
function afterRace(w) {
  if (detenido()) return;
  if (w + 1 < WORLDS.length) startRace(w + 1);
  else endGame();
}

/* ══════════ PAUSA ══════════ */
function togglePause(force) {
  const now = performance.now();
  if (force === undefined && now - lastPauseToggle < 200) return;
  lastPauseToggle = now;
  const open = force !== undefined ? force : !pauseOpen;
  if (open === pauseOpen || (open && podioMio && podioMio.abierto)) return;
  if (open && (cardOpen || !$('screen-transition').hidden || mode !== 'play')) return;
  pauseOpen = open;
  $('modal-pause').hidden = !open;
  /* En línea se abre el menú, pero la carrera y el reloj siguen */
  const vivo = enLinea(); $('pauseTitle').textContent = vivo ? 'MENÚ' : 'PAUSA'; $('pauseVivo').hidden = !vivo;
  call('setInputEnabled', !(vivo && open));
  if (open) { if (!vivo) pauseGame(); Sound.sfx('pause'); Sound.duck(true); updateSoundLabels(); setTimeout(() => $('btnResume').focus(), 50); }
  else { $('modal-howto').hidden = true; Sound.duck(false); Sound.sfx('pause'); if (!vivo || (game && game.isPaused && game.isPaused())) resumeGame(); }
}

/* ══════════ SONIDO ══════════ */
function setMuted(m) {
  localMuted = !!m;
  try { if (!NO_WRITE) localStorage.setItem(BASE_LS_KEY + '_muted', localMuted ? '1' : '0'); } catch (e) {}
  initAudio();
  Sound.setMuted(localMuted);
  if (!localMuted && mode === 'title') Sound.playMusic('kartTitle');
  updateSoundLabels();
}
function updateSoundLabels() {
  const t = localMuted ? '♪ SONIDO: NO' : '♪ SONIDO: SÍ';
  $('btnSoundTitle').textContent = t; $('btnSoundTitle').setAttribute('aria-pressed', String(!localMuted));
  $('btnPauseSound').textContent = t;
  $('hudSound').classList.toggle('muted', localMuted);
}

/* ══════════ FINAL ══════════ */
function endGame() {
  if (S.finished) return;
  S.finished = true; S.completed = true;
  if (tablero) tablero.quitar();
  if (sala) sala.terminar().then(s => { const t = tarjetaSala(tablero.fin || s, sala); if (t) document.querySelector('#screen-final .final-wrap').append(t); }).catch(() => {});   /* en paralelo: no demora ni condiciona la nota */
  mode = 'final'; setBodyMode('final');
  pauseGame(); call('setTouchControls', false); hideBanner();
  const correct = correctCount();
  const nota = L.computeGrade(correct, TOTAL_QUESTIONS);
  const menos = I.descuentoDe(EXAM_ID, Salidas.volver(Salidas.leer(S.salidas), ahora(), false)), neta = I.restar(nota, menos);
  const dos = S.intento === 2, n1 = dos ? I.nota1(S.base) : neta;
  renderFinal({ nota: neta, bruta: nota, descuento: menos, intento: S.intento, nota1: n1, notaFinal: dos ? I.promediar(n1, neta) : neta, correct, total: TOTAL_QUESTIONS, worlds: S.clearedWorlds.length, points: gpPoints(), coins: S.carry.coins, completedAll: S.clearedWorlds.length >= WORLDS.length });
  buildReview(S.answered);
  Sound.playMusic('results');
  Sound.sfx('cheer');
  saveProgress();
  saveResult(nota);
  if (S.usaPermiso) Store.deletePermiso(EXAM_ID, S.usaPermiso.key).catch(() => {});   /* ya terminó: el permiso no sirve para otro intento */
}
function renderFinal(d) {
  showHud(false);
  showScreen('screen-final');
  $('finalTitle').textContent = d.completedAll ? '¡COPA COMPLETADA!' : 'GRAN PREMIO TERMINADO';
  $('finalSub').textContent = d.completedAll
    ? 'Corriste las ' + WORLDS.length + ' pistas del Gran Premio de la Economía. ¡Gran carrera!'
    : 'Respondiste los portales económicos y terminaste el Gran Premio.';
  const dos = d.intento === 2, fin = $('finIntentos');
  $('finalGrade').textContent = I.fmtNota(dos ? d.notaFinal : d.nota);
  $('finalGradeLbl').textContent = dos ? 'NOTA FINAL' : 'TU NOTA';
  fin.hidden = !dos;
  fin.innerHTML = dos ? 'Primera nota: <b>' + I.fmtNota(d.nota1) + '</b> · Carrera extra: <b>' + I.fmtNota(d.nota) + '</b>. ' + (d.nota > d.nota1 ? 'Mejoraste: tu nota final es el promedio de los dos.' : 'Se conserva tu primera nota.') : '';
  if (d.descuento) { fin.hidden = false; fin.innerHTML += (dos ? '<br>' : '') + 'Por tus aciertos: <b>' + I.fmtNota(d.bruta) + '</b>. Se te restó <b>1 punto</b> por salir del juego dos veces.'; }
  $('finCorrect').textContent = d.correct + '/' + d.total;
  $('finWorlds').textContent = d.worlds + '/' + WORLDS.length;
  const gpRows = { answers: { races: S.gp } };
  $('finPoints').textContent = L.fmtMs(L.raceTimeMs(gpRows));
  $('finCoins').textContent = L.fmtMs(L.bestLapMs(gpRows));
  const t = textosRetro({ nota: d.nota, bruta: d.bruta, total: d.total, respondidas: S.answered });
  $('finFrase').textContent = t.frase;
  $('finBien').innerHTML = t.hiciste.map(x => '<li>' + L.escapeHtml(x) + '</li>').join('');
  $('finMejorar').innerHTML = t.mejorar.map(x => '<li>' + L.escapeHtml(x) + '</li>').join('');
  S.finalData = d;
  $('reviewBox').hidden = true;
  $('btnToggleReview').textContent = 'VER REVISIÓN DE RESPUESTAS';
  $('btnToggleReview').setAttribute('aria-expanded', 'false');
  launchFireworks(d.completedAll ? 9000 : 3500);
}
function buildReview(answered) {
  const box = $('reviewBox');
  if (!answered.length) { box.innerHTML = '<p class="t-msg">No hay respuestas registradas.</p>'; return; }
  box.innerHTML = answered.map((a, i) =>
    '<div class="review-item ' + (a.ok ? 'ok' : 'bad') + '">' +
    '<div class="rq"><span class="rq-n">' + (a.ok ? '✔' : '✖') + ' ' + (i + 1) + ' · ' + 'P-' + (a.wi + 1) + '</span>' + L.escapeHtml(a.q) + '</div>' +
    '<div class="ra"><span class="tag yours">Tu respuesta (' + LETTERS[a.selectedIdx] + '): </span>' + L.escapeHtml(a.options[a.selectedIdx]) + '</div>' +
    ('<div class="ra"><span class="tag right">Respuesta correcta (' + LETTERS[a.correctIdx] + '): </span>' + L.escapeHtml(a.options[a.correctIdx]) + '</div>') +
    (a.subtopic ? '<div class="ra" style="color:#4a5a86">Tema: ' + L.escapeHtml(a.subtopic) + '</div>' : '') +
    (a.explanation ? '<div class="exp-block"><span class="exp-head">EXPLICACIÓN</span>' + L.renderExplanation(a.explanation) + '</div>' : '') +
    '</div>').join('');
}
function saveResult(nota) {
  if (TAREA) Tareas.protegerTexto(false);
  const statusEl = $('saveStatus');
  const este = L.buildResultRow({
    studentName: S.name, studentLastname: S.lastname, course: S.course, examId: EXAM_ID,
    answered: S.answered, total: TOTAL_QUESTIONS, coins: S.carry.coins, scoreGame: gpPoints(),
    worlds: WORLDS, grade: nota,
    extra: { game: 'kart', salidas: Salidas.volver(Salidas.leer(S.salidas), ahora(), false), descuento: I.descuentoDe(EXAM_ID, Salidas.volver(Salidas.leer(S.salidas), ahora(), false)) || undefined, periodo: ROSTER_INFO.period || '', exam_title: EXAM.title, exam_code: EXAM.code || '', character: S.characterId, races: S.gp.map(r => ({ track: (track(r.w).code || ''), trackName: track(r.w).name, position: r.position, timeMs: r.timeMs, points: r.points, lapsMs: r.lapsMs || [] })), best_lap_ms: L.bestLapMs({ answers: { races: S.gp } }) }
  });
  const sbRow = S.intento === 2 && S.base ? I.combinar(S.base, este) : este;   /* una sola fila por estudiante */
  const localDone = () => saveLocalRecord({ full: S.full, course: S.course, completed: true, score: sbRow.score, total: sbRow.total, grade: sbRow.grade, descuento: I.restado(sbRow), timestamp: sbRow.timestamp,
    intento2: sbRow.intento2 ? { grade: sbRow.intento2.grade, descuento: I.restado(sbRow.intento2), score: sbRow.intento2.score, total: sbRow.intento2.total } : null });
  function saveLocalFallback() {
    localDone();
    if (Store.STORE_CONFIGURED) addPending(sbRow);
    statusEl.className = 'save-status warn';
    statusEl.textContent = Store.STORE_CONFIGURED
      ? 'Sin conexión con el servidor. Tu resultado quedó guardado en este dispositivo y se enviará solo apenas vuelva el internet (deja abierta esta página o vuelve a abrir el juego en este mismo equipo).'
      : 'Sin conexión con el servidor. Tu resultado se guardó solo en este dispositivo. Avísale al docente.';
  }
  if (NO_WRITE) { statusEl.className = 'save-status warn'; statusEl.textContent = 'Modo demostración: este resultado no se guarda.'; return; }
  if (TEST_MODE) { statusEl.className = 'save-status warn'; statusEl.textContent = 'Modo prueba del docente: esta nota no se guarda y ningún estudiante pierde su intento.'; return; }
  if (S.practica) { statusEl.className = 'save-status warn'; statusEl.textContent = 'Partida adicional: sirve para competir y practicar. Tu nota de este tema ya estaba guardada y no cambia.'; return; }
  if (!Store.STORE_CONFIGURED) { saveLocalFallback(); return; }
  statusEl.className = 'save-status'; statusEl.textContent = 'Guardando tu resultado…';
  (S.sync ? S.sync.cerrar() : Promise.resolve()).then(() => Promise.race([enviarNota(sbRow), sleep(10000).then(() => { throw new Error('tiempo de espera agotado'); })]))
    .then(nueva => {
      S.myRow = sbRow; refreshRankingButtons();
      statusEl.className = 'save-status ok';
      statusEl.textContent = nueva ? '✔ Resultado guardado correctamente. ¡Buen trabajo!' : 'Este intento ya estaba registrado desde otro equipo: se conserva el que se guardó primero.';
      localDone();
    })
    .catch(saveLocalFallback);
}

/* Fuegos artificiales en canvas */
let fwRaf = 0;
function launchFireworks(duration) {
  const cv = $('fireworks'), ctx = cv.getContext('2d');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const resize = () => { cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; };
  resize(); addEventListener('resize', resize);
  const colors = ['#ffd400', '#ff5a4a', '#59b8ff', '#ffd400', '#ff5a4a', '#59b8ff', '#ffffff', '#6fe07a'];
  const parts = [], rockets = [];
  /* ráfaga inicial visible de inmediato */
  for (let k = 0; k < 4; k++) { const x = (0.18 + k * 0.21) * cv.width, y = (0.18 + (k % 2) * 0.12) * cv.height, c = colors[k % colors.length];
    for (let j = 0; j < 60; j++) { const a = (j / 60) * Math.PI * 2, sp = (2 + Math.random() * 3.4) * dpr; parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, c: Math.random() < .2 ? '#fff' : c }); } }
  const t0 = performance.now(); let lastSpawn = 0;
  cancelAnimationFrame(fwRaf);
  const step = now => {
    const t = now - t0;
    const early = t < 2000 && rockets.length + Math.floor(t / 280) < 9;
    if (t < duration && (now - lastSpawn > (t < 2000 ? 250 : 480) || early && now - lastSpawn > 200)) {
      lastSpawn = now;
      rockets.push({ x: (0.12 + Math.random() * 0.76) * cv.width, y: cv.height, vy: -(9 + Math.random() * 4) * dpr, ty: (0.12 + Math.random() * 0.35) * cv.height, c: colors[(Math.random() * colors.length) | 0] });
    }
    ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i]; r.y += r.vy; r.vy *= 0.985;
      ctx.fillStyle = '#fff6dc'; ctx.beginPath(); ctx.arc(r.x, r.y, 2.5 * dpr, 0, 7); ctx.fill();
      if (r.y <= r.ty) {
        rockets.splice(i, 1);
        for (let k = 0; k < 60; k++) { const a = (k / 60) * Math.PI * 2, sp = (2 + Math.random() * 3.4) * dpr; parts.push({ x: r.x, y: r.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, c: Math.random() < .2 ? '#fff' : r.c }); }
        if (mode === 'final') Sound.sfx('fireworks');
      }
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i]; p.x += p.vx; p.y += p.vy; p.vy += 0.05 * dpr; p.vx *= 0.985; p.life -= 0.011;
      if (p.life <= 0) { parts.splice(i, 1); continue; }
      ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, (1.6 + p.life * 2.2) * dpr, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    if (t < duration + 3000 || parts.length) fwRaf = requestAnimationFrame(step);
  };
  fwRaf = requestAnimationFrame(step);
}

/* ══════════ TECLADO GLOBAL ══════════
   Registrado en document ANTES de crear el motor: si hay una capa de UI abierta, el título o la selección,
   la tecla no llega al motor (stopImmediatePropagation). Durante la conducción solo se interceptan P/Esc/M.
   Nunca se bloquea keyup. */
let titleMusicOn = false;
function overlayOpen() { return ['modal-rules', 'modal-howto', 'modal-controles', 'modal-pause', 'modal-tkey', 'screen-transition'].some(id => !$(id).hidden); }
document.addEventListener('keydown', e => {
  if (podioMio && podioMio.abierto) return;   /* las teclas son para el podio, no para la pregunta de abajo */
  const k = e.key;
  /* Atajo del docente en cualquier momento: Alt + Shift + D (pausa la carrera) */
  if (e.altKey && e.shiftKey && (e.code === 'KeyD' || k === 'd' || k === 'D')) { e.preventDefault(); e.stopImmediatePropagation(); openTeacherFromGame(); return; }
  if (!$('modal-tkey').hidden) { e.stopImmediatePropagation(); if (k === 'Escape') closeTeacherAccess(); return; }
  if (cardOpen) { e.stopImmediatePropagation(); cardKey(e); return; }
  /* Superpoder: 1, 2 o 3 mientras el recuadro está a la vista */
  if (/^(Digit|Numpad)[123]$/.test(e.code) && !$('powerBox').hidden && !e.repeat) { if (choosePower(+e.code.slice(-1) - 1)) { e.preventDefault(); e.stopImmediatePropagation(); return; } }
  if (!$('modal-controles').hidden) { e.stopImmediatePropagation(); if (k === 'Escape' && !$('btnControles').disabled && cerrarControles) cerrarControles(); return; }
  if (!$('modal-howto').hidden) { e.stopImmediatePropagation(); if (k === 'Escape') $('modal-howto').hidden = true; return; }
  if (!$('modal-rules').hidden) { e.stopImmediatePropagation(); if (k === 'Escape') closeRulesModal(); return; }
  if (mode === 'play') {
    if (k === 'p' || k === 'P' || k === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); togglePause(); return; }
    if ((k === 'm' || k === 'M') && !e.metaKey && !e.ctrlKey) { e.stopImmediatePropagation(); setMuted(!localMuted); showToast(localMuted ? 'Sonido desactivado' : 'Sonido activado', 1200); return; }
    if (overlayOpen()) e.stopImmediatePropagation();
    return;
  }
  if (mode === 'shot') return;
  e.stopImmediatePropagation();
  if (mode === 'select') { selectKey(e); return; }
  if (mode === 'results' && (k === 'Enter' || k === ' ') && document.activeElement !== $('btnResNext')) { e.preventDefault(); $('btnResNext').click(); return; }
  if (mode === 'title') {
    initAudio();
    if (!localMuted && !titleMusicOn) { titleMusicOn = true; Sound.playMusic('kartTitle'); }
    if ((k === 'Enter' || k === ' ') && (document.activeElement === document.body || !document.activeElement)) { e.preventDefault(); $('studentSelect').focus(); Sound.sfx('select'); }
  }
}, false);
document.addEventListener('pointerdown', () => {
  if (mode !== 'title') return;
  initAudio();
  if (!localMuted && !titleMusicOn) { titleMusicOn = true; Sound.playMusic('kartTitle'); }
}, { capture: true });

/* ══════════ EVENTOS ══════════ */
function bindEvents() {
  $('courseSelect').addEventListener('change', function () { fillStudents(this.value); Sound.sfx('select'); });
  $('studentSelect').addEventListener('change', () => { if ($('tarCodigo')) $('tarCodigo').value = ''; onStudentChange(); Sound.sfx('coin'); });
  $('btnStart').addEventListener('click', onStartClick);
  $('btnHowTo').addEventListener('click', () => { $('modal-howto').hidden = false; Sound.sfx('select'); setTimeout(() => $('btnHowToOk').focus(), 50); });
  const closeHow = () => { $('modal-howto').hidden = true; if (pauseOpen) $('btnPauseControls').focus(); };
  $('btnHowToOk').addEventListener('click', closeHow);
  $('btnControles').addEventListener('click', () => { Sound.sfx('select'); if (cerrarControles) cerrarControles(); });
  $('btnCloseHowTo').addEventListener('click', closeHow);
  $('modal-howto').addEventListener('click', function (e) { if (e.target === this) closeHow(); });
  $('btnSoundTitle').addEventListener('click', () => setMuted(!localMuted));
  $('rulesCheck').addEventListener('change', function () { $('btnAcceptRules').disabled = !this.checked; if (this.checked) Sound.sfx('coin'); });
  $('btnAcceptRules').addEventListener('click', () => { closeRulesModal(); Sound.sfx('select'); launchGame(S.pendingName, S.pendingCourse); });
  $('btnCancelRules').addEventListener('click', closeRulesModal);
  $('btnCloseRules').addEventListener('click', closeRulesModal);
  $('modal-rules').addEventListener('click', function (e) { if (e.target === this) closeRulesModal(); });
  $('btnSelOk').addEventListener('click', confirmSelect);
  $('btnSelBack').addEventListener('click', backToTitle);
  $('btnHint').addEventListener('click', useHint);
  $('btnGo').addEventListener('click', closeCard);
  $('btnContinue').addEventListener('click', closeCard);
  $('pwChoices').addEventListener('pointerdown', e => { const b = e.target.closest('.pw-card'); if (b) { e.preventDefault(); e.stopPropagation(); choosePower(+b.dataset.i); } });
  $('btnResume').addEventListener('click', () => togglePause(false));
  $('tDot').addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); openTeacherAccess(); });
  $('tkClose').addEventListener('click', closeTeacherAccess);
  $('tkLogin').addEventListener('submit', async e => {
    e.preventDefault();
    const key = $('tkKey').value.trim(); if (!key) return;
    if (!(await teacherKeyOk(key))) { $('tkErr').textContent = 'Clave incorrecta.'; $('tkKey').select(); return; }
    try { sessionStorage.setItem('kart_docente_sesion', key); } catch (_) {}
    showTeacherMenu();
  });
  $('tkPanel').addEventListener('click', openTeacherPanelWindow);
  $('tkLive').addEventListener('click', () => {
    const q = new URLSearchParams(); q.set('ada', EXAM.custom && EXAM.code ? EXAM.code : 'original');
    if (PARAMS.get('db')) q.set('db', PARAMS.get('db'));
    window.open('ranking.html' + (q.toString() ? '?' + q : ''), 'kart-ranking');
  });
  $('tkTest').addEventListener('click', () => {
    const q = new URLSearchParams(); q.set('ada', EXAM.custom && EXAM.code ? EXAM.code : 'original'); q.set('prueba', '1');
    if (PARAMS.get('db')) q.set('db', PARAMS.get('db'));
    location.href = location.pathname + '?' + q.toString();
  });
  $('tkExit').addEventListener('click', () => { try { saveProgress(); } catch (_) {} location.reload(); });
  $('btnPauseSound').addEventListener('click', () => setMuted(!localMuted));
  $('btnPauseControls').addEventListener('click', () => { $('modal-howto').hidden = false; setTimeout(() => $('btnHowToOk').focus(), 50); });
  $('hudPause').addEventListener('click', () => togglePause());
  $('hudSound').addEventListener('click', () => setMuted(!localMuted));
  $('btnToggleReview').addEventListener('click', function () {
    const box = $('reviewBox'); const show = box.hidden;
    box.hidden = !show;
    this.textContent = show ? 'OCULTAR REVISIÓN' : 'VER REVISIÓN DE RESPUESTAS';
    this.setAttribute('aria-expanded', String(show));
  });
  $('btnHome').addEventListener('click', () => {   /* conserva ?ada=, ?curso= y #k=; solo quita el modo prueba */
    const q = new URLSearchParams(location.search);
    if (q.get('prueba')) { q.delete('prueba'); location.href = location.pathname + (q.toString() ? '?' + q : ''); } else location.reload();
  });
  $('btnPdf').addEventListener('click', async ev => {
    const b = ev.currentTarget, txt = b.textContent, d = S.finalData; if (!d) return;
    b.disabled = true; b.textContent = 'Preparando el PDF…';
    const gpRows = { answers: { races: S.gp } };
    try {
      await descargarPDF({ nota: d.nota, bruta: d.bruta, descuento: d.descuento, intento: d.intento, nota1: d.nota1, notaFinal: d.notaFinal, correctas: d.correct, total: d.total, respondidas: S.answered }, {
        juego: 'Super Economía Kart', estudiante: { nombre: S.name, apellido: S.lastname, curso: S.course }, examen: { titulo: EXAM.title }, preguntas: [], prueba: TEST_MODE,
        extras: [['Pistas', d.worlds + ' de ' + WORLDS.length], ['Tiempo total', L.fmtMs(L.raceTimeMs(gpRows))], ['Mejor vuelta', L.fmtMs(L.bestLapMs(gpRows))], ['Personaje', (charById(S.characterId) || {}).name || '']]
      });
      b.textContent = '✔ PDF descargado';
    } catch (e) { b.textContent = 'No se pudo crear el PDF. Inténtalo de nuevo.'; }
    setTimeout(() => { b.disabled = false; b.textContent = txt; }, 3000);
  });
  let seFue = 0;
  document.addEventListener('visibilitychange', () => {
    if (!enLinea()) { if (document.hidden && mode === 'play' && !cardOpen) togglePause(true); return; }
    if (document.hidden) { seFue = performance.now(); Sound.duck(true); return; }
    if (!cardOpen && !pauseOpen) Sound.duck(false);
    if (seFue && performance.now() - seFue > 3000 && mode === 'play') showToast('La carrera en línea siguió mientras no estabas.', 5000);
    seFue = 0;
  });
  /* Salidas de la página: solo mientras se evalúa. Se registra antes de que el avance salga hacia el servidor */
  const preguntaAbierta = () => cardOpen && card && card.kind !== 'feedback' && !card.answered ? card.ctx.number : enCamino;
  if (TAREA) Tareas.vigilarCopia(() => { if (!S.full || S.finished || S.completed || NO_WRITE || detenido()) return; S.salidas = Salidas.copio(S.salidas || Salidas.vacias(), ahora(), preguntaAbierta()); saveProgress(true); showToast(Tareas.AVISO_COPIA, 4000); });
  Salidas.vigilar({ activa: () => mode === 'play' && !!S.full && (!TEST_MODE || !!TAREA) && !NO_WRITE && !detenido(),
    pregunta: preguntaAbierta,
    tomar: () => S.salidas || Salidas.vacias(), poner: s => { S.salidas = s; }, avisar: () => { if (!detenido()) saveProgress(true); }, ahora,
    alCambiar: TAREA ? v => Tareas.avisoPestana(v, { parar: () => togglePause(true), entendido: n => { S.salidas = Salidas.entendido(S.salidas, ahora(), n); if (!detenido()) saveProgress(true); } }) : null });
}

/* ══════════ MODOS DE CAPTURA ══════════ */
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function sampleAnswered() {
  const plan = L.buildPlan(WORLDS, mulberry(7));
  const out = [];
  WORLDS.forEach((w, wi) => plan[wi].forEach((e, p) => {
    const v = L.questionView(WORLDS, plan, wi, p);
    const ok = (wi * 5 + p) % 6 !== 3;
    out.push({ qi: out.length, wi, slot: p, id: v.id, q: v.q, options: v.options, correctIdx: v.answerIdx, selectedIdx: ok ? v.answerIdx : (v.answerIdx + 1) % 4, ok, subtopic: v.subtopic, difficulty: v.difficulty, explanation: v.explanation });
  }));
  return out;
}
function sampleResults() {
  const list = chars(), times = [252340, 253910, 255020, 256870, 258400, 260150, 262980, 266410];
  const order = [1, 0, 2, 3, 4, 5, 6, 7];
  return order.map((ci, p) => ({ characterId: list[ci].id, name: list[ci].name, timeMs: times[p], position: p + 1 }));
}
async function runShot() {
  const shot = SHOT;
  const w = Math.max(0, Math.min(WORLDS.length - 1, parseInt(PARAMS.get('w'), 10) || 0));
  if (shot === 'title') { await startAttract(); return; }
  if (shot === 'select') { startAttract(); S.heroName = 'ESTUDIANTE'; await Promise.race([showSelect('heroe'), sleep(50)]); return; }
  if (shot === 'final') {
    mode = 'final'; setBodyMode('final');
    const answered = sampleAnswered(); const correct = answered.filter(a => a.ok).length;
    renderFinal({ nota: L.computeGrade(correct, TOTAL_QUESTIONS), correct, total: TOTAL_QUESTIONS, worlds: 4, points: 49, coins: 57, completedAll: true });
    buildReview(answered);
    $('saveStatus').className = 'save-status ok'; $('saveStatus').textContent = '✔ Resultado guardado correctamente. ¡Buen trabajo!';
    if (PARAMS.get('review') === '1') $('btnToggleReview').click();
    return;
  }
  if (shot === 'results') {
    startAttract().then(() => pauseGame());
    S.heroName = 'ESTUDIANTE'; S.characterId = 'heroe';
    S.answered = sampleAnswered().filter(a => a.wi === w);
    S.gp = [{ w, position: 2, timeMs: 253910, points: 12, lapsMs: [86120, 83480, 84310] }];
    showResults(w, { position: 2, timeMs: 253910, lapsMs: [86120, 83480, 84310], results: sampleResults() });
    return;
  }
  /* carrera / portal / tarjeta */
  showScreen(null);
  S.heroName = 'ESTUDIANTE'; S.characterId = 'heroe';
  S.worldIndex = shot === 'question' ? 0 : w; if (Circuitos.tienePase(PARAMS.get('pista'))) { S.pistas = Circuitos.DE_SIEMPRE.slice(); S.pistas[S.worldIndex] = PARAMS.get('pista'); }
  S.plan = L.buildPlan(WORLDS, mulberry(3));
  mode = 'shot'; setBodyMode('shot');
  Object.assign(S.hud, { lap: 2, laps: 3, position: 3, coins: 7, item: 'mushroom', itemRolling: false, speedKmh: 92, answered: shot === 'gate' ? 0 : 2, totalQ: 5, raceTimeMs: 84213, finalLap: false, lapTimeMs: 21540, bestLapMs: 62673, lapRecordMs: 60110 });
  showHud(true); renderHud();
  if (ensureGame()) {
    const ok = await loadRaceSafe(S.worldIndex, { answeredSlots: shot === 'gate' ? [] : [0, 1], characterId: 'heroe', coins: 7 });
    if (ok) {
      call('setTouchControls', isTouch());
      const t = parseFloat(PARAMS.get('t'));
      const extra = {};
      if (PARAMS.get('boost') === '1') extra.boost = true;
      if (PARAMS.get('drift') != null) extra.drift = parseInt(PARAMS.get('drift'), 10) || 1;
      if (shot === 'gate') call('debugPlace', Object.assign({ gate: 0, metersBefore: 40 }, extra));
      else if (shot === 'race') call('debugPlace', Object.assign({ t: isNaN(t) ? 0.3 : t }, extra));
      if (typeof game.debugPlace !== 'function') call('startCountdown');
      call('setAutoDrive', true);
      resumeGame();
    }
  }
  const view = L.questionView(WORLDS, S.plan, S.worldIndex, shot === 'question' ? 2 : 0);
  if (shot === 'gate') {
    showBanner({ number: 1, slot: 0, view });
    if (PARAMS.get('lane') != null) onGateLane(parseInt(PARAMS.get('lane'), 10) || 0, PARAMS.get('locked') === '1');
  }
  if (shot === 'question') {
    pauseGame();
    mode = 'play';   /* teclado de la tarjeta activo; nada se graba (NO_WRITE + record:false) */
    openCard('read', { wi: 0, slot: 2, pos: 2, view, number: 3, record: false }).then(() => { mode = 'shot'; showBanner({ number: 3, slot: 2, view }); resumeGame(); });
    if (PARAMS.get('hint') === '1') setTimeout(useHint, 600);
  }
}

/* ══════════ INICIALIZACIÓN ══════════ */
async function loadModules() {
  const [g, a, m, t, th] = await Promise.allSettled([
    import(MOCK_ENGINE ? '../qa/ui/mock-kart.js' : './kart/game.js'), import('./audio.js'), import('./kart/models.js'), import('./tracks.js'), import('three')
  ]);
  if (g.status === 'fulfilled' && typeof g.value.KartGame === 'function') mods.KartGame = g.value.KartGame;
  else showEngineError(g.status === 'rejected' ? g.reason : new Error('kart/game.js no exporta la clase KartGame'));
  if (a.status === 'fulfilled' && a.value.Sound) mods.Sound = a.value.Sound; else console.warn('audio.js no disponible', a.reason);
  if (m.status === 'fulfilled') mods.models = m.value; else console.warn('kart/models.js no disponible', m.reason);
  if (t.status === 'fulfilled' && Array.isArray(t.value.TRACKS)) mods.TRACKS = t.value.TRACKS; else console.warn('tracks.js no disponible', t.reason);
  if (th.status === 'fulfilled') mods.THREE = th.value;
}

/* ══════════ AJUSTES DE LA EVALUACIÓN Y RANKING ══════════ */
S.settings = Object.assign({}, Store.DEFAULT_SETTINGS, EXAM.settings || {}); S.rows = null; S.myRow = null;
const LAPS = Math.max(1, Math.min(5, S.settings.laps | 0 || 3));
/* Los ajustes ya llegaron con EXAM (exam.js los lee antes de arrancar) */
function loadSettings() {
  if (NO_WRITE) return Promise.resolve();
  if (!TAREA) podioPendiente((js, yo, r) => crearPodio({ alumno: true }).pintar(js, { ada: r.ada || EXAM.title || '', curso: r.curso, mio: yo, salir: 'CONTINUAR', yo: yo && js.length > 1 ? 'Quedaste ' + yo.pos + '.º de ' + js.length : '' })).catch(() => {});   /* recargó o volvió al inicio: su podio sale aquí, a la misma hora */
  import('./sala/olvido.js').then(m => m.cuidarSala()).catch(() => {});   /* cierra la sala que quedó olvidada de otra clase */
  return Promise.resolve(S.settings).then(st => {
    if (st.open === false && !EXAM.blocked) {
      S.msgCierre = 'Esta evaluación está <b>cerrada</b> por el docente. Ya no recibe nuevos intentos.'; showNameError(S.msgCierre);
      $('btnStart').dataset.closed = '1'; $('btnStart').disabled = true;
    }
    refreshRankingButtons();
    if (TAREA && !EXAM.blocked) {
      const h = ahora(), p = document.createElement('div'); p.className = 'msg msg-warn show'; p.id = 'tareaPlazo';
      p.innerHTML = h < TAREA.fin ? '<b>Tarea para la casa.</b> Se cierra el <b>' + L.escapeHtml(Tareas.fmtFecha(TAREA.fin)) + '</b>. Tienes un solo intento.' : '<b>El tiempo para esta tarea terminó</b> el ' + L.escapeHtml(Tareas.fmtFecha(TAREA.fin)) + '. Si ya la hiciste, elige tu nombre para ver tu nota. Si no alcanzaste a hacerla, ponte en contacto con tu docente.' + (Tareas.etapa(TAREA) === 'ampliada' ? ' Si tu docente te la reabrió, elige tu nombre y empieza.' : '');
      $('nameError').before(p);
      if (TAREA.codigo && !TEST_MODE) { Tareas.estilos(); p.insertAdjacentHTML('afterend', Tareas.CAMPO_CODIGO); $('tarCodigo').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' && !$('btnStart').disabled) onStartClick(); }); }
      if (h < TAREA.inicio && !TEST_MODE) { S.msgCierre = 'Esta tarea se abre el <b>' + L.escapeHtml(Tareas.fmtFecha(TAREA.inicio)) + '</b> y se cierra el <b>' + L.escapeHtml(Tareas.fmtFecha(TAREA.fin)) + '</b>. Vuelve a entrar con este mismo enlace.'; p.hidden = true; if ($('tarCodigoWrap')) $('tarCodigoWrap').hidden = true; showNameError(S.msgCierre, true); $('btnStart').dataset.closed = '1'; $('btnStart').disabled = true; }
    } else if (!EXAM.blocked) Store.getEstado().then(e => { if (!Store.estaActivo(e) && !TEST_MODE) cerrarPorInactivo(); }).catch(() => {});
  }).catch(e => console.warn('[ajustes]', e));
}
function refreshRankingButtons() {
  const on = !S.sinLista && S.settings.ranking !== 'off' && Store.STORE_CONFIGURED && !EXAM.blocked;
  ['btnRankingTitle', 'btnRankingFinal'].forEach(id => { if ($(id)) $(id).hidden = !on; });
}
function loadLapRecords() {
  if (!Store.STORE_CONFIGURED || EXAM.blocked) return;
  Store.listResults(EXAM_ID).then(rows => { S.rows = rows; S.lapRec = Object.assign(L.lapRecords(rows), S.lapRec); }).catch(e => { if (e.negado) { S.sinLista = true; refreshRankingButtons(); } });   /* reglas cerradas: la lista de notas es solo del docente */
}
function renderRanking(rows) {
  const list = L.rankRows(rows);
  const me = S.myRow ? L.studentKeyOf(S.myRow) : (S.full ? L.normalizeName(S.full) : null);
  const isMe = x => me && (L.studentKeyOf(x.row) === me || L.normalizeName((x.row.student_lastname || '') + ', ' + (x.row.student_name || '')) === me);
  const line = x => '<tr class="' + (isMe(x) ? 'me' : '') + '"><td class="rk-pos">' + (x.pos <= 3 ? ['🥇', '🥈', '🥉'][x.pos - 1] : x.pos) + '</td><td class="rk-name">' + L.escapeHtml(x.name) +
    '</td><td class="rk-course">' + L.escapeHtml(x.course) + '</td><td class="rk-time">' + L.fmtMs(x.timeMs) + '</td><td class="rk-best">' + L.fmtMs(x.bestLapMs) + '</td></tr>';
  const top = list.slice(0, 10), mine = list.find(isMe);
  const rec = L.lapRecords(rows), keys = Object.keys(rec).sort();
  $('rankBody').innerHTML = !list.length ? '<p class="rk-empty">Todavía no hay resultados. ¡Sé el primero en terminar el Gran Premio!</p>' :
    (keys.length ? '<p class="rk-rec">🏆 Récord de vuelta: ' + keys.map(k => '<span><b>' + L.escapeHtml(rec[k].track) + '</b> ' + L.fmtMs(rec[k].ms) + ' · ' + L.escapeHtml(rec[k].name) + '</span>').join('') + '</p>' : '') +
    '<table class="rk-table"><thead><tr><th>#</th><th>Piloto</th><th>Curso</th><th class="rk-time">Tiempo total</th><th class="rk-best">Mejor vuelta</th></tr></thead><tbody>' +
    top.map(line).join('') + (mine && !top.includes(mine) ? '<tr class="rk-gap"><td colspan="5">⋯</td></tr>' + line(mine) : '') + '</tbody></table>' +
    '<p class="rk-note">Gana quien acierta más portales; entre iguales, el menor tiempo total y luego la mejor vuelta.</p>';
  $('rankSub').textContent = EXAM.title + ' · ' + list.length + ' piloto' + (list.length === 1 ? '' : 's');
}
function openRanking() {
  const m = $('modal-ranking'); m.hidden = false;
  $('rankBody').innerHTML = '<p class="rk-empty">Cargando ranking…</p>'; $('rankSub').textContent = EXAM.title;
  Store.listResults(EXAM_ID).then(rows => { S.rows = rows; renderRanking(rows); })
    .catch(() => { $('rankBody').innerHTML = '<p class="rk-empty">No se pudo cargar el ranking (sin conexión con el servidor).</p>'; });
  Sound.sfx('select');
}

/* Acceso del docente: un punto casi invisible en la esquina (o Alt+Shift+D). Pide la clave y solo
   entonces muestra PANEL DOCENTE, PROBAR COMO DOCENTE y SALIR AL MENÚ. El estudiante no ve nada más. */
function openTeacherFromGame() { openTeacherAccess(); }
function openTeacherAccess() {
  if (cardOpen || !$('modal-tkey').hidden) return;
  if (mode === 'play' && !pauseOpen) togglePause(true);
  $('modal-tkey').hidden = false;
  $('tkErr').textContent = ''; $('tkKey').value = '';
  let key = null; try { key = sessionStorage.getItem('kart_docente_sesion'); } catch (_) {}
  $('tkLogin').hidden = false; $('tkMenu').hidden = true;
  if (key || hayGoogle()) teacherKeyOk(key).then(ok => { if (ok) showTeacherMenu(); else setTimeout(() => $('tkKey').focus(), 50); });
  else setTimeout(() => $('tkKey').focus(), 50);
}
function showTeacherMenu() { $('tkLogin').hidden = true; $('tkMenu').hidden = false; setTimeout(() => $('tkPanel').focus(), 50); }
function closeTeacherAccess() { $('modal-tkey').hidden = true; }
function openTeacherPanelWindow() {
  const q = new URLSearchParams();
  q.set('ada', EXAM.custom && EXAM.code ? EXAM.code : 'original');
  if (PARAMS.get('db')) q.set('db', PARAMS.get('db'));
  window.open('docente.html' + (q.toString() ? '?' + q : ''), 'kart-docente', 'width=1180,height=860');   /* hereda la clave de esta pestaña */
}

/* Enlace de ADA roto o inexistente: no se deja jugar con el banco por defecto */
function blockStart(msg) {
  showNameError(L.escapeHtml(msg));
  $('btnStart').disabled = true; $('btnStart').dataset.blocked = '1';
  $('studentSelect').disabled = true; $('courseSelect').disabled = true;
  $('startHint').textContent = 'Esta ADA no está disponible';
}

function enableTestMode() {
  TEST_MODE = true;
  document.body.classList.add('is-test');
  const sel = $('studentSelect');
  const op = document.createElement('option'); op.value = TEST_NAME; op.textContent = '👩‍🏫 PROFESOR (PRUEBA)';
  sel.options[0].after(op);
  sel.value = TEST_NAME; $('courseSelect').disabled = true;
  delete $('btnStart').dataset.closed;
  if ($('tarCodigoWrap')) $('tarCodigoWrap').remove();   /* el docente prueba la tarea sin código */
  const rib = document.createElement('div'); rib.className = 'test-ribbon';
  rib.textContent = 'MODO PRUEBA DEL DOCENTE · no se guarda nota ni se gastan intentos';
  document.body.appendChild(rib);
  onStudentChange();
}

(async function init() {
  $('appSubtitle').textContent = EXAM.subtitle || BANK.subtitle || 'Economía IB';
  $('titleFoot').innerHTML = WORLDS.length + (WORLDS.length === 1 ? ' PISTA' : ' PISTAS') + ' · ' + TOTAL_QUESTIONS + ' PORTALES <span class="eco-ico">$</span> · NOTA SOBRE 10';
  if (EXAM.custom) document.title = EXAM.title + ' · Super Economía Kart';
  buildRoster();
  bindEvents();
  updateSoundLabels();
  $('btnStart').disabled = true;
  recuperarElegido();
  loadSettings();
  loadLapRecords();
  schedulePendingRetry(2500);
  $('btnRankingTitle').addEventListener('click', openRanking);
  $('btnRankingFinal').addEventListener('click', openRanking);
  $('btnCloseRanking').addEventListener('click', () => { $('modal-ranking').hidden = true; });
  $('modal-ranking').addEventListener('click', function (e) { if (e.target === this) this.hidden = true; });
  if (!EXAM.blocked && !courses().length) { EXAM.blocked = true; EXAM.error = 'Todavía no está cargada la lista de ' + (TAREA ? TAREA.cursos.join(', ') : URL_COURSE || ROSTER_INFO.activeCourse || EXAM.level) + (ROSTER_INFO.period ? ' del periodo ' + ROSTER_INFO.period : '') + '. Avísale a tu docente.'; }
  if (EXAM.blocked) { blockStart(EXAM.error); $('appSubtitle').textContent = 'ADA no disponible'; $('titleFoot').textContent = ''; }
  else {
    $('startHint').textContent = 'Elige tu nombre para empezar';   /* exam.js deja «Cargando la ADA…» mientras lee el banco */
    checkTeacherTest().then(ok => { if (ok) enableTestMode(); }).catch(e => console.warn('modo prueba:', e));
  }
  await loadModules();
  if (SHOT != null) { try { await runShot(); } finally { window.__UI_READY = true; } return; }
  await startAttract();
  window.__UI_READY = true;
  setInterval(mirarCambios, 10000); document.addEventListener('visibilitychange', mirarCambios); mirarCambios();
  entrarDePaso();
})();

/* Depuración / QA */
window.__APP = { S, L, get game() { return game; }, endGame, get mode() { return mode; } };
