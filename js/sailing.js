// ============================================================================
// PureScape — sailing.js
// The Sailing skill: six ports round the Sapphire Sea. At any port a captain will
//   Charter  – take you to another port at once, for a fare (anyone can do this)
//   Sail     – lend you a ship that YOU sail along the coast, for Sailing XP (ports unlock by level)
// While you sail: trim the sails for a burst of speed, patch leaks before they slow you down,
// and haul in floating wreckage (salvage) as you pass it. Faster ships with every level.
// ============================================================================
import * as THREE from 'three';
import { G, Bus, log, popText, escapeHtml, formatNum } from './config.js';
import { Audio } from './audio.js';
import { SKILLS, SKILL_BY_ID, addXp, getLevel } from './skills.js';
import { defItem, ITEMS, addItem, canAdd, openModal, closeModal } from './inventory.js';
import { damagePlayer } from './combat.js';
import { WB, heightAt, isWalkable, WATER_LEVEL, HALF, registerEntity, unregisterEntity, roadDist } from './world.js';
import { CROPS } from './farming.js';
import { diaryDone } from './diaries.js';

// id, name, sailing level, a town to start from and a point out at sea in the port's direction
const PORT_DEFS = [
  ['saltmere', 'Saltmere Harbour', 1, null, null],
  ['qadir', 'Port Qadir', 30, [0, 560], [0, 800]],
  ['hjalmar', 'Hjalmar\'s Landing', 45, [40, -600], [40, -800]],
  ['highmarch', 'Highmarch Quay', 1, [602, 470], [602, 800]],
  ['duskhaven', 'Duskhaven Wharf', 60, [-560, 360], [-800, 360]],
  ['greymantle', 'Greymantle Docks', 15, [480, -560], [800, -560]],
];
export const PORTS = [];   // { id, name, lvl, root:{x,z}, end:{x,z}, u:[dx,dz] }

export function initSailing() {
  if (initSailing.done) return; initSailing.done = true;
  if (!SKILL_BY_ID.sailing) { const s = { id: 'sailing', name: 'Sailing', icon: '⛵', color: '#3a7ac0' }; SKILLS.push(s); SKILL_BY_ID.sailing = s; }
  defItem('captains_hat', { name: 'Captain\'s tricorn', value: 2500, type: 'armour', slot: 'head', bonus: { def: 2 }, icon: { shape: 'hat', color: '#2a2a3a' }, color3d: '#2a2a3a', examine: 'Fished out of the sea. Wear it with pride, captain. (+5% voyage speed)' });
  defItem('sea_chart', { name: 'Sea chart fragment', value: 120, type: 'misc', icon: { shape: 'sack', color: '#e8dcb8' }, examine: 'A torn piece of an old chart. Bring 5 to any captain for a reward.' });
  Bus.on('teleported', () => { if (voy) endVoyage(false, 'You leave the ship behind; the crew sail it home.', true); });
}

// ---- building the ports (called from extras.js while the world is built) ----------------------------
const wet = (x, z, d = 0.25) => heightAt(x, z) < WATER_LEVEL - d;
export function buildPorts(helpers) {
  const { joinRoad, clearTreesIn, MAP_LABELS, registerNpcLines } = helpers;
  const B = WB.B;
  for (const [id, name, lvl, from, to] of PORT_DEFS) {
    let root, end, u;
    if (!from) { root = { x: 642, z: 52 }; end = { x: 712, z: 52 }; u = [1, 0]; }   // Saltmere's long pier
    else {
      const L = Math.hypot(to[0] - from[0], to[1] - from[1]); let land = null;
      const at = (d) => ({ x: from[0] + (to[0] - from[0]) * d / L, z: from[1] + (to[1] - from[1]) * d / L });
      for (let d = 0, run = 0; d < L; d += 1) {          // the shore: the last dry ground before 60 units of open water (not a lake or a sandbar)
        const q = at(d); if (wet(q.x, q.z, 0.3)) { if (++run >= 60) break; } else { run = 0; if (heightAt(q.x, q.z) > WATER_LEVEL + 0.35) land = q; }
      }
      if (!land) continue;
      // the straightest pier: whichever axis reaches open water soonest and stays open
      const dx = Math.sign(to[0] - from[0]), dz = Math.sign(to[1] - from[1]);
      let best = null;
      for (const cu of [[dx, 0], [0, dz]]) {
        if (!cu[0] && !cu[1]) continue;
        let k = -1; for (let s = 2; s < 40; s++) if (wet(land.x + cu[0] * s, land.z + cu[1] * s, 0.5)) { k = s; break; }
        if (k < 0) continue;
        let open = true; for (let s = k; s < k + 50; s += 2) if (!wet(land.x + cu[0] * s, land.z + cu[1] * s, 0.2)) { open = false; break; }
        if (open && (!best || k < best.k)) best = { k, cu };
      }
      if (!best) continue;
      u = best.cu;
      const len = Math.max(16, best.k + 10);
      root = { x: Math.round(land.x - u[0] * 3), z: Math.round(land.z - u[1] * 3) };
      end = { x: root.x + u[0] * len, z: root.z + u[1] * len };
      clearTreesIn(root.x, root.z, 10, 10);
      const py = Math.max(heightAt(root.x, root.z) + 0.15, WATER_LEVEL + 0.9);
      const x0 = Math.min(root.x, end.x) - (u[1] ? 1.6 : 0), x1 = Math.max(root.x, end.x) + (u[1] ? 1.6 : 0), z0 = Math.min(root.z, end.z) - (u[0] ? 1.6 : 0), z1 = Math.max(root.z, end.z) + (u[0] ? 1.6 : 0);
      if (u[0]) for (let x = x0; x <= x1; x += 1) B.box(0.95, 0.18, 3.2, '#8a6038', x + 0.5, py - 0.09, root.z, 0, 'solid', 0.12);
      else for (let z = z0; z <= z1; z += 1) B.box(3.2, 0.18, 0.95, '#8a6038', root.x, py - 0.09, z + 0.5, 0, 'solid', 0.12);
      for (let s = 0; s <= len; s += 4) for (const o of [-1.5, 1.5]) { const px = root.x + u[0] * s + (u[1] ? o : 0), pz = root.z + u[1] * s + (u[0] ? o : 0); B.box(0.3, 4, 0.3, '#4e3420', px, py - 1.6, pz); }
      const deck = u[0] ? { x0, x1: x1 + 1, z0: root.z - 1.5, z1: root.z + 1.5 } : { x0: root.x - 1.5, x1: root.x + 1.5, z0, z1: z1 + 1 };
      WB.decks.push(Object.assign({ y: py, m: 0.35 }, deck));
      WB.setDeckInside(deck.x0, deck.z0, deck.x1, deck.z1);
      WB.W.docks.push({ x0: deck.x0, x1: deck.x1, z0: deck.z0, z1: deck.z1 });
      // a moored ship beside the pier end, a lamp post and a crate stack
      mooredShip(B, end.x + u[1] * 4.2 - u[0] * 4, end.z + u[0] * 4.2 - u[1] * 4, Math.atan2(u[0], u[1]));
      WB.lantern(root.x + u[1] * 2.2, root.z + u[0] * 2.2);
      for (let i = 0; i < 3; i++) B.box(0.9, 0.9, 0.9, '#7a5a32', root.x - u[1] * 2.4 - u[0] * i * 0.95, heightAt(root.x, root.z) + 0.45 + (i === 2 ? 0.9 : 0), root.z - u[0] * 2.4 - u[1] * (i % 2) * 0.95);
      joinRoad(root.x - u[0] * 3, root.z - u[1] * 3, 260);
      dressPier(B, root, u, len, py);
    }
    const port = { id, name, lvl, root, end, u };
    PORTS.push(port);
    const cx = root.x - u[0] * 3 + u[1] * 2.2, cz = root.z - u[1] * 3 + u[0] * 2.2, nid = 'captain_' + id;
    registerNpcLines({ [nid]: [`Captain of ${name}`, 'Fair winds! I can charter you a passage, or lend you a ship to sail yourself.', 'Sailing your own ship is the way to learn: trim the sails, patch the leaks and haul in any wreckage you pass.', 'Bring me 5 sea chart fragments from salvage and I will reward you well.'] });
    WB.addNPC(nid, `Captain ${['Marlow', 'Yusra', 'Brandr', 'Tobias', 'Nell', 'Corwin'][PORTS.length - 1]}`, cx, cz, { tunic: '#2a3a5a', legs: '#1a1a2a', hair: '#3a2a1a', beard: '#3a2a1a', gear: { head: 'captains_hat' } }, { wander: 0.6, extra: [{ label: 'Sail', fn: () => openPorts(port, 'sail') }, { label: 'Charter', fn: () => openPorts(port, 'charter') }, { label: 'Charts', fn: () => turnInCharts() }] });
    MAP_LABELS.push({ name: `⚓ ${name}`, x: root.x - u[0] * 8, z: root.z - u[1] * 8, t: 'lm', min: 0.5 });
  }
}
/**
 * A working harbour rather than a bare plank: mooring bollards and rope coils along the pier, barrels at the head, a
 * net-drying rack and a small harbour shack on the shore (only where there is dry, clear ground off the road).
 * No random colour jitter, so the rest of the world's layout is not shifted.
 */
function dressPier(B, root, u, len, py) {
  const P = [u[1], u[0]];                                   // across the pier
  const at = (s, o) => [root.x + u[0] * s + P[0] * o, root.z + u[1] * s + P[1] * o];
  for (let s = 6; s <= len - 2; s += 8) for (const o of [-1.35, 1.35]) {
    const [bx, bz] = at(s, o);
    B.cyl(0.16, 0.2, 0.55, 8, '#3a2a1a', bx, py + 0.27, bz, 'solid', 0); B.cyl(0.22, 0.22, 0.08, 8, '#2a1e12', bx, py + 0.56, bz, 'solid', 0);
  }
  { const [rx, rz] = at(len - 4, -0.9); B.cyl(0.42, 0.42, 0.12, 10, '#c8b080', rx, py + 0.06, rz, 'solid', 0); B.cyl(0.3, 0.3, 0.14, 10, '#b09868', rx, py + 0.12, rz, 'solid', 0); }   // a coil of rope
  { const [rx, rz] = at(10, 0.9); B.cyl(0.36, 0.36, 0.12, 10, '#c8b080', rx, py + 0.06, rz, 'solid', 0); }
  for (const [s, o] of [[1.2, 0.9], [2.1, 0.95], [1.6, 0.1]]) { const [bx, bz] = at(s, o); B.cyl(0.34, 0.3, 0.8, 10, '#7a5530', bx, py + 0.4, bz, 'solid', 0); B.cyl(0.35, 0.35, 0.05, 10, '#3a3a40', bx, py + 0.6, bz, 'solid', 0); }   // barrels at the head
  const dry = (x, z) => heightAt(x, z) > WATER_LEVEL + 0.45 && roadDist(x, z) > 3.2;
  // a net-drying rack on the shore
  { const [nx, nz] = at(-9, 8), ny = heightAt(nx, nz);   // well clear of the captain, who stands just off the pier
    if ([[0, 0], [-1.8, -1.8], [1.8, -1.8], [-1.8, 1.8], [1.8, 1.8]].every(([a, b]) => dry(nx + a, nz + b))) {
      for (const k of [-1.5, 1.5]) { const g0 = heightAt(nx + u[0] * k, nz + u[1] * k) - 0.4; B.box(0.14, ny + 2 - g0, 0.14, '#5a3e24', nx + u[0] * k, (ny + 2 + g0) / 2, nz + u[1] * k, 0, 'solid', 0); }   // posts reach the ground wherever it is
      B.box(u[0] ? 3.2 : 0.1, 0.1, u[0] ? 0.1 : 3.2, '#5a3e24', nx, ny + 1.95, nz, 0, 'solid', 0);
      B.box(u[0] ? 2.9 : 0.04, 1.5, u[0] ? 0.04 : 2.9, '#5a7a6a', nx, ny + 1.2, nz, 0, 'solid', 0);
      for (let i = 0; i < 4; i++) B.box(u[0] ? 0.08 : 0.08, 0.08, 0.08, '#d0b060', nx + u[0] * (-1.1 + i * 0.7), ny + 0.5, nz + u[1] * (-1.1 + i * 0.7), 0, 'solid', 0);   // cork floats
      WB.blockRect(nx - 1.7, nz - 1.7, nx + 1.7, nz + 1.7);
    } }
  // the harbour shack: plank walls, a door, a lit window and a pitched roof
  { const [hx, hz] = at(-8, -6.5), w = 3.4, d = 3.0, hy = Math.max(...[[0, 0], [-1.7, -1.5], [1.7, -1.5], [-1.7, 1.5], [1.7, 1.5]].map(([a, b]) => heightAt(hx + a, hz + b)));   // the floor at the highest corner
    const ok = [[0, 0], [-2, -2], [2, -2], [-2, 2], [2, 2]].every(([a, b]) => dry(hx + a, hz + b) && Math.abs(heightAt(hx + a, hz + b) - hy) < 0.8);
    if (ok) {
      B.box(w, 2.2, d, '#8a6a46', hx, hy + 1.4, hz, 0, 'solid', 0);
      { const lo = Math.min(...[[-1.7, -1.5], [1.7, -1.5], [-1.7, 1.5], [1.7, 1.5]].map(([a, b]) => heightAt(hx + a, hz + b))) - 0.4; B.box(w + 0.15, hy + 0.3 - lo, d + 0.15, '#5a3e24', hx, (hy + 0.3 + lo) / 2, hz, 0, 'solid', 0); }   // a stone footing down to the lowest corner
      B.boxR(w + 0.6, 0.14, d * 0.62, '#6a3a2a', hx, hy + 2.85, hz - d * 0.27, 0.62, 0, 0, 'solid', 0);
      B.boxR(w + 0.6, 0.14, d * 0.62, '#6a3a2a', hx, hy + 2.85, hz + d * 0.27, -0.62, 0, 0, 'solid', 0);
      // the door and a lit window on the side facing the pier
      const fx = u[0] ? hx + Math.sign(u[0]) * (w / 2 + 0.03) : hx, fz = u[1] ? hz + Math.sign(u[1]) * (d / 2 + 0.03) : hz, fr = u[0] ? Math.PI / 2 : 0;
      B.box(0.9, 1.6, 0.06, '#4a3220', fx - P[0] * 0.6, hy + 1.1, fz - P[1] * 0.6, fr, 'solid', 0);
      B.box(0.7, 0.55, 0.06, '#d8b060', fx + P[0] * 0.8, hy + 1.75, fz + P[1] * 0.8, fr, 'glow', 0);
      { const sx = hx - w / 2 - 0.6, sz = hz + d / 2 + 0.3, g0 = heightAt(sx, sz); B.box(0.12, 2.0, 0.12, '#5a3e24', sx, g0 + 0.6, sz, 0, 'solid', 0); B.box(1.1, 0.5, 0.06, '#a07a48', sx, g0 + 1.5, sz, 0, 'solid', 0); }   // the harbour sign
      WB.blockRect(hx - w / 2 - 0.2, hz - d / 2 - 0.2, hx + w / 2 + 0.2, hz + d / 2 + 0.2);
    } }
}
function mooredShip(B, x, z, rot) {
  const y = WATER_LEVEL;
  const R = (lx, lz) => [x + Math.sin(rot) * lz + Math.cos(rot) * lx, z + Math.cos(rot) * lz - Math.sin(rot) * lx];
  const at = (w, h, d, c, lx, ly, lz) => { const [px, pz] = R(lx, lz); B.box(w, h, d, c, px, y + ly, pz, rot); };
  at(2.6, 1.0, 8, '#6a4a2a', 0, 0.1, 0); at(2.2, 0.2, 7, '#9a7a4a', 0, 0.62, 0); at(1.6, 0.8, 1.4, '#6a4a2a', 0, 0.3, 4.4);
  const [mx, mz] = R(0, 0.4); B.cyl(0.12, 0.14, 6, 6, '#5a3a1a', mx, y + 3.6, mz); at(3.0, 3.6, 0.08, '#f0ece0', 0, 4.0, 0.5);
}

// ---- the port menu ------------------------------------------------------------------------------------
/** Where you step ashore: the nearest open ground behind the pier. */
function landing(port) {
  if (port.land) return port.land;
  const bx = port.root.x - port.u[0] * 1.5, bz = port.root.z - port.u[1] * 1.5;
  for (let r = 0; r <= 10; r += 0.5) for (let k = 0; k < (r ? 16 : 1); k++) { const x = bx + Math.sin(k * 0.3927) * r - port.u[0] * r * 0.5, z = bz + Math.cos(k * 0.3927) * r - port.u[1] * r * 0.5; if (isWalkable(x, z)) return (port.land = { x, z }); }
  return (port.land = { x: bx, z: bz });
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const fare = (a, b) => Math.round((20 + Math.round(routeLength(a, b) / 8)) * (diaryDone('coast', 1) ? 0.5 : 1));
function openPorts(from, mode) {
  const lvl = getLevel('sailing');
  openModal(mode === 'sail' ? '⛵ Sail a ship' : '⚓ Charter a passage', (body) => {
    const rows = PORTS.filter((p) => p !== from).map((p) => {
      const ok = mode === 'charter' || (lvl >= p.lvl && lvl >= from.lvl), len = routeLength(from, p);
      const sub = mode === 'charter' ? `${formatNum(fare(from, p))} gp · instant` : `Sailing ${p.lvl} · about ${Math.round(len / speedFor())} s · ~${voyageXp(len)} xp`;
      return `<button class="btn sail-port ${ok ? '' : 'off'}" data-p="${p.id}" ${ok ? '' : 'disabled'}><b>${ok ? '⚓' : '🔒'} ${escapeHtml(p.name)}</b><small>${sub}</small></button>`;
    }).join('');
    body.innerHTML = `<p class="muted">${mode === 'sail' ? `You sail the ship yourself. Your Sailing level: <b>${lvl}</b>. Ports unlock as you level.` : 'The captain sails you there straight away. Anyone can charter.'}</p><div class="sail-ports">${rows}</div>`;
    body.querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => {
      const to = PORTS.find((p) => p.id === b.dataset.p); closeModal();
      if (mode === 'charter') return charter(from, to);
      startVoyage(from, to);
    }));
  });
}
function charter(from, to) {
  const cost = fare(from, to);
  if ((G.coins || 0) < cost) return log(`You need ${formatNum(cost)} coins for that passage.`, { color: '#ff6060' });
  G.coins -= cost; Bus.emit('inventory'); G.dirty = true;
  Audio.teleport?.(); { const l = landing(to); G.player.teleport(l.x, l.z); }
  log(`You pay ${formatNum(cost)} coins and the captain sails you to ${to.name}.`, { color: '#9fe0ff' });
}
function turnInCharts() {
  const n = (G.inventory || []).filter((s) => s && s.id === 'sea_chart').length;
  if (n < 5) return log(`The captain wants 5 sea chart fragments; you have ${n}. Salvage wreckage at sea to find them.`, { color: '#ffd24a' });
  for (let k = 0; k < 5; k++) { const i = G.inventory.findIndex((s) => s && s.id === 'sea_chart'); G.inventory[i] = null; }
  addXp('sailing', 400); G.coins = (G.coins || 0) + 2000; Bus.emit('inventory'); G.dirty = true;
  if (Math.random() < 0.25 && canAdd('captains_hat')) { addItem('captains_hat', 1); log('"A fine chart! Take my spare tricorn too."', { color: '#ffd24a' }); }
  log('The captain pieces the chart together: +400 Sailing XP and 2,000 coins.', { color: '#6fe08a' });
}

// ---- routes: out from the pier, round the coast on the open sea, in to the other pier -------------------
const ringPt = (a) => { const c = Math.cos(a), s = Math.sin(a), r = 0.9625 * HALF / Math.pow(Math.abs(c) ** 5 + Math.abs(s) ** 5, 0.2); return { x: c * r, z: s * r }; };
function route(a, b) {
  const outA = { x: a.end.x + a.u[0] * 50, z: a.end.z + a.u[1] * 50 }, outB = { x: b.end.x + b.u[0] * 50, z: b.end.z + b.u[1] * 50 };
  const ta = Math.atan2(outA.z, outA.x), tb = Math.atan2(outB.z, outB.x);
  let d = tb - ta; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
  const pts = [{ x: a.end.x + a.u[0] * 5, z: a.end.z + a.u[1] * 5 }, outA];
  const n = Math.max(1, Math.ceil(Math.abs(d) / 0.05));
  for (let i = 0; i <= n; i++) pts.push(ringPt(ta + d * i / n));
  pts.push(outB, { x: b.end.x + b.u[0] * 5, z: b.end.z + b.u[1] * 5 });
  return pts;
}
function routeLength(a, b) { const r = route(a, b); let L = 0; for (let i = 1; i < r.length; i++) L += dist(r[i - 1], r[i]); return L; }
const speedFor = () => (20 + getLevel('sailing') * 0.22) * (G.equipment?.head?.id === 'captains_hat' ? 1.05 : 1) * (diaryDone('coast', 2) ? 1.1 : 1);
const voyageXp = (len) => Math.round(len * 0.1 * (1 + getLevel('sailing') / 50));

// ---- the voyage --------------------------------------------------------------------------------------
let voy = null;   // { from, to, pts, seg, along, total, done, ship, boost, leak, salvage:[], hud }
export function shipModel() {
  const g = new THREE.Group(), M = (c) => new THREE.MeshLambertMaterial({ color: new THREE.Color(c) });
  const box = (w, h, d, c, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), M(c)); m.position.set(x, y, z); g.add(m); return m; };
  box(3.2, 1.2, 10, '#5a3a1e', 0, 0.2, 0); box(2.8, 0.2, 9.2, '#a07a4a', 0, 0.85, 0);
  for (const s of [-1, 1]) box(0.2, 0.5, 9.4, '#6a4a2a', s * 1.5, 1.1, 0);
  const bow = new THREE.Mesh(new THREE.ConeGeometry(1.6, 3, 4), M('#5a3a1e')); bow.rotation.set(Math.PI / 2, Math.PI / 4, 0); bow.scale.set(1, 1, 0.55); bow.position.set(0, 0.25, 6.2); g.add(bow);
  box(2.6, 1.2, 2.2, '#6a4a2a', 0, 1.4, -3.6);   // the stern cabin
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 8, 8), M('#4a2e14')); mast.position.set(0, 4.8, 0.8); g.add(mast);
  const sail = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.6, 6, 4), new THREE.MeshLambertMaterial({ color: 0xf2eee0, side: THREE.DoubleSide })); sail.position.set(0, 5.2, 1.0); g.add(sail);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.6), new THREE.MeshLambertMaterial({ color: 0x3a7ac0, side: THREE.DoubleSide })); flag.position.set(0.5, 8.9, 0.8); g.add(flag);
  box(0.12, 0.12, 4.6, '#4a2e14', 0, 7.5, 0.95);
  g.userData = { sail, flag };
  return g;
}
const $ = (id) => document.getElementById(id);
function startVoyage(from, to) {
  const p = G.player; if (!p || p.dead || voy) return;
  if (G.time < (p.inCombatUntil || 0)) return log('You can\'t set sail during combat.', { color: '#ff6060' });
  const pts = route(from, to);
  let total = 0; for (let i = 1; i < pts.length; i++) total += dist(pts[i - 1], pts[i]);
  const ship = shipModel(); WB.scene.add(ship);
  G.sailSafe = landing(from);
  voy = { from, to, pts, seg: 1, along: 0, total, travelled: 0, ship, x: pts[0].x, z: pts[0].z, rot: Math.atan2(pts[1].x - pts[0].x, pts[1].z - pts[0].z), boost: 0, trimCd: 0, leak: null, nextLeak: 18 + Math.random() * 10, nextSalvage: 3, salvage: [], t: 0, slow: 1 };
  p.stopActions?.(); p.stopMoving?.(); p.ride = { x: voy.x, y: WATER_LEVEL + 1, z: voy.z, rot: voy.rot };
  import('./controls.js').then((c) => { if (!c.cam || !voy) return; voy.camWas = c.cam.dist; if (c.cam.dist < 16) { c.cam.maxDist = Math.max(c.cam.maxDist || 0, 18); c.cam.dist = 16; } }).catch(() => {});   // pull the camera back so the sail never fills the screen
  buildHud();
  Audio.click?.();
  log(`You take the helm and set sail for ${to.name}. Trim the sails for speed, patch leaks, and click wreckage to salvage it.`, { color: '#9fe0ff' });
}
function buildHud() {
  let h = $('sail-hud'); if (!h) { h = document.createElement('div'); h.id = 'sail-hud'; document.getElementById('app')?.appendChild(h); }
  h.innerHTML = `<div class="sh-top">⛵ <b>${escapeHtml(voy.to.name)}</b> <span id="sh-pct">0%</span></div><div class="sh-bar"><i id="sh-fill"></i></div>
    <div class="sh-btns"><button class="btn btn-small" id="sh-trim">🌬️ Trim sails</button><button class="btn btn-small hidden" id="sh-leak">🔨 Patch the leak!</button><button class="btn btn-small hidden" id="sh-fire">💥 Fire cannons!</button><button class="btn btn-small hidden" id="sh-steer">↪ Steer away!</button></div><div class="sh-danger hidden" id="sh-danger"></div>`;
  h.classList.remove('hidden');
  $('sh-trim').onclick = trim; $('sh-leak').onclick = patchLeak; $('sh-fire').onclick = fireCannons; $('sh-steer').onclick = steerAway;
}
// ---- dangers at sea: pirate ships and sea serpents --------------------------------------------------------
// After the first stretch of a voyage there is a chance of trouble. Pirates sail alongside: fire the cannons
// four times before they board (or they shoot holes in your sails and you lose time). A sea serpent rises
// ahead: steer away in time or it rams the hull. Beating them gives Sailing XP and loot. Never item loss.
function dangerTick(v, dt) {
  if (v.danger) {
    const d = v.danger; d.t += dt;
    const side = d.side, fx = Math.cos(v.rot) * side, fz = -Math.sin(v.rot) * side;       // to the ship's side
    if (d.kind === 'pirates') {
      d.mesh.position.set(v.x + fx * 13 - Math.sin(v.rot) * (6 - Math.min(6, d.t * 2)), WATER_LEVEL - 0.1 + Math.sin(v.t * 1.5) * 0.12, v.z + fz * 13 - Math.cos(v.rot) * (6 - Math.min(6, d.t * 2)));
      d.mesh.rotation.set(0, v.rot, Math.sin(v.t * 1.2) * 0.05, 'YXZ');
      if (d.hp <= 0) { endDanger(v); addXp('sailing', 60 + getLevel('sailing') * 2); const c = 120 + Math.floor(Math.random() * 300); G.coins = (G.coins || 0) + c; Bus.emit('inventory'); popText('Pirates sunk!'); log(`💥 The pirate ship sinks! You pick ${c} coins out of the wreckage.`, { color: '#6fe08a' }); if (Math.random() < 0.3) { const [id, n] = salvageLoot(); if (id === 'coins' || canAdd(id, n)) { addItem(id, n); log(`...and some salvage: ${ITEMS[id]?.name || id}.`, { color: '#ffd24a' }); } } return; }
      if (d.t > 18) { endDanger(v); v.slow = 0.55; setTimeout(() => { if (voy === v && !v.leak) v.slow = 1; }, 9000); damagePlayer(Math.max(1, Math.round((G.player?.maxHp || 10) * 0.15)), null, 'ranged'); log('The pirates rake your sails with grapeshot and sail off laughing. Your ship slows down for a while.', { color: '#ff9f6a' }); return; }
      dangerText(`🏴‍☠️ Pirates! Fire the cannons: ${d.hp} more hit${d.hp > 1 ? 's' : ''} (${Math.ceil(18 - d.t)}s)`);
    } else {
      const ahead = 16 - d.t * 3;
      d.mesh.position.set(v.x + Math.sin(v.rot) * ahead + fx * 2.5, WATER_LEVEL - 0.6 + Math.min(1, d.t) * 0.6, v.z + Math.cos(v.rot) * ahead + fz * 2.5);
      d.mesh.rotation.y = v.rot + Math.PI / 2; d.mesh.children.forEach((c, i) => { c.position.y = Math.sin(v.t * 3 + i * 0.9) * 0.5 + 0.3; });
      if (d.dodged) { if (d.t > d.dodged + 1.5) { endDanger(v); addXp('sailing', 35 + getLevel('sailing')); popText('Dodged!'); log('You steer clear and the sea serpent sinks back into the deep.', { color: '#6fe08a' }); } return; }
      if (d.t > 4.5) { endDanger(v); if (!v.leak) { v.leak = { t: 6 }; v.slow = 0.6; $('sh-leak')?.classList.remove('hidden'); } damagePlayer(Math.max(1, Math.round((G.player?.maxHp || 10) * 0.2)), null, 'melee'); Audio.error?.(); log('🐍 The sea serpent rams the hull! Patch the leak!', { color: '#ff6060' }); return; }
      dangerText(`🐍 A sea serpent ahead! Steer away! (${Math.max(0, 4.5 - d.t).toFixed(1)}s)`);
    }
    return;
  }
  v.nextDanger = (v.nextDanger ?? 22 + Math.random() * 20) - dt;
  if (v.nextDanger > 0 || v.travelled > v.total - 120 || v.travelled < 60) return;
  v.nextDanger = 35 + Math.random() * 35;
  if (Math.random() < 0.35) return;          // a quiet stretch of sea
  const kind = Math.random() < 0.55 ? 'pirates' : 'serpent', side = Math.random() < 0.5 ? -1 : 1;
  let mesh;
  if (kind === 'pirates') {
    mesh = shipModel(); mesh.userData.sail.material = new THREE.MeshLambertMaterial({ color: 0x1a1a1a, side: THREE.DoubleSide }); mesh.userData.flag.material = new THREE.MeshBasicMaterial({ color: 0x111111, side: THREE.DoubleSide });
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), new THREE.MeshBasicMaterial({ color: 0xf0f0f0 })); skull.position.set(0, 5.3, 1.05); mesh.add(skull);
  } else {
    mesh = new THREE.Group(); const M = new THREE.MeshLambertMaterial({ color: 0x2a7a5a });
    for (let i = 0; i < 6; i++) { const s = new THREE.Mesh(new THREE.SphereGeometry(0.75 - i * 0.07, 8, 6), M); s.position.x = i * 1.2 - 3; mesh.add(s); }
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.6, 1.4, 6), M); head.rotation.z = Math.PI / 2; head.position.set(-4, 0.6, 0); mesh.add(head);
  }
  WB.scene.add(mesh);
  v.danger = { kind, side, t: 0, mesh, hp: 4, cd: 0 };
  $(kind === 'pirates' ? 'sh-fire' : 'sh-steer')?.classList.remove('hidden');
  Audio.error?.();
  log(kind === 'pirates' ? '🏴‍☠️ A pirate ship comes alongside! Fire the cannons!' : '🐍 A sea serpent rises out of the water ahead! Steer away!', { color: '#ff9f6a' });
}
function dangerText(t) { const el = $('sh-danger'); if (el) { el.textContent = t; el.classList.remove('hidden'); } }
function endDanger(v, quiet) {
  const d = v && v.danger; if (!d) return; v.danger = null;
  if (d.kind === 'pirates' && !quiet) { const m = d.mesh; let k = 0; const sink = setInterval(() => { m.position.y -= 0.12; m.rotation.z += 0.02; if (++k > 40) { clearInterval(sink); WB.scene.remove(m); } }, 50); } else WB.scene.remove(d.mesh);
  for (const id of ['sh-fire', 'sh-steer', 'sh-danger']) $(id)?.classList.add('hidden');
}
function fireCannons() {
  const v = voy, d = v && v.danger; if (!d || d.kind !== 'pirates' || performance.now() < d.cd) return;
  d.cd = performance.now() + 1400; d.hp--;
  Audio.cannon?.(); addXp('sailing', 6);
  const m = d.mesh.position; G.fx?.burst?.(m.x, WATER_LEVEL + 1.5, m.z, { count: 22, color: 0xff9a3a, speed: 3.5, up: 2.5, life: 0.6, size: 0.3, gravity: 3 });
  G.fx?.burst?.(G.player.pos.x, G.player.pos.y + 1, G.player.pos.z, { count: 10, color: 0xdddddd, speed: 2, up: 1.5, life: 0.8, size: 0.35, gravity: -0.3 });
}
function steerAway() {
  const v = voy, d = v && v.danger; if (!d || d.kind !== 'serpent' || d.dodged) return;
  d.dodged = d.t; Audio.click?.(); v.rot += 0.25 * (d.side > 0 ? -1 : 1);
}
function trim() {
  if (!voy || voy.trimCd > 0) return;
  voy.boost = 5; voy.trimCd = 11; addXp('sailing', 4); Audio.click?.(); G.player?.triggerAnim?.('pickup');
  popText('Full sail!');
}
function patchLeak() {
  if (!voy || !voy.leak) return;
  const quick = voy.leak.t < 6; voy.leak = null; voy.slow = 1; $('sh-leak')?.classList.add('hidden');
  addXp('sailing', quick ? 15 : 6); G.player?.triggerAnim?.('bury'); Audio.click?.();
  log(quick ? 'You patch the leak quickly. Well done, sailor!' : 'You finally patch the leak.', { color: '#9fe0ff' });
}
function endVoyage(arrived, msg, stay) {
  const v = voy; if (!v) return; voy = null;
  WB.scene.remove(v.ship); endDanger(v, true);
  for (const s of v.salvage) { WB.scene.remove(s.mesh); unregisterEntity(s.ent); }
  $('sail-hud')?.classList.add('hidden');
  if (v.camWas) import('./controls.js').then((c) => { if (c.cam) c.cam.dist = v.camWas; }).catch(() => {});
  const p = G.player; G.sailSafe = null;
  if (p) {
    p.ride = null;
    const at = arrived ? v.to : v.from;
    if (!stay) { const l = landing(at); p.teleport(l.x, l.z); }
  }
  if (arrived) {
    const xp = voyageXp(v.total); addXp('sailing', xp); popText(`+${xp} Sailing XP`); Audio.questComplete?.();
    log(`You dock at ${v.to.name}. Voyage complete: +${xp} Sailing XP.`, { color: '#6fe08a' });
    G.ach = G.ach || {}; G.ach.voyages = (G.ach.voyages || 0) + 1; Bus.emit('voyage', v.from.id, v.to.id);
  } else if (msg) log(msg, { color: '#ffd24a' });
  G.dirty = true;
}
const SALVAGE = [['coins', 30, 220, 30], ['raw_lobster', 1, 3, 12], ['raw_swordfish', 1, 2, 7], ['oak_logs', 2, 5, 10], ['uncut_sapphire', 1, 1, 5], ['uncut_emerald', 1, 1, 3], ['uncut_ruby', 1, 1, 1.5], ['sea_chart', 1, 1, 6], ['seed', 1, 1, 10], ['captains_hat', 1, 1, 0.25]];
function salvageLoot() {
  const pool = SALVAGE.filter(([id]) => id === 'seed' || ITEMS[id]);
  let r = Math.random() * pool.reduce((a, x) => a + x[3], 0);
  for (const [id, a, b, w] of pool) { if ((r -= w) > 0) continue;
    if (id === 'seed') { const cs = Object.values(CROPS); const c = cs[Math.floor(Math.random() * cs.length)]; return [c.seed, c.kind === 'allot' ? 3 : 1]; }
    return [id, a + Math.floor(Math.random() * (b - a + 1))]; }
  return ['coins', 50];
}
function spawnSalvage() {
  const v = voy; let s = v.seg, along = v.along + 55 + Math.random() * 30, a = v.pts[s - 1], b = v.pts[s];
  while (s < v.pts.length && along > dist(a, b)) { along -= dist(a, b); s++; a = v.pts[s - 1]; b = v.pts[s]; }
  if (s >= v.pts.length - 1) return;
  const L = dist(a, b) || 1, nx = -(b.z - a.z) / L, nz = (b.x - a.x) / L, side = (Math.random() < 0.5 ? -1 : 1) * (4 + Math.random() * 6);
  const x = a.x + (b.x - a.x) * along / L + nx * side, z = a.z + (b.z - a.z) * along / L + nz * side;
  if (!wet(x, z, 0.4)) return;
  const g = new THREE.Group(); g.position.set(x, WATER_LEVEL, z);
  const M = (c) => new THREE.MeshLambertMaterial({ color: new THREE.Color(c) });
  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 0.9), M('#7a5a32')); crate.position.y = 0.15; crate.rotation.y = Math.random() * 3; g.add(crate);
  const plank = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.12, 0.4), M('#8a6a3a')); plank.position.set(0.6, 0.02, 0.5); plank.rotation.y = Math.random() * 3; g.add(plank);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.8, 8), M('#6a4a2a')); barrel.rotation.z = Math.PI / 2; barrel.position.set(-0.6, 0.05, -0.4); g.add(barrel);
  WB.scene.add(g);
  const item = { mesh: g, ph: Math.random() * 6 };
  item.ent = registerEntity({ kind: 'object', name: 'Floating wreckage', pos: new THREE.Vector3(x, WATER_LEVEL, z), radius: 0.8, hitR: 1.6, height: 1, range: 99, moves: true, minimap: '#c8a060',
    options: () => [{ label: 'Salvage', target: 'Floating wreckage', color: '#00ffff', instant: true, fn: () => haul(item) }] });
  v.salvage.push(item);
}
function haul(item) {
  const v = voy; if (!v || item.done) return;
  if (Math.hypot(item.mesh.position.x - v.x, item.mesh.position.z - v.z) > 16) return log('The wreckage is too far from your ship. Wait until you pass close by.', { color: '#ff6060' });
  const [id, n] = salvageLoot();
  if (id !== 'coins' && !canAdd(id, n)) return log('Your backpack is too full to haul anything in.', { color: '#ff6060' });
  item.done = true; addItem(id, n); addXp('sailing', 12 + Math.round(getLevel('sailing') * 0.3));
  G.player?.triggerAnim?.('pickup'); Audio.click?.();
  log(`You haul in the wreckage: ${n > 1 ? n + ' x ' : ''}${ITEMS[id]?.name || id}.`, { color: '#ffd24a' });
  G.fx?.burst?.(item.mesh.position.x, WATER_LEVEL + 0.3, item.mesh.position.z, { count: 10, color: 0xdff4ff, speed: 2, up: 2.5, life: 0.7, size: 0.2, gravity: 4 });
  WB.scene.remove(item.mesh); unregisterEntity(item.ent);
  v.salvage = v.salvage.filter((s) => s !== item);
}
/** Called every frame before the player moves: carries the ship (and you on it) along the route. */
export function updateSailing(dt) {
  const v = voy, p = G.player; if (!v || !p) return;
  if (p.dead) return endVoyage(false, null, true);
  v.t += dt; v.boost = Math.max(0, v.boost - dt); v.trimCd = Math.max(0, v.trimCd - dt);
  dangerTick(v, dt);
  // leaks: patch them or the ship slows down
  v.nextLeak -= dt;
  if (!v.leak && v.nextLeak <= 0) { v.leak = { t: 0 }; v.nextLeak = 20 + Math.random() * 15; $('sh-leak')?.classList.remove('hidden'); log('🕳️ The hull springs a leak! Patch it quickly.', { color: '#ff9f6a' }); Audio.error?.(); }
  if (v.leak) { v.leak.t += dt; if (v.leak.t > 6) v.slow = 0.6; }
  const spd = speedFor() * (v.boost > 0 ? 1.6 : 1) * v.slow * Math.min(1, 0.25 + v.t * 0.4);
  let step = spd * dt;
  while (step > 0 && v.seg < v.pts.length) {
    const a = v.pts[v.seg - 1], b = v.pts[v.seg], L = dist(a, b);
    if (v.along + step < L) { v.along += step; v.travelled += step; step = 0; }
    else { step -= L - v.along; v.travelled += L - v.along; v.along = 0; v.seg++; }
  }
  if (v.seg >= v.pts.length) return endVoyage(true);
  const a = v.pts[v.seg - 1], b = v.pts[v.seg], L = dist(a, b) || 1;
  v.x = a.x + (b.x - a.x) * v.along / L; v.z = a.z + (b.z - a.z) * v.along / L;
  const want = Math.atan2(b.x - a.x, b.z - a.z); let dr = want - v.rot; while (dr > Math.PI) dr -= Math.PI * 2; while (dr < -Math.PI) dr += Math.PI * 2;
  v.rot += dr * Math.min(1, dt * 2.5);
  const roll = Math.sin(v.t * 1.3) * 0.05, pitch = Math.sin(v.t * 0.9 + 1) * 0.03, bob = Math.sin(v.t * 1.7) * 0.12;
  const s = v.ship; s.position.set(v.x, WATER_LEVEL - 0.1 + bob, v.z); s.rotation.set(pitch, v.rot, roll, 'YXZ');
  s.userData.sail.scale.z = 1; s.userData.sail.position.z = 1.0 + (v.boost > 0 ? 0.35 : 0.15); s.userData.flag.rotation.y = Math.sin(v.t * 6) * 0.3;
  // stand at the helm, a little aft of the mast
  p.ride = { x: v.x - Math.sin(v.rot) * 2.2, z: v.z - Math.cos(v.rot) * 2.2, y: WATER_LEVEL - 0.1 + bob + 0.95 };
  p.targetRot = v.rot;
  v.sfx = (v.sfx || 0) - dt; if (v.sfx <= 0) { v.sfx = 1.4 + Math.random() * 1.2; Audio.waves?.(); if (Math.random() < 0.35) Audio.creak?.(); }
  if (G.fx && Math.random() < dt * 14) { const bx = v.x - Math.sin(v.rot) * 5.5, bz = v.z - Math.cos(v.rot) * 5.5; G.fx.burst(bx + (Math.random() - 0.5) * 2, WATER_LEVEL + 0.05, bz + (Math.random() - 0.5) * 2, { count: 2, color: 0xeef8ff, speed: 0.8, up: 0.6, life: 0.9, size: 0.3, gravity: 0.5 }); }
  // wreckage
  v.nextSalvage -= dt;
  if (v.nextSalvage <= 0) { v.nextSalvage = 5 + Math.random() * 5; spawnSalvage(); }
  for (const it of [...v.salvage]) {
    it.ph += dt; it.mesh.position.y = WATER_LEVEL + Math.sin(it.ph * 1.6) * 0.1; it.mesh.rotation.y += dt * 0.1; it.ent.pos.set(it.mesh.position.x, WATER_LEVEL, it.mesh.position.z);
    if (Math.hypot(it.mesh.position.x - v.x, it.mesh.position.z - v.z) > 110) { WB.scene.remove(it.mesh); unregisterEntity(it.ent); v.salvage = v.salvage.filter((q) => q !== it); }
  }
  const pc = Math.min(100, Math.round(100 * v.travelled / v.total));
  const f = $('sh-fill'); if (f) f.style.width = pc + '%'; const t = $('sh-pct'); if (t) t.textContent = pc + '%';
  const tb = $('sh-trim'); if (tb) { tb.disabled = v.trimCd > 0; tb.textContent = v.trimCd > 0 ? `🌬️ ${Math.ceil(v.trimCd)}s` : '🌬️ Trim sails'; }
}
export const isSailing = () => !!voy;
export const _route = (a, b) => route(a, b);       // (for tests)
export const _start = (a, b) => startVoyage(a, b);
export const _voy = () => voy;   // (for tests)
