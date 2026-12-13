// ============================================================================
// PureScape — inventory.js
// Item database, procedural item icons, 28-slot inventory, worn equipment,
// 100-slot bank, shops, dialogue engine, quests and generic UI widgets.
// ============================================================================
import { G, Bus, $, log, popText, escapeHtml, formatNum, clamp } from './config.js';
import { Audio } from './audio.js';
import { addXp, getLevel, SKILL_BY_ID } from './skills.js';
import { spawnGroundItem } from './combat.js';
import { priceLine } from './purelite.js';
import { noteItem } from './slayer.js';

// ============================================================================
// ITEM DATABASE
// ============================================================================
export const ITEMS = {};
export function defItem(id, o) { def(id, o); }
function def(id, o) {
  ITEMS[id] = Object.assign({ id, name: id, value: 1, stack: false, type: 'misc', bonus: {}, req: {}, icon: { shape: 'misc', color: '#999' } }, o);
}

export const METALS = [
  { id: 'bronze', name: 'Bronze', color: '#b0703a', lvl: 1, wc: 1, val: 1 },
  { id: 'iron', name: 'Iron', color: '#74747b', lvl: 1, wc: 1, val: 3.5 },
  { id: 'steel', name: 'Steel', color: '#aeb8c2', lvl: 5, wc: 6, val: 12.5 },
  { id: 'mithril', name: 'Mithril', color: '#4256b8', lvl: 20, wc: 21, val: 32.5 },
  { id: 'adamant', name: 'Adamant', color: '#2f7a44', lvl: 30, wc: 31, val: 80 },
  { id: 'rune', name: 'Rune', color: '#39aec4', lvl: 40, wc: 41, val: 800 },
];
const SW = { atk: [7, 10, 16, 23, 33, 48], str: [6, 9, 14, 21, 30, 45] };
const ARM = { head: [3, 5, 7, 10, 14, 20], body: [15, 21, 32, 46, 65, 82], legs: [8, 11, 17, 24, 33, 51], shield: [7, 10, 15, 22, 31, 44], boots: [2, 3, 4, 6, 8, 11] };
const ARROW_STR = [7, 10, 16, 22, 31, 49];

def('coins', { name: 'Coins', stack: true, value: 1, type: 'currency', icon: { shape: 'coins', color: '#e8c33a' }, examine: 'Lovely money!' });


METALS.forEach((m, t) => {
  const v = m.val;
  def(`${m.id}_sword`, {
    name: `${m.name} sword`, value: Math.round(26 * v), type: 'weapon', slot: 'weapon', style: 'melee', speed: 4, range: 1.7,
    req: { attack: m.lvl }, bonus: { atk: SW.atk[t], str: SW.str[t] }, metal: m.id,
    icon: { shape: 'sword', color: m.color }, examine: `A razor-sharp ${m.name.toLowerCase()} sword.`,
  });
  def(`${m.id}_axe`, {
    name: `${m.name} axe`, value: Math.round(16 * v), type: 'tool', tool: { kind: 'axe', power: t + 1, req: { woodcutting: m.wc } }, metal: m.id,
    icon: { shape: 'axe', color: m.color }, examine: `A woodcutter's axe made of ${m.name.toLowerCase()}.`,
  });
  def(`${m.id}_pickaxe`, {
    name: `${m.name} pickaxe`, value: t === 0 ? 1 : Math.round(40 * v), type: 'tool', tool: { kind: 'pickaxe', power: t + 1, req: { mining: m.wc } }, metal: m.id,
    icon: { shape: 'pickaxe', color: m.color }, examine: `Used for mining. Made of ${m.name.toLowerCase()}.`,
  });
  def(`${m.id}_med_helm`, {
    name: `${m.name} med helm`, value: Math.round(24 * v), type: 'armour', slot: 'head', req: { defence: m.lvl }, bonus: { def: ARM.head[t] }, metal: m.id,
    icon: { shape: 'helm', color: m.color }, examine: `A medium sized ${m.name.toLowerCase()} helmet.`,
  });
  def(`${m.id}_boots`, {
    name: `${m.name} boots`, value: Math.round(18 * v), type: 'armour', slot: 'boots', req: { defence: m.lvl }, bonus: { def: ARM.boots[t] }, metal: m.id,
    icon: { shape: 'boots', color: m.color }, color3d: m.color, examine: `Sturdy ${m.name.toLowerCase()} boots.`,
  });
  def(`${m.id}_platebody`, {
    name: `${m.name} platebody`, value: Math.round(160 * v), type: 'armour', slot: 'body', req: { defence: m.lvl }, bonus: { def: ARM.body[t], mag: -6, rng: -3 }, metal: m.id,
    icon: { shape: 'body', color: m.color }, examine: `Provides excellent protection.`,
  });
  def(`${m.id}_platelegs`, {
    name: `${m.name} platelegs`, value: Math.round(80 * v), type: 'armour', slot: 'legs', req: { defence: m.lvl }, bonus: { def: ARM.legs[t], mag: -4 }, metal: m.id,
    icon: { shape: 'legs', color: m.color }, examine: `Big, heavy, ${m.name.toLowerCase()} legs.`,
  });
  def(`${m.id}_kiteshield`, {
    name: `${m.name} kiteshield`, value: Math.round(68 * v), type: 'armour', slot: 'shield', req: { defence: m.lvl }, bonus: { def: ARM.shield[t], mag: -2 }, metal: m.id,
    icon: { shape: 'shield', color: m.color }, examine: `A large ${m.name.toLowerCase()} shield.`,
  });
  def(`${m.id}_arrow`, {
    name: `${m.name} arrow`, value: Math.min(160, Math.max(1, Math.round(1 * v))),   // (rune was 800 each, ten times adamant: one drop of arrows sold for thousands)
    stack: true, type: 'ammo', slot: 'ammo', bonus: { rngStr: ARROW_STR[t] }, metal: m.id,
    icon: { shape: 'arrow', color: m.color }, examine: `Arrows with ${m.name.toLowerCase()} heads.`,
  });
  if (m.id !== 'rune') {
    def(`${m.id}_bar`, { name: `${m.name} bar`, value: Math.round(8 * v), type: 'resource', icon: { shape: 'bar', color: m.color }, examine: `It's a bar of ${m.name.toLowerCase()}.` });
  }
});

def('smouldering_stone', { name: 'Smouldering stone', value: 120000, type: 'misc', icon: { shape: 'rune', color: '#ff7a1a', glyph: 'S' }, examine: 'A hot stone that glows from within. Combine it with a dragon axe (85 Firemaking) or a dragon pickaxe (85 Smithing).' });
def('crystal_tool_seed', { name: 'Crystal tool seed', value: 200000, type: 'misc', icon: { shape: 'rune', color: '#9fe8ff', glyph: 'C' }, examine: 'An elven crystal seed. At the singing bowl it can grow into a crystal axe or pickaxe, with a dragon tool and 120 crystal shards.' });
def('crystal_shard', { name: 'Crystal shard', stack: true, value: 150, type: 'misc', icon: { shape: 'rune', color: '#c8f4ff', glyph: 's' }, examine: 'A shard of elven crystal. Crystal golems shed them.' });
def('felling_axe_handle', { name: 'Felling axe handle', value: 40, type: 'misc', icon: { shape: 'bait', color: '#8a5a30' }, examine: 'A long handle for a felling axe. Attach it to an axe (you need a hammer).' });
def('forester_ration', { name: "Forester's ration", stack: true, value: 30, type: 'misc', icon: { shape: 'bread', color: '#c8a050' }, examine: 'A hearty ration. A felling axe eats one every 25 logs and gives 10% more Woodcutting experience while you have one.' });
// ---- the great tools: dragon, infernal and crystal axes and pickaxes (rare drops from the world's bosses) ----
[['dragon', 'Dragon', '#c8302a', 7, 61, 60000, {}, {}], ['infernal', 'Infernal', '#ff7a1a', 8, 61, 150000, { firemaking: 85 }, { smithing: 85 }], ['crystal', 'Crystal', '#9fe8ff', 9, 71, 250000, {}, {}]].forEach(([id, nm, col, power, lvl, val, axeExtra, pickExtra]) => {
  def(`${id}_axe`, { name: `${nm} axe`, value: val, type: 'tool', tool: { kind: 'axe', power, spec: true, infernal: id === 'infernal', req: { woodcutting: lvl, ...axeExtra } }, icon: { shape: 'axe', color: col }, examine: id === 'infernal' ? 'An axe of fire: it burns a third of the logs it cuts, for Firemaking experience. Has a special attack.' : `A ${id} axe${id === 'crystal' ? ': the fastest there is' : ''}. Has a special attack.` });
  def(`${id}_pickaxe`, { name: `${nm} pickaxe`, value: val, type: 'tool', tool: { kind: 'pickaxe', power, spec: true, infernal: id === 'infernal', req: { mining: lvl, ...pickExtra } }, icon: { shape: 'pickaxe', color: col }, examine: id === 'infernal' ? 'A pickaxe of fire: it smelts a third of the ore it mines straight into bars, for Smithing experience. Has a special attack.' : `A ${id} pickaxe${id === 'crystal' ? ': the fastest there is' : ''}. Has a special attack.` });
});

// felling axes: any axe with a felling handle attached gives +10% Woodcutting experience while you carry forester's rations
for (const id of Object.keys(ITEMS)) {
  const d = ITEMS[id];
  if (d.tool && d.tool.kind === 'axe' && !d.tool.felling) def(`${id.replace('_axe', '')}_felling_axe`, { name: `${d.name.replace(' axe', '')} felling axe`, value: Math.round(d.value * 1.5) + 400, type: 'tool', tool: { ...d.tool, felling: true }, icon: { shape: 'axe', color: d.icon.color, big: true }, examine: `${d.name} fitted with a long felling handle: +10% Woodcutting experience while you carry forester's rations.` });
}
def('rune_bar', { name: 'Rune bar', value: 5000, type: 'resource', icon: { shape: 'bar', color: '#39aec4' }, examine: 'A bar of shimmering runite.' });
def('gold_bar', { name: 'Gold bar', value: 300, type: 'resource', icon: { shape: 'bar', color: '#f0c419' }, examine: 'It\'s a bar of gold. Shiny!' });

// Ores
[['copper_ore', 'Copper ore', '#c4703a', 3], ['tin_ore', 'Tin ore', '#b9b4a6', 3], ['iron_ore', 'Iron ore', '#8b4a3a', 17], ['coal', 'Coal', '#2b2b2b', 45],
  ['gold_ore', 'Gold ore', '#e6c13a', 150], ['mithril_ore', 'Mithril ore', '#4459c0', 162], ['adamant_ore', 'Adamantite ore', '#3c8a52', 400], ['runite_ore', 'Runite ore', '#39d0e0', 3200]]
  .forEach(([id, name, color, value]) => def(id, { name, value, type: 'resource', icon: { shape: 'ore', color }, examine: `This needs refining.` }));

// Logs
[['logs', 'Logs', '#8a5a2b', 5], ['oak_logs', 'Oak logs', '#a8783e', 20], ['willow_logs', 'Willow logs', '#8a8a4a', 40],
  ['maple_logs', 'Maple logs', '#b0602a', 80], ['yew_logs', 'Yew logs', '#6b3a1a', 160], ['elder_logs', 'Elder logs', '#5aa0a0', 900]]
  .forEach(([id, name, color, value]) => def(id, { name, value, type: 'resource', icon: { shape: 'logs', color }, examine: `Logs cut from a tree.` }));

// Fish & meat
const FOOD = [
  ['shrimp', 'Shrimps', '#f08a6a', 3, 10], ['trout', 'Trout', '#c59a6a', 7, 25], ['salmon', 'Salmon', '#e87a5a', 9, 40],
  ['lobster', 'Lobster', '#d0402a', 12, 120], ['swordfish', 'Swordfish', '#7aa0c0', 14, 200], ['shark', 'Shark', '#8a9aaa', 20, 450],
];
FOOD.forEach(([id, name, color, heal, value]) => {
  def(`raw_${id}`, { name: `Raw ${name.toLowerCase()}`, value: Math.round(value * 0.7), type: 'raw', icon: { shape: id === 'lobster' ? 'lobster' : 'fish', color: '#8fa7b8', color2: color }, examine: 'I should try cooking this.' });
  def(id, { name, value, type: 'food', heal, icon: { shape: id === 'lobster' ? 'lobster' : 'fish', color, color2: '#6a3a1a', cooked: true }, examine: `Heals ${heal} hitpoints.` });
});
def('bread_dough', { name: 'Bread dough', value: 4, type: 'raw', icon: { shape: 'sack', color: '#e8d8a8' }, examine: 'Flour and milk, kneaded. Cook it on a fire or range to make bread.' });
def('cabbage', { name: 'Cabbage', value: 1, type: 'food', heal: 1, icon: { shape: 'egg', color: '#6aa84a' }, examine: 'Yuck, I don\'t like cabbage.' });
def('bread', { name: 'Bread', value: 12, type: 'food', heal: 5, icon: { shape: 'sack', color: '#c89a4a' }, examine: 'Heals 5 hitpoints.' });
def('raw_chicken', { name: 'Raw chicken', value: 3, type: 'raw', icon: { shape: 'meat', color: '#f2b8a8' }, examine: 'I need to cook this first.' });
def('cooked_chicken', { name: 'Cooked chicken', value: 10, type: 'food', heal: 3, icon: { shape: 'meat', color: '#c07a3a', cooked: true }, examine: 'Heals 3 hitpoints.' });
def('raw_beef', { name: 'Raw beef', value: 3, type: 'raw', icon: { shape: 'steak', color: '#c84a4a' }, examine: 'I need to cook this first.' });
def('cooked_meat', { name: 'Cooked meat', value: 10, type: 'food', heal: 3, icon: { shape: 'steak', color: '#7a4422', cooked: true }, examine: 'Heals 3 hitpoints.' });
def('burnt_fish', { name: 'Burnt fish', value: 1, type: 'junk', icon: { shape: 'fish', color: '#2a2a2a', color2: '#111' }, examine: 'Oops!' });
def('burnt_meat', { name: 'Burnt meat', value: 1, type: 'junk', icon: { shape: 'steak', color: '#222' }, examine: 'Oops!' });

// Bones
def('bones', { name: 'Bones', value: 5, type: 'bones', prayerXp: 4.5, icon: { shape: 'bones', color: '#e8e2cc' }, examine: 'Bones are for burying!' });
def('big_bones', { name: 'Big bones', value: 50, type: 'bones', prayerXp: 15, icon: { shape: 'bones', color: '#f4efe0', big: true }, examine: 'Ew, it\'s a pile of big bones.' });
def('drake_bones', { name: 'Drake bones', value: 2500, type: 'bones', prayerXp: 90, icon: { shape: 'bones', color: '#ff9a5a', big: true }, examine: 'Still warm. These belonged to an Ember Drake.' });
def('ancient_bones', { name: 'Ancient bones', value: 800, type: 'bones', prayerXp: 72, icon: { shape: 'bones', color: '#c8b8ff', big: true }, examine: 'They hum with old power.' });

// Runes
[['air_rune', 'Air rune', '#e8f4ff', 'A'], ['water_rune', 'Water rune', '#3a8ae8', 'W'], ['earth_rune', 'Earth rune', '#7a5a2a', 'E'],
  ['fire_rune', 'Fire rune', '#f05a1a', 'F'], ['mind_rune', 'Mind rune', '#e08a2a', 'M'], ['chaos_rune', 'Chaos rune', '#e8d040', 'C']]
  .forEach(([id, name, color, glyph]) => def(id, { name, value: id === 'chaos_rune' ? 90 : 4, stack: true, type: 'rune', icon: { shape: 'rune', color, glyph }, examine: `One of the 6 basic runes.` }));

// Bows
[['shortbow', 'Shortbow', 1, 8, 4, 50, '#a8783e'], ['oak_shortbow', 'Oak shortbow', 5, 14, 4, 100, '#b88a4e'], ['willow_shortbow', 'Willow shortbow', 20, 20, 4, 200, '#9a9a5a'],
  ['maple_shortbow', 'Maple shortbow', 30, 29, 4, 400, '#c0702a'], ['yew_longbow', 'Yew longbow', 40, 47, 6, 1280, '#6b3a1a']]
  .forEach(([id, name, lvl, rng, speed, value, color]) => def(id, {
    name, value, type: 'weapon', slot: 'weapon', twoHanded: true, style: 'ranged', speed, range: id === 'yew_longbow' ? 10 : 8.5,
    req: { ranged: lvl }, bonus: { rng }, icon: { shape: id.includes('long') ? 'longbow' : 'bow', color }, examine: `A nice sturdy bow.`,
  }));

// Staves
[['staff', 'Staff', 1, 4, 0, 15, '#8a6a3a', null], ['staff_of_air', 'Staff of air', 1, 10, 0, 1500, '#cfe8ff', 'air'], ['staff_of_water', 'Staff of water', 1, 10, 0, 1500, '#3a8ae8', 'water'],
  ['staff_of_earth', 'Staff of earth', 1, 10, 0, 1500, '#7a5a2a', 'earth'], ['staff_of_fire', 'Staff of fire', 1, 10, 0, 1500, '#f05a1a', 'fire'], ['mystic_staff', 'Mystic staff', 40, 18, 10, 9000, '#9a5ae8', null]]
  .forEach(([id, name, lvl, mag, magDmg, value, color, element]) => def(id, {
    name, value, type: 'weapon', slot: 'weapon', style: 'magic', speed: 5, range: 8.5, element,
    req: { magic: lvl }, bonus: { mag, magDmg, atk: 2, str: 5 }, icon: { shape: 'staff', color }, examine: element ? `A magical staff. Provides unlimited ${element} runes.` : 'A magical staff.',
  }));

// Leather, wizard and misc gear
def('leather_cowl', { name: 'Leather cowl', value: 24, type: 'armour', slot: 'head', bonus: { def: 2, rng: 1 }, icon: { shape: 'coif', color: '#8a5a2b' }, color3d: '#8a5a2b', examine: 'Better than no armour!' });
def('leather_body', { name: 'Leather body', value: 21, type: 'armour', slot: 'body', bonus: { def: 8, rng: 4 }, icon: { shape: 'body', color: '#8a5a2b' }, color3d: '#7a4f26', examine: 'Better than no armour!' });
def('leather_chaps', { name: 'Leather chaps', value: 20, type: 'armour', slot: 'legs', bonus: { def: 4, rng: 2 }, icon: { shape: 'legs', color: '#8a5a2b' }, color3d: '#6e4520', examine: 'Better than no armour!' });
def('wool', { name: 'Wool', value: 2, stack: true, type: 'misc', icon: { shape: 'hide', color: '#eeebe2' }, examine: 'A tuft of soft wool from a sheep. Spin it at a spinning wheel.' });
def('ball_of_wool', { name: 'Ball of wool', value: 4, stack: true, type: 'misc', icon: { shape: 'seeds', color: '#e8e4d8' }, examine: 'Spun wool, ready for Crafting.' });
def('shears', { name: 'Shears', value: 3, type: 'tool', icon: { shape: 'knife', color: '#a8a8b0' }, examine: 'For shearing sheep. Tap a sheep and choose Shear.' });
def('leather_boots', { name: 'Leather boots', value: 6, type: 'armour', slot: 'boots', bonus: { def: 1 }, icon: { shape: 'boots', color: '#6b4422' }, color3d: '#5a3a1c', examine: 'Comfortable leather boots.' });
def('wizard_hat', { name: 'Wizard hat', value: 15, type: 'armour', slot: 'head', bonus: { mag: 2 }, icon: { shape: 'hat', color: '#2a3a9a' }, color3d: '#2a3a9a', examine: 'A silly pointed hat.' });
def('wizard_robe', { name: 'Wizard robe top', value: 15, type: 'armour', slot: 'body', bonus: { mag: 3, def: 1 }, icon: { shape: 'robe', color: '#2a3a9a' }, color3d: '#2a3a9a', examine: 'I can do magic better in this.' });
def('wizard_skirt', { name: 'Wizard robe skirt', value: 15, type: 'armour', slot: 'legs', bonus: { mag: 2 }, icon: { shape: 'skirt', color: '#2a3a9a' }, color3d: '#2a3a9a', examine: 'A blue wizard skirt.' });
def('adventurer_cape', { name: 'Adventurer\'s cape', value: 20, type: 'armour', slot: 'cape', bonus: { def: 1 }, icon: { shape: 'cape', color: '#b02a2a' }, profileColor: true, examine: 'A cape in your chosen colours.' });
def('adventurer_hat', { name: 'Adventurer\'s cap', value: 15, type: 'armour', slot: 'head', bonus: { def: 1 }, icon: { shape: 'hat', color: '#b02a2a' }, profileColor: true, profileKey: 'hat', examine: 'A peaked cap in the colour you picked when you made your character.' });
def('adventurer_hood', { name: 'Adventurer\'s hood', value: 15, type: 'armour', slot: 'head', bonus: { def: 1 }, icon: { shape: 'coif', color: '#b02a2a' }, profileColor: true, profileKey: 'hat', examine: 'A hood in the colour you picked when you made your character.' });
def('adventurer_wizard', { name: 'Adventurer\'s pointed hat', value: 15, type: 'armour', slot: 'head', bonus: { mag: 1 }, icon: { shape: 'hat', color: '#b02a2a' }, profileColor: true, profileKey: 'hat', examine: 'A pointed hat in the colour you picked when you made your character.' });
def('quest_cape', { name: 'Quest point cape', value: 99000, type: 'armour', slot: 'cape', bonus: { def: 9, str: 4, atk: 4 }, untradeable: true, icon: { shape: 'cape', color: '#f4f2ea' }, color3d: '#f4f2ea', trim3d: '#d4a017', examine: 'Worn by adventurers who have finished every quest.' });
def('quest_hood', { name: 'Quest point hood', value: 1, type: 'armour', slot: 'head', bonus: { def: 6 }, untradeable: true, hood: '#f4f2ea', icon: { shape: 'coif', color: '#f4f2ea' }, color3d: '#f4f2ea', examine: 'A hood to match the Quest point cape.' });
def('cape_of_valor', { name: 'Cape of valor', value: 2500, type: 'armour', slot: 'cape', bonus: { def: 6, str: 2, atk: 2 }, untradeable: true, icon: { shape: 'cape', color: '#d4a017' }, color3d: '#d4a017', examine: 'Awarded to the slayer of Vaz\'goroth.' });
def('amulet_of_strength', { name: 'Amulet of strength', value: 1000, type: 'armour', slot: 'neck', bonus: { str: 10 }, icon: { shape: 'amulet', color: '#d03030' }, color3d: '#d03030', examine: 'An enchanted ruby amulet.' });
def('amulet_of_power', { name: 'Amulet of power', value: 3000, type: 'armour', slot: 'neck', bonus: { atk: 6, str: 6, def: 6, rng: 6, mag: 6 }, icon: { shape: 'amulet', color: '#e8e8f0' }, color3d: '#e8e8f0', examine: 'An enchanted diamond amulet.' });
def('holy_symbol', { name: 'Holy symbol', value: 300, type: 'armour', slot: 'neck', bonus: { pray: 8 }, icon: { shape: 'amulet', color: '#f0f0c0' }, color3d: '#f0e8a0', examine: 'A blessed symbol of Saradin.' });
def('spirit_charm', { name: 'Spirit charm', value: 0, type: 'armour', slot: 'neck', untradeable: true, quest: true, bonus: { pray: 1 }, icon: { shape: 'amulet', color: '#7af0d0' }, color3d: '#7af0d0', examine: 'Lets the wearer speak with spirits.' });
def('warden_greaves', { name: 'Warden greaves', value: 6000, type: 'armour', slot: 'boots', req: { defence: 40 }, bonus: { def: 12, str: 3 }, icon: { shape: 'boots', color: '#3a2a4a' }, color3d: '#3a2a4a', examine: 'Boots of the Gravewarden.' });
def('wraith_cloak', { name: 'Wraith cloak', value: 40000, type: 'armour', slot: 'cape', req: { defence: 50 }, bonus: { def: 10, mag: 8, pray: 4 }, icon: { shape: 'cape', color: '#5aaa7a' }, color3d: '#4a8a6a', examine: 'Woven from the shroud of the Wraith Lord.' });
def('drakescale_shield', { name: 'Drakescale shield', value: 90000, type: 'armour', slot: 'shield', req: { defence: 60 }, bonus: { def: 58, str: 4 }, icon: { shape: 'shield', color: '#b03a1a' }, color3d: '#a03418', examine: 'Scales of an Ember Drake, still hot.' });
def('ember_staff', {
  name: 'Ember staff', value: 75000, type: 'weapon', slot: 'weapon', style: 'magic', speed: 5, range: 9, element: 'fire',
  req: { magic: 60 }, bonus: { mag: 24, magDmg: 15, atk: 4, str: 8 }, icon: { shape: 'staff', color: '#ff6a1a' }, examine: 'Burns with the drake\'s fire. Provides unlimited fire runes.',
});
// ---- Dungeon keys, outfit chests and the two boss outfits
def('frozen_key', { name: 'Frozen key', value: 500, type: 'misc', icon: { shape: 'key', color: '#bfe8ff' }, examine: 'Opens the way into Frostfang Caverns, beneath the Colossus Remains.' });
def('abyssal_key', { name: 'Abyssal key', value: 800, type: 'misc', icon: { shape: 'key', color: '#b060ff' }, examine: 'Opens the stairs beneath Duskhollow Abbey into the Abyssal Vault.' });
def('frostfang_chest', { name: 'Frostfang outfit chest', value: 50000, type: 'misc', chest: ['frostfang_crown', 'frostfang_mail', 'frostfang_greaves', 'frostfang_boots', 'frostfang_cloak'], icon: { shape: 'chest', color: '#9fd8ff' }, examine: 'Something cold rattles inside. Open it for the full Frostfang outfit.' });
def('voidwalker_chest', { name: 'Voidwalker outfit chest', value: 60000, type: 'misc', chest: ['voidwalker_hood', 'voidwalker_robe', 'voidwalker_skirt', 'voidwalker_boots', 'voidwalker_cape'], icon: { shape: 'chest', color: '#9a50e0' }, examine: 'It hums with emptiness. Open it for the full Voidwalker outfit.' });
def('frostfang_crown', { name: 'Frostfang crown', value: 30000, type: 'armour', slot: 'head', req: { defence: 70 }, bonus: { def: 24, str: 4 }, crown: '#bfe8ff', icon: { shape: 'helm', color: '#d8f0ff' }, color3d: '#d8f0ff', examine: 'Carved from one of Frostfang\'s fangs.' });
def('frostfang_mail', { name: 'Frostfang mail', value: 45000, type: 'armour', slot: 'body', req: { defence: 70 }, bonus: { def: 92, str: 4, mag: -4 }, icon: { shape: 'body', color: '#bfe8ff' }, color3d: '#bfe8ff', trim3d: '#ffffff', examine: 'Scale mail that never melts.' });
def('frostfang_greaves', { name: 'Frostfang greaves', value: 38000, type: 'armour', slot: 'legs', req: { defence: 70 }, bonus: { def: 58 }, icon: { shape: 'legs', color: '#a8d8f0' }, color3d: '#a8d8f0', examine: 'Icy plate for the legs.' });
def('frostfang_boots', { name: 'Frostfang boots', value: 15000, type: 'armour', slot: 'boots', req: { defence: 70 }, bonus: { def: 15, str: 2 }, icon: { shape: 'boots', color: '#e8f8ff' }, color3d: '#e8f8ff', examine: 'Fur-lined and frost-proof.' });
def('frostfang_cloak', { name: 'Frostfang cloak', value: 25000, type: 'armour', slot: 'cape', req: { defence: 70 }, bonus: { def: 12, atk: 4, str: 4 }, glow3d: true, icon: { shape: 'cape', color: '#7fd0ff' }, color3d: '#7fd0ff', examine: 'Frostfang\'s pelt. It glimmers like fresh snow.' });
def('voidwalker_hood', { name: 'Voidwalker hood', value: 32000, type: 'armour', slot: 'head', req: { defence: 70, magic: 70 }, bonus: { def: 20, mag: 14 }, hood: '#c060ff', icon: { shape: 'coif', color: '#3a1a5a' }, color3d: '#2a1040', examine: 'Two violet lights burn where eyes should be.' });
def('voidwalker_robe', { name: 'Voidwalker robe', value: 48000, type: 'armour', slot: 'body', req: { defence: 70, magic: 70 }, bonus: { def: 64, mag: 22 }, icon: { shape: 'robe', color: '#3a1a5a' }, color3d: '#3a1a5a', trim3d: '#c060ff', examine: 'Woven from the dark between the stars.' });
def('voidwalker_skirt', { name: 'Voidwalker skirt', value: 36000, type: 'armour', slot: 'legs', req: { defence: 70, magic: 70 }, bonus: { def: 42, mag: 16 }, icon: { shape: 'skirt', color: '#3a1a5a' }, color3d: '#3a1a5a', examine: 'It never quite touches the ground.' });
def('voidwalker_boots', { name: 'Voidwalker boots', value: 14000, type: 'armour', slot: 'boots', req: { defence: 70, magic: 70 }, bonus: { def: 12, mag: 5 }, icon: { shape: 'boots', color: '#2a1040' }, color3d: '#2a1040', examine: 'Silent on any floor.' });
def('voidwalker_cape', { name: 'Voidwalker cape', value: 26000, type: 'armour', slot: 'cape', req: { defence: 70, magic: 70 }, bonus: { def: 8, mag: 12 }, glow3d: true, icon: { shape: 'cape', color: '#b050ff' }, color3d: '#b050ff', examine: 'It ripples like a portal.' });
def('emberbrand', {
  name: 'Emberbrand', value: 0, type: 'weapon', slot: 'weapon', style: 'melee', speed: 4, range: 1.7, untradeable: true, quest: true,
  req: { attack: 1 }, bonus: { atk: 28, str: 26 }, demonbane: true, icon: { shape: 'sword', color: '#ff7a2a', glow: true }, color3d: '#ff7a2a', examine: 'A blade forged to slay demons. It glows with inner fire.',
});
def('gravewarden_blade', {
  name: 'Gravewarden blade', value: 60000, type: 'weapon', slot: 'weapon', style: 'melee', speed: 4, range: 1.9,
  req: { attack: 50 }, bonus: { atk: 62, str: 58 }, icon: { shape: 'sword', color: '#7a3ae8', glow: true }, color3d: '#7a3ae8', examine: 'A cursed greatblade, cold to the touch.',
});

// Tools & materials
def('tinderbox', { name: 'Tinderbox', value: 3, type: 'tool', tool: { kind: 'tinderbox' }, icon: { shape: 'tinderbox', color: '#8a6a3a' }, examine: 'Useful for lighting fires.' });
def('small_fishing_net', { name: 'Small fishing net', value: 5, type: 'tool', tool: { kind: 'net' }, icon: { shape: 'net', color: '#c8b88a' }, examine: 'Useful for catching small fish.' });
def('fishing_rod', { name: 'Fishing rod', value: 5, type: 'tool', tool: { kind: 'rod' }, icon: { shape: 'rod', color: '#8a6a3a' }, examine: 'Useful for catching sardine or trout.' });
def('lobster_pot', { name: 'Lobster pot', value: 20, type: 'tool', tool: { kind: 'cage' }, icon: { shape: 'cage', color: '#9a7a4a' }, examine: 'Useful for catching lobsters.' });
def('harpoon', { name: 'Harpoon', value: 45, type: 'tool', tool: { kind: 'harpoon' }, icon: { shape: 'harpoon', color: '#9aa0a8' }, examine: 'Useful for catching really big fish.' });
def('fishing_bait', { name: 'Fishing bait', value: 3, stack: true, type: 'misc', icon: { shape: 'bait', color: '#a07050' }, examine: 'For use with a fishing rod.' });
def('feather', { name: 'Feather', value: 2, stack: true, type: 'misc', icon: { shape: 'feather', color: '#f4f4f4' }, examine: 'Can be used as fishing bait.' });
def('cowhide', { name: 'Cowhide', value: 15, type: 'resource', icon: { shape: 'hide', color: '#e8e0d0' }, examine: 'I should take this to a tanner.' });
def('egg', { name: 'Egg', value: 4, type: 'misc', icon: { shape: 'egg', color: '#f4ecd8' }, examine: 'A nice fresh egg.' });
def('hammer', { name: 'Hammer', value: 10, type: 'tool', icon: { shape: 'hammer', color: '#8a8a90' }, examine: 'Kept on your toolbelt. Good for smithing.' });
def('chisel', { name: 'Chisel', value: 8, type: 'tool', icon: { shape: 'chisel', color: '#b0b0b8' }, examine: 'Kept on your toolbelt.' });
def('spade', { name: 'Spade', value: 12, type: 'tool', icon: { shape: 'spade', color: '#9a9aa0' }, examine: 'Kept on your toolbelt.' });
def('bucket', { name: 'Bucket', value: 5, type: 'misc', icon: { shape: 'bucket', color: '#9aa0a8' }, examine: 'It\'s an empty bucket.' });
def('bucket_of_milk', { name: 'Bucket of milk', value: 12, type: 'misc', icon: { shape: 'bucket', color: '#9aa0a8', milk: true }, examine: 'It\'s a bucket of milk.' });
def('wheat', { name: 'Wheat', value: 3, type: 'misc', icon: { shape: 'wheat', color: '#e0c060' }, examine: 'Some wheat heads.' });
def('sack_of_flour', { name: 'Sack of flour', value: 14, type: 'misc', icon: { shape: 'sack', color: '#efe6cf' }, examine: 'Finely ground flour.' });
def('ancestral_skull', { name: 'Ancestral skull', value: 0, type: 'quest', untradeable: true, quest: true, icon: { shape: 'skull', color: '#e8e2cc' }, examine: 'The skull of a restless spirit.' });

let lastFullAt = -9;
/** Tell the player their backpack is full (chat line + on-screen toast + sound). */
export function backpackFull() {
  log('Your backpack is full!', { color: '#ff6060' });
  if (G.time - lastFullAt < 1.2) return;
  lastFullAt = G.time;
  Audio.error();
  if (G.settings.toasts === false) return; // chat line only
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.getElementById('app').appendChild(t); }
  t.textContent = '🎒 Your backpack is full!';
  t.classList.remove('show');
  void t.offsetWidth;
  t.classList.add('show');
}

/** Logs that can be lit with a tinderbox: level, base XP, burn seconds. */
export const FIRE_LOGS = {
  logs: [1, 40, 60], oak_logs: [15, 60, 70], willow_logs: [30, 90, 80], maple_logs: [45, 135, 90], yew_logs: [60, 202.5, 110], elder_logs: [75, 300, 130],
};
export const itemDef = (id) => ITEMS[id];
export const isStack = (id) => !!ITEMS[id]?.stack;

// ============================================================================
// PROCEDURAL ICONS (64x64 canvas → cached data URLs)
// ============================================================================
const iconCache = new Map();
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  if (f >= 0) { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; } else { r *= 1 + f; g *= 1 + f; b *= 1 + f; }
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}
function poly(ctx, pts, fill, stroke = '#111', lw = 2) {
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}
function circ(ctx, x, y, r, fill, stroke = '#111', lw = 2) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}
function ell(ctx, x, y, rx, ry, rot, fill, stroke = '#111', lw = 2) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}
function line(ctx, x1, y1, x2, y2, color, w) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.stroke();
}

function drawIcon(ctx, d, qty) {
  drawIconBase(ctx, d, qty);
  if (d.id && d.id.endsWith('_plus')) {                    // reinforced gear: a gold "+" badge in the corner
    circ(ctx, 11, 11, 8, '#d4a017', '#3a2a00', 2);
    line(ctx, 7, 11, 15, 11, '#fff6c0', 3); line(ctx, 11, 7, 11, 15, '#fff6c0', 3);
  }
}
/** Variants of the common shapes, so no two items share a picture (daggers, maces, greatswords, battleaxes, felling axes, bolts, crossbows, unstrung bows, caps). */
function drawVariant(ctx, d, c, hi, lo, wood) {
  const v = d.icon.variant, sh = d.icon.shape, id = d.id || '';
  if (sh === 'sword' && v === 'dagger') {
    poly(ctx, [44, 14, 50, 16, 30, 38, 26, 34], hi); poly(ctx, [20, 32, 32, 44, 30, 46, 18, 34], '#5a4a2a');
    line(ctx, 24, 40, 16, 48, '#4a2e1a', 5); circ(ctx, 15, 49, 3, '#d0b040'); return true;
  }
  if (sh === 'sword' && v === 'mace') {
    line(ctx, 14, 56, 38, 24, wood, 5);
    circ(ctx, 42, 20, 11, c); circ(ctx, 39, 17, 4, hi, null);
    for (const [x, y] of [[42, 6], [56, 20], [42, 34], [28, 20], [52, 10], [52, 30]]) poly(ctx, [x - 3, y, x, y - 4, x + 3, y, x, y + 4], lo, '#111', 1);
    return true;
  }
  if (sh === 'sword' && v === 'great') {
    poly(ctx, [50, 4, 60, 8, 26, 46, 18, 40], hi); line(ctx, 54, 7, 22, 43, lo, 2);
    poly(ctx, [12, 34, 32, 54, 28, 58, 8, 38], '#5a4a2a');
    line(ctx, 20, 48, 6, 60, '#4a2e1a', 6); return true;
  }
  if (sh === 'axe' && v === 'battleaxe') {
    line(ctx, 14, 58, 46, 10, wood, 5);
    poly(ctx, [30, 8, 42, 16, 30, 32, 22, 22], c); poly(ctx, [44, 14, 58, 6, 58, 30, 46, 26], c);
    poly(ctx, [52, 8, 58, 6, 58, 30], hi, null); return true;
  }
  if (sh === 'axe' && d.tool && d.tool.felling) {
    line(ctx, 10, 60, 46, 8, '#5a3a1a', 6); line(ctx, 18, 50, 22, 44, '#c8a050', 6);       // a long, bound handle
    poly(ctx, [36, 4, 58, 12, 54, 36, 40, 26], c); poly(ctx, [54, 12, 58, 12, 54, 36], hi, null); return true;
  }
  if (sh === 'arrow' && id.endsWith('_bolt')) {
    for (let i = 0; i < 2; i++) { const o = i * 9; line(ctx, 14 + o, 50, 44 + o, 20, '#6a5a3a', 4); poly(ctx, [42 + o, 16, 50 + o, 18, 48 + o, 24, 40 + o, 22], c, '#111', 1); poly(ctx, [12 + o, 48, 18 + o, 52, 14 + o, 56, 10 + o, 52], '#8a8a8a', '#333', 1); }
    return true;
  }
  if ((sh === 'bow' || sh === 'longbow') && v === 'crossbow') {
    poly(ctx, [10, 40, 50, 18, 54, 24, 14, 46], '#6a4a2a');                                     // the stock
    ctx.beginPath(); ctx.moveTo(30, 10); ctx.quadraticCurveTo(46, 24, 56, 42); ctx.strokeStyle = '#111'; ctx.lineWidth = 7; ctx.stroke(); ctx.strokeStyle = c; ctx.lineWidth = 4; ctx.stroke();
    line(ctx, 30, 10, 56, 42, '#eee', 1); return true;
  }
  if ((sh === 'bow' || sh === 'longbow') && v === 'unstrung') {
    ctx.beginPath(); ctx.moveTo(14, 54); ctx.quadraticCurveTo(sh === 'longbow' ? 6 : 14, 14, 54, 8);
    ctx.strokeStyle = '#111'; ctx.lineWidth = 7; ctx.stroke(); ctx.strokeStyle = c; ctx.lineWidth = 4; ctx.stroke();
    ctx.setLineDash([3, 4]); line(ctx, 14, 54, 54, 8, '#bbb', 1); ctx.setLineDash([]); return true;        // no string yet
  }
  if (id === 'cake') { poly(ctx, [10, 46, 54, 46, 54, 30, 10, 38], '#e8c88a'); poly(ctx, [10, 38, 54, 30, 50, 24, 8, 32], '#f4ece0'); line(ctx, 10, 42, 54, 38, '#c8402a', 3); circ(ctx, 44, 24, 4, '#d02a3a'); return true; }
  if (sh === 'hat' && id === 'adventurer_hat') {
    ell(ctx, 32, 32, 18, 14, 0, c); poly(ctx, [30, 36, 58, 38, 56, 44, 30, 42], lo); circ(ctx, 32, 18, 3, '#e8e0d0'); return true;   // a peaked cap
  }
  return false;
}
function drawIconBase(ctx, d, qty) {
  const ic = d.icon;
  let c = ic.color;
  if (d.profileColor) c = G.profile.colors[d.profileKey || 'cape'] || c;
  const hi = shade(c, 0.35), lo = shade(c, -0.35);
  const wood = '#7a5230';
  if (drawVariant(ctx, d, c, hi, lo, wood)) return;
  switch (ic.shape) {
    case 'sword':
      if (ic.glow) { ctx.shadowColor = c; ctx.shadowBlur = 10; }
      poly(ctx, [46, 8, 54, 10, 24, 42, 20, 38], hi);
      ctx.shadowBlur = 0;
      poly(ctx, [14, 34, 30, 50, 27, 53, 11, 37], '#5a4a2a');
      line(ctx, 20, 46, 10, 56, '#4a2e1a', 5);
      circ(ctx, 9, 57, 3, '#d0b040');
      break;
    case 'axe':
      line(ctx, 18, 56, 44, 12, wood, 5);
      poly(ctx, [36, 8, 54, 14, 50, 32, 40, 24], c);
      poly(ctx, [50, 14, 54, 14, 50, 32], hi, null);
      break;
    case 'hammer':
      line(ctx, 16, 56, 40, 20, wood, 6);
      poly(ctx, [26, 8, 56, 8, 56, 24, 26, 24], c);
      poly(ctx, [26, 8, 56, 8, 56, 13, 26, 13], hi, null);
      break;
    case 'chisel':
      line(ctx, 14, 54, 34, 30, wood, 7);
      poly(ctx, [34, 30, 40, 26, 56, 8, 48, 6, 30, 24], c);
      poly(ctx, [40, 26, 56, 8, 50, 6], hi, null);
      break;
    case 'spade':
      line(ctx, 18, 56, 36, 22, wood, 5);
      line(ctx, 30, 22, 44, 14, wood, 5);
      poly(ctx, [36, 20, 54, 12, 58, 30, 42, 38], c);
      break;
    case 'needle':
      line(ctx, 12, 54, 54, 10, c, 3);
      circ(ctx, 50, 14, 3, '#222');
      line(ctx, 16, 50, 8, 58, '#d8d0b0', 2);
      break;
    case 'knife':
      poly(ctx, [48, 8, 56, 12, 30, 40, 24, 34], c);
      poly(ctx, [48, 8, 56, 12, 52, 12], hi, null);
      line(ctx, 22, 42, 10, 54, '#4a2e1a', 7);
      break;
    case 'pickaxe':
      line(ctx, 16, 56, 40, 16, wood, 5);
      ctx.beginPath();
      ctx.moveTo(14, 14); ctx.quadraticCurveTo(38, 2, 56, 30);
      ctx.strokeStyle = '#111'; ctx.lineWidth = 9; ctx.stroke();
      ctx.strokeStyle = c; ctx.lineWidth = 6; ctx.stroke();
      break;
    case 'helm':
      ctx.beginPath(); ctx.arc(32, 38, 20, Math.PI, 0); ctx.closePath();
      ctx.fillStyle = c; ctx.fill(); ctx.strokeStyle = '#111'; ctx.lineWidth = 2; ctx.stroke();
      poly(ctx, [12, 38, 52, 38, 50, 46, 14, 46], lo);
      line(ctx, 32, 18, 32, 40, hi, 3);
      break;
    case 'coif':
      ell(ctx, 32, 34, 18, 22, 0, c);
      ell(ctx, 32, 38, 10, 12, 0, '#e0ac7e');
      break;
    case 'hat':
      poly(ctx, [32, 4, 48, 46, 16, 46], c);
      ell(ctx, 32, 48, 24, 6, 0, lo);
      circ(ctx, 30, 22, 2, '#f0e060', null); circ(ctx, 36, 34, 2, '#f0e060', null);
      break;
    case 'body':
      poly(ctx, [18, 10, 46, 10, 58, 22, 52, 30, 48, 26, 48, 56, 16, 56, 16, 26, 12, 30, 6, 22], c);
      line(ctx, 32, 14, 32, 52, hi, 2);
      poly(ctx, [24, 10, 40, 10, 32, 18], lo, null);
      break;
    case 'robe':
      poly(ctx, [20, 8, 44, 8, 58, 26, 50, 30, 46, 24, 50, 58, 14, 58, 18, 24, 14, 30, 6, 26], c);
      line(ctx, 32, 10, 32, 56, '#d0b040', 2);
      break;
    case 'legs':
      poly(ctx, [16, 8, 48, 8, 50, 58, 36, 58, 32, 24, 28, 58, 14, 58], c);
      line(ctx, 18, 12, 46, 12, hi, 3);
      break;
    case 'skirt':
      poly(ctx, [22, 10, 42, 10, 54, 56, 10, 56], c);
      line(ctx, 22, 12, 42, 12, '#d0b040', 3);
      break;
    case 'shield':
      poly(ctx, [32, 6, 54, 14, 50, 40, 32, 58, 14, 40, 10, 14], c);
      poly(ctx, [32, 12, 48, 18, 45, 38, 32, 50], hi, null);
      circ(ctx, 32, 28, 4, lo);
      break;
    case 'boots':
      poly(ctx, [10, 14, 24, 14, 24, 44, 34, 46, 34, 54, 8, 54], c);
      poly(ctx, [34, 18, 48, 18, 48, 44, 58, 46, 58, 54, 32, 54], lo);
      break;
    case 'cape':
      poly(ctx, [20, 8, 44, 8, 54, 58, 10, 58], c);
      poly(ctx, [20, 8, 44, 8, 40, 16, 24, 16], lo);
      line(ctx, 32, 18, 32, 54, hi, 2);
      break;
    case 'amulet':
      ctx.beginPath(); ctx.arc(32, 24, 16, Math.PI * 0.1, Math.PI * 0.9, true);
      ctx.strokeStyle = '#d0b040'; ctx.lineWidth = 3; ctx.stroke();
      poly(ctx, [32, 34, 42, 44, 32, 56, 22, 44], c);
      poly(ctx, [32, 38, 36, 44, 32, 50], hi, null);
      break;
    case 'bow':
    case 'longbow': {
      ctx.beginPath(); ctx.moveTo(14, 54); ctx.quadraticCurveTo(ic.shape === 'longbow' ? 6 : 14, 14, 54, 8);
      ctx.strokeStyle = '#111'; ctx.lineWidth = 7; ctx.stroke();
      ctx.strokeStyle = c; ctx.lineWidth = 4; ctx.stroke();
      line(ctx, 14, 54, 54, 8, '#eee', 1);
      break;
    }
    case 'arrow': {
      const n = Math.min(3, qty > 5 ? 3 : qty > 1 ? 2 : 1);
      for (let i = 0; i < n; i++) {
        const o = i * 7;
        line(ctx, 12 + o, 52, 46 + o, 18 - o * 0.2, '#8a6a3a', 3);
        poly(ctx, [46 + o, 12 - o * 0.2, 54 + o, 10 - o * 0.2, 50 + o, 20 - o * 0.2], c, '#111', 1);
        poly(ctx, [10 + o, 50, 16 + o, 56, 8 + o, 58, 6 + o, 52], '#eee', '#555', 1);
      }
      break;
    }
    case 'staff':
      line(ctx, 14, 58, 46, 14, '#111', 7);
      line(ctx, 14, 58, 46, 14, '#7a5a30', 4);
      ctx.shadowColor = c; ctx.shadowBlur = 12;
      circ(ctx, 48, 12, 8, c);
      ctx.shadowBlur = 0;
      circ(ctx, 46, 10, 3, '#fff', null);
      break;
    case 'rune':
      ell(ctx, 32, 34, 22, 20, 0, '#a8a8a0');
      ell(ctx, 32, 32, 18, 16, 0, '#c8c8c0', null);
      ctx.fillStyle = c; ctx.font = 'bold 22px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.strokeStyle = '#000'; ctx.lineWidth = 3; ctx.strokeText(ic.glyph, 32, 33); ctx.fillText(ic.glyph, 32, 33);
      break;
    case 'logs':
      for (let i = 0; i < 3; i++) {
        const y = 22 + i * 12 - (i === 2 ? 18 : 0), x = i === 2 ? 26 : 8 + i * 10;
        poly(ctx, [x, y, x + 34, y, x + 34, y + 11, x, y + 11], c);
        ell(ctx, x + 34, y + 5.5, 4, 5.5, 0, '#e8c890');
      }
      break;
    case 'ore':
      poly(ctx, [10, 40, 18, 18, 40, 10, 56, 28, 50, 52, 22, 56], '#6a6258');
      circ(ctx, 26, 30, 6, c, null); circ(ctx, 40, 24, 4, c, null); circ(ctx, 38, 42, 5, c, null); circ(ctx, 22, 46, 3, c, null);
      break;
    case 'bar':
      poly(ctx, [8, 40, 20, 26, 56, 26, 46, 40], hi);
      poly(ctx, [8, 40, 46, 40, 46, 50, 8, 50], c);
      poly(ctx, [46, 40, 56, 26, 56, 36, 46, 50], lo);
      break;
    case 'fish':
      ell(ctx, 30, 32, 20, 10, -0.3, c);
      poly(ctx, [46, 24, 58, 16, 56, 38], ic.color2 || lo);
      circ(ctx, 16, 34, 2.5, '#111', null);
      if (ic.cooked) { line(ctx, 22, 28, 30, 38, '#5a2e10', 2); line(ctx, 30, 26, 38, 36, '#5a2e10', 2); }
      break;
    case 'lobster':
      ell(ctx, 32, 36, 9, 18, 0, c);
      ell(ctx, 18, 14, 7, 9, -0.5, c); ell(ctx, 46, 14, 7, 9, 0.5, c);
      line(ctx, 26, 24, 20, 20, c, 4); line(ctx, 38, 24, 44, 20, c, 4);
      if (ic.color2 && !ic.cooked) { ell(ctx, 32, 36, 5, 12, 0, ic.color2, null); }
      break;
    case 'meat':
      ell(ctx, 30, 30, 18, 14, 0.4, c);
      line(ctx, 42, 40, 54, 54, '#f0ead8', 6);
      circ(ctx, 55, 55, 4, '#f0ead8');
      break;
    case 'steak':
      ell(ctx, 32, 34, 22, 15, -0.2, c);
      ell(ctx, 26, 30, 6, 4, 0, '#f0d8c8', null);
      break;
    case 'bones':
      line(ctx, 14, 48, 48, 18, '#111', 9); line(ctx, 14, 48, 48, 18, c, 6);
      circ(ctx, 12, 44, 5, c); circ(ctx, 18, 52, 5, c); circ(ctx, 46, 12, 5, c); circ(ctx, 52, 20, 5, c);
      if (ic.big) { line(ctx, 18, 22, 50, 50, '#111', 9); line(ctx, 18, 22, 50, 50, c, 6); circ(ctx, 14, 22, 5, c); circ(ctx, 52, 52, 5, c); }
      break;
    case 'coins': {
      const n = qty >= 1000 ? 6 : qty >= 100 ? 5 : qty >= 25 ? 4 : qty >= 5 ? 3 : qty >= 2 ? 2 : 1;
      const pos = [[32, 44], [22, 40], [42, 40], [28, 32], [38, 30], [32, 22]];
      for (let i = 0; i < n; i++) { ell(ctx, pos[i][0], pos[i][1], 11, 7, 0, '#e8c33a'); ell(ctx, pos[i][0], pos[i][1] - 1, 7, 4, 0, '#f8e070', null); }
      break;
    }
    case 'feather':
      ctx.beginPath(); ctx.moveTo(12, 54); ctx.quadraticCurveTo(20, 10, 52, 8); ctx.quadraticCurveTo(44, 40, 12, 54);
      ctx.fillStyle = c; ctx.fill(); ctx.strokeStyle = '#666'; ctx.lineWidth = 2; ctx.stroke();
      line(ctx, 12, 54, 48, 12, '#999', 1.5);
      break;
    case 'bait':
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(12 + i * 4, 20 + i * 12); ctx.bezierCurveTo(26, 10 + i * 14, 36, 34 + i * 6, 52, 22 + i * 12); ctx.strokeStyle = c; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.stroke(); }
      break;
    case 'egg':
      ell(ctx, 32, 34, 15, 20, 0, c);
      ell(ctx, 27, 26, 4, 6, 0, '#fff', null);
      break;
    case 'plank':      // a sawn board with grain lines
      poly(ctx, [8, 38, 50, 18, 56, 28, 14, 48], c);
      line(ctx, 14, 40, 50, 23, shade(c, -0.25), 1.5); line(ctx, 18, 43, 52, 27, shade(c, -0.25), 1.5);
      poly(ctx, [8, 38, 14, 48, 14, 52, 8, 42], shade(c, -0.3));
      break;
    case 'potion': {   // a round glass flask with a cork; the liquid shows how many doses are left
      const fillF = ic.empty ? 0 : (ic.doses ? ic.doses / 3 : 1);
      ell(ctx, 32, 40, 16, 16, 0, 'rgba(210,230,240,0.35)', '#3a4a52', 2);
      if (fillF > 0) { ctx.save(); ctx.beginPath(); ctx.arc(32, 40, 14.5, 0, Math.PI * 2); ctx.clip(); ctx.fillStyle = c; ctx.fillRect(14, 56 - 30 * fillF, 36, 32); ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(14, 56 - 30 * fillF, 36, 3); ctx.restore(); }
      poly(ctx, [27, 12, 37, 12, 37, 25, 27, 25], 'rgba(210,230,240,0.5)', '#3a4a52', 2);
      poly(ctx, [26, 6, 38, 6, 37, 13, 27, 13], '#a07a48');
      ell(ctx, 25, 34, 3, 6, 0.4, 'rgba(255,255,255,0.6)', null);
      break;
    }
    case 'paw':        // a pet: a paw print in the pet's colour
      ell(ctx, 32, 40, 13, 11, 0, c, shade(c, -0.4), 2);
      for (const [x, y] of [[17, 24], [27, 15], [38, 15], [48, 24]]) ell(ctx, x, y, 5.5, 7, 0, c, shade(c, -0.4), 2);
      ell(ctx, 28, 36, 4, 3, -0.4, 'rgba(255,255,255,0.35)', null);
      break;
    case 'seeds':      // a little cloth pouch with seeds spilling out
      poly(ctx, [20, 22, 44, 22, 50, 52, 14, 52], '#c8b48a'); line(ctx, 22, 22, 42, 22, '#7a5a3a', 3);
      for (let i = 0; i < 6; i++) ell(ctx, 18 + i * 6, 54 + (i % 2) * 3, 3, 2, i, c);
      circ(ctx, 32, 36, 6, c);
      break;
    case 'herb':       // a sprig of leaves on a stalk
      line(ctx, 32, 58, 32, 14, shade(c, -0.3), 3);
      for (let k = 0; k < 4; k++) { ell(ctx, 24, 20 + k * 10, 8, 4, -0.5, c, shade(c, -0.35), 1); ell(ctx, 40, 24 + k * 10, 8, 4, 0.5, c, shade(c, -0.35), 1); }
      break;
    case 'rake':
      line(ctx, 14, 58, 44, 16, '#8a6a3a', 4); line(ctx, 34, 8, 56, 24, '#8a8a90', 4);
      for (let k = 0; k < 5; k++) line(ctx, 36 + k * 5, 10 + k * 4, 30 + k * 5, 18 + k * 4, '#8a8a90', 2);
      break;
    case 'dibber':
      line(ctx, 20, 14, 44, 14, '#8a6a3a', 5); poly(ctx, [28, 14, 36, 14, 34, 52, 32, 58, 30, 52], '#a07a48');
      break;
    case 'compost':
      poly(ctx, [14, 18, 50, 18, 44, 56, 20, 56], '#9aa0a8');
      ell(ctx, 32, 18, 18, 5, 0, c); for (let i = 0; i < 5; i++) circ(ctx, 22 + i * 5, 17 + (i % 2) * 2, 2, shade(c, 0.3));
      break;
    case 'bucket':
      poly(ctx, [14, 18, 50, 18, 44, 56, 20, 56], c);
      ctx.beginPath(); ctx.arc(32, 18, 18, Math.PI, 0); ctx.strokeStyle = '#555'; ctx.lineWidth = 2; ctx.stroke();
      ell(ctx, 32, 18, 18, 5, 0, ic.milk ? '#fafaf0' : '#555');
      break;
    case 'wheat':
      for (let i = -1; i <= 1; i++) {
        line(ctx, 32 + i * 8, 58, 32 + i * 12, 20, '#a08a3a', 2);
        for (let k = 0; k < 4; k++) ell(ctx, 32 + i * 12 - i * k, 22 + k * 6, 3, 5, i * 0.3, c, '#8a6a20', 1);
      }
      break;
    case 'sack':
      poly(ctx, [18, 20, 46, 20, 54, 56, 10, 56], c);
      poly(ctx, [24, 10, 40, 10, 44, 20, 20, 20], shade('#efe6cf', -0.15));
      ctx.fillStyle = '#8a7a5a'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('FLOUR', 32, 44);
      break;
    case 'hide':
      poly(ctx, [10, 18, 24, 10, 40, 14, 56, 10, 52, 32, 56, 54, 36, 50, 24, 56, 8, 50, 14, 34], c);
      circ(ctx, 26, 28, 6, '#333', null); circ(ctx, 40, 40, 5, '#333', null);
      break;
    case 'net':
      line(ctx, 10, 58, 30, 30, wood, 4);
      circ(ctx, 40, 22, 16, 'rgba(200,184,138,0.25)', '#c8b88a', 3);
      for (let i = -12; i <= 12; i += 6) { line(ctx, 40 + i, 8, 40 + i, 36, '#c8b88a', 1); line(ctx, 26, 22 + i, 54, 22 + i, '#c8b88a', 1); }
      break;
    case 'rod':
      line(ctx, 10, 58, 54, 6, wood, 4);
      ctx.beginPath(); ctx.moveTo(54, 6); ctx.quadraticCurveTo(60, 30, 50, 50); ctx.strokeStyle = '#ddd'; ctx.lineWidth = 1; ctx.stroke();
      circ(ctx, 18, 48, 4, '#555');
      break;
    case 'cage':
      poly(ctx, [10, 24, 54, 24, 54, 54, 10, 54], 'rgba(154,122,74,0.3)', '#6a4a2a', 3);
      for (let x = 16; x < 54; x += 8) line(ctx, x, 24, x, 54, '#9a7a4a', 2);
      ctx.beginPath(); ctx.arc(32, 24, 22, Math.PI, 0); ctx.strokeStyle = '#6a4a2a'; ctx.lineWidth = 3; ctx.stroke();
      break;
    case 'harpoon':
      line(ctx, 10, 58, 46, 14, wood, 4);
      poly(ctx, [44, 8, 58, 4, 52, 18], c);
      line(ctx, 46, 20, 40, 18, c, 2);
      break;
    case 'key':
      ctx.shadowColor = c; ctx.shadowBlur = 8;
      circ(ctx, 20, 22, 11, c);
      ctx.shadowBlur = 0;
      circ(ctx, 20, 22, 5, '#1a1a1a', null);
      poly(ctx, [28, 26, 56, 46, 52, 52, 24, 32], c);
      poly(ctx, [44, 40, 50, 36, 54, 42, 48, 46], c);
      break;
    case 'chest':
      poly(ctx, [8, 28, 56, 28, 56, 56, 8, 56], '#6a4422');
      poly(ctx, [8, 28, 56, 28, 52, 14, 12, 14], '#7a5230');
      line(ctx, 8, 36, 56, 36, '#d4a017', 3);
      ctx.shadowColor = c; ctx.shadowBlur = 12;
      poly(ctx, [28, 32, 36, 32, 36, 42, 28, 42], c);
      ctx.shadowBlur = 0;
      break;
    case 'tinderbox':
      poly(ctx, [12, 22, 52, 22, 52, 50, 12, 50], c);
      poly(ctx, [12, 22, 52, 22, 46, 14, 18, 14], shade(c, 0.3));
      ctx.shadowColor = '#ff8a20'; ctx.shadowBlur = 10;
      poly(ctx, [32, 4, 38, 14, 32, 20, 26, 14], '#ffb030', null);
      ctx.shadowBlur = 0;
      break;
    case 'skull':
      circ(ctx, 32, 28, 18, c);
      poly(ctx, [22, 40, 42, 40, 40, 54, 24, 54], c);
      circ(ctx, 25, 28, 5, '#111', null); circ(ctx, 39, 28, 5, '#111', null);
      poly(ctx, [32, 34, 35, 40, 29, 40], '#111', null);
      break;
    default:
      circ(ctx, 32, 32, 18, c);
  }
}

export function getIcon(id, qty = 1) {
  const d = ITEMS[id];
  if (!d) return '';
  let bucket = '';
  if (id === 'coins') bucket = qty >= 1000 ? 6 : qty >= 100 ? 5 : qty >= 25 ? 4 : qty >= 5 ? 3 : qty >= 2 ? 2 : 1;
  else if (d.type === 'ammo') bucket = qty > 5 ? 3 : qty > 1 ? 2 : 1;
  const key = id + ':' + bucket + (d.profileColor ? G.profile.colors[d.profileKey || 'cape'] : '');
  if (iconCache.has(key)) return iconCache.get(key);
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const ctx = cv.getContext('2d');
  ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  try { drawIcon(ctx, d, qty); } catch (e) { circ(ctx, 32, 32, 16, '#888'); }
  const url = cv.toDataURL();
  iconCache.set(key, url);
  return url;
}
export function getIconCanvas(id, qty = 1) {
  const img = new Image();
  img.src = getIcon(id, qty);
  return img;
}

function qtyLabel(q) {
  if (q >= 10_000_000) return { t: Math.floor(q / 1_000_000) + 'M', c: '#00ff80' };
  if (q >= 100_000) return { t: Math.floor(q / 1000) + 'K', c: '#ffffff' };
  return { t: String(q), c: '#ffff00' };
}
/** data-* attributes that make a storage slot show the item tooltip on hover. */
export function tipAttr(st) {
  if (!st || !ITEMS[st.id]) return '';
  const d = ITEMS[st.id];
  return ` data-tip="${escapeHtml(d.name + (st.qty > 1 ? ' × ' + formatNum(st.qty) : ''))}" data-ex="${escapeHtml(typeof d.examine === 'string' ? d.examine : '')}" data-st="${escapeHtml(itemStats(st.id))}"`;
}
let tipEl = null;
function hideTip() { if (tipEl) tipEl.classList.add('hidden'); }
/** Hover tooltip + drag-to-rearrange for the backpack grid shown in the bank window. */
export function enableStorageUi(body) {
  // --- tooltip
  const showTip = (e, el) => {
    if (!tipEl) { tipEl = document.createElement('div'); tipEl.id = 'item-tip'; document.body.appendChild(tipEl); }
    tipEl.innerHTML = `<b>${escapeHtml(el.dataset.tip)}</b>${el.dataset.st ? `<br><span style="color:#ffd070">${escapeHtml(el.dataset.st)}</span>` : ''}${el.dataset.ex ? `<br><span>${escapeHtml(el.dataset.ex)}</span>` : ''}`;
    tipEl.classList.remove('hidden');
    const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    tipEl.style.left = Math.max(4, Math.min(window.innerWidth - w - 4, e.clientX + 14)) + 'px';
    tipEl.style.top = Math.max(4, Math.min(window.innerHeight - h - 4, e.clientY + 16)) + 'px';
  };
  body.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || dragging) return hideTip();
    const el = e.target.closest && e.target.closest('[data-tip]');
    if (el && body.contains(el)) showTip(e, el); else hideTip();
  });
  body.addEventListener('pointerleave', hideTip);
  // touch: press and hold an item to read its stats
  let holdT = 0;
  body.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    const el = e.target.closest && e.target.closest('[data-tip]'); clearTimeout(holdT);
    if (el && body.contains(el)) { const cx = e.clientX, cy = e.clientY; holdT = setTimeout(() => { showTip({ clientX: cx, clientY: cy }, el); setTimeout(hideTip, 3500); }, 420); }
  });
  ['pointerup', 'pointercancel', 'pointermove'].forEach((ev) => body.addEventListener(ev, (e) => { if (e.pointerType !== 'mouse') clearTimeout(holdT); }));
  // --- drag a backpack item onto another backpack slot to swap them
  let dragging = false;
  body.querySelectorAll('.inv-grid [data-ii]').forEach((el) => {
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !G.inventory[Number(el.dataset.ii)]) return;
      const from = Number(el.dataset.ii), sx = e.clientX, sy = e.clientY;
      let ghost = null, over = null;
      const move = (ev) => {
        if (!ghost) {
          if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 7) return;
          dragging = true; hideTip();
          ghost = document.createElement('div'); ghost.id = 'drag-ghost';
          ghost.innerHTML = el.innerHTML; document.body.appendChild(ghost);
          el.classList.add('drag-src');
        }
        ghost.style.left = ev.clientX - 20 + 'px'; ghost.style.top = ev.clientY - 20 + 'px';
        const t = document.elementFromPoint(ev.clientX, ev.clientY);
        const slot = t && t.closest && t.closest('.inv-grid [data-ii]');
        if (over && over !== slot) over.classList.remove('drag-over');
        over = slot && body.contains(slot) ? slot : null;
        if (over) over.classList.add('drag-over');
      };
      const up = (ev) => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        if (!ghost) return;                       // it was a plain click: the normal deposit handler runs
        ghost.remove(); el.classList.remove('drag-src'); if (over) over.classList.remove('drag-over');
        const to = over ? Number(over.dataset.ii) : -1;
        const swallow = (c) => { c.stopImmediatePropagation(); c.preventDefault(); };
        window.addEventListener('click', swallow, { capture: true, once: true });   // a drag must not also deposit the item
        setTimeout(() => { window.removeEventListener('click', swallow, true); dragging = false; }, 60);
        if (to >= 0 && to !== from) {
          const t = G.inventory[to]; G.inventory[to] = G.inventory[from]; G.inventory[from] = t;
          invChanged(); Audio.click(); refreshModal();
        }
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    });
  });
}
export function slotHtml(id, qty, extra = '') {
  const d = ITEMS[id];
  if (!d) return '';
  const showQ = d.stack || qty > 1;
  const ql = qtyLabel(qty);
  return `<img src="${getIcon(id, qty)}" alt="${escapeHtml(d.name)}" draggable="false">${showQ ? `<span class="qty" style="color:${ql.c}">${ql.t}</span>` : ''}${extra}`;
}

// ============================================================================
// GENERIC UI: context menu, modal, quantity prompt, dialogue
// ============================================================================
export function showContextMenu(x, y, title, options, byTouch, menuSub = '') {
  const m = $('context-menu');
  if (!m) return;
  m.dataset.t = String(performance.now());
  m.innerHTML = `<div class="cm-title">${escapeHtml(title || 'Choose Option')}</div>${menuSub ? `<div class="cm-sub">${escapeHtml(menuSub)}</div>` : ''}`;
  const all = [...options, { label: 'Cancel', fn: () => {} }];
  all.forEach((o) => {
    const b = document.createElement('button');
    b.className = 'cm-opt';
    b.innerHTML = o.html || `<span class="cm-verb">${escapeHtml(o.label)}</span>${o.target ? ` <span class="cm-target" style="color:${o.color || '#ffff00'}">${escapeHtml(o.target)}</span>` : ''}`;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (performance.now() - Number(m.dataset.t || 0) < 500) return;     // the finger that opened the menu is still lifting: never treat that as a choice
      hideContextMenu(); Audio.click(); o.fn();
    });
    m.appendChild(b);
  });
  m.classList.remove('hidden');
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = clamp(x - w / 2, 4, window.innerWidth - w - 4) + 'px';
  if (byTouch) {      // keep the menu clear of the finger: above it if there is room, otherwise below
    const above = y - h - 28, below = y + 34;
    m.style.top = clamp(above >= 4 ? above : below, 4, window.innerHeight - h - 4) + 'px';
  } else m.style.top = clamp(y - 10, 4, window.innerHeight - h - 4) + 'px';
}
export function hideContextMenu() { $('context-menu')?.classList.add('hidden'); }

let modalState = null;
export function openModal(title, build, opts = {}) {
  if ($('modal-backdrop').classList.contains('hidden')) Bus.emit('modalFresh');     // a window opened from nothing (not a refresh of the same one): every Make / amount picker starts back at 1
  closeModal(true);
  const back = $('modal-backdrop');
  const modal = $('modal');
  modal.className = 'modal stone ' + (opts.cls || '');
  modal.innerHTML = `<div class="modal-head"><span class="modal-title">${escapeHtml(title)}</span><button class="modal-close" aria-label="Close">✕</button></div><div class="modal-body"></div>`;
  const body = modal.querySelector('.modal-body');
  modal.querySelector('.modal-close').addEventListener('click', () => closeModal());
  back.classList.remove('hidden');
  modalState = { type: opts.type || 'generic', body, build, onClose: opts.onClose, refresh: () => { body.innerHTML = ''; build(body); } };
  build(body);
  return modalState;
}
export function closeModal(silent) {
  hideTip();
  if (!modalState) { $('modal-backdrop')?.classList.add('hidden'); return; }
  const st = modalState;
  modalState = null;
  $('modal-backdrop').classList.add('hidden');
  if (st.onClose && !silent) st.onClose();
  else if (st.onClose && silent) st.onClose(true);
}
export const isModalOpen = () => !!modalState;
export const modalType = () => modalState?.type;
/** Re-draws the open window but keeps every scrolled list where it was (changing the quantity must not throw you back to the top). */
const SCROLLERS = ['.modal-body', '.bank-grid', '.bank-side', '.shop-grid', '.smith-grid', '.inv-grid.mini'];
export function refreshModal() {
  if (!modalState) return;
  const root = $('modal');
  const saved = root ? SCROLLERS.map((sel) => [sel, [...root.querySelectorAll(sel)].map((e) => e.scrollTop)]) : [];
  modalState.refresh();
  const after = $('modal');
  if (!after) return;
  const apply = () => { for (const [sel, tops] of saved) after.querySelectorAll(sel).forEach((e, i) => { if (tops[i] !== undefined) e.scrollTop = tops[i]; }); };
  apply(); requestAnimationFrame(apply);       // once now, once after layout
}

export function promptNumber(title, cb) {
  openModal(title, (body) => {
    body.innerHTML = `<div class="prompt-row"><input type="number" min="1" id="prompt-num" value="10" inputmode="numeric"><button class="btn" id="prompt-ok">OK</button></div>`;
    const inp = body.querySelector('#prompt-num');
    setTimeout(() => inp.focus(), 30);
    const go = () => { const v = Math.max(1, Math.floor(Number(inp.value) || 0)); closeModal(true); cb(v); };
    body.querySelector('#prompt-ok').addEventListener('click', go);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); e.stopPropagation(); });
  }, { cls: 'small' });
}

// Dialogue -------------------------------------------------------------------
let dlgNpcPos = null;
export function say(name, text, next, pos) {
  const d = $('dialogue');
  if (pos) dlgNpcPos = pos;
  d.classList.remove('hidden');
  const isPlayer = name === 'player';
  $('dlg-name').textContent = isPlayer ? G.profile.username : name;
  $('dlg-name').className = isPlayer ? 'dlg-player' : 'dlg-npc';
  $('dlg-text').innerHTML = text;
  const opts = $('dlg-options');
  opts.innerHTML = '';
  const b = document.createElement('button');
  b.className = 'dlg-continue';
  b.textContent = 'Click here to continue';
  let used = false;      // a double-tap must not run the next step (and its rewards) twice
  b.addEventListener('click', () => { if (used) return; used = true; Audio.click(); if (next) next(); else closeDialogue(); });
  opts.appendChild(b);
}
export function choose(prompt, options, pos) {
  const d = $('dialogue');
  if (pos) dlgNpcPos = pos;
  d.classList.remove('hidden');
  $('dlg-name').textContent = 'Select an Option';
  $('dlg-name').className = 'dlg-select';
  $('dlg-text').innerHTML = prompt || '';
  const opts = $('dlg-options');
  opts.innerHTML = '';
  options.forEach(([label, fn]) => {
    const b = document.createElement('button');
    b.className = 'dlg-opt';
    b.textContent = label;
    b.addEventListener('click', () => { if (b.dataset.used) return; for (const x of opts.children) x.dataset.used = '1'; Audio.click(); fn(); });
    opts.appendChild(b);
  });
}
export function closeDialogue() { $('dialogue')?.classList.add('hidden'); dlgNpcPos = null; }
export const isDialogueOpen = () => !$('dialogue')?.classList.contains('hidden');
export function dialogueAnchor() { return dlgNpcPos; }

// Chains: talk([[speaker, text], ...], then)
export function talk(lines, then, pos) {
  let i = 0;
  const step = () => {
    if (i >= lines.length) { if (then) then(); else closeDialogue(); return; }
    const [who, text] = lines[i++];
    say(who, text, step, pos);
  };
  step();
}

// ============================================================================
// INVENTORY (28 slots)
// ============================================================================
export const INV_SIZE = 28;

export function initInventory(saved) {
  G.inventory = new Array(INV_SIZE).fill(null);
  if (Array.isArray(saved)) {
    saved.slice(0, INV_SIZE).forEach((s, i) => { if (s && ITEMS[s.id] && s.qty > 0) G.inventory[i] = s.out && BELT.has(s.id) ? { id: s.id, qty: Math.floor(s.qty), out: true } : { id: s.id, qty: Math.floor(s.qty) }; });
  }
}
export const freeSlots = () => G.inventory.filter((s) => !s).length;
/** Tools kept on the permanent toolbelt (they never take a backpack slot). */
export const ITEM_ACTS = {};   // id -> [{ label, fn }]: extra right-click / click actions added by other modules (e.g. Fletch with a knife)
export const BELT = new Set(['knife', 'needle', 'tinderbox', 'hammer', 'chisel', 'spade', 'small_fishing_net', 'fishing_rod', 'lobster_pot', 'harpoon']);   // a bucket is an ordinary backpack item, as in old-school
G.coins = G.coins || 0; G.toolbelt = G.toolbelt || {};
/** Coins and belt tools that landed in a backpack slot (pickups, bank, trades, old saves) move to the pouch / belt. */
export function sweepInventory() {
  let moved = false;
  if (G.toolbelt && G.toolbelt.bucket) { delete G.toolbelt.bucket; const i = G.inventory.indexOf(null); if (i >= 0) { G.inventory[i] = { id: 'bucket', qty: 1 }; moved = true; } }   // older saves kept the bucket on the toolbelt
  for (let i = 0; i < G.inventory.length; i++) {
    const s = G.inventory[i];
    if (!s) continue;
    if (s.id === 'coins') { G.coins = Math.min(2147000000, (G.coins || 0) + s.qty); G.inventory[i] = null; moved = true; }
    else if (BELT.has(s.id) && !s.out) { (G.toolbelt = G.toolbelt || {})[s.id] = true; G.inventory[i] = null; moved = true; }
  }
  return moved;
}
export function countItem(id) {
  if (id === 'coins') return G.coins || 0;
  return G.inventory.reduce((a, s) => a + (s && s.id === id ? s.qty : 0), 0) + (BELT.has(id) && G.toolbelt && G.toolbelt[id] ? 1 : 0);
}
export const hasItem = (id, qty = 1) => countItem(id) >= qty;

/** Adds items; returns quantity actually added. */
export function addItem(id, qty = 1, opts = {}) {
  const d = ITEMS[id];
  if (!d || qty <= 0) return 0;
  if (id === 'coins') { G.coins = Math.min(2147000000, (G.coins || 0) + qty); invChanged(opts.silentSave); return qty; }
  if (BELT.has(id)) { if (!G.toolbelt[id]) { G.toolbelt[id] = true; log(`The ${d.name.toLowerCase()} has been added to your toolbelt.`, { color: '#9fe0ff' }); try { if (!localStorage.getItem('ps_belt_hint')) { localStorage.setItem('ps_belt_hint', '1'); log('Tip: tap the 🧰 button at the top of your backpack to open your toolbelt, read about a tool and take it out.', { color: '#ffd24a' }); } } catch (e) { /* ignore */ } } invChanged(opts.silentSave); return qty; }
  let added = 0;
  if (d.stack) {
    const ex = G.inventory.find((s) => s && s.id === id);
    if (ex) { ex.qty = Math.min(2_147_000_000, ex.qty + qty); added = qty; }
    else {
      const i = G.inventory.indexOf(null);
      if (i >= 0) { G.inventory[i] = { id, qty }; added = qty; }
    }
  } else {
    for (let n = 0; n < qty; n++) {
      const i = G.inventory.indexOf(null);
      if (i < 0) break;
      G.inventory[i] = { id, qty: 1 };
      added++;
    }
  }
  if (added > 0) invChanged(opts.silentSave);
  if (added > 0) { try { noteItem(id); } catch (e) { /* log only */ } }
  if (added > 0 && d.quest && !opts.quiet) log(`You receive: ${d.name}${added > 1 ? ' x' + added : ''}.`, { color: '#ffd24a' });   // quest items always announce themselves
  return added;
}
export function canAdd(id, qty = 1) {
  const d = ITEMS[id];
  if (!d) return false;
  if (id === 'coins' || BELT.has(id)) return true;
  if (d.stack) return G.inventory.some((s) => s && s.id === id) || freeSlots() > 0;
  return freeSlots() >= qty;
}
/** Removes up to qty; returns quantity removed. */
export function removeItem(id, qty = 1) {
  if (id === 'coins') { const t = Math.min(qty, G.coins || 0); G.coins -= t; invChanged(); return t; }
  if (BELT.has(id) && G.toolbelt[id]) { delete G.toolbelt[id]; invChanged(); return 1; }
  let left = qty;
  for (let i = 0; i < INV_SIZE && left > 0; i++) {
    const s = G.inventory[i];
    if (!s || s.id !== id) continue;
    const take = Math.min(left, s.qty);
    s.qty -= take;
    left -= take;
    if (s.qty <= 0) G.inventory[i] = null;
  }
  if (left !== qty) invChanged();
  return qty - left;
}
export function removeSlot(i, qty) {
  const s = G.inventory[i];
  if (!s) return null;
  const take = Math.min(qty ?? s.qty, s.qty);
  s.qty -= take;
  if (s.qty <= 0) G.inventory[i] = null;
  invChanged();
  return { id: s.id, qty: take };
}
function invChanged() {
  sweepInventory();
  G.dirty = true;
  Bus.emit('inventory');
}

// Item actions ---------------------------------------------------------------
function itemActions(i) {
  const s = G.inventory[i];
  if (!s) return [];
  const d = ITEMS[s.id];
  const acts = [];
  if (d.type === 'food') acts.push({ label: 'Eat', fn: () => eatItem(i) });
  if (d.type === 'bones') acts.push({ label: 'Bury', fn: () => buryBones(i) });
  if (d.slot) acts.push({ label: d.type === 'weapon' ? 'Wield' : d.type === 'pet' ? 'Summon' : 'Wear', fn: () => equipFromSlot(i) });   // a pet goes into the pet slot and follows you
  if (BELT.has(s.id)) acts.push({ label: 'Put in toolbelt', fn: () => putInBelt(i) });
  if (d.chest) acts.push({ label: 'Open', fn: () => openChest(i) });
  if (d.box) { acts.push({ label: 'Open', fn: () => Bus.emit('openBox', i, false) }); if (s.qty > 1) acts.push({ label: 'Open-all', fn: () => Bus.emit('openBox', i, true) }); }
  if (FIRE_LOGS[s.id]) acts.push({ label: 'Light', fn: () => import('./gathering.js').then((m) => m.lightLogs(i)) });
  for (const a of ITEM_ACTS[s.id] || []) acts.push(a);
  acts.push({ label: 'Use', fn: () => useItem(i) });
  acts.push({ label: 'Drop', fn: () => dropSlot(i) });
  acts.push({ label: 'Examine', fn: () => { log(d.examine || `It's ${d.name.toLowerCase()}.`, { color: '#fff' }); const st = itemStats(s.id); if (st) log(st, { color: '#b8e0a0' }); } });
  return acts;
}

export function eatItem(i) {
  const s = G.inventory[i];
  const p = G.player;
  if (!s || !p || p.dead) return;
  const d = ITEMS[s.id];
  if (p.eatCooldown > 0) return;
  removeSlot(i, 1);
  const before = p.hp;
  p.hp = Math.min(p.maxHp, p.hp + d.heal);
  p.eatCooldown = 3;
  p.attackTimer = Math.max(p.attackTimer, 2);
  p.triggerAnim?.('eat');
  Audio.eat();
  log(`You eat the ${d.name.toLowerCase()}.${p.hp > before ? ' It heals some health.' : ''}`);
  Bus.emit('hp');
}

export function openChest(i) {
  const s = G.inventory[i];
  if (!s) return;
  const d = ITEMS[s.id];
  if (freeSlots() < d.chest.length - 1) { backpackFull(); log(`You need ${d.chest.length - 1} more free slots to open this.`); return; }
  removeSlot(i, 1);
  for (const id of d.chest) addItem(id, 1);
  Audio.questComplete();
  if (G.fx && G.player) G.fx.levelUp(G.player.pos);
  log(`You open the chest and unlock the full ${d.name.replace(' chest', '')}!`, { color: '#ffd24a' });
}

export function buryBones(i) {
  const s = G.inventory[i];
  const p = G.player;
  if (!s || !p || p.dead || p.buryCooldown > 0) return;
  const d = ITEMS[s.id];
  removeSlot(i, 1);
  p.buryCooldown = 2;
  p.stopMoving?.();
  p.triggerAnim?.('bury');
  Bus.emit('buryFx', (d.prayerXp || 0) >= 15);
  Audio.bury();
  log('You dig a hole in the ground... You bury the bones.');
  addXp('prayer', d.prayerXp);
  Bus.emit('bury');
}

function useItem(i) {
  const s = G.inventory[i];
  if (!s) return;
  const d = ITEMS[s.id];
  if (d.type === 'raw') log('Use this on a fire or range by clicking the fire while carrying it.');
  else if (d.type === 'resource' && d.id.endsWith('_ore')) log('Take ores to the furnace in the Dwarven Forge to smelt them.');
  else if (d.type === 'resource' && d.id.endsWith('_bar')) log('Use bars at the anvil in the Dwarven Forge.');
  else if (d.tool) log(`Your ${d.name.toLowerCase()} is used automatically when you gather.`);
  else log('Nothing interesting happens.');
}

export function dropSlot(i) {
  const s = G.inventory[i];
  if (!s || !G.player) return;
  const r = removeSlot(i);
  spawnGroundItem(r.id, r.qty, G.player.pos.x, G.player.pos.z, { owner: 'me' });
  Audio.pick();
}

// Inventory rendering --------------------------------------------------------
let dragFrom = -1;
/** Sorts the whole backpack: weapons, armour, ammo and runes, tools, food, raw food, resources, bones, everything else, junk. */
const SORT_ORDER = ['weapon', 'armour', 'ammo', 'rune', 'tool', 'food', 'raw', 'resource', 'bones', 'misc', 'quest', 'junk'];
const SLOT_ORDER = ['head', 'body', 'legs', 'shield', 'boots', 'cape', 'neck', 'amulet', 'ring', 'ammo'];
export function sortInventory() {
  const items = G.inventory.filter(Boolean);
  const cat = (s) => { const i = SORT_ORDER.indexOf(ITEMS[s.id]?.type); return i < 0 ? SORT_ORDER.length - 2 : i; };
  items.sort((a, b) => cat(a) - cat(b)
    || (ITEMS[a.id]?.slot ? SLOT_ORDER.indexOf(ITEMS[a.id].slot) : 0) - (ITEMS[b.id]?.slot ? SLOT_ORDER.indexOf(ITEMS[b.id].slot) : 0)
    || String(ITEMS[a.id]?.name).localeCompare(String(ITEMS[b.id]?.name)) || b.qty - a.qty);
  const sorted = items.concat(new Array(INV_SIZE - items.length).fill(null));
  for (let i = 0; i < INV_SIZE; i++) G.inventory[i] = sorted[i];      // in place, so nothing holding the array breaks
  invChanged();
  log('You sort your backpack.', { color: '#9fe0ff' });
}

/** The toolbelt window: a leather belt board with a place for every tool. Tap a tool to read about it or take it out; put tools back from the list below. */
let beltSel = null;
function putInBelt(i) {
  const sl = G.inventory[i]; if (!sl || !BELT.has(sl.id)) return;
  G.toolbelt[sl.id] = true; G.inventory[i] = null; invChanged(); Audio.click();
}
export function openToolbelt() {
  openModal('Toolbelt', (body) => {
    const draw = () => {
      const have = (id) => !!(G.toolbelt && G.toolbelt[id]);
      const inPack = G.inventory.map((s, i) => (s && BELT.has(s.id) ? { id: s.id, i } : null)).filter(Boolean);
      const sel = beltSel && have(beltSel) ? beltSel : null;
      const d = sel ? ITEMS[sel] : null;
      body.innerHTML = `<div class="tb-wrap">
        <div class="tb-intro">Your tools hang here and never take backpack space.</div>
        <div class="tb-board">${[...BELT].map((id) => have(id)
          ? `<button class="tb-slot has ${sel === id ? 'sel' : ''}" data-id="${id}" title="${escapeHtml(ITEMS[id].name)}"><img src="${getIcon(id)}" alt=""><span>${escapeHtml(ITEMS[id].name)}</span></button>`
          : `<div class="tb-slot empty" title="${escapeHtml(ITEMS[id].name)} (not carried)"><img src="${getIcon(id)}" alt=""><span>${escapeHtml(ITEMS[id].name)}</span></div>`).join('')}</div>
        <div class="tb-info">${d ? `<img src="${getIcon(sel)}" alt=""><div><b>${escapeHtml(d.name)}</b><div class="tb-ex">${escapeHtml(d.examine || 'A useful tool.')}</div></div><button class="btn btn-small btn-primary tb-out" ${freeSlots() < 1 ? 'disabled title="Your backpack is full"' : ''}>Take out</button>` : '<div class="tb-ex">Tap a tool to see what it is, or take it out into your backpack.</div>'}</div>
        ${inPack.length ? `<div class="tb-sub">Tools in your backpack — put them back on the belt</div><div class="tb-pack">${inPack.map((t) => `<button class="tb-slot has put" data-put="${t.i}" title="Put ${escapeHtml(ITEMS[t.id].name)} on the belt"><img src="${getIcon(t.id)}" alt=""><span>${escapeHtml(ITEMS[t.id].name)}</span><em>Put in</em></button>`).join('')}</div>` : ''}
      </div>`;
      body.querySelectorAll('.tb-slot.has[data-id]').forEach((el) => el.addEventListener('click', () => { Audio.click(); beltSel = el.dataset.id; draw(); }));
      body.querySelector('.tb-out')?.addEventListener('click', () => {
        if (!sel || !have(sel)) return;
        const i = G.inventory.indexOf(null); if (i < 0) { backpackFull(); return; }
        delete G.toolbelt[sel]; G.inventory[i] = { id: sel, qty: 1, out: true }; beltSel = null; invChanged(); Audio.click();
        log(`You take the ${ITEMS[sel].name.toLowerCase()} off your belt.`, { color: '#9fe0ff' }); draw();
      });
      body.querySelectorAll('[data-put]').forEach((el) => el.addEventListener('click', () => { putInBelt(Number(el.dataset.put)); draw(); }));
    };
    draw();
  });
}

export function renderInventory() {
  const panel = $('panel-inventory');
  if (!panel) return;
  if (!panel.querySelector('.inv-grid')) {
    panel.innerHTML = '<div class="inv-head" id="inv-head"></div><div class="inv-grid"></div>';
  }
  if (!panel._sortWired) { panel._sortWired = true; panel.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#inv-sort')) { Audio.click(); sortInventory(); } else if (e.target.closest && e.target.closest('.belt-btn')) { Audio.click(); openToolbelt(); } }); }
  const head = panel.querySelector('#inv-head');
  if (head) {
    const nBelt = [...BELT].filter((id) => G.toolbelt && G.toolbelt[id]).length;
    const hk = (G.coins || 0) + '|' + nBelt;
    if (head.dataset.k !== hk) {
      head.dataset.k = hk;
      head.innerHTML = `<button class="inv-sort btn btn-small" id="inv-sort" title="Sort the whole backpack">⇅ Sort</button><span class="pouch" title="Coin pouch">🪙 ${(G.coins || 0).toLocaleString('en-US')}</span><button class="belt-btn btn btn-small" title="Open your toolbelt">🧰 <b>${nBelt}/${BELT.size}</b></button>`;
    }
  }
  const grid = panel.querySelector('.inv-grid');
  if (grid.childElementCount !== INV_SIZE) {
    grid.innerHTML = '';
    for (let i = 0; i < INV_SIZE; i++) {
      const el = document.createElement('div');
      el.className = 'slot';
      el.dataset.i = i;
      attachSlotHandlers(el, i);
      grid.appendChild(el);
    }
  }
  for (let i = 0; i < INV_SIZE; i++) {
    const el = grid.children[i];
    const s = G.inventory[i];
    const key = s ? s.id + ':' + s.qty : '';
    if (el.dataset.key === key) continue;
    el.dataset.key = key;
    el.innerHTML = s ? slotHtml(s.id, s.qty) : '';
    el.classList.toggle('filled', !!s);
    el.draggable = !!s && !G.isTouch;
    el.title = s && !G.isTouch ? ITEMS[s.id].name + (itemStats(s.id) ? ' — ' + itemStats(s.id) : '') : '';
  }
}

function attachSlotHandlers(el, i) {
  let pressT = 0, longFired = false, sx = 0, sy = 0;
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    sx = e.clientX; sy = e.clientY; longFired = false;
    clearTimeout(pressT);
    pressT = setTimeout(() => {
      longFired = true;
      const s = G.inventory[i];
      if (s) showContextMenu(sx, sy, ITEMS[s.id].name, itemActions(i).map((a) => ({ ...a, target: ITEMS[s.id].name, color: '#ff9040' })), true, itemStats(s.id));
    }, 480);
  });
  el.addEventListener('pointermove', (e) => { if (Math.hypot(e.clientX - sx, e.clientY - sy) > 12) clearTimeout(pressT); });
  el.addEventListener('pointerup', () => clearTimeout(pressT));
  el.addEventListener('pointercancel', () => clearTimeout(pressT));
  el.addEventListener('click', (e) => {
    if (longFired) { longFired = false; return; }
    const s = G.inventory[i];
    if (!s) return;
    Audio.click();
    const acts = itemActions(i);
    const primary = acts.find((a) => ['Eat', 'Bury', 'Wield', 'Wear', 'Summon', 'Light', 'Open', 'Fletch', 'Craft'].includes(a.label)) || acts.find((a) => a.label === 'Use');
    if (e.shiftKey) { dropSlot(i); return; }
    primary.fn();
  });
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const s = G.inventory[i];
    if (!s) return;
    { const cm = $('context-menu'); if (cm && !cm.classList.contains('hidden') && performance.now() - Number(cm.dataset.t || 0) < 1500) return; }   // a long press already opened it
    showContextMenu(e.clientX, e.clientY, ITEMS[s.id].name, itemActions(i).map((a) => ({ ...a, target: ITEMS[s.id].name, color: '#ff9040' })), false, itemStats(s.id));
  });
  el.addEventListener('dragstart', (e) => { dragFrom = i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)); });
  el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('drag-over'); });
  el.addEventListener('dragleave', () => el.classList.remove('drag-over'));
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    el.classList.remove('drag-over');
    if (dragFrom < 0 || dragFrom === i) return;
    const t = G.inventory[i];
    G.inventory[i] = G.inventory[dragFrom];
    G.inventory[dragFrom] = t;
    dragFrom = -1;
    invChanged();
  });
}

// ============================================================================
// EQUIPMENT
// ============================================================================
export const EQUIP_SLOTS = ['head', 'cape', 'neck', 'ammo', 'weapon', 'body', 'shield', 'legs', 'boots', 'pet'];
const SLOT_LABEL = { head: 'Head', cape: 'Cape', neck: 'Neck', ammo: 'Ammo', weapon: 'Weapon', body: 'Body', shield: 'Shield', legs: 'Legs', boots: 'Feet', pet: 'Pet (follows you)' };
const SLOT_GLYPH = { head: '⛑', cape: '🧣', neck: '📿', ammo: '➶', weapon: '🗡', body: '👕', shield: '🛡', legs: '👖', boots: '👢', pet: '🐾' };

export function initEquipment(saved) {
  G.equipment = {};
  for (const s of EQUIP_SLOTS) G.equipment[s] = null;
  if (saved) {
    for (const s of EQUIP_SLOTS) {
      const e = saved[s];
      if (e && ITEMS[e.id]) G.equipment[s] = { id: e.id, qty: Math.max(1, e.qty | 0) };
    }
  }
}

function meetsReq(d) {
  for (const [sk, lv] of Object.entries(d.req || {})) {
    if (getLevel(sk) < lv) return { ok: false, sk, lv };
  }
  return { ok: true };
}

export function equipFromSlot(i) {
  const s = G.inventory[i];
  if (!s) return;
  const d = ITEMS[s.id];
  if (!d.slot) return;
  const r = meetsReq(d);
  if (!r.ok) {
    Audio.error();
    log(`You need a ${SKILL_BY_ID[r.sk].name} level of ${r.lv} to equip this item.`, { color: '#ff6060' });
    return;
  }
  const slot = d.slot;
  // Two-handed weapons remove the shield; shields remove 2h weapons
  const toUnequip = [];
  if (G.equipment[slot] && !(d.stack && G.equipment[slot].id === s.id)) toUnequip.push(slot);
  if (slot === 'weapon' && d.twoHanded && G.equipment.shield) toUnequip.push('shield');
  if (slot === 'shield' && G.equipment.weapon && ITEMS[G.equipment.weapon.id].twoHanded) toUnequip.push('weapon');
  const needed = toUnequip.filter((sl) => !(ITEMS[G.equipment[sl].id].stack && G.inventory.some((x) => x && x.id === G.equipment[sl].id))).length;
  if (needed - 1 > freeSlots()) { backpackFull(); return; }
  const item = { id: s.id, qty: s.qty };
  G.inventory[i] = null;
  for (const sl of toUnequip) {
    const e = G.equipment[sl];
    G.equipment[sl] = null;
    addItemRaw(e.id, e.qty);
  }
  if (d.stack && G.equipment[slot] && G.equipment[slot].id === item.id) G.equipment[slot].qty += item.qty;
  else G.equipment[slot] = item;
  Audio.equip();
  if (slot !== 'pet') log(`You equip the ${d.name.toLowerCase()}.`, { color: '#9fe0ff' });
  if (slot === 'weapon') G.combat.style = Math.min(G.combat.style, 2);
  equipChanged();
  invChanged();
}
function addItemRaw(id, qty) {
  if (ITEMS[id].stack) {
    const ex = G.inventory.find((s) => s && s.id === id);
    if (ex) { ex.qty += qty; return; }
  }
  const idx = G.inventory.indexOf(null);
  if (idx >= 0) G.inventory[idx] = { id, qty };
  else if (G.player) spawnGroundItem(id, qty, G.player.pos.x, G.player.pos.z, { owner: 'me' });
}

export function unequip(slot) {
  const e = G.equipment[slot];
  if (!e) return;
  if (!canAdd(e.id, ITEMS[e.id].stack ? e.qty : 1)) { backpackFull(); return; }
  G.equipment[slot] = null;
  addItemRaw(e.id, e.qty);
  Audio.equip();
  log(`You remove the ${ITEMS[e.id].name.toLowerCase()}.`, { color: '#9fe0ff' });
  equipChanged();
  invChanged();
}
function equipChanged() {
  G.dirty = true;
  Bus.emit('equipment');
}

/** Consumes one ammo; returns ammo id or null. */
export function consumeAmmo() {
  const a = G.equipment.ammo;
  if (!a) return null;
  a.qty -= 1;
  const id = a.id;
  if (a.qty <= 0) { G.equipment.ammo = null; log('You have run out of arrows!', { color: '#ff6060' }); }
  equipChanged();
  return id;
}

export function getBonuses() {
  const b = { atk: 0, str: 0, def: 0, rng: 0, rngStr: 0, mag: 0, magDmg: 0, pray: 0 };
  for (const s of EQUIP_SLOTS) {
    const e = G.equipment[s];
    if (!e) continue;
    const bon = ITEMS[e.id].bonus || {};
    for (const k in bon) b[k] = (b[k] || 0) + bon[k];
  }
  return b;
}
export function weaponDef() {
  const w = G.equipment.weapon;
  if (w) return ITEMS[w.id];
  return { id: null, name: 'Unarmed', style: 'melee', speed: 4, range: 1.6, bonus: {} };
}
/** Returns 'melee' | 'ranged' | 'magic' given equipment */
export function currentStyle() { return weaponDef().style; }

/** One-line stats of an item for the smithing windows: damage and defence bonuses, weapon speed and reach, tool power. */
export function itemStats(id) {
  const d = ITEMS[id]; if (!d) return '';
  const N = { atk: 'Attack', str: 'Strength', def: 'Defence', mag: 'Magic', rng: 'Ranged', pray: 'Prayer', rngStr: 'Ranged str' };
  const parts = Object.entries(d.bonus || {}).filter(([, v]) => v).map(([k, v]) => `${N[k] || k} ${v > 0 ? '+' : ''}${v}`);
  if (d.type === 'weapon') { parts.push(`Speed ${d.speed || 4}`); if (d.range > 2) parts.push(`Reach ${d.range}`); if (d.twoHanded) parts.push('two-handed'); }
  if (d.tool) parts.push(`${d.tool.kind === 'axe' ? 'Woodcutting' : 'Mining'} tool, power ${d.tool.power}`);
  if (d.xpBoost) parts.push(`+${d.xpBoost.pct}% ${d.xpBoost.skill} XP (full set +2.5%)`);
  if (d.type === 'food' && d.heal) parts.push(`Heals ${d.heal}`);
  if (d.type === 'bones' && d.prayerXp) parts.push(`${d.prayerXp} Prayer XP`);
  if (d.req && Object.keys(d.req).length) parts.push('needs ' + Object.entries(d.req).map(([k, v]) => `${k} ${v}`).join(', '));
  { const pr = priceLine(id); if (pr) parts.push(pr); }
  return parts.join(' · ');
}
/** Gear loadouts (saved with the character): one click swaps in a whole set from your backpack. */
function loadouts() { G.ach = G.ach || {}; const L = (G.ach.loadouts = G.ach.loadouts || [null, null, null]); return L; }
export function wearLoadout(k) {
  const L = loadouts()[k]; if (!L) return;
  const missing = [];
  for (const [sl, id] of Object.entries(L.gear)) {
    if (G.equipment[sl] && G.equipment[sl].id === id) continue;
    const i = G.inventory.findIndex((s) => s && s.id === id);
    if (i < 0) { missing.push(ITEMS[id] ? ITEMS[id].name : id); continue; }
    equipFromSlot(i);
  }
  Audio.click();
  log(missing.length ? `Loadout worn, but these are not in your backpack: ${missing.join(', ')}.` : 'Loadout worn.', { color: missing.length ? '#ffd24a' : '#9fe0ff' });
  renderEquipment();
}
export function renderEquipment() {
  const panel = $('panel-equipment');
  if (!panel) return;
  const b = getBonuses();
  const cell = (slot) => {
    const e = G.equipment[slot];
    return `<div class="eq-slot slot ${e ? 'filled' : ''}" data-slot="${slot}" title="${e ? escapeHtml(ITEMS[e.id].name + (itemStats(e.id) ? ' — ' + itemStats(e.id) : '')) : SLOT_LABEL[slot]}">${e ? slotHtml(e.id, e.qty) : `<span class="eq-ghost">${SLOT_GLYPH[slot]}</span>`}</div>`;
  };
  panel.innerHTML = `
    <div class="eq-layout">
      <div class="eq-row">${cell('head')}</div>
      <div class="eq-row">${cell('cape')}${cell('neck')}${cell('ammo')}</div>
      <div class="eq-row">${cell('weapon')}${cell('body')}${cell('shield')}</div>
      <div class="eq-row">${cell('legs')}</div>
      <div class="eq-row">${cell('boots')}</div>
      <div class="eq-row eq-pet-row">${cell('pet')}</div>
    </div>
    <div class="eq-bonuses">
      <div class="eqb-title">Equipment Bonuses</div>
      <div class="eqb-grid">
        <span>Attack</span><b>${fmtB(b.atk)}</b><span>Strength</span><b>${fmtB(b.str)}</b>
        <span>Defence</span><b>${fmtB(b.def)}</b><span>Prayer</span><b>${fmtB(b.pray)}</b>
        <span>Ranged</span><b>${fmtB(b.rng)}</b><span>Ranged str</span><b>${fmtB(b.rngStr)}</b>
        <span>Magic</span><b>${fmtB(b.mag)}</b><span>Magic dmg</span><b>${fmtB(b.magDmg)}%</b>
      </div>
      <div class="eqb-weapon">Weapon: <b>${escapeHtml(weaponDef().name)}</b> · Speed ${weaponDef().speed} ticks</div>
      ${G.xpBonus ? ['woodcutting', 'mining', 'fishing', 'cooking'].map((sk) => [sk, G.xpBonus(sk)]).filter(([, m]) => m > 1).map(([sk, m]) => `<div class="eqb-weapon">Outfit: <b style="color:#ff9cf0">+${((m - 1) * 100).toFixed(1)}% ${sk[0].toUpperCase() + sk.slice(1)} XP</b></div>`).join('') : ''}
    </div>
    <div class="loadouts">${loadouts().map((L, k) => `<div class="lo-row"><span class="lo-name">${L ? escapeHtml(L.name) : 'Empty loadout ' + (k + 1)}</span><button class="btn btn-small" data-lo-wear="${k}" ${L ? '' : 'disabled'}>Wear</button><button class="btn btn-small" data-lo-save="${k}">Save</button></div>`).join('')}</div>`;
  panel.querySelectorAll('[data-lo-save]').forEach((b) => b.addEventListener('click', () => { const k = +b.dataset.loSave; loadouts()[k] = { name: `${weaponDef().name} set`, gear: Object.fromEntries(EQUIP_SLOTS.filter((sl) => G.equipment[sl]).map((sl) => [sl, G.equipment[sl].id])) }; G.dirty = true; Audio.click(); log(`Loadout ${k + 1} saved: what you are wearing now.`, { color: '#9fe0ff' }); renderEquipment(); }));
  panel.querySelectorAll('[data-lo-wear]').forEach((b) => b.addEventListener('click', () => wearLoadout(+b.dataset.loWear)));
  panel.querySelectorAll('.eq-slot').forEach((el) => {
    const slot = el.dataset.slot;
    el.addEventListener('click', () => { if (G.equipment[slot]) { Audio.click(); unequip(slot); } });
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const it = G.equipment[slot];
      if (!it) return;
      const d = ITEMS[it.id];
      showContextMenu(e.clientX, e.clientY, d.name, [
        { label: 'Remove', target: d.name, color: '#ff9040', fn: () => unequip(slot) },
        { label: 'Examine', target: d.name, color: '#ff9040', fn: () => { log(d.examine || d.name, { color: '#fff' }); const st = itemStats(it.id); if (st) log(st, { color: '#b8e0a0' }); } },
      ], false, itemStats(it.id));
    });
  });
}
const fmtB = (v) => (v >= 0 ? '+' + v : String(v));

// ============================================================================
// BANK (100 slots)
// ============================================================================
export const BANK_SIZE = 400;   // (a big bank: one of the most-wished-for changes)
let bankQty = 1;
Bus.on('modalFresh', () => { bankQty = 1; shopQty = 1; });
let bankSearch = '';
export function initBank(saved) {
  G.bank = [];
  if (Array.isArray(saved)) saved.forEach((s) => { if (s && ITEMS[s.id] && s.qty > 0 && G.bank.length < BANK_SIZE) G.bank.push({ id: s.id, qty: Math.floor(s.qty) }); });
}
function bankAdd(id, qty) {
  const ex = G.bank.find((s) => s.id === id);
  if (ex) { ex.qty += qty; return true; }
  if (G.bank.length >= BANK_SIZE) { log('Your bank is full!', { color: '#ff6060' }); return false; }
  G.bank.push({ id, qty });
  return true;
}
let bankTab = 'all';
/** Your own bank tabs (saved with the character): right-click an item in the bank to put it in one. */
function bankTabs() { G.ach = G.ach || {}; return (G.ach.bankTabs = G.ach.bankTabs || { names: ['Tab 1', 'Tab 2', 'Tab 3', 'Tab 4'], map: {} }); }
function deposit(id, qty) {
  const have = countItem(id);
  const n = Math.min(have, qty);
  if (n <= 0) return;
  if (!bankAdd(id, n)) return;
  removeItem(id, n);
}
function withdraw(idx, qty) {
  const s = G.bank[idx];
  if (!s) return;
  const d = ITEMS[s.id];
  if (BELT.has(s.id)) {      // tools live on the toolbelt (the row of small icons above your backpack), not in a slot
    if (G.toolbelt[s.id]) { log(`You already have a ${d.name.toLowerCase()} on your toolbelt, so it stays in your bank.`, { color: '#ffd24a' }); return; }
    G.toolbelt[s.id] = true; s.qty -= 1; if (s.qty <= 0) G.bank.splice(idx, 1);
    log(`You take the ${d.name.toLowerCase()} out of your bank. It is on your toolbelt (the small icons above your backpack).`, { color: '#9fe0ff' });
    invChanged(); G.dirty = true; return;
  }
  let n = Math.min(qty, s.qty);
  if (!d.stack) n = Math.min(n, freeSlots());
  else if (!canAdd(s.id, n)) n = 0;
  if (n <= 0) { backpackFull(); return; }
  addItem(s.id, n);
  s.qty -= n;
  if (s.qty <= 0) G.bank.splice(idx, 1);
  G.dirty = true;
}
function depositWorn() {
  for (const sl of EQUIP_SLOTS) {
    const e = G.equipment[sl];
    if (!e) continue;
    if (bankAdd(e.id, e.qty)) G.equipment[sl] = null;
  }
  equipChanged();
}

export function openBank() {
  Audio.click();
  openModal('Bank of Lumhaven', (body) => {
    const qtyBtns = [1, 5, 10, 'X', 'All'].map((q) => `<button class="btn qty-btn ${String(bankQty) === String(q) || (q === 'All' && bankQty === Infinity) ? 'on' : ''}" data-q="${q}">${q}</button>`).join('');
    const BT = bankTabs();
    const inTab = (id) => { const d = ITEMS[id]; if (bankTab === 'all') return true; if (bankTab.startsWith('t')) return BT.map[id] === bankTab;
      return bankTab === 'weapons' ? d.type === 'weapon' || d.type === 'ammo' : bankTab === 'armour' ? d.type === 'armour' : bankTab === 'food' ? d.type === 'food' || d.type === 'raw' : bankTab === 'runes' ? d.type === 'rune' : bankTab === 'skilling' ? ['tool', 'resource', 'misc', 'bones'].includes(d.type) || /_logs$|_ore$|_bar$|^raw_/.test(id) : true; };
    const filtered = G.bank.map((s, i) => ({ s, i })).filter(({ s }) => (!bankSearch || ITEMS[s.id].name.toLowerCase().includes(bankSearch)) && (bankSearch || inTab(s.id)));
    const tabBtn = (k, label) => `<button class="btn btn-small bank-tab ${bankTab === k ? 'on' : ''}" data-tab="${k}">${label}</button>`;
    body.innerHTML = `
      <div class="bank-tabs">${tabBtn('all', '∞ All')}${tabBtn('weapons', '⚔')}${tabBtn('armour', '🛡')}${tabBtn('food', '🍖')}${tabBtn('runes', '✨')}${tabBtn('skilling', '⛏')}${BT.names.map((nm, k) => tabBtn('t' + k, escapeHtml(nm))).join('')}</div>
      <div class="bank-top">
        <input class="bank-search" placeholder="Search bank..." value="${escapeHtml(bankSearch)}">
        <span class="bank-count">${G.bank.length} / ${BANK_SIZE}</span>
      </div>
      <div class="bank-wrap">
        <div class="bank-grid">${filtered.map(({ s, i }) => `<div class="slot filled" data-bi="${i}"${tipAttr(s)}>${slotHtml(s.id, s.qty).replace('class="qty"', 'class="qty bank-q"')}</div>`).join('')}${filtered.length === 0 ? '<div class="muted pad">Your bank is empty.</div>' : ''}</div>
        <div class="bank-side">
          <div class="side-title">Inventory</div>
          <div class="inv-grid mini">${G.inventory.map((s, i) => `<div class="slot ${s ? 'filled' : ''}" data-ii="${i}"${tipAttr(s)}>${s ? slotHtml(s.id, s.qty) : ''}</div>`).join('')}</div>
        </div>
      </div>
      <div class="bank-bottom">
        <span class="lbl">Quantity:</span>${qtyBtns}
        <button class="btn" data-act="depinv">Deposit inventory</button>
        <button class="btn" data-act="depworn">Deposit worn items</button>
      </div>`;
    body.querySelectorAll('.bank-tab').forEach((b) => b.addEventListener('click', () => { bankTab = b.dataset.tab; Audio.click(); refreshModal(); }));
    const search = body.querySelector('.bank-search');
    search.addEventListener('input', () => { bankSearch = search.value.toLowerCase(); const pos = search.selectionStart; refreshModal(); const s2 = $('modal').querySelector('.bank-search'); s2.focus(); s2.setSelectionRange(pos, pos); });
    search.addEventListener('keydown', (e) => e.stopPropagation());
    body.querySelectorAll('.qty-btn').forEach((b) => b.addEventListener('click', () => {
      const q = b.dataset.q;
      if (q === 'X') promptNumber('Enter amount', (v) => { bankQty = v; openBank(); });
      else { bankQty = q === 'All' ? Infinity : Number(q); refreshModal(); }
    }));
    body.querySelectorAll('[data-bi]').forEach((el) => {
      const idx = Number(el.dataset.bi);
      el.addEventListener('click', () => { withdraw(idx, bankQty); Audio.click(); refreshModal(); });
      el.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const s = G.bank[idx];
        showContextMenu(e.clientX, e.clientY, ITEMS[s.id].name, [...bankTabs().names.map((nm, k) => ({ label: bankTabs().map[s.id] === 't' + k ? `Remove from ${nm}` : `Put in ${nm}`, target: ITEMS[s.id].name, color: '#9fe0ff', fn: () => { const BT = bankTabs(); if (BT.map[s.id] === 't' + k) delete BT.map[s.id]; else BT.map[s.id] = 't' + k; G.dirty = true; refreshModal(); } })), ...[1, 5, 10, Infinity].map((q) => ({ label: `Withdraw-${q === Infinity ? 'All' : q}`, target: ITEMS[s.id].name, color: '#ff9040', fn: () => { withdraw(idx, q); refreshModal(); } }))]);
      });
    });
    body.querySelectorAll('[data-ii]').forEach((el) => {
      const i = Number(el.dataset.ii);
      el.addEventListener('click', () => { const s = G.inventory[i]; if (!s) return; deposit(s.id, bankQty); Audio.click(); refreshModal(); });
    });
    body.querySelector('[data-act="depinv"]').addEventListener('click', () => {
      for (const s of [...G.inventory]) if (s) deposit(s.id, Infinity);
      Audio.click(); refreshModal();
    });
    body.querySelector('[data-act="depworn"]').addEventListener('click', () => { depositWorn(); Audio.click(); refreshModal(); });
    enableStorageUi(body);
  }, { type: 'bank', cls: 'wide' });
}

// ============================================================================
// SHOPS
// ============================================================================
export const SHOPS = {
  general: {
    name: 'Lumhaven General Store', sellRate: 1.0, buyRate: 0.4,
    stock: ['bucket', 'tinderbox', 'hammer', 'chisel', 'spade', 'knife', 'needle', 'thread', 'shears', 'bow_string', 'small_fishing_net', 'fishing_rod', 'fishing_bait', 'feather', 'lobster_pot', 'harpoon',
      'bronze_axe', 'iron_axe', 'steel_axe', 'bronze_pickaxe', 'iron_pickaxe', 'steel_pickaxe',
      'air_rune', 'water_rune', 'earth_rune', 'fire_rune', 'mind_rune', 'chaos_rune',
      'bronze_arrow', 'iron_arrow', 'shortbow', 'oak_shortbow', 'staff', 'wizard_hat', 'wizard_robe', 'wizard_skirt',
      'leather_cowl', 'leather_body', 'leather_chaps', 'leather_boots', 'shrimp', 'trout'],
  },
  armoury: {
    name: 'Reyna\'s Armoury', sellRate: 1.0, buyRate: 0.6,
    stock: ['bronze_sword', 'iron_sword', 'steel_sword', 'mithril_sword', 'bronze_med_helm', 'iron_med_helm', 'steel_med_helm',
      'bronze_boots', 'iron_boots', 'steel_boots', 'bronze_platebody', 'iron_platebody', 'steel_platebody', 'bronze_platelegs', 'iron_platelegs', 'steel_platelegs',
      'bronze_kiteshield', 'iron_kiteshield', 'steel_kiteshield', 'steel_arrow', 'mithril_arrow', 'willow_shortbow', 'maple_shortbow',
      'staff_of_air', 'staff_of_water', 'staff_of_earth', 'staff_of_fire', 'amulet_of_strength', 'holy_symbol'],
  },
  magic: {
    name: 'Arcane Emporium', sellRate: 1.0, buyRate: 0.6,
    stock: ['air_rune', 'water_rune', 'earth_rune', 'fire_rune', 'mind_rune', 'chaos_rune', 'staff', 'staff_of_air', 'staff_of_water', 'staff_of_earth', 'staff_of_fire', 'mystic_staff', 'wizard_hat', 'wizard_robe', 'wizard_skirt', 'amulet_of_power'],
  },
  fishing: {
    name: 'Saltmere Tackle & Bait', sellRate: 1.0, buyRate: 0.6,
    stock: ['small_fishing_net', 'fishing_rod', 'fishing_bait', 'feather', 'lobster_pot', 'harpoon', 'shrimp', 'trout', 'lobster', 'swordfish', 'shark'],
  },
  frontier: {
    name: 'Frontier Trader', sellRate: 1.1, buyRate: 0.6,
    stock: ['forester_ration', 'bucket', 'tinderbox', 'iron_axe', 'steel_axe', 'mithril_axe', 'iron_pickaxe', 'steel_pickaxe', 'mithril_pickaxe', 'adamant_pickaxe', 'harpoon', 'fishing_bait', 'iron_arrow', 'steel_arrow', 'adamant_arrow', 'yew_longbow', 'trout', 'salmon', 'lobster'],
  },
  tavern: {
    name: 'The Gilded Goose', sellRate: 1.0, buyRate: 0.3,
    stock: ['shrimp', 'cooked_chicken', 'cooked_meat', 'bucket_of_milk', 'egg'],
  },
  tradingpost: {
    name: 'Lumhaven Trading Post', sellRate: 1.15, buyRate: 0.6,
    stock: ['logs', 'oak_logs', 'willow_logs', 'maple_logs', 'copper_ore', 'tin_ore', 'iron_ore', 'coal', 'gold_ore', 'mithril_ore',
      'bronze_bar', 'iron_bar', 'steel_bar', 'mithril_bar', 'adamant_ore', 'yew_logs', 'raw_swordfish', 'raw_shrimp', 'raw_trout', 'raw_salmon', 'raw_lobster', 'bones', 'big_bones', 'cowhide'],
  },
};
let shopQty = 1;
let shopSel = null;   // { side: 'buy' | 'sell', id } — click an item to look at it first, then confirm

/** Shops never sell an ingredient for less than what it can be made into is worth (see ge.js), so there is no buy-make-sell money loop. */
let priceFloorFn = () => 0;
export function setPriceFloor(fn) { priceFloorFn = fn; }
const price = (id, rate) => Math.max(1, Math.floor(ITEMS[id].value * rate), rate >= 1 ? Math.ceil(priceFloorFn(id) || 0) : 0);
export const shopPrice = (id, rate) => price(id, rate);
function buy(shop, id, qty) {
  const p = price(id, shop.sellRate);
  let n = qty;
  const coins = countItem('coins');
  n = Math.min(n, Math.floor(coins / p));
  if (!ITEMS[id].stack) n = Math.min(n, freeSlots());
  else if (!canAdd(id, 1)) n = 0;
  if (n <= 0) { if (coins < p) { log('You don\'t have enough coins.', { color: '#ff6060' }); Audio.error(); } else backpackFull(); return; }
  removeItem('coins', n * p);
  addItem(id, n);
  Audio.coin();
}
function sell(shop, id, qty) {
  const d = ITEMS[id];
  if (id === 'coins') return;
  if (d.untradeable) { log('You can\'t sell this item.', { color: '#ff6060' }); return; }
  const n = Math.min(qty, countItem(id));
  if (n <= 0) return;
  const p = Math.floor(d.value * shop.buyRate);
  removeItem(id, n);
  if (p > 0) addItem('coins', p * n);
  Audio.coin();
}

export function openShop(shopId) {
  const shop = SHOPS[shopId];
  if (!shop) return;
  Audio.click();
  shopSel = null;
  openModal(shop.name, (body) => {
    const qtyBtns = [1, 5, 10, 50].map((q) => `<button class="btn qty-btn ${shopQty === q ? 'on' : ''}" data-q="${q}">${q}</button>`).join('');
    const sel = shopSel && ITEMS[shopSel.id] ? shopSel : null;
    const unit = sel ? (sel.side === 'buy' ? price(sel.id, shop.sellRate) : Math.max(0, Math.floor(ITEMS[sel.id].value * shop.buyRate))) : 0;
    const have = sel ? countItem(sel.id) : 0;
    const qtyNow = sel ? (sel.side === 'sell' ? Math.min(shopQty, have) : shopQty) : 0;
    const detail = sel
      ? `<div class="shop-detail-card"><img src="${getIcon(sel.id, 1)}" alt=""><div class="sd-text"><div class="sd-name">${escapeHtml(ITEMS[sel.id].name)}</div><div class="sd-sub muted">${escapeHtml(ITEMS[sel.id].examine || '')}</div>${itemStats(sel.id) ? `<div class="sd-sub" style="color:#ffd070">${escapeHtml(itemStats(sel.id))}</div>` : ''}<div class="sd-price">${sel.side === 'buy' ? 'Costs' : 'Sells for'} <b>${formatNum(unit)}</b> gp each${sel.side === 'sell' ? ` · you have ${formatNum(have)}` : ''}</div></div>
          <div class="sd-btns"><button class="btn btn-primary" id="shop-confirm">${sel.side === 'buy' ? 'Buy' : 'Sell'} ${qtyNow} for ${formatNum(unit * qtyNow)} gp</button><button class="btn" id="shop-back">← Back</button></div></div>`
      : '<div class="shop-detail-hint muted">Click an item to look at it. You then choose <b>Buy</b> (or <b>Sell</b>) and can go <b>Back</b>.</div>';
    body.innerHTML = `
      <div class="shop-coins">Your coins: <b>${formatNum(countItem('coins'))}</b></div>
      <div class="bank-wrap">
        <div class="shop-grid">${shop.stock.map((id) => `<div class="slot filled shop-item ${sel && sel.side === 'buy' && sel.id === id ? 'sel' : ''}" data-id="${id}" title="${escapeHtml(ITEMS[id].name)} — ${formatNum(price(id, shop.sellRate))} gp${itemStats(id) ? '\n' + escapeHtml(itemStats(id)) : ''}">${slotHtml(id, 1)}<span class="price">${formatNum(price(id, shop.sellRate))}</span></div>`).join('')}</div>
        <div class="bank-side">
          <div class="side-title">Inventory (sell)</div>
          <div class="inv-grid mini">${G.inventory.map((s, i) => `<div class="slot ${s ? 'filled' : ''} ${s && sel && sel.side === 'sell' && sel.id === s.id ? 'sel' : ''}" data-ii="${i}" title="${s ? escapeHtml(ITEMS[s.id].name) + ' — sells for ' + Math.floor(ITEMS[s.id].value * shop.buyRate) + ' gp' + (itemStats(s.id) ? '\n' + escapeHtml(itemStats(s.id)) : '') : ''}">${s ? slotHtml(s.id, s.qty) : ''}</div>`).join('')}</div>
        </div>
      </div>
      ${detail}
      <div class="bank-bottom"><span class="lbl">Quantity:</span>${qtyBtns}</div>`;
    body.querySelectorAll('.qty-btn').forEach((b) => b.addEventListener('click', () => { shopQty = Number(b.dataset.q); refreshModal(); }));
    body.querySelectorAll('.shop-item').forEach((el) => el.addEventListener('click', () => { Audio.click(); shopSel = { side: 'buy', id: el.dataset.id }; refreshModal(); }));
    body.querySelectorAll('[data-ii]').forEach((el) => {
      const i = Number(el.dataset.ii);
      el.addEventListener('click', () => { const s = G.inventory[i]; if (!s) return; Audio.click(); shopSel = { side: 'sell', id: s.id }; refreshModal(); });
    });
    body.querySelector('#shop-back')?.addEventListener('click', () => { Audio.click(); shopSel = null; refreshModal(); });
    body.querySelector('#shop-confirm')?.addEventListener('click', () => {
      if (!shopSel) return;
      if (shopSel.side === 'buy') buy(shop, shopSel.id, shopQty);
      else { sell(shop, shopSel.id, Math.min(shopQty, countItem(shopSel.id))); if (!countItem(shopSel.id)) shopSel = null; }
      refreshModal();
    });
  }, { type: 'shop', cls: 'wide' });
}

// ============================================================================
// QUESTS
// ============================================================================
export const QUESTS = [
  {
    id: 'feast', name: 'A Feast for the Keep', start: 'Talk to Cook Hestia in the Lumhaven castle kitchen (north-west of the courtyard).', stages: 2,
    journal: (st, f) => [
      [st >= 1, 'I spoke to Cook Hestia. She needs ingredients for the Duke\'s feast.'],
      [st >= 2 || hasItem('egg'), 'Bring an <b>Egg</b> (chickens at the farm west of the castle).'],
      [st >= 2 || hasItem('bucket_of_milk'), 'Bring a <b>Bucket of milk</b> (buy a bucket at the General Store, then milk the dairy cow).'],
      [st >= 2 || hasItem('sack_of_flour'), 'Bring a <b>Sack of flour</b> (pick wheat at the farm, grind it at the millstone).'],
      [st >= 2, 'Take all three to <b>Cook Hestia</b> in the castle kitchen (north-west of the courtyard), not the farmer.'],
    ],
    rewards: ['1 Quest Point', '1,500 Cooking XP'],
  },
  {
    id: 'whispers', name: 'Whispers in the Crypt', start: 'Talk to Father Aldous at the chapel south-east of the castle.', stages: 5,
    journal: (st) => [
      [st >= 1, 'Father Aldous told me a spirit haunts the chapel graveyard.'],
      [st >= 2, 'Find <b>Hermit Bram</b> in Lumhaven Woods (east, past the river bridge).'],
      [st >= 4, 'Wear the <b>Spirit charm</b> and speak to the restless spirit by the coffin.'],
      [st >= 5 || hasItem('ancestral_skull'), 'Kill a <b>skeleton</b> at Hollowmere Crypt (west, past the Goblin Village) to recover the <b>Ancestral skull</b>. The ★ marks the skeletons.'],   // done only once you actually hold the skull
      [st >= 5, 'Return the skull to the spirit\'s <b>coffin</b> in the graveyard.'],
    ],
    rewards: ['1 Quest Point', '5,625 Prayer XP'],
  },
  {
    id: 'ashfall', name: 'The Demon of Ashfall', start: 'Talk to Seer Mirela in the Lumhaven courtyard.', stages: 5, reqText: 'Recommended: Combat level 30+',
    journal: (st) => [
      [st >= 1, 'Seer Mirela foresaw the demon Vaz\'goroth rising in the Ashen Circle.'],
      [st >= 2, 'Ask <b>Captain Reyna</b> (Combat Tutor) about the blade Emberbrand.'],
      [st >= 3, 'Bring Captain Reyna <b>3 Iron bars</b> so she can forge Emberbrand. <span class="q-hint">(Mine iron rocks at the Dwarven Mine, then smelt the ore at its furnace — Smithing 15; mining iron needs Mining 15.)</span>'],
      [st >= 4, 'Wield <b>Emberbrand</b> and slay <b>Vaz\'goroth</b> in the Ashen Circle (south-west of the crypt).'],
      [st >= 5, 'Return to Seer Mirela.'],
    ],
    rewards: ['2 Quest Points', '3,000 Attack XP', '3,000 Strength XP', 'Cape of valor'],
  },
];
/** The order the quests are meant to be played: gentle starters first, level-gated adventures later. */
export const QUEST_ORDER = ['tut_welcome', 'tut_logs', 'tut_fish', 'tut_mine', 'tut_fight', 'tut_bread', 'tut_smith', 'tut_bury', 'tut_ranged', 'tut_magic', 'feast', 'pike', 'giles_flour', 'hunger', 'ratcatcher', 'hens', 'bronze', 'bramfire', 'courier', 'bramweb', 'bow_guard', 'essence_magic', 'chapelbones', 'green_thumb', 'first_brew', 'snare_season', 'sea_legs', 'garrison_bread', 'fleece_fang', 'goblin_toll', 'whispers', 'shopstock', 'lap_honour', 'quill_research', 'dustyledgers', 'seraphine_runes', 'cryptgate', 'pell_ore', 'gage_plate', 'ironorder', 'troutfeast', 'seerwalk', 'tamsin_wolves', 'ashen_embers', 'ashfall', 'grandtour', 'mayor_march', 'desert_wells', 'wolves', 'wisps', 'willow_crown', 'ulf_furs', 'steel_jarl', 'zahra_caravan', 'fen_salmon', 'smugglers', 'sands', 'brew', 'pirate_trouble', 'prayer_candles', 'deepdelve', 'lobster_supper', 'trolls_gate', 'abbeycandle', 'forge', 'stars_spells', 'warden_rest', 'elder_wood', 'shark_hunter', 'drake', 'master_smith', 'frostfang_hunt', 'hollow_end', 'home_own', 'mire_roots', 'drowned_crown'];
export function sortQuests() {
  const at = (q) => { const i = QUEST_ORDER.indexOf(q.id); return i < 0 ? 999 : i; };
  QUESTS.sort((a, b) => at(a) - at(b));
}
sortQuests();
export const QUEST_BY_ID = Object.fromEntries(QUESTS.map((q) => [q.id, q]));
/** The first quest (in order) that is still to be finished. */
/** Quests meant for one class (e.g. the bow and spell lessons) are simply not shown to the others. */
export const questVisible = (q) => !q.classes || q.classes.includes(G.profile?.cls || 'warrior');
/** The quest the player picked to follow (shown in the box under the map). */
export function trackQuest(id) { G.trackedQuest = id || null; G.dirty = true; renderQuests(); }
export const nextQuest = () => QUESTS.find((q) => questVisible(q) && !G.quests[q.id]?.done);

export function initQuests(saved) {
  G.quests = {};
  for (const q of QUESTS) G.quests[q.id] = { stage: saved?.[q.id]?.stage | 0, done: !!saved?.[q.id]?.done, kc: saved?.[q.id]?.kc | 0 };
  G.questPoints = QUESTS.reduce((a, q) => a + (G.quests[q.id].done ? questQp(q) : 0), 0);
}
export const questQp = (q) => q.qp ?? (q.id === 'ashfall' ? 2 : 1);
export const questStage = (id) => G.quests[id]?.stage || 0;
export const questDone = (id) => !!G.quests[id]?.done;
export function setQuestStage(id, st) {
  G.quests[id].stage = st;
  G.dirty = true;
  Bus.emit('quest', id, st);
  renderQuests();
}

export function completeQuest(id) {
  const q = QUEST_BY_ID[id];
  G.quests[id].done = true;
  G.quests[id].stage = q.stages;
  G.questPoints += questQp(q);
  Audio.questComplete();
  if (G.fx && G.player) G.fx.levelUp(G.player.pos);
  log(`Congratulations! Quest complete: ${q.name}`, { color: '#7dff7d' });
  openModal('Quest Complete!', (body) => {
    body.innerHTML = `<div class="quest-complete"><div class="qc-scroll">📜</div><h3>You have completed<br>${escapeHtml(q.name)}!</h3>
      <div class="qc-rewards"><b>You are awarded:</b><ul>${q.rewards.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul></div>
      <div>Quest Points: <b>${G.questPoints}</b></div><button class="btn btn-primary" id="qc-ok">Continue</button></div>`;
    body.querySelector('#qc-ok').addEventListener('click', () => closeModal());
  }, { cls: 'small' });
  Bus.emit('quest', id, 'done');
  Bus.emit('questComplete', id);
  renderQuests();
}

let openQuest = null;
export function renderQuests() {
  const panel = $('panel-quests');
  if (!panel) return;
  let html = `<div class="quest-head">Quest Points: <b>${G.questPoints}</b> / ${QUESTS.filter(questVisible).reduce((a, q) => a + questQp(q), 0)}</div><div class="quest-list">`;
  const mine = QUESTS.filter(questVisible);
  for (const q of mine) {
    const st = G.quests[q.id];
    const cls = st.done ? 'q-done' : st.stage > 0 ? 'q-prog' : 'q-new';
    const num = mine.indexOf(q) + 1, isNext = nextQuest() === q && st.stage === 0;
    html += `<button class="quest-item ${cls}" data-q="${q.id}"><span class="q-num">${num}.</span> ${escapeHtml(q.name)}${isNext ? ' <span class="q-next">▶ next</span>' : ''}</button>`;
    if (openQuest === q.id) {
      html += '<div class="quest-journal">';
      if (st.stage === 0 && !st.done) html += `<p>${escapeHtml(q.start)}</p>${q.reqText ? `<p class="muted">${q.reqText}</p>` : ''}`;
      else {
        const steps = q.journal(st.stage, st);
        let shownCurrent = false;
        for (const [doneStep, text] of steps) {
          if (doneStep || st.done) html += `<p class="strike">${text}</p>`;
          else if (!shownCurrent) { html += `<p class="cur">${text}</p>`; shownCurrent = true; }
        }
        if (st.done) html += '<p class="q-complete-text">QUEST COMPLETE!</p>';
      }
      html += `<p class="muted small">Rewards: ${q.rewards.join(', ')}</p>${st.done ? '' : (G.trackedQuest === q.id ? '<p class="q-tracked">📌 Tracking this quest</p>' : `<button class="btn btn-small" data-track="${q.id}">📌 Track this quest</button>`)}</div>`;
    }
  }
  html += '</div>';
  const active = (G.trackedQuest && QUEST_BY_ID[G.trackedQuest] && !G.quests[G.trackedQuest]?.done && QUEST_BY_ID[G.trackedQuest]) || nextQuest();
  html += '<div style="margin:6px 0"><button class="btn btn-small" id="open-ach">🏆 Achievements</button> <button class="btn btn-small" id="open-clog">📖 Adventure log</button> <button class="btn btn-small" id="open-diary">📒 Diaries</button></div>';
  html += `<div class="quest-tracker-hint muted small">${active ? 'Tracking: ' + escapeHtml(active.name) : 'Visit the Quest Board in the courtyard.'}</div>`;
  panel.innerHTML = html;
  panel.querySelector('#open-ach')?.addEventListener('click', () => { Audio.click(); import('./achievements.js').then((m) => m.openAchievements()); });
  panel.querySelector('#open-clog')?.addEventListener('click', () => { Audio.click(); import('./slayer.js').then((m) => m.openAdventureLog()); });
  panel.querySelector('#open-diary')?.addEventListener('click', () => { Audio.click(); import('./diaries.js').then((m) => m.openDiaries()); });
  panel.querySelectorAll('[data-track]').forEach((b) => b.addEventListener('click', () => { Audio.click(); trackQuest(b.dataset.track); }));
  panel.querySelectorAll('.quest-item').forEach((b) => b.addEventListener('click', () => { openQuest = openQuest === b.dataset.q ? null : b.dataset.q; Audio.click(); renderQuests(); }));
  updateQuestTracker();
}

/** A gold star in front of the dialogue choice that belongs to the quest you are doing right now. */
export const questStar = (id) => (currentQuest().q && currentQuest().q.id === id ? '★ ' : '');
/** The quest the box under the map (and the minimap star) follows: the one you picked, else the first unfinished one in order. */
export function currentQuest() {
  const tr = G.trackedQuest && QUEST_BY_ID[G.trackedQuest];
  const picked = tr && questVisible(tr) && !G.quests[tr.id]?.done ? tr : null;
  return { q: picked || nextQuest(), picked: !!picked };
}
export function updateQuestTracker() {
  const el = $('quest-tracker');
  if (!el) return;
  if (G.settings.questTracker === false) { el.classList.add('hidden'); return; }
  // Unless you picked one to track, the box follows the quest list in order: the first quest you have not finished
  const cq = currentQuest(), active = cq.q, picked = cq.picked ? active : null;
  if (!active) { el.classList.add('hidden'); return; }
  const st = G.quests[active.id].stage;
  el.classList.remove('hidden');
  if (st === 0) { el.innerHTML = `<div class="qt-name">${picked ? '📌' : '📜 Next:'} ${escapeHtml(active.name)}</div><div class="qt-step">${escapeHtml(active.start)}</div>`; return; }
  const step = active.journal(st, G.quests[active.id]).find(([d]) => !d);
  const tip = active.def && active.def.steps[st - 1] && active.def.steps[st - 1].tip;
  el.innerHTML = `<div class="qt-name">${picked ? '📌' : '📜'} ${escapeHtml(active.name)}</div><div class="qt-step">${step ? step[1] : 'Return to ' + (active.def ? '<b>' + escapeHtml(active.def.who) + '</b>' : 'the quest giver') + '.'}</div>${tip ? `<div class="qt-tip">💡 ${escapeHtml(tip)}</div>` : ''}`;
}

export function openQuestBoard() {
  openModal('Lumhaven Quest Board', (body) => {
    body.innerHTML = `<div class="quest-board">${QUESTS.filter(questVisible).map((q, qi) => {
      const st = G.quests[q.id];
      const status = st.done ? '<span class="q-done">Completed</span>' : st.stage > 0 ? '<span class="q-prog">In progress</span>' : '<span class="q-new">Not started</span>';
      return `<div class="qb-card"><div class="qb-name">${qi + 1}. ${escapeHtml(q.name)} — ${status}${nextQuest() === q && !st.stage ? ' <span class="q-next">▶ next</span>' : ''}</div><div class="qb-start">${escapeHtml(q.start)}</div>${q.reqText ? `<div class="muted small">${q.reqText}</div>` : ''}<div class="muted small">Rewards: ${q.rewards.join(', ')}</div></div>`;
    }).join('')}</div>`;
  }, { cls: 'small' });
}

// ---------------------------------------------------------------------------
// Quest-related world actions (farm, coffin)
// ---------------------------------------------------------------------------
// The nest holds a few eggs and the hens lay a new one every so often (so quests that need several eggs are not a long wait)
const NEST_MAX = 4, NEST_REGEN = 10;
const nest = { eggs: NEST_MAX, at: 0 };
function nestEggs() {
  if (nest.eggs < NEST_MAX) {
    const gained = Math.floor((G.time - nest.at) / NEST_REGEN);
    if (gained > 0) { nest.eggs = Math.min(NEST_MAX, nest.eggs + gained); nest.at += gained * NEST_REGEN; }
  }
  return nest.eggs;
}
const nestWait = () => Math.max(1, Math.ceil(NEST_REGEN - (G.time - nest.at)));
const FARM_TIME = { wheat: 1.3, nest: 1.3, milk: 2.0, mill: 2.0, shear: 1.6 };
const FARM_TEXT = { wheat: 'Picking wheat...', nest: 'Taking an egg...', milk: 'Milking the cow...', mill: 'Grinding the wheat...', shear: 'Shearing the sheep...' };
let farmTarget = null;
let farmBusy = null;
/** Farm jobs take a moment (with a progress bar), so they can't be spammed. Walking away cancels them. */
export function farmAction(kind, target) {
  farmTarget = target || null;
  if (kind === 'cabbage') { if (!canAdd('cabbage')) { backpackFull(); return; } addItem('cabbage', 1); G.player?.triggerAnim?.('pickup'); log('You pick a cabbage.'); return; }
  const p = G.player;
  if (!p || p.dead) return;
  if (farmBusy) return;                                  // already working: extra clicks do nothing
  // quick checks first, so you never wait for something that can't work
  if (kind === 'milk' && !hasItem('bucket')) { log('You need an empty bucket to milk the cow. The General Store sells them.'); return; }
  if (kind === 'shear') {
    if (!hasItem('shears')) { log('You need shears to shear a sheep. The General Store sells them.', { color: '#ff9f6a' }); return; }
    if (farmTarget && (farmTarget.shearedUntil || 0) > G.time) { log('This sheep has no wool left. It grows back in a little while.', { color: '#ff9f6a' }); return; }
    if (!canAdd('wool')) { backpackFull(); return; }
  }
  if (kind === 'wheat' && !canAdd('wheat')) { backpackFull(); return; }
  if (kind === 'mill' && !hasItem('wheat')) { log('You need some wheat to grind. There\'s a wheat field nearby.'); return; }
  if (kind === 'nest') {
    if (nestEggs() <= 0) { log(`The nest is empty. The hens will lay another egg in about ${nestWait()} seconds.`); return; }
    if (!canAdd('egg')) { backpackFull(); return; }
  }
  const dur = FARM_TIME[kind] || 1.2;
  const bar = $('cast-bar'), fill = $('cast-fill'), txt = $('cast-text');
  bar?.classList.remove('hidden'); if (txt) txt.textContent = FARM_TEXT[kind] || 'Working...'; if (fill) fill.style.width = '0%';
  p.stopMoving?.();
  p.triggerAnim?.(kind === 'milk' || kind === 'mill' ? 'cook' : kind === 'shear' ? 'smith' : 'bury');
  const sx = p.pos.x, sz = p.pos.z, t0 = performance.now();
  farmBusy = setInterval(() => {
    const k = (performance.now() - t0) / 1000 / dur;
    if (Math.hypot(p.pos.x - sx, p.pos.z - sz) > 0.6 || p.dead) { clearInterval(farmBusy); farmBusy = null; bar?.classList.add('hidden'); return; }
    if (fill) fill.style.width = Math.min(100, k * 100) + '%';
    if (k >= 1) { clearInterval(farmBusy); farmBusy = null; bar?.classList.add('hidden'); farmDo(kind); }
  }, 50);
}
function farmDo(kind) {
  if (kind === 'shear') {
    const sh = farmTarget; farmTarget = null;
    if (!sh || (sh.shearedUntil || 0) > G.time || !hasItem('shears')) return;
    if (!canAdd('wool')) { backpackFull(); return; }
    sh.shearedUntil = G.time + 90; if (sh.model) sh.model.shearedUntil = sh.shearedUntil;                       // the fleece grows back after a minute and a half
    addItem('wool', 1 + (Math.random() < 0.4 ? 1 : 0));
    Audio.baa(); G.player?.triggerAnim?.('smith');
    log('You shear the sheep and gather the wool.', { color: '#9fe0ff' });
    return;
  }
  if (kind === 'milk') {
    if (!hasItem('bucket')) { log('You need an empty bucket to milk the cow. The General Store sells them.'); return; }
    removeItem('bucket', 1);
    addItem('bucket_of_milk', 1);
    G.player?.triggerAnim?.('cook');
    Audio.splash();
    log('You milk the cow.');
  } else if (kind === 'wheat') {
    if (!canAdd('wheat')) { backpackFull(); return; }
    addItem('wheat', 1);
    G.player?.triggerAnim?.('bury');
    Audio.pick();
    log('You pick some wheat.');
  } else if (kind === 'mill') {
    if (!hasItem('wheat')) { log('You need some wheat to grind. There\'s a wheat field nearby.'); return; }
    removeItem('wheat', 1);
    addItem('sack_of_flour', 1);
    G.player?.triggerAnim?.('smith');
    Audio.furnace();
    log('You grind the wheat into a sack of flour.');
  } else if (kind === 'nest') {
    if (nestEggs() <= 0) { log(`The nest is empty. The hens will lay another egg in about ${nestWait()} seconds.`); return; }
    if (!canAdd('egg')) { backpackFull(); return; }
    addItem('egg', 1);
    if (nest.eggs === NEST_MAX) nest.at = G.time;
    nest.eggs--;
    Audio.pick();
    log('You take an egg from the nest.');
  }
}

export function coffinAction() {
  const st = questStage('whispers');
  if (st === 4 && hasItem('ancestral_skull')) {
    removeItem('ancestral_skull', 1);
    log('You place the skull in the coffin. The spirit sighs with relief and fades away...', { color: '#9fe0ff' });
    addXp('prayer', 1125);
    completeQuest('whispers');
  } else if (questDone('whispers')) {
    log('The coffin rests peacefully.');
  } else {
    log('A cold draught seeps from the old coffin. Something is missing from it.');
  }
}

// ============================================================================
// NPC DIALOGUES
// ============================================================================
let questTalkHook = null;
/** quests2.js registers this: (npcId, pos, fallback) -> true when it handled the conversation */
export function setQuestTalkHook(fn) { questTalkHook = fn; }
export function talkTo(npcId, pos) {
  if (questTalkHook && questTalkHook(npcId, pos, () => talkToDefault(npcId, pos))) return;
  talkToDefault(npcId, pos);
}
function talkToDefault(npcId, pos) {
  const P = (t) => ['player', t];
  const N = (n) => (t) => [n, t];
  switch (npcId) {
    case 'cook': {
      const C = N('Cook Hestia');
      const st = questStage('feast');
      if (questDone('feast')) return talk([C('Thanks to you, the Duke\'s feast was the talk of the kingdom! Help yourself to the range any time — it burns less food than an open fire.')], null, pos);
      if (st === 0) {
        return talk([C('Oh dear, oh dear, oh dear! The Duke\'s feast is tonight and I\'ve nothing to bake his cake with!')], () => choose('Help Cook Hestia?', [
          [questStar('feast') + 'I\'ll help you. What do you need?', () => talk([P('I\'ll help you. What do you need?'), C('Bless you! I need an <b>Egg</b>, a <b>Bucket of milk</b> and a <b>Sack of flour</b>.'), C('The farm west of the castle has hens, a dairy cow, a wheat field and a millstone. The General Store sells buckets.')], () => { setQuestStage('feast', 1); log('Quest started: A Feast for the Keep', { color: '#ffd24a' }); closeDialogue(); }, pos)],
          ['Sorry, I\'m busy.', () => talk([P('Sorry, I\'m busy.'), C('Oh... well, if you change your mind...')], null, pos)],
        ], pos), pos);
      }
      const need = ['egg', 'bucket_of_milk', 'sack_of_flour'];
      if (need.every((n) => hasItem(n))) {
        return talk([C('Is that... an egg, milk AND flour? You wonderful adventurer!'), P('Here you go. Good luck with the feast!')], () => {
          need.forEach((n) => removeItem(n, 1));
          addXp('cooking', 300);
          closeDialogue();
          completeQuest('feast');
        }, pos);
      }
      const missing = need.filter((n) => !hasItem(n)).map((n) => ITEMS[n].name.toLowerCase());
      return talk([C(`How are you getting on? I still need: <b>${missing.join(', ')}</b>.`)], null, pos);
    }
    case 'aldous': {
      const A = N('Father Aldous');
      const st = questStage('whispers');
      if (questDone('whispers')) return talk([A('The graveyard is finally at peace. May Saradin bless you. Use the altar whenever you need to recharge your prayer.')], null, pos);
      if (st === 0) {
        return talk([A('Welcome to the chapel, child. I\'m afraid these are troubled times — a restless spirit wails in my graveyard every night.')], () => choose('Help Father Aldous?', [
          [questStar('whispers') + 'I\'ll put the spirit to rest.', () => talk([P('I\'ll put the spirit to rest.'), A('Brave soul. Seek out <b>Hermit Bram</b> in Lumhaven Woods, east past the river bridge. He knows the ways of spirits.')], () => { setQuestStage('whispers', 1); log('Quest started: Whispers in the Crypt', { color: '#ffd24a' }); setQuestStage('whispers', 2); closeDialogue(); }, pos)],
          ['Spirits? No thank you.', () => talk([P('Spirits? No thank you.')], null, pos)],
        ], pos), pos);
      }
      return talk([A('Have you spoken with Hermit Bram yet? He lives in a hut deep in Lumhaven Woods.')], null, pos);
    }
    case 'bram': {
      const B = N('Hermit Bram');
      const st = questStage('whispers');
      if (st === 2) {
        return talk([P('Father Aldous sent me. A spirit haunts his graveyard.'), B('Hmm, a restless one, is it? You\'ll not understand a word it says without this.'), B('Take this <b>Spirit charm</b>. Wear it and talk to the spirit by its coffin.')], () => {
          if (!canAdd('spirit_charm')) { backpackFull(); closeDialogue(); return; }
          addItem('spirit_charm', 1);
          setQuestStage('whispers', 3);
          log('Hermit Bram hands you a Spirit charm.', { color: '#9fe0ff' });
          closeDialogue();
        }, pos);
      }
      if (st >= 3 && !questDone('whispers') && !hasItem('spirit_charm') && G.equipment.neck?.id !== 'spirit_charm') {
        return talk([B('Lost the charm already? Here, I keep spares.')], () => { addItem('spirit_charm', 1); closeDialogue(); }, pos);
      }
      return talk([B('The trees whisper to me... they say the yews in the deep east hold great value. Mind the maples, they\'re tougher than they look.')], null, pos);
    }
    case 'ghost': {
      const st = questStage('whispers');
      const wearing = G.equipment.neck?.id === 'spirit_charm';
      if (!wearing) return talk([['Restless spirit', 'Wooo wooo woooOOOoo wooo!'], P('I can\'t understand a word it\'s saying...')], null, pos);
      const S = N('Restless spirit');
      if (questDone('whispers')) return talk([S('Thank you, friend... I can rest at last...')], null, pos);
      if (st === 3) {
        return talk([S('You... you can understand me?!'), P('Yes, thanks to this charm. Why do you haunt this place?'), S('The skeletons of <b>Hollowmere Crypt</b> stole my skull! Without it I cannot rest.'), S('Please... bring it back and lay it in my <b>coffin</b>.')], () => { setQuestStage('whispers', 4); closeDialogue(); }, pos);
      }
      if (st === 4 && hasItem('ancestral_skull')) return talk([S('My skull! You found it!'), P('Here, let me put it back where it belongs.')], () => { closeDialogue(); coffinAction(); }, pos);   // handing it to the spirit works too
      if (st === 4) return talk([S('The skeletons in Hollowmere Crypt, far to the west, have my skull... Bring it back and lay it in my coffin, here in the graveyard behind the chapel.')], null, pos);
      return talk([S('Woooo... who are you?')], null, pos);
    }
    case 'seer': {
      const M = N('Seer Mirela');
      const st = questStage('ashfall');
      if (questDone('ashfall')) return talk([M('The visions are calm now. Lumhaven owes you everything, hero.')], null, pos);
      if (st === 0) {
        return talk([M('Cross my palm with... no, wait. I see something. A darkness gathering in the west!')], () => choose('Listen to the Seer?', [
          [questStar('ashfall') + 'What do you see?', () => talk([P('What do you see?'), M('The demon <b>Vaz\'goroth</b> stirs in the Ashen Circle beyond Hollowmere Crypt.'), M('No ordinary weapon can harm it. Only <b>Emberbrand</b>, the old blade of fire. Ask <b>Captain Reyna</b> — she knows its forging.')], () => { setQuestStage('ashfall', 1); setQuestStage('ashfall', 2); log('Quest started: The Demon of Ashfall', { color: '#ffd24a' }); closeDialogue(); }, pos)],
          ['I don\'t believe in fortunes.', () => talk([P('I don\'t believe in fortunes.'), M('The future cares little for belief...')], null, pos)],
        ], pos), pos);
      }
      if (st === 4) return talk([M('Go! Vaz\'goroth awaits in the Ashen Circle. Wield Emberbrand or your blows will do nothing!')], null, pos);
      if (st === 5) {
        return talk([P('Vaz\'goroth has been banished.'), M('I felt it! The darkness lifts. Take these rewards — and this cape, worn only by the bravest.')], () => {
          addXp('attack', 600);
          addXp('strength', 600);
          if (!addItem('cape_of_valor', 1)) spawnGroundItem('cape_of_valor', 1, G.player.pos.x, G.player.pos.z, { owner: 'me' });
          closeDialogue();
          completeQuest('ashfall');
        }, pos);
      }
      return talk([M('Speak with Captain Reyna about Emberbrand.')], null, pos);
    }
    case 'reyna': {
      const R = N('Captain Reyna');
      const st = questStage('ashfall');
      const opts = [
        ['Can you give me combat advice?', () => talk([P('Can you give me combat advice?'), R('Choose your style in the Combat tab: <b>Accurate</b> trains Attack, <b>Aggressive</b> trains Strength, <b>Defensive</b> trains Defence.'), R('Bows need arrows in your ammo slot. Staves cast your selected spell from the Spellbook. Keep food handy and eat when your Hitpoints orb turns red!')], null, pos)],
        ['I\'d like to see your armoury.', () => { closeDialogue(); openShop('armoury'); }],
      ];
      if (st === 2) opts.unshift([questStar('ashfall') + 'The Seer sent me about Emberbrand.', () => talk([P('Seer Mirela sent me. I need Emberbrand to fight Vaz\'goroth.'), R('Emberbrand... I can reforge it, but I need <b>3 Iron bars</b>. Smelt iron ore at the furnace in the Dwarven Forge, north.')], () => { setQuestStage('ashfall', 3); closeDialogue(); }, pos)]);
      if (st === 3) opts.unshift([questStar('ashfall') + 'I have the iron bars.', () => {
        if (countItem('iron_bar') < 3) return talk([R('You need <b>3 Iron bars</b>. Come back when you have them.')], null, pos);
        talk([R('Excellent iron. Stand back...'), R('*CLANG* *CLANG* *HISSS*'), R('There. <b>Emberbrand</b>. Wield it against Vaz\'goroth in the Ashen Circle.')], () => {
          removeItem('iron_bar', 3);
          addItem('emberbrand', 1) || spawnGroundItem('emberbrand', 1, G.player.pos.x, G.player.pos.z, { owner: 'me' });
          setQuestStage('ashfall', 4);
          Audio.anvil();
          closeDialogue();
        }, pos);
      }]);
      if (st >= 4 && !hasItem('emberbrand') && G.equipment.weapon?.id !== 'emberbrand') opts.unshift(['I lost Emberbrand...', () => talk([R('Lost it?! Bring me 3 iron bars and I\'ll forge another.')], () => { if (countItem('iron_bar') >= 3) { removeItem('iron_bar', 3); addItem('emberbrand', 1); log('Reyna reforges Emberbrand.'); } closeDialogue(); }, pos)]);
      opts.push(['Goodbye.', () => closeDialogue()]);
      return talk([R('Greetings, adventurer. I train the castle guard and keep a fine armoury.')], () => choose('What would you like?', opts, pos), pos);
    }
    case 'shopkeeper':
      return talk([['Shopkeeper Edda', 'Welcome to the Lumhaven General Store! Tools, runes, arrows — and I\'ll buy just about anything.']], () => choose('', [
        ['Let\'s trade.', () => { closeDialogue(); openShop('general'); }],
        ['No thanks.', () => closeDialogue()],
      ], pos), pos);
    case 'banker':
      return talk([['Banker Osric', 'Good day! The Bank & Trading Post holds up to 100 kinds of items, and the Trading Post pays better than the general store.']], () => choose('', [
        ['Open my bank.', () => { closeDialogue(); openBank(); }],
        ['Open the Trading Post.', () => { closeDialogue(); openShop('tradingpost'); }],
        ['Goodbye.', () => closeDialogue()],
      ], pos), pos);
    case 'smith':
      return talk([['Thrain the Smith', 'Aye, the furnace smelts ore into bars and the anvil turns bars into gear. Copper and tin make bronze; iron and two coal make steel.'], ['Thrain the Smith', 'Mithril needs four coal, adamant six. The higher your Smithing, the finer the gear!'], ['Thrain the Smith', 'Legendary tools are the stuff of the great bosses: a dragon axe from the Old Gnarl, the Gravel King or the Gravewarden, a dragon pickaxe from Amunhotep or the Ember Drake. Fuse one with a smouldering stone (from Vaz\'goroth) at 85 Firemaking or Smithing for an infernal tool.']], null, pos);
    case 'fisher':
      return talk([['Old Pike', 'Net for shrimp, rod and bait for trout and salmon, a pot for lobster, and a harpoon if you\'re after swordfish. The fire on the dock is free to use!']], null, pos);
    case 'farmer':
      return talk([['Farmer Giles', 'Mind the chickens! You\'re welcome to milk Bessie if you\'ve a bucket, pick wheat, and use my millstone.']], null, pos);
    case 'guard':
      return talk([['Castle Guard', 'Beware the Ashlands to the north-west, beyond the ditch. Other adventurers can attack you there — and take your loot!']], null, pos);
    case 'tutor_tip': {
      const G_ = 'Lumhaven Guide';
      const base = [[G_, 'Welcome to Lumhaven! Woods and river to the east, the Dwarven Mine to the north, goblins and the crypt to the west. Check the Quest Board!']];
      const mine = QUESTS.filter(questVisible), allDone = mine.length > 0 && mine.every((q) => G.quests[q.id]?.done);
      const has = hasItem('quest_cape') || G.equipment.cape?.id === 'quest_cape';
      if (allDone && !has) {
        return talk([[G_, 'You have finished every quest in the realm! That is a rare feat.']], () => choose('Buy the Quest point cape and hood for 99,000 coins?', [
          ['Yes, buy them.', () => {
            if ((G.coins || 0) < 99000) { talk([[G_, 'They cost 99,000 coins. Come back when you have the gold.']], null, pos); return; }
            if (freeSlots() < 2) { talk([[G_, 'Make room in your backpack first (two free slots).']], null, pos); return; }
            G.coins -= 99000; addItem('quest_cape', 1); addItem('quest_hood', 1); closeDialogue(); log('You buy the Quest point cape and hood.', { color: '#ffd24a' });
          }],
          ['Not now.', () => closeDialogue()],
        ], pos), pos);
      }
      return talk(base, null, pos);
    }
    default: {
      const lines = NPC_LINES[npcId];
      if (lines) {
        const [who, ...said] = lines;
        const shop = NPC_SHOPS[npcId];
        return talk(said.map((t) => [who, t]), shop ? () => choose('', [['Let\'s trade.', () => { closeDialogue(); openShop(shop); }], ['Goodbye.', () => closeDialogue()]], pos) : null, pos);
      }
      return talk([['Villager', 'Lovely weather today, isn\'t it?']], null, pos);
    }
  }
}

const NPC_LINES = {
  tavern_keeper: ['Barkeep Tilda', 'Welcome to the Gilded Goose! Hot food, cold milk and the best gossip in Lumhaven.'],
  scholar: ['Scholar Quill', 'Shh! This is a library. Though... did you know there are more than a dozen folk across the island who need a hero?', 'Check the Quest Board in the courtyard, and ask the townsfolk — everyone has a problem.'],
  villager: ['Villager', 'Lovely cottage, isn\'t it? The woods are full of trees to chop, and the pens are full of beasts if you fancy a fight.'],
  ge_clerk: ['Exchange Clerk', 'Welcome to the Grand Exchange! Buy and sell goods with adventurers across the realm.'],
  jarl: ['Jarl Hjalmar', 'Welcome to Hjalmar\'s Rest, southlander. Keep your cloak tight — the wolves grow bold when the snow falls.', 'Ice trolls roam the high peaks. Only fools and heroes climb up there.'],
  frostsmith: ['Brynja the Smith', 'My furnace never goes cold, even up here. Bring your ore, I\'ve an anvil going spare.', 'Dragon and infernal tools are rare boss drops; ask the Archmage about crystal ones.', 'Runite? You\'ll need a Smithing level of 85 and plenty of coal.'],
  frontier: ['Ulf the Trader', 'Tools, arrows and good fish. Everything a mountain trip needs.'],
  archmage: ['Archmage Seraphine', 'The Prism Spire gathers starlight into the great crystal above us.', 'Crystal tools are grown at the singing bowl by the waystone: a dragon tool, a crystal tool seed (the golems sometimes carry one) and 120 crystal shards, with Smithing and Crafting 76 — and finish Essence of Magic first.', 'The crystal golems guard the runite veins nearby. Bring strong magic — or a stronger sword.'],
  faequeen: ['Queen Elowen', 'Mortal, you stand in the Fae Circle. Speak softly; the wisps are listening.', 'The elder trees of Glimmerwood are older than your kingdom. Their wood sings when it is cut.'],
  highmarch_mayor: ['Lord Aldric', 'Highmarch welcomes you! The Iron Stag has watched over our city for three hundred years.', 'Our cathedral\'s altar will restore your prayer, and the bank serves all travellers.'],
  citizen: ['Citizen', 'Have you seen the Iron Stag in the plaza? They say it once walked.', 'The harbour road east leads to Saltmere. Lovely seafood!'],
  harbormaster: ['Harbour Master Coralie', 'Saltmere Harbor, finest port on the Sapphire Coast! Sharks feed off the end of the piers — bring a harpoon.', 'Mind the smugglers in the cove to the south.'],
  sailor: ['Sailor', 'Arr, the lighthouse keeps us off the rocks. One day I\'ll sail past the edge of the world.'],
  oasis_merchant: ['Merchant Zahra', 'Water, shade and fair prices — that is Qadir. What do you need, traveller?'],
  oasis_elder: ['Elder Kasim', 'The Obsidian Ziggurat was built before the sands came. Its wraiths still guard it.', 'And the great head buried to the west... some say it is still listening.'],
  mossmother: ['Old Mother Moss', 'Heh heh... runes, staves, whatever your heart desires, dearie.', 'The bog lurkers? Oh, they\'re only hungry. Like everyone.'],
  bogfisher: ['Fen the Fisher', 'Trout bite in the swamp pools if you\'ve bait. Watch out for lurkers.'],
  abbey_monk: ['Brother Ansel', 'The Wraith Lord haunts what remains of the abbey. Our altar still answers prayer, if you can reach it.'],
  armourer: ['Armourer Gage', 'Swords, plate and shields — forged in Highmarch, tested on trolls.'],
  merchant: ['Merchant Pell', 'Welcome to the Highmarch market! Tools, runes and supplies for the road.'],
  banker2: ['Banker', 'Good day. Your bank is shared across every booth in the realm — deposit here, withdraw anywhere.'],
  vale_farmer: ['Farmer Tamsin', 'The windmill turns all day long. Best wheat in the realm, this.'],
};
export function registerNpcLines(lines, shops) { Object.assign(NPC_LINES, lines); if (shops) Object.assign(NPC_SHOPS, shops); }
const NPC_SHOPS = { tavern_keeper: 'tavern', frontier: 'frontier', archmage: 'magic', mossmother: 'magic', harbormaster: 'fishing', oasis_merchant: 'general', armourer: 'armoury', merchant: 'general' };

// Quest kill/drop hooks --------------------------------------------------------
Bus.on('kill', (type) => {
  if (type === 'vazgoroth' && questStage('ashfall') === 4) {
    setQuestStage('ashfall', 5);
    log('Vaz\'goroth is banished back to the abyss! Return to Seer Mirela.', { color: '#ffd24a' });
  }
});
export function questDropsFor(type) {
  if (type === 'skeleton' && questStage('whispers') === 4 && !hasItem('ancestral_skull')) return [['ancestral_skull', 1]];
  return [];
}

// ============================================================================
// STARTER KITS
// ============================================================================
export function giveStarterKit(cls) {
  initInventory([]);
  initEquipment(null);
  const eq = (slot, id, qty = 1) => { G.equipment[slot] = { id, qty }; };
  eq('cape', 'adventurer_cape');
  if (G.profile.colors && G.profile.colors.hat) eq('head', { hood: 'adventurer_hood', wizard: 'adventurer_wizard' }[G.profile.colors.hatStyle] || 'adventurer_hat');      // the cap in the colour picked at character creation ("none" = bare head)
  eq('boots', 'leather_boots');
  if (cls === 'ranger') {
    eq('weapon', 'shortbow'); eq('ammo', 'bronze_arrow', 250);
  } else if (cls === 'mage') {
    eq('weapon', 'staff_of_air');
    addItem('mind_rune', 250);
    G.combat.autocast = 'wind_strike';
  } else {
    eq('weapon', 'bronze_sword'); eq('shield', 'bronze_kiteshield');
  }
  // A small OSRS-style start: the basic gathering tools and a little food. Everything else (knife, chisel, needle,
  // spade, bucket, rod...) is bought from the General Store or found.
  addItem('bronze_axe', 1);         // Woodcutting, Firemaking
  addItem('bronze_pickaxe', 1);     // Mining
  addItem('small_fishing_net', 1);  // Fishing (shrimp)
  addItem('tinderbox', 1);          // Firemaking
  addItem('hammer', 1);             // Smithing
  addItem('shrimp', 5);             // Food
  addItem('coins', 25);             // old-school: a new adventurer starts with 25 coins
  G.combat.style = 0;
}

Bus.on('itemPickup', (id) => { if (ITEMS[id]) popText(`You pick up ${id === 'coins' ? 'some coins' : 'the ' + ITEMS[id].name.toLowerCase()}.`); });

// Keep tabs fresh --------------------------------------------------------------
Bus.on('inventory', () => { renderInventory(); if (modalState && (modalState.type === 'bank' || modalState.type === 'shop')) refreshModal(); });
Bus.on('equipment', () => renderEquipment());
Bus.on('levelup', () => renderEquipment());
Bus.on('quest', () => updateQuestTracker());
Bus.on('inventory', () => updateQuestTracker());   // some steps depend on what you carry (e.g. the skull in Whispers in the Crypt)
