/* Llovizna que va y viene en el Bosque de las Decisiones: gotas, ondas en la calzada mojada, rocío de las ruedas y bruma lejana.
   Solo dibuja: el agarre, la velocidad y los rivales son los mismos. En calidad automática 2 y 3 no llueve. */
import * as THREE from 'three';

const NG = 520, NO = 44, sub = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export class Clima {
  constructor(G) {
    this.G = G; this.k = 0; this.t = 0; this.fijo = null; const S = G.scene, C = this.calma = matchMedia('(prefers-reduced-motion: reduce)').matches; this.fog = { n: S.fog.near, f: S.fog.far, c: S.fog.color.clone() }; this.gris = new THREE.Color('#a99aa8'); this.hemi = G.hemi.intensity; this.exp = G.renderer.toneMappingExposure;
    this.camino = G.track.road && G.track.road.material; if (this.camino) this.r0 = this.camino.roughness;
    const p = new Float32Array(NG * 6), q = new Float32Array(NG * 2); for (let i = 0; i < NG; i++) { const a = [Math.random(), Math.random(), Math.random()]; p.set([...a, ...a], i * 6); q.set([0, 1], i * 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('punta', new THREE.BufferAttribute(q, 1));
    this.gotas = new THREE.LineSegments(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, k: { value: 0 }, c: { value: new THREE.Vector3() } },
      vertexShader: 'attribute float punta;varying float a;uniform float t,k;uniform vec3 c;void main(){vec3 B=vec3(34.,15.,34.),p=position*B;p.y-=t*(19.+position.x*7.);p.x+=t*2.2;p=mod(p-c+B*.5,B)-B*.5+c;p+=vec3(-.05,.62,0.)*punta;vec4 m=viewMatrix*vec4(p,1.);a=k*(1.-punta*.8)*smoothstep(1.5,5.,-m.z)*smoothstep(18.,10.,-m.z);gl_Position=projectionMatrix*m;}',
      fragmentShader: 'varying float a;void main(){gl_FragColor=vec4(.82,.88,1.,a*.5);}' }));
    const o = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), h = new THREE.InstancedBufferGeometry(); h.index = o.index; h.setAttribute('position', o.attributes.position); h.setAttribute('uv', o.attributes.uv); this.sitio = new THREE.InstancedBufferAttribute(new Float32Array(NO * 4).fill(-99), 4); h.setAttribute('s', this.sitio);
    this.ondas = new THREE.Mesh(h, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: this.gotas.material.uniforms.t, k: this.gotas.material.uniforms.k },
      vertexShader: 'attribute vec4 s;varying vec2 q;varying float v;uniform float t;void main(){q=uv*2.-1.;v=(t-s.w)/.55;float r=.15+.5*clamp(v,0.,1.);gl_Position=projectionMatrix*viewMatrix*vec4(s.xyz+position*r*step(v,1.),1.);}',
      fragmentShader: 'varying vec2 q;varying float v;uniform float k;void main(){float d=length(q),a=smoothstep(.6,.8,d)*smoothstep(1.,.85,d)*(1.-v)*k;if(a<.01)discard;gl_FragColor=vec4(.85,.9,1.,a*.6);}' }));
    this.io = 0; this.prox = 0; for (const m of [this.gotas, this.ondas]) { m.frustumCulled = false; m.renderOrder = 6; m.visible = false; S.add(m); } if (C) this.gotas.geometry.setDrawRange(0, NG);
  }
  cuadro(dt, nivel) {
    const G = this.G; this.t += dt; const c = this.t % 58, quiere = nivel >= 2 ? 0 : this.fijo !== null ? this.fijo : sub(5, 12, c) * (1 - sub(36, 44, c)); this.k += (quiere - this.k) * Math.min(1, dt * 1.6); if (nivel >= 2) this.k = 0; const k = this.k, u = this.gotas.material.uniforms;
    G.scene.fog.near = this.fog.n + (34 - this.fog.n) * k; G.scene.fog.far = this.fog.f + (430 - this.fog.f) * k; G.scene.fog.color.copy(this.fog.c).lerp(this.gris, k * 0.4); G.hemi.intensity = this.hemi * (1 - 0.08 * k); if (this.camino) this.camino.roughness = this.r0 - 0.2 * k;
    this.gotas.visible = this.ondas.visible = k > 0.02; if (k <= 0.02) return; const cam = G.cam.cam.position, T = G.T, P = G.player.k; u.t.value = this.t; u.k.value = this.calma ? k * 0.5 : k; u.c.value.copy(cam);
    this.prox -= dt; if (this.prox < 0 && dt > 0) { this.prox = 0.022; const i = T.wrap(Math.max(0, P.i | 0) + Math.floor(Math.random() * 26 / T.step)), l = (Math.random() * 2 - 1) * T.hw[i] * 0.95; this.sitio.setXYZW(this.io, T.px[i] + T.rx[i] * l, T.py[i] + T.bk[i] * l + 0.05, T.pz[i] + T.rz[i] * l, this.t); this.io = (this.io + 1) % NO; this.sitio.needsUpdate = true; }
    if (dt > 0 && k > 0.35) for (const R of G.racers) { const w = R.k; if (w.fwd < 10 || !w.onGround || Math.random() > dt * 22 || (w.x - cam.x) ** 2 + (w.z - cam.z) ** 2 > 1600) continue; const fx = Math.sin(w.yaw), fz = Math.cos(w.yaw), s = Math.random() < 0.5 ? -0.6 : 0.6; G.effects.kick(w.x - fx * 0.9 - fz * s, w.y + 0.1, w.z - fz * 0.9 + fx * s, -fx * 2.5, -fz * 2.5, 0xdbe6f2, 0.2 * k, 0.3); }
  }
  dispose() { for (const m of [this.gotas, this.ondas]) { this.G.scene.remove(m); m.geometry.dispose(); m.material.dispose(); } }
}
