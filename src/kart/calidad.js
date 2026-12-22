/* Calidad automática: si el equipo no llega a una velocidad fluida, baja de a un paso la resolución, el brillo y las sombras.
   Nunca cambia la física, las preguntas ni la nota. Se recuerda en el equipo durante el día. ?calidad=0…3 la fija (pruebas). */
import * as THREE from 'three';

const NIVELES = [
  { pr: 2, muestras: 4, brillo: true, sombra: 2048, escena: true },
  { pr: 1, muestras: 4, brillo: true, sombra: 1024, escena: true },
  { pr: 0.85, muestras: 2, brillo: false, sombra: 1024, escena: true },
  { pr: 0.65, muestras: 0, brillo: false, sombra: 1024, escena: false },   /* solo los karts dan sombra */
];
const LENTO = 40, VENTANA = 2.5, CLAVE = 'kart-calidad', hoy = () => new Date().toDateString();

export class Calidad {
  constructor(G) {
    this.G = G; this.nivel = 0; this.fija = false; this.t = 0; this.n = 0; this.gracia = 3; this.inicial = 0; this.quieta = false;
    const p = new URLSearchParams(location.search).get('calidad');
    if (p !== null && NIVELES[+p]) { this.nivel = +p; this.fija = true; }
    else try { const g = JSON.parse(localStorage.getItem(CLAVE) || 'null'); if (g && g.dia === hoy() && NIVELES[g.nivel]) { this.nivel = g.nivel; this.quieta = !!g.quieta; } } catch (e) {}
  }
  /** Se llama al crear el juego, al cargar cada pista y al cambiar de nivel */
  aplicar() {
    const G = this.G, N = NIVELES[this.nivel];
    G.renderer.setPixelRatio(Math.min(N.pr, window.devicePixelRatio || 1));
    for (const r of [G.composer.renderTarget1, G.composer.renderTarget2]) if (r.samples !== N.muestras) { r.samples = N.muestras; r.dispose(); }
    G.bloom.enabled = N.brillo;
    if (G.sun && G.sun.shadow.mapSize.x !== N.sombra) { G.sun.shadow.mapSize.set(N.sombra, N.sombra); if (G.sun.shadow.map) { G.sun.shadow.map.dispose(); G.sun.shadow.map = null; } }
    for (const x of [G.track && G.track.group, G.backdrop && G.backdrop.group]) if (x) x.traverse(o => { if (o.isMesh) { if (o.userData.daSombra === undefined) o.userData.daSombra = o.castShadow; o.castShadow = N.escena && o.userData.daSombra; } });
    G._resize(); this.gracia = 3; this.t = this.n = 0;
  }
  guardar() { try { localStorage.setItem(CLAVE, JSON.stringify({ dia: hoy(), nivel: this.nivel, quieta: this.quieta })); } catch (e) {} }
  /** dt real del cuadro, en segundos. Pausas, pestaña oculta y la carga de la pista no cuentan */
  medir(dt, corriendo) {
    if (this.fija || this.quieta) return;
    if (!corriendo || document.hidden || dt > 4) { this.gracia = 1.5; this.t = this.n = 0; return; }
    if (this.gracia > 0) { this.gracia -= Math.min(dt, 1); return; }
    this.t += dt; this.n++; if (this.t < VENTANA) return;
    const fps = this.n / this.t; this.t = this.n = 0; this.fps = fps;
    if (this.nivel === 0) this.inicial = fps;
    if (fps >= LENTO) return;
    if (this.nivel < NIVELES.length - 1) { this.nivel = fps < 22 ? NIVELES.length - 1 : this.nivel + 1; this.aplicar();   /* muy lento: directo al mínimo */ this.guardar(); return; }
    /* Con todo al mínimo no mejoró: la lentitud no es de los gráficos (o la pantalla va a 30), así que se devuelve el buen aspecto */
    this.quieta = true; if (this.inicial && fps < this.inicial * 1.15) { this.nivel = 0; this.aplicar(); } this.guardar();
  }
}
