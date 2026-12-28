/* Ceremonia del podio: en la página de la sala y en la pantalla de cada participante (crearPodio({ alumno: true, alSalir })). Escenario, copa y karts vienen ya renderizados de Blender
   (modelos/podio.py): la página solo mueve imágenes, sin 3D en vivo. Orden: 3.º, 2.º, redoble y ganador. */
const DIR = new URL('./podio/', import.meta.url).href, PILOTOS = ['heroe', 'gaston', 'koopa', 'rey', 'tasa', 'dina', 'princesa', 'boo'];
const LUGAR = { 1: [50, 54.6], 2: [25.17, 62.8], 3: [74.78, 68.2] };   /* % del escenario donde se apoya cada kart (info.json de podio.py) */
const NOMBRE = { heroe: 'Héroe Económico', gaston: 'Gastón Gasto', koopa: 'Cata Crédito', rey: 'Rey Inflación', tasa: 'Toni Tasa', dina: 'Dina Dividendo', princesa: 'Ofelia Oferta', boo: 'Burbuja Bursátil' };
const COLORES = ['#ffd23f', '#ff5d8f', '#53a8ff', '#45d6a8', '#ffffff', '#b388ff', '#ff9f43'], TIEMPOS = { 3: 1300, 2: 3300, redoble: 4900, 1: 6700 };
const quieto = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const cargas = new Map(), cargar = n => { if (!cargas.has(n)) cargas.set(n, new Promise((si, no) => { const i = new Image(); i.onload = () => si(n); i.onerror = () => { cargas.delete(n); no(new Error(n)); }; i.src = DIR + n + '.webp'; })); return cargas.get(n); };
const quien = j => PILOTOS.includes(j.personaje) ? j.personaje : 'heroe';
const dato = j => j.llegada > 0 ? '🏁 ' + Math.floor(j.llegada / 60) + ':' + String(j.llegada % 60).padStart(2, '0') : 'Pista ' + (j.lugar + 1);

/* Con menos de tres participantes, los puestos libres los ocupan otros personajes, siempre los mismos en todas las pantallas y a la vista de que no son estudiantes */
const ACOMPANA = 'Rival de la computadora';
const completar = js => { const t = js.slice(0, 3); for (const p of PILOTOS) if (t.length < 3 && !t.some(j => quien(j) === p)) t.push({ id: 'npc-' + p, npc: true, personaje: p, nombre: NOMBRE[p], pos: t.length + 1 }); return t; };

addEventListener('sala-podio', e => { ['escena', 'copa', ...completar(e.detail).map(quien)].forEach(n => cargar(n).catch(() => {})); });   /* viene un podio: se cargan las imágenes antes de la hora */

export function crearPodio({ alumno = false, alSalir } = {}) {
  let capa = null, boton = null, firma = '', relojes = [], confeti = null, voz = null, callado = alumno, pidiendo = false, mio = null, saliendo = false;
  const luego = (f, ms) => relojes.push(setTimeout(f, ms));
  function limpiar() { relojes.forEach(clearTimeout); relojes = []; if (confeti) confeti(); confeti = null; if (voz) voz.parar(); if (capa) capa.remove(); if (boton) boton.remove(); capa = boton = null; firma = ''; }
  function armar(js, info) {
    capa = document.createElement('div'); capa.className = 'podio'; capa.setAttribute('role', 'dialog'); capa.setAttribute('aria-label', 'Podio');
    capa.innerHTML = '<div class="pd-escena"><div class="pd-luces"><i></i><i></i></div><div class="pd-titulo"><b>¡PODIO!</b><span></span></div>' +
      [2, 3, 1].map(n => '<div class="pd-lugar pd-' + n + '" hidden><div class="pd-foco"></div><div class="pd-kart"></div></div><div class="pd-placa pd-placa' + n + '" hidden><b></b><span></span> <em></em></div>').join('') +
      '<div class="pd-copa"></div><canvas></canvas></div><div class="pd-botones"><button type="button" data-p="voz"></button><button type="button" data-p="otra">↻ REPETIR</button><button type="button" data-p="ver">VER LA TABLA</button></div><ol class="pd-lista">' + [1, 2, 3].map(n => '<li class="pd-fila' + n + '" hidden><i>' + n + '.º</i><b></b><em></em></li>').join('') + '</ol><p class="pd-yo" hidden></p>';
    if (info.salir) capa.querySelector('[data-p=ver]').textContent = info.salir; if (info.yo) { const y = capa.querySelector('.pd-yo'); y.textContent = info.yo; y.hidden = false; }
    capa.querySelector('.pd-escena').style.setProperty('--dir', 'url("' + DIR + 'escena.webp")'); capa.querySelector('.pd-copa').style.backgroundImage = 'url("' + DIR + 'copa.webp")';
    capa.querySelector('.pd-titulo span').textContent = info.ada + (info.curso ? ' · ' + info.curso : '');
    const b = x => capa.querySelector('[data-p=' + x + ']'), rot = () => { b('voz').textContent = callado ? '🔇 SIN SONIDO' : '🔊 SONIDO'; }; rot();
    b('voz').addEventListener('click', () => { callado = !callado; if (callado && voz) voz.parar(); rot(); }); b('otra').addEventListener('click', () => funcion());
    /* Del 4.º en adelante: su personaje con un mensaje de ánimo, solo en su pantalla. Sale tras el ganador, o al continuar si no lo vio */
    if (mio) {
      const a = document.createElement('div'); a.className = 'pd-animo'; a.hidden = true; a.setAttribute('role', 'dialog'); a.setAttribute('aria-label', 'Mensaje para ti');
      a.innerHTML = '<div><div class="pd-salta"><div class="pd-kart"></div></div><b>¡Hiciste un buen trabajo, no te rindas!</b><p></p><button type="button"></button></div>';
      a.querySelector('.pd-kart').style.backgroundImage = 'url("' + DIR + quien(mio) + '.webp")'; a.querySelector('p').textContent = info.yo;
      a.querySelector('button').addEventListener('click', () => { a.hidden = true; if (saliendo) salir(); else b('ver').focus(); }); capa.append(a);
    }
    const salir = () => { relojes.forEach(clearTimeout); relojes = []; if (confeti) confeti(); confeti = null; if (voz) voz.parar(); capa.hidden = true; if (alSalir) alSalir(); };
    b('ver').addEventListener('click', () => { if (mio) { saliendo = true; animar(); } else salir(); });
    if (alumno) { capa.classList.add('pd-alumno'); document.body.append(capa); b('ver').focus(); return; }
    boton = document.createElement('button'); boton.type = 'button'; boton.className = 'ev-btn amarillo'; boton.textContent = '🏆 VER PODIO'; boton.addEventListener('click', () => { capa.hidden = false; funcion(); });
    document.querySelector('.lv-tools').prepend(boton); document.body.append(capa);
  }
  function animar() { if (!mio || !capa || capa.hidden) return; mio = null; const a = capa.querySelector('.pd-animo'); a.querySelector('button').textContent = saliendo ? capa.querySelector('[data-p=ver]').textContent : 'VER EL PODIO'; a.hidden = false; a.querySelector('button').focus(); }
  function llenar(js) {
    const tres = js.slice(0, 3);
    [1, 2, 3].forEach(n => {
      const j = tres[n - 1], L = capa.querySelector('.pd-' + n), P = capa.querySelector('.pd-placa' + n), F = capa.querySelector('.pd-fila' + n); F.dataset.hay = L.dataset.hay = P.dataset.hay = j ? '1' : ''; if (!j) return;
      L.style.left = P.style.left = LUGAR[n][0] + '%'; L.style.top = LUGAR[n][1] + '%'; L.querySelector('.pd-kart').style.backgroundImage = 'url("' + DIR + quien(j) + '.webp")';
      F.querySelector('b').textContent = j.nombre; F.querySelector('em').textContent = j.npc ? ACOMPANA : dato(j);
      P.querySelector('b').textContent = j.nombre; P.querySelector('span').textContent = j.npc ? ACOMPANA : NOMBRE[quien(j)]; P.querySelector('em').textContent = j.npc ? '' : dato(j) + (j.pos !== n ? ' · empate' : '');
    });
  }
  const sale = n => [capa.querySelector('.pd-' + n), capa.querySelector('.pd-placa' + n), capa.querySelector('.pd-fila' + n)].forEach(x => { x.hidden = !x.dataset.hay; });
  function funcion() {
    relojes.forEach(clearTimeout); relojes = []; if (confeti) confeti(); confeti = null; if (voz) voz.parar();
    capa.classList.remove('pd-gana', 'pd-espera'); capa.querySelectorAll('.pd-lugar,.pd-placa,.pd-lista li').forEach(x => { x.hidden = true; });
    const hay = n => capa.querySelector('.pd-' + n).dataset.hay, final = () => { capa.classList.remove('pd-espera'); sale(1); capa.classList.add('pd-gana'); if (!quieto()) confeti = lanzarConfeti(capa.querySelector('canvas')); luego(animar, 4200); };
    if (quieto()) { sale(3); sale(2); final(); return; }
    voz = callado ? null : sonido(); let quita = 0;                      /* con menos de tres pilotos no se espera a los que faltan */
    if (hay(3)) luego(() => { sale(3); voz && voz.golpe(0); }, TIEMPOS[3]); else quita = 2000;
    if (hay(2)) luego(() => { sale(2); voz && voz.golpe(1); }, TIEMPOS[2] - quita); else quita = 3600;
    luego(() => { capa.classList.add('pd-espera'); voz && voz.redoble(1.75); }, TIEMPOS.redoble - quita); luego(() => { final(); voz && voz.fanfarria(); }, TIEMPOS[1] - quita);
  }
  /* Al estudiante no le cargaron las imágenes: el podio en texto, que siempre se puede mostrar */
  function sencillo(js, info) { firma = 'texto'; armar(js, info); capa.classList.add('pd-texto'); llenar(js); [1, 2, 3].forEach(sale); luego(animar, 2500); }
  return {
    get abierto() { return !!capa && !capa.hidden; },
    preparar() { cargar('escena').catch(() => {}); cargar('copa').catch(() => {}); },
    pintar(js, info) {
      if (!js.length || !(js[0].puntos > 0 || js[0].llegada > 0)) return;                  /* nadie corrió: no hay ceremonia */
      const yo = alumno && info.mio && js.findIndex(j => j.id === info.mio.id) > 2 ? info.mio : null; js = completar(js);
      const f = js.slice(0, 3).map(j => [j.id, j.nombre, j.pos, quien(j), j.npc ? '' : dato(j)].join()).join(';'); if (f === firma || pidiendo) return; pidiendo = true; if (!capa) { mio = yo; saliendo = false; }
      Promise.all(['escena', 'copa', ...js.slice(0, 3).map(quien)].map(cargar)).then(() => {
        if (!pidiendo) return; firma = f; if (capa) { llenar(js); return; } armar(js, info); llenar(js); funcion();
      }, () => { if (alumno) sencillo(js, info); }).then(() => { pidiendo = false; });                                      /* sin imágenes queda el podio sencillo */
    },
    limpiar() { pidiendo = false; if (capa || firma) limpiar(); }
  };
}

function lanzarConfeti(cv) {
  const x = cv.getContext('2d'), azar = (a, b) => a + Math.random() * (b - a); let on = true, t0 = performance.now(), ult = t0, ps = [];
  const W = cv.width = 960, H = cv.height = 540, nueva = i => { const lado = i % 2 ? 1 : -1, sube = i < 150; return { x: sube ? W / 2 + lado * W * .47 : azar(0, W), y: sube ? H * .82 : azar(-H, 0), vx: sube ? -lado * azar(60, 420) : azar(-20, 20), vy: sube ? -azar(330, 690) : azar(50, 100), g: azar(0, 6.3), vg: azar(-7, 7), w: azar(6, 12), h: azar(4, 8), c: COLORES[i % COLORES.length], m: i % 6 === 0 }; };
  for (let i = 0; i < 230; i++) ps.push(nueva(i));
  const paso = t => {
    if (!on || !cv.isConnected) return; const d = Math.min(.05, (t - ult) / 1000), seg = (t - t0) / 1000; ult = t; x.clearRect(0, 0, W, H);
    ps = ps.filter(p => {
      p.vy = Math.min(105, p.vy + 430 * d); p.vx *= 1 - 1.1 * d; p.x += (p.vx + Math.sin(p.g) * 26) * d; p.y += p.vy * d; p.g += p.vg * d;
      if (p.y > H + 14) { if (seg > 40) return false; p.y = -14; p.x = azar(0, W); p.vx = 0; p.vy = 60; }
      x.save(); x.translate(p.x, p.y); x.rotate(p.g * .6); x.scale(1, Math.cos(p.g)); x.fillStyle = p.m ? '#ffc21a' : p.c;
      if (p.m) { x.beginPath(); x.arc(0, 0, 7, 0, 7); x.fill(); x.fillStyle = '#a86a00'; x.font = '900 10px sans-serif'; x.textAlign = 'center'; x.fillText('$', 0, 3.6); } else x.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      x.restore(); return true;
    });
    if (ps.length) requestAnimationFrame(paso); else x.clearRect(0, 0, W, H);
  };
  requestAnimationFrame(paso); return () => { on = false; x.clearRect(0, 0, W, H); };
}

/* Sonidos hechos en el momento, melodía propia */
function sonido() {
  let c; try { c = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; }
  const sal = c.createGain(); sal.gain.value = .3; sal.connect(c.destination); c.resume && c.resume().catch(() => {});
  const nota = (f, t, d, v = .3, tipo = 'sawtooth') => { const o = c.createOscillator(), g = c.createGain(), q = c.createBiquadFilter(); o.type = tipo; o.frequency.value = f; q.type = 'lowpass'; q.frequency.value = 2400; const a = c.currentTime + t; g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(v, a + .02); g.gain.setValueAtTime(v, a + d * .6); g.gain.exponentialRampToValueAtTime(.001, a + d); o.connect(q).connect(g).connect(sal); o.start(a); o.stop(a + d + .05); };
  const caja = (t, v) => { const n = c.sampleRate * .09 | 0, b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2; const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; g.gain.value = v; s.connect(g).connect(sal); s.start(c.currentTime + t); };
  return {
    golpe(k) { const r = k ? 349.2 : 293.7; [1, 1.25, 1.5].forEach((m, i) => nota(r * m, i * .07, .5, .22)); caja(0, .6); },
    redoble(s) { for (let t = 0; t < s; t += .045) caja(t, .12 + .4 * t / s); },
    fanfarria() { [[392, 0, .16], [440, .17, .16], [493.9, .34, .16], [587.3, .51, .5], [523.3, 1.05, .2], [587.3, 1.27, .2], [784, 1.5, 1.5]].forEach(([f, t, d]) => { nota(f, t, d, .26); nota(f * .75, t, d, .13); nota(f / 2, t, d, .16, 'triangle'); }); [[293.7, 1.5], [493.9, 1.5]].forEach(([f, t]) => nota(f, t, 1.5, .15)); caja(0, .8); caja(1.5, .9); },
    parar() { if (c.state !== 'closed') c.close().catch(() => {}); }
  };
}
