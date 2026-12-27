/* Super Economía Kart — motor de carreras (clase KartGame). Contrato: SPEC.md, "Contrato del motor src/kart/game.js"
 * y "Flujo pedagógico" (portales A-B-C-D). */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { trocear } from './trozos.js';
import { Calidad } from './calidad.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { TRACKS } from '../tracks.js';
import * as Models from './models.js';
import { getKartTextures } from '../textures.js';
import { Sound } from '../audio.js';
import { cadaPulso } from './pulso.js';
import { KP, KMH, makeKart, stepKart, placeKart, collideKarts } from './physics.js';
import { buildTrack } from './track.js';
import { Backdrop, SKY } from './backdrop.js';
import { Effects, SpeedLines, LookShader } from './effects.js';
import { Estelas } from './estelas.js';
import { Clima } from './clima.js';
import { ChaseCamera } from './camera.js';
import { KartInput, isTouchDevice } from './input.js';
import { Items } from './items.js';
import { Gates, READ_DIST, LANE_LEN } from './gates.js';
import { AIDriver } from './ai.js';
import { POWERS, POWER_TTL, POWER_RANGE, nextPowerDelay, pickPowers } from './powers.js';

const SUB = 1 / 120;
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _o = {};
let SILENT = false;
function snd(fn) { if (SILENT) return; try { fn(); } catch (e) { /* audio opcional */ } }
const WEIGHT = { ligero: 0.85, medio: 1, pesado: 1.2 };
const MODEL_YAW = 0; // los modelos miran hacia +Z

function fmtLap(ms) { const s = ms / 1000; return Math.floor(s / 60) + ':' + (s % 60).toFixed(1).padStart(4, '0'); }

export class KartGame {
  constructor(container, hooks = {}) {
    this.container = container || document.body;
    this.hooks = hooks;
    this._disposed = false; this._loadId = 0;
    this.paused = false; this.state = 'idle'; this.time = 0; this.raceTime = 0;
    this.racers = []; this.answered = new Set();
    this.freeze = null; this.slowmo = 1; this.slowTarget = 1;
    this._hudT = 0; this._mmT = 0; this._hudLast = '';
    window.__kartGame = this; // acceso para QA

    const r = this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;outline:none;';
    if (getComputedStyle(this.container).position === 'static') this.container.style.position = 'relative';
    this.container.appendChild(r.domElement);

    this.scene = new THREE.Scene();
    const { w, h } = this._size();
    this.cam = new ChaseCamera(w / h);
    this.scene.add(this.cam.cam);
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: r.capabilities.isWebGL2 ? 4 : 0 });
    this.composer = new EffectComposer(r, rt);
    this.composer.addPass(new RenderPass(this.scene, this.cam.cam));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.38, 0.55, 1.05);
    this.composer.addPass(this.bloom);
    this.look = new ShaderPass(LookShader);
    this.composer.addPass(this.look);
    this.composer.addPass(new OutputPass());
    this.calidad = new Calidad(this);
    this.effects = new Effects(this.scene);
    this.speedLines = new SpeedLines(this.cam.cam); this.estelas = new Estelas(this.scene);   /* ondas y cintas: solo dibujan */
    this.pmrem = new THREE.PMREMGenerator(r);

    this.input = new KartInput(this.container);
    this.input.onPause = () => { if (this.state === 'idle' || this.attract || this.freeze) return; if (this.hooks.onPauseRequest) this.hooks.onPauseRequest(); else (this.paused ? this.resume() : this.pause()); };
    this.input.onMute = () => snd(() => Sound.setMuted(!Sound.isMuted()));
    this.input.onAny = () => snd(() => Sound.init());
    this.input.keysHandledByApp = !!hooks.onPauseRequest; // con app.js, P/Esc/M los maneja la UI (el mando sí usa onPauseRequest)
    if (isTouchDevice()) this.setTouchControls(true);

    // texto central grande (semáforo, vuelta final, meta)
    const big = document.createElement('div');
    big.style.cssText = 'position:absolute;left:0;right:0;top:30%;text-align:center;pointer-events:none;z-index:4;font:64px "Press Start 2P",monospace;color:#fff;' +
      'text-shadow:0 6px 0 #000,4px 4px 0 #c0182a,-4px -4px 0 #1a3ac0;opacity:0;transition:opacity .15s, transform .25s;transform:scale(.6);';
    this.container.appendChild(big); this.bigEl = big; this._bigT = 0;

    this._ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => this._resize()) : null;
    if (this._ro) this._ro.observe(this.container);
    this._onWin = () => this._resize(); window.addEventListener('resize', this._onWin);
    this._resize();

    // bucle: rAF + respaldo temporizado (Chrome headless no dispara rAF)
    this.last = performance.now(); this._lastTick = 0; this._rafPending = false;
    this._loop = (now) => { this._rafPending = false; this._frame(now); this._schedule(); };
    this._schedule();
    this._fb = setInterval(() => { const now = performance.now(); if (!this._disposed && document.visibilityState === 'visible' && now - this._lastTick > 120) this._frame(now); }, 33);
  }

  // ================================================================== API pública
  /* worldIndex = puesto en la evaluación (0 a 3); opts.pista = qué circuito de TRACKS se corre en ese puesto */
  async loadRace(worldIndex, opts = {}) {
    const id = ++this._loadId;
    window.__GAME_READY = false;
    this._teardown();
    this.worldIndex = Math.max(0, worldIndex | 0);
    const def = this.def = TRACKS[opts.pista != null ? opts.pista : this.worldIndex] || TRACKS[0];
    this.theme = def.theme || 'overworld';
    this.laps = Math.max(1, Math.min(5, (opts.laps | 0) || def.laps || 3));
    this.answered = new Set((opts.answeredSlots || []).filter((s) => s >= 0 && s < 5));
    let tex = {};
    try { tex = getKartTextures(this.theme, this.renderer) || {}; } catch (e) { console.warn('[kart] getKartTextures', e); }
    this.tex = tex;
    if (tex.lava) { tex.lava.wrapS = tex.lava.wrapT = THREE.RepeatWrapping; }
    // pista + fondo
    this.track = buildTrack(def, tex, this.theme);
    this.T = this.track.data;
    this.scene.add(this.track.group);
    this.backdrop = new Backdrop(this, def, this.theme, this.track, Models, tex);
    this._lights(); this.clima = this.theme === 'forest' ? new Clima(this) : null;   /* llovizna en el bosque: solo dibuja */
    // corredores
    const chars = Models.CHARACTERS || [];
    const pid = opts.characterId || (chars[0] && chars[0].id) || 'heroe';
    const order = [pid, ...chars.map((c) => c.id).filter((c) => c !== pid)].slice(0, 8);
    while (order.length < 8) order.push(order[order.length % Math.max(1, chars.length)] || pid);
    const sd = this.T.startIndex * this.T.step;
    const W = def.width || 16;
    const playerSlot = 5;
    const slots = []; for (let s = 0; s < 8; s++) slots.push(s);
    // jugador en playerSlot, el resto en orden
    const others = order.slice(1);
    for (let s = 0; s < 8; s++) {
      const cid = s === playerSlot ? pid : others.shift();
      const ch = chars.find((c) => c.id === cid) || { id: cid, name: cid, stats: {}, colors: {} };
      const st = ch.stats || {};
      // stats del contrato en escala 1..5 (3 = medio); también acepta multiplicadores ~1
      const sc = (v, k) => (v == null ? 1 : v > 1.5 ? 1 + (v - 3) * k : v);
      const k = makeKart({ speed: sc(st.speed, 0.018), accel: sc(st.accel, 0.06), handling: sc(st.handling, 0.05), weight: WEIGHT[ch.weight] || 1 });
      const d = sd - 7 - Math.floor(s / 2) * 7.5, lat = (s % 2 ? 1 : -1) * W * 0.22;
      placeKart(k, this.T, d, lat, 0);
      let obj;
      try { obj = Models.buildKart(cid); } catch (e) { console.warn('[kart] buildKart', e); obj = new THREE.Group(); }
      obj.rotation.order = 'YXZ';
      obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.scene.add(obj);
      const R = { id: cid, name: ch.name || cid, ch, k, obj, isPlayer: s === playerSlot, item: null, rollT: 0, position: 8 - s, finished: false, finishTime: 0,
        baseSpeed: k.statSpeed, emotion: 'idle', emoT: 0, respawn: null, stuckT: 0, lastProg: 0, color: cssColor(ch.colors && (ch.colors.kart || ch.colors.main)), slot: s };
      if (!R.isPlayer) R.ai = new AIDriver(R, this.T, 0.94 + Math.random() * 0.06);
      this.racers.push(R);
      if (R.isPlayer) this.player = R;
    }
    this.player.k.coins = Math.min(10, opts.coins || 0);
    this.items = new Items(this, def, Models);
    // gateCount: cuántos portales usa esta pista (bancos con menos de 5 preguntas por pista)
    const gc = opts.gateCount != null ? Math.max(1, Math.min(5, opts.gateCount | 0)) : null;
    // con menos vueltas, los portales de vueltas posteriores se adelantan a la última vuelta
    let qg = def.questionGates || [];
    if (gc != null) qg = qg.slice(0, gc);
    qg = qg.map((g) => (g.lap > this.laps ? Object.assign({}, g, { lap: this.laps }) : g));
    const gDef = Object.assign({}, def, { questionGates: qg });
    this.gates = new Gates(this, gDef, Models, this.answered);
    this.gates.arm(1);
    trocear(this.track.group); trocear(this.backdrop.group); this.calidad.aplicar();
    // estado
    this.state = 'grid'; this.raceTime = 0; this.cdT = 0; this.freeze = null; this.slowmo = 1; this.slowTarget = 1;
    this.lapTimes = []; this._lapStart = 0; this.lapRecordMs = opts.lapRecordMs > 0 ? opts.lapRecordMs : 0;
    /* pista retomada tras recargar: el reloj sigue desde donde iba (recargar no da un cronómetro nuevo) */
    if (opts.startTimeMs > 0) { this.raceTime = opts.startTimeMs; this._lapStart = opts.startTimeMs; }
    if (opts.retomar && opts.retomar.p > this.T.length) this._retomar(opts.retomar);
    this.finishOrder = []; this.autoDrive = false; this.paused = false;
    this.powersOn = opts.powers !== false; this.powerOffer = null; this.powerT = nextPowerDelay(true);
    this.autoAI = new AIDriver(this.player, this.T, 1, { rubber: false, offset: 0 });
    for (const l of this.track.startLights) l.emissiveIntensity = 0.05;
    this.cam.snapBehind(this.player.k);
    if (this.attract) this.setAttractMode(true);
    if (this.visor) { this._go(true); for (const g of this.gates.list) { g.state = 'hidden'; this.gates._applyState(g, true); } }
    this._sendMinimap(true);
    this._hud(true);
    // dibuja y espera el primer frame
    await new Promise((res) => { this._readyResolve = res; setTimeout(res, 3000); });
    if (id !== this._loadId) return;
  }

  /* Pista retomada: el kart vuelve al punto donde iba (15 m antes, por si estaba cruzando un portal), con sus vueltas y rivales cerca */
  _retomar(r) {
    const T = this.T, L = T.length, sd = T.startIndex * T.step, p = Math.max(L + 2, Math.min((this.laps + 1) * L - 20, r.p - 15));
    const poner = (k, q, lat) => placeKart(k, T, T.wrapDist(q % L + sd), lat, Math.floor(q / L));
    poner(this.player.k, p, 0);
    const lejos = [14, -10, 28, 6, -22, 42, 20]; let j = 0;
    for (const R of this.racers) if (!R.isPlayer) { poner(R.k, Math.max(L + 1, Math.min((this.laps + 1) * L - 5, p + lejos[j % 7])), ((j % 3) - 1) * 4.5); j++; }
    this.lapTimes = Array.isArray(r.laps) ? r.laps.slice() : []; this._lapStart = r.ls >= 0 && r.ls <= this.raceTime ? r.ls : this.raceTime;
    this.gates.arm(Math.max(1, this.player.k.lap)); this._updatePositions();
  }
  /* Lo que hace falta para retomar la pista. null antes de cruzar la salida */
  punto() { const k = this.player && this.player.k; return k && this.T && this.state === 'race' && k.progress > this.T.length ? { p: Math.round(k.progress), ls: Math.round(this._lapStart || 0), laps: this.lapTimes.slice() } : null; }

  /* ---- Cámara del docente ----
     Envío: [avance m, lado m] de cada kart en orden de parrilla; del jugador, además, giro respecto a la pista, volante y derrape */
  paraCamara() {
    const P = this.player, T = this.T; if (!P || !T || this.state === 'idle') return null;
    const k = P.k, i = Math.max(0, k.i); let g = k.yaw - Math.atan2(T.tx[i], T.tz[i]); g = Math.atan2(Math.sin(g), Math.cos(g));
    return { g: +g.toFixed(2), v: +k.steerS.toFixed(1), d: k.drift, r: this.racers.map((R) => [+R.k.progress.toFixed(1), +R.k.lat.toFixed(1)]) };
  }
  /* Visor: pinta la carrera de otro equipo con lo que entregue leer(dt) → { g, v, d, r, salto }. No simula, no suena y no muestra portales */
  setVisor(leer) { this.visor = leer; SILENT = true; this.input.enabled = false; }
  _moverVisor(dt) {
    const s = this.visor(dt); if (!s || !this.track) return;
    const T = this.T, L = T.length, sd = T.startIndex * T.step;
    this.racers.forEach((R, n) => {
      const q = s.r[n]; if (!q) return; const k = R.k, antes = k.progress;
      placeKart(k, T, T.wrapDist(q[0] % L + sd), q[1], Math.floor(q[0] / L));
      const v = dt > 0 ? (q[0] - antes) / dt : 0; k.fwd = R._v = s.salto || Math.abs(v) > 60 ? 0 : (R._v || 0) + (v - (R._v || 0)) * Math.min(1, dt * 5);
      if (R.isPlayer) { k.yaw += s.g; k.steerS = s.v; k.drift = s.d; }
    });
    if (s.salto) this.cam.snapBehind(this.player.k);
    this._updatePositions();
  }

  /* Carrera en línea: el tiempo es el mismo para todos. No se detiene si la ventana queda oculta, y un equipo lento
     no corre en cámara lenta: el tiempo que faltó se simula sin dibujar. */
  setEnVivo(on) {
    this.enVivo = !!on;
    if (on && !this._quitarPulso) this._quitarPulso = cadaPulso(() => {
      if (!this.enVivo || !document.hidden || !this.track || this._disposed) return;
      const now = performance.now(), falta = (now - this.last) / 1000; this.last = now;
      this._alDia(falta); this._hudT = 0.1; this._hud(false);
    });
  }
  _alDia(seg) {
    /* un «¡YA!» de hace rato no debe verse al volver: parecería que la carrera empieza otra vez */
    if (this._bigT > 0 && seg > 0.15) { this._bigT = Math.max(0.001, this._bigT - seg); if (this._bigT <= 0.001) { this.bigEl.style.opacity = 0; this.bigEl.style.transform = 'scale(.6)'; } }
    if (this.paused || this.freeze || this.state === 'idle' || this.state === 'grid') return;
    const suelto = this.inputDisabled; if (seg > 0.25) this.inputDisabled = true;   /* nadie conduce mientras no se ve la pista */
    let n = Math.ceil(Math.min(seg, 180) * 60); const h = Math.min(seg, 180) / n;
    while (n-- > 0 && !this.freeze) { this.slowmo += (this.slowTarget - this.slowmo) * Math.min(1, h * 4); const d = h * this.slowmo; this._step(d / 2); if (!this.freeze) this._step(d / 2); }
    this.inputDisabled = suelto;
  }

  /* faltan: segundos para la salida común (en línea). Sin dato, semáforo completo desde ya */
  startCountdown(faltan) {
    if (!this.track) return;
    this.state = 'countdown'; this.cdT = faltan == null ? 0 : Math.min(1.5, 4.6 - faltan); this._cdStep = 0; this._rocket = { pressedEarly: false, t: -1 };
    snd(() => { Sound.engineStart('player', { rpm: 0.1, load: 0, gain: 0.8 }); });
  }
  pause() { this.paused = true; this.input.enabled = false; snd(() => Sound.engineStopAll && Sound.engineStopAll()); }
  resume() { this.paused = false; this.last = performance.now(); this.input.clear(); }
  isPaused() { return this.paused; }
  setTouchControls(on) { this.input.setTouch(!!on); }
  setAutoDrive(on) { this.autoDrive = !!on; }
  addCoins(n) { if (this.player) { this.player.k.coins = Math.max(0, Math.min(10, this.player.k.coins + (n | 0))); this._hud(true); } }
  setInputEnabled(on) { this.inputDisabled = !on; }

  setAttractMode(on) {
    this.attract = !!on; SILENT = !!on;
    if (on) {
      snd(() => Sound.engineStopAll && Sound.engineStopAll());
      try { Sound.engineStopAll && Sound.engineStopAll(); } catch (_) { /* */ }
      if (this.track) {
        for (const g of this.gates.list) { g.state = 'hidden'; this.gates._applyState(g, false); }
        if (this.state === 'grid' || this.state === 'countdown' || this.state === 'idle') this._go(true);
        for (const l of this.track.startLights) l.emissiveIntensity = 0.05;
      }
      this._attract = { shot: 0, t: 0, target: 0 };
    } else this._sendMinimap(true);   /* al salir de la demo, el mapa recibe el trazado de la pista */
  }

  getState() {
    const P = this.player;
    return { lap: P ? Math.max(1, Math.min(this.laps, P.k.lap)) : 0, laps: this.laps || 3, position: P ? P.position : 0, coins: P ? P.k.coins : 0, item: P ? P.item : null,
      answered: this.answered.size, speed: P ? Math.round(Math.max(0, P.k.fwd) * KMH) : 0, finished: P ? P.finished : false, state: this.state };
  }

  /** Modo captura: coloca al jugador en la fracción t (con rivales alrededor) o a 40 m de un portal pendiente. */
  debugPlace(t, o = {}) {
    if (!this.track) return;
    // formas aceptadas: debugPlace(t, {withGateAhead}) | debugPlace({ t }) | debugPlace({ gate: slot, metersBefore })
    if (t && typeof t === 'object') { o = t; t = o.t || 0; if (o.gate != null) o.withGateAhead = true; }
    const T = this.T, L = T.length;
    if (this.state !== 'race') this._go(true);
    let d = T.wrapDist((t || 0) * L), lap = 1;
    let gate = null;
    if (o.withGateAhead) {
      gate = (o.gate != null ? this.gates.list.find((g) => g.slot === o.gate && g.state !== 'open') : null) || this.gates.list.find((g) => g.state !== 'open') || null;
      if (gate) { lap = gate.lap; d = gate.d - (o.metersBefore || 40); }
    }
    // la línea de meta está en startIndex: la vuelta cuenta desde ahí
    const P = this.player;
    placeKart(P.k, T, d, 0, lap + Math.floor(d / L));
    P.k.fwd = 21; P.k.vx = Math.sin(P.k.yaw) * 21; P.k.vz = Math.cos(P.k.yaw) * 21;
    this.gates.arm(Math.max(1, P.k.lap));
    let j = 0;
    const offs = [14, -10, 28, 6, -22, 42, 20];
    for (const R of this.racers) {
      if (R.isPlayer) continue;
      const dd = d + offs[j % offs.length], lat = ((j % 3) - 1) * 4.5 + (Math.random() - 0.5);
      placeKart(R.k, T, dd, lat, lap + Math.floor(dd / L));
      R.k.fwd = 20; R.k.vx = Math.sin(R.k.yaw) * 20; R.k.vz = Math.cos(R.k.yaw) * 20;
      j++;
    }
    if (gate) {
      // la lectura ya ocurrió (la UI muestra el banner): cámara lenta hasta cruzar
      this.gates.setState(gate, 'slow'); this.slowTarget = 0.45; this.slowmo = 0.45;
    }
    this.raceTime = 42000 + Math.random() * 30000;
    this.cam.snapBehind(P.k);
    this._updatePositions();
    this._hud(true);
  }

  dispose() {
    this._disposed = true; this._loadId++; if (this._quitarPulso) this._quitarPulso();
    cancelAnimationFrame(this._raf); clearInterval(this._fb);
    if (this._ro) this._ro.disconnect();
    window.removeEventListener('resize', this._onWin);
    snd(() => Sound.engineStopAll && Sound.engineStopAll());
    this._teardown();
    this.input.dispose(); this.effects.dispose(); this.estelas.dispose(); this.speedLines.dispose();
    this.pmrem.dispose(); this.bloom.dispose();
    this.composer.renderTarget1.dispose(); this.composer.renderTarget2.dispose();
    this.renderer.dispose(); this.renderer.domElement.remove(); this.bigEl.remove();
  }

  // ================================================================== construcción
  _lights() {
    const S = this.backdrop.S;
    this.hemi = new THREE.HemisphereLight(S.hemiSky, S.hemiGround, S.hemi);
    this.sun = new THREE.DirectionalLight(S.sun, S.sunI);
    this.sun.castShadow = true;
    const sc = this.sun.shadow; sc.mapSize.set(2048, 2048); sc.bias = -0.0004; sc.normalBias = 0.05;
    const c = sc.camera; c.left = -48; c.right = 48; c.top = 48; c.bottom = -48; c.near = 1; c.far = 400; c.updateProjectionMatrix();
    this.scene.add(this.hemi, this.sun, this.sun.target);
    this.scene.fog = new THREE.Fog(S.fog, S.fogNear, S.fogFar);
    this.renderer.toneMappingExposure = S.exposure;
    // entorno PMREM a partir del cielo
    const envScene = new THREE.Scene();
    const sky = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), this.backdrop.skyMat);
    envScene.add(sky);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(S.hemiGround).multiplyScalar(0.6) }));
    ground.position.y = -5; envScene.add(ground);
    if (this.envRT) this.envRT.dispose();
    this.envRT = this.pmrem.fromScene(envScene, 0.02, 0.1, 1500);
    this.scene.environment = this.envRT.texture;
    sky.geometry.dispose(); ground.geometry.dispose(); ground.material.dispose();
    // luces de lava en el castillo
    // luz de estrella / aura del jugador
    this.starLight = new THREE.PointLight(0xffffff, 0, 9, 1.5); this.scene.add(this.starLight);
  }

  _teardown() {
    if (this.clima) { this.clima.dispose(); this.clima = null; }
    for (const R of this.racers) { this.scene.remove(R.obj); R.obj.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); const m = o.material; (Array.isArray(m) ? m : [m]).forEach((x) => x && x.dispose && x.dispose()); } }); }
    this.racers = []; this.player = null;
    if (this.items) { this.items.dispose(); this.items = null; }
    if (this.gates) { this.gates.dispose(); this.gates = null; }
    if (this.backdrop) { this.backdrop.dispose(); this.backdrop = null; }
    if (this.track) { this.scene.remove(this.track.group); this.track.dispose(); this.track = null; }
    for (const l of [this.hemi, this.sun, this.lavaLight, this.starLight, this.cloud]) if (l) { this.scene.remove(l); if (l.target) this.scene.remove(l.target); }
    if (this.sun) this.sun.dispose();
    this.hemi = this.sun = this.lavaLight = this.starLight = null;
    if (this.envRT) { this.envRT.dispose(); this.envRT = null; }
    this.scene.environment = null; this.scene.fog = null;
    this.effects.clear(); this.estelas.clear();
    snd(() => Sound.engineStopAll && Sound.engineStopAll());
    this.state = 'idle';
  }

  // ================================================================== bucle
  _schedule() { if (!this._rafPending && !this._disposed) { this._rafPending = true; this._raf = requestAnimationFrame(this._loop); } }
  _size() { return { w: Math.max(1, this.container.clientWidth || window.innerWidth), h: Math.max(1, this.container.clientHeight || window.innerHeight) }; }
  _resize() {
    const { w, h } = this._size();
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(w, h);
    this.bloom.setSize(w / 2, h / 2);
    this.cam.setAspect(w / h);
    this.effects.setScale(h * this.renderer.getPixelRatio(), this.cam.cam.fov);
    this.bigEl.style.fontSize = Math.max(28, Math.min(72, w / 14)) + 'px';
  }

  _frame(now) {
    if (this._disposed) return;
    this._lastTick = now;
    let dt = (now - this.last) / 1000; this.last = now;
    if (!(dt > 0)) dt = 0;
    this.calidad.medir(dt, !!this.track && !this.paused && this.state !== 'idle' && this.state !== 'grid');
    if (this.enVivo && dt > 0.05 && this.track) this._alDia(dt - 0.05);
    if (dt > 0.05) dt = 0.05;
    dt *= this.qaTimeScale || 1; // solo QA
    this.input.enabled = !this.paused && !this.freeze && this.state !== 'idle' && !this.attract && !this.visor;
    this.input.poll();
    if (this.track) {
      const live = !this.paused;
      this.time += live ? dt : 0;
      // escala temporal: congelado (pregunta), cámara lenta (portal)
      this.slowmo += (this.slowTarget - this.slowmo) * Math.min(1, dt * 4);
      const simDt = live && !this.freeze ? dt * this.slowmo : 0;
      if (this.visor) this._moverVisor(simDt);
      else if (simDt > 0) {
        const n = Math.ceil(simDt / SUB), h = simDt / n;
        for (let s = 0; s < n; s++) this._step(h);
      }
      this._visual(live ? dt : 0, simDt);
      this.composer.render();
      if (!window.__GAME_READY) { window.__GAME_READY = true; }
      if (this._readyResolve) { const r = this._readyResolve; this._readyResolve = null; r(); }
    } else this.composer.render();
  }

  // ================================================================== simulación
  _go(silent) {
    this.state = 'race'; this.cdT = 99;
    for (let k = 0; k < 4; k++) if (this.track) this.track.startLights[k].emissiveIntensity = k === 3 ? 3 : 0.05;
    if (!silent) snd(() => { Sound.sfx('countdownGo'); if (this.playMusic) Sound.playMusic(this.def.music || 'raceOverworld'); });
  }

  _stepCountdown(dt) {
    this.cdT += dt;
    const t = this.cdT, L = this.track.startLights;
    // 0–1.2 s barrido de cámara; luces a 1.6, 2.6, 3.6; ¡YA! a 4.6
    const marks = [1.6, 2.6, 3.6];
    while (this._cdStep < 3 && t >= marks[this._cdStep]) {
      L[this._cdStep].emissiveIntensity = 3.2; this._cdStep++;
      snd(() => Sound.sfx('countdownBeep'));
      this._big(String(4 - this._cdStep), 0.85);
    }
    const P = this.player, inp = this.input;
    if (inp.throttle > 0) { if (t < 3.15) this._rocket.pressedEarly = true; else if (this._rocket.t < 0) this._rocket.t = t; }
    else if (t < 3.15) this._rocket.pressedEarly = false;
    snd(() => Sound.engineUpdate('player', { rpm: inp.throttle ? 0.55 + 0.25 * Math.sin(t * 20) : 0.12, load: inp.throttle ? 0.5 : 0, gain: 0.8 }));
    if (t >= 4.6) {
      for (let k = 0; k < 3; k++) L[k].emissiveIntensity = 0.05;
      this._go(false);
      this._big('¡YA!', 1.0);
      // turbo de salida
      if (this._rocket.t > 0 && !this._rocket.pressedEarly && inp.throttle > 0) { P.k.boostT = 1.1; P.k.boostKind = 2; this.onBoost(P); this._big('¡SALIDA PERFECTA!', 1.2, 0.55); }
      for (const R of this.racers) if (!R.isPlayer && Math.random() < 0.5) { R.k.boostT = 0.6 + Math.random() * 0.5; R.k.boostKind = 1; }
    }
  }

  _step(dt) {
    if (this.state === 'countdown') { this._stepCountdown(dt); return; }
    if (this.state === 'grid') return;
    this.raceTime += dt * 1000;
    const T = this.T, P = this.player;
    // ---- controles
    for (const R of this.racers) {
      const k = R.k;
      if (R.respawn) { this._stepRespawn(R, dt); continue; }
      let inp;
      if (R.isPlayer) {
        if (this.attract || this.autoDrive || R.finished) { inp = this.autoAI.update(dt, this); if (this.attract) k.statSpeed = R.baseSpeed * 0.98; }
        else if (this.inputDisabled) inp = { throttle: 0, brake: 0, steer: 0, drift: false, driftPressed: false };
        else {
          const ii = this.input;
          inp = this._pinp || (this._pinp = {});
          inp.throttle = ii.throttle; inp.brake = ii.brake; inp.steer = ii.steer; inp.drift = ii.drift; inp.driftPressed = ii.driftPressed; inp.digital = !!ii.steerDigital;
          if (ii.itemPressed) { R.throwBack = ii.brake > 0 || ii.back; this.items.use(R); ii.itemPressed = false; }
          ii.driftPressed = false;
        }
      } else inp = R.ai.update(dt, this);
      const clamp = R.isPlayer && !this.attract ? this.gates.clampFor((k.i + 0.5) * T.step, k.lat, this._gc || (this._gc = {})) : null;
      const prevLap = k.lap;
      stepKart(k, inp, dt, T, clamp);
      this._events(R, inp, dt, prevLap);
    }
    if (this.state === 'race') this._powerTick(dt);
    // ---- choques entre karts
    const rs = this.racers;
    for (let a = 0; a < rs.length; a++) for (let b = a + 1; b < rs.length; b++) {
      const A = rs[a], B = rs[b];
      if (A.respawn || B.respawn || A.k.falling || B.k.falling) continue;
      if (collideKarts(A.k, B.k)) {
        if (A.k.starT > 0 && B.k.starT <= 0) this.hitRacer(B, 'star');
        else if (B.k.starT > 0 && A.k.starT <= 0) this.hitRacer(A, 'star');
        else if ((A.isPlayer || B.isPlayer) && !this._bumpCd) { this._bumpCd = 0.25; snd(() => Sound.sfx('wallBump')); this.cam.shake(0.05); }
      }
    }
    if (this._bumpCd) { this._bumpCd -= dt; if (this._bumpCd < 0) this._bumpCd = 0; }
    // ---- ítems y portales
    this.items.update(dt, this.time, this.racers.filter((R) => !R.respawn), dt);
    if (!this.attract) this._gateLogic();
    this._updatePositions();
  }

  _events(R, inp, dt, prevLap) {
    const k = R.k, ev = k.ev, T = this.T;
    const me = R.isPlayer && !this.attract;
    if (ev.hop && me) snd(() => Sound.sfx('hop'));
    if (ev.driftStart && me) snd(() => Sound.sfx('drift'));
    if (ev.miniTurbo) { this.onBoost(R, ev.miniTurbo); if (me) snd(() => Sound.sfx('miniTurbo')); }
    if (ev.wall > 4) {
      if (me) { snd(() => Sound.sfx('wallBump')); this.cam.shake(Math.min(0.25, ev.wall * 0.02)); }
      _v.set(k.x, k.y + 0.4, k.z); this.effects.spark(_v.x, _v.y, _v.z, 0xffe0a0, 8, 5); if (me) this.estelas.choque(k, ev.wall);
    }
    if (ev.land > 4 && me) this.estelas.aterriza(k, ev.land);
    if (ev.land > 6) { this.effects.dust(k.x, k.y, k.z, k.vx, k.vz, 0xc0b8a8); if (me && ev.land > 9) this.cam.shake(0.06); }
    if (ev.offroadEnter && me && k.fwd > 10) snd(() => Sound.sfx('offroad'));
    if (ev.fell) this._startRespawn(R, true);
    // placas turbo
    for (const b of this.track.boostPads) {
      let dd = k.along - T.wrapDist(b.d - T.startIndex * T.step);
      if (dd > T.length / 2) dd -= T.length; if (dd < -T.length / 2) dd += T.length;
      if (Math.abs(dd) < b.hl + 0.8 && Math.abs(k.lat - b.lat) < b.hw + 0.6 && k.onGround) {
        if (k.boostT < 0.9) { k.boostT = 1.1; k.boostKind = 2; this.onBoost(R); if (me) snd(() => Sound.sfx('boost')); }
      }
    }
    // atasco: sin progreso con acelerador → dron de rescate
    if (inp.throttle > 0 && !k.falling && this.state === 'race') {
      R.stuckT += dt;
      if (R.stuckT > 1) { if (k.progress - R.lastProg < 4 && Math.abs(k.fwd) < 3) { if (R.stuckT > (R.isPlayer ? 5 : 3)) { this._startRespawn(R, false); } } else { R.stuckT = 0; R.lastProg = k.progress; } }
    } else { R.stuckT = 0; R.lastProg = k.progress; }
    // vueltas
    if (k.lap !== prevLap) this._lapChange(R, prevLap);
    if (R.emoT > 0) { R.emoT -= dt; if (R.emoT <= 0) R.emotion = 'idle'; }
  }

  _lapChange(R, prev) {
    const k = R.k;
    if (k.lap <= prev) return;
    // tiempo por vuelta del jugador (la salida 0→1 no es una vuelta; la 1.ª cuenta desde el ¡YA!)
    if (R.isPlayer && !this.attract && prev >= 1) {
      const lt = this.raceTime - this._lapStart; this._lapStart = this.raceTime;
      const best = this.lapTimes.length ? Math.min(...this.lapTimes) : Infinity;
      this.lapTimes.push(Math.round(lt));
      if (this.lapRecordMs > 0 && lt < this.lapRecordMs) { this.lapRecordMs = lt; this._toast('🏆 ¡Nuevo récord de vuelta! ' + fmtLap(lt)); snd(() => Sound.sfx('cheer')); }
      else if (lt < best && this.lapTimes.length > 1) this._toast('Mejor vuelta: ' + fmtLap(lt));
    }
    if (k.lap > this.laps) {
      if (R.isPlayer && !this.attract) {
        if (this.answered.size < (this.gates.list.length || 5)) {
          const n = this.gates.list.length - this.answered.size;
          this._toast(`¡Te ${n === 1 ? 'falta 1 portal' : 'faltan ' + n + ' portales'} de pregunta! Da otra vuelta.`);
          this.gates.arm(k.lap);
          return;
        }
        this._finishPlayer();
      } else if (!R.isPlayer && !R.finished) { R.finished = true; R.finishTime = this.raceTime; this.finishOrder.push(R); }
      return;
    }
    if (R.isPlayer && !this.attract) {
      this.gates.arm(k.lap);
      if (k.lap > 1) snd(() => Sound.sfx('lap'));
      if (k.lap === this.laps) { snd(() => { Sound.sfx('finalLap'); Sound.setMusicSpeed(1.12); }); this._big('¡VUELTA FINAL!', 1.6, 0.6); }
      else if (k.lap > 1) this._big(`VUELTA ${k.lap}/${this.laps}`, 1.1, 0.55);
      this._hud(true);
    }
  }

  _finishPlayer() {
    const P = this.player;
    if (P.finished) return;
    P.finished = true; P.finishTime = this.raceTime; this.finishOrder.push(P);
    this.state = 'finished'; this._finT = 0;
    snd(() => { Sound.sfx('raceFinish'); Sound.setMusicSpeed(1); });
    this._big('¡META!', 2.5);
    P.emotion = 'happy'; P.emoT = 99;
    this.effects.confetti(P.k.x, P.k.y + 2, P.k.z, 220);
    this._hud(true);
    const id = this._loadId;
    setTimeout(async () => {
      if (id !== this._loadId || this._disposed) return;
      const res = this._results();
      try { if (this.hooks.onRaceFinished) await this.hooks.onRaceFinished(this.worldIndex, { position: P.position, timeMs: Math.round(P.finishTime), lapsMs: this.lapTimes.slice(), results: res }); } catch (e) { console.warn(e); }
    }, 4200);
  }

  _results() {
    // tiempos estimados para los que no han terminado
    const T = this.T, total = this.laps * T.length;
    const list = this.racers.map((R) => {
      let time = R.finished ? R.finishTime : this.raceTime + Math.max(0, total - R.k.progress) / Math.max(15, KP.vmax * 0.85) * 1000;
      return { R, time };
    });
    list.sort((a, b) => a.time - b.time);
    return list.map((e, i) => ({ characterId: e.R.id, name: e.R.name, timeMs: Math.round(e.time), position: i + 1, isPlayer: e.R.isPlayer }));
  }

  _updatePositions() {
    const arr = this._posArr || (this._posArr = []);
    arr.length = 0; for (const R of this.racers) arr.push(R);
    arr.sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1; if (b.finished) return 1;
      return b.k.progress - a.k.progress;
    });
    arr.forEach((R, i) => { R.position = i + 1; });
  }
  racerAhead(R) { let best = null, bd = Infinity; for (const o of this.racers) { if (o === R) continue; const d = o.k.progress - R.k.progress; if (d > 0 && d < bd) { bd = d; best = o; } } return best; }
  racerBehind(R) { let best = null, bd = Infinity; for (const o of this.racers) { if (o === R) continue; const d = R.k.progress - o.k.progress; if (d > 0 && d < bd) { bd = d; best = o; } } return best; }

  // ---------------------------------------------------------------- daños / turbo
  hitRacer(R, kind) {
    const k = R.k;
    if (k.starT > 0 || k.spinT > 0 || R.respawn) return;
    k.spinT = kind === 'crush' ? 1.6 : kind === 'banana' ? 1.0 : 1.3;
    k.fwd *= 0.3; k.vx *= 0.3; k.vz *= 0.3; k.drift = 0; k.driftT = 0; k.driftLv = 0; k.boostT = 0;
    if (kind !== 'banana') { k.vy = 5; k.onGround = false; }
    if (kind !== 'star') k.coins = Math.max(0, k.coins - 2);
    R.emotion = 'hit'; R.emoT = 1.6;
    this.effects.spark(k.x, k.y + 0.8, k.z, kind === 'burn' ? 0xff7020 : 0xffffff, 18, 6); this.estelas.golpe(k);
    if (kind === 'burn') for (let j = 0; j < 8; j++) this.effects.smoke(k.x, k.y + 0.5, k.z, 0, 0, 0x333333, 0.6, 1.4);
    if (R.isPlayer && !this.attract) { snd(() => Sound.sfx(kind === 'banana' ? 'bananaSlip' : kind === 'shell' ? 'shellHit' : 'spinOut')); this.cam.shake(0.18); }
  }
  thwompSlam(hz) {
    this.effects.dust(hz.x, hz.y, hz.z, 0, 0, 0xa0a0b0); this.effects.dust(hz.x, hz.y, hz.z, 3, 0, 0xa0a0b0); this.effects.dust(hz.x, hz.y, hz.z, -3, 0, 0xa0a0b0);
    const P = this.player; if (P && Math.hypot(P.k.x - hz.x, P.k.z - hz.z) < 30) this.cam.shake(0.22);
  }
  // ---------------------------------------------------------------- superpoderes (solo el jugador)
  /** Rival más cercano por distancia en la carrera (delante o detrás). */
  nearestRival(R = this.player) {
    let best = null, bd = Infinity;
    for (const o of this.racers) {
      if (o === R || o.finished || o.respawn) continue;
      const d = Math.abs(o.k.progress - R.k.progress);
      if (d < bd) { bd = d; best = o; }
    }
    return best && bd <= POWER_RANGE ? { racer: best, dist: Math.round(bd), ahead: best.k.progress >= R.k.progress } : null;
  }
  _powerTick(dt) {
    const P = this.player;
    if (this.powerOffer && (!P || P.finished)) { this._endOffer(null); return; }
    if (!this.powersOn || this.attract || this.autoDrive || !P || P.finished) return;
    if (this.powerOffer && this.slowTarget < 1) { this._endOffer(null); return; }   // llega un portal: la pregunta manda
    if (this.powerOffer) {
      this.powerOffer.ttl -= dt;
      if (this.powerOffer.ttl <= 0) this._endOffer(null);
      else if ((this._tgtT = (this._tgtT || 0) - dt) <= 0) { this._tgtT = 0.4; this._sendOffer(); }   // rival objetivo al día
      return;
    }
    if (this.slowTarget < 1) return;   // acercándose a un portal: no distraer
    this.powerT -= dt;
    if (this.powerT > 0) return;
    if (!this.nearestRival()) { this.powerT = 3; return; }
    this.powerOffer = { choices: pickPowers(3), ttl: POWER_TTL };
    this._sendOffer();
    snd(() => Sound.sfx('itemRoulette'));
  }
  _sendOffer() {
    const o = this.powerOffer, n = this.nearestRival();
    try { if (this.hooks.onPowerOffer) this.hooks.onPowerOffer({ choices: o.choices, ttl: o.ttl, ttlMax: POWER_TTL, target: n ? { name: n.racer.name, dist: n.dist, ahead: n.ahead } : null }); } catch (_) { /* */ }
  }
  _endOffer(result) {
    this.powerOffer = null; this.powerT = nextPowerDelay(false);
    try { if (this.hooks.onPowerEnd) this.hooks.onPowerEnd(result); } catch (_) { /* */ }
  }
  /** El estudiante elige un poder de la oferta (índice 0..2 o id). Devuelve el resultado o null. */
  choosePower(which) {
    const o = this.powerOffer;
    if (!o || this.paused || this.freeze) return null;
    const pw = typeof which === 'number' ? o.choices[which] : o.choices.find((c) => c.id === which);
    if (!pw) return null;
    const n = this.nearestRival();
    if (!n) { this._endOffer({ power: pw, target: null }); return null; }
    const T = n.racer, k = T.k, P = this.player;
    let detail = '';
    if (k.starT > 0) detail = 'tenía escudo: no le afectó';
    else if (pw.id === 'arancel') { k.slowT = 3; T.emotion = 'hit'; T.emoT = 3; this.effects.spark(k.x, k.y + 1, k.z, 0xc0703a, 22, 5); }
    else if (pw.id === 'congelar') { k.frozenT = 2; k.boostT = 0; T.emotion = 'hit'; T.emoT = 2; this.effects.spark(k.x, k.y + 1, k.z, 0x9fe8ff, 30, 6); }
    else if (pw.id === 'impuesto') { const c = Math.min(3, k.coins); k.coins -= c; P.k.coins = Math.min(10, P.k.coins + c); detail = c ? '+' + c + ' monedas para ti' : 'no tenía monedas'; this.effects.spark(k.x, k.y + 1, k.z, 0xffd040, 18, 5); }
    else if (pw.id === 'burbuja') { this.hitRacer(T, 'shell'); this.effects.spark(k.x, k.y + 1.2, k.z, 0xe0b0ff, 26, 7); }
    snd(() => Sound.sfx('throw'));
    const result = { power: pw, target: { name: T.name, dist: n.dist, ahead: n.ahead }, detail };
    this._endOffer(result);
    return result;
  }
  onBoost(R, lv = 0) { this.estelas.turbo(R, lv, R.isPlayer); R._flameT = 0.35; R._flameKind = lv === 1 ? 1 : lv === 3 ? 3 : 0; }
  sfx(name, R) { if (R && !R.isPlayer) return; if (this.attract) return; snd(() => Sound.sfx(name)); }

  // ---------------------------------------------------------------- dron de rescate — nunca atascado
  _startRespawn(R, fell) {
    if (R.respawn) return;
    const k = R.k, T = this.T;
    R.respawn = { t: 0, fell, d: (k.i + 0.5) * T.step - 6 };
    if (fell && R.isPlayer && !this.attract) snd(() => Sound.sfx('spinOut'));
    if (fell && this.theme === 'castle') for (let j = 0; j < 14; j++) this.effects.lavaBubble(k.x, k.y, k.z);
  }
  _stepRespawn(R, dt) {
    const S = R.respawn, k = R.k, T = this.T;
    S.t += dt;
    if (S.t < 0.7) { if (k.falling) { k.vy -= KP.gravity * dt; k.y += k.vy * dt; } return; }
    if (!S.placed) {
      S.placed = true;
      // punto seguro: centro de la pista, hacia atrás si hay peligro de caída
      const oldAlong = k.along;
      placeKart(k, T, S.d, 0, k.lap);
      if (k.along > T.length * 0.75 && oldAlong < T.length * 0.25) { k.lap--; k.progress -= T.length; }
      // mantener la vuelta coherente
      S.y0 = k.y; k.y += 7;
      if (!this.cloud) this.cloud = this._makeCloud();
      this.cloud.visible = true;
    }
    const f = Math.min(1, (S.t - 0.7) / 1.3);
    k.y = S.y0 + 7 * (1 - f * f * (3 - 2 * f));
    if (this.cloud) { this.cloud.position.set(k.x, k.y + 3.4, k.z); this.cloud.rotation.y = this.time * 0.4; for (const r of this.cloud.userData.rotors || []) r.rotation.y = this.time * 40; }
    if (S.t >= 2.0) {
      R.respawn = null; k.y = S.y0; k.onGround = true; k.falling = 0; k.vy = 0; k.fwd = 4; k.spinT = 0; k.spinYaw = 0;
      k.vx = Math.sin(k.yaw) * 4; k.vz = Math.cos(k.yaw) * 4; R.stuckT = 0; R.lastProg = k.progress;
      if (this.cloud && !this.racers.some((o) => o.respawn)) this.cloud.visible = false;
    }
  }
  _makeCloud() {   // dron de rescate (con gancho)
    const g = new THREE.Group();
    const body = new THREE.MeshStandardMaterial({ color: 0xffc61a, roughness: 0.35, metalness: 0.2 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x26262e, roughness: 0.5 });
    const light = new THREE.MeshStandardMaterial({ color: 0x12a899, emissive: 0x12a899, emissiveIntensity: 1.4 });
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.55, 18, 12), body); core.scale.set(1, 0.55, 1); g.add(core);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), light); eye.position.set(0, -0.05, 0.5); g.add(eye);
    g.userData.rotors = [];
    for (let j = 0; j < 4; j++) {
      const a = Math.PI / 4 + j * Math.PI / 2, x = Math.cos(a) * 1.0, z = Math.sin(a) * 1.0;
      const arm = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.08, 0.12), dark); arm.position.set(x / 2, 0.05, z / 2); arm.rotation.y = -a; g.add(arm);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.18, 10), dark); hub.position.set(x, 0.12, z); g.add(hub);
      const rotor = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.02, 0.1), dark); rotor.position.set(x, 0.23, z); g.add(rotor); g.userData.rotors.push(rotor);
    }
    const line = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 3, 4), new THREE.MeshBasicMaterial({ color: 0x222222 })); line.position.y = -1.6; g.add(line);
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.035, 6, 14, Math.PI * 1.4), dark); hook.position.y = -3.15; g.add(hook);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.scene.add(g); return g;
  }

  // ---------------------------------------------------------------- portales (flujo pedagógico)
  _gateLogic() {
    const P = this.player, k = P.k, T = this.T, G = this.gates;
    if (P.finished || P.respawn) return;
    const pd = (k.i + 0.5) * T.step;
    let anySlow = false;
    for (const g of G.list) {
      if (g.state === 'hidden' || g.state === 'open') continue;
      const dl = G.delta(g, pd);
      if (g.state === 'armed' && dl <= READ_DIST && dl > 2) { this._gateRead(g); return; }
      if ((g.state === 'armed' || g.state === 'slow') && dl <= 0 && dl > -25) {
        const lane = g.lockLane != null ? g.lockLane : G.laneOf(g, k.lat);
        if (g.state === 'armed') this._gateRead(g, () => this._gateAnswer(g, lane)); else this._gateAnswer(g, lane);
        return;
      }
      if (g.state === 'slow' && dl > 0 && dl < READ_DIST + 60) {
        anySlow = true;
        // avisa a la interfaz del carril actual (y si ya quedó bloqueado entre muros)
        const lane = g.lockLane != null ? g.lockLane : G.laneOf(g, k.lat), locked = g.lockLane != null;
        const key = g.slot + ':' + lane + ':' + locked;
        if (key !== this._laneKey) { this._laneKey = key; try { if (this.hooks.onGateLane) this.hooks.onGateLane(lane, locked); } catch (_) { /* */ } }
      }
    }
    this.slowTarget = anySlow ? 0.45 : 1;
  }

  async _gateRead(g, then) {
    const id = this._loadId;
    G_state(this.gates, g, 'reading');
    this.freeze = 'read'; this._freezeCam = null;
    this.input.clear();
    snd(() => { Sound.sfx('gateOpen'); Sound.duck(true); });
    try { if (this.hooks.onQuestionRead) await this.hooks.onQuestionRead(this.worldIndex, g.slot); } catch (e) { console.warn('[kart] onQuestionRead', e); }
    if (id !== this._loadId || this._disposed) return;
    snd(() => Sound.duck(false));
    G_state(this.gates, g, 'slow');
    this.freeze = null; this.slowTarget = 0.45; this.slowmo = 0.45; this.last = performance.now();
    this.input.clear();
    if (then) then();
  }

  async _gateAnswer(g, lane) {
    const id = this._loadId, P = this.player, k = P.k;
    g.lane = lane;
    G_state(this.gates, g, 'answering');
    this.freeze = 'answer';
    this.effects.burst(k.x, k.y + 1.5, k.z, [0xe8333a, 0x2f6bff, 0x26b84a, 0xffc61a][lane], 50, 7);
    let ok = true; const t0 = performance.now();
    try { ok = this.hooks.onQuestionAnswer ? !!(await this.hooks.onQuestionAnswer(this.worldIndex, g.slot, lane)) : true; } catch (e) { console.warn('[kart] onQuestionAnswer', e); }
    if (id !== this._loadId || this._disposed) return;
    this.answered.add(g.slot);
    G_state(this.gates, g, 'open');
    this.freeze = null; this.slowTarget = 1;
    /* Si la respuesta fue instantánea (aviso sin pausa) no se sueltan las teclas: el jugador sigue derrapando */
    if (performance.now() - t0 > 150) { this.last = performance.now(); this.input.clear(); }
    if (ok) {
      k.boostT = Math.max(k.boostT, 2.5); k.boostKind = 2; k.coins = Math.min(10, k.coins + 3);
      this.onBoost(P);
      this.effects.burst(k.x, k.y + 1.2, k.z, 0xffd040, 120, 11); this.estelas.acierto(k);
      this.effects.confetti(k.x, k.y + 2, k.z, 180);
      P.emotion = 'happy'; P.emoT = 2.5;
      this._big('¡CORRECTO!', 1.4);
      snd(() => { Sound.sfx('boost'); Sound.sfx('cheer'); });
    } else {
      k.spinT = 1.0; k.fwd *= 0.5; k.vx *= 0.5; k.vz *= 0.5; k.drift = 0;
      P.emotion = 'hit'; P.emoT = 1.5;
      /* Los rivales (PC) también frenan: pierden la mitad de su velocidad y van lentos 1 s */
      for (const R of this.racers) {
        if (R.isPlayer || R.respawn || R.finished) continue;
        const r = R.k; r.fwd *= 0.5; r.vx *= 0.5; r.vz *= 0.5; r.drift = 0; r.driftT = 0; r.driftLv = 0; r.boostT = 0;
        r.slowT = Math.max(r.slowT, 1.0);
      }
      snd(() => Sound.sfx('spinOut'));
    }
    this._hud(true);
  }

  // ================================================================== visual por frame
  _visual(dt, simDt) {
    const t = this.time, P = this.player, T = this.T;
    // ---- karts
    for (const R of this.racers) this._poseKart(R, dt, simDt, t);
    // ---- cámara
    this._camera(dt);
    // ---- sol que sigue al jugador
    const f = P.k;
    const sd = this.backdrop.sunDir;
    const cx = Math.round(this.cam.cam.position.x * 0.5 + f.x * 0.5), cz = Math.round(this.cam.cam.position.z * 0.5 + f.z * 0.5);
    this.sun.target.position.set(cx, f.y, cz);
    this.sun.position.set(cx + sd.x * 150, f.y + sd.y * 150, cz + sd.z * 150);
    this.sun.target.updateMatrixWorld();
    if (this.lavaLight) { this.lavaLight.position.set(f.x, this.track.lavaY + 5, f.z); this.lavaLight.intensity = 160 + 30 * Math.sin(t * 3); }
    if (this.track.lavaTex) { this.track.lavaTex.offset.x = t * 0.02; this.track.lavaTex.offset.y = t * 0.013; }
    if (this.track.boostMat && this.track.boostMat.map) this.track.boostMat.map.offset.y = (t * 1.6) % 1;
    if (this.track.boostMat) this.track.boostMat.emissiveIntensity = 1.1 + 0.4 * Math.sin(t * 10);
    // ---- módulos
    if (Models.updateModels) { try { Models.updateModels(t); } catch (_) { /* */ } }
    this.backdrop.update(dt, t, f);
    this.gates.update(dt, t);
    this.effects.update(simDt > 0 ? simDt : (this.freeze ? dt * 0.15 : 0)); this.estelas.cuadro(simDt > 0 ? simDt : 0, this.cam.cam, f, this.calidad.nivel);
    if (this.clima) this.clima.cuadro(simDt > 0 ? simDt : 0, this.calidad.nivel);
    // líneas de velocidad / desenfoque radial
    const boost = (f.boostT > 0 || f.starT > 0) && !this.attract ? 1 : 0;
    this._boostVis = (this._boostVis || 0) + (boost - (this._boostVis || 0)) * Math.min(1, dt * 5);
    this.speedLines.update(t, this._boostVis * Math.min(1, Math.max(0, f.fwd) / 25));
    this.look.uniforms.uBlur.value = this._boostVis * 0.022;
    // ---- texto central
    if (this._bigT > 0) { this._bigT -= dt; if (this._bigT <= 0) { this.bigEl.style.opacity = 0; this.bigEl.style.transform = 'scale(.6)'; } }
    // ---- HUD / minimapa / sonido
    this._hudT -= dt; if (this._hudT <= 0) { this._hudT = 0.1; this._hud(false); }
    this._mmT -= dt; if (this._mmT <= 0) { this._mmT = 0.1; this._sendMinimap(false); }
    this._engineSounds();
    if (this.state === 'finished') { this._finT += dt; if (this._finT < 4 && Math.random() < dt * 2.5) { _v.copy(this.cam.cam.position); this.effects.firework(f.x + (Math.random() - 0.5) * 40, f.y + 22 + Math.random() * 12, f.z + (Math.random() - 0.5) * 40, Math.random()); snd(() => Sound.sfx('cheer')); } }
  }

  _poseKart(R, dt, simDt, t) {
    const k = R.k, o = R.obj, T = this.T;
    o.visible = !(R.respawn && R.respawn.t < 0.7 && R.respawn.fell && k.y < (this.track.lavaY != null ? this.track.lavaY : -1e9));
    o.position.set(k.x, k.y, k.z);
    // orientación: rumbo + ángulo de derrape + trompo; cabeceo y alabeo del terreno
    const i = Math.max(0, k.i);
    const pitch = k.onGround ? Math.asin(Math.max(-0.6, Math.min(0.6, T.ty[i]))) : (R._pitch || 0) * 0.98 - (k.vy < 0 ? 0.003 : 0);
    R._pitch = pitch;
    const roll = k.onGround && Math.abs(k.lat) < T.hw[i] + 1 ? Math.atan(T.bk[i]) : 0;
    R._roll = (R._roll || 0) + (roll - (R._roll || 0)) * Math.min(1, dt * 8);
    // nota: yaw del modelo — dirección (sin yaw, cos yaw) = +Z rotado
    o.rotation.set(-pitch, k.yaw + MODEL_YAW + k.spinYaw, -R._roll);
    const hop = k.hopping ? Math.min(1, Math.max(0, k.y - T.surfaceY(i, 0, k.lat)) / 0.35) : 0;
    try {
      R.wheelAng = (R.wheelAng || 0) + k.fwd * simDt / 0.24;
      Models.animateKart(o, { steer: k.steerS, speed: k.fwd, wheelSpin: R.wheelAng, drift: k.drift, boost: k.boostT > 0, t, hop, dt });
      let emo = R.emotion;
      if (emo === 'idle' && R.isPlayer && this.input.back && !this.attract) emo = 'look-back';
      Models.animateDriver(o, { emotion: emo, t, steer: k.steerS, dt });
    } catch (e) { if (!this._animWarn) { this._animWarn = true; console.warn('[kart] animate', e); } }
    if (simDt <= 0) return;
    // ---- partículas
    const fx = Math.sin(k.yaw), fz = Math.cos(k.yaw), rx = -fz, rz = fx;
    const near = (this.cam.cam.position.x - k.x) ** 2 + (this.cam.cam.position.z - k.z) ** 2 < 90 * 90;
    if (!near) return;
    if (k.drift !== 0 && k.onGround) {
      for (const s of [-1, 1]) {
        const wx = k.x - fx * 0.65 + rx * s * 0.62, wz = k.z - fz * 0.65 + rz * s * 0.62;
        this.effects.driftSparks(wx, k.y, wz, k.driftLv, -fx * 0.6 + rx * k.drift * -0.4, -fz * 0.6 + rz * k.drift * -0.4, k.driftLv ? 2 : 1);
        if (Math.random() < 0.35) this.effects.smoke(wx, k.y, wz, -fx * 2, -fz * 2, 0xe8e8ec, 0.22, 0.8);
      }
    }
    if (k.offroad && k.fwd > 6 && k.onGround && Math.random() < 0.6) {
      const col = { grass: 0x6a8a3a, sand: 0xd8c08a, rock: 0x8a7a6a, dirt: 0x8a6a42, lava: 0x6a5a5a }[this.track.offType] || 0x8a7a5a;
      this.effects.dust(k.x - fx, k.y, k.z - fz, -fx * k.fwd * 0.2, -fz * k.fwd * 0.2, col);
    }
    if (R._flameT > 0 || k.boostT > 0) {
      R._flameT -= simDt;
      const ex = R.obj.userData && R.obj.userData.exhausts;
      const kind = k.boostT > 0 && R._flameKind ? R._flameKind : 0;
      if (ex && ex.length) for (const e of ex) { e.getWorldPosition(_v); this.effects.flame(_v.x, _v.y, _v.z, -fx * 9, 0.5, -fz * 9, kind); }
      else this.effects.flame(k.x - fx * 1.1, k.y + 0.45, k.z - fz * 1.1, -fx * 9, 0.5, -fz * 9, kind);
    }
    if (k.starT > 0 && Math.random() < 0.7) this.effects.spark(k.x + (Math.random() - 0.5) * 1.6, k.y + Math.random() * 1.6, k.z + (Math.random() - 0.5) * 1.6, new THREE.Color().setHSL((t * 2) % 1, 1, 0.6).getHex(), 1, 2);
    if (R.isPlayer) {
      if (k.starT > 0) { this.starLight.position.set(k.x, k.y + 1.5, k.z); this.starLight.color.setHSL((t * 2) % 1, 1, 0.6); this.starLight.intensity = 25; }
      else if (this.theme === 'castle' || this.theme === 'city') { this.starLight.position.set(k.x - fx * 1.6, k.y + 2.6, k.z - fz * 1.6); this.starLight.color.setHex(0xffe6c8); this.starLight.intensity = 16; }   /* luz propia: de noche el kart se perdía */
      else this.starLight.intensity = 0;
    }
  }

  _camera(dt) {
    const P = this.player, k = P.k, T = this.T, c = this.cam;
    const vis = { x: k.x, y: k.y, z: k.z, yaw: k.yaw, fwd: k.fwd, boost: k.boostT > 0, drift: k.drift, steer: k.steerS };
    if (this.attract) return this._attractCam(dt);
    if (this.state === 'grid' || this.state === 'countdown') {
      // barrido cinematográfico: desde delante de la parrilla hasta detrás del jugador
      const ct = this.state === 'countdown' ? Math.max(0, this.cdT) : 0;
      const a = Math.min(1, ct / 2.4), e = a * a * (3 - 2 * a);
      const fx = Math.sin(k.yaw), fz = Math.cos(k.yaw);
      const orbit = (1 - e) * 2.4 + 0.6 * Math.sin(this.time * 0.25) * (1 - e);
      const r = 9 + (1 - e) * 10;
      _v.set(k.x + Math.sin(k.yaw + Math.PI + orbit) * r * (1 - e) - fx * 6 * e, k.y + 2.6 + (1 - e) * 4, k.z + Math.cos(k.yaw + Math.PI + orbit) * r * (1 - e) - fz * 6 * e);
      _v2.set(k.x + fx * 4 * e, k.y + 1, k.z + fz * 4 * e);
      c.cine(_v, _v2, this.state === 'grid' && !this._camInit ? 0 : dt, 6, 58);
      this._camInit = true;
      return;
    }
    if (this.freeze === 'read') {
      // muestra el portal desde arriba-detrás del jugador
      const g = this.gates.list.find((q) => q.state === 'reading');
      if (g) {
        T.pointAt(g.d - 2, 0, _o);
        const fx = Math.sin(k.yaw), fz = Math.cos(k.yaw);
        _v.set(k.x - fx * 7, k.y + 9, k.z - fz * 7); _v2.set(_o.x, _o.y + 2, _o.z);
        c.cine(_v, _v2, dt, 2.2, 52);
        return;
      }
    }
    if (this.state === 'finished') {
      const a = this.time * 0.4;
      _v.set(k.x + Math.sin(a) * 7, k.y + 2.8, k.z + Math.cos(a) * 7); _v2.set(k.x, k.y + 1, k.z);
      c.cine(_v, _v2, 0, 3, 55);
      return;
    }
    if (P.respawn && P.respawn.placed) { _v.set(k.x - Math.sin(k.yaw) * 9, k.y + 4, k.z - Math.cos(k.yaw) * 9); _v2.set(k.x, k.y + 1, k.z); c.cine(_v, _v2, dt, 3, 60); return; }
    T.pointAt((k.i + 0.5) * T.step, 0, _o);
    c.chase(vis, dt, { lookBack: this.input.back && !this.autoDrive, groundY: P.respawn ? null : T.surfaceY(Math.max(0, k.i), 0, k.lat) });
  }

  _attractCam(dt) {
    const A = this._attract || (this._attract = { shot: 0, t: 0, target: 0 });
    A.t += dt;
    if (A.t > 6) { A.t = 0; A.shot = (A.shot + 1) % 4; A.target = Math.floor(Math.random() * this.racers.length); }
    const R = this.racers[A.target] || this.player, k = R.k, c = this.cam, T = this.T;
    const fx = Math.sin(k.yaw), fz = Math.cos(k.yaw);
    const ancha = c.camera ? c.camera.aspect > 1.15 : innerWidth > innerHeight * 1.15, rx = Math.cos(k.yaw), rz = -Math.sin(k.yaw), lado = ancha ? 1 : 0;   /* con la tarjeta a la izquierda, el piloto queda a la derecha */
    if (A.shot === 0) { _v.set(k.x + fx * 4.6 + rx * 1.2, k.y + 1.5, k.z + fz * 4.6 + rz * 1.2); _v2.set(k.x - rx * 1.6 * lado, k.y + 0.7, k.z - rz * 1.6 * lado); c.cine(_v, _v2, 0, 4, 48); }
    else if (A.shot === 1) { const a = k.yaw + 0.9 + A.t * 0.16, sx = -Math.cos(a), sz = Math.sin(a); _v.set(k.x + Math.sin(a) * 5, k.y + 1.6, k.z + Math.cos(a) * 5); _v2.set(k.x + sx * 1.7 * lado, k.y + 0.6, k.z + sz * 1.7 * lado); c.cine(_v, _v2, 0, 4, 46); }
    else if (A.shot === 2) { _v.set(k.x - fx * 5.6 - rx * 1.4, k.y + 2.1, k.z - fz * 5.6 - rz * 1.4); _v2.set(k.x + fx * 5 + rx * 3.2 * lado, k.y + 0.6, k.z + fz * 5 + rz * 3.2 * lado); c.cine(_v, _v2, 0, 4, 54); }
    else { if (A.t < dt * 2 || !A.side) { T.pointAt((k.i + 0.5) * T.step + 45, (T.hw[Math.max(0, k.i)] + 5) * (Math.random() < 0.5 ? -1 : 1), _o); A.side = { x: _o.x, y: _o.y + 1.4, z: _o.z }; } _v.set(A.side.x, A.side.y, A.side.z); _v2.set(k.x, k.y + 0.8, k.z); c.cine(_v, _v2, dt, 6, 40); }
  }

  _engineSounds() {
    if (this.attract || this.paused || this.state === 'idle' || this.state === 'grid') return;
    const P = this.player, k = P.k;
    const rpm = Math.min(1, Math.max(0, k.fwd) / KP.vboost + (this.input.throttle && this.state === 'countdown' ? 0.4 : 0));
    snd(() => Sound.engineUpdate('player', { rpm, load: this.input.throttle && !this.freeze ? 1 : 0.2, drift: k.drift !== 0, boost: k.boostT > 0, gain: this.freeze ? 0.25 : 0.8 }));
    // hasta 3 rivales cercanos
    const near = this.racers.filter((R) => !R.isPlayer).map((R) => ({ R, d: Math.hypot(R.k.x - k.x, R.k.z - k.z) })).sort((a, b) => a.d - b.d).slice(0, 3);
    near.forEach((n, j) => snd(() => Sound.engineUpdate('ai' + j, { rpm: Math.min(1, Math.max(0, n.R.k.fwd) / KP.vboost), load: 0.8, drift: n.R.k.drift !== 0, boost: n.R.k.boostT > 0, gain: Math.max(0, 0.45 * (1 - n.d / 45)) })));
  }

  // ================================================================== HUD / minimapa / textos
  _hud(force) {
    const P = this.player; if (!P || !this.hooks.onHud || this.attract) return;
    const k = P.k;
    const h = { lap: Math.max(1, Math.min(this.laps, k.lap)), laps: this.laps, position: P.position, racers: 8, coins: k.coins, item: P.item, itemRolling: P.rollT > 0,
      speedKmh: Math.round(Math.max(0, k.fwd) * KMH), answered: this.answered.size, totalQ: 5, trackName: this.def.name, code: this.def.code, raceTimeMs: Math.round(this.raceTime), finalLap: k.lap >= this.laps,
      lapTimeMs: Math.round(this.raceTime - (this._lapStart || 0)), bestLapMs: this.lapTimes && this.lapTimes.length ? Math.min(...this.lapTimes) : 0, lapRecordMs: Math.round(this.lapRecordMs || 0) };
    const key = h.bestLapMs + '|' + h.lap + '|' + h.position + '|' + h.coins + '|' + h.item + '|' + h.itemRolling + '|' + h.speedKmh + '|' + h.answered + '|' + Math.floor(h.raceTimeMs / 100);
    if (!force && key === this._hudLast) return;
    this._hudLast = key;
    try { this.hooks.onHud(h); } catch (e) { console.warn(e); }
  }
  _sendMinimap(full) {
    if (!this.hooks.onMinimap || !this.T || this.attract) return;
    const T = this.T;
    if (full || !this._mm) {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let i = 0; i < T.N; i++) { x0 = Math.min(x0, T.px[i]); x1 = Math.max(x1, T.px[i]); z0 = Math.min(z0, T.pz[i]); z1 = Math.max(z1, T.pz[i]); }
      const s = Math.max(x1 - x0, z1 - z0) * 1.08, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      this._mm = { s, cx, cz };
      const path = []; for (let i = 0; i < T.N; i += 4) path.push([(T.px[i] - cx) / s + 0.5, (T.pz[i] - cz) / s + 0.5]);
      this._mmPath = path;
    }
    const m = this._mm;
    const racers = this.racers.map((R) => ({ x: (R.k.x - m.cx) / m.s + 0.5, z: (R.k.z - m.cz) / m.s + 0.5, isPlayer: R.isPlayer, color: R.color, id: R.id, position: R.position }));
    try { this.hooks.onMinimap(full ? { path: this._mmPath, racers, gates: this.gates.list.map((g) => { this.T.pointAt(g.d, 0, _o); return { x: (_o.x - m.cx) / m.s + 0.5, z: (_o.z - m.cz) / m.s + 0.5, state: g.state, slot: g.slot }; }) } : { racers }); } catch (e) { console.warn(e); }
  }
  _toast(s) { if (this.hooks.onToast) try { this.hooks.onToast(s); } catch (_) { /* */ } }
  _big(text, dur = 1, scale = 1) {
    const el = this.bigEl;
    el.textContent = text; el.style.opacity = 1; el.style.transform = `scale(${scale})`;
    this._bigT = dur;
  }
}

function G_state(gates, g, s) { gates.setState(g, s); }
function cssColor(c) { if (c == null) return '#ffffff'; return typeof c === 'number' ? '#' + c.toString(16).padStart(6, '0') : String(c); }
export { LANE_LEN, SKY };
