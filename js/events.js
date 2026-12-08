// ============================================================================
// PureScape — events.js
// Random events, done kindly: every so often a visitor turns up beside you with a gift.
// Talk to them for the reward, or dismiss them. They never teleport you away or hurt you,
// and you can turn them off in Settings > Game rules.
//
// Seasonal events: a host comes to Lumhaven for each season of the year (Winterfest in
// December, Hallowtide in late October, the Spring Egg Hunt at Easter time, Midsummer in
// June/July). Find the hidden things round the realm's towns and bring them back for a
// cosmetic reward that is yours for good.
// ============================================================================
import * as THREE from 'three';
import { G, Bus, log, popText, escapeHtml } from './config.js';
import { Audio } from './audio.js';
import { SKILLS, addXp, getLevel } from './skills.js';
import { defItem, ITEMS, ITEM_ACTS, addItem, removeItem, canAdd, countItem, hasItem, openModal, closeModal, talk, choose, closeDialogue } from './inventory.js';
import { WB, groundY, isWalkable, registerEntity, unregisterEntity, syncProxy, regionAt } from './world.js';
import { createHumanoid, setHumanoidGear, animateModel } from './player.js';
import { showOverheadChat } from './network.js';

// ---- items ------------------------------------------------------------------------------------------------
export function initEvents() {
  if (initEvents.done) return; initEvents.done = true;
  defItem('xp_lamp', { name: 'Lamp', value: 0, untradeable: true, type: 'misc', icon: { shape: 'amulet', color: '#ffd24a' }, examine: 'Rub it to choose a skill to gain experience in.' });
  ITEM_ACTS.xp_lamp = [{ label: 'Rub', fn: rubLamp }];
  defItem('mystery_box', { name: 'Mystery box', value: 0, untradeable: true, type: 'misc', icon: { shape: 'chest', color: '#8a3ac0' }, examine: 'What could be inside?' });
  ITEM_ACTS.mystery_box = [{ label: 'Open', fn: openBox }];
  defItem('kebab', { name: 'Kebab', value: 3, type: 'food', heal: 12, icon: { shape: 'meat', color: '#c08040' }, examine: 'A meaty kebab, a gift from a dwarf.' });
  defItem('frog_mask', { name: 'Frog mask', value: 0, untradeable: true, type: 'armour', slot: 'head', bonus: {}, icon: { shape: 'helm', color: '#3a9a3a' }, color3d: '#3a9a3a', examine: 'Ribbit. A present from the Frog Prince.' });
  for (const [id, name, col, ex] of [['santa_hat', 'Santa hat', '#d02a2a', 'Merry Winterfest! A reward from Father Frost.'], ['pumpkin_head', 'Pumpkin head', '#e07a1a', 'A carved pumpkin to wear. Happy Hallowtide!'], ['bunny_ears', 'Bunny ears', '#f0e8f0', 'From the Spring Egg Hunt. Hop hop!'], ['sun_hat', 'Midsummer sun hat', '#f0d070', 'A wide hat for the long, bright days of Midsummer.']])
    defItem(id, { name, value: 0, untradeable: true, type: 'armour', slot: 'head', bonus: {}, icon: { shape: id === 'pumpkin_head' ? 'egg' : 'hat', color: col }, color3d: col, examine: ex });
  defItem('snow_globe', { name: 'Snow globe', value: 0, untradeable: true, type: 'misc', icon: { shape: 'egg', color: '#cfe8ff' }, examine: 'Shake it and it snows, just round you.' });
  ITEM_ACTS.snow_globe = [{ label: 'Shake', fn: () => { const p = G.player; for (let i = 0; i < 6; i++) setTimeout(() => G.fx?.burst?.(p.pos.x, p.pos.y + 3.2, p.pos.z, { count: 16, color: 0xffffff, speed: 1.6, up: -0.2, life: 2.2, size: 0.16, gravity: 0.6 }), i * 250); log('You shake the snow globe. It snows, just round you!'); } }];
  setInterval(eventTick, 5000);
}

// ---- random events -----------------------------------------------------------------------------------------
const VISITORS = [
  { id: 'genie', name: 'Genie', look: { skin: '#5a8ae0', hair: '#1a1a3a', tunic: '#3a3ae0', legs: '#2a2a8a' }, hello: 'Greetings, master!', lines: ['Greetings, master! You have done well. Take this lamp, and rub it to learn something new.'], gift: () => [['xp_lamp', 1]] },
  { id: 'dwarf', name: 'Drunken Dwarf', look: { skin: '#e0ac7e', hair: '#c86a2a', tunic: '#6a4a2a', legs: '#3a2a1a', scale: 0.72, beard: '#c86a2a' }, hello: 'Oi! You! Hic!', lines: ['Shtop right there! Hic! You look hungry. Have shome of my kebabs, they\'re lovely!'], gift: () => [['kebab', 2], ['coins', 40 + Math.floor(Math.random() * 80)]] },
  { id: 'oldman', name: 'Mysterious Old Man', look: { skin: '#e0ac7e', hair: '#e0e0e0', tunic: '#5a3a7a', legs: '#2a2a2a', beard: '#e0e0e0' }, hello: 'Psst. Over here.', lines: ['Ah, there you are. I have been looking all over for you.', 'I found this lying about. I think you should have it.'], gift: () => [['mystery_box', 1]] },
  { id: 'highwayman', name: 'Rick Turpentine', look: { skin: '#e0ac7e', hair: '#1a1a1a', tunic: '#1a1a1a', legs: '#3a1a1a', gear: { head: 'captains_hat' } }, hello: 'Stand and deliver!', lines: ['Stand and deliver! ...Oh, I beg your pardon, I thought you were somebody else.', 'Please, take this for your trouble, and we\'ll say no more about it.'], gift: () => [['coins', 150 + Math.floor(Math.random() * 250)]] },
  { id: 'frog', name: 'Frog Prince', look: { skin: '#5aa03a', hair: '#3a8a2a', tunic: '#d4a017', legs: '#2a6a2a', scale: 0.85, gear: { head: 'treasure_crown' } }, hello: 'Ribbit! Ahem, hello!', lines: ['A princess kissed me once and look what happened. I mean, ribbit.', 'Please take this, to remember me by.'], gift: () => (hasItem('frog_mask') ? [['xp_lamp', 1]] : [['frog_mask', 1]]) },
];
let visitor = null, nextEventAt = 0;
const EVENT_GAP = () => (8 + Math.random() * 12) * 60;     // seconds of play between visits
function eventTick() {
  if (!G.started || !G.player || G.player.dead) return;
  seasonTick();
  if (G.settings.randomEvents === false) { if (visitor) dismiss(true); return; }
  if (!nextEventAt) nextEventAt = G.playTime + EVENT_GAP();
  if (visitor) { if (G.time > visitor.until) { showOverheadChat(visitor.model, 'Oh well. Goodbye!'); dismiss(true); } return; }
  if (G.playTime < nextEventAt) return;
  if (G.player.ride || G.time < (G.player.inCombatUntil || 0) || !document.getElementById('modal-backdrop')?.classList.contains('hidden')) return;   // never in the middle of things
  if (regionAt(G.player.pos.x, G.player.pos.z).dungeon) return;                       // nor in your house, a dungeon, the siege or the raid
  spawnVisitor(VISITORS[Math.floor(Math.random() * VISITORS.length)]);
}
export function spawnVisitor(v) {
  if (visitor) dismiss(true);
  const p = G.player; if (!p) return;
  let x = p.pos.x + 1.6, z = p.pos.z + 1.2;
  for (let k = 0; k < 12; k++) { const a = k * 0.52, tx = p.pos.x + Math.sin(a) * 1.8, tz = p.pos.z + Math.cos(a) * 1.8; if (isWalkable(tx, tz)) { x = tx; z = tz; break; } }
  const model = createHumanoid(v.look);
  if (v.look.gear) setHumanoidGear(model, v.look.gear, { tunic: v.look.tunic, legs: v.look.legs });
  model.root.position.set(x, groundY(x, z), z);
  WB.scene.add(model.root);
  G.fx?.burst?.(x, groundY(x, z) + 1, z, { count: 24, color: 0xfff2a0, speed: 2, up: 1.5, life: 0.8, size: 0.2, gravity: 1 });
  const ent = { kind: 'npc', name: v.name, pos: new THREE.Vector3(x, groundY(x, z), z), radius: 0.45, hitR: 0.6, height: 2, range: 2.4, moves: true, minimap: '#ffd24a',
    options: () => [{ label: 'Talk-to', target: v.name, color: '#ffff00', fn: () => meet() }, { label: 'Dismiss', target: v.name, color: '#ffff00', instant: true, fn: () => { showOverheadChat(model, 'Suit yourself!'); dismiss(); } }] };
  registerEntity(ent);
  visitor = { v, model, ent, until: G.time + 75, x, z };
  showOverheadChat(model, `${v.hello} ${G.profile.username}!`);
  log(`${v.name} appears beside you. Talk to them for a gift, or Dismiss them.`, { color: '#ffd24a' });
  Audio.chat?.();
}
function meet() {
  if (!visitor) return;
  const v = visitor.v;
  talk(v.lines.map((t) => [v.name, t]), () => {
    if (!visitor) return closeDialogue();
    const gifts = v.gift();
    for (const [id, n] of gifts) { if (id === 'coins' || canAdd(id, n)) addItem(id, n); else log(`Your backpack was full: the ${ITEMS[id]?.name || id} drops at your feet... and vanishes. Sorry!`, { color: '#ff9f6a' }); }
    log(`${v.name} gives you ${gifts.map(([id, n]) => (n > 1 ? `${n} x ` : '') + (ITEMS[id]?.name || id)).join(' and ')}.`, { color: '#6fe08a' });
    closeDialogue(); Audio.levelUp?.();
    G.ach = G.ach || {}; G.ach.events = (G.ach.events || 0) + 1; G.dirty = true;
    showOverheadChat(visitor.model, 'Farewell!'); dismiss();
  }, visitor.ent.pos);
}
function dismiss(quiet) {
  const vv = visitor; if (!vv) return; visitor = null;
  nextEventAt = G.playTime + EVENT_GAP();
  setTimeout(() => { G.fx?.burst?.(vv.ent.pos.x, vv.ent.pos.y + 1, vv.ent.pos.z, { count: 20, color: 0xd8c8ff, speed: 2, up: 1.5, life: 0.7, size: 0.2, gravity: 1 }); WB.scene.remove(vv.model.root); unregisterEntity(vv.ent); }, quiet ? 0 : 1200);
}
/** Per frame: the visitor tags along a step behind you, turned to face you. */
export function updateEvents(dt) {
  const vv = visitor, p = G.player; if (!vv || !p) return;
  const dx = p.pos.x - vv.ent.pos.x, dz = p.pos.z - vv.ent.pos.z, d = Math.hypot(dx, dz);
  let moving = false;
  if (d > 30) { vv.ent.pos.set(p.pos.x + 1.5, 0, p.pos.z + 1); moving = false; }
  else if (d > 2.4) { const s = Math.min(d - 2.2, 4.2 * dt); vv.ent.pos.x += dx / d * s; vv.ent.pos.z += dz / d * s; moving = true; }
  vv.ent.pos.y = groundY(vv.ent.pos.x, vv.ent.pos.z);
  vv.model.root.position.copy(vv.ent.pos); vv.model.root.rotation.y = Math.atan2(dx, dz);
  animateModel(vv.model, dt, moving ? 'walk' : 'idle', moving ? 3.5 : 0);
  syncProxy(vv.ent);
}

// ---- lamps and boxes ---------------------------------------------------------------------------------------
function rubLamp() {
  if (!hasItem('xp_lamp')) return;
  openModal('Choose a skill', (body) => {
    body.innerHTML = `<p class="muted">The lamp grants 10 experience for each level you have in the skill you choose.</p><div class="lamp-grid">${SKILLS.map((s) => `<button class="btn lamp-sk" data-s="${s.id}">${s.icon} ${s.name}<small>+${getLevel(s.id) * 10} xp</small></button>`).join('')}</div>`;
    body.querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => {
      if (!hasItem('xp_lamp')) return closeModal();
      removeItem('xp_lamp', 1); const xp = getLevel(b.dataset.s) * 10; addXp(b.dataset.s, xp); closeModal();
      log(`The lamp glows: +${xp} ${SKILLS.find((s) => s.id === b.dataset.s).name} XP.`, { color: '#ffd24a' }); popText(`+${xp} XP`); Audio.levelUp?.();
    }));
  });
}
const BOX = [['coins', 500, 30], ['uncut_sapphire', 1, 12], ['uncut_emerald', 1, 8], ['uncut_ruby', 1, 4], ['xp_lamp', 1, 14], ['ranarr_seed', 2, 8], ['compost', 5, 8], ['sea_chart', 1, 6], ['frog_mask', 1, 3], ['kebab', 3, 7]];
function openBox() {
  if (!hasItem('mystery_box')) return;
  const pool = BOX.filter(([id]) => ITEMS[id]); let r = Math.random() * pool.reduce((a, x) => a + x[2], 0); let pick = pool[0];
  for (const x of pool) { if ((r -= x[2]) <= 0) { pick = x; break; } }
  removeItem('mystery_box', 1); addItem(pick[0], pick[1]);
  log(`You open the mystery box: ${pick[1] > 1 ? pick[1] + ' x ' : ''}${ITEMS[pick[0]].name}!`, { color: '#ffd24a' }); Audio.levelUp?.();
}

// ---- seasons ------------------------------------------------------------------------------------------------
// id, name, [month, day] from, [month, day] to (inclusive, can wrap the year), host, what you hunt, how many, rewards, colours
const SEASONS = [
  { id: 'winter', name: 'Winterfest', from: [12, 1], to: [1, 6], host: 'Father Frost', hostLook: { skin: '#f0c8a0', hair: '#f4f4f4', beard: '#f4f4f4', tunic: '#c02a2a', legs: '#c02a2a', gear: { head: 'santa_hat' } }, thing: 'stolen present', things: 'stolen presents', n: 6, col: 0xd02a2a, col2: 0xf0d040, rewards: [['santa_hat', 1], ['snow_globe', 1]],
    story: ['Ho ho... oh dear. The Snow Imps have stolen the presents and hidden them all round the realm\'s towns!', 'Find my 6 presents and bring them back, and there\'s something special in it for you.'] },
  { id: 'halloween', name: 'Hallowtide', from: [10, 20], to: [11, 3], host: 'The Grim Gardener', hostLook: { skin: '#e8e8e0', hair: '#1a1a1a', tunic: '#1a1a1a', legs: '#2a1a2a', gear: { head: 'pumpkin_head' } }, thing: 'lost pumpkin', things: 'lost pumpkins', n: 6, col: 0xe07a1a, col2: 0x3a8a2a, rewards: [['pumpkin_head', 1], ['xp_lamp', 1]],
    story: ['Bwahaha... ahem. My prize pumpkins have rolled off to every town in the realm.', 'Bring all 6 back before the moon sets and you shall wear a pumpkin of your own!'] },
  { id: 'spring', name: 'Spring Egg Hunt', from: [3, 25], to: [4, 25], host: 'Bunny Bramblefoot', hostLook: { skin: '#f0e8f0', hair: '#f0e8f0', tunic: '#e8a0c8', legs: '#c8c8e8', scale: 0.85, gear: { head: 'bunny_ears' } }, thing: 'painted egg', things: 'painted eggs', n: 6, col: 0x8ad0ff, col2: 0xf0a0d0, rewards: [['bunny_ears', 1], ['xp_lamp', 1]],
    story: ['Oh, my whiskers! I hid the painted eggs so well that even I can\'t find them!', 'There are 6 of them near the towns. Find them all, please!'] },
  { id: 'summer', name: 'Midsummer', from: [6, 18], to: [7, 10], host: 'Sunny Saltwind', hostLook: { skin: '#c68e5e', hair: '#e8c060', tunic: '#f0d060', legs: '#3a8ac0', gear: { head: 'sun_hat' } }, thing: 'sun stone', things: 'sun stones', n: 6, col: 0xffd24a, col2: 0xff8a2a, rewards: [['sun_hat', 1], ['xp_lamp', 1]],
    story: ['The longest days of the year! Every Midsummer the sun stones scatter across the realm.', 'Gather all 6 and bring them here, and the sun will smile on you.'] },
];
const SPOTS = [[0, 30], [420, 420], [620, 62], [0, 520], [40, -560], [440, -360], [320, -120], [-500, 360]];
export function activeSeason(d = new Date()) {
  try { const forced = new URLSearchParams(location.search).get('season'); if (forced) return SEASONS.find((s) => s.id === forced) || null; } catch (e) { /* ignore */ }
  const k = (d.getMonth() + 1) * 100 + d.getDate();
  return SEASONS.find((s) => { const a = s.from[0] * 100 + s.from[1], b = s.to[0] * 100 + s.to[1]; return a <= b ? k >= a && k <= b : k >= a || k <= b; }) || null;
}
let season = null, built = false;
const seasonKey = (s) => { const d = new Date(); const y = s.from[0] > s.to[0] && d.getMonth() + 1 <= s.to[0] ? d.getFullYear() - 1 : d.getFullYear(); return `${s.id}${y}`; };
const SS = () => { G.ach = G.ach || {}; G.ach.season = G.ach.season || {}; const k = seasonKey(season); return (G.ach.season[k] = G.ach.season[k] || { found: [], done: false }); };
/** Open ground near (x, z): every tile within `clear` is walkable and nothing (an NPC, a board, a stall) stands within clear + 1. */
function freeSpot(x, z, r0 = 6, clear = 1) {
  const ok = (tx, tz) => { for (let dx = -clear; dx <= clear; dx += 0.5) for (let dz = -clear; dz <= clear; dz += 0.5) if (!isWalkable(tx + dx, tz + dz)) return false; return !G.entities.some((e) => !e.removed && e.kind !== 'item' && e.kind !== 'player' && Math.hypot(e.pos.x - tx, e.pos.z - tz) < clear + 1); };
  for (let r = r0; r < r0 + 40; r += 1.5) for (let k = 0; k < 16; k++) { const a = k * 0.3927 + r, tx = x + Math.sin(a) * r, tz = z + Math.cos(a) * r; if (ok(tx, tz)) return [tx, tz]; }
  return [x, z];
}
function seasonTick() {
  if (built) return;
  season = activeSeason(); built = true;
  if (!season) return;
  const s = season;
  // the host and some decorations by the Lumhaven courtyard
  const [tx, tz] = freeSpot(-6, 22, 2, 2.4);           // the decorations need the most room
  const [hx, hz] = freeSpot(tx - 3.2, tz + 0.5, 0, 0.6);
  const host = createHumanoid(s.hostLook);
  if (s.hostLook.gear) setHumanoidGear(host, s.hostLook.gear, { tunic: s.hostLook.tunic, legs: s.hostLook.legs });
  host.root.position.set(hx, groundY(hx, hz), hz); host.root.rotation.y = Math.PI; WB.scene.add(host.root);
  registerEntity({ kind: 'npc', name: s.host, pos: new THREE.Vector3(hx, groundY(hx, hz), hz), radius: 0.45, hitR: 0.6, height: 2, range: 2.4, minimap: '#ffd24a', options: () => [{ label: 'Talk-to', target: s.host, color: '#ffff00', fn: () => talkHost(host) }] });
  decorate(s, tx, tz);
  // the hidden things
  SPOTS.slice(0, s.n).forEach(([sx, sz], i) => {
    if (SS().found.includes(i) || SS().done) return;
    const [x, z] = freeSpot(sx + 9, sz + 7);
    addHidden(s, i, x, z);
  });
  log(`🎉 ${s.name} has come to the realm! Talk to ${s.host} by the Lumhaven courtyard.`, { color: '#ffd24a' });
}
function decorate(s, hx, hz) {
  const grp = new THREE.Group(), M = (c, e) => new THREE.MeshLambertMaterial({ color: c, emissive: e || 0x000000 });
  const y = groundY(hx, hz);
  if (s.id === 'winter') {       // a decorated tree with lights and presents under it
    for (let i = 0; i < 4; i++) { const c = new THREE.Mesh(new THREE.ConeGeometry(1.9 - i * 0.42, 1.8, 8), M(0x1f6a33)); c.position.set(0, 1.2 + i * 1.05, 0); grp.add(c); }
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.35), new THREE.MeshBasicMaterial({ color: 0xffe060 })); star.position.y = 5.4; grp.add(star);
    for (let i = 0; i < 26; i++) { const h = 0.9 + (i / 26) * 3.9, r = 1.75 - (h - 0.9) * 0.36, a = i * 2.4; const b = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 4), new THREE.MeshBasicMaterial({ color: [0xff4a4a, 0xffd24a, 0x4ab0ff, 0x6aff6a][i % 4] })); b.position.set(Math.sin(a) * r, h, Math.cos(a) * r); grp.add(b); }
    for (let i = 0; i < 4; i++) { const g = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 0.5), M([0xd02a2a, 0x2a6ad0, 0xf0d040, 0x3aa04a][i])); g.position.set(Math.sin(i * 1.6) * 1.3, 0.2, Math.cos(i * 1.6) * 1.3); grp.add(g); }
  } else if (s.id === 'halloween') {
    for (let i = 0; i < 5; i++) { const p = new THREE.Mesh(new THREE.SphereGeometry(0.4, 8, 6), M(0xe07a1a, 0x401a00)); p.scale.y = 0.8; p.position.set(Math.sin(i * 1.3) * 1.8, 0.3, Math.cos(i * 1.3) * 1.8); grp.add(p); }
  } else if (s.id === 'spring') {
    for (let i = 0; i < 6; i++) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 6), M([0x8ad0ff, 0xf0a0d0, 0xf0e060][i % 3])); e.scale.y = 1.3; e.position.set(Math.sin(i) * 1.5, 0.3, Math.cos(i) * 1.5); grp.add(e); }
  } else {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3, 6), M(0x8a6a3a)); pole.position.y = 1.5; grp.add(pole);
    const brolly = new THREE.Mesh(new THREE.ConeGeometry(1.6, 0.6, 10), M(0xf0d060)); brolly.position.y = 3; grp.add(brolly);
  }
  grp.position.set(hx, y, hz); WB.scene.add(grp);
  WB.blockCircle?.(hx, hz, 1.6);
}
function addHidden(s, i, x, z) {
  const y = groundY(x, z), g = new THREE.Group();
  const body = new THREE.Mesh(s.id === 'spring' || s.id === 'halloween' ? new THREE.SphereGeometry(0.32, 8, 6) : new THREE.BoxGeometry(0.55, 0.5, 0.55), new THREE.MeshLambertMaterial({ color: s.col, emissive: s.col, emissiveIntensity: 0.25 }));
  body.position.y = 0.3; if (s.id === 'spring') body.scale.y = 1.3; g.add(body);
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.1, 0.12), new THREE.MeshBasicMaterial({ color: s.col2 })); band.position.y = 0.56; g.add(band);
  const glow = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.7, 18), new THREE.MeshBasicMaterial({ color: s.col2, transparent: true, opacity: 0.5, side: THREE.DoubleSide })); glow.rotation.x = -Math.PI / 2; glow.position.y = 0.04; g.add(glow);
  g.position.set(x, y, z); WB.scene.add(g);
  const nm = s.thing[0].toUpperCase() + s.thing.slice(1);
  const ent = registerEntity({ kind: 'object', name: nm, pos: new THREE.Vector3(x, y, z), radius: 0.5, hitR: 0.8, height: 0.8, range: 1.6, moves: true, minimap: '#ffd24a',
    options: () => [{ label: 'Pick-up', target: nm, color: '#00ffff', fn: () => {
      const st = SS(); if (st.found.includes(i)) return;
      st.found.push(i); G.dirty = true; WB.scene.remove(g); unregisterEntity(ent);
      G.player?.triggerAnim?.('pickup'); Audio.click?.(); popText(`${st.found.length} / ${s.n}`);
      log(`You found a ${s.thing}! (${st.found.length} of ${s.n})${st.found.length >= s.n ? ` Take them back to ${s.host}.` : ''}`, { color: '#ffd24a' });
    } }] });
}
function talkHost(model) {
  const s = season, st = SS();
  if (st.done) return talk([[s.host, `Happy ${s.name}, ${G.profile.username}! Thank you again for your help.`]]);
  if (st.found.length >= s.n) {
    const got = [];
    for (const [id, n] of s.rewards) { if (canAdd(id, n)) { addItem(id, n); got.push(ITEMS[id].name); } }
    st.done = true; G.dirty = true; Audio.questComplete?.();
    return talk([[s.host, `You found every one of my ${s.things}! Wonderful!`], [s.host, `Here: ${got.join(' and ')}. Happy ${s.name}!`]], () => { log(`${s.name} complete! You receive: ${got.join(', ')}.`, { color: '#6fe08a' }); closeDialogue(); });
  }
  const hint = SPOTS.slice(0, s.n).map((_, i) => i).filter((i) => !st.found.includes(i)).map((i) => ['Lumhaven', 'Highmarch', 'Saltmere', 'Qadir', 'Hjalmar\'s Rest', 'Greymantle', 'Thornbury', 'Duskhaven'][i]);
  talk([...s.story.map((t) => [s.host, t]), [s.host, `You have found ${st.found.length} of ${s.n}. Still missing: near ${hint.join(', ')}. They glow, so look for a little light on your minimap too.`]]);
}
export const _season = () => season;
export const _evState = () => ({ nextEventAt, playTime: G.playTime, visitor: !!visitor });   // (for tests)
