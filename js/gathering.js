// ============================================================================
// PureScape — gathering.js
// Woodcutting, Mining, Fishing, Cooking and Smithing (furnace + anvil).
// Tool tiers, level requirements, burn chances, depletion & respawn.
// ============================================================================
import { G, CONFIG, Bus, log, clamp, escapeHtml, randInt, showNeed } from './config.js';
import { Audio } from './audio.js';
import { addXp, getLevel } from './skills.js';
import { ITEMS, ITEM_ACTS, METALS, FIRE_LOGS, addItem, removeItem, countItem, hasItem, canAdd, backpackFull, openModal, closeModal, getIcon } from './inventory.js';
import { depleteResource, spawnFire, fireNear, isWalkable } from './world.js';
import { damagePlayer } from './combat.js';

// ---------------------------------------------------------------------------
// Definitions
// ---------------------------------------------------------------------------
export const TREE_DEFS = {
  tree: { name: 'Tree', level: 1, xp: 25, log: 'logs', base: 0.45, deplete: 0.35, respawn: 12, r: 0.55, scale: 1, examine: 'A commonly found tree.' },
  oak: { name: 'Oak tree', level: 15, xp: 37.5, log: 'oak_logs', base: 0.34, deplete: 0.2, respawn: 18, r: 0.75, scale: 1, examine: 'A beautiful old oak.' },
  willow: { name: 'Willow tree', level: 30, xp: 67.5, log: 'willow_logs', base: 0.28, deplete: 0.14, respawn: 24, r: 0.65, scale: 1, examine: 'A droopy willow tree.' },
  maple: { name: 'Maple tree', level: 45, xp: 100, log: 'maple_logs', base: 0.22, deplete: 0.12, respawn: 35, r: 0.6, scale: 1.05, examine: 'It\'ll be nice and colourful in autumn.' },
  palm: { name: 'Palm tree', level: 1, xp: 25, log: 'logs', base: 0.45, deplete: 0.35, respawn: 12, r: 0.4, scale: 1, examine: 'A tall palm swaying in the breeze.' },
  elder: { name: 'Elder tree', level: 75, xp: 250, log: 'elder_logs', base: 0.1, deplete: 0.08, respawn: 90, r: 0.9, scale: 1.15, examine: 'An ancient elder tree. Its leaves glow faintly.' },
  yew: { name: 'Yew tree', level: 60, xp: 175, log: 'yew_logs', base: 0.14, deplete: 0.1, respawn: 60, r: 0.9, scale: 1.1, examine: 'A tough-looking yew tree.' },
};
export const ROCK_DEFS = {
  copper: { name: 'Copper rocks', level: 1, xp: 17.5, ore: 'copper_ore', base: 0.5, respawn: 5, color: '#c4703a', mapColor: '#c08a60' },
  tin: { name: 'Tin rocks', level: 1, xp: 17.5, ore: 'tin_ore', base: 0.5, respawn: 5, color: '#cfcab8', mapColor: '#b8b8b0' },
  iron: { name: 'Iron rocks', level: 15, xp: 35, ore: 'iron_ore', base: 0.42, respawn: 9, color: '#8b4a3a', mapColor: '#a06a58' },
  coal: { name: 'Coal rocks', level: 30, xp: 50, ore: 'coal', base: 0.32, respawn: 18, color: '#1a1a1a', mapColor: '#606060' },
  gold: { name: 'Gold rocks', level: 40, xp: 65, ore: 'gold_ore', base: 0.26, respawn: 30, color: '#f0c419', glow: true, mapColor: '#f0c419' },
  mithril: { name: 'Mithril rocks', level: 55, xp: 80, ore: 'mithril_ore', base: 0.2, respawn: 60, color: '#4459c0', glow: true, mapColor: '#7080e8' },
  runite: { name: 'Runite rocks', level: 85, xp: 125, ore: 'runite_ore', base: 0.1, respawn: 180, color: '#39d0e0', glow: true, mapColor: '#5ae8ff' },
  adamant: { name: 'Adamantite rocks', level: 70, xp: 95, ore: 'adamant_ore', base: 0.14, respawn: 120, color: '#3c8a52', glow: true, mapColor: '#5ac078' },
};
const FISH_METHODS = {
  net: { level: 1, tool: 'small_fishing_net', verb: 'cast out your net', catches: [{ id: 'raw_shrimp', level: 1, xp: 10 }], base: 0.45 },
  bait: { level: 20, tool: 'fishing_rod', bait: true, verb: 'cast out your line', catches: [{ id: 'raw_trout', level: 20, xp: 50 }, { id: 'raw_salmon', level: 30, xp: 70 }], base: 0.36 },
  cage: { level: 40, tool: 'lobster_pot', verb: 'attempt to catch a lobster', catches: [{ id: 'raw_lobster', level: 40, xp: 90 }], base: 0.28 },
  shark: { level: 76, tool: 'harpoon', verb: 'start harpooning in the deep water', catches: [{ id: 'raw_shark', level: 76, xp: 110 }], base: 0.18 },
  harpoon: { level: 50, tool: 'harpoon', verb: 'start harpooning', catches: [{ id: 'raw_swordfish', level: 50, xp: 100 }], base: 0.22 },
};
export const COOK_DEFS = {
  raw_shrimp: { out: 'shrimp', level: 1, xp: 30, stop: 34, burnt: 'burnt_fish' },
  bread_dough: { out: 'bread', level: 1, xp: 40, stop: 1, burnt: 'burnt_meat' },       // never burns, so the Daily Bread lesson can't be ruined
  raw_chicken: { out: 'cooked_chicken', level: 1, xp: 30, stop: 34, burnt: 'burnt_meat' },
  raw_beef: { out: 'cooked_meat', level: 1, xp: 30, stop: 34, burnt: 'burnt_meat' },
  raw_trout: { out: 'trout', level: 15, xp: 70, stop: 50, burnt: 'burnt_fish' },
  raw_salmon: { out: 'salmon', level: 25, xp: 90, stop: 58, burnt: 'burnt_fish' },
  raw_lobster: { out: 'lobster', level: 40, xp: 120, stop: 74, burnt: 'burnt_fish' },
  raw_swordfish: { out: 'swordfish', level: 45, xp: 140, stop: 86, burnt: 'burnt_fish' },
  raw_shark: { out: 'shark', level: 80, xp: 210, stop: 99, burnt: 'burnt_fish' },
};
export const BAR_DEFS = [
  { id: 'bronze_bar', level: 1, xp: 6.2, needs: { copper_ore: 1, tin_ore: 1 } },
  { id: 'iron_bar', level: 15, xp: 12.5, needs: { iron_ore: 1 }, success: 0.8 },
  { id: 'steel_bar', level: 30, xp: 17.5, needs: { iron_ore: 1, coal: 2 } },
  { id: 'gold_bar', level: 40, xp: 22.5, needs: { gold_ore: 1 } },
  { id: 'mithril_bar', level: 50, xp: 30, needs: { mithril_ore: 1, coal: 4 } },
  { id: 'adamant_bar', level: 70, xp: 37.5, needs: { adamant_ore: 1, coal: 6 } },
  { id: 'rune_bar', level: 85, xp: 50, needs: { runite_ore: 1, coal: 8 } },
];
// Smithing and mining levels follow the old-school scale (iron 15, steel 30, mithril 50/55, adamant 70, rune 85)
const SMITH_BASE = { bronze: [1, 12.5], iron: [15, 25], steel: [30, 37.5], mithril: [50, 50], adamant: [70, 62.5], rune: [85, 75] };
export const SMITH_LV = [1, 15, 30, 50, 70, 85];
const SMITH_ITEMS = [['axe', 1, 0], ['sword', 1, 4], ['med_helm', 1, 3], ['pickaxe', 2, 5], ['arrow', 1, 7, 15], ['kiteshield', 3, 12], ['boots', 1, 6], ['platelegs', 3, 16], ['platebody', 5, 18]];
export const SMITH_RECIPES = [];
for (const [metal, [base, barXp]] of Object.entries(SMITH_BASE)) {
  for (const [kind, bars, off, qty] of SMITH_ITEMS) {
    SMITH_RECIPES.push({ id: `${metal}_${kind}`, metal, bar: `${metal}_bar`, bars, level: base + Math.round(off / 3), xp: barXp * bars, qty: qty || 1 });
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function bestTool(kind) {
  let best = null;
  const consider = (id) => {
    const d = ITEMS[id];
    if (!d?.tool || d.tool.kind !== kind) return;
    const ok = Object.entries(d.tool.req || {}).every(([s, l]) => getLevel(s) >= l);
    if (!ok) return;
    if (!best || (d.tool.power || 0) > (ITEMS[best].tool.power || 0)) best = id;
  };
  for (const s of G.inventory) if (s) consider(s.id);
  for (const id of Object.keys(G.toolbelt || {})) consider(id);
  if (G.equipment.weapon) consider(G.equipment.weapon.id);
  return best;
}
/** The "Focus" boost you earn by spotting a glimmer while gathering (see attention.js). */
function focusBonus() { return G.time < (G.focusUntil || 0) ? 0.18 : 0; }
function hasAnyTool(kind) {
  return G.inventory.some((s) => s && ITEMS[s.id].tool?.kind === kind) || Object.keys(G.toolbelt || {}).some((id) => ITEMS[id].tool?.kind === kind);
}
function fx(x, y, z, o) { if (G.fx) G.fx.burst(x, y, z, o); }

function begin(type, ent, anim, extra = {}) {
  const p = G.player;
  p.stopMoving();
  p.combatTarget = null;
  p.face(ent.pos.x, ent.pos.z);
  p.action = Object.assign({ type, ent, anim, t: 0, tAt: performance.now(), barStart: type === 'chop' || type === 'mine' ? performance.now() : 0 }, extra);   // the 4-second bar starts the moment you start swinging
}

// ---------------------------------------------------------------------------
// Woodcutting
// ---------------------------------------------------------------------------
export function startChop(ent) {
  const p = G.player;
  const def = ent.def;
  if (ent.depleted) { log('This tree has already been cut down.'); return; }
  if (getLevel('woodcutting') < def.level) { Audio.error(); log(`You need a Woodcutting level of ${def.level} to chop down this tree.`, { color: '#ff6060' }); return; }
  const axe = bestTool('axe');
  if (!axe) { Audio.error(); log(hasAnyTool('axe') ? 'You do not have an axe which you have the Woodcutting level to use.' : 'You need an axe to chop down this tree.', { color: '#ff6060' }); return; }
  if (!canAdd(def.log)) { backpackFull(); return; }
  begin('chop', ent, 'chop', { tool: axe });
  p.setTool(axe);
  log('You swing your axe at the tree.');
}

// ---------------------------------------------------------------------------
// Mining
// ---------------------------------------------------------------------------
export function startMine(ent) {
  const p = G.player;
  const def = ent.def;
  if (ent.depleted) { log('There is currently no ore available in this rock.'); return; }
  if (getLevel('mining') < def.level) { Audio.error(); log(`You need a Mining level of ${def.level} to mine this rock.`, { color: '#ff6060' }); return; }
  const pick = bestTool('pickaxe');
  if (!pick) { Audio.error(); log(hasAnyTool('pickaxe') ? 'You do not have a pickaxe which you have the Mining level to use.' : 'You need a pickaxe to mine this rock.', { color: '#ff6060' }); return; }
  if (!canAdd(def.ore)) { backpackFull(); return; }
  begin('mine', ent, 'mine', { tool: pick });
  p.setTool(pick);
  log(`You swing your pickaxe at the ${def.name.toLowerCase()}.`);
}
export function prospect(ent) {
  log(`This rock contains ${ITEMS[ent.def.ore].name.toLowerCase().replace(' ore', '')}. (Mining level ${ent.def.level})`);
}

// ---------------------------------------------------------------------------
// Fishing
// ---------------------------------------------------------------------------
export function startFish(ent, method) {
  const p = G.player;
  const m = FISH_METHODS[method];
  if (getLevel('fishing') < m.level) { Audio.error(); log(`You need a Fishing level of ${m.level} to fish here.`, { color: '#ff6060' }); return; }
  if (!hasItem(m.tool)) { Audio.error(); log(`You need a ${ITEMS[m.tool].name.toLowerCase()} to fish here.`, { color: '#ff6060' }); return; }
  if (m.bait && !hasItem('fishing_bait') && !hasItem('feather')) { Audio.error(); log('You don\'t have any bait! Feathers or fishing bait will do.', { color: '#ff6060' }); return; }
  if (!canAdd(m.catches[0].id)) { backpackFull(); return; }
  begin('fish', ent, 'fish', { method });
  p.setTool(m.tool);
  Audio.splash();
  log(`You ${m.verb}.`);
}

// ---------------------------------------------------------------------------
// Cooking
// ---------------------------------------------------------------------------
function firstCookable() {
  for (const s of G.inventory) {
    if (!s) continue;
    const c = COOK_DEFS[s.id];
    if (c && getLevel('cooking') >= c.level) return s.id;
  }
  return null;
}
function cookableIds() {
  const seen = [];
  for (const sl of G.inventory) if (sl && COOK_DEFS[sl.id] && !seen.includes(sl.id)) seen.push(sl.id);
  return seen;
}
/** Like old-school: click a fire or range, pick WHAT to cook and HOW MANY, then you cook them one after another. */
export function startCook(ent, rawId) {
  const ids = cookableIds();
  if (!ids.length) { Audio.error(); log('You have nothing to cook. Try catching some fish or killing a chicken or cow.', { color: '#ff6060' }); showNeed('You have nothing to cook.'); return; }
  const build = (body) => {
    const lvl = getLevel('cooking');
    body.innerHTML = `<div class="muted small" style="margin-bottom:6px">Cooking level: <b style="color:#ff0">${lvl}</b> · What would you like to cook?</div>${qtyRow()}<div class="smith-grid">${cookableIds().map((id) => {
      const c = COOK_DEFS[id], locked = lvl < c.level, n = countItem(id);
      return `<button class="smith-item ${locked ? 'locked' : ''} ${id === rawId ? 'on' : ''}" data-id="${id}"><img src="${getIcon(c.out)}" alt=""><span><span class="si-name">${escapeHtml(ITEMS[c.out].name)}</span><span class="si-need">You have ${n} · Level ${c.level} · ${c.xp} XP${locked ? ' · <b style="color:#ff6060">too low</b>' : ''}</span></span></button>`;
    }).join('')}</div>`;
    wireQty(body, () => build(body));
    body.querySelectorAll('.smith-item').forEach((el) => el.addEventListener('click', () => {
      const id = el.dataset.id, c = COOK_DEFS[id];
      if (getLevel('cooking') < c.level) { Audio.error(); log(`You need a Cooking level of ${c.level} to cook that.`, { color: '#ff6060' }); return; }
      closeModal();
      begin('cook', ent, 'cook', { raw: id, count: Math.min(smithQty, countItem(id)) });
      G.player.setTool(null);
      log(`You begin cooking the ${ITEMS[id].name.toLowerCase().replace('raw ', '')}.`);
    }));
  };
  openModal(ent.isRange ? 'Range — Cooking' : 'Fire — Cooking', build, { type: 'smith', cls: 'wide' });
}
export function burnChance(rawId, isRange) {
  const c = COOK_DEFS[rawId];
  const lvl = getLevel('cooking');
  if (lvl >= c.stop) return 0;
  const p = 0.45 * (c.stop - lvl) / (c.stop - c.level + 1);
  return clamp(p - (isRange ? 0.08 : 0), 0, 0.45);
}

// ---------------------------------------------------------------------------
// Smithing: furnace & anvil
// ---------------------------------------------------------------------------
/** One-line stats of an item for the smithing windows: damage and defence bonuses, weapon speed and reach, tool power. */
export function itemStats(id) {
  const d = ITEMS[id]; if (!d) return '';
  const N = { atk: 'Attack', str: 'Strength', def: 'Defence', mag: 'Magic', rng: 'Ranged', pray: 'Prayer', rngStr: 'Ranged str' };
  const parts = Object.entries(d.bonus || {}).filter(([, v]) => v).map(([k, v]) => `${N[k] || k} ${v > 0 ? '+' : ''}${v}`);
  if (d.type === 'weapon') { parts.push(`Speed ${d.speed || 4}`); if (d.range > 2) parts.push(`Reach ${d.range}`); if (d.twoHanded) parts.push('two-handed'); }
  if (d.tool) parts.push(`${d.tool.kind === 'axe' ? 'Woodcutting' : 'Mining'} tool, power ${d.tool.power}`);
  if (d.req && Object.keys(d.req).length) parts.push('needs ' + Object.entries(d.req).map(([k, v]) => `${k} ${v}`).join(', '));
  return parts.join(' · ');
}
let smithQty = 1;       // every furnace / anvil window starts on 1 (it is reset below each time one opens)
Bus.on('modalFresh', () => { smithQty = 1; });
function needsText(needs) {
  return Object.entries(needs).map(([id, n]) => `${n} ${ITEMS[id].name.replace(' ore', '')}`).join(' + ');
}
function maxMakeable(needs) {
  return Math.min(...Object.entries(needs).map(([id, n]) => Math.floor(countItem(id) / n)));
}
function qtyRow(onChange) {
  return `<div class="smith-qty"><span class="lbl">Make:</span>${[1, 5, 10, 'All'].map((q) => `<button class="btn qty-btn ${String(smithQty) === String(q) || (q === 'All' && smithQty === Infinity) ? 'on' : ''}" data-q="${q}">${q}</button>`).join('')}</div>`;
}
function wireQty(body, refresh) {
  body.querySelectorAll('.qty-btn').forEach((b) => b.addEventListener('click', () => { smithQty = b.dataset.q === 'All' ? Infinity : Number(b.dataset.q); refresh(); }));
}

export function openFurnace() {
  const build = (body) => {
    const lvl = getLevel('smithing');
    body.innerHTML = `<div class="muted small" style="margin-bottom:6px">Smithing level: <b style="color:#ff0">${lvl}</b> · Choose a bar to smelt.</div>${qtyRow()}<div class="smith-grid">${BAR_DEFS.map((b) => {
      const can = maxMakeable(b.needs);
      const locked = lvl < b.level;
      return `<button class="smith-item ${locked || can === 0 ? 'locked' : ''}" data-id="${b.id}"><img src="${getIcon(b.id)}" alt=""><span><span class="si-name">${escapeHtml(ITEMS[b.id].name)}</span><br><span class="si-req">Lvl ${b.level} · ${needsText(b.needs)}</span><br><span class="si-req">Can make: ${can}</span></span></button>`;
    }).join('')}</div>`;
    wireQty(body, () => build(body));
    body.querySelectorAll('.smith-item').forEach((el) => el.addEventListener('click', () => {
      const b = BAR_DEFS.find((x) => x.id === el.dataset.id);
      if (getLevel('smithing') < b.level) { Audio.error(); log(`You need a Smithing level of ${b.level} to smelt ${ITEMS[b.id].name.toLowerCase()}s.`, { color: '#ff6060' }); return; }
      if (maxMakeable(b.needs) < 1) { Audio.error(); log(`You need ${needsText(b.needs)} to make this bar.`, { color: '#ff6060' }); return; }
      closeModal();
      startCraft('smelt', b, Math.min(smithQty, maxMakeable(b.needs)));
    }));
  };
  openModal('Furnace — Smelting', build, { type: 'smith', cls: 'wide' });
}

let anvilMetal = 'bronze';
export function openAnvil() {
  const build = (body) => {
    const lvl = getLevel('smithing');
    const tabs = Object.keys(SMITH_BASE).map((m) => `<button class="btn btn-small ${m === anvilMetal ? 'on' : ''}" data-metal="${m}">${METALS.find((x) => x.id === m).name} (${countItem(m + '_bar')})</button>`).join('');
    const list = SMITH_RECIPES.filter((r) => r.metal === anvilMetal);
    body.innerHTML = `<div class="smith-tabs">${tabs}<button class="btn btn-small" id="anvil-reinforce">✨ Reinforce gear</button></div>${qtyRow()}<div class="muted small" style="margin-bottom:6px">Smithing level: <b style="color:#ff0">${lvl}</b></div><div class="smith-grid">${list.map((r) => {
      const can = Math.floor(countItem(r.bar) / r.bars);
      const locked = lvl < r.level;
      const st = itemStats(r.id);
      return `<button class="smith-item ${locked || can === 0 ? 'locked' : ''}" data-id="${r.id}" title="${escapeHtml(ITEMS[r.id].name + (st ? ' — ' + st : ''))}"><img src="${getIcon(r.id, r.qty)}" alt=""><span><span class="si-name">${escapeHtml(ITEMS[r.id].name)}${r.qty > 1 ? ' ×' + r.qty : ''}</span><br><span class="si-req">Lvl ${r.level} · ${r.bars} bar${r.bars > 1 ? 's' : ''}</span><br><span class="si-stats">${escapeHtml(st)}</span></span></button>`;
    }).join('')}</div>`;
    body.querySelector('#anvil-reinforce').addEventListener('click', () => openReinforce());
    body.querySelectorAll('[data-metal]').forEach((b) => b.addEventListener('click', () => { anvilMetal = b.dataset.metal; build(body); }));
    wireQty(body, () => build(body));
    body.querySelectorAll('.smith-item').forEach((el) => el.addEventListener('click', () => {
      const r = SMITH_RECIPES.find((x) => x.id === el.dataset.id);
      if (getLevel('smithing') < r.level) { Audio.error(); log(`You need a Smithing level of ${r.level} to make that.`, { color: '#ff6060' }); return; }
      const can = Math.floor(countItem(r.bar) / r.bars);
      if (can < 1) { Audio.error(); log(`You need ${r.bars} ${ITEMS[r.bar].name.toLowerCase()}${r.bars > 1 ? 's' : ''} to make that.`, { color: '#ff6060' }); return; }
      closeModal();
      startCraft('smith', r, Math.min(smithQty, can));
    }));
  };
  openModal('Anvil — Smithing', build, { type: 'smith', cls: 'wide' });
}

const RF_BARS = { weapon: 2, head: 2, shield: 3, legs: 3, body: 4 };
/** Reinforce: turn a metal weapon / armour piece into its stronger "+" version for bars + coins. */
function openReinforce() {
  const build = (body) => {
    const lvl = getLevel('smithing');
    const rows = [];
    G.inventory.forEach((s, i) => { if (!s) return; const d = ITEMS[s.id]; if (d.metal && ITEMS[s.id + '_plus']) rows.push([i, s.id]); });
    body.innerHTML = `<div class="muted small" style="margin-bottom:6px">Smithing level: <b style="color:#ff0">${lvl}</b> · Reinforcing makes gear about 15% stronger. Costs bars and coins.</div><div class="smith-grid">${rows.map(([i, id]) => {
      const d = ITEMS[id], bars = RF_BARS[d.slot], need = Math.max(10, (d.req && Object.values(d.req)[0] || 1) + 10), coins = Math.round(d.value * 0.5);
      const ok = lvl >= need && countItem(d.metal + '_bar') >= bars && countItem('coins') >= coins;
      return `<button class="smith-item ${ok ? '' : 'locked'}" data-i="${i}"><img src="${getIcon(id)}" alt=""><span><span class="si-name">${escapeHtml(d.name)} → +</span><br><span class="si-req">Lvl ${need} · ${bars} ${escapeHtml(ITEMS[d.metal + '_bar'].name.toLowerCase())}s · ${coins.toLocaleString()} gp</span></span></button>`;
    }).join('') || '<div class="muted" style="padding:10px">Bring a metal weapon or armour piece in your backpack.</div>'}</div>`;
    body.querySelectorAll('.smith-item').forEach((el) => el.addEventListener('click', () => {
      const i = Number(el.dataset.i), s = G.inventory[i];
      if (!s) return;
      const d = ITEMS[s.id], bars = RF_BARS[d.slot], need = Math.max(10, (d.req && Object.values(d.req)[0] || 1) + 10), coins = Math.round(d.value * 0.5);
      if (getLevel('smithing') < need) { Audio.error(); log(`You need a Smithing level of ${need} to reinforce that.`, { color: '#ff6060' }); return; }
      if (countItem(d.metal + '_bar') < bars) { Audio.error(); log(`You need ${bars} ${ITEMS[d.metal + '_bar'].name.toLowerCase()}s.`, { color: '#ff6060' }); return; }
      if (countItem('coins') < coins) { Audio.error(); log(`You need ${coins.toLocaleString()} coins.`, { color: '#ff6060' }); return; }
      removeItem(d.metal + '_bar', bars); removeItem('coins', coins);
      G.inventory[i] = { id: s.id + '_plus', qty: 1 };
      Audio.anvil();
      log(`You reinforce the ${d.name.toLowerCase()}. It feels stronger!`, { color: '#9fe0ff' });
      addXp('smithing', bars * 40);
      Bus.emit('inventory');
      build(body);
    }));
  };
  openModal('Anvil — Reinforce gear', build, { type: 'smith', cls: 'wide' });
}

function startCraft(type, recipe, count) {
  const p = G.player;
  p.stopMoving();
  p.action = { type, recipe, count, t: 0, anim: type === 'smith' ? 'smith' : 'cook', ent: null };
  p.setTool(null);
  if (type === 'smelt') { Audio.furnace(); log(`You place the ore into the furnace.`); }
  else log(`You begin hammering the ${ITEMS[recipe.bar].name.toLowerCase()}.`);
}

// ---------------------------------------------------------------------------
// Tick processing (every 0.6s)
// ---------------------------------------------------------------------------
export function skillTick() {
  const p = G.player;
  if (!p || !p.action || p.dead) return;
  const a = p.action;
  a.t++; a.tAt = performance.now();
  if (a.ent) p.face(a.ent.pos.x, a.ent.pos.z);
  Bus.emit('skillTick', a.type, a.ent);
  switch (a.type) {
    case 'chop': return chopTick(p, a);
    case 'mine': return mineTick(p, a);
    case 'fish': return fishTick(p, a);
    case 'cook': return cookTick(p, a);
    case 'smelt': return smeltTick(p, a);
    case 'smith': return smithTick(p, a);
    case 'firemaking': return fireTick(p, a);
    default: return undefined;
  }
}
function stop(p, msg) {
  if (msg) log(msg);
  p.action = null;
  p.setTool(null);
}

/** Gathering roll with bad-luck protection: every miss makes the next try likelier, and the 6th try in a row always works. */
function roll(a, pr) {
  const fails = a.fails || 0;
  const ok = fails >= 5 || Math.random() < Math.min(1, pr + fails * 0.1);
  a.fails = ok ? 0 : fails + 1;
  return ok;
}

// Woodcutting and mining: a 4-second bar per log / ore. When the bar is full you always get it (no failed rolls).
// Like old-school: your TOOL sets how fast you swing (bronze 4.0s ... rune 1.5s per log / ore), and your skill level shaves a little more off
// (up to 25% quicker once you are well past the resource's level). Essence is quick since it never runs out. Never faster than 1 second.
const SWING_S = [4.0, 3.5, 3.0, 2.5, 2.0, 1.5, 1.2, 1.2, 1.0];   // ... then dragon / infernal 1.2s and crystal 1.0s
const gatherMs = (a) => {
  const power = (a.tool && ITEMS[a.tool]?.tool?.power) || 1;
  let sec = SWING_S[Math.min(SWING_S.length, Math.max(1, power)) - 1];
  const skill = a.type === 'mine' ? 'mining' : 'woodcutting', lv = getLevel(skill), need = (a.ent && a.ent.def && a.ent.def.level) || 1;
  sec *= 1 - Math.min(0.25, Math.max(0, lv - need) * 0.003);
  if (a.ent && a.ent.def && a.ent.def.ore === 'rune_essence') sec *= 0.5;
  if (G.time < (G.gatherBoostUntil || 0)) sec *= 0.8;                      // a special attack is running (like the +3 level boost)
  return Math.max(1000, Math.round(sec * 1000));
};
function chopTick(p, a) {
  const ent = a.ent;
  if (ent.depleted) return stop(p);
  if (!a.barStart) a.barStart = performance.now();
  if (a.t % 3 !== 0) return;
  Audio.chop();
  fx(ent.pos.x, ent.pos.y + 1.1, ent.pos.z, { count: 6, color: 0xc8a070, speed: 2.5, up: 2.5, life: 0.7, size: 0.13, gravity: 9 });
}
function chopDone(p, a) {
  const ent = a.ent, def = ent.def;
  if (ITEMS[a.tool]?.tool?.infernal && FIRE_LOGS[def.log] && Math.random() < 1 / 3) {          // infernal axe: the log is burnt as it falls
    log(`Your infernal axe burns the ${ITEMS[def.log].name.toLowerCase()} as you cut it.`, { color: '#ff9f40' });
    addXp('woodcutting', def.xp); addXp('firemaking', FIRE_LOGS[def.log][1]); Bus.emit('skillSuccess', 'woodcutting');
    if (Math.random() < def.deplete) { depleteResource(ent, def.respawn); Audio.treeFall(); return stop(p); }
    return;
  }
  if (!addItem(def.log, 1)) { backpackFull(); return stop(p); }
  log(`You get some ${ITEMS[def.log].name.toLowerCase()}.`);
  let wcXp = def.xp;
  if (ITEMS[a.tool]?.tool?.felling && hasItem('forester_ration')) {                  // felling axe: +10% experience, one ration eaten every 25 logs
    wcXp *= 1.1; G.fellLogs = (G.fellLogs || 0) + 1;
    if (G.fellLogs >= 25) { G.fellLogs = 0; removeItem('forester_ration', 1); log("Your felling axe eats a forester's ration.", { color: '#9fe0ff' }); }
  }
  addXp('woodcutting', wcXp); Bus.emit('skillSuccess', 'woodcutting');
  if (Math.random() < def.deplete) {
    depleteResource(ent, def.respawn);
    Audio.treeFall();
    return stop(p);
  }
  if (!canAdd(def.log)) { backpackFull(); return stop(p); }
}

function mineTick(p, a) {
  const ent = a.ent;
  if (ent.depleted) return stop(p);
  if (!a.barStart) a.barStart = performance.now();
  if (a.t % 3 !== 0) return;
  // (the strike sound plays on every swing from the animation, see player.js)
  fx(ent.pos.x, ent.pos.y + 0.8, ent.pos.z, { count: 7, color: 0xffd080, speed: 3, up: 2.5, life: 0.4, size: 0.1, gravity: 12 });
}
function mineDone(p, a) {
  const ent = a.ent, def = ent.def;
  const barDef = ITEMS[a.tool]?.tool?.infernal && def.ore !== 'rune_essence' ? BAR_DEFS.find((b) => { const k = Object.keys(b.needs); return k.length === 1 && k[0] === def.ore && b.needs[def.ore] === 1; }) : null;
  if (barDef && Math.random() < 1 / 3 && getLevel('smithing') >= barDef.level) {                // infernal pickaxe: the ore is smelted as it is mined
    if (!addItem(barDef.id, 1)) { backpackFull(); return stop(p); }
    log(`Your infernal pickaxe smelts the ore into a ${ITEMS[barDef.id].name.toLowerCase()}.`, { color: '#ff9f40' });
    addXp('mining', def.xp); addXp('smithing', barDef.xp); Bus.emit('skillSuccess', 'mining');
    depleteResource(ent, def.respawn); Audio.rockDeplete(); return stop(p);
  }
  if (!addItem(def.ore, 1)) { backpackFull(); return stop(p); }
  log(`You manage to mine some ${ITEMS[def.ore].name.toLowerCase().replace(' ore', '')}.`);
  addXp('mining', def.xp); Bus.emit('skillSuccess', 'mining');
  fx(ent.pos.x, ent.pos.y + 0.9, ent.pos.z, { count: 10, color: new_color(def.color), speed: 2.2, up: 3, life: 0.6, size: 0.15, gravity: 10 });
  if (def.ore === 'rune_essence') {                       // like RuneScape: essence never runs out, keep mining until your pack is full
    if (!canAdd(def.ore)) { backpackFull(); return stop(p); }
    return;
  }
  depleteResource(ent, def.respawn);
  Audio.rockDeplete();
  return stop(p);
}
// Special attack of the dragon / infernal / crystal tools: 30 seconds of swinging 20% quicker (like the old-school +3 level boost), then a minute's rest.
function useSpecial() {
  if (G.time < (G.gatherCooldownUntil || 0)) { log(`Your special attack needs ${Math.ceil(G.gatherCooldownUntil - G.time)} more seconds to recover.`, { color: '#ff9f6a' }); return; }
  G.gatherBoostUntil = G.time + 30; G.gatherCooldownUntil = G.time + 90;
  Audio.magic && Audio.magic('air');
  log('You unleash your tool\'s special attack: you gather 20% faster for 30 seconds!', { color: '#ffd24a' });
}
export function registerToolActs() {
  for (const id of Object.keys(ITEMS)) if (ITEMS[id].tool && ITEMS[id].tool.spec) ITEM_ACTS[id] = [{ label: 'Special attack', fn: useSpecial }];
  ITEM_ACTS.smouldering_stone = [{ label: 'Combine', fn: combineStone }];
  ITEM_ACTS.felling_axe_handle = [{ label: 'Attach', fn: attachHandle }];
}
const slotsOf = (pred) => G.inventory.map((s, i) => (s && pred(s.id) ? i : -1)).filter((i) => i >= 0);
function pickFrom(title, ids, onPick) {
  if (!ids.length) { log('You have nothing to use that on.', { color: '#ff9f6a' }); return; }
  if (ids.length === 1) { onPick(ids[0]); return; }
  openModal(title, (body) => {
    body.innerHTML = `<div class="muted small" style="margin-bottom:6px">Choose one:</div><div class="smith-grid">${ids.map((id) => `<button class="smith-item" data-id="${id}"><img src="${getIcon(id)}" alt=""><span><span class="si-name">${escapeHtml(ITEMS[id].name)}</span></span></button>`).join('')}</div>`;
    body.querySelectorAll('[data-id]').forEach((b) => b.addEventListener('click', () => { closeModal(); onPick(b.dataset.id); }));
  });
}
/** Smouldering stone + dragon axe (85 Firemaking) or dragon pickaxe (85 Smithing) = infernal axe / pickaxe, like old-school. */
function combineStone() {
  const ids = ['dragon_axe', 'dragon_pickaxe'].filter((id) => hasItem(id));
  pickFrom('Combine the smouldering stone with...', ids, (id) => {
    const axe = id === 'dragon_axe', need = axe ? ['firemaking', 'Firemaking'] : ['smithing', 'Smithing'];
    if (getLevel(need[0]) < 85) { Audio.error(); log(`You need ${need[1]} level 85 to make an infernal ${axe ? 'axe' : 'pickaxe'}.`, { color: '#ff6060' }); return; }
    if (!hasItem('smouldering_stone') || !hasItem(id)) return;
    removeItem('smouldering_stone', 1); removeItem(id, 1); addItem(axe ? 'infernal_axe' : 'infernal_pickaxe', 1);
    log(`The stone fuses into your dragon ${axe ? 'axe' : 'pickaxe'}: you now hold an infernal ${axe ? 'axe' : 'pickaxe'}!`, { color: '#ff9f40' });
  });
}
/** Felling axe handle + any axe (with a hammer) = the felling version of that axe. */
function attachHandle() {
  if (!hasItem('hammer')) { Audio.error(); log('You need a hammer to fit a felling handle.', { color: '#ff6060' }); return; }
  const ids = [...new Set(G.inventory.filter((x) => x && ITEMS[x.id].tool && ITEMS[x.id].tool.kind === 'axe' && !ITEMS[x.id].tool.felling && ITEMS[x.id.replace('_axe', '') + '_felling_axe']).map((x) => x.id))];
  pickFrom('Attach the handle to...', ids, (id) => {
    if (!hasItem('felling_axe_handle') || !hasItem(id)) return;
    removeItem('felling_axe_handle', 1); removeItem(id, 1); addItem(id.replace('_axe', '') + '_felling_axe', 1);
    log(`You fit the long handle: ${ITEMS[id.replace('_axe', '') + '_felling_axe'].name}.`, { color: '#9fe0ff' });
  });
}
/** The singing bowl (Prism Spire): dragon tool + crystal tool seed + 120 crystal shards = crystal tool (76 Smithing and Crafting, and the Archmage's trust). */
export function openSingingBowl() {
  openModal('Singing bowl', (body) => {
    const trusted = !!(G.quests.essence_magic && G.quests.essence_magic.done);
    const row = (kind) => {
      const dragon = `dragon_${kind}`, out = `crystal_${kind}`;
      const have = hasItem(dragon) && hasItem('crystal_tool_seed') && countItem('crystal_shard') >= 120;
      const lv = getLevel('smithing') >= 76 && getLevel('crafting') >= 76;
      return `<button class="smith-item ${have && lv && trusted ? '' : 'locked'}" data-k="${kind}"><img src="${getIcon(out)}" alt=""><span><span class="si-name">Crystal ${kind}</span><span class="si-sub">${ITEMS[dragon].name} + crystal tool seed + 120 crystal shards</span></span></button>`;
    };
    body.innerHTML = `<div class="muted small" style="margin-bottom:6px">The elven bowl sings the shards into a tool. Needs <b>Smithing 76</b> and <b>Crafting 76</b>${trusted ? '' : ', and the Archmage must trust you (finish <b>Essence of Magic</b>)'}.</div><div class="smith-grid">${row('axe')}${row('pickaxe')}</div>`;
    body.querySelectorAll('[data-k]').forEach((b) => b.addEventListener('click', () => {
      const kind = b.dataset.k, dragon = `dragon_${kind}`;
      if (!trusted) { Audio.error(); log('The Archmage does not trust you with elven magic yet. Finish Essence of Magic first.', { color: '#ff6060' }); return; }
      if (getLevel('smithing') < 76 || getLevel('crafting') < 76) { Audio.error(); log('You need Smithing 76 and Crafting 76.', { color: '#ff6060' }); return; }
      if (!hasItem(dragon) || !hasItem('crystal_tool_seed') || countItem('crystal_shard') < 120) { Audio.error(); log(`You need a ${ITEMS[dragon].name.toLowerCase()}, a crystal tool seed and 120 crystal shards.`, { color: '#ff6060' }); return; }
      removeItem(dragon, 1); removeItem('crystal_tool_seed', 1); removeItem('crystal_shard', 120); addItem(`crystal_${kind}`, 1);
      addXp('smithing', 1000); addXp('crafting', 1000);
      log(`The bowl sings, and the crystals weave into a crystal ${kind}!`, { color: '#9fe8ff' }); closeModal();
    }));
  });
}

/** Runs every 50 ms: finishes a log / ore exactly when its bar fills. */
function gatherCheck() {
  const p = G.player, a = p && !p.dead ? p.action : null;
  if (!a || !a.ent || !a.barStart || (a.type !== 'chop' && a.type !== 'mine')) return;
  if (a.ent.depleted) return stop(p);
  if (performance.now() - a.barStart < gatherMs(a)) return;
  a.barStart = performance.now();
  if (a.type === 'chop') chopDone(p, a); else mineDone(p, a);
}
function new_color(hex) { return parseInt(hex.slice(1), 16); }

function fishTick(p, a) {
  const m = FISH_METHODS[a.method];
  const ent = a.ent;
  if (a.t % 4 !== 0) return;
  Audio.splash();
  fx(ent.pos.x, ent.pos.y + 0.1, ent.pos.z, { count: 8, color: 0xcfefff, speed: 1.6, up: 3, life: 0.6, size: 0.14, gravity: 10 });
  if (m.bait && !hasItem('fishing_bait') && !hasItem('feather')) return stop(p, 'You have run out of bait.');
  const lvl = getLevel('fishing');
  const options = m.catches.filter((c) => lvl >= c.level);
  const catchDef = options.length > 1 && Math.random() < 0.45 ? options[options.length - 1] : options[0];
  const pr = clamp(m.base + (lvl - catchDef.level) * 0.01 + focusBonus(), 0.05, 0.9);
  if (roll(a, pr)) {
    if (!canAdd(catchDef.id)) { backpackFull(); return stop(p); }
    if (m.bait) removeItem(hasItem('fishing_bait') ? 'fishing_bait' : 'feather', 1);
    addItem(catchDef.id, 1);
    log(`You catch ${catchDef.id === 'raw_shrimp' ? 'some shrimps' : 'a ' + ITEMS[catchDef.id].name.toLowerCase().replace('raw ', '')}.`);
    addXp('fishing', catchDef.xp); Bus.emit('skillSuccess', 'fishing');
    if (!canAdd(catchDef.id)) { backpackFull(); return stop(p); }
  }
}

function cookTick(p, a) {
  if (a.t % 3 !== 1) return;
  if (!hasItem(a.raw) || (a.count !== undefined && a.count <= 0)) return stop(p);
  const c = COOK_DEFS[a.raw];
  const ent = a.ent;
  p.triggerAnim('cook');
  Audio.sizzle();
  fx(ent.pos.x, ent.pos.y + 0.9, ent.pos.z, { count: 6, color: 0xdddddd, speed: 0.5, up: 1.6, life: 1.2, size: 0.22, gravity: -0.6 });
  removeItem(a.raw, 1);
  if (Math.random() < burnChance(a.raw, ent.isRange)) {
    addItem(c.burnt, 1);
    Audio.burn();
    log(`You accidentally burn the ${ITEMS[c.out].name.toLowerCase()}.`, { color: '#ff9060' });
  } else {
    addItem(c.out, 1);
    log(`You successfully cook ${ITEMS[c.out].name.toLowerCase()}.`);
    addXp('cooking', c.xp); Bus.emit('skillSuccess', 'cooking');
  }
  if (a.count !== undefined) a.count--;
  if (!hasItem(a.raw) || (a.count !== undefined && a.count <= 0)) return stop(p);
}

function smeltTick(p, a) {
  if (a.t % 4 !== 1) return;
  const b = a.recipe;
  if (maxMakeable(b.needs) < 1 || a.count <= 0) return stop(p);
  for (const [id, n] of Object.entries(b.needs)) removeItem(id, n);
  Audio.furnace();
  p.triggerAnim('cook');
  if (b.success && Math.random() > b.success) {
    log('The ore is too impure and you fail to refine it.', { color: '#ff9060' });
  } else {
    addItem(b.id, 1);
    log(`You retrieve a ${ITEMS[b.id].name.toLowerCase()}.`);
    addXp('smithing', b.xp);
  }
  a.count--;
  if (a.count <= 0 || maxMakeable(b.needs) < 1) stop(p);
}

function smithTick(p, a) {
  if (a.t % 4 !== 1) return;
  const r = a.recipe;
  if (countItem(r.bar) < r.bars || a.count <= 0) return stop(p);
  if (!canAdd(r.id, r.qty) && !ITEMS[r.id].stack) { backpackFull(); return stop(p); }
  removeItem(r.bar, r.bars);
  Audio.anvil();
  setTimeout(() => Audio.anvil(), 300);
  if (G.fx) G.fx.burst(p.pos.x + Math.sin(p.rotY) * 0.8, p.pos.y + 0.9, p.pos.z + Math.cos(p.rotY) * 0.8, { count: 12, color: 0xffb040, speed: 3, up: 2, life: 0.4, size: 0.1, gravity: 10 });
  addItem(r.id, r.qty);
  log(`You hammer the ${ITEMS[r.bar].name.toLowerCase().replace(' bar', '')} and make ${r.qty > 1 ? r.qty + ' ' + ITEMS[r.id].name.toLowerCase() + 's' : 'a ' + ITEMS[r.id].name.toLowerCase()}.`);
  addXp('smithing', r.xp);
  a.count--;
  if (a.count <= 0 || countItem(r.bar) < r.bars) stop(p);
}

// ---------------------------------------------------------------------------
// Firemaking
// ---------------------------------------------------------------------------
export function lightLogs(slot) {
  const p = G.player;
  const s = G.inventory[slot];
  if (!p || !s || p.dead) return;
  const fl = FIRE_LOGS[s.id];
  if (!fl) return;
  if (G.time < (p.stunUntil || 0)) { log('You are stunned!'); return; }
  if (!hasItem('tinderbox')) { Audio.error(); log('You need a tinderbox to light a fire. General stores sell them.', { color: '#ff6060' }); return; }
  if (getLevel('firemaking') < fl[0]) { Audio.error(); log(`You need a Firemaking level of ${fl[0]} to light ${ITEMS[s.id].name.toLowerCase()}.`, { color: '#ff6060' }); return; }
  if (fireNear(p.pos.x, p.pos.z)) { log('You can\'t light a fire here — there\'s already one burning.'); return; }
  p.stopMoving();
  p.combatTarget = null;
  p.setTool(null);
  p.action = { type: 'firemaking', logId: s.id, t: 0, anim: 'cook', ent: null };
  log('You attempt to light the logs.');
}
function fireTick(p, a) {
  const fl = FIRE_LOGS[a.logId];
  if (!hasItem(a.logId)) return stop(p);
  fx(p.pos.x + Math.sin(p.rotY) * 0.5, p.pos.y + 0.3, p.pos.z + Math.cos(p.rotY) * 0.5, { count: 4, color: 0xffb040, speed: 0.8, up: 1, life: 0.4, size: 0.1, gravity: 4 });
  const chance = clamp(0.35 + (getLevel('firemaking') - fl[0]) * 0.02, 0.35, 0.95);
  if (a.t < 2 || Math.random() > chance) return;
  removeItem(a.logId, 1);
  spawnFire(p.pos.x, p.pos.z, fl[2]);
  addXp('firemaking', fl[1]);
  Audio.furnace();
  log('The fire catches and the logs begin to burn.');
  stop(p);
  // Step off the fire, like a real woodsman
  for (const [dx, dz] of [[-1.3, 0], [1.3, 0], [0, 1.3], [0, -1.3]]) {
    const nx = p.pos.x + dx, nz = p.pos.z + dz;
    if (isWalkable(nx, nz) && !fireNear(nx, nz, 0.9)) { p.walkTo(nx, nz); break; }
  }
}

// ---------------------------------------------------------------------------
// Thieving (pickpocketing townsfolk)
// ---------------------------------------------------------------------------
export const THIEVE = {
  farmer: { level: 1, xp: 8, coins: [3, 9], stun: 1, loot: [['wheat', 1, 0.2], ['egg', 1, 0.1]] },
  vale_farmer: { level: 1, xp: 8, coins: [3, 9], stun: 1, loot: [['wheat', 1, 0.2]] },
  citizen: { level: 10, xp: 18, coins: [8, 24], stun: 2, loot: [['bread', 1, 0]] },
  fisher: { level: 25, xp: 32, coins: [15, 45], stun: 3, loot: [['raw_trout', 1, 0.2], ['fishing_bait', 5, 0.2]] },
  bogfisher: { level: 25, xp: 32, coins: [15, 45], stun: 3, loot: [['raw_trout', 1, 0.2], ['fishing_bait', 5, 0.2]] },
  sailor: { level: 25, xp: 32, coins: [15, 45], stun: 3, loot: [['raw_lobster', 1, 0.1]] },
  guard: { level: 40, xp: 46.8, coins: [30, 70], stun: 5, loot: [['iron_arrow', 8, 0.15]] },
  merchant: { level: 55, xp: 84, coins: [60, 150], stun: 6, loot: [['gold_bar', 1, 0.05]] },
  oasis_merchant: { level: 55, xp: 84, coins: [60, 150], stun: 6, loot: [['gold_ore', 1, 0.1]] },
  highmarch_mayor: { level: 70, xp: 151.75, coins: [150, 400], stun: 8, loot: [['amulet_of_strength', 1, 0.02]] },
};
let pickCd = 0;
export function pickpocket(ent) {
  const p = G.player;
  const t = THIEVE[ent.npcId];
  if (!p || !t || p.dead) return;
  if (G.time < (p.stunUntil || 0)) { log('You are stunned!'); return; }
  if (G.time < pickCd) return;
  pickCd = G.time + 1.2;
  if (getLevel('thieving') < t.level) { Audio.error(); log(`You need a Thieving level of ${t.level} to pickpocket the ${ent.name.toLowerCase()}.`, { color: '#ff6060' }); return; }
  p.face(ent.pos.x, ent.pos.z);
  p.triggerAnim('pickup');
  ent.holdUntil = G.time + 4;
  const chance = clamp(0.55 + (getLevel('thieving') - t.level) * 0.02, 0.35, 0.95);
  if (Math.random() < chance) {
    if (!canAdd('coins')) { backpackFull(); return; }
    addItem('coins', randInt(t.coins[0], t.coins[1]));
    for (const [id, qty, pr] of t.loot) if (ITEMS[id] && Math.random() < pr && canAdd(id, qty)) addItem(id, qty);
    addXp('thieving', t.xp);
    Audio.coin();
    log(`You pick the ${ent.name.toLowerCase()}'s pocket.`);
  } else {
    log(`You fail to pick the ${ent.name.toLowerCase()}'s pocket.`);
    log(`${ent.name}: What do you think you're doing?!`, { color: '#ffff00' });
    p.stunUntil = G.time + 3;
    p.stopMoving();
    p.action = null;
    damagePlayer(randInt(1, t.stun) * 2, null, 'stun');
    if (G.fx) G.fx.burst(p.pos.x, p.pos.y + 2.2, p.pos.z, { count: 10, color: 0xffff60, speed: 0.8, up: 0.4, life: 1.4, size: 0.18, gravity: 0 });
  }
}

// ---------------------------------------------------------------------------
// Progress bar for repeating gathering swings (mining, woodcutting, fishing): fills up to the next attempt
// ---------------------------------------------------------------------------
const BAR_KIND = { mine: ['Mining...', 3], chop: ['Chopping...', 3], fish: ['Fishing...', 4] };
let barOn = false;
setInterval(() => {
  const bar = document.getElementById('cast-bar'), fill = document.getElementById('cast-fill'), txt = document.getElementById('cast-text');
  const p = G.player, a = p && !p.dead ? p.action : null, k = a && a.ent && BAR_KIND[a.type];
  if (!bar) return;
  if (!k) { if (barOn) { barOn = false; bar.classList.add('hidden'); } return; }
  if (!barOn) { barOn = true; bar.classList.remove('hidden'); }
  if (txt && txt.textContent !== k[0]) txt.textContent = k[0];
  if ((a.type === 'chop' || a.type === 'mine')) { if (fill) fill.style.width = (a.barStart ? Math.min(100, (performance.now() - a.barStart) / gatherMs(a) * 100) : 0) + '%'; return; }
  const frac = Math.min(1, (performance.now() - (a.tAt || performance.now())) / (CONFIG.TICK * 1000));
  if (fill) fill.style.width = Math.min(100, (((a.t % k[1]) + frac) / k[1]) * 100) + '%';
}, 50);
setInterval(gatherCheck, 50);
