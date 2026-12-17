/* Física arcade de kart (pura, sin three.js).
 * Kart en el plano XZ con altura de la superficie de la pista; rumbo yaw: dirección = (sin yaw, cos yaw).
 * Derecha = (-cos yaw, sin yaw). Velocidades en m/s. */
import { CURB_W } from './trackdata.js';

export const KMH = 3.6;
export const KP = {
  vmax: 25.0,          // 90 km/h
  vboost: 33.4,        // 120 km/h
  vstar: 30.5,
  vreverse: 7,
  accel: 16,
  brake: 30,
  coast: 5,
  overDecay: 9,        // decaimiento por encima de la máxima
  offroadMul: 0.52,
  turn: 1.6,           // rad/s máx a baja-media velocidad
  driftTurnMin: 0.7, driftTurnMax: 1.8,
  gripRoad: 9.5, gripDrift: 2.6, gripOff: 6,
  gravity: 26,
  hopV: 4.2,
  driftLv: [0.75, 1.65, 2.6],         // segundos de derrape para azul / naranja / morado
  miniBoost: [0.45, 0.95, 1.45],     // turbo al soltar
  coinBonus: 0.0075,                  // +0.75 % de velocidad máx por moneda (máx 10)
  radius: 0.85,
  wallBounce: 0.35,
};

export function makeKart(stats = {}) {
  return {
    x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, vy: 0, fwd: 0, side: 0,
    onGround: true, air: 0, steerS: 0,
    drift: 0, driftT: 0, driftLv: 0, hop: 0, hopping: false, hopSteer: 0,
    boostT: 0, boostKind: 0, starT: 0, spinT: 0, spinYaw: 0, coins: 0,
    slowT: 0, frozenT: 0,   // superpoderes recibidos: Arancel (lento) y Congelar precios (detenido)
    offroad: false, falling: 0, wallT: 0,
    i: -1, lat: 0, along: 0, prevAlong: -1, lap: 0, progress: 0,
    slow: 1,            // multiplicador externo (p. ej. gates)
    statSpeed: stats.speed || 1, statAccel: stats.accel || 1, statHandling: stats.handling || 1, weight: stats.weight || 1,
    ev: { hop: false, driftStart: false, miniTurbo: 0, wall: 0, land: 0, lap: 0, fell: false, offroadEnter: false },
  };
}

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

/**
 * Un paso de simulación.
 * inp: { throttle 0..1, brake 0..1, steer -1..1 (positivo = derecha), drift bool, driftPressed bool }
 * track: TrackData. gateClamp opcional: { min, max } lateral permitido (carril de un portal).
 */
export function stepKart(k, inp, dt, track, gateClamp = null) {
  const ev = k.ev;
  ev.hop = ev.driftStart = false; ev.miniTurbo = 0; ev.wall = 0; ev.land = 0; ev.lap = 0; ev.fell = false; ev.offroadEnter = false;

  if (k.falling > 0) {
    k.falling += dt; k.vy -= KP.gravity * dt; k.y += k.vy * dt;
    k.x += k.vx * dt * 0.5; k.z += k.vz * dt * 0.5;
    return k;
  }

  const sy = Math.sin(k.yaw), cy = Math.cos(k.yaw);
  // descomposición de la velocidad en el marco del kart
  k.fwd = k.vx * sy + k.vz * cy;
  k.side = k.vx * -cy + k.vz * sy;   // positivo = hacia la derecha

  if (k.wallT > 0) k.wallT = Math.max(0, k.wallT - dt);
  if (k.slowT > 0) k.slowT = Math.max(0, k.slowT - dt);
  if (k.frozenT > 0) k.frozenT = Math.max(0, k.frozenT - dt);
  const frozen = k.frozenT > 0;
  const spinning = k.spinT > 0 || frozen;
  const steerIn = spinning ? 0 : clamp(inp.steer || 0, -1, 1);
  // Teclado (giro todo o nada): a alta velocidad el volante entra más gradual y vuelve rápido al centro,
  // así un toque corto corrige sin zigzag; manteniendo la tecla se llega al mismo giro máximo.
  let steerRate = 9;
  if (inp.digital && k.drift === 0) {
    const hi = clamp((Math.abs(k.fwd) - 10) / (KP.vmax - 10), 0, 1);
    steerRate = steerIn !== 0 && steerIn * k.steerS >= 0 && Math.abs(steerIn) > Math.abs(k.steerS) ? 9 - 5 * hi : 12;
  }
  k.steerS += (steerIn - k.steerS) * Math.min(1, dt * steerRate);
  const throttle = spinning ? 0 : (inp.throttle || 0), brake = spinning ? 0 : (inp.brake || 0);

  // ---- velocidad máxima
  let vmax = KP.vmax * k.statSpeed * (1 + KP.coinBonus * Math.min(10, k.coins));
  const boosting = k.boostT > 0, star = k.starT > 0;
  if (k.offroad && !boosting && !star) vmax *= KP.offroadMul;
  if (star) vmax = Math.max(vmax, KP.vstar);
  if (boosting) vmax = Math.max(vmax, k.boostKind === 2 ? KP.vboost * 1.06 : KP.vboost);
  if (k.slowT > 0 && !star) vmax *= 0.5;
  if (frozen) vmax = 0;

  // ---- longitudinal
  let f = k.fwd;
  if (spinning) {
    f -= Math.sign(f) * Math.min(Math.abs(f), (frozen ? 70 : 22) * dt);
  } else if (boosting) {
    f += 40 * dt; if (f > vmax) f = vmax;
  } else if (throttle > 0 && f >= -0.5) {
    if (f < vmax) { const r = clamp(f / vmax, 0, 1); f += KP.accel * k.statAccel * throttle * (1.15 - r * r * 0.95) * dt; if (f > vmax) f = vmax; }
    else f -= Math.min(f - vmax, (k.offroad ? 30 : KP.overDecay) * dt);
  } else if (brake > 0) {
    if (f > 0.2) f -= KP.brake * brake * dt;
    else { f -= 9 * brake * dt; if (f < -KP.vreverse) f = -KP.vreverse; }
  } else if (throttle > 0 && f < -0.5) {
    f += KP.brake * dt;
  } else {
    f -= Math.sign(f) * Math.min(Math.abs(f), KP.coast * dt);
    if (f > vmax) f -= Math.min(f - vmax, KP.overDecay * dt);
  }
  if (k.boostT > 0) { k.boostT -= dt; if (k.boostT <= 0) { k.boostT = 0; k.boostKind = 0; } }
  if (k.starT > 0) k.starT -= dt;

  // ---- derrape / saltito
  if (inp.driftPressed && k.onGround && !spinning && f > 5) {
    k.vy = KP.hopV; k.onGround = false; k.hopping = true; ev.hop = true;
  }
  if (k.hopping && k.onGround) {
    k.hopping = false;
    if (inp.drift && Math.abs(k.steerS) > 0.25 && f > 8 && k.drift === 0) { k.drift = Math.sign(k.steerS); k.driftT = 0; k.driftLv = 0; ev.driftStart = true; }
  }
  if (k.hopping && k.drift === 0 && inp.drift && Math.abs(steerIn) > 0.3) k.hopSteer = Math.sign(steerIn);
  if (k.drift !== 0) {
    if (!inp.drift || f < 6 || spinning) {
      if (!spinning && k.driftLv > 0) { k.boostT = Math.max(k.boostT, KP.miniBoost[k.driftLv - 1]); k.boostKind = 1; ev.miniTurbo = k.driftLv; }
      k.drift = 0; k.driftT = 0; k.driftLv = 0;
    } else {
      const tight = clamp(k.steerS * k.drift, -1, 1);
      k.driftT += dt * (0.75 + 0.45 * (tight + 1) * 0.5) * (k.onGround ? 1 : 0.5);
      const lv = k.driftT >= KP.driftLv[2] ? 3 : k.driftT >= KP.driftLv[1] ? 2 : k.driftT >= KP.driftLv[0] ? 1 : 0;
      k.driftLv = lv;
    }
  }

  // ---- giro
  const sf = clamp(Math.abs(f) / 5, 0, 1) * (1.12 - 0.32 * clamp(Math.abs(f) / KP.vboost, 0, 1));
  let yawRate;
  if (k.drift !== 0) {
    const tight = (clamp(k.steerS * k.drift, -1, 1) + 1) * 0.5;
    yawRate = k.drift * (KP.driftTurnMin + (KP.driftTurnMax - KP.driftTurnMin) * tight) * sf;
  } else {
    yawRate = k.steerS * KP.turn * k.statHandling * sf * Math.sign(f || 1);
  }
  if (!k.onGround && !k.hopping) yawRate *= 0.35;
  // signo: steer > 0 = derecha. Con dir = (sin yaw, cos yaw), girar a la derecha (hacia -x) = yaw decreciente.
  k.yaw -= yawRate * dt;
  if (k.spinT > 0) { k.spinT -= dt; k.spinYaw += dt * 14 * Math.min(1, k.spinT + 0.3); if (k.spinT <= 0) { k.spinT = 0; k.spinYaw = 0; } }

  // ---- lateral (agarre)
  let s = k.side;
  const grip = k.drift !== 0 ? KP.gripDrift : (k.offroad ? KP.gripOff : KP.gripRoad);
  s *= Math.exp(-grip * dt);
  if (k.drift !== 0) s += -k.drift * f * 0.12 * dt; // deslizamiento leve hacia fuera de la curva

  // reconstruir con el rumbo nuevo
  const ny = Math.sin(k.yaw), nc = Math.cos(k.yaw);
  k.fwd = f; k.side = s;
  k.vx = ny * f + -nc * s;
  k.vz = nc * f + ny * s;

  k.x += k.vx * dt * k.slow; k.z += k.vz * dt * k.slow;

  // ---- pista
  const p = track.project(k.x, k.z, k.i, k.y);
  k.i = p.i;
  let lat = p.lat;
  const hw = track.lerp(track.hw, p.i, p.f);
  const wasOff = k.offroad;
  k.offroad = Math.abs(lat) > hw + CURB_W * 0.6;
  if (k.offroad && !wasOff) ev.offroadEnter = true;

  // muros (de pista) y carriles de portal
  const R = KP.radius;
  let lo = -track.lerp(track.wallL, p.i, p.f) + R, hi = track.lerp(track.wallR, p.i, p.f) - R;
  if (gateClamp) { lo = Math.max(lo, gateClamp.min + R * 0.7); hi = Math.min(hi, gateClamp.max - R * 0.7); }
  if (lat < lo || lat > hi) {
    const target = lat < lo ? lo : hi, push = target - lat;
    const rx = track.rx[p.i], rz = track.rz[p.i];
    k.x += rx * push; k.z += rz * push; lat = target;
    // quitar componente de velocidad hacia el muro y rebotar
    const vr = k.vx * rx + k.vz * rz;
    if (vr * push < 0) {
      const imp = Math.abs(vr), spd = Math.hypot(k.vx, k.vz) || 1;
      const head = imp / spd;               // 0 = roce de costado … 1 = choque de frente
      if (head < 0.5) {
        // roce (menos de ~30°): el kart desliza a lo largo de la baranda, sin rebote
        k.vx -= rx * vr * 1.05; k.vz -= rz * vr * 1.05;
        if (k.wallT <= 0 && imp > 3) { k.vx *= 0.96; k.vz *= 0.96; k.wallT = 0.35; ev.wall = imp * 0.6; }
        if (k.drift === 0 && k.fwd > 2) {   // endereza el kart hacia la pista para que no siga raspando
          const vy = Math.atan2(k.vx, k.vz); let e = vy - k.yaw;
          while (e > Math.PI) e -= 2 * Math.PI; while (e < -Math.PI) e += 2 * Math.PI;
          k.yaw += e * Math.min(1, dt * 10);
        }
      } else {
        // choque de frente: rebote y pérdida de velocidad (una vez por golpe)
        k.vx -= rx * vr * (1 + KP.wallBounce); k.vz -= rz * vr * (1 + KP.wallBounce);
        ev.wall = imp;
        if (k.wallT <= 0 && imp > 3) { k.vx *= 0.85; k.vz *= 0.85; k.wallT = 0.35; }
        if (k.drift !== 0 && imp > 6) { k.drift = 0; k.driftT = 0; k.driftLv = 0; }
      }
    }
  }
  k.lat = lat;

  // caída (lava / vacío)
  const fall = track.lerp(track.fall, p.i, p.f);
  if (Math.abs(lat) > fall) { k.falling = 0.0001; k.vy = Math.min(k.vy, 1); ev.fell = true; k.drift = 0; return k; }

  // ---- vertical
  const surf = track.surfaceY(p.i, p.f, lat);
  if (k.onGround) {
    const yPred = k.y + k.vy * dt - 0.5 * KP.gravity * dt * dt;
    if (surf >= yPred - 0.004) { k.vy = clamp((surf - k.y) / dt, -30, 30); k.y = surf; }
    else { k.onGround = false; k.y = yPred; k.vy -= KP.gravity * dt; }
    k.air = 0;
  } else {
    k.vy -= KP.gravity * dt; k.y += k.vy * dt; k.air += dt;
    if (k.y <= surf) {
      ev.land = -k.vy; k.y = surf; k.vy = 0; k.onGround = true;
      if (!k.hopping && k.hopSteer && inp.drift && k.drift === 0 && f > 8) { k.drift = k.hopSteer; k.driftT = 0; ev.driftStart = true; }
      k.hopSteer = 0;
    }
  }

  // ---- progreso y vueltas
  const L = track.length;
  const al = p.along;
  if (k.prevAlong >= 0) {
    if (k.prevAlong > L * 0.75 && al < L * 0.25) { k.lap++; ev.lap = 1; }
    else if (k.prevAlong < L * 0.25 && al > L * 0.75) { k.lap--; ev.lap = -1; }
  }
  k.prevAlong = al; k.along = al;
  k.progress = k.lap * L + al;
  return k;
}

/** Coloca el kart en la pista (distancia d desde la muestra 0, lateral lat), alineado con la tangente. */
export function placeKart(k, track, d, lat, lap = 0) {
  const o = track.pointAt(d, lat, {});
  k.x = o.x; k.y = o.y; k.z = o.z; k.yaw = Math.atan2(o.tx, o.tz);
  k.vx = k.vz = k.vy = 0; k.fwd = k.side = 0; k.onGround = true; k.falling = 0;
  k.drift = 0; k.driftT = 0; k.driftLv = 0; k.hopping = false; k.spinT = 0; k.spinYaw = 0; k.slowT = 0; k.frozenT = 0;
  k.i = o.i;
  const p = track.project(k.x, k.z, k.i, k.y);
  k.along = p.along; k.prevAlong = p.along; k.lat = p.lat;
  k.lap = lap; k.progress = lap * track.length + p.along;
}

/** Choque kart-kart (círculos). Devuelve true si hubo contacto. */
export function collideKarts(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, dy = b.y - a.y;
  if (Math.abs(dy) > 1.5) return false;
  const d2 = dx * dx + dz * dz, R = KP.radius * 2;
  if (d2 >= R * R || d2 < 1e-6) return false;
  const d = Math.sqrt(d2), nx = dx / d, nz = dz / d, pen = R - d;
  const wa = b.weight / (a.weight + b.weight), wb = 1 - wa;
  a.x -= nx * pen * wa; a.z -= nz * pen * wa; b.x += nx * pen * wb; b.z += nz * pen * wb;
  const rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
  if (rv < 0) {
    const j = -rv * 1.3;
    a.vx -= nx * j * wa; a.vz -= nz * j * wa; b.vx += nx * j * wb; b.vz += nz * j * wb;
  }
  return true;
}
