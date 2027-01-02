// Ground markers: the ring that acknowledges a floor-targeted action, and the aim ring under the pointer.
import * as THREE from 'three';
import { PALETTE } from './palette.js';

const POOL = 6;
const COLOURS = { ok: PALETTE.day.trim, call: PALETTE.fx.sparkle, land: PALETTE.day.trim, refuse: PALETTE.fx.heart, catnip: PALETTE.toys.catnip };

function dashed(geo) {
  // keep every other pair of quads
  const index = geo.getIndex();
  const kept = [];
  for (let i = 0; i < index.count; i += 6) {
    if (Math.floor(i / 12) % 2 === 0) for (let k = 0; k < 6; k++) kept.push(index.getX(i + k));
  }
  const g = geo.clone();
  g.setIndex(kept);
  return g;
}

export function createMarkers() {
  const group = new THREE.Group();
  group.name = 'markers';
  const solid = new THREE.RingGeometry(0.21, 0.25, 48, 1);
  solid.rotateX(-Math.PI / 2);
  const dash = dashed(solid);
  const mk = () => {
    const mesh = new THREE.Mesh(solid, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false }));
    mesh.visible = false;
    mesh.renderOrder = 20;
    group.add(mesh);
    return mesh;
  };
  /** @type {Array<{ mesh: THREE.Mesh, age: number, life: number, kind: string }>} */
  const pulses = [];
  for (let i = 0; i < POOL; i++) pulses.push({ mesh: mk(), age: 0, life: 0, kind: 'ok' });
  let cursor = 0;
  const aim = mk();
  let aimOn = false;
  let aimAlpha = 0;

  return {
    group,
    /** A ring at a point: 'ok' | 'call' | 'land' | 'refuse' | 'catnip'. */
    pulse(point, kind = 'ok', life = 0.55) {
      if (!point) return;
      const p = pulses[cursor];
      cursor = (cursor + 1) % POOL;
      p.age = 0;
      p.life = life;
      p.kind = kind;
      p.mesh.visible = true;
      p.mesh.position.set(point.x, (point.y || 0) + 0.012, point.z);
      p.mesh.material.color.set(COLOURS[kind] || COLOURS.ok);
    },
    /** The persistent ring under the pointer (null hides it). Dashed when the point was clamped to the room. */
    aim(point, clamped = false) {
      aimOn = !!point;
      if (!point) return;
      aim.position.set(point.x, (point.y || 0) + 0.012, point.z);
      aim.geometry = clamped ? dash : solid;
    },
    update(dt, time) {
      for (let i = 0; i < POOL; i++) {
        const p = pulses[i];
        if (!p.mesh.visible) continue;
        p.age += dt;
        const t = p.age / p.life;
        if (t >= 1) {
          p.mesh.visible = false;
          continue;
        }
        let s;
        let a = 1 - t * t;
        if (p.kind === 'call') s = 0.6 + 3.2 * t;
        else if (p.kind === 'land') s = 1.25 - 0.45 * t;
        else if (p.kind === 'refuse') {
          s = 0.8;
          p.mesh.position.x += Math.sin(p.age * 70) * 0.004;
        } else s = 0.55 + 0.75 * Math.sqrt(t);
        if (p.kind === 'land') a = 0.35 + 0.65 * t;
        p.mesh.scale.setScalar(s);
        p.mesh.material.opacity = 0.9 * a;
      }
      aimAlpha += ((aimOn ? 1 : 0) - aimAlpha) * (1 - Math.exp(-dt * 18));
      aim.visible = aimAlpha > 0.02;
      aim.material.opacity = 0.55 * aimAlpha;
      aim.scale.setScalar(0.62 + 0.03 * Math.sin(time * 4));
    },
    dispose() {
      solid.dispose();
      dash.dispose();
      for (const p of pulses) p.mesh.material.dispose();
      aim.material.dispose();
      group.clear();
      if (group.parent) group.parent.remove(group);
    },
  };
}
