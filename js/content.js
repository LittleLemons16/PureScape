// ============================================================================
// PureScape — content.js
// A big batch of extra content: new weapon classes (daggers, maces, spears,
// battleaxes, greatswords, crossbows, wands, new staves), new spells, armour
// sets, skilling outfits, new monsters and four new bosses with unique loot.
// Everything here is plain data on top of the existing systems.
// ============================================================================
import { G, Bus, log, popText } from './config.js';
import { ITEMS, METALS, defItem, hasItem, addItem, SHOPS } from './inventory.js';
import { ENEMY_DEFS, registerSpells, rollDrop, spawnGroundItem } from './combat.js';
import { SMITH_RECIPES, SMITH_LV } from './gathering.js';
import { ENEMY_SPAWNS, MAP_LABELS } from './world.js';

// ---------------------------------------------------------------------------
// MELEE: five new weapon classes in every metal
// ---------------------------------------------------------------------------
const ATK = [7, 10, 16, 23, 33, 48], STR = [6, 9, 14, 21, 30, 45];
const SMITH_XP = [12.5, 25, 37.5, 50, 62.5, 75];
const CLASSES = [
  // id, name, speed, range, atk mult, str mult, two-handed, held-model variant, shape, bars, smithing level offset, min tier
  ['dagger', 'dagger', 3, 1.5, 0.75, 0.6, false, 'dagger', 'sword', 1, 0, 0],
  ['mace', 'mace', 4, 1.7, 0.85, 0.9, false, 'mace', 'sword', 1, 2, 0],
  ['spear', 'spear', 5, 2.7, 0.95, 1.0, false, 'spear', 'harpoon', 1, 4, 0],
  ['battleaxe', 'battleaxe', 6, 1.9, 1.05, 1.6, true, 'battleaxe', 'axe', 3, 10, 0],
  ['greatsword', 'greatsword', 6, 2.0, 1.15, 1.75, true, 'great', 'sword', 3, 14, 2],
];
const EXAMINE = {
  dagger: 'Quick and light. Attacks very fast.', mace: 'A blunt weapon with a little holy power.', spear: 'Longer reach than a sword.',
  battleaxe: 'Heavy two-handed axe. Slow but hits hard.', greatsword: 'A huge two-handed blade. Slow, devastating.',
};
METALS.forEach((m, t) => {
  const v = m.val;
  for (const [cid, cname, speed, range, am, sm, two, variant, shape, bars, off, minT] of CLASSES) {
    if (t < minT) continue;
    const id = `${m.id}_${cid}`;
    defItem(id, {
      name: `${m.name} ${cname}`, value: Math.round(26 * v * (bars > 1 ? 2.2 : 1.1)), type: 'weapon', slot: 'weapon', style: 'melee', speed, range, twoHanded: two,
      req: { attack: m.lvl }, bonus: Object.assign({ atk: Math.round(ATK[t] * am), str: Math.round(STR[t] * sm) }, cid === 'mace' ? { pray: 1 + t } : {}), metal: m.id,
      icon: { shape, color: m.color, variant }, examine: EXAMINE[cid],
    });
    SMITH_RECIPES.push({ id, metal: m.id, bar: `${m.id}_bar`, bars, level: SMITH_LV[t] + Math.round(off / 3), xp: SMITH_XP[t] * bars, qty: 1 });
  }
  // crossbow bolts for every metal
  defItem(`${m.id}_bolt`, { name: `${m.name} bolts`, value: Math.min(160, Math.max(1, Math.round(v))), stack: true, type: 'ammo', slot: 'ammo', bonus: { rngStr: [7, 10, 16, 22, 31, 49][t] }, metal: m.id, icon: { shape: 'arrow', color: m.color }, examine: `Crossbow bolts tipped with ${m.name.toLowerCase()}.` });
});

// ---------------------------------------------------------------------------
// RANGED: crossbows
// ---------------------------------------------------------------------------
[['oak_crossbow', 'Oak crossbow', 5, 16, 400, '#b88a4e'], ['steel_crossbow', 'Steel crossbow', 20, 30, 1500, '#aeb8c2'], ['mithril_crossbow', 'Mithril crossbow', 35, 47, 6000, '#4256b8'],
  ['adamant_crossbow', 'Adamant crossbow', 50, 64, 18000, '#2f7a44'], ['rune_crossbow', 'Rune crossbow', 65, 84, 90000, '#39aec4']]
  .forEach(([id, name, lvl, rng, value, color]) => defItem(id, {
    name, value, type: 'weapon', slot: 'weapon', twoHanded: true, style: 'ranged', speed: 5, range: 9, req: { ranged: lvl }, bonus: { rng },
    icon: { shape: 'bow', color, variant: 'crossbow' }, examine: 'Hits harder than a bow. Fire bolts (or arrows) from it.',
  }));

// ---------------------------------------------------------------------------
// MAGIC: wands, a battlestaff, boss staves, death runes and the Blast / Wave spells
// ---------------------------------------------------------------------------
defItem('death_rune', { name: 'Death rune', value: 220, stack: true, type: 'rune', icon: { shape: 'rune', color: '#d8d8e8', glyph: 'D' }, examine: 'Used for powerful Blast and Wave spells.' });
[['apprentice_wand', 'Apprentice wand', 1, 6, 0, 120, '#c8a0ff'], ['adept_wand', 'Adept wand', 25, 20, 2, 3500, '#7ac0ff'], ['master_wand', 'Master wand', 50, 36, 10, 40000, '#ff8ae0']]
  .forEach(([id, name, lvl, mag, magDmg, value, color]) => defItem(id, {
    name, value, type: 'weapon', slot: 'weapon', style: 'magic', speed: 4, range: 8.5, element: null, req: { magic: lvl }, bonus: { mag, magDmg, atk: 1, str: 2 },
    icon: { shape: 'staff', color, variant: 'wand' }, examine: 'A light wand. Casts faster than a staff.',
  }));
defItem('battlestaff', { name: 'Battlestaff', value: 6500, type: 'weapon', slot: 'weapon', style: 'magic', speed: 5, range: 8.5, element: null, req: { magic: 30 }, bonus: { mag: 24, magDmg: 6, atk: 8, str: 12 }, icon: { shape: 'staff', color: '#d8b070' }, examine: 'A sturdy staff that doubles as a club.' });
registerSpells([
  { id: 'wind_blast', name: 'Wind Blast', level: 41, icon: '💨', el: 'air', max: 30, xp: 25.5, runes: { air_rune: 3, death_rune: 1 } },
  { id: 'water_blast', name: 'Water Blast', level: 47, icon: '🌊', el: 'water', max: 34, xp: 28.5, runes: { air_rune: 3, water_rune: 3, death_rune: 1 } },
  { id: 'earth_blast', name: 'Earth Blast', level: 53, icon: '⛰️', el: 'earth', max: 38, xp: 31.5, runes: { air_rune: 3, earth_rune: 4, death_rune: 1 } },
  { id: 'fire_blast', name: 'Fire Blast', level: 59, icon: '☄️', el: 'fire', max: 42, xp: 34.5, runes: { air_rune: 4, fire_rune: 5, death_rune: 1 } },
  { id: 'wind_wave', name: 'Wind Wave', level: 62, icon: '🌪️', el: 'air', max: 46, xp: 36, runes: { air_rune: 5, death_rune: 2 } },
  { id: 'water_wave', name: 'Water Wave', level: 65, icon: '🌊', el: 'water', max: 50, xp: 37.5, runes: { air_rune: 5, water_rune: 7, death_rune: 2 } },
  { id: 'earth_wave', name: 'Earth Wave', level: 70, icon: '⛰️', el: 'earth', max: 54, xp: 40, runes: { air_rune: 5, earth_rune: 7, death_rune: 2 } },
  { id: 'fire_wave', name: 'Fire Wave', level: 75, icon: '🔥', el: 'fire', max: 58, xp: 42.5, runes: { air_rune: 5, fire_rune: 7, death_rune: 2 } },
]);

// ---------------------------------------------------------------------------
// ARMOUR SETS (buyable)
// ---------------------------------------------------------------------------
const piece = (id, name, slot, value, req, bonus, color, shape, extra = {}) => defItem(id, Object.assign({ name, value, type: 'armour', slot, req, bonus, icon: { shape, color }, color3d: color, examine: extra.examine || name + '.' }, extra));
// Studded leather (early ranged)
piece('studded_body', 'Studded body', 'body', 220, { defence: 5, ranged: 10 }, { def: 14, rng: 6 }, '#6a4a2a', 'body', { trim3d: '#b8b8c0' });
piece('studded_chaps', 'Studded chaps', 'legs', 140, { defence: 5, ranged: 10 }, { def: 9, rng: 4 }, '#6a4a2a', 'legs');
piece('studded_cowl', 'Studded cowl', 'head', 90, { defence: 5, ranged: 10 }, { def: 5, rng: 3 }, '#6a4a2a', 'coif', { hood: '#6a4a2a' });
// Drakescale (high ranged)
piece('drakescale_coif', 'Drakescale coif', 'head', 9000, { defence: 40, ranged: 50 }, { def: 12, rng: 10 }, '#b8442a', 'coif', { hood: '#b8442a' });
piece('drakescale_body', 'Drakescale body', 'body', 32000, { defence: 40, ranged: 50 }, { def: 40, rng: 22 }, '#b8442a', 'body', { trim3d: '#ffd0a0' });
piece('drakescale_chaps', 'Drakescale chaps', 'legs', 22000, { defence: 40, ranged: 50 }, { def: 28, rng: 16 }, '#a83a22', 'legs');
piece('drakescale_boots', 'Drakescale boots', 'boots', 6000, { defence: 40, ranged: 50 }, { def: 7, rng: 5 }, '#8a2a18', 'boots');
// Mystic robes (magic)
piece('mystic_hat', 'Mystic hat', 'head', 7000, { defence: 20, magic: 40 }, { def: 6, mag: 8 }, '#4a6ae0', 'hat');
piece('mystic_top', 'Mystic robe top', 'body', 24000, { defence: 20, magic: 40 }, { def: 18, mag: 20 }, '#4a6ae0', 'robe', { trim3d: '#d8e0ff' });
piece('mystic_bottom', 'Mystic robe bottom', 'legs', 17000, { defence: 20, magic: 40 }, { def: 13, mag: 14 }, '#3a54c0', 'legs');
piece('mystic_boots', 'Mystic boots', 'boots', 4500, { defence: 20, magic: 40 }, { def: 4, mag: 5 }, '#2a3a90', 'boots');

// ---------------------------------------------------------------------------
// SKILLING OUTFITS: cosmetic sets found at random while you train (and via quests). Untradeable and nearly worthless to shops,
// like old-school skilling outfits: they used to be worth 8,000 each and could be found again after selling (free money).
// ---------------------------------------------------------------------------
const OUTFITS = {
  woodcutting: { name: "Lumberjack", color: '#c8402a', trim: '#f0d8a0', pieces: [['hat', 'hat', 'head'], ['top', 'body', 'body'], ['legs', 'legs', 'legs'], ['boots', 'boots', 'boots']] },
  mining: { name: "Prospector", color: '#d8a838', trim: '#6a6a70', pieces: [['helmet', 'helm', 'head'], ['jacket', 'body', 'body'], ['legs', 'legs', 'legs'], ['boots', 'boots', 'boots']] },
  fishing: { name: "Angler", color: '#2a8aa8', trim: '#e8f0f0', pieces: [['hat', 'hat', 'head'], ['top', 'body', 'body'], ['waders', 'legs', 'legs'], ['boots', 'boots', 'boots']] },
  cooking: { name: "Chef", color: '#f0f0f0', trim: '#c04040', pieces: [['hat', 'hat', 'head'], ['top', 'body', 'body'], ['legs', 'legs', 'legs'], ['shoes', 'boots', 'boots']] },
};
const OUTFIT_PIECES = {};
const OUTFIT_BOOST = { head: 0.4, body: 0.8, legs: 0.6, boots: 0.2 };   // % bonus XP per piece, like old-school skilling outfits; +0.5% more for the full set
for (const [skill, o] of Object.entries(OUTFITS)) {
  OUTFIT_PIECES[skill] = [];
  for (const [pn, shape, slot] of o.pieces) {
    const id = `${o.name.toLowerCase()}_${pn}`;
    const boost = OUTFIT_BOOST[slot];
    defItem(id, { name: `${o.name} ${pn}`, value: 60, untradeable: true, type: 'armour', slot, bonus: { def: slot === 'body' ? 4 : slot === 'legs' ? 3 : 2 }, xpBoost: { skill, pct: boost }, icon: { shape, color: o.color }, color3d: o.color, trim3d: o.trim, examine: `Part of the ${o.name.toLowerCase()} outfit: +${boost}% ${skill} XP while worn (the whole set gives +2.5%). Found while training ${skill}.` });
    OUTFIT_PIECES[skill].push(id);
  }
}
/** The XP multiplier for a skill from the outfit pieces you are wearing (1 when none). */
export function outfitXpMult(skill) {
  const set = OUTFIT_PIECES[skill]; if (!set) return 1;
  const worn = set.filter((id) => Object.values(G.equipment || {}).some((e) => e && e.id === id));
  if (!worn.length) return 1;
  const pct = worn.reduce((a, id) => a + ITEMS[id].xpBoost.pct, 0) + (worn.length === set.length ? 0.5 : 0);
  return 1 + pct / 100;
}
G.xpBonus = outfitXpMult;
export { OUTFITS, OUTFIT_PIECES };
// Farmer's and Chef's quest rewards use the same pieces
defItem('farmer_hat', { name: "Farmer's hat", value: 60, untradeable: true, type: 'armour', slot: 'head', bonus: { def: 2 }, icon: { shape: 'hat', color: '#e0c060' }, color3d: '#e0c060', examine: 'A wide straw hat. A gift from Farmer Giles.' });
Bus.on('skillSuccess', (skill) => {
  const set = OUTFIT_PIECES[skill];
  if (!set || !rollDrop('outfit', skill, 1 / 380)) return;
  const owned = (id) => hasItem(id) || Object.values(G.equipment || {}).some((e) => e && e.id === id) || (G.bank || []).some((s) => s.id === id);
  const missing = set.filter((id) => !owned(id));
  if (!missing.length) return;
  const id = missing[Math.floor(Math.random() * missing.length)];
  if (addItem(id, 1)) {
    log(`You have found a piece of the ${OUTFITS[skill].name.toLowerCase()} outfit: ${ITEMS[id].name}!`, { color: '#ff9cf0' });
    popText(`Found: ${ITEMS[id].name}!`);
  }
});

// ---------------------------------------------------------------------------
// NEW MONSTERS
// ---------------------------------------------------------------------------
Object.assign(ENEMY_DEFS, {
  sand_scarab: { name: 'Sand scarab', level: 28, hp: 70, att: 28, str: 26, def: 24, atkB: 8, defB: 20, maxHit: 12, speed: 4, aggro: 5, aggroCb: 60, respawn: 22, model: 'scorpion', color: '#d0a840', scale: 0.6, wander: 5, examine: 'A glittering beetle. Its shell is worth a few coins.',
    drops: { always: [], table: [['coins', 15, 60, 0.6], ['gold_ore', 1, 1, 0.12], ['earth_rune', 6, 14, 0.2]] } },
  frost_imp: { name: 'Frost imp', level: 30, hp: 60, att: 22, str: 20, def: 24, atkB: 4, defB: 10, maxHit: 14, speed: 4, aggro: 6, aggroCb: 60, respawn: 22, wander: 5, range: 6, magic: true, projColor: 0x9ad8ff, examine: 'A tiny, spiteful ice spirit.',
    look: { skin: '#9ad8ff', tunic: '#5a8ac8', legs: '#3a5a98', hair: null, scale: 0.7 }, gear: { head: 'wizard_hat' },
    drops: { always: [], table: [['water_rune', 8, 20, 0.4], ['air_rune', 8, 20, 0.3], ['coins', 20, 70, 0.5], ['death_rune', 1, 2, 0.04]] } },
  ogre: { name: 'Ogre', level: 34, hp: 125, att: 34, str: 36, def: 30, atkB: 8, defB: 8, maxHit: 19, speed: 6, aggro: 0, respawn: 35, wander: 4, examine: 'Big, dim and fond of clubs.',
    look: { skin: '#8a9a5a', tunic: '#6a4a2a', legs: '#4a3a1a', hair: '#2a2a1a', scale: 1.75 }, gear: { weapon: 'bronze_mace' },
    drops: { always: [['big_bones', 1]], table: [['coins', 40, 180, 0.7], ['steel_battleaxe', 1, 1, 0.03], ['mithril_mace', 1, 1, 0.02], ['gold_ore', 1, 1, 0.1], ['iron_bar', 1, 2, 0.12]] } },
  ghoul: { name: 'Ghoul', level: 38, hp: 110, att: 34, str: 32, def: 30, atkB: 8, defB: 10, maxHit: 15, speed: 4, aggro: 6, aggroCb: 80, respawn: 30, wander: 4, examine: 'It hungers.',
    look: { skin: '#a0b090', tunic: '#4a4a40', legs: '#2a2a28', hair: null, scale: 1.05 }, gear: {},
    drops: { always: [['bones', 1]], table: [['coins', 30, 110, 0.6], ['mithril_dagger', 1, 1, 0.03], ['chaos_rune', 4, 10, 0.15], ['death_rune', 1, 3, 0.05]] } },
  swamp_witch: { name: 'Swamp witch', level: 44, hp: 95, att: 30, str: 24, def: 30, atkB: 4, defB: 6, maxHit: 24, speed: 5, aggro: 7, aggroCb: 90, respawn: 30, wander: 4, range: 7, magic: true, projColor: 0x60e060, examine: 'Her cauldron is never empty.',
    look: { skin: '#9ac080', tunic: '#2a1a3a', legs: '#2a1a3a', hair: '#1a1a1a' }, gear: { head: 'wizard_hat', body: 'wizard_robe', legs: 'wizard_skirt' },
    drops: { always: [['bones', 1]], table: [['coins', 40, 150, 0.6], ['death_rune', 2, 5, 0.12], ['chaos_rune', 5, 15, 0.2], ['adept_wand', 1, 1, 0.012]] } },
});

// ---------------------------------------------------------------------------
// BOSSES (each with unique weapons and armour)
// ---------------------------------------------------------------------------
// Old Gnarl — Glimmerwood
defItem('gnarlwood_bow', { name: 'Gnarlwood bow', value: 55000, type: 'weapon', slot: 'weapon', twoHanded: true, style: 'ranged', speed: 4, range: 10, req: { ranged: 60 }, bonus: { rng: 78 }, icon: { shape: 'longbow', color: '#5a7a2a' }, examine: 'It grows leaves in spring.' });
piece('gnarl_hood', 'Gnarl hood', 'head', 24000, { defence: 50, ranged: 50 }, { def: 14, rng: 12 }, '#4a7a2a', 'coif', { hood: '#6aa83a' });
piece('gnarl_tunic', 'Gnarl tunic', 'body', 40000, { defence: 50, ranged: 50 }, { def: 44, rng: 26 }, '#4a7a2a', 'body', { trim3d: '#a0d060' });
piece('gnarl_leggings', 'Gnarl leggings', 'legs', 30000, { defence: 50, ranged: 50 }, { def: 32, rng: 18 }, '#3a6a22', 'legs');
// Morwen the Bog Hag — Bogwater
defItem('hag_staff', { name: "Hag's staff", value: 62000, type: 'weapon', slot: 'weapon', style: 'magic', speed: 5, range: 8.5, element: null, req: { magic: 55 }, bonus: { mag: 44, magDmg: 14, atk: 6, str: 8 }, icon: { shape: 'staff', color: '#70e070' }, examine: 'A twisted bog-oak staff that drips with green light.' });
piece('witch_hat', "Witch's hat", 'head', 26000, { defence: 40, magic: 55 }, { def: 10, mag: 14 }, '#2a1a4a', 'hat');
piece('witch_robe', "Witch's robe", 'body', 42000, { defence: 40, magic: 55 }, { def: 30, mag: 30 }, '#2a1a4a', 'robe', { trim3d: '#70e070' });
piece('witch_skirt', "Witch's skirt", 'legs', 32000, { defence: 40, magic: 55 }, { def: 22, mag: 22 }, '#2a1a4a', 'legs');
// Pharaoh Amunhotep — Sandreach ziggurat
defItem('sun_scimitar', { name: 'Sun scimitar', value: 90000, type: 'weapon', slot: 'weapon', style: 'melee', speed: 4, range: 1.8, req: { attack: 65 }, bonus: { atk: 88, str: 80 }, icon: { shape: 'sword', color: '#ffd24a' }, examine: 'It blazes like the desert sun.' });
piece('pharaoh_crown', "Pharaoh's crown", 'head', 40000, { defence: 65 }, { def: 26, str: 4, pray: 2 }, '#d4af37', 'helm', { crown: '#ffd24a' });
piece('pharaoh_chest', "Pharaoh's chestplate", 'body', 64000, { defence: 65 }, { def: 84, str: 4, mag: -4 }, '#d4af37', 'body', { trim3d: '#2a4aa0' });
piece('pharaoh_skirt', "Pharaoh's skirt", 'legs', 48000, { defence: 65 }, { def: 54 }, '#2a4aa0', 'legs');
defItem('scarab_charm', { name: 'Scarab charm', value: 30000, type: 'armour', slot: 'neck', bonus: { str: 10, pray: 3 }, icon: { shape: 'amulet', color: '#40d0b0' }, examine: 'A golden beetle on a chain.' });
// Gravel King — Deep Mine
defItem('gravel_hammer', { name: 'Gravel hammer', value: 80000, type: 'weapon', slot: 'weapon', twoHanded: true, style: 'melee', speed: 6, range: 2.0, req: { attack: 60 }, bonus: { atk: 70, str: 130 }, icon: { shape: 'sword', color: '#8a8478', variant: 'mace' }, examine: 'It could flatten a boulder. It has.' });
piece('delver_helm', "Delver's helm", 'head', 30000, { defence: 55, mining: 50 }, { def: 22 }, '#8a8478', 'helm', { trim3d: '#ffb050' });
piece('delver_body', "Delver's chestplate", 'body', 52000, { defence: 55, mining: 50 }, { def: 72 }, '#8a8478', 'body', { trim3d: '#ffb050' });
piece('delver_legs', "Delver's legs", 'legs', 38000, { defence: 55, mining: 50 }, { def: 46 }, '#76706a', 'legs');

const bossLook = (skin, tunic, legs, hair, scale) => ({ skin, tunic, legs, hair, scale });
Object.assign(ENEMY_DEFS, {
  old_gnarl: { name: 'Old Gnarl', level: 58, hp: 520, att: 110, str: 80, def: 55, atkB: 65, defB: 25, maxHit: 44, speed: 5, aggro: 9, aggroCb: 300, respawn: 150, wander: 3, boss: true, examine: 'An ancient tree that learned to walk.',
    look: bossLook('#6a4a2a', '#3a5a22', '#4a3a1a', '#4a8a2a', 2.3), gear: {},
    drops: { always: [['big_bones', 1]], table: [['dragon_axe', 1, 1, 0.02], ['elder_logs', 3, 8, 0.6], ['yew_logs', 10, 25, 0.8], ['coins', 2000, 6000, 1], ['gnarlwood_bow', 1, 1, 0.07], ['gnarl_hood', 1, 1, 0.1], ['gnarl_tunic', 1, 1, 0.1], ['gnarl_leggings', 1, 1, 0.1], ['death_rune', 5, 15, 0.3]] } },
  morwen: { name: 'Morwen the Bog Hag', level: 66, hp: 750, att: 102, str: 60, def: 50, atkB: 55, defB: 30, maxHit: 48, speed: 4, aggro: 10, aggroCb: 300, respawn: 160, wander: 3, boss: true, range: 8, magic: true, projColor: 0x60ff60, examine: 'She has outlived three swamps.',
    look: bossLook('#8ab070', '#1a0a30', '#1a0a30', '#c0c0c0', 1.7), gear: { head: 'wizard_hat', body: 'wizard_robe', legs: 'wizard_skirt' },
    drops: { always: [['big_bones', 1]], table: [['death_rune', 20, 60, 0.9], ['coins', 3000, 8000, 1], ['hag_staff', 1, 1, 0.06], ['witch_hat', 1, 1, 0.1], ['witch_robe', 1, 1, 0.1], ['witch_skirt', 1, 1, 0.1], ['master_wand', 1, 1, 0.02]] } },
  amunhotep: { name: 'Pharaoh Amunhotep', level: 78, hp: 800, att: 105, str: 90, def: 70, atkB: 60, defB: 40, maxHit: 54, speed: 5, aggro: 10, aggroCb: 300, respawn: 180, wander: 3, boss: true, examine: 'Three thousand years dead, and unhappy about visitors.',
    look: bossLook('#c8a060', '#d4af37', '#2a4aa0', null, 2.0), gear: { weapon: 'adamant_spear', shield: 'adamant_kiteshield' },
    drops: { always: [['ancient_bones', 1]], table: [['dragon_pickaxe', 1, 1, 0.02], ['coins', 5000, 15000, 1], ['sun_scimitar', 1, 1, 0.06], ['pharaoh_crown', 1, 1, 0.1], ['pharaoh_chest', 1, 1, 0.1], ['pharaoh_skirt', 1, 1, 0.1], ['scarab_charm', 1, 1, 0.08], ['death_rune', 20, 50, 0.5], ['rune_bar', 1, 1, 0.1]] } },
  gravel_king: { name: 'The Gravel King', level: 62, hp: 640, att: 64, str: 66, def: 70, atkB: 20, defB: 50, maxHit: 38, speed: 6, aggro: 5, aggroCb: 300, respawn: 170, wander: 2, boss: true, examine: 'Stone given a very bad temper.',
    look: bossLook('#8a8478', '#6a645c', '#5a554e', null, 2.4), gear: { weapon: 'mithril_mace' },
    drops: { always: [['big_bones', 1]], table: [['dragon_axe', 1, 1, 0.02], ['runite_ore', 1, 3, 0.5], ['adamant_ore', 3, 8, 0.8], ['coal', 20, 50, 1], ['coins', 4000, 9000, 1], ['gravel_hammer', 1, 1, 0.06], ['delver_helm', 1, 1, 0.1], ['delver_body', 1, 1, 0.1], ['delver_legs', 1, 1, 0.1]] } },
});
for (const [type, x, z, label] of [['old_gnarl', 372, -22, "Old Gnarl's Grove"], ['morwen', -428, 142, "Morwen's Hollow"], ['amunhotep', 131, 672, "Pharaoh's Tomb"], ['gravel_king', -14, 742, null]]) {
  ENEMY_SPAWNS.push({ type, x, z });
  if (label) MAP_LABELS.push({ name: label, x, z: z - 8, t: 'danger', min: 0.8 });
}

// ---------------------------------------------------------------------------
// SHOPS: where to buy the ordinary new gear
// ---------------------------------------------------------------------------
const tiers = ['bronze', 'iron', 'steel', 'mithril'];
SHOPS.armoury.stock.push(...tiers.flatMap((t) => [`${t}_dagger`, `${t}_mace`, `${t}_spear`, `${t}_battleaxe`]), 'steel_greatsword', 'mithril_greatsword', 'studded_body', 'studded_chaps', 'studded_cowl');
SHOPS.general.stock.push('oak_crossbow', 'bronze_bolt', 'iron_bolt', 'apprentice_wand');
SHOPS.frontier.stock.push('steel_crossbow', 'steel_bolt', 'mithril_bolt', 'mithril_spear', 'mithril_battleaxe', 'adept_wand');
// (audit: these could not be got anywhere) higher crossbows, bolts and the Drakescale set
SHOPS.frontier.stock.push('mithril_crossbow', 'adamant_crossbow', 'adamant_bolt', 'drakescale_coif', 'drakescale_body', 'drakescale_chaps', 'drakescale_boots');
for (const [mon, list] of [['ice_troll', [['rune_bolt', 10, 30, 0.12], ['rune_crossbow', 1, 1, 0.015]]], ['crystal_golem', [['rune_bolt', 15, 40, 0.15], ['rune_crossbow', 1, 1, 0.02]]], ['fire_elemental', [['rune_bolt', 20, 50, 0.18], ['rune_crossbow', 1, 1, 0.025]]]])
  if (ENEMY_DEFS[mon] && ENEMY_DEFS[mon].drops) (ENEMY_DEFS[mon].drops.table = ENEMY_DEFS[mon].drops.table || []).push(...list);
SHOPS.magic.stock.push('apprentice_wand', 'adept_wand', 'battlestaff', 'death_rune', 'mystic_hat', 'mystic_top', 'mystic_bottom', 'mystic_boots');

// ---------------------------------------------------------------------------
// STACKABLE SCROLL BOXES (clue scrolls that never fill your backpack)
// ---------------------------------------------------------------------------
[['easy', 'Easy', '#9ad08a'], ['medium', 'Medium', '#7ab0ff'], ['hard', 'Hard', '#d890ff']].forEach(([tier, name, color]) => defItem(`scroll_box_${tier}`, {
  name: `${name} scroll box`, value: tier === 'easy' ? 400 : tier === 'medium' ? 2000 : 9000, stack: true, type: 'misc', box: tier, icon: { shape: 'chest', color },
  examine: `A treasure box. Stacks, so you can keep hunting and open them whenever you like. (${name} rewards)`,
}));
// treasure cosmetics
defItem('jester_cap', { name: 'Jester cap', value: 6000, type: 'armour', slot: 'head', bonus: { def: 1 }, icon: { shape: 'hat', color: '#d84a8a' }, color3d: '#d84a8a', examine: 'Jingly.' });
defItem('explorer_cape', { name: "Explorer's cape", value: 15000, type: 'armour', slot: 'cape', bonus: { def: 4 }, icon: { shape: 'cape', color: '#3aa0a8' }, color3d: '#3aa0a8', examine: 'For those who go everywhere.' });
defItem('gilded_boots', { name: 'Gilded boots', value: 22000, type: 'armour', slot: 'boots', bonus: { def: 6 }, icon: { shape: 'boots', color: '#f0c419' }, color3d: '#f0c419', examine: 'Too shiny to wear in the mud. You will anyway.' });
defItem('treasure_crown', { name: 'Treasure crown', value: 60000, type: 'armour', slot: 'head', bonus: { def: 8, mag: 2 }, crown: '#ffd24a', icon: { shape: 'helm', color: '#ffd24a' }, color3d: '#ffd24a', examine: 'Awarded for outstanding treasure hunting.' });
defItem('trail_cape', { name: 'Trailblazer cape', value: 90000, type: 'armour', slot: 'cape', bonus: { def: 10, str: 4 }, icon: { shape: 'cape', color: '#c060ff' }, color3d: '#c060ff', examine: 'The mark of a true trailblazer.' });
const BOX = {
  easy: { coins: [150, 1200], loot: [['air_rune', 40, 100], ['bronze_arrow', 50, 150], ['oak_logs', 8, 14], ['copper_ore', 5, 10], ['shrimp', 3, 6], ['feather', 30, 80]], rare: ['jester_cap'] },
  medium: { coins: [1200, 6000], loot: [['fire_rune', 40, 100], ['iron_arrow', 60, 150], ['iron_bar', 3, 8], ['trout', 5, 10], ['willow_logs', 8, 14], ['coal', 8, 16]], rare: ['explorer_cape', 'gilded_boots'] },
  hard: { coins: [6000, 30000], loot: [['death_rune', 10, 30], ['rune_arrow', 40, 100], ['mithril_bar', 3, 6], ['shark', 3, 6], ['yew_logs', 8, 14], ['gold_bar', 2, 5]], rare: ['treasure_crown', 'trail_cape', 'gilded_boots'] },
};
export function openBoxOnce(tier) {
  const t = BOX[tier], rewards = [];
  const coins = Math.round(t.coins[0] + Math.random() * (t.coins[1] - t.coins[0]));
  rewards.push(['coins', coins]);
  for (const [id, a, b] of [...t.loot].sort(() => Math.random() - 0.5).slice(0, 2)) if (ITEMS[id]) rewards.push([id, a + Math.floor(Math.random() * (b - a + 1))]);
  if (rollDrop('box', tier, 0.035)) { const id = t.rare[Math.floor(Math.random() * t.rare.length)]; rewards.push([id, 1]); }
  return rewards;
}
Bus.on('openBox', (slot, all) => {
  const s = G.inventory[slot];
  if (!s || !ITEMS[s.id].box) return;
  const tier = ITEMS[s.id].box, n = all ? s.qty : 1, got = new Map();
  for (let i = 0; i < n; i++) for (const [id, q] of openBoxOnce(tier)) got.set(id, (got.get(id) || 0) + q);
  s.qty -= n; if (s.qty <= 0) G.inventory[slot] = null;
  for (const [id, q] of got) if (!addItem(id, q)) spawnGroundItem(id, q, G.player.pos.x, G.player.pos.z, { owner: 'me' });
  Bus.emit('inventory');
  const rare = [...got.keys()].find((id) => BOX[tier].rare.includes(id));
  log(`You open ${n > 1 ? n + ' boxes' : 'the box'}: ${[...got].map(([id, q]) => (q > 1 ? q + ' x ' : '') + ITEMS[id].name).join(', ')}.`, { color: rare ? '#ff9cf0' : '#ffd24a' });
  popText(rare ? `Rare find: ${ITEMS[rare].name}!` : `You open ${n > 1 ? n + ' boxes' : 'a box'}.`);
});

// ---------------------------------------------------------------------------
// REINFORCED GEAR: every metal weapon / armour has a "+" version (about 15% stronger)
// ---------------------------------------------------------------------------
export const REINFORCE_BARS = { weapon: 2, head: 2, shield: 3, legs: 3, body: 4, boots: 1 };   // (boots were missing, so they could not be reinforced)
for (const [id, d] of Object.entries({ ...ITEMS })) {
  if (!d.metal || d.type === 'ammo' || d.type === 'tool' || !d.slot || !REINFORCE_BARS[d.slot] || id.endsWith('_plus')) continue;
  const bonus = {};
  for (const [k, v] of Object.entries(d.bonus || {})) bonus[k] = v > 0 ? Math.round(v * 1.15) + 1 : v;
  defItem(`${id}_plus`, Object.assign({}, d, { id: `${id}_plus`, name: `Reinforced ${d.name.toLowerCase()}`, value: d.value * 3, bonus, reinforced: true, base: id, examine: `${d.name} reinforced at the anvil. About 15% stronger.` }));
}

// ---------------------------------------------------------------------------
// UTILITY SPELLS (like the old-school standard spellbook): alchemy and teleports
// ---------------------------------------------------------------------------
import { openModal as _openModal, closeModal as _closeModal, removeItem as _removeItem, countItem as _countItem, getIcon as _getIcon } from './inventory.js';
import { addXp as _addXp, getLevel as _getLevel } from './skills.js';
import { isWalkable as _isWalkable } from './world.js';
import { Audio as _Audio } from './audio.js';
function alchemy(high) {
  return (sp, pay, missing) => {
    const build = (body) => {
      const seen = new Map();
      for (const s of G.inventory) if (s && s.id !== 'coins' && ITEMS[s.id] && !ITEMS[s.id].untradeable && (ITEMS[s.id].value || 0) > 0 && !s.id.endsWith('_rune')) seen.set(s.id, (seen.get(s.id) || 0) + s.qty);
      const rate = high ? 0.6 : 0.4;
      body.innerHTML = `<p class="small">${high ? 'High' : 'Low'} Level Alchemy turns an item into coins: <b>${Math.round(rate * 100)}%</b> of its value. Each cast uses ${high ? 5 : 3} fire runes and 1 nature rune (a fire staff saves the fire runes).</p>
        <div class="smith-grid">${[...seen].map(([id, n]) => `<button class="smith-item" data-id="${id}"><img src="${_getIcon(id)}" alt=""><span><span class="si-name">${ITEMS[id].name}${n > 1 ? ' ×' + n : ''}</span><br><span class="si-req">${Math.floor(ITEMS[id].value * rate)} gp</span></span></button>`).join('') || '<p class="muted small">Nothing in your pack is worth alching.</p>'}</div>`;
      body.querySelectorAll('[data-id]').forEach((el) => el.addEventListener('click', () => {
        const id = el.dataset.id, m = missing();
        if (m) { _Audio.error(); log(`You do not have enough ${m}.`, { color: '#ff6060' }); _closeModal(); return; }
        if (_countItem(id) < 1) return;
        pay(); _removeItem(id, 1); addItem('coins', Math.floor(ITEMS[id].value * rate)); _addXp('magic', high ? 65 : 31);
        if (G.fx && G.player) G.fx.burst(G.player.pos.x, G.player.pos.y + 1.4, G.player.pos.z, { count: 18, color: 0xffd24a, speed: 2, up: 2.5, life: 0.8, size: 0.18, gravity: 2 });
        G.player?.triggerAnim?.('cast'); _Audio.coin?.();
        log(`You turn the ${ITEMS[id].name.toLowerCase()} into ${Math.floor(ITEMS[id].value * rate)} coins.`, { color: '#ffd24a' });
        _openModal(sp.name, build, { cls: 'small' });
      }));
    };
    _openModal(sp.name, build, { cls: 'small' });
  };
}
function teleportTo(x, z, place) {
  return (sp, pay) => {
    const p = G.player; if (!p || p.dead || p.teleporting) return;
    if (G.time < (p.inCombatUntil || 0)) { log('You can\'t teleport during combat.', { color: '#ff6060' }); return; }
    pay(); _addXp('magic', sp.xpCast || 35);
    _Audio.teleport();
    if (G.fx) G.fx.burst(p.pos.x, p.pos.y + 1, p.pos.z, { count: 30, color: 0x9ad0ff, speed: 2.5, up: 3, life: 1, size: 0.22, gravity: 0 });
    log(`You cast ${sp.name}...`, { color: '#9fe0ff' });
    setTimeout(() => { let tx = x, tz = z; for (let r = 0; r < 8 && !_isWalkable(tx, tz); r++) tx += 0.8; p.teleport(tx, tz); if (G.fx) G.fx.levelUp?.(p.pos); log(`You arrive in ${place}.`, { color: '#9fe0ff' }); }, 1600);
  };
}
registerSpells([
  { id: 'low_alch', name: 'Low Level Alchemy', level: 21, icon: '🪙', runes: { fire_rune: 3, nature_rune: 1 }, utility: alchemy(false) },
  { id: 'lumhaven_tele', name: 'Lumhaven Teleport', level: 25, icon: '🏰', runes: { air_rune: 3, fire_rune: 1, law_rune: 1 }, xpCast: 35, utility: teleportTo(0, 36, 'Lumhaven') },
  { id: 'highmarch_tele', name: 'Highmarch Teleport', level: 37, icon: '🏛️', runes: { air_rune: 3, water_rune: 1, law_rune: 1 }, xpCast: 48, utility: teleportTo(430, 432, 'Highmarch') },
  { id: 'high_alch', name: 'High Level Alchemy', level: 55, icon: '💰', runes: { fire_rune: 5, nature_rune: 1 }, utility: alchemy(true) },
]);
