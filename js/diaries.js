// ============================================================================
// PureScape — diaries.js
// Achievement diaries, like the old game's: each region has Easy, Medium and Hard tasks.
// Finish a tier and claim it (from the Quests tab, "Diaries") for an XP lamp, the region's
// diary cape for that tier (it teleports you there), and a lasting perk:
//   Lumhaven hard     +1 crop from every harvest
//   Coast medium      charters cost half;  Coast hard: ships sail 10% faster
//   Highmarch hard    +10% Siege points
//   Desert hard       +10% Construction XP
//   Frostlands hard   +2 Slayer points per task
// Progress is checked for you all the time; nothing needs to be "started".
// ============================================================================
import { G, Bus, log, popText, escapeHtml } from './config.js';
import { Audio } from './audio.js';
import { getLevel } from './skills.js';
import { defItem, ITEMS, ITEM_ACTS, addItem, canAdd, openModal, refreshModal } from './inventory.js';
import { isWalkable, regionAt } from './world.js';

const A = () => { G.ach = G.ach || {}; return G.ach; };
const C = () => (A().dc = A().dc || { visited: {}, harvest: 0, voyages: 0 });
const lv = (s, n) => () => getLevel(s) >= n;
const kill = (t, n = 1) => () => ((A().kills || {})[t] || 0) >= n;
const quest = (id) => () => !!(G.quests && G.quests[id] && G.quests[id].done);
const visit = (id) => () => !!C().visited[id];
const T = (text, check) => ({ text, check });
export const DIARIES = [
  { id: 'lumhaven', name: 'Lumhaven', tele: [0, 36], col: '#3a7ad0', perk: ['', '', '+1 crop from every harvest'], tiers: [
    [T('Reach Woodcutting 10', lv('woodcutting', 10)), T('Defeat a goblin', kill('goblin')), T('Complete "Old Pike\'s Supper"', quest('pike')), T('Harvest a crop from a farming plot', () => C().harvest >= 1), T('Reach Cooking 10', lv('cooking', 10))],
    [T('Reach Farming 25', lv('farming', 25)), T('Reach Herblore 20', lv('herblore', 20)), T('Defeat a hill giant', kill('hill_giant')), T('Complete "The Great Hen Heist"', quest('hens')), T('Build a room in your house', () => Object.keys((A().house || {}).rooms || {}).length >= 2)],
    [T('Reach Farming 60', lv('farming', 60)), T('Reach Construction 50', lv('construction', 50)), T('Defeat the Gravewarden', kill('gravewarden')), T('Harvest 50 crops', () => C().harvest >= 50), T('Reach Prayer 50', lv('prayer', 50))],
  ] },
  { id: 'coast', name: 'Sapphire Coast', tele: [604, 56], col: '#2aa0c0', perk: ['', 'Charters cost half', 'Ships sail 10% faster'], tiers: [
    [T('Visit the Sapphire Coast', visit('coast')), T('Reach Fishing 20', lv('fishing', 20)), T('Defeat a rock crab', kill('rock_crab')), T('Complete a voyage', () => C().voyages >= 1)],
    [T('Reach Sailing 30', lv('sailing', 30)), T('Defeat a pirate', kill('pirate')), T('Complete "Pirate Trouble"', quest('pirate_trouble')), T('Complete 10 voyages', () => C().voyages >= 10)],
    [T('Reach Sailing 60', lv('sailing', 60)), T('Reach Fishing 70', lv('fishing', 70)), T('Complete "The Shark Hunter"', quest('shark_hunter')), T('Complete 40 voyages', () => C().voyages >= 40)],
  ] },
  { id: 'highmarch', name: 'Highmarch', tele: [430, 432], col: '#b03a3a', perk: ['', '', '+10% Siege points'], tiers: [
    [T('Visit the Verdant Vale', visit('vale')), T('Defeat a wolf', kill('wolf')), T('Reach Thieving 10', lv('thieving', 10)), T('Reach Smithing 15', lv('smithing', 15))],
    [T('Complete "Wolves Among the Sheep"', quest('tamsin_wolves')), T('Win a Lantern Siege', () => ((A().siege || {}).wins || 0) >= 1), T('Reach Slayer 30', lv('slayer', 30)), T('Defeat a black knight', kill('black_knight'))],
    [T('Win 5 Lantern Sieges', () => ((A().siege || {}).wins || 0) >= 5), T('Reach Smithing 70', lv('smithing', 70)), T('Defeat a void knight', kill('void_knight')), T('Complete "Master of the Forge"', quest('master_smith'))],
  ] },
  { id: 'desert', name: 'Sandreach Desert', tele: [8, 520], col: '#d8a040', perk: ['', '', '+10% Construction XP'], tiers: [
    [T('Visit the Sandreach Desert', visit('desert')), T('Defeat a scorpion', kill('scorpion')), T('Reach Crafting 10', lv('crafting', 10)), T('Reach Mining 20', lv('mining', 20))],
    [T('Complete "The Dry Wells"', quest('desert_wells')), T('Defeat a sand wraith', kill('sand_wraith')), T('Reach Construction 30', lv('construction', 30)), T('Reach Runecrafting 30', lv('runecrafting', 30))],
    [T('Reach Construction 70', lv('construction', 70)), T('Reach Herblore 60', lv('herblore', 60)), T('Defeat an ember drake', kill('ember_drake')), T('Reach Magic 70', lv('magic', 70))],
  ] },
  { id: 'frost', name: 'Frostlands', tele: [47, -564], col: '#a0d0f0', perk: ['', '', '+2 Slayer points per task'], tiers: [
    [T('Visit the Frostlands', visit('frost')), T('Defeat a frost wolf', kill('frost_wolf')), T('Reach Firemaking 20', lv('firemaking', 20)), T('Reach Agility 10', lv('agility', 10))],
    [T('Defeat an ice troll', kill('ice_troll')), T('Complete "Trolls at the Gate"', quest('trolls_gate')), T('Reach Slayer 40', lv('slayer', 40)), T('Reach Agility 30', lv('agility', 30))],
    [T('Defeat Frostfang', kill('frostfang')), T('Defeat a frost wraith', kill('frost_wraith')), T('Reach Slayer 70', lv('slayer', 70)), T('Reach Woodcutting 75', lv('woodcutting', 75))],
  ] },
];
const TIERS = ['Easy', 'Medium', 'Hard'];
const claimed = (d, t) => !!(A().diary && A().diary[`${d.id}${t}`]);
export const diaryDone = (id, t) => { const d = DIARIES.find((x) => x.id === id); return !!d && claimed(d, t); };
const tierDone = (d, t) => d.tiers[t].every((x) => { try { return x.check(); } catch (e) { return false; } });

export function initDiaries() {
  if (initDiaries.done) return; initDiaries.done = true;
  for (const d of DIARIES) for (let t = 0; t < 3; t++) {
    const id = `${d.id}_cape_${t + 1}`;
    defItem(id, { name: `${d.name} cape (${TIERS[t].toLowerCase()})`, value: 0, untradeable: true, type: 'armour', slot: 'cape', bonus: { def: 1 + t * 2, pray: t }, icon: { shape: 'cape', color: d.col }, color3d: d.col, examine: `Proof that you finished the ${TIERS[t].toLowerCase()} ${d.name} diary. It can teleport you there.` });
    ITEM_ACTS[id] = [{ label: 'Teleport', fn: () => { const p = G.player; if (!p || p.dead) return; if (G.time < (p.inCombatUntil || 0)) return log('You can\'t teleport during combat.', { color: '#ff6060' }); Audio.teleport?.(); let [x, z] = d.tele; for (let r = 0; r < 8 && !isWalkable(x, z); r++) x += 0.8; p.teleport(x, z); log(`Your cape takes you to ${d.name}.`, { color: '#9fe0ff' }); } }];
  }
  Bus.on('farmHarvest', () => { C().harvest++; G.dirty = true; });
  Bus.on('voyage', () => { C().voyages++; G.dirty = true; });
  const seen = {};
  setInterval(() => {
    if (!G.started || !G.player) return;
    const r = regionAt(G.player.pos.x, G.player.pos.z).id; if (r && !C().visited[r]) { C().visited[r] = 1; G.dirty = true; }
    // tell the player once when a tier is ready to claim
    for (const d of DIARIES) for (let t = 0; t < 3; t++) { const k = d.id + t; if (!claimed(d, t) && !seen[k] && tierDone(d, t)) { seen[k] = 1; log(`📒 You have finished the ${TIERS[t].toLowerCase()} ${d.name} diary! Claim your reward in the Quests tab (Diaries).`, { color: '#ffd24a' }); Audio.levelUp?.(); } }
  }, 4000);
}
function claim(d, t) {
  if (claimed(d, t) || !tierDone(d, t)) return;
  const cape = `${d.id}_cape_${t + 1}`;
  if (!canAdd(cape) || !canAdd('xp_lamp', t + 1)) return log('Make some room in your backpack first.', { color: '#ff6060' });
  (A().diary = A().diary || {})[`${d.id}${t}`] = true; G.dirty = true;
  addItem(cape, 1); if (ITEMS.xp_lamp) addItem('xp_lamp', t + 1);
  Audio.questComplete?.(); popText(`${d.name} ${TIERS[t]} diary!`);
  log(`You claim the ${TIERS[t].toLowerCase()} ${d.name} diary: ${ITEMS[cape].name} and ${t + 1} lamp${t ? 's' : ''}.${d.perk[t] ? ` Perk unlocked: ${d.perk[t]}.` : ''}`, { color: '#6fe08a' });
}
export function openDiaries(sel = 0) {
  openModal('📒 Achievement diaries', (body) => {
    const d = DIARIES[sel];
    body.innerHTML = `<div class="dy-tabs">${DIARIES.map((x, i) => { const n = [0, 1, 2].filter((t) => claimed(x, t)).length; return `<button class="btn btn-small ${i === sel ? 'on' : ''}" data-d="${i}">${escapeHtml(x.name)} ${'★'.repeat(n)}${'☆'.repeat(3 - n)}</button>`; }).join('')}</div>
      ${d.tiers.map((tasks, t) => {
        const done = tierDone(d, t), got = claimed(d, t);
        return `<div class="dy-tier"><div class="dy-head"><b>${TIERS[t]}</b>${d.perk[t] ? ` <span class="muted small">perk: ${escapeHtml(d.perk[t])}</span>` : ''}${got ? '<span class="dy-ok">✓ Claimed</span>' : done ? `<button class="btn btn-small btn-primary" data-c="${t}">Claim reward</button>` : ''}</div>
          ${tasks.map((x) => { let ok = false; try { ok = x.check(); } catch (e) { /* ignore */ } return `<div class="dy-task ${ok ? 'ok' : ''}">${ok ? '✔' : '○'} ${escapeHtml(x.text)}</div>`; }).join('')}</div>`;
      }).join('')}
      <p class="muted small">Each tier gives its cape (which teleports you to ${escapeHtml(d.name)}) and XP lamps.</p>`;
    body.querySelectorAll('[data-d]').forEach((b) => (b.onclick = () => openDiaries(+b.dataset.d)));
    body.querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => { claim(d, +b.dataset.c); openDiaries(sel); }));
  });
}
