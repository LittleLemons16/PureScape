// ============================================================================
// PureScape — achievements.js
// Long-term goals (like old-school "diary" tasks): skill milestones, kill counts, quests, wealth,
// plus rare skilling pets and the level-99 celebration. Progress is saved with the character.
// ============================================================================
import { buildPetModel, followOwner } from './pets3d.js';
import * as THREE from 'three';
import { G, Bus, log, popText, escapeHtml, formatNum } from './config.js';
import { Audio } from './audio.js';
import { SKILLS, SKILL_BY_ID, getLevel, addXp, totalLevel } from './skills.js';
import { openModal, defItem, ITEMS, ITEM_ACTS, addItem, hasItem, removeItem, QUESTS } from './inventory.js';

// ---- state (saved with the character: see save.js) ---------------------------------------------
export function freshAch() { return { done: {}, kills: {}, pets: {}, c99: {} }; }
const A = () => (G.ach = G.ach || freshAch());

// ---- the task list -----------------------------------------------------------------------------
const TASKS = [];
const LV = [[10, 250], [30, 1000], [50, 4000], [70, 12000], [90, 40000], [99, 100000]];
function buildTasks() {
  if (TASKS.length) return;
  for (const s of SKILLS) for (const [lv, coins] of LV) {
    if (s.id === 'hitpoints' && lv <= 10) continue;
    TASKS.push({ id: `${s.id}${lv}`, cat: 'Skills', name: `${s.name} ${lv}`, desc: `Reach level ${lv} ${s.name}.`, coins, check: () => getLevel(s.id) >= lv, prog: () => [Math.min(lv, getLevel(s.id)), lv] });
  }
  for (const [n, coins] of [[100, 500], [500, 3000], [2500, 25000]]) TASKS.push({ id: `kills${n}`, cat: 'Combat', name: `${formatNum(n)} kills`, desc: `Defeat ${formatNum(n)} monsters.`, coins, check: () => totalKills() >= n, prog: () => [Math.min(n, totalKills()), n] });
  for (const [type, name, coins] of [['goblin', 'Goblin slayer', 1000], ['skeleton', 'Bone breaker', 2000], ['hill_giant', 'Giant killer', 4000], ['frost_wolf', 'Wolf hunter', 5000], ['scorpion', 'Sand stinger', 5000], ['ogre', 'Ogre hunter', 8000]])
    TASKS.push({ id: `kill_${type}`, cat: 'Combat', name, desc: `Defeat 50 ${type.replace('_', ' ')}s.`, coins, check: () => (A().kills[type] || 0) >= 50, prog: () => [Math.min(50, A().kills[type] || 0), 50] });
  for (const [type, name, coins] of [['gravewarden', 'Warden of the Crypt', 20000], ['vazgoroth', 'Demon bane', 30000], ['ember_drake', 'Drake slayer', 100000], ['hollow_king', 'Regicide', 150000], ['frostfang', 'Frostfang down', 120000], ['gravel_king', 'King of the Mine', 15000]])
    TASKS.push({ id: `boss_${type}`, cat: 'Combat', name, desc: `Defeat ${type.replace('_', ' ')}.`, coins, check: () => (A().kills[type] || 0) >= 1, prog: () => [Math.min(1, A().kills[type] || 0), 1] });
  for (const [n, coins] of [[1, 0], [5, 0], [10, 0], [20, 0], [30, 0], [48, 0], [63, 0]]) TASKS.push({ id: `quests${n}`, cat: 'Quests', name: n === 1 ? 'First steps' : `${n} quests`, desc: `Complete ${n} quest${n > 1 ? 's' : ''}.`, coins, check: () => doneQuests() >= n, prog: () => [Math.min(n, doneQuests()), n] });
  for (const [n, coins] of [[100, 300], [250, 1500], [500, 6000], [1000, 30000], [1500, 100000]]) TASKS.push({ id: `total${n}`, cat: 'Quests', name: `Total level ${n}`, desc: `Reach a total level of ${n}.`, coins, check: () => totalLevel() >= n, prog: () => [Math.min(n, totalLevel()), n] });
  for (const [n, coins] of [[1000, 100], [10000, 500], [100000, 5000], [1000000, 25000]]) TASKS.push({ id: `coins${n}`, cat: 'Wealth', name: `${formatNum(n)} coins`, desc: `Hold ${formatNum(n)} coins at once.`, coins: Math.max(coins, 0), check: () => (G.coins || 0) >= n, prog: () => [Math.min(n, G.coins || 0), n] });
  TASKS.push({ id: 'pet1', cat: 'Pets', name: 'A new friend', desc: 'Receive a skilling pet.', coins: 5000, check: () => Object.keys(A().pets).length >= 1, prog: () => [Math.min(1, Object.keys(A().pets).length), 1] });
  TASKS.push({ id: 'cape99', cat: 'Skills', name: 'The first 99', desc: 'Reach level 99 in any skill.', coins: 250000, check: () => SKILLS.some((s) => getLevel(s.id) >= 99), prog: () => [Math.min(99, Math.max(...SKILLS.map((s) => getLevel(s.id)))), 99] });
}
const totalKills = () => Object.values(A().kills).reduce((a, b) => a + b, 0);
const doneQuests = () => QUESTS.reduce((a, q) => a + (G.quests?.[q.id]?.done ? 1 : 0), 0);

// ---- checking + rewards ------------------------------------------------------------------------
let dirty = true;
function checkAll() {
  if (!G.started || !G.skills) return;
  for (const t of TASKS) {
    if (A().done[t.id]) continue;
    let ok = false; try { ok = t.check(); } catch (e) { ok = false; }
    if (!ok) continue;
    A().done[t.id] = Date.now();
    G.dirty = true;
    Audio.questComplete && Audio.questComplete();
    log(`🏆 Achievement unlocked: ${t.name} — ${t.desc}`, { color: '#ffd24a', scroll: true });
    popText(`🏆 ${t.name}`);
  }
}
export const achievementPoints = () => Object.keys(A().done).length;

// ---- level 99 celebration ------------------------------------------------------------------------
function celebrate99(skillId) {
  const s = SKILL_BY_ID[skillId], p = G.player;
  A().c99[skillId] = 1;
  log(`🎆 Congratulations! You have reached the highest possible ${s.name} level of 99!`, { color: '#ff9cf0', scroll: true });
  popText(`🎆 99 ${s.name}!`);
  Audio.questComplete && Audio.questComplete();
  if (G.fx && p) for (let i = 0; i < 6; i++) setTimeout(() => G.fx.burst(p.pos.x + (Math.random() - 0.5) * 5, p.pos.y + 4 + Math.random() * 3, p.pos.z + (Math.random() - 0.5) * 5, { count: 60, color: [0xffd24a, 0xff6ab0, 0x6ad0ff, 0x8aff8a][i % 4], speed: 5, up: 1.5, life: 1.6, size: 0.3, gravity: 3 }), i * 450);
}

// ---- pets ----------------------------------------------------------------------------------------
const PETS = {
  woodcutting: ['pet_beaver', 'Beaver', '#8a5a2a'], mining: ['pet_rock_golem', 'Rock golem', '#8a8a92'], fishing: ['pet_heron', 'Heron', '#9ab8d8'],
  cooking: ['pet_chef_rat', 'Chef rat', '#c8a46a'], thieving: ['pet_rocky', 'Rocky', '#a0a0a0'], runecrafting: ['pet_rift', 'Rift guardian', '#8a6ae0'], fletching: ['pet_owl', 'Owl', '#c0a070'],
  farming: ['pet_tangleroot', 'Tangleroot', '#78c850'], herblore: ['pet_herbi', 'Herbi', '#6ad89a'], hunter: ['pet_fennec', 'Fennec', '#e08a3a'],
  sailing: ['pet_parrot', 'Parrot', '#d83a2a'], construction: ['pet_plank_golem', 'Plank golem', '#b08a5a'],
};
// These skills have no single 'success' moment, so their pet is rolled from the XP each action gives: about 1 in 400,000 XP
// (the same as roughly 1 in 3,500 actions at ~115 XP each). Thieving, Runecrafting and Fletching used to be listed but could never drop.
const XP_PET_SKILLS = new Set(['thieving', 'runecrafting', 'fletching', 'farming', 'herblore', 'hunter', 'sailing', 'construction']);
const PET_RATE = 1 / 3500;      // per successful action (old-school pets are rarer still; this keeps them within reach)
let follower = null;
let petsRegistered = false;
function registerPets() {
  if (petsRegistered) return; petsRegistered = true;
  for (const [, [id, name, color]] of Object.entries(PETS)) {
    defItem(id, { name, value: 0, type: 'pet', slot: 'pet', untradeable: true, icon: { shape: 'paw', color }, examine: `A ${name.toLowerCase()} that follows you around. Put it in the pet slot of your equipment and it stays with you.` });
  }
}
// The pet items must exist BEFORE a save is loaded: loading drops any item it doesn't know, and they used to be registered
// a moment later, so a pet in your backpack or bank vanished every time you logged in.
registerPets();
/** Gives back any pet you have won that is no longer anywhere (lost to the old loading bug): into the pet slot, else the backpack, else the bank. */
function restoreLostPets() {
  const have = (id) => G.inventory.some((s) => s && s.id === id) || (G.bank || []).some((s) => s && s.id === id) || Object.values(G.equipment || {}).some((e) => e && e.id === id);
  for (const [, [id, name]] of Object.entries(PETS)) {
    if (!A().pets[id] || have(id)) continue;
    if (!G.equipment.pet) G.equipment.pet = { id, qty: 1 };
    else if (G.inventory.indexOf(null) >= 0) G.inventory[G.inventory.indexOf(null)] = { id, qty: 1 };
    else (G.bank = G.bank || []).push({ id, qty: 1 });
    log(`🐾 Your ${name.toLowerCase()} found its way back to you! (Pets now have their own slot in your equipment.)`, { color: '#ff9cf0', scroll: true });
    G.dirty = true;
  }
  Bus.emit('inventory'); Bus.emit('equipment');
}
/** The pet in your pet slot follows you; empty the slot and it goes home. */
function syncPet() {
  const e = G.equipment && G.equipment.pet, want = e && Object.values(PETS).find(([id]) => id === e.id);
  if (!want) { if (follower) dismissPet(); return; }
  if (follower && follower.id === want[0]) return;
  togglePet(want[0], want[1], want[2]);
}
function togglePet(id, name, color) {
  dismissPet();
  let g = buildPetModel(id), tail = null;
  if (!g) {                    // (a plain fallback for any pet without its own model)
    g = new THREE.Group();
    const mat = new THREE.MeshLambertMaterial({ color }), dark = new THREE.MeshLambertMaterial({ color: 0x222222 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 0.8), mat); body.position.y = 0.4;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.36, 0.4), mat); head.position.set(0, 0.62, 0.5);
    const e1 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.06), dark), e2 = e1.clone(); e1.position.set(-0.12, 0.7, 0.7); e2.position.set(0.12, 0.7, 0.7);
    tail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.4), mat); tail.position.set(0, 0.5, -0.55);
    g.add(body, head, e1, e2, tail);
  }
  const p = G.player; g.position.set(p.pos.x - 1, p.pos.y, p.pos.z - 1);
  G.scene.add(g);
  follower = { id, g, tail, moving: false };
  log(`Your ${name.toLowerCase()} pads along beside you.`);
}
function dismissPet() { if (follower) { follower.g.removeFromParent(); follower = null; } }
export function updatePet(dt, groundFn) {
  if (!follower || !G.player) return;
  const p = G.player, g = follower.g;
  if (g.userData.update) { followOwner(g, p.pos.x, p.pos.z, p.rotY, dt, G.time, groundFn); follower.moving = g.userData.moving; return; }
  const bx = p.pos.x - Math.sin(p.rotY) * 1.6 + Math.cos(p.rotY) * 0.9, bz = p.pos.z - Math.cos(p.rotY) * 1.6 - Math.sin(p.rotY) * 0.9;   // (plain fallback model)
  const dx = bx - g.position.x, dz = bz - g.position.z, d = Math.hypot(dx, dz);
  if (d > 14) { g.position.x = bx; g.position.z = bz; } else if (d > 0.4) { const sp = Math.min(d, (4 + d * 1.6) * dt); g.position.x += dx / d * sp; g.position.z += dz / d * sp; g.rotation.y = Math.atan2(dx, dz); }
  g.position.y += ((groundFn ? groundFn(g.position.x, g.position.z) : p.pos.y) - g.position.y) * Math.min(1, dt * 10);
  if (follower.tail) follower.tail.rotation.y = Math.sin(G.time * 8) * 0.4;
}
function rollPet(skill, rate = PET_RATE) {
  const pet = PETS[skill];
  if (!pet || A().pets[pet[0]] || Math.random() > rate) return;
  A().pets[pet[0]] = 1;
  if (!G.equipment.pet) { G.equipment.pet = { id: pet[0], qty: 1 }; Bus.emit('equipment'); }      // straight into the pet slot (it follows you at once)
  else if (!addItem(pet[0], 1)) { (G.bank = G.bank || []).push({ id: pet[0], qty: 1 }); log('Your backpack is full, so your new pet waits in your bank.', { color: '#ff9cf0' }); }
  log(`🐾 You have a funny feeling like you're being followed... You receive a pet ${pet[1].toLowerCase()}!`, { color: '#ff9cf0', scroll: true });
  popText(`🐾 Pet: ${pet[1]}!`);
  dirty = true;
}

// ---- the window ------------------------------------------------------------------------------------
let cat = 'Skills';
export function openAchievements() {
  buildTasks();
  openModal('🏆 Achievements', (body) => {
    const cats = ['Skills', 'Combat', 'Quests', 'Wealth', 'Pets'];
    const done = TASKS.filter((t) => A().done[t.id]).length;
    const list = TASKS.filter((t) => t.cat === cat).sort((a, b) => (A().done[a.id] ? 1 : 0) - (A().done[b.id] ? 1 : 0));
    const petRow = cat === 'Pets' ? `<div class="muted small" style="margin:4px 0">Pets: ${Object.values(PETS).map(([id, name]) => `${A().pets[id] ? '✅' : '⬜'} ${escapeHtml(name)}`).join(' · ')}<br>Each successful action has a small chance (about 1 in 3,500) of giving the pet for that skill.</div>` : '';
    body.innerHTML = `<div class="muted small" style="margin-bottom:6px">${done} / ${TASKS.length} complete</div>
      <div class="ach-tabs">${cats.map((c) => `<button class="btn btn-small ${c === cat ? 'on' : ''}" data-c="${c}">${c} (${TASKS.filter((t) => t.cat === c && A().done[t.id]).length}/${TASKS.filter((t) => t.cat === c).length})</button>`).join('')}</div>
      ${petRow}<div class="ach-list">${list.map((t) => { const [c, m] = t.prog(); const ok = !!A().done[t.id]; return `<div class="ach-row ${ok ? 'ok' : ''}"><span class="ach-mark">${ok ? '✅' : '⬜'}</span><span class="ach-main"><b>${escapeHtml(t.name)}</b><small>${escapeHtml(t.desc)}</small>${ok ? '' : `<span class="ach-bar"><span style="width:${Math.min(100, (c / m) * 100)}%"></span></span>`}</span><span class="ach-rew">${ok ? "Done" : "&nbsp;"}</span></div>`; }).join('')}</div>`;
    body.querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', () => { cat = b.dataset.c; openAchievements(); }));
  }, { cls: 'wide' });
}

// ---- wiring ------------------------------------------------------------------------------------------
let wired = false;
export function initAchievements() {
  if (wired) return; wired = true;
  buildTasks(); registerPets();
  restoreLostPets();
  Bus.on('equipment', syncPet); syncPet();
  Bus.on('kill', (type) => { A().kills[type] = (A().kills[type] || 0) + 1; dirty = true; });
  Bus.on('xp', (id) => { dirty = true; if (getLevel(id) >= 99 && !A().c99[id]) celebrate99(id); });
  Bus.on('skillSuccess', (skill) => rollPet(skill));
  Bus.on('xp', (skill, gained) => { if (XP_PET_SKILLS.has(skill)) rollPet(skill, Math.min(0.01, (gained || 0) / 400000)); });
  Bus.on('questComplete', () => { dirty = true; });
  Bus.on('inventory', () => { dirty = true; });
  setInterval(() => { if (dirty) { dirty = false; checkAll(); } }, 1500);
}
