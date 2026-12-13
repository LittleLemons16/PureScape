// ============================================================================
// PureScape — skills2.js
// Four more skills in the old-school style:
//   Fletching    knife + logs -> arrow shafts / unstrung bows; bow string -> strung bows
//   Crafting     needle + thread + leather -> leather armour; cowhide -> leather
//   Runecrafting mine rune essence, then craft it into runes at an altar
//   Agility      obstacle course (built in extras.js) with a lap bonus
// XP amounts and level requirements follow the old-school values.
// ============================================================================
import { G, Bus, log, popText, escapeHtml, formatNum } from './config.js';
import { Audio } from './audio.js';
import { SKILLS, SKILL_BY_ID, addXp, getLevel } from './skills.js';
import { defItem, ITEMS, ITEM_ACTS, BELT, SHOPS, addItem, removeItem, countItem, hasItem, canAdd, openModal, closeModal, getIcon } from './inventory.js';
import { ROCK_DEFS } from './gathering.js';

/** Registers the skills, items and the essence rock. Called once from main.js (kept out of module load because of circular imports). */
export function initSkills2() {
  if (initSkills2.done) return; initSkills2.done = true;
  // ---- the skills themselves (added before any character is created) ----------------------------
  for (const s of [
    { id: 'fletching', name: 'Fletching', icon: '🪶', color: '#8a9a4a' },
    { id: 'crafting', name: 'Crafting', icon: '🧵', color: '#b07a4a' },
    { id: 'runecrafting', name: 'Runecrafting', icon: '🌀', color: '#7a6ae0' },
    { id: 'agility', name: 'Agility', icon: '🏃', color: '#4aa0a8' },
  ]) { if (!SKILL_BY_ID[s.id]) { SKILLS.push(s); SKILL_BY_ID[s.id] = s; } }

  // ---- items -------------------------------------------------------------------------------------
  defItem('knife', { name: 'Knife', value: 6, type: 'tool', icon: { shape: 'knife', color: '#cfd6dc' }, examine: 'A handy knife for fletching.' });
  defItem('needle', { name: 'Needle', value: 1, type: 'tool', icon: { shape: 'needle', color: '#c8c8d0' }, examine: 'Used with thread for crafting.' });
  defItem('thread', { name: 'Thread', value: 1, stack: true, type: 'misc', icon: { shape: 'bait', color: '#e8e0d0' }, examine: 'Used with a needle for crafting.' });
  defItem('bow_string', { name: 'Bow string', value: 10, stack: true, type: 'misc', icon: { shape: 'bait', color: '#d8cfa0' }, examine: 'A string for a bow.' });
  defItem('arrow_shaft', { name: 'Arrow shaft', value: 1, stack: true, type: 'misc', icon: { shape: 'arrow', color: '#c8a46a' }, examine: 'An arrow shaft. It needs heads and feathers.' });
  defItem('leather', { name: 'Leather', value: 1, type: 'misc', icon: { shape: 'hide', color: '#a0683a' }, examine: 'Tanned cowhide.' });
  // the rest of the runes, a talisman and a tiara for every altar, and the blank tiara
  for (const [id, name, v, glyph, col] of [['body_rune', 'Body rune', 7, 'B', '#5a7ae8'], ['cosmic_rune', 'Cosmic rune', 100, 'C', '#e8e070'], ['nature_rune', 'Nature rune', 180, 'N', '#3ac05a'], ['law_rune', 'Law rune', 240, 'L', '#4a6ae8']])
    if (!ITEMS[id]) defItem(id, { name, value: v, stack: true, type: 'rune', icon: { shape: 'rune', color: col, glyph }, examine: name === 'Nature rune' ? 'Used for alchemy spells.' : name === 'Law rune' ? 'Used for teleport spells.' : 'One of the runes of the Runecrafting Circle.' });
  defItem('tiara', { name: 'Tiara', value: 40, type: 'armour', slot: 'head', bonus: {}, icon: { shape: 'helm', color: '#c8c8d0' }, color3d: '#c8c8d0', examine: 'A plain silver tiara. Bind a talisman into it at the matching altar.' });
  for (const [rune, altar, , , , col] of ALTARS) {
    const el = elOf(rune), El = el[0].toUpperCase() + el.slice(1);
    defItem(el + '_talisman', { name: El + ' talisman', value: 4 + Math.round((ITEMS[rune]?.value || 10) * 2), type: 'misc', icon: { shape: 'amulet', color: col }, examine: `A mysterious power emanates from it. It opens the way to the ${altar.toLowerCase()}.` });
    ITEM_ACTS[el + '_talisman'] = [{ label: 'Locate', fn: () => locateAltar(el) }];
    defItem(el + '_tiara', { name: El + ' tiara', value: 50, type: 'armour', slot: 'head', bonus: { mag: 1 }, icon: { shape: 'helm', color: col }, color3d: col, examine: `Worn instead of an ${el} talisman to use the ${altar.toLowerCase()}.` });
  }
  SHOPS.runeshop = { name: 'Wizard Orrin\'s Rune Supplies', sellRate: 1.0, buyRate: 0.4, stock: ['tiara', 'air_rune', 'mind_rune', 'water_rune', 'earth_rune', 'fire_rune', 'body_rune', 'chaos_rune'] };
  // goods from the market stalls
  for (const [id, name, value, type, icon, extra] of [
    ['cake', 'Cake', 50, 'food', { shape: 'bread', color: '#e8c88a' }, { heal: 12 }], ['silk', 'Silk', 60, 'misc', { shape: 'hide', color: '#e04a8a' }, {}],
    ['fur', 'Fur', 120, 'misc', { shape: 'hide', color: '#8a6a4a' }, {}], ['silver_bar', 'Silver bar', 150, 'misc', { shape: 'bar', color: '#d8dde4' }, {}],
    ['spice', 'Spice', 230, 'misc', { shape: 'sack', color: '#c84a1a' }, {}], ['uncut_sapphire', 'Uncut sapphire', 250, 'misc', { shape: 'rune', color: '#3a5ae8', glyph: '◆' }, {}],
    ['uncut_emerald', 'Uncut emerald', 500, 'misc', { shape: 'rune', color: '#3ac85a', glyph: '◆' }, {}], ['uncut_ruby', 'Uncut ruby', 1000, 'misc', { shape: 'rune', color: '#e83a4a', glyph: '◆' }, {}]])
    if (!ITEMS[id]) defItem(id, Object.assign({ name, value, type, icon, examine: `${name}, from a market stall.` }, extra));
  defItem('mark_of_grace', { name: 'Mark of grace', value: 0, stack: true, untradeable: true, type: 'misc', icon: { shape: 'rune', color: '#3fbf5f', glyph: 'G' }, examine: 'Found on the Agility course. Coach Fen trades them for Graceful clothing.' });
  for (const [id, name, slot, shape] of [['graceful_hood', 'Graceful hood', 'head', 'coif'], ['graceful_top', 'Graceful top', 'body', 'body'], ['graceful_legs', 'Graceful legs', 'legs', 'legs'], ['graceful_boots', 'Graceful boots', 'boots', 'boots']])
    defItem(id, { name, value: 0, untradeable: true, type: 'armour', slot, bonus: { def: 2, pray: 2 }, icon: { shape, color: '#2f8a4f' }, color3d: '#2f8a4f', examine: 'Light as a feather. Wear the full Graceful set for +10% Agility XP.' });
  defItem('rune_essence', { name: 'Rune essence', value: 4, type: 'misc', icon: { shape: 'rune', color: '#d8d0f0', glyph: 'E' }, examine: 'Takes it to an altar to be turned into runes.' });
  const UNSTRUNG = { shortbow: ['Shortbow (u)', 1, '#a8783e'], oak_shortbow: ['Oak shortbow (u)', 20, '#b88a4e'], willow_shortbow: ['Willow shortbow (u)', 35, '#9a9a5a'], maple_shortbow: ['Maple shortbow (u)', 50, '#c0702a'], yew_longbow: ['Yew longbow (u)', 65, '#6b3a1a'] };
  for (const [id, [name, , color]] of Object.entries(UNSTRUNG)) defItem(id + '_u', { name, value: Math.max(1, Math.round((ITEMS[id]?.value || 50) * 0.5)), type: 'misc', icon: { shape: id.includes('long') ? 'longbow' : 'bow', color, variant: 'unstrung' }, examine: 'It needs a bow string.' });
  BELT.add('knife'); BELT.add('needle');
  // mining rune essence
  ROCK_DEFS.essence = { name: 'Rune essence', level: 1, xp: 5, ore: 'rune_essence', base: 0.7, respawn: 3, color: '#d8d0f0', glow: true, mapColor: '#d8d0f0' };


  registerActions();
}

// ---- a generic "make things" window -----------------------------------------------------------
let makeQty = 1;
Bus.on('modalFresh', () => { makeQty = 1; });
let making = null;
const needsText = (needs) => Object.entries(needs).map(([id, n]) => `${n > 1 ? n + ' ' : ''}${ITEMS[id]?.name || id}`).join(' + ');
const canMake = (r) => Object.entries(r.needs).every(([id, n]) => countItem(id) >= n);
function makeOne(skill, r) {
  if (getLevel(skill) < r.level || !canMake(r)) return false;
  if (!canAdd(r.out.id, r.out.qty || 1) && !Object.entries(r.needs).some(([id]) => !ITEMS[id]?.stack)) return false;
  for (const [id, n] of Object.entries(r.needs)) removeItem(id, n);
  addItem(r.out.id, r.out.qty || 1);
  if (r.xp) addXp(skill, r.xp);
  Audio.click();
  return true;
}
function runMake(skill, r, count, body) {
  clearInterval(making);
  let n = 0;
  making = setInterval(() => {
    if (n >= count || !G.started || !makeOne(skill, r)) { clearInterval(making); making = null; if (n > 0) log(`You make ${n} ${ITEMS[r.out.id].name.toLowerCase()}${n > 1 ? 's' : ''}.`, { color: '#9fe0ff' }); if (body && body.isConnected) openMake(body._cfg); return; }
    n++;
  }, 650);
  closeModal();
}
/** cfg: { title, skill, tool, toolName, recipes: [{ name, level, xp, needs, out }] } */
export function openMake(cfg) {
  openModal(cfg.title, (body) => {
    body._cfg = cfg;
    const lvl = getLevel(cfg.skill);
    const missingTool = cfg.tool && !hasItem(cfg.tool);
    body.innerHTML = `<div class="muted small" style="margin-bottom:6px">${SKILL_BY_ID[cfg.skill].name} level: <b style="color:#ff0">${lvl}</b>${missingTool ? ` · <span style="color:#ff8a6a">You need a ${escapeHtml(cfg.toolName || ITEMS[cfg.tool].name.toLowerCase())} (General Store).</span>` : ''}</div>
      <div class="qty-row">Make: ${[1, 5, 10, 'All'].map((q) => `<button class="btn btn-small ${String(makeQty) === String(q) ? 'on' : ''}" data-q="${q}">${q}</button>`).join(' ')}</div>
      <div class="smith-grid">${cfg.recipes.map((r, i) => {
        const locked = lvl < r.level, ok = !locked && !missingTool && canMake(r);
        return `<button class="smith-item ${ok ? '' : 'locked'}" data-i="${i}"><img src="${getIcon(r.out.id, r.out.qty || 1)}" alt=""><span><span class="si-name">${escapeHtml(r.name)}${r.out.qty > 1 ? ' ×' + r.out.qty : ''}</span><span class="si-sub">Lv ${r.level}${r.xp ? ' · ' + r.xp + ' xp' : ''} · ${escapeHtml(needsText(r.needs))}</span></span></button>`;
      }).join('')}</div>`;
    body.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => { makeQty = b.dataset.q === 'All' ? Infinity : Number(b.dataset.q); openMake(cfg); }));
    body.querySelectorAll('.smith-item').forEach((el) => el.addEventListener('click', () => {
      const r = cfg.recipes[Number(el.dataset.i)];
      if (missingTool) { Audio.error(); log(`You need a ${cfg.toolName || ITEMS[cfg.tool].name.toLowerCase()} for that.`, { color: '#ff6060' }); return; }
      if (lvl < r.level) { Audio.error(); log(`You need a ${SKILL_BY_ID[cfg.skill].name} level of ${r.level} to make that.`, { color: '#ff6060' }); return; }
      if (!canMake(r)) { Audio.error(); log(`You need ${needsText(r.needs)}.`, { color: '#ff6060' }); return; }
      runMake(cfg.skill, r, makeQty === Infinity ? 999 : makeQty, body);
    }));
  }, { type: 'smith', cls: 'wide' });
}

// ---- Fletching ---------------------------------------------------------------------------------
export const FLETCH = [
  { name: 'Felling axe handle', level: 20, xp: 15, needs: { oak_logs: 1 }, out: { id: 'felling_axe_handle' } },
  { name: 'Arrow shafts', level: 1, xp: 5, needs: { logs: 1 }, out: { id: 'arrow_shaft', qty: 15 } },
  { name: 'Shortbow (u)', level: 5, xp: 5, needs: { logs: 1 }, out: { id: 'shortbow_u' } },
  { name: 'Oak shortbow (u)', level: 20, xp: 16.5, needs: { oak_logs: 1 }, out: { id: 'oak_shortbow_u' } },
  { name: 'Willow shortbow (u)', level: 35, xp: 33.3, needs: { willow_logs: 1 }, out: { id: 'willow_shortbow_u' } },
  { name: 'Maple shortbow (u)', level: 50, xp: 50, needs: { maple_logs: 1 }, out: { id: 'maple_shortbow_u' } },
  { name: 'Yew longbow (u)', level: 65, xp: 75, needs: { yew_logs: 1 }, out: { id: 'yew_longbow_u' } },
  { name: 'Shortbow', level: 5, xp: 5, needs: { shortbow_u: 1, bow_string: 1 }, out: { id: 'shortbow' } },
  { name: 'Oak shortbow', level: 20, xp: 16.5, needs: { oak_shortbow_u: 1, bow_string: 1 }, out: { id: 'oak_shortbow' } },
  { name: 'Willow shortbow', level: 35, xp: 33.3, needs: { willow_shortbow_u: 1, bow_string: 1 }, out: { id: 'willow_shortbow' } },
  { name: 'Maple shortbow', level: 50, xp: 50, needs: { maple_shortbow_u: 1, bow_string: 1 }, out: { id: 'maple_shortbow' } },
  { name: 'Yew longbow', level: 65, xp: 75, needs: { yew_longbow_u: 1, bow_string: 1 }, out: { id: 'yew_longbow' } },
];
export const openFletching = () => openMake({ title: 'Fletching', skill: 'fletching', tool: 'knife', toolName: 'knife', recipes: FLETCH });

// ---- Crafting ----------------------------------------------------------------------------------
export const CRAFT = [
  { name: 'Leather (tan a cowhide)', level: 1, xp: 0, needs: { cowhide: 1 }, out: { id: 'leather' } },
  { name: 'Leather boots', level: 7, xp: 16.3, needs: { leather: 1, thread: 1 }, out: { id: 'leather_boots' } },
  { name: 'Leather cowl', level: 9, xp: 18.5, needs: { leather: 1, thread: 1 }, out: { id: 'leather_cowl' } },
  { name: 'Leather body', level: 14, xp: 25, needs: { leather: 1, thread: 1 }, out: { id: 'leather_body' } },
  { name: 'Leather chaps', level: 18, xp: 27, needs: { leather: 1, thread: 1 }, out: { id: 'leather_chaps' } },
];
export const SPIN = [
  { name: 'Ball of wool', level: 1, xp: 2.5, needs: { wool: 1 }, out: { id: 'ball_of_wool' } },
  { name: 'Bow string', level: 10, xp: 15, needs: { ball_of_wool: 1 }, out: { id: 'bow_string' } },
];
export const openSpinning = () => openMake({ title: 'Spinning wheel', skill: 'crafting', recipes: SPIN });
export const openCrafting = () => openMake({ title: 'Crafting', skill: 'crafting', tool: 'needle', toolName: 'needle', recipes: CRAFT });

function registerActions() {
  ITEM_ACTS.sack_of_flour = [{ label: 'Make dough', fn: () => {
    if (!hasItem('sack_of_flour')) return;
    if (!hasItem('bucket_of_milk')) { log('You need a bucket of milk to mix with the flour.', { color: '#ffd24a' }); return; }
    removeItem('sack_of_flour', 1); removeItem('bucket_of_milk', 1); addItem('bucket', 1); addItem('bread_dough', 1);
    log('You mix the flour and milk into dough. Cook it on a fire or range to bake bread.', { color: '#9fe0ff' });
  } }];
  ITEM_ACTS.knife = [{ label: 'Fletch', fn: openFletching }];
  ITEM_ACTS.needle = [{ label: 'Craft', fn: openCrafting }];
  for (const id of ['logs', 'oak_logs', 'willow_logs', 'maple_logs', 'yew_logs']) ITEM_ACTS[id] = [{ label: 'Fletch', fn: openFletching }];
  for (const id of ['shortbow_u', 'oak_shortbow_u', 'willow_shortbow_u', 'maple_shortbow_u', 'yew_longbow_u', 'bow_string']) ITEM_ACTS[id] = [{ label: 'Fletch', fn: openFletching }];
  ITEM_ACTS.cowhide = [{ label: 'Craft', fn: openCrafting }];
  ITEM_ACTS.leather = [{ label: 'Craft', fn: openCrafting }];
  ITEM_ACTS.thread = [{ label: 'Craft', fn: openCrafting }];


}

// ---- Runecrafting ------------------------------------------------------------------------------
// [id, name, level, xp per essence, level step for an extra rune per essence, colour]
// [rune, altar, level, xp per essence, multiple-runes step (OSRS: extra rune every N levels), colour]
export const ALTARS = [
  ['air_rune', 'Air altar', 1, 5, 11, '#e8f4ff'], ['mind_rune', 'Mind altar', 2, 5.5, 14, '#e08a2a'], ['water_rune', 'Water altar', 5, 6, 19, '#3a8ae8'],
  ['earth_rune', 'Earth altar', 9, 6.5, 26, '#8a6a3a'], ['fire_rune', 'Fire altar', 14, 7, 35, '#f05a1a'], ['body_rune', 'Body altar', 20, 7.5, 46, '#5a7ae8'],
  ['cosmic_rune', 'Cosmic altar', 27, 8, 59, '#e8e070'], ['chaos_rune', 'Chaos altar', 35, 8.5, 74, '#e8d040'], ['nature_rune', 'Nature altar', 44, 9, 91, '#3ac05a'],
  ['law_rune', 'Law altar', 54, 9.5, 999, '#4a6ae8'], ['death_rune', 'Death altar', 65, 10, 999, '#9a9aa8'],
];
const elOf = (rune) => rune.replace('_rune', '');
/** Like old-school RuneScape: an altar's power can only be reached with its talisman in your pack or its tiara on your head. */
export function canUseAltar(altar) { const el = elOf(altar[0]); return hasItem(el + '_talisman') || (G.equipment.head && G.equipment.head.id === el + '_tiara'); }
export function bindTiara(altar) {
  const el = elOf(altar[0]);
  if (!hasItem('tiara')) { log('You need a blank tiara. Wizard Orrin at the Runecrafting Circle sells them.', { color: '#ff9f6a' }); return; }
  if (!hasItem(el + '_talisman')) { log(`You need an ${ITEMS[el + '_talisman'].name.toLowerCase()} to bind into the tiara.`, { color: '#ff9f6a' }); return; }
  removeItem('tiara', 1); removeItem(el + '_talisman', 1); addItem(el + '_tiara', 1);
  addXp('runecrafting', { air: 25, mind: 27.5, water: 30, earth: 32.5, fire: 35, body: 37.5, cosmic: 40, chaos: 42.5, nature: 45, law: 47.5, death: 50 }[el] || 25);
  Audio.magic && Audio.magic('air');
  log(`You bind the power of the talisman into your tiara. Wear the ${ITEMS[el + '_tiara'].name.toLowerCase()} instead of carrying the talisman.`, { color: '#c8b8ff' });
}
/** Talisman "Locate": which way to the altars. */
export function locateAltar(el) {
  const p = G.player, s = G.sites && G.sites.rc; if (!p || !s) return;
  const dx = s.x - p.pos.x, dz = s.z - p.pos.z, d = Math.hypot(dx, dz);
  if (d > 1200) { log('The talisman lies still. Its altar is in another world.', { color: '#c8b8ff' }); return; }
  if (d < 16) { log('The talisman tugs hard: the altar is right here!', { color: '#c8b8ff' }); return; }
  const ns = dz < -d * 0.38 ? 'north' : dz > d * 0.38 ? 'south' : '', ew = dx > d * 0.38 ? 'east' : dx < -d * 0.38 ? 'west' : '';
  log(`The ${el} talisman pulls you towards the ${ns && ew ? ns + '-' + ew : ns || ew} (about ${Math.round(d)} steps): the ${el[0].toUpperCase() + el.slice(1)} altar at the Runecrafting Circle.`, { color: '#c8b8ff' });
}
export function craftRunes(altar) {
  const [rune, name, lvl, xpEach, step] = altar;
  const have = countItem('rune_essence');
  if (getLevel('runecrafting') < lvl) { Audio.error(); log(`You need a Runecrafting level of ${lvl} to use the ${name.toLowerCase()}.`, { color: '#ff6060' }); return; }
  if (!canUseAltar(altar)) { Audio.error(); log(`The ${name.toLowerCase()} is sealed to you. Carry an ${ITEMS[elOf(rune) + '_talisman'].name.toLowerCase()} (or wear its tiara). Talismans drop from monsters; Wizard Orrin gives out air talismans.`, { color: '#ff9f6a' }); return; }
  if (have < 1) { Audio.error(); log('You have no rune essence. Ask Wizard Orrin at the circle to teleport you to the Rune Essence Mine.', { color: '#ff9f6a' }); return; }
  const per = 1 + Math.floor(getLevel('runecrafting') / step);
  removeItem('rune_essence', have);
  addItem(rune, have * per);
  addXp('runecrafting', xpEach * have);
  Audio.magic && Audio.magic('air');
  if (G.fx && G.player) G.fx.burst(G.player.pos.x, G.player.pos.y + 1.2, G.player.pos.z, { count: 24, color: parseInt(altar[5].slice(1), 16), speed: 2.4, up: 3, life: 0.9, size: 0.2, gravity: 2 });
  log(`You bind the temple's power into ${have * per} ${ITEMS[rune].name.toLowerCase()}${have * per > 1 ? 's' : ''}.`, { color: '#c8b8ff' });
}

// ---- Agility -----------------------------------------------------------------------------------
// [name, level, xp, verb, height you are lifted (m), seconds to cross, animation, chance to slip at level 1]
export const OBSTACLES = [
  ['Log balance', 1, 7.5, 'Walk-across', 1.1, 2.4, 'balance', 0.12], ['Obstacle net', 1, 7.5, 'Climb-over', 2.4, 2.2, 'climb', 0],
  ['Tree branch', 1, 5, 'Climb', 3.0, 2.4, 'climb', 0.1], ['Balancing rope', 1, 11.3, 'Walk-on', 2.5, 2.6, 'balance', 0.18],
  ['Low wall', 1, 8, 'Vault', 1.5, 1.3, 'vault', 0], ['Obstacle pipe', 1, 8.5, 'Squeeze-through', 0, 2.0, 'crawl', 0],
];
// The Thornbury Ridge course: Agility 30, bigger obstacles, more experience and more Marks of grace
export const OBSTACLES2 = [
  ['Stepping stones', 30, 14, 'Jump-across', 0.7, 2.4, 'vault', 0.1], ['Climbing wall', 30, 16, 'Climb-up', 3.2, 2.4, 'climb', 0],
  ['Rope swing', 30, 22, 'Swing-on', 2.4, 2.0, 'balance', 0.12], ['Narrow ledge', 30, 18, 'Shimmy-along', 2.8, 3.0, 'balance', 0.15],
  ['Zip line', 30, 20, 'Ride', 2.6, 1.8, 'climb', 0], ['Hurdles', 30, 15, 'Leap-over', 1.1, 1.4, 'vault', 0],
];
const COURSES = [{ obs: OBSTACLES, lapXp: 39, mark: 0.6 }, { obs: OBSTACLES2, lapXp: 120, mark: 0.85 }];
let lap = { next: 0, at: 0, start: 0, course: 0 };
const agi = () => { G.ach = G.ach || {}; return (G.ach.agility = G.ach.agility || { laps: 0, best: 0, marks: 0 }); };
const GRACEFUL = ['graceful_hood', 'graceful_top', 'graceful_legs', 'graceful_boots'];
const wearingGraceful = () => GRACEFUL.every((id) => Object.values(G.equipment).some((e) => e && e.id === id));
const fmtT = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export function agilityStats() { const a = agi(); return { ...a, next: lap.next, lapTime: lap.next ? G.time - lap.start : 0 }; }
export function agilityObstacle(i, ent, course = 0) {
  const p = G.player;
  if (!p || p.dead || p.agility) return;
  const C = COURSES[course] || COURSES[0], OBS = C.obs, LAP_XP = C.lapXp;
  if (lap.course !== course) lap = { next: 0, at: 0, start: 0, course };   // switching courses starts a fresh lap
  const [name, lvl, xp, verb, h, dur, anim, slip] = OBS[i];
  if (getLevel('agility') < lvl) { Audio.error(); log(`You need an Agility level of ${lvl} to use the ${name.toLowerCase()}.`, { color: '#ff6060' }); return; }
  p.stopMoving(); p.action = null; p.pending = null;
  const dir = Math.sign(ent.pos.x - p.pos.x) || 1;
  const tx = ent.pos.x + dir * 3.2, tz = ent.pos.z;
  // low levels can lose their footing on the narrow obstacles (never above level 20)
  const fail = Math.random() < Math.max(0, slip * (1 - (getLevel('agility') - 1) / 19));
  log(`You ${verb.toLowerCase().replace('-', ' ')} the ${name.toLowerCase()}...`);
  Audio.click();
  if (fail) {   // get half way, then fall off and land back at the start
    p.agility = { t: 0, dur: dur * 0.5, h, fx: p.pos.x, fz: p.pos.z, tx: (p.pos.x + tx) / 2, tz, anim, done: () => {
      const q = G.player; if (!q || q.dead) return;
      q.pos.x = ent.pos.x - dir * 2.6; q.pos.z = tz; q.stunUntil = G.time + 1.2;
      const dmg = 1 + Math.floor(Math.random() * 2); q.hp = Math.max(1, q.hp - dmg); Bus.emit('hp');
      log(`You lose your footing and fall off the ${name.toLowerCase()}! (-${dmg} HP)`, { color: '#ff9f6a' }); popText('Slipped!');
      addXp('agility', Math.max(1, Math.round(xp * 0.25)));
    } };
    return;
  }
  p.agility = { t: 0, dur, h, fx: p.pos.x, fz: p.pos.z, tx, tz, anim, done: () => {
    if (!G.player || G.player.dead) return;
    const bonus = (wearingGraceful() ? 1.1 : 1) * (1 + getLevel('agility') / 10);   // one course for every level: its experience grows with your Agility level (99 in about 80 hours)
    addXp('agility', xp * bonus);
    const forward = dir > 0;
    if (forward && i === lap.next && G.time - lap.at < 240 + lap.next * 30) {
      lap.next++; lap.at = G.time;
      if (lap.next >= OBS.length) {
        lap.next = 0; const a = agi(), took = G.time - lap.start; a.laps++;
        const best = !a.best || took < a.best; if (best) a.best = took;
        addXp('agility', LAP_XP * bonus);
        log(`Lap ${a.laps} complete in ${fmtT(took)}${best ? ' — a new best time!' : ` (best ${fmtT(a.best)})`}`, { color: '#9fe0ff' });
        popText('Lap complete! +' + Math.round(LAP_XP * bonus) + ' xp');
        // a Mark of grace on most laps: trade them with Coach Fen for the light Graceful outfit
        if (Math.random() < C.mark) { if (canAdd('mark_of_grace')) { addItem('mark_of_grace', 1, { quiet: true }); a.marks++; log('You find a Mark of grace on the course!', { color: '#ffd24a' }); } }
        Bus.emit('agilityLap', a.laps);
      } else log(`Obstacle ${lap.next} of ${OBS.length} done (${fmtT(G.time - lap.start)}). Next: the ${OBS[lap.next][0].toLowerCase()}.`, { color: '#9fe0ff' });
    } else if (forward && i === 0) { lap.next = 1; lap.at = G.time; lap.start = G.time - dur; log(`Lap started. Next: the ${OBS[1][0].toLowerCase()}.`, { color: '#9fe0ff' }); }
    else if (!forward || i !== lap.next) lap.next = 0;
    G.player.runEnergy = Math.min(100, (G.player.runEnergy || 0) + 8);
  } };
}
Bus.on('teleported', () => { lap.next = 0; });
/** Coach Fen's counter: Graceful clothing for Marks of grace. */
const GRACE_SHOP = [['graceful_hood', 8], ['graceful_top', 14], ['graceful_legs', 12], ['graceful_boots', 6]];
export function openGraceShop() {
  openModal('Coach Fen — Marks of grace', (body) => {
    const have = countItem('mark_of_grace'), a = agi();
    body.innerHTML = `<p class="small">Run laps of the course to find <b>Marks of grace</b>. Wear all four Graceful pieces for <b>+10% Agility XP</b>.</p>
      <p class="small muted">Laps: <b>${a.laps}</b> · Best lap: <b>${a.best ? fmtT(a.best) : '—'}</b> · Marks: <b>${have}</b></p>
      <div class="smith-grid">${GRACE_SHOP.map(([id, cost]) => `<button class="smith-item ${have < cost ? 'locked' : ''}" data-id="${id}" data-cost="${cost}"><img src="${getIcon(id)}" alt=""><span><span class="si-name">${escapeHtml(ITEMS[id].name)}</span><br><span class="si-req">${cost} marks of grace</span></span></button>`).join('')}</div>`;
    body.querySelectorAll('[data-id]').forEach((el) => el.addEventListener('click', () => {
      const id = el.dataset.id, cost = Number(el.dataset.cost);
      if (countItem('mark_of_grace') < cost) { Audio.error(); log(`You need ${cost} Marks of grace for that.`, { color: '#ff6060' }); return; }
      if (!canAdd(id)) { log('Your pack is full.', { color: '#ff6060' }); return; }
      removeItem('mark_of_grace', cost); addItem(id, 1); Audio.click(); log(`Coach Fen hands you the ${ITEMS[id].name.toLowerCase()}.`, { color: '#9fe0ff' });
      openGraceShop();
    }));
  }, { cls: 'small' });
}
