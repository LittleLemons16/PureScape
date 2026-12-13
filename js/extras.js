// ============================================================================
// PureScape — extras.js
// More of the world: choppable groves, fenced animal pens, goblin camps, more
// monsters spread over the whole island, and extra buildings to walk into
// (Grand Exchange, tavern, library, cottages).
// ============================================================================
import * as THREE from 'three';
import { G, Bus, log, escapeHtml } from './config.js';
import { Audio } from './audio.js';
import { biomeAt, townLookAt, waterLevelAt, SEGS, WB, ENEMY_SPAWNS, MAP_LABELS, heightAt, isWalkable, regionAt, roadDist, unregisterEntity, addRoadSegment, nearestRoadPoint, recolorChunks, rerouteRoadsAround, removeRoadsThroughWalls, carveRoads, CITY_SITES, inCity } from './world.js';
import { openShop, openBank, registerNpcLines, hasItem, addItem, openModal, closeModal } from './inventory.js';
import { ALTARS, OBSTACLES, OBSTACLES2, craftRunes, agilityObstacle, openGraceShop, bindTiara, openSpinning } from './skills2.js';
import { enterMine } from './essmine.js';
import { addFarmSite, gardenerActions } from './farming.js';
import { buildPorts } from './sailing.js';
import { buildHouseArea } from './construction.js';
import { buildSiegeArena, buildSiegeLobby } from './siege.js';
import { buildRaid, buildRaidEntrance } from './raid.js';
import { NEW_BOSSES } from './bosses.js';
import { buildBannerArena, buildBannerLobby } from './bannerwars.js';
import { MASTERS, getTask, checkTask, cancelTask, openSlayerRewards, openAdventureLog } from './slayer.js';
import { cylGeo, coneGeo } from './player.js';
import { addSpinner } from './realms.js';

let seed = 90210;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const R = (a, b) => a + rnd() * (b - a);

// ---- trees -----------------------------------------------------------------
const onWalkway = (x, z, m) => [...WB.W.bridges, ...WB.W.docks, ...WB.decks].some((r) => x > r.x0 - m && x < r.x1 + m && z > r.z0 - m && z < r.z1 + m);
function scatterTrees(type, cx, cz, rad, n) {
  const spots = [...WB.W.trees.map((t) => t.pos)];
  let placed = 0;
  for (let tries = 0; tries < n * 30 && placed < n; tries++) {
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * rad;
    const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    if (!isWalkable(x, z) || !isWalkable(x + 1.2, z) || !isWalkable(x, z + 1.2)) continue;
    if (spots.some((p) => Math.hypot(p.x - x, p.z - z) < 4)) continue;
    if (WB.W.buildingsMap.some((b) => x > b.x0 - 3 && x < b.x1 + 3 && z > b.z0 - 3 && z < b.z1 + 3)) continue;
    if (onWalkway(x, z, 3.5) || roadDist(x, z) < 7) continue;  // never on bridges, docks or roads
    WB.addTree(type, x, z);
    spots.push({ x, z });
    placed++;
  }
}
// ---- spawns ----------------------------------------------------------------
const spawnGroup = (type, cx, cz, rad, n) => { for (let i = 0; i < n; i++) { const a = rnd() * 6.283, d = Math.sqrt(rnd()) * rad; ENEMY_SPAWNS.push({ type, x: cx + Math.cos(a) * d, z: cz + Math.sin(a) * d }); } };
/** Finds clear, flat ground near (wx, wz) and builds a fenced pen there. */
const PENS = [];
function roadFree(cx, cz, w, d, m) {
  for (let x = cx - w / 2 - m; x <= cx + w / 2 + m; x += 3) for (let z = cz - d / 2 - m; z <= cz + d / 2 + m; z += 3) if (roadDist(x, z) < 4) return false;
  return true;
}
/** True if any part of a w x d box centred at (x, z) lies inside a safe zone (town, city, castle...): no animals or monsters belong there. */
function inSafeZone(x, z, w, d) {
  for (const [dx, dz] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]]) if (regionAt(x + dx * (w / 2 + 6), z + dz * (d / 2 + 6)).safe) return true;
  return false;
}
function placePen(wx, wz, w, d, type, n) {
  for (const k0 of [1, 0.8, 0.65]) {
    const ww = Math.round(w * k0), dd = Math.round(d * k0);
    for (let r = 0; r <= 160; r += 6) for (let k = 0; k < (r ? 14 : 1); k++) {
      const a = (k / 14) * Math.PI * 2, x = wx + Math.sin(a) * r, z = wz + Math.cos(a) * r;
      if (Math.hypot(x, z) < 45 || onWalkway(x, z, ww / 2 + 4) || inSafeZone(x, z, ww, dd)) continue;
      let lo = 1e9, hi = -1e9, sum = 0, cnt = 0;
      for (const fx of [-0.5, 0, 0.5]) for (const fz of [-0.5, 0, 0.5]) { const h = heightAt(x + fx * ww, z + fz * dd); lo = Math.min(lo, h); hi = Math.max(hi, h); sum += h; cnt++; }
      if (hi - lo < 2.4 && !inPen(x, z, ww / 2, dd / 2, 8) && clearSpot(x, z, ww, dd, true) && roadFree(x, z, ww, dd, 3) && !WB.W.buildingsMap.some((b) => b.x1 > x - ww * 0.8 - 6 && b.x0 < x + ww * 0.8 + 6 && b.z1 > z - dd * 0.8 - 6 && b.z0 < z + dd * 0.8 + 6)) {
        WB.addFlatZone(x, z, Math.hypot(ww / 2, dd / 2) / 0.65 + 2, Math.max(0.35, sum / cnt));
        for (const t of WB.W.trees) if (!t.removed && Math.abs(t.pos.x - x) < ww / 2 + 2 && Math.abs(t.pos.z - z) < dd / 2 + 2) dropTree(t);   // level the paddock, so no fence post or animal sinks into a slope
        PENS.push([x, z, ww, dd]); WB.W.roadAvoid.push({ x0: x - ww / 2, z0: z - dd / 2, x1: x + ww / 2, z1: z + dd / 2 }); pen(x, z, ww, dd, type, Math.max(6, Math.round(n * k0))); if (Math.hypot(x, z) < 260) MAP_LABELS.push({ name: { cow: 'Cow field', chicken: 'Chicken farm', sheep: 'Sheep pen' }[type] || 'Pen', x, z: z - dd / 2 - 3, t: 'lm', min: 1.2 }); return true; }
    }
  }
  return false;
}
/** Finds open, gently sloping ground near (wx, wz) for a w x d wheat field, levels it and plants it. */
function placeWheat(wx, wz, w, d) {
  for (let r = 0; r <= 120; r += 6) for (let k = 0; k < (r ? 14 : 1); k++) {
    const a = (k / 14) * Math.PI * 2, x = wx + Math.sin(a) * r, z = wz + Math.cos(a) * r;
    if (Math.hypot(x, z) < 45 || onWalkway(x, z, w / 2 + 4) || inSafeZone(x, z, w, d)) continue;
    let lo = 1e9, hi = -1e9, sum = 0, cnt = 0;
    for (const fx of [-0.5, 0, 0.5]) for (const fz of [-0.5, 0, 0.5]) { const h = heightAt(x + fx * w, z + fz * d); lo = Math.min(lo, h); hi = Math.max(hi, h); sum += h; cnt++; }
    if (hi - lo < 2.4 && clearSpot(x, z, w + 2, d + 2, true) && roadFree(x, z, w, d, 3) && !inPen(x, z, w / 2, d / 2, 3) && !WB.W.buildingsMap.some((b) => b.x1 > x - w * 0.8 - 6 && b.x0 < x + w * 0.8 + 6 && b.z1 > z - d * 0.8 - 6 && b.z0 < z + d * 0.8 + 6)) {
      WB.addFlatZone(x, z, Math.hypot(w / 2, d / 2) / 0.65 + 2, Math.max(0.35, sum / cnt));
      for (const t of WB.W.trees) if (!t.removed && Math.abs(t.pos.x - x) < w / 2 + 2 && Math.abs(t.pos.z - z) < d / 2 + 2) dropTree(t);
      PENS.push([x, z, w + 2, d + 2]); WB.W.roadAvoid.push({ x0: x - w / 2 - 1, z0: z - d / 2 - 1, x1: x + w / 2 + 1, z1: z + d / 2 + 1 });
      WB.wheatField(x - w / 2, z - d / 2, x + w / 2, z + d / 2);
      for (const [gz, dir] of [[z + d / 2 + 0.8, 1], [z - d / 2 - 0.8, -1]]) { const oz = gz + dir * 4.5, nr = nearestRoadPoint(x, oz); if (nr && nr.d > 2 && nr.d < 70) { addRoadSegment(x, gz, x, oz); addRoadSegment(x, oz, nr.x, nr.z); } }
      MAP_LABELS.push({ name: 'Wheat field', x, z: z - d / 2 - 3, t: 'lm', min: 1.2 });
      return true;
    }
  }
  return false;
}
function pen(cx, cz, w, d, type, n) {
  const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
  WB.fence(x0, z0, x1, z0, undefined, { gapAt: cx }); WB.fence(x0, z1, x1, z1, undefined, { gapAt: cx });   // a gate on each long side
  WB.fence(x0, z0, x0, z1); WB.fence(x1, z0, x1, z1);                                                       // and the two short sides
  const y = heightAt(cx, z1);
  WB.B.box(2.6, 0.12, 0.3, '#5e3e22', cx, y + 0.06, z1 + 0.8);               // gate step
  for (let i = 0; i < n; i++) ENEMY_SPAWNS.push({ type, x: R(x0 + 1.5, x1 - 1.5), z: R(z0 + 1.5, z1 - 1.5) });
  const B = WB.B, H = (x, z) => heightAt(x, z);
  // a farm pen like RuneScape's: a shelter in the back corner, hay, a water trough, and a path from the gate to the nearest trail
  if (type === 'cow') {
    const sx = x1 - 3.2, sz = z0 + 2.6, sy = H(sx, sz);
    for (const [px, pz] of [[-2.2, -1.6], [2.2, -1.6], [-2.2, 1.6], [2.2, 1.6]]) B.box(0.22, 2.6, 0.22, '#5e3e22', sx + px, sy + 1.3, sz + pz);
    B.boxR(5.2, 0.15, 2.2, '#7a3a2a', sx, sy + 2.75, sz - 0.8, 0.35, 0, 0); B.boxR(5.2, 0.15, 2.2, '#7a3a2a', sx, sy + 2.75, sz + 0.8, -0.35, 0, 0);
    B.box(4.4, 0.6, 0.1, '#6e4a28', sx, sy + 0.5, sz - 1.6);
    for (const [hx, hz] of [[x0 + 1.2, z0 + 1.2], [x0 + 2.8, z0 + 1.2], [x0 + 1.2, z0 + 2.4]]) B.box(1.4, 0.7, 0.9, '#c8a84a', hx, H(hx, hz) + 0.35, hz);
    const tx = x0 + 1.4, tz = cz + 2, ty = H(tx, tz);
    B.box(0.9, 0.55, 2.6, '#6e4a28', tx, ty + 0.28, tz); B.box(0.7, 0.05, 2.4, '#3a7aa8', tx, ty + 0.5, tz);
    WB.blockRect(x0 + 0.5, z0 + 0.5, x0 + 3.6, z0 + 3); WB.blockRect(tx - 0.5, tz - 1.4, tx + 0.5, tz + 1.4);
  } else if (type === 'sheep') {
    // an open-fronted sheep shelter, a hay rack, a water trough and a stack of fleeces waiting to be spun
    const sx = x1 - 3, sz = z0 + 2.4, sy = H(sx, sz);
    for (const [px, pz] of [[-2, -1.4], [2, -1.4], [-2, 1.4], [2, 1.4]]) B.box(0.2, 2.2, 0.2, '#5e3e22', sx + px, sy + 1.1, sz + pz);
    B.boxR(4.6, 0.14, 3.4, '#7a5a34', sx, sy + 2.35, sz, 0.18, 0, 0); B.box(4.2, 1.4, 0.1, '#8a6a42', sx, sy + 0.8, sz - 1.4);
    B.box(1.6, 0.9, 0.6, '#c8a84a', x0 + 1.4, H(x0 + 1.4, z0 + 1.2) + 0.45, z0 + 1.2); B.box(1.8, 0.1, 0.7, '#5e3e22', x0 + 1.4, H(x0 + 1.4, z0 + 1.2) + 0.95, z0 + 1.2);
    const tx = x0 + 1.4, tz = cz + 2.5, ty = H(tx, tz); B.box(0.9, 0.5, 2.4, '#6e4a28', tx, ty + 0.25, tz); B.box(0.7, 0.05, 2.2, '#3a7aa8', tx, ty + 0.46, tz);
    for (let k = 0; k < 3; k++) B.box(0.8, 0.22, 0.6, '#eeebe2', x1 - 1.4, H(x1 - 1.4, z1 - 1.4) + 0.11 + k * 0.22, z1 - 1.4);
    WB.blockRect(sx - 2.2, sz - 1.6, sx + 2.2, sz - 1.2); WB.blockRect(tx - 0.5, tz - 1.3, tx + 0.5, tz + 1.3); WB.blockRect(x0 + 0.5, z0 + 0.8, x0 + 2.3, z0 + 1.6);
    // a spinning wheel by the gate, outside the fence: a frame, a big wheel, a bobbin and a stool
    { const wx = cx + 5.5, wz = z1 + 3.2, wy = H(wx, wz);
      B.box(1.5, 0.12, 0.7, '#6e4a28', wx, wy + 0.5, wz); for (const [a, b2] of [[-0.6, -0.25], [0.6, -0.25], [-0.6, 0.25], [0.6, 0.25]]) B.box(0.1, 0.5, 0.1, '#5e3e22', wx + a, wy + 0.25, wz + b2);
      B.cyl(0.55, 0.55, 0.08, 12, '#a07a48', wx - 0.4, wy + 1.05, wz, 'solid', 0); B.cyl(0.08, 0.08, 0.2, 6, '#5e3e22', wx - 0.4, wy + 1.05, wz, 'solid', 0);
      B.box(0.6, 0.12, 0.12, '#5e3e22', wx + 0.45, wy + 0.72, wz); B.cone(0.1, 0.35, 6, '#eeebe2', wx + 0.55, wy + 0.8, wz, 0, 'solid', 0);
      B.cyl(0.3, 0.3, 0.4, 8, '#7a5a34', wx + 1.5, wy + 0.2, wz + 0.2, 'solid', 0);
      WB.blockRect(wx - 0.9, wz - 0.5, wx + 0.9, wz + 0.5);
      WB.registerEntity({ kind: 'object', name: 'Spinning wheel', pos: new THREE.Vector3(wx, wy, wz), radius: 0.9, hitR: 1.2, height: 1.6, range: 2.2, minimap: '#e0d8c0',
        options: () => [{ label: 'Spin', target: 'Spinning wheel', color: '#00ffff', fn: () => openSpinning() }, { label: 'Examine', target: 'Spinning wheel', color: '#00ffff', instant: true, fn: () => log('Spin wool into balls of wool, then into bow strings.') }] }); }
  } else {
    // chicken coop on legs with a ramp, nest boxes, a feed trough
    const hx = x1 - 2.8, hz = z0 + 2.4, hy = H(hx, hz);
    for (const [px, pz] of [[-1.3, -1], [1.3, -1], [-1.3, 1], [1.3, 1]]) B.box(0.16, 0.9, 0.16, '#5e3e22', hx + px, hy + 0.45, hz + pz);
    B.box(3, 1.4, 2.2, '#a8784a', hx, hy + 1.6, hz); B.cone(2.3, 1.2, 4, '#7a3a2a', hx, hy + 2.9, hz, Math.PI / 4);
    B.boxR(0.8, 0.08, 1.8, '#7a5a34', hx - 1.6, hy + 0.5, hz + 1.2, 0.5, 0, 0);
    B.box(1.4, 0.7, 0.9, '#c8a84a', x0 + 1.2, H(x0 + 1.2, z0 + 1.2) + 0.35, z0 + 1.2);
    const fx = x0 + 4, fz = z0 + 1.2; B.box(2.4, 0.3, 0.5, '#6e4a28', fx, H(fx, fz) + 0.15, fz); B.box(2.2, 0.06, 0.3, '#d8c070', fx, H(fx, fz) + 0.3, fz);
    WB.blockRect(hx - 1.6, hz - 1.2, hx + 1.6, hz + 1.2);
  }
  for (const [gz, dir] of [[z1, 1], [z0, -1]]) {                  // a path from each gate: out of the gate first, then on to the nearest trail (round the pen if need be)
    const oz = gz + dir * 4.5, nr = nearestRoadPoint(cx, oz);
    if (nr && nr.d > 2 && nr.d < 60) { addRoadSegment(cx, gz + dir * 1.2, cx, oz); addRoadSegment(cx, oz, nr.x, nr.z); }
  }
}

// ---- buildings ---------------------------------------------------------------
const GAP = 5;   // empty ground kept between neighbouring buildings
let gapNow = GAP; // villages lay their rows of houses a little closer together
/** Is (cx, cz) within `pad` of an animal pen? */
const inPen = (cx, cz, hw, hd, pad = 4) => PENS.some(([px, pz, pw, pd]) => cx + hw + pad > px - pw / 2 && cx - hw - pad < px + pw / 2 && cz + hd + pad > pz - pd / 2 && cz - hd - pad < pz + pd / 2);
function clearSpot(cx, cz, w, d, ignoreTrees = false) {
  if (inPen(cx, cz, w / 2, d / 2)) return false;                 // never build on top of an animal pen
  for (let x = cx - w / 2 - 1; x <= cx + w / 2 + 1; x += 2) for (let z = cz - d / 2 - 1; z <= cz + d / 2 + 1; z += 2) if (!isWalkable(x, z)) return false;
  if (!ignoreTrees && WB.W.trees.some((t) => !t.removed && t.pos.x > cx - w / 2 - 2 && t.pos.x < cx + w / 2 + 2 && t.pos.z > cz - d / 2 - 2 && t.pos.z < cz + d / 2 + 2)) return false;
  return !WB.W.buildingsMap.some((b) => cx + w / 2 + gapNow > b.x0 && cx - w / 2 - gapNow < b.x1 && cz + d / 2 + gapNow > b.z0 && cz - d / 2 - gapNow < b.z1);
}
const sphGeoX = (r) => new THREE.SphereGeometry(r, 8, 6);
const shadeHex2 = (hex, k) => '#' + new THREE.Color(hex).multiplyScalar(k).getHexString();
/** A step away from the door, deeper into the room (so furniture never stands in a doorway). */
const awayFromDoor = (door, k = 1) => [door === 'w' ? k : door === 'e' ? -k : 0, door === 'n' ? k : door === 's' ? -k : 0];
function table(x, z, y) { const B = WB.B; B.box(1.4, 0.12, 0.9, '#6e4a28', x, y + 0.85, z); for (const [dx, dz] of [[-0.6, -0.35], [0.6, -0.35], [-0.6, 0.35], [0.6, 0.35]]) B.box(0.1, 0.8, 0.1, '#4e321c', x + dx, y + 0.4, z + dz); B.box(0.5, 0.45, 0.5, '#5e3e22', x, y + 0.25, z - 1.0); B.box(0.5, 0.45, 0.5, '#5e3e22', x, y + 0.25, z + 1.0); WB.blockRect(x - 0.7, z - 0.45, x + 0.7, z + 0.45); }
function bookshelf(x, z, y, alongX, len) {
  const B = WB.B;
  const cols = ['#8a2a2a', '#2a5a8a', '#2a7a3a', '#c8a030', '#6a3a8a'];
  if (alongX) { B.box(len, 2.6, 0.5, '#4e321c', x, y + 1.3, z); for (let i = 0; i < len * 2; i++) B.box(0.35, 0.5, 0.34, cols[i % 5], x - len / 2 + 0.3 + i * 0.5, y + 0.9 + (i % 3) * 0.6, z + (z > 0 ? -0.05 : 0.05)); WB.blockRect(x - len / 2, z - 0.4, x + len / 2, z + 0.4); }
  else { B.box(0.5, 2.6, len, '#4e321c', x, y + 1.3, z); for (let i = 0; i < len * 2; i++) B.box(0.34, 0.5, 0.35, cols[i % 5], x, y + 0.9 + (i % 3) * 0.6, z - len / 2 + 0.3 + i * 0.5); WB.blockRect(x - 0.4, z - len / 2, x + 0.4, z + len / 2); }
}
function flat(cx, cz, w, d) {
  let lo = 1e9, hi = -1e9;
  for (const [x, z] of [[cx - w / 2, cz - d / 2], [cx + w / 2, cz - d / 2], [cx - w / 2, cz + d / 2], [cx + w / 2, cz + d / 2], [cx, cz], [cx - w / 2 - 2, cz], [cx + w / 2 + 2, cz]]) { const h = heightAt(x, z); lo = Math.min(lo, h); hi = Math.max(hi, h); }
  return hi - lo <= 0.7;
}
/** The yard in front of a door that must stay clear: 9 units deep, a little wider than the doorway. */
const APRON = 9;
const APRONS = [];
function apronRect(cx, cz, w, d, door) {
  const hw = 3.2;
  if (door === 'n') return [cx - hw, cz - d / 2 - APRON, cx + hw, cz - d / 2];
  if (door === 's') return [cx - hw, cz + d / 2, cx + hw, cz + d / 2 + APRON];
  if (door === 'w') return [cx - w / 2 - APRON, cz - hw, cx - w / 2, cz + hw];
  return [cx + w / 2, cz - hw, cx + w / 2 + APRON, cz + hw];
}
/** Is the yard in front of this door free of other buildings, and does this building keep clear of other doors' yards? */
function apronFree(cx, cz, w, d, door) {
  const [a0, b0, a1, b1] = apronRect(cx, cz, w, d, door);
  if (WB.W.buildingsMap.some((b) => a1 > b.x0 && a0 < b.x1 && b1 > b.z0 && b0 < b.z1)) return false;
  return !APRONS.some(([p0, q0, p1, q1]) => cx + w / 2 + 0.5 > p0 && cx - w / 2 - 0.5 < p1 && cz + d / 2 + 0.5 > q0 && cz - d / 2 - 0.5 < q1);
}
function placeBuilding(cx, cz, w, d, h, wall, roof, door, opts, maxR = 60) {
  // search outward from the wanted spot for ground that is clear AND flat, with room in front of the door
  for (let r = 0; r <= maxR; r += 4) for (let k = 0; k < (r ? 12 : 1); k++) {
    const a = (k / 12) * Math.PI * 2, x = cx + Math.sin(a) * r, z = cz + Math.cos(a) * r;
    if (Math.hypot(x, z) < 40) continue;                      // keep the courtyard free
    if (x < -70 && Math.abs(z) < 55) continue;                // Goblin Village and its surroundings: goblin huts only, no houses
    if (Math.abs(x - 8) < 90 && z < -62 && z > -290 && !(Math.abs(x - 24) < 20 && Math.abs(z + 80) < 14)) continue;   // keep the mine canyon free of houses
    if (!apronFree(x, z, w, d, door)) continue;                 // never face a door at another house's wall
    if (clearSpot(x, z, w, d) && flat(x, z, w, d) && roadFree(x, z, w, d, 2)) { const b = WB.building(x, z, w, d, h, wall, roof, door, opts); APRONS.push(apronRect(x, z, w, d, door)); return { b, cx: x, cz: z }; }
  }
  return null;
}

function buildTown() {
  const B = WB.B;
  // Market Street: a cobbled lane west of the castle wall, with the Grand Exchange, the tavern and the library along it
  addRoadSegment(-33, 3, -33, -57);
  // Grand Exchange (west of the castle) -----------------------------------
  const ge = placeBuilding(-47, -14, 14, 10, 5, '#cfc6b0', '#2a4a6a', 'e', { roofH: 3.5, floor: '#8a8478', trim: '#6a655c' });
  if (ge) {
    const { b, cx, cz } = ge;
    // long counter with two clerks behind it
    B.box(0.9, 1.1, 8, '#5e3e22', cx + 1.5, b.y + 0.55, cz); B.box(1.1, 0.12, 8.2, '#8a6a42', cx + 1.5, b.y + 1.15, cz);
    WB.blockRect(cx + 1.0, cz - 4.1, cx + 2.0, cz + 4.1);
    for (const dz of [-2.4, 2.4]) WB.addNPC('ge_clerk', 'Exchange Clerk', cx - 0.5, cz + dz, { tunic: '#2a4a8a', legs: '#2a2a3a', hair: '#c0a060' }, { wander: 0, face: Math.PI / 2, noTalk: true, extra: [{ label: 'Exchange', range: 3.6, fn: () => Bus.emit('openGE') }, { label: 'Collect', range: 3.6, fn: () => Bus.emit('openGE') }], examine: 'A clerk of the Grand Exchange.' });
    B.box(0.2, 2.4, 4.0, '#2a4a6a', cx - 6.7, b.y + 3.4, cz); B.box(0.12, 1.0, 3.0, '#d4a017', cx - 6.6, b.y + 3.4, cz);
    for (const [px, pz] of [[cx - 4, cz - 3.5], [cx - 4, cz + 3.5]]) { B.box(0.6, 1.2, 0.6, '#6a655c', px, b.y + 0.6, pz); B.box(0.5, 0.5, 0.5, '#d4a017', px, b.y + 1.5, pz, 0, 'glow', 0); }
    WB.lantern(cx + 9, cz - 3); WB.lantern(cx + 9, cz + 3);
    MAP_LABELS.push({ name: 'Grand Exchange', x: cx, z: cz - 8, t: 'svc', min: 0.5 });
  }
  // Tavern: The Gilded Goose ------------------------------------------------
  const tv = placeBuilding(-47, -32, 13, 10, 4.5, '#b89a6a', '#6a3a2a', 'e', { roofH: 4, chimney: true, floor: '#7a5a3a' });
  if (tv) {
    const { b, cx, cz } = tv;
    B.box(0.8, 1.1, 6, '#4e321c', cx - 4.8, b.y + 0.55, cz); B.box(1.0, 0.12, 6.2, '#7a5a32', cx - 4.8, b.y + 1.15, cz); WB.blockRect(cx - 5.3, cz - 3.1, cx - 4.3, cz + 3.1);
    for (const dz of [-2.4, 0, 2.4]) { B.cyl(0.45, 0.45, 0.9, 8, '#6e4a28', cx - 6.0, b.y + 0.45, cz + dz); }
    table(cx, cz - 2.2, b.y); table(cx + 1.6, cz + 2.4, b.y);
    B.box(0.6, 0.5, 0.15, '#d4a017', cx + 6.45, b.y + 3.2, cz - 1.5, 0, 'glow', 0);
    WB.addNPC('tavern_keeper', 'Barkeep Tilda', cx - 6.0, cz, { tunic: '#8a3a3a', legs: '#4a3a28', hair: '#a0602a' }, { wander: 0, face: Math.PI / 2, extra: [{ label: 'Trade', range: 3.6, fn: () => openShop('tavern') }] });
    MAP_LABELS.push({ name: 'The Gilded Goose (Tavern)', x: cx, z: cz - 7, t: 'lm', min: 0.9 });
  }
  // Library ------------------------------------------------------------------
  const lb = placeBuilding(-47, -49, 12, 9, 4.5, '#c8c0b0', '#3a4a6a', 'e', { roofH: 3.5, floor: '#8a7a68' });
  if (lb) {
    const { b, cx, cz } = lb;
    bookshelf(cx, cz - 3.8, b.y, true, 8); bookshelf(cx - 5.3, cz, b.y, false, 6);
    table(cx + 0.5, cz + 0.5, b.y);
    WB.addNPC('scholar', 'Scholar Quill', cx - 2, cz + 2.6, { tunic: '#4a3a7a', legs: '#2a2a2a', hair: '#d0d0d0', beard: '#d0d0d0' }, { wander: 1 });
    MAP_LABELS.push({ name: 'Lumhaven Library', x: cx, z: cz - 7, t: 'lm', min: 0.9 });
  }
  // Cottages with furniture, scattered around the fields --------------------
  // (they line the road south from the castle gate, doors to the road, instead of standing alone in the fields)
  const roadX = (z) => 6 - 6 * (z - 40) / 80;
  const cottages = [[roadX(64) - 11.9, 64, 'e'], [roadX(80) + 11.9, 80, 'w'], [roadX(84) - 11.9, 84, 'e'], [roadX(100) + 11.9, 100, 'w'], [roadX(104) - 11.9, 104, 'e']];
  for (const [x, z, door] of cottages) {
    const c = placeBuilding(x, z, 9, 8, 3.8, '#d8c8a0', Math.floor(z) % 3 ? '#7a3a2a' : '#3a5a7a', door, { chimney: true, floor: '#7a5a3a' }, 8);
    if (!c) continue;
    const { b, cx, cz } = c;
    B.box(1.0, 0.5, 2.0, '#8a6a42', cx + 3, b.y + 0.3, cz + 2.4); B.box(1.0, 0.25, 0.9, '#c8c0e0', cx + 3, b.y + 0.62, cz + 1.9);   // bed
    { const [ax, az] = awayFromDoor(door, 1.2); table(cx + ax, cz - 0.5 + az, b.y); }
    B.box(1.4, 0.9, 0.7, '#5e3e22', cx - 3.2, b.y + 0.5, cz + 3.0); WB.blockRect(cx - 3.9, cz + 2.65, cx - 2.5, cz + 3.35);
    WB.addNPC('villager', 'Villager', cx + 0.5, cz + 1.5, { tunic: ['#6a8a3a', '#8a5a3a', '#3a6a8a'][Math.floor(rnd() * 3)], legs: '#4a3a28', hair: '#6a4a2a' }, { wander: 2 });
  }
}

// ---- difficulty by distance from home (like RuneScape: easy near Lumhaven, deadlier the further you go) ----
function pickType(x, z, d) {
  const r = rnd();
  if (z < -330) return d < 560 ? (r < 0.45 ? 'frost_wolf' : r < 0.7 ? 'wolf' : 'frost_imp') : (r < 0.45 ? 'ice_troll' : r < 0.75 ? 'frost_wolf' : 'frost_imp');
  if (x < -280 && Math.abs(z) < 260) return r < 0.32 ? 'bog_lurker' : r < 0.55 ? 'giant_spider' : r < 0.75 ? 'zombie' : 'swamp_witch';
  if (x < -300 && z > 260) return r < 0.3 ? 'ghost' : r < 0.5 ? 'zombie' : r < 0.7 ? 'dark_wizard' : 'ghoul';
  if (z > 480 && Math.abs(x) < 300) return r < 0.4 ? 'sand_wraith' : r < 0.8 ? 'scorpion' : 'bandit';
  if (z > 240 && Math.abs(x) < 300) return r < 0.35 ? 'scorpion' : r < 0.65 ? 'bandit' : 'sand_scarab';
  if (x > 480) return r < 0.5 ? 'pirate' : 'rock_crab';
  if (x > 230 && Math.abs(z) < 220) return r < 0.5 ? 'wisp' : 'bear';
  if (x > 230 && z > 230) return r < 0.4 ? 'hill_giant' : r < 0.7 ? 'wolf' : 'black_knight';
  if (d < 135) return r < 0.5 ? 'rat' : r < 0.9 ? 'goblin' : 'giant_spider';
  if (d < 240) return r < 0.34 ? 'goblin' : r < 0.55 ? 'rat' : r < 0.75 ? 'giant_spider' : 'zombie';
  if (d < 350) return r < 0.22 ? 'skeleton' : r < 0.38 ? 'dark_wizard' : r < 0.54 ? 'bear' : r < 0.7 ? 'wolf' : r < 0.85 ? 'hill_giant' : 'ogre';
  return r < 0.25 ? 'hill_giant' : r < 0.45 ? 'black_knight' : r < 0.7 ? 'ogre' : 'moss_giant';
}
// ---- monster lairs: like RuneScape, monsters live in places you can recognise (a bandit camp, a spider nest,
// an old graveyard...) with quiet countryside in between, instead of packs scattered over every field ----
const LAIR_OF = {
  goblin: 'camp', bandit: 'camp', pirate: 'camp', rat: 'junk',
  giant_spider: 'nest', zombie: 'grave', skeleton: 'grave', ghost: 'grave', ghoul: 'grave',
  wolf: 'den', frost_wolf: 'den', bear: 'den', hill_giant: 'giants', ogre: 'giants', moss_giant: 'giants',
  dark_wizard: 'circle', swamp_witch: 'circle', frost_imp: 'ice', ice_troll: 'ice',
  scorpion: 'sand', sand_scarab: 'sand', sand_wraith: 'sand', wisp: 'glade', bog_lurker: 'bog', black_knight: 'outpost', rock_crab: null,
};
const LAIR_NAME = {
  goblin: 'Goblin camp', bandit: 'Bandit camp', pirate: 'Smugglers\' camp', giant_spider: 'Spider nest', zombie: 'Old graveyard', skeleton: 'Bone yard',
  ghost: 'Haunted graves', ghoul: 'Ghoul pit', hill_giant: 'Giants\' camp', ogre: 'Ogre camp', moss_giant: 'Moss giants\' camp', dark_wizard: 'Dark wizards\' circle',
  swamp_witch: 'Witches\' ring', black_knight: 'Black Knights\' outpost', ice_troll: 'Troll crag', bear: 'Bear cave', wolf: 'Wolf den', frost_wolf: 'Frost wolf den',
};
function lairDecor(kind, cx, cz, type) {
  const B = WB.B, H = (x, z) => heightAt(x, z);
  const tent = (x, z, col, ry) => { const y = H(x, z); B.cone(2.0, 2.6, 4, col, x, y + 1.3, z, ry); B.box(0.12, 2.9, 0.12, '#4e3420', x, y + 1.45, z); B.box(0.9, 1.2, 0.08, '#2a1a10', x + Math.sin(ry + 0.785) * 1.3, y + 0.6, z + Math.cos(ry + 0.785) * 1.3, ry + 0.785); WB.blockCircle(x, z, 1.7); };
  const fire = (x, z, big) => { const y = H(x, z), r = big ? 1.4 : 0.9;
    for (let i = 0; i < 8; i++) B.blob(big ? 0.3 : 0.22, '#7a756c', x + Math.sin(i * 0.785) * r, y + 0.12, z + Math.cos(i * 0.785) * r, 1, 0.6, 1);
    B.boxR(r * 1.4, 0.18, 0.18, '#4a3018', x, y + 0.15, z, 0, 0.5, 0); B.boxR(r * 1.4, 0.18, 0.18, '#4a3018', x, y + 0.15, z, 0, -0.6, 0);
    B.blob(big ? 0.55 : 0.36, '#ff8a2a', x, y + 0.35, z, 1, 1.3, 1, 'glow'); B.blob(big ? 0.3 : 0.2, '#ffd060', x, y + 0.55, z, 1, 1.4, 1, 'glow'); WB.blockCircle(x, z, r * 0.8); };
  const crate = (x, z) => { const y = H(x, z); B.box(0.9, 0.9, 0.9, '#8a6a42', x, y + 0.45, z, rnd()); WB.blockCircle(x, z, 0.6); };
  const barrel = (x, z) => { const y = H(x, z); B.cyl(0.45, 0.4, 1.0, 8, '#6e4a28', x, y + 0.5, z); WB.blockCircle(x, z, 0.5); };
  const bones = (x, z) => { const y = H(x, z); for (let i = 0; i < 3; i++) B.boxR(0.7, 0.1, 0.1, '#e8e0c8', x + R(-0.6, 0.6), y + 0.06, z + R(-0.6, 0.6), 0, rnd() * 3, 0); B.blob(0.2, '#e8e0c8', x, y + 0.15, z); };
  const rock = (x, z, s, col = '#7a756c') => { const y = H(x, z); B.blob(s, col, x, y + s * 0.4, z, 1.2, 0.8, 1); if (s > 0.7) WB.blockCircle(x, z, s * 0.9); };
  const deadTree = (x, z) => { const y = H(x, z); B.cyl(0.25, 0.4, 4, 6, '#3a2e24', x, y + 2, z); for (let i = 0; i < 4; i++) B.boxR(0.12, 1.6, 0.12, '#3a2e24', x + Math.sin(i * 1.6) * 0.5, y + 3.2 + i * 0.2, z + Math.cos(i * 1.6) * 0.5, Math.cos(i * 1.6) * 0.7, 0, -Math.sin(i * 1.6) * 0.7); WB.blockCircle(x, z, 0.5); };
  const grave = (x, z, ry) => { const y = H(x, z); B.box(0.7, 1.0, 0.18, '#8a8680', x, y + 0.5, z, ry); B.box(0.9, 0.25, 1.8, '#5a4a32', x + Math.sin(ry) * 1.0, y + 0.1, z + Math.cos(ry) * 1.0, ry); WB.blockCircle(x, z, 0.45); };
  const web = (x, z) => { const y = H(x, z); for (let i = 0; i < 4; i++) B.boxR(3.0, 0.04, 0.04, '#e8e8f0', x, y + 1.6 + i * 0.3, z, 0, i * 0.785, 0.2); B.blob(0.35, '#f0f0e8', x + 0.8, y + 0.3, z - 0.5); B.blob(0.28, '#f0f0e8', x - 0.6, y + 0.25, z + 0.7); };
  const stone = (x, z, h, col) => { const y = H(x, z); B.box(0.9, h, 0.7, col, x, y + h / 2, z, rnd() * 3); WB.blockCircle(x, z, 0.6); };
  const ring = (n, r, f) => { for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + 0.3; f(cx + Math.sin(a) * r, cz + Math.cos(a) * r, a); } };
  switch (kind) {
    case 'camp': {
      const col = type === 'goblin' ? '#7a6a3a' : type === 'pirate' ? '#c8c0a8' : '#a8783a';
      fire(cx, cz, false);
      tent(cx + 5, cz + 1, col, 0.3); tent(cx - 4.5, cz + 3, col, 1.2); if (rnd() < 0.6) tent(cx - 1, cz - 5, col, 2.2);
      crate(cx + 3, cz - 3.5); barrel(cx + 4, cz - 2.6); if (type === 'goblin') { const y = H(cx - 3, cz - 3); B.box(0.15, 3, 0.15, '#4e3420', cx - 3, y + 1.5, cz - 3); B.box(0.9, 0.7, 0.05, '#4a7a2a', cx - 2.5, y + 2.6, cz - 3); }
      if (type === 'pirate') { const y = H(cx - 3, cz - 3); B.box(0.15, 3.4, 0.15, '#4e3420', cx - 3, y + 1.7, cz - 3); B.box(1.1, 0.7, 0.05, '#1a1a1a', cx - 2.4, y + 3, cz - 3); barrel(cx + 2, cz + 4); }
      break;
    }
    case 'junk': crate(cx + 1, cz); barrel(cx - 1, cz + 1); crate(cx, cz - 1.4); bones(cx + 2, cz + 2); break;
    case 'nest': ring(4, 4.5, (x, z) => web(x, z)); deadTree(cx, cz); bones(cx + 2, cz - 1); bones(cx - 2, cz + 1.5); break;
    case 'grave': {
      for (let r = -1; r <= 1; r++) for (let c = -1; c <= 1; c++) if (rnd() < 0.85) grave(cx + c * 2.6, cz + r * 3.2, 0);
      deadTree(cx + 6, cz - 3);
      for (let i = -4; i <= 4; i++) if (rnd() < 0.6) { const x = cx + i * 1.4, z = cz - 6, y = H(x, z); B.box(0.12, 1.0, 0.12, '#4a3a2a', x, y + 0.5, z); }
      break;
    }
    case 'den': ring(7, 3.6, (x, z, a) => { if (Math.abs(Math.sin(a)) < 0.3 && Math.cos(a) > 0) return; rock(x, z, R(0.9, 1.4), type === 'frost_wolf' ? '#c8d4e0' : '#7a756c'); }); bones(cx, cz); bones(cx + 1.2, cz - 0.8); break;
    case 'giants': fire(cx, cz, true); ring(5, 5, (x, z) => rock(x, z, R(0.8, 1.2))); bones(cx + 2.5, cz + 2); bones(cx - 2.5, cz - 1.5); { const y = H(cx + 4, cz - 4); B.boxR(5, 0.8, 0.8, '#5a3a22', cx + 4, y + 0.4, cz - 4, 0, 0.6, 0); } break;
    case 'circle': ring(6, 4.5, (x, z) => stone(x, z, R(1.8, 2.6), type === 'swamp_witch' ? '#5a6a4a' : '#6a6672')); { const y = H(cx, cz); B.box(0.6, 2.4, 0.6, '#2a2238', cx, y + 1.2, cz); B.blob(0.35, type === 'swamp_witch' ? '#7aff8a' : '#b06aff', cx, y + 2.7, cz, 1, 1, 1, 'glow'); WB.blockCircle(cx, cz, 0.6); } break;
    case 'ice': ring(6, 4, (x, z) => { const y = H(x, z), h = R(1.4, 2.8); B.cone(0.6, h, 5, '#bfe0f4', x, y + h / 2, z); WB.blockCircle(x, z, 0.5); }); rock(cx, cz, 1.0, '#c8d4e0'); break;
    case 'sand': ring(5, 4.5, (x, z) => rock(x, z, R(0.7, 1.2), '#b8946a')); bones(cx, cz); bones(cx - 2, cz + 2); break;
    case 'glade': ring(6, 4, (x, z) => { const y = H(x, z); B.cyl(0.12, 0.16, 1.0, 6, '#e8e0d0', x, y + 0.5, z); B.blob(0.55, '#6ae0ff', x, y + 1.1, z, 1.4, 0.5, 1.4, 'glow'); }); break;
    case 'bog': deadTree(cx + 3, cz - 2); deadTree(cx - 3.5, cz + 2.5); for (let i = 0; i < 5; i++) { const px = cx + R(-2, 2), pz = cz + R(-2, 2); B.blob(0.7, '#3a4a2a', px, H(px, pz) + 0.02, pz, 1.4, 0.08, 1.4); } break;
    case 'outpost': {
      const y = H(cx, cz);
      B.box(6, 3.2, 0.9, '#4a4a50', cx, y + 1.6, cz - 3); B.box(0.9, 2.2, 4, '#4a4a50', cx - 3, y + 1.1, cz - 1); WB.blockRect(cx - 3.5, cz - 3.5, cx + 3, cz - 2.5); WB.blockRect(cx - 3.5, cz - 3, cx - 2.5, cz + 1);
      B.box(0.15, 4, 0.15, '#2a2a2a', cx + 2.5, y + 2, cz + 1); B.box(1.2, 0.8, 0.05, '#1a1a1a', cx + 3.1, y + 3.4, cz + 1); fire(cx + 1, cz + 3, false);
      break;
    }
  }
}
/** Monster lairs across the island, created lazily when you get close. Returns how many lairs were made. */
function populateWorld() {
  const avoid = [];
  for (const n of G.npcs) if (n.pos) avoid.push([n.pos.x, n.pos.z, 30]);
  for (const sp of ENEMY_SPAWNS) avoid.push([sp.x, sp.z, 22]);
  for (const l of LAZY) avoid.push([l.x, l.z, 28]);                     // townsfolk
  for (const [sx, sz] of SITES) avoid.push([sx, sz, 55]);                // markets, castles, villages
  for (const [cx2, cz2] of CITIES) avoid.push([cx2, cz2, 100]);
  const STEP = 50;
  let packs = 0;
  const lairs = [];
  const siteOk = (cx, cz, minHome = 100, roadMin = 16, penMargin = 34) => {
    if (Math.hypot(cx, cz) < minHome) return false;                          // Lumhaven (the castle and its town) stays free of monsters
    if (HUBS.some(([hx, hz]) => Math.hypot(hx - cx, hz - cz) < 75) || inCity(cx, cz, 30) || regionAt(cx, cz).safe) return false;
    if (cx < -60 && cz < -80) return false;                                  // Ashlands (hand-placed)
    if (Math.abs(cx - 8) < 100 && cz < -50 && cz > -300) return false;       // the Dwarven Mine canyon and its ridges: miners only
    if (roadDist(cx, cz) < roadMin || regionAt(cx, cz).dungeon || avoid.some(([ax, az, ar]) => Math.hypot(ax - cx, az - cz) < ar)) return false;
    if (lairs.some(([lx, lz]) => Math.hypot(lx - cx, lz - cz) < 40)) return false;
    if (WB.W.roadAvoid.some((b) => cx > b.x0 - penMargin && cx < b.x1 + penMargin && cz > b.z0 - penMargin && cz < b.z1 + penMargin)) return false;   // never beside the farm pens and the wheat field
    if (WB.W.buildingsMap.some((b) => cx > b.x0 - 22 && cx < b.x1 + 22 && cz > b.z0 - 22 && cz < b.z1 + 22)) return false;
    // a lair needs a patch of open, dry, fairly level ground
    let lo = 1e9, hi = -1e9;
    for (let a = 0; a < 8; a++) for (const rr of [0, 5, 9]) { const x = cx + Math.sin(a * 0.785) * rr, z = cz + Math.cos(a * 0.785) * rr; if (!isWalkable(x, z)) return false; const h = heightAt(x, z); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    return hi - lo < 2.6;
  };
  const makeLair = (cx, cz, type) => {
    const kind = LAIR_OF[type];
    if (kind) {
      for (const t of WB.W.trees) if (!t.removed && Math.hypot(t.pos.x - cx, t.pos.z - cz) < 7) dropTree(t);
      lairDecor(kind, cx, cz, type);
      if (LAIR_NAME[type] && rnd() < 0.5) MAP_LABELS.push({ name: LAIR_NAME[type], x: cx, z: cz - 7, t: 'lm', min: 1.6 });
    }
    const big = type === 'hill_giant' || type === 'ogre' || type === 'moss_giant' || type === 'black_knight' || type === 'ice_troll';
    const n = big ? 2 + Math.floor(rnd() * 3) : type === 'rat' ? 7 + Math.floor(rnd() * 3) : 4 + Math.floor(rnd() * 4);
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + R(-0.3, 0.3), r = R(6.5, 11); ENEMY_SPAWNS.push({ type, x: cx + Math.sin(a) * r, z: cz + Math.cos(a) * r, lazy: true }); }   // round the lair, not on its props
    lairs.push([cx, cz]);
    packs++;
  };
  // 1) the starter ring just outside Lumhaven, like the rats, goblins and spiders round Lumbridge: always there, never far
  // (each in its own place now, like Lumbridge: goblins across the river past the cow field, rats out in the southern fields,
  // spiders in the woods; they used to land at random round the town, e.g. goblins right beside the chapel graveyard)
  { const ring = [['goblin', 205, -30], ['goblin', 280, 60], ['rat', -18, 158], ['rat', 104, 168], ['rat', -122, 150], ['giant_spider', 152, -78], ['giant_spider', 40, 196]];
    for (const [type, tx, tz] of ring) {
      for (let t = 0; t < 160; t++) {
        const a = R(0, Math.PI * 2), r = t * 0.5, cx = tx + Math.sin(a) * r, cz = tz + Math.cos(a) * r;
        if (siteOk(cx, cz, 95, 11)) { makeLair(cx, cz, type); break; }
      }
    } }
  // quest lairs: the monsters a quest sends you after live where the quest says (Bram's spiders, the chapel's zombies, Tamsin's wolves)
  for (const [type, ax, az] of [['giant_spider', 136, -40], ['zombie', 52, 52], ['wolf', 336, 516]]) {
    for (let t = 0; t < 80; t++) {
      const a = rnd() * Math.PI * 2, r = R(30, 64), cx = ax + Math.sin(a) * r, cz = az + Math.cos(a) * r;
      if (siteOk(cx, cz, 80, 16, 24)) { makeLair(cx, cz, type); break; }
    }
  }
  // 2) lairs across the rest of the island, the monster depending on the land and the distance from home
  for (let gx = -780; gx < 780; gx += STEP) for (let gz = -780; gz < 780; gz += STEP) {
    if (rnd() > 0.8) continue;
    let ok = false, cx = 0, cz = 0;
    for (let tries = 0; tries < 6 && !ok; tries++) { cx = gx + R(6, STEP - 6); cz = gz + R(6, STEP - 6); ok = siteOk(cx, cz); }
    if (!ok) continue;
    makeLair(cx, cz, pickType(cx, cz, Math.hypot(cx, cz)));
  }
  return packs;
}

/** The optional world bosses always exist: put back any that a clean-up pass removed, on the nearest walkable tile. */
function ensureBosses() {
  for (const [type, x, z] of [...NEW_BOSSES, ['old_gnarl', 372, -22], ['morwen', -428, 142], ['amunhotep', 131, 672], ['gravel_king', -14, 742], ['gravewarden', -178, 8], ['wraith_lord', -450, 458], ['vazgoroth', -150, -45]]) {
    if (ENEMY_SPAWNS.some((sp) => sp.type === type)) continue;
    let at = null;
    for (let r = 0; r <= 40 && !at; r += 1) for (let k = 0; k < 24 && !at; k++) { const xx = x + Math.sin(k * 0.2618) * r, zz = z + Math.cos(k * 0.2618) * r; if (isWalkable(xx, zz)) at = [xx, zz]; }
    if (at) ENEMY_SPAWNS.push({ type, x: at[0], z: at[1], keep: true });
  }
}
/** Every monster must start on walkable ground and outside buildings: nudge strays to the nearest good tile, drop the rest. */
function tidySpawns() {
  const bm = WB.W.buildingsMap;
  const good = (x, z, keep) => isWalkable(x, z) && (keep || !bm.some((b) => x > b.x0 - 1 && x < b.x1 + 1 && z > b.z0 - 1 && z < b.z1 + 1));
  for (let i = ENEMY_SPAWNS.length - 1; i >= 0; i--) {
    const sp = ENEMY_SPAWNS[i];
    if (!sp.dg && !sp.keep && regionAt(sp.x, sp.z).safe) { ENEMY_SPAWNS.splice(i, 1); continue; }
    if (!sp.dg && !sp.keep && sp.type !== 'cow' && sp.type !== 'chicken' && sp.type !== 'sheep' && WB.W.roadAvoid.some((b) => sp.x > b.x0 - 3 && sp.x < b.x1 + 3 && sp.z > b.z0 - 3 && sp.z < b.z1 + 3)) { ENEMY_SPAWNS.splice(i, 1); continue; }   // no monsters in the fields     // no animals, mobs or enemies inside towns and bases
    if (sp.dg || good(sp.x, sp.z, sp.keep)) continue;      // keep: bosses that stand inside ruins (e.g. the Wraith Lord)
    let fixed = false;
    for (let r = 1; r <= 9 && !fixed; r += 1) for (let k = 0; k < 12 && !fixed; k++) {
      const x = sp.x + Math.sin(k * 0.5236) * r, z = sp.z + Math.cos(k * 0.5236) * r;
      if (good(x, z, sp.keep)) { sp.x = x; sp.z = z; fixed = true; }
    }
    if (!fixed) ENEMY_SPAWNS.splice(i, 1);
  }
}

/** The Runecrafting circle (altars + essence rocks) and the Agility course: two skilling sites near Lumhaven. */
function buildSkillSites() {
  const B = WB.B;
  // the two skilling sites are a short walk from Lumhaven, on the safe side (east / south), not out in the dangerous swamp
  const near = (x, z) => { const d = Math.hypot(x, z); return d > 100 && d < 190 && x > -50 && z > -15; };
  const [rc, ag] = findSite(2, { spacing: 70, rad: 20, flatTol: 3.0, roadMin: 8, roadMax: 120, minOrigin: 100, near, level: 36 });
  if (rc) {
    const { cx, cz } = rc, y = heightAt(cx, cz);
    G.sites = G.sites || {}; G.sites.rc = { x: cx, z: cz };
    clearArea(cx, cz, 26);
    PENS.push([cx, cz, 44, 44]);                                                                   // keep farm pens and wheat fields (and their levelled ground) well away
    WB.addFlatZone(cx, cz, 21, y);                                                                 // level ground under the whole circle, so nothing floats and nobody sinks in
    B.cyl(13, 13.5, 0.3, 28, '#8a867c', cx, y - 0.135, cz); B.cyl(10.4, 10.4, 0.3, 28, '#a8a49a', cx, y - 0.12, cz); B.cyl(3.6, 3.8, 0.3, 16, '#6e6a60', cx, y - 0.105, cz);   // paving tops at y+0.015 / +0.03 / +0.045: no flicker, feet stay on top
    MAP_LABELS.push({ name: 'Runecrafting Circle', x: cx, z: cz - 14, t: 'svc', min: 0.8 });
    // a glowing rune ring set in the paving, a ring of standing stones with a carved glyph each, and a floating crystal at the heart
    B.add(new THREE.RingGeometry(10.55, 10.85, 56), '#b8a0ff', cx, y + 0.05, cz, -Math.PI / 2, 0, 0, 1, 1, 1, 'glow', 0);
    B.add(new THREE.RingGeometry(3.9, 4.1, 32), '#b8a0ff', cx, y + 0.06, cz, -Math.PI / 2, 0, 0, 1, 1, 1, 'glow', 0);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2, sx = cx + Math.sin(a) * 12.4, sz = cz + Math.cos(a) * 12.4;
      if (roadDist(sx, sz) < 3.2) continue;                                   // leave the way in open
      const hgt = 2.2 + (i % 3) * 0.35;
      B.box(0.9, hgt, 0.55, '#7a766c', sx, y + hgt / 2, sz, a); B.box(1.05, 0.25, 0.7, '#8a867c', sx, y + hgt + 0.1, sz, a);
      B.box(0.32, 0.32, 0.04, ALTARS[i % ALTARS.length][5], sx - Math.sin(a) * 0.29, y + hgt * 0.62, sz - Math.cos(a) * 0.29, a, 'glow', 0);
      WB.blockCircle(sx, sz, 0.55);
    }
    { const cr = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), new THREE.MeshBasicMaterial({ color: 0xc8b8ff, transparent: true, opacity: 0.85 }));
      cr.position.set(cx, y + 1.6, cz); WB.scene.add(cr); addSpinner(cr, 'y', 0.8, 0.15); }
    ALTARS.forEach((al, i) => {
      const a = (i / ALTARS.length) * Math.PI * 2 + 0.3, x = cx + Math.sin(a) * 9, z = cz + Math.cos(a) * 9, col = al[5];
      B.box(2.4, 1.2, 2.4, '#6a665c', x, y + 0.6, z); B.box(1.7, 0.2, 1.7, '#8a867c', x, y + 1.3, z); B.cone(0.5, 1.4, 5, col, x, y + 2.1, z, a, 'glow', 0);
      WB.blockCircle(x, z, 1.5);
      WB.registerEntity({ kind: 'object', name: al[1], pos: new THREE.Vector3(x, y, z), radius: 1.3, hitR: 1.7, height: 2.4, range: 2.6,
        options: () => [{ label: 'Craft-rune', target: al[1], color: '#00ffff', fn: () => craftRunes(al) }, ...(hasItem('tiara') ? [{ label: 'Bind-tiara', target: al[1], color: '#00ffff', fn: () => bindTiara(al) }] : []), { label: 'Examine', target: al[1], color: '#00ffff', instant: true, fn: () => log(`An altar that turns rune essence into ${al[0].replace('_', ' ')}s. (Runecrafting level ${al[2]})`) }] });
    });
    // like old-school RuneScape there is no essence here: Wizard Orrin teleports you to the Rune Essence Mine, and each altar needs its talisman
    registerNpcLines({ wizard_orrin: ['Wizard Orrin', 'Rune essence is found in only one place: a hidden mine I can send you to. Say the word and you\'re there.', 'Each altar answers only to its own talisman. Carry one, or bind it into a tiara and wear that instead.', 'Talismans turn up on all kinds of monsters. Air talismans I can spare: just ask.', 'More runes from each essence as your level climbs: two air runes at level 11, three at 22...'] }, { wizard_orrin: 'runeshop' });
    WB.addNPC('wizard_orrin', 'Wizard Orrin', cx + 2, cz - 2.5, { tunic: '#3a3a9a', legs: '#2a2a6a', hair: '#d8d8d8', beard: '#d8d8d8', gear: { head: 'wizard_hat', body: 'wizard_robe', weapon: 'staff' } }, { wander: 1.5, extra: [
      { label: 'Teleport', fn: () => enterMine('Wizard Orrin') },
      { label: 'Trade', fn: () => openShop('runeshop') },
      { label: 'Get-talisman', fn: () => { if (hasItem('air_talisman')) { log('Orrin: "You already have an air talisman, friend."'); return; } if (addItem('air_talisman', 1)) log('Orrin: "Here: an air talisman. It opens the Air altar for you."', { color: '#c8b8ff' }); } },
    ] });
  }
  if (ag) {
    const { cx, cz } = ag, y0 = heightAt(cx, cz);
    clearArea(cx, cz, 30);
    MAP_LABELS.push({ name: 'Agility Course', x: cx, z: cz - 6, t: 'svc', min: 0.8 });
    PENS.push([cx, cz, OBSTACLES.length * 7 + 20, 26]);
    const x0 = cx - OBSTACLES.length * 3.5;
    OBSTACLES.forEach((ob, i) => {
      const x = x0 + i * 7 + 3.5, z = cz, y = heightAt(x, z);
      const wood = '#7a5530', rope = '#c8b070';
      if (i === 0) { B.add(cylGeo(0.4, 0.4, 5, 8), wood, x, y + 0.75, z, Math.PI / 2, 0, 0, 1, 1, 1); for (const e of [-2.3, 2.3]) { B.box(0.9, 0.5, 0.3, '#5a3e22', x, y + 0.25, z + e); } }   // a log lying across two trestles
      else if (i === 1) { B.box(0.2, 3.2, 0.2, wood, x, y + 1.6, z - 2.2); B.box(0.2, 3.2, 0.2, wood, x, y + 1.6, z + 2.2); B.box(0.1, 2.6, 4.4, rope, x, y + 1.7, z); }
      else if (i === 2) { B.cyl(0.35, 0.5, 3.6, 7, wood, x, y + 1.8, z); B.boxR(0.3, 0.3, 4.4, wood, x, y + 3.0, z, 0.08, 0, 0); for (const [lx, lz] of [[0, -2], [0, 2], [0.4, 0], [-0.4, 0.8]]) B.blob(0.8, '#3f7a30', x + lx, y + 3.7, z + lz); }
      else if (i === 3) { B.box(0.25, 2.4, 0.25, wood, x, y + 1.2, z - 2.4); B.box(0.25, 2.4, 0.25, wood, x, y + 1.2, z + 2.4); B.box(0.12, 0.12, 4.8, rope, x, y + 2.4, z); }
      else if (i === 4) { B.box(0.8, 1.4, 4.6, '#8a867c', x, y + 0.7, z); }
      else { B.add(cylGeo(0.9, 0.9, 4.6, 12), '#6a665c', x, y + 0.9, z, Math.PI / 2, 0, 0, 1, 1, 1); for (const e of [-2.31, 2.31]) B.add(cylGeo(0.62, 0.62, 0.04, 12), '#1a1a1a', x, y + 0.9, z + e, Math.PI / 2, 0, 0, 1, 1, 1); }   // a pipe lying on its side
      WB.blockRect(x - 0.6, z - 2.4, x + 0.6, z + 2.4);
      WB.registerEntity({ kind: 'object', name: ob[0], pos: new THREE.Vector3(x, y, z), radius: 0.8, hitR: 2.2, height: 2.4, range: 2.6,
        options: () => [{ label: ob[3], target: ob[0], color: '#00ffff', fn: () => agilityObstacle(i, { pos: { x, z } }) }, { label: 'Examine', target: ob[0], color: '#00ffff', instant: true, fn: () => log(`${ob[0]}. (Agility level ${ob[1]})`) }] });
    });
    // a training yard: a rope fence that follows the ground (open at both ends), a sign at the start, and a bench
    { const W2 = OBSTACLES.length * 7 + 8, hw = W2 / 2, H = (x, z) => heightAt(x, z);
      for (const fz of [cz - 7, cz + 7]) {
        const n = 12;
        for (let i = 0; i <= n; i++) {
          const fx = cx - hw + (W2 * i) / n, py = H(fx, fz);
          if (roadDist(fx, fz) < 3.2) continue;                                              // open where a trail crosses the yard
          B.box(0.22, 1.3, 0.22, '#6a4a2a', fx, py + 0.6, fz);
          if (i < n && roadDist(fx + W2 / n, fz) >= 3.2) { const mx = fx + W2 / n / 2, my = (py + H(fx + W2 / n, fz)) / 2; B.box(W2 / n, 0.07, 0.07, '#c8b070', mx, my + 1.05, fz); }
        }
      }
      const sx = cx - hw - 1.5, sy = H(sx, cz);
      B.box(0.25, 2.2, 0.25, '#6a4a2a', sx, sy + 1.1, cz); B.box(0.18, 1.0, 3.2, '#8a6a3a', sx, sy + 2.3, cz); B.box(0.2, 0.5, 2.4, '#e8d8a8', sx + 0.02, sy + 2.3, cz);
      B.box(2.4, 0.5, 0.8, '#8a867c', cx, H(cx, cz + 5.8) + 0.25, cz + 5.8);
      // Coach Fen by the start sign: lap tips, and Graceful clothing for Marks of grace
      registerNpcLines({ coach_fen: ['Coach Fen', 'Start at the log balance and go east, one obstacle after another. Every lap counts!', 'Find Marks of grace on your laps and bring them to me for a Graceful outfit: +10% Agility XP with the full set.', 'Slipping is part of learning. You will stop falling off by level 20.'] });
      let fx = sx - 2.5, fz = cz + 2.5; for (let r = 1; r < 12 && !isWalkable(fx, fz); r++) for (let k = 0; k < 12; k++) { const a = k / 12 * 6.283, qx = sx - 2.5 + Math.sin(a) * r * 0.7, qz = cz + 2.5 + Math.cos(a) * r * 0.7; if (isWalkable(qx, qz) && roadDist(qx, qz) > 2) { fx = qx; fz = qz; break; } }
      WB.addNPC('coach_fen', 'Coach Fen', fx, fz, { tunic: '#2f8a4f', legs: '#2f5a3a', hair: '#c8a050' }, { wander: 1.2, extra: [{ label: 'Trade', fn: () => openGraceShop() }] }); }
    void y0;
  }
}

/**
 * The Thornbury Ridge Agility course (Agility 30+): six bigger obstacles in a fenced yard south of Thornbury, crossed west to east
 * like the Lumhaven course. Stepping stones over a pit, a climbing wall, a rope swing, a ledge round a rock, a zip line, hurdles.
 */
function buildRidgeCourse() {
  const near = (x, z) => Math.hypot(x - 330, z + 10) < 120 && !inCity(x, z, 12) && Math.hypot(x, z) > 220;
  const [site] = findSite(1, { spacing: 60, rad: 28, flatTol: 3.5, roadMin: 8, roadMax: 90, minOrigin: 200, near, level: 34 });
  if (!site) return;
  const { cx, cz } = site, B = WB.B, H = (x, z) => heightAt(x, z), n = OBSTACLES2.length;
  clearArea(cx, cz, 30);
  G.sites = G.sites || {}; G.sites.ag2 = { x: cx, z: cz };
  MAP_LABELS.push({ name: 'Ridge Agility Course (30)', x: cx, z: cz - 6, t: 'svc', min: 0.8 });
  PENS.push([cx, cz, n * 7 + 20, 26]);
  const x0 = cx - n * 3.5, wood = '#7a5530', stone = '#8a867c', rope = '#c8b070', S = (w, h, d, c, x, y, z, ry = 0) => B.box(w, h, d, c, x, y, z, ry, 'solid', 0);
  OBSTACLES2.forEach((ob, i) => {
    const x = x0 + i * 7 + 3.5, z = cz, y = H(x, z);
    if (i === 0) { S(5.4, 0.3, 4.8, '#3a2e24', x, y - 0.05, z); for (let k = 0; k < 4; k++) B.cyl(0.55, 0.65, 0.5, 8, '#9a968c', x - 2.1 + k * 1.4, y + 0.2, z + (k % 2 ? 0.5 : -0.5), 'solid', 0); }   // stones across a muddy pit
    else if (i === 1) { S(1.0, 3.2, 4.6, stone, x, y + 1.6, z); S(1.2, 0.25, 4.8, wood, x, y + 3.25, z); for (let k = 0; k < 8; k++) S(0.12, 0.12, 0.2, '#5a564c', x - 0.55, y + 0.5 + (k % 4) * 0.7, z - 1.6 + Math.floor(k / 4) * 3.2 + (k % 2) * 0.4); }   // a wall with hand-holds
    else if (i === 2) { for (const e of [-2.4, 2.4]) S(0.3, 4.8, 0.3, wood, x, y + 2.4, z + e); S(0.3, 0.3, 5.1, wood, x, y + 4.8, z); S(0.06, 3.0, 0.06, rope, x, y + 3.3, z); S(4.6, 0.12, 4.2, '#4a3a2a', x, y + 0.04, z); }   // a rope swing over a mud pit
    else if (i === 3) { B.blob(1.7, '#7a766c', x, y + 1.4, z, 0.7, 1.3, 1.5); S(1.8, 0.14, 0.45, wood, x, y + 2.6, z + 2.3); S(1.8, 0.14, 0.45, wood, x, y + 2.6, z - 2.3); }   // a rock outcrop with ledges round it
    else if (i === 4) { S(0.4, 3.4, 0.4, wood, x - 2.6, y + 1.7, z - 2.2); S(0.4, 2.2, 0.4, wood, x + 2.6, y + 1.1, z - 2.2); B.boxR(5.4, 0.05, 0.05, '#4a4a50', x, y + 2.8, z - 2.2, 0, 0, -0.22, 'solid', 0); S(1.0, 0.1, 4.4, wood, x, y + 0.6, z); S(0.15, 0.6, 0.15, wood, x, y + 0.3, z - 2); S(0.15, 0.6, 0.15, wood, x, y + 0.3, z + 2); }   // a zip line over a low barrier
    else { for (const dx of [-1.6, 0, 1.6]) { S(0.12, 0.9, 0.12, wood, x + dx, y + 0.45, z - 2.2); S(0.12, 0.9, 0.12, wood, x + dx, y + 0.45, z + 2.2); S(0.1, 0.12, 4.4, '#e8e0c8', x + dx, y + 0.85, z); } }   // hurdles
    WB.blockRect(x - 0.6, z - 2.4, x + 0.6, z + 2.4);
    WB.registerEntity({ kind: 'object', name: ob[0], pos: new THREE.Vector3(x, y, z), radius: 0.8, hitR: 2.2, height: 2.4, range: 2.6,
      options: () => [{ label: ob[3], target: ob[0], color: '#00ffff', fn: () => agilityObstacle(i, { pos: { x, z } }, 1) }, { label: 'Examine', target: ob[0], color: '#00ffff', instant: true, fn: () => log(`${ob[0]}. (Agility level ${ob[1]}: the Ridge course)`) }] });
  });
  // a rope fence down both sides and a start sign
  const W2 = n * 7 + 8, hw = W2 / 2;
  for (const fz of [cz - 7, cz + 7]) for (let i = 0; i <= 12; i++) {
    const fx = cx - hw + (W2 * i) / 12, py = H(fx, fz); if (roadDist(fx, fz) < 3.2) continue;
    S(0.22, 1.3, 0.22, '#6a4a2a', fx, py + 0.6, fz);
    if (i < 12 && roadDist(fx + W2 / 12, fz) >= 3.2) S(W2 / 12, 0.07, 0.07, rope, fx + W2 / 24, (py + H(fx + W2 / 12, fz)) / 2 + 1.05, fz);
  }
  const sx = cx - hw - 1.5, sy = H(sx, cz); S(0.25, 2.2, 0.25, '#6a4a2a', sx, sy + 1.1, cz); S(0.18, 1.0, 3.2, '#8a6a3a', sx, sy + 2.3, cz); S(0.2, 0.5, 2.4, '#c8402a', sx + 0.02, sy + 2.3, cz);
  WB.blockCircle(sx, cz, 0.4);
}

/** Clears trees (hand-placed or scattered) that stand on a road or path. */
function clearTreesFromPaths() {
  let n = 0;
  for (const t of WB.W.trees) {
    if (t.removed || roadDist(t.pos.x, t.pos.z) >= 5.5) continue;
    t.removed = true; t.depleted = false;
    t.group.removeFromParent();
    t.ao?.removeFromParent();
    unregisterEntity(t);
    const r = (t.radius || 0.6) + 0.5;
    WB.unblockRect(t.pos.x - r, t.pos.z - r, t.pos.x + r, t.pos.z + r);   // un-block the trunk's tile
    n++;
  }
  return n;
}

/** A footpath from every door to the nearest road, so every building is easy to reach. */
function connectDoors() {
  let n = 0;
  // join every door to the MAIN trail network (the roads that exist before any door path), never to another door's path,
  // so houses are never linked only to each other in a little dead end
  const net = SEGS.slice();
  const nearestNet = (x, z) => {
    let best = null, bd = 1e9;
    for (const [ax, az, bx, bz] of net) {
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)), px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
      if (d < bd) { bd = d; best = { x: px, z: pz, d }; }
    }
    return best;
  };
  for (const d of WB.W.doors || []) {
    if (d.skip) continue;
    if (Math.abs(d.x) < 30 && Math.abs(d.z) < 30) continue;                    // castle courtyard is paved
    const near = nearestNet(d.x, d.z);
    if (near && near.d < 2.5) continue;
    if (!near || near.d > 130) continue;
    // step straight out of the door first so the path never cuts through its own building
    const out = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] }[d.side] || [0, 1];
    const ox = d.x + out[0] * 3.5, oz = d.z + out[1] * 3.5;
    addRoadSegment(d.x, d.z, ox, oz);
    addRoadSegment(ox, oz, near.x, near.z);
    n++;
  }
  return n;
}

// ---------------------------------------------------------------------------
// MARKET TOWNS & CASTLES
// ---------------------------------------------------------------------------
const SITES = [];
function findSite(count, { spacing, rad, flatTol, roadMin, roadMax, minOrigin = 120, near = null, level = 0 }) {
  const out = [], bm = WB.W.buildingsMap;
  const cands = [];
  for (let gx = -740; gx <= 740; gx += 40) for (let gz = -740; gz <= 740; gz += 40) cands.push([gx + R(-14, 14), gz + R(-14, 14)]);
  for (const [cx, cz] of cands) {
    if (out.length >= count) break;
    if (Math.hypot(cx, cz) < minOrigin || (cx < -60 && cz < -80)) continue;
    if (!isWalkable(cx, cz) || regionAt(cx, cz).dungeon) continue;
    if (Math.abs(cx - 8) < 90 && cz < -62 && cz > -290) continue;              // the Dwarven Mine canyon: no market squares or castles
    if (cx < -60 && Math.abs(cz) < 75) continue;                              // nor beside Goblin Village and the crypt
    if (near && !near(cx, cz)) continue;
    if (SITES.some(([sx, sz]) => Math.hypot(sx - cx, sz - cz) < spacing)) continue;
    if (bm.some((b) => Math.hypot((b.x0 + b.x1) / 2 - cx, (b.z0 + b.z1) / 2 - cz) < rad + 22)) continue;
    const nr = nearestRoadPoint(cx, cz); if (!nr || nr.d < roadMin || nr.d > roadMax) continue;
    let lo = 1e9, hi = -1e9, ok = true;
    for (let a = 0; a < 16 && ok; a++) for (const rr of [rad * 0.4, rad]) { const x = cx + Math.sin(a * 0.3927) * rr, z = cz + Math.cos(a * 0.3927) * rr; if (!isWalkable(x, z)) { ok = false; break; } const h = heightAt(x, z); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    if (!ok || hi - lo > flatTol) continue;
    if (inPen(cx, cz, rad + 6, rad + 6, 6)) continue;                       // not in or beside an animal pen
    let yy = hi;
    if (level) {                                                           // level the ground so the town sits flush with it, not on a raised platform
      let sum = 0, n = 0; for (let a = 0; a < 12; a++) for (const rr of [0, rad * 0.5, rad]) { sum += heightAt(cx + Math.sin(a * 0.5236) * rr, cz + Math.cos(a * 0.5236) * rr); n++; }
      yy = Math.max(0.35, sum / n);
      WB.addFlatZone(cx, cz, level, yy);
    }
    SITES.push([cx, cz]); out.push({ cx, cz, nr, y: yy });
  }
  return out;
}
const lastDoorSkip = () => { const D = WB.W.doors; if (D.length) D[D.length - 1].skip = true; };
const AWN = ['#c8402a', '#2a6ac8', '#d8a838', '#3a9a5a', '#a83aa8', '#e87a2a'];
// ---- old-school market stalls: each sells (and can be stolen from) one kind of thing, like Ardougne market ----
export const STALL_TYPES = {
  baker: { name: "Baker's stall", lvl: 5, xp: 16, respawn: 3, loot: [['bread', 1], ['cake', 1]], awn: '#c8a050', goods: ['#c89a5a', '#e8c88a', '#a8703a'] },
  silk: { name: 'Silk stall', lvl: 20, xp: 24, respawn: 6, loot: [['silk', 1]], awn: '#c8402a', goods: ['#e04a8a', '#4a8ae0', '#e8d84a'] },
  fur: { name: 'Fur stall', lvl: 35, xp: 36, respawn: 10, loot: [['fur', 1]], awn: '#6a4a2a', goods: ['#8a6a4a', '#d8d0c0', '#5a4a3a'] },
  silver: { name: 'Silver stall', lvl: 50, xp: 54, respawn: 20, loot: [['silver_bar', 1]], awn: '#8a9aaa', goods: ['#d8dde4', '#b8c0c8', '#e8ecf0'] },
  spice: { name: 'Spice stall', lvl: 65, xp: 81, respawn: 30, loot: [['spice', 1]], awn: '#e87a2a', goods: ['#c84a1a', '#e8a83a', '#8a3a1a'] },
  gem: { name: 'Gem stall', lvl: 75, xp: 160, respawn: 60, loot: [['uncut_sapphire', 1], ['uncut_sapphire', 1], ['uncut_emerald', 1], ['uncut_ruby', 1]], awn: '#3a5ab8', goods: ['#3a5ae8', '#3ac85a', '#e83a4a'] },
};
const STALL_ORDER = ['baker', 'silk', 'fur', 'silver', 'spice', 'gem'];
function stealFrom(st, ent) {
  const p = G.player; if (!p || p.dead) return;
  if (G.time < (p.stunUntil || 0)) { log('You are stunned!'); return; }
  const lv = (G.skills.thieving && G.skills.thieving.level) || 1;
  if (lv < st.lvl) { log(`You need a Thieving level of ${st.lvl} to steal from the ${st.name.toLowerCase()}.`, { color: '#ff6060' }); return; }
  if (G.time < (ent.emptyUntil || 0)) { log('The stall is empty. Wait for the owner to restock it.'); return; }
  p.triggerAnim('pickup');
  // the stall owner may spot you: more often at low levels
  if (Math.random() < Math.max(0.05, 0.35 - (lv - st.lvl) * 0.012)) {
    p.stunUntil = G.time + 2.4; const dmg = 1 + Math.floor(Math.random() * 3); p.hp = Math.max(1, p.hp - dmg); Bus.emit('hp');
    log(`"Hey! Get your hands off there!" The stall owner catches you and clips you round the ear. (-${dmg} HP)`, { color: '#ff9f6a' });
    return;
  }
  const [id, n] = st.loot[Math.floor(Math.random() * st.loot.length)];
  if (!addItem(id, n)) { log('Your pack is full.', { color: '#ff6060' }); return; }
  import('./skills.js').then((m) => m.addXp('thieving', st.xp));
  ent.emptyUntil = G.time + st.respawn;
  log(`You steal from the ${st.name.toLowerCase()}.`);
}
function typedStall(x, z, y, type, faceZ) {
  const st = STALL_TYPES[type];
  stall(x, z, y, st.awn, faceZ, st.goods);
  const ent = { kind: 'object', name: st.name, pos: new THREE.Vector3(x, y, z), radius: 1.4, hitR: 1.6, height: 2.6, range: 2.2,
    options: () => [{ label: 'Steal-from', target: st.name, color: '#00ffff', fn: () => stealFrom(st, ent) }, { label: 'Examine', target: st.name, color: '#00ffff', instant: true, fn: () => log(`${st.name}. (Thieving level ${st.lvl})`) }] };
  WB.registerEntity(ent);
}
function stall(x, z, y, awning, faceZ, goods) {
  const B = WB.B, f = faceZ > 0 ? 1 : -1;
  B.box(2.8, 0.2, 1.3, '#4e3420', x, y + 0.1, z);                                        // base platform
  B.box(2.6, 0.9, 1.0, '#7a5530', x, y + 0.65, z); B.box(2.7, 0.1, 1.1, '#9a7442', x, y + 1.15, z);   // counter + top
  for (const [dx, dz] of [[-1.3, -0.62], [1.3, -0.62], [-1.3, 0.62], [1.3, 0.62]]) B.box(0.12, 2.5, 0.12, '#4e3420', x + dx, y + 1.35, z + dz);
  // striped canvas awning, sloping towards the customer
  for (let i = 0; i < 6; i++) B.box(0.52, 0.1, 1.9, i % 2 ? '#f2ead6' : awning, x - 1.3 + 0.26 + i * 0.52, y + 2.62 - f * 0.0, z + f * 0.1);
  for (let i = 0; i < 6; i++) B.box(0.52, 0.34, 0.08, i % 2 ? '#f2ead6' : awning, x - 1.3 + 0.26 + i * 0.52, y + 2.44, z + f * 1.04);   // scalloped front valance
  // wares on the counter + crates and a barrel beside the stall
  for (let i = 0; i < 4; i++) B.box(0.4, 0.28, 0.35, goods ? goods[i % goods.length] : pickOf(['#c8402a', '#e8c84a', '#6aa84a', '#c89a5a', '#a8c8e8']), x - 0.95 + i * 0.62, y + 1.34, z + 0.05);
  B.box(0.6, 0.5, 0.6, '#8a6238', x + 1.75, y + 0.35, z - f * 0.2); B.box(0.5, 0.4, 0.5, '#9a7242', x + 1.8, y + 0.8, z - f * 0.25);
  B.cyl(0.32, 0.36, 0.7, 8, '#6a4424', x - 1.8, y + 0.45, z - f * 0.2);
  WB.blockRect(x - 1.35, z - 0.6, x + 1.35, z + 0.6);
}
function marketTown(site) {
  const { cx, cz, y } = site, B = WB.B, st = styleAt(cx, cz);
  const tname = pickOf(VILLAGE_A) + pickOf(['ton', 'bury', 'minster', 'market', 'ford']) + ' Market';
  // paved plaza: laid flush with the (levelled) ground, with a kerb, a paving ring and cobble stripes
  const py = y + 0.14;   // (every layer of the square sits clearly above the one below, so nothing flickers)
  WB.clipRoadsFromBox(cx - 17.6, cz - 17.6, cx + 17.6, cz + 17.6);   // trails run beside the square, never through it
  B.box(38.6, 1.2, 38.6, '#847f72', cx, y + 0.07 - 0.6, cz);                              // a worn apron of cobbles around the square, flush with the grass
  B.box(34, 1.2, 34, '#9a968a', cx, py - 0.6, cz); WB.decks.push({ x0: cx - 17, x1: cx + 17, z0: cz - 17, z1: cz + 17, y: py });
  WB.W.mapFloors.push({ x0: cx - 17, z0: cz - 17, x1: cx + 17, z1: cz + 17, color: '#9a968a' });
  for (const [kx, kz, kw, kd] of [[0, -17.2, 35, 0.8], [0, 17.2, 35, 0.8], [-17.2, 0, 0.8, 35], [17.2, 0, 0.8, 35]]) B.box(kw, 0.2, kd, '#6e6a60', cx + kx, py - 0.06, cz + kz);   // kerb (a low lip, clearly above the paving)
  B.cyl(10.5, 10.5, 0.14, 28, '#aaa69a', cx, py, cz); B.cyl(7.6, 7.6, 0.22, 28, '#8a867a', cx, py, cz); B.cyl(6.8, 6.8, 0.3, 28, '#b8b4a6', cx, py, cz);   // rings around the fountain
  for (let i = -3; i <= 3; i++) { B.box(0.18, 0.08, 33, '#8a867a', cx + i * 4.6, py, cz); B.box(33, 0.1, 0.18, '#8a867a', cx, py, cz + i * 4.6); }   // paving joints
  // statue fountain in the middle
  B.cyl(3.2, 3.4, 0.9, 14, '#a8a49a', cx, py + 0.45, cz); B.cyl(2.7, 2.7, 0.12, 14, '#3a86b8', cx, py + 0.92, cz);
  B.cyl(0.55, 0.7, 2.6, 8, '#b8b4aa', cx, py + 1.9, cz); B.cyl(1.3, 0.6, 0.4, 10, '#a8a49a', cx, py + 3.3, cz);
  B.box(1.0, 1.0, 0.5, '#c8a030', cx, py + 3.9, cz); WB.blockCircle(cx, cz, 3.4);
  // planters at the corners, benches along the edges and a few trimmed trees
  const FL = ['#e84a5a', '#f0d040', '#f4f4f4', '#d070e0', '#f08a30'];
  [[-14.5, -14.5], [14.5, -14.5], [-14.5, 14.5], [14.5, 14.5]].forEach(([px, pz], i) => {
    B.box(3.2, 0.5, 3.2, '#8a867a', cx + px, py + 0.25, cz + pz); B.box(2.8, 0.1, 2.8, '#4a6a2a', cx + px, py + 0.52, cz + pz);
    for (let f = 0; f < 7; f++) B.box(0.34, 0.34, 0.34, FL[(f + i) % 5], cx + px - 1 + (f % 3) * 1.0, py + 0.78, cz + pz - 0.9 + Math.floor(f / 3) * 0.9);
    WB.blockCircle(cx + px, cz + pz, 1.7);
  });
  for (const [bx, bz, along] of [[-5, -13.2, 1], [5, -13.2, 1], [-5, 13.2, 1], [5, 13.2, 1]]) {
    B.box(2.4, 0.12, 0.6, '#7a5530', cx + bx, py + 0.5, cz + bz); B.box(2.4, 0.5, 0.1, '#6a4524', cx + bx, py + 0.8, cz + bz + (bz > 0 ? 0.28 : -0.28));
    B.box(0.12, 0.5, 0.5, '#4e3420', cx + bx - 1, py + 0.25, cz + bz); B.box(0.12, 0.5, 0.5, '#4e3420', cx + bx + 1, py + 0.25, cz + bz);
    void along;
  }
  for (const [tx, tz] of [[-13.5, -6], [13.5, -6], [-13.5, 6], [13.5, 6]]) {
    B.box(1.4, 0.4, 1.4, '#8a867a', cx + tx, py + 0.2, cz + tz);
    B.cyl(0.22, 0.3, 1.8, 6, '#5a3a22', cx + tx, py + 1.3, cz + tz); B.cone(1.3, 2.4, 6, '#3f8a3f', cx + tx, py + 3.0, cz + tz); B.cone(0.9, 1.6, 6, '#4a9a4a', cx + tx, py + 4.0, cz + tz);
    WB.blockCircle(cx + tx, cz + tz, 0.8);
  }
  // banner poles at the four gates
  [[-17, 0], [17, 0], [0, -17], [0, 17]].forEach(([bx, bz], i) => {
    B.box(0.22, 5.2, 0.22, '#4e3420', cx + bx, py + 2.6, cz + bz); B.box(1.1, 1.8, 0.06, AWN[i], cx + bx + (bx ? 0 : 0.6), py + 4.3, cz + bz + (bx ? 0.6 : 0)); B.box(0.5, 0.5, 0.08, '#e8c84a', cx + bx + (bx ? 0 : 0.6), py + 4.3, cz + bz + (bx ? 0.64 : 0.04));
  });
  // stalls in two rows, each with a vendor
  const trades = ['merchant', 'armourer', 'fishmonger', 'mage', 'baker', 'merchant', 'farmer', 'smith'];
  let k = 0;
  for (const zr of [-8, 8]) for (const xr of [-10.5, -3.5, 3.5, 10.5]) {
    if (k % 4 === 3) stall(cx + xr, cz + zr, py, AWN[k % AWN.length], zr > 0 ? -1 : 1); else typedStall(cx + xr, cz + zr, py, STALL_ORDER[(k - Math.floor(k / 4)) % STALL_ORDER.length], zr > 0 ? -1 : 1);
    const job = trades[k % trades.length];
    lazyNpc(job === 'baker' || job === 'farmer' || job === 'smith' ? 'merchant' : job, pickOf(FIRST), cx + xr, cz + zr + (zr > 0 ? 0.95 : -0.95), 0, zr > 0 ? Math.PI : 0);
    k++;
  }
  // bunting strung between the gate poles, and flower urns at every gate
  { const FLAG = ['#e84a5a', '#f0d040', '#4a8ae8', '#58b858', '#e8883a'];
    for (const [ax, az, bx2, bz2] of [[-17, -17, 17, -17], [-17, 17, 17, 17], [-17, -17, -17, 17], [17, -17, 17, 17]]) {
      const nF = 16;
      for (let i = 0; i <= nF; i++) { const t = i / nF, fx = cx + ax + (bx2 - ax) * t, fz = cz + az + (bz2 - az) * t, sag = Math.sin(t * Math.PI) * 0.8;
        B.box(0.05, 0.05, 0.05, '#4e3420', fx, py + 4.9 - sag, fz);
        if (i < nF && i > 0) B.boxR(0.24, 0.24, 0.04, FLAG[i % 5], fx, py + 4.6 - sag, fz, 0, 0, Math.PI / 4);
      }
    }
    for (const [ux, uz] of [[-15.5, 2.2], [-15.5, -2.2], [15.5, 2.2], [15.5, -2.2], [2.2, -15.5], [-2.2, -15.5], [2.2, 15.5], [-2.2, 15.5]]) {
      B.cyl(0.4, 0.3, 0.7, 8, '#a8603a', cx + ux, py + 0.35, cz + uz);
      for (let f = 0; f < 5; f++) B.blob(0.2, FLAG[f], cx + ux + Math.sin(f * 1.3) * 0.22, py + 0.85, cz + uz + Math.cos(f * 1.3) * 0.22);
    } }
  // the road first (straight out of the nearest gate, then on to the trail), so no house is ever built across it
  const nr = nearestRoadPoint(cx, cz);
  if (nr) {
    const [gx, gz] = [[1, 0], [-1, 0], [0, 1], [0, -1]].sort((p, q) => Math.hypot(cx + p[0] * 18 - nr.x, cz + p[1] * 18 - nr.z) - Math.hypot(cx + q[0] * 18 - nr.x, cz + q[1] * 18 - nr.z))[0];
    addRoadSegment(cx + gx * 18, cz + gz * 18, cx + gx * 34, cz + gz * 34);
    addRoadSegment(cx + gx * 34, cz + gz * 34, nr.x, nr.z);
  }
  // buildings framing the square in four tidy rows, every door facing the market (the middle of each side is left open as a gateway)
  const specials = [['inn', 12, 9], ['church', 10, 12], ['hall', 12, 10], ['smithy', 9, 8]];
  let built = 0;
  gapNow = 2.5;
  try {
    for (const u of [-12.5, 12.5, -25, 25, -37.5, 37.5]) for (const [ax, az, door] of [[0, -1, 's'], [0, 1, 'n'], [-1, 0, 'e'], [1, 0, 'w']]) {
      const sp = built < specials.length && Math.abs(u) < 13 ? specials[built] : null;
      const along = sp ? sp[1] : Math.round(R(7, 9)), deep = sp ? sp[2] : Math.round(R(6, 8));
      const w = ax ? deep : along, d = ax ? along : deep;
      const off = 21.5 + deep / 2;
      const hx = cx + (ax ? ax * off : u), hz = cz + (az ? az * off : u);
      if (!(apronFree(hx, hz, w, d, door) && clearSpot(hx, hz, w, d) && flat(hx, hz, w, d) && roadFree(hx, hz, w, d, 2))) continue;
      const res = placeBuilding(hx, hz, w, d, sp ? 5 : R(3.8, 4.8), pickOf(st.wall), sp && sp[0] === 'hall' ? '#3a4a6a' : sp && sp[0] === 'church' ? '#5a4a6a' : pickOf(st.roof), door, st.flat ? { flatRoof: true, dome: st.roof[0] } : { chimney: rnd() < 0.5, floor: '#7a5a3a' }, 0);
      if (!res) continue;
      built++;
      const ox = door === 'e' ? w / 2 + 2 : door === 'w' ? -w / 2 - 2 : 0, oz = door === 's' ? d / 2 + 2 : door === 'n' ? -d / 2 - 2 : 0;
      if (sp && sp[0] === 'inn') lazyNpc('innkeeper', pickOf(FIRST), res.cx + ox, res.cz + oz, 1);
      if (sp && sp[0] === 'church') lazyNpc('priest', pickOf(FIRST), res.cx + ox, res.cz + oz, 2);
      if (sp && sp[0] === 'hall') lazyNpc('mayor', pickOf(FIRST), res.cx + ox, res.cz + oz, 1);
      if (sp && sp[0] === 'smithy') lazyNpc('smith', pickOf(FIRST), res.cx + ox, res.cz + oz, 1);
      if (!sp && rnd() < 0.3) lazyNpc(pickOf(['farmer', 'woodcutter', 'miner', 'baker', 'scholar', 'hunter']), pickOf(FIRST), res.cx + ox + R(-1, 1), res.cz + oz + R(-1, 1), 4);
    }
  } finally { gapNow = GAP; }
  // bank booth + banker, guards at the corners, a crowd of citizens
  B.box(1.6, 1.15, 5, '#6a4a2a', cx - 15.5, y + 0.7, cz); B.box(1.8, 0.1, 5.2, '#8a6a3a', cx - 15.5, y + 1.3, cz); WB.blockRect(cx - 16.4, cz - 2.6, cx - 14.6, cz + 2.6);
  lazyNpc('banker', pickOf(FIRST), cx - 14.2, cz, 0, -Math.PI / 2);
  for (const [gx, gz] of [[-15, -15], [15, -15], [-15, 15], [15, 15]]) lazyNpc('guard', pickOf(FIRST), cx + gx, cz + gz, 3);
  for (let i = 0; i < 14; i++) lazyNpc(pickOf(['farmer', 'woodcutter', 'miner', 'fisher', 'baker', 'smith', 'hunter', 'scholar', 'child', 'child', 'shepherd']), pickOf(FIRST), cx + R(-14, 14), cz + R(-14, 14), 3);
  WB.lantern(cx - 12, cz); WB.lantern(cx + 12, cz); WB.lantern(cx, cz - 12); WB.lantern(cx, cz + 12);
  MAP_LABELS.push({ name: tname, x: cx, z: cz - 4, t: 'town', min: 0.3 });
  return built;
}
function castle(site) {
  const { cx, cz, nr, y } = site, B = WB.B, S = 21, H = 5.6, T = 1.7, GATE = 3.6, stone = '#8f8a80', stoneD = '#77726a';
  const CN = ['Ironkeep', 'Stormhold', 'Greycrest', 'Highwatch', 'Dunmere', 'Blackspire', 'Redmoor', 'Ashgard', 'Wolfcrag', 'Kingsfall'].filter((n) => !castle.used.has(n));
  const cn0 = pickOf(CN); castle.used.add(cn0);
  const cname = 'Castle ' + cn0;
  // the gate faces the nearest road
  const gx = nr.x - cx, gz = nr.z - cz, gate = Math.abs(gx) >= Math.abs(gz) ? (gx > 0 ? 'e' : 'w') : (gz > 0 ? 's' : 'n');
  const wallSeg = (ax, az, bx, bz) => {
    const horiz = az === bz, L = horiz ? Math.abs(bx - ax) : Math.abs(bz - az);
    if (L < 0.2) return;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2, hh = H + 2.5;
    if (horiz) B.box(L, hh, T, stone, mx, y + H - hh / 2, mz); else B.box(T, hh, L, stone, mx, y + H - hh / 2, mz);
    const cn = Math.floor(L / 2);
    for (let i = 0; i < cn; i++) { const t = (i + 0.5) / cn, px = ax + (bx - ax) * t, pz = az + (bz - az) * t; B.box(horiz ? 0.9 : T + 0.1, 0.8, horiz ? T + 0.1 : 0.9, stoneD, px, y + H + 0.4, pz); }
    WB.blockSeg(ax, az, bx, bz, T + 0.5); WB.W.wallsMap.push([ax, az, bx, bz]);
  };
  const side = (name, ax, az, bx, bz) => {     // one wall, with a gap when it is the gate side
    if (name !== gate) { wallSeg(ax, az, bx, bz); return; }
    const horiz = az === bz;
    if (horiz) { wallSeg(ax, az, (ax + bx) / 2 - GATE, bz); wallSeg((ax + bx) / 2 + GATE, az, bx, bz); }
    else { wallSeg(ax, az, ax, (az + bz) / 2 - GATE); wallSeg(ax, (az + bz) / 2 + GATE, bx, bz); }
  };
  side('n', cx - S, cz - S, cx + S, cz - S); side('s', cx - S, cz + S, cx + S, cz + S); side('w', cx - S, cz - S, cx - S, cz + S); side('e', cx + S, cz - S, cx + S, cz + S);
  // courtyard slab + deck so the whole inside is level and walkable
  B.box(2 * S, 2.2, 2 * S, '#7a766c', cx, y - 1.0, cz); WB.decks.push({ x0: cx - S, x1: cx + S, z0: cz - S, z1: cz + S, y: y + 0.1 });
  WB.W.mapFloors.push({ x0: cx - S, z0: cz - S, x1: cx + S, z1: cz + S, color: '#8a8478' });
  // towers on the corners and beside the gate
  const tower = (tx, tz, r, hgt, col) => { B.cyl(r, r + 0.3, hgt + 2.5, 10, stone, tx, y + hgt / 2 - 1.2, tz); B.cyl(r + 0.4, r + 0.4, 0.6, 10, stoneD, tx, y + hgt + 0.2, tz); B.cone(r + 0.7, 3.4, 10, col, tx, y + hgt + 2.3, tz); B.box(0.12, 2, 0.12, '#3a3a3a', tx, y + hgt + 5, tz); B.box(1.3, 0.8, 0.05, '#c0302a', tx + 0.65, y + hgt + 5.4, tz); WB.blockCircle(tx, tz, r + 0.2); };
  for (const [tx, tz] of [[-S, -S], [S, -S], [-S, S], [S, S]]) tower(cx + tx, cz + tz, 2.9, 9, '#4a5a7a');
  const gp = { n: [0, -S], s: [0, S], w: [-S, 0], e: [S, 0] }[gate], horizG = gate === 'n' || gate === 's';
  for (const sgn of [-1, 1]) tower(cx + gp[0] + (horizG ? sgn * (GATE + 1.4) : 0), cz + gp[1] + (horizG ? 0 : sgn * (GATE + 1.4)), 1.9, 7.5, '#4a5a7a');
  // keep opposite the gate, two side halls, a well
  const away = { n: [0, 1], s: [0, -1], w: [1, 0], e: [-1, 0] }[gate];
  const kx = cx + away[0] * 9, kz = cz + away[1] * 9;
  WB.building(kx, kz, 14, 11, 8, stone, '#3f4f70', gate, { floorY: y + 0.1, roofH: 4.5, floor: '#6a6258', trim: '#6a655c' }); lastDoorSkip();
  const perp = [away[1], away[0]], perpAxis = perp;
  for (const sgn of [-1, 1]) { WB.building(cx + perp[0] * sgn * 13 - away[0] * 3, cz + perp[1] * sgn * 13 - away[1] * 3, 7, 6, 4, '#a89878', '#7a3a2a', away[0] ? (sgn > 0 ? 'n' : 's') : (sgn > 0 ? 'w' : 'e'), { floorY: y + 0.1 }); lastDoorSkip(); }
  B.cyl(1.0, 1.1, 0.8, 10, '#8a867c', cx - away[0] * 5, y + 0.5, cz - away[1] * 5); B.cyl(0.6, 0.6, 0.12, 10, '#2a6a9a', cx - away[0] * 5, y + 0.88, cz - away[1] * 5); WB.blockCircle(cx - away[0] * 5, cz - away[1] * 5, 1.2);
  // the courtyard: flagstones, a training row, banners, a forge, weapon racks and stores (so a castle feels lived in)
  { const fl = S - 1.6, py = y + 0.06;
    B.box(fl * 2, 0.4, fl * 2, '#8e8a80', cx, py - 0.2, cz);
    WB.decks.push({ x0: cx - fl, x1: cx + fl, z0: cz - fl, z1: cz + fl, y: py });
    for (let i = -fl + 4; i <= fl - 3; i += 5.2) { B.box(fl * 2 - 1, 0.04, 0.1, '#7a766c', cx, py + 0.03, cz + i); B.box(0.1, 0.04, fl * 2 - 1, '#7a766c', cx + i, py + 0.03, cz); }   // joints
    const face = (px, pz) => Math.atan2(cx - px, cz - pz);
    const dummy = (px, pz) => { const ang = face(px, pz); B.box(0.2, 1.8, 0.2, '#6b4a2a', px, py + 0.9, pz); B.boxR(0.7, 0.9, 0.42, '#c8b080', px, py + 1.5, pz, 0, ang, 0); B.boxR(1.5, 0.16, 0.16, '#6b4a2a', px, py + 1.75, pz, 0, ang, 0); B.box(0.38, 0.4, 0.38, '#c8b080', px, py + 2.18, pz); B.box(0.5, 0.12, 0.5, '#5e3e22', px, py + 0.06, pz); WB.blockCircle(px, pz, 0.5); };
    const sx = perpAxis[0], sz = perpAxis[1], ax = away[0], az = away[1];
    for (let k = -1; k <= 1; k++) dummy(cx + sx * (k * 3.4) + ax * 6.5 + sx * 9, cz + sz * (k * 3.4) + az * 6.5 + sz * 9);            // a row of training dummies
    for (const [bx, bz] of [[-10, 3], [10, 3], [-10, -9], [10, -9]]) { const px = cx + sx * bx + ax * bz, pz = cz + sz * bx + az * bz; B.box(0.22, 5.4, 0.22, '#4e3420', px, py + 2.7, pz); B.box(1.1, 2.0, 0.06, bx > 0 ? '#c0302a' : '#2e4a8a', px + 0.6, py + 4.3, pz); B.box(0.5, 0.5, 0.08, '#e8c84a', px + 0.6, py + 4.4, pz + 0.04); WB.blockCircle(px, pz, 0.4); }   // banners
    { // a stable: an open-fronted lean-to with hay and troughs in the far corner
      const stx = cx + sx * 15 + ax * 15, stz = cz + sz * 15 + az * 15; const ang = Math.atan2(cx - stx, cz - stz);
      for (const [lx, lz] of [[-2.6, -1.6], [2.6, -1.6], [-2.6, 1.6], [2.6, 1.6]]) B.box(0.26, 2.8, 0.26, '#5e3e22', stx + lx, py + 1.4, stz + lz);
      B.boxR(6.4, 0.16, 4.2, '#7a3a2a', stx, py + 3.0, stz, 0.12, ang, 0); B.box(6, 1.6, 0.14, '#6e4a28', stx, py + 0.8, stz - 1.7);
      for (const hx of [-1.8, 0, 1.8]) { B.box(1.2, 0.7, 0.9, '#c8a84a', stx + hx, py + 0.35, stz - 0.9); B.box(1.4, 0.4, 0.5, '#6e4a28', stx + hx, py + 0.2, stz + 0.9); B.box(1.2, 0.05, 0.3, '#3a7aa8', stx + hx, py + 0.42, stz + 0.9); }
      WB.blockRect(stx - 3.2, stz - 2, stx + 3.2, stz + 0.4);
    }
    // forge and anvil, weapon rack, barrels and crates by the halls
    { const fx = cx - sx * 13 - ax * 9, fz = cz - sz * 13 - az * 9; B.box(1.8, 0.9, 1.4, '#5a4a42', fx, py + 0.45, fz); B.box(1.4, 0.2, 1.0, '#ff7a1a', fx, py + 0.95, fz, 0, 'glow', 0); B.box(0.9, 0.7, 0.5, '#4a4a50', fx + 2.0, py + 0.35, fz); B.box(0.3, 0.2, 0.7, '#4a4a50', fx + 2.0, py + 0.8, fz); WB.blockCircle(fx, fz, 1.3);
      const rx = cx + sx * 13 - ax * 9, rz = cz + sz * 13 - az * 9; B.box(2.4, 0.12, 0.5, '#6b4a2a', rx, py + 0.9, rz); for (const o of [-1, -0.3, 0.4, 1]) B.box(0.1, 1.2, 0.1, '#8a8a92', rx + o, py + 1.4, rz); B.box(0.12, 1.2, 0.5, '#6b4a2a', rx - 1.3, py + 0.6, rz); B.box(0.12, 1.2, 0.5, '#6b4a2a', rx + 1.3, py + 0.6, rz); WB.blockRect(rx - 1.4, rz - 0.4, rx + 1.4, rz + 0.4);
      for (const [bx, bz] of [[-9, 11], [-10.2, 10.6], [9, 11], [10.2, 10.6]]) { const px = cx + sx * bx + ax * bz, pz = cz + sz * bx + az * bz; if (bz > 10.8) { B.cyl(0.42, 0.38, 0.9, 8, '#6e4a28', px, py + 0.45, pz); } else { B.box(0.8, 0.8, 0.8, '#8a6a42', px, py + 0.4, pz); } WB.blockCircle(px, pz, 0.5); } }
  }
  // people: gate guards, patrols, a lord and steward, knights
  const ggx = cx + gp[0] * 1.15, ggz = cz + gp[1] * 1.15;
  for (const sgn of [-1, 1]) lazyNpc('guard', pickOf(FIRST), ggx + (horizG ? sgn * 2.6 : 0), ggz + (horizG ? 0 : sgn * 2.6), 0, Math.atan2(gp[0], gp[1]));
  for (let i = 0; i < 2; i++) lazyNpc('guard', pickOf(FIRST), cx + R(-12, 12), cz + R(-12, 12), 8);
  lazyNpc('lord', pickOf(FIRST), kx - away[0] * 8.5, kz - away[1] * 8.5, 1);
  lazyNpc('steward', pickOf(FIRST), cx - away[0] * 2 + perp[0] * 4, cz - away[1] * 2 + perp[1] * 4, 1);
  lazyNpc('scholar', pickOf(FIRST), cx + R(-6, 6), cz + R(-6, 6), 5);
  { // out of the gate straight away from the wall (never along it), then on to the trail
    const gl = Math.hypot(gp[0], gp[1]) || 1, ux = gp[0] / gl, uz = gp[1] / gl, ox = cx + gp[0] + ux * 9, oz = cz + gp[1] + uz * 9;
    addRoadSegment(cx + gp[0], cz + gp[1], ox, oz); addRoadSegment(ox, oz, nr.x, nr.z); }
  WB.lantern(cx + gp[0] * 1.3 + (horizG ? 3 : 0), cz + gp[1] * 1.3 + (horizG ? 0 : 3)); WB.lantern(cx + gp[0] * 1.3 - (horizG ? 3 : 0), cz + gp[1] * 1.3 - (horizG ? 0 : 3));
  MAP_LABELS.push({ name: cname, x: cx, z: cz - S - 6, t: 'town', min: 0.3 });
  return cname;
}
castle.used = new Set();

// ---------------------------------------------------------------------------
// CITIES: big walled hubs (like the great cities of the old games). The land
// between hubs is left wild; villages cluster around the hubs instead.
// ---------------------------------------------------------------------------
const HUBS = [[0, 0], [420, 420], [612, 44], [0, 500], [40, -578], [-470, 20]];   // the hand-built towns
const CITIES = [];
const CS = 56;                                   // half-size of a city inside its walls
function dropTree(t) {
  if (t.removed) return;
  t.removed = true; t.depleted = false; t.group.removeFromParent(); t.ao?.removeFromParent(); unregisterEntity(t);
  const r = (t.radius || 0.6) + 0.5; WB.unblockRect(t.pos.x - r, t.pos.z - r, t.pos.x + r, t.pos.z + r);   // free the spot it stood on
}
/** Monsters and trees never start inside a settlement. */
function clearArea(cx, cz, half) {
  for (let i = ENEMY_SPAWNS.length - 1; i >= 0; i--) { const sp = ENEMY_SPAWNS[i]; if (!sp.dg && Math.abs(sp.x - cx) < half && Math.abs(sp.z - cz) < half) ENEMY_SPAWNS.splice(i, 1); }
  for (const t of WB.W.trees) if (Math.abs(t.pos.x - cx) < half && Math.abs(t.pos.z - cz) < half) dropTree(t);
}
/** Finds clear, open ground for a landmark near (x, z): returns [x, z] or null. */
function landmarkSpot(x, z, w, d, maxR = 50) {
  for (let r = 0; r <= maxR; r += 3) for (let k = 0; k < (r ? 16 : 1); k++) { const px = x + Math.sin(k * 0.3927) * r, pz = z + Math.cos(k * 0.3927) * r; if (clearSpot(px, pz, w, d, true) && roadFree(px, pz, w - 4, d - 4, 0)) return [px, pz]; }
  return null;
}
const clearTreesIn = (x, z, hw, hd) => { for (const t of WB.W.trees) if (!t.removed && Math.abs(t.pos.x - x) < hw && Math.abs(t.pos.z - z) < hd) dropTree(t); };
const joinRoad = (x, z, maxD = 80) => { const nr = nearestRoadPoint(x, z); if (nr && nr.d > 1.5 && nr.d < maxD) addRoadSegment(x, z, nr.x, nr.z); };
/** The big old-school landmarks of the realm towns: Varrock's palace and Grand Exchange, Al Kharid's palace, a galleon at Port Sarim, the Fremennik longhall. */
function osrsLandmarks() {
  const B = WB.B;
  // ---- Highmarch Palace (like Varrock Palace): a walled yard with corner towers and a great hall, north-east of the square
  { const px = 446, pz = 386, y = heightAt(px, pz), st = '#9a948a', stD = '#7e786e', red = '#7a3a2a';
    clearTreesIn(px, pz, 16, 13);
    const wall = (ax, az, bx, bz) => { const L = Math.hypot(bx - ax, bz - az); if (L < 0.4) return; const hz2 = az === bz; B.box(hz2 ? L : 1, 3.6, hz2 ? 1 : L, st, (ax + bx) / 2, y + 1.8, (az + bz) / 2); for (let t = 0.5; t < L; t += 1.8) B.box(hz2 ? 0.8 : 1.2, 0.6, hz2 ? 1.2 : 0.8, stD, ax + (bx - ax) * t / L, y + 3.9, az + (bz - az) * t / L); WB.blockSeg(ax, az, bx, bz, 1.3); WB.W.wallsMap.push([ax, az, bx, bz]); };
    const X0 = px - 14, X1 = px + 14, Z0 = pz - 11, Z1 = pz + 11;
    wall(X0, Z0, X1, Z0); wall(X0, Z0, X0, Z1); wall(X1, Z0, X1, Z1); wall(X0, Z1, px - 3, Z1); wall(px + 3, Z1, X1, Z1);
    for (const [tx, tz] of [[X0, Z0], [X1, Z0], [X0, Z1], [X1, Z1]]) { B.cyl(1.8, 2, 8, 10, st, tx, y + 4, tz); B.cone(2.3, 3.6, 10, red, tx, y + 9.8, tz); B.box(0.12, 2.2, 0.12, '#3a3a3a', tx, y + 12.6, tz); B.box(1.2, 0.8, 0.05, '#7a1a3a', tx + 0.6, y + 13.2, tz); WB.blockCircle(tx, tz, 2); }
    const hall = WB.building(px, pz - 3, 18, 11, 7, st, red, 's', { roofH: 5, floor: '#8a6a48', props: false });
    B.box(5, 0.3, 3, '#7a1a3a', px, hall.y + 0.08, pz + 3.5);                                      // a red carpet to the door
    addRoadSegment(px, pz + 3, px, Z1 + 3); addRoadSegment(px, Z1 + 3, 421, Z1 + 3);                 // through the palace gate to the north avenue
    for (const sx of [-4, 4]) WB.addNPC('guard', 'Palace Guard', px + sx, Z1 + 1.4, { tunic: '#7a1a3a', legs: '#2a2a2a', gear: { head: 'steel_med_helm', body: 'steel_platebody', weapon: 'steel_spear' } }, { wander: 0, face: 0 });
    WB.W.buildingsMap.push({ x0: X0 - 1, z0: Z0 - 1, x1: X1 + 1, z1: Z1 + 1, color: '#8a8478' });
    MAP_LABELS.push({ name: 'Highmarch Palace', x: px, z: Z0 - 3, t: 'lm', min: 0.6 });
  }
  // ---- the Grand Exchange of Highmarch: a round paved plaza with a ring of pillars and a central counter, outside the north-west gate (like Varrock's)
  { const at = landmarkSpot(352, 360, 32, 32, 45);
    if (at) {
      const [gx, gz] = at, y = heightAt(gx, gz); clearTreesIn(gx, gz, 17, 17);
      WB.addFlatZone(gx, gz, 22, y);
      B.cyl(15, 15.4, 0.4, 32, '#a8a49a', gx, y + 0.05, gz); B.cyl(12, 12, 0.42, 32, '#bcb8ac', gx, y + 0.06, gz);
      for (let i = 0; i < 4; i++) B.box(30, 0.44, 0.6, '#8e8a80', gx, y + 0.07, gz, i * Math.PI / 4);   // radial paving lines
      for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2, x = gx + Math.sin(a) * 13, z = gz + Math.cos(a) * 13; B.cyl(0.55, 0.65, 6, 8, '#e0dccf', x, y + 3, z); B.box(1.6, 0.5, 1.6, '#c8c4b8', x, y + 6.2, z); WB.blockCircle(x, z, 0.7); }
      for (let i = 0; i < 12; i++) { const a = (i + 0.5) / 12 * Math.PI * 2; B.box(6.9, 0.6, 1.0, '#c8c4b8', gx + Math.sin(a) * 12.9, y + 6.6, gz + Math.cos(a) * 12.9, a); }   // the ring beam
      B.cyl(4.2, 4.4, 1.2, 16, '#6a4a2a', gx, y + 0.6, gz); B.cyl(4.4, 4.4, 0.14, 16, '#8a6a42', gx, y + 1.25, gz); B.cyl(2.6, 2.6, 1.3, 12, '#bcb8ac', gx, y + 0.65, gz);
      B.cyl(0.4, 0.4, 3.5, 8, '#c8a030', gx, y + 3, gz); B.add(new THREE.OctahedronGeometry(1.0, 0), '#ffd24a', gx, y + 5.4, gz, 0, 0, 0, 1, 1, 1, 'glow', 0);
      WB.blockCircle(gx, gz, 4.5);
      for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + Math.PI / 4; WB.addNPC('ge_clerk', 'Grand Exchange Clerk', gx + Math.sin(a) * 3.0, gz + Math.cos(a) * 3.0, { tunic: '#2a4a8a', legs: '#2a2a3a', hair: '#c0a060' }, { wander: 0, face: a, noTalk: true, extra: [{ label: 'Exchange', range: 3.8, fn: () => Bus.emit('openGE') }] }); }
      joinRoad(gx + 15, gz + 2); joinRoad(gx, gz + 15);
      WB.W.buildingsMap.push({ x0: gx - 15, z0: gz - 15, x1: gx + 15, z1: gz + 15, color: '#bcb8ac' });
      MAP_LABELS.push({ name: 'Grand Exchange (Highmarch)', x: gx, z: gz - 18, t: 'svc', min: 0.4 });
    } }
  // ---- Qadir Palace (like Al Kharid's): sandstone with three white domes, north of the oasis
  { const at = landmarkSpot(0, 466, 30, 22, 40);
    if (at) {
      const [qx, qz] = at; clearTreesIn(qx, qz, 16, 12);
      const pal = WB.building(qx, qz, 22, 12, 6, '#e0c89a', '#e8dcc0', 's', { flatRoof: true, dome: '#f2ecdc', trim: '#a88858', floor: '#c8a878', props: false });
      for (const sx of [-8, 8]) { B.add(new THREE.SphereGeometry(2.2, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), '#f2ecdc', qx + sx, pal.y + 6.4, qz); B.box(4.4, 1.4, 4.4, '#e0c89a', qx + sx, pal.y + 6.1, qz); }
      for (const sx of [-11.5, 11.5]) for (const sz of [-6.5, 6.5]) { B.cyl(0.9, 1, 9, 8, '#e0c89a', qx + sx, pal.y + 4.5, qz + sz); B.add(new THREE.SphereGeometry(1.1, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), '#f2ecdc', qx + sx, pal.y + 9, qz + sz); WB.blockCircle(qx + sx, qz + sz, 1); }   // minarets
      for (let i = -2; i <= 2; i++) B.box(1.8, 0.9, 0.08, i % 2 ? '#c84a2a' : '#e8d8a8', qx + i * 1.8, pal.y + 4.2, qz + 6.25);   // striped awning over the door
      joinRoad(qx, qz + 8);
      MAP_LABELS.push({ name: 'Qadir Palace', x: qx, z: qz - 9, t: 'lm', min: 0.6 });
    } }
  // ---- a three-masted galleon moored at Saltmere's southern pier (like the ships at Port Sarim)
  { const sx = 680, sz = 79, y = -1;
    B.box(22, 2.6, 5, '#5a3a1e', sx, y + 0.8, sz); B.box(20, 0.3, 4.4, '#9a7a4a', sx, y + 2.2, sz);                 // hull and deck
    B.add(coneGeo(2.4, 4, 4), '#5a3a1e', sx + 12.5, y + 0.8, sz, 0, Math.PI / 4, -Math.PI / 2, 1, 1, 1);             // bow
    B.box(4, 2, 5.2, '#6a4a2a', sx - 9, y + 3.2, sz);                                                               // stern castle
    for (const [mx, mh] of [[-4, 11], [2, 13], [8, 9]]) { B.cyl(0.18, 0.22, mh, 6, '#4a2a10', sx + mx, y + 2.2 + mh / 2, sz); for (const [sy2, sw] of [[0.45, 4.6], [0.75, 3.4]]) B.box(0.1, mh * 0.26, sw, '#f0ece0', sx + mx + 0.2, y + 2.2 + mh * sy2, sz); B.box(0.12, 0.12, sw0(mh), '#4a2a10', sx + mx, y + 2.2 + mh * 0.62, sz); }
    B.box(0.08, 1.2, 1.6, '#2e4a7a', sx + 2.1, y + 15.4, sz);
    for (let i = -4; i <= 4; i++) B.box(0.5, 0.4, 0.1, '#2a1a0a', sx + i * 2, y + 1.4, sz + 2.55);                    // gun ports
    WB.blockRect(sx - 11, sz - 2.6, sx + 14, sz + 2.6);
  }
  // ---- Hjalmar's Longhall (like the Fremennik longhall in Rellekka): long, steep-roofed, carved dragon heads on the gables
  { const at = landmarkSpot(40, -530, 30, 16, 40);
    if (at) {
      const [lx, lz] = at; clearTreesIn(lx, lz, 16, 9);
      const townY = heightAt(40, -560); WB.addFlatZone(lx, lz, 22, townY, true);   // on the town's own level (cut into the slope), so its pad never buries the houses next to it
      const hall = WB.building(lx, lz, 26, 11, 4.5, '#7a5a3a', '#4a3a30', 's', { floorY: townY, roofH: 7.5, style: 'plank', trim: '#3a2a1a', floor: '#6a4a2a', props: false, keepColors: true });
      for (const sx2 of [-1, 1]) { B.boxR(0.5, 2.4, 0.5, '#3a2a1a', lx + sx2 * 13.4, hall.y + 5.6, lz + 5.9, 0, 0, -sx2 * 0.35); B.box(0.7, 0.6, 0.9, '#c8a040', lx + sx2 * 13.85, hall.y + 6.8, lz + 5.9); }
      for (const sx2 of [-5, 5]) { B.box(0.2, 3, 0.2, '#3a2a1a', lx + sx2, hall.y + 1.5, lz + 6.5); B.box(1.4, 2, 0.08, '#2e4a7a', lx + sx2, hall.y + 2.2, lz + 6.5); }
      joinRoad(lx, lz + 7);
      MAP_LABELS.push({ name: "Hjalmar's Longhall", x: lx, z: lz - 8, t: 'lm', min: 0.6 });
    } }
}
const sw0 = (mh) => Math.max(3, mh * 0.42);
// ---- old-school landmarks ---------------------------------------------------------------------------
const reservePlot = (x0, z0, x1, z1) => WB.W.buildingsMap.push({ x0, z0, x1, z1, color: '#8a8478' });
/** Falador: the White Knights' Castle in the north of the city and Falador Park in the east. */
function faladorLandmarks(cx, cz, S, look, stone, roofC) {
  const B = WB.B, kx = cx, kz = cz - S + 9, y = heightAt(kx, kz), white = look.walls[0], whiteD = shadeHex2(white, 0.85);
  // curtain wall round the castle yard, gate to the south (towards the city square)
  const cw = (ax, az, bx, bz) => { const L = Math.hypot(bx - ax, bz - az); if (L < 0.4) return; const hz2 = az === bz; B.box(hz2 ? L : 1.2, 5.5, hz2 ? 1.2 : L, white, (ax + bx) / 2, y + 2.75, (az + bz) / 2); for (let t = 0.5; t < L; t += 2) B.box(hz2 ? 0.9 : 1.4, 0.8, hz2 ? 1.4 : 0.9, whiteD, ax + (bx - ax) * t / L, y + 5.9, az + (bz - az) * t / L); WB.blockSeg(ax, az, bx, bz, 1.6); WB.W.wallsMap.push([ax, az, bx, bz]); };
  const X0 = kx - 16, X1 = kx + 16, Z0 = kz - 9, Z1 = kz + 9;
  cw(X0, Z0, X1, Z0); cw(X0, Z0, X0, Z1); cw(X1, Z0, X1, Z1); cw(X0, Z1, kx - 3, Z1); cw(kx + 3, Z1, X1, Z1);
  for (const [tx, tz] of [[X0, Z0], [X1, Z0], [X0, Z1], [X1, Z1]]) { B.cyl(2.2, 2.4, 9, 10, white, tx, y + 4.5, tz); B.cyl(2.6, 2.6, 0.6, 10, whiteD, tx, y + 9.2, tz); B.cone(2.9, 4, 10, roofC, tx, y + 11.4, tz); WB.blockCircle(tx, tz, 2.4); }
  // the keep: a tall white hall with a blue roof and a banner
  const keep = WB.building(kx, kz - 1.5, 16, 10, 8, white, roofC, 's', { roofH: 5, floor: '#b8b4aa', props: false });
  B.box(0.15, 4, 0.15, '#3a3a3a', kx, keep.y + 14.5, kz - 1.5); B.box(2.2, 1.4, 0.06, '#2c4c88', kx + 1.1, keep.y + 15.6, kz - 1.5); B.box(0.6, 0.6, 0.07, '#f0f0f0', kx + 1.1, keep.y + 15.6, kz - 1.5);
  for (const sx of [-6, 6]) { B.box(1.6, 0.4, 0.4, '#2a2a2a', kx + sx, y + 0.2, Z1 - 3); B.box(0.3, 3.4, 0.3, '#5a5a5a', kx + sx, y + 1.9, Z1 - 3); B.box(1.4, 2.4, 0.1, '#2c4c88', kx + sx, y + 3.4, Z1 - 3); }   // knights' banners in the yard
  WB.addNPC('white_knight', 'White Knight', kx - 2.5, Z1 + 1.5, { tunic: '#e8e8e8', legs: '#c8c8c8', gear: { head: 'steel_med_helm', body: 'steel_platebody', legs: 'steel_platelegs', weapon: 'steel_sword', shield: 'steel_kiteshield' } }, { wander: 0, face: 0 });
  WB.addNPC('white_knight', 'White Knight', kx + 2.5, Z1 + 1.5, { tunic: '#e8e8e8', legs: '#c8c8c8', gear: { head: 'steel_med_helm', body: 'steel_platebody', legs: 'steel_platelegs', weapon: 'steel_sword', shield: 'steel_kiteshield' } }, { wander: 0, face: 0 });
  registerNpcLines({ white_knight: ['White Knight', 'Hail, traveller. The White Knights keep the peace in Greymantle.', 'Our castle stands at the north of the city. Mind your manners in the yard.'] });
  reservePlot(X0 - 2, Z0 - 2, X1 + 2, Z1 + 1);
  MAP_LABELS.push({ name: "White Knights' Castle", x: kx, z: Z0 - 3, t: 'lm', min: 0.8 });
  // Falador Park: hedges, lawns, a pond with a statue, trees and benches
  const px = cx + S - 12, pz = cz, py = heightAt(px, pz);
  for (const [ax, az, bx, bz] of [[px - 10, pz - 20, px + 10, pz - 20], [px - 10, pz + 20, px + 10, pz + 20], [px + 10, pz - 20, px + 10, pz + 20]]) { const L = Math.hypot(bx - ax, bz - az), hz2 = az === bz; B.box(hz2 ? L : 1.2, 1.4, hz2 ? 1.2 : L, '#2f6a2a', (ax + bx) / 2, py + 0.7, (az + bz) / 2); WB.blockSeg(ax, az, bx, bz, 1); }
  B.box(18, 0.06, 38, '#4f8a3a', px, py + 0.04, pz);
  B.cyl(4.2, 4.4, 0.5, 16, '#a8a49a', px, py + 0.25, pz); B.cyl(3.7, 3.7, 0.08, 16, '#3a86b8', px, py + 0.5, pz); B.box(1.2, 3, 1.2, '#e8e6e0', px, py + 1.6, pz); B.add(sphGeoX(0.8), '#e8e6e0', px, py + 3.6, pz); WB.blockCircle(px, pz, 4.4);
  for (const [tx, tz] of [[-5, -13], [5, -10], [-5, 11], [5, 14], [0, -16], [0, 17]]) WB.addTree('oak', px + tx, pz + tz);
  for (const [bx, bz] of [[-7, -5], [-7, 5]]) { B.box(0.6, 0.12, 2.4, '#7a5530', px + bx, py + 0.5, pz + bz); B.box(0.1, 0.5, 2.4, '#6a4524', px + bx - 0.28, py + 0.8, pz + bz); }
  for (let i = 0; i < 10; i++) B.box(0.4, 0.35, 0.4, ['#e84a5a', '#f0d040', '#f4f4f4', '#d070e0'][i % 4], px - 2 + (i % 5), py + 0.2, pz + (i < 5 ? -6 : 6));
  MAP_LABELS.push({ name: 'Greymantle Park', x: px, z: pz - 22, t: 'lm', min: 0.8 });
}
/** Draynor Manor: a dark, gloomy house behind a rusty iron fence north of the village, with dead trees in its grounds. */
function draynorManor(mx, mz) {
  const B = WB.B; let at = null;
  for (let r = 0; r <= 40 && !at; r += 4) for (let k = 0; k < (r ? 12 : 1) && !at; k++) { const x = mx + Math.sin(k * 0.5236) * r, z = mz + Math.cos(k * 0.5236) * r; if (clearSpot(x, z, 30, 26, true)) at = [x, z]; }
  if (!at) return;
  const [x, z] = at, y = heightAt(x, z);
  for (const t of WB.W.trees) if (!t.removed && Math.abs(t.pos.x - x) < 16 && Math.abs(t.pos.z - z) < 14) dropTree(t);
  const b = WB.building(x, z - 2, 16, 11, 7.5, '#6a6660', '#2a2a30', 's', { noLook: true, roofH: 6, trim: '#2a2622', floor: '#4a3a2a', style: 'stone', props: false });
  for (const sx of [-8, 8]) { B.box(4, 10, 4, '#5e5a55', x + sx, b.y + 5, z - 2); B.cone(3, 5, 4, '#2a2a30', x + sx, b.y + 12.5, z - 2, Math.PI / 4); }
  // rusty iron railings with a gate on the south side
  const rail = (ax, az, bx, bz) => { const L = Math.hypot(bx - ax, bz - az); for (let t = 0; t <= L; t += 0.8) { const fx = ax + (bx - ax) * t / Math.max(L, 0.01), fz = az + (bz - az) * t / Math.max(L, 0.01); if (roadDist(fx, fz) < 2) continue; B.box(0.08, 1.8, 0.08, '#2a2622', fx, heightAt(fx, fz) + 0.9, fz); B.box(0.12, 0.2, 0.12, '#4a3a2a', fx, heightAt(fx, fz) + 1.85, fz); } WB.blockSeg(ax, az, bx, bz, 0.5); };
  rail(x - 15, z - 13, x + 15, z - 13); rail(x - 15, z - 13, x - 15, z + 13); rail(x + 15, z - 13, x + 15, z + 13); rail(x - 15, z + 13, x - 2.5, z + 13); rail(x + 2.5, z + 13, x + 15, z + 13);
  for (const [tx, tz] of [[-11, 8], [11, 9], [-12, -9], [12, -8]]) { const ty = heightAt(x + tx, z + tz); B.cyl(0.3, 0.45, 5, 6, '#3a2e24', x + tx, ty + 2.5, z + tz); for (let i = 0; i < 4; i++) B.boxR(0.14, 2, 0.14, '#3a2e24', x + tx + Math.sin(i * 1.6) * 0.6, ty + 4.4 + i * 0.25, z + tz + Math.cos(i * 1.6) * 0.6, Math.cos(i * 1.6) * 0.8, 0, -Math.sin(i * 1.6) * 0.8); WB.blockCircle(x + tx, z + tz, 0.5); }
  const nr = nearestRoadPoint(x, z + 16); if (nr && nr.d < 60) addRoadSegment(x, z + 14, nr.x, nr.z);
  WB.W.roadAvoid.push({ x0: x - 15, z0: z - 13, x1: x + 15, z1: z + 13 });
  MAP_LABELS.push({ name: 'Thornbury Manor', x, z: z - 16, t: 'lm', min: 0.6 });
}
/** Canifis: gnarled dead trees in the village and a tall dark tower to the east (like the Slayer Tower). */
function canifisLandmarks(cx, cz, S) {
  const B = WB.B;
  for (const [tx, tz] of [[-22, -22], [22, -22], [-22, 22], [22, 22], [-30, 4], [30, -4]]) { const x = cx + tx, z = cz + tz; if (!isWalkable(x, z) || roadDist(x, z) < 3) continue; const ty = heightAt(x, z); B.cyl(0.35, 0.55, 6, 6, '#2e2620', x, ty + 3, z); for (let i = 0; i < 5; i++) B.boxR(0.15, 2.4, 0.15, '#2e2620', x + Math.sin(i * 1.3) * 0.7, ty + 5 + i * 0.3, z + Math.cos(i * 1.3) * 0.7, Math.cos(i * 1.3) * 0.9, 0, -Math.sin(i * 1.3) * 0.9); WB.blockCircle(x, z, 0.6); }
  let at = null;
  for (let r = 0; r <= 40 && !at; r += 4) for (let k = 0; k < (r ? 12 : 1) && !at; k++) { const x = cx + S + 22 + Math.sin(k * 0.5236) * r, z = cz - 10 + Math.cos(k * 0.5236) * r; if (clearSpot(x, z, 16, 16, true)) at = [x, z]; }
  if (!at) return;
  const [x, z] = at, y = heightAt(x, z);
  for (const t of WB.W.trees) if (!t.removed && Math.abs(t.pos.x - x) < 10 && Math.abs(t.pos.z - z) < 10) dropTree(t);
  B.box(12, 1, 12, '#3a3640', x, y + 0.5, z);
  for (let lvl = 0; lvl < 5; lvl++) { const s2 = 10 - lvl * 0.6; B.box(s2, 5, s2, lvl % 2 ? '#4a4652' : '#423e4a', x, y + 3.5 + lvl * 5, z); for (const [wx, wz] of [[0, s2 / 2], [0, -s2 / 2], [s2 / 2, 0], [-s2 / 2, 0]]) B.box(wz ? 0.9 : 0.1, 1.4, wz ? 0.1 : 0.9, '#ffb050', x + wx * 1.01, y + 4 + lvl * 5, z + wz * 1.01, 0, 'glow', 0); }
  for (const [ox, oz] of [[-3.2, -3.2], [3.2, -3.2], [-3.2, 3.2], [3.2, 3.2]]) B.box(1.4, 2, 1.4, '#3a3640', x + ox, y + 27.5, z + oz);
  B.box(2.4, 3, 0.2, '#1a1410', x, y + 2, z + 5.05);
  WB.blockRect(x - 5, z - 5, x + 5, z + 5); reservePlot(x - 6, z - 6, x + 6, z + 6);
  const nr = nearestRoadPoint(x, z + 8); if (nr && nr.d < 70) addRoadSegment(x, z + 7, nr.x, nr.z);
  MAP_LABELS.push({ name: 'The Watchtower of Duskhaven', x, z: z - 9, t: 'lm', min: 0.5 });
}
function city(cx, cz, cname) {
  const look = townLookAt(cx, cz);   // Falador's walls are white, Canifis' dark, Port Sarim's weathered...
  const B = WB.B, st = styleAt(cx, cz), stone = look && look.style === 'stone' ? look.walls[0] : look && look.style === 'plank' ? '#6e665a' : '#9a958a', stoneD = shadeHex2(stone, 0.82), H = 6.5, T = 1.8, GATE = 4.5;
  const nr = nearestRoadPoint(cx, cz);
  clearArea(cx, cz, CS + 6);
  // ---- city wall that follows the ground, with a gate in the middle of each side
  const wallPiece = (ax, az, bx, bz) => {
    const L = Math.hypot(bx - ax, bz - az); if (L < 0.3) return;
    const n = Math.ceil(L / 4);
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n, x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1;
      const g0 = Math.min(heightAt(x0, z0), heightAt(x1, z1)), g1 = Math.max(heightAt(x0, z0), heightAt(x1, z1)), top = g1 + H, base = g0 - 1.5, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, l = L / n;
      if (az === bz) B.box(l + 0.05, top - base, T, stone, mx, (top + base) / 2, mz); else B.box(T, top - base, l + 0.05, stone, mx, (top + base) / 2, mz);
      if (i % 2 === 0) B.box(az === bz ? 1.1 : T + 0.1, 0.9, az === bz ? T + 0.1 : 1.1, stoneD, mx, top + 0.45, mz);
    }
    WB.blockSeg(ax, az, bx, bz, T + 0.5); WB.W.wallsMap.push([ax, az, bx, bz]);
  };
  const S = CS + 2;
  const plan = look && look.plan, walled = plan !== 'draynor' && plan !== 'canifis';   // Draynor and Canifis are open villages, no city wall
  const reserve = [];                                                                  // landmark plots (castle, park) that houses keep off
  if (plan === 'falador') { reserve.push([cx - 18, cz - S - 1, cx + 18, cz - 38]); reserve.push([cx + 37, cz - 22, cx + S - 1, cz + 22]); }
  if (walled) for (const [ax, az, bx, bz] of [[-S, -S, S, -S], [-S, S, S, S], [-S, -S, -S, S], [S, -S, S, S]]) {
    if (plan === 'falador' && az === -S && bz === -S) { wallPiece(cx + ax, cz + az, cx + bx, cz + bz); continue; }   // the castle backs onto the north wall: no gate there
    if (az === bz) { wallPiece(cx + ax, cz + az, cx - GATE, cz + bz); wallPiece(cx + GATE, cz + az, cx + bx, cz + bz); }
    else { wallPiece(cx + ax, cz + az, cx + bx, cz - GATE); wallPiece(cx + ax, cz + GATE, cx + bx, cz + bz); }
  }
  const tower = (tx, tz, r, hgt, col) => { const g = heightAt(tx, tz); B.cyl(r, r + 0.3, hgt + 2.5, 10, stone, tx, g + hgt / 2 - 1.2, tz); B.cyl(r + 0.4, r + 0.4, 0.6, 10, stoneD, tx, g + hgt + 0.2, tz); B.cone(r + 0.7, 3.4, 10, col, tx, g + hgt + 2.3, tz); WB.blockCircle(tx, tz, r + 0.3); };
  const roofC = st.flat ? '#c8a060' : look && look.roofs ? look.roofs[0] : '#7a2a2a';
  if (walled) for (const [tx, tz] of [[-S, -S], [S, -S], [-S, S], [S, S]]) tower(cx + tx, cz + tz, 3.0, 10, roofC);
  if (walled) for (const [gx, gz] of [[0, -S], [0, S], [-S, 0], [S, 0]]) for (const sgn of [-1, 1]) {
    if (plan === 'falador' && gz === -S) continue;
    const tx = cx + gx + (gz ? sgn * (GATE + 1.5) : 0), tz = cz + gz + (gx ? sgn * (GATE + 1.5) : 0);
    tower(tx, tz, 2.0, 8.5, roofC);
  }
  if (plan === 'falador') faladorLandmarks(cx, cz, S, look, stone, roofC);
  if (plan === 'draynor') draynorManor(cx, cz - S - 24);
  if (plan === 'canifis') canifisLandmarks(cx, cz, S);
  // ---- paved central square with a landmark clock tower
  let hi = -1e9; for (let x = -16; x <= 16; x += 4) for (let z = -16; z <= 16; z += 4) hi = Math.max(hi, heightAt(cx + x, cz + z));
  const y = hi;
  B.box(32, 1.8, 32, '#8e8a80', cx, y - 0.8, cz); WB.decks.push({ x0: cx - 16, x1: cx + 16, z0: cz - 16, z1: cz + 16, y: y + 0.1 });
  WB.W.mapFloors.push({ x0: cx - 16, z0: cz - 16, x1: cx + 16, z1: cz + 16, color: '#9a968a' });
  // flagstone joints, a darker kerb and a pale paving ring round the clock tower (so the square reads as paving, not a slab)
  for (let i = -12; i <= 12; i += 4) { B.box(31.6, 0.04, 0.12, '#7e7a70', cx, y + 0.12, cz + i); B.box(0.12, 0.04, 31.6, '#7e7a70', cx + i, y + 0.12, cz); }
  for (const [kx, kz, kw, kd] of [[0, -15.8, 32, 0.4], [0, 15.8, 32, 0.4], [-15.8, 0, 0.4, 32], [15.8, 0, 0.4, 32]]) B.box(kw, 0.08, kd, '#6e6a60', cx + kx, y + 0.12, cz + kz);
  B.cyl(6.2, 6.2, 0.05, 20, '#aaa69a', cx, y + 0.13, cz);
  B.box(5.4, 0.8, 5.4, stoneD, cx, y + 0.5, cz); B.box(4.4, 16, 4.4, stone, cx, y + 8.5, cz);
  B.box(4.6, 0.5, 4.6, stoneD, cx, y + 16.6, cz); B.cone(3.6, 6, 4, roofC, cx, y + 19.8, cz, Math.PI / 4);
  for (const [fx, fz] of [[0, 2.25], [0, -2.25], [2.25, 0], [-2.25, 0]]) { B.box(fz ? 1.8 : 0.1, 1.8, fz ? 0.1 : 1.8, '#f0e8c8', cx + fx, y + 13.5, cz + fz); B.box(fz ? 1.9 : 0.12, 0.12, fz ? 0.12 : 1.9, '#2a2a2a', cx + fx * 1.01, y + 13.5, cz + fz * 1.01); }
  WB.blockRect(cx - 2.8, cz - 2.8, cx + 2.8, cz + 2.8);
  // market stalls and a bank counter in the square
  const trades = ['merchant', 'armourer', 'fishmonger', 'mage', 'merchant', 'armourer'];
  let k = 0;
  for (const zr of [-9.5, 9.5]) for (const xr of [-8, 0.5, 9]) {
    typedStall(cx + xr, cz + zr, y + 0.1, STALL_ORDER[k % STALL_ORDER.length], zr > 0 ? -1 : 1);
    lazyNpc(trades[k % trades.length], pickOf(FIRST), cx + xr, cz + zr + (zr > 0 ? 0.95 : -0.95), 0, zr > 0 ? Math.PI : 0); k++;
  }
  B.box(1.6, 1.15, 6, '#6a4a2a', cx - 13.5, y + 0.7, cz); B.box(1.8, 0.1, 6.2, '#8a6a3a', cx - 13.5, y + 1.3, cz); WB.blockRect(cx - 14.4, cz - 3.1, cx - 12.6, cz + 3.1);
  for (const dz of [-1.6, 1.6]) lazyNpc('banker', pickOf(FIRST), cx - 14.9, cz + dz, 0, Math.PI / 2);
  for (const [lx, lz] of [[-12, -12], [12, -12], [-12, 12], [12, 12]]) WB.lantern(cx + lx, cz + lz);
  // ---- streets: four avenues out through the gates and a ring street, laid before the houses so they keep clear
  const RING = 36;
  for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { if (plan === 'falador' && sz === -1) { addRoadSegment(cx, cz - 16, cx, cz - 36); continue; } addRoadSegment(cx + sx * 16, cz + sz * 16, cx + sx * (S + 10), cz + sz * (S + 10)); }   // Greymantle: the north avenue ends at the castle gate
  for (const [ax, az, bx, bz] of [[-RING, -RING, RING, -RING], [RING, -RING, RING, RING], [RING, RING, -RING, RING], [-RING, RING, -RING, -RING]]) addRoadSegment(cx + ax, cz + az, cx + bx, cz + bz);
  // the nearest gate joins the road network
  if (nr) { const gates = [[0, -(S + 10)], [0, S + 10], [-(S + 10), 0], [S + 10, 0]].filter(([gx, gz]) => !(plan === 'falador' && gz < 0)).map(([gx, gz]) => [cx + gx, cz + gz]).sort((a, b) => Math.hypot(a[0] - nr.x, a[1] - nr.z) - Math.hypot(b[0] - nr.x, b[1] - nr.z)); const [g0x, g0z] = gates[0]; if (plan === 'falador' && nr.z < cz - S) { const kx2 = g0x < cx ? cx - S - 10 : cx + S + 10, kz2 = cz - S - 10; addRoadSegment(g0x, g0z, kx2, kz2); addRoadSegment(kx2, kz2, nr.x, nr.z); } else addRoadSegment(g0x, g0z, nr.x, nr.z); }   // (round the outside of the walls, never through them)
  // ---- two rings of buildings: civic buildings round the square, homes inside the walls
  const specials = [['church', 9, 9, '#5a4a6a'], ['inn', 9, 8, null], ['smithy', 8, 7, null], ['hall', 9, 8, '#3a4a6a'], ['guild', 8, 8, '#4a3a6a']];
  let built = 0, si = 0;
  const lot = (hx, hz, door, w, d, sp) => {
    if (reserve.some(([a, b, c, e]) => hx + w / 2 + 2 > a && hx - w / 2 - 2 < c && hz + d / 2 + 2 > b && hz - d / 2 - 2 < e)) return null;   // landmark plot
    if (!walled && Math.abs(hx - cx) > 40 && Math.abs(hz - cz) > 40) return null;       // open villages: no houses packed into the far corners
    const res = placeBuilding(hx, hz, w, d, sp ? 5.2 : R(3.8, 5.2), pickOf(st.wall), sp?.[3] || pickOf(st.roof), door, st.flat ? { flatRoof: true, dome: st.roof[0] } : { chimney: rnd() < 0.5, floor: '#7a5a3a' }, 4);
    if (!res) return null;
    built++;
    const ox = door === 'e' ? w / 2 + 2 : door === 'w' ? -w / 2 - 2 : 0, oz = door === 's' ? d / 2 + 2 : door === 'n' ? -d / 2 - 2 : 0;
    const job = sp ? { church: 'priest', inn: 'innkeeper', smithy: 'smith', hall: 'mayor', guild: 'scholar' }[sp[0]] : pickOf(['farmer', 'baker', 'smith', 'scholar', 'fisher', 'guard', 'hunter', 'miner', 'woodcutter']);
    lazyNpc(job, pickOf(FIRST), res.cx + ox, res.cz + oz, sp ? 1 : 2.5);
    if (!sp && rnd() < 0.5) lazyNpc(rnd() < 0.4 ? 'child' : pickOf(['farmer', 'baker', 'scholar', 'guard']), pickOf(FIRST), res.cx + ox + R(-1.5, 1.5), res.cz + oz + R(-1.5, 1.5), 2.5);
    return res;
  };
  // inner ring (between the square and the ring street), doors facing the square
  for (const [ax, az, door] of [[0, -1, 's'], [0, 1, 'n'], [-1, 0, 'e'], [1, 0, 'w']]) for (const t of [-18, -9, 9, 18]) {
    const sp = si < specials.length && Math.abs(t) === 9 ? specials[si++] : null;
    const w = sp ? sp[1] : Math.round(R(6, 8)), d = sp ? sp[2] : Math.round(R(6, 7));
    lot(cx + (ax ? ax * 25 : t), cz + (az ? az * 25 : t), door, ax ? d : w, ax ? w : d, sp);
  }
  // outer ring (between the ring street and the wall), doors facing the ring street
  for (const [ax, az, door] of [[0, -1, 's'], [0, 1, 'n'], [-1, 0, 'e'], [1, 0, 'w']]) for (let t = -44; t <= 44; t += 11) {
    if (Math.abs(t) < 8) continue;
    const w = Math.round(R(6, 8)), d = Math.round(R(6, 7));
    lot(cx + (ax ? ax * 46.5 : t), cz + (az ? az * 46.5 : t), door, ax ? d : w, ax ? w : d, null);
  }
  // guards at each gate, watchmen on the streets
  if (walled) for (const [gx, gz] of [[0, -S], [0, S], [-S, 0], [S, 0]]) for (const sgn of [-1, 1]) {
    const inX = gx ? -Math.sign(gx) * 3 : 0, inZ = gz ? -Math.sign(gz) * 3 : 0;
    lazyNpc('guard', pickOf(FIRST), cx + gx + inX + (gz ? sgn * 3 : 0), cz + gz + inZ + (gx ? sgn * 3 : 0), 0, Math.atan2(gx, gz));
  }
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.6; lazyNpc('guard', pickOf(FIRST), cx + Math.sin(a) * RING, cz + Math.cos(a) * RING, 3); }
  MAP_LABELS.push({ name: cname.toUpperCase(), x: cx, z: cz - 4, t: 'town', min: 0 });
  CITIES.push([cx, cz]); SITES.push([cx, cz]);
  return built;
}
// ---- fairy rings: a ring of mushrooms in wild places; dial a three-letter code to step out at another ring ------------------
const FAIRY_SITES = [['Lumhaven Woods', 112, 30], ['Glimmerwood', 350, -140], ['Stormcrown Highlands', 470, -600], ['Verdant Vale', 330, 620], ['Mirefen Swamp', -540, 170], ['Duskhollow Abbey', -440, 410], ['Obsidian Ziggurat', 150, 650], ['Frostspire Peaks', 120, -470], ['Smugglers\' Cove', 600, 240], ['Mount Cinder (PvP)', -430, -420]];
export const FAIRY_RINGS = [];
function fairyRings() {
  const L1 = 'ABCD', L2 = 'IJKL', L3 = 'PQRS', B = WB.B;
  FAIRY_SITES.forEach(([name, x0, z0], i) => {
    const at = landmarkSpot(x0, z0, 7, 7, 40); if (!at) return;
    const [x, z] = at, y = heightAt(x, z), code = L1[i % 4] + L2[Math.floor(i / 4) % 4] + L3[(i * 3) % 4];
    for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2, mx = x + Math.sin(a) * 2.2, mz = z + Math.cos(a) * 2.2, my = heightAt(mx, mz); B.cyl(0.08, 0.1, 0.35, 5, '#e8e0d0', mx, my + 0.17, mz); B.blob(0.22, k % 2 ? '#c8402a' : '#e86a3a', mx, my + 0.38, mz, 1, 0.5, 1); }
    B.add(new THREE.RingGeometry(1.7, 2.0, 24), '#bff0a0', x, y + 0.04, z, -Math.PI / 2, 0, 0, 1, 1, 1, 'glow', 0);
    const ring = { name, code, x, z };
    FAIRY_RINGS.push(ring);
    WB.registerEntity({ kind: 'object', name: 'Fairy ring', pos: new THREE.Vector3(x, y, z), radius: 2, hitR: 2.4, height: 0.6, range: 3, minimap: '#bff0a0',
      options: () => [{ label: 'Use', target: 'Fairy ring', color: '#00ffff', fn: () => openFairyDial(ring) }, { label: 'Examine', target: 'Fairy ring', color: '#00ffff', instant: true, fn: () => log(`A ring of mushrooms humming with fae magic. This ring's code is ${code}.`) }] });
    MAP_LABELS.push({ name: `Fairy ring ${code}`, x, z: z - 3, t: 'svc', min: 1.6 });
  });
}
function openFairyDial(here) {
  G.ach = G.ach || {}; const known = (G.ach.fairy = G.ach.fairy || {});
  if (!known[here.code]) { known[here.code] = true; G.dirty = true; log(`You attune to the fairy ring ${here.code} (${here.name}). It is now in your fairy ring log.`, { color: '#bff0a0' }); }
  openModal('Fairy ring ' + here.code, (body) => {
    const list = FAIRY_RINGS.filter((r) => r !== here);
    body.innerHTML = `<p class="small">Dial a code to step out at another fairy ring. Rings you have visited are in your log.</p>
      <div class="fr-dial"><input id="fr-code" maxlength="3" placeholder="ABC" style="text-transform:uppercase;width:80px"> <button class="btn" id="fr-go">Teleport</button></div>
      <div class="fr-log">${list.map((r) => `<button class="btn btn-small fr-pick" data-c="${r.code}">${known[r.code] ? `<b>${r.code}</b> ${escapeHtml(r.name)}` : `<b>${r.code}</b> <span class="muted">(unknown)</span>`}</button>`).join('')}</div>`;
    const inp = body.querySelector('#fr-code'); inp.addEventListener('keydown', (e) => e.stopPropagation());
    const go = (code) => { const t = FAIRY_RINGS.find((r) => r.code === String(code).toUpperCase()); if (!t) { log('Nothing happens. That code leads nowhere.'); return; } if (t === here) { log('You are already standing in that ring.'); return; }
      closeModal(); Audio.teleport?.(); if (G.fx && G.player) G.fx.burst(G.player.pos.x, G.player.pos.y + 1, G.player.pos.z, { count: 26, color: 0xbff0a0, speed: 2, up: 2.6, life: 1, size: 0.2, gravity: 0 });
      setTimeout(() => { G.player.teleport(t.x + 2.6, t.z); known[t.code] = true; G.dirty = true; log(`You step out of the fairy ring at ${t.name}.`, { color: '#bff0a0' }); }, 900); };
    body.querySelector('#fr-go').onclick = () => go(inp.value);
    body.querySelectorAll('.fr-pick').forEach((b) => b.addEventListener('click', () => { inp.value = b.dataset.c; }));
  }, { cls: 'small' });
}
/** Three farming plots (two allotments, a herb patch, a compost bin and a gardener each), near the farms of Lumhaven, Highmarch and Qadir. */
function farmPlots() {
  const looks = [{ tunic: '#5a8a3a', legs: '#4a3a28', hair: '#8a5a2a' }, { tunic: '#6a7a3a', legs: '#3a3a4a', hair: '#c8a050' }, { tunic: '#8a7a3a', legs: '#5a4a3a', hair: '#1a1a1a' }];
  [['Lumhaven', -46, 74, 'Gardener Elsie'], ['Highmarch', 470, 440, 'Gardener Dunstan'], ['Qadir', 288, 640, 'Gardener Samira']].forEach(([site, tx, tz, who], i) => {
    const at = landmarkSpot(tx, tz, 20, 18, 60); if (!at) return;
    const [x, z] = at; clearTreesIn(x, z, 12, 11); clearArea(x, z, 14);
    const g = addFarmSite(site, x, z);
    PENS.push([x, z, 22, 20]); WB.W.roadAvoid.push({ x0: x - 10, z0: z - 9, x1: x + 10, z1: z + 9 });
    registerNpcLines({ ['gardener_' + i]: [who, 'Rake the weeds, spread some compost, then plant your seeds. Crops here never catch disease!', 'Your crops keep growing while you are away. Ask me about your patches and I will tell you how they are doing.', 'Fill the compost bin with weeds and you get compost straight away.'] });
    WB.addNPC('gardener_' + i, who, g.gx, g.gz, looks[i], { wander: 1, extra: gardenerActions() });
    WB.withRng(7300 + i, () => {          // an apothecary beside every plot: vials and Herblore ingredients (own random stream, so the world after is unchanged)
      const an = ['Apothecary Wren', 'Apothecary Osgood', 'Apothecary Laleh'][i];
      registerNpcLines({ ['apothecary_' + i]: [an, 'Herb and a vial of water make an unfinished potion. Add the right ingredient and you have a potion!', 'I sell vials and every ingredient you need. Pour your half-empty potions together with Decant.'] }, { ['apothecary_' + i]: 'apothecary' });
      WB.addNPC('apothecary_' + i, an, g.gx + 3.4, g.gz - 3.6, { tunic: '#3a6a5a', legs: '#2a2a3a', hair: ['#8a5a2a', '#c8c8c8', '#1a1a1a'][i] }, { wander: 0.8, extra: [{ label: 'Trade', fn: () => openShop('apothecary') }] });
    });
    joinRoad(x, z + 9.5, 90);
    MAP_LABELS.push({ name: `${site} farming plot`, x, z: z - 11, t: 'lm', min: 0.6 });
  });
}
function buildMarketAndCastles() {
  for (const [x, z, , name] of CITY_SITES) city(x, z, name);
  osrsLandmarks();
  fairyRings();
  farmPlots();
  const hubs = () => [...HUBS, ...CITIES];
  const towns = findSite(4, { spacing: 150, rad: 22, flatTol: 2.4, level: 58, roadMin: 30, roadMax: 95, near: (x, z) => { const g = Math.min(...hubs().map(([hx, hz]) => Math.hypot(hx - x, hz - z))); return g > 130 && g < 240; } });
  for (const t of towns) { clearArea(t.cx, t.cz, 40); marketTown(t); }
  const castles = findSite(5, { spacing: 150, rad: 26, flatTol: 3.2, level: 44, roadMin: 30, roadMax: 130, minOrigin: 160 });
  for (const c of castles) { clearArea(c.cx, c.cz, 28); castle(c); }
}

// ---------------------------------------------------------------------------
// VILLAGES & TOWNSFOLK: dozens of hamlets across the island, each with houses,
// a well, a little market and villagers who live there. Townsfolk are created
// only when you are near (like monsters), so hundreds of them cost nothing.
// ---------------------------------------------------------------------------
const FIRST = ['Aldric', 'Bryn', 'Cedric', 'Dara', 'Edda', 'Fenn', 'Gwen', 'Hale', 'Isolde', 'Joren', 'Kira', 'Lorn', 'Mira', 'Nolan', 'Orla', 'Perrin', 'Quill', 'Rosa', 'Sten', 'Tilda', 'Ulric', 'Vesna', 'Wren', 'Yorick', 'Zara', 'Alma', 'Brom', 'Cora', 'Doran', 'Elsa', 'Finn', 'Greta', 'Hugo', 'Ines', 'Jasper', 'Kell', 'Lena', 'Marek', 'Nessa', 'Osric', 'Pia', 'Rolf', 'Sybil', 'Tomas', 'Una', 'Viggo', 'Willa', 'Xavi', 'Ysolde', 'Zeb'];
const VILLAGE_A = ['Oak', 'Elder', 'Stone', 'Willow', 'Raven', 'Fox', 'Mill', 'Brook', 'Amber', 'Thorn', 'Gold', 'Silver', 'Misty', 'Copper', 'High', 'Low', 'Pine', 'Clover', 'Ash', 'Crow', 'Wolf', 'Sun', 'Moon', 'Star', 'Iron', 'Salt', 'Heather', 'Bracken', 'Falcon', 'Hazel', 'Linden', 'Dusk', 'Dawn', 'Harrow', 'Tern', 'Quarry'];
const VILLAGE_B = ['hollow', 'ford', 'wick', 'stead', 'brook', 'haven', 'vale', 'moor', 'cross', 'bridge', 'field', 'gate', 'rest', 'watch', 'ton', 'by'];
const JOBS = {
  farmer: { title: 'Farmer', tunic: ['#6a8a3a', '#8a6a3a', '#7a7a3a'], lines: ['The soil here is good, if you mind the weather.', 'Keep an eye out for goblins near the fields.'] },
  woodcutter: { title: 'Woodcutter', tunic: ['#8a3a2a', '#6a4a2a'], lines: ['Fit a felling axe handle (fletched from oak logs) onto an axe and carry forester\'s rations: ten percent more experience, and the general store sells the rations.', 'An axe is a woodcutter\'s best friend. Mind the oaks — they fight back.', 'There\'s plenty of timber in these parts.'] },
  miner: { title: 'Miner', tunic: ['#6a6a72', '#8a7a4a'], lines: ['Coal for the forge, copper for the pot. The Dwarven Mine never runs dry.', 'They say the richest veins are far below.'] },
  fisher: { title: 'Fisher', tunic: ['#3a5a7a', '#4a7a8a'], lines: ['The fish move on every so often. Keep your eyes on the ripples.', 'A good net and a bit of patience, that\'s all it takes.'] },
  baker: { title: 'Baker', tunic: ['#f0f0f0', '#e8e0d0'], lines: ['Fresh bread? Not today, I\'m afraid — the miller is late again.', 'Eggs, milk and flour. That\'s the whole secret.'] },
  smith: { title: 'Smith', tunic: ['#5a4a3a', '#6a4a2a'], lines: ['Bronze for beginners, rune for heroes. Take your ore to a furnace.', 'A reinforced blade cuts better. Try the anvil.'] },
  guard: { title: 'Guard', tunic: ['#2e4a7a'], lines: ['Keep your weapons sheathed in town and we\'ll get along fine.', 'The roads are safer near the settlements. Further out, mind the monsters.'] },
  hunter: { title: 'Hunter', tunic: ['#5a6a3a', '#6a5a3a'], lines: ['Wolves and bears further out. The deeper you go, the nastier they get.'] },
  priest: { title: 'Priest', tunic: ['#f0f0f0'], lines: ['May the light guide your path, traveller.', 'Bones buried with respect bring a blessing.'] },
  shepherd: { title: 'Shepherd', tunic: ['#a08a5a', '#8a7a5a'], lines: ['Quiet work, mostly. The fences keep the cows and chickens in.'] },
  scholar: { title: 'Scholar', tunic: ['#4a3a7a', '#5a4a8a'], lines: ['I am recording every settlement on the island. Have you been to many?'] },
  child: { title: 'Child', tunic: ['#d8a838', '#a8d868', '#d86868'], lines: ['Hi! Are you an adventurer? Have you seen a real monster?', 'My dad says I can\'t go past the fence.'], scale: 0.62 },
  merchant: { title: 'Merchant', tunic: ['#8a3a2a', '#3a3a8a'], lines: ['Wares for every traveller! Have a look.'], shop: 'general' },
  innkeeper: { title: 'Innkeeper', tunic: ['#8a3a3a', '#7a4a2a'], lines: ['Hot food and a warm hearth. What can I get you?'], shop: 'tavern' },
  armourer: { title: 'Armourer', tunic: ['#5a5a62', '#6a5a4a'], lines: ['Plate, chain and shield — forged by hand. Have a look.'], shop: 'armoury' },
  fishmonger: { title: 'Fishmonger', tunic: ['#3a6a8a', '#4a7a7a'], lines: ['Fresh from the river this morning! Nets, pots and harpoons too.'], shop: 'fishing' },
  mage: { title: 'Mage', tunic: ['#4a3a9a', '#6a3a8a'], lines: ['Runes, staves and a little magic. Only the finest.'], shop: 'magic' },
  banker: { title: 'Banker', tunic: ['#2e4a7a'], lines: ['Your valuables are safe with us. Would you like to open your bank?'], bank: true },
  lord: { title: 'Lord', tunic: ['#7a1a3a', '#3a2a7a'], lines: ['Welcome to my hall. Peace holds in these lands, thanks to brave folk like you.'], beard: true },
  steward: { title: 'Steward', tunic: ['#3a3a6a'], lines: ['The armoury is open to honest adventurers. Mind the walls — they are older than they look.'], shop: 'armoury' },
  mayor: { title: 'Mayor', tunic: ['#7a1a3a', '#1a5a4a'], lines: ['Welcome to our market town! Stalls, an inn, a bank — everything a traveller needs.'], beard: true },
  elder: { title: 'Elder', tunic: ['#5a4a8a', '#3a5a6a'], lines: ['Welcome to our village. We are simple folk, but we look after travellers.'], beard: true },
};
const SKINS = ['#e0ac7e', '#c68e5e', '#f0c8a0', '#a8724a', '#8a5a3a'], HAIRS = ['#3b2414', '#1a1a1a', '#8a5a2a', '#c8a050', '#9a9a9a', '#6a3a1a'];
const LAZY = [];
let lazyId = 0;
function lazyNpc(job, name, x, z, wander = 3, face) {
  const j = JOBS[job], id = `vn_${++lazyId}`;
  const look = { skin: SKINS[Math.floor(rnd() * SKINS.length)], hair: HAIRS[Math.floor(rnd() * HAIRS.length)], tunic: j.tunic[Math.floor(rnd() * j.tunic.length)], legs: ['#4a3a28', '#3a3a4a', '#5a4a3a'][Math.floor(rnd() * 3)], scale: j.scale || 1 };
  if (j.beard) look.beard = '#c8c8c8';
  if (job === 'guard') look.gear = { head: 'bronze_med_helm', body: 'iron_platebody', weapon: 'iron_spear' };
  registerNpcLines({ [id]: [`${j.title} ${name}`, ...j.lines] }, j.shop ? { [id]: j.shop } : null);
  LAZY.push({ id, name: `${j.title} ${name}`, x, z, look, wander, shop: j.shop, bank: j.bank, face, live: null });
}
function styleAt(x, z) {
  const bio = biomeAt(x, z);
  if (bio === 'frost' || bio === 'high') return { wall: ['#8a6a4a', '#7a5a3a', '#6a5a4a'], roof: ['#e8f0f6', '#dfe8f0', '#c8d4e0'] };      // frostlands: snow-capped roofs
  if (bio === 'swamp') return { wall: ['#6a5a3a', '#5a4a30', '#7a6a4a'], roof: ['#3a4a2a', '#4a5a30', '#2a3a22'] };  // swamp
  if (bio === 'desert') return { wall: ['#e0c89a', '#d4b888', '#e8d4a8'], roof: ['#f2ecdc', '#e8dcc0', '#dccca8'], flat: true };   // like Al Kharid: sandstone, flat roofs and white domes  // desert sandstone
  if (bio === 'coast') return { wall: ['#e8e0d0', '#d8d0c0', '#f0e8d8'], roof: ['#3a5a7a', '#4a6a8a', '#2a4a6a'] };    // coast: whitewashed
  if (bio === 'dusk') return { wall: ['#8a8090', '#7a7080', '#9a90a0'], roof: ['#3a2a4a', '#4a3a5a', '#2a2a3a'] };    // duskwood: slate and lilac
  if (bio === 'glim') return { wall: ['#d8c8a0', '#c8b898', '#e0d0a8'], roof: ['#2a5a5a', '#3a6a6a', '#4a3a6a'] };   // glimmerwood: teal and violet
  return { wall: ['#d8c8a0', '#c8b898', '#e0d0a8', '#b8a888'], roof: ['#7a3a2a', '#8a4a2a', '#6a3a2a', '#3a5a7a', '#5a6a3a'] };
}
/** Highmarch: two cobbled avenues from the Iron Stag square to the four gates, lined with townhouses that face them. */
function highmarchStreets() {
  const cx = 420, cz = 420, R0 = 15, GATE = 58;
  for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) addRoadSegment(cx + sx * R0, cz + sz * R0, cx + sx * GATE, cz + sz * GATE);
  const st = { wall: ['#d8c8a8', '#c8b898', '#e0d4b8', '#cbbfa6'], roof: ['#7a3a2a', '#4a5a7a', '#8a4a2a', '#3a4a6a'] };
  const SET = 7.4;
  gapNow = 2.5;
  try {
    for (const alongX of [true, false]) for (const side of [-1, 1]) for (const u of [-42, -30.5, -19, 19, 30.5, 42]) {
      const w = 8 + Math.round(R(-1, 0)), d = 7;
      const bw = alongX ? w : d, bd = alongX ? d : w;
      const hx = alongX ? cx + u : cx + side * (SET + d / 2), hz = alongX ? cz + side * (SET + d / 2) : cz + u;
      const door = alongX ? (side < 0 ? 's' : 'n') : (side < 0 ? 'e' : 'w');
      if (!(apronFree(hx, hz, bw, bd, door) && clearSpot(hx, hz, bw, bd) && flat(hx, hz, bw, bd) && roadFree(hx, hz, bw, bd, 2))) continue;
      const res = placeBuilding(hx, hz, bw, bd, R(4.4, 5.6), pickOf(st.wall), pickOf(st.roof), door, { chimney: rnd() < 0.6, floor: '#7a5a3a' }, 0);
      if (!res) continue;
      if (rnd() < 0.8) { const [ax, az] = awayFromDoor(door, 1); table(res.cx + ax, res.cz + az, res.b.y); }
      const ox = door === 'e' ? bw / 2 + 2 : door === 'w' ? -bw / 2 - 2 : 0, oz = door === 's' ? bd / 2 + 2 : door === 'n' ? -bd / 2 - 2 : 0;
      lazyNpc(pickOf(['baker', 'smith', 'scholar', 'guard', 'merchant', 'farmer', 'child']), pickOf(FIRST), res.cx + ox, res.cz + oz, 2.5);
    }
  } finally { gapNow = GAP; }
  // lamp posts along the avenues
  for (const u of [-36, -24, 24, 36]) { WB.lantern(cx + u, cz + 3.4); WB.lantern(cx - 3.4, cz + u); }
}
const pickOf = (a) => a[Math.floor(rnd() * a.length)];
/** Nearest point on the trail network that a footpath can reach WITHOUT running along or through a castle / city wall. */
function nearestOpenRoadPoint(x, z) {
  const walls = WB.W.wallsMap, sd = (px, pz, a, b, c, d) => { const dx = c - a, dz = d - b, t = Math.max(0, Math.min(1, ((px - a) * dx + (pz - b) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(px - a - dx * t, pz - b - dz * t); };
  const clear = (px, pz) => { for (let t = 0; t <= 1.001; t += 0.05) { const qx = x + (px - x) * t, qz = z + (pz - z) * t; for (const [a, b, c, d] of walls) if (sd(qx, qz, a, b, c, d) < 3.2) return false; } return true; };
  // sample along each trail so a clear point is found even if the closest one is hemmed in; test the nearest first and stop at
  // the first clear one (the wall test is the slow part; the answer is the same as testing them all)
  const cand = [];
  for (const [ax, az, bx, bz] of SEGS) {
    const dx = bx - ax, dz = bz - az;
    for (const t of [0, 0.25, 0.5, 0.75, 1]) { const px = ax + dx * t, pz = az + dz * t; cand.push({ x: px, z: pz, d: Math.hypot(px - x, pz - z) }); }
  }
  cand.sort((p, q) => p.d - q.d);
  for (const p of cand) if (clear(p.x, p.z)) return p;
  return null;
}
function buildVillages() {
  const placed = [], bm = WB.W.buildingsMap;
  const cands = [];
  for (let gx = -760; gx <= 760; gx += 36) for (let gz = -760; gz <= 760; gz += 36) cands.push([gx + R(-12, 12), gz + R(-12, 12)]);
  cands.sort(() => rnd() - 0.5);
  const goodSite = (cx, cz, onRoad = false) => {
    if (!isWalkable(cx, cz) || regionAt(cx, cz).dungeon) return false;
    if (cx < -60 && cz < -80) return false;                                       // Ashlands
    if (!onRoad) { const nr = nearestRoadPoint(cx, cz); if (!nr || nr.d < 14 || nr.d > 100) return false; }   // close enough to reach, not on the road itself
    if (Math.hypot(cx, cz) < 70) return false;
    if (Math.abs(cx - 8) < 90 && cz < -62 && cz > -290) return false;                  // the Dwarven Mine canyon: no houses
    { const g = Math.min(...[...HUBS, ...CITIES].map(([hx, hz]) => Math.hypot(hx - cx, hz - cz))); if (g < CS + 40 || g > 210) return false; }   // villages gather around the towns & cities; the wilds between stay wild
    if (bm.some((b) => Math.hypot((b.x0 + b.x1) / 2 - cx, (b.z0 + b.z1) / 2 - cz) < 36)) return false;
    if (inPen(cx, cz, 12, 12, 4)) return false;
    if (placed.some(([px, pz]) => Math.hypot(px - cx, pz - cz) < 56) || SITES.some(([px, pz]) => Math.hypot(px - cx, pz - cz) < 60)) return false;
    let lo = 1e9, hi = -1e9; for (let a = 0; a < 8; a++) { const h = heightAt(cx + Math.sin(a) * 14, cz + Math.cos(a) * 14); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    return hi - lo < 2.2;
  };
  let made = 0, houses = 0;
  /** Would placeBuilding succeed exactly here (no searching)? Used to plan a whole village before building any of it. */
  const fits = (x, z, w, d, door) => Math.hypot(x, z) >= 40 && apronFree(x, z, w, d, door) && clearSpot(x, z, w, d, true) && flat(x, z, w, d) && roadFree(x, z, w, d, 2);
  /**
   * One planned village. road = null: a new street of its own (pointing at the nearest trail), centred on (cx, cz).
   * road = [ax, az, bx, bz]: the houses line both sides of that (nearly straight, nearly axis-aligned) trail.
   */
  const makeVillage = (cx, cz, road) => { gapNow = 3; try { return makeVillage0(cx, cz, road); } finally { gapNow = GAP; } };
  const makeVillage0 = (cx, cz, road) => {
    const st = styleAt(cx, cz), perSide = 3 + Math.floor(rnd() * 2);
    const nr0 = road ? null : (nearestOpenRoadPoint(cx, cz) || nearestRoadPoint(cx, cz));
    const alongX = road ? Math.abs(road[2] - road[0]) >= Math.abs(road[3] - road[1]) : (!nr0 || Math.abs(nr0.x - cx) >= Math.abs(nr0.z - cz));
    const dirSign = nr0 ? Math.sign(alongX ? nr0.x - cx : nr0.z - cz) || 1 : 1;
    // centre line of the street at an along-street coordinate u
    const across = (u) => {
      if (!road) return alongX ? cz : cx;
      const [ax, az, bx, bz] = road;
      return alongX ? az + (bz - az) * (u - ax) / (bx - ax) : ax + (bx - ax) * (u - az) / (bz - az);
    };
    const c0 = alongX ? cx : cz;
    const HW = 7, HD = 6, STEP = 11.5, SET = road ? 7.4 : 6.5;
    const L = perSide * STEP / 2 + 8;
    // level the ground first so the plan below sees the final heights
    { let sum = 0, cnt = 0; for (let a = 0; a < 12; a++) for (const rr of [0, 10, 20]) { sum += heightAt(cx + Math.sin(a * 0.5236) * rr, cz + Math.cos(a * 0.5236) * rr); cnt++; }
      WB.addFlatZone(cx, cz, 34, Math.max(0.35, sum / cnt)); }
    // plan every lot; the middle lot on one side stays open as the village green
    const lots = [];
    for (const side of [-1, 1]) for (let i = 0; i < perSide; i++) {
      const off = (i - (perSide - 1) / 2) * STEP;
      if (side < 0 && Math.abs(off) < 0.1) continue;
      const w = HW + Math.round(R(-1, 1)), d = HD + Math.round(R(-1, 1));
      const u = c0 + off, v = across(u) + side * (SET + d / 2);
      const hx = alongX ? u : v, hz = alongX ? v : u, bw = alongX ? w : d, bd = alongX ? d : w;
      const door = alongX ? (side < 0 ? 's' : 'n') : (side < 0 ? 'e' : 'w');
      lots.push({ hx, hz, bw, bd, door, side, u });
    }
    // trees first, then check the plan: too few lots fit -> build nothing at all (no stray houses)
    const ok = lots.filter((l) => fits(l.hx, l.hz, l.bw, l.bd, l.door));
    if (ok.length < 3) return false;
    clearArea(cx, cz, 30);
    const doors = [];
    for (const l of ok) {
      const res = placeBuilding(l.hx, l.hz, l.bw, l.bd, R(3.6, 4.2), pickOf(st.wall), pickOf(st.roof), l.door, st.flat ? { flatRoof: true, dome: st.roof[0], chimney: false } : { chimney: rnd() < 0.5, floor: '#7a5a3a' }, 0);
      if (!res) continue;
      houses++;
      doors.push({ x: res.cx, z: res.cz, door: l.door, w: l.bw, d: l.bd });
      const gy = heightAt(res.cx, res.cz), edge = across(l.u) + l.side * (SET - 1.4);
      // a low picket fence along the front garden (with a gap at the door) and a flower box
      const len = alongX ? l.bw : l.bd;
      for (const half of [-1, 1]) {
        // short pickets and rails that each sit on their own bit of ground (one long plank would dig into a slope)
        const c0 = alongX ? res.cx : res.cz, a0 = c0 + half * 0.8, a1 = c0 + half * (len / 2);
        const n = Math.max(1, Math.round(Math.abs(a1 - a0) / 0.5));
        for (let i = 0; i <= n; i++) {
          const t = a0 + (a1 - a0) * i / n, px = alongX ? t : edge, pz = alongX ? edge : t, py = heightAt(px, pz);
          WB.B.box(0.1, 0.62, 0.1, '#e8dcc0', px, py + 0.31, pz);
          if (i < n) { const t2 = a0 + (a1 - a0) * (i + 0.5) / n, qx = alongX ? t2 : edge, qz = alongX ? edge : t2, qy = heightAt(qx, qz), L2 = Math.abs(a1 - a0) / n;
            WB.B.box(alongX ? L2 : 0.06, 0.07, alongX ? 0.06 : L2, '#e8dcc0', qx, qy + 0.45, qz); }
        }
      }
      if (rnd() < 0.75) WB.B.box(0.7, 0.35, 0.7, '#a85a3a', (alongX ? res.cx + 2 : edge - l.side * 0.6), gy + 0.18, (alongX ? edge - l.side * 0.6 : res.cz + 2));
      if (rnd() < 0.8) { const [ax, az] = awayFromDoor(l.door, 1); table(res.cx + ax, res.cz + az, res.b.y); }
    }
    if (!road) {
      // the street itself, joined to the nearest trail
      addRoadSegment(alongX ? cx - L : cx, alongX ? cz : cz - L, alongX ? cx + L : cx, alongX ? cz : cz + L);
      if (nr0) addRoadSegment(alongX ? cx + dirSign * L : cx, alongX ? cz : cz + dirSign * L, nr0.x, nr0.z);
    }
    for (const k of [-1, 1]) { const u = c0 + k * (L - 4), v = across(u) + 3.2; WB.lantern(alongX ? u : v, alongX ? v : u); }
    placed.push([cx, cz]); made++;
    // well on the village green (the open lot), set back from the street
    const gv = across(c0) - (SET + 3);
    const wx = alongX ? cx : gv, wz = alongX ? gv : cz, wy = heightAt(wx, wz);
    WB.B.cyl(1.0, 1.1, 0.8, 10, '#8a867c', wx, wy + 0.4, wz); WB.B.cyl(0.6, 0.6, 0.12, 10, '#2a6a9a', wx, wy + 0.78, wz);
    for (const s2 of [-1, 1]) WB.B.box(0.15, 2.4, 0.15, '#4e3420', wx + s2 * 1.2, wy + 1.2, wz);
    WB.B.box(2.6, 0.15, 0.15, '#4e3420', wx, wy + 2.4, wz);
    WB.B.cone(2.0, 0.9, 4, pickOf(st.roof), wx, wy + 2.95, wz, Math.PI / 4);
    WB.B.cyl(1.2, 1.25, 0.18, 10, '#6a665c', wx, wy + 0.1, wz);
    WB.B.box(0.4, 0.4, 0.4, '#5a3a22', wx + 1.7, wy + 0.2, wz + 1.2);
    WB.blockCircle(wx, wz, 1.3);
    // a bench and a couple of trimmed trees on the green
    WB.B.box(alongX ? 2.2 : 0.6, 0.45, alongX ? 0.6 : 2.2, '#7a5a38', wx + (alongX ? 3.4 : 0), wy + 0.25, wz + (alongX ? 0 : 3.4));
    const vname = pickOf(VILLAGE_A) + pickOf(VILLAGE_B);
    MAP_LABELS.push({ name: vname, x: cx, z: cz - 3, t: 'lm', min: 1.2, road: !!road });
    // people: an elder, one or two residents per house, plus a merchant / innkeeper in the bigger ones
    const nm = () => pickOf(FIRST), built = doors.length;
    lazyNpc('elder', nm(), wx + 2.2, wz + 2.2, 2);
    if (built >= 5) lazyNpc('merchant', nm(), wx - 2.6, wz + 2.2, 1);
    if (built >= 7) lazyNpc('innkeeper', nm(), wx + 3, wz - 2.8, 1);
    const resident = (st.flat ? ['farmer', 'shepherd', 'merchant', 'child', 'guard', 'baker', 'miner', 'scholar'] : ['farmer', 'woodcutter', 'miner', 'fisher', 'baker', 'smith', 'guard', 'hunter', 'priest', 'shepherd', 'scholar', 'child']).filter((j) => JOBS[j]);
    for (const dd of doors) {
      const job = pickOf(resident), ox = dd.door === 'e' ? dd.w / 2 + 2 : dd.door === 'w' ? -dd.w / 2 - 2 : 0, oz = dd.door === 's' ? dd.d / 2 + 2 : dd.door === 'n' ? -dd.d / 2 - 2 : 0;
      lazyNpc(job === 'merchant' ? 'farmer' : job, nm(), dd.x + ox + R(-1, 1), dd.z + oz + R(-1, 1), 4);
      if (rnd() < 0.6) lazyNpc(rnd() < 0.35 ? 'child' : pickOf(resident.filter((j) => j !== 'merchant')), nm(), dd.x + ox + R(-2.5, 2.5), dd.z + oz + R(-2.5, 2.5), 3);
    }
    return true;
  };
  // 1) roadside villages: houses lining the trails themselves, wherever a trail runs straight along a compass line
  { const segs = SEGS.slice().filter((g) => Math.hypot(g[2] - g[0], g[3] - g[1]) >= 46).sort(() => rnd() - 0.5);
    for (const g of segs) {
      if (made >= 22) break;
      const [ax, az, bx, bz] = g, dx = bx - ax, dz = bz - az, Lg = Math.hypot(dx, dz);
      if (Math.min(Math.abs(dx), Math.abs(dz)) / Lg > 0.22) continue;             // within ~12 degrees of a compass line
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      if (!goodSite(mx, mz, true)) continue;
      makeVillage(mx, mz, g);
    } }
  // 2) the rest: evenly spread hamlets near the towns, each with its own street joined to the nearest trail
  let pool = cands.filter(([x, z]) => goodSite(x, z));
  const gap = (c) => { let m = 1e9; for (const [px, pz] of placed) m = Math.min(m, Math.hypot(px - c[0], pz - c[1])); for (const [px, pz] of SITES) m = Math.min(m, Math.hypot(px - c[0], pz - c[1])); return m; };
  while (made < 46 && pool.length) {
    let bi = 0, bg = -1; for (let i = 0; i < pool.length; i++) { const g = gap(pool[i]); if (g > bg) { bg = g; bi = i; } }
    const [cx, cz] = pool.splice(bi, 1)[0];
    if (bg < 58 || !goodSite(cx, cz)) continue;
    makeVillage(cx, cz, null);
  }
  // Townsfolk for the existing towns: group the hand-built buildings into clusters and add citizens
  const clusters = [];
  for (const b of bm.slice(0, 40)) { const bx = (b.x0 + b.x1) / 2, bz = (b.z0 + b.z1) / 2; const c = clusters.find((c) => Math.hypot(c.x - bx, c.z - bz) < 60); if (c) { c.n++; c.x = (c.x * (c.n - 1) + bx) / c.n; c.z = (c.z * (c.n - 1) + bz) / c.n; } else clusters.push({ x: bx, z: bz, n: 1 }); }
  for (const c of clusters) if (c.n >= 3) for (let i = 0; i < 9; i++) {
    const job = pickOf(['farmer', 'woodcutter', 'miner', 'fisher', 'baker', 'smith', 'guard', 'hunter', 'priest', 'scholar', 'child', 'child']);
    { const b = pickOf(bm.slice(0, 40).filter((b) => Math.hypot((b.x0 + b.x1) / 2 - c.x, (b.z0 + b.z1) / 2 - c.z) < 60)); lazyNpc(job, pickOf(FIRST), rnd() < 0.5 ? b.x0 - 1.8 : b.x1 + 1.8, R(b.z0, b.z1), 3); }
  }
  return { villages: made, houses };
}
let lazyT = 0;
/** Creates townsfolk when you get near and removes them again when you leave (hundreds exist, ~60 at a time). */
export function updateLazyNpcs(dt, px, pz) {
  lazyT -= dt;
  if (lazyT > 0 || !LAZY.length) return;
  lazyT = 0.9;
  let live = 0;
  for (const n of LAZY) {
    const d = Math.hypot(n.x - px, n.z - pz);
    if (n.live) {
      live++;
      if (d > 170 && G.time > (n.live.holdUntil || 0)) { n.live.plate?.userData?.dispose?.(); G.scene.remove(n.live.model.root); unregisterEntity(n.live); const k = G.npcs.indexOf(n.live); if (k >= 0) G.npcs.splice(k, 1); n.live = null; }
    } else if (d < 110 && live < 90) {
      let x = n.x, z = n.z;
      for (let r = 0; r < 8 && !isWalkable(x, z); r++) { x = n.x + R(-2, 2) * (r + 1); z = n.z + R(-2, 2) * (r + 1); }
      if (!isWalkable(x, z)) continue;
      n.live = WB.addNPC(n.id, n.name, x, z, n.look, { wander: Math.min(n.wander, 3), face: n.face ?? rnd() * 6.283, extra: n.shop ? [{ label: 'Trade', range: 3.4, fn: () => openShop(n.shop) }] : n.bank ? [{ label: 'Bank', range: 3.4, fn: () => openBank() }] : [], examine: `${n.name}, a resident of these parts.` });
      live++;
    }
  }
}

export function buildExtras() {
  // Groves of choppable trees (Lumhaven fields & woods, Highmarch vale, coast, Glimmerwood, Bogwater)
  scatterTrees('tree', -30, 64, 22, 12); scatterTrees('tree', 24, 76, 20, 10); scatterTrees('tree', -66, -34, 22, 10); scatterTrees('tree', 28, -60, 22, 10);
  scatterTrees('tree', 58, 4, 34, 16); scatterTrees('oak', 90, 4, 30, 10); scatterTrees('oak', -20, 120, 24, 7); scatterTrees('tree', 8, 112, 22, 9);
  scatterTrees('tree', 460, 380, 42, 12); scatterTrees('tree', 380, 460, 42, 10); scatterTrees('oak', 440, 330, 32, 8); scatterTrees('willow', 520, 430, 30, 6);
  scatterTrees('palm', 600, 60, 34, 10); scatterTrees('palm', 640, 150, 30, 8);
  scatterTrees('willow', 340, 10, 40, 10); scatterTrees('maple', 300, -30, 36, 6); scatterTrees('elder', 380, 60, 30, 3);
  scatterTrees('willow', -470, 60, 50, 12); scatterTrees('tree', -330, 100, 36, 8);
  scatterTrees('oak', 160, 60, 30, 8); scatterTrees('yew', 190, -40, 24, 4);
  // Farm animals live ONLY in fenced pens (big ones, so fewer are needed)
  const inBox = (sp, x0, z0, x1, z1) => sp.x > x0 && sp.x < x1 && sp.z > z0 && sp.z < z1;
  for (let i = ENEMY_SPAWNS.length - 1; i >= 0; i--) {
    const sp = ENEMY_SPAWNS[i];
    if ((sp.type === 'cow' || sp.type === 'chicken') && !inBox(sp, -48, 14, -32, 30)) ENEMY_SPAWNS.splice(i, 1);
  }
  buildTown();                                  // the town's own buildings first, so the paddocks and fields fit round them
  buildSkillSites();                            // then the Runecrafting Circle and Agility Course: a short walk from Lumhaven, before the paddocks and villages take the space
  // Lumhaven laid out like Lumbridge: west of the castle, Giles' farmstead (his hen coop, dairy cows) with a sheep pen and his
  // cow field beyond it, then the big wheat field; across the river bridge to the east, the big cow field with a chicken farm
  // to its south (and the goblins camped just past them). The pens have their own random stream: the rest of the world stays put.
  WB.withRng(5160, () => {
    placePen(-75, 118, 36, 26, 'sheep', 14);      // Giles' sheep pen
    placePen(-70, 160, 50, 34, 'cow', 18);        // Giles' cow field
    placeWheat(-95, 198, 44, 30);                 // the big wheat field
    placePen(168, 40, 42, 30, 'cow', 20);         // the cow field across the river bridge
    placePen(160, 105, 38, 26, 'chicken', 16);    // the chicken farm
  });
  placePen(430, 490, 56, 38, 'cow', 22);        // Highmarch
  placePen(488, 436, 40, 28, 'chicken', 20);
  placePen(312, 612, 52, 36, 'cow', 20);        // Qadir farmland
  placePen(502, 506, 40, 28, 'chicken', 18);
  buildMarketAndCastles();
  buildVillages();
  populateWorld();
  // market squares stand beside the trails: cut any road that runs through one
  WB.W.cropRows = [];   // (the old Verdant Vale crop-row blocks are gone: they read as stray blocks, not crops)
  // Highmarch is a walled city: no trees inside it (the hand-placed ones from the realm builder are removed)
  for (const t of [...WB.W.trees]) if (!t.removed && Math.hypot(t.pos.x - 420, t.pos.z - 420) < 88) dropTree(t);
  for (const t of [...WB.W.trees]) if (!t.removed && t.pos.x > 41 && t.pos.x < 63 && t.pos.z > 40 && t.pos.z < 64) dropTree(t);   // the graveyard behind the chapel: no trees among the graves
  highmarchStreets();
  // the Ashen Circle (Vaz'goroth's arena): the trail goes round it, never through the fight
  { WB.clipRoadsFromBox(-165, -60, -135, -30);
    const a = nearestRoadPoint(-140, -28), b = nearestRoadPoint(-149, -62);
    if (a && b && a.d < 6 && b.d < 6) { addRoadSegment(a.x, a.z, -127, -34); addRoadSegment(-127, -34, -127, -56); addRoadSegment(-127, -56, b.x, b.z); } }
  // no mining in the PvP lands (Ashlands, Mount Cinder): the ore rocks that stood there are removed, with their map labels
  for (let i = WB.W.rocks.length - 1; i >= 0; i--) { const r = WB.W.rocks[i]; if (r.cave || !regionAt(r.pos.x, r.pos.z).wild) continue;
    r.group.removeFromParent(); r.ao?.removeFromParent(); unregisterEntity(r); WB.unblockRect(r.pos.x - 1, r.pos.z - 1, r.pos.x + 1, r.pos.z + 1); WB.W.rocks.splice(i, 1); }
  for (let i = MAP_LABELS.length - 1; i >= 0; i--) if (/rocks/i.test(MAP_LABELS[i].name) && /(Ashlands|PvP)/i.test(MAP_LABELS[i].name)) MAP_LABELS.splice(i, 1);
  // any other trail that still runs through a pen or field goes round it
  for (const b of [...WB.W.roadAvoid]) rerouteRoadsAround(b.x0 + 1, b.z0 + 1, b.x1 - 1, b.z1 - 1);
  // the dairy pen and the chicken coop at Giles' Farm: the trail from the mill to the farmhouse goes round them, never through
  { WB.clipRoadsFromBox(-76, 31, -48.5, 54);
    addRoadSegment(-63, 30, -46, 31); addRoadSegment(-46, 31, -46, 44); }
  // the old wheat field beside the dairy pen: fenced like the others, with a gate in the middle of the north and south sides
  { const x0 = -83.5, x1 = -66.5, z0 = 11.5, z1 = 28.5, cx = -75;
    for (const t of WB.W.trees) if (!t.removed && t.pos.x > x0 - 1 && t.pos.x < x1 + 1 && t.pos.z > z0 - 1 && t.pos.z < z1 + 1) dropTree(t);
    WB.fence(x0, z0, x1, z0, '#7a5a32', { gapAt: cx }); WB.fence(x0, z1, x1, z1, '#7a5a32', { gapAt: cx });
    WB.fence(x0, z0, x0, z1); WB.fence(x1, z0, x1, z1); }
  // Slayer masters (Lumhaven courtyard, Highmarch) and the Adventure log
  for (const [id, m, sx, sz, look] of [['turael', MASTERS.turael, 6, 22, { tunic: '#7a3a3a', legs: '#3a3a3a', hair: '#c8c8c8', beard: '#c8c8c8', gear: { weapon: 'iron_spear' } }], ['mazchna', MASTERS.mazchna, 436, 430, { tunic: '#4a2a5a', legs: '#2a2a3a', hair: '#1a1a1a', gear: { body: 'steel_platebody', weapon: 'steel_sword' } }]]) {
    let x = sx, z = sz; for (let r = 1; r < 14 && !isWalkable(x, z); r++) for (let k = 0; k < 12; k++) { const a = k / 12 * 6.283, qx = sx + Math.sin(a) * r, qz = sz + Math.cos(a) * r; if (isWalkable(qx, qz)) { x = qx; z = qz; break; } }
    registerNpcLines({ [id]: [m.name + ', Slayer master', 'Monsters need hunting, and I know which ones. Ask me for an assignment.', 'Finish tasks to earn Slayer points, with bonuses for streaks of 5 and 10. Spend them in my Rewards.', 'Your Enchanted gem or Slayer ring will tell you how your task is going.'] });
    WB.addNPC(id, m.name, x, z, look, { wander: 1.5, extra: [
      { label: 'Assignment', fn: () => getTask(id) }, { label: 'Rewards', fn: () => openSlayerRewards(m.name) }, { label: 'Check-task', fn: () => checkTask() },
    ] });
    MAP_LABELS.push({ name: m.name + ' (Slayer master)', x, z: z - 3, t: 'svc', min: 1.2 });
  }
  // no trees standing in water
  for (const t of [...WB.W.trees]) if (!t.removed) { const wl = waterLevelAt(t.pos.x, t.pos.z); if (wl !== null && heightAt(t.pos.x, t.pos.z) < wl - 0.2) dropTree(t); }
  // every fishing spot must have dry, walkable bank within reach (spots by cliffs or ice are moved to the nearest good water)
  { const bankNear = (x, z) => { for (let a = 0; a < 12; a++) for (const d of [2.5, 3.5, 4.3]) { const bx = x + Math.sin(a * 0.5236) * d, bz = z + Math.cos(a * 0.5236) * d; if (isWalkable(bx, bz)) return true; } return false; };
    const wet = (x, z) => { const wl = waterLevelAt(x, z); return wl !== null && heightAt(x, z) < wl - 0.3; };
    for (const sp of WB.W.spots) {
      if (sp.spotType === 'ice' || bankNear(sp.pos.x, sp.pos.z)) continue;
      let best = null;
      for (let r = 1; r <= 16 && !best; r += 1) for (let k = 0; k < 16 && !best; k++) { const x = sp.pos.x + Math.sin(k * 0.3927) * r, z = sp.pos.z + Math.cos(k * 0.3927) * r; if (wet(x, z) && bankNear(x, z)) best = [x, z]; }
      if (best) { sp.pos.x = best[0]; sp.pos.z = best[1]; sp.home = { x: best[0], z: best[1] }; sp.group.position.x = best[0]; sp.group.position.z = best[1]; }
    } }
  WB.withRng(5150, () => buildPorts({ joinRoad, clearTreesIn, MAP_LABELS, registerNpcLines }));
  WB.withRng(5152, () => {      // the Lantern Siege: the arena far out at sea and the Siege Sergeant east of Lumhaven
    buildSiegeArena();
    const at = landmarkSpot(48, -40, 14, 12, 70); if (!at) return;
    clearTreesIn(at[0], at[1], 8, 7);
    buildSiegeLobby(at, { registerNpcLines, joinRoad, heightAt });
    MAP_LABELS.push({ name: '🏮 Lantern Siege', x: at[0], z: at[1] - 5, t: 'lm', min: 0.6 });
  });
  WB.withRng(5153, () => {      // the Sunken Vault raid: built far out at sea, entered from a stairwell between Greymantle and the north-east coast
    buildRaid();
    const at = landmarkSpot(560, -470, 14, 12, 80); if (!at) return;
    clearTreesIn(at[0], at[1], 9, 9);
    buildRaidEntrance(at, { registerNpcLines, joinRoad, heightAt });
    MAP_LABELS.push({ name: '🌊 Sunken Vault (raid)', x: at[0], z: at[1] - 6, t: 'lm', min: 0.6 });
  });
  WB.withRng(5170, () => buildRidgeCourse());   // the second Agility course, near Thornbury (own random stream: the world stays put)
  WB.withRng(5155, () => {      // Banner Wars: the arena far out at sea and the Banner Marshal near the Siege Sergeant
    buildBannerArena();
    const at = landmarkSpot(66, -62, 10, 8, 70); if (!at) return;
    clearTreesIn(at[0], at[1], 6, 6);
    buildBannerLobby(at, { registerNpcLines, heightAt });
    MAP_LABELS.push({ name: '🚩 Banner Wars', x: at[0], z: at[1] - 4, t: 'lm', min: 0.6 });
  });
  WB.withRng(5154, () => {      // Huntsman Rowan, at the edge of Lumhaven's fields: traps for sale, furs bought
    const at = landmarkSpot(70, 30, 8, 8, 60); if (!at) return;
    const [x, z] = at, y = heightAt(x, z), B = WB.B;
    B.box(1.2, 0.8, 0.8, '#8a6a3a', x + 1.8, y + 0.4, z - 0.6); B.box(0.6, 0.32, 0.42, '#7a5a32', x + 1.8, y + 0.96, z - 0.6);   // a stack of box traps
    for (let k = 0; k < 3; k++) B.box(0.05, 0.6, 0.05, '#6a4a2a', x - 1.6 + k * 0.35, y + 0.3, z - 0.8);                       // snare stakes
    WB.blockRect(x + 1.1, z - 1.1, x + 2.5, z - 0.1);
    registerNpcLines({ huntsman: ['Huntsman Rowan', 'Lay a bird snare in the fields and wait close by. Check it when something is caught!', 'Box traps catch ferrets here, chinchompas in the woods and the Frostlands. You need level 27 for those.', 'The higher your Hunter level, the more traps you can keep out at once. I pay well for furs and skins.'] }, { huntsman: 'hunter' });
    WB.addNPC('huntsman', 'Huntsman Rowan', x, z, { tunic: '#5a6a3a', legs: '#4a3a28', hair: '#8a5a2a', beard: '#8a5a2a', gear: { head: 'leather_cowl', weapon: 'oak_shortbow' } }, { wander: 1, extra: [{ label: 'Trade', fn: () => openShop('hunter') }] });
    MAP_LABELS.push({ name: '🪤 Huntsman', x, z: z - 4, t: 'lm', min: 0.6 });
  });
  WB.withRng(5151, () => {      // the house portal, the Estate Agent and the Sawmill, a short walk west of Lumhaven
    const at = landmarkSpot(-36, -24, 20, 14, 70); if (!at) return;
    clearTreesIn(at[0], at[1] + 3, 11, 8); WB.addFlatZone(at[0], at[1] + 2, 10, heightAt(at[0], at[1]));
    buildHouseArea(at, { registerNpcLines, joinRoad, heightAt });
    WB.W.buildingsMap.push({ x0: at[0] - 3, z0: at[1] - 1, x1: at[0] + 3, z1: at[1] + 1, color: '#c8a060' });
    MAP_LABELS.push({ name: '🏠 House portal', x: at[0], z: at[1] - 4, t: 'lm', min: 0.6 });
  });   // the Sailing ports (after every town exists, so their roads never reshape a town)
  WB.blockInteriorProps();   // furniture inside houses is solid (runs after every house is furnished)
  tidySpawns();
  ensureBosses();           // optional world bosses must never be lost to the clean-up passes (runs after every town, market and village exists)
  connectDoors();
  // a trail that would run through a house goes round it instead (doors keep their own short path)
  for (const b of WB.W.buildingsMap) if (b.y !== undefined) rerouteRoadsAround(b.x0 - 1.0, b.z0 - 1.0, b.x1 + 1.0, b.z1 + 1.0, 2.0);
  if (G.sites && G.sites.rc) { const { x, z } = G.sites.rc; rerouteRoadsAround(x - 14.5, z - 14.5, x + 14.5, z + 14.5, 2.5); }   // trails go round the Runecrafting Circle, never through it
  removeRoadsThroughWalls();
  WB.bridgeRoads();              // a bridge wherever a trail crosses the River Lum without one
  WB.settleScenery();            // every tree and rock back on the final (levelled) ground
  clearTreesFromPaths();
  WB.flushFences();              // fences last: they leave an opening wherever a trail crosses
  carveRoads();
  recolorChunks();
}

/** How many townsfolk exist in total (most are created only when you are near). */
export const townsfolkTotal = () => LAZY.length;
