// ============================================================================
// PureScape — siege.js
// Lantern Siege: a team minigame in the spirit of the old game's Pest Control.
// Shades pour out of four portals to put out the Great Lantern. Hold them off for
// five waves. Play alone or bring your party (the leader starts, everyone near the
// Siege Sergeant comes along; there are more shades for bigger teams).
// Win or lose you earn Siege points: trade them with the Quartermaster for the
// Lantern Warden set (+10% damage with all four pieces), lamps and more.
// Deaths in the siege are safe: you keep everything.
// ============================================================================
import * as THREE from 'three';
import { G, Bus, log, popText, escapeHtml } from './config.js';
import { Audio } from './audio.js';
import { defItem, ITEMS, addItem, canAdd, openModal, refreshModal } from './inventory.js';
import { WB, DUNGEON_ZONES, groundY, isWalkable, registerEntity, unregisterEntity, regionAt } from './world.js';
import { ENEMY_DEFS, createEnemy } from './combat.js';
import { NET_HANDLERS, netSend } from './network.js';
import { partyState } from './party.js';
import { diaryDone } from './diaries.js';

const A = { id: 'siege', name: 'Lantern Siege', cx: -760, cz: -760, half: 26 };
const FY = 0.6, WAVES = 5;
export const SIEGE = A;
const LOBBY = { x: 40, z: -36 };
let S = null;            // the running game: { gid, wave, beacon, max, n, mobs: [], kills, next, ended }
let hud = null, beaconMesh = null, meshes = [], inside = false;

export function initSiege() {
  if (initSiege.done) return; initSiege.done = true;
  const shade = (id, name, level, hp, maxHit, scale, col, ex = {}) => { ENEMY_DEFS[id] = Object.assign({ name, level, hp, att: level, str: level, def: Math.round(level * 0.8), atkB: level / 2, defB: level / 2, maxHit, speed: 4, aggro: 0, respawn: 1e9, wander: 2, noDrops: true, examine: 'A shade from beyond the portals. It hates the light.',
    look: { build: 'ghost', scale, tunic: col, legs: col, skin: '#d8c8ff', hair: null }, drops: { always: [], table: [] } }, ex); };
  shade('shade_imp', 'Shade imp', 18, 90, 5, 0.75, '#8a7ad0');
  shade('shade_brute', 'Shade brute', 40, 220, 10, 1.25, '#6a5ac0');
  shade('shade_ravager', 'Shade ravager', 62, 380, 16, 1.45, '#a04ad0');
  shade('lantern_eater', 'The Lantern Eater', 88, 1500, 26, 2.3, '#5a2a8a', { boss: true, examine: 'It swallows light itself.' });
  for (const [id, name, slot, bonus] of [['warden_helm', 'Lantern Warden helm', 'head', { def: 18, atk: 4 }], ['warden_top', 'Lantern Warden top', 'body', { def: 34, atk: 6 }], ['warden_legs', 'Lantern Warden legs', 'legs', { def: 26, atk: 4 }], ['warden_boots', 'Lantern Warden boots', 'boots', { def: 8, str: 4 }]])
    defItem(id, { name, value: 0, untradeable: true, type: 'armour', slot, bonus, req: { defence: 40 }, icon: { shape: slot === 'head' ? 'helm' : slot === 'body' ? 'body' : slot, color: '#d8b040' }, color3d: '#d8b040', examine: 'Wear all four Lantern Warden pieces for +10% damage. Earned in the Lantern Siege.' });
  NET_HANDLERS.mg = onMsg;
  Bus.on('kill', (type) => { if (S && ENEMY_DEFS[type] && type.startsWith('shade') || type === 'lantern_eater') { if (S) S.kills++; } });
  setInterval(tick, 250);
}

// ---- the arena (built once, hidden until you are in it) and the lobby ---------------------------------------
export function buildSiegeArena() {
  const Bd = new WB.Batcher(), { cx, cz, half } = A, x0 = cx - half, x1 = cx + half, z0 = cz - half, z1 = cz + half;
  for (let fx = x0; fx < x1 - 0.01; fx += 4) for (let fz = z0; fz < z1 - 0.01; fz += 4) Bd.box(3.94, 0.3, 3.94, (Math.floor(fx / 4) + Math.floor(fz / 4)) % 2 ? '#7a748a' : '#6a6680', fx + 2, FY - 0.15, fz + 2, 0, 'solid', 0.1);
  WB.decks.push({ x0, x1, z0, z1, y: FY });
  WB.setRect(x0 + 1.2, z0 + 1.2, x1 - 1.2, z1 - 1.2, 1);
  for (const [ax, az, bx, bz] of [[x0, z0, x1, z0], [x0, z1, x1, z1], [x0, z0, x0, z1], [x1, z0, x1, z1]]) {
    const L = Math.hypot(bx - ax, bz - az), horiz = az === bz;
    for (let t = 0; t < L; t += 4) Bd.box(horiz ? 4.05 : 1.4, 5 + (t / 4 % 2), horiz ? 1.4 : 4.05, '#3a3648', horiz ? ax + t + 2 : ax, FY + 2.5, horiz ? az : az + t + 2, 0, 'solid', 0.08);
    WB.blockSeg(ax, az, bx, bz, 2);
  }
  // the Great Lantern in the middle and four portals in the corners
  Bd.cyl(2.6, 3, 1, 12, '#6a6478', cx, FY + 0.5, cz); Bd.cyl(0.9, 1.1, 6, 10, '#8a8478', cx, FY + 4, cz); Bd.cyl(1.6, 1.6, 0.4, 10, '#c8a040', cx, FY + 7.2, cz);
  WB.blockCircle(cx, cz, 3);
  for (const [px, pz] of portalSpots()) { Bd.box(0.6, 4.4, 0.6, '#2a2438', px - 1.6, FY + 2.2, pz); Bd.box(0.6, 4.4, 0.6, '#2a2438', px + 1.6, FY + 2.2, pz); Bd.box(3.8, 0.6, 0.7, '#2a2438', px, FY + 4.5, pz); Bd.box(2.6, 3.8, 0.1, '#8a3ae0', px, FY + 2, pz, 0, 'glow', 0); WB.blockRect(px - 2, pz - 0.5, px + 2, pz + 0.5); }
  meshes.push(...Bd.build(WB.scene, WB.W.materials, false));
  beaconMesh = new THREE.Mesh(new THREE.SphereGeometry(1.3, 14, 10), new THREE.MeshBasicMaterial({ color: 0xffd86a, transparent: true, opacity: 0.9 }));
  beaconMesh.position.set(cx, FY + 8.7, cz); WB.scene.add(beaconMesh); meshes.push(beaconMesh);
  for (const o of meshes) o.visible = false;
  DUNGEON_ZONES.push({ id: A.id, name: A.name, dark: 0.18, x0: x0 - 2, x1: x1 + 2, z0: z0 - 2, z1: z1 + 2 });
  WB.W.mapFloors.push({ x0, z0, x1, z1, color: '#4e4a5c' });
  registerEntity({ kind: 'object', name: 'Great Lantern', pos: new THREE.Vector3(cx, FY, cz), radius: 2.6, hitR: 2.8, height: 8, range: 4, minimap: '#ffd86a',
    options: () => [{ label: 'Inspect', target: 'Great Lantern', color: '#00ffff', instant: true, fn: () => log(S ? `The Great Lantern: ${Math.ceil(S.beacon)} / ${S.max}. Wave ${S.wave} of ${WAVES}.` : 'The Great Lantern burns quietly.') }] });
}
function portalSpots() { const { cx, cz, half } = A, o = half - 5; return [[cx - o, cz - o], [cx + o, cz - o], [cx - o, cz + o], [cx + o, cz + o]]; }
export function buildSiegeLobby(at, { registerNpcLines, joinRoad, heightAt }) {
  const B = WB.B, [x, z] = at, y = heightAt(x, z);
  LOBBY.x = x; LOBBY.z = z;
  B.cyl(0.14, 0.16, 5, 6, '#4a3a2a', x - 2.5, y + 2.5, z - 1); B.box(1.6, 1.1, 0.05, '#d8b040', x - 1.7, y + 4.3, z - 1);           // a banner
  B.cyl(0.5, 0.6, 1.2, 8, '#6a6478', x + 2.5, y + 0.6, z - 1); B.cyl(0.35, 0.35, 0.5, 8, '#ffd86a', x + 2.5, y + 1.45, z - 1, 0, 0, 0, 'glow');
  WB.blockCircle(x + 2.5, z - 1, 0.7); WB.blockCircle(x - 2.5, z - 1, 0.3);
  registerNpcLines({ siege_sergeant: ['Siege Sergeant', 'The shades want to put out the Great Lantern. Hold them for five waves! (Best with combat level 30 or more, or a party.)', 'Bring your party: the leader starts the siege and everyone standing near me comes along.', 'Deaths in the siege are safe. The Quartermaster trades your Siege points for gear.'] });
  WB.addNPC('siege_sergeant', 'Siege Sergeant', x, z, { tunic: '#d8b040', legs: '#3a3a4a', hair: '#3a2a1a', gear: { head: 'steel_med_helm', body: 'steel_platebody', weapon: 'steel_spear' } }, { wander: 0.4, extra: [{ label: 'Start-siege', fn: startFromLobby }, { label: 'Rewards', fn: openRewards }] });
  joinRoad(x, z + 4, 80);
}

// ---- starting --------------------------------------------------------------------------------------------------
function startFromLobby() {
  if (S) return log('A siege is already under way.');
  const P = partyState().party;
  if (P && P.members.length > 1 && P.leader.toLowerCase() !== G.profile.username.toLowerCase()) return log('Your party leader starts the siege. Stand near the Siege Sergeant and wait for them.', { color: '#ffd24a' });
  const gid = Math.floor(Math.random() * 1e9), n = P && P.members.length > 1 ? P.members.length : 1;
  if (P && n > 1) netSend({ t: 'mg', op: 'start', gid, pid: P.pid, n, lx: LOBBY.x, lz: LOBBY.z });
  begin(gid, n);
}
function onMsg(m) {
  if (m.op !== 'start' || S) return;
  const P = partyState().party; if (!P || P.pid !== m.pid) return;
  const p = G.player; if (!p || Math.hypot(p.pos.x - LOBBY.x, p.pos.z - LOBBY.z) > 25) return log('Your party has started a Lantern Siege. Stand near the Siege Sergeant to join the next one.', { color: '#ffd24a' });
  begin(m.gid | 0, Math.max(1, Math.min(5, m.n | 0)));
}
function begin(gid, n) {
  const p = G.player; if (!p || p.dead) return;
  const max = Math.round(600 * (1 + 0.35 * (n - 1)));
  S = { gid, wave: 0, beacon: max, max, n, mobs: [], kills: 0, next: G.time + 6, ended: false, hitT: 0 };
  Audio.teleport?.(); p.teleport(A.cx, A.cz + 6);
  log(`The Lantern Siege begins${n > 1 ? ` (${n} players)` : ''}! Protect the Great Lantern from five waves of shades.`, { color: '#ffd86a' });
  showHud();
}
// deterministic random numbers per game, so every player in the party spawns the same shades in the same places
const rnd = (a, b) => { let x = Math.imul(a + 0x9E37, 0x85EBCA77) ^ Math.imul(b + 0x2C1B, 0xC2B2AE3D); x ^= x >>> 15; x = Math.imul(x, 0x2C1B3C6D); x ^= x >>> 12; return (x >>> 0) / 4294967296; };
function spawnWave() {
  S.wave++;
  const w = S.wave, k = 1 + 0.5 * (S.n - 1);
  const plan = w === 1 ? [['shade_imp', 6]] : w === 2 ? [['shade_imp', 6], ['shade_brute', 2]] : w === 3 ? [['shade_brute', 4], ['shade_ravager', 1], ['shade_imp', 4]] : w === 4 ? [['shade_ravager', 3], ['shade_brute', 4]] : [['lantern_eater', 1], ['shade_imp', 6], ['shade_brute', 2]];
  let i = 0;
  const spots = portalSpots();
  for (const [type, c] of plan) for (let j = 0; j < Math.max(1, Math.round(c * (type === 'lantern_eater' ? 1 : k))); j++, i++) {
    const [px, pz] = spots[Math.floor(rnd(S.gid, w * 100 + i) * 4)];
    let x = px + (rnd(S.gid, w * 100 + i + 50) - 0.5) * 3, z = pz + (pz < A.cz ? 2.2 : -2.2);
    if (!isWalkable(x, z)) { x = px; z = pz + (pz < A.cz ? 2.5 : -2.5); }
    const e = createEnemy(type, x, z);
    e.sid = 3000000 + (S.gid % 20000) * 100 + w * 20 + (i % 20);
    e.respawnOverride = 1e9; e.siege = true;
    e.spawn = { x: A.cx, z: A.cz }; e.returning = true; e.moveTarget = { x: A.cx, z: A.cz };   // they rush the lantern and ignore you unless you hit them
    S.mobs.push(e);
  }
  Audio.error?.(); popText(`Wave ${w}!`);
  log(w === WAVES ? 'The Lantern Eater comes through the portals! Final wave!' : `Wave ${w} of ${WAVES}: ${S.mobs.filter((m) => !m.dead).length} shades pour out of the portals!`, { color: '#ff9f6a' });
}
function clearMobs() {
  for (const e of S.mobs) { G.scene.remove(e.model.root); unregisterEntity(e); const i = G.enemies.indexOf(e); if (i >= 0) G.enemies.splice(i, 1); }
  S.mobs = [];
}
function end(won) {
  if (!S || S.ended) return; S.ended = true;
  const pts = Math.round(Math.min(60, (won ? 20 : 6) + S.kills * 2 + (S.wave - 1) * 3) * (diaryDone('highmarch', 2) ? 1.1 : 1));
  G.ach = G.ach || {}; const st = (G.ach.siege = G.ach.siege || { pts: 0, wins: 0, games: 0 });
  st.pts += pts; st.games++; if (won) st.wins++; G.dirty = true;
  clearMobs();
  if (won) { Audio.questComplete?.(); popText('Victory!'); }
  log(won ? `Victory! The Great Lantern still burns. +${pts} Siege points (${st.pts} in total).` : `The Great Lantern has gone out... +${pts} Siege points for trying (${st.pts} in total).`, { color: won ? '#6fe08a' : '#ff9f6a' });
  const p = G.player;
  setTimeout(() => { if (p && regionAt(p.pos.x, p.pos.z).dungeonId === A.id) { let x = LOBBY.x, z = LOBBY.z + 3; for (let r = 0; r < 8 && !isWalkable(x, z); r++) z += 0.8; p.teleport(x, z); } S = null; hideHud(); }, 4000);
}
function tick() {
  if (!G.started || !G.player) return;
  const now = regionAt(G.player.pos.x, G.player.pos.z).dungeonId === A.id;
  if (now !== inside) { inside = now; for (const o of meshes) o.visible = now; }
  if (beaconMesh && inside) { beaconMesh.scale.setScalar(S ? 0.4 + 0.6 * Math.max(0, S.beacon / S.max) : 1); beaconMesh.material.opacity = 0.6 + Math.sin(G.time * 3) * 0.2; }
  if (!S && now && !G.player.dead) { log('The siege is over. You are taken back to the Siege Sergeant.', { color: '#9fe0ff' }); let x = LOBBY.x, z = LOBBY.z + 3; for (let r = 0; r < 8 && !isWalkable(x, z); r++) z += 0.8; G.player.teleport(x, z); return; }   // logged back in inside an old siege
  if (!S || S.ended) return;
  if (!now && S.wave > 0) { log('You left the siege.', { color: '#ff9f6a' }); clearMobs(); S = null; hideHud(); return; }
  const alive = S.mobs.filter((e) => !e.dead);
  if (!alive.length && G.time >= S.next) {
    if (S.wave >= WAVES) return end(true);
    if (S.wave > 0 && !S.waitMsg) { S.waitMsg = true; S.next = G.time + 6; log(`Wave ${S.wave} cleared! The next wave comes in 6 seconds.`, { color: '#6fe08a' }); return; }
    S.waitMsg = false; spawnWave();
  }
  // shades at the lantern drain it; those you are fighting keep fighting you
  S.hitT += 0.25;
  for (const e of alive) {
    if (e.target) continue;
    if (!e.returning) { e.returning = true; e.moveTarget = { x: A.cx + (rnd(e.sid, 1) - 0.5) * 6, z: A.cz + (rnd(e.sid, 2) - 0.5) * 6 }; }
    if (Math.hypot(e.pos.x - A.cx, e.pos.z - A.cz) < 5.5 && S.hitT >= 2) { S.beacon -= e.def.maxHit * 0.5; }
  }
  if (S.hitT >= 2) S.hitT = 0;
  if (S.beacon <= 0) return end(false);
  paintHud(alive.length);
}
function showHud() { hud = document.getElementById('siege-hud'); if (!hud) { hud = document.createElement('div'); hud.id = 'siege-hud'; document.getElementById('app')?.appendChild(hud); } hud.classList.remove('hidden'); }
function hideHud() { document.getElementById('siege-hud')?.classList.add('hidden'); }
function paintHud(left) {
  if (!hud) return;
  const pc = Math.max(0, Math.min(100, 100 * S.beacon / S.max));
  hud.innerHTML = `<div class="sg-top">🏮 <b>Lantern Siege</b> · Wave ${Math.max(1, S.wave)}/${WAVES} · ${left} shade${left === 1 ? '' : 's'} left</div><div class="sg-bar"><i style="width:${pc}%"></i></div><div class="sg-sub">The Great Lantern ${Math.ceil(pc)}% · your kills ${S.kills}</div>`;
}
export const siegeActive = () => !!S;

// ---- rewards --------------------------------------------------------------------------------------------------
const SHOP = [['warden_helm', 1, 120], ['warden_top', 1, 220], ['warden_legs', 1, 180], ['warden_boots', 1, 90], ['xp_lamp', 1, 25], ['mystery_box', 1, 35], ['ranarr_herb', 5, 40], ['super_combat_3', 1, 30]];
function openRewards() {
  const st = (G.ach && G.ach.siege) || { pts: 0, wins: 0, games: 0 };
  openModal('🏮 Siege Quartermaster', (body) => {
    body.innerHTML = `<p>You have <b>${st.pts}</b> Siege points. Sieges won: ${st.wins} of ${st.games}.</p><p class="muted small">The Lantern Warden set needs Defence 40. Wearing all four pieces gives +10% damage.</p><div class="saw-grid">${SHOP.filter(([id]) => ITEMS[id]).map(([id, n, c], i) => `<button class="btn saw-btn" data-i="${i}" ${st.pts < c ? 'disabled' : ''}><span><b>${n > 1 ? n + ' x ' : ''}${escapeHtml(ITEMS[id].name)}</b><br><small>${c} points</small></span></button>`).join('')}</div>`;
    body.querySelectorAll('[data-i]').forEach((b) => (b.onclick = () => {
      const [id, n, c] = SHOP[+b.dataset.i];
      if (st.pts < c) return;
      if (!canAdd(id, n)) return log('Your backpack is full.', { color: '#ff6060' });
      st.pts -= c; G.ach.siege = st; addItem(id, n); G.dirty = true; Audio.click?.();
      log(`You trade ${c} Siege points for ${n > 1 ? n + ' x ' : ''}${ITEMS[id].name}.`, { color: '#6fe08a' }); refreshModal();
    }));
  });
}
