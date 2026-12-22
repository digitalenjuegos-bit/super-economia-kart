/* Portales de pregunta: 4 carriles A-B-C-D separados por muros, arcos de color con letra gigante,
 * pintura de carril en el asfalto, embudo que cubre todo el ancho, detección de carril y estados. */
import * as THREE from 'three';
import { CURB_W } from './trackdata.js';

export const LANE_COLORS = [0xe8333a, 0x2f6bff, 0x26b84a, 0xffc61a];
export const LETTERS = ['A', 'B', 'C', 'D'];
export const LANE_LEN = 34;      // longitud de los carriles separados antes del arco
export const FUNNEL_LEN = 75;    // embudo (muros a ras de calzada) antes de los carriles
export const READ_DIST = 120;    // distancia a la que se lanza la lectura de la pregunta

const _o = {};

function letterTexture(letter, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const x = c.getContext('2d');
  x.font = 'bold 210px "Press Start 2P", Arial Black, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineWidth = 18; x.strokeStyle = 'rgba(255,255,255,0.95)'; x.strokeText(letter, 128, 138);
  x.fillStyle = '#' + new THREE.Color(color).getHexString(); x.fillText(letter, 128, 138);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export class Gates {
  constructor(G, def, models, answered) {
    this.G = G; this.T = G.T; this.models = models;
    this.group = new THREE.Group(); G.scene.add(this.group);
    this.disposables = [];
    this.list = (def.questionGates || []).map((q, slot) => ({ slot, lap: q.lap, t: q.t, d: this.T.dAtT(q.t), state: answered.has(slot) ? 'open' : 'hidden', lane: -1, rise: answered.has(slot) ? 1 : 0 }));
    for (const g of this.list) this._build(g);
    for (const g of this.list) this._applyState(g, true);
  }

  _build(g) {
    const T = this.T;
    T.pointAt(g.d, 0, _o);
    const hw = T.hw[_o.i], W = hw * 2, laneW = W / 4;
    g.hw = hw; g.laneW = laneW;
    const yaw = Math.atan2(_o.tx, _o.tz);
    const root = new THREE.Group();
    root.position.set(_o.x, _o.y, _o.z); root.rotation.y = yaw;
    g.root = root; g.yaw = yaw; g.baseY = _o.y;
    // local: +z = sentido de carrera, +x = IZQUIERDA (porque derecha = -x)
    const latToX = (lat) => -lat;
    // ---------- arcos
    g.arches = [];
    for (let i = 0; i < 4; i++) {
      const arch = this.models.buildGateArch(LETTERS[i], LANE_COLORS[i]);
      let span = arch.userData && arch.userData.width;
      if (!span) { const box = new THREE.Box3().setFromObject(arch); span = Math.max(0.5, box.max.x - box.min.x); }
      const s = (laneW * 1.0) / span;
      arch.scale.setScalar(s);
      const lat = -hw + laneW * (i + 0.5);
      arch.position.set(latToX(lat), 0, 0); arch.rotation.y = Math.PI; // el frente del arco mira al piloto que llega
      arch.traverse((o) => { if (o.isMesh) o.castShadow = o.name !== 'bulbs' && o.name !== 'letterOutline'; });   // esas dos no aportan sombra visible
      root.add(arch); g.arches.push(arch);
    }
    // ---------- elementos que se levantan (muros, pintura)
    const walls = new THREE.Group(); root.add(walls); g.walls = walls;
    const len = LANE_LEN;
    const bodyM = new THREE.MeshStandardMaterial({ color: 0xd6dae2, roughness: 0.5, metalness: 0.05 });
    const capM = new THREE.MeshStandardMaterial({ color: 0xffc21a, emissive: 0xff9000, emissiveIntensity: 0.22, roughness: 0.4 });
    this.disposables.push(bodyM, capM);
    for (let k = 1; k < 4; k++) {
      const lat = -hw + laneW * k;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.62, len), bodyM);
      wall.position.set(latToX(lat), 0.31, -len / 2 + 0.6); wall.castShadow = true; wall.receiveShadow = true; walls.add(wall);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, len), capM);
      cap.position.set(latToX(lat), 0.66, -len / 2 + 0.6); walls.add(cap);
      const nose = new THREE.Mesh(new THREE.SphereGeometry(0.42, 18, 12), capM);
      nose.scale.set(0.75, 1, 1.3); nose.position.set(latToX(lat), 0.4, -len + 0.6); walls.add(nose);
      this.disposables.push(wall.geometry, cap.geometry, nose.geometry);
    }
    // muros exteriores del embudo (cubren el arcén: imposible no elegir)
    const flen = FUNNEL_LEN + LANE_LEN;
    for (const sgn of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.9, flen), bodyM);
      wall.position.set(latToX(sgn * (hw + 0.5)), 0.45, -flen / 2 + 0.6); wall.castShadow = true; wall.receiveShadow = true; walls.add(wall);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.12, flen), capM);
      cap.position.set(latToX(sgn * (hw + 0.5)), 0.95, -flen / 2 + 0.6); walls.add(cap);
      this.disposables.push(wall.geometry, cap.geometry);
    }
    // pintura de carril + letra en el asfalto
    g.paint = [];
    for (let i = 0; i < 4; i++) {
      const lat = -hw + laneW * (i + 0.5);
      const pm = new THREE.MeshBasicMaterial({ color: LANE_COLORS[i], transparent: true, opacity: 0.32, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
      const pg = new THREE.PlaneGeometry(laneW - 0.7, len).rotateX(-Math.PI / 2);
      const p = new THREE.Mesh(pg, pm); p.position.set(latToX(lat), 0.03, -len / 2 + 0.6); walls.add(p);
      const lt = letterTexture(LETTERS[i], LANE_COLORS[i]);
      const lm = new THREE.MeshBasicMaterial({ map: lt, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -7 });
      const lg = new THREE.PlaneGeometry(laneW * 0.75, laneW * 0.75).rotateX(-Math.PI / 2).rotateY(Math.PI);
      const l = new THREE.Mesh(lg, lm); l.position.set(latToX(lat), 0.04, -len * 0.55); walls.add(l);
      g.paint.push(pm);
      this.disposables.push(pm, pg, lt, lm, lg);
    }
    // haz de luz del arco (columna suave)
    this.group.add(root);
  }

  _applyState(g, instant) {
    const vis = g.state !== 'hidden';
    const open = g.state === 'open';
    g.walls.visible = !open && vis;
    for (const a of g.arches) {
      if (a.userData && typeof a.userData.setAnswered === 'function') { if (a.userData.answered !== open) a.userData.setAnswered(open); }
      else a.traverse((o) => { if (o.isMesh && o.material && o.material.color && open) o.material.color.setRGB(0.55, 0.56, 0.6); });
    }
    if (instant) g.rise = vis ? 1 : 0;
    g.root.visible = g.rise > 0.01 || vis;
  }
  setState(g, s) { if (g.state === s) return; g.state = s; this._applyState(g, false); }

  /** Arma los portales de la vuelta actual (o anteriores pendientes). */
  arm(lap) {
    for (const g of this.list) {
      if (g.state === 'hidden' && lap >= g.lap) { this.setState(g, 'armed'); g.rise = 0; this.G.sfx('gateOpen'); }
    }
  }

  /** delta firmado (m) del jugador al arco del portal: >0 = todavía delante. */
  delta(g, playerD) {
    const L = this.T.length;
    let d = g.d - playerD; d = ((d % L) + L * 1.5) % L - L / 2;
    return d;
  }

  laneOf(g, lat) { return Math.max(0, Math.min(3, Math.floor((lat + g.hw) / g.laneW))); }

  /** Restricción lateral para la física del jugador (o null). */
  clampFor(playerD, lat, out) {
    for (const g of this.list) {
      if (g.state === 'hidden' || g.state === 'open') continue;
      const dl = this.delta(g, playerD);
      if (dl < -1.5 || dl > FUNNEL_LEN + LANE_LEN) continue;
      if (dl <= LANE_LEN - 0.6) {
        if (g.lockLane == null) g.lockLane = this.laneOf(g, lat);
        out.min = -g.hw + g.laneW * g.lockLane + 0.3; out.max = out.min + g.laneW - 0.6;
      } else { g.lockLane = null; out.min = -g.hw - 0.2; out.max = g.hw + 0.2; }
      return out;
    }
    return null;
  }

  /** Para la IA: carril asignado cerca de un portal activo (centro lateral) o null. */
  aiLane(R, d) {
    for (const g of this.list) {
      if (g.state === 'hidden' || g.state === 'open') continue;
      const dl = this.delta(g, d);
      if (dl < -2 || dl > FUNNEL_LEN + LANE_LEN + 20) continue;
      if (R.gateLane == null || R.gateFor !== g.slot) { R.gateFor = g.slot; R.gateLane = Math.floor(Math.random() * 4); }
      return { lat: -g.hw + g.laneW * (R.gateLane + 0.5), dl };
    }
    return null;
  }

  update(dt, t) {
    for (const g of this.list) {
      const target = g.state === 'hidden' ? 0 : 1;
      g.rise += (target - g.rise) * Math.min(1, dt * 2.5);
      g.root.visible = g.rise > 0.01;
      g.root.position.y = g.baseY - (1 - g.rise) * 6;
      const live = g.state !== 'open' && g.state !== 'hidden';
      for (let i = 0; i < 4; i++) {
        const a = g.arches[i];
        const pick = g.state === 'answering' && g.lane === i;
        const sc = a.userData.baseScale || (a.userData.baseScale = a.scale.x);
        const tgt = sc * (pick ? 1.12 + 0.04 * Math.sin(t * 12) : 1);
        a.scale.setScalar(a.scale.x + (tgt - a.scale.x) * Math.min(1, dt * 8));
        void live;
      }
      for (const p of g.paint) p.opacity = 0.26 + 0.1 * Math.sin(t * 4);
    }
  }

  dispose() {
    this.G.scene.remove(this.group);
    if (this.models.forgetModel) for (const g of this.list) for (const a of g.arches) this.models.forgetModel(a);
    for (const d of this.disposables) d.dispose && d.dispose();
    this.group.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); } });
  }
}
export { CURB_W };
