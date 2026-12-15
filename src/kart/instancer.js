/* Instanciador genérico: convierte un prototipo (Group con varias mallas) en InstancedMesh por pieza. */
import * as THREE from 'three';

const _m = new THREE.Matrix4();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export class Instanced {
  constructor(proto, count, parent, opts = {}) {
    proto.position.set(0, 0, 0); proto.rotation.set(0, 0, 0); proto.scale.set(1, 1, 1);
    proto.updateMatrixWorld(true);
    this.parts = [];
    this.count = count;
    proto.traverse((o) => {
      if (!o.isMesh || !o.visible) return;
      const im = new THREE.InstancedMesh(o.geometry, o.material, Math.max(1, count));
      im.castShadow = opts.cast != null ? opts.cast : o.castShadow; im.receiveShadow = opts.receive != null ? opts.receive : true;
      im.frustumCulled = false;
      for (let i = 0; i < count; i++) im.setMatrixAt(i, ZERO);
      parent.add(im);
      this.parts.push({ im, local: o.matrixWorld.clone() });
    });
  }
  set(i, matrix) { for (const p of this.parts) { _m.multiplyMatrices(matrix, p.local); p.im.setMatrixAt(i, _m); } }
  hide(i) { for (const p of this.parts) p.im.setMatrixAt(i, ZERO); }
  commit() { for (const p of this.parts) p.im.instanceMatrix.needsUpdate = true; }
  setColor(i, c) { for (const p of this.parts) p.im.setColorAt(i, c); }
  dispose() { for (const p of this.parts) { p.im.parent && p.im.parent.remove(p.im); p.im.dispose(); } }
}
