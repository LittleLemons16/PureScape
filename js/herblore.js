// ============================================================================
// PureScape — herblore.js
// Herblore, old-school style: herb + vial of water = unfinished potion; add the second
// ingredient to finish it. Potions have 3 doses and boost your levels for a while
// (the boost wears off one level a minute), restore prayer or heal.
// Kinder than the old game: herbs come clean, Mix makes as many as you like at once,
// the apothecary sells vials and every secondary, and Decant tidies doses together.
// ============================================================================
import { G, Bus, log, popText } from './config.js';
import { Audio } from './audio.js';
import { SKILLS, SKILL_BY_ID, addXp, getLevel, boostOf, renderSkillsTab } from './skills.js';
import { defItem, ITEMS, ITEM_ACTS, SHOPS, addItem, removeItem, countItem, hasItem, canAdd } from './inventory.js';
import { openMake } from './skills2.js';
import { heightAt, WATER_LEVEL, waterLevelAt } from './world.js';

// id, name, level, herb, secondary, xp, effect, colour
const POTS = [
  ['attack_potion', 'Attack potion', 1, 'guam', 'eye_of_newt', 25, { boost: { attack: [3, 0.10] } }, '#3a7ae8'],
  ['healing_tonic', 'Healing tonic', 8, 'marrentill', 'chocolate_dust', 37.5, { heal: [6, 0.05] }, '#e87ab0'],
  ['strength_potion', 'Strength potion', 12, 'tarromin', 'limpwurt_root', 50, { boost: { strength: [3, 0.10] } }, '#3ab04a'],
  ['combat_potion', 'Combat potion', 22, 'harralander', 'goat_horn_dust', 62.5, { boost: { attack: [3, 0.10], strength: [3, 0.10] } }, '#d8b04a'],
  ['defence_potion', 'Defence potion', 30, 'ranarr', 'white_berries', 75, { boost: { defence: [3, 0.10] } }, '#3ac0a0'],
  ['prayer_potion', 'Prayer potion', 38, 'ranarr', 'snape_grass', 87.5, { prayer: [7, 0.25] }, '#3ad0c0'],
  ['super_attack', 'Super attack', 45, 'irit', 'eye_of_newt', 100, { boost: { attack: [5, 0.15] } }, '#2a4ac0'],
  ['magic_potion', 'Magic potion', 50, 'irit', 'starflower', 110, { boost: { magic: [4, 0] } }, '#b06ae0'],
  ['super_strength', 'Super strength', 55, 'kwuarm', 'limpwurt_root', 125, { boost: { strength: [5, 0.15] } }, '#e8e8e8'],
  ['ranging_potion', 'Ranging potion', 60, 'kwuarm', 'feather', 135, { boost: { ranged: [4, 0.10] } }, '#3a9a8a'],
  ['super_restore', 'Super restore', 63, 'snapdragon', 'red_spiders_eggs', 142.5, { prayer: [8, 0.25], heal: [4, 0] }, '#e05a8a'],
  ['super_defence', 'Super defence', 66, 'snapdragon', 'white_berries', 150, { boost: { defence: [5, 0.15] } }, '#e0c03a'],
  ['healing_brew', 'Healing brew', 81, 'torstol', 'crushed_nest', 180, { heal: [2, 0.15], boost: { defence: [2, 0.20] } }, '#c0a05a'],
  ['super_combat', 'Super combat potion', 90, 'torstol', 'dragon_scale_dust', 150, { boost: { attack: [5, 0.15], strength: [5, 0.15], defence: [5, 0.15] } }, '#2a6a3a'],
];
export const POTIONS = POTS.map(([id, name, lvl, herb, sec, xp, fx, col]) => ({ id, name, lvl, herb, sec, xp, fx, col }));
const SECONDARIES = [
  ['eye_of_newt', 'Eye of newt', 3, '#d8c87a'], ['chocolate_dust', 'Chocolate dust', 10, '#6a4020'], ['limpwurt_root', 'Limpwurt root', 30, '#c8a060'],
  ['goat_horn_dust', 'Goat horn dust', 60, '#e0d8c0'], ['white_berries', 'White berries', 80, '#f4f4f0'], ['snape_grass', 'Snape grass', 60, '#6aa04a'],
  ['starflower', 'Starflower', 120, '#a080ff'], ['red_spiders_eggs', 'Red spiders\' eggs', 100, '#c83a3a'], ['crushed_nest', 'Crushed nest', 200, '#8a6a3a'],
  ['dragon_scale_dust', 'Dragon scale dust', 300, '#3aa05a'],
];
const unf = (herb) => herb + '_unf';
const dose = (id, n) => `${id}_${n}`;

export function initHerblore() {
  if (initHerblore.done) return; initHerblore.done = true;
  if (!SKILL_BY_ID.herblore) { const s = { id: 'herblore', name: 'Herblore', icon: '⚗️', color: '#3a9a5a' }; SKILLS.push(s); SKILL_BY_ID.herblore = s; }
  defItem('vial', { name: 'Vial', value: 2, type: 'misc', icon: { shape: 'potion', color: '#d8e8f0', empty: true }, examine: 'An empty glass vial. Fill it at a fountain, a well or any water.' });
  defItem('vial_of_water', { name: 'Vial of water', value: 3, type: 'misc', icon: { shape: 'potion', color: '#6ab0e8' }, examine: 'Add a herb to start a potion.' });
  for (const [id, name, v, col] of SECONDARIES) if (!ITEMS[id]) defItem(id, { name, value: v, type: 'misc', icon: { shape: id.endsWith('dust') ? 'sack' : id.includes('root') || id.includes('grass') ? 'herb' : 'egg', color: col }, examine: `${name}: a secondary ingredient for Herblore.` });
  for (const p of POTIONS) {
    const herbName = ITEMS[p.herb + '_herb']?.name || p.herb;
    if (!ITEMS[unf(p.herb)]) defItem(unf(p.herb), { name: `${herbName.replace(/ (leaf|weed)$/, '')} potion (unf)`, value: (ITEMS[p.herb + '_herb']?.value || 20) + 3, type: 'misc', icon: { shape: 'potion', color: '#5a9a5a' }, examine: 'An unfinished potion. It needs one more ingredient.' });
    for (let n = 1; n <= 3; n++) defItem(dose(p.id, n), { name: `${p.name} (${n})`, value: Math.max(1, Math.round(((ITEMS[p.herb + '_herb']?.value || 20) + (ITEMS[p.sec]?.value || 5) + 3) * 1.25 * n / 3)),   // a fair 25% over its ingredients for a full potion
 type: 'potion', icon: { shape: 'potion', color: p.col, doses: n }, examine: describe(p) });
  }
  SHOPS.apothecary = { name: 'Apothecary', sellRate: 1.0, buyRate: 0.4, stock: ['vial', 'vial_of_water', ...SECONDARIES.map((s) => s[0])] };
  // actions on the backpack items
  const mix = () => openHerblore();
  ITEM_ACTS.vial_of_water = [{ label: 'Mix', fn: mix }];
  ITEM_ACTS.vial = [{ label: 'Fill', fn: fillVials }];
  for (const p of POTIONS) {
    ITEM_ACTS[p.herb + '_herb'] = [{ label: 'Mix', fn: mix }];
    ITEM_ACTS[unf(p.herb)] = [{ label: 'Mix', fn: mix }];
    ITEM_ACTS[p.sec] = [{ label: 'Mix', fn: mix }];
    for (let n = 1; n <= 3; n++) ITEM_ACTS[dose(p.id, n)] = [{ label: 'Drink', fn: () => drink(p, n) }, { label: 'Decant', fn: decant }];
  }
  setInterval(decay, 60000);
}
function describe(p) {
  const parts = [];
  for (const [sk, [a, f]] of Object.entries(p.fx.boost || {})) parts.push(`+${a}${f ? ` +${Math.round(f * 100)}%` : ''} ${SKILL_BY_ID[sk]?.name || sk}`);
  if (p.fx.prayer) parts.push(`restores ${p.fx.prayer[0]} +${Math.round(p.fx.prayer[1] * 100)}% Prayer`);
  if (p.fx.heal) parts.push(`heals ${p.fx.heal[0]}${p.fx.heal[1] ? ` +${Math.round(p.fx.heal[1] * 100)}%` : ''} Hitpoints`);
  return `${p.name}: ${parts.join(', ')}. Boosts wear off a level a minute.`;
}

/** All Herblore recipes: unfinished potions first, then the finished ones. */
export function herbloreRecipes() {
  const R = [];
  const seenUnf = new Set();
  for (const p of POTIONS) if (!seenUnf.has(p.herb) && ITEMS[p.herb + '_herb']) { seenUnf.add(p.herb); R.push({ name: ITEMS[unf(p.herb)].name, level: p.lvl, xp: 0, needs: { [p.herb + '_herb']: 1, vial_of_water: 1 }, out: { id: unf(p.herb) } }); }
  for (const p of POTIONS) R.push({ name: `${p.name} (3)`, level: p.lvl, xp: p.xp, needs: { [unf(p.herb)]: 1, [p.sec]: 1 }, out: { id: dose(p.id, 3) } });
  return R;
}
export const openHerblore = () => openMake({ title: '⚗️ Herblore', skill: 'herblore', recipes: herbloreRecipes() });

function fillVials() {
  const p = G.player; if (!p) return;
  if (!hasItem('vial')) return;
  let near = false;
  for (let a = 0; a < 6.28 && !near; a += 0.5) for (const r of [1.5, 3, 4.5]) { const x = p.pos.x + Math.sin(a) * r, z = p.pos.z + Math.cos(a) * r; const wl = waterLevelAt(x, z); if ((wl !== null && heightAt(x, z) < wl - 0.1) || heightAt(x, z) < WATER_LEVEL - 0.3) { near = true; break; } }
  if (!near) near = Math.hypot(p.pos.x, p.pos.z - 5) < 7 || G.entities.some((e) => !e.removed && /fountain|well|pump|sink/i.test(e.name || '') && Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z) < 5);
  if (!near) return log('You need to be by water (a river, the sea, a fountain or a well) to fill vials.', { color: '#ff6060' });
  const n = countItem('vial'); removeItem('vial', n); addItem('vial_of_water', n);
  Audio.click?.(); log(`You fill ${n} vial${n > 1 ? 's' : ''} with water.`);
}
function drink(p, n) {
  const id = dose(p.id, n); if (!hasItem(id)) return;
  const pl = G.player; if (!pl || pl.dead) return;
  if (performance.now() < (pl.drinkCd || 0)) return;
  pl.drinkCd = performance.now() + 1200;
  removeItem(id, 1); addItem(n > 1 ? dose(p.id, n - 1) : 'vial', 1);
  G.boosts = G.boosts || {};
  for (const [sk, [a, f]] of Object.entries(p.fx.boost || {})) { const amt = a + Math.floor(getLevel(sk) * f); G.boosts[sk] = Math.max(boostOf(sk), amt); }
  if (p.fx.prayer) pl.prayer = Math.min(getLevel('prayer'), pl.prayer + p.fx.prayer[0] + Math.floor(getLevel('prayer') * p.fx.prayer[1]));
  if (p.fx.heal) { const h = p.fx.heal[0] + Math.floor(pl.maxHp * p.fx.heal[1]); pl.hp = Math.min(pl.maxHp, pl.hp + h); }
  pl.triggerAnim?.('eat'); Audio.gulp?.();
  log(`You drink some of your ${p.name.toLowerCase()}.${n > 1 ? ` You have ${n - 1} dose${n - 1 > 1 ? 's' : ''} left.` : ' You have finished it.'}`);
  if (p.fx.boost) popText(Object.keys(p.fx.boost).map((sk) => `${SKILL_BY_ID[sk]?.name} +${G.boosts[sk]}`).join(' · '));
  Bus.emit('stats'); try { renderSkillsTab(); } catch (e) { /* tab not open */ }
}
/** Pour doses together, like the old game's decanting: as many full (3) potions as possible. */
function decant() {
  let changed = 0;
  for (const p of POTIONS) {
    let total = 0, vials = 0;
    for (let n = 1; n <= 3; n++) { const c = countItem(dose(p.id, n)); total += c * n; vials += c; }
    if (vials < 2) continue;
    for (let n = 1; n <= 3; n++) removeItem(dose(p.id, n), countItem(dose(p.id, n)));
    const full = Math.floor(total / 3), rest = total % 3;
    if (full) addItem(dose(p.id, 3), full); if (rest) addItem(dose(p.id, rest), 1);
    const empties = vials - full - (rest ? 1 : 0); if (empties > 0) addItem('vial', empties);
    changed++;
  }
  log(changed ? 'You pour your potions together into full ones.' : 'You have nothing to decant.');
}
function decay() {
  if (!G.boosts) return;
  let any = false;
  for (const k of Object.keys(G.boosts)) { G.boosts[k]--; any = true; if (G.boosts[k] <= 0) { delete G.boosts[k]; log(`Your ${SKILL_BY_ID[k]?.name || k} boost has worn off.`, { color: '#9fe0ff' }); } }
  if (any) try { renderSkillsTab(); } catch (e) { /* ignore */ }
}
/** Herbs and secondaries from monsters (like the old herb drop table). */
export function herbDropFor(e) {
  if (!e || !e.def || e.def.noDrops || Math.random() > 1 / 12) return null;
  const lv = e.def.level || 1;
  if (Math.random() < 0.5) { const pool = POTIONS.filter((p) => p.lvl <= lv + 20); const p = pool[Math.floor(Math.random() * pool.length)]; return p && ITEMS[p.herb + '_herb'] ? [p.herb + '_herb', 1] : null; }
  const pool = SECONDARIES.filter((s) => s[2] <= 40 + lv * 4); const s = pool[Math.floor(Math.random() * pool.length)];
  return s ? [s[0], 1 + Math.floor(Math.random() * 2)] : null;
}
