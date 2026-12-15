/* Ítems: cajas con ruleta, monedas, turbo, engranaje verde/rojo, derrame de aceite, escudo dorado; peligros de pista. */
import * as THREE from 'three';
import { Instanced } from './instancer.js';
import { KP } from './physics.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler();
const _o = {};
export const ITEM_TYPES = ['mushroom', 'shellGreen', 'shellRed', 'banana', 'star', 'coin'];

/** Probabilidades por posición (1..8). */
function rollItem(pos) {
  const r = Math.random();
  if (pos <= 1) return r < 0.4 ? 'banana' : r < 0.75 ? 'shellGreen' : 'coin';
  if (pos <= 3) return r < 0.25 ? 'banana' : r < 0.5 ? 'shellGreen' : r < 0.72 ? 'shellRed' : r < 0.9 ? 'mushroom' : 'coin';
  if (pos <= 6) return r < 0.15 ? 'shellGreen' : r < 0.45 ? 'shellRed' : r < 0.85 ? 'mushroom' : 'star';
  return r < 0.35 ? 'mushroom' : r < 0.65 ? 'shellRed' : r < 0.85 ? 'star' : 'mushroom';
}

export class Items {
  constructor(G, def, models) {
    this.G = G; this.T = G.T; this.models = models;
    this.group = new THREE.Group(); G.scene.add(this.group);
    const T = this.T, W = def.width || 16;
    // ---------------- cajas
    this.boxes = [];
    for (const row of def.itemBoxes || []) {
      const d = T.dAtT(row.t), n = W >= 16 ? 5 : 4;
      for (let j = 0; j < n; j++) {
        const lat = (j / (n - 1) - 0.5) * (W - 4.5);
        this.boxes.push({ d, lat, alive: true, respawn: 0, x: 0, y: 0, z: 0, ph: Math.random() * 6 });
      }
    }
    for (const b of this.boxes) { T.pointAt(b.d, b.lat, _o); b.x = _o.x; b.y = _o.y + 1.05; b.z = _o.z; }
    this.boxInst = this.boxes.length ? new Instanced(models.buildItemBox(), this.boxes.length, this.group, { cast: true }) : null;
    // ---------------- monedas
    this.coins = [];
    for (const c of def.coins || []) {
      const d0 = T.dAtT(c.t), lat = -(c.offset || 0) * (W / 2 - 1.5);
      const cnt = Math.max(1, c.count || 1);
      for (let j = 0; j < cnt; j++) { T.pointAt(d0 + j * 3, lat, _o); this.coins.push({ x: _o.x, y: _o.y + 0.75, z: _o.z, alive: true, respawn: 0 }); }
    }
    this.coinInst = this.coins.length ? new Instanced(models.buildCoin(), this.coins.length, this.group, { cast: true }) : null;
    // ---------------- proyectiles y plátanos
    this.objs = [];
    this.protos = {};
    // ---------------- peligros
    this.hazards = [];
    for (const h of def.hazards || []) this._makeHazard(h, W);
  }

  _proto(type) {
    if (!this.protos[type]) this.protos[type] = this.models.buildItem(type);
    return this.protos[type];
  }

  // ------------------------------------------------------------------ peligros
  _makeHazard(h, W) {
    const T = this.T, d = T.dAtT(h.t), lat = -(h.offset || 0) * (W / 2 - 2);
    const g = new THREE.Group();
    const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, ...o });
    const hz = { type: h.type, d, lat, obj: g, t: Math.random() * 5, active: false, x: 0, z: 0, y: 0, r: 1.1 };
    T.pointAt(d, lat, _o); hz.x = _o.x; hz.y = _o.y; hz.z = _o.z; hz.yaw = Math.atan2(_o.tx, _o.tz);
    g.position.set(hz.x, hz.y, hz.z); g.rotation.y = hz.yaw;
    if (h.type === 'goomba') {           // carrito de compras desbocado (consumismo)
      const red = std(0xe0302a, { roughness: 0.35, metalness: 0.3 }), dark = std(0x26262e, { roughness: 0.5 }), chrome = std(0xd0d6e0, { metalness: 1, roughness: 0.25 });
      const bw = 1.5, bh = 0.85, bd = 1.1, by = 1.05;
      const wall = (w, hh, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), red); m.position.set(x, y, z); g.add(m); };
      wall(bw, 0.08, bd, 0, by - bh / 2, 0);
      wall(bw, bh, 0.08, 0, by, bd / 2); wall(bw, bh, 0.08, 0, by, -bd / 2);
      wall(0.08, bh, bd, bw / 2, by, 0); wall(0.08, bh, bd, -bw / 2, by, 0);
      for (let k = -2; k <= 2; k++) { const r = new THREE.Mesh(new THREE.BoxGeometry(0.05, bh * 0.9, 0.1), chrome); r.position.set(k * 0.28, by, bd / 2 + 0.02); g.add(r); }
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, bw + 0.2, 12), std(0x2a6fe8, { roughness: 0.4 })); handle.rotation.z = Math.PI / 2; handle.position.set(0, by + 0.6, -bd / 2 - 0.35); g.add(handle);
      for (const s of [-1, 1]) {
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.75, 8), chrome); arm.position.set(s * bw / 2, by + 0.35, -bd / 2 - 0.18); arm.rotation.x = 0.55; g.add(arm);
        for (const zz of [-1, 1]) {
          const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.12, 14), dark); wh.rotation.z = Math.PI / 2; wh.position.set(s * (bw / 2 - 0.15), 0.17, zz * (bd / 2 - 0.12)); g.add(wh);
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, by - bh / 2 - 0.17, 8), chrome); leg.position.set(s * (bw / 2 - 0.15), (by - bh / 2 + 0.17) / 2, zz * (bd / 2 - 0.12)); g.add(leg);
          if (zz === 1) hz['foot' + s] = wh;
        }
      }
      // bolsas de compras asomando
      const bag = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.4), std(0xf2d29a)); bag.position.set(-0.3, by + 0.25, 0); bag.rotation.y = 0.3; g.add(bag);
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.45, 0.45), std(0x22c8a0)); box.position.set(0.35, by + 0.2, 0.1); box.rotation.y = -0.4; g.add(box);
      hz.r = 1.1;
    } else if (h.type === 'thwomp') {     // prensa de 10 toneladas
      const steel = std(0x7a8090, { roughness: 0.55, metalness: 0.6 });
      const b = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.2, 2.2), steel); g.add(b);
      const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64; const x = cv.getContext('2d');
      for (let i = -2; i < 12; i++) { x.fillStyle = i % 2 ? '#14141a' : '#ffc61a'; x.beginPath(); x.moveTo(i * 32, 64); x.lineTo(i * 32 + 32, 64); x.lineTo(i * 32 + 64, 0); x.lineTo(i * 32 + 32, 0); x.fill(); }
      const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace;
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(3.24, 0.5, 2.24), new THREE.MeshStandardMaterial({ map: tx, roughness: 0.5 })); stripe.position.y = -1.33; g.add(stripe);
      const cv2 = document.createElement('canvas'); cv2.width = 256; cv2.height = 128; const y = cv2.getContext('2d');
      y.fillStyle = '#5a606e'; y.fillRect(0, 0, 256, 128); y.fillStyle = '#ffffff'; y.font = '900 92px Arial Black, Arial, sans-serif'; y.textAlign = 'center'; y.textBaseline = 'middle'; y.fillText('10 t', 128, 68);
      const t2 = new THREE.CanvasTexture(cv2); t2.colorSpace = THREE.SRGBColorSpace;
      for (const z of [1.111, -1.111]) { const pl = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.1), new THREE.MeshStandardMaterial({ map: t2, roughness: 0.6 })); pl.position.set(0, 0.25, z); if (z < 0) pl.rotation.y = Math.PI; g.add(pl); }
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 8, 16), std(0xd0d6e0, { metalness: 1, roughness: 0.2 })); rod.position.y = 5.6; g.add(rod);
      hz.body = g; hz.r = 2.0; hz.h0 = 6.5;
      const sh = new THREE.Mesh(new THREE.CircleGeometry(1.8, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false }));
      sh.position.set(hz.x, hz.y + 0.05, hz.z); this.group.add(sh); hz.shadow = sh;
    } else if (h.type === 'fireBar') {
      const pivot = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 1.2), std(0x6a6070));
      pivot.position.y = 0.6; g.add(pivot);
      const arm = new THREE.Group(); arm.position.y = 0.9; g.add(arm);
      const fm = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 0.75, 0.15) });
      for (let k = 1; k <= 6; k++) { const f = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), fm); f.position.x = k * 1.05; arm.add(f); }
      hz.arm = arm; hz.r = 0.6;
    } else if (h.type === 'lavaGeyser') {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.6, 0.25, 20), std(0x3a1a10, { emissive: 0x501000 })); base.position.y = 0.12; g.add(base);
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.25, 1, 18, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.1, 0.2), transparent: true, opacity: 0.9 }));
      col.position.y = 0.5; col.scale.y = 0.01; g.add(col); hz.col = col; hz.r = 1.4;
    } else if (h.type === 'crystalFall') {
      const c = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), std(0x9a7aff, { emissive: 0x5a2acc, emissiveIntensity: 1.2, roughness: 0.2, metalness: 0.2, flatShading: true }));
      c.scale.set(0.8, 1.8, 0.8); g.add(c); hz.crys = c; hz.r = 1.3;
      const sh = new THREE.Mesh(new THREE.CircleGeometry(1.3, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.0, depthWrite: false }));
      sh.position.set(hz.x, hz.y + 0.05, hz.z); this.group.add(sh); hz.shadow = sh;
    }
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
    this.group.add(g);
    this.hazards.push(hz);
  }

  _hazardStep(hz, dt) {
    hz.t += dt;
    const T = this.T;
    let hot = false, hx = hz.x, hz2 = hz.z, hy = hz.y;
    if (hz.type === 'goomba') {
      const lat = hz.lat + Math.sin(hz.t * 0.8) * 4.5;
      T.pointAt(hz.d, lat, _o); hx = _o.x; hz2 = _o.z; hy = _o.y;
      hz.obj.position.set(hx, hy + Math.abs(Math.sin(hz.t * 7)) * 0.15, hz2);
      hz.obj.rotation.y = hz.yaw + (Math.cos(hz.t * 0.8) > 0 ? -Math.PI / 2 : Math.PI / 2) * 0.6;
      hz.obj.rotation.z = Math.sin(hz.t * 7) * 0.08;
      hot = !hz.squash;
      if (hz.squash > 0) { hz.squash -= dt; hz.obj.scale.set(1.2, 0.3, 1.2); if (hz.squash <= 0) { hz.squash = 0; hz.obj.scale.set(1, 1, 1); } }
    } else if (hz.type === 'thwomp') {
      const cyc = hz.t % 4.2;
      let h;
      if (cyc < 2.4) h = hz.h0;                          // arriba esperando
      else if (cyc < 2.7) h = hz.h0 * (1 - (cyc - 2.4) / 0.3) ** 0.5; // cae
      else if (cyc < 3.4) h = 0;                          // en el suelo
      else h = hz.h0 * (cyc - 3.4) / 0.8;                 // sube
      h = Math.max(0, Math.min(hz.h0, h));
      if (cyc >= 2.7 && cyc < 2.75 && !hz.slam) { hz.slam = true; this.G.thwompSlam(hz); } else if (cyc < 2.7) hz.slam = false;
      hz.obj.position.set(hz.x, hz.y + 1.6 + h, hz.z);
      hz.shadow.material.opacity = 0.15 + 0.35 * (1 - h / hz.h0);
      hot = h < 1.6;
    } else if (hz.type === 'fireBar') {
      hz.arm.rotation.y = hz.t * 1.6;
      hot = true;
    } else if (hz.type === 'lavaGeyser') {
      const cyc = hz.t % 5;
      const s = cyc < 3.2 ? 0.05 : cyc < 3.5 ? (cyc - 3.2) / 0.3 * 7 : cyc < 4.5 ? 7 + Math.sin(hz.t * 30) * 0.3 : (5 - cyc) / 0.5 * 7;
      hz.col.scale.y = Math.max(0.01, s); hz.col.position.y = s / 2;
      hot = s > 1.5;
      if (s > 1 && Math.random() < dt * 30) this.G.effects.lavaBubble(hz.x, hz.y + s, hz.z);
    } else if (hz.type === 'crystalFall') {
      const cyc = hz.t % 6;
      const y = cyc < 4 ? 14 : cyc < 4.5 ? 14 * (1 - ((cyc - 4) / 0.5) ** 2) : 0.9;
      hz.crys.position.y = Math.max(0.9, y); hz.crys.rotation.y = hz.t;
      hz.shadow.material.opacity = cyc > 3 && cyc < 4.6 ? 0.45 : cyc >= 4.6 ? 0.2 : 0.0;
      if (cyc > 4.45 && cyc < 4.5 && !hz.slam) { hz.slam = true; this.G.effects.spark(hz.x, hz.y + 0.5, hz.z, 0xb090ff, 26, 8); this.G.cam.shake(0.08); } else if (cyc < 4) hz.slam = false;
      hz.obj.scale.setScalar(cyc > 5.6 ? Math.max(0.01, (6 - cyc) / 0.4) : 1);
      hot = cyc > 4.3 && cyc < 5.6;
    }
    hz.hot = hot; hz.hx = hx; hz.hz = hz2;
  }

  _hazardHits(hz, R) {
    const k = R.k;
    if (!hz.hot || k.starT > 0 || k.spinT > 0) return false;
    if (hz.type === 'fireBar') {
      for (let j = 1; j <= 6; j++) {
        const a = hz.arm.rotation.y, px = hz.x + Math.cos(-a + hz.yaw) * 0, pz = 0; void px; void pz;
        const lx = j * 1.05;
        // posición mundial de la bola j (rotación del grupo yaw + brazo)
        const ang = hz.yaw + a;
        const wx = hz.x + Math.cos(ang) * lx, wz = hz.z - Math.sin(ang) * lx;
        if ((k.x - wx) ** 2 + (k.z - wz) ** 2 < (0.42 + KP.radius) ** 2 && Math.abs(k.y + 0.6 - (hz.y + 0.9)) < 1.2) return true;
      }
      return false;
    }
    const dx = k.x - hz.hx, dz = k.z - hz.hz;
    return dx * dx + dz * dz < (hz.r + KP.radius) ** 2;
  }

  // ------------------------------------------------------------------ uso de ítems
  roll(R) {
    if (R.item || R.rollT > 0) return;
    R.rollT = 1.15;
    if (R.isPlayer) this.G.sfx('itemRoulette');
  }
  use(R) {
    const it = R.item; if (!it || R.rollT > 0) return;
    R.item = null;
    const k = R.k, G = this.G;
    switch (it) {
      case 'mushroom': k.boostT = Math.max(k.boostT, 1.35); k.boostKind = 2; G.sfx('boost', R); G.onBoost(R); break;
      case 'star': k.starT = 7.5; G.sfx('starPower', R); break;
      case 'coin': k.coins = Math.min(10, k.coins + 2); G.sfx('itemGet', R); break;
      case 'banana': this._spawnObj('banana', R, -1); G.sfx('throw', R); break;
      case 'shellGreen': this._spawnObj('shellGreen', R, R.throwBack ? -1 : 1); G.sfx('throw', R); break;
      case 'shellRed': this._spawnObj('shellRed', R, 1); G.sfx('throw', R); break;
    }
  }
  _spawnObj(type, R, dir) {
    const k = R.k, fx = Math.sin(k.yaw), fz = Math.cos(k.yaw);
    const proto = this._proto(type);
    const obj = proto.clone();
    const o = { type, obj, x: k.x + fx * 2.2 * dir, y: k.y, z: k.z + fz * 2.2 * dir, vx: 0, vz: 0, owner: R, t: 0, life: type === 'banana' ? 60 : 9, i: k.i, target: null, d: 0, lat: k.lat, bounces: 0 };
    if (type === 'banana') { o.x = k.x - fx * 2.0; o.z = k.z - fz * 2.0; }
    else {
      const sp = type === 'shellRed' ? 38 : 44;
      o.vx = fx * sp * dir; o.vz = fz * sp * dir;
      if (type === 'shellRed') { o.target = this.G.racerAhead(R); o.d = this.T.project(o.x, o.z, k.i).d; }
    }
    obj.position.set(o.x, o.y, o.z);
    this.group.add(obj);
    this.objs.push(o);
  }

  // ------------------------------------------------------------------ actualización
  update(dt, t, racers, simDt) {
    const T = this.T, G = this.G;
    // cajas
    if (this.boxInst) {
      for (let j = 0; j < this.boxes.length; j++) {
        const b = this.boxes[j];
        if (!b.alive) { b.respawn -= simDt; if (b.respawn <= 0) { b.alive = true; b.grow = 0; } }
        if (b.alive) {
          b.grow = Math.min(1, (b.grow == null ? 1 : b.grow) + dt * 2.5);
          const s = b.grow * (1 + Math.sin(t * 3 + b.ph) * 0.04);
          _p.set(b.x, b.y + Math.sin(t * 2 + b.ph) * 0.12, b.z); _q.setFromEuler(_e.set(t * 0.7 + b.ph, t * 1.1 + b.ph, 0)); _s.set(s, s, s);
          _m.compose(_p, _q, _s); this.boxInst.set(j, _m);
          for (const R of racers) {
            const k = R.k;
            if ((k.x - b.x) ** 2 + (k.z - b.z) ** 2 < 2.4 && Math.abs(k.y + 0.6 - b.y) < 2) {
              b.alive = false; b.respawn = 2.2; this.boxInst.hide(j);
              G.effects.spark(b.x, b.y, b.z, 0xbfe8ff, 16, 5);
              if (R.isPlayer) G.sfx('itemBox');
              this.roll(R);
              break;
            }
          }
        }
      }
      this.boxInst.commit();
    }
    // monedas
    if (this.coinInst) {
      _q.setFromEuler(_e.set(0, t * 3, 0)); _s.set(1, 1, 1);
      for (let j = 0; j < this.coins.length; j++) {
        const c = this.coins[j];
        if (!c.alive) { c.respawn -= simDt; if (c.respawn <= 0) c.alive = true; else continue; }
        _p.set(c.x, c.y + Math.sin(t * 3 + j) * 0.1, c.z); _m.compose(_p, _q, _s); this.coinInst.set(j, _m);
        for (const R of racers) {
          const k = R.k;
          if ((k.x - c.x) ** 2 + (k.z - c.z) ** 2 < 1.9 && Math.abs(k.y + 0.5 - c.y) < 1.6) {
            c.alive = false; c.respawn = 12; this.coinInst.hide(j);
            k.coins = Math.min(10, k.coins + 1);
            if (R.isPlayer) { G.sfx('coin'); G.effects.spark(c.x, c.y, c.z, 0xffd040, 10, 4); }
            break;
          }
        }
      }
      this.coinInst.commit();
    }
    // ruleta
    for (const R of racers) {
      if (R.rollT > 0) {
        R.rollT -= simDt;
        if (R.rollT <= 0) { R.rollT = 0; R.item = rollItem(R.position || 4); if (R.isPlayer) G.sfx('itemGet'); }
      }
    }
    // proyectiles / plátanos
    for (let j = this.objs.length - 1; j >= 0; j--) {
      const o = this.objs[j];
      o.t += simDt; o.life -= simDt;
      if (o.type !== 'banana') {
        if (o.type === 'shellRed' && o.target && !o.target.finished) {
          const tk = o.target.k;
          const dd = Math.hypot(tk.x - o.x, tk.z - o.z);
          if (dd < 14) { const sp = 40; o.vx += ((tk.x - o.x) / dd * sp - o.vx) * Math.min(1, simDt * 6); o.vz += ((tk.z - o.z) / dd * sp - o.vz) * Math.min(1, simDt * 6); }
          else {
            // seguir la pista hacia delante
            o.d += 40 * simDt; o.lat += (tk.lat - o.lat) * Math.min(1, simDt * 0.8);
            T.pointAt(o.d, o.lat, _o);
            o.vx = (_o.x - o.x) / Math.max(simDt, 1e-4); o.vz = (_o.z - o.z) / Math.max(simDt, 1e-4);
          }
        }
        o.x += o.vx * simDt; o.z += o.vz * simDt;
        const p = T.project(o.x, o.z, o.i, o.y);
        o.i = p.i; o.y = p.y;
        const wl = T.wallL[p.i] - 0.5, wr = T.wallR[p.i] - 0.5;
        if (p.lat < -wl || p.lat > wr) {
          const rx = T.rx[p.i], rz = T.rz[p.i], vr = o.vx * rx + o.vz * rz;
          o.vx -= 2 * vr * rx; o.vz -= 2 * vr * rz; o.bounces++;
          const push = (p.lat < -wl ? -wl : wr) - p.lat; o.x += rx * push; o.z += rz * push;
          if (o.bounces > 6 || o.type === 'shellRed') o.life = 0;
        }
        if (isFinite(T.fall[p.i]) && Math.abs(p.lat) > T.fall[p.i]) o.life = 0;
        if (Math.random() < simDt * 25 && simDt > 0) G.effects.spark(o.x, o.y + 0.3, o.z, o.type === 'shellRed' ? 0xff6040 : 0x60ff80, 1, 1.5);
      }
      // impactos
      for (const R of racers) {
        if (o.life <= 0) break;
        if (R === o.owner && o.t < 0.5) continue;
        const k = R.k;
        if ((k.x - o.x) ** 2 + (k.z - o.z) ** 2 < 2.0 && Math.abs(k.y - o.y) < 1.6) {
          o.life = 0;
          G.hitRacer(R, o.type === 'banana' ? 'banana' : 'shell');
        }
      }
      // choque proyectil-plátano
      if (o.life > 0 && o.type !== 'banana') {
        for (const q of this.objs) if (q !== o && q.life > 0 && (q.x - o.x) ** 2 + (q.z - o.z) ** 2 < 1.6) { q.life = 0; o.life = 0; G.effects.spark(o.x, o.y + 0.5, o.z, 0xffffff, 14, 5); }
      }
      if (o.life <= 0) { this.group.remove(o.obj); this.objs.splice(j, 1); if (o.type !== 'banana') G.effects.spark(o.x, o.y + 0.4, o.z, 0xffffff, 10, 4); continue; }
      o.obj.position.set(o.x, o.y + (o.type === 'banana' ? 0.05 : 0.35), o.z);
      o.obj.rotation.y += simDt * (o.type === 'banana' ? 0 : 14);
    }
    // peligros
    for (const hz of this.hazards) {
      this._hazardStep(hz, simDt);
      for (const R of racers) {
        if (this._hazardHits(hz, R)) {
          if (hz.type === 'goomba' && R.k.starT > 0) { hz.squash = 3; continue; }
          G.hitRacer(R, hz.type === 'thwomp' ? 'crush' : hz.type === 'fireBar' || hz.type === 'lavaGeyser' ? 'burn' : 'bump');
        }
      }
    }
  }

  dispose() {
    this.G.scene.remove(this.group);
    if (this.boxInst) this.boxInst.dispose();
    if (this.coinInst) this.coinInst.dispose();
    this.group.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); const m = o.material; (Array.isArray(m) ? m : [m]).forEach((x) => x.dispose()); } });
  }
}
