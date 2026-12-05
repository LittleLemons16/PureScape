// ============================================================================
// PureScape — tiles.js
// Tile indicators (a RuneLite-style hover tile and a destination tile).
// ============================================================================
import * as THREE from 'three';
import { G, $ } from './config.js';
import { groundY, isWalkable, pickGround } from './world.js';

let hover = null, dest = null, pointer = null, ray = null, acc = 0;
const ndc = new THREE.Vector2();

function outline(color) {
  const g = new THREE.BufferGeometry();
  const h = 0.5, y = 0.06;
  g.setAttribute('position', new THREE.Float32BufferAttribute([-h, y, -h, h, y, -h, h, y, h, -h, y, h, -h, y, -h], 3));
  const m = new THREE.Line(g, new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.95 }));
  m.renderOrder = 8; m.visible = false; m.frustumCulled = false;
  return m;
}
const enabled = () => G.settings.tiles === true;   // off unless you turn it on in Settings: a click shows a small red X for a second instead (see controls.js)

export function initTiles() {
  hover = outline(0xffe040); dest = outline(0xff4040);
  G.scene.add(hover); G.scene.add(dest);
  ray = new THREE.Raycaster();
  const cv = $('game-canvas');
  cv.addEventListener('pointermove', (e) => { pointer = { x: e.clientX, y: e.clientY }; });
  cv.addEventListener('pointerleave', () => { pointer = null; });
}
export function updateTiles(dt) {
  if (!hover || !G.player) return;
  if (!enabled()) { hover.visible = false; dest.visible = false; return; }
  acc += dt;
  // destination: the last tile of the current path / goal
  const p = G.player;
  const last = p.path && p.path.length ? p.path[p.path.length - 1] : null;
  const goal = p.goal || last;
  if (goal && (p.path.length || p.goal)) {
    const tx = Math.floor(goal.x) + 0.5, tz = Math.floor(goal.z) + 0.5;
    dest.position.set(tx, groundY(tx, tz), tz); dest.visible = true;
  } else dest.visible = false;
  if (acc < 0.06) return;
  acc = 0;
  if (!pointer || G.isTouch) { hover.visible = false; return; }
  const cv = $('game-canvas'), r = cv.getBoundingClientRect();
  ndc.set(((pointer.x - r.left) / r.width) * 2 - 1, -((pointer.y - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, G.camera);
  const meshes = G.world && G.world.terrainMeshes ? [...G.world.terrainMeshes] : [];
  const hit = ray.intersectObjects(meshes, false)[0];
  if (!hit) { hover.visible = false; return; }
  const gp = pickGround(hit.point, ray);
  const tx = Math.floor(gp.x) + 0.5, tz = Math.floor(gp.z) + 0.5;
  hover.position.set(tx, groundY(tx, tz), tz);
  hover.material.color.setHex(isWalkable(tx, tz) ? 0xffe040 : 0xff6060);
  hover.visible = true;
}
/** Current hover-tile centre (used by tests / debugging). */
export function hoverTile() { return hover && hover.visible ? { x: hover.position.x, z: hover.position.z } : null; }
