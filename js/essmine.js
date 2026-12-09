// ============================================================================
// PureScape — essmine.js
// The Rune Essence Mine, like old-school RuneScape: a hidden pocket of the world that only a
// wizard's teleport reaches. Its huge essence rocks never run out; a portal takes you back to
// the Runecrafting Circle. Built far out in the southern sea (like the dungeons) and only shown
// while you are inside.
// ============================================================================
import * as THREE from 'three';
import { G, log } from './config.js';
import { Audio } from './audio.js';
import { WB, DUNGEON_ZONES, regionAt, isWalkable } from './world.js';

const FY = 0.6;
export const ESS = { id: 'essmine', name: 'Rune Essence Mine', ox: 150, oz: 742, L: 56, W: 48 };
const meshes = [];
let inside = false, crystal = null;

export function buildEssenceMine() {
  const m = ESS, Bd = new WB.Batcher();
  const x0 = m.ox, x1 = m.ox + m.L, z0 = m.oz - m.W / 2, z1 = m.oz + m.W / 2, cx = (x0 + x1) / 2, cz = m.oz;
  // pale glittering floor
  for (let fx = x0; fx < x1 - 0.01; fx += 4) for (let fz = z0; fz < z1 - 0.01; fz += 4) {
    const odd = (Math.floor(fx / 4) + Math.floor(fz / 4)) % 2;
    Bd.box(3.94, 0.3, 3.94, odd ? '#8a84a0' : '#7c7692', fx + 2, FY - 0.15, fz + 2, 0, 'solid', 0.12);
  }
  WB.decks.push({ x0, x1, z0, z1, y: FY });
  WB.setRect(x0 + 0.6, z0 + 0.6, x1 - 0.6, z1 - 0.6, 1);
  WB.W.mapFloors.push({ x0, z0, x1, z1, color: '#5a5470' });
  // jagged crystal walls
  const wall = (ax, az, bx, bz) => {
    const horiz = az === bz, L = horiz ? Math.abs(bx - ax) : Math.abs(bz - az), n = Math.max(1, Math.round(L / 3));
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n, sx = ax + (bx - ax) * f, sz = az + (bz - az) * f, h = 7 + ((i * 5) % 4) * 0.9;
      if (horiz) Bd.box(L / n + 0.05, h, 1.4, i % 2 ? '#4a4460' : '#5a5474', sx, FY + h / 2, sz, 0, 'solid', 0.08);
      else Bd.box(1.4, h, L / n + 0.05, i % 2 ? '#4a4460' : '#5a5474', sx, FY + h / 2, sz, 0, 'solid', 0.08);
      if (i % 3 === 1) Bd.box(0.4, 1.2, 0.4, '#c8b8ff', sx + (horiz ? 0 : (sx < cx ? 0.9 : -0.9)), FY + 1.6, sz + (horiz ? (sz < cz ? 0.9 : -0.9) : 0), i, 'glow', 0);
    }
    WB.blockSeg(ax, az, bx, bz, 1.9);
    WB.W.wallsMap.push([ax, az, bx, bz]);
  };
  wall(x0, z0, x1, z0); wall(x0, z1, x1, z1); wall(x0, z0, x0, z1); wall(x1, z0, x1, z1);
  // the portal home in the middle: a ring of standing stones round a swirling light
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2, sx = cx + Math.sin(a) * 3.2, sz = cz + Math.cos(a) * 3.2; Bd.box(0.6, 2.2, 0.6, '#6a6480', sx, FY + 1.1, sz, a); WB.blockCircle(sx, sz, 0.45); }
  Bd.add(new THREE.RingGeometry(1.2, 1.7, 32), '#c8b8ff', cx, FY + 0.05, cz, -Math.PI / 2, 0, 0, 1, 1, 1, 'glow', 0);
  meshes.push(...Bd.build(WB.scene, WB.W.materials, false));
  crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.7, 0), new THREE.MeshBasicMaterial({ color: 0xc8b8ff, transparent: true, opacity: 0.8 }));
  crystal.position.set(cx, FY + 1.6, cz); WB.scene.add(crystal); meshes.push(crystal);
  WB.registerEntity({
    kind: 'object', name: 'Portal', pos: new THREE.Vector3(cx, FY, cz), radius: 1.6, hitR: 2, height: 2.5, range: 3, minimap: '#c8b8ff',
    options: () => [
      { label: 'Use', target: 'Portal', color: '#00ffff', fn: () => leaveMine() },
      { label: 'Examine', target: 'Portal', color: '#00ffff', instant: true, fn: () => log('A shimmering portal back to the Runecrafting Circle.') },
    ],
  });
  // four huge essence rocks, one in each quarter: they never run out
  for (const [dx, dz] of [[-15, -11], [15, -11], [-15, 11], [15, 11]]) {
    for (const [ox, oz] of [[0, 0], [1.6, 0.8], [-1.2, 1.4], [0.6, -1.5]]) {
      const n0 = WB.W.rocks.length;
      WB.addRock('essence', cx + dx + ox, cz + dz + oz, FY);
      for (let i = n0; i < WB.W.rocks.length; i++) { const r = WB.W.rocks[i]; r.cave = true; r.group.scale.setScalar(1.7); r.group.visible = false; meshes.push(r.group); WB.blockCircle(r.pos.x, r.pos.z, 1.2); }
    }
  }
  for (const o of meshes) o.visible = false;
  DUNGEON_ZONES.push({ id: m.id, name: m.name, under: true, dark: 0.25, x0: x0 - 2, x1: x1 + 2, z0: z0 - 2, z1: z1 + 2 });
}

/** The wizard's teleport into the mine. */
export function enterMine(by = 'The wizard') {
  const p = G.player; if (!p || p.dead) return;
  if (G.time < (p.inCombatUntil || 0)) { log('You can\'t be teleported while you are fighting.', { color: '#ff6060' }); return; }
  Audio.teleport();
  if (G.fx) G.fx.levelUp?.(p.pos);
  log(`${by} chants: "Senventior!" — and the world spins away...`, { color: '#c8b8ff' });
  let x = ESS.ox + 8, z = ESS.oz;
  for (let r = 0; r < 6 && !isWalkable(x, z); r++) x += 0.8;
  p.teleport(x, z);
  log('You are in the Rune Essence Mine. Mine the huge rocks, then use the portal in the middle to go back.', { color: '#c8b8ff' });
}
function leaveMine() {
  const p = G.player; if (!p) return;
  const s = (G.sites && G.sites.rc) || { x: 0, z: 40 };
  Audio.teleport();
  let x = s.x, z = s.z + 6.5;
  for (let r = 0; r < 10 && !isWalkable(x, z); r++) { x += 0.7; z += 0.4; }
  p.teleport(x, z);
  log('The portal returns you to the Runecrafting Circle.', { color: '#c8b8ff' });
}

export function updateEssenceMine(dt, px, pz) {
  const reg = regionAt(px, pz);
  const now = !!(reg.dungeon && reg.dungeonId === ESS.id);
  if (now !== inside) { inside = now; for (const o of meshes) o.visible = now; }
  if (now && crystal) { crystal.rotation.y += dt * 0.9; crystal.position.y = FY + 1.6 + Math.sin(G.time * 1.5) * 0.15; }
}
