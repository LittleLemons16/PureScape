// ============================================================================
// PureScape — world.js
// Procedural low-poly kingdom: terrain, river (water shader), castle, farm,
// forest, mine, crypt, Ashlands PvP zone, resources, NPCs, A* pathfinding,
// walkability grid, nameplates, HP bars and the minimap.
// ============================================================================
import * as THREE from 'three';
import { G, Bus, gfx, clamp, lerp, smoothstep, dist2d, log, cbColor } from './config.js';
import { createHumanoid, createCreature, animateModel, setHumanoidGear, mat, boxGeo, cylGeo, coneGeo, sphGeo } from './player.js';
import { talkTo, openBank, openShop, openQuestBoard, farmAction, coffinAction } from './inventory.js';
import { TREE_DEFS, ROCK_DEFS, startChop, startMine, startFish, startCook, openFurnace, openAnvil, prospect, pickpocket, THIEVE } from './gathering.js';
import { prayAtAltar } from './combat.js';
import { buildRealms, updateRealms } from './realms.js';

export const HALF = 800;          // world spans -800..800 on X and Z (1600 x 1600 tiles)
const GRID = HALF * 2;            // walk-grid cells per side (1 cell = 1 tile)
export const WATER_LEVEL = -1.0;
export const CHUNK = 100;         // terrain streaming chunk size (tiles)
const NCH = GRID / CHUNK;         // chunks per side
const CSEG = 50;                  // terrain segments per chunk side
const CSTEP = CHUNK / CSEG;       // 2 tiles per terrain vertex

// ---------------------------------------------------------------------------
// Deterministic RNG (identical world for every player)
// ---------------------------------------------------------------------------
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rng = mulberry32(1337);
const rr = (a, b) => a + rng() * (b - a);

// ---------------------------------------------------------------------------
// Noise
// ---------------------------------------------------------------------------
function hash2(x, z) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
}
function fbm(x, z) {
  return vnoise(x * 0.018 + 11.3, z * 0.018 + 7.1) * 0.55 + vnoise(x * 0.045, z * 0.045) * 0.3 + vnoise(x * 0.12 + 3, z * 0.12 + 5) * 0.15;
}

// ---------------------------------------------------------------------------
// Layout: river, roads (bucketed for speed), ditch, towns
// ---------------------------------------------------------------------------
export const riverX = (z) => 96 + 8 * Math.sin(z * 0.033) + 4 * Math.sin(z * 0.011 + 1.0);

const ROADS = [
  // Lumhaven kingdom
  [[26, 0], [60, 0], [112, 0], [150, -6], [178, -10]],
  [[0, -26], [0, -55], [6, -82], [10, -112], [8, -150]],
  [[6, -82], [18, -80]],
  [[-26, 0], [-60, 4], [-90, 2], [-112, 0], [-138, 12]],
  [[0, 26], [6, 40], [18, 48], [26.5, 52]],   // ends at the chapel's front (west) door
  [[-90, 2], [-96, -40], [-104, -70], [-112, -100]],
  [[-112, 0], [-132, -20], [-146, -36]],
  [[-60, 4], [-63, 30]],
  [[96, -44], [70, -40], [60, -20], [60, 0]],
  // Frostspire road north and the link east over North Ford bridge
  [[8, -150], [26, -158], [30, -194], [14, -222], [6, -230], [20, -330], [30, -430], [40, -525]],   // bends round the hill the mine mouth is cut into
  [[20, -330], [128, -330]],
  [[30, -430], [60, -390], [135, -390], [220, -380], [380, -420], [495, -468]],
  // Glimmerwood road to Saltmere Harbor
  [[178, -10], [260, -20], [380, -30], [500, 20], [585, 56]],
  // Highmarch road, and Highmarch to the harbor
  [[150, -6], [200, 80], [300, 250], [380, 350], [420, 364]],
  [[476, 420], [540, 300], [580, 160], [592, 92]],
  // Sandreach desert road, oasis, ziggurat, statue, and Sunford bridge east
  [[6, 40], [0, 120], [-4, 260], [0, 466]],
  [[30, 540], [110, 632]],
  [[-4, 260], [-90, 350], [-112, 374]],
  [[40, 520], [70, 470], [130, 470], [200, 440], [364, 420]],
  // West road to Bogwater and Duskhollow
  [[-90, 2], [-100, 60], [-200, 80], [-330, 60], [-426, 44]],
  [[-100, 60], [-200, 200], [-330, 350], [-406, 428]],
  // Into the Ashlands toward Drake's Roost (PvP)
  [[-112, -100], [-230, -230], [-330, -330], [-385, -385]],
];
export const SEGS = [];
for (const r of ROADS) for (let i = 0; i < r.length - 1; i++) SEGS.push([r[i][0], r[i][1], r[i + 1][0], r[i + 1][1]]);
const RB = 50;
const roadBuckets = new Map();
for (const s of SEGS) {
  const x0 = Math.floor((Math.min(s[0], s[2]) - 10 + HALF) / RB), x1 = Math.floor((Math.max(s[0], s[2]) + 10 + HALF) / RB);
  const z0 = Math.floor((Math.min(s[1], s[3]) - 10 + HALF) / RB), z1 = Math.floor((Math.max(s[1], s[3]) + 10 + HALF) / RB);
  for (let bz = z0; bz <= z1; bz++) for (let bx = x0; bx <= x1; bx++) {
    const k = bx * 1000 + bz;
    if (!roadBuckets.has(k)) roadBuckets.set(k, []);
    roadBuckets.get(k).push(s);
  }
}
function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}
function bucketSeg(sg) {
  const x0 = Math.floor((Math.min(sg[0], sg[2]) - 10 + HALF) / RB), x1 = Math.floor((Math.max(sg[0], sg[2]) + 10 + HALF) / RB);
  const z0 = Math.floor((Math.min(sg[1], sg[3]) - 10 + HALF) / RB), z1 = Math.floor((Math.max(sg[1], sg[3]) + 10 + HALF) / RB);
  for (let bz = z0; bz <= z1; bz++) for (let bx = x0; bx <= x1; bx++) { const k = bx * 1000 + bz; if (!roadBuckets.has(k)) roadBuckets.set(k, []); roadBuckets.get(k).push(sg); }
}
/** Adds a footpath segment (used to connect doors to the road network). */
/** Does segment A-B pass through the box (x0, z0, x1, z1)? */
function segHitsBox(ax, az, bx, bz, x0, z0, x1, z1) {
  const n = Math.max(2, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.7));
  for (let i = 0; i <= n; i++) { const t = i / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t; if (x > x0 && x < x1 && z > z0 && z < z1) return true; }
  return false;
}
/**
 * Adds a footpath. Paths laid after the buildings exist walk AROUND any building in the way (via the nearest corner),
 * instead of running straight through it.
 */
export function addRoadSegment(ax, az, bx, bz, depth = 0) {
  if (!(Math.hypot(bx - ax, bz - az) > 0.3)) return;                          // (a trail of no length is no trail)
  if (depth < 4 && (W.buildingsMap.length || W.roadAvoid.length)) {
    const M = 3.2;
    for (const b of [...W.buildingsMap, ...W.roadAvoid]) {
      const x0 = b.x0 - M, z0 = b.z0 - M, x1 = b.x1 + M, z1 = b.z1 + M;
      const inA = ax > x0 && ax < x1 && az > z0 && az < z1, inB = bx > x0 && bx < x1 && bz > z0 && bz < z1;
      if (inA || inB) continue;                                   // a path to (or from) this building's own door
      if (!segHitsBox(ax, az, bx, bz, b.x0 - 1.5, b.z0 - 1.5, b.x1 + 1.5, b.z1 + 1.5)) continue;
      const corners = [[x0, z0], [x1, z0], [x0, z1], [x1, z1]];
      let best = null, bl = 1e9;
      for (const [cx, cz] of corners) {
        if (segHitsBox(ax, az, cx, cz, b.x0 - 1, b.z0 - 1, b.x1 + 1, b.z1 + 1) || segHitsBox(cx, cz, bx, bz, b.x0 - 1, b.z0 - 1, b.x1 + 1, b.z1 + 1)) continue;
        const L = Math.hypot(cx - ax, cz - az) + Math.hypot(bx - cx, bz - cz);
        if (L < bl) { bl = L; best = [cx, cz]; }
      }
      if (!best) {                                                 // no single corner works: go round two corners
        for (const [c1x, c1z] of corners) for (const [c2x, c2z] of corners) {
          if (c1x !== c2x && c1z !== c2z) continue;
          if (segHitsBox(ax, az, c1x, c1z, b.x0 - 1, b.z0 - 1, b.x1 + 1, b.z1 + 1) || segHitsBox(c2x, c2z, bx, bz, b.x0 - 1, b.z0 - 1, b.x1 + 1, b.z1 + 1)) continue;
          const L = Math.hypot(c1x - ax, c1z - az) + Math.hypot(c2x - c1x, c2z - c1z) + Math.hypot(bx - c2x, bz - c2z);
          if (L < bl) { bl = L; best = [c1x, c1z, c2x, c2z]; }
        }
      }
      if (!best) break;
      if (best.length === 2) { addRoadSegment(ax, az, best[0], best[1], depth + 1); addRoadSegment(best[0], best[1], bx, bz, depth + 1); }
      else { addRoadSegment(ax, az, best[0], best[1], depth + 1); addRoadSegment(best[0], best[1], best[2], best[3], depth + 1); addRoadSegment(best[2], best[3], bx, bz, depth + 1); }
      return;
    }
  }
  let pieces = [[ax, az, bx, bz]];
  for (const box of NOROAD) pieces = pieces.flatMap((p) => cutSeg(p, box));
  for (const sg of pieces) { SEGS.push(sg); bucketSeg(sg); }
}
const NOROAD = [];
/** Pieces of a road segment that lie outside a rectangle. */
function cutSeg(sg, [x0, z0, x1, z1]) {
  const [ax, az, bx, bz] = sg, L = Math.hypot(bx - ax, bz - az);
  if (L < 0.01) return [sg];
  const n = Math.max(2, Math.ceil(L / 0.75)), at = (t) => [ax + (bx - ax) * t, az + (bz - az) * t];
  const inside = (t) => { const [x, z] = at(t); return x > x0 && x < x1 && z > z0 && z < z1; };
  let touched = false;
  for (let i = 0; i <= n && !touched; i++) if (inside(i / n)) touched = true;
  if (!touched) return [sg];
  const out = []; let start = null;
  const piece = (t0, t1) => { const [px, pz] = at(t0), [qx, qz] = at(t1); if (Math.hypot(qx - px, qz - pz) > 0.5) out.push([px, pz, qx, qz]); };
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    if (!inside(t)) { if (start === null) start = t; }
    else if (start !== null) { piece(start, (i - 1) / n); start = null; }
  }
  if (start !== null) piece(start, 1);
  return out;
}
/** Keeps roads out of a rectangle (market squares): existing roads are cut at its edge and later ones are cut as they are added. */
export function clipRoadsFromBox(x0, z0, x1, z1) {
  const box = [x0, z0, x1, z1]; NOROAD.push(box);
  const out = []; for (const sg of SEGS) out.push(...cutSeg(sg, box));
  SEGS.length = 0; for (const sg of out) SEGS.push(sg);
  roadBuckets.clear(); for (const sg of SEGS) bucketSeg(sg);
}
/** Re-routes every road that runs through a fenced area (pen, field) round it instead: the road leaves its line just before the area, follows the shorter way round the outside and rejoins it. Roads that merely end at a gate are left alone. */
const Wld = () => W;   // (inside rerouteRoadsAround the name W is the ring width)
export function rerouteRoadsAround(x0, z0, x1, z1, margin = 3.5) {
  const E = [x0 - margin, z0 - margin, x1 + margin, z1 + margin], R = [E[0] - 0.8, E[1] - 0.8, E[2] + 0.8, E[3] + 0.8];
  const W = R[2] - R[0], H = R[3] - R[1], per = 2 * (W + H);
  const inside = (x, z, b) => x > b[0] && x < b[2] && z > b[1] && z < b[3];
  const uOf = (x, z) => {                       // clockwise distance along the ring from its north-west corner, after snapping the point onto the ring
    const cx = clamp(x, R[0], R[2]), cz = clamp(z, R[1], R[3]);
    const d = [Math.abs(cz - R[1]), Math.abs(cx - R[2]), Math.abs(cz - R[3]), Math.abs(cx - R[0])], m = d.indexOf(Math.min(...d));
    return m === 0 ? cx - R[0] : m === 1 ? W + (cz - R[1]) : m === 2 ? W + H + (R[2] - cx) : 2 * W + H + (R[3] - cz);
  };
  const ptOf = (u) => { u = ((u % per) + per) % per; return u <= W ? [R[0] + u, R[1]] : u <= W + H ? [R[2], R[1] + u - W] : u <= 2 * W + H ? [R[2] - (u - W - H), R[3]] : [R[0], R[3] - (u - 2 * W - H)]; };
  const out = []; let changed = false;
  for (const sg of SEGS) {
    const [ax, az, bx, bz] = sg, L = Math.hypot(bx - ax, bz - az), n = Math.max(2, Math.ceil(L / 0.5));
    const at = (t) => [ax + (bx - ax) * t, az + (bz - az) * t];
    let through = false, i0 = -1, i1 = -1;
    for (let i = 0; i <= n; i++) { const [x, z] = at(i / n); if (inside(x, z, [x0 + 0.5, z0 + 0.5, x1 - 0.5, z1 - 0.5])) through = true; if (inside(x, z, E)) { if (i0 < 0) i0 = i; i1 = i; } }
    if (!through || i0 <= 0 || i1 >= n) { if (through) { changed = true; continue; } out.push(sg); continue; }   // a road that starts or ends inside the area just stops at its edge
    const [px, pz] = at((i0 - 1) / n), [qx, qz] = at((i1 + 1) / n);
    const up = uOf(px, pz), uq = uOf(qx, qz), fw0 = ((uq - up) % per + per) % per;
    const a0 = ptOf(up);
    const route = (dir) => {
      const fw = dir === 1 ? fw0 : per - fw0, pts = [];
      for (const c of [0, W, W + H, 2 * W + H]) { const rel = dir === 1 ? ((c - up) % per + per) % per : ((up - c) % per + per) % per; if (rel > 0.01 && rel < fw - 0.01) pts.push({ rel, p: ptOf(c) }); }
      return [[px, pz], a0, ...pts.sort((p, q) => p.rel - q.rel).map((o) => o.p), ptOf(uq), [qx, qz]];
    };
    // the shorter way round, unless it would cut through another building (then the other way, if that one is clear)
    const hitsBuilding = (path) => { for (let k = 0; k + 1 < path.length; k++) { const [sx, sz] = path[k], [ex, ez] = path[k + 1], m = Math.max(1, Math.ceil(Math.hypot(ex - sx, ez - sz) / 0.5)); for (let i = 0; i <= m; i++) { const x = sx + (ex - sx) * i / m, z = sz + (ez - sz) * i / m; if (Wld().buildingsMap.some((b) => x > b.x0 + 0.2 && x < b.x1 - 0.2 && z > b.z0 + 0.2 && z < b.z1 - 0.2 && !(b.x0 >= x0 - 0.01 && b.x1 <= x1 + 0.01 && b.z0 >= z0 - 0.01 && b.z1 <= z1 + 0.01))) return true; } } return false; };
    const short = fw0 <= per - fw0 ? 1 : -1;
    let path = route(short);
    if (hitsBuilding(path)) { const alt = route(-short); if (!hitsBuilding(alt)) path = alt; }
    out.push([ax, az, px, pz]);
    for (let k = 0; k + 1 < path.length; k++) out.push([path[k][0], path[k][1], path[k + 1][0], path[k + 1][1]]);
    out.push([qx, qz, bx, bz]); changed = true;
  }
  if (!changed) return;
  SEGS.length = 0; for (const sg of out) if (Math.hypot(sg[2] - sg[0], sg[3] - sg[1]) > 0.05) SEGS.push(sg);
  roadBuckets.clear(); for (const sg of SEGS) bucketSeg(sg);
}
/**
 * Furniture you could walk straight through: every table, bed, barrel, crate, shelf or counter standing on a house floor
 * becomes solid. Only boxes that stand on the floor, are between knee and head height, sit clear of the walls and are
 * away from the doorway are touched, so doors, rugs, roofs and wall trim are left alone.
 */
export function blockInteriorProps() {
  const rec = B.rec; B.rec = null; if (!rec) return 0;
  const grid = new Map(), key = (i, j) => i * 100000 + j;
  for (const b of W.buildingsMap) {
    if (b.y === undefined) continue;
    for (let i = Math.floor(b.x0 / 16); i <= Math.floor(b.x1 / 16); i++) for (let j = Math.floor(b.z0 / 16); j <= Math.floor(b.z1 / 16); j++) { const k = key(i, j); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(b); }
  }
  let n = 0;
  for (const [x, y, z, w, h, d, ry] of rec) {
    if (h < 0.4 || h > 2.6 || w < 0.25 || d < 0.25) continue;
    const list = grid.get(key(Math.floor(x / 16), Math.floor(z / 16))); if (!list) continue;
    const b = list.find((q) => x > q.x0 + 0.8 && x < q.x1 - 0.8 && z > q.z0 + 0.8 && z < q.z1 - 0.8); if (!b) continue;
    const bottom = y - h / 2 - b.y; if (bottom < -0.2 || bottom > 0.7) continue;          // on the floor, not a shelf board up a wall or a beam
    if (w * d > 0.3 * (b.x1 - b.x0) * (b.z1 - b.z0)) continue;                            // a floor or platform, not furniture
    const dx = b.door === 'w' ? b.x0 + 1 : b.door === 'e' ? b.x1 - 1 : b.cx, dz = b.door === 'n' ? b.z0 + 1 : b.door === 's' ? b.z1 - 1 : b.cz;
    if (Math.hypot(x - dx, z - dz) < 2.4) continue;                                       // keep the doorway clear
    const cells = (b.x1 - b.x0 - 1) * (b.z1 - b.z0 - 1), cost = (Math.ceil(w) + 1) * (Math.ceil(d) + 1);   // walk-grid squares it would cover
    if ((b._blk || 0) + cost > 0.3 * cells) continue;                                     // small houses keep room to walk round: at most 30% of the floor is solid
    b._blk = (b._blk || 0) + cost;
    const turned = Math.abs(Math.sin(ry * 2)) > 0.2;
    if (turned) blockCircle(x, z, Math.min(w, d) / 2);
    else { const sw = Math.abs(Math.cos(ry)) > 0.7 ? w : d, sd = Math.abs(Math.cos(ry)) > 0.7 ? d : w; blockRect(x - sw / 2, z - sd / 2, x + sw / 2, z + sd / 2); }
    n++;
  }
  return n;
}
/** A trail must never run through a wall: any road piece that crosses a wall line (outside its gates) is taken out. */
export function removeRoadsThroughWalls() {
  const X = (a, b, c, d, e, f, g, h) => { const d1 = (g - e) * (b - f) - (h - f) * (a - e), d2 = (g - e) * (d - f) - (h - f) * (c - e), d3 = (c - a) * (f - b) - (d - b) * (e - a), d4 = (c - a) * (h - b) - (d - b) * (g - a); return d1 * d2 < -1e-6 && d3 * d4 < -1e-6; };
  const keep = SEGS.filter(([ax, az, bx, bz]) => !W.wallsMap.some(([wa, wb, wc, wd]) => X(ax, az, bx, bz, wa, wb, wc, wd)));
  if (keep.length === SEGS.length) return 0;
  const n = SEGS.length - keep.length;
  SEGS.length = 0; for (const sg of keep) SEGS.push(sg);
  roadBuckets.clear(); for (const sg of SEGS) bucketSeg(sg);
  return n;
}
/** Closest point on any road to (x, z), with its distance. */
export function nearestRoadPoint(x, z) {
  let best = null, bd = 1e9;
  for (const [ax, az, bx, bz] of SEGS) {
    const dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
    if (d < bd) { bd = d; best = { x: px, z: pz, d }; }
  }
  return best;
}
/** Distance to the nearest road, accurate up to ~10 tiles (farther returns a large number). */
export function roadDist(x, z) {
  const list = roadBuckets.get(Math.floor((x + HALF) / RB) * 1000 + Math.floor((z + HALF) / RB));
  if (!list) return 1e9;
  let m = 1e9;
  for (const s of list) { const d = segDist(x, z, s[0], s[1], s[2], s[3]); if (d < m) m = d; }
  return m;
}
export const BRIDGE_Z = [0, -44, -390, 470];
const WILD_X = -60, WILD_Z = -78;
const inWild = (x, z) => x < WILD_X && z < WILD_Z;
function ditchDist(x, z) {
  const a = x < WILD_X + 2 ? Math.abs(z - WILD_Z) : 1e9;
  const b = z < WILD_Z + 2 ? Math.abs(x - WILD_X) : 1e9;
  return Math.min(a, b);
}
function flatten(h, x, z, cx, cz, r, level) {
  const dx = x - cx, dz = z - cz;
  if (dx > r || dx < -r || dz > r || dz < -r) return h;
  return lerp(h, level, smoothstep(r, r * 0.65, Math.hypot(dx, dz)));
}

// The great walled cities (built in extras.js): [x, z, level, name]
export const CITY_SITES = [[440, -360, 0.6, 'Greymantle'], [-500, 360, 0.3, 'Duskhaven'], [320, -120, 0.3, 'Thornbury']];
/** Inside (or within pad of) one of the walled cities. */
export function inCity(x, z, pad = 0) { for (const [cx, cz] of CITY_SITES) if (Math.abs(x - cx) < 60 + pad && Math.abs(z - cz) < 60 + pad) return true; return false; }
// Big-world towns & landmarks that need level ground: [x, z, radius, level]
const TOWN_FLATS = [
  ...CITY_SITES.map(([x, z, lv]) => [x, z, 98, lv]),
  [40, -560, 44, 1.5],      // Hjalmar's Rest
  [-20, -470, 56, 0.15],    // Frozen Mirror (lake)
  [150, -330, 30, 1.2],     // Colossus remains
  [520, -480, 34, 3.5],     // Prism Spire
  [380, -48, 28, 0.6],      // Fae Circle
  [420, 420, 84, 0.6],      // Highmarch
  [0, 520, 54, 0.4],        // Qadir Oasis
  [130, 670, 42, 0.8],      // Obsidian Ziggurat
  [-130, 384, 24, 1.0],     // Sunken Colossus head
  [-470, 40, 48, 0.3],      // Bogwater
  [-450, 452, 48, 0.8],     // Duskhollow Abbey
  [-400, -400, 24, 2.0],    // Drake's Roost
];
// (the levelled zones are looked up by map cell: heightAt runs millions of times while the world loads, so it only checks the few zones near the point)
const flatGrid = new Map();
const flatKey = (cx, cz) => ((cx + 64) << 8) | (cz + 64);
function indexFlat(t) {
  const x0 = Math.floor((t[0] - t[2]) / 64), x1 = Math.floor((t[0] + t[2]) / 64), z0 = Math.floor((t[1] - t[2]) / 64), z1 = Math.floor((t[1] + t[2]) / 64);
  for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) { const k = flatKey(cx, cz); let l = flatGrid.get(k); if (!l) flatGrid.set(k, l = []); l.push(t); }
}
TOWN_FLATS.forEach(indexFlat);
const COAST_FLATS = [
  [612, 60, 46, 0.6],       // Saltmere Harbor (applied after the coast)
  [628, 250, 24, 0.5],      // Smugglers' Cove
];
const VOLCANO = { x: -540, z: -540, r: 175, h: 60 };
export const OASIS_POND = { x: 0, z: 520, r: 14 };
export const FROZEN_LAKE = { x: -20, z: -470, r: 42 };

// ---------------------------------------------------------------------------
// Biomes (smoothly blended)
// ---------------------------------------------------------------------------
const BW = { frost: 0, high: 0, glim: 0, coast: 0, vale: 0, desert: 0, dusk: 0, swamp: 0 };
/** Fills BW with weights for the outer biomes; the central kingdom has all weights 0. */
function biomeWeights(x, z) {
  const km = smoothstep(150, 230, Math.max(Math.abs(x), Math.abs(z)));   // the Lumhaven kingdom keeps its own look
  const wx = x + (vnoise(x * 0.006 + 7, z * 0.006) - 0.5) * 150 + (vnoise(x * 0.02, z * 0.02 + 9) - 0.5) * 40;
  const wz = z + (vnoise(x * 0.006, z * 0.006 + 3) - 0.5) * 150 + (vnoise(x * 0.02 + 4, z * 0.02) - 0.5) * 40;
  const N = smoothstep(-170, -265, wz), S = smoothstep(170, 265, wz);
  const E = smoothstep(170, 265, wx), Wt = smoothstep(-170, -265, wx);
  const mid = (1 - N) * (1 - S);
  const coastK = smoothstep(520, 610, wx);
  BW.frost = N * (1 - E) * (1 - Wt) * km;
  BW.high = N * E * km;
  BW.glim = E * mid * (1 - coastK) * km;
  BW.coast = E * mid * coastK * km;
  BW.vale = S * E * km;
  BW.desert = S * (1 - E) * (1 - Wt) * km;
  BW.dusk = S * Wt * km;
  BW.swamp = Wt * mid * km;
  return BW;
}
/** The strongest outer biome at (x, z), or 'home' in the Lumhaven kingdom. */
export function biomeAt(x, z) {
  const w = biomeWeights(x, z); let best = 'home', bv = 0.45;
  for (const k of ['frost', 'high', 'glim', 'coast', 'vale', 'desert', 'dusk', 'swamp']) if (w[k] > bv) { bv = w[k]; best = k; }
  return best;
}
function biomeDelta(x, z, h, rd) {
  const w = biomeWeights(x, z);
  let d = 0;
  const nearRoad = smoothstep(4, 22, rd);
  if (w.frost > 0) {
    const m = smoothstep(0.32, 0.68, vnoise(x * 0.008 + 20, z * 0.008)) * nearRoad;
    const ridged = 1 - Math.abs(2 * vnoise(x * 0.014, z * 0.014) - 1);
    d += w.frost * (m * ridged * ridged * 30 + 1.2);
  }
  if (w.high > 0) {
    const t = fbm(x * 0.6, z * 0.6) * 16, q = t / 3.2, f = q - Math.floor(q);
    d += w.high * ((Math.floor(q) + smoothstep(0.62, 1, f)) * 3.2 - 5) * lerp(0.3, 1, nearRoad);
  }
  if (w.glim > 0) d += w.glim * (fbm(x * 1.5, z * 1.5) - 0.5) * 4;
  if (w.vale > 0) d += w.vale * (vnoise(x * 0.03, z * 0.03) - 0.5) * 4;
  if (w.dusk > 0) d += w.dusk * (vnoise(x * 0.04 + 5, z * 0.04) - 0.5) * 5;
  if (w.desert > 0) {
    let dd = (Math.sin(x * 0.06 + vnoise(x * 0.02, z * 0.02) * 6) * 0.5 + 0.5) * 3.5 * vnoise(x * 0.01 + 3, z * 0.01);
    const n = vnoise(x * 0.018 + 40, z * 0.018 + 40);
    if (n > 0.72) dd = lerp(dd, 11 - h, smoothstep(0.72, 0.75, n) * smoothstep(6, 16, rd));
    d += w.desert * dd;
  }
  if (w.swamp > 0) {
    let dd = (0.25 - h) * 0.8;
    const p = vnoise(x * 0.05 + 9, z * 0.05 + 9);
    if (p > 0.58) dd -= smoothstep(0.58, 0.66, p) * 2.6 * smoothstep(4, 10, rd);
    d += w.swamp * dd;
  }
  return d;
}

// Coastline (a slightly squarish island, with a fixed bay at Saltmere Harbor)
function coastInfo(x, z) {
  const ax = Math.abs(x) / HALF, az = Math.abs(z) / HALF;
  const d = Math.pow(ax ** 5 + az ** 5, 0.2);
  let c = 0.86 + (vnoise(x * 0.004 + 11, z * 0.004 + 5) - 0.5) * 0.1;
  c = lerp(c, 0.835, smoothstep(170, 60, dist2d(x, z, 640, 70)));
  return { d, c, sea: smoothstep(c - 0.015, c + 0.04, d) };
}

/** Level the ground under a town built at run time (markets, castles). Chunks already cached are rebuilt from the new height. */
export function addFlatZone(x, z, r, level, house) {
  const nz = house ? [x, z, r, level, 1] : [x, z, r, level]; TOWN_FLATS.push(nz); indexFlat(nz);
  for (let cj = 0; cj < NCH; cj++) for (let ci = 0; ci < NCH; ci++) {
    const c = chunks[ci + cj * NCH];
    if (!c || !c.vh || c.mesh) continue;
    if (c.x0 + CHUNK < x - r || c.x0 > x + r || c.z0 + CHUNK < z - r || c.z0 > z + r) continue;
    c.vh = null; c.decorPlaced = false; c.decor = [];
  }
}
export function heightAt(x, z) {
  let h = (fbm(x, z) - 0.45) * 7;
  const rd = roadDist(x, z);
  const out = Math.max(Math.abs(x), Math.abs(z));
  if (out > 150) h += biomeDelta(x, z, h, rd);
  // Lumhaven kingdom landmarks
  if (out < 220) {
    h = flatten(h, x, z, 0, 0, 42, 0.3);
    h = flatten(h, x, z, 40, 52, 24, 0.5);
    h = flatten(h, x, z, -56, 32, 32, 0.2);
    h = flatten(h, x, z, -104, 2, 26, 0.0);
    h = flatten(h, x, z, 24, -80, 16, 0.8);
    h = flatten(h, x, z, 8, -125, 42, 0.4);
    h = flatten(h, x, z, -150, -45, 20, -0.3);
    h = flatten(h, x, z, 140, -40, 10, 0.6);
    h = lerp(h, -1.2, smoothstep(44, 30, dist2d(x, z, -158, 18)));
  }
  { const fl = flatGrid.get(flatKey(Math.floor(x / 64), Math.floor(z / 64))); if (fl) for (const t of fl) h = flatten(h, x, z, t[0], t[1], t[2], t[3]); }
  // Dwarven Mine canyon (fades out beyond the mine so the Frostspire road can pass)
  if (z < -50 && z > -270) {
    const d = Math.abs(x - 8);
    const ridge = smoothstep(34, 46, d) * (1 - smoothstep(60, 74, d)) * smoothstep(-50, -72, z) * smoothstep(-270, -225, z);
    h += ridge * (14 + fbm(x * 2, z * 2) * 6);
  }
  // Mount Cinder
  const vd = dist2d(x, z, VOLCANO.x, VOLCANO.z);
  if (vd < VOLCANO.r) {
    h += Math.pow(1 - vd / VOLCANO.r, 1.6) * VOLCANO.h;
    if (vd < 28) h = lerp(h, 40, smoothstep(28, 19, vd));
  }
  if (rd < 5) {
    h = lerp(h, h * 0.35 + 0.1, smoothstep(5, 1.5, rd));
    // a house's level pad wins over the road smoothing, so a trail past the door never buries the floor
    const fl = flatGrid.get(flatKey(Math.floor(x / 64), Math.floor(z / 64))); if (fl) for (const t of fl) if (t[4]) h = flatten(h, x, z, t[0], t[1], t[2], t[3]);
  }
  if (inWild(x, z)) {
    const w = smoothstep(0, 12, Math.min(WILD_X - x, WILD_Z - z));
    h += Math.abs(Math.sin(x * 0.19) * Math.cos(z * 0.23)) * 2.2 * w;
  }
  h -= smoothstep(3.2, 0.6, ditchDist(x, z)) * 1.8;
  const rv = Math.abs(x - riverX(z));
  if (rv < 12) h = lerp(h, -2.8, smoothstep(11, 5.5, rv));
  const pd = dist2d(x, z, OASIS_POND.x, OASIS_POND.z);
  if (pd < OASIS_POND.r) h = lerp(h, -2.4, smoothstep(OASIS_POND.r, OASIS_POND.r - 5, pd));
  if (out > 520) {
    const ci = coastInfo(x, z);
    if (ci.sea > 0) h = lerp(h, -7, ci.sea);
    for (const t of COAST_FLATS) h = flatten(h, x, z, t[0], t[1], t[2], t[3]);
  }
  return h;
}

/** Water surface height at (x, z), or null when there is no water body there. */
export function waterLevelAt(x, z) {
  if (Math.abs(x - riverX(z)) < 12.5) return WATER_LEVEL;
  if (x < -185 && z > -78 && z < 200 && x > -HALF) return -0.9;   // Mirefen swamp pools
  if (dist2d(x, z, OASIS_POND.x, OASIS_POND.z) < OASIS_POND.r + 1) return WATER_LEVEL;
  if (Math.max(Math.abs(x), Math.abs(z)) > 520 && coastInfo(x, z).sea > 0.02) return WATER_LEVEL;
  return null;
}

// ---------------------------------------------------------------------------
// Regions
// ---------------------------------------------------------------------------
const PLACES = [
  // [id, name, x, z, r, extra]
  ...CITY_SITES.map(([x, z, , name]) => [name.toLowerCase(), name, x, z, 62, { safe: true }]),
  ['hjalmar', 'Hjalmar\'s Rest', 40, -560, 46, { safe: true }],
  ['lake', 'The Frozen Mirror', -20, -470, 48],
  ['colossus', 'Colossus Remains', 150, -330, 34],
  ['prism', 'The Prism Spire', 520, -480, 36],
  ['fae', 'The Fae Circle', 380, -48, 30],
  ['highmarch', 'Highmarch', 420, 420, 86, { safe: true }],
  ['saltmere', 'Saltmere Harbor', 612, 60, 50, { safe: true }],
  ['cove', 'Smugglers\' Cove', 628, 250, 28],
  ['qadir', 'Qadir Oasis', 0, 520, 54, { safe: true }],
  ['ziggurat', 'The Obsidian Ziggurat', 130, 670, 44],
  ['statue', 'The Sunken Colossus', -130, 384, 26],
  ['bogwater', 'Bogwater', -470, 40, 50, { safe: true }],
  ['abbey', 'Duskhollow Abbey', -450, 452, 50, { dark: 0.35 }],
];
export const DUNGEON_ZONES = [];
/** The dungeon / mine zone at a point (or null). Dungeons are built far out at sea and only exist while you are inside one. */
/** A plank bridge across the River Lum at z = bz (the same build as the four original bridges). */
function addBridge(bz) {
  const cx = riverX(bz), x0 = cx - 12, x1 = cx + 12, y = 0.45;
  for (let x = x0; x <= x1; x += 1.0) B.box(0.95, 0.18, 4.2, '#8a6038', x + 0.5, y - 0.09, bz, 0, 'solid', 0.12);
  for (let x = x0; x <= x1 + 0.1; x += 3) {
    B.box(0.2, 1.1, 0.2, '#5e3e22', x, y + 0.45, bz - 2.05); B.box(0.2, 1.1, 0.2, '#5e3e22', x, y + 0.45, bz + 2.05);
    B.box(0.3, 2.6, 0.3, '#4e3420', x, y - 1.3, bz - 1.6); B.box(0.3, 2.6, 0.3, '#4e3420', x, y - 1.3, bz + 1.6);
  }
  B.box(x1 - x0, 0.12, 0.12, '#6b4a2a', (x0 + x1) / 2, y + 0.95, bz - 2.05); B.box(x1 - x0, 0.12, 0.12, '#6b4a2a', (x0 + x1) / 2, y + 0.95, bz + 2.05);
  decks.push({ x0, x1, z0: bz - 1.9, z1: bz + 1.9, y });
  setRect(x0, bz - 1.6, x1, bz + 1.6, 1);
  W.bridges.push({ x0, x1, z0: bz - 2, z1: bz + 2 });
}
/** Any road that crosses the river where there is no bridge gets one, so no trail ever runs into the water. */
function bridgeRoads() {
  const need = [];
  for (const s of SEGS) {
    const [ax, az, bx, bz] = s, L = Math.max(0.001, Math.hypot(bx - ax, bz - az));
    for (let t = 0; t <= L; t += 1) {
      const x = ax + (bx - ax) * t / L, z = az + (bz - az) * t / L;
      if (Math.abs(x - riverX(z)) > 10.5 || Math.abs(z) > 700) continue;
      if (W.bridges.some((b) => z > b.z0 - 1 && z < b.z1 + 1 && x > b.x0 - 1 && x < b.x1 + 1)) continue;
      if (!need.some((q) => Math.abs(q - z) < 8)) need.push(Math.round(z));
    }
  }
  for (const z of need) addBridge(z);
  return need;
}
/** A ship sailing over the sea above a hidden area (the dungeons are built far out at sea) must not count as being inside it. */
const atSea = (x, z) => !!(G.player && G.player.ride && Math.abs(x - G.player.pos.x) < 40 && Math.abs(z - G.player.pos.z) < 40);
export function dungeonAt(x, z, pad = 0) { if (atSea(x, z)) return null; return DUNGEON_ZONES.find((d) => x > d.x0 - pad && x < d.x1 + pad && z > d.z0 - pad && z < d.z1 + pad) || null; }   // { id, name, x0, z0, x1, z1 } filled by dungeon.js
export function regionAt(x, z) {
  if (!atSea(x, z)) for (const d of DUNGEON_ZONES) if (x >= d.x0 && x <= d.x1 && z >= d.z0 && z <= d.z1) return { id: 'dungeon', dungeonId: d.id, name: d.name, dungeon: true, dark: d.dark ?? 0.9, under: !!d.under };
  if (inWild(x, z)) {
    const lvl = clamp(Math.floor(((WILD_Z - z) + (WILD_X - x)) / 8) + 1, 1, 60);
    const vd = dist2d(x, z, VOLCANO.x, VOLCANO.z);
    if (dist2d(x, z, -400, -400) < 30) return { id: 'roost', name: 'Drake\'s Roost', wild: true, wildLevel: lvl, dark: 0.4 };
    if (vd < 230) return { id: 'cinder', name: 'Mount Cinder', wild: true, wildLevel: lvl, dark: 0.4 };
    return { id: 'wild', name: 'The Ashlands', wild: true, wildLevel: lvl, dark: 0.35 };
  }
  const out = Math.max(Math.abs(x), Math.abs(z));
  if (out < 200) {
    if (Math.abs(x) < 30 && Math.abs(z) < 30) return { id: 'castle', name: 'Lumhaven Castle', safe: true };
    if (dist2d(x, z, 38, 42) < 27) return { id: 'chapel', name: 'Lumhaven Chapel', safe: true };
    if (x < -32 && x > -82 && z > 8 && z < 58) return { id: 'farm', name: 'Giles\' Farm' };
    if (dist2d(x, z, -150, -45) < 22) return { id: 'ashen', name: 'The Ashen Circle', dark: 0.45 };
    if (x < -126 && z > -26 && z < 66) return { id: 'crypt', name: 'Hollowmere Crypt', dark: 0.7 };
    if (x < -82 && z > -40 && z < 40) return { id: 'goblin', name: 'Goblin Village' };
    if (z < -62 && z > -190 && x > -45 && x < 60) return { id: 'mine', name: 'Dwarven Mine' };
  }
  for (const [id, name, px, pz, r, extra] of PLACES) if (Math.abs(x - px) < r && Math.abs(z - pz) < r && dist2d(x, z, px, pz) < r) return Object.assign({ id, name }, extra || {});
  if (out > 520 && coastInfo(x, z).sea > 0.3) return { id: 'sea', name: 'The Sapphire Sea' };
  if (Math.abs(x - riverX(z)) < 14) return { id: 'river', name: 'River Lum' };
  if (out < 185) {
    if (x > 38) return { id: 'woods', name: 'Lumhaven Woods' };
    return { id: 'fields', name: 'Lumhaven Fields' };
  }
  const w = biomeWeights(x, z);
  let best = 'fields', bw = 0.15;
  for (const k in w) if (w[k] > bw) { bw = w[k]; best = k; }
  return {
    frost: { id: 'frost', name: 'Frostspire Peaks' },
    high: { id: 'high', name: 'Stormcrown Highlands' },
    glim: { id: 'glim', name: 'Glimmerwood', dark: 0.15 },
    coast: { id: 'coast', name: 'The Sapphire Coast' },
    vale: { id: 'vale', name: 'Verdant Vale' },
    desert: { id: 'desert', name: 'Sandreach Desert' },
    dusk: { id: 'dusk', name: 'Duskhollow', dark: 0.45 },
    swamp: { id: 'swamp', name: 'Mirefen Swamp', dark: 0.25 },
    fields: { id: 'fields', name: 'Lumhaven Fields' },
  }[best];
}

// ---------------------------------------------------------------------------
// Terrain colours (sRGB 0..255)
// ---------------------------------------------------------------------------
function mix3(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
const C = {
  grassA: [93, 143, 58], grassB: [116, 160, 66], forest: [62, 107, 44], farm: [127, 166, 76], wheat: [201, 169, 78],
  sand: [205, 185, 138], bed: [96, 98, 84], road: [140, 118, 82], cobble: [141, 138, 128], rock: [124, 116, 102],
  rock2: [93, 87, 77], ash: [61, 50, 44], ash2: [92, 70, 56], crypt: [72, 76, 66], ditch: [46, 37, 28], snow: [230, 232, 236],
  snowB: [206, 218, 230], ice: [176, 214, 236], heath: [122, 104, 122], heath2: [112, 128, 76], glim: [58, 92, 98], glim2: [92, 70, 118],
  vale: [104, 162, 58], vale2: [132, 176, 70], dune: [222, 196, 140], dune2: [200, 166, 108], mesa: [176, 108, 72],
  mud: [78, 82, 48], moss: [58, 76, 40], dusk: [92, 88, 104], dusk2: [70, 64, 82], beach: [224, 208, 160], seabed: [86, 116, 120],
  lava: [70, 30, 20],
};
const _bc = [0, 0, 0];
let PLAIN_COLOR = false; // map painting: skip the fine ground speckle so the map looks clean
function terrainColor(x, z, h, slope) {
  const n = vnoise(x * 0.08, z * 0.08);
  let c = mix3(C.grassA, C.grassB, n);
  const out = Math.max(Math.abs(x), Math.abs(z));
  // Outer biomes
  if (out > 150 && !inWild(x, z)) {
    const w = biomeWeights(x, z);
    const tot = w.frost + w.high + w.glim + w.coast + w.vale + w.desert + w.dusk + w.swamp;
    if (tot > 0.001) {
      _bc[0] = _bc[1] = _bc[2] = 0;
      const add = (col, wt) => { _bc[0] += col[0] * wt; _bc[1] += col[1] * wt; _bc[2] += col[2] * wt; };
      add(h > 3 ? mix3(C.snowB, C.snow, smoothstep(3, 10, h)) : mix3(C.snowB, C.grassA, 0.25 * n), w.frost);
      add(mix3(C.heath, C.heath2, n), w.high);
      add(mix3(C.glim, C.glim2, n), w.glim);
      add(mix3(C.vale, C.grassB, n), w.coast);
      add(mix3(C.vale, C.vale2, n), w.vale);
      add(h > 6 ? C.mesa : mix3(C.dune, C.dune2, n), w.desert);
      add(mix3(C.dusk, C.dusk2, n), w.dusk);
      add(mix3(C.mud, C.moss, n), w.swamp);
      c = mix3(c, [_bc[0] / tot, _bc[1] / tot, _bc[2] / tot], Math.min(1, tot));
    }
  }
  if (inCity(x, z, 6)) {             // city ground: trodden earth and short grass, whatever the biome outside
    let k = 1; for (const [cx, cz] of CITY_SITES) k = Math.min(k, Math.max(0, Math.max(Math.abs(x - cx), Math.abs(z - cz)) - 58) / 8);
    c = mix3(mix3(c, mix3(C.grassA, [104, 138, 66], n), 0.55), c, k);   // trimmed town lawns between the cobbled streets (a touch of the local land shows through)
  }
  const reg = out < 200 ? regionAt(x, z) : null;
  if (reg) {
    if (x > 40 && !inWild(x, z)) c = mix3(c, C.forest, smoothstep(40, 60, x) * 0.8);
    if (reg.id === 'farm') c = mix3(c, C.farm, 0.7);
    if (x > -83 && x < -67 && z > 12 && z < 28) c = C.wheat;
    for (const [wx0, wz0, wx1, wz1] of WHEAT_FIELDS) if (x > wx0 - 0.5 && x < wx1 + 0.5 && z > wz0 - 0.5 && z < wz1 + 0.5) c = mix3(C.wheat, [150, 120, 70], Math.abs(Math.round(x) - x));
    if (reg.id === 'crypt') c = mix3(c, C.crypt, 0.85);
    if (reg.id === 'ashen') c = mix3(c, C.ash, 0.8);
    if (reg.id === 'mine') c = mix3(c, mix3(C.rock, C.rock2, n), 0.7);
  }
  if (inWild(x, z)) {
    c = mix3(C.ash, C.ash2, n);
    const vd = dist2d(x, z, VOLCANO.x, VOLCANO.z);
    if (vd < VOLCANO.r) c = mix3(c, [34, 28, 30], smoothstep(VOLCANO.r, 40, vd));
    if (vd < 30) c = C.lava;
  }
  const frostK = out > 150 ? biomeWeights(x, z).frost : 0;
  // hills stay green like RuneScape's: bare rock only on real heights, snow only in the frozen north (or on true mountain tops)
  if (h > 7 && frostK < 0.5) c = mix3(c, mix3(C.rock, C.rock2, n), clamp((h - 7) * 0.09, 0, 0.85));
  if (frostK > 0.3 && h > 13) c = mix3(c, C.snow, smoothstep(13, 17, h) * Math.min(1, frostK * 1.5));
  if (h > 28 && !inWild(x, z)) c = mix3(c, C.snow, smoothstep(28, 34, h));
  if (slope > 0.8) c = mix3(c, C.rock2, clamp((slope - 0.8) * 1.5, 0, 0.8));
  if (dist2d(x, z, FROZEN_LAKE.x, FROZEN_LAKE.z) < FROZEN_LAKE.r) c = mix3(C.ice, [220, 236, 248], n * 0.5);
  const rv = Math.abs(x - riverX(z));
  if (rv < 13) c = mix3(c, C.sand, smoothstep(13, 9, rv));
  if (h < -1.2 && rv < 12) c = mix3(C.sand, C.bed, smoothstep(-1.2, -2.4, h));
  if (out > 520) {
    const ci = coastInfo(x, z);
    if (ci.d > ci.c - 0.035) c = mix3(c, C.beach, smoothstep(ci.c - 0.035, ci.c - 0.01, ci.d));
    if (h < -1.3) c = mix3(C.beach, C.seabed, smoothstep(-1.3, -4, h));
  }
  if (dist2d(x, z, OASIS_POND.x, OASIS_POND.z) < OASIS_POND.r + 10) c = mix3(c, [96, 150, 60], smoothstep(OASIS_POND.r + 10, OASIS_POND.r + 3, dist2d(x, z, OASIS_POND.x, OASIS_POND.z)));
  const rd = roadDist(x, z);
  if (rd < 3.2 && !PLAIN_COLOR) { // (the map draws roads as crisp lines instead)
    const inTown = (Math.abs(x) < 34 && Math.abs(z) < 34) || dist2d(x, z, 420, 420) < 70 || inCity(x, z, 4);
    c = mix3(c, inTown ? C.cobble : (BW.desert > 0.5 && out > 150 ? [196, 168, 118] : C.road), smoothstep(3.2, 1.6, rd));
  }
  { const gd = dist2d(x, z, -104, 2); if (gd < 21) c = mix3(c, mix3(C.road, [120, 100, 70], n), smoothstep(21, 15, gd) * 0.75); }   // Goblin Village: trodden earth inside the palisade
  if (Math.abs(x) < 25 && Math.abs(z) < 25) {
    // Lumhaven castle courtyard: four lawns cut by cobbled paths from the gates, a paved ring round the fountain,
    // paved pads in front of the keep, bank and store, and a packed-earth training yard
    const paved = Math.abs(x) < 3.2 || Math.abs(z) < 3.2 || dist2d(x, z, 0, 4) < 7.5 || (x > 4 && x < 23 && z > -13 && z < -8.5)
      || (Math.abs(x) > 11.5 && Math.abs(z - 8) < 4.6) || (x > -24 && x < -12 && z > -13 && z < -3) || (Math.abs(x + 6) < 2.4 && z > 14 && z < 19);
    // the whole courtyard is paved (pale flagstones, with darker cobbled paths and the packed-earth training yard)
    if (x > 12.5 && x < 21.5 && z > 11 && z < 19.5) c = mix3(C.road, [150, 128, 90], n);
    else if (paved) c = mix3([132, 128, 120], [122, 118, 110], n);
    else c = mix3([156, 152, 142], [148, 144, 134], n);
  }
  if (Math.abs(x - 420) < 56 && Math.abs(z - 420) < 56) c = mix3(c, mix3(C.grassA, [104, 138, 66], n), 0.45);          // Highmarch: lawns inside the walls...
  if (dist2d(x, z, 420, 420) < 16) c = mix3(C.cobble, [150, 144, 130], n);                                       // ...a cobbled square round the Iron Stag
  if (rd < 3.2 && Math.abs(x - 420) < 56 && Math.abs(z - 420) < 56) c = mix3(c, mix3(C.cobble, [128, 124, 116], n), smoothstep(3.2, 1.6, rd));   // and cobbled avenues
  if (ditchDist(x, z) < 2.5) c = mix3(c, C.ditch, smoothstep(2.5, 0.8, ditchDist(x, z)));
  // Extra surface texture: patchy light/dark clumps, fine grain and per-tile speckle
  const patch = vnoise(x * 0.22 + 31, z * 0.22 + 17) - 0.5;
  const grain = vnoise(x * 0.9 + 5, z * 0.9 + 9) - 0.5;
  const sp = Math.sin(Math.floor(x) * 127.1 + Math.floor(z) * 311.7) * 43758.5453;
  const speck = (sp - Math.floor(sp)) - 0.5;
  const v = PLAIN_COLOR ? 0.96 + patch * 0.1 : 0.95 + vnoise(x * 0.5, z * 0.5) * 0.1 + patch * 0.26 + grain * 0.14 + speck * 0.14;
  // slight hue drift on organic ground (greener in clumps, warmer in dry patches)
  const hue = PLAIN_COLOR ? 0 : patch * 10;
  let r = c[0] * v + hue * 0.5, g = c[1] * v + hue, b = c[2] * v - hue * 0.4;
  if (!PLAIN_COLOR) {            // a touch more saturation and contrast so zones read clearly and the ground doesn't look washed out
    const lum = r * 0.3 + g * 0.59 + b * 0.11;
    r = (lum + (r - lum) * 1.14 - 128) * 1.05 + 128; g = (lum + (g - lum) * 1.14 - 128) * 1.05 + 128; b = (lum + (b - lum) * 1.14 - 128) * 1.05 + 128;
  }
  return [r, g, b];
}

// ---------------------------------------------------------------------------
// Walkability: terrain (lazy, per chunk) + marks (obstacles / forced bridges)
// ---------------------------------------------------------------------------
const terr = new Uint8Array(GRID * GRID);   // 0 unknown, 1 walkable terrain, 2 blocked terrain
const mark = new Uint8Array(GRID * GRID);   // 0 none, 1 blocked object, 2 forced walkable (bridge/dock)
const decks = []; // {x0,z0,x1,z1,y}
const floors = new Map();   // walk-grid cell -> height of an indoor floor slab (so people stand ON the floor, not inside it)
const cellOf = (v) => Math.floor(v + HALF);
const idx = (cx, cz) => cx + cz * GRID;

function cellWalk(cx, cz) {
  if (cx < 0 || cz < 0 || cx >= GRID || cz >= GRID) return false;
  const i = idx(cx, cz);
  const m = mark[i];
  if (m === 2) return true;
  if (m === 1) return false;
  let t = terr[i];
  if (t === 0) { ensureChunkData(Math.floor(cx / CHUNK), Math.floor(cz / CHUNK)); t = terr[i]; }
  return t === 1;
}
export function isWalkable(x, z) { return cellWalk(cellOf(x), cellOf(z)); }
function setRect(x0, z0, x1, z1, v) {
  const a = Math.max(0, cellOf(Math.min(x0, x1))), b = Math.min(GRID - 1, cellOf(Math.max(x0, x1)));
  const c = Math.max(0, cellOf(Math.min(z0, z1))), d = Math.min(GRID - 1, cellOf(Math.max(z0, z1)));
  for (let z = c; z <= d; z++) for (let x = a; x <= b; x++) mark[idx(x, z)] = v === 1 ? 2 : 1;
}
/** Marks only the tiles that lie completely on a dock as walkable, so nobody can step off the planks and hover over the water. */
function setDeckInside(x0, z0, x1, z1) {
  const a = Math.ceil(Math.min(x0, x1) + HALF), b = Math.floor(Math.max(x0, x1) + HALF) - 1;
  const c = Math.ceil(Math.min(z0, z1) + HALF), d = Math.floor(Math.max(z0, z1) + HALF) - 1;
  for (let z = Math.max(0, c); z <= Math.min(GRID - 1, d); z++) for (let x = Math.max(0, a); x <= Math.min(GRID - 1, b); x++) mark[idx(x, z)] = 2;
}
function blockRect(x0, z0, x1, z1) { setRect(x0, z0, x1, z1, 0); }
/** Puts tiles back to their natural state (walkable unless the ground itself is too steep or wet). */
function unblockRect(x0, z0, x1, z1) {
  const a = Math.max(0, cellOf(Math.min(x0, x1))), b = Math.min(GRID - 1, cellOf(Math.max(x0, x1)));
  const c = Math.max(0, cellOf(Math.min(z0, z1))), d = Math.min(GRID - 1, cellOf(Math.max(z0, z1)));
  for (let z = c; z <= d; z++) for (let x = a; x <= b; x++) if (mark[idx(x, z)] === 1) mark[idx(x, z)] = 0;
}
function blockCircle(x, z, r) {
  const a = cellOf(x - r), b = cellOf(x + r), c = cellOf(z - r), d = cellOf(z + r);
  for (let cz = c; cz <= d; cz++) for (let cx = a; cx <= b; cx++) {
    if (cx < 0 || cz < 0 || cx >= GRID || cz >= GRID) continue;
    const wx = cx - HALF + 0.5, wz = cz - HALF + 0.5;
    if (Math.hypot(wx - x, wz - z) <= r + 0.2) mark[idx(cx, cz)] = 1;
  }
}
function blockSeg(x0, z0, x1, z1, thick = 0.6) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.max(1, Math.ceil(len / 0.35));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    blockCircle(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, thick / 2);
  }
}

// "Occupied" map at 4-tile resolution so random scenery never lands on towns, resources or spawns.
const OCC = 4, OGRID = GRID / OCC;
const occ = new Uint8Array(OGRID * OGRID);
function occMark(x, z, r) {
  const a = Math.floor((x - r + HALF) / OCC), b = Math.floor((x + r + HALF) / OCC);
  const c = Math.floor((z - r + HALF) / OCC), d = Math.floor((z + r + HALF) / OCC);
  for (let j = Math.max(0, c); j <= Math.min(OGRID - 1, d); j++) for (let i = Math.max(0, a); i <= Math.min(OGRID - 1, b); i++) occ[i + j * OGRID] = 1;
}
const occAt = (x, z) => occ[Math.floor((x + HALF) / OCC) + Math.floor((z + HALF) / OCC) * OGRID] === 1;

export function groundY(x, z) {
  if (floors.size) { const f = floors.get(idx(cellOf(x), cellOf(z))); if (f !== undefined) return Math.max(f, terrainY(x, z)); }
  for (const d of decks) {
    // Decks cover every walkable cell along their edges so you can never drop into the water beside them
    const m = d.m ?? 1;
    if (x >= d.x0 - m && x <= d.x1 + m && z >= d.z0 - m && z <= d.z1 + m) return Math.max(d.y, terrainY(x, z));
  }
  return terrainY(x, z);
}
/**
 * Where a mouse ray really meets the walkable ground. Terrain meshes alone are wrong over decks, bridges and
 * the Deep Mine floor (they sit above the terrain mesh), so slide the terrain hit up onto the true floor height.
 */
export function pickGround(hit, ray) {
  const o = ray.ray.origin, d = ray.ray.direction;
  let x = hit.x, z = hit.z, y = hit.y;
  if (Math.abs(d.y) < 1e-4) return { x, y, z };
  for (let i = 0; i < 6; i++) {
    const gy = groundY(x, z);
    const t = (gy - o.y) / d.y;
    if (!(t > 0)) break;
    const nx = o.x + d.x * t, nz = o.z + d.z * t;
    y = gy;
    if (Math.abs(nx - x) < 0.02 && Math.abs(nz - z) < 0.02) { x = nx; z = nz; break; }
    x = nx; z = nz;
  }
  return { x, y, z };
}
function terrainY(x, z) {
  const ci = Math.floor((x + HALF) / CHUNK), cj = Math.floor((z + HALF) / CHUNK);
  const ch = ci >= 0 && cj >= 0 && ci < NCH && cj < NCH ? chunks[ci + cj * NCH] : null;
  if (!ch || !ch.vh) return heightAt(x, z);
  const lx = (x + HALF - ci * CHUNK) / CSTEP, lz = (z + HALF - cj * CHUNK) / CSTEP;
  const ix = Math.min(CSEG - 1, Math.max(0, Math.floor(lx))), iz = Math.min(CSEG - 1, Math.max(0, Math.floor(lz)));
  const fx = lx - ix, fz = lz - iz;
  const N = CSEG + 1, v = ch.vh;
  // Same triangulation as THREE.PlaneGeometry: (a,b,d) and (b,c,d)
  const a = v[ix + iz * N], b = v[ix + (iz + 1) * N], c = v[ix + 1 + (iz + 1) * N], d = v[ix + 1 + iz * N];
  if (fx + fz <= 1) return a + (d - a) * fx + (b - a) * fz;
  return c + (b - c) * (1 - fx) + (d - c) * (1 - fz);
}

/** Straight-line walkability (used for interaction LOS & path smoothing). */
export function lineWalkable(ax, az, bx, bz, loose = false) {
  const len = Math.hypot(bx - ax, bz - az);
  const stop = loose ? Math.max(0, len - 1.6) : len;
  const n = Math.ceil(stop / 0.4);
  for (let i = 1; i <= n; i++) {
    const t = (i * 0.4) / len;
    if (t * len > stop) break;
    if (!isWalkable(ax + (bx - ax) * t, az + (bz - az) * t)) return false;
  }
  return true;
}
function clearLine(ax, az, bx, bz) {
  const len = Math.hypot(bx - ax, bz - az);
  if (len < 0.01) return true;
  const px = -(bz - az) / len * 0.38, pz = (bx - ax) / len * 0.38;
  const n = Math.ceil(len / 0.35);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    if (!isWalkable(x, z) || !isWalkable(x + px, z + pz) || !isWalkable(x - px, z - pz)) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// A* pathfinding inside a local window (keeps memory small on a huge map)
// ---------------------------------------------------------------------------
const WMAX = 400;
const WN = WMAX * WMAX;
const gS = new Float32Array(WN);
const fS = new Float32Array(WN);
const came = new Int32Array(WN);
const seen = new Uint32Array(WN);
const closedS = new Uint32Array(WN);
const heap = new Int32Array(WN);
let stampN = 0;

function nearestWalkableCell(cx, cz, maxR = 10) {
  if (cellWalk(cx, cz)) return [cx, cz];
  for (let r = 1; r <= maxR; r++) {
    let best = null, bd = 1e9;
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
      if (cellWalk(cx + dx, cz + dz)) { const d = dx * dx + dz * dz; if (d < bd) { bd = d; best = [cx + dx, cz + dz]; } }
    }
    if (best) return best;
  }
  return null;
}

/**
 * Returns an array of waypoints. If the target is too far for one search, the path
 * leads part of the way and has `partial = true` (the walker re-paths when it arrives).
 */
export function findPath(sx, sz, tx, tz, maxIter = 60000) {
  let partial = false;
  const maxReach = WMAX / 2 - 40;
  const dd = Math.hypot(tx - sx, tz - sz);
  if (dd > maxReach) { tx = sx + (tx - sx) / dd * maxReach; tz = sz + (tz - sz) / dd * maxReach; partial = true; }
  const s0 = nearestWalkableCell(cellOf(sx), cellOf(sz), 4);
  const t0 = nearestWalkableCell(cellOf(tx), cellOf(tz), 10);
  if (!s0 || !t0) return null;
  const targetExact = cellWalk(cellOf(tx), cellOf(tz));
  const gx = t0[0] - HALF + 0.5, gz = t0[1] - HALF + 0.5;
  const fx = targetExact ? tx : gx, fz = targetExact ? tz : gz;
  const done = (arr) => { if (arr) arr.partial = partial; return arr; };
  if (s0[0] === t0[0] && s0[1] === t0[1]) return done([{ x: fx, z: fz }]);
  if (clearLine(sx, sz, fx, fz)) return done([{ x: fx, z: fz }]);

  // Search window around start & goal
  const wx0 = Math.max(0, Math.min(s0[0], t0[0]) - 60), wz0 = Math.max(0, Math.min(s0[1], t0[1]) - 60);
  const ww = Math.min(WMAX, Math.min(GRID, Math.max(s0[0], t0[0]) + 60) - wx0);
  const wh = Math.min(WMAX, Math.min(GRID, Math.max(s0[1], t0[1]) + 60) - wz0);
  const L = (cx, cz) => (cx - wx0) + (cz - wz0) * ww;
  const inWin = (cx, cz) => cx >= wx0 && cz >= wz0 && cx < wx0 + ww && cz < wz0 + wh;

  stampN++;
  if (stampN > 4e9) { seen.fill(0); closedS.fill(0); stampN = 1; }
  const S = stampN;
  let hs = 0;
  const gcx = t0[0], gcz = t0[1];
  const hcost = (cx, cz) => { const dx = Math.abs(cx - gcx), dz = Math.abs(cz - gcz); return (dx + dz) + (1.4142 - 2) * Math.min(dx, dz); };
  const push = (i) => {
    let k = hs++;
    heap[k] = i;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (fS[heap[p]] <= fS[heap[k]]) break;
      const t = heap[p]; heap[p] = heap[k]; heap[k] = t; k = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    heap[0] = heap[--hs];
    let k = 0;
    for (;;) {
      const l = 2 * k + 1, r = l + 1;
      let m = k;
      if (l < hs && fS[heap[l]] < fS[heap[m]]) m = l;
      if (r < hs && fS[heap[r]] < fS[heap[m]]) m = r;
      if (m === k) break;
      const t = heap[m]; heap[m] = heap[k]; heap[k] = t; k = m;
    }
    return top;
  };
  const start = L(s0[0], s0[1]), goal = L(t0[0], t0[1]);
  seen[start] = S; gS[start] = 0; fS[start] = hcost(s0[0], s0[1]); came[start] = -1;
  push(start);
  let bestNode = start, bestH = hcost(s0[0], s0[1]), iter = 0, found = false;
  const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]];
  while (hs > 0 && iter++ < maxIter) {
    const cur = pop();
    if (closedS[cur] === S) continue;
    closedS[cur] = S;
    if (cur === goal) { found = true; break; }
    const cx = (cur % ww) + wx0, cz = ((cur / ww) | 0) + wz0;
    const hc = fS[cur] - gS[cur];
    if (hc < bestH) { bestH = hc; bestNode = cur; }
    for (const [dx, dz, cost] of DIRS) {
      const nx = cx + dx, nz = cz + dz;
      if (!inWin(nx, nz) || !cellWalk(nx, nz)) continue;
      if (dx && dz && (!cellWalk(cx + dx, cz) || !cellWalk(cx, cz + dz))) continue;
      const ni = L(nx, nz);
      if (closedS[ni] === S) continue;
      const g = gS[cur] + cost;
      if (seen[ni] !== S || g < gS[ni]) {
        seen[ni] = S; gS[ni] = g; fS[ni] = g + hcost(nx, nz); came[ni] = cur;
        push(ni);
      }
    }
  }
  if (!found) partial = true;
  const end = found ? goal : bestNode;
  const cells = [];
  for (let c = end; c !== -1; c = came[c]) cells.push(c);
  cells.reverse();
  const pts = cells.map((c) => ({ x: (c % ww) + wx0 - HALF + 0.5, z: ((c / ww) | 0) + wz0 - HALF + 0.5 }));
  if (found && targetExact) pts[pts.length - 1] = { x: tx, z: tz };
  const out = [];
  let ax = sx, az = sz, i = 0;
  while (i < pts.length) {
    let j = pts.length - 1;
    while (j > i && !clearLine(ax, az, pts[j].x, pts[j].z)) j--;
    out.push(pts[j]);
    ax = pts[j].x; az = pts[j].z;
    i = j + 1;
  }
  return out.length ? done(out) : null;
}

// ---------------------------------------------------------------------------
// Terrain chunks: data (heights, colours, walkability, scenery placement) is
// computed on demand; meshes stream in around the player and unload far away.
// ---------------------------------------------------------------------------
const chunks = new Array(NCH * NCH).fill(null);
let terrainMat = null;
let detailTex = null;
/** HD on = detailed ground texture; off = the classic flat low-poly ground. */
/** Called every frame from main.js: sun direction/colour and sky colour for the water reflections. */
export function updateWaterLighting(sunDir, skyCol, sunCol, hd) {
  for (const m of W.waterMats) { const u = m.uniforms; u.uSunDir.value.copy(sunDir); u.uSkyCol.value.copy(skyCol); u.uSunCol.value.copy(sunCol); u.uHD.value = hd ? 1 : 0; }
}
const detailCache = {};
let terrainBase = 1.1;
/** Rain darkens the ground; snow slowly covers it in white. wet/snow are 0..1. */
export function setTerrainWeather(wet, snow) {
  if (!terrainMat) return;
  terrainMat.color.setScalar(terrainBase * (1 - 0.2 * wet));
  terrainMat.emissive.setRGB(0.7 * snow * 0.42, 0.76 * snow * 0.42, 0.86 * snow * 0.42);
}
/** level: 'off' | 'subtle' | 'full'. Off = the classic clean flat low-poly ground. */
export function setTerrainDetail(level) {
  if (!terrainMat) return;
  if (level === true) level = 'full'; if (level === false) level = 'off';
  if (level !== 'off' && !detailCache[level]) { detailCache[level] = makeGroundDetail(level === 'full' ? 1 : 0.45); detailCache[level].anisotropy = detailTex ? detailTex.anisotropy : 4; }
  terrainMat.map = level === 'off' ? null : detailCache[level];
  terrainBase = level === 'off' ? 1.0 : level === 'full' ? 1.22 : 1.1;
  terrainMat.color.setScalar(terrainBase);
  terrainMat.needsUpdate = true;
}
/** Soft contact-shadow decals under trees, rocks and buildings (ambient-occlusion look). */
const aoDecals = [];
let aoTex = null, aoGeo = null, aoMat = null;
function aoDecal(x, z, rx, rz, y) {
  if (!aoTex) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 4, 32, 32, 31);
    gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    aoTex = new THREE.CanvasTexture(c);
    aoGeo = new THREE.PlaneGeometry(1, 1); aoGeo.rotateX(-Math.PI / 2);
    aoMat = new THREE.MeshBasicMaterial({ map: aoTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  }
  const m = new THREE.Mesh(aoGeo, aoMat);
  m.scale.set(rx * 2, 1, rz * 2);
  m.position.set(x, (y ?? groundY(x, z)) + 0.05, z);
  m.renderOrder = 1;
  scene_.add(m);
  freeze(m);
  aoDecals.push(m);
  return m;
}
export function setAoVisible(on) { for (const m of aoDecals) m.visible = on; }
let decorReady = false;          // scenery placement waits until all hand-built places exist
const _tc = new THREE.Color();

function ensureChunkData(ci, cj) {
  if (ci < 0 || cj < 0 || ci >= NCH || cj >= NCH) return null;
  let c = chunks[ci + cj * NCH];
  if (c && c.vh) { if (decorReady && !c.decorPlaced) { placeDecor(c); if (c.mesh && !c.decorMeshes.length) buildDecorMeshes(c); } return c; }
  c = c || { ci, cj, x0: ci * CHUNK - HALF, z0: cj * CHUNK - HALF, mesh: null, decorMeshes: [], decor: [], decorPlaced: false };
  chunks[ci + cj * NCH] = c;
  const N = CSEG + 1, B = N + 2;
  const hb = new Float32Array(B * B);
  for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) hb[i + j * B] = heightAt(c.x0 + (i - 1) * CSTEP, c.z0 + (j - 1) * CSTEP);
  const vh = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) vh[i + j * N] = hb[(i + 1) + (j + 1) * B];
  c.vh = vh; c.hb = hb; c.col = null;   // ground colours are worked out only when the chunk's mesh is first built (loading probes many chunks just for walkability)
  // Walkability for the chunk's 100x100 cells
  const sampleB = (x, z) => {
    const gx = (x - c.x0) / CSTEP + 1, gz = (z - c.z0) / CSTEP + 1;
    const ix = Math.max(0, Math.min(B - 2, Math.floor(gx))), iz = Math.max(0, Math.min(B - 2, Math.floor(gz)));
    const fx = gx - ix, fz = gz - iz;
    return lerp(lerp(hb[ix + iz * B], hb[ix + 1 + iz * B], fx), lerp(hb[ix + (iz + 1) * B], hb[ix + 1 + (iz + 1) * B], fx), fz);
  };
  const cx0 = ci * CHUNK, cz0 = cj * CHUNK;
  for (let j = 0; j < CHUNK; j++) {
    for (let i = 0; i < CHUNK; i++) {
      const x = c.x0 + i + 0.5, z = c.z0 + j + 0.5;
      const h = sampleB(x, z);
      let ok = Math.abs(x) < HALF - 4 && Math.abs(z) < HALF - 4;
      if (ok) {
        const wl = waterLevelAt(x, z);
        if (wl !== null) {
          // Use the lowest point of the tile so you can never stand over water at a tile's edge
          const hmin = Math.min(h, sampleB(x - 0.5, z - 0.5), sampleB(x + 0.5, z - 0.5), sampleB(x - 0.5, z + 0.5), sampleB(x + 0.5, z + 0.5));
          if (hmin < wl + 0.15) ok = false;
        }
      }
      if (ok && h > 24) ok = false;
      if (ok) {
        const m = Math.max(Math.abs(h - sampleB(x + 1, z)), Math.abs(h - sampleB(x - 1, z)), Math.abs(h - sampleB(x, z + 1)), Math.abs(h - sampleB(x, z - 1)));
        if (m > 1.15) ok = false;
      }
      terr[idx(cx0 + i, cz0 + j)] = ok ? 1 : 2;
    }
  }
  queueTile(c);              // (its sharp map tile is painted a moment later, not in the middle of loading or a teleport)
  if (decorReady) placeDecor(c);
  return c;
}

/** 1 on footpaths and roads, 0 elsewhere, per terrain vertex (used to keep paths visible under snow). */
function roadMask(c) {
  const N = CSEG + 1, a = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const rd = roadDist(c.x0 + i * CSTEP, c.z0 + j * CSTEP); a[i + j * N] = rd < 4.2 ? smoothstep(4.2, 1.8, rd) : 0; }
  return a;
}
function buildChunkMesh(c) {
  if (c.mesh) return;
  const geo = new THREE.PlaneGeometry(CHUNK, CHUNK, CSEG, CSEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let k = 0; k < pos.count; k++) pos.setY(k, c.vh[k]);
  if (!c.col) chunkColors(c);
  geo.setAttribute('color', new THREE.BufferAttribute(c.col, 3));
  geo.setAttribute('aRoad', new THREE.BufferAttribute(roadMask(c), 1));
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, terrainMat);
  m.position.set(c.x0 + CHUNK / 2, 0, c.z0 + CHUNK / 2);
  m.receiveShadow = true;
  m.matrixAutoUpdate = false;
  m.updateMatrix();
  m.userData.terrain = true;
  scene_.add(m);
  c.mesh = m;
  W.terrainMeshes.add(m);
  buildDecorMeshes(c);
}
/** Works out a chunk's ground colours (per vertex). */
function chunkColors(c) {
  const N = CSEG + 1;
  if (!c.col) c.col = new Float32Array(N * N * 3);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const h = c.vh[i + j * N];
    let hx, hz;
    if (c.hb) { const B = N + 2; hx = c.hb[(i + 2) + (j + 1) * B]; hz = c.hb[(i + 1) + (j + 2) * B]; }   // the bordered grid: slopes match across chunk edges
    else { hx = c.vh[Math.min(N - 1, i + 1) + j * N]; hz = c.vh[i + Math.min(N - 1, j + 1) * N]; }
    const rgb = terrainColor(c.x0 + i * CSTEP, c.z0 + j * CSTEP, h, Math.max(Math.abs(hx - h), Math.abs(hz - h)) / CSTEP);
    _tc.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, THREE.SRGBColorSpace);
    const k = (i + j * N) * 3;
    c.col[k] = _tc.r; c.col[k + 1] = _tc.g; c.col[k + 2] = _tc.b;
  }
}
/** Re-colours existing chunks (after footpaths were added) so the new paths show on the ground. */
export function recolorChunks() {
  for (const c of chunks) {
    if (!c || !c.vh || !c.col) continue;    // chunks not yet coloured will pick up the new paths when they are
    chunkColors(c);
    if (c.mesh) { c.mesh.geometry.attributes.color.needsUpdate = true; c.mesh.geometry.setAttribute('aRoad', new THREE.BufferAttribute(roadMask(c), 1)); }
  }
}
/** Is (x, z) inside a building or right on a wall? (these keep blocking even on a trail) */
function structureAt(x, z) {
  for (const b of W.buildingsMap) if (x > b.x0 - 0.3 && x < b.x1 + 0.3 && z > b.z0 - 0.3 && z < b.z1 + 0.3) return true;
  for (const [a, b, c, d] of W.wallsMap) { const dx = c - a, dz = d - b, t = Math.max(0, Math.min(1, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz || 1))); if (Math.hypot(x - a - dx * t, z - b - dz * t) < 1.2) return true; }
  return false;
}
/** Makes sure every road tile can be walked (natural bumps never block a road; placed objects still do). */
export function carveRoads() {
  for (const [ax, az, bx, bz] of SEGS) {
    const L = Math.hypot(bx - ax, bz - az);
    for (let t = 0; t <= L; t += 0.5) {
      const x = ax + (bx - ax) * t / L, z = az + (bz - az) * t / L;
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        const cx = cellOf(x + dx * 0.8), cz = cellOf(z + dz * 0.8);
        if (cx < 0 || cz < 0 || cx >= GRID || cz >= GRID) continue;
        const m0 = mark[idx(cx, cz)];
        if (m0 !== 0 && m0 !== 1) continue;
        const wx = cx - HALF + 0.5, wz = cz - HALF + 0.5, wl = waterLevelAt(wx, wz);
        if (wl !== null && heightAt(wx, wz) < wl + 0.1) continue;       // not through water
        if (m0 === 1 && structureAt(wx, wz)) continue;                  // walls and buildings stay solid; lamps, barrels, crates and the like never block a trail
        mark[idx(cx, cz)] = 2;
      }
    }
  }
}
function unloadChunkMesh(c) {
  if (!c.mesh) return;
  scene_.remove(c.mesh);
  c.mesh.geometry.dispose();
  W.terrainMeshes.delete(c.mesh);
  c.mesh = null;
  for (const m of c.decorMeshes) { scene_.remove(m); m.geometry.dispose(); }
  c.decorMeshes = [];
}

/** Build terrain meshes around (x, z) right now (used while loading / after teleports). */
export function preloadChunks(x, z, r = 1) {
  const ci = Math.floor((x + HALF) / CHUNK), cj = Math.floor((z + HALF) / CHUNK);
  for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
    const c = ensureChunkData(i, j);
    if (c) buildChunkMesh(c);
  }
}

let streamT = 0;
function updateStreaming(dt, px, pz) {
  streamT += dt;
  const fogFar = scene_.fog ? scene_.fog.far : 200;
  const R = Math.max(2, Math.ceil((fogFar + 40) / CHUNK));
  const ci = Math.floor((px + HALF) / CHUNK), cj = Math.floor((pz + HALF) / CHUNK);
  // Build the nearest missing chunk (one per frame keeps frame times smooth)
  let best = null, bd = 1e9;
  for (let j = cj - R; j <= cj + R; j++) for (let i = ci - R; i <= ci + R; i++) {
    if (i < 0 || j < 0 || i >= NCH || j >= NCH) continue;
    const c = chunks[i + j * NCH];
    if (c && c.mesh) continue;
    const cx = (i + 0.5) * CHUNK - HALF, cz = (j + 0.5) * CHUNK - HALF;
    const d = Math.hypot(cx - px, cz - pz);
    if (d > (R + 0.5) * CHUNK) continue;
    if (d < bd) { bd = d; best = [i, j]; }
  }
  if (best) { const c = ensureChunkData(best[0], best[1]); if (c) buildChunkMesh(c); }
  if (streamT < 1) return;
  streamT = 0;
  for (const c of chunks) {
    if (!c || !c.mesh) continue;
    const cx = c.x0 + CHUNK / 2, cz = c.z0 + CHUNK / 2;
    if (Math.hypot(cx - px, cz - pz) > (R + 2) * CHUNK) unloadChunkMesh(c);
  }
  // Hand-built scenery batches: hide what is far away
  for (const m of W.staticMeshes) m.visible = Math.hypot(m.userData.cx - px, m.userData.cz - pz) < (R + 1.2) * CHUNK;
}

// ---------------------------------------------------------------------------
// Static geometry batcher (merges static scenery into a few draw calls)
// ---------------------------------------------------------------------------
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
const _col = new THREE.Color();
const _nonIdx = new WeakMap();
/** Static top-level scenery: compute the matrix once, then the renderer never walks it again (each frame it would redo thousands of them). */
function freeze(o) { o.updateMatrixWorld(true); o.matrixWorldAutoUpdate = false; return o; }
class Batcher {
  constructor() { this.parts = new Map(); this.tag = null; this.ranges = new Map(); }   // tag: remember which vertices belong to one thing (a tree) so it can be hidden later
  add(geo, color, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, group = 'solid', jitter = 0.06, order = 'XYZ') {
    let g;
    if (geo.index) { let ni = _nonIdx.get(geo); if (!ni) { ni = geo.toNonIndexed(); _nonIdx.set(geo, ni); } g = ni.clone(); }   // shared shapes are converted once, then copied
    else g = geo.clone();
    _e.set(rx, ry, rz, order);
    _q.setFromEuler(_e);
    _v.set(x, y, z);
    _s.set(sx, sy, sz);
    _m4.compose(_v, _q, _s);
    g.applyMatrix4(_m4);
    _col.set(color);
    if (jitter) _col.offsetHSL(0, 0, (rng() - 0.5) * jitter);
    const key = group + ':' + Math.floor((x + HALF) / 100) + ',' + Math.floor((z + HALF) / 100);
    if (!this.parts.has(key)) this.parts.set(key, { group, list: [] });
    this.parts.get(key).list.push({ g, r: _col.r, gg: _col.g, b: _col.b, tag: this.tag });
  }
  box(w, h, d, color, x, y, z, ry = 0, group, jitter) { if (this.rec) this.rec.push([x, y, z, w, h, d, ry]); this.add(boxGeo(1, 1, 1), color, x, y, z, 0, ry, 0, w, h, d, group, jitter); }
  boxR(w, h, d, color, x, y, z, rx, ry, rz, group, jitter, order) { this.add(boxGeo(1, 1, 1), color, x, y, z, rx, ry, rz, w, h, d, group, jitter, order); }
  cyl(rt, rb, h, seg, color, x, y, z, group, jitter) { if (this.rec) this.rec.push([x, y, z, Math.max(rt, rb) * 2, h, Math.max(rt, rb) * 2, 0]); this.add(cylGeo(rt, rb, h, seg), color, x, y, z, 0, 0, 0, 1, 1, 1, group, jitter); }
  cone(r, h, seg, color, x, y, z, ry = 0, group, jitter) { this.add(coneGeo(r, h, seg), color, x, y, z, 0, ry, 0, 1, 1, 1, group, jitter); }
  blob(r, color, x, y, z, sx = 1, sy = 1, sz = 1, group, jitter) { this.add(dodecaGeo, color, x, y, z, rng() * 3, rng() * 3, 0, r * sx, r * sy, r * sz, group, jitter); }
  build(scene, materials, isStatic = true) {
    const made = [];
    for (const [key, { group, list }] of this.parts.entries()) {
      let n = 0;
      for (const p of list) n += p.g.attributes.position.count;
      // compact storage: 8-bit normals and 16-bit colours (normalized) instead of 32-bit floats; scenery used ~145 MB before.
      // (positions stay full floats: felled trees are hidden by editing them)
      const pos = new Float32Array(n * 3), nor = new Int8Array(n * 3), col = new Uint16Array(n * 3);
      let o = 0;
      const pending = [];
      for (const p of list) {
        if (p.tag) pending.push([p.tag, o, p.g.attributes.position.count]);
        const pa = p.g.attributes.position.array, na = p.g.attributes.normal.array;
        pos.set(pa, o * 3);
        for (let i = 0, L = na.length; i < L; i++) nor[o * 3 + i] = Math.round(na[i] * 127);
        const cnt = p.g.attributes.position.count;
        const cr = Math.round(clamp(p.r, 0, 1) * 65535), cg = Math.round(clamp(p.gg, 0, 1) * 65535), cb = Math.round(clamp(p.b, 0, 1) * 65535);
        for (let i = 0; i < cnt; i++) { col[(o + i) * 3] = cr; col[(o + i) * 3 + 1] = cg; col[(o + i) * 3 + 2] = cb; }
        o += cnt;
        p.g.dispose();
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3, true));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, materials[group]);
      for (const [tg, st, ct] of pending) { if (!this.ranges.has(tg)) this.ranges.set(tg, []); this.ranges.get(tg).push({ mesh, start: st, count: ct }); }
      mesh.castShadow = group === 'solid';
      mesh.receiveShadow = group === 'solid';
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      scene.add(mesh);
      freeze(mesh);
      made.push(mesh);
      if (isStatic) {
        const [, cell] = key.split(':');
        const [bx, bz] = cell.split(',').map(Number);
        mesh.userData.cx = bx * 100 - HALF + 50;
        mesh.userData.cz = bz * 100 - HALF + 50;
        W.staticMeshes.push(mesh);
      }
    }
    this.parts.clear();
    return made;
  }
}
const dodecaGeo = new THREE.DodecahedronGeometry(1, 0);
const icoGeo = new THREE.IcosahedronGeometry(1, 0);

// ---------------------------------------------------------------------------
// Entities & pickable proxies
// ---------------------------------------------------------------------------
const proxyGeo = new THREE.CylinderGeometry(1, 1, 1, 8);
const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
let entSeq = 0;
export function registerEntity(ent) {
  ent.id = ent.id || 'e' + (++entSeq);
  const r = Math.max(0.75, (ent.hitR || ent.radius || 0.6) * 1.3);
  const h = ent.height || 2;
  const proxy = new THREE.Mesh(proxyGeo, proxyMat);
  proxy.scale.set(r, h, r);
  proxy.userData.entity = ent;
  proxy.matrixAutoUpdate = false;
  ent.proxy = proxy;
  if (!ent.moves && ent.kind !== 'item') occMark(ent.pos.x, ent.pos.z, (ent.radius || 1) + 3);
  syncProxy(ent);
  G.pickables.push(proxy);          // (not added to the scene: it is invisible anyway and only used for picking)
  G.entities.push(ent);
  return ent;
}
export function unregisterEntity(ent) {
  ent.removed = true;
  if (ent.proxy) {
    G.scene.remove(ent.proxy);
    const i = G.pickables.indexOf(ent.proxy);
    if (i >= 0) G.pickables.splice(i, 1);
  }
  const j = G.entities.indexOf(ent);
  if (j >= 0) G.entities.splice(j, 1);
}
export function syncProxy(ent) {
  if (!ent.proxy) return;
  const px = ent.proxy;
  px.position.set(ent.pos.x, ent.pos.y + px.scale.y / 2, ent.pos.z);
  px.updateMatrix(); px.matrixWorld.copy(px.matrix);            // proxies are not in the scene graph, so keep their matrix current by hand
}

// ---------------------------------------------------------------------------
// Text sprites & HP bars
// ---------------------------------------------------------------------------
export function makeTextSprite(text, opts = {}) {
  const parts = opts.parts || [{ text, color: opts.color || '#ffff00' }];
  const fs = opts.size || 30;
  const font = `bold ${fs}px "Trebuchet MS", Arial, sans-serif`;
  const cv = document.createElement('canvas');
  const ctx = cv.getContext('2d');
  ctx.font = font;
  const widths = parts.map((p) => ctx.measureText(p.text).width);
  const tw = widths.reduce((a, b) => a + b, 0);
  const w = Math.ceil(tw) + 14, h = fs + 14;
  cv.width = w; cv.height = h;
  ctx.font = font;
  ctx.textBaseline = 'middle';
  if (opts.bg) {
    ctx.fillStyle = opts.bg;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(1, 1, w - 2, h - 2, 8); else ctx.rect(1, 1, w - 2, h - 2);
    ctx.fill();
  }
  let x = 7;
  parts.forEach((p, i) => {
    ctx.lineWidth = 5; ctx.strokeStyle = '#000';
    ctx.strokeText(p.text, x, h / 2 + 1);
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, x, h / 2 + 1);
    x += widths[i];
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  const sm = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: opts.depthTest ?? true, depthWrite: false });
  const s = new THREE.Sprite(sm);
  const k = (opts.worldHeight || 0.34) / h;
  s.scale.set(w * k, h * k, 1);
  s.renderOrder = 5;
  s.userData.dispose = () => { tex.dispose(); sm.dispose(); };
  return s;
}

export function makeHpBar(width = 1.0) {
  const cb = !!(G.settings && G.settings.cb);   // colour-blind friendly: orange / blue instead of red / green
  const bg = new THREE.Sprite(new THREE.SpriteMaterial({ color: cb ? 0xd06010 : 0xcc1010, depthTest: false }));
  const fg = new THREE.Sprite(new THREE.SpriteMaterial({ color: cb ? 0x2a8cff : 0x10d010, depthTest: false }));
  bg.scale.set(width, 0.13, 1);
  fg.scale.set(width, 0.13, 1);
  bg.renderOrder = 8; fg.renderOrder = 9;
  const group = new THREE.Group();
  group.add(bg, fg);
  group.visible = false;
  return {
    group,
    set(r) {
      r = clamp(r, 0, 1);
      fg.visible = r > 0.001;
      const rr2 = Math.max(r, 0.001);
      fg.scale.x = width * rr2;
      fg.center.set(0.5 / rr2, 0.5);
    },
  };
}

// ---------------------------------------------------------------------------
// WORLD BUILD
// ---------------------------------------------------------------------------
const B = new Batcher();
B.rec = [];   // every box / cylinder placed while the world is built, so furniture inside houses can be made solid afterwards
const W = {
  roadAvoid: [],      // boxes later footpaths walk around besides buildings (animal pens...)
  waterMats: [], trees: [], rocks: [], spots: [], fires: [], roofs: [], buildingsMap: [], wallsMap: [],
  glowMat: null, lights: [], flames: [], fountain: null, mapCanvas: null, mapCtx: null, pendingTiles: [], spawnPoints: [], dayLight: 1,
  terrainMeshes: new Set(), staticMeshes: [], materials: null, bridges: [], docks: [], mapFloors: [],
};
export const ENEMY_SPAWNS = [];

/** Seamless grayscale detail texture (grain, clumps, blades, pebbles) tiled over the ground. */
function makeGroundDetail(amp = 1) {
  const N = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(N, N);
  const r = mulberry32(777);
  // tileable value noise at a few scales
  const lat = (cells) => { const a = new Float32Array(cells * cells); for (let i = 0; i < a.length; i++) a[i] = r(); return a; };
  const layers = [[4, 0.22], [8, 0.2], [16, 0.2], [32, 0.2], [64, 0.18]].map(([c, w]) => ({ c, w, a: lat(c) }));
  const sm = (t) => t * t * (3 - 2 * t);
  const samp = (L, u, v) => {
    const x = u * L.c, y = v * L.c, x0 = Math.floor(x), y0 = Math.floor(y), fx = sm(x - x0), fy = sm(y - y0);
    const g = (i, j) => L.a[(((j % L.c) + L.c) % L.c) * L.c + (((i % L.c) + L.c) % L.c)];
    return (g(x0, y0) * (1 - fx) + g(x0 + 1, y0) * fx) * (1 - fy) + (g(x0, y0 + 1) * (1 - fx) + g(x0 + 1, y0 + 1) * fx) * fy;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v = 0;
    for (const L of layers) v += (samp(L, x / N, y / N) - 0.5) * L.w * 2;
    v += (r() - 0.5) * 0.22; // per-pixel grain
    const g = Math.max(0, Math.min(255, Math.round((0.82 + v * 0.55 * amp - (1 - amp) * 0.04) * 255)));
    const o = (y * N + x) * 4; img.data[o] = img.data[o + 1] = img.data[o + 2] = g; img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // blades / flecks (wrapped so the tile stays seamless)
  for (let i = 0; i < 1800; i++) {
    const x = r() * N, y = r() * N, len = 2 + r() * 5, ang = -Math.PI / 2 + (r() - 0.5) * 1.1, dark = r() < 0.55;
    ctx.strokeStyle = dark ? `rgba(40,40,40,${(0.18 + r() * 0.2) * amp})` : `rgba(255,255,255,${(0.16 + r() * 0.18) * amp})`;
    ctx.lineWidth = 1;
    for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) {
      ctx.beginPath(); ctx.moveTo(x + ox, y + oy); ctx.lineTo(x + ox + Math.cos(ang) * len, y + oy + Math.sin(ang) * len); ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(CHUNK / 10, CHUNK / 10); // one tile every 10 world units (CHUNK is a multiple of 10)
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = Math.min(8, (G.renderer && G.renderer.capabilities.getMaxAnisotropy()) || 4);
  tex.needsUpdate = true;
  return tex;
}

export async function buildWorld(scene, progress = () => {}) {
  rng = mulberry32(1337);
  G.world = W;
  scene_ = scene;
  W.glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  W.materials = {
    solid: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
    glow: W.glowMat,
    lava: new THREE.MeshBasicMaterial({ vertexColors: true }),
  };
  const detail = makeGroundDetail(0.45);
  detailTex = detail;
  detailCache.subtle = detail;
  terrainMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, map: detail });
  // Snow covers the ground by lighting it up; footpaths are masked out of that glow so they stay visible on white ground
  terrainMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aRoad;\nvarying float vRoad;\nvarying vec3 vTW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad = aRoad;\nvTW = (modelMatrix * vec4(position, 1.0)).xyz;');
    // large soft patches of lighter and darker ground, plus a fine speckle up close: no field is one flat colour any more
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying float vRoad;
varying vec3 vTW;
float tHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float tNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(tHash(i), tHash(i + vec2(1.0, 0.0)), f.x), mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), f.x), f.y); }`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance *= (1.0 - 0.9 * vRoad);
diffuseColor.rgb *= (1.0 - 0.18 * vRoad);
{ float macro = tNoise(vTW.xz * 0.021) * 0.6 + tNoise(vTW.xz * 0.067 + 17.0) * 0.4;
  float fine = tNoise(vTW.xz * 1.9);
  float camD = length(cameraPosition.xz - vTW.xz);
  diffuseColor.rgb *= 0.9 + macro * 0.2;
  diffuseColor.rgb *= 1.0 + (fine - 0.5) * 0.1 * (1.0 - smoothstep(18.0, 45.0, camD)) * (1.0 - vRoad);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.06, 1.02, 0.86), smoothstep(0.62, 0.85, macro) * 0.5 * (1.0 - vRoad)); }`);
  };
  terrainMat.color.setScalar(1.1); // the detail map averages below 1; this keeps the overall brightness
  progress(0.1, 'Filling the rivers and seas...');
  await tick();
  buildWater(scene);
  progress(0.2, 'Raising Lumhaven Castle...');
  await tick();
  buildCastle(scene);
  buildChapel(scene);
  buildFarm(scene);
  progress(0.3, 'Planting forests...');
  await tick();
  buildRiverside(scene);
  buildWoods(scene);
  progress(0.4, 'Digging the Dwarven Mine...');
  await tick();
  buildMine(scene);
  buildWest(scene);
  buildAshlands(scene);
  progress(0.5, 'Building the far kingdoms...');
  await tick();
  buildRealms(scene);
  B.build(scene, W.materials);
  // Towns, villages, markets and their roads were added after some ground had already been sampled (and roads and
  // levelled town sites change the height of the land). Throw away every cached piece of ground so it is all rebuilt
  // from the final world: neighbouring pieces then always meet, with no cracks to see the sky through.
  for (const c of chunks) {
    if (!c || !c.vh) continue;
    if (c.mesh) unloadChunkMesh(c);
    c.vh = null; c.decorPlaced = false; c.decor = [];
    for (let j = 0; j < CHUNK; j++) for (let i = 0; i < CHUNK; i++) terr[idx(c.ci * CHUNK + i, c.cj * CHUNK + j)] = 0;   // walkability is re-sampled too
  }
  for (const sp of ENEMY_SPAWNS) occMark(sp.x, sp.z, 5);
  decorReady = true;
  for (const c of chunks) if (c && c.vh && !c.decorPlaced) { placeDecor(c); if (c.mesh && !c.decorMeshes.length) buildDecorMeshes(c); }
  progress(0.65, 'Drawing the world map...');
  await tick();
  buildOverviewMap();
  buildShoreMap();
  progress(0.75, 'Shaping the land...');
  await tick();
  preloadChunks(0, 0, 2);
  Bus.on('teleported', () => { if (G.player) preloadChunks(G.player.pos.x, G.player.pos.z, 1); });
  return W;
}
const tick = () => new Promise((r) => setTimeout(r, 0));

function makeWaterMaterial(deep = '#1d5d8c', shallow = '#5fb3d4', kind = 'water') {
  const m = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uDeep: { value: new THREE.Color(deep) }, uShallow: { value: new THREE.Color(shallow) }, uLight: { value: 1 },
      uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) }, uSkyCol: { value: new THREE.Color('#9ac8ee') }, uSunCol: { value: new THREE.Color('#fff2d0') },
      uHD: { value: 1 }, uLava: { value: kind === 'lava' ? 1 : 0 }, uShore: { value: null }, uShoreOn: { value: 0 }, uShoreSize: { value: GRID },
    }]),
    vertexShader: `
      uniform float uTime;
      varying vec3 vW;
      varying float vWave;
      #include <fog_pars_vertex>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float w = sin(wp.x * 0.35 + uTime * 1.6) * 0.06 + sin(wp.z * 0.25 - uTime * 1.2) * 0.08 + sin((wp.x + wp.z) * 0.6 + uTime * 2.1) * 0.025;
        wp.y += w;
        vWave = w;
        vW = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uDeep;
      uniform vec3 uShallow;
      uniform float uLight;
      uniform vec3 uSunDir;
      uniform vec3 uSkyCol;
      uniform vec3 uSunCol;
      uniform float uHD;
      uniform float uLava;
      uniform sampler2D uShore;
      uniform float uShoreOn;
      uniform float uShoreSize;
      varying vec3 vW;
      varying float vWave;
      #include <common>
      #include <fog_pars_fragment>
      // procedural ripple height field; its slope gives us a surface normal
      float ripple(vec2 p) {
        float h = 0.0;
        h += sin(p.x * 1.1 + uTime * 1.3 + sin(p.y * 0.6)) * 0.5;
        h += sin(p.y * 1.4 - uTime * 1.1 + cos(p.x * 0.7)) * 0.4;
        h += sin((p.x + p.y) * 2.3 + uTime * 2.2) * 0.22;
        h += sin((p.x - p.y) * 3.7 - uTime * 2.9) * 0.14;
        return h;
      }
      void main() {
        float n = sin(vW.x * 0.9 + uTime * 1.3 + sin(vW.z * 0.5)) * sin(vW.z * 0.7 - uTime * 1.7);
        float f = 0.5 + 0.5 * n;
        vec3 body = mix(uDeep, uShallow, clamp(f * 0.55 + vWave * 2.5, 0.0, 1.0));
        // shoreline: water depth from a low-res map -> soft transparent edge, turquoise shallows and a line of foam
        float d = 1.0;
        if (uShoreOn > 0.5 && uLava < 0.5) d = texture2D(uShore, (vW.xz + uShoreSize * 0.5) / uShoreSize).r;
        body = mix(uShallow * 1.18 + vec3(0.04, 0.07, 0.06), body, smoothstep(0.0, 0.7, d));
        vec3 col = body;
        float alpha = 0.84;
        if (uLava > 0.5) {
          float spark = pow(max(0.0, sin(vW.x * 2.3 + uTime * 3.0) * sin(vW.z * 2.1 - uTime * 2.4)), 14.0);
          col += vec3(spark) * 0.55;
        } else if (uHD > 0.5) {
          vec2 p = vW.xz;
          float e = 0.06;
          float h0 = ripple(p);
          // two scales of ripples: big slow swells plus fine wind chop
          vec2 p2 = p * 2.7 + vec2(uTime * 0.35, -uTime * 0.27);
          float h1 = ripple(p2);
          vec3 nrm = normalize(vec3(-(ripple(p + vec2(e, 0.0)) - h0) / e * 0.18 - (ripple(p2 + vec2(e, 0.0)) - h1) / e * 0.05, 1.0,
                                    -(ripple(p + vec2(0.0, e)) - h0) / e * 0.18 - (ripple(p2 + vec2(0.0, e)) - h1) / e * 0.05));
          vec3 V = normalize(cameraPosition - vW);
          float fres = pow(1.0 - clamp(dot(nrm, V), 0.0, 1.0), 3.0);
          fres = clamp(0.06 + 0.94 * fres, 0.0, 1.0);
          // reflection of a sky that is paler at the horizon than overhead
          vec3 Rf = reflect(-V, nrm);
          vec3 refl = mix(mix(uSkyCol, vec3(1.0), 0.38), uSkyCol * 0.92, pow(clamp(Rf.y, 0.0, 1.0), 0.45));
          // clearer, greener water in the shallows; dark blue in the deep; light dancing on the bottom near the shore
          float dep = uShoreOn > 0.5 ? d : 1.0;
          float c1 = abs(sin(p.x * 1.7 + sin(p.y * 1.3 + uTime * 1.1) * 1.5 + uTime * 0.8));
          float c2 = abs(sin(p.y * 1.9 + sin(p.x * 1.1 - uTime * 0.9) * 1.5 - uTime * 0.7));
          float caus = pow(1.0 - min(c1, c2), 7.0);
          body *= mix(1.0, 0.78, smoothstep(0.35, 1.0, dep));
          body += vec3(0.5, 0.78, 0.72) * caus * (1.0 - smoothstep(0.04, 0.45, dep)) * 0.32;
          col = mix(body, refl, fres * 0.62);
          // light through the thin tops of the waves
          float back = max(0.0, dot(-normalize(vec3(uSunDir.x, 0.0, uSunDir.z)), normalize(vec3(V.x, 0.0, V.z))));
          col += vec3(0.04, 0.2, 0.16) * smoothstep(0.02, 0.12, vWave) * (0.4 + 0.6 * back);
          // sun glints: a tight sparkle and a broad sheen
          vec3 Hh = normalize(normalize(uSunDir) + V);
          float nh = max(dot(nrm, Hh), 0.0);
          float spec = pow(nh, 260.0) * 2.4 + pow(nh, 40.0) * 0.18;
          col += uSunCol * spec;
          // white caps on the tallest crests + a soft sparkle
          float crest = smoothstep(0.78, 1.05, h0 * 0.5 + vWave * 5.0 + 0.3);
          col = mix(col, vec3(0.92, 0.97, 1.0), crest * 0.22);
          float sp = pow(max(0.0, sin(vW.x * 3.1 + uTime * 3.0) * sin(vW.z * 2.7 - uTime * 2.4)), 24.0);
          col += vec3(sp) * 0.22;
          alpha = mix(0.72, 0.96, max(fres, smoothstep(0.2, 1.0, dep) * 0.6));
        } else {
          float spark = pow(max(0.0, sin(vW.x * 2.3 + uTime * 3.0) * sin(vW.z * 2.1 - uTime * 2.4)), 14.0);
          col += vec3(spark) * 0.55;
        }
        if (uShoreOn > 0.5 && uLava < 0.5) {
          float foam = smoothstep(0.015, 0.06, d) * (1.0 - smoothstep(0.06, 0.24, d));
          foam *= 0.55 + 0.45 * sin(vW.x * 1.7 + vW.z * 1.3 + uTime * 1.8 + sin(vW.x * 0.6 - vW.z * 0.5) * 2.0);
          // little lines of surf rolling in towards the shore
          float surf = smoothstep(0.86, 1.0, sin(d * 34.0 - uTime * 1.7 + sin(vW.x * 0.3 + vW.z * 0.25) * 1.5)) * (1.0 - smoothstep(0.06, 0.34, d)) * step(0.03, d);
          foam = max(foam, surf * 0.55 * uHD);
          col = mix(col, vec3(0.95, 0.98, 1.0), foam * 0.6);
          alpha *= smoothstep(0.0, 0.2, d);
          alpha = max(alpha, foam * 0.5);
        }
        col *= uLight;
        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    transparent: true,
    fog: true,
    depthWrite: false,
  });
  m.userData.basin = kind === 'basin';   // fountains and the like are not part of the shoreline map
  W.waterMats.push(m);
  return m;
}

function buildWater(scene) {
  const rows = 520;
  const pos = [], ind = [];
  for (let r = 0; r <= rows; r++) {
    const z = -HALF + (r / rows) * HALF * 2;
    const cx = riverX(z);
    for (let c = 0; c <= 4; c++) pos.push(cx - 11 + c * 5.5, WATER_LEVEL, z);
  }
  for (let r = 0; r < rows; r++) for (let c = 0; c < 4; c++) {
    const a = r * 5 + c, b = a + 1, d = a + 5, e = d + 1;
    ind.push(a, d, b, b, d, e);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(ind);
  const water = new THREE.Mesh(geo, makeWaterMaterial());
  water.renderOrder = 2;
  scene.add(water);

  // Bridges
  for (const bz of BRIDGE_Z) {
    const cx = riverX(bz);
    const x0 = cx - 12, x1 = cx + 12, y = 0.45;
    for (let x = x0; x <= x1; x += 1.0) B.box(0.95, 0.18, 4.2, '#8a6038', x + 0.5, y - 0.09, bz, 0, 'solid', 0.12);
    for (let x = x0; x <= x1 + 0.1; x += 3) {
      B.box(0.2, 1.1, 0.2, '#5e3e22', x, y + 0.45, bz - 2.05);
      B.box(0.2, 1.1, 0.2, '#5e3e22', x, y + 0.45, bz + 2.05);
      B.box(0.3, 2.6, 0.3, '#4e3420', x, y - 1.3, bz - 1.6);
      B.box(0.3, 2.6, 0.3, '#4e3420', x, y - 1.3, bz + 1.6);
    }
    B.box(x1 - x0, 0.12, 0.12, '#6b4a2a', (x0 + x1) / 2, y + 0.95, bz - 2.05);
    B.box(x1 - x0, 0.12, 0.12, '#6b4a2a', (x0 + x1) / 2, y + 0.95, bz + 2.05);
    decks.push({ x0, x1, z0: bz - 1.9, z1: bz + 1.9, y });
    setRect(x0, bz - 1.6, x1, bz + 1.6, 1);
    W.bridges.push({ x0, x1, z0: bz - 2, z1: bz + 2 });
  }
  // Docks (west bank)
  for (const dz of [22, -14, 58]) {
    const cx = riverX(dz);
    const x0 = cx - 11, x1 = cx - 4, y = 0.3;
    for (let x = x0; x <= x1; x += 0.9) B.box(0.85, 0.15, 3, '#9a7048', x + 0.45, y - 0.08, dz, 0, 'solid', 0.14);
    for (const px of [x1, x1 - 3]) for (const s of [-1, 1]) B.box(0.25, 2.8, 0.25, '#4e3420', px, y - 1.2, dz + s * 1.4);
    decks.push({ x0, x1: x1 + 0.17, z0: dz - 1.5, z1: dz + 1.5, y, m: 0.35 });
    setDeckInside(x0, dz - 1.5, x1 + 0.17, dz + 1.5);
    W.docks.push({ x0, x1, z0: dz - 1.5, z1: dz + 1.5 });
  }
  // Reeds, lily pads
  for (let i = 0; i < 560; i++) {
    const z = rr(-700, 700);
    const side = rng() < 0.5 ? -1 : 1;
    const x = riverX(z) + side * rr(7.5, 10);
    const y = heightAt(x, z);
    if (y > 0.5) continue;
    for (let k = 0; k < 3; k++) B.box(0.06, rr(0.8, 1.4), 0.06, '#5a7a2a', x + rr(-0.4, 0.4), Math.max(y, WATER_LEVEL) + 0.5, z + rr(-0.4, 0.4));
    if (rng() < 0.5) B.box(0.12, 0.3, 0.12, '#6a3a1a', x, Math.max(y, WATER_LEVEL) + 1.2, z);
  }
  for (let i = 0; i < 260; i++) {
    const z = rr(-700, 700);
    const x = riverX(z) + rr(-6, 6);
    B.add(cylGeo(0.5, 0.5, 0.04, 7), '#3f7a2a', x, WATER_LEVEL + 0.03, z, 0, rng() * 3, 0, rr(0.6, 1.1), 1, rr(0.6, 1.1));
    if (rng() < 0.3) B.add(sphGeo(0.14, 5, 3), rng() < 0.5 ? '#f0f0f0' : '#f0a0c0', x, WATER_LEVEL + 0.1, z, 0, 0, 0, 1, 0.6, 1, 'glow', 0);
  }

  // The Sapphire Sea: a frame of water around the island
  const seaMat = makeWaterMaterial('#123f6e', '#3f8fc0');
  const inner = 0.74 * HALF, outer = 2.2 * HALF;
  const strips = [
    [-outer, -outer, outer, -inner], [-outer, inner, outer, outer],
    [-outer, -inner, -inner, inner], [inner, -inner, outer, inner],
  ];
  for (const [x0, z0, x1, z1] of strips) {
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, Math.ceil((x1 - x0) / 20), Math.ceil((z1 - z0) / 20));
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, seaMat);
    m.position.set((x0 + x1) / 2, WATER_LEVEL, (z0 + z1) / 2);
    m.renderOrder = 2;
    scene.add(m);
  }
  // Mirefen swamp water (murky, sits in the swamp's hollows)
  const sw = new THREE.PlaneGeometry(HALF - 185, 278, 60, 28);
  sw.rotateX(-Math.PI / 2);
  const swm = new THREE.Mesh(sw, makeWaterMaterial('#2a3a1c', '#5a6a32'));
  swm.position.set(-(HALF + 185) / 2, -0.9, 61);
  swm.renderOrder = 2;
  scene.add(swm);
  // Qadir oasis pond
  const pg = new THREE.CircleGeometry(OASIS_POND.r + 1, 24);
  pg.rotateX(-Math.PI / 2);
  const pm = new THREE.Mesh(pg, makeWaterMaterial('#1f6a8a', '#6fd0d8'));
  pm.position.set(OASIS_POND.x, WATER_LEVEL, OASIS_POND.z);
  pm.renderOrder = 2;
  scene.add(pm);
}

// ---- Buildings -----------------------------------------------------------------
let _hipGeo = null;
function hipRoofGeo() { if (!_hipGeo) { _hipGeo = new THREE.ConeGeometry(1, 1, 4); _hipGeo.rotateY(Math.PI / 4); } return _hipGeo; }
/** Darkens (f<1) or lightens (f>1) a #rrggbb colour. */
function shadeHex(hex, f) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * f)));
  return '#' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('');
}
/** Stable 0..1 value from a position, so decoration never disturbs the world's random sequence. */
const bhash = (x, z, k = 0) => { let h = Math.imul(Math.round(x * 7.3) ^ 0x9e3779b1, 374761393) ^ Math.imul(Math.round(z * 7.3) + k, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const SHUTTERS = ['#3a5a7a', '#6a2a2a', '#2f5a3a', '#7a5a2a', '#5a3a6a'];
const FLOWER_COLS = ['#e84a5a', '#f0d040', '#f4f4f4', '#d070e0', '#f08a30'];
/** Axis-aligned building with a door gap. door: 'n'|'s'|'e'|'w' */
/**
 * Old-school town looks: every settlement is built in the style of its RuneScape counterpart.
 * [x, z, radius, look]: style = stone | plank | timber, roof = slate | thatch, optional wall / roof palettes and a steeper roof.
 */
export const TOWN_LOOKS = [
  [0, 0, 75, { name: 'Lumbridge', style: 'stone', walls: ['#a8a296', '#9c968a', '#b0aa9e'], roofs: ['#5a4636', '#4e4a4c', '#644a36'], trim: '#5a5248' }],
  [420, 420, 100, { name: 'Varrock', style: 'stone', walls: ['#9a948a', '#8e887e', '#a49e92'], roofs: ['#7a3a2a', '#6a3424', '#84402c', '#5e3426'], trim: '#5e5850' }],
  [440, -360, 80, { name: 'Falador', plan: 'falador', style: 'stone', walls: ['#ecebe4', '#e2e0d8', '#f2f0ea'], roofs: ['#36589a', '#2c4c88', '#3e62a6'], trim: '#b8b6ae' }],
  [320, -120, 70, { name: 'Draynor', plan: 'draynor', style: 'timber', walls: ['#e6dcc0', '#dcd0b0', '#efe6cc'], roofs: ['#b89a52', '#a88a48', '#c4a65e'], roofStyle: 'thatch', trim: '#4a3220' }],
  [-500, 360, 80, { name: 'Canifis', plan: 'canifis', style: 'plank', walls: ['#5e4c3c', '#54442f', '#665240'], roofs: ['#2e2c36', '#34303c', '#28262e'], trim: '#2a2018' }],
  [612, 44, 70, { name: 'Port Sarim', style: 'plank', walls: ['#a08664', '#947a58', '#ac9270'], roofs: ['#5a5e66', '#4e525a', '#666a72'], trim: '#4a3a28' }],
  [40, -578, 80, { name: 'Rellekka', style: 'plank', walls: ['#7a5a3a', '#6e5030', '#86663e'], roofs: null, trim: '#3a2a1a', steep: 1.5 }],
  [-470, 20, 70, { name: 'Lumbridge Swamp', style: 'plank', walls: ['#6a5a3a', '#5e5030', '#76663e'], roofs: ['#8a7a46', '#7a6a3a', '#96864e'], roofStyle: 'thatch', trim: '#3a2e1a' }],
];
export function townLookAt(x, z) { for (const [tx, tz, r, look] of TOWN_LOOKS) if (Math.hypot(x - tx, z - tz) < r) return look; return null; }
function building(cx, cz, w, d, h, wall, roof, door, opts = {}) {
  { // town look: the stone of Varrock, the white walls and blue roofs of Falador, Draynor's thatch...
    const look = opts.flatRoof || opts.noLook ? null : townLookAt(cx, cz);
    if (look) {
      const pk = (arr, k) => arr[Math.floor(bhash(cx, cz, k) * arr.length)];
      opts = Object.assign({ style: look.style, roofStyle: look.roofStyle, trim: look.trim }, opts);
      if (look.walls && !opts.keepColors) wall = pk(look.walls, 3);
      if (look.roofs && !opts.keepColors && !opts.roofLocked) roof = pk(look.roofs, 5);
      if (look.steep && !opts.roofH) opts.roofH = Math.max(3, Math.min(w, d) * 0.45 * look.steep);
    } else if (!opts.flatRoof && !opts.noLook && /^(home|vale)$/.test(biomeAt(cx, cz)) && bhash(cx, cz, 11) < 0.45) {
      opts = Object.assign({ roofStyle: 'thatch' }, opts); roof = ['#b89a52', '#a88a48', '#c4a65e'][Math.floor(bhash(cx, cz, 12) * 3)];   // country cottages: thatch, like Draynor and Rimmington
    }
  }
  const style = opts.style || 'timber';
  if (opts.roofStyle === 'thatch' && !/^#[a-f0-9]{6}$/i.test(roof)) roof = '#b89a52';
  const y = opts.floorY ?? heightAt(cx, cz);
  if (opts.floorY === undefined) {   // on a slope the uphill side of the ground would bury the walls: level a pad under the house
    let lo = 1e9, hi = -1e9; for (const fx of [-0.5, 0, 0.5]) for (const fz of [-0.5, 0, 0.5]) { const hh = heightAt(cx + fx * (w + 2), cz + fz * (d + 2)); lo = Math.min(lo, hh); hi = Math.max(hi, hh); }
    const fr = Math.hypot(w, d) / 2 / 0.65 + 0.8;
    let wet = false; for (let k = 0; k < 12 && !wet; k++) { const qx = cx + Math.sin(k * 0.5236) * (fr + 2), qz = cz + Math.cos(k * 0.5236) * (fr + 2); if (waterLevelAt(qx, qz) !== null) wet = true; }
    if ((hi - y > 0.2 || y - lo > 0.5) && !wet) addFlatZone(cx, cz, fr, y, true);   // (never next to water: that would change the banks)
  }
  const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
  // the floor is level even where the hillside under it is steep: the whole inside (and the doorstep) is walkable before walls and furniture go in
  if (!opts.noFloorWalk) {
    setRect(x0 + 0.3, z0 + 0.3, x1 - 0.3, z1 - 0.3, 1);
    if (door === 'w') setRect(x0 - 1.6, cz - 1.2, x0, cz + 1.2, 1); else if (door === 'e') setRect(x1, cz - 1.2, x1 + 1.6, cz + 1.2, 1);
    else if (door === 'n') setRect(cx - 1.2, z0 - 1.6, cx + 1.2, z0, 1); else if (door === 's') setRect(cx - 1.2, z1, cx + 1.2, z1 + 1.6, 1);
  }
  (W.doors = W.doors || []).push({ side: door, x: door === 'w' ? x0 - 1.4 : door === 'e' ? x1 + 1.4 : cx, z: door === 'n' ? z0 - 1.4 : door === 's' ? z1 + 1.4 : cz, bx0: x0, bx1: x1, bz0: z0, bz1: z1 });
  const t = 0.4, dw = 3.4; // wide enough that the wall-blocking circles never close the doorway
  const seg = (ax, az, bx, bz, side) => {
    const len = Math.hypot(bx - ax, bz - az);
    const horiz = az === bz;
    const mid = horiz ? (ax + bx) / 2 : (az + bz) / 2;
    const hasDoor = side === door;
    const pieces = hasDoor ? [[horiz ? ax : az, mid - dw / 2], [mid + dw / 2, horiz ? bx : bz]] : [[horiz ? ax : az, horiz ? bx : bz]];
    for (const [a, b] of pieces) {
      const L = b - a;
      if (L <= 0.05) continue;
      const m2 = (a + b) / 2;
      if (horiz) { B.box(L, h, t, wall, m2, y + h / 2, az, 0, 'solid', 0.05); blockSeg(a, az, b, az, 0.7); }
      else { B.box(t, h, L, wall, ax, y + h / 2, m2, 0, 'solid', 0.05); blockSeg(ax, a, ax, b, 0.7); }
      // ---- surface detail: stone plinth, darker lower plaster, timber plates / rail / studs
      const trimC = opts.trim || '#4e3420', stoneC = shadeHex(wall, 0.62), lowC = shadeHex(wall, 0.86);
      const nst = Math.max(0, Math.floor(L / 2.4));
      if (style === 'stone') {          // dressed stone: mortar courses, a plinth and a cornice, no timber
        const mor = shadeHex(wall, 0.74);
        if (horiz) { B.box(L + 0.05, 0.55, t + 0.3, stoneC, m2, y + 0.275, az, 0, 'solid', 0.06); B.box(L + 0.05, 0.3, t + 0.26, shadeHex(wall, 0.8), m2, y + h - 0.12, az); }
        else { B.box(t + 0.3, 0.55, L + 0.05, stoneC, ax, y + 0.275, m2, 0, 'solid', 0.06); B.box(t + 0.26, 0.3, L + 0.05, shadeHex(wall, 0.8), ax, y + h - 0.12, m2); }
        for (let cy = 1.15; cy < h - 0.4; cy += 0.85) { if (horiz) B.box(L, 0.06, t + 0.04, mor, m2, y + cy, az, 0, 'solid', 0); else B.box(t + 0.04, 0.06, L, mor, ax, y + cy, m2, 0, 'solid', 0); }
        continue;
      }
      if (style === 'plank') {          // weatherboard: vertical planks with dark joints on a stone footing
        const jn = shadeHex(wall, 0.7), np = Math.max(1, Math.floor(L / 0.7));
        if (horiz) { B.box(L + 0.05, 0.45, t + 0.28, '#6e6a62', m2, y + 0.22, az, 0, 'solid', 0.06); B.box(L + 0.05, 0.22, t + 0.24, trimC, m2, y + h - 0.1, az); }
        else { B.box(t + 0.28, 0.45, L + 0.05, '#6e6a62', ax, y + 0.22, m2, 0, 'solid', 0.06); B.box(t + 0.24, 0.22, L + 0.05, trimC, ax, y + h - 0.1, m2); }
        for (let i = 1; i < np; i++) { const u = a + (L * i) / np; if (horiz) B.box(0.06, h - 0.6, t + 0.05, jn, u, y + 0.45 + (h - 0.6) / 2, az, 0, 'solid', 0); else B.box(t + 0.05, h - 0.6, 0.06, jn, ax, y + 0.45 + (h - 0.6) / 2, u, 0, 'solid', 0); }
        continue;
      }
      if (horiz) {
        B.box(L + 0.05, 0.55, t + 0.3, stoneC, m2, y + 0.275, az, 0, 'solid', 0.06);
        B.box(L, 0.9, t + 0.06, lowC, m2, y + 1.0, az, 0, 'solid', 0.03);
        B.box(L + 0.05, 0.26, t + 0.28, trimC, m2, y + h - 0.1, az);   // sits 0.03 above the wall top so the two never share a plane (z-fighting)
        B.box(L, 0.13, t + 0.14, trimC, m2, y + h * 0.4, az);
        for (let i = 1; i <= nst; i++) B.box(0.2, h - 0.3, t + 0.12, trimC, a + (L * i) / (nst + 1), y + h / 2, az);
      } else {
        B.box(t + 0.3, 0.55, L + 0.05, stoneC, ax, y + 0.275, m2, 0, 'solid', 0.06);
        B.box(t + 0.06, 0.9, L, lowC, ax, y + 1.0, m2, 0, 'solid', 0.03);
        B.box(t + 0.28, 0.26, L + 0.05, trimC, ax, y + h - 0.1, m2);
        B.box(t + 0.14, 0.13, L, trimC, ax, y + h * 0.4, m2);
        for (let i = 1; i <= nst; i++) B.box(t + 0.12, h - 0.3, 0.2, trimC, ax, y + h / 2, a + (L * i) / (nst + 1));
      }
    }
    if (hasDoor) {
      // solid wall above the doorway, up to the roof
      const above = h - 2.6;
      if (above > 0.05) { if (horiz) B.box(dw, above, t, wall, mid, y + 2.6 + above / 2, az, 0, 'solid', 0.05); else B.box(t, above, dw, wall, ax, y + 2.6 + above / 2, mid, 0, 'solid', 0.05); }
      if (horiz) { B.box(dw + 0.4, 0.4, t + 0.05, '#5e3e22', mid, y + 2.4, az); B.box(0.15, 2.3, t + 0.1, '#5e3e22', mid - dw / 2, y + 1.15, az); B.box(0.15, 2.3, t + 0.1, '#5e3e22', mid + dw / 2, y + 1.15, az); }
      else { B.box(t + 0.05, 0.4, dw + 0.4, '#5e3e22', ax, y + 2.4, mid); B.box(t + 0.1, 2.3, 0.15, '#5e3e22', ax, y + 1.15, mid - dw / 2); B.box(t + 0.1, 2.3, 0.15, '#5e3e22', ax, y + 1.15, mid + dw / 2); }
    }
    if (hasDoor) {
      // threshold step, stone lintel and a hanging lantern beside the door
      const sgn = side === 'n' || side === 'w' ? -1 : 1;
      if (horiz) {
        B.box(dw + 0.9, 0.2, 0.9, '#8a867c', mid, y + 0.08, az + sgn * 0.75, 0, 'solid', 0.05);
        B.box(dw + 0.8, 0.28, t + 0.22, shadeHex(wall, 0.62), mid, y + 2.66, az);
        B.box(0.1, 0.7, 0.1, '#2a2a2a', mid + dw / 2 + 0.7, y + 2.0, az + sgn * 0.3); B.box(0.3, 0.36, 0.3, '#ffcf6a', mid + dw / 2 + 0.7, y + 1.55, az + sgn * 0.3, 0, 'glow', 0);
        B.box(0.9, 0.5, 0.08, SHUTTERS[Math.floor(bhash(mid, az) * 5)], mid - dw / 2 - 0.9, y + 2.2, az + sgn * 0.28);
      } else {
        B.box(0.9, 0.2, dw + 0.9, '#8a867c', ax + sgn * 0.75, y + 0.08, mid, 0, 'solid', 0.05);
        B.box(t + 0.22, 0.28, dw + 0.8, shadeHex(wall, 0.62), ax, y + 2.66, mid);
        B.box(0.1, 0.7, 0.1, '#2a2a2a', ax + sgn * 0.3, y + 2.0, mid + dw / 2 + 0.7); B.box(0.3, 0.36, 0.3, '#ffcf6a', ax + sgn * 0.3, y + 1.55, mid + dw / 2 + 0.7, 0, 'glow', 0);
        B.box(0.08, 0.5, 0.9, SHUTTERS[Math.floor(bhash(ax, mid) * 5)], ax + sgn * 0.28, y + 2.2, mid - dw / 2 - 0.9);
      }
    }
    if (hasDoor && (opts.props ?? true)) {
      // doorstep dressing: a rug, flower pots and a barrel / crate cluster (positions come from a hash, so the world's random sequence is untouched)
      const sg = side === 'n' || side === 'w' ? -1 : 1, hh = bhash(horiz ? mid : ax, horiz ? az : mid, 9);
      const P = (al, ou) => (horiz ? [mid + al, az + sg * ou] : [ax + sg * ou, mid + al]);
      const rugC = ['#8a2a2a', '#2a4a8a', '#3a6a3a', '#8a6a2a'][Math.floor(hh * 4)];
      { const [rx, rz] = P(0, 1.25); B.box(horiz ? dw * 0.62 : 1.1, 0.03, horiz ? 1.1 : dw * 0.62, rugC, rx, y + 0.13, rz); }
      for (const sd of [-1, 1]) {
        const [fx2, fz2] = P(sd * (dw / 2 - 0.1), 1.0);
        B.box(0.34, 0.3, 0.34, '#a85a38', fx2, y + 0.3, fz2);
        B.box(0.26, 0.16, 0.26, FLOWER_COLS[Math.floor(bhash(fx2, fz2, 4) * 5)], fx2, y + 0.53, fz2);
      }
      const [bx2, bz2] = P(-dw / 2 - 1.2, 0.9);
      if (hh < 0.45) { B.cyl(0.38, 0.43, 0.85, 8, '#6a4424', bx2, y + 0.43, bz2); B.cyl(0.4, 0.4, 0.06, 8, '#4a2e14', bx2, y + 0.88, bz2); }
      else if (hh < 0.8) { B.box(0.75, 0.7, 0.75, '#8a6238', bx2, y + 0.38, bz2); B.box(0.55, 0.5, 0.55, '#9a7242', bx2 + 0.1, y + 1.0, bz2 - 0.05); }
      else { B.box(1.4, 0.12, 0.5, '#7a5530', bx2, y + 0.5, bz2); B.box(0.12, 0.5, 0.4, '#4e3420', bx2 - 0.55, y + 0.25, bz2); B.box(0.12, 0.5, 0.4, '#4e3420', bx2 + 0.55, y + 0.25, bz2); }
    }
    void len;
  };
  seg(x0, z0, x1, z0, 'n');
  seg(x0, z1, x1, z1, 's');
  seg(x0, z0, x0, z1, 'w');
  seg(x1, z0, x1, z1, 'e');
  // timber frame corners
  for (const [px, pz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) {
    if (style === 'stone') { for (let k = 0, qy = 0.55; qy < h; k++, qy += 0.6) B.box(k % 2 ? 0.62 : 0.5, 0.56, k % 2 ? 0.5 : 0.62, shadeHex(wall, k % 2 ? 0.86 : 0.93), px, y + qy, pz); }   // quoin stones
    else B.box(0.5, h + 0.2, 0.5, opts.trim || '#4e3420', px, y + h / 2, pz);
  }
  // floor
  B.box(w - 0.3, 0.1, d - 0.3, opts.floor || '#8a6a48', cx, y + 0.06, cz, 0, 'solid', 0.04);
  // country cottages: a fenced cabbage patch behind the house (you can pick the cabbages, like Lumbridge's and Draynor's)
  if (!opts.flatRoof && !opts.noGarden && !townLookAt(cx, cz) && bhash(cx, cz, 21) < 0.45) {
    const bx = door === 'e' || door === 'w' ? 0 : 1, sgn = door === 's' || door === 'e' ? -1 : 1;   // the side away from the door
    const gx = bx ? cx : cx + sgn * (w / 2 + 3.4), gz = bx ? cz + sgn * (d / 2 + 3.4) : cz, gw = bx ? 6 : 4, gd = bx ? 4 : 6;
    let ok = true;
    for (let px = gx - gw / 2 - 0.5; px <= gx + gw / 2 + 0.5 && ok; px += 1) for (let pz = gz - gd / 2 - 0.5; pz <= gz + gd / 2 + 0.5 && ok; pz += 1) if (!isWalkable(px, pz) || roadDist(px, pz) < 2.6 || W.buildingsMap.some((q) => px > q.x0 - 0.5 && px < q.x1 + 0.5 && pz > q.z0 - 0.5 && pz < q.z1 + 0.5)) ok = false;
    if (ok) {
      const gy = heightAt(gx, gz);
      B.box(gw, 0.12, gd, '#5a3e24', gx, gy + 0.04, gz);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) { const px = gx - gw / 2 + (bx ? 0.9 + i * 1.4 : 0.9 + j * 2.2), pz = gz - gd / 2 + (bx ? 0.9 + j * 2.2 : 0.9 + i * 1.4); B.blob(0.38, '#6aa84a', px, gy + 0.3, pz); B.blob(0.22, '#8ac86a', px, gy + 0.5, pz); }
      for (const [ax, az, ex, ez] of [[gx - gw / 2, gz - gd / 2, gx + gw / 2, gz - gd / 2], [gx - gw / 2, gz + gd / 2, gx + gw / 2, gz + gd / 2], [gx - gw / 2, gz - gd / 2, gx - gw / 2, gz + gd / 2], [gx + gw / 2, gz - gd / 2, gx + gw / 2, gz + gd / 2]]) {
        const L = Math.hypot(ex - ax, ez - az), n = Math.round(L / 1);
        for (let k = 0; k <= n; k++) B.box(0.1, 0.7, 0.1, '#e8e0d0', ax + (ex - ax) * k / n, gy + 0.35, az + (ez - az) * k / n);
        B.box(ax === ex ? 0.06 : L, 0.08, ax === ex ? L : 0.06, '#e8e0d0', (ax + ex) / 2, gy + 0.5, (az + ez) / 2);
      }
      blockRect(gx - gw / 2 - 0.1, gz - gd / 2 - 0.1, gx + gw / 2 + 0.1, gz + gd / 2 + 0.1);
      W.buildingsMap.push({ x0: gx - gw / 2, z0: gz - gd / 2, x1: gx + gw / 2, z1: gz + gd / 2, color: '#5a7a3a' });
      registerEntity({ kind: 'object', name: 'Cabbage', pos: new THREE.Vector3(gx, gy, gz), radius: 1.6, hitR: Math.max(gw, gd) / 2, height: 0.8, range: Math.max(gw, gd) / 2 + 1.6,
        options: () => [{ label: 'Pick', target: 'Cabbage', color: '#00ffff', fn: () => farmAction('cabbage') }, { label: 'Examine', target: 'Cabbage', color: '#00ffff', instant: true, fn: () => log('A healthy cabbage patch.') }] });
    }
  }
  { const fy = y + 0.11, fx0 = cx - (w - 0.3) / 2, fx1 = cx + (w - 0.3) / 2, fz0 = cz - (d - 0.3) / 2, fz1 = cz + (d - 0.3) / 2;   // stand on top of the slab
    for (let gz = cellOf(fz0); gz <= cellOf(fz1); gz++) for (let gx = cellOf(fx0); gx <= cellOf(fx1); gx++) {
      const wx = gx - HALF + 0.5, wz = gz - HALF + 0.5;
      if (wx > fx0 && wx < fx1 && wz > fz0 && wz < fz1) floors.set(idx(gx, gz), fy);
    } }
  // windows: glowing panes with frames, sills, shutters and the odd flower box
  const window_ = (x, z, alongX, out) => {
    const f = '#3a2a1c', sc = SHUTTERS[Math.floor(bhash(x, z) * 5)], yy = y + h * 0.62;
    const wx = alongX ? 1 : 0, wz = alongX ? 0 : 1;           // direction along the wall
    const ox = alongX ? 0 : out, oz = alongX ? out : 0;       // direction out of the wall
    B.box(alongX ? 0.8 : 0.08, 0.7, alongX ? 0.08 : 0.8, '#ffd27a', x + ox * 0.22, yy, z + oz * 0.22, 0, 'glow', 0);
    B.box(alongX ? 1.05 : 0.14, 0.12, alongX ? 0.14 : 1.05, f, x + ox * 0.26, yy + 0.43, z + oz * 0.26);                 // lintel
    B.box(alongX ? 1.15 : 0.3, 0.12, alongX ? 0.3 : 1.15, '#8a867c', x + ox * 0.34, yy - 0.42, z + oz * 0.34);           // sill
    B.box(alongX ? 0.06 : 0.12, 0.7, alongX ? 0.12 : 0.06, f, x + ox * 0.26, yy, z + oz * 0.26);                        // mullion
    B.box(alongX ? 0.9 : 0.12, 0.06, alongX ? 0.12 : 0.9, f, x + ox * 0.26, yy, z + oz * 0.26);                         // transom
    for (const s2 of [-1, 1]) B.box(alongX ? 0.36 : 0.08, 0.8, alongX ? 0.08 : 0.36, sc, x + wx * s2 * 0.68 + ox * 0.28, yy, z + wz * s2 * 0.68 + oz * 0.28);   // shutters
    if (bhash(x, z, 3) < 0.4) {
      B.box(alongX ? 1.0 : 0.3, 0.22, alongX ? 0.3 : 1.0, '#5a3a22', x + ox * 0.5, yy - 0.58, z + oz * 0.5);
      for (let i = -1; i <= 1; i++) B.box(0.16, 0.2, 0.16, FLOWER_COLS[Math.floor(bhash(x + i, z, 5) * 5)], x + wx * i * 0.3 + ox * 0.5, yy - 0.38, z + wz * i * 0.3 + oz * 0.5);
    }
  };
  for (const [sd, ax, az, bx, bz] of [['n', x0, z0, x1, z0], ['s', x0, z1, x1, z1], ['w', x0, z0, x0, z1], ['e', x1, z0, x1, z1]]) {
    if (sd === door) continue;
    const alongX = sd === 'n' || sd === 's', L = alongX ? bx - ax : bz - az, out = sd === 'n' || sd === 'w' ? -1 : 1;
    const n = Math.max(1, Math.min(3, Math.floor(L / 3.6)));
    for (let i = 0; i < n; i++) { const tt = (i + 0.5) / n, px = ax + (bx - ax) * tt, pz = az + (bz - az) * tt; window_(px, pz, alongX, out); }
  }
  // the wall that holds the door gets a window either side of it
  { const alongX = door === 'n' || door === 's', out = door === 'n' || door === 'w' ? -1 : 1, L = alongX ? w : d;
    if (L >= 6.5) for (const sg of [-1, 1]) { const off = L / 2 - (L / 2 - dw / 2) / 2 + 0; const px = alongX ? cx + sg * off : (door === 'w' ? x0 : x1), pz = alongX ? (door === 'n' ? z0 : z1) : cz + sg * off; window_(px, pz, alongX, out); } }
  // Roof: separate so it can hide when the player is inside
  const rh = opts.flatRoof ? 0.5 : (opts.roofH || Math.max(2, Math.min(w, d) * 0.45));
  let roofM;
  if (opts.flatRoof) {
    roofM = new THREE.Group();
    const slab = new THREE.Mesh(boxGeo(1, 1, 1), mat(roof));
    slab.scale.set(w + 0.5, 0.4, d + 0.5);
    slab.position.y = 0.2;
    slab.castShadow = true;
    roofM.add(slab);
    if (opts.dome) { const dm = new THREE.Mesh(sphGeo(1, 10, 6), mat(opts.dome)); dm.scale.set(Math.min(w, d) * 0.32, Math.min(w, d) * 0.3, Math.min(w, d) * 0.32); dm.position.y = 0.4; dm.castShadow = true; roofM.add(dm); }
    roofM.position.set(cx, y + h, cz);
  } else {
    roofM = new THREE.Mesh(hipRoofGeo(), mat(roof));      // pyramid whose base is aligned with the walls, so it fits any width x depth
    roofM.scale.set((w + 1.3) / Math.SQRT2, rh, (d + 1.3) / Math.SQRT2);
    roofM.position.set(cx, y + h + rh / 2, cz);
  }
  if (opts.flatRoof) {
    const pc = shadeHex(roof, 0.85);
    for (const [px, pz, pw, pd] of [[0, -(d + 0.5) / 2, w + 0.7, 0.3], [0, (d + 0.5) / 2, w + 0.7, 0.3], [-(w + 0.5) / 2, 0, 0.3, d + 0.7], [(w + 0.5) / 2, 0, 0.3, d + 0.7]]) {
      const m = new THREE.Mesh(boxGeo(1, 1, 1), mat(pc)); m.scale.set(pw, 0.45, pd); m.position.set(px, 0.62, pz); m.castShadow = true; roofM.add(m);
    }
  } else {
    // shingle courses, an eave lip and a finial (children, so they hide with the roof)
    const dark = shadeHex(roof, 0.78), light = shadeHex(roof, 1.12);
    const band = (f, col, hgt) => { const m = new THREE.Mesh(hipRoofGeo(), mat(col)); m.scale.set((1 - f) * 1.035, hgt, (1 - f) * 1.035); m.position.y = -0.5 + f + hgt / 2; roofM.add(m); };
    if (opts.roofStyle === 'thatch') {   // thick straw: a deep overhanging fringe and soft layered bundles, a ridge of darker straw on top
      const sx = (w + 1.3) / Math.SQRT2, sz = (d + 1.3) / Math.SQRT2;
      const fr = new THREE.Mesh(hipRoofGeo(), mat(dark)); fr.scale.set(1.07, 0.16, 1.07); fr.position.y = -0.5 + 0.06; roofM.add(fr);
      for (const [f, hg, c] of [[0.18, 0.08, light], [0.4, 0.07, roof], [0.62, 0.06, light]]) band(f, c, hg);
      const cap = new THREE.Mesh(hipRoofGeo(), mat(shadeHex(roof, 0.6))); cap.scale.set(0.2, 0.14, 0.2); cap.position.y = 0.43; roofM.add(cap);
      void sx; void sz;
    } else {
      band(0, dark, 0.1); band(0.3, light, 0.05); band(0.52, dark, 0.045); band(0.74, light, 0.04);
      const fin = new THREE.Mesh(sphGeo(1, 6, 4), mat('#c8a030')); fin.scale.set(0.035, 0.05, 0.035); fin.position.y = 0.5; roofM.add(fin);
    }
  }
  roofM.castShadow = true;
  roofM.receiveShadow = true;
  const roofG = new THREE.Group();            // the roof and its dormers: one thing that lifts when you walk in
  roofG.add(roofM);
  if (!opts.flatRoof && rh >= 2.4 && Math.max(w, d) >= 7 && bhash(cx, cz, 31) < 0.75) {
    // a dormer window on the doorway side of the roof (sits on the roof slope at 45% of its height)
    const fx = door === 'e' ? 1 : door === 'w' ? -1 : 0, fz = door === 's' ? 1 : door === 'n' ? -1 : 0;
    const half = (fx ? w : d) / 2 + 0.65, t = half * 0.5, ry = y + h + rh * (1 - t / half);
    const dm = (geo, col, sx, sy, sz, px, py, pz) => { const m = new THREE.Mesh(geo, mat(col)); m.scale.set(sx, sy, sz); m.position.set(cx + fx * t + px, py, cz + fz * t + pz); m.castShadow = true; roofG.add(m); return m; };
    const wa = fx ? 1.1 : 1.5, wb = fx ? 1.5 : 1.1;
    dm(boxGeo(1, 1, 1), wall, wa, 1.2, wb, 0, ry + 0.15, 0);                                           // dormer body
    dm(boxGeo(1, 1, 1), '#ffd27a', fx ? 0.06 : 0.8, 0.6, fx ? 0.8 : 0.06, fx * (wa / 2 + 0.01), ry + 0.25, fz * (wb / 2 + 0.01));   // glowing pane
    dm(boxGeo(1, 1, 1), shadeHex(wall, 0.6), fx ? 0.12 : 1.0, 0.1, fx ? 1.0 : 0.12, fx * (wa / 2 + 0.02), ry + 0.58, fz * (wb / 2 + 0.02));   // lintel
    const cap = dm(hipRoofGeo(), roof, (Math.max(wa, wb) + 0.5) / Math.SQRT2 * (fx ? 1 : 1.1), 0.8, (Math.max(wa, wb) + 0.5) / Math.SQRT2 * (fx ? 1.1 : 1), 0, ry + 1.15, 0);
    void cap;
  }
  scene_.add(roofG);
  W.roofs.push({ mesh: roofG, x0, x1, z0, z1 });
  W.buildingsMap.push({ x0, z0, x1, z1, color: '#6e5440', y, door, cx, cz });
  occMark(cx, cz, Math.max(w, d) / 2 + 3);
  aoDecal(cx, cz, w / 2 + 1.6, d / 2 + 1.6, y);
  if (opts.chimney) {
    const cxp = opts.chimneyAt ? opts.chimneyAt[0] : x1 - 1.2, czp = opts.chimneyAt ? opts.chimneyAt[1] : z0 + 1.2, top = y + h + rh / 2 + 0.6 + (rh + 1.6) / 2;
    if (opts.smelter) W.smeltStack = { x: cxp, y: top + 0.35, z: czp };      // the furnace chimney: smoke rises here while smelting
    else (W.chimneys = W.chimneys || []).push([cxp, top + 0.4, czp]);        // houses: a thin curl of hearth smoke (ambient.js)
    B.box(0.8, rh + 1.6, 0.8, '#6a6a6a', cxp, y + h + rh / 2 + 0.6, czp);
    B.box(1.0, 0.18, 1.0, '#4a4a4a', cxp, top + 0.05, czp);
    B.box(0.6, 0.06, 0.6, '#1a1a1a', cxp, top + 0.16, czp);
    for (let i = 0; i < 3; i++) B.box(0.82, 0.07, 0.82, '#5a5a5a', cxp, y + h + rh / 2 + 0.6 - (rh + 1.6) / 2 + 0.9 + i * 0.8, czp);
  }
  return { x0, x1, z0, z1, y };
}
let scene_ = null;

function lantern(x, z, hgt = 2.6) {
  const y = heightAt(x, z);
  B.box(0.18, hgt, 0.18, '#2a2a2a', x, y + hgt / 2, z);
  B.box(0.5, 0.08, 0.5, '#2a2a2a', x, y + hgt + 0.02, z);
  B.box(0.34, 0.42, 0.34, '#ffcf6a', x, y + hgt + 0.28, z, 0, 'glow', 0);
  B.cone(0.32, 0.3, 4, '#2a2a2a', x, y + hgt + 0.62, z, Math.PI / 4);
  blockCircle(x, z, 0.3);
}

// ---- Castle -----------------------------------------------------------------
function buildCastle(scene) {
  scene_ = scene;
  const S = 26, wallH = 5.5, th = 1.6, gate = 3.5;
  const stone = '#8f8a80', stoneD = '#77726a';
  const y = 0.3;
  const wallSeg = (ax, az, bx, bz) => {
    const horiz = az === bz;
    const L = horiz ? Math.abs(bx - ax) : Math.abs(bz - az);
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    if (horiz) B.box(L, wallH, th, stone, mx, y + wallH / 2, mz, 0, 'solid', 0.05);
    else B.box(th, wallH, L, stone, mx, y + wallH / 2, mz, 0, 'solid', 0.05);
    // crenellations
    const n = Math.floor(L / 2);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
      B.box(horiz ? 0.9 : th + 0.1, 0.8, horiz ? th + 0.1 : 0.9, stoneD, px, y + wallH + 0.4, pz);
    }
    blockSeg(ax, az, bx, bz, th + 0.4);
    W.wallsMap.push([ax, az, bx, bz]);
  };
  // four sides with gates in the middle
  wallSeg(-S, -S, -gate, -S); wallSeg(gate, -S, S, -S);
  wallSeg(-S, S, -gate, S); wallSeg(gate, S, S, S);
  wallSeg(-S, -S, -S, -gate); wallSeg(-S, gate, -S, S);
  wallSeg(S, -S, S, -gate); wallSeg(S, gate, S, S);
  // gatehouses
  const gates = [[0, -S, true], [0, S, true], [-S, 0, false], [S, 0, false]];
  for (const [gx, gz, horiz] of gates) {
    for (const s of [-1, 1]) {
      const tx = horiz ? gx + s * (gate + 1.2) : gx, tz = horiz ? gz : gz + s * (gate + 1.2);
      B.cyl(1.8, 2.0, 7.5, 8, stone, tx, y + 3.75, tz);
      B.cone(2.3, 2.6, 8, '#4a5a7a', tx, y + 8.8, tz);
      blockCircle(tx, tz, 2.0);
    }
    if (horiz) B.box(gate * 2, 1.4, th + 0.2, stoneD, gx, y + 5.0, gz);
    else B.box(th + 0.2, 1.4, gate * 2, stoneD, gx, y + 5.0, gz);
  }
  // corner towers
  for (const [tx, tz] of [[-S, -S], [S, -S], [-S, S], [S, S]]) {
    B.cyl(3.2, 3.5, 9, 10, stone, tx, y + 4.5, tz);
    B.cyl(3.6, 3.6, 0.6, 10, stoneD, tx, y + 9.2, tz);
    B.cone(3.9, 4.2, 10, '#4a5a7a', tx, y + 11.6, tz);
    B.box(0.12, 2.2, 0.12, '#3a3a3a', tx, y + 14.6, tz);
    B.box(1.4, 0.8, 0.06, tx > 0 ? '#c0302a' : '#d4a017', tx + 0.7, y + 15.2, tz);
    blockCircle(tx, tz, 3.6);
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.4; B.box(0.3, 0.6, 0.3, '#ffcf6a', tx + Math.sin(a) * 3.3, y + 6, tz + Math.cos(a) * 3.3, 0, 'glow', 0); }
  }
  // Keep
  // The keep stands in the north-east corner, so the north gate opens straight onto a clear avenue to the fountain
  building(13.5, -17.5, 16, 10, 7, '#9a958a', '#3f4f70', 's', { floorY: y, roofH: 4, trim: '#6a655c', floor: '#6a6258' });
  B.box(1.2, 2.4, 0.1, '#a0302a', 9.5, y + 4.5, -12.25); B.box(1.2, 2.4, 0.1, '#a0302a', 17.5, y + 4.5, -12.25);
  // the keep's great tower rising from the back of the hall, and round towers on its back corners (like Lumbridge's keep)
  { const kx = 13.5, kz = -20.2;
    B.box(5, 15, 4.4, stone, kx, y + 7.5, kz, 0, 'solid', 0.05);
    for (let i = 0; i < 4; i++) { B.box(0.9, 0.8, 0.9, stoneD, kx - 2.05 + i * 1.37, y + 15.4, kz - 1.75); B.box(0.9, 0.8, 0.9, stoneD, kx - 2.05 + i * 1.37, y + 15.4, kz + 1.75); }
    for (const sx of [-1, 1]) B.box(0.9, 0.8, 0.9, stoneD, kx + sx * 2.05, y + 15.4, kz);
    for (const [wx, wz] of [[kx - 1, kz + 2.25], [kx + 1, kz + 2.25]]) { B.box(0.5, 1.1, 0.1, '#2a2a30', wx, y + 11.5, wz); B.box(0.4, 0.9, 0.06, '#ffcf6a', wx, y + 11.5, wz + 0.05, 0, 'glow', 0); }
    B.box(0.12, 3, 0.12, '#3a3a3a', kx, y + 17.3, kz); B.box(1.8, 1.0, 0.06, '#2e4a7a', kx + 0.9, y + 18.2, kz); B.box(0.6, 0.4, 0.07, '#d4a017', kx + 0.9, y + 18.2, kz);
    for (const tx of [6.2, 20.8]) { B.cyl(1.7, 1.9, 10, 10, stone, tx, y + 5, -22.2); B.cyl(2.0, 2.0, 0.5, 10, stoneD, tx, y + 10.2, -22.2); B.cone(2.2, 3.2, 10, '#3f4f70', tx, y + 12, -22.2); blockCircle(tx, -22.2, 1.9); } }
  // Kitchen
  building(-18, -8, 9, 8, 4, '#b8a888', '#7a3a2a', 'e', { floorY: y, chimney: true });
  // Fountain
  const fx = 0, fz = 4;
  B.cyl(3.1, 3.3, 0.7, 14, '#a8a49a', fx, y + 0.35, fz);
  B.cyl(0.5, 0.6, 2.2, 8, '#a8a49a', fx, y + 1.4, fz);
  B.cyl(1.2, 0.6, 0.4, 10, '#a8a49a', fx, y + 2.5, fz);
  const fw = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.8, 0.1, 18), makeWaterMaterial('#1d5d8c', '#5fb3d4', 'basin'));
  fw.position.set(fx, y + 0.86, fz);
  scene.add(fw);
  blockCircle(fx, fz, 3.3);
  // Running water: a falling sheet from the top bowl, an upward jet, expanding ripples and a foam ring
  const streakMat = (dir, alpha) => new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uDir: { value: dir }, uAlpha: { value: alpha } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime; uniform float uDir; uniform float uAlpha; varying vec2 vUv;
      void main() {
        float s = sin(vUv.x * 90.0 + sin(vUv.y * 7.0 + uTime * 2.3) * 0.9) * 0.5 + 0.5;
        float flow = fract(vUv.y * 3.0 + uTime * 1.25 * uDir);
        float a = smoothstep(0.25, 1.0, s) * (0.3 + 0.7 * flow);
        a *= smoothstep(0.0, 0.1, vUv.y) * smoothstep(0.0, 0.06, 1.0 - vUv.y);
        vec3 col = mix(vec3(0.55, 0.82, 1.0), vec3(1.0), flow * 0.65);
        gl_FragColor = vec4(col, a * uAlpha);
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const sheet = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.55, 1.55, 28, 1, true), streakMat(1, 0.85));
  sheet.position.set(fx, y + 1.74, fz); sheet.renderOrder = 3; scene.add(sheet);
  const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.3, 1.5, 12, 1, true), streakMat(-1, 0.8));
  jet.position.set(fx, y + 3.4, fz); jet.renderOrder = 3; scene.add(jet);
  const ripples = [];
  for (let i = 0; i < 3; i++) {
    const rg = new THREE.Mesh(new THREE.RingGeometry(0.92, 1.0, 40), new THREE.MeshBasicMaterial({ color: 0xe8f6ff, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }));
    rg.rotation.x = -Math.PI / 2; rg.position.set(fx, y + 0.92, fz); rg.renderOrder = 3; scene.add(rg); ripples.push(rg);
  }
  const foam = new THREE.Mesh(new THREE.RingGeometry(1.35, 1.75, 36), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
  foam.rotation.x = -Math.PI / 2; foam.position.set(fx, y + 0.93, fz); foam.renderOrder = 3; scene.add(foam);
  W.fountain = { x: fx, y: y + 2.7, z: fz, base: y, sheet, jet, ripples, foam };
  // Bank booth
  const bx = -16, bz = 8;
  B.box(1.6, 1.15, 6, '#6a4a2a', bx, y + 0.58, bz);
  B.box(1.8, 0.1, 6.2, '#8a6a3a', bx, y + 1.2, bz);
  for (const s of [-1, 1]) B.box(0.25, 3.2, 0.25, '#4e3420', bx - 0.6, y + 1.6, bz + s * 2.9);
  B.box(2.6, 0.2, 6.8, '#2e4a7a', bx - 0.6, y + 3.25, bz);
  B.box(0.1, 0.8, 3, '#d4a017', bx + 0.75, y + 2.6, bz, 0, 'glow', 0);
  blockRect(bx - 1, bz - 3, bx + 0.6, bz + 3);
  registerEntity({
    kind: 'object', name: 'Bank booth', pos: new THREE.Vector3(bx + 0.8, y, bz), radius: 1.2, hitR: 1.6, height: 2.2, range: 2.4,
    options: () => [
      { label: 'Bank', target: 'Bank booth', color: '#00ffff', fn: () => openBank() },
      { label: 'Trading Post', target: 'Bank booth', color: '#00ffff', fn: () => openShop('tradingpost') },
      { label: 'Examine', target: 'Bank booth', color: '#00ffff', instant: true, fn: () => log('A secure place to store your items, and trade them at fair prices.') },
    ],
  });
  // General store stall
  const sx = 16, sz = 8;
  B.box(1.6, 1.15, 6, '#7a5a32', sx, y + 0.58, sz);
  B.box(1.8, 0.1, 6.2, '#9a7a4a', sx, y + 1.2, sz);
  for (const s of [-1, 1]) B.box(0.25, 3.2, 0.25, '#4e3420', sx + 0.6, y + 1.6, sz + s * 2.9);
  for (let i = 0; i < 6; i++) B.box(2.6, 0.2, 1.1, i % 2 ? '#e8e0d0' : '#b03030', sx + 0.6, y + 3.25, sz - 2.75 + i * 1.1);
  for (let i = 0; i < 5; i++) B.box(0.4, 0.3, 0.4, ['#c0702a', '#8a8a8a', '#3a8ae8', '#d0b040', '#6a4a2a'][i], sx, y + 1.4, sz - 2 + i);
  blockRect(sx - 0.6, sz - 3, sx + 1, sz + 3);
  // Quest board
  const qx = -6, qz = 16;
  B.box(0.2, 2.6, 0.2, '#4e3420', qx - 1.2, y + 1.3, qz); B.box(0.2, 2.6, 0.2, '#4e3420', qx + 1.2, y + 1.3, qz);
  B.box(2.8, 1.6, 0.15, '#7a5a32', qx, y + 1.9, qz);
  for (let i = 0; i < 4; i++) B.box(0.55, 0.65, 0.05, '#efe2bf', qx - 0.95 + i * 0.63, y + 1.9 + (i % 2) * 0.15, qz + 0.1, 0, 'solid', 0.08);
  B.boxR(3.2, 0.12, 0.6, '#5e3e22', qx, y + 2.85, qz, 0.4, 0, 0);
  blockRect(qx - 1.3, qz - 0.2, qx + 1.3, qz + 0.2);
  registerEntity({
    kind: 'object', name: 'Quest Board', pos: new THREE.Vector3(qx, y, qz + 0.6), radius: 1.0, hitR: 1.5, height: 2.6, range: 2.4,
    options: () => [
      { label: 'Read', target: 'Quest Board', color: '#00ffff', fn: () => openQuestBoard() },
      { label: 'Examine', target: 'Quest Board', color: '#00ffff', instant: true, fn: () => log('Notices from folk who need help.') },
    ],
  });
  // Seer tent
  B.cone(2.4, 3.2, 6, '#6a3a8a', -10, y + 1.6, -4);
  B.box(0.1, 0.8, 0.1, '#d4a017', -10, y + 3.4, -4);
  blockCircle(-10, -4, 2.2);
  // Training yard: a low rail fence round packed earth, open towards the fountain
  { const x0 = 12.5, x1 = 21.5, z0 = 11, z1 = 19.5;
    for (const [ax, az, bx2, bz2] of [[x0, z1, x1, z1], [x1, z0, x1, z1], [x0 + 3.5, z0, x1, z0]]) {
      const L = Math.hypot(bx2 - ax, bz2 - az), n = Math.ceil(L / 1.8);
      for (let i = 0; i <= n; i++) { const px = ax + (bx2 - ax) * i / n, pz = az + (bz2 - az) * i / n; B.box(0.16, 1.0, 0.16, '#6b4a2a', px, y + 0.5, pz); }
      const horiz = az === bz2, mx = (ax + bx2) / 2, mz = (az + bz2) / 2;
      B.box(horiz ? L : 0.08, 0.1, horiz ? 0.08 : L, '#7a5a34', mx, y + 0.8, mz); B.box(horiz ? L : 0.08, 0.1, horiz ? 0.08 : L, '#7a5a34', mx, y + 0.45, mz);
      blockSeg(ax, az, bx2, bz2, 0.3);
    }
    B.box(1.2, 0.5, 0.5, '#7a5a34', 20.6, y + 0.25, 12.2); B.box(0.12, 1.2, 0.12, '#8a8a8a', 20.4, y + 0.9, 12.2); B.box(0.12, 1.2, 0.12, '#8a8a8a', 20.8, y + 0.9, 12.2);   // weapon rack
  }
  // Training dummies: a row of three straw men facing the yard's open side (towards the fountain), so you see them front-on
  for (const [dx, dz] of [[17.5, 13.2], [17.5, 15.4], [17.5, 17.6]]) {
    B.box(0.2, 1.8, 0.2, '#6b4a2a', dx, y + 0.9, dz);                                   // post
    B.box(0.42, 0.9, 0.7, '#c8b080', dx, y + 1.5, dz);                                  // straw body (broad side to the west)
    B.box(0.16, 0.16, 1.5, '#6b4a2a', dx, y + 1.75, dz);                                // arms out to the sides
    for (const s2 of [-1, 1]) B.box(0.26, 0.26, 0.26, '#c8b080', dx, y + 1.75, dz + s2 * 0.82);   // straw hands
    B.box(0.38, 0.4, 0.38, '#c8b080', dx, y + 2.18, dz);                                // head
    B.box(0.04, 0.34, 0.34, '#b03030', dx - 0.22, y + 1.55, dz);                        // painted target on the chest
    B.box(0.05, 0.16, 0.16, '#f0e8d0', dx - 0.24, y + 1.55, dz);
    B.box(0.04, 0.06, 0.2, '#3a2a1a', dx - 0.2, y + 2.12, dz);                          // a stitched face
    B.box(0.5, 0.12, 0.5, '#5e3e22', dx, y + 0.06, dz);                                 // foot block
    blockCircle(dx, dz, 0.4);
  }
  // Lanterns, banners, planters
  for (const [lx, lz] of [[-8, -2], [8, -2], [-8, 10], [8, 10], [-20, 20], [20, 20], [-20, -20], [20, -20], [4, 24], [-4, 24]]) lantern(lx, lz);
  for (const [px, pz] of [[-22, 14], [22, -14], [-12, 22], [12, 22]]) {
    B.box(1.6, 0.6, 1.6, '#7a7266', px, y + 0.3, pz);
    for (let k = 0; k < 5; k++) B.blob(0.35, ['#d03050', '#f0d040', '#a050d0', '#f08030'][k % 4], px + rr(-0.5, 0.5), y + 0.75, pz + rr(-0.5, 0.5));
    blockCircle(px, pz, 0.8);
  }
  // Castle light at night
  addPointLight(0, y + 5, 4, '#ffd8a0', 0.0, 26, 'night');
  addPointLight(fx, y + 2, fz, '#7fd0ff', 0.0, 9, 'night');

  // NPCs
  addNPC('banker', 'Banker Osric', -17.6, 8, { tunic: '#2e4a7a', legs: '#2a2a2a', hair: '#d0d0d0' }, { wander: 0, extra: [{ label: 'Bank', fn: () => openBank() }, { label: 'Trade', fn: () => openShop('tradingpost') }], face: Math.PI / 2 });
  addNPC('shopkeeper', 'Shopkeeper Edda', 17.8, 8, { tunic: '#8a3a2a', legs: '#4a3a28', hair: '#a0602a' }, { wander: 0, extra: [{ label: 'Trade', fn: () => openShop('general') }], face: -Math.PI / 2 });
  addNPC('reyna', 'Captain Reyna', 11, 15, { tunic: '#8a1a1a', legs: '#3a3a3a', hair: '#1a1a1a', gear: { body: 'steel_platebody', legs: 'steel_platelegs', weapon: 'steel_sword', shield: 'steel_kiteshield', cape: 'adventurer_cape' }, capeColor: '#8a1a1a' }, { wander: 2, extra: [{ label: 'Trade', fn: () => openShop('armoury') }] });
  addNPC('seer', 'Seer Mirela', -7.5, -3, { tunic: '#5a2a7a', legs: '#3a1a4a', hair: '#e8e8e8', gear: { head: 'wizard_hat' } }, { wander: 1.2 });
  addNPC('cook', 'Cook Hestia', -19, -7, { tunic: '#f0f0f0', legs: '#6a6a6a', hair: '#8a4a1a' }, { wander: 1.5 });
  addNPC('tutor_tip', 'Lumhaven Guide', 3, 21, { tunic: '#2a7a3a', legs: '#4a3a28', hair: '#d4a017' }, { wander: 2 });
  addNPC('guard', 'Castle Guard', 6, 29.5, { tunic: '#2e4a7a', legs: '#2a2a2a', gear: { head: 'iron_med_helm', body: 'iron_platebody', legs: 'iron_platelegs', weapon: 'iron_sword', shield: 'iron_kiteshield' } }, { wander: 1 });
  addNPC('guard', 'Castle Guard', -29.5, -6, { tunic: '#2e4a7a', legs: '#2a2a2a', gear: { head: 'iron_med_helm', body: 'iron_platebody', legs: 'iron_platelegs', weapon: 'iron_sword', shield: 'iron_kiteshield' } }, { wander: 1 });
  addNPC('guard', 'Castle Guard', 29.5, 6, { tunic: '#2e4a7a', legs: '#2a2a2a', gear: { head: 'iron_med_helm', body: 'iron_platebody', legs: 'iron_platelegs', weapon: 'iron_sword', shield: 'iron_kiteshield' } }, { wander: 1 });

  // Kitchen range
  const rx = -20.5, rz = -10.5;
  B.box(2.2, 1.0, 1.1, '#3a3a3a', rx, y + 0.5, rz);
  B.box(1.6, 0.35, 0.05, '#ff7a20', rx, y + 0.45, rz + 0.57, 0, 'lava', 0);
  B.box(0.5, 1.8, 0.5, '#4a4a4a', rx - 0.7, y + 1.9, rz - 0.2);
  blockRect(rx - 1.1, rz - 0.55, rx + 1.1, rz + 0.55);
  addFireEntity(rx, rz + 0.6, true);
}

// ---- Chapel & graveyard --------------------------------------------------------
const hasSkull = () => (G.inventory || []).some((s) => s && s.id === 'ancestral_skull');
function buildChapel(scene) {
  const cx = 34, cz = 52;
  const b = building(cx, cz, 12, 14, 6, '#c8c0b0', '#5a4a6a', 'w', { roofH: 4.5, floor: '#9a9488' }); // (door on the west: the bell tower stands in front of the north wall)
  B.box(3, 9, 3, '#c8c0b0', cx, b.y + 4.5, b.z0 + 1.5);
  B.cone(2.4, 3.5, 4, '#5a4a6a', cx, b.y + 10.7, b.z0 + 1.5, Math.PI / 4);
  B.box(0.2, 1.4, 0.2, '#d4a017', cx, b.y + 13.0, b.z0 + 1.5); B.box(0.8, 0.2, 0.2, '#d4a017', cx, b.y + 13.2, b.z0 + 1.5);
  blockRect(cx - 1.5, b.z0, cx + 1.5, b.z0 + 3);
  // Altar
  const ax = cx, az = cz + 4.5;
  B.box(3, 1.1, 1.3, '#d8d4cc', ax, b.y + 0.55, az);
  B.box(3.1, 0.06, 1.4, '#f0f0f0', ax, b.y + 1.13, az);
  B.box(0.12, 0.5, 0.12, '#fff8e0', ax - 1.1, b.y + 1.4, az, 0, 'glow', 0);
  B.box(0.12, 0.5, 0.12, '#fff8e0', ax + 1.1, b.y + 1.4, az, 0, 'glow', 0);
  B.box(0.15, 0.9, 0.15, '#d4a017', ax, b.y + 1.6, az); B.box(0.6, 0.15, 0.15, '#d4a017', ax, b.y + 1.8, az);
  blockRect(ax - 1.5, az - 0.6, ax + 1.5, az + 0.6);
  registerEntity({
    kind: 'object', name: 'Altar', pos: new THREE.Vector3(ax, b.y, az - 1.1), radius: 1.2, hitR: 1.6, height: 1.8, range: 2.2,
    options: () => [
      { label: 'Pray-at', target: 'Altar', color: '#00ffff', fn: () => prayAtAltar() },
      { label: 'Examine', target: 'Altar', color: '#00ffff', instant: true, fn: () => log('An altar to Saradin. Praying here restores prayer points.') },
    ],
  });
  for (let i = 0; i < 4; i++) { B.box(2.2, 0.5, 0.5, '#7a5a32', cx - 2.2, b.y + 0.25, cz - 3 + i * 1.6); B.box(2.2, 0.5, 0.5, '#7a5a32', cx + 2.2, b.y + 0.25, cz - 3 + i * 1.6); }
  addNPC('aldous', 'Father Aldous', cx, cz + 2.6, { tunic: '#f0f0f0', legs: '#f0f0f0', hair: '#c0c0c0' }, { wander: 1.5 });

  // Graveyard
  // (right behind the chapel, to the east, like a churchyard: a path runs from the chapel door round the north side of the chapel to its gate)
  const gx0 = 44, gx1 = 60, gz0 = 44, gz1 = 61, gmx = (gx0 + gx1) / 2, gate = 52.5;
  fence(gx0, gz0, gx1, gz0, '#3a3a3a');
  fence(gx0, gz1, gx1, gz1, '#3a3a3a');
  fence(gx0, gz0, gx0, gz1, '#3a3a3a', { gapAt: gate });             // the gate faces the back of the chapel
  fence(gx1, gz0, gx1, gz1, '#3a3a3a');
  addRoadSegment(26.5, 51, 26.5, 42); addRoadSegment(26.5, 42, 42, 42); addRoadSegment(42, 42, 42, gate); addRoadSegment(42, gate, gx0 + 1.5, gate);   // chapel door -> along the north wall -> behind the chapel -> the gate
  addFlatZone(gmx, (gz0 + gz1) / 2, 15, heightAt(gmx, (gz0 + gz1) / 2));
  for (let i = 0; i < 12; i++) {
    const tx = gx0 + 2 + (i % 4) * 3.9 + rr(-0.3, 0.3), tz = gz0 + 6.5 + Math.floor(i / 4) * 4.0;
    if (Math.abs(tx - gmx) < 1.6) continue;                              // keep the middle aisle clear
    const ty = heightAt(tx, tz);
    if (rng() < 0.5) { B.box(0.9, 1.1, 0.25, '#8a8a88', tx, ty + 0.55, tz, rr(-0.15, 0.15)); B.cyl(0.45, 0.45, 0.25, 8, '#8a8a88', tx, ty + 1.1, tz); }
    else { B.box(0.2, 1.4, 0.2, '#7a7a78', tx, ty + 0.7, tz); B.box(0.8, 0.2, 0.2, '#7a7a78', tx, ty + 1.0, tz); }
    B.box(0.9, 0.08, 1.8, '#4a3a28', tx, ty + 0.04, tz + 1.1);
    blockCircle(tx, tz, 0.4);
  }
  const ox = gmx, oz = gz0 + 2.6;
  const oy = heightAt(ox, oz);
  // a proper coffin: a stone plinth, a body that narrows from the shoulders to the feet, a lid with a cross, and a candle at each end
  B.box(1.7, 0.16, 3.0, '#6a6a68', ox, oy + 0.08, oz);
  B.box(1.1, 0.5, 1.2, '#4a2e1a', ox, oy + 0.41, oz + 0.7); B.box(0.8, 0.5, 1.0, '#4a2e1a', ox, oy + 0.41, oz - 0.35); B.box(0.55, 0.5, 0.7, '#4a2e1a', ox, oy + 0.41, oz - 1.05);
  B.box(1.2, 0.1, 1.3, '#6b4a2a', ox, oy + 0.7, oz + 0.7); B.box(0.9, 0.1, 1.1, '#6b4a2a', ox, oy + 0.7, oz - 0.35); B.box(0.65, 0.1, 0.8, '#6b4a2a', ox, oy + 0.7, oz - 1.05);
  B.box(0.09, 0.04, 1.1, '#c8b070', ox, oy + 0.77, oz + 0.05); B.box(0.5, 0.04, 0.09, '#c8b070', ox, oy + 0.77, oz + 0.35);
  for (const cz of [oz - 1.45, oz + 1.45]) { B.cyl(0.07, 0.07, 0.4, 6, '#e8e0c8', ox, oy + 0.36, cz); B.box(0.1, 0.12, 0.1, '#ffb050', ox, oy + 0.62, cz, 0, 'glow', 0); }
  blockRect(ox - 0.7, oz - 1.5, ox + 0.7, oz + 1.5);
  registerEntity({
    kind: 'object', name: 'Coffin', pos: new THREE.Vector3(ox, oy, oz), radius: 1.0, hitR: 1.4, height: 1.2, range: 2.4,
    options: () => [
      { label: hasSkull() ? 'Return-skull' : 'Search', target: 'Coffin', color: '#00ffff', fn: () => coffinAction() },
      { label: 'Examine', target: 'Coffin', color: '#00ffff', instant: true, fn: () => log('An old wooden coffin.') },
    ],
  });
  addNPC('ghost', 'Restless spirit', gmx - 2, gz0 + 4, { build: 'ghost', tunic: '#bfe8ff', legs: '#bfe8ff', skin: '#d8f4ff', hair: null }, { wander: 1.2, anim: 'float' });
}

export const WHEAT_FIELDS = [];   // [x0, z0, x1, z1]: golden ground under each wheat field
/** A fenced wheat field: rows of wheat tufts, a few spots to pick from, and a gate in the middle of the north and south sides. */
function wheatField(x0, z0, x1, z1) {
  WHEAT_FIELDS.push([x0, z0, x1, z1]);
  const cx = (x0 + x1) / 2;
  fence(x0 - 0.8, z0 - 0.8, x1 + 0.8, z0 - 0.8, '#7a5a32', { gapAt: cx }); fence(x0 - 0.8, z1 + 0.8, x1 + 0.8, z1 + 0.8, '#7a5a32', { gapAt: cx });
  fence(x0 - 0.8, z0 - 0.8, x0 - 0.8, z1 + 0.8); fence(x1 + 0.8, z0 - 0.8, x1 + 0.8, z1 + 0.8);
  for (let x = x0 + 0.6; x < x1; x += 1.1) {
    if (Math.abs(x - cx) < 1.1) continue;                         // a footpath down the middle, gate to gate
    for (let z = z0 + 0.5; z < z1; z += 0.9) {
      const jx = x + rr(-0.2, 0.2), jz = z + rr(-0.2, 0.2), y = heightAt(jx, jz), h = rr(0.85, 1.15);
      B.box(0.26, h, 0.1, '#c9a94e', jx, y + h / 2, jz, rr(0, 3), 'solid', 0.12);
      B.box(0.2, 0.24, 0.14, '#e0c060', jx, y + h + 0.05, jz, rr(0, 3), 'solid', 0.1);
    }
  }
  for (let i = 0; i < 10; i++) {
    const wx = x0 + 2 + ((i * 7.3) % (x1 - x0 - 4)), wz = z0 + 2 + ((i * 5.9) % (z1 - z0 - 4));
    registerEntity({
      kind: 'object', name: 'Wheat', pos: new THREE.Vector3(wx, heightAt(wx, wz), wz), radius: 0.8, hitR: 1.6, height: 1.2, range: 2.0,
      options: () => [
        { label: 'Pick', target: 'Wheat', color: '#00ffff', fn: () => farmAction('wheat') },
        { label: 'Examine', target: 'Wheat', color: '#00ffff', instant: true, fn: () => log('Ripe wheat, ready for the millstone.') },
      ],
    });
  }
}
function drawFence(x0, z0, x1, z1, color = '#7a5a32', opts = {}) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.max(1, Math.round(len / 2));
  const ang = Math.atan2(x1 - x0, z1 - z0);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
    if (opts.gapAt !== undefined && Math.abs((z0 === z1 ? x : z) - opts.gapAt) < 1.6) continue;
    if (roadDist(x, z) < 2.5) continue;                                   // a fence never stands on a trail: leave it open
    const y = heightAt(x, z);
    B.box(0.18, 1.2, 0.18, color, x, y + 0.6, z);
    if (i < n) {
      const xm = x0 + (x1 - x0) * (t + 0.5 / n), zm = z0 + (z1 - z0) * (t + 0.5 / n);
      if (opts.gapAt !== undefined && Math.abs((z0 === z1 ? xm : zm) - opts.gapAt) < 1.6) continue;
      if (roadDist(xm, zm) < 2.5) continue;
      const ym = heightAt(xm, zm);
      B.boxR(0.08, 0.12, len / n, color, xm, ym + 0.85, zm, 0, ang, 0);
      B.boxR(0.08, 0.12, len / n, color, xm, ym + 0.45, zm, 0, ang, 0);
    }
  }
  // block, leaving the gap open
  const steps = Math.ceil(len / 0.35);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
    if (opts.gapAt !== undefined && Math.abs((z0 === z1 ? x : z) - opts.gapAt) < 1.6) continue;
    if (roadDist(x, z) < 2.5) continue;
    blockCircle(x, z, 0.45);
  }
}
let fenceQueue = [];      // fences are drawn LAST, once every trail exists, so none ever stands across a trail
let fencesDeferred = true;
function fence(...args) { if (fencesDeferred) fenceQueue.push(args); else drawFence(...args); }
/** Draws every queued fence (with openings wherever a trail crosses). Called once the world's trails are all laid. */
function flushFences() { fencesDeferred = false; const q = fenceQueue; fenceQueue = []; for (const a of q) drawFence(...a); }
/** After all ground levelling is done: put every tree and rock back on the final ground (they were placed on the old height). */
function settleScenery() {
  for (const t of W.trees) {
    if (t.removed || !t.group) continue;
    const y = heightAt(t.pos.x, t.pos.z), dy = y - t.group.position.y;
    if (Math.abs(dy) < 0.01) continue;
    t.group.position.y = y; t.pos.y = y; t.group.updateMatrixWorld(true);
    if (t.ao) t.ao.position.y += dy;
  }
  for (const r of W.rocks) {
    if (!r.group) continue;
    const y = groundY(r.pos.x, r.pos.z), dy = y - r.group.position.y;      // groundY, so rocks on the Deep Mine floor and other decks stay on it
    if (Math.abs(dy) < 0.01) continue;
    r.group.position.y = y; r.pos.y = y; r.group.updateMatrixWorld(true);
  }
}

// ---- Farm -----------------------------------------------------------------------
function buildFarm(scene) {
  // Chicken coop
  fence(-46, 16, -34, 16); fence(-46, 28, -34, 28); fence(-46, 16, -46, 28, '#7a5a32', { gapAt: 22 }); fence(-34, 16, -34, 28, '#7a5a32', { gapAt: 22 });
  const hy = heightAt(-43, 26);
  B.box(3, 1.6, 2, '#a0603a', -43, hy + 0.8, 26.5);
  B.cone(2.3, 1.2, 4, '#7a3a2a', -43, hy + 2.2, 26.5, Math.PI / 4);
  B.cyl(0.7, 0.5, 0.3, 8, '#c8a84a', -40, hy + 0.15, 26.2);
  for (let i = 0; i < 3; i++) B.add(sphGeo(0.12, 5, 4), '#f4ecd8', -40 + rr(-0.3, 0.3), hy + 0.35, 26.2 + rr(-0.3, 0.3), 0, 0, 0, 1, 1.3, 1);
  blockRect(-44.5, 25.5, -41.5, 27.5);
  registerEntity({
    kind: 'object', name: 'Hen nest', pos: new THREE.Vector3(-40, hy, 26.2), radius: 0.6, hitR: 1.0, height: 0.8, range: 1.8,
    options: () => [
      { label: 'Take-egg', target: 'Hen nest', color: '#00ffff', fn: () => farmAction('nest') },
      { label: 'Examine', target: 'Hen nest', color: '#00ffff', instant: true, fn: () => log('Hens lay their eggs here.') },
    ],
  });
  // Cow pen
  fence(-74, 34, -52, 34, '#7a5a32', { gapAt: -63 }); fence(-74, 52, -52, 52, '#7a5a32', { gapAt: -63 }); fence(-74, 34, -74, 52); fence(-52, 34, -52, 52);
  B.box(2.4, 0.5, 0.9, '#6a5a3a', -70, heightAt(-70, 49) + 0.25, 49);
  blockRect(-71.2, 48.5, -68.8, 49.5);
  // The dairy pen: only milking cows live here (the cows you fight are out in the big cow fields)
  for (const [dx, dz, nm, col] of [[-58, 46, 'Bessie', '#e8d8c0'], [-68, 40, 'Daisy', '#f0e8d8'], [-64, 48, 'Buttercup', '#d8c0a0'], [-57, 38, 'Clover', '#ece0cc']])
    addNPC('dairycow', 'Dairy cow', dx, dz, null, { creature: 'cow', creatureColor: col, wander: 3, extra: [{ label: 'Milk', fn: () => farmAction('milk') }], noTalk: true, examine: `${nm} looks happy to be milked.` });
  { const sy = heightAt(-70.5, 48.5);                                             // milking stool, pails and a churn in the corner
    B.cyl(0.32, 0.32, 0.08, 8, '#7a5530', -70.5, sy + 0.45, 48.5); for (const [lx, lz] of [[-0.18, -0.18], [0.18, -0.18], [0, 0.2]]) B.box(0.06, 0.45, 0.06, '#5e3e22', -70.5 + lx, sy + 0.22, 48.5 + lz);
    for (const [px, pz] of [[-69.4, 49.6], [-71.8, 47.4]]) { B.cyl(0.24, 0.2, 0.36, 8, '#9a9a9a', px, heightAt(px, pz) + 0.18, pz); B.cyl(0.2, 0.2, 0.02, 8, '#f4f0e8', px, heightAt(px, pz) + 0.35, pz); }
    B.cyl(0.34, 0.4, 1.0, 8, '#8a6a42', -72.2, sy + 0.5, 49.8); B.box(0.1, 0.5, 0.1, '#5e3e22', -72.2, sy + 1.2, 49.8);
    blockCircle(-72.2, 49.8, 0.5); }
  MAP_LABELS.push({ name: 'Dairy pen', x: -63, z: 31.5, t: 'lm', min: 1.4 });
  // Wheat field
  for (let i = 0; i < 360; i++) {
    const x = rr(-82.5, -67.5), z = rr(12.5, 27.5);
    const y = heightAt(x, z);
    B.box(0.07, rr(0.8, 1.1), 0.07, '#c9a94e', x, y + 0.45, z, 0, 'solid', 0.15);
    B.box(0.12, 0.22, 0.12, '#e0c060', x, y + 1.0, z, 0, 'solid', 0.1);
  }
  for (const [wx, wz] of [[-79, 16], [-75, 23], [-70, 18]]) {
    registerEntity({
      kind: 'object', name: 'Wheat', pos: new THREE.Vector3(wx, heightAt(wx, wz), wz), radius: 0.8, hitR: 1.6, height: 1.2, range: 2.0,
      options: () => [
        { label: 'Pick', target: 'Wheat', color: '#00ffff', fn: () => farmAction('wheat') },
        { label: 'Examine', target: 'Wheat', color: '#00ffff', instant: true, fn: () => log('Ripe wheat, ready for the millstone.') },
      ],
    });
  }
  // Millstone shelter
  const mx = -56, mz = 14, my = heightAt(mx, mz);
  B.cyl(1.4, 1.4, 0.5, 10, '#9a968a', mx, my + 0.6, mz);
  B.cyl(1.5, 1.6, 0.4, 10, '#7a766a', mx, my + 0.2, mz);
  B.box(0.15, 1.2, 0.15, '#6b4a2a', mx, my + 1.3, mz);
  for (const [px, pz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) B.box(0.25, 3, 0.25, '#5e3e22', mx + px, my + 1.5, mz + pz);
  B.cone(3.3, 1.5, 4, '#7a3a2a', mx, my + 3.7, mz, Math.PI / 4);
  blockCircle(mx, mz, 1.6);
  registerEntity({
    kind: 'object', name: 'Millstone', pos: new THREE.Vector3(mx, my, mz), radius: 1.5, hitR: 1.8, height: 1.5, range: 2.6,
    options: () => [
      { label: 'Grind', target: 'Millstone', color: '#00ffff', fn: () => farmAction('mill') },
      { label: 'Examine', target: 'Millstone', color: '#00ffff', instant: true, fn: () => log('Grinds wheat into flour.') },
    ],
  });
  addWorldLabel('Millstone', mx, my + 2.1, mz);
  building(-40, 44, 8, 7, 3.5, '#d8c8a0', '#7a3a2a', 'w', { chimney: true });
  for (let i = 0; i < 6; i++) B.box(0.6, 0.6, 0.6, '#c8a84a', -48 + (i % 3) * 0.7, heightAt(-48, 38) + 0.3 + Math.floor(i / 3) * 0.6, 38);
  addNPC('farmer', 'Farmer Giles', -48, 30, { tunic: '#6a8a3a', legs: '#4a5a8a', hair: '#8a6a3a', beard: '#8a6a3a' }, { wander: 3 });
  ENEMY_SPAWNS.push(...[[-42, 19], [-38, 24], [-44, 22], [-37, 18], [-40, 21], [-43, 17]].map(([x, z]) => ({ type: 'chicken', x, z })));
  // (no fighting cows in the dairy pen)
}

// ---- River side: fishing spots, fire, fisherman -------------------------------------
function buildRiverside() {
  const spots = [['net', 26], ['net', 33], ['bait', -10], ['bait', -19], ['cage', 54], ['cage', 63]];
  for (const [kind, z] of spots) addFishSpot(kind, riverX(z) - 6, z);
  // East bank harpoon/cage spot too
  addFishSpot('cage', riverX(84) + 6, 84);
  addFishSpot('net', riverX(-70) - 6, -70);
  // more spots all the way down the river (each one is only placed where there is open water within easy reach of the bank)
  { const kinds = ['net', 'bait', 'net', 'bait', 'cage']; let k = 0; const keepRng = rng; rng = mulberry32(4242);   // own random stream: the rest of the world is generated exactly as before
    for (const z of [-290, -250, -215, -180, -145, -110, -45, 105, 135, 165, 195, 225, 255]) {
      let placed = false;
      for (const off of [-4, -3, -5, 4, 3, 5, -2, 2]) { const x = riverX(z) + off, wl = waterLevelAt(x, z); if (wl !== null && heightAt(x, z) < wl - 0.35) { addFishSpot(kinds[k++ % kinds.length], x, z); placed = true; break; } }
      if (!placed) continue;
    }
    rng = keepRng; }
  const fx = riverX(17) - 14, fz = 17;
  addFireEntity(fx, fz, false);
  addNPC('fisher', 'Old Pike', riverX(22) - 12.5, 24.5, { tunic: '#3a5a7a', legs: '#4a3a28', hair: '#d0d0d0', beard: '#d0d0d0' }, { wander: 1.5 });
  addPointLight(fx, heightAt(fx, fz) + 1.5, fz, '#ff9a40', 1.2, 14, 'fire');
}

function addFishSpot(kind, x, z, y = WATER_LEVEL) {
  const g = new THREE.Group();
  g.position.set(x, y + 0.06, z);
  if (kind === 'ice') {
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.85, 14), new THREE.MeshBasicMaterial({ color: 0x1a3a5a }));
    hole.rotation.x = -Math.PI / 2;
    hole.position.y = -0.03;
    g.add(hole);
  }
  const rings = [];
  for (let i = 0; i < 2; i++) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.5, 18), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    g.add(ring);
    rings.push(ring);
  }
  const glow = new THREE.Mesh(new THREE.CircleGeometry(0.9, 16), new THREE.MeshBasicMaterial({ color: kind === 'cage' ? 0x9ad0ff : 0xbff0ff, transparent: true, opacity: 0.25, depthWrite: false }));
  glow.rotation.x = -Math.PI / 2;
  g.add(glow);
  scene_.add(g);
  const opts = {
    net: [['Net', 'net']],
    bait: [['Bait', 'bait']],
    cage: [['Cage', 'cage'], ['Harpoon', 'harpoon']],
    deep: [['Harpoon', 'shark'], ['Cage', 'cage']],
    ice: [['Net', 'net'], ['Bait', 'bait']],
  }[kind];
  const ent = {
    kind: 'fishspot', spotType: kind, name: kind === 'ice' ? 'Ice hole' : 'Fishing spot', pos: new THREE.Vector3(x, y, z), radius: 0.9, hitR: 1.8, height: 1.2, range: 5.2,
    group: g, rings, glow, phase: rng() * 5, minimap: '#59c6ff', home: { x, z }, side: Math.sign(x - riverX(z)) || -1, onRiver: Math.abs(x - riverX(z)) < 14 && kind !== 'ice' && kind !== 'deep',
    options: () => [
      ...opts.map(([label, method]) => ({ label, target: 'Fishing spot', color: '#00ffff', fn: () => startFish(ent, method) })),
      { label: 'Examine', target: 'Fishing spot', color: '#00ffff', instant: true, fn: () => log(kind === 'deep' ? 'Sharks circle in the deep water. (Harpoon — level 76)' : kind === 'ice' ? 'A hole in the ice. Fish gather below. (Net 1 / Bait 20)' : kind === 'net' ? 'Small fish are swimming here. (Net — level 1)' : kind === 'bait' ? 'Trout and salmon jump here. (Bait — level 20+)' : 'Lobsters and swordfish lurk here. (Cage 40 / Harpoon 50)') },
    ],
  };
  registerEntity(ent);
  W.spots.push(ent);
}

function addFireEntity(x, z, isRange) {
  const y = heightAt(x, z);
  if (!isRange) {
    for (let i = 0; i < 4; i++) B.boxR(0.18, 0.18, 1.1, '#5e3e22', x, y + 0.12, z, 0, i * Math.PI / 4, 0);
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; B.blob(0.22, '#6a6a6a', x + Math.sin(a) * 0.8, y + 0.1, z + Math.cos(a) * 0.8); }
    const flames = [];
    const fm = new THREE.MeshBasicMaterial({ color: 0xff8a20, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    const fm2 = new THREE.MeshBasicMaterial({ color: 0xffe060, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 3; i++) {
      const f = new THREE.Mesh(coneGeo(0.32 - i * 0.07, 0.9 - i * 0.15, 5), i === 2 ? fm2 : fm);
      f.position.set(x + (i - 1) * 0.12, y + 0.55, z + (i % 2) * 0.1);
      scene_.add(f);
      flames.push(f);
    }
    W.flames.push({ flames, x, y, z, phase: rng() * 6 });
    blockCircle(x, z, 0.7);
  }
  const ent = {
    kind: 'fire', isRange, name: isRange ? 'Range' : 'Fire', pos: new THREE.Vector3(x, y, z), radius: 0.8, hitR: 1.2, height: 1.4, range: 2.2,
    options: () => [
      { label: 'Cook-at', target: isRange ? 'Range' : 'Fire', color: '#00ffff', fn: () => startCook(ent) },
      { label: 'Examine', target: isRange ? 'Range' : 'Fire', color: '#00ffff', instant: true, fn: () => log(isRange ? 'A cooking range. Burns less food than a fire.' : 'A hot fire, perfect for cooking.') },
    ],
  };
  registerEntity(ent);
  W.fires.push(ent);
  return ent;
}

// Player-lit fires (Firemaking): temporary, cookable, burn out after a while
let fireMats = null;
export function fireNear(x, z, r = 1.2) { return W.fires.some((f) => f.temp && !f.removed && Math.hypot(f.pos.x - x, f.pos.z - z) < r); }
export function spawnFire(x, z, seconds) {
  if (!fireMats) fireMats = [
    new THREE.MeshBasicMaterial({ color: 0xff8a20, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: 0xffe060, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
  ];
  const y = groundY(x, z);
  const g = new THREE.Group();
  g.position.set(x, y, z);
  for (let i = 0; i < 3; i++) { const l = new THREE.Mesh(cylGeo(0.12, 0.12, 1, 5), mat('#5e3e22')); l.rotation.set(0, i * Math.PI / 3, Math.PI / 2); l.position.y = 0.12; g.add(l); }
  const flames = [];
  for (let i = 0; i < 3; i++) {
    const f = new THREE.Mesh(coneGeo(0.28 - i * 0.06, 0.8 - i * 0.14, 5), i === 2 ? fireMats[1] : fireMats[0]);
    f.position.set((i - 1) * 0.1, 0.5, (i % 2) * 0.08);
    g.add(f);
    flames.push(f);
  }
  scene_.add(g);
  const rec = { flames, x, y, z, phase: Math.random() * 6 };
  W.flames.push(rec);
  const ent = {
    kind: 'fire', temp: true, isRange: false, name: 'Fire', pos: new THREE.Vector3(x, y, z), radius: 0.6, hitR: 1.0, height: 1.2, range: 2.0, moves: true,
    group: g, rec, expires: G.time + seconds,
    options: () => [
      { label: 'Cook-at', target: 'Fire', color: '#00ffff', fn: () => startCook(ent) },
      { label: 'Examine', target: 'Fire', color: '#00ffff', instant: true, fn: () => log('A fire you lit. It won\'t last forever.') },
    ],
  };
  registerEntity(ent);
  W.fires.push(ent);
  return ent;
}
function updateTempFires() {
  for (let i = W.fires.length - 1; i >= 0; i--) {
    const f = W.fires[i];
    if (!f.temp || G.time < f.expires) continue;
    scene_.remove(f.group);
    const k = W.flames.indexOf(f.rec);
    if (k >= 0) W.flames.splice(k, 1);
    unregisterEntity(f);
    W.fires.splice(i, 1);
    if (G.fx) G.fx.burst(f.pos.x, f.pos.y + 0.3, f.pos.z, { count: 10, color: 0x777777, speed: 0.6, up: 1.4, life: 1.4, size: 0.3, gravity: -0.3 });
  }
}

// World lights (fires, lamps) are only *sources*: a small fixed pool of real PointLights follows the nearest
// ones. Every real light costs GPU time on every pixel of every lit surface, so this keeps that cost low and
// constant no matter how many fires the world has.
const LIGHT_POOL_N = 3;
const lightPool = [];
function addPointLight(x, y, z, color, intensity, distance, kind) {
  if (!lightPool.length) for (let i = 0; i < LIGHT_POOL_N; i++) { const l = new THREE.PointLight(0xffffff, 0, 10, 1.6); l.position.set(0, -200, 0); scene_.add(l); lightPool.push(l); }
  const src = { position: new THREE.Vector3(x, y, z), color: new THREE.Color(color), distance, intensity, userData: { base: intensity, kind }, id: W.lights.length * 7.3 };
  W.lights.push(src);
  return src;
}
function updateLightPool(px, pz) {
  const live = [];
  for (const l of W.lights) if (l.intensity > 0.01) { const d = Math.hypot(l.position.x - px, l.position.z - pz); if (d < l.distance + 45) live.push([d, l]); }
  live.sort((a, b) => a[0] - b[0]);
  for (let i = 0; i < lightPool.length; i++) {
    const L = lightPool[i], src = live[i] && live[i][1];
    if (src) { L.position.copy(src.position); L.color.copy(src.color); L.distance = src.distance; L.intensity = src.intensity; }
    else L.intensity = 0;
  }
}

// ---- Woods (trees) ------------------------------------------------------------------
const treeAssets = {};
function treeParts(type) {
  if (treeAssets[type]) return treeAssets[type];
  const a = {};
  const trunkM = (c) => mat(c);
  if (type === 'tree') {
    a.trunk = [[cylGeo(0.18, 0.28, 2.2, 6), trunkM('#6b4a2a'), 0, 1.1, 0]];
    a.leaves = [[dodecaGeo, mat('#4f8a32'), 0, 2.7, 0, 1.3], [dodecaGeo, mat('#5a9a3a'), 0.5, 3.4, 0.2, 0.95]];
  } else if (type === 'oak') {
    a.trunk = [[cylGeo(0.3, 0.45, 2.4, 7), trunkM('#5e4026'), 0, 1.2, 0]];
    a.leaves = [[dodecaGeo, mat('#3f7a2c'), 0, 3.1, 0, 1.6], [dodecaGeo, mat('#4a8634'), 1.0, 3.0, 0.3, 1.2], [dodecaGeo, mat('#467f30'), -0.8, 3.3, -0.4, 1.2], [dodecaGeo, mat('#4a8634'), 0.1, 4.0, 0.1, 1.0]];
  } else if (type === 'willow') {
    a.trunk = [[cylGeo(0.25, 0.38, 2.8, 7), trunkM('#5a4a30'), 0, 1.4, 0]];
    a.leaves = [[dodecaGeo, mat('#8bb04a'), 0, 3.4, 0, 1.7]];
    for (let i = 0; i < 9; i++) { const ang = i / 9 * Math.PI * 2; a.leaves.push([boxGeo(0.16, 2.0, 0.16), mat('#9cc058'), Math.sin(ang) * 1.45, 2.4, Math.cos(ang) * 1.45, 1]); }
  } else if (type === 'maple') {
    a.trunk = [[cylGeo(0.25, 0.36, 2.5, 6), trunkM('#6a4428'), 0, 1.25, 0]];
    a.leaves = [[coneGeo(1.7, 2.3, 7), mat('#d0602a'), 0, 3.2, 0, 1], [coneGeo(1.25, 1.7, 7), mat('#e07a30'), 0, 4.3, 0, 1], [dodecaGeo, mat('#c8502a'), 0, 2.6, 0, 1.2]];
  } else if (type === 'yew') {
    a.trunk = [[cylGeo(0.42, 0.6, 2.8, 8), trunkM('#4a2e1a'), 0, 1.4, 0]];
    a.leaves = [[coneGeo(2.4, 2.2, 8), mat('#2c4f2a'), 0, 3.0, 0, 1], [coneGeo(1.9, 2.0, 8), mat('#335a30'), 0, 4.1, 0, 1], [coneGeo(1.35, 1.8, 8), mat('#3a6435'), 0, 5.1, 0, 1]];
  }
  if (type === 'elder') {
    a.trunk = [[cylGeo(0.45, 0.75, 3.2, 7), trunkM('#3a3040'), 0, 1.6, 0]];
    a.leaves = [[dodecaGeo, mat('#4a8a8a'), 0, 4.2, 0, 2.0], [dodecaGeo, mat('#5aa0a0'), 1.3, 3.8, 0.4, 1.4], [dodecaGeo, mat('#3a7a80'), -1.2, 4.4, -0.5, 1.4],
      [sphGeo(0.22, 6, 4), mat('#aaffee', { basic: true }), 0.9, 5.2, 0.9, 1], [sphGeo(0.22, 6, 4), mat('#aaffee', { basic: true }), -1.1, 4.9, 0.6, 1], [sphGeo(0.22, 6, 4), mat('#d0a0ff', { basic: true }), 0.3, 5.6, -1.1, 1]];
  } else if (type === 'palm') {
    a.trunk = [[cylGeo(0.18, 0.26, 4.2, 6), trunkM('#8a6a42'), 0, 2.1, 0]];
    a.leaves = [];
    for (let i = 0; i < 7; i++) { const ang = i / 7 * Math.PI * 2; a.leaves.push([boxGeo(0.14, 0.06, 2.6), mat('#3f8a2a'), Math.sin(ang) * 1.1, 4.0, Math.cos(ang) * 1.1, 1, ang]); }
  }
  a.stump = [cylGeo(0.3, 0.42, 0.45, 7), mat('#5e4026')];
  treeAssets[type] = a;
  return a;
}

function addTree(type, x, z) {
  const def = TREE_DEFS[type];
  if (!def) return;
  const y = heightAt(x, z);
  const a = treeParts(type);
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rng() * Math.PI * 2;
  const sc = def.scale * rr(0.9, 1.12);
  g.scale.setScalar(sc);
  const standing = new THREE.Group();
  g.add(standing);
  for (const [geo, m, px, py, pz] of a.trunk) { const t = new THREE.Mesh(geo, m); t.position.set(px, py, pz); t.castShadow = true; standing.add(t); }
  const canopy = new THREE.Group();
  standing.add(canopy);
  for (const [geo, m, px, py, pz, s, ang] of a.leaves) {
    const l = new THREE.Mesh(geo, m);
    l.position.set(px, py, pz);
    l.scale.setScalar(s);
    // round leaf clumps can tumble freely; cone tiers (pines, maples...) must stay upright or they look snapped off
    const upright = geo.type === 'ConeGeometry' || geo.type === 'CylinderGeometry';
    l.rotation.set(upright ? rr(-0.05, 0.05) : rng() * 2, rng() * 2, upright ? rr(-0.05, 0.05) : 0);
    if (geo.type === 'BoxGeometry') l.rotation.set(ang !== undefined ? 0.45 : 0, ang || 0, 0, 'YXZ');
    l.castShadow = true;
    canopy.add(l);
  }
  const stump = new THREE.Mesh(a.stump[0], a.stump[1]);
  stump.position.y = 0.22;
  stump.visible = false;
  g.add(stump);
  scene_.add(g);
  freeze(g);
  const ent = {
    kind: 'tree', type, def, name: def.name, pos: new THREE.Vector3(x, y, z), radius: def.r * sc, hitR: def.r * sc + 0.3, height: 4 * sc, range: def.r * sc + 1.2,
    group: g, standing, canopy, stump, depleted: false, respawnAt: 0, fall: -1, grow: -1, sway: rng() * 6, minimap: '#2ecc40',
    options: () => ent.depleted
      ? [{ label: 'Examine', target: 'Tree stump', color: '#00ffff', instant: true, fn: () => log('This tree has been cut down.') }]
      : [
        { label: 'Chop down', target: def.name, color: '#00ffff', fn: () => startChop(ent) },
        { label: 'Examine', target: def.name, color: '#00ffff', instant: true, fn: () => log(`${def.examine} (Woodcutting level ${def.level})`) },
      ],
  };
  ent.ao = aoDecal(x, z, Math.max(1.0, def.r * sc * 2.0), Math.max(1.0, def.r * sc * 2.0), y);
  blockCircle(x, z, Math.max(0.5, def.r * sc * 0.7));
  registerEntity(ent);
  ent.rid = G.resources.length; G.resources.push(ent);
  W.trees.push(ent);
}

function buildWoods() {
  const reg = [[42, -16], [46, 12], [50, -26], [55, 20], [48, 32], [60, -14], [40, 24], [57, -36], [44, -34], [64, 28], [36, -22], [66, -26], [-14, 40], [-22, 48], [12, 62], [-8, -40], [12, -42]];
  reg.forEach(([x, z]) => addTree('tree', x, z));
  [[72, 10], [72, -12], [77, 24], [69, -30], [80, -20], [74, 38], [82, 8], [66, 42]].forEach(([x, z]) => addTree('oak', x, z));
  for (const [z, side] of [[12, -1], [-22, -1], [-34, -1], [40, -1], [47, -1], [-8, 1], [28, 1]]) addTree('willow', riverX(z) + side * 12.2, z);
  // Hermit Bram's hut is at (140, -40): his quest needs logs, so every tree close to it is an ordinary (level 1) tree
  const nearBram = (x, z) => Math.hypot(x - 140, z + 40) < 40;
  [[122, -20], [128, -8], [126, 14], [134, 24], [120, 32], [138, -26], [132, 6]].forEach(([x, z]) => addTree(nearBram(x, z) ? 'tree' : 'maple', x, z));
  [[156, -14], [164, 4], [158, 22], [168, -26], [150, 36]].forEach(([x, z]) => addTree(nearBram(x, z) ? 'tree' : 'yew', x, z));
  // Hermit hut
  building(140, -40, 6, 5, 3, '#8a6a48', '#5a6a3a', 'w');
  addNPC('bram', 'Hermit Bram', 136, -40, { tunic: '#6a5a3a', legs: '#5a4a2a', hair: '#9a9a9a', beard: '#b0b0b0' }, { wander: 1.5 });
}

// ---- Mine ------------------------------------------------------------------------------
function addRock(type, x, z, y0) {
  const def = ROCK_DEFS[type];
  const y = y0 !== undefined ? y0 : heightAt(x, z);
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rng() * 6;
  const body = new THREE.Mesh(dodecaGeo, mat('#7a7468'));
  body.scale.set(1.05, 0.75, 0.95);
  body.position.y = 0.45;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);
  const vm = def.glow ? mat(def.color, { emissive: new THREE.Color(def.color).multiplyScalar(0.25) }) : mat(def.color);
  // the six ore lumps are merged into ONE mesh (1 draw call instead of 6), so big ore fields stay cheap to draw
  const vp = [], vn = [], m4 = new THREE.Matrix4(), nm = new THREE.Matrix3(), tv = new THREE.Vector3();
  const srcP = icoGeo.attributes.position, srcN = icoGeo.attributes.normal;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rng() * 0.5;
    const sc = rr(0.12, 0.2);
    m4.makeScale(sc, sc, sc).setPosition(Math.sin(a) * 0.82, 0.35 + rng() * 0.45, Math.cos(a) * 0.72);
    nm.getNormalMatrix(m4);
    for (let k = 0; k < srcP.count; k++) {
      tv.fromBufferAttribute(srcP, k).applyMatrix4(m4); vp.push(tv.x, tv.y, tv.z);
      tv.fromBufferAttribute(srcN, k).applyMatrix3(nm).normalize(); vn.push(tv.x, tv.y, tv.z);
    }
  }
  const vg = new THREE.BufferGeometry();
  vg.setAttribute('position', new THREE.Float32BufferAttribute(vp, 3));
  vg.setAttribute('normal', new THREE.Float32BufferAttribute(vn, 3));
  vg.computeBoundingSphere();
  const veins = new THREE.Mesh(vg, vm);
  g.add(veins);
  scene_.add(g);
  freeze(g);
  const ent = {
    kind: 'rock', type, def, name: def.name, pos: new THREE.Vector3(x, y, z), radius: 0.9, hitR: 1.2, height: 1.4, range: 2.1,
    group: g, body, veins, depleted: false, respawnAt: 0, minimap: def.mapColor,
    options: () => ent.depleted
      ? [{ label: 'Examine', target: 'Rocks', color: '#00ffff', instant: true, fn: () => log('There is currently no ore available in this rock.') }]
      : [
        { label: 'Mine', target: def.name, color: '#00ffff', fn: () => startMine(ent) },
        { label: 'Prospect', target: def.name, color: '#00ffff', instant: true, fn: () => prospect(ent) },
      ],
  };
  ent.ao = aoDecal(x, z, 1.5, 1.5, y);
  blockCircle(x, z, 0.8);
  registerEntity(ent);
  ent.rid = G.resources.length; G.resources.push(ent);
  W.rocks.push(ent);
}

/** The mine-cart track: wanders gently down the canyon, then curves into the centre of the mine mouth (x = 8). */
const MINE_RAIL_X = (z) => lerp(4 + Math.sin(z * 0.05) * 1.5, 8, smoothstep(-138, -164, z));
function buildMine() {
  // Blacksmith
  const fx = 27.5, fz = -83;
  // the roof chimney stands exactly over the furnace flue, so the stack runs unbroken from the furnace out through the roof
  const b = building(24, -80, 12, 10, 5, '#8a7a6a', '#4a4a4a', 'w', { roofH: 3, chimney: true, chimneyAt: [fx, fz - 0.4], smelter: true, floor: '#5a5450' });
  B.box(2.4, 2.4, 2.0, '#5a5048', fx, b.y + 1.2, fz);
  B.box(1.2, 0.9, 0.1, '#ff6a10', fx, b.y + 0.9, fz + 1.02, 0, 'lava', 0);
  B.box(1.6, 0.25, 1.4, '#4a4440', fx, b.y + 2.5, fz - 0.2);               // hood over the furnace
  B.box(0.8, 2.6, 0.8, '#6a6a6a', fx, b.y + 3.7, fz - 0.4);                // flue: furnace top up to the roof chimney (which starts at y+4.8)
  blockRect(fx - 1.2, fz - 1.0, fx + 1.2, fz + 1.0);
  registerEntity({
    kind: 'object', name: 'Furnace', pos: new THREE.Vector3(fx, b.y, fz + 1.5), radius: 1.2, hitR: 1.5, height: 2.4, range: 2.3,
    options: () => [
      { label: 'Smelt', target: 'Furnace', color: '#00ffff', fn: () => openFurnace() },
      { label: 'Examine', target: 'Furnace', color: '#00ffff', instant: true, fn: () => log('A red hot furnace for smelting ore into bars.') },
    ],
  });
  addPointLight(fx, b.y + 1.4, fz + 1.6, '#ff7a2a', 1.6, 12, 'fire');
  const ax = 23.5, az = -77.5;
  B.box(0.7, 0.6, 0.7, '#4a3a2a', ax, b.y + 0.3, az);
  B.box(0.5, 0.35, 1.3, '#3a3a40', ax, b.y + 0.78, az);
  B.cone(0.22, 0.5, 4, '#3a3a40', ax, b.y + 0.82, az + 0.85, 0);
  blockRect(ax - 0.4, az - 0.7, ax + 0.4, az + 0.7);
  registerEntity({
    kind: 'object', name: 'Anvil', pos: new THREE.Vector3(ax, b.y, az), radius: 0.8, hitR: 1.2, height: 1.2, range: 2.0,
    options: () => [
      { label: 'Smith', target: 'Anvil', color: '#00ffff', fn: () => openAnvil() },
      { label: 'Examine', target: 'Anvil', color: '#00ffff', instant: true, fn: () => log('Used to forge bars into weapons and armour.') },
    ],
  });
  addNPC('smith', 'Thrain the Smith', 21.5, -82.5, { build: 'dwarf', tunic: '#6a4a2a', legs: '#4a4a4a', hair: '#c0602a', beard: '#c0602a', scale: 0.82, gear: { body: 'iron_platebody' } }, { wander: 1.2 });
  // Rocks
  const R = {
    copper: [[-6, -98], [-3, -103], [-10, -104], [2, -97], [-13, -99]],
    tin: [[16, -98], [20, -102], [13, -104], [23, -96], [18, -108]],
    iron: [[-10, -118], [-5, -122], [-14, -124], [0, -116]],
    // (coal, gold, mithril, adamantite and runite are found deeper: climb down the mine shaft ladder)
  };
  for (const [type, list] of Object.entries(R)) list.forEach(([x, z]) => addRock(type, x, z));
  // Fill the whole mine floor with copper (west of the rails) and tin (east), so lots of people can mine at once
  {
    const railX = MINE_RAIL_X;
    const open = (x, z) => isWalkable(x, z) && [[1.8, 0], [-1.8, 0], [0, 1.8], [0, -1.8]].every(([dx, dz]) => isWalkable(x + dx, z + dz));
    let n = 0;
    for (let z = -91; z >= -158; z -= 5.5) for (let x = -22; x <= 40; x += 5.5) {
      const jx = x + (bhash(x, z, 1) - 0.5) * 2.2, jz = z + (bhash(x, z, 2) - 0.5) * 2.2;
      if (Math.abs(jx - railX(jz)) < 3.8) continue;                        // keep the rail track clear as a walkway
      if (roadDist(jx, jz) < 3.6) continue;                                // and the road through the mine
      if (Math.hypot(jx + 2, jz + 137) < 5.5 || Math.hypot(jx - 8, jz + 162) < 7) continue;   // mine shaft ladder, cave entrance
      if (Math.hypot(jx - 24, jz + 80) < 11) continue;                     // in front of the blacksmith
      if (W.rocks.some((r) => Math.abs(r.pos.x - jx) < 4.2 && Math.abs(r.pos.z - jz) < 4.2)) continue;
      if (!open(jx, jz)) continue;
      const h = heightAt(jx, jz); if (Math.abs(heightAt(jx + 1.5, jz) - h) > 0.9 || Math.abs(heightAt(jx, jz + 1.5) - h) > 0.9) continue;
      addRock(jx < railX(jz) ? 'copper' : 'tin', jx, jz); n++;
    }
    W.mineFill = n;
  }
  // Rails & carts
  // sleepers and rails follow the curve (each rail piece is turned to match it) right into the mouth
  for (let z = -92; z > -169.2; z -= 1.2) {
    const x = MINE_RAIL_X(z), ang = Math.atan2(MINE_RAIL_X(z - 0.5) - MINE_RAIL_X(z + 0.5), -1);
    const y = heightAt(x, z);
    B.box(1.6, 0.1, 0.25, '#5e3e22', x, y + 0.05, z, ang + Math.PI);
  }
  for (let z = -92; z > -168; z -= 1.5) {
    const za = z - 0.75, x = MINE_RAIL_X(za), ang = Math.atan2(MINE_RAIL_X(z - 1.5) - MINE_RAIL_X(z), -1.5);
    const y = heightAt(x, za), ox = Math.cos(ang) * 0.55, oz = -Math.sin(ang) * 0.55;
    B.box(0.08, 0.08, 1.6, '#6a6a6a', x - ox, y + 0.13, za - oz, ang + Math.PI);
    B.box(0.08, 0.08, 1.6, '#6a6a6a', x + ox, y + 0.13, za + oz, ang + Math.PI);
  }
  for (const cz of [-110, -133, -158]) {
    const cx = MINE_RAIL_X(cz), cy = heightAt(cx, cz);
    B.box(1.3, 0.7, 1.8, '#5a4a3a', cx, cy + 0.65, cz);
    B.box(1.1, 0.3, 1.6, '#3a3a3a', cx, cy + 1.05, cz);
    for (const [wx, wz] of [[-0.65, -0.6], [0.65, -0.6], [-0.65, 0.6], [0.65, 0.6]]) B.add(cylGeo(0.25, 0.25, 0.1, 8), '#2a2a2a', cx + wx, cy + 0.3, cz + wz, 0, 0, Math.PI / 2);
    blockRect(cx - 0.7, cz - 1, cx + 0.7, cz + 1);
  }
  // Timber supports and lanterns
  for (const [tx, tz] of [[-18, -110], [30, -110], [-20, -135], [32, -135], [-6, -164], [20, -164]]) {
    const y = heightAt(tx, tz);
    B.box(0.4, 4, 0.4, '#5e3e22', tx - 1.5, y + 2, tz); B.box(0.4, 4, 0.4, '#5e3e22', tx + 1.5, y + 2, tz); B.box(3.6, 0.4, 0.5, '#5e3e22', tx, y + 4, tz);
    B.box(0.3, 0.4, 0.3, '#ffcf6a', tx, y + 3.6, tz + 0.3, 0, 'glow', 0);
    blockCircle(tx - 1.5, tz, 0.35); blockCircle(tx + 1.5, tz, 0.35);
  }
  // Cave mouth
  const cy = heightAt(8, -168);
  B.box(8, 6, 1, '#4a4540', 8, cy + 3, -170);
  B.box(4.5, 4.5, 1.2, '#0a0806', 8, cy + 2.2, -169.6);
  B.box(5.4, 0.6, 1.4, '#5e3e22', 8, cy + 4.6, -169.4);
  for (const sx of [-1, 1]) B.box(0.5, 4.6, 0.5, '#5e3e22', 8 + sx * 2.5, cy + 2.3, -169.1);   // timber frame posts
  // the mouth is cut into a rocky hill (it used to stand on its own like a doorway in a field)
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI, r = rr(5.5, 9.5), x = 8 + Math.cos(a) * r * 1.3, z = -171.5 - Math.sin(a) * r * 0.8;
    const s2 = rr(2.2, 3.6);
    B.blob(s2, i % 3 ? '#6e675c' : '#7a7466', x, heightAt(x, z) + s2 * 0.45, z, 1.1, rr(0.9, 1.4), 1);
  }
  for (const [x, z, s2] of [[8, -176, 5.2], [2.5, -174, 3.8], [13.5, -174, 3.8], [8, -180, 4.4], [3, -179, 3.4], [13, -179, 3.4]]) B.blob(s2, '#6a6358', x, heightAt(x, z) + s2 * 0.55, z, 1.2, 1.0, 1);
  for (let i = 0; i < 6; i++) { const x = 8 + rr(-6, 6), z = -176 + rr(-3, 3); B.blob(rr(0.5, 0.9), '#4f6a34', x, cy + rr(5.5, 7.5), z, 1.4, 0.5, 1.4); }   // grass tufts on top
  blockRect(3, -171, 13, -169);
  blockRect(-6, -184, 22, -171);
  // Boulders along canyon
  for (let i = 0; i < 40; i++) {
    const z = rr(-160, -70), x = rng() < 0.5 ? rr(-26, -20) : rr(34, 40);
    B.blob(rr(0.8, 1.8), '#7a7466', x, heightAt(x, z) + 0.3, z, 1, 0.7, 1);
    blockCircle(x, z, 1.2);
  }
}

// ---- West: goblin village, crypt, ashen circle ------------------------------------------------
function buildWest() {
  // Goblin huts in a ring round the camp fire, every doorway facing it (any spot on a trail is skipped)
  { let placed = 0;
    for (let i = 0; i < 12 && placed < 6; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.26, hx = -104 + Math.sin(a) * 13.5, hz = 2 + Math.cos(a) * 13.5;
      if (roadDist(hx, hz) < 6.5) continue;
      if (i % 2 && placed >= 4) continue;
      const y = heightAt(hx, hz), toC = Math.atan2(-104 - hx, 2 - hz);
      B.cyl(2.6, 2.8, 2.4, 9, '#6a5a3a', hx, y + 1.2, hz);
      B.cone(3.3, 2.6, 9, '#8a7a4a', hx, y + 3.7, hz);
      B.box(0.4, 1.2, 0.4, '#5a4a2a', hx, y + 5.1, hz);                                          // smoke-hole post
      B.box(1.1, 1.7, 0.2, '#2a1a0a', hx + Math.sin(toC) * 2.72, y + 0.85, hz + Math.cos(toC) * 2.72, toC);   // doorway facing the fire
      B.box(0.6, 0.6, 0.6, '#3a6a2a', hx + Math.sin(toC + 0.6) * 3.4, y + 0.3, hz + Math.cos(toC + 0.6) * 3.4, toC);   // a crate of goblin junk
      blockCircle(hx, hz, 2.9);
      placed++;
    } }
  // a proper goblin palisade: a close ring of sharpened stakes with a binding rail, open wherever a trail passes through
  { const R = 22, n = 120;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, x = -104 + Math.cos(a) * R, z = 2 + Math.sin(a) * R;
      if (roadDist(x, z) < 4.2) continue;
      const y = heightAt(x, z), h = 2.0 + ((i * 37) % 7) * 0.12;
      B.boxR(0.34, h, 0.34, i % 3 ? '#6a4a2a' : '#5a3e22', x, y + h / 2 - 0.1, z, Math.sin(a) * 0.08, 0, -Math.cos(a) * 0.08);
      B.cone(0.22, 0.5, 4, '#7a5a34', x, y + h + 0.1, z);
      if (i % 2 === 0 && roadDist(-104 + Math.cos(a + 2 * Math.PI / n) * R, 2 + Math.sin(a + 2 * Math.PI / n) * R) >= 4.2) {
        const a2 = a + Math.PI / n, rx = -104 + Math.cos(a2) * (R - 0.25), rz = 2 + Math.sin(a2) * (R - 0.25);
        B.boxR(0.12, 0.14, 2.4, '#4a3420', rx, y + 1.3, rz, 0, -a2, 0);
      }
      blockCircle(x, z, 0.45);
    } }
  B.box(0.6, 4, 0.6, '#7a5a3a', -104, heightAt(-104, -4) + 2, -4);
  B.box(1, 1, 0.7, '#3a6a2a', -104, heightAt(-104, -4) + 4.4, -4);
  blockCircle(-104, -4, 0.6);
  addFireEntity(-104, 3, false);
  addPointLight(-104, heightAt(-104, 3) + 1.5, 3, '#ff9a40', 1.2, 14, 'fire');
  ENEMY_SPAWNS.push(...[[-96, -4], [-110, -2], [-100, 8], [-108, 12], [-92, 4], [-112, 6], [-100, -18], [-118, -2]].map(([x, z]) => ({ type: 'goblin', x, z })));

  // Hollowmere Crypt ruins
  for (let i = 0; i < 24; i++) {
    const x = rr(-176, -132), z = rr(-14, 56);
    if (dist2d(x, z, -178, 8) < 9) continue;
    const y = heightAt(x, z);
    const h = rr(1.5, 5);
    B.cyl(0.6, 0.7, h, 7, '#6a6a64', x, y + h / 2, z);
    if (h > 3.5) B.box(1.6, 0.4, 1.6, '#6a6a64', x, y + h + 0.2, z);
    blockCircle(x, z, 0.8);
  }
  for (let i = 0; i < 10; i++) {
    const x = rr(-172, -138), z = rr(-8, 50), y = heightAt(x, z);
    B.box(1.2, 0.6, 2.4, '#5a5a56', x, y + 0.3, z, rr(0, 3));
    blockCircle(x, z, 0.9);
  }
  // Crypt walls & arch
  const archX = -130, archZ = 14, ay = heightAt(archX, archZ);
  B.box(1.2, 6, 1.2, '#5a5a56', archX, ay + 3, archZ - 3.5); B.box(1.2, 6, 1.2, '#5a5a56', archX, ay + 3, archZ + 3.5);
  B.box(1.4, 1.2, 8.2, '#5a5a56', archX, ay + 6.4, archZ);
  B.box(0.3, 0.5, 0.3, '#ff8a30', archX + 0.7, ay + 4.2, archZ - 3.5, 0, 'lava', 0);
  B.box(0.3, 0.5, 0.3, '#ff8a30', archX + 0.7, ay + 4.2, archZ + 3.5, 0, 'lava', 0);
  blockCircle(archX, archZ - 3.5, 0.8); blockCircle(archX, archZ + 3.5, 0.8);
  addPointLight(-150, heightAt(-150, 15) + 3, 15, '#ff7a3a', 1.0, 22, 'fire');
  // Gravewarden dais
  const dy = heightAt(-178, 8);
  B.cyl(6, 6.3, 0.18, 12, '#3a3440', -178, dy + 0.09, 8);
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; B.cyl(0.4, 0.5, 4, 6, '#3a3440', -178 + Math.sin(a) * 6.5, dy + 2, 8 + Math.cos(a) * 6.5); B.box(0.3, 0.4, 0.3, '#b060ff', -178 + Math.sin(a) * 6.5, dy + 4.2, 8 + Math.cos(a) * 6.5, 0, 'lava', 0); blockCircle(-178 + Math.sin(a) * 6.5, 8 + Math.cos(a) * 6.5, 0.5); }
  ENEMY_SPAWNS.push(...[[-138, 4], [-145, 22], [-152, 0], [-140, 36], [-158, 28], [-148, 46]].map(([x, z]) => ({ type: 'skeleton', x, z })));
  ENEMY_SPAWNS.push(...[[-168, 38], [-174, 46], [-164, 50]].map(([x, z]) => ({ type: 'lesser_demon', x, z })));
  ENEMY_SPAWNS.push({ type: 'gravewarden', x: -178, z: 8, keep: true });

  // Ashen Circle
  const ccx = -150, ccz = -45, cy = heightAt(ccx, ccz);
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2;
    const x = ccx + Math.sin(a) * 11, z = ccz + Math.cos(a) * 11;
    B.boxR(1.2, rr(3, 4.5), 0.8, '#3a3430', x, heightAt(x, z) + 1.8, z, 0, a, rr(-0.1, 0.1));
    blockCircle(x, z, 0.9);
  }
  B.add(new THREE.RingGeometry(6.5, 7.2, 32), '#ff3a1a', ccx, cy + 0.06, ccz, -Math.PI / 2, 0, 0, 1, 1, 1, 'lava', 0);
  B.add(new THREE.RingGeometry(2.2, 2.6, 16), '#ff6a1a', ccx, cy + 0.06, ccz, -Math.PI / 2, 0, 0, 1, 1, 1, 'lava', 0);
  ENEMY_SPAWNS.push({ type: 'vazgoroth', x: ccx, z: ccz });
}

// ---- Ashlands (PvP) ---------------------------------------------------------------------------
function buildAshlands() {
  for (let i = 0; i < 70; i++) {
    const x = rr(-185, -66), z = rr(-185, -84);
    if (!isWalkable(x, z)) continue;
    const y = heightAt(x, z);
    const h = rr(2, 4);
    B.cyl(0.15, 0.3, h, 5, '#2a2420', x, y + h / 2, z);
    B.boxR(0.1, 1.4, 0.1, '#2a2420', x + 0.4, y + h * 0.7, z, 0, rng() * 3, 0.9);
    B.boxR(0.1, 1.0, 0.1, '#2a2420', x - 0.3, y + h * 0.8, z, 0, rng() * 3, -0.8);
    blockCircle(x, z, 0.35);
  }
  for (let i = 0; i < 18; i++) {
    const x = rr(-180, -75), z = rr(-180, -95);
    if (!isWalkable(x, z)) continue;
    const r = rr(1.2, 3);
    B.add(cylGeo(1, 1, 0.08, 9), '#ff5a10', x, heightAt(x, z) + 0.05, z, 0, rng() * 3, 0, r, 1, r * rr(0.6, 1), 'lava', 0);
    blockCircle(x, z, r * 0.8);
  }
  for (let i = 0; i < 12; i++) {
    const x = rr(-170, -80), z = rr(-170, -100);
    if (!isWalkable(x, z)) continue;
    const L = rr(3, 7), y = heightAt(x, z);
    const ang = rng() * 3;
    B.boxR(L, rr(0.8, 2.4), 0.8, '#4a423c', x, y + 0.6, z, 0, ang, 0);
    blockSeg(x - Math.cos(ang) * L / 2, z + Math.sin(ang) * L / 2, x + Math.cos(ang) * L / 2, z - Math.sin(ang) * L / 2, 1.0);
  }
  // Warning signs along the ditch
  for (const [x, z] of [[-70, -74], [-90, -74], [-110, -74], [-56, -95], [-56, -120]]) {
    const y = heightAt(x, z);
    B.box(0.18, 2, 0.18, '#4e3420', x, y + 1, z);
    B.box(1.4, 0.8, 0.1, '#8a1a1a', x, y + 1.8, z);
    B.box(0.5, 0.5, 0.12, '#f0e0c0', x, y + 1.8, z);
    blockCircle(x, z, 0.3);
  }
  [[-96, -112], [-90, -118]].forEach(([x, z]) => addRock('mithril', x, z));
  [[-122, -150], [-128, -145], [-140, -160]].forEach(([x, z]) => addRock('adamant', x, z));
  ENEMY_SPAWNS.push(...[[-104, -112], [-118, -124], [-96, -134]].map(([x, z]) => ({ type: 'skeleton', x, z })));
  ENEMY_SPAWNS.push(...[[-140, -132], [-150, -150]].map(([x, z]) => ({ type: 'lesser_demon', x, z })));
}

// ---- Decorative scatter -----------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Procedural scenery, placed per chunk (deterministic) and built when the chunk streams in
// ---------------------------------------------------------------------------
const NO_DECOR = new Set(['castle', 'chapel', 'farm', 'goblin', 'mine', 'hjalmar', 'lake', 'highmarch', 'saltmere', 'qadir', 'bogwater', 'abbey', 'prism', 'fae', 'ziggurat', 'statue', 'colossus', 'cove', 'roost', 'sea']);
const BLOCKR = { round: 0.5, pine: 0.5, snowpine: 0.5, dead: 0.35, deadp: 0.35, obsidian: 0.9, ashrock: 0.5, ice: 0.5, snowrock: 0.8, crystal: 0.5, boulder: 0.7, bush: 0.4, shroom: 0.6, palm: 0.4, cactus: 0.4, redrock: 0.8, grave: 0.4, mangrove: 0.5, log: 1.0, hay: 0.6, glowtree: 0.5 };
function dominantBiome(x, z) {
  const out = Math.max(Math.abs(x), Math.abs(z));
  if (inWild(x, z)) return 'ash';
  if (out < 150) return 'center';
  const w = biomeWeights(x, z);
  let best = 'center', bw = 0.35;
  for (const k in w) if (w[k] > bw) { bw = w[k]; best = k; }
  return best;
}
function pickDecor(x, z, biome) {
  const r = rng();
  switch (biome) {
    case 'ash': {
      const vd = dist2d(x, z, VOLCANO.x, VOLCANO.z);
      if (vd < VOLCANO.r) return r < 0.25 ? 'obsidian' : r < 0.4 ? 'ashrock' : null;
      return r < 0.3 ? 'dead' : r < 0.42 ? 'ashrock' : r < 0.46 ? 'obsidian' : null;
    }
    case 'center': {
      if (x < -126 && z > -26 && z < 66) return r < 0.25 ? 'dead' : null;
      if (x > 40) return r < 0.5 ? (x > 140 ? 'pine' : 'round') : r < 0.6 ? 'bush' : r < 0.64 ? 'log' : null;
      return r < 0.1 ? 'round' : r < 0.2 ? 'bush' : r < 0.25 ? 'boulder' : null;
    }
    case 'frost': return r < 0.38 ? 'snowpine' : r < 0.45 ? 'ice' : r < 0.53 ? 'snowrock' : null;
    case 'high': return r < 0.3 ? 'heather' : r < 0.36 ? 'crystal' : r < 0.46 ? 'boulder' : r < 0.52 ? 'pine' : null;
    case 'glim': return r < 0.2 ? 'shroom' : r < 0.36 ? 'shroomS' : r < 0.52 ? 'fern' : r < 0.62 ? 'glowtree' : null;
    case 'coast': {
      const ci = coastInfo(x, z);
      if (ci.d > ci.c - 0.06) return r < 0.25 ? 'palm' : null;
      return r < 0.12 ? 'round' : r < 0.25 ? 'bush' : null;
    }
    case 'vale': return r < 0.18 ? 'round' : r < 0.3 ? 'bush' : r < 0.33 ? 'hay' : null;
    case 'desert': {
      if (dist2d(x, z, OASIS_POND.x, OASIS_POND.z) < 40) return r < 0.4 ? 'palm' : null;
      return r < 0.1 ? 'cactus' : r < 0.2 ? 'deadbush' : r < 0.26 ? 'redrock' : r < 0.28 ? 'bones' : null;
    }
    case 'dusk': return r < 0.28 ? 'deadp' : r < 0.34 ? 'grave' : r < 0.4 ? 'boulder' : r < 0.46 ? 'glowshroom' : null;
    case 'swamp': {
      const wl = waterLevelAt(x, z);
      if (wl !== null && heightAt(x, z) < wl + 0.3) return r < 0.35 ? 'reeds' : null;
      return r < 0.3 ? 'mangrove' : r < 0.4 ? 'shroomS' : r < 0.45 ? 'log' : r < 0.6 ? 'reeds' : null;
    }
    default: return null;
  }
}
const DOOR_DIR = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };
function nearDoor(x, z) {
  for (const d of W.doors || []) {
    if (Math.abs(d.x - x) > 11 || Math.abs(d.z - z) > 11) continue;
    const [dx, dz] = DOOR_DIR[d.side], ax = x - d.x, az = z - d.z, along = ax * dx + az * dz, across = Math.abs(ax * dz + az * dx);
    if (along > -2 && along < 9 && across < 3.6) return true;
  }
  return false;
}
function decorSpotOK(x, z, blocking) {
  if (!isWalkable(x, z)) return false;
  if (DUNGEON_ZONES.some((d) => x > d.x0 - 3 && x < d.x1 + 3 && z > d.z0 - 3 && z < d.z1 + 3)) return false;   // no bushes or cacti growing inside the mines and dungeons
  if (occAt(x, z)) return false;
  if (blocking && nearDoor(x, z)) return false;                  // keep trees and big rocks out of the yard in front of doors
  const rd = roadDist(x, z);
  if (rd < (blocking ? 6 : 2)) return false;
  if (Math.abs(x - riverX(z)) < 11) return false;
  const reg = regionAt(x, z);
  if (NO_DECOR.has(reg.id)) return false;
  return true;
}
function placeDecor(c) {
  if (c.decorPlaced) return;
  c.decorPlaced = true;
  const prev = rng;
  rng = mulberry32(9137 + c.ci * 131 + c.cj * 7919);
  const list = c.decor = [];
  for (let k = 0; k < 70; k++) {
    const x = c.x0 + rng() * CHUNK, z = c.z0 + rng() * CHUNK;
    const biome = dominantBiome(x, z);
    if (inCity(x, z, 4)) continue;
    const kind = pickDecor(x, z, biome);
    if (!kind) continue;
    const br = BLOCKR[kind];
    if (!decorSpotOK(x, z, !!br)) continue;
    const s = rr(0.8, 1.25);
    list.push({ k: kind, x, z, s, r: rng() * 6.283 });
    if (br) { blockCircle(x, z, br * s); occMark(x, z, 1.5); }
  }
  // Ground cover
  for (let k = 0; k < 110; k++) {
    const x = c.x0 + rng() * CHUNK, z = c.z0 + rng() * CHUNK;
    const biome = dominantBiome(x, z);
    if (biome === 'ash' || biome === 'frost' || inCity(x, z, 2)) continue;
    if (biome === 'desert' && rng() < 0.85) continue;
    if (!decorSpotOK(x, z, false)) continue;
    const meadow = vnoise(x * 0.045 + 3, z * 0.045 + 9) > 0.64;      // flowers grow in drifts, not evenly
    list.push({ k: rng() < (meadow ? 0.35 : 0.8) ? 'grass' : 'flower', x, z, s: rr(0.8, 1.2), r: rng() * 6.283, b: biome });
  }
  rng = prev;
}

// ---- Every scenery tree can be chopped down ---------------------------------------------------
// The forest is drawn as merged chunk meshes (very cheap). Trees near the player get a real chop-able "entity"; felling one hides its
// vertices in the merged mesh (and leaves a stump), and it grows back after the usual respawn time.
const DECOR_TREE_DEF = { round: 'tree', pine: 'tree', snowpine: 'tree', dead: 'tree', deadp: 'tree', palm: 'palm' };
const decorEnts = new Set();
let decorT = 0;
const stumpGeo = new THREE.CylinderGeometry(0.28, 0.4, 0.45, 7);
function makeDecorTree(d) {
  const key = DECOR_TREE_DEF[d.k], def = TREE_DEFS[key];
  if (!def) return;
  const y = groundY(d.x, d.z);
  const ent = {
    kind: 'tree', decor: d, type: key, def, name: def.name, pos: new THREE.Vector3(d.x, y, d.z),
    radius: 0.6 * d.s, hitR: 0.9 * d.s, height: 4.2 * d.s, range: 1.9, depleted: false, respawnAt: 0, moves: false,
    options: () => ent.depleted
      ? [{ label: 'Examine', target: 'Tree stump', color: '#00ffff', instant: true, fn: () => log('This tree has been cut down.') }]
      : [
        { label: 'Chop down', target: def.name, color: '#00ffff', fn: () => startChop(ent) },
        { label: 'Examine', target: def.name, color: '#00ffff', instant: true, fn: () => log(`${def.examine} (Woodcutting level ${def.level})`) },
      ],
  };
  d.ent = ent;
  registerEntity(ent);
  decorEnts.add(ent);
}
function setDecorHidden(ent, hide) {
  const d = ent.decor;
  for (const part of d.parts || []) {
    const attr = part.mesh.geometry.attributes.position, arr = attr.array, a = part.start * 3, n = part.count * 3;
    if (hide) {
      if (!part.saved) part.saved = arr.slice(a, a + n);
      for (let i = 0; i < part.count; i++) { arr[a + i * 3] = d.x; arr[a + i * 3 + 1] = ent.pos.y; arr[a + i * 3 + 2] = d.z; }
    } else if (part.saved) arr.set(part.saved, a);
    attr.needsUpdate = true;
  }
}
function fellDecor(ent) {
  setDecorHidden(ent, true);
  const m = new THREE.Mesh(stumpGeo, mat('#5e4026'));
  m.position.set(ent.pos.x, ent.pos.y + 0.22, ent.pos.z);
  m.castShadow = true;
  scene_.add(m); freeze(m);
  ent.stumpMesh = m;
  if (G.fx) G.fx.burst(ent.pos.x, ent.pos.y + 1.6, ent.pos.z, { count: 14, color: 0x4f8a32, speed: 2, up: 2.5, life: 1.0, size: 0.18, gravity: 5 });
}
function restoreDecor(ent) {
  ent.depleted = false;
  setDecorHidden(ent, false);
  if (ent.stumpMesh) { scene_.remove(ent.stumpMesh); ent.stumpMesh = null; }
}
function updateDecorTrees(px, pz) {
  for (const c of chunks) {
    if (!c || !c.decorMeshes.length) continue;
    if (Math.hypot(c.x0 + CHUNK / 2 - px, c.z0 + CHUNK / 2 - pz) > CHUNK * 0.75 + 30) continue;
    for (const d of c.decor) if (d.parts && !d.ent && Math.hypot(d.x - px, d.z - pz) < 26) makeDecorTree(d);
  }
  for (const ent of decorEnts) {
    const gone = !ent.decor.parts || !ent.decor.parts[0].mesh.parent;                  // the chunk was unloaded
    if (ent.depleted && G.time >= ent.respawnAt && !gone) restoreDecor(ent);
    if (gone || (!ent.depleted && Math.hypot(ent.pos.x - px, ent.pos.z - pz) > 36)) {
      if (ent.stumpMesh) { scene_.remove(ent.stumpMesh); ent.stumpMesh = null; }
      unregisterEntity(ent); ent.decor.ent = null; decorEnts.delete(ent);
    }
  }
}

const FLOWERS = ['#e84a5a', '#f0d040', '#f4f4f4', '#a05ad0', '#f08a30'];
function buildDecorMeshes(c) {
  if (!c.decor.length) return;
  const prev = rng;
  rng = mulberry32(4421 + c.ci * 977 + c.cj * 131);
  const Bc = new Batcher();
  for (const d of c.decor) {
    const { x, z, s } = d;
    const y = groundY(x, z);
    Bc.tag = DECOR_TREE_DEF[d.k] ? d : null;
    switch (d.k) {
      case 'round':
        { const tv = bhash(x, z, 21), leaf = tv < 0.06 ? '#c0782a' : tv < 0.1 ? '#a8a030' : tv < 0.5 ? '#4f8a32' : tv < 0.8 ? '#5a9440' : '#3f7a34';   // the odd autumn tree among the greens
        Bc.cyl(0.2 * s, 0.3 * s, 2.0 * s, 6, tv > 0.6 ? '#6b4a2a' : '#5a3e24', x, y + s, z);
        Bc.blob(rr(1.2, 1.6) * s, leaf, x, y + 2.7 * s, z);
        Bc.blob(rr(0.8, 1.1) * s, tv < 0.1 ? leaf : '#5a9a3a', x + rr(-0.6, 0.6), y + 3.3 * s, z + rr(-0.6, 0.6));
        Bc.blob(rr(0.6, 0.9) * s, leaf, x + rr(-0.9, 0.9), y + 2.4 * s, z + rr(-0.9, 0.9)); }
        break;
      case 'pine':
      case 'snowpine': {
        Bc.cyl(0.18 * s, 0.28 * s, 1.6 * s, 5, '#5a3e24', x, y + 0.8 * s, z);
        Bc.cone(1.5 * s, 2.4 * s, 7, '#2f5a2e', x, y + 2.4 * s, z);
        Bc.cone(1.1 * s, 1.9 * s, 7, d.k === 'snowpine' ? '#e8f0f6' : '#386a34', x, y + 3.4 * s, z);
        if (d.k === 'snowpine') Bc.cone(1.52 * s, 0.5 * s, 7, '#f2f6fa', x, y + 2.95 * s, z);
        break;
      }
      case 'dead':
      case 'deadp': {
        const col = d.k === 'deadp' ? '#3c3046' : '#3a3028';
        Bc.cyl(0.15 * s, 0.25 * s, 2.6 * s, 5, col, x, y + 1.3 * s, z);
        Bc.boxR(0.1, 1.2 * s, 0.1, col, x + 0.3, y + 2.1 * s, z, 0, d.r, 0.8);
        Bc.boxR(0.1, 1.0 * s, 0.1, col, x - 0.3, y + 1.8 * s, z, 0, d.r + 1, -0.7);
        if (d.k === 'deadp' && rng() < 0.4) Bc.add(sphGeo(0.12, 5, 4), '#c890ff', x + 0.5, y + 2.6 * s, z, 0, 0, 0, 1, 1, 1, 'glow', 0);
        break;
      }
      case 'obsidian': Bc.cone(rr(0.6, 1.3) * s, rr(3, 7) * s, 5, '#16121a', x, y + 1.5 * s, z, d.r); break;
      case 'ashrock': Bc.blob(rr(0.5, 1.0) * s, '#4a423c', x, y + 0.2, z, 1, 0.6, 1); break;
      case 'ice': Bc.add(coneGeo(1, 1, 5), '#bfe6ff', x, y + 1.2 * s, z, rr(-0.2, 0.2), d.r, rr(-0.2, 0.2), 0.5 * s, 2.6 * s, 0.5 * s); break;
      case 'snowrock': Bc.blob(0.9 * s, '#8a8a90', x, y + 0.3, z, 1, 0.7, 1); Bc.blob(0.7 * s, '#f2f6fa', x, y + 0.75 * s, z, 1, 0.35, 1); break;
      case 'heather': Bc.blob(0.45 * s, rng() < 0.5 ? '#8a5a9a' : '#a06aa8', x, y + 0.2, z, 1, 0.55, 1); break;
      case 'crystal':
        Bc.add(coneGeo(1, 1, 5), '#7fe8ff', x, y + 1.4 * s, z, rr(-0.3, 0.3), d.r, rr(-0.3, 0.3), 0.4 * s, 3 * s, 0.4 * s, 'glow', 0);
        Bc.add(coneGeo(1, 1, 5), '#b08aff', x + 0.5, y + 0.8 * s, z + 0.3, 0.5, d.r, 0.3, 0.25 * s, 1.6 * s, 0.25 * s, 'glow', 0);
        break;
      case 'boulder': {
        const bs = rr(0.5, 1.2) * s;
        Bc.blob(bs, bhash(x, z, 5) < 0.5 ? '#8a8478' : '#7c7a72', x, y + 0.15, z, 1, 0.65, 1);
        Bc.blob(bs * 0.5, '#948e80', x + bs * 0.9, y + 0.05, z + bs * 0.3, 1, 0.6, 1);               // a smaller stone beside it
        if (bhash(x, z, 6) < 0.45) Bc.blob(bs * 0.7, '#5a7a3a', x, y + bs * 0.38, z, 1, 0.22, 1);   // moss on top
        break;
      }
      case 'bush': Bc.blob(rr(0.5, 0.9) * s, rng() < 0.5 ? '#3f7a2c' : '#4a8a34', x, y + 0.35, z, 1, 0.75, 1); break;
      case 'shroom':
      case 'shroomS':
      case 'glowshroom': {
        const big = d.k === 'shroom';
        const k = big ? rr(1.6, 2.6) * s : rr(0.3, 0.6) * s;
        const cap = d.k === 'glowshroom' ? '#c890ff' : ['#4ae8d8', '#c06af0', '#f06aa8', '#6af08a'][Math.floor(rng() * 4)];
        Bc.cyl(0.18 * k, 0.26 * k, 1.6 * k, 6, '#e8e0d0', x, y + 0.8 * k, z);
        Bc.add(cylGeo(0.25, 1, 0.55, 9), cap, x, y + 1.75 * k, z, 0, 0, 0, k, k, k, 'glow', 0);
        if (big) for (let i = 0; i < 4; i++) { const a = i * 1.57 + d.r; Bc.add(sphGeo(0.1, 4, 3), '#ffffff', x + Math.sin(a) * 0.7 * k, y + 1.9 * k, z + Math.cos(a) * 0.7 * k, 0, 0, 0, k, k * 0.5, k, 'glow', 0); }
        break;
      }
      case 'fern': for (let i = 0; i < 4; i++) Bc.boxR(0.06, 0.9 * s, 0.25 * s, '#3f8a5a', x, y + 0.35 * s, z, 0.6, d.r + i * 1.57, 0, 'solid', 0.06, 'YXZ'); break;
      case 'glowtree':
        Bc.cyl(0.22 * s, 0.32 * s, 2.4 * s, 6, '#3a2e3e', x, y + 1.2 * s, z);
        Bc.blob(1.4 * s, '#2a5a5a', x, y + 3.0 * s, z);
        for (let i = 0; i < 3; i++) Bc.add(sphGeo(0.14, 5, 4), '#8affee', x + rr(-1, 1), y + rr(2.4, 3.6) * s, z + rr(-1, 1), 0, 0, 0, 1, 1, 1, 'glow', 0);
        break;
      case 'palm': {
        let px = x, py = y, pz = z;
        const lean = rr(0.15, 0.35), dir = d.r;
        for (let i = 0; i < 4; i++) {
          Bc.add(cylGeo(0.16, 0.2, 1.3, 6), '#8a6a42', px, py + 0.65, pz, Math.cos(dir) * lean, 0, -Math.sin(dir) * lean);
          px += Math.sin(dir) * lean * 1.1; pz += Math.cos(dir) * lean * 1.1; py += 1.25;
        }
        for (let i = 0; i < 7; i++) { const a = i / 7 * 6.283; Bc.boxR(0.12, 0.05, 2.4 * s, '#3f8a2a', px + Math.sin(a) * 1.0, py - 0.3, pz + Math.cos(a) * 1.0, 0.45, a, 0, 'solid', 0.06, 'YXZ'); }   // turn to face outward first, THEN droop (the old order made the fronds roll sideways)
        Bc.add(sphGeo(0.18, 5, 4), '#5a3a1a', px + 0.2, py - 0.3, pz);
        break;
      }
      case 'hay': Bc.add(cylGeo(0.6, 0.6, 1.0, 10), '#d8b850', x, y + 0.6, z, Math.PI / 2, d.r, 0, s, s, s); break;
      case 'cactus':
        Bc.box(0.45 * s, 2.6 * s, 0.45 * s, '#4f8a3a', x, y + 1.3 * s, z, d.r);
        Bc.box(0.3 * s, 1.0 * s, 0.3 * s, '#4f8a3a', x + 0.45 * s, y + 1.6 * s, z, d.r);
        Bc.box(0.3 * s, 0.8 * s, 0.3 * s, '#4f8a3a', x - 0.45 * s, y + 1.3 * s, z, d.r);
        break;
      case 'deadbush': Bc.blob(0.45 * s, '#8a6a42', x, y + 0.2, z, 1, 0.5, 1); break;
      case 'redrock': Bc.blob(rr(0.8, 1.6) * s, '#b06a48', x, y + 0.2, z, 1, 0.7, 1); break;
      case 'bones': Bc.boxR(0.12, 0.12, 0.9, '#ece4cc', x, y + 0.08, z, 0, d.r, 0); Bc.blob(0.25, '#ece4cc', x + 0.4, y + 0.15, z); break;
      case 'grave': Bc.box(0.8, 1.0 * s, 0.22, '#7a7884', x, y + 0.5 * s, z, d.r); break;
      case 'mangrove':
        Bc.cyl(0.18 * s, 0.32 * s, 2.4 * s, 5, '#3a3020', x, y + 1.6 * s, z);
        for (let i = 0; i < 4; i++) { const a = d.r + i * 1.57; Bc.boxR(0.1, 1.2 * s, 0.1, '#3a3020', x + Math.sin(a) * 0.5, y + 0.4 * s, z + Math.cos(a) * 0.5, Math.cos(a) * 0.6, 0, -Math.sin(a) * 0.6); }
        Bc.blob(1.6 * s, '#2f4a24', x, y + 3.3 * s, z, 1.2, 0.5, 1.2);
        break;
      case 'reeds': for (let i = 0; i < 3; i++) Bc.box(0.06, rr(0.8, 1.5), 0.06, '#5a7a2a', x + rr(-0.4, 0.4), y + 0.55, z + rr(-0.4, 0.4)); break;
      case 'log': Bc.add(cylGeo(0.35, 0.4, rr(3, 5), 7), '#5e4026', x, y + 0.3, z, 0, d.r, Math.PI / 2); break;
      case 'grass': {
        const col = d.b === 'dusk' ? '#6a6a74' : d.b === 'swamp' ? '#4a5a2a' : d.b === 'desert' ? '#b0a060' : d.b === 'glim' ? '#3a7a6a' : d.b === 'high' ? '#7a8a4a' : (rng() < 0.5 ? '#4f8a30' : '#62a03a');
        for (let k = 0; k < 3; k++) Bc.add(coneGeo(0.06, 0.4, 3), col, x + rr(-0.25, 0.25), y + 0.18, z + rr(-0.25, 0.25), rr(-0.3, 0.3), 0, rr(-0.3, 0.3), 1, s, 1, 'solid', 0.1);
        break;
      }
      case 'flower': {
        const col = d.b === 'glim' ? '#7affe0' : d.b === 'dusk' ? '#b080ff' : FLOWERS[Math.floor(rng() * FLOWERS.length)];
        Bc.box(0.03, 0.3, 0.03, '#3f7a2c', x, y + 0.15, z, 0, 'solid', 0);
        Bc.box(0.14, 0.1, 0.14, col, x, y + 0.32, z, d.r, d.b === 'glim' || d.b === 'dusk' ? 'glow' : 'solid', 0.1);
        break;
      }
      default: break;
    }
  }
  Bc.tag = null;
  c.decorMeshes = Bc.build(scene_, W.materials, false);
  for (const d of c.decor) { d.parts = Bc.ranges.get(d) || null; d.ent = null; }
  rng = prev;
}

// ---------------------------------------------------------------------------
// NPCs
// ---------------------------------------------------------------------------
function addNPC(npcId, name, x, z, look, opts = {}) {
  let model;
  if (opts.creature) model = createCreature(opts.creature, { color: opts.creatureColor });
  else {
    model = createHumanoid(look);
    const gear = look.gear || {};
    setHumanoidGear(model, gear, { tunic: look.tunic, legs: look.legs, cape: look.capeColor });
  }
  const y = heightAt(x, z);
  model.root.position.set(x, y, z);
  if (opts.face !== undefined) model.root.rotation.y = opts.face;
  scene_.add(model.root);
  const plate = makeTextSprite(name, { color: '#ffff00', worldHeight: 0.3 });
  if (plate.material) { plate.material.depthTest = false; plate.renderOrder = 15; }          // names stay readable even behind a stand or counter
  plate.position.y = (model.height || 1.9) / (model.root.scale.y || 1) + 0.25 / (model.root.scale.y || 1);
  plate.scale.multiplyScalar(1 / (model.root.scale.y || 1));
  model.root.add(plate);
  const ent = {
    kind: 'npc', npcId, name, pos: new THREE.Vector3(x, y, z), home: { x, z }, wander: opts.wander ?? 2, paved: !!opts.paved, model, plate, anim: opts.anim,
    radius: opts.creature ? 0.9 : 0.45, hitR: opts.creature ? 1.1 : 0.6, height: opts.creature ? 1.6 : 2.0, range: opts.creature ? 2.2 : 1.9, moves: true,
    target: null, nextMove: G.time + rng() * 4, holdUntil: 0, faceRot: opts.face, minimap: '#ffff00',
    options: () => {
      const list = [];
      if (!opts.noTalk) list.push({ label: 'Talk-to', target: name, color: '#ffff00', range: opts.creature ? undefined : 3.4, fn: () => talkTo(npcId, ent.pos) });
      if (THIEVE[npcId]) list.push({ label: 'Pickpocket', target: name, color: '#ffff00', fn: () => pickpocket(ent) });
      for (const e of opts.extra || []) list.push({ label: e.label, target: name, color: '#ffff00', range: e.range, fn: e.fn });
      list.push({ label: 'Examine', target: name, color: '#ffff00', instant: true, fn: () => log(opts.examine || `It's ${name}.`) });
      return list;
    },
  };
  registerEntity(ent);
  occMark(x, z, (opts.wander ?? 2) + 3);
  G.npcs.push(ent);
  return ent;
}

/** A floating yellow name over something you can use (like an NPC's name), shown when you are close. */
const worldLabels = [];
function addWorldLabel(text, x, y, z) {
  const spr = makeTextSprite(text, { color: '#ffff00', worldHeight: 0.5 });
  if (spr.material) { spr.material.depthTest = false; spr.renderOrder = 15; }
  spr.position.set(x, y, z); spr.visible = false;
  scene_.add(spr); worldLabels.push({ spr, x, z });
}
function updateNPCs(dt) {
  const p = G.player;
  if (p) for (const l of worldLabels) l.spr.visible = dist2d(l.x, l.z, p.pos.x, p.pos.z) < 16;
  for (const n of G.npcs) {
    const d = p ? dist2d(n.pos.x, n.pos.z, p.pos.x, p.pos.z) : 0;
    const near = d < 70;
    n.model.root.visible = d < 95;
    // people far away are taken out of the scene altogether: the renderer then skips their dozens of parts every frame
    if (n.model.root.parent) { if (d > 115) scene_.remove(n.model.root); } else if (d < 100) scene_.add(n.model.root);
    if (!n.model.root.parent) continue;
    n.plate.visible = d < 20;
    { const r = n.model.root; if (near) r.matrixWorldAutoUpdate = true; else if (r.matrixWorldAutoUpdate) { r.updateMatrixWorld(true); r.matrixWorldAutoUpdate = false; } }   // far people stand still: skip their dozens of matrices every frame
    if (!near) continue;
    let moving = false;
    if (n.holdUntil > G.time && p) {
      const want = Math.atan2(p.pos.x - n.pos.x, p.pos.z - n.pos.z);
      n.model.root.rotation.y += (((want - n.model.root.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * Math.min(1, dt * 6);
      n.target = null;
    } else if (n.target) {
      const dx = n.target.x - n.pos.x, dz = n.target.z - n.pos.z;
      const dd = Math.hypot(dx, dz);
      const sp = 1.3 * dt;
      if (dd < sp) { n.target = null; n.nextMove = G.time + 3 + rng() * 6; }
      else {
        const nx = n.pos.x + dx / dd * sp, nz = n.pos.z + dz / dd * sp;
        if (isWalkable(nx, nz)) { n.pos.x = nx; n.pos.z = nz; moving = true; }
        else n.target = null;
        const want = Math.atan2(dx, dz);
        n.model.root.rotation.y += (((want - n.model.root.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * Math.min(1, dt * 8);
      }
    } else if (n.wander > 0 && G.time > n.nextMove) {
      const a = rng() * Math.PI * 2, r = rng() * n.wander;
      const tx = n.home.x + Math.sin(a) * r, tz = n.home.z + Math.cos(a) * r;
      if (isWalkable(tx, tz) && (!n.paved || roadDist(tx, tz) < 4.5) && lineWalkable(n.pos.x, n.pos.z, tx, tz)) n.target = { x: tx, z: tz };
      n.nextMove = G.time + 2 + rng() * 5;
    }
    n.pos.y = groundY(n.pos.x, n.pos.z);
    n.model.root.position.copy(n.pos);
    animateModel(n.model, dt, n.anim || (moving ? 'walk' : 'idle'), 1.3);
    syncProxy(n);
  }
}

// ---------------------------------------------------------------------------
// Resource state changes (called by gathering.js)
// ---------------------------------------------------------------------------
function hrand(i, slot, k) { let h = (i * 374761393 + slot * 668265263 + k * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
/** Relocates a fishing spot deterministically from (spot, time slot) so all players agree. */
function moveFishSpot(s, i, slot, first) {
  let nx, nz;
  if (s.onRiver) { nz = s.home.z + (hrand(i, slot, 1) - 0.5) * 2 * 14; nx = riverX(nz) + s.side * (4 + hrand(i, slot, 2) * 5); }
  else { nx = s.home.x + (hrand(i, slot, 3) - 0.5) * 10; nz = s.home.z + (hrand(i, slot, 4) - 0.5) * 10; }
  const wl = waterLevelAt(nx, nz);
  if (wl === null || heightAt(nx, nz) > wl - 0.1) return;            // only move onto open water
  { let bank = false; for (let a = 0; a < 12 && !bank; a++) for (const d of [2.5, 3.5, 4.3]) if (isWalkable(nx + Math.sin(a * 0.5236) * d, nz + Math.cos(a * 0.5236) * d)) { bank = true; break; } if (!bank) return; }   // and only where you can stand on the bank and reach it
  if (Math.hypot(nx - s.pos.x, nz - s.pos.z) < 1) return;
  s.pos.set(nx, s.pos.y, nz);
  s.group.position.set(nx, s.group.position.y, nz);
  syncProxy(s);
  const p = G.player;
  if (!first && p && p.action && p.action.ent === s) {
    p.action = null; p.setTool?.(null);
    log('The fish have moved on! Look for the new ripples nearby.', { color: '#9fe0ff' });
  }
}
export function depleteResource(ent, respawnSeconds, remote) {
  if (ent.decor) { ent.depleted = true; ent.respawnAt = G.time + respawnSeconds; fellDecor(ent); return; }
  if (!remote && ent.rid !== undefined) Bus.emit('resDeplete', ent.rid, respawnSeconds);
  ent.depleted = true;
  ent.respawnAt = G.time + respawnSeconds;
  if (ent.kind === 'tree') { ent.fall = 0; }
  else if (ent.kind === 'rock') { ent.veins.visible = false; ent.body.material = mat('#5d584f'); }
}
export function restoreResource(ent) {
  ent.depleted = false;
  if (ent.kind === 'tree') {
    ent.stump.visible = false;
    ent.standing.visible = true;
    ent.standing.rotation.set(0, 0, 0);
    ent.standing.position.set(0, 0, 0);
    ent.grow = 0;
    ent.standing.scale.setScalar(0.01);
    ent.group.updateMatrixWorld(true);
  } else if (ent.kind === 'rock') { ent.veins.visible = true; ent.body.material = mat('#7a7468'); }
}

// ---------------------------------------------------------------------------
// Per-frame world update
// ---------------------------------------------------------------------------
let fountainT = 0;
let smokeAcc = 0;
/** Smoke curls out of the blacksmith's chimney while the player is smelting. */
function updateSmelterSmoke(dt) {
  const st = W.smeltStack, p = G.player;
  if (!st || !p || !G.fx || !p.action || p.action.type !== 'smelt') return;
  if (Math.abs(p.pos.x - st.x) > 40 || Math.abs(p.pos.z - st.z) > 40) return;
  smokeAcc += dt;
  while (smokeAcc > 0.09) {
    smokeAcc -= 0.09;
    G.fx.burst(st.x + (Math.random() - 0.5) * 0.4, st.y, st.z + (Math.random() - 0.5) * 0.4, { count: 2, color: Math.random() < 0.5 ? 0x8a8680 : 0xa8a49e, speed: 0.45, up: 1.8, life: 3.6, size: 1.0, gravity: -0.15 });
  }
}
export function updateWorld(dt, night) {
  const t = G.time;
  for (const m of W.waterMats) { m.uniforms.uTime.value = t; m.uniforms.uLight.value = lerp(1.0, 0.45, night); }
  const p = G.player;
  const px = p ? p.pos.x : 0, pz = p ? p.pos.z : 0;
  updateStreaming(dt, px, pz);
  updateRealms(dt, px, pz, night);
  updateTempFires();
  updateSmelterSmoke(dt);
  decorT += dt; if (decorT > 0.4) { decorT = 0; updateDecorTrees(px, pz); }
  // Trees
  for (const tr of W.trees) {
    const near = Math.abs(tr.pos.x - px) < 60 && Math.abs(tr.pos.z - pz) < 60;
    tr.group.visible = Math.abs(tr.pos.x - px) < 230 && Math.abs(tr.pos.z - pz) < 230;
    if (tr.fall >= 0) {
      tr.fall += dt;
      const k = Math.min(1, tr.fall / 0.9);
      tr.standing.rotation.z = k * k * 1.45;
      tr.group.updateMatrixWorld(true);
      if (tr.fall > 1.4) { tr.standing.visible = false; tr.stump.visible = true; tr.fall = -1; }
    } else if (tr.grow >= 0) {
      tr.grow += dt;
      const k = Math.min(1, tr.grow / 1.2);
      tr.standing.scale.setScalar(Math.max(0.01, k));
      tr.group.updateMatrixWorld(true);
      if (k >= 1) tr.grow = -1;
    } else if (near && !tr.depleted) {
      if (tr.shake > 0) tr.shake = Math.max(0, tr.shake - 0.016 * 2.2);
      tr.canopy.rotation.z = Math.sin(t * 0.9 + tr.sway) * 0.025 + (tr.shake || 0) * Math.sin(t * 38) * 0.12;
      tr.canopy.rotation.x = Math.cos(t * 0.7 + tr.sway) * 0.02;
      tr.group.updateMatrixWorld(true);
    }
  }
  for (const rk of W.rocks) if (!rk.cave) rk.group.visible = Math.abs(rk.pos.x - px) < 230 && Math.abs(rk.pos.z - pz) < 230;
  // Respawns
  for (const r of G.resources) if (r.depleted && t >= r.respawnAt) restoreResource(r);
  // Fishing spots drift: every 90 s (on a shared wall clock, so every player sees the same spots) the fish move on
  const slot = Math.floor(Date.now() / 90000);
  W.spots.forEach((s, i) => { if (s.slot === slot) return; const first = s.slot === undefined; s.slot = slot; moveFishSpot(s, i, slot, first); });
  // Fishing spots shimmer
  for (const s of W.spots) {
    const ph = (t * 0.8 + s.phase) % 1;
    s.rings[0].scale.setScalar(0.6 + ph * 1.6);
    s.rings[0].material.opacity = 0.7 * (1 - ph);
    const ph2 = (ph + 0.5) % 1;
    s.rings[1].scale.setScalar(0.6 + ph2 * 1.6);
    s.rings[1].material.opacity = 0.7 * (1 - ph2);
    s.glow.material.opacity = 0.18 + Math.sin(t * 3 + s.phase) * 0.08;
    if (G.fx && Math.random() < dt * 1.5 && Math.abs(s.pos.x - px) < 40 && Math.abs(s.pos.z - pz) < 40) {
      G.fx.burst(s.pos.x, WATER_LEVEL + 0.1, s.pos.z, { count: 3, color: 0xdff6ff, speed: 1.2, up: 2, life: 0.6, size: 0.12, gravity: 6 });
    }
  }
  // Fire flicker & embers
  for (const f of W.flames) {
    f.flames.forEach((fl, i) => {
      const s = 0.85 + Math.sin(t * (9 + i * 3) + f.phase + i) * 0.15 + Math.sin(t * 23 + i) * 0.06;
      fl.scale.set(1, s, 1);
      fl.rotation.y = t * (1 + i);
    });
    if (G.fx && Math.random() < dt * 8 && Math.abs(f.x - px) < 40 && Math.abs(f.z - pz) < 40) {
      G.fx.burst(f.x, f.y + 0.8, f.z, { count: 1, color: Math.random() < 0.5 ? 0xffa030 : 0xffe070, speed: 0.4, up: 1.8, life: 1.1, size: 0.12, gravity: -0.5 });
    }
  }
  for (const l of W.lights) {
    if (l.userData.kind === 'fire') l.intensity = l.userData.base * (0.85 + Math.sin(t * 11 + l.id) * 0.1 + Math.sin(t * 27) * 0.05) * (gfx().lights && (G.settings.fx || {}).dyn !== false ? 1 : 0);
    else if (l.userData.kind === 'night') l.intensity = night * (l.color.b > 0.8 ? 1.2 : 1.6) * (gfx().lights && (G.settings.fx || {}).dyn !== false ? 1 : 0);
  }
  updateLightPool(px, pz);
  // Fountain spray
  fountainT += dt;
  if (W.fountain && W.fountain.sheet) {
    const F = W.fountain, near = Math.abs(px - F.x) < 90 && Math.abs(pz - F.z) < 90;
    F.sheet.visible = F.jet.visible = F.foam.visible = near;
    if (near) {
      F.sheet.material.uniforms.uTime.value = t; F.jet.material.uniforms.uTime.value = t;
      F.jet.scale.y = 0.9 + Math.sin(t * 3.1) * 0.12;
      F.ripples.forEach((r, i) => { const ph = (t * 0.55 + i / 3) % 1; r.scale.setScalar(1.0 + ph * 1.9); r.material.opacity = 0.55 * (1 - ph) * (ph < 0.08 ? ph / 0.08 : 1); r.visible = true; });
      F.foam.material.opacity = 0.28 + Math.sin(t * 2.4) * 0.08;
    } else F.ripples.forEach((r) => { r.visible = false; });
  }
  if (G.fx && W.fountain && fountainT > 0.05 && Math.abs(px) < 50 && Math.abs(pz) < 50) {
    fountainT = 0;
    const F = W.fountain, a = Math.random() * Math.PI * 2;
    // the jet from the top, droplets dripping off the bowl rim, and splashes where the sheet lands
    G.fx.burst(F.x, F.y + 0.6, F.z, { count: 2, color: 0xcfeeff, speed: 0.7, up: 3.4, life: 1.0, size: 0.13, gravity: 9 });
    G.fx.burst(F.x + Math.sin(a) * 1.2, F.y - 0.2, F.z + Math.cos(a) * 1.2, { count: 1, color: 0xe8f8ff, speed: 0.5, up: 0.3, life: 0.7, size: 0.11, gravity: 8 });
    G.fx.burst(F.x + Math.sin(a) * 1.5, F.base + 1.0, F.z + Math.cos(a) * 1.5, { count: 2, color: 0xffffff, speed: 0.6, up: 1.4, life: 0.5, size: 0.1, gravity: 6 });
    if (Math.random() < 0.25) G.fx.burst(F.x, F.base + 1.6, F.z, { count: 1, color: 0xe6f6ff, speed: 0.8, up: 0.5, life: 1.6, size: 0.32, gravity: -0.35 });   // a little mist
  }
  // Night glow
  if (W.glowMat) W.glowMat.color.setScalar(lerp(0.55, 1.35, night));
  // Roofs hide when the player is inside
  for (const r of W.roofs) r.mesh.visible = !(px > r.x0 - 0.4 && px < r.x1 + 0.4 && pz > r.z0 - 0.4 && pz < r.z1 + 0.4); // a little margin so the roof lifts as you reach the door
  updateNPCs(dt);
}

// ---------------------------------------------------------------------------
// Minimap
// ---------------------------------------------------------------------------
/** Low-detail overview of the whole island (8 tiles per sample), upscaled into a 1 px/tile canvas. */
/** Low-res "how deep is the water here" map used by the water shader for soft shorelines. */
function buildShoreMap() {
  const STEP = 3, N = Math.ceil(GRID / STEP);
  const data = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = -HALF + (i + 0.5) * STEP, z = -HALF + (j + 0.5) * STEP;
    const wl = waterLevelAt(x, z);
    const d = wl === null ? 0 : Math.max(0, wl - heightAt(x, z));
    data[i + j * N] = Math.min(255, Math.round((d / 1.2) * 255));
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  for (const m of W.waterMats) { if (m.userData.basin) continue; m.uniforms.uShore.value = tex; m.uniforms.uShoreOn.value = 1; }
}

const MAP_RES = 2;
function buildOverviewMap() {
  const S = 400;   // a coarse first look (the sharp tiles are painted in the background right after): a quarter of the loading work
  const small = document.createElement('canvas');
  small.width = small.height = S;
  const sctx = small.getContext('2d');
  const img = sctx.createImageData(S, S);
  renderMapBlock(-HALF, -HALF, S, GRID / S, 10, img.data);
  sctx.putImageData(img, 0, 0);
  const cv = document.createElement('canvas');
  cv.width = cv.height = GRID * MAP_RES;
  const ctx = cv.getContext('2d');
  ctx.setTransform(MAP_RES, 0, 0, MAP_RES, 0, 0); // draw in world units; the canvas holds MAP_RES pixels per unit
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(small, 0, 0, GRID, GRID);
  // River drawn crisply on top of the coarse overview
  ctx.strokeStyle = 'rgb(52,110,190)';
  ctx.lineWidth = 13;
  ctx.beginPath();
  for (let z = -HALF; z <= HALF; z += 4) { const x = riverX(z) + HALF; if (z === -HALF) ctx.moveTo(x, 0); else ctx.lineTo(x, z + HALF); }
  ctx.stroke();
  W.mapCanvas = cv;
  W.mapCtx = ctx;
  drawMapOverlays(ctx, null);
  const pend = W.pendingTiles;
  W.pendingTiles = [];
  // (the sharp map tiles are painted AFTER the game has opened, a few per moment, never all at once during loading)
  // Paint the rest of the island in the background (nearest chunks first) so the whole map is sharp, not just where you've been
  const order = [];
  for (let j = 0; j < NCH; j++) for (let i = 0; i < NCH; i++) order.push({ x0: i * CHUNK - HALF, z0: j * CHUNK - HALF });
  order.sort((a, b) => Math.hypot(a.x0 + CHUNK / 2, a.z0 + CHUNK / 2) - Math.hypot(b.x0 + CHUNK / 2, b.z0 + CHUNK / 2));
  let qi = 0;
  // Each sharp tile samples ~20,000 terrain points. Painting one every 25 ms kept a phone's main thread busy for half a minute
  // after you logged in, so tiles are painted only in idle time and slowly, except while the world map is open (G.mapOpen).
  const paintNext = () => {
    if (qi >= order.length) return;
    const go = () => { paintChunkTile(order[qi++]); setTimeout(paintNext, G.mapOpen ? 30 : G.isMobile ? 900 : 250); };
    if (!G.mapOpen && window.requestIdleCallback) requestIdleCallback(go, { timeout: 4000 }); else go();
  };
  order.unshift(...pend);                               // the chunks built during loading first, then the rest, a few per moment
  setTimeout(paintNext, 2500);
}

/** Buildings, walls, bridges, docks and the PvP ditch. clip = {x0,z0,x1,z1} in world units or null. */
function drawMapOverlays(ctx, clip) {
  const hit = (x0, z0, x1, z1) => !clip || (x1 >= clip.x0 && x0 <= clip.x1 && z1 >= clip.z0 && z0 <= clip.z1);
  for (const f of W.mapFloors) if (hit(f.x0, f.z0, f.x1, f.z1) && !dungeonAt((f.x0 + f.x1) / 2, (f.z0 + f.z1) / 2, 3)) { ctx.fillStyle = f.color; ctx.fillRect(f.x0 + HALF, f.z0 + HALF, f.x1 - f.x0, f.z1 - f.z0); }
  // Roads as crisp lines on top of the blended ground
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const pass of [0, 1]) {
    ctx.strokeStyle = pass ? 'rgba(196,166,114,0.95)' : 'rgba(70,52,30,0.55)';
    ctx.lineWidth = pass ? 2.2 : 3.4;
    ctx.beginPath();
    for (const [ax, az, bx, bz] of SEGS) {
      if (!hit(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz))) continue;
      ctx.moveTo(ax + HALF, az + HALF); ctx.lineTo(bx + HALF, bz + HALF);
    }
    ctx.stroke();
  }
  ctx.fillStyle = '#8a6038';
  for (const b of W.bridges) if (hit(b.x0, b.z0, b.x1, b.z1)) ctx.fillRect(b.x0 + HALF, b.z0 + HALF, b.x1 - b.x0, b.z1 - b.z0);
  for (const d of W.docks) if (hit(d.x0, d.z0, d.x1, d.z1)) ctx.fillRect(d.x0 + HALF, d.z0 + HALF, d.x1 - d.x0, d.z1 - d.z0);
  for (const b of W.buildingsMap) {
    if (!hit(b.x0, b.z0, b.x1, b.z1) || dungeonAt((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, 3)) continue;
    ctx.fillStyle = b.color === '#6e5440' ? '#7a6250' : b.color;
    ctx.fillRect(b.x0 + HALF, b.z0 + HALF, b.x1 - b.x0, b.z1 - b.z0);
    ctx.strokeStyle = '#2a1e14';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(b.x0 + HALF, b.z0 + HALF, b.x1 - b.x0, b.z1 - b.z0);
  }
  ctx.strokeStyle = '#d8d0c0';
  ctx.lineWidth = 1.6;
  for (const [ax, az, bx, bz] of W.wallsMap) {
    if (!hit(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz))) continue;
    if (dungeonAt((ax + bx) / 2, (az + bz) / 2, 3)) continue;     // dungeon walls are only drawn while you are inside (see drawDungeonMap)
    ctx.beginPath(); ctx.moveTo(ax + HALF, az + HALF); ctx.lineTo(bx + HALF, bz + HALF); ctx.stroke();
  }
  ctx.strokeStyle = '#1a0a05';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, WILD_Z + HALF); ctx.lineTo(WILD_X + HALF, WILD_Z + HALF); ctx.lineTo(WILD_X + HALF, 0); ctx.stroke();
}

const tileCv = document.createElement('canvas');
tileCv.width = tileCv.height = CHUNK;
const tileCtx = tileCv.getContext('2d');
const tileImg = new ImageData(CHUNK, CHUNK);
/** Paints a streamed chunk onto the world map canvas at one pixel per tile (finer than the vertex grid). */
/**
 * Renders a square block of the world map into `out` (RGBA, size x size).
 * Colours are sampled every `step` units, box-blurred (radius R samples) so biomes blend together,
 * then relief-shaded from the un-blurred heights so mountains and valleys stay crisp.
 */
function renderMapBlock(x0, z0, size, step, R, out) {
  const M = R + 2, W2 = size + M * 2, C = 4;
  // channels: land r,g,b premultiplied by a land mask, and the mask itself (so water never bleeds into land colours)
  const col = new Float32Array(W2 * W2 * C), tmp = new Float32Array(W2 * W2 * C), hb = new Float32Array(W2 * W2), water = new Uint8Array(W2 * W2), wcol = new Uint8Array(W2 * W2 * 3);
  PLAIN_COLOR = true;
  for (let j = 0; j < W2; j++) for (let i = 0; i < W2; i++) {
    const x = x0 + (i - M + 0.5) * step, z = z0 + (j - M + 0.5) * step;
    const h = heightAt(x, z), wl = waterLevelAt(x, z);
    const k = i + j * W2, o = k * C;
    hb[k] = h;
    if (wl !== null && h < wl) {
      water[k] = 1;
      const sea = wl === WATER_LEVEL && Math.max(Math.abs(x), Math.abs(z)) > 520 && Math.abs(x - riverX(z)) > 12.5;
      wcol[k * 3] = sea ? 38 : wl > -1 ? 70 : 52; wcol[k * 3 + 1] = sea ? 86 : wl > -1 ? 96 : 110; wcol[k * 3 + 2] = sea ? 160 : wl > -1 ? 70 : 190;
    } else { const rgb = terrainColor(x, z, h, 0); col[o] = rgb[0]; col[o + 1] = rgb[1]; col[o + 2] = rgb[2]; col[o + 3] = 1; }
  }
  PLAIN_COLOR = false;
  const win = R * 2 + 1, cl = (v) => (v < 0 ? 0 : v > W2 - 1 ? W2 - 1 : v);
  for (let j = 0; j < W2; j++) for (let k = 0; k < C; k++) {
    let sum = 0;
    for (let i = -R; i <= R; i++) sum += col[(cl(i) + j * W2) * C + k];
    for (let i = 0; i < W2; i++) { tmp[(i + j * W2) * C + k] = sum; sum += col[(cl(i + R + 1) + j * W2) * C + k] - col[(cl(i - R) + j * W2) * C + k]; }
  }
  const bl = new Float32Array(C);
  for (let i = M; i < M + size; i++) {
    bl.fill(0);
    // vertical pass for this column, carried down the rows we keep
    const sums = [0, 0, 0, 0];
    for (let k = 0; k < C; k++) for (let j = M - R; j <= M + R; j++) sums[k] += tmp[(i + cl(j) * W2) * C + k];
    for (let j = M; j < M + size; j++) {
      const idx = ((i - M) + (j - M) * size) * 4, kk = i + j * W2;
      if (water[kk]) { out[idx] = wcol[kk * 3]; out[idx + 1] = wcol[kk * 3 + 1]; out[idx + 2] = wcol[kk * 3 + 2]; }
      else {
        const m = sums[3];
        let r, g, b;
        if (m > 1e-3) { r = sums[0] / m; g = sums[1] / m; b = sums[2] / m; } else { r = col[kk * C]; g = col[kk * C + 1]; b = col[kk * C + 2]; }
        // relief shading (light from the north-west)
        const gx = (hb[kk + 1] - hb[kk - 1]) / (2 * step), gz = (hb[kk + W2] - hb[kk - W2]) / (2 * step);
        let sh = 1 - 0.42 * (gx * 0.7 + gz * 0.7);
        sh = sh < 0.62 ? 0.62 : sh > 1.35 ? 1.35 : sh;
        out[idx] = Math.min(255, r * sh); out[idx + 1] = Math.min(255, g * sh); out[idx + 2] = Math.min(255, b * sh);
      }
      for (let k = 0; k < C; k++) sums[k] += tmp[(i + cl(j + R + 1) * W2) * C + k] - tmp[(i + cl(j - R) * W2) * C + k];
    }
  }
  for (let o = 3; o < out.length; o += 4) out[o] = 255;
}

const paintedTiles = new Set();
/** Map tiles for chunks the player has actually been near: painted soon (one per idle moment), ahead of the slow background pass. */
const tilePrio = [];
let prioBusy = false;
function queueTile(c) {
  if (!W.mapCtx) { W.pendingTiles.push(c); return; }
  tilePrio.push(c);
  if (prioBusy) return;
  prioBusy = true;
  const step = () => {
    const nx = tilePrio.shift();
    if (!nx) { prioBusy = false; return; }
    paintChunkTile(nx);
    setTimeout(() => (window.requestIdleCallback ? requestIdleCallback(step, { timeout: 400 }) : step()), G.started ? 120 : 400);
  };
  setTimeout(step, G.started ? 50 : 3000);
}
function paintChunkTile(c) {
  if (!W.mapCtx) { W.pendingTiles.push(c); return; }
  const pkey = c.x0 + ',' + c.z0;
  if (paintedTiles.has(pkey)) return;
  paintedTiles.add(pkey);
  renderMapBlock(c.x0, c.z0, CHUNK, 1, 20, tileImg.data);
  tileCtx.putImageData(tileImg, 0, 0);
  const ctx = W.mapCtx;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(tileCv, 0, 0, CHUNK, CHUNK, c.x0 + HALF, c.z0 + HALF, CHUNK, CHUNK);
  ctx.save();
  ctx.beginPath();
  ctx.rect(c.x0 + HALF - 1, c.z0 + HALF - 1, CHUNK + 2, CHUNK + 2);
  ctx.clip();
  drawMapOverlays(ctx, { x0: c.x0 - 2, z0: c.z0 - 2, x1: c.x0 + CHUNK + 2, z1: c.z0 + CHUNK + 2 });
  ctx.restore();
}


const MM_SCALE = 1.9;
/** Draws one dungeon's floors and walls (on whatever is already painted). toX / toZ map world units to the canvas. */
/** Underground (inside a dungeon or mine): the sea, the land and its scenery are not drawn, so the dungeon floats in pure darkness. */
let ugWater = null, ugOn = false;
export function setUnderground(on) {
  if (!on && !ugOn) return;
  if (!ugWater) { ugWater = []; scene_.traverse((o) => { if (o.isMesh && W.waterMats.includes(o.material)) ugWater.push(o); }); }
  for (const m of ugWater) m.visible = !on;
  for (const m of W.terrainMeshes) m.visible = !on;
  for (const c of chunks) if (c && c.decorMeshes) for (const m of c.decorMeshes) m.visible = !on;
  ugOn = on;
}
export function drawDungeonMap(ctx, dz, toX, toZ, k) {
  for (const f of W.mapFloors) {
    const cx = (f.x0 + f.x1) / 2, cz = (f.z0 + f.z1) / 2;
    if (dungeonAt(cx, cz, 3) !== dz) continue;
    ctx.fillStyle = f.color; ctx.fillRect(toX(f.x0), toZ(f.z0), (f.x1 - f.x0) * k, (f.z1 - f.z0) * k);
  }
  ctx.strokeStyle = '#d8d0c0'; ctx.lineWidth = Math.max(1, k * 0.9);
  for (const [ax, az, bx, bz] of W.wallsMap) {
    if (dungeonAt((ax + bx) / 2, (az + bz) / 2, 3) !== dz) continue;
    ctx.beginPath(); ctx.moveTo(toX(ax), toZ(az)); ctx.lineTo(toX(bx), toZ(bz)); ctx.stroke();
  }
}
export function drawMinimap(ctx, size, yaw) {
  const p = G.player;
  if (!p || !W.mapCanvas) return;
  const r = size / 2;
  ctx.save();
  ctx.clearRect(0, 0, size, size);
  ctx.beginPath();
  ctx.arc(r, r, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  ctx.translate(r, r);
  ctx.rotate(yaw);
  ctx.imageSmoothingEnabled = true;
  const R = Math.ceil((r / MM_SCALE) * 1.5);
  const sx = Math.max(0, Math.floor(p.pos.x + HALF - R)), sy = Math.max(0, Math.floor(p.pos.z + HALF - R));
  const sw = Math.min(GRID - sx, R * 2), sh = Math.min(GRID - sy, R * 2);
  const inDg = dungeonAt(p.pos.x, p.pos.z);
  if (inDg) drawDungeonMap(ctx, inDg, (x) => (x - p.pos.x) * MM_SCALE, (z) => (z - p.pos.z) * MM_SCALE, MM_SCALE);   // underground: only this dungeon, on black
  else if (sw > 0 && sh > 0) ctx.drawImage(W.mapCanvas, sx * MAP_RES, sy * MAP_RES, sw * MAP_RES, sh * MAP_RES, (sx - (p.pos.x + HALF)) * MM_SCALE, (sy - (p.pos.z + HALF)) * MM_SCALE, sw * MM_SCALE, sh * MM_SCALE);
  const range = r / MM_SCALE + 2;
  const dot = (x, z, color, s = 3) => {
    const dx = x - p.pos.x, dz = z - p.pos.z;
    if (Math.abs(dx) > range || Math.abs(dz) > range) return;
    ctx.fillStyle = cbColor(color);
    ctx.fillRect(dx * MM_SCALE - s / 2, dz * MM_SCALE - s / 2, s, s);
  };
  for (const tr of W.trees) if (!tr.depleted) dot(tr.pos.x, tr.pos.z, '#1fbf3a', 4);
  for (const rk of W.rocks) dot(rk.pos.x, rk.pos.z, rk.depleted ? '#555' : rk.minimap, 4);
  for (const s of W.spots) dot(s.pos.x, s.pos.z, '#59c6ff', 4);
  for (const gi of G.groundItems) dot(gi.pos.x, gi.pos.z, '#ff5a3a', 3);
  for (const n of G.npcs) dot(n.pos.x, n.pos.z, '#ffff00', 4);
  for (const e of G.enemies) if (!e.dead) dot(e.pos.x, e.pos.z, '#ff2020', 4);
  for (const rp of G.remotePlayers.values()) dot(rp.pos.x, rp.pos.z, '#ffffff', 4);
  // gold star on your quest's objective (pinned to the rim of the minimap when it is out of view)
  const obj = G.questObjective && G.questObjective();
  if (obj) {
    let sx2 = (obj.x - p.pos.x) * MM_SCALE, sy2 = (obj.z - p.pos.z) * MM_SCALE;
    const dist = Math.hypot(sx2, sy2), lim = r - 11;
    if (dist > lim) { sx2 *= lim / dist; sy2 *= lim / dist; }
    ctx.save(); ctx.translate(sx2, sy2); ctx.rotate(-yaw);              // keep the star upright while the map turns
    ctx.font = 'bold 17px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 3; ctx.strokeStyle = '#000'; ctx.strokeText('★', 0, 0); ctx.fillStyle = '#ffe040'; ctx.fillText('★', 0, 0);
    ctx.restore();
  }
  if (G.flag) {
    const dx = G.flag.x - p.pos.x, dz = G.flag.z - p.pos.z;
    ctx.fillStyle = '#ff3030';
    ctx.fillRect(dx * MM_SCALE - 1, dz * MM_SCALE - 7, 2, 8);
    ctx.fillRect(dx * MM_SCALE, dz * MM_SCALE - 7, 5, 3);
  }
  ctx.restore();
  // Player arrow (screen space)
  ctx.save();
  ctx.translate(r, r);
  ctx.rotate(-(p.rotY) + yaw + Math.PI);
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, -7); ctx.lineTo(5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5, 6); ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.restore();
}

/** Convert a minimap click (pixels from top-left) to world coordinates. */
export function minimapToWorld(sx, sy, size, yaw) {
  const p = G.player;
  const dx = (sx - size / 2) / MM_SCALE, dy = (sy - size / 2) / MM_SCALE;
  const c = Math.cos(-yaw), s = Math.sin(-yaw);
  return { x: p.pos.x + dx * c - dy * s, z: p.pos.z + dx * s + dy * c };
}

// ---------------------------------------------------------------------------
// World map labels. t: town | area | danger | water | road | svc | res | mon | lm
// min: smallest map zoom at which the label is shown.
// ---------------------------------------------------------------------------
const rv = riverX;
export const MAP_LABELS = [
  // Towns & regions
  { name: 'LUMHAVEN', x: 0, z: -2, t: 'town', min: 0 },
  { name: 'Lumhaven Chapel', x: 36, z: 44, t: 'area', min: 0.6 },
  { name: 'Giles\' Farm', x: -57, z: 33, t: 'area', min: 0.6 },
  { name: 'Goblin Village', x: -104, z: 2, t: 'area', min: 0.6 },
  { name: 'Hollowmere Crypt', x: -155, z: 28, t: 'danger', min: 0.6 },
  { name: 'The Ashen Circle', x: -150, z: -60, t: 'danger', min: 0.6 },
  { name: 'THE ASHLANDS (PvP)', x: -128, z: -132, t: 'danger', min: 0.6 },
  { name: 'Dwarven Mine', x: 8, z: -125, t: 'area', min: 0.6 },
  { name: 'Lumhaven Woods', x: 105, z: 18, t: 'area', min: 0.6 },
  { name: 'Lumhaven Fields', x: -10, z: 100, t: 'area', min: 0.6 },
  { name: 'Ironcrag Ridge', x: -52, z: -108, t: 'area', min: 0.8 },
  { name: 'Ironcrag Ridge', x: 68, z: -108, t: 'area', min: 0.8 },
  { name: 'River Lum', x: rv(100), z: 100, t: 'water', min: 0.6 },
  { name: 'River Lum', x: rv(-120), z: -120, t: 'water', min: 0.6 },
  { name: 'Lum Bridge', x: rv(0), z: -4, t: 'water', min: 1.6 },
  { name: 'North Bridge', x: rv(-44), z: -48, t: 'water', min: 1.6 },
  { name: 'Fisherman\'s Pier', x: rv(22) - 7, z: 17, t: 'water', min: 1.6 },
  { name: 'South Pier', x: rv(58) - 7, z: 53, t: 'water', min: 2.2 },
  { name: 'North Pier', x: rv(-14) - 7, z: -19, t: 'water', min: 2.2 },
  { name: 'Ashlands Border (Warning Ditch)', x: -60, z: -76, t: 'danger', min: 1.4 },
  { name: 'East Road', x: 82, z: -4, t: 'road', min: 2.4 },
  { name: 'North Road', x: 8, z: -62, t: 'road', min: 2.4 },
  { name: 'West Road', x: -62, z: 8, t: 'road', min: 2.4 },
  // Lumhaven landmarks & services
  { name: 'Bank & Trading Post', x: -16, z: 8, t: 'svc', min: 1.8 },
  { name: 'General Store', x: 16, z: 8, t: 'svc', min: 1.8 },
  { name: 'Quest Board', x: -6, z: 16, t: 'svc', min: 1.8 },
  { name: 'Captain Reyna (Combat Tutor / Armoury)', x: 11, z: 15, t: 'svc', min: 2.6 },
  { name: 'Seer Mirela', x: -10, z: -4, t: 'svc', min: 2.6 },
  { name: 'Castle Kitchen & Range', x: -19, z: -9, t: 'svc', min: 2.2 },
  { name: 'Fountain', x: 0, z: 5, t: 'lm', min: 2.6 },
  { name: 'The Keep', x: 0, z: -17, t: 'lm', min: 2.2 },
  { name: 'Training Dummies', x: 17, z: 15, t: 'lm', min: 3 },
  { name: 'Altar (restores Prayer)', x: 34, z: 56, t: 'svc', min: 1.8 },
  { name: 'Graveyard & Coffin', x: 52, z: 41, t: 'lm', min: 1.8 },
  { name: 'Cooking Fire', x: rv(17) - 14, z: 17, t: 'svc', min: 1.8 },
  // Farm
  { name: 'Chicken Coop', x: -43, z: 24, t: 'mon', min: 2.2 },
  { name: 'Cow Pen', x: -63, z: 43, t: 'mon', min: 2.2 },
  { name: 'Wheat Field', x: -75, z: 20, t: 'res', min: 2.2 },
  { name: 'Millstone', x: -56, z: 14, t: 'svc', min: 2.2 },
  { name: 'Farmhouse', x: -40, z: 44, t: 'lm', min: 2.4 },
  // Woods
  { name: 'Tree Grove', x: 49, z: 4, t: 'res', min: 2.2 },
  { name: 'Oak Grove', x: 75, z: 8, t: 'res', min: 2.2 },
  { name: 'Willow Bank', x: rv(12) - 12, z: 4, t: 'res', min: 2.6 },
  { name: 'Maple Grove', x: 128, z: 5, t: 'res', min: 2.2 },
  { name: 'Yew Grove', x: 160, z: 10, t: 'res', min: 2.2 },
  { name: 'Hermit Bram\'s Hut', x: 140, z: -40, t: 'svc', min: 2.2 },
  // Mine
  { name: 'Blacksmith: Furnace & Anvil', x: 24, z: -80, t: 'svc', min: 1.8 },
  { name: 'Copper Rocks', x: -10, z: -104, t: 'res', min: 2.4 },
  { name: 'Tin Rocks', x: 24, z: -104, t: 'res', min: 2.4 },
  { name: 'Iron Rocks', x: -7, z: -121, t: 'res', min: 2.4 },
  { name: 'Copper Rocks', x: -10, z: -145, t: 'res', min: 2.4 },
  { name: 'Tin Rocks', x: 24, z: -145, t: 'res', min: 2.4 },
  { name: 'Mine Entrance', x: 8, z: -167, t: 'lm', min: 2.4 },
  { name: 'Mithril Rocks (Ashlands)', x: -93, z: -115, t: 'res', min: 2.8 },
  { name: 'Adamantite Rocks (Ashlands)', x: -128, z: -148, t: 'res', min: 2.8 },
  // West
  { name: 'Goblin Camp Fire', x: -104, z: 3, t: 'lm', min: 2.6 },
  { name: 'Goblins', x: -102, z: -6, t: 'mon', min: 2.2 },
  { name: 'Crypt Gate', x: -130, z: 14, t: 'lm', min: 2 },
  { name: 'Skeletons', x: -146, z: 14, t: 'mon', min: 2.2 },
  { name: 'Lesser Demons', x: -168, z: 44, t: 'mon', min: 2.2 },
  { name: 'Gravewarden (Boss)', x: -178, z: 8, t: 'mon', min: 1.6 },
  { name: 'Vaz\'goroth (Demon)', x: -150, z: -45, t: 'mon', min: 1.6 },
  { name: 'Ashlands Skeletons', x: -108, z: -122, t: 'mon', min: 2.4 },
  { name: 'Ashlands Demons', x: -145, z: -141, t: 'mon', min: 2.4 },

  // ---- The far kingdoms ----
  { name: 'HIGHMARCH', x: 420, z: 398, t: 'town', min: 0 },
  { name: 'SALTMERE HARBOR', x: 612, z: 44, t: 'town', min: 0 },
  { name: 'QADIR OASIS', x: 0, z: 500, t: 'town', min: 0 },
  { name: 'HJALMAR\'S REST', x: 40, z: -578, t: 'town', min: 0 },
  { name: 'BOGWATER', x: -470, z: 20, t: 'town', min: 0 },
  { name: 'Frostspire Peaks', x: 70, z: -690, t: 'area', min: 0 },
  { name: 'Stormcrown Highlands', x: 470, z: -620, t: 'area', min: 0 },
  { name: 'Glimmerwood', x: 350, z: -150, t: 'area', min: 0 },
  { name: 'Verdant Vale', x: 330, z: 640, t: 'area', min: 0 },
  { name: 'Sandreach Desert', x: -60, z: 690, t: 'area', min: 0 },
  { name: 'Mirefen Swamp', x: -540, z: 150, t: 'area', min: 0 },
  { name: 'Duskhollow', x: -560, z: 580, t: 'danger', min: 0 },
  { name: 'Mount Cinder (PvP)', x: -560, z: -650, t: 'danger', min: 0 },
  { name: 'The Sapphire Coast', x: 650, z: -150, t: 'area', min: 0.5 },
  { name: 'The Sapphire Sea', x: 0, z: 770, t: 'water', min: 0 },
  { name: 'The Sapphire Sea', x: 770, z: 0, t: 'water', min: 0 },
  { name: 'The Sapphire Sea', x: -770, z: 0, t: 'water', min: 0 },
  { name: 'The Sapphire Sea', x: 0, z: -770, t: 'water', min: 0 },
  { name: 'The Frozen Mirror', x: -20, z: -470, t: 'water', min: 0.5 },
  { name: 'North Ford Bridge', x: rv(-390), z: -396, t: 'water', min: 1.6 },
  { name: 'Sunford Bridge', x: rv(470), z: 464, t: 'water', min: 1.6 },
  { name: 'Frostspire Road', x: 20, z: -300, t: 'road', min: 1.4 },
  { name: 'Harbour Road', x: 470, z: 12, t: 'road', min: 1.4 },
  { name: 'Desert Road', x: -2, z: 200, t: 'road', min: 1.4 },
  { name: 'Marsh Road', x: -260, z: 80, t: 'road', min: 1.4 },
  { name: 'Highmarch Road', x: 260, z: 170, t: 'road', min: 1.4 },
  { name: 'The Prism Spire', x: 520, z: -494, t: 'lm', min: 0.5 },
  { name: 'The Fae Circle', x: 380, z: -68, t: 'lm', min: 0.5 },
  { name: 'Colossus Remains', x: 150, z: -342, t: 'lm', min: 0.5 },
  { name: 'The Obsidian Ziggurat', x: 130, z: 648, t: 'danger', min: 0.5 },
  { name: 'The Sunken Colossus', x: -130, z: 370, t: 'lm', min: 0.5 },
  { name: 'Duskhollow Abbey', x: -450, z: 430, t: 'lm', min: 0.5 },
  { name: 'Smugglers\' Cove', x: 628, z: 240, t: 'mon', min: 0.8 },
  { name: 'Lighthouse', x: 650, z: -2, t: 'lm', min: 1.6 },
  { name: 'Windmill & Farmland', x: 330, z: 505, t: 'lm', min: 1.6 },
  { name: 'The Iron Stag', x: 420, z: 428, t: 'lm', min: 2.4 },
  { name: 'Cathedral (Altar)', x: 451, z: 452, t: 'svc', min: 2 },
  { name: 'Bank', x: 404, z: 412, t: 'svc', min: 2.2 },
  { name: 'Market', x: 442, z: 400, t: 'svc', min: 2.4 },
  { name: 'Bank', x: 606, z: 62, t: 'svc', min: 2.2 },
  { name: 'Tackle Shop', x: 626, z: 66, t: 'svc', min: 2.4 },
  { name: 'Deep-sea Fishing (Sharks)', x: 700, z: 62, t: 'res', min: 1.6 },
  { name: 'Bank', x: 18, z: 494, t: 'svc', min: 2.2 },
  { name: 'Merchant', x: -18, z: 492, t: 'svc', min: 2.4 },
  { name: 'Oasis Fishing', x: 0, z: 520, t: 'res', min: 2.2 },
  { name: 'Forge & Bank', x: 42, z: -588, t: 'svc', min: 2 },
  { name: 'Ice Fishing', x: -20, z: -458, t: 'res', min: 1.6 },
  { name: 'Coal, Iron & Mithril', x: 80, z: -620, t: 'res', min: 1.6 },
  { name: 'Adamantite Rocks', x: -36, z: -660, t: 'res', min: 1.8 },
  { name: 'Runite Rocks', x: 522, z: -545, t: 'res', min: 1.6 },
  { name: 'Runite Rocks (PvP)', x: -474, z: -362, t: 'res', min: 1.6 },
  { name: 'Runite Rocks', x: 162, z: 712, t: 'res', min: 1.8 },
  { name: 'Gold Rocks', x: -56, z: 446, t: 'res', min: 1.8 },
  { name: 'Elder Trees', x: 420, z: -132, t: 'res', min: 1.6 },
  { name: 'Elder Trees', x: 525, z: -405, t: 'res', min: 1.8 },
  { name: 'Archmage (Magic Shop)', x: 508, z: -468, t: 'svc', min: 2 },
  { name: 'Mother Moss (Magic Shop)', x: -470, z: 82, t: 'svc', min: 2 },
  { name: 'Bank', x: -470, z: 34, t: 'svc', min: 2.2 },
  { name: 'Frost Wolves', x: 90, z: -480, t: 'mon', min: 1.4 },
  { name: 'Ice Trolls', x: 150, z: -628, t: 'mon', min: 1.4 },
  { name: 'Crystal Golems', x: 520, z: -520, t: 'mon', min: 1.4 },
  { name: 'Glimmer Wisps', x: 380, z: -110, t: 'mon', min: 1.4 },
  { name: 'Sand Scorpions', x: 0, z: 615, t: 'mon', min: 1.4 },
  { name: 'Sand Wraiths', x: 130, z: 702, t: 'mon', min: 1.4 },
  { name: 'Desert Bandits', x: 0, z: 350, t: 'mon', min: 1.4 },
  { name: 'Bog Lurkers', x: -400, z: 130, t: 'mon', min: 1.4 },
  { name: 'Ghosts', x: -500, z: 490, t: 'mon', min: 1.4 },
  { name: 'Wraith Lord (Boss)', x: -450, z: 462, t: 'mon', min: 1 },
  { name: 'Fire Elementals', x: -460, z: -455, t: 'mon', min: 1.4 },
  { name: 'Ember Drake (Boss)', x: -400, z: -390, t: 'mon', min: 1 },
  { name: 'The World Tree', x: 300, z: -236, t: 'lm', min: 0.4 },
  { name: 'Sky Islands', x: 500, z: -600, t: 'lm', min: 0.4 },
  { name: 'Stone Arches', x: -60, z: 610, t: 'lm', min: 0.8 },
  { name: 'Waystone', x: 5, z: -10, t: 'svc', min: 2.6 },
  { name: 'Waystone', x: 47, z: -571, t: 'svc', min: 2.4 },
  { name: 'Waystone', x: 530, z: -468, t: 'svc', min: 2.4 },
  { name: 'Waystone', x: 392, z: -28, t: 'svc', min: 2.4 },
  { name: 'Waystone', x: 430, z: 439, t: 'svc', min: 2.4 },
  { name: 'Waystone', x: 604, z: 47, t: 'svc', min: 2.4 },
  { name: 'Waystone', x: 0, z: 551, t: 'svc', min: 2.4 },
  { name: 'Waystone', x: -484, z: 47, t: 'svc', min: 2.4 },
  { name: 'Waystone', x: -420, z: 409, t: 'svc', min: 2.4 },
];

// ---------------------------------------------------------------------------
// Toolkit used by realms.js to build the far kingdoms
// ---------------------------------------------------------------------------
export const WB = {
  get B() { return B; },
  get scene() { return scene_; },
  W, decks, setDeckInside, clipRoadsFromBox, blockInteriorProps, wheatField, flushFences, settleScenery, building, addFlatZone, addNPC, addTree, addRock, addFishSpot, addFireEntity, lantern, fence,
  registerEntity, blockCircle, blockRect, unblockRect, blockSeg, setRect, occMark, makeWaterMaterial,
  rr: (a, b) => rr(a, b), rng: () => rng(), Batcher, bridgeRoads,
  /** Runs fn on its own random stream, so later world generation is not shifted by additions. */
  withRng: (seed, fn) => { const keep = rng; rng = mulberry32(seed); try { return fn(); } finally { rng = keep; } },
};
