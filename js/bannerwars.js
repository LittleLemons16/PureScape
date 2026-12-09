// ============================================================================
// PureScape — bannerwars.js
// Banner Wars: a team PvP minigame (capture the flag, in the spirit of the old Castle Wars).
// Talk to the Banner Marshal (east of Lumhaven) and Join. When two or more players are
// waiting, a game starts: Red against Blue in a hidden arena. Take the other team's banner
// from their base and carry it home to your own (while your banner is at home) to score.
// First to 3 captures, or the most after 8 minutes, wins. PvP is on between the teams, but
// nothing is lost: you are knocked out and come back at your base. Tickets buy team capes,
// lamps and mystery boxes from the Marshal.
// ============================================================================
import * as THREE from 'three';
import { G, Bus, log, popText, escapeHtml } from './config.js';
import { Audio } from './audio.js';
import { defItem, ITEMS, addItem, canAdd, openModal, refreshModal } from './inventory.js';
import { WB, DUNGEON_ZONES, isWalkable, regionAt, registerEntity } from './world.js';
import { NET_HANDLERS, PVP_HOOKS, SAFE_PVP, netSend } from './network.js';

const FY = 0.6, A = { id: 'banner', name: 'Banner Wars', x0: -330, x1: -270, z0: -788, z1: -748 };
const BASE = { red: { x: -323, z: -768 }, blue: { x: -277, z: -768 } };
const COL = { red: 0xd83a3a, blue: 0x3a6ad8 };
const LOBBY = { x: 60, z: -60 };
const GAME_S = 8 * 60, WIN = 3;
const queue = new Map();   // name -> time seen
let S = null, joined = false, startAt = 0, meshes = [], flagMesh = {}, carryMesh = null, hud = null;
const me = () => G.profile.username;
const inArena = () => G.player && regionAt(G.player.pos.x, G.player.pos.z).dungeonId === A.id;
const rpByName = (n) => [...G.remotePlayers.values()].find((r) => r.name.toLowerCase() === String(n).toLowerCase());

export function initBannerWars() {
  if (initBannerWars.done) return; initBannerWars.done = true;
  defItem('bw_ticket', { name: 'Banner ticket', value: 0, untradeable: true, stack: true, type: 'misc', icon: { shape: 'rune', color: '#d8b040', glyph: 'B' }, examine: 'Earned in Banner Wars. The Banner Marshal trades them for rewards.' });
  defItem('red_team_cape', { name: 'Red team cape', value: 0, untradeable: true, type: 'armour', slot: 'cape', bonus: { def: 3, str: 1 }, icon: { shape: 'cape', color: '#c83a3a' }, color3d: '#c83a3a', examine: 'For the Red team!' });
  defItem('blue_team_cape', { name: 'Blue team cape', value: 0, untradeable: true, type: 'armour', slot: 'cape', bonus: { def: 3, str: 1 }, icon: { shape: 'cape', color: '#3a6ad8' }, color3d: '#3a6ad8', examine: 'For the Blue team!' });
  NET_HANDLERS.bw = onMsg;
  PVP_HOOKS.push((rp) => {
    if (!S || !inArena()) return undefined;
    const t = S.teams[rp.name.toLowerCase()];
    if (!t) return 'That player is not in this game.';
    return t === S.team ? 'They are on your team!' : true;
  });
  SAFE_PVP.push(() => !!S && inArena());
  setInterval(tick, 400);
}

// ---- the arena and the lobby --------------------------------------------------------------------------------
export function buildBannerArena() {
  const Bd = new WB.Batcher(), { x0, x1, z0, z1 } = A;
  for (let fx = x0; fx < x1 - 0.01; fx += 4) for (let fz = z0; fz < z1 - 0.01; fz += 4) Bd.box(3.94, 0.3, 3.94, fx < -312 ? '#7a5a5a' : fx >= -288 ? '#5a6a8a' : ((Math.floor(fx / 4) + Math.floor(fz / 4)) % 2 ? '#7a7468' : '#6e685c'), fx + 2, FY - 0.15, fz + 2, 0, 'solid', 0.1);
  WB.decks.push({ x0, x1, z0, z1, y: FY });
  WB.setRect(x0 + 1.2, z0 + 1.2, x1 - 1.2, z1 - 1.2, 1);
  for (const [ax, az, bx, bz] of [[x0, z0, x1, z0], [x0, z1, x1, z1], [x0, z0, x0, z1], [x1, z0, x1, z1]]) {
    const L = Math.hypot(bx - ax, bz - az), horiz = az === bz;
    for (let t = 0; t < L - 0.01; t += 4) Bd.box(horiz ? 4.05 : 1.4, 4.5, horiz ? 1.4 : 4.05, '#4a4640', horiz ? ax + t + 2 : ax, FY + 2.25, horiz ? az : az + t + 2, 0, 'solid', 0.08);
    WB.blockSeg(ax, az, bx, bz, 2);
  }
  // cover in the middle and low walls round each base
  for (const [cx, cz, w, d] of [[-300, -775, 3, 6], [-300, -761, 3, 6], [-308, -768, 2, 2], [-292, -768, 2, 2], [-312, -778, 2, 4], [-288, -758, 2, 4]]) { Bd.box(w, 2.2, d, '#5a5650', cx, FY + 1.1, cz); WB.blockRect(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2); }
  for (const [t, b] of Object.entries(BASE)) { Bd.cyl(2.4, 2.6, 0.3, 16, t === 'red' ? '#a03a3a' : '#3a5aa0', b.x, FY + 0.05, b.z); }
  meshes.push(...Bd.build(WB.scene, WB.W.materials, false));
  for (const t of ['red', 'blue']) {
    const g = banner(COL[t]); g.position.set(BASE[t].x, FY, BASE[t].z); WB.scene.add(g); meshes.push(g); flagMesh[t] = g;
    registerEntity({ kind: 'object', name: `${t === 'red' ? 'Red' : 'Blue'} banner`, pos: new THREE.Vector3(BASE[t].x, FY, BASE[t].z), radius: 0.6, hitR: 1, height: 3, range: 2.2, minimap: t === 'red' ? '#ff4040' : '#4080ff',
      options: () => [{ label: 'Take', target: `${t === 'red' ? 'Red' : 'Blue'} banner`, color: '#00ffff', fn: () => take(t) }] });
  }
  for (const o of meshes) o.visible = false;
  DUNGEON_ZONES.push({ id: A.id, name: A.name, dark: 0.15, x0: x0 - 2, x1: x1 + 2, z0: z0 - 2, z1: z1 + 2 });
  WB.W.mapFloors.push({ x0, z0, x1, z1, color: '#6e685c' });
}
function banner(col) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 3, 6), new THREE.MeshLambertMaterial({ color: 0x6a4a2a })); pole.position.y = 1.5; g.add(pole);
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.8), new THREE.MeshLambertMaterial({ color: col, side: THREE.DoubleSide })); cloth.position.set(0.6, 2.5, 0); g.add(cloth);
  g.userData.cloth = cloth; return g;
}
export function buildBannerLobby(at, { registerNpcLines, heightAt }) {
  const B = WB.B, [x, z] = at, y = heightAt(x, z);
  LOBBY.x = x; LOBBY.z = z;
  for (const [s, c] of [[-1, '#c83a3a'], [1, '#3a6ad8']]) { B.cyl(0.07, 0.08, 3, 6, '#6a4a2a', x + s * 2.2, y + 1.5, z - 1.2); B.box(1.1, 0.75, 0.04, c, x + s * 2.2 + 0.55, y + 2.5, z - 1.2); }
  registerNpcLines({ banner_marshal: ['Banner Marshal', 'Red against Blue! Take their banner and bring it home to yours. First to three captures wins.', 'Join, and when two or more players are waiting the game begins. Nothing is lost if you are knocked out.', 'Tickets buy team capes, lamps and mystery boxes.'] });
  WB.addNPC('banner_marshal', 'Banner Marshal', x, z, { tunic: '#7a3a6a', legs: '#2a2a3a', hair: '#d8c890', gear: { body: 'steel_platebody', weapon: 'steel_spear' } }, { wander: 0.4, extra: [{ label: 'Join', fn: joinQueue }, { label: 'Rewards', fn: openRewards }] });
}

// ---- queue, start, messages -------------------------------------------------------------------------------------
function joinQueue() {
  if (S) return log('You are already in a game.');
  if (G.mode !== 'online') return log('Banner Wars needs other players: join a multiplayer world.', { color: '#ff9f6a' });
  joined = !joined;
  netSend({ t: 'bw', op: 'q', on: joined });
  if (joined) { queue.set(me().toLowerCase(), Date.now()); startAt = 0; log('You join the Banner Wars queue. The game starts when two or more players are waiting here.', { color: '#ffd24a' }); }
  else { queue.delete(me().toLowerCase()); log('You leave the Banner Wars queue.'); }
}
function onMsg(m, rp) {
  if (!rp) return;
  const nm = rp.name.toLowerCase();
  if (m.op === 'q') { if (m.on) queue.set(nm, Date.now()); else queue.delete(nm); return; }
  if (m.op === 'start') {
    if (S || !joined) return;
    const teams = {}; for (const n of m.red || []) teams[n] = 'red'; for (const n of m.blue || []) teams[n] = 'blue';
    if (!teams[me().toLowerCase()]) return;
    begin(m.gid, teams, m.t0);
    return;
  }
  if (!S || m.gid !== S.gid) return;
  if (m.op === 'take') { S.flags[m.team] = { state: 'carried', by: nm }; paintFlags(); log(`${rp.name} has taken the ${m.team} banner!`, { color: '#ffd24a' }); }
  if (m.op === 'drop') { S.flags[m.team] = { state: 'home' }; paintFlags(); log(`The ${m.team} banner is back at its base.`, { color: '#9fe0ff' }); }
  if (m.op === 'cap') { S.flags[m.team] = { state: 'home' }; S.score[m.by] = (S.score[m.by] || 0) + 1; paintFlags(); log(`${rp.name} captures the ${m.team} banner for ${m.by === 'red' ? 'Red' : 'Blue'}!`, { color: '#ffd24a' }); Audio.levelUp?.(); }
}
function maybeStart() {
  // the waiting player whose name comes first alphabetically starts the game for everyone
  const now = Date.now();
  for (const [n, t] of queue) if (n !== me().toLowerCase() && (!rpByName(n) || now - t > 120000)) queue.delete(n);
  if (!joined || S || queue.size < 2) { startAt = 0; return; }
  if (!startAt) { startAt = now + 10000; log(`Banner Wars starts in 10 seconds with ${queue.size} players!`, { color: '#ffd24a' }); return; }
  if (now < startAt) return;
  const names = [...queue.keys()].sort();
  if (names[0] !== me().toLowerCase()) return;
  const red = names.filter((_, i) => i % 2 === 0), blue = names.filter((_, i) => i % 2 === 1), gid = Math.floor(Math.random() * 1e9), t0 = Date.now();
  netSend({ t: 'bw', op: 'start', gid, red, blue, t0 });
  const teams = {}; for (const n of red) teams[n] = 'red'; for (const n of blue) teams[n] = 'blue';
  begin(gid, teams, t0);
}
function begin(gid, teams, t0) {
  S = { gid, teams, team: teams[me().toLowerCase()], score: { red: 0, blue: 0 }, flags: { red: { state: 'home' }, blue: { state: 'home' } }, ends: (t0 || Date.now()) + GAME_S * 1000, caps: 0, ended: false };
  joined = false; queue.clear(); startAt = 0;
  toBase();
  log(`Banner Wars! You are on the ${S.team === 'red' ? 'RED' : 'BLUE'} team. Take the other banner and bring it home!`, { color: S.team === 'red' ? '#ff7070' : '#70a0ff' });
  Audio.levelUp?.(); paintFlags();
}
function toBase() { const b = BASE[S.team], p = G.player; let x = b.x + (S.team === 'red' ? 3 : -3), z = b.z + (Math.random() - 0.5) * 4; for (let r = 0; r < 8 && !isWalkable(x, z); r++) x += S.team === 'red' ? 0.8 : -0.8; p.teleport(x, z); }
function take(t) {
  if (!S || !inArena()) return log('The banners are only for Banner Wars games.');
  if (t === S.team) return log('That is your own banner: keep it safe!');
  if (S.flags[t].state !== 'home') return log('Someone already has that banner.');
  S.flags[t] = { state: 'carried', by: me().toLowerCase() }; netSend({ t: 'bw', op: 'take', gid: S.gid, team: t });
  log(`You take the ${t} banner! Run it home to your base!`, { color: '#ffd24a' }); paintFlags();
}
function paintFlags() {
  for (const t of ['red', 'blue']) { const f = S && S.flags[t]; if (flagMesh[t]) flagMesh[t].visible = inside && (!f || f.state === 'home'); }
  if (carryMesh) { carryMesh.removeFromParent(); carryMesh = null; }
  if (!S) return;
  for (const t of ['red', 'blue']) {
    const f = S.flags[t]; if (f.state !== 'carried') continue;
    const holder = f.by === me().toLowerCase() ? G.player.model.root : rpByName(f.by)?.model.root;
    if (!holder) continue;
    carryMesh = banner(COL[t]); carryMesh.scale.setScalar(0.7); carryMesh.position.set(0.3, 0.6, -0.3); holder.add(carryMesh);
  }
}
let inside = false;
function tick() {
  if (!G.started || !G.player) return;
  const p = G.player, here = inArena();
  if (here !== inside) { inside = here; for (const o of meshes) o.visible = here; paintFlags(); }
  if (!S) { if (here && !p.dead) { let x = LOBBY.x, z = LOBBY.z + 3; for (let r = 0; r < 8 && !isWalkable(x, z); r++) z += 0.8; p.teleport(x, z); } maybeStart(); hideHud(); return; }
  if (S.ended) return;
  // knocked out: drop any banner you carried, and come back at your base
  if (p.dead) { for (const t of ['red', 'blue']) if (S.flags[t].state === 'carried' && S.flags[t].by === me().toLowerCase()) { S.flags[t] = { state: 'home' }; netSend({ t: 'bw', op: 'drop', gid: S.gid, team: t }); paintFlags(); } return; }
  if (!here) { toBase(); log('You are back at your base.', { color: '#9fe0ff' }); return; }
  // bring the enemy banner home while yours is safe at home
  const enemy = S.team === 'red' ? 'blue' : 'red', f = S.flags[enemy], b = BASE[S.team];
  if (f.state === 'carried' && f.by === me().toLowerCase() && Math.hypot(p.pos.x - b.x, p.pos.z - b.z) < 3) {
    if (S.flags[S.team].state !== 'home') { if (!S.waitMsg) { S.waitMsg = true; log('Your own banner has been taken: get it back before you can score!', { color: '#ff9f6a' }); } }
    else { S.flags[enemy] = { state: 'home' }; S.score[S.team]++; S.caps++; S.waitMsg = false; netSend({ t: 'bw', op: 'cap', gid: S.gid, team: enemy, by: S.team }); log(`You capture the ${enemy} banner!`, { color: '#6fe08a' }); popText('Capture!'); Audio.levelUp?.(); paintFlags(); }
  }
  if (S.score.red >= WIN || S.score.blue >= WIN || Date.now() > S.ends) return end();
  showHud();
}
function end() {
  S.ended = true;
  const mine = S.score[S.team], theirs = S.score[S.team === 'red' ? 'blue' : 'red'], won = mine > theirs, draw = mine === theirs;
  const tickets = (won ? 10 : draw ? 6 : 4) + S.caps * 2;
  addItem('bw_ticket', tickets); G.ach = G.ach || {}; const st = (G.ach.bw = G.ach.bw || { games: 0, wins: 0 }); st.games++; if (won) st.wins++; G.dirty = true;
  log(`${won ? 'Victory!' : draw ? 'A draw!' : 'Defeat.'} Red ${S.score.red} - ${S.score.blue} Blue. You earn ${tickets} Banner tickets.`, { color: won ? '#6fe08a' : '#ffd24a' });
  if (won) Audio.questComplete?.();
  setTimeout(() => { const p = G.player; S = null; paintFlags(); hideHud(); if (p && inArena()) { let x = LOBBY.x, z = LOBBY.z + 3; for (let r = 0; r < 8 && !isWalkable(x, z); r++) z += 0.8; p.teleport(x, z); } }, 4000);
}
function showHud() {
  if (!hud) { hud = document.createElement('div'); hud.id = 'bw-hud'; document.getElementById('app')?.appendChild(hud); }
  hud.classList.remove('hidden');
  const left = Math.max(0, Math.ceil((S.ends - Date.now()) / 1000)), fl = (t) => (S.flags[t].state === 'home' ? '🏠' : '🏃');
  hud.innerHTML = `<span class="bw-red">Red ${S.score.red} ${fl('red')}</span> <span class="muted">${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}</span> <span class="bw-blue">${fl('blue')} ${S.score.blue} Blue</span><div class="muted small">You are ${S.team === 'red' ? 'Red' : 'Blue'} · first to ${WIN} <button class="btn btn-small" id="bw-leave">Leave</button></div>`;
  hud.querySelector('#bw-leave').onclick = leave;
}
function leave() {
  if (!S) return;
  for (const t of ['red', 'blue']) if (S.flags[t].state === 'carried' && S.flags[t].by === me().toLowerCase()) netSend({ t: 'bw', op: 'drop', gid: S.gid, team: t });
  S = null; paintFlags(); hideHud(); log('You leave the game.');
  const p = G.player; let x = LOBBY.x, z = LOBBY.z + 3; for (let r = 0; r < 8 && !isWalkable(x, z); r++) z += 0.8; p.teleport(x, z);
}
function hideHud() { document.getElementById('bw-hud')?.classList.add('hidden'); }

// ---- rewards ----------------------------------------------------------------------------------------------------
const SHOP = [['red_team_cape', 1, 40], ['blue_team_cape', 1, 40], ['xp_lamp', 1, 15], ['mystery_box', 1, 20], ['super_combat_3', 1, 25]];
function openRewards() {
  openModal('🚩 Banner Marshal', (body) => {
    const have = (G.inventory || []).reduce((a, s) => a + (s && s.id === 'bw_ticket' ? s.qty : 0), 0), st = (G.ach && G.ach.bw) || { games: 0, wins: 0 };
    body.innerHTML = `<p>You have <b>${have}</b> Banner tickets. Games won: ${st.wins} of ${st.games}.</p><div class="saw-grid">${SHOP.filter(([id]) => ITEMS[id]).map(([id, n, c], i) => `<button class="btn saw-btn" data-i="${i}" ${have < c ? 'disabled' : ''}><span><b>${escapeHtml(ITEMS[id].name)}</b><br><small>${c} tickets</small></span></button>`).join('')}</div>`;
    body.querySelectorAll('[data-i]').forEach((b) => (b.onclick = async () => {
      const [id, n, c] = SHOP[+b.dataset.i]; const inv = await import('./inventory.js');
      if (inv.countItem('bw_ticket') < c) return; if (!canAdd(id, n)) return log('Your backpack is full.', { color: '#ff6060' });
      inv.removeItem('bw_ticket', c); addItem(id, n); log(`You trade ${c} tickets for ${ITEMS[id].name}.`, { color: '#6fe08a' }); refreshModal();
    }));
  });
}
export const _bw = () => ({ S, joined, queue: [...queue.keys()] });
