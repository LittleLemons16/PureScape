// ============================================================================
// PureScape — realms.js
// The far kingdoms around Lumhaven: towns, landmarks, resources, monsters,
// waystone fast-travel and per-region ambience. Built once at load time;
// terrain and scenery for these lands stream in from world.js.
// ============================================================================
import * as THREE from 'three';
import { G, log, dist2d, Bus, escapeHtml } from './config.js';
import { Audio } from './audio.js';
import { openBank, openShop, openModal, closeModal } from './inventory.js';
import { openFurnace, openAnvil } from './gathering.js';
import { prayAtAltar } from './combat.js';
import { mat, boxGeo, cylGeo, coneGeo, sphGeo } from './player.js';
import { WB, ENEMY_SPAWNS, heightAt, isWalkable, waterLevelAt, regionAt, OASIS_POND, FROZEN_LAKE, WATER_LEVEL, CITY_SITES } from './world.js';
import { saveSoon } from './save.js';
import { buildDungeons, updateDungeons } from './dungeon.js';
import { buildDeepMine, updateDeepMine } from './deepmine.js';
import { buildEssenceMine, updateEssenceMine } from './essmine.js';
import { buildExtras, updateLazyNpcs } from './extras.js';

const spinners = [];   // { obj, axis: 'x'|'y'|'z', speed, bob }
let B;                 // static scenery batcher from world.js
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Nudge (x, z) to the nearest walkable spot (so nothing spawns inside a rock or cliff). */
function spot(x, z, maxR = 10) {
  if (isWalkable(x, z)) return [x, z];
  for (let r = 1; r <= maxR; r++) for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    const nx = x + Math.sin(a) * r, nz = z + Math.cos(a) * r;
    if (isWalkable(nx, nz)) return [nx, nz];
  }
  return [x, z];
}
const spawn = (type, list) => { for (const [x, z] of list) ENEMY_SPAWNS.push({ type, x, z }); };
function trees(type, list) { for (const [x, z] of list) { const [sx, sz] = spot(x, z); WB.addTree(type, sx, sz); } }
function rocks(type, list) { for (const [x, z] of list) { const [sx, sz] = spot(x, z); WB.addRock(type, sx, sz); } }
function npc(id, name, x, z, look, opts = {}) { const [sx, sz] = spot(x, z, 6); return WB.addNPC(id, name, sx, sz, look, opts); }
export function addSpinner(obj, axis, speed, bob = 0) { spinners.push({ obj, axis, speed, bob, y0: obj.position.y, ph: Math.random() * 6 }); }

// ---------------------------------------------------------------------------
// Reusable structures
// ---------------------------------------------------------------------------
function bankBooth(x, z, face = 'e') {
  const y = heightAt(x, z);
  const alongZ = face === 'e' || face === 'w';
  const w = alongZ ? 1.6 : 6, d = alongZ ? 6 : 1.6;
  B.box(w, 1.15, d, '#6a4a2a', x, y + 0.58, z);
  B.box(w + 0.2, 0.1, d + 0.2, '#8a6a3a', x, y + 1.2, z);
  B.box(alongZ ? 2.6 : 6.8, 0.2, alongZ ? 6.8 : 2.6, '#2e4a7a', x, y + 3.25, z);
  for (const s of [-1, 1]) B.box(0.25, 3.2, 0.25, '#4e3420', x + (alongZ ? 0 : s * 2.9), y + 1.6, z + (alongZ ? s * 2.9 : 0));
  WB.blockRect(x - w / 2, z - d / 2, x + w / 2, z + d / 2);
  const off = { e: [1.7, 0], w: [-1.7, 0], n: [0, -1.7], s: [0, 1.7] }[face];
  WB.registerEntity({
    kind: 'object', name: 'Bank booth', pos: V(x + off[0], y, z + off[1]), radius: 1.2, hitR: 1.6, height: 2.2, range: 2.4,
    options: () => [
      { label: 'Bank', target: 'Bank booth', color: '#00ffff', fn: () => openBank() },
      { label: 'Examine', target: 'Bank booth', color: '#00ffff', instant: true, fn: () => log('Your bank is shared across every booth in the realm.') },
    ],
  });
}
function stall(x, z, colors = ['#b03030', '#e8e0d0']) {
  const y = heightAt(x, z);
  B.box(3.6, 1.1, 1.4, '#7a5a32', x, y + 0.55, z);
  for (const s of [-1, 1]) for (const t of [-1, 1]) B.box(0.18, 2.8, 0.18, '#4e3420', x + s * 1.7, y + 1.4, z + t * 0.6);
  for (let i = 0; i < 4; i++) B.box(0.95, 0.15, 2.2, colors[i % 2], x - 1.4 + i * 0.95, y + 2.85, z);
  for (let i = 0; i < 4; i++) B.box(0.4, 0.3, 0.4, ['#d0702a', '#d0b040', '#6a9a3a', '#a04ab0'][i], x - 1.2 + i * 0.8, y + 1.25, z);
  WB.blockRect(x - 1.8, z - 0.7, x + 1.8, z + 0.7);
}
function forge(x, z) {
  const y = heightAt(x, z);
  B.box(2.4, 2.4, 2.0, '#5a5048', x, y + 1.2, z);
  B.box(1.2, 0.9, 0.1, '#ff6a10', x, y + 0.9, z + 1.02, 0, 'lava', 0);
  B.box(1.0, 4.5, 1.0, '#4a4440', x, y + 4.4, z - 0.4);
  WB.blockRect(x - 1.2, z - 1.0, x + 1.2, z + 1.0);
  WB.registerEntity({
    kind: 'object', name: 'Furnace', pos: V(x, y, z + 1.6), radius: 1.2, hitR: 1.5, height: 2.4, range: 2.3,
    options: () => [{ label: 'Smelt', target: 'Furnace', color: '#00ffff', fn: () => openFurnace() }],
  });
  const ax = x - 4, az = z + 2;
  B.box(0.7, 0.6, 0.7, '#4a3a2a', ax, y + 0.3, az);
  B.box(0.5, 0.35, 1.3, '#3a3a40', ax, y + 0.78, az);
  WB.blockRect(ax - 0.4, az - 0.7, ax + 0.4, az + 0.7);
  WB.registerEntity({
    kind: 'object', name: 'Anvil', pos: V(ax, y, az), radius: 0.8, hitR: 1.2, height: 1.2, range: 2.0,
    options: () => [{ label: 'Smith', target: 'Anvil', color: '#00ffff', fn: () => openAnvil() }],
  });
}
function altar(x, z) {
  const y = heightAt(x, z);
  B.box(3, 1.1, 1.3, '#d8d4cc', x, y + 0.55, z);
  B.box(3.1, 0.06, 1.4, '#f0f0f0', x, y + 1.13, z);
  B.box(0.12, 0.5, 0.12, '#fff8e0', x - 1.1, y + 1.4, z, 0, 'glow', 0);
  B.box(0.12, 0.5, 0.12, '#fff8e0', x + 1.1, y + 1.4, z, 0, 'glow', 0);
  WB.blockRect(x - 1.5, z - 0.6, x + 1.5, z + 0.6);
  WB.registerEntity({
    kind: 'object', name: 'Altar', pos: V(x, y, z - 1.1), radius: 1.2, hitR: 1.6, height: 1.8, range: 2.2,
    options: () => [{ label: 'Pray-at', target: 'Altar', color: '#00ffff', fn: () => prayAtAltar() }],
  });
}
function walls(cx, cz, half, color = '#8f8a80', gate = 4) {
  const y = heightAt(cx, cz), H = 6, th = 1.6;
  const seg = (ax, az, bx, bz) => {
    const horiz = az === bz;
    const L = horiz ? Math.abs(bx - ax) : Math.abs(bz - az);
    if (horiz) B.box(L, H, th, color, (ax + bx) / 2, y + H / 2, az, 0, 'solid', 0.05);
    else B.box(th, H, L, color, ax, y + H / 2, (az + bz) / 2, 0, 'solid', 0.05);
    const n = Math.floor(L / 2);
    for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; B.box(horiz ? 0.9 : th + 0.1, 0.8, horiz ? th + 0.1 : 0.9, '#77726a', ax + (bx - ax) * t, y + H + 0.4, az + (bz - az) * t); }
    WB.blockSeg(ax, az, bx, bz, th + 0.4);
    WB.W.wallsMap.push([ax, az, bx, bz]);
  };
  const x0 = cx - half, x1 = cx + half, z0 = cz - half, z1 = cz + half;
  seg(x0, z0, cx - gate, z0); seg(cx + gate, z0, x1, z0);
  seg(x0, z1, cx - gate, z1); seg(cx + gate, z1, x1, z1);
  seg(x0, z0, x0, cz - gate); seg(x0, cz + gate, x0, z1);
  seg(x1, z0, x1, cz - gate); seg(x1, cz + gate, x1, z1);
  for (const [tx, tz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) {
    B.cyl(3.3, 3.6, 10, 10, color, tx, y + 5, tz);
    B.cone(4, 4.4, 10, '#7a3a2a', tx, y + 12.2, tz);
    B.box(1.4, 0.8, 0.06, '#d4a017', tx + 0.8, y + 15.6, tz);
    B.box(0.12, 2.4, 0.12, '#3a3a3a', tx, y + 15.2, tz);
    WB.blockCircle(tx, tz, 3.7);
  }
  for (const [gx, gz, horiz] of [[cx, z0, true], [cx, z1, true], [x0, cz, false], [x1, cz, false]]) {
    for (const s of [-1, 1]) {
      const tx = horiz ? gx + s * (gate + 1.4) : gx, tz = horiz ? gz : gz + s * (gate + 1.4);
      B.cyl(2, 2.2, 8.5, 8, color, tx, y + 4.25, tz);
      B.cone(2.6, 2.8, 8, '#7a3a2a', tx, y + 9.9, tz);
      WB.blockCircle(tx, tz, 2.2);
    }
    if (horiz) B.box(gate * 2, 1.4, th + 0.2, '#77726a', gx, y + 5.4, gz); else B.box(th + 0.2, 1.4, gate * 2, '#77726a', gx, y + 5.4, gz);
  }
}
function boat(x, z, len = 7, sail = '#f0ece0') {
  const y = WATER_LEVEL;
  B.box(len, 1.0, 2.4, '#6a4a2a', x, y + 0.1, z);
  B.box(len - 1, 0.25, 2.0, '#9a7a4a', x, y + 0.65, z);
  B.add(coneGeo(1.2, 2.2, 4), '#6a4a2a', x + len / 2 + 0.8, y + 0.1, z, 0, Math.PI / 4, -Math.PI / 2, 1, 1, 1);
  B.cyl(0.12, 0.14, 7, 6, '#5a3a1a', x - 0.5, y + 4, z);
  B.box(0.08, 4.4, 3.2, sail, x - 0.3, y + 4.6, z);
  B.box(0.15, 0.15, 3.4, '#5a3a1a', x - 0.5, y + 6.9, z);
}
function waystoneModel(x, z) {
  const y = heightAt(x, z);
  B.box(2.4, 0.4, 2.4, '#5a5a62', x, y + 0.2, z);
  B.add(coneGeo(0.9, 4.2, 4), '#4a4a58', x, y + 2.4, z, 0, Math.PI / 4, 0);
  for (let i = 0; i < 3; i++) B.box(1.0 - i * 0.18, 0.12, 1.0 - i * 0.18, '#7fd0ff', x, y + 1.1 + i * 0.9, z, Math.PI / 4, 'glow', 0);
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.45), new THREE.MeshBasicMaterial({ color: 0x9fe8ff }));
  gem.position.set(x, y + 5.2, z);
  WB.scene.add(gem);
  addSpinner(gem, 'y', 1.6, 0.25);
  WB.blockCircle(x, z, 1.2);
  return y;
}

// ---------------------------------------------------------------------------
// Waystones (fast travel)
// ---------------------------------------------------------------------------
export const WAYSTONES = [];
function waystone(id, name, x, z) {
  const y = waystoneModel(x, z);
  const [sx, sz] = spot(x + 2.4, z + 1.2, 6);
  const ws = { id, name, x, z, sx, sz };
  WAYSTONES.push(ws);
  WB.registerEntity({
    kind: 'object', name: `${name} Waystone`, pos: V(x, y, z), radius: 1.2, hitR: 1.6, height: 5, range: 2.6, minimap: '#7fd0ff',
    options: () => [
      { label: attuned(id) ? 'Travel' : 'Attune', target: `${name} Waystone`, color: '#00ffff', fn: () => useWaystone(ws) },
      { label: 'Examine', target: 'Waystone', color: '#00ffff', instant: true, fn: () => log('An ancient waystone. Attune to it, then travel between any waystones you have attuned.') },
    ],
  });
}
const attuned = (id) => !!G.waystones && G.waystones.has(id);
function useWaystone(ws) {
  if (!G.waystones) G.waystones = new Set(['lumhaven']);
  if (!attuned(ws.id)) {
    G.waystones.add(ws.id);
    Audio.pray();
    if (G.fx && G.player) G.fx.levelUp(G.player.pos);
    log(`You attune to the ${ws.name} Waystone. You can now travel here from any waystone.`, { color: '#9fe0ff' });
    saveSoon('waystone');
  }
  openTravel(ws);
}
function openTravel(from) {
  openModal('Waystone Travel', (body) => {
    const list = WAYSTONES.filter((w) => w.id !== from.id);
    body.innerHTML = `<p class="muted small">Attuned: ${WAYSTONES.filter((w) => attuned(w.id)).length} / ${WAYSTONES.length}. Find more waystones in towns across the realm.</p>
      <div class="ws-list">${list.map((w) => `<button class="btn ws-btn ${attuned(w.id) ? '' : 'locked'}" data-id="${w.id}" ${attuned(w.id) ? '' : 'disabled'}>${attuned(w.id) ? '✨' : '🔒'} ${escapeHtml(w.name)}</button>`).join('')}</div>`;
    body.querySelectorAll('.ws-btn[data-id]').forEach((b) => b.addEventListener('click', () => travelTo(WAYSTONES.find((w) => w.id === b.dataset.id))));
  }, { cls: 'small' });
}
function travelTo(ws) {
  const p = G.player;
  if (!p || !ws) return;
  if (G.time < p.inCombatUntil) { log('You can\'t use a waystone during combat.', { color: '#ff6060' }); Audio.error(); return; }
  closeModal();
  if (G.fx) G.fx.levelUp(p.pos);
  Audio.teleport();
  p.teleport(ws.sx, ws.sz);
  if (G.fx) G.fx.levelUp(p.pos);
  log(`The waystone carries you to ${ws.name}.`, { color: '#9fe0ff' });
}

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------
export function buildRealms() {
  B = WB.B;
  if (!G.waystones) G.waystones = new Set(['lumhaven']);
  waystone('lumhaven', 'Lumhaven', 5, -7);
  buildFrostspire();
  buildHighlands();
  buildGlimmerwood();
  buildHighmarch();
  buildSaltmere();
  buildDesert();
  buildSwamp();
  buildDuskhollow();
  buildCinder();
  buildWonders();
  buildDungeons();
  buildDeepMine();
  buildEssenceMine();
  buildExtras();
  for (const [x, z, , name] of CITY_SITES) waystone(name.toLowerCase(), name, x + 11, z);   // every walled city has a waystone in its square
}

function buildFrostspire() {
  // Hjalmar's Rest
  const cx = 40, cz = -560;
  const H = (x, z, door) => WB.building(x, z, 12, 7, 4, '#7a5a3a', '#4a3a30', door, { roofH: 5, trim: '#3a2a1a' });
  H(22, -575, 'e'); H(58, -575, 'w'); H(22, -543, 'e'); H(58, -543, 'w');
  forge(40, -590);
  bankBooth(48, -556, 'w');
  WB.addFireEntity(33, -566, false);
  waystone('hjalmar', 'Hjalmar\'s Rest', 47, -568);
  for (const [lx, lz] of [[32, -548], [48, -548], [32, -580], [48, -580]]) WB.lantern(lx, lz);
  // Longship on the ice
  B.box(14, 1.2, 3, '#5a3a1a', 40, heightAt(40, -605) + 0.6, -605);
  B.cyl(0.15, 0.18, 6, 6, '#4a2a10', 40, heightAt(40, -605) + 4, -605);
  B.box(0.08, 3.6, 5, '#b02a2a', 40.2, heightAt(40, -605) + 4.6, -605);
  WB.blockRect(33, -606.5, 47, -603.5);
  npc('jarl', 'Jarl Hjalmar', cx, -575, { tunic: '#3a5a8a', legs: '#4a3a28', hair: '#d8c890', beard: '#d8c890', gear: { cape: 'cape_of_valor' } }, { wander: 2 });
  npc('frostsmith', 'Brynja the Smith', 36, -586, { tunic: '#6a4a2a', legs: '#3a3a3a', hair: '#c0602a' }, { wander: 1 });
  npc('frontier', 'Ulf the Trader', 31, -556, { tunic: '#5a6a3a', legs: '#4a3a28', hair: '#8a6a3a', beard: '#8a6a3a' }, { wander: 1, extra: [{ label: 'Trade', fn: () => openShop('frontier') }] });
  // The Frozen Mirror: ice fishing
  for (const [x, z] of [[FROZEN_LAKE.x, FROZEN_LAKE.z], [FROZEN_LAKE.x + 14, FROZEN_LAKE.z - 8], [FROZEN_LAKE.x - 15, FROZEN_LAKE.z + 10]]) WB.addFishSpot('ice', x, z, heightAt(x, z) - 0.02);
  // Colossus Remains: a giant ribcage
  const ry = heightAt(150, -330);
  for (let i = 0; i < 9; i++) {
    const x = 128 + i * 4.2, R = 6.8 - Math.abs(i - 4) * 0.45;
    B.add(new THREE.TorusGeometry(R, 0.42, 5, 14, Math.PI), '#ece4cc', x, ry - 0.8, -330, 0, Math.PI / 2, 0);
    WB.blockCircle(x, -330 - R, 0.7); WB.blockCircle(x, -330 + R, 0.7);
  }
  B.boxR(38, 1.2, 1.2, '#e0d8c0', 145, ry + 0.2, -330, 0, 0, 0.04);
  B.box(6, 4.5, 5, '#ece4cc', 168, ry + 2, -330);
  B.box(1.2, 1.2, 0.3, '#1a1a1a', 170.9, ry + 2.8, -331.4); B.box(1.2, 1.2, 0.3, '#1a1a1a', 170.9, ry + 2.8, -328.6);
  B.add(coneGeo(0.6, 4, 5), '#e8e0cc', 166, ry + 5.5, -332.5, 0.5, 0, -0.3); B.add(coneGeo(0.6, 4, 5), '#e8e0cc', 166, ry + 5.5, -327.5, -0.5, 0, -0.3);
  WB.blockRect(165, -332.5, 171, -327.5);
  // Resources & monsters
  trees('yew', [[90, -610], [-30, -560], [120, -470]]);
  rocks('coal', [[70, -600], [78, -606], [64, -612]]);
  rocks('mithril', [[100, -640], [108, -646]]);
  rocks('adamant', [[-40, -650], [-32, -656]]);
  rocks('iron', [[20, -615], [12, -608]]);
  spawn('frost_wolf', [[80, -470], [100, -500], [70, -625], [-10, -605], [110, -440], [0, -400], [130, -560]]);
  spawn('ice_troll', [[150, -610], [175, -520], [-30, -700], [90, -705]]);
}

function buildHighlands() {
  const cx = 520, cz = -480, y = heightAt(cx, cz);
  // The Prism Spire
  const rings = [[6, 0, 8, '#6a6a8a'], [5.2, 8, 8, '#7a7aa0'], [4.4, 16, 7, '#8a8ab0'], [3.6, 23, 6, '#9a9ac0']];
  for (const [r, y0, h, c] of rings) B.cyl(r * 0.9, r, h, 10, c, cx, y + y0 + h / 2, cz);
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; B.box(0.5, 1.4, 0.2, '#bfe8ff', cx + Math.sin(a) * 5.9, y + 5, cz + Math.cos(a) * 5.9, a, 'glow', 0); B.box(0.5, 1.2, 0.2, '#bfe8ff', cx + Math.sin(a) * 4.4, y + 19, cz + Math.cos(a) * 4.4, a, 'glow', 0); }
  B.cone(4.4, 4, 10, '#4a4a7a', cx, y + 31, cz);
  WB.blockCircle(cx, cz, 6.2);
  WB.W.buildingsMap.push({ x0: cx - 6, z0: cz - 6, x1: cx + 6, z1: cz + 6, color: '#8a8ab0' });
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(2.2), new THREE.MeshBasicMaterial({ color: 0xb0f0ff }));
  crystal.position.set(cx, y + 37, cz);
  WB.scene.add(crystal);
  addSpinner(crystal, 'y', 0.6, 0.8);
  for (let i = 0; i < 3; i++) {
    const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.6), new THREE.MeshBasicMaterial({ color: [0xffa0ff, 0xa0ffd0, 0xfff0a0][i] }));
    shard.position.set(cx + Math.sin(i * 2.1) * 4, y + 35, cz + Math.cos(i * 2.1) * 4);
    WB.scene.add(shard);
    addSpinner(shard, 'orbit', 0.5 + i * 0.1, 0.5);
    shard.userData.orbit = { cx, cz, r: 4 + i * 0.5, a: i * 2.1 };
  }
  waystone('prism', 'The Prism Spire', cx + 10, cz + 12);
  // the singing bowl: grows crystal tools (dragon tool + crystal tool seed + 120 crystal shards)
  { const bx = cx - 6, bz = cz + 16, by = heightAt(bx, bz);
    B.cyl(1.2, 1.5, 0.6, 12, '#8a8ab0', bx, by + 0.3, bz); B.cyl(1.5, 1.1, 0.5, 12, '#bfe8ff', bx, by + 0.85, bz, 'glow', 0); B.blob(0.3, '#e8f8ff', bx, by + 1.25, bz, 1, 1, 1, 'glow');
    WB.blockCircle(bx, bz, 1.5);
    WB.registerEntity({ kind: 'object', name: 'Singing bowl', pos: new THREE.Vector3(bx, by, bz), radius: 1.3, hitR: 1.8, height: 1.4, range: 2.6,
      options: () => [{ label: 'Craft-crystal-tool', target: 'Singing bowl', color: '#00ffff', fn: () => import('./gathering.js').then((m) => m.openSingingBowl()) },
        { label: 'Examine', target: 'Singing bowl', color: '#00ffff', instant: true, fn: () => log('An elven bowl that hums. Crystal tools are grown here from a dragon tool, a crystal tool seed and 120 crystal shards.') }] }); }
  npc('archmage', 'Archmage Seraphine', cx - 8, cz + 10, { tunic: '#4a3a9a', legs: '#2a2a6a', hair: '#f0f0f0', gear: { head: 'wizard_hat', weapon: 'mystic_staff' } }, { wander: 2, extra: [{ label: 'Trade', fn: () => openShop('magic') }] });
  rocks('runite', [[500, -530], [545, -535]]);
  trees('elder', [[460, -400], [590, -410]]);
  trees('maple', [[420, -300], [600, -300]]);
  spawn('crystal_golem', [[480, -522], [560, -522], [470, -440], [572, -440], [520, -548]]);
}

function buildGlimmerwood() {
  const cx = 380, cz = -48, y = heightAt(cx, cz);
  // The Fae Circle: a ring of giant glowing mushrooms around glowing stones
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2, x = cx + Math.sin(a) * 15, z = cz + Math.cos(a) * 15, k = 2.2 + (i % 3) * 0.4;
    B.cyl(0.3 * k, 0.42 * k, 1.6 * k, 7, '#e8e0d0', x, y + 0.8 * k, z);
    B.add(cylGeo(0.25, 1, 0.55, 10), ['#4ae8d8', '#c06af0', '#f06aa8'][i % 3], x, y + 1.75 * k, z, 0, 0, 0, k * 1.3, k, k * 1.3, 'glow', 0);
    WB.blockCircle(x, z, 0.5 * k);
  }
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; B.add(coneGeo(0.6, 2.4, 5), '#9fffe8', cx + Math.sin(a) * 6, y + 1.2, cz + Math.cos(a) * 6, 0, a, 0, 1, 1, 1, 'glow', 0); WB.blockCircle(cx + Math.sin(a) * 6, cz + Math.cos(a) * 6, 0.6); }
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.8, 12, 10), new THREE.MeshBasicMaterial({ color: 0xc8fff0 }));
  orb.position.set(cx, y + 4, cz);
  WB.scene.add(orb);
  addSpinner(orb, 'y', 1, 0.6);
  npc('faequeen', 'Queen Elowen', cx, cz + 2.5, { tunic: '#7affd8', legs: '#5ad8b8', hair: '#f0e0ff', skin: '#e8f4ff' }, { wander: 1.5 });
  waystone('fae', 'The Fae Circle', cx + 12, cz + 20);
  trees('elder', [[420, -120], [335, 40], [300, -80]]);
  trees('maple', [[280, -140], [250, -100]]);
  trees('willow', [[230, 60], [260, 90]]);
  spawn('wisp', [[330, -110], [420, -100], [450, 30], [300, 40], [350, 70], [460, -60], [250, -40]]);
}

function buildHighmarch() {
  const cx = 420, cz = 420, y = heightAt(cx, cz);
  walls(cx, cz, 52, '#9a958a', 4);
  // The Iron Stag
  B.box(5, 2, 5, '#7a7670', cx, y + 1, cz);
  B.box(4, 0.4, 4, '#8a8680', cx, y + 2.2, cz);
  const sy = y + 2.4, st = '#5a6068', stD = '#4a5058';
  // a stick of length L whose BASE is at (bx, by, bz), tilted by rx (forward/back) and rz (sideways)
  const stick = (w, L, bx, by, bz, rx, rz, col = st) => {
    const dx = -Math.sin(rz), dy = Math.cos(rz) * Math.cos(rx), dz = Math.cos(rz) * Math.sin(rx);
    B.boxR(w, L, w, col, bx + dx * L / 2, by + dy * L / 2, bz + dz * L / 2, rx, 0, rz);
    return [bx + dx * L, by + dy * L, bz + dz * L];
  };
  B.box(1.4, 1.3, 3.0, st, cx, sy + 2.25, cz);                                                     // body
  B.box(1.2, 0.5, 0.6, stD, cx, sy + 2.0, cz - 1.6);                                               // rump
  for (const [lx, lz] of [[0.42, 1.15], [-0.42, 1.15], [0.42, -1.1], [-0.42, -1.1]]) B.box(0.32, 1.7, 0.32, st, cx + lx, sy + 0.85, cz + lz);
  const neckTop = stick(0.7, 1.7, cx, sy + 2.6, cz + 1.2, 0.55, 0);                              // neck, reaching up and forward
  const [hx, hy, hz] = neckTop;
  B.box(0.62, 0.62, 1.15, st, hx, hy + 0.1, hz + 0.35);                                           // head
  B.box(0.44, 0.4, 0.5, stD, hx, hy - 0.02, hz + 1.0);                                            // muzzle
  for (const s2 of [-1, 1]) {
    B.boxR(0.12, 0.45, 0.3, st, hx + s2 * 0.4, hy + 0.45, hz + 0.05, 0, 0, -s2 * 0.6);              // ears
    // antlers growing from the top of the head: a main beam out and back, with three tines turning upward
    const base = [hx + s2 * 0.18, hy + 0.38, hz + 0.15];
    const p1 = stick(0.14, 0.8, base[0], base[1], base[2], -0.25, -s2 * 0.55);
    const p2 = stick(0.13, 0.8, p1[0], p1[1], p1[2], -0.35, -s2 * 0.25);
    stick(0.11, 0.7, p2[0], p2[1], p2[2], -0.2, s2 * 0.15);
    stick(0.1, 0.55, p1[0], p1[1], p1[2], 0.45, -s2 * 0.1);
    stick(0.1, 0.5, p2[0], p2[1], p2[2], 0.5, -s2 * 0.35);
  }
  B.box(0.3, 0.5, 0.3, st, cx, sy + 2.6, cz - 1.7);                                                // tail
  WB.blockCircle(cx, cz, 3.2);
  // Houses in the four quarters, a cathedral and a market
  const house = (x, z, door, roof = '#7a3a2a') => WB.building(x, z, 9, 8, 4, '#c8b898', roof, door, { chimney: true });
  house(386, 388, 's'); house(404, 382, 's', '#4a5a7a');   // (the north-east quarter is the palace: see extras.js osrsLandmarks)
  house(386, 452, 'n', '#4a5a7a'); house(402, 458, 'n');
  WB.building(451, 452, 18, 14, 9, '#d8d0c0', '#4a4a6a', 'w', { roofH: 6, floor: '#9a9488' });
  B.box(4, 18, 4, '#d8d0c0', 459, y + 9, 446);
  B.cone(3.2, 6, 4, '#4a4a6a', 459, y + 21, 446, Math.PI / 4);
  B.box(0.3, 2, 0.3, '#d4a017', 459, y + 25, 446); B.box(1.2, 0.3, 0.3, '#d4a017', 459, y + 25.3, 446);
  altar(451, 456);
  bankBooth(404, 412, 'e');
  stall(438, 404); stall(446, 412, ['#2e6a3a', '#e8e0d0']);
  waystone('highmarch', 'Highmarch', 430, 436);
  for (const [lx, lz] of [[412, 412], [428, 412], [412, 428], [428, 428], [423.6, 380], [423.6, 460], [380, 423.6], [460, 423.6]]) WB.lantern(lx, lz, 3);
  npc('highmarch_mayor', 'Lord Aldric', 426, 424, { tunic: '#7a1a3a', legs: '#2a2a2a', hair: '#8a8a8a', beard: '#9a9a9a', gear: { cape: 'cape_of_valor' } }, { wander: 3 });
  npc('banker2', 'Banker Hollis', 402, 412, { tunic: '#2e4a7a', legs: '#2a2a2a', hair: '#3a2a1a' }, { wander: 0, extra: [{ label: 'Bank', fn: () => openBank() }], face: Math.PI / 2 });
  npc('merchant', 'Merchant Pell', 438, 402, { tunic: '#8a5a2a', legs: '#4a3a28', hair: '#c08a40' }, { wander: 0, extra: [{ label: 'Trade', fn: () => openShop('general') }] });
  npc('armourer', 'Armourer Gage', 446, 410, { tunic: '#5a5a5a', legs: '#3a3a3a', hair: '#1a1a1a', gear: { body: 'mithril_platebody', legs: 'mithril_platelegs' } }, { wander: 0, extra: [{ label: 'Trade', fn: () => openShop('armoury') }] });
  for (const [gx, gz] of [[420, 374], [420, 466], [374, 420], [466, 420]]) npc('guard', 'Highmarch Guard', gx, gz, { tunic: '#7a1a3a', legs: '#2a2a2a', gear: { head: 'steel_med_helm', body: 'steel_platebody', legs: 'steel_platelegs', weapon: 'steel_sword', shield: 'steel_kiteshield' } }, { wander: 1 });
  for (const [x, z] of [[410, 436], [428, 404], [398, 400]]) npc('citizen', 'Citizen', x, z, { tunic: ['#5a8a3a', '#8a3a5a', '#3a6a8a'][Math.floor(Math.random() * 3)], legs: '#4a3a28', hair: '#5a3a1a' }, { wander: 6 });
  // Verdant Vale farmland & windmill
  const wx = 330, wz = 520, wy = heightAt(wx, wz);
  B.cyl(2.2, 3, 9, 8, '#d8c8a0', wx, wy + 4.5, wz);
  B.cone(3.2, 3, 8, '#7a3a2a', wx, wy + 10.5, wz);
  WB.blockCircle(wx, wz, 3.1);
  const blades = new THREE.Group();
  blades.position.set(wx, wy + 8, wz + 3.2);
  for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(boxGeo(0.9, 7, 0.1), mat('#e8e0c8')); b.position.y = 3.5; const arm = new THREE.Group(); arm.rotation.z = i * Math.PI / 2; arm.add(b); blades.add(arm); }
  WB.scene.add(blades);
  addSpinner(blades, 'z', 0.8);
  npc('vale_farmer', 'Farmer Tamsin', wx + 6, wz - 4, { tunic: '#6a8a3a', legs: '#4a5a8a', hair: '#d8a050' }, { wander: 3 });
  trees('oak', [[300, 400], [270, 440], [500, 520], [520, 480], [280, 320]]);
  trees('tree', [[250, 300], [260, 350], [520, 330]]);
  trees('yew', [[300, 580]]);
  trees('maple', [[560, 500], [540, 545]]);
  spawn('cow', [[300, 600], [320, 610], [340, 600]]);
  spawn('chicken', [[495, 500], [505, 508], [512, 498]]);
}

function buildSaltmere() {
  const house = (x, z, door, roof = '#3a5a7a') => WB.building(x, z, 9, 7, 3.6, '#e8e0d0', roof, door, { chimney: true });
  house(596, 40, 'e'); house(596, 82, 'e', '#7a3a2a'); house(616, 28, 's'); house(618, 96, 'n', '#7a3a2a');
  WB.building(632, 42, 8, 6, 3.6, '#d0c8b8', '#2e4a7a', 'w');
  bankBooth(606, 62, 'e');
  WB.addFireEntity(622, 76, false);
  waystone('saltmere', 'Saltmere Harbor', 604, 50);
  // Piers into the Sapphire Sea
  for (const pz of [52, 72]) {
    const x0 = 640, x1 = 712, py = 0.45;
    for (let x = x0; x <= x1; x += 1) B.box(0.95, 0.18, 3.2, '#8a6038', x + 0.5, py - 0.09, pz, 0, 'solid', 0.12);
    for (let x = x0; x <= x1; x += 4) for (const s of [-1, 1]) B.box(0.3, 4, 0.3, '#4e3420', x, py - 1.6, pz + s * 1.5);
    WB.decks.push({ x0, x1: x1 + 1, z0: pz - 1.5, z1: pz + 1.5, y: py, m: 0.35 });
    WB.setDeckInside(x0, pz - 1.5, x1 + 1, pz + 1.5);
    WB.W.docks.push({ x0, x1, z0: pz - 1.5, z1: pz + 1.5 });
  }
  boat(690, 62, 9); boat(715, 92, 7, '#b02a2a'); boat(705, 32, 8, '#2e4a7a');
  WB.addFishSpot('deep', 715, 52); WB.addFishSpot('deep', 715, 72); WB.addFishSpot('cage', 700, 45);
  // Lighthouse with a sweeping beam
  const lx = 650, lz = 6, ly = heightAt(lx, lz);
  for (let i = 0; i < 5; i++) B.cyl(2.5 - i * 0.2, 2.6 - i * 0.2, 3.2, 10, i % 2 ? '#e8e8e8' : '#b02a2a', lx, ly + 1.6 + i * 3.2, lz);
  B.cyl(2.6, 2.6, 0.4, 12, '#3a3a3a', lx, ly + 16.2, lz);
  B.cyl(1.4, 1.4, 2.2, 10, '#fff2a0', lx, ly + 17.5, lz, 'glow', 0);
  B.cone(1.8, 1.8, 10, '#b02a2a', lx, ly + 19.5, lz);
  WB.blockCircle(lx, lz, 2.8);
  const beam = new THREE.Group();
  beam.position.set(lx, ly + 17.5, lz);
  const ray = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 4, 60, 10, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  ray.rotation.z = Math.PI / 2;
  ray.position.x = 31;
  beam.add(ray);
  WB.scene.add(beam);
  addSpinner(beam, 'y', 0.7);
  npc('harbormaster', 'Harbour Master Coralie', 626, 62, { tunic: '#2e4a7a', legs: '#1a1a2a', hair: '#8a4a1a', gear: { head: 'leather_cowl' } }, { wander: 1, extra: [{ label: 'Trade', fn: () => openShop('fishing') }] });
  npc('banker2', 'Banker Wren', 604, 62, { tunic: '#2e4a7a', legs: '#2a2a2a', hair: '#d8c890' }, { wander: 0, extra: [{ label: 'Bank', fn: () => openBank() }], face: Math.PI / 2 });
  npc('sailor', 'Sailor', 645, 62, { tunic: '#e8e8e8', legs: '#2e4a7a', hair: '#3a2a1a', beard: '#3a2a1a' }, { wander: 3 });
  // Smugglers' Cove
  const ccx = 628, ccz = 250;
  for (const [tx, tz] of [[620, 242], [636, 258], [618, 260]]) { B.cone(2.4, 2.6, 6, '#8a6a4a', tx, heightAt(tx, tz) + 1.3, tz); WB.blockCircle(tx, tz, 2); }
  for (let i = 0; i < 6; i++) { const x = ccx + 6 + (i % 3) * 1.2, z = ccz - 6 + Math.floor(i / 3) * 1.2; B.box(1, 1, 1, '#7a5a32', x, heightAt(x, z) + 0.5, z); }
  WB.blockRect(ccx + 5, ccz - 7, ccx + 9, ccz - 4);
  WB.addFireEntity(ccx, ccz, false);
  boat(672, 258, 8, '#1a1a1a');
  spawn('pirate', [[616, 248], [640, 245], [630, 262], [612, 236], [645, 268]]);
  // Shipwreck further north along the coast
  const sx = 692, sz = -260, sy = WATER_LEVEL - 0.6;
  B.boxR(10, 1.6, 3, '#4a3020', sx, sy, sz, 0.3, 0.4, 0.2);
  B.boxR(0.2, 7, 0.2, '#3a2010', sx - 1, sy + 3, sz, 0.5, 0, 0.6);
}

function buildDesert() {
  const cx = OASIS_POND.x, cz = OASIS_POND.z;
  const house = (a, door) => {
    const x = cx + Math.sin(a) * 32, z = cz + Math.cos(a) * 32;
    WB.building(x, z, 8, 8, 4, '#d8b888', '#c8a878', door, { flatRoof: true, dome: '#e8d8b8', trim: '#a88858' });
  };
  house(Math.PI / 2, 'w'); house(Math.PI / 2 - 0.95, 'n'); house(-Math.PI / 2 + 0.95, 'n'); house(-Math.PI / 2, 'e');
  stall(cx - 18, cz - 26, ['#c84a2a', '#e8d8a8']);
  bankBooth(cx + 18, cz - 26, 'n');
  waystone('qadir', 'Qadir Oasis', cx, cz + 28);
  for (const [lx, lz] of [[cx - 8, cz - 22], [cx + 8, cz - 22]]) WB.lantern(lx, lz);
  npc('oasis_merchant', 'Merchant Zahra', cx - 18, cz - 28.5, { tunic: '#c84a2a', legs: '#e8d8a8', hair: '#1a1a1a', skin: '#b07850' }, { wander: 0, extra: [{ label: 'Trade', fn: () => openShop('general') }] });
  npc('banker2', 'Banker Idris', cx + 18, cz - 24.2, { tunic: '#2e4a7a', legs: '#e8d8a8', hair: '#1a1a1a', skin: '#a06840' }, { wander: 0, extra: [{ label: 'Bank', fn: () => openBank() }] });
  npc('oasis_elder', 'Elder Kasim', cx + 8, cz + 18, { tunic: '#e8e0d0', legs: '#e8e0d0', hair: '#e8e8e8', beard: '#e8e8e8', skin: '#a06840' }, { wander: 2 });
  trees('palm', [[cx + 17, cz + 10], [cx - 17, cz + 10], [cx - 17, cz - 10], [cx + 17, cz - 10]]);
  WB.addFishSpot('net', cx + 9.5, cz);
  WB.addFishSpot('bait', cx - 9.5, cz);
  // The Desert Ziggurat: sandstone tiers with a carved trim, a grand stair up the north face and a shrine on top
  const zx = 130, zz = 670, zy = heightAt(zx, zz);
  const SAND = ['#c8a46a', '#bf9a60', '#c8a46a', '#bf9a60', '#c8a46a'], TRIM = '#8a6a3e';
  for (let i = 0; i < 5; i++) {
    const s = 30 - i * 6, ty = zy + i * 3;
    B.box(s, 3, s, SAND[i], zx, ty + 1.5, zz);
    for (const [ox, oz, w, d] of [[0, -s / 2, s + 0.3, 0.5], [0, s / 2, s + 0.3, 0.5], [-s / 2, 0, 0.5, s + 0.3], [s / 2, 0, 0.5, s + 0.3]]) B.box(w, 0.35, d, TRIM, zx + ox, ty + 3.05, zz + oz);   // trim round the edge only
    for (let k = -2; k <= 2; k++) if (s > 14) { B.box(1.2, 1.2, 0.12, '#8a6a3e', zx + k * (s / 6), ty + 1.6, zz - s / 2 - 0.06); }      // carved panels
  }
  // the stair: real steps, 15 of them, each a little higher and further in
  for (let k = 0; k < 15; k++) B.box(5, (k + 1), 1.0, k % 2 ? '#b89458' : '#c4a064', zx, zy + (k + 1) / 2, zz - 15.5 + k * 1.0);
  for (const sx of [-1, 1]) B.box(0.8, 15, 15.5, TRIM, zx + sx * 2.9, zy + 7.5, zz - 8.2);
  // shrine on top: four pillars, a flat roof and the glowing orb
  const top = zy + 15;
  for (const [px, pz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) B.box(0.6, 2.6, 0.6, '#d8b878', zx + px, top + 1.3, zz + pz);
  B.box(5.4, 0.5, 5.4, TRIM, zx, top + 2.85, zz); B.box(3.6, 0.6, 3.6, '#c8a46a', zx, top + 3.4, zz);
  B.blob(0.7, '#d070ff', zx, top + 1.2, zz, 1, 1, 1, 'glow');
  WB.blockRect(zx - 15, zz - 15, zx + 15, zz + 15);
  WB.W.buildingsMap.push({ x0: zx - 15, z0: zz - 15, x1: zx + 15, z1: zz + 15, color: '#2a2430' });
  // The Sunken Colossus (a giant stone head in the sand)
  const hx = -130, hz = 384, hy = heightAt(hx, hz);
  B.boxR(10, 11, 9, '#b8a888', hx, hy + 2.5, hz, 0.15, 0.3, 0.08);
  B.box(2, 1.4, 0.6, '#2a2218', hx - 2, hy + 4.2, hz + 4.6); B.box(2, 1.4, 0.6, '#2a2218', hx + 2.4, hy + 4.6, hz + 4.2);
  B.box(1.4, 3, 1.4, '#a89878', hx + 0.3, hy + 2.6, hz + 4.9);
  for (let i = 0; i < 5; i++) B.add(coneGeo(0.8, 3, 4), '#c8a838', hx - 4 + i * 2, hy + 9, hz - 1 + (i % 2), 0.1 * i, 0, 0.2 - 0.1 * i);
  WB.blockCircle(hx, hz, 7.5);
  rocks('gold', [[-60, 450], [-52, 458], [60, 440]]);
  rocks('runite', [[162, 700]]);
  spawn('scorpion', [[-60, 600], [60, 600], [-40, 650], [40, 660], [-90, 560], [90, 580], [-120, 450]]);
  spawn('bandit', [[-24, 300], [24, 340], [-30, 400], [70, 420]]);
  spawn('sand_wraith', [[104, 650], [158, 650], [104, 694], [158, 694]]);
}

function buildSwamp() {
  const cx = -470, cz = 40;
  const hut = (x, z, door) => {
    const y = heightAt(x, z);
    WB.building(x, z, 8, 7, 3.4, '#5a4a32', '#3a4a2a', door, { floorY: y + 1.2, trim: '#2a2a1a' });
    for (const [px, pz] of [[-3.6, -3.1], [3.6, -3.1], [-3.6, 3.1], [3.6, 3.1]]) B.box(0.35, 1.4, 0.35, '#3a2a1a', x + px, y + 0.6, z + pz);
    const ry = door === 'n' ? z - 4.4 : z + 4.4;
    B.boxR(1.6, 0.15, 2.6, '#6a5a3a', x, y + 0.6, ry, door === 'n' ? -0.45 : 0.45, 0, 0);
  };
  hut(-488, 24, 's'); hut(-452, 24, 's'); hut(-488, 60, 'n'); hut(-452, 60, 'n');
  hut(-470, 76, 'n');
  bankBooth(-470, 30, 'n');
  WB.addFireEntity(-462, 37, false);
  waystone('bogwater', 'Bogwater', -484, 44);
  for (const [lx, lz] of [[-460, 48], [-480, 48]]) WB.lantern(lx, lz);
  npc('mossmother', 'Old Mother Moss', -470, 70, { tunic: '#3a2a4a', legs: '#2a1a3a', hair: '#c8c8c8', skin: '#b8c8a0', gear: { head: 'wizard_hat' } }, { wander: 1, extra: [{ label: 'Trade', fn: () => openShop('magic') }] });
  npc('banker2', 'Banker Sedge', -470, 32.4, { tunic: '#2e4a7a', legs: '#2a2a2a', hair: '#4a3a2a' }, { wander: 0, extra: [{ label: 'Bank', fn: () => openBank() }] });
  npc('bogfisher', 'Fen the Fisher', -446, 44, { tunic: '#4a5a3a', legs: '#3a3a2a', hair: '#6a4a2a', beard: '#6a4a2a' }, { wander: 2 });
  // Fishing in the nearest swamp pools
  let found = 0;
  for (let r = 40; r < 110 && found < 3; r += 3) {
    for (let k = 0; k < 24 && found < 3; k++) {
      const a = k / 24 * Math.PI * 2, x = cx + Math.sin(a) * r, z = cz + Math.cos(a) * r;
      if (heightAt(x, z) < -1.6 && waterLevelAt(x, z) === -0.9 && WB.W.spots.every((s) => dist2d(s.pos.x, s.pos.z, x, z) > 20)) {
        let ok = false;
        for (let d = 2; d < 4.5 && !ok; d += 0.5) for (let j = 0; j < 8 && !ok; j++) if (isWalkable(x + Math.sin(j) * d, z + Math.cos(j) * d)) ok = true;
        if (ok) { WB.addFishSpot('bait', x, z, -0.9); found++; }
      }
    }
  }
  trees('willow', [[-420, 100], [-520, 92], [-404, -40], [-540, -40], [-380, 160]]);
  spawn('bog_lurker', [[-380, -20], [-400, 120], [-540, 0], [-560, 120], [-520, 160], [-360, 150], [-600, 60]]);
}

function buildDuskhollow() {
  const cx = -450, y = heightAt(cx, 452);
  // The ruined abbey: broken walls, pillars and a fallen tower
  const wall = (ax, az, bx, bz) => {
    const n = Math.round(Math.hypot(bx - ax, bz - az) / 2);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      const h = 1.5 + Math.abs(Math.sin(i * 1.7 + ax)) * 6;
      B.box(az === bz ? 2.05 : 1.2, h, az === bz ? 1.2 : 2.05, '#6a6670', x, y + h / 2, z);
      WB.blockCircle(x, z, 0.9);
    }
  };
  wall(-462, 428, -453, 428); wall(-447, 428, -438, 428);
  wall(-462, 428, -462, 476); wall(-438, 428, -438, 476);
  wall(-462, 476, -438, 476);
  for (let z = 436; z <= 468; z += 8) for (const x of [-456, -444]) { const h = 4 + Math.abs(Math.sin(z)) * 5; B.cyl(0.7, 0.8, h, 8, '#7a7680', x, y + h / 2, z); WB.blockCircle(x, z, 0.9); }
  B.boxR(4, 16, 4, '#6a6670', -432, y + 2, 424, 0, 0.3, 1.25);
  WB.blockRect(-441, 421, -423, 427);
  for (let i = 0; i < 5; i++) B.box(3, 0.3, 0.3, '#c890ff', -450, y + 6 + i * 0.01, 476 - 0.8, 0, 'glow', 0);
  altar(-450, 470);
  WB.W.buildingsMap.push({ x0: -462, z0: 428, x1: -438, z1: 476, color: '#5a5660' });
  waystone('abbey', 'Duskhollow Abbey', -420, 412);
  npc('abbey_monk', 'Brother Ansel', -424, 420, { tunic: '#4a3a5a', legs: '#4a3a5a', hair: '#8a8a8a' }, { wander: 2 });
  for (let i = 0; i < 16; i++) { const x = -498 + (i % 4) * 5, z = 434 + Math.floor(i / 4) * 9; B.box(0.9, 1.2, 0.25, '#7a7884', x, heightAt(x, z) + 0.6, z, (i % 3) * 0.1); WB.blockCircle(x, z, 0.4); }
  trees('yew', [[-380, 500], [-520, 520]]);
  trees('tree', [[-300, 300], [-340, 260]]);
  spawn('ghost', [[-400, 480], [-500, 420], [-480, 500], [-420, 510], [-390, 380], [-520, 470]]);
  ENEMY_SPAWNS.push({ type: 'wraith_lord', x: -450, z: 458, keep: true });   // stands inside the ruined walls
}

function buildCinder() {
  // Crater lava lake + lava rivers running down Mount Cinder
  const vx = -540, vz = -540;
  const lavaMat = WB.makeWaterMaterial('#d03000', '#ffb030', 'lava');
  const lake = new THREE.Mesh(new THREE.CircleGeometry(20, 28), lavaMat);
  lake.rotation.x = -Math.PI / 2;
  lake.position.set(vx, 40.4, vz);
  WB.scene.add(lake);
  for (const ang of [1.9, 3.4, 5.0]) {
    let x = vx + Math.sin(ang) * 26, z = vz + Math.cos(ang) * 26, a = ang;
    for (let i = 0; i < 70; i++) {
      a += Math.sin(i * 0.5 + ang) * 0.05;
      x += Math.sin(a) * 1.6; z += Math.cos(a) * 1.6;
      B.boxR(2.2, 0.15, 2, '#ff5a10', x, heightAt(x, z) + 0.1, z, 0, a, 0, 'lava', 0);
      WB.blockCircle(x, z, 1.1);
    }
  }
  // Drake's Roost: a nest of bones with a glowing egg
  const rx = -400, rz = -400, ry = heightAt(rx, rz);
  for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2; B.boxR(0.3, 0.3, 2.6, '#ece4cc', rx - 6 + Math.sin(a) * 4, ry + 0.3, rz + 6 + Math.cos(a) * 4, 0.3, a, 0); }
  B.add(sphGeo(1, 10, 8), '#ff8a3a', rx - 6, ry + 1.2, rz + 6, 0, 0, 0, 1.1, 1.5, 1.1, 'lava', 0);
  WB.blockCircle(rx - 6, rz + 6, 2.4);
  rocks('runite', [[-470, -380], [-478, -372]]);
  spawn('fire_elemental', [[-450, -470], [-470, -430], [-430, -480], [-500, -420], [-420, -500]]);
  spawn('ember_drake', [[rx, rz]]);
}

// ---------------------------------------------------------------------------
// Wonders: floating sky islands, the World Tree, desert stone arches
// ---------------------------------------------------------------------------
const falls = [];
let fallMat = null;
function waterfallMaterial() {
  if (fallMat) return fallMat;
  fallMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime; varying vec2 vUv;
      void main(){ float s = sin(vUv.x * 18.0 + sin(vUv.x * 7.0) * 2.0) * 0.5 + 0.5;
      float streak = fract(vUv.y * 6.0 + uTime * 1.6 + s * 0.6);
      vec3 c = mix(vec3(0.55, 0.8, 0.95), vec3(1.0), smoothstep(0.6, 1.0, streak));
      float a = (0.55 + 0.35 * streak) * smoothstep(0.0, 0.08, vUv.y) * (1.0 - smoothstep(0.85, 1.0, abs(vUv.x - 0.5) * 2.0));
      gl_FragColor = vec4(c, a); }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  return fallMat;
}
function skyIsland(x, z, y, r) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const rock = new THREE.Mesh(new THREE.ConeGeometry(r, r * 1.6, 8), mat('#6a6070'));
  rock.rotation.x = Math.PI;
  rock.position.y = -r * 0.8;
  g.add(rock);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.02, r * 0.95, 1.4, 10), mat('#6a9a4a'));
  g.add(top);
  for (let i = 0; i < 5; i++) {
    const a = i * 1.3, d = r * 0.55 * ((i % 3) / 3 + 0.3);
    const tr = new THREE.Mesh(cylGeo(0.3, 0.4, 3, 6), mat('#5a3e24'));
    tr.position.set(Math.sin(a) * d, 2.2, Math.cos(a) * d);
    g.add(tr);
    const leaves = new THREE.Mesh(new THREE.DodecahedronGeometry(1.8), mat(['#4f8a32', '#5a9a3a', '#a06aa8'][i % 3]));
    leaves.position.set(Math.sin(a) * d, 4.6, Math.cos(a) * d);
    g.add(leaves);
  }
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(1.1), new THREE.MeshBasicMaterial({ color: 0xb0f0ff }));
  crystal.position.set(0, 3, 0);
  g.add(crystal);
  // Waterfall pouring off the edge into the mist below
  const fall = new THREE.Mesh(new THREE.PlaneGeometry(3.2, y - 2), waterfallMaterial());
  fall.position.set(r * 0.98, -(y - 2) / 2, 0);
  fall.rotation.y = Math.PI / 2;
  g.add(fall);
  WB.scene.add(g);
  addSpinner(g, 'y', 0.015, 1.4);
  falls.push({ x: x + r * 0.98, z, gy: heightAt(x + r * 0.98, z) });
}
function buildWonders() {
  // Floating islands over the Stormcrown Highlands
  skyIsland(430, -580, 55, 11);
  skyIsland(610, -590, 68, 8);
  skyIsland(500, -665, 48, 7);
  // The World Tree of Glimmerwood
  const tx = 300, tz = -215, ty = heightAt(tx, tz);
  B.cyl(5, 8, 44, 10, '#3a2e30', tx, ty + 22, tz);
  for (let i = 0; i < 7; i++) {
    const a = i / 7 * Math.PI * 2;
    B.boxR(2.4, 2, 14, '#3a2e30', tx + Math.sin(a) * 9, ty + 0.6, tz + Math.cos(a) * 9, 0.18, a, 0);
    B.boxR(1.6, 1.6, 16, '#3a2e30', tx + Math.sin(a) * 6, ty + 38, tz + Math.cos(a) * 6, -0.5, a, 0);
  }
  for (const [ox, oy, oz, r, c] of [[0, 50, 0, 15, '#2a6a6a'], [11, 44, 4, 11, '#3a7a70'], [-10, 45, -6, 12, '#2a5a6a'], [4, 44, -12, 10, '#4a6a8a'], [-6, 43, 11, 10, '#3a7a70'], [0, 58, 0, 9, '#4a8a80']]) B.blob(r, c, tx + ox, ty + oy, tz + oz);
  for (let i = 0; i < 26; i++) { const a = i * 2.4, d = 6 + (i % 5) * 3; B.add(sphGeo(0.6, 6, 4), i % 3 ? '#9affee' : '#e0a0ff', tx + Math.sin(a) * d, ty + 34 + (i % 7) * 2.4, tz + Math.cos(a) * d, 0, 0, 0, 1, 1, 1, 'glow', 0); }
  WB.blockCircle(tx, tz, 9);
  for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2; WB.blockCircle(tx + Math.sin(a) * 13, tz + Math.cos(a) * 13, 1.4); }
  WB.W.buildingsMap.push({ x0: tx - 8, z0: tz - 8, x1: tx + 8, z1: tz + 8, color: '#3a5a50' });
  falls.push({ tree: true, x: tx, z: tz, gy: ty });
  // Red-rock spires in the Sandreach: weathered stacks of stone (in place of the old smooth arches, which looked out of place)
  for (const [ax, az] of [[-80, 640], [70, 575], [-150, 560]]) {
    for (let k = 0; k < 4; k++) {
      const a2 = k * 1.7 + ax * 0.01, r2 = k === 0 ? 0 : 4 + k * 1.6, x = ax + Math.sin(a2) * r2, z = az + Math.cos(a2) * r2, gy = heightAt(x, z);
      const tall = k === 0 ? 4 : 3 - (k % 2);
      let y = gy, w = k === 0 ? 3.2 : 2.4;
      for (let j = 0; j < tall; j++) {
        const h = w * 1.25;
        B.blob(w, j % 2 ? '#b8703e' : '#c88552', x + Math.sin(j * 2.3) * 0.25, y + h * 0.5, z + Math.cos(j * 2.3) * 0.25, 1.0, 1.1, 1.0);
        y += h * 0.85; w *= 0.78;
      }
      B.blob(w * 1.3, '#a8643a', x, y + w * 0.3, z, 1.2, 0.45, 1.2);                     // a flat cap stone
      WB.blockCircle(x, z, k === 0 ? 3 : 2.2);
    }
    for (let k = 0; k < 6; k++) { const x = ax + Math.sin(k) * 9, z = az + Math.cos(k * 1.3) * 9; B.blob(0.7, '#b8703e', x, heightAt(x, z) + 0.3, z, 1.3, 0.6, 1); }   // fallen rubble
  }
}

// ---------------------------------------------------------------------------
// Per-frame: spinning landmarks & regional ambience
// ---------------------------------------------------------------------------
let ambT = 0;
export function updateRealms(dt, px, pz, night) {
  const t = G.time;
  updateDungeons(dt, px, pz);
  updateDeepMine(dt, px, pz);
  updateEssenceMine(dt, px, pz);
  updateLazyNpcs(dt, px, pz);
  for (const s of spinners) {
    if (Math.abs(s.obj.position.x - px) > 300 || Math.abs(s.obj.position.z - pz) > 300) continue;
    if (s.axis === 'orbit') {
      const o = s.obj.userData.orbit;
      o.a += dt * s.speed;
      s.obj.position.x = o.cx + Math.sin(o.a) * o.r;
      s.obj.position.z = o.cz + Math.cos(o.a) * o.r;
      s.obj.rotation.y += dt * 2;
    } else s.obj.rotation[s.axis] += dt * s.speed;
    if (s.bob) s.obj.position.y = s.y0 + Math.sin(t * 1.4 + s.ph) * s.bob;
  }
  if (fallMat) fallMat.uniforms.uTime.value = t;
  if (G.fx) for (const f of falls) {
    if (Math.abs(f.x - px) > 160 || Math.abs(f.z - pz) > 160 || Math.random() > dt * 6) continue;
    if (f.tree) G.fx.burst(f.x + (Math.random() - 0.5) * 30, f.gy + 30 + Math.random() * 10, f.z + (Math.random() - 0.5) * 30, { count: 1, color: Math.random() < 0.5 ? 0x9affee : 0xe0a0ff, speed: 0.4, up: -0.6, life: 6, size: 0.3, gravity: 0.3 });
    else G.fx.burst(f.x, f.gy + 0.8, f.z, { count: 3, color: 0xe8f6ff, speed: 2, up: 1.5, life: 1.4, size: 0.5, gravity: 0.5 });
  }
  if (!G.fx || !G.player) return;
  ambT += dt;
  if (ambT < 0.12) return;
  ambT = 0;
  const reg = regionAt(px, pz).id;
  const r = () => (Math.random() - 0.5) * 30;
  const y = G.player.pos.y;
  switch (reg) {
    case 'frost': case 'hjalmar': case 'lake': case 'colossus':
      G.fx.burst(px + r(), y + 9, pz + r(), { count: 3, color: 0xffffff, speed: 0.5, up: -0.4, life: 4, size: 0.16, gravity: 0.4 }); break;
    case 'desert': case 'ziggurat': case 'statue':
      if (Math.random() < 0.5) G.fx.burst(px + r(), y + 0.6, pz + r(), { count: 2, color: 0xe8d0a0, speed: 2.5, up: 0.2, life: 1.6, size: 0.22, gravity: 0.1 }); break;
    case 'glim': case 'fae':
      G.fx.burst(px + r(), y + 0.5 + Math.random() * 3, pz + r(), { count: 1, color: Math.random() < 0.5 ? 0x8affee : 0xd08aff, speed: 0.3, up: 0.5, life: 3, size: 0.18, gravity: -0.05 }); break;
    case 'dusk': case 'abbey':
      if (Math.random() < 0.4) G.fx.burst(px + r(), y + 1 + Math.random() * 2, pz + r(), { count: 1, color: 0xb89aff, speed: 0.2, up: 0.3, life: 3, size: 0.25, gravity: -0.05 }); break;
    case 'swamp': case 'bogwater':
      if (night > 0.4) G.fx.burst(px + r(), y + 0.8 + Math.random() * 2, pz + r(), { count: 1, color: 0xd8ff6a, speed: 0.3, up: 0.3, life: 2.5, size: 0.16, gravity: 0 }); break;
    case 'cinder': case 'roost': case 'wild':
      G.fx.burst(px + r(), y + 0.3, pz + r(), { count: 1, color: Math.random() < 0.5 ? 0xff7a30 : 0x555555, speed: 0.4, up: 1.6, life: 2.5, size: 0.14, gravity: -0.4 }); break;
    default: break;
  }
  // Smoke above Mount Cinder when it is in view
  if (dist2d(px, pz, -540, -540) < 360 && Math.random() < 0.6) G.fx.burst(-540 + (Math.random() - 0.5) * 16, 44, -540 + (Math.random() - 0.5) * 16, { count: 2, color: 0x6a5a5a, speed: 0.8, up: 4, life: 5, size: 1.6, gravity: -0.3 });
}
Bus.on('teleported', () => { ambT = 0; });
