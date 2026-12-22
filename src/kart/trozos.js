/* Aligera el escenario sin cambiar cómo se ve: cada adorno repetido (neumáticos, árboles, vallas…) se dibujaba entero en
   cada cuadro, aunque estuviera detrás o al otro lado de la pista. Aquí se parte por zonas para que la tarjeta gráfica
   descarte las que no salen en cámara ni proyectan sombra cerca del jugador. */
import * as THREE from 'three';

const _m = new THREE.Matrix4(), _c = new THREE.Color();
const LADO = 70, MINIMO = 5000;                     /* metros por zona; triángulos en total desde los que vale la pena partir */

const triangulos = g => (g.index ? g.index.count : g.attributes.position.count) / 3;

export function trocear(raiz) {
  const lista = []; raiz.traverse(o => { if (o.isInstancedMesh && o.count > 3 && triangulos(o.geometry) * o.count > MINIMO) lista.push(o); });
  for (const o of lista) {
    const zonas = new Map();
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, _m); const e = _m.elements; if (Math.abs(_m.determinant()) < 1e-9) continue;
      const k = Math.floor(e[12] / LADO) + ',' + Math.floor(e[14] / LADO); if (!zonas.has(k)) zonas.set(k, []); zonas.get(k).push(i);
    }
    if (zonas.size < 2) continue;
    for (const ids of zonas.values()) {
      const n = new THREE.InstancedMesh(o.geometry, o.material, ids.length);
      ids.forEach((i, j) => { o.getMatrixAt(i, _m); n.setMatrixAt(j, _m); if (o.instanceColor) { o.getColorAt(i, _c); n.setColorAt(j, _c); } });
      n.name = o.name; n.castShadow = o.castShadow; n.receiveShadow = o.receiveShadow; n.renderOrder = o.renderOrder; n.layers.mask = o.layers.mask;
      n.position.copy(o.position); n.quaternion.copy(o.quaternion); n.scale.copy(o.scale);
      n.computeBoundingSphere(); n.boundingSphere.radius += 1;      /* margen por el vaivén del viento */
      n.frustumCulled = true; o.parent.add(n);
    }
    o.parent.remove(o); o.dispose();
  }
}
