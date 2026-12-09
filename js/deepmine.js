// ============================================================================
// PureScape — deepmine.js
// The Deep Mine: an underground cavern reached by a ladder in the Dwarven Mine.
// Above ground only basic ores (copper, tin, iron) can be mined; coal, gold,
// mithril, adamantite and runite are all found down here.
// The cavern is built far out in the southern sea (like the dungeons) and is
// only shown while you are inside it.
// ============================================================================
import * as THREE from 'three';
import { G, log } from './config.js';
import { Audio } from './audio.js';
import { WB, DUNGEON_ZONES, MAP_LABELS, heightAt, isWalkable, regionAt } from './world.js';
import { mat } from './player.js';

const FY = 0.6, WALL_H = 8, WALL_T = 1.4;
const MINE = {
  id: 'deepmine', name: 'The Deep Mine', ox: -270, oz: 742, L: 300, W: 104,
  surface: { x: -2, z: -132 },
  theme: { floor: '#94795c', floor2: '#866d52', wall: '#6a5848', wall2: '#7c6a58', glow: '#ffb050', map: '#3a2e24' },
};
// Ores are scattered through the cavern in bands: the richer the ore, the deeper (further east) it lies.
// [type, how many, from dx, to dx]
const ORE_BANDS = [['coal', 30, 12, 120], ['iron', 18, 70, 160], ['gold', 15, 120, 210], ['mithril', 15, 170, 255], ['adamant', 12, 215, 285], ['runite', 6, 262, 292]];
const DIVIDERS = [78, 150, 222];          // rock ridges that split the cave into halls (each has a wide gap in the middle)
const GAP = 13;
function lcg(seed) { let a = seed >>> 0; return () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; }; }
function layout(m) {
  const r = lcg(48611), pillars = [], ores = {};
  const free = (dx, dz, pad) => Math.abs(dz) >= 4.5 && DIVIDERS.every((d) => Math.abs(dx - d) > 4) && Math.abs(dz) < m.W / 2 - 4 && !pillars.some((p) => Math.hypot(p[0] - dx, p[1] - dz) < p[2] + pad);
  for (let k = 0; k < 70; k++) {
    const dx = 14 + r() * (m.L - 24), dz = (r() - 0.5) * (m.W - 14), rad = 1.4 + r() * 2.2;
    if (free(dx, dz, rad + 1.5)) pillars.push([dx, dz, rad]);
  }
  for (const [type, n, a, b] of ORE_BANDS) {
    ores[type] = [];
    for (let k = 0, tries = 0; k < n && tries < 400; tries++) {
      const dx = a + r() * (b - a), dz = (r() - 0.5) * (m.W - 12);
      if (!free(dx, dz, 1.6) || Object.values(ores).some((l) => l.some((o) => Math.hypot(o[0] - dx, o[1] - dz) < 3))) continue;
      ores[type].push([dx, dz]); k++;
    }
  }
  return { pillars, ores };
}
const meshes = [];
let inside = false;
// Every lantern and crystal is a real light source: the nearest few light the cave around the player
const LAMPS = [];          // [x, y, z, colour]
const CAVE_LIGHTS = [];
const N_LIGHTS = 6;

export function buildDeepMine() {
  const m = MINE, t = m.theme, Bd = new WB.Batcher();
  const x0 = m.ox, x1 = m.ox + m.L, z0 = m.oz - m.W / 2, z1 = m.oz + m.W / 2;
  const { pillars, ores } = layout(m);
  // Floor
  for (let fx = x0; fx < x1 - 0.01; fx += 4) for (let fz = z0; fz < z1 - 0.01; fz += 4) {
    const odd = (Math.floor(fx / 4) + Math.floor(fz / 4)) % 2;
    Bd.box(3.94, 0.3, 3.94, odd ? t.floor : t.floor2, fx + 2, FY - 0.15, fz + 2, 0, 'solid', 0.1);
  }
  WB.decks.push({ x0, x1, z0, z1, y: FY });
  WB.setRect(x0 + 0.6, z0 + 0.6, x1 - 0.6, z1 - 0.6, 1);
  WB.W.mapFloors.push({ x0, z0, x1, z1, color: t.map });
  // Rough cave walls
  const wall = (ax, az, bx, bz) => {
    const horiz = az === bz, L = horiz ? Math.abs(bx - ax) : Math.abs(bz - az), n = Math.max(1, Math.round(L / 3));
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n, sx = ax + (bx - ax) * f, sz = az + (bz - az) * f, h = WALL_H + ((i * 7) % 4) * 0.8;
      if (horiz) Bd.box(L / n + 0.05, h, WALL_T, i % 2 ? t.wall : t.wall2, sx, FY + h / 2, sz, 0, 'solid', 0.08);
      else Bd.box(WALL_T, h, L / n + 0.05, i % 2 ? t.wall : t.wall2, sx, FY + h / 2, sz, 0, 'solid', 0.08);
    }
    WB.blockSeg(ax, az, bx, bz, WALL_T + 0.5);
    WB.W.wallsMap.push([ax, az, bx, bz]);
  };
  wall(x0, z0, x1, z0); wall(x0, z1, x1, z1); wall(x0, z0, x0, z1); wall(x1, z0, x1, z1);
  // Rock ridges across the cave (each with a wide opening on the mine-cart line) split it into halls
  for (const dx of DIVIDERS) { wall(x0 + dx, z0, x0 + dx, m.oz - GAP); wall(x0 + dx, m.oz + GAP, x0 + dx, z1); }
  // Rock pillars and stalagmite clusters
  pillars.forEach(([dx, dz, rad], i) => {
    const px = x0 + dx, pz = m.oz + dz, ph = 4 + (i % 5) * 1.3;
    Bd.cyl(rad, rad + 0.5, ph, 7, i % 2 ? t.wall : t.wall2, px, FY + ph / 2, pz);
    Bd.cone(rad * 0.7, 2.2, 7, t.wall2, px + rad * 0.5, FY + 1.1, pz + rad * 0.3);
    WB.blockCircle(px, pz, rad + 0.4);
  });
  // Timber supports with lanterns every 10 tiles
  for (let sx = x0 + 8; sx < x1 - 4; sx += 10) {
    for (const sz of [z0 + 2.2, z1 - 2.2, ...(Math.round((sx - x0) / 10) % 2 ? [m.oz - 18, m.oz + 18] : [])]) {
      Bd.box(0.7, 6.5, 0.7, '#5e3e22', sx, FY + 3.25, sz);
      Bd.box(0.45, 0.6, 0.45, t.glow, sx, FY + 4.6, sz + (sz < m.oz ? 0.55 : -0.55), 0, 'glow', 0);
      LAMPS.push([sx, FY + 4.4, sz + (sz < m.oz ? 1.4 : -1.4), 0xffb050]);
      WB.blockCircle(sx, sz, 0.6);
    }
  }
  // Mine-cart rails down the middle, with a couple of carts
  for (let rx = x0 + 6; rx < x1 - 4; rx += 1.2) Bd.box(0.25, 0.1, 1.8, '#5e3e22', rx, FY + 0.05, m.oz);
  Bd.box(x1 - x0 - 10, 0.12, 0.12, '#8a8a90', (x0 + x1) / 2, FY + 0.16, m.oz - 0.5);
  Bd.box(x1 - x0 - 10, 0.12, 0.12, '#8a8a90', (x0 + x1) / 2, FY + 0.16, m.oz + 0.5);
  for (const cx of [x0 + 30, x0 + 58, x0 + 118, x0 + 190, x0 + 250]) { Bd.box(1.6, 0.9, 1.1, '#6a4a2a', cx, FY + 0.7, m.oz); Bd.box(1.2, 0.3, 0.8, '#3a3a40', cx, FY + 1.25, m.oz); }
  // Lamp posts along the cart line, so the main route is always lit
  for (let lx = x0 + 14; lx < x1 - 6; lx += 14) {
    for (const sg of [-1, 1]) {
      const lz = m.oz + sg * 3.2;
      Bd.box(0.2, 3.4, 0.2, '#3a2a1c', lx, FY + 1.7, lz); Bd.box(0.5, 0.5, 0.5, t.glow, lx, FY + 3.6, lz, 0, 'glow', 0);
      WB.blockCircle(lx, lz, 0.4);
    }
    LAMPS.push([lx, FY + 3.8, m.oz + 3.2, 0xffb050]);
  }
  // Glowing crystals in the walls
  for (let k = 0; k < 56; k++) {
    const cx = x0 + 6 + k * 5.3, top = k % 2;
    Bd.box(0.35, 1.1, 0.35, k % 3 ? '#7fd0ff' : '#ffb050', cx, FY + 1.1, top ? z0 + 1.6 : z1 - 1.6, 0.3, k, 0, 'glow', 0);
    LAMPS.push([cx, FY + 1.8, top ? z0 + 2.6 : z1 - 2.6, k % 3 ? 0x7fd0ff : 0xffb050]);
  }
  meshes.push(...Bd.build(WB.scene, WB.W.materials, false));
  for (const o of meshes) o.visible = false;
  // Ores (placed on the cavern floor)
  for (const [type, list] of Object.entries(ores)) for (const [dx, dz] of list) {
    const n0 = WB.W.rocks.length;
    WB.addRock(type, x0 + dx, m.oz + dz, FY);
    for (let i = n0; i < WB.W.rocks.length; i++) WB.W.rocks[i].cave = true;
    for (let i = n0; i < WB.W.rocks.length; i++) { WB.W.rocks[i].group.visible = false; meshes.push(WB.W.rocks[i].group); }
  }
  // Ladder up (inside the cavern, at the west end)
  const lx = x0 + 3, lz = m.oz;
  const ladder = new THREE.Group();
  ladder.position.set(lx, FY, lz);
  const wood = mat('#8a5a2a');
  for (const s of [-0.35, 0.35]) { const r = new THREE.Mesh(new THREE.BoxGeometry(0.12, 7, 0.12), wood); r.position.set(0, 3.5, s); ladder.add(r); }
  for (let i = 0; i < 9; i++) { const r = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.8), wood); r.position.set(0, 0.5 + i * 0.75, 0); ladder.add(r); }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.5, 1.6), mat('#4e321c')); beam.position.set(0.5, 7, 0); ladder.add(beam);
  const shaftLight = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 1.2, 6, 10, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff0c0, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
  shaftLight.position.set(0, 4, 0); ladder.add(shaftLight);
  ladder.visible = false; WB.scene.add(ladder); meshes.push(ladder);
  WB.registerEntity({
    kind: 'object', name: 'Ladder', pos: new THREE.Vector3(lx, FY, lz), radius: 0.9, hitR: 1.6, height: 7, range: 2.6, minimap: '#ffd24a',
    options: () => [
      { label: 'Climb-up', target: 'Ladder', color: '#00ffff', fn: () => climbUp() },
      { label: 'Examine', target: 'Ladder', color: '#00ffff', instant: true, fn: () => log('A sturdy ladder back up to the Dwarven Mine.') },
    ],
  });
  WB.blockCircle(lx, lz, 0.8);
  // Zone + map
  DUNGEON_ZONES.push({ id: m.id, name: m.name, under: true, dark: 0.1, x0: x0 - 2, x1: x1 + 2, z0: z0 - 2, z1: z1 + 2 });
  MAP_LABELS.push({ name: 'The Deep Mine (Underground)', x: (x0 + x1) / 2, z: z0 - 6, t: 'area', min: 0.6 });
  buildShaft();
}

/** The ladder shaft in the open world, in the Dwarven Mine canyon. */
function buildShaft() {
  const B = WB.B, s = MINE.surface;
  let sx = s.x, sz = s.z;
  const y = heightAt(sx, sz);
  B.box(3.2, 0.3, 3.2, '#5e3e22', sx, y + 0.1, sz);                // timber collar
  B.box(2.2, 0.2, 2.2, '#030303', sx, y + 0.26, sz);                // the dark hole
  for (const [dx, dz] of [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]]) B.box(0.3, 3.2, 0.3, '#6e4a28', sx + dx, y + 1.6, sz + dz);
  B.box(3.4, 0.35, 0.35, '#6e4a28', sx, y + 3.2, sz - 1.4);
  B.box(3.4, 0.35, 0.35, '#6e4a28', sx, y + 3.2, sz + 1.4);
  B.box(0.12, 2.6, 0.12, '#8a5a2a', sx - 0.35, y + 0.9, sz); B.box(0.12, 2.6, 0.12, '#8a5a2a', sx + 0.35, y + 0.9, sz);
  for (let i = 0; i < 6; i++) B.box(0.8, 0.09, 0.09, '#8a5a2a', sx, y + 0.5 + i * 0.4, sz);
  B.box(0.4, 0.4, 0.4, '#ffb050', sx + 1.4, y + 2.8, sz + 1.4, 0, 'glow', 0);
  WB.blockRect(sx - 1.7, sz - 1.7, sx + 1.7, sz - 1.2);
  WB.blockRect(sx - 1.7, sz + 1.2, sx + 1.7, sz + 1.7);
  WB.registerEntity({
    kind: 'object', name: 'Mine shaft ladder', pos: new THREE.Vector3(sx, y, sz), radius: 1.2, hitR: 2, height: 3, range: 3, minimap: '#ffd24a',
    options: () => [
      { label: 'Climb-down', target: 'Ladder', color: '#00ffff', fn: () => climbDown() },
      { label: 'Examine', target: 'Mine shaft', color: '#00ffff', instant: true, fn: () => log('A ladder down into the Deep Mine, where the richer ores lie: coal, gold, mithril, adamantite and runite.') },
    ],
  });
  MAP_LABELS.push({ name: 'Mine shaft ladder', x: sx, z: sz - 5, t: 'lm', min: 1.0 });
}

function toast(text) {
  const t = document.getElementById('region-toast');
  if (!t || G.settings.areaToast === false) return;
  t.textContent = text; t.classList.remove('hidden'); t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
}
function climbDown() {
  const p = G.player;
  if (!p || p.dead) return;
  Audio.teleport();
  p.teleport(MINE.ox + 6, MINE.oz);
  log('You climb down the ladder into the Deep Mine.', { color: '#ffd24a' });
  toast(MINE.name);
}
function climbUp() {
  const p = G.player;
  if (!p) return;
  const s = MINE.surface;
  let x = s.x + 3.2, z = s.z;
  for (let r = 0; r < 8 && !isWalkable(x, z); r++) x += 0.6;
  Audio.teleport();
  p.teleport(x, z);
  log('You climb back up to the Dwarven Mine.');
}

let fxT = 0, lampT = 0;
export function updateDeepMine(dt, px, pz) {
  const reg = regionAt(px, pz);
  const now = !!(reg.dungeon && reg.dungeonId === MINE.id);
  if (now !== inside) {
    inside = now; for (const m of meshes) m.visible = now;
    if (now) { if (!CAVE_LIGHTS.length) for (let i = 0; i < N_LIGHTS; i++) CAVE_LIGHTS.push(new THREE.PointLight(0xffb050, 0, 20, 1.5)); for (const l of CAVE_LIGHTS) WB.scene.add(l); }
    else for (const l of CAVE_LIGHTS) { WB.scene.remove(l); l.intensity = 0; }
  }
  if (!now) return;
  lampT -= dt;
  if (lampT <= 0) {            // re-pick the nearest lamps a few times a second
    lampT = 0.25;
    const near = LAMPS.map((l) => [(l[0] - px) ** 2 + (l[2] - pz) ** 2, l]).sort((a, b) => a[0] - b[0]).slice(0, N_LIGHTS);
    CAVE_LIGHTS.forEach((pl, i) => { const n = near[i]; if (n) { pl.position.set(n[1][0], n[1][1], n[1][2]); pl.color.setHex(n[1][3]); pl.intensity = 24; pl.distance = 42; } else pl.intensity = 0; });
  }
  fxT += dt;
  if (G.fx && fxT > 0.25) {
    fxT = 0;
    G.fx.burst(px + (Math.random() - 0.5) * 24, FY + 0.5 + Math.random() * 5, pz + (Math.random() - 0.5) * 24, { count: 1, color: 0xd8c8a8, speed: 0.15, up: 0.1, life: 3, size: 0.12, gravity: 0.05 });
  }
}
