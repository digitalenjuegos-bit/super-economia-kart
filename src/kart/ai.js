/* IA de rivales: línea de carrera (interior de las curvas próximas), derrapes en curvas cerradas,
 * rubber-banding suave respecto al jugador, uso de ítems y elección de carril en portales. */

const _o = {};
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

export class AIDriver {
  constructor(R, T, skill = 1, opts = {}) {
    this.R = R; this.T = T; this.skill = skill;
    this.offset = opts.offset != null ? opts.offset : (Math.random() - 0.5) * 0.7;
    this.itemT = 1 + Math.random() * 3;
    this.wob = Math.random() * 100;
    this.rubber = opts.rubber !== false;
    this.inp = { throttle: 1, brake: 0, steer: 0, drift: false, driftPressed: false };
    this.driftHold = 0; this.prevDrift = false;
  }

  /** Curvatura media (rad/m) entre d+a y d+b */
  curvAhead(d, a, b) {
    const T = this.T; let s = 0, n = 0;
    for (let x = a; x <= b; x += 3) { const i = Math.floor(T.wrapDist(d + x) / T.step) % T.N; s += T.curv[i]; n++; }
    return s / Math.max(1, n);
  }

  update(dt, G) {
    const R = this.R, k = R.k, T = this.T, inp = this.inp;
    const d = (k.i + 0.5) * T.step;
    const sp = Math.max(0, k.fwd);
    const hw = T.hw[k.i];
    // línea de carrera: interior de la curva que viene
    const cA = this.curvAhead(d, 8 + sp * 0.4, 30 + sp * 1.0);
    let target = clamp(cA * 55, -1, 1) * hw * 0.62 + this.offset * hw * 0.45;
    target += Math.sin(G.time * 0.37 + this.wob) * 0.8;
    const gl = G.gates ? G.gates.aiLane(R, (k.i + 0.5) * T.step) : null;
    if (gl) target = gl.lat;
    target = clamp(target, -hw + 1.2, hw - 1.2);
    const look = 7 + sp * 0.5;
    T.pointAt(d + look, target, _o);
    const vx = _o.x - k.x, vz = _o.z - k.z;
    const fx = Math.sin(k.yaw), fz = Math.cos(k.yaw);
    const lx = vx * -fz + vz * fx, lz = vx * fx + vz * fz;  // lx > 0 → objetivo a la derecha
    const ang = Math.atan2(lx, lz);
    let steer = clamp(ang * 2.8, -1, 1);
    // derrape en curvas cerradas
    const cNow = this.curvAhead(d, 0, 18);
    const outside = k.lat * Math.sign(cNow || 1) < -hw * 0.45; // ya va por el exterior
    const want = Math.abs(cNow) > 0.018 && sp > 15 && !gl && !outside;
    inp.driftPressed = false;
    if (want && k.drift === 0 && !this.prevDrift && k.onGround) { inp.driftPressed = true; this.driftHold = 0; }
    inp.drift = want || (k.drift !== 0 && Math.abs(cNow) > 0.008);
    this.prevDrift = inp.drift;
    if (k.drift !== 0) steer = clamp(steer * 1.2, -1, 1);
    inp.steer = steer;
    inp.throttle = 1; inp.brake = 0;
    if (Math.abs(ang) > 1.1 && sp > 10) { inp.throttle = 0; inp.brake = 0.6; }
    // recuperación: mirando hacia atrás o atascado → marcha atrás girando
    if (Math.abs(ang) > 1.9 && sp < 6) { inp.throttle = 0; inp.brake = 1; inp.steer = -Math.sign(ang); inp.drift = false; this.rev = 0.8; }
    else if (this.rev > 0) { this.rev -= dt; inp.throttle = 0; inp.brake = 1; inp.steer = -Math.sign(ang); }
    // rubber-banding suave (solo rivales)
    if (this.rubber && G.player) {
      const gap = G.player.k.progress - k.progress;
      const f = 1 + clamp(gap / 220, -0.075, 0.065);
      k.statSpeed = R.baseSpeed * this.skill * f;
    } else k.statSpeed = R.baseSpeed * this.skill;
    // ítems
    if (R.item && R.rollT <= 0) {
      this.itemT -= dt;
      let use = this.itemT <= 0;
      if (R.item === 'shellGreen' || R.item === 'shellRed') { const a = G.racerAhead(R); use = use && a && a.k.progress - k.progress < 45; if (this.itemT < -6) use = true; }
      if (R.item === 'banana') { const b = G.racerBehind(R); use = use && ((b && k.progress - b.k.progress < 14) || this.itemT < -5); }
      if (R.item === 'mushroom') use = use && Math.abs(cA) < 0.01;
      if (use) { G.items.use(R); this.itemT = 1.5 + Math.random() * 4; }
    }
    return inp;
  }
}
