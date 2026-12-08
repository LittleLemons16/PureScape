// ============================================================================
// PureScape — raid.js
// The Sunken Vault: a raid for 1 to 5 players (best with a party, combat 60+).
// Three chambers, each sealed until the one before is cleared:
//   1  Guardian Hall   – stone vault guardians
//   2  Drowned Choir   – acolytes casting tidal bolts from range
//   3  The Drowned King – a boss who marks the floor under you with whirlpools: step out of the
//                         red ring before it bursts, or take a huge hit
// Everything scales with the size of your party. At the end each player opens their own Vault
// chest: plenty of supplies, and a chance at the Tideblade, Tidecaller staff, Coral longbow or
// the Drowned crown. Deaths inside are safe. The leader starts; party members by the entrance join.
// ============================================================================
import * as THREE from 'three';
import { G, Bus, log, popText } from './config.js';
import { Audio } from './audio.js';
import { defItem, ITEMS, addItem, canAdd } from './inventory.js';
import { WB, DUNGEON_ZONES, isWalkable, registerEntity, unregisterEntity, regionAt } from './world.js';
import { ENEMY_DEFS, createEnemy, damagePlayer } from './combat.js';
import { NET_HANDLERS, netSend } from './network.js';
import { partyState } from './party.js';

const FY = 0.6;
const V = { id: 'raid', name: 'The Sunken Vault', x0: 702, x1: 792, z0: -772, z1: -728 };
const WALLS = [732, 762];                    // the two sealed doorways between chambers
const ROOMC = [[717, -750], [747, -750], [777, -750]];
const ENTRY = { x: 560, z: -470 };
let S = null, meshes = [], barriers = [], inside = false, chestEnt = null, ring = null;

export function initRaid() {
  if (initRaid.done) return; initRaid.done = true;
  const D = (id, o) => { ENEMY_DEFS[id] = Object.assign({ att: o.level, str: o.level, def: Math.round(o.level * 0.9), atkB: o.level * 0.7, defB: o.level * 0.7, speed: 5, aggro: 12, aggroCb: 999, respawn: 1e9, wander: 2, noDrops: true, drops: { always: [], table: [] } }, o); };
  D('vault_guardian', { name: 'Vault guardian', level: 74, hp: 750, maxHit: 22, examine: 'Living stone, carved to keep the vault shut.', look: { build: 'knight', scale: 1.6, skin: '#6a7a7a', tunic: '#5a6a6a', legs: '#4a5a5a', hair: null }, gear: { weapon: 'steel_battleaxe', shield: 'rune_kiteshield' } });
  D('drowned_acolyte', { name: 'Drowned acolyte', level: 66, hp: 360, maxHit: 18, range: 7, magic: true, projColor: 0x3ad0e0, examine: 'It sings, and the water sings back.', look: { build: 'ghost', skin: '#8ad0d0', tunic: '#2a6a7a', legs: '#2a6a7a', hair: null } });
  D('drowned_king', { name: 'The Drowned King', level: 115, hp: 3500, maxHit: 30, boss: true, special: true, specialMsg: 'The Drowned King calls the tide!', specialColor: 0x3ad0ff, examine: 'Crowned in coral. He has waited a long time.', look: { build: 'knight', scale: 2.5, skin: '#5ab0b0', tunic: '#2a7a8a', legs: '#1a5a6a', hair: null }, gear: { weapon: 'gravewarden_blade', head: 'treasure_crown' } });
  defItem('tideblade', { name: 'Tideblade', value: 0, untradeable: true, type: 'weapon', slot: 'weapon', style: 'melee', speed: 4, range: 1.9, req: { attack: 70 }, bonus: { atk: 84, str: 80 }, icon: { shape: 'sword', color: '#3ad0e0', glow: true }, color3d: '#3ad0e0', examine: 'Its edge never dries. From the Sunken Vault.' });
  defItem('tidecaller_staff', { name: 'Tidecaller staff', value: 0, untradeable: true, type: 'weapon', slot: 'weapon', style: 'magic', speed: 5, range: 9, element: 'water', req: { magic: 70 }, bonus: { mag: 30, magDmg: 15, atk: 4, str: 8 }, icon: { shape: 'staff', color: '#3a9ae0' }, color3d: '#3a9ae0', examine: 'Provides unlimited water runes and calls the tide. From the Sunken Vault.' });
  defItem('coral_longbow', { name: 'Coral longbow', value: 0, untradeable: true, type: 'weapon', slot: 'weapon', twoHanded: true, style: 'ranged', speed: 5, range: 10, req: { ranged: 70 }, bonus: { rng: 72 }, icon: { shape: 'longbow', color: '#e0705a' }, color3d: '#e0705a', examine: 'Grown, not carved. From the Sunken Vault.' });
  defItem('drowned_crown', { name: 'Drowned crown', value: 0, untradeable: true, type: 'armour', slot: 'head', req: { defence: 70 }, bonus: { def: 22, atk: 4, str: 4, mag: 4, rng: 4, pray: 3 }, icon: { shape: 'helm', color: '#3ad0b0' }, color3d: '#3ad0b0', examine: 'Coral and pearl. It suits you. From the Sunken Vault.' });
  NET_HANDLERS.rd = onMsg;
  setInterval(tick, 250);
}

// ---- building ---------------------------------------------------------------------------------------------
export function buildRaid() {
  const Bd = new WB.Batcher(), { x0, x1, z0, z1 } = V;
  for (let fx = x0; fx < x1 - 0.01; fx += 3) for (let fz = z0; fz < z1 - 0.01; fz += 3) Bd.box(2.96, 0.3, 2.96, (Math.floor(fx / 3) + Math.floor(fz / 3)) % 2 ? '#3a5a5e' : '#34525a', fx + 1.5, FY - 0.15, fz + 1.5, 0, 'solid', 0.12);
  WB.decks.push({ x0, x1, z0, z1, y: FY });
  WB.setRect(x0 + 1.2, z0 + 1.2, x1 - 1.2, z1 - 1.2, 1);
  const wall = (ax, az, bx, bz) => { const L = Math.hypot(bx - ax, bz - az), horiz = az === bz; for (let t = 0; t < L - 0.01; t += 3) { const s = Math.min(3, L - t); Bd.box(horiz ? s + 0.05 : 1.4, 5.5, horiz ? 1.4 : s + 0.05, '#2a4048', horiz ? ax + t + s / 2 : ax, FY + 2.75, horiz ? az : az + t + s / 2, 0, 'solid', 0.1); } WB.blockSeg(ax, az, bx, bz, 1.8); WB.W.wallsMap.push([ax, az, bx, bz]); };
  wall(x0, z0, x1, z0); wall(x0, z1, x1, z1); wall(x0, z0, x0, z1); wall(x1, z0, x1, z1);
  for (const wx of WALLS) { wall(wx, z0, wx, -752.5); wall(wx, -747.5, wx, z1); }
  // pillars, seaweed and puddles for atmosphere
  for (const [cx, cz] of ROOMC) for (const [dx, dz] of [[-8, -12], [8, -12], [-8, 12], [8, 12]]) { Bd.cyl(0.9, 1.1, 5.5, 8, '#3a5058', cx + dx, FY + 2.75, cz + dz); WB.blockCircle(cx + dx, cz + dz, 1.1); Bd.cyl(0.2, 0.05, 1.2, 4, '#2a7a4a', cx + dx + 1.3, FY + 0.6, cz + dz); }
  for (let i = 0; i < 14; i++) Bd.cyl(1 + (i % 3) * 0.5, 1 + (i % 3) * 0.5, 0.04, 10, '#1e5a68', x0 + 8 + i * 6, FY + 0.02, z0 + 6 + ((i * 7) % 30));
  // the boss throne
  Bd.box(5, 1, 3, '#2a4a50', 785, FY + 0.5, -750); Bd.box(3, 4, 0.6, '#2a4a50', 787, FY + 2.5, -750); WB.blockRect(783, -752, 789, -748);
  meshes.push(...Bd.build(WB.scene, WB.W.materials, false));
  for (const wx of WALLS) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.4, 4.5, 5), new THREE.MeshBasicMaterial({ color: 0x3ad0ff, transparent: true, opacity: 0.5 })); b.position.set(wx, FY + 2.25, -750); WB.scene.add(b); meshes.push(b); barriers.push(b); }
  for (const o of meshes) o.visible = false;
  sealAll();
  DUNGEON_ZONES.push({ id: V.id, name: V.name, dark: 0.45, x0: x0 - 2, x1: x1 + 2, z0: z0 - 2, z1: z1 + 2 });
  WB.W.mapFloors.push({ x0, z0, x1, z1, color: '#34525a' });
}
function sealAll() { for (const wx of WALLS) WB.setRect(wx - 1, -752.5, wx + 1, -747.5, 0); for (const b of barriers) b.visible = inside; }
function openBarrier(i) { const wx = WALLS[i]; WB.setRect(wx - 1.2, -752.3, wx + 1.2, -747.7, 1); if (barriers[i]) barriers[i].visible = false; barriers[i] && (barriers[i].userData.open = true); }
export function buildRaidEntrance(at, { registerNpcLines, joinRoad, heightAt }) {
  const B = WB.B, [x, z] = at, y = heightAt(x, z);
  ENTRY.x = x; ENTRY.z = z;
  B.box(7, 0.6, 5, '#4a5a5e', x, y + 0.3, z); B.box(5, 0.1, 3, '#0a1a20', x, y + 0.62, z);       // a dark stairwell going down
  for (let i = 0; i < 4; i++) B.box(1, 3.4, 1, '#3a5058', x + (i % 2 ? 3 : -3), y + 1.7, z + (i < 2 ? -2 : 2));
  B.box(7.4, 0.6, 1.2, '#3a5058', x, y + 3.5, z - 2); B.box(7.4, 0.6, 1.2, '#3a5058', x, y + 3.5, z + 2);
  WB.blockRect(x - 3.6, z - 2.6, x + 3.6, z + 2.6);
  registerNpcLines({ vault_warden: ['Vault Warden', 'Below lies the Sunken Vault, and the Drowned King who rules it. Bring friends: it is meant for a party (combat 60 or more).', 'The party leader opens the way; everyone standing near me goes down together.', 'Inside, a fall is not fatal: you will wake up out here with everything you had.'] });
  WB.addNPC('vault_warden', 'Vault Warden', x, z + 4.5, { tunic: '#2a5a6a', legs: '#1a2a3a', hair: '#e0e0e0', beard: '#e0e0e0', gear: { weapon: 'mystic_staff' } }, { wander: 0.5, extra: [{ label: 'Enter-vault', fn: startFromEntrance }] });
  joinRoad(x, z + 7, 120);
}

// ---- running a raid ----------------------------------------------------------------------------------------
function startFromEntrance() {
  if (S) return log('You are already in a raid.');
  const P = partyState().party;
  if (P && P.members.length > 1 && P.leader.toLowerCase() !== G.profile.username.toLowerCase()) return log('Your party leader opens the vault. Stay near the Vault Warden.', { color: '#ffd24a' });
  const gid = Math.floor(Math.random() * 1e9), n = P && P.members.length > 1 ? P.members.length : 1;
  if (n > 1) netSend({ t: 'rd', op: 'start', gid, pid: P.pid, n });
  begin(gid, n);
}
function onMsg(m) {
  if (m.op !== 'start' || S) return;
  const P = partyState().party; if (!P || P.pid !== m.pid) return;
  const p = G.player; if (!p || Math.hypot(p.pos.x - ENTRY.x, p.pos.z - ENTRY.z) > 25) return log('Your party has gone into the Sunken Vault. Stand near the Vault Warden to join the next raid.', { color: '#ffd24a' });
  begin(m.gid | 0, Math.max(1, Math.min(5, m.n | 0)));
}
function begin(gid, n) {
  const p = G.player; if (!p || p.dead) return;
  S = { gid, n, room: 0, mobs: [], special: 9, mark: null, done: false };
  sealAll(); for (const b of barriers) b.userData.open = false;
  Audio.teleport?.(); p.teleport(706, -750);
  log(`You descend into the Sunken Vault${n > 1 ? ` with ${n - 1} other${n > 2 ? 's' : ''}` : ''}. Clear each chamber to open the next.`, { color: '#3ad0ff' });
  nextRoom();
}
const rnd = (a, b) => { let x = Math.imul(a + 0x9E37, 0x85EBCA77) ^ Math.imul(b + 0x2C1B, 0xC2B2AE3D); x ^= x >>> 15; x = Math.imul(x, 0x2C1B3C6D); x ^= x >>> 12; return (x >>> 0) / 4294967296; };
function nextRoom() {
  S.room++;
  const r = S.room, [cx, cz] = ROOMC[r - 1], hpK = 1 + 0.4 * (S.n - 1);
  const plan = r === 1 ? [['vault_guardian', 2 + Math.floor(S.n / 2)]] : r === 2 ? [['drowned_acolyte', 3 + S.n]] : [['drowned_king', 1]];
  let i = 0;
  for (const [type, c] of plan) for (let j = 0; j < c; j++, i++) {
    const a = (i / c) * Math.PI * 2 + rnd(S.gid, r * 10 + i), rad = type === 'drowned_king' ? 0 : 5;
    let x = cx + Math.cos(a) * rad + (type === 'drowned_king' ? 4 : 0), z = cz + Math.sin(a) * rad;
    if (!isWalkable(x, z)) { x = cx; z = cz; }
    const e = createEnemy(type, x, z);
    e.sid = 4000000 + (S.gid % 20000) * 100 + r * 30 + i; e.respawnOverride = 1e9; e.raid = true;
    e.maxHp = e.hp = Math.round(e.hp * hpK); e.spawn = { x: cx, z: cz };
    S.mobs.push(e);
  }
  if (r === 1) log('Chamber 1: the Guardian Hall. Defeat the vault guardians.', { color: '#3ad0ff' });
  if (r === 2) log('Chamber 2: the Drowned Choir. The acolytes strike from range: close in on them!', { color: '#3ad0ff' });
  if (r === 3) log('Chamber 3: the Drowned King awaits. When a red ring appears under you, MOVE!', { color: '#ff9f6a' });
}
function clear() { for (const e of S.mobs) { G.scene.remove(e.model.root); unregisterEntity(e); const i = G.enemies.indexOf(e); if (i >= 0) G.enemies.splice(i, 1); } S.mobs = []; removeMark(); if (chestEnt) { WB.scene.remove(chestEnt.mesh); unregisterEntity(chestEnt.ent); chestEnt = null; } }
function finish() {
  S.done = true; Audio.questComplete?.(); popText('Raid complete!');
  G.ach = G.ach || {}; G.ach.raids = (G.ach.raids || 0) + 1; G.dirty = true;
  log('The Drowned King falls! Open your Vault chest, then use the exit portal.', { color: '#6fe08a' });
  const g = new THREE.Group(); const box = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1, 1.1), new THREE.MeshLambertMaterial({ color: 0x3a8a9a })); box.position.y = 0.5; g.add(box);
  const lid = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.25, 1.2), new THREE.MeshLambertMaterial({ color: 0xd8b040 })); lid.position.y = 1.1; g.add(lid);
  g.position.set(777, FY, -746); WB.scene.add(g);
  const ent = registerEntity({ kind: 'object', name: 'Vault chest', pos: new THREE.Vector3(777, FY, -746), radius: 0.9, hitR: 1.2, height: 1.3, range: 2.2, minimap: '#ffd24a',
    options: () => [{ label: 'Open', target: 'Vault chest', color: '#00ffff', fn: openChest }, { label: 'Exit', target: 'Vault chest', color: '#00ffff', fn: leave }] });
  chestEnt = { mesh: g, ent, opened: false };
}
const COMMON = [['coins', 5000, 15000], ['runite_ore', 3, 6], ['rune_arrow', 50, 150], ['ranarr_herb', 4, 10], ['super_combat_3', 1, 2], ['dragon_scale_dust', 5, 15], ['yew_plank', 10, 20], ['ancient_bones', 3, 6], ['uncut_ruby', 2, 4], ['prayer_potion_3', 2, 4]];
const UNIQUES = ['tideblade', 'tidecaller_staff', 'coral_longbow', 'drowned_crown'];
function openChest() {
  if (!chestEnt || chestEnt.opened) return log('You have already emptied your chest.');
  chestEnt.opened = true;
  const got = [];
  const give = (id, n) => { if (!ITEMS[id]) return; if (id === 'coins' || canAdd(id, n)) { addItem(id, n); got.push(`${n > 1 ? n + ' x ' : ''}${ITEMS[id].name}`); } else log(`No room for ${ITEMS[id].name}: it stays in the vault. Sorry!`, { color: '#ff9f6a' }); };
  const pool = COMMON.filter(([id]) => ITEMS[id]);
  give(...(() => { const [id, a, b] = pool[0]; return [id, a + Math.floor(Math.random() * (b - a))]; })());
  for (let k = 0; k < 2; k++) { const [id, a, b] = pool[1 + Math.floor(Math.random() * (pool.length - 1))]; give(id, a + Math.floor(Math.random() * (b - a + 1))); }
  if (Math.random() < 1 / 8) { const u = UNIQUES[Math.floor(Math.random() * UNIQUES.length)]; give(u, 1); log(`✨ A purple glow fills the chest... you find the ${ITEMS[u].name}!`, { color: '#d090ff' }); Audio.levelUp?.(); }
  log(`Your Vault chest holds: ${got.join(', ')}.`, { color: '#ffd24a' });
}
function leave() { const p = G.player; if (!p) return; Audio.teleport?.(); let x = ENTRY.x, z = ENTRY.z + 6.5; for (let r = 0; r < 8 && !isWalkable(x, z); r++) z += 0.8; p.teleport(x, z); }
function removeMark() { if (ring) { WB.scene.remove(ring); ring = null; } if (S) S.mark = null; }
function tick() {
  if (!G.started || !G.player) return;
  const p = G.player, here = regionAt(p.pos.x, p.pos.z).dungeonId === V.id;
  if (here !== inside) { inside = here; for (const o of meshes) o.visible = here && !(o.userData && o.userData.open); }
  if (!S) { if (here && !p.dead) { log('The vault is quiet now. You climb back out.', { color: '#9fe0ff' }); leave(); } return; }   // logged back in inside an old raid
  if (!here) { if (!S.done) log('You leave the Sunken Vault. The raid is over.', { color: '#ff9f6a' }); clear(); S = null; sealAll(); return; }
  if (S.done) return;
  const alive = S.mobs.filter((e) => !e.dead);
  if (!alive.length) {
    if (S.room >= 3) return finish();
    openBarrier(S.room - 1); log(`The way to chamber ${S.room + 1} opens.`, { color: '#6fe08a' }); Audio.levelUp?.();
    nextRoom(); return;
  }
  // the Drowned King's whirlpools: a red ring under you that bursts 2.5 seconds later
  if (S.room === 3 && Math.abs(p.pos.x - ROOMC[2][0]) < 15) {
    S.special -= 0.25;
    if (!S.mark && S.special <= 0) {
      S.mark = { x: p.pos.x, z: p.pos.z, t: 2.5 }; S.special = 8 + Math.random() * 4;
      ring = new THREE.Mesh(new THREE.RingGeometry(0.4, 2.2, 24), new THREE.MeshBasicMaterial({ color: 0xff3a3a, transparent: true, opacity: 0.6, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(p.pos.x, FY + 0.05, p.pos.z); WB.scene.add(ring);
      log('A whirlpool forms beneath you! Move!', { color: '#ff6060' }); Audio.error?.();
    } else if (S.mark) {
      S.mark.t -= 0.25; if (ring) ring.material.opacity = 0.4 + 0.5 * (1 - S.mark.t / 2.5);
      if (S.mark.t <= 0) {
        G.fx?.burst?.(S.mark.x, FY + 0.4, S.mark.z, { count: 30, color: 0x3ad0ff, speed: 4, up: 5, life: 0.9, size: 0.3, gravity: 6 });
        if (Math.hypot(p.pos.x - S.mark.x, p.pos.z - S.mark.z) < 2.3) { damagePlayer(Math.max(4, Math.round(p.maxHp * 0.35)), alive[0], 'magic'); log('The whirlpool bursts under you!', { color: '#ff6060' }); }
        removeMark();
      }
    }
  }
}
export const raidActive = () => !!S;
