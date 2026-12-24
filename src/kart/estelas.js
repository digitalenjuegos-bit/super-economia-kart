/* Ondas de choque y cintas de luz del kart: turbo, derrape, vuelo, aterrizaje y choque.
   Solo dibuja: lee a los corredores y nunca cambia su velocidad, su puesto ni las preguntas. En calidad baja no aparece. */
import * as THREE from 'three';

const MEZCLA = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
const COLOR = { 0: [1.3, 0.5, 0.08], 1: [0.12, 0.5, 1.5], 3: [0.9, 0.22, 1.4], aire: [0.6, 0.72, 0.85], blanco: [0.8, 0.78, 0.7], golpe: [1.3, 0.35, 0.16], oro: [1.1, 0.75, 0.12] };
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _s = new THREE.Vector3(), N = 26;

export class Estelas {
  constructor(scene) {
    this.scene = scene; this.calma = matchMedia('(prefers-reduced-motion: reduce)').matches; this.io = 0; this.ruedas = new Map();
    const g = this.gA = new THREE.PlaneGeometry(2, 2);
    this.ondas = Array.from({ length: 14 }, () => { const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...MEZCLA, uniforms: { c: { value: new THREE.Vector3() }, u: { value: 1 } },
      vertexShader: 'varying vec2 q;varying float l;void main(){q=uv*2.-1.;vec4 m=modelViewMatrix*vec4(position,1.);l=-m.z;gl_Position=projectionMatrix*m;}',
      fragmentShader: 'varying vec2 q;varying float l;uniform vec3 c;uniform float u;void main(){float d=length(q),w=mix(.3,.05,u),a=smoothstep(1.-w*2.,1.-w,d)*smoothstep(1.,1.-w*.6,d)*(1.-u)*(1.-u*.3)*smoothstep(2.5,5.,l)*.75;if(a<.004)discard;gl_FragColor=vec4(c*a,a*.3);}' })); m.visible = false; m.renderOrder = 6; m.userData = { t: 9, vida: 1 }; scene.add(m); return m; });
    this.cintas = [0, 1].map(() => { const geo = new THREE.BufferGeometry(), idx = []; for (let i = 0; i < N - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 6), 3)); geo.setAttribute('tinte', new THREE.BufferAttribute(new Float32Array(N * 8), 4)); geo.setAttribute('lado', new THREE.BufferAttribute(new Float32Array(N * 2).map((_, i) => i % 2 ? 1 : -1), 1)); geo.setIndex(idx);
      const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({ ...MEZCLA, vertexShader: 'attribute vec4 tinte;attribute float lado;varying vec4 k;varying float s;void main(){k=tinte;s=lado;vec4 m=modelViewMatrix*vec4(position,1.);k.a*=smoothstep(1.8,4.6,-m.z);gl_Position=projectionMatrix*m;}', fragmentShader: 'varying vec4 k;varying float s;void main(){float b=1.-s*s,a=k.a*b*b;gl_FragColor=vec4(k.rgb*a,a*.25);}' })); m.frustumCulled = false; m.renderOrder = 6; m.visible = false; scene.add(m); return { m, geo, pts: [] }; });
    this.fuerza = 0; this.color = COLOR.aire.slice(); this.activo = true;
  }
  /* yaw null: tendida en el suelo; si no, de pie y de frente al avance */
  onda(x, y, z, color, radio, vida, yaw = null, sigue = null) { if (!this.activo) return; const m = this.ondas[this.io]; this.io = (this.io + 1) % this.ondas.length; m.position.set(x, y, z); m.rotation.set(yaw === null ? -Math.PI / 2 : 0, yaw === null ? 0 : yaw, 0); m.material.uniforms.c.value.set(...COLOR[color]); m.userData = { t: 0, vida, radio, sigue, dx: sigue ? x - sigue.x : 0, dy: sigue ? y - sigue.y : 0, dz: sigue ? z - sigue.z : 0 }; m.visible = true; }
  turbo(R, lv, fuerte) { const k = R.k, c = lv === 1 ? 1 : lv === 3 ? 3 : 0, fx = Math.sin(k.yaw), fz = Math.cos(k.yaw); this.onda(k.x + fx * 0.6, k.y + 0.75, k.z + fz * 0.6, c, 2.3, 0.45, k.yaw, k); if (fuerte && !this.calma) this.onda(k.x, k.y + 0.12, k.z, c, 3.4, 0.5, null, k); }
  aterriza(k, fuerza) { const f = Math.min(1, fuerza / 14); this.onda(k.x, k.y + 0.12, k.z, 'blanco', 2 + 2.4 * f, 0.5, null, k); }
  choque(k, fuerza) { const f = Math.min(1, fuerza / 14); this.onda(k.x, k.y + 0.7, k.z, 'golpe', 1.4 + 1.6 * f, 0.35, k.yaw, k); }
  golpe(k) { this.onda(k.x, k.y + 0.8, k.z, 'golpe', 2.6, 0.5, k.yaw, k); this.onda(k.x, k.y + 0.12, k.z, 'golpe', 3.4, 0.55, null, k); }
  acierto(k) { for (let i = 0; i < 2; i++) this.onda(k.x, k.y + 0.12 + i * 0.7, k.z, 'oro', 4 - i * 1.2, 0.6 + i * 0.15, null, k); }
  /* k: el corredor del estudiante; nivel: calidad automática (0 a 3) */
  cuadro(dt, camara, k, nivel) {
    this.activo = nivel < 2;
    for (const m of this.ondas) { if (!m.visible) continue; const d = m.userData; d.t += dt; const u = d.t / d.vida; if (u >= 1 || !this.activo) { m.visible = false; continue; } if (d.sigue) m.position.set(d.sigue.x + d.dx, d.sigue.y + d.dy, d.sigue.z + d.dz);   /* va con el kart: la cámara nunca la atraviesa */ m.scale.setScalar(d.radio * (0.15 + 0.85 * (1 - Math.pow(1 - u, 2.4)))); m.material.uniforms.u.value = u; }
    const turbo = k.boostT > 0 || k.starT > 0, derrapa = k.drift !== 0 && k.driftLv > 0, aire = !k.onGround && !k.falling, quiere = !this.activo || k.fwd < 6 ? 0 : turbo ? 0.95 : derrapa ? 0.8 : aire ? 0.55 : 0;
    this.fuerza += (quiere - this.fuerza) * Math.min(1, dt * 9);
    const c = turbo ? COLOR[k.driftLv === 1 ? 1 : 0] : derrapa ? COLOR[k.driftLv === 1 ? 1 : k.driftLv === 3 ? 3 : 0] : COLOR.aire; for (let i = 0; i < 3; i++) this.color[i] += (c[i] - this.color[i]) * Math.min(1, dt * 10);
    const fx = Math.sin(k.yaw), fz = Math.cos(k.yaw), cam = camara.position;
    this.cintas.forEach((o, j) => { const p = o.pts, s = j ? 1 : -1, x = k.x - fx * 0.85 - fz * s * 0.62, z = k.z - fz * 0.85 + fx * s * 0.62, y = k.y + 0.22;
      if (p.length && Math.hypot(p[0].x - x, p[0].z - z) > 8) p.length = 0;   /* rescate o cambio de pista */
      if (dt > 0) { p.unshift({ x, y, z, t: 0, f: this.fuerza }); if (p.length > N) p.pop(); for (const q of p) q.t += dt; while (p.length && p[p.length - 1].t > 0.42) p.pop(); }
      o.m.visible = p.length > 2 && p.some(q => q.f > 0.03); if (!o.m.visible) return; const P = o.geo.attributes.position.array, T = o.geo.attributes.tinte.array;
      for (let i = 0; i < N; i++) { const n = Math.min(i, p.length - 1), q = p[n], a = p[Math.max(0, n - 1)], b = p[Math.min(p.length - 1, n + 1)]; _a.set(a.x - b.x, a.y - b.y, a.z - b.z); _b.set(cam.x - q.x, cam.y - q.y, cam.z - q.z); _s.crossVectors(_a, _b); const v = Math.max(0, 1 - q.t / 0.42), w = 0.17 * (0.35 + 0.65 * v) / (_s.length() || 1); _s.multiplyScalar(w);
        P.set([q.x + _s.x, q.y + _s.y, q.z + _s.z, q.x - _s.x, q.y - _s.y, q.z - _s.z], i * 6); const f = i < p.length ? v * q.f * 0.8 : 0; T.set([...this.color, f, ...this.color, f], i * 8); }
      o.geo.attributes.position.needsUpdate = o.geo.attributes.tinte.needsUpdate = true; });
  }
  clear() { for (const m of this.ondas) m.visible = false; for (const o of this.cintas) { o.pts.length = 0; o.m.visible = false; } this.fuerza = 0; }
  dispose() { this.gA.dispose(); for (const m of this.ondas) { this.scene.remove(m); m.material.dispose(); } for (const o of this.cintas) { this.scene.remove(o.m); o.geo.dispose(); o.m.material.dispose(); } }
}
