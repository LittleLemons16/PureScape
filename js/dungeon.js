// ============================================================================
// PureScape — dungeon.js
// Hard, multi-chamber dungeons. You need a key (earned from tough monsters)
// and a high combat level to enter, then fight through sealed chambers —
// each gate only opens once every monster in the chamber is dead — to reach
// the boss, who has a chance to drop a complete outfit chest.
// The dungeons live in their own sealed halls far out in the world's corners.
// ============================================================================
import * as THREE from 'three';
import { G, Bus, log } from './config.js';
import { Audio } from './audio.js';
import { hasItem, removeItem, addItem } from './inventory.js';
import { combatLevel } from './skills.js';
import { resetDungeonEnemies } from './combat.js';
import { WB, ENEMY_SPAWNS, DUNGEON_ZONES, MAP_LABELS, heightAt, isWalkable, regionAt } from './world.js';
import { mat, coneGeo, sphGeo } from './player.js';

const FLOOR_Y = 0.6;
const hsh = (x, z) => { let h = Math.imul(Math.floor(x * 13.7) ^ 0x9e37, 0x85ebca6b) ^ Math.imul(Math.floor(z * 7.3) + 77, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
const mixHex = (a, b, k) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString();
const LAMPS = [];          // [dungeon id, x, y, z, colour]: the nearest few light the room you are in
const DG_LIGHTS = [];
const CORRIDOR = 8, CW = 5, WALL_H = 7, WALL_T = 1.2;

const DUNGEONS = [
  {
    id: 'frostfang', name: 'Frostfang Caverns', dir: 1, ox: 548, oz: 728, key: 'frozen_key', minCb: 50,
    keyHint: 'A wall of black ice seals the cavern. A Frozen key might open it — ice trolls in the Frostspire Peaks sometimes carry one.',
    entrance: { x: 175, z: -330, label: 'Frostfang Caverns entrance' },
    theme: { floor: '#7f9fb4', floor2: '#98b8cc', wall: '#5a7a90', wall2: '#86a8be', accent: '#bfe8ff', glow: '#9fe8ff', map: '#4a6a80', particle: 0xe8f8ff },
    rooms: [
      { L: 24, W: 24, mobs: [['frost_wolf', 6]], side: [['frost_wolf', 3]] },
      { L: 30, W: 28, mobs: [['ice_troll', 3], ['frost_wolf', 3]], side: [['ice_troll', 2]] },
      { L: 28, W: 30, mobs: [['frost_wraith', 3], ['ice_troll', 2]], side: [['frost_wraith', 2]] },
      { L: 30, W: 28, mobs: [['frost_wraith', 3], ['crystal_golem', 2]], side: [['crystal_golem', 2]] },
      { L: 38, W: 34, boss: 'frostfang' },
    ],
  },
  {
    id: 'abyssal', name: 'The Abyssal Vault', dir: -1, ox: -548, oz: 728, key: 'abyssal_key', minCb: 70,
    keyHint: 'The stairs are sealed by a violet ward. An Abyssal key might break it — the Wraith Lord guards one.',
    entrance: { x: -450, z: 446, label: 'Abyssal Vault stairs' },
    theme: { floor: '#2a2236', floor2: '#352a44', wall: '#241c30', wall2: '#3a2e4a', accent: '#c060ff', glow: '#b050ff', map: '#2a1a3a', particle: 0xc890ff },
    rooms: [
      { L: 24, W: 24, mobs: [['ghost', 6]], side: [['ghost', 3]] },
      { L: 30, W: 28, mobs: [['lesser_demon', 3], ['ghost', 2]], side: [['lesser_demon', 2]] },
      { L: 28, W: 30, mobs: [['lesser_demon', 2], ['fire_elemental', 3]], side: [['fire_elemental', 2]] },
      { L: 30, W: 28, mobs: [['void_knight', 4]], side: [['void_knight', 2]] },
      { L: 38, W: 34, boss: 'hollow_king' },
    ],
  },
];

const runs = {};   // id -> { kills: [], quotas: [], cleared }
let fxT = 0;

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------
export function buildDungeons() {
  for (const d of DUNGEONS) buildDungeon(d);
}

function buildDungeon(d) {
  const t = d.theme;
  const Bd = new WB.Batcher();
  d.meshes = [];
  d.gates = [];
  d.roomRects = [];
  // Lay rooms out in a line, joined by corridors
  let x = d.ox;
  const lo = (a, b) => Math.min(a, b), hi = (a, b) => Math.max(a, b);
  d.rooms.forEach((r, i) => {
    const x0 = lo(x, x + d.dir * r.L), x1 = hi(x, x + d.dir * r.L);
    const z0 = d.oz - r.W / 2, z1 = d.oz + r.W / 2;
    d.roomRects.push({ x0, x1, z0, z1 });
    x += d.dir * r.L;
    if (i < d.rooms.length - 1) {
      const c0 = lo(x, x + d.dir * CORRIDOR), c1 = hi(x, x + d.dir * CORRIDOR);
      r.corridor = { x0: c0, x1: c1, z0: d.oz - CW / 2, z1: d.oz + CW / 2 };
      x += d.dir * CORRIDOR;
    }
  });
  const fy = FLOOR_Y;
  const floorRect = (r, tile) => {
    // worn flagstones: three shades, slightly uneven, the odd crack between them (like the old dungeons' stone floors)
    for (let fx = r.x0; fx < r.x1 - 0.01; fx += tile) for (let fz = r.z0; fz < r.z1 - 0.01; fz += tile) {
      const w = Math.min(tile, r.x1 - fx), dd = Math.min(tile, r.z1 - fz), h = hsh(fx, fz);
      const col = h < 0.4 ? t.floor : h < 0.8 ? t.floor2 : mixHex(t.floor, t.wall, 0.35);
      Bd.box(w - 0.09, 0.3 + (h % 0.1) * 0.35, dd - 0.09, col, fx + w / 2, fy - 0.15, fz + dd / 2, 0, 'solid', 0.1);
      if (h > 0.93 && tile > 1) Bd.box(w * 0.7, 0.02, 0.06, mixHex(t.floor, '#000000', 0.5), fx + w / 2, fy + 0.02, fz + dd / 2, h * 9);
    }
    WB.decks.push({ x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1, y: fy });
    WB.setRect(r.x0 + 0.6, r.z0 + 0.6, r.x1 - 0.6, r.z1 - 0.6, 1);
    WB.W.mapFloors.push({ x0: r.x0, z0: r.z0, x1: r.x1, z1: r.z1, color: t.map });
  };
  const wall = (ax, az, bx, bz) => {
    const horiz = az === bz;
    const L = horiz ? Math.abs(bx - ax) : Math.abs(bz - az);
    if (L < 0.2) return;
    const n = Math.max(1, Math.round(L / 3));
    for (let i = 0; i < n; i++) {
      const f0 = i / n, f1 = (i + 1) / n;
      const sx = ax + (bx - ax) * (f0 + f1) / 2, sz = az + (bz - az) * (f0 + f1) / 2;
      const h = WALL_H + ((i * 7) % 3) * 0.6;
      const segL = L / n + 0.05, mortar = mixHex(t.wall, '#000000', 0.45);
      if (horiz) Bd.box(segL, h, WALL_T, i % 2 ? t.wall : t.wall2, sx, fy + h / 2, sz, 0, 'solid', 0.1);
      else Bd.box(WALL_T, h, segL, i % 2 ? t.wall : t.wall2, sx, fy + h / 2, sz, 0, 'solid', 0.1);
      // stone courses: thin dark mortar lines, a heavier plinth along the foot of the wall
      for (const my of [1.1, 2.3, 3.5, 4.7, 5.9]) if (my < h - 0.3) { if (horiz) Bd.box(segL, 0.07, WALL_T + 0.04, mortar, sx, fy + my, sz, 0, 'solid', 0); else Bd.box(WALL_T + 0.04, 0.07, segL, mortar, sx, fy + my, sz, 0, 'solid', 0); }
      if (horiz) Bd.box(segL, 0.5, WALL_T + 0.3, mixHex(t.wall, '#000000', 0.2), sx, fy + 0.25, sz); else Bd.box(WALL_T + 0.3, 0.5, segL, mixHex(t.wall, '#000000', 0.2), sx, fy + 0.25, sz);
      if (i % 2 === 0 && L > 6) { if (horiz) Bd.box(0.9, h + 0.4, WALL_T + 0.7, t.wall2, sx - segL / 2, fy + (h + 0.4) / 2, sz); else Bd.box(WALL_T + 0.7, h + 0.4, 0.9, t.wall2, sx, fy + (h + 0.4) / 2, sz - segL / 2); }   // buttresses
    }
    WB.blockSeg(ax, az, bx, bz, WALL_T + 0.5);
    WB.W.wallsMap.push([ax, az, bx, bz]);
  };
  d.roomRects.forEach((r, i) => {
    floorRect(r, 2);
    const doorLo = d.oz - CW / 2, doorHi = d.oz + CW / 2;
    // Entry side (toward previous room) and exit side (toward next room) have openings
    const westOpen = (d.dir === 1 && i > 0) || (d.dir === -1 && i < d.rooms.length - 1);
    const eastOpen = (d.dir === 1 && i < d.rooms.length - 1) || (d.dir === -1 && i > 0);
    // side chamber (like the branches of an old-school dungeon): through a passage in the north or south wall
    const sideDef = d.rooms[i].side, sn = i % 2 ? -1 : 1, rmx = (r.x0 + r.x1) / 2;
    if (sideDef) {
      const zEdge = sn < 0 ? r.z0 : r.z1, PL = 7, CL = 18, CWd = 14;
      const pas = { x0: rmx - CW / 2, x1: rmx + CW / 2, z0: sn < 0 ? zEdge - PL : zEdge, z1: sn < 0 ? zEdge : zEdge + PL };
      const ch = { x0: rmx - CL / 2, x1: rmx + CL / 2, z0: sn < 0 ? pas.z0 - CWd : pas.z1, z1: sn < 0 ? pas.z0 : pas.z1 + CWd };
      floorRect(pas, 1); floorRect(ch, 2);
      wall(pas.x0, pas.z0, pas.x0, pas.z1); wall(pas.x1, pas.z0, pas.x1, pas.z1);
      const far = sn < 0 ? ch.z0 : ch.z1, near = sn < 0 ? ch.z1 : ch.z0;
      wall(ch.x0, far, ch.x1, far); wall(ch.x0, ch.z0, ch.x0, ch.z1); wall(ch.x1, ch.z0, ch.x1, ch.z1);
      wall(ch.x0, near, pas.x0, near); wall(pas.x1, near, ch.x1, near);
      for (const tx of [ch.x0 + 3, ch.x1 - 3]) torch(tx, sn < 0 ? ch.z0 + WALL_T / 2 + 0.05 : ch.z1 - WALL_T / 2 - 0.05, sn < 0 ? 1 : -1);
      d.sideRooms = d.sideRooms || []; d.sideRooms.push({ room: i, rect: ch, mobs: sideDef });
      // a treasure chest at the back of the chamber
      const chx = rmx, chz = sn < 0 ? ch.z0 + 2.2 : ch.z1 - 2.2;
      Bd.box(1.6, 0.9, 1, '#6a4422', chx, fy + 0.45, chz); Bd.box(1.7, 0.3, 1.1, '#8a5a2a', chx, fy + 1.0, chz); Bd.box(1.7, 0.12, 0.12, '#c8a030', chx, fy + 0.8, chz + 0.5);
      WB.blockRect(chx - 0.85, chz - 0.55, chx + 0.85, chz + 0.55);
      d.chests = d.chests || []; d.chests.push({ x: chx, z: chz, room: i });
    }
    if (sideDef && sn < 0) { wall(r.x0, r.z0, rmx - CW / 2, r.z0); wall(rmx + CW / 2, r.z0, r.x1, r.z0); } else wall(r.x0, r.z0, r.x1, r.z0);
    if (sideDef && sn > 0) { wall(r.x0, r.z1, rmx - CW / 2, r.z1); wall(rmx + CW / 2, r.z1, r.x1, r.z1); } else wall(r.x0, r.z1, r.x1, r.z1);
    if (westOpen) { wall(r.x0, r.z0, r.x0, doorLo); wall(r.x0, doorHi, r.x0, r.z1); } else wall(r.x0, r.z0, r.x0, r.z1);
    if (eastOpen) { wall(r.x1, r.z0, r.x1, doorLo); wall(r.x1, doorHi, r.x1, r.z1); } else wall(r.x1, r.z0, r.x1, r.z1);
    // Pillars, wall torches (that really light the room), cobwebs, bones and rubble: an old-school dungeon
    for (const [px, pz] of [[r.x0 + 3, r.z0 + 3], [r.x1 - 3, r.z0 + 3], [r.x0 + 3, r.z1 - 3], [r.x1 - 3, r.z1 - 3]]) {
      Bd.box(1.7, 0.5, 1.7, mixHex(t.wall2, '#000000', 0.25), px, fy + 0.25, pz);
      Bd.cyl(0.8, 0.95, WALL_H + 1, 8, t.wall2, px, fy + (WALL_H + 1) / 2, pz);
      Bd.box(1.5, 0.35, 1.5, mixHex(t.wall2, '#ffffff', 0.08), px, fy + WALL_H + 0.7, pz);
      WB.blockCircle(px, pz, 1.1);
    }
    function torch(tx, tz, side) {   // side: +1 = torch on the north wall (faces south), -1 = south wall
      Bd.box(0.12, 0.12, 0.5, '#2a2622', tx, fy + 3.6, tz + side * 0.2);                        // iron bracket
      Bd.box(0.14, 0.7, 0.14, '#5e3e22', tx, fy + 3.85, tz + side * 0.45);                       // the torch
      Bd.add(coneGeo(0.17, 0.5, 6), d.id === 'abyssal' ? '#c060ff' : d.id === 'frostfang' ? '#9fe8ff' : '#ffb040', tx, fy + 4.4, tz + side * 0.45, 0, 0, 0, 1, 1, 1, 'glow', 0);
      LAMPS.push([d.id, tx, fy + 4.5, tz + side * 1.4, d.id === 'abyssal' ? 0xb050ff : d.id === 'frostfang' ? 0x9fe8ff : 0xffa040]);
    }
    for (let k = 0; k < 4; k++) { const tx = r.x0 + (k + 0.5) * (r.x1 - r.x0) / 4; torch(tx, r.z0 + WALL_T / 2 + 0.05, 1); torch(tx, r.z1 - WALL_T / 2 - 0.05, -1); }
    const H = (k) => hsh(r.x0 + k * 3.1, r.z0 + k * 1.7);
    // cobwebs strung across the corners
    for (const [cxw, czw, ry] of [[r.x0 + 1.2, r.z0 + 1.2, Math.PI / 4], [r.x1 - 1.2, r.z0 + 1.2, -Math.PI / 4], [r.x0 + 1.2, r.z1 - 1.2, -Math.PI / 4], [r.x1 - 1.2, r.z1 - 1.2, Math.PI / 4]]) {
      if (H(cxw) < 0.35) continue;
      for (let k = 0; k < 3; k++) Bd.boxR(2.4 - k * 0.5, 0.03, 0.03, '#d8d8d0', cxw, fy + 5.2 + k * 0.45, czw, 0, ry, 0.15 * (k - 1));
      Bd.boxR(0.03, 1.6, 0.03, '#d8d8d0', cxw, fy + 5.6, czw, 0.4, ry, 0);
    }
    // bones, skulls and fallen stones along the walls
    for (let k = 0; k < 9; k++) {
      const hx = H(k + 10), hz = H(k + 30), ax = r.x0 + 2 + hx * (r.x1 - r.x0 - 4), az = (k % 2 ? r.z0 + 1.6 + hz * 1.5 : r.z1 - 1.6 - hz * 1.5);
      if (Math.abs(az - d.oz) < CW) continue;
      if (k % 3 === 0) { Bd.box(0.7, 0.08, 0.1, '#e8e0c8', ax, fy + 0.05, az, hx * 6); Bd.box(0.6, 0.08, 0.1, '#e0d8c0', ax + 0.2, fy + 0.05, az + 0.15, hz * 6); Bd.add(sphGeo(0.17, 6, 5), '#ece4cc', ax - 0.3, fy + 0.15, az - 0.1, 0, 0, 0, 1, 0.9, 1.1); }
      else if (k % 3 === 1) { for (let q = 0; q < 3; q++) Bd.add(sphGeo(0.28 - q * 0.06, 5, 4), mixHex(t.wall, '#000000', 0.15 * q), ax + q * 0.35, fy + 0.15, az + (q % 2) * 0.3, 0, q, 0, 1, 0.7, 1); }
      else { Bd.add(sphGeo(0.14, 6, 5), '#ece4cc', ax, fy + 0.13, az, 0, hx * 6, 0); Bd.box(0.08, 0.06, 0.12, '#1a1a1a', ax + 0.08, fy + 0.15, az + 0.1); }
    }
    if (d.id === 'frostfang') {
      for (let k = 0; k < 7; k++) {
        const ax = r.x0 + 2 + ((k * 37) % 100) / 100 * (r.x1 - r.x0 - 4), az = (k % 2 ? r.z0 + 1.8 : r.z1 - 1.8);
        Bd.add(coneGeo(1, 1, 5), t.accent, ax, fy + 1.2, az, 0.15 * (k % 3 - 1), k, 0, 0.5, 2.6, 0.5, 'glow', 0);
        Bd.add(coneGeo(1, 1, 5), '#e8f8ff', ax, fy + WALL_H - 0.6, (k % 2 ? r.z0 + 0.8 : r.z1 - 0.8), Math.PI, 0, 0, 0.3, 1.6, 0.3);
      }
    } else {
      for (let k = 0; k < 5; k++) {   // candles on the floor in the corners of the room
        const ax = r.x0 + 2 + ((k * 41) % 100) / 100 * (r.x1 - r.x0 - 4), az = (k % 2 ? r.z0 + 1.6 : r.z1 - 1.6);
        Bd.box(0.16, 0.45, 0.16, '#f0e8d0', ax, fy + 0.22, az);
        Bd.box(0.1, 0.16, 0.1, d.id === 'abyssal' ? '#d08aff' : '#ffb060', ax, fy + 0.55, az, 0, 'glow', 0);
      }
    }
    const rr = d.rooms[i];
    if (rr.boss) {
      Bd.add(new THREE.RingGeometry(8, 9, 40), t.glow, (r.x0 + r.x1) / 2, fy + 0.03, d.oz, -Math.PI / 2, 0, 0, 1, 1, 1, 'lava', 0);
      Bd.add(new THREE.RingGeometry(3.5, 4, 24), t.accent, (r.x0 + r.x1) / 2, fy + 0.03, d.oz, -Math.PI / 2, 0, 0, 1, 1, 1, 'lava', 0);
    }
    // Corridor (with its gate at the start)
    if (rr.corridor) {
      const c = rr.corridor;
      floorRect(c, 1);
      wall(c.x0, c.z0, c.x1, c.z0);
      wall(c.x0, c.z1, c.x1, c.z1);
      const gx = d.dir === 1 ? c.x0 + 1.2 : c.x1 - 1.2;
      const gate = new THREE.Group();
      gate.position.set(gx, fy, d.oz);
      for (let b = 0; b < 7; b++) { const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 6, 6), mat('#2a2a30')); bar.position.set(0, 3, -2.4 + b * 0.8); gate.add(bar); }
      for (const yy of [1.2, 4.8]) { const cross = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 5.6), mat('#2a2a30')); cross.position.y = yy; gate.add(cross); }
      const rune = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.9, 0.9), new THREE.MeshBasicMaterial({ color: new THREE.Color(t.glow) }));
      rune.position.y = 3;
      rune.rotation.x = Math.PI / 4;
      gate.add(rune);
      gate.visible = false;
      WB.scene.add(gate);
      d.gates.push({ room: i, mesh: gate, rect: { x0: gx - 0.8, x1: gx + 0.8, z0: c.z0, z1: c.z1 }, open: false, y: 0 });
    }
  });
  d.meshes = Bd.build(WB.scene, WB.W.materials, false);
  for (const m of d.meshes) m.visible = false;
  for (const g of d.gates) WB.blockRect(g.rect.x0, g.rect.z0, g.rect.x1, g.rect.z1);
  // Monsters
  d.quotas = d.rooms.map(() => 0);
  d.rooms.forEach((r, i) => {
    const rc = d.roomRects[i];
    const cx = (rc.x0 + rc.x1) / 2;
    if (r.boss) {
      ENEMY_SPAWNS.push({ type: r.boss, x: cx + d.dir * 4, z: d.oz, dg: d.id, room: i });
      d.quotas[i] = 1;
      return;
    }
    let n = 0;
    for (const [type, count] of r.mobs) {
      for (let k = 0; k < count; k++) {
        const a = (n / 5) * Math.PI * 2, rad = 4 + (n % 2) * 3;
        ENEMY_SPAWNS.push({ type, x: cx + d.dir * 2 + Math.sin(a) * rad, z: d.oz + Math.cos(a) * rad, dg: d.id, room: i });
        n++;
      }
    }
    d.quotas[i] = n;
  });
  // side chambers: their own monsters (not needed to open the gates) and a chest
  for (const sr of d.sideRooms || []) {
    const c = sr.rect, mx = (c.x0 + c.x1) / 2, mz = (c.z0 + c.z1) / 2; let n = 0;
    for (const [type, count] of sr.mobs) for (let k = 0; k < count; k++) { ENEMY_SPAWNS.push({ type, x: mx - 5 + (n % 4) * 3.3, z: mz + (n % 2 ? 2 : -2), dg: d.id, room: -1 }); n++; }
  }
  for (const ch of d.chests || []) {
    const ent = { kind: 'object', name: 'Old chest', pos: new THREE.Vector3(ch.x, FLOOR_Y, ch.z), radius: 0.9, hitR: 1.2, height: 1.1, range: 2.2,
      options: () => [{ label: 'Search', target: 'Old chest', color: '#00ffff', fn: () => searchChest(d, ch) }, { label: 'Examine', target: 'Old chest', color: '#00ffff', instant: true, fn: () => log('A heavy old chest, half buried in dust.') }] };
    WB.registerEntity(ent);
  }
  // Start point, portals, zone
  const first = d.roomRects[0], last = d.roomRects[d.roomRects.length - 1];
  const entryX = d.dir === 1 ? first.x0 + 2.5 : first.x1 - 2.5;
  d.start = { x: entryX, z: d.oz };
  portal(d, entryX, d.oz - 6, 'Leave');
  portal(d, (last.x0 + last.x1) / 2 + d.dir * 12, d.oz + 10, 'Leave');
  const zx0 = Math.min(...d.roomRects.map((r) => r.x0)) - 2, zx1 = Math.max(...d.roomRects.map((r) => r.x1)) + 2;
  const zw = Math.max(...d.rooms.map((r) => r.W)) / 2 + 2;
  const zz0 = Math.min(d.oz - zw, ...(d.sideRooms || []).map((q) => q.rect.z0 - 2)), zz1 = Math.max(d.oz + zw, ...(d.sideRooms || []).map((q) => q.rect.z1 + 2));
  DUNGEON_ZONES.push({ id: d.id, name: d.name, dark: 0.6, x0: zx0, x1: zx1, z0: zz0, z1: zz1 });
  MAP_LABELS.push({ name: `${d.name} (Dungeon)`, x: (zx0 + zx1) / 2, z: d.oz - zw - 6, t: 'danger', min: 0 });
  // Entrance in the open world
  entrance(d);
}

function portal(d, x, z, label) {
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.22, 8, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(d.theme.glow) }));
  ring.position.set(x, FLOOR_Y + 1.8, z);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.25, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(d.theme.accent), transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }));
  ring.add(disc);
  ring.visible = false;
  WB.scene.add(ring);
  d.meshes.push(ring);
  (d.portals = d.portals || []).push(ring);
  WB.registerEntity({
    kind: 'object', name: 'Exit portal', pos: new THREE.Vector3(x, FLOOR_Y, z), radius: 1, hitR: 1.6, height: 3.4, range: 2.4,
    options: () => [{ label, target: 'Exit portal', color: '#00ffff', fn: () => leave(d) }],
  });
}

function entrance(d) {
  const e = d.entrance;
  const y = heightAt(e.x, e.z);
  const B = WB.B;
  if (d.id === 'frostfang') {
    B.box(6, 6, 1.2, '#4a6a80', e.x + 1.6, y + 3, e.z);
    B.box(4, 4.4, 1.4, '#05080c', e.x + 1.5, y + 2.2, e.z);
    for (let i = 0; i < 5; i++) B.add(coneGeo(1, 1, 5), '#bfe8ff', e.x + 1.2, y + 5.2, e.z - 2 + i, Math.PI, 0, 0, 0.25, 1.2, 0.25, 'glow', 0);
    WB.blockRect(e.x + 0.9, e.z - 3, e.x + 2.3, e.z + 3);
  } else {
    B.box(4, 0.2, 3, '#05030a', e.x, y + 0.12, e.z);
    for (let i = 0; i < 4; i++) B.box(4, 0.25, 0.6, '#3a2e4a', e.x, y + 0.05 - i * 0.2, e.z - 1.2 + i * 0.6);
    B.box(4.4, 0.15, 0.15, d.theme.glow, e.x, y + 0.25, e.z - 1.55, 0, 'glow', 0);
    B.box(4.4, 0.15, 0.15, d.theme.glow, e.x, y + 0.25, e.z + 1.55, 0, 'glow', 0);
  }
  WB.registerEntity({
    kind: 'object', name: e.label, pos: new THREE.Vector3(e.x, y, e.z), radius: 1.4, hitR: 2, height: 3, range: 3, minimap: d.theme.glow,
    options: () => [
      { label: 'Enter', target: d.name, color: '#ff8040', fn: () => enter(d) },
      { label: 'Examine', target: d.name, color: '#ff8040', instant: true, fn: () => log(`${d.name}: a deadly dungeon. Requires Combat level ${d.minCb} and a ${d.key === 'frozen_key' ? 'Frozen' : 'Abyssal'} key. Its master may drop a complete outfit.`) },
    ],
  });
  MAP_LABELS.push({ name: e.label, x: e.x, z: e.z - 6, t: 'danger', min: 1.2 });
}

// ---------------------------------------------------------------------------
// Runs: enter, chamber gates, boss, leave
// ---------------------------------------------------------------------------
function enter(d) {
  const p = G.player;
  if (!p || p.dead) return;
  if (combatLevel() < d.minCb) { Audio.error(); log(`You need a Combat level of ${d.minCb} to brave ${d.name}.`, { color: '#ff6060' }); return; }
  if (!hasItem(d.key)) { Audio.error(); log(d.keyHint, { color: '#ff9060' }); return; }
  removeItem(d.key, 1);
  runs[d.id] = { kills: d.rooms.map(() => 0), cleared: false };
  for (const g of d.gates) setGate(g, false, true);
  resetDungeonEnemies(d.id);
  Audio.teleport();
  if (G.fx) G.fx.levelUp(p.pos);
  p.teleport(d.start.x, d.start.z);
  log(`The key crumbles as you descend into ${d.name}. Clear each chamber to break its seal.`, { color: '#ffd24a' });
  toast(d.name);
}
function leave(d) {
  const p = G.player;
  if (!p) return;
  const e = d.entrance;
  let x = e.x + (d.id === 'frostfang' ? 4.5 : 0), z = e.z + (d.id === 'frostfang' ? 0 : -4);
  if (!isWalkable(x, z)) { for (let r = 1; r < 10 && !isWalkable(x, z); r++) z += 1; }
  Audio.teleport();
  p.teleport(x, z);
  log(`You leave ${d.name}.`);
}
/** Side-chamber chests: one search per visit, a handful of loot fitting the dungeon. */
function searchChest(d, ch) {
  const run = runs[d.id];
  if (run && run.searched && run.searched.has(ch)) { log('The chest is empty.'); return; }
  if (run) (run.searched = run.searched || new Set()).add(ch);
  const coins = 800 + Math.floor(Math.random() * 2400) * (d.id === 'abyssal' ? 2 : 1);
  addItem('coins', coins);
  const extras = d.id === 'abyssal' ? [['death_rune', 25], ['law_rune', 15], ['rune_arrow', 40], ['shark', 3]] : [['chaos_rune', 40], ['nature_rune', 15], ['adamant_arrow', 50], ['lobster', 4]];
  const [id, n] = extras[Math.floor(Math.random() * extras.length)];
  addItem(id, n);
  log(`You search the chest and find ${coins} coins and ${n} x ${id.replace(/_/g, ' ')}.`, { color: '#ffd24a' });
}
function setGate(g, open, instant) {
  g.open = open;
  if (open) WB.setRect(g.rect.x0, g.rect.z0, g.rect.x1, g.rect.z1, 1);
  else WB.blockRect(g.rect.x0, g.rect.z0, g.rect.x1, g.rect.z1);
  if (instant) { g.y = open ? -7 : 0; g.mesh.position.y = FLOOR_Y + g.y; }
}
Bus.on('enemyKilled', (e) => {
  if (!e.dg) return;
  const d = DUNGEONS.find((x) => x.id === e.dg);
  const run = runs[e.dg];
  if (!d || !run || e.room === undefined || e.room < 0) return;   // side-chamber monsters do not hold the gates shut
  run.kills[e.room]++;
  const quota = d.quotas[e.room];
  const left = quota - run.kills[e.room];
  if (d.rooms[e.room].boss) {
    if (!run.cleared) {
      run.cleared = true;
      Audio.questComplete();
      if (G.fx && G.player) G.fx.levelUp(G.player.pos);
      log(`You have conquered ${d.name}! Claim your loot, then step through the exit portal.`, { color: '#ffd24a' });
      toast(`${d.name} conquered!`);
    }
    return;
  }
  if (left > 0) { log(`${left} more to slay before the seal breaks.`, { color: '#ffb060' }); return; }
  const g = d.gates.find((x) => x.room === e.room);
  if (g && !g.open) {
    setGate(g, true, false);
    Audio.furnace();
    log(e.room === d.rooms.length - 2 ? 'The final seal shatters. Something enormous stirs ahead...' : 'The chamber is clear — the gate grinds open!', { color: '#9fe0ff' });
  }
});

function toast(text) {
  const t = document.getElementById('region-toast');
  if (!t || G.settings.areaToast === false) return;
  t.textContent = text;
  t.classList.remove('hidden');
  t.style.animation = 'none';
  void t.offsetWidth;
  t.style.animation = '';
}

// ---------------------------------------------------------------------------
// Per-frame
// ---------------------------------------------------------------------------
let lampT = 0, litFor = null;
export function updateDungeons(dt, px, pz) {
  const reg = regionAt(px, pz);
  const here = reg.dungeon ? DUNGEONS.find((d) => d.id === reg.dungeonId) : null;
  // flickering torchlight: the six nearest wall torches are real lights while you are inside a dungeon
  if (here !== litFor) {
    litFor = here;
    if (here) { if (!DG_LIGHTS.length) for (let i = 0; i < 6; i++) DG_LIGHTS.push(new THREE.PointLight(0xffa040, 0, 18, 1.6)); for (const l of DG_LIGHTS) WB.scene.add(l); lampT = 0; }
    else for (const l of DG_LIGHTS) { l.intensity = 0; WB.scene.remove(l); }
  }
  if (here) {
    lampT -= dt;
    if (lampT <= 0) {
      lampT = 0.3;
      const near = LAMPS.filter((l) => l[0] === here.id).map((l) => [(l[1] - px) ** 2 + (l[3] - pz) ** 2, l]).sort((a, b) => a[0] - b[0]).slice(0, DG_LIGHTS.length);
      DG_LIGHTS.forEach((pl, i) => { const n = near[i]; if (n) { pl.position.set(n[1][1], n[1][2], n[1][3]); pl.color.setHex(n[1][4]); pl.userData.base = 9; } else pl.userData.base = 0; });
    }
    DG_LIGHTS.forEach((pl, i) => { pl.intensity = (pl.userData.base || 0) * (0.85 + 0.15 * Math.sin(G.time * 11 + i * 2.1) * Math.sin(G.time * 7.3 + i)); });
  }
  for (const d of DUNGEONS) {
    const inside = reg.dungeon && reg.dungeonId === d.id;
    if (d._inside !== inside) {
      d._inside = inside;
      for (const m of d.meshes) m.visible = inside;
      for (const g of d.gates) g.mesh.visible = inside;
    }
    if (!inside) continue;
    for (const g of d.gates) {
      const target = g.open ? -7 : 0;
      if (g.y !== target) { g.y += Math.sign(target - g.y) * Math.min(Math.abs(target - g.y), dt * 3); g.mesh.position.y = FLOOR_Y + g.y; }
    }
    for (const r of d.portals || []) r.rotation.z += dt * 0.8;
    fxT += dt;
    if (G.fx && fxT > 0.1) {
      fxT = 0;
      G.fx.burst(px + (Math.random() - 0.5) * 24, FLOOR_Y + 0.5 + Math.random() * 4, pz + (Math.random() - 0.5) * 24, { count: 1, color: d.theme.particle, speed: 0.2, up: 0.2, life: 3, size: 0.18, gravity: d.id === 'frostfang' ? 0.25 : -0.05 });
    }
  }
}
