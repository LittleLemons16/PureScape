// ============================================================================
// PureScape — combat.js
// Melee / Ranged / Magic combat, enemy AI (wander, aggro, leash, respawn),
// hit splats, HP bars, projectiles, loot & ground items, prayers, spellbook,
// combat styles tab, player death and PvP hooks.
// ============================================================================
import * as THREE from 'three';
import { G, CONFIG, Bus, $, log, clamp, randInt, rand, dist2d, escapeHtml, angleLerp } from './config.js';
import { Audio } from './audio.js';
import { addXp, getLevel, boostedLevel, combatLevel, renderSkillsTab } from './skills.js';
import { ITEMS, addItem, removeItem, countItem, hasItem, canAdd, backpackFull, getBonuses, weaponDef, consumeAmmo, getIcon, questDropsFor, renderEquipment, farmAction } from './inventory.js';
import { createHumanoid, createCreature, setHumanoidGear, animateModel, playOneShot, meleeAnimFor, setOverheadIcon, mat, sphGeo } from './player.js';
import { ENEMY_SPAWNS, roadDist, registerEntity, unregisterEntity, syncProxy, makeTextSprite, makeHpBar, groundY, isWalkable, regionAt, findPath } from './world.js';
import { setProjectileLights } from './hdfx.js';
import { onPveDeath } from './deathrules.js';
import { seedDropFor } from './farming.js';
import { herbDropFor } from './herblore.js';
import { sendPvpHit, canAttackPlayer, notifyDeath, broadcastFx, sendMobs, sendMobDead } from './network.js';

// ============================================================================
// ENEMY DEFINITIONS
// ============================================================================
export const ENEMY_DEFS = {
  chicken: { name: 'Chicken', level: 2, hp: 10, att: 1, str: 1, def: 1, atkB: 0, defB: -20, maxHit: 1, speed: 4, aggro: 0, respawn: 15, model: 'chicken', wander: 4, examine: 'Yep, definitely a chicken.',
    drops: { always: [['bones', 1], ['raw_chicken', 1]], table: [['feather', 5, 15, 0.75], ['egg', 1, 1, 0.2]] } },
  sheep: { name: 'Sheep', level: 2, hp: 10, att: 1, str: 1, def: 1, atkB: 0, defB: -20, maxHit: 1, speed: 4, aggro: 0, respawn: 15, model: 'sheep', wander: 4, examine: 'Baa. A fluffy sheep from Giles\' farm.',
    drops: { always: [['bones', 1]], table: [['wool', 1, 2, 1]] } },
  cow: { name: 'Cow', level: 4, hp: 20, att: 2, str: 2, def: 2, atkB: 0, defB: -10, maxHit: 2, speed: 4, aggro: 0, respawn: 18, model: 'cow', wander: 5, examine: 'Converts grass to beef.',
    drops: { always: [['bones', 1], ['raw_beef', 1], ['cowhide', 1]], table: [] } },
  goblin: { name: 'Goblin', level: 5, hp: 25, att: 5, str: 5, def: 4, atkB: 0, defB: 0, maxHit: 4, speed: 4, aggro: 5, aggroCb: 20, respawn: 20, wander: 5, examine: 'An ugly green creature.',
    look: { build: 'goblin', scale: 0.8, skin: '#5a8a2a', tunic: '#6a4a2a', legs: '#4a3a1a', hair: null }, gear: { weapon: 'bronze_sword' },
    drops: { always: [['bones', 1]], table: [['coins', 5, 30, 0.55], ['bronze_sword', 1, 1, 0.05], ['bronze_med_helm', 1, 1, 0.05], ['iron_sword', 1, 1, 0.025], ['air_rune', 6, 15, 0.12], ['mind_rune', 4, 10, 0.12], ['bronze_arrow', 8, 15, 0.1], ['water_rune', 5, 10, 0.06], ['earth_rune', 5, 10, 0.06]] } },
  rat: { name: 'Giant rat', level: 3, hp: 12, att: 2, str: 2, def: 1, atkB: 0, defB: 0, maxHit: 2, speed: 3, aggro: 0, respawn: 12, model: 'wolf', color: '#6a6258', scale: 0.4, wander: 5, examine: 'Overgrown vermin.',
    drops: { always: [['bones', 1]], table: [['coins', 1, 8, 0.4]] } },
  giant_spider: { name: 'Giant spider', level: 9, hp: 32, att: 9, str: 8, def: 8, atkB: 0, defB: 0, maxHit: 6, speed: 4, aggro: 5, aggroCb: 30, respawn: 20, model: 'scorpion', spider: true, color: '#2a2a2e', scale: 1.0, wander: 5, examine: 'Eight legs, none of them friendly.',
    drops: { always: [], table: [['coins', 5, 25, 0.5], ['bronze_arrow', 5, 12, 0.1], ['air_rune', 4, 10, 0.1]] } },
  zombie: { name: 'Zombie', level: 13, hp: 45, att: 12, str: 12, def: 10, atkB: 0, defB: 0, maxHit: 8, speed: 5, aggro: 5, aggroCb: 40, respawn: 25, wander: 4, examine: 'Dead, but not very quiet about it.',
    look: { skin: '#7a9a6a', tunic: '#4a4a3a', legs: '#3a3a2a', shoes: '#2a2a20', hair: null },
    drops: { always: [['bones', 1]], table: [['coins', 10, 40, 0.6], ['iron_sword', 1, 1, 0.03], ['earth_rune', 5, 12, 0.1]] } },
  bear: { name: 'Brown bear', level: 14, hp: 50, att: 14, str: 14, def: 12, atkB: 0, defB: 4, maxHit: 9, speed: 4, aggro: 0, respawn: 25, model: 'wolf', color: '#6a4a2a', scale: 1.35, wander: 6, examine: 'A big, grumpy bear.',
    drops: { always: [['bones', 1]], table: [['cowhide', 1, 1, 0.5], ['raw_beef', 1, 1, 0.4], ['coins', 8, 30, 0.3]] } },
  wolf: { name: 'Grey wolf', level: 16, hp: 55, att: 16, str: 15, def: 13, atkB: 4, defB: 4, maxHit: 9, speed: 4, aggro: 6, aggroCb: 45, respawn: 22, model: 'wolf', color: '#8a8a92', scale: 1.0, wander: 6, examine: 'It circles, watching you.',
    drops: { always: [['bones', 1]], table: [['cowhide', 1, 1, 0.4], ['raw_beef', 1, 1, 0.3], ['coins', 8, 35, 0.3]] } },
  rock_crab: { name: 'Rock crab', level: 13, hp: 45, att: 11, str: 11, def: 14, atkB: 0, defB: 10, maxHit: 7, speed: 5, aggro: 3, aggroCb: 35, respawn: 20, model: 'scorpion', color: '#8a7a68', scale: 0.85, wander: 3, examine: 'Looks like a rock — until it moves.',
    drops: { always: [], table: [['coins', 8, 30, 0.5], ['raw_shrimp', 1, 2, 0.3], ['raw_lobster', 1, 1, 0.06]] } },
  dark_wizard: { name: 'Dark wizard', level: 20, hp: 50, att: 14, str: 10, def: 14, atkB: 0, defB: 4, maxHit: 12, speed: 5, aggro: 6, aggroCb: 50, respawn: 25, wander: 4, range: 6, magic: true, projColor: 0x9a40ff, examine: 'Dabbles in dark arts.',
    look: { skin: '#d8b090', tunic: '#2a1a3a', legs: '#2a1a3a', hair: '#1a1a1a' }, gear: { head: 'wizard_hat', body: 'wizard_robe', legs: 'wizard_skirt' },
    drops: { always: [['bones', 1]], table: [['coins', 15, 60, 0.6], ['mind_rune', 8, 20, 0.3], ['water_rune', 6, 15, 0.2], ['fire_rune', 6, 15, 0.2], ['chaos_rune', 2, 6, 0.1]] } },
  hill_giant: { name: 'Hill giant', level: 28, hp: 105, att: 28, str: 28, def: 26, atkB: 6, defB: 6, maxHit: 15, speed: 5, aggro: 0, respawn: 35, wander: 4, examine: 'A very large man.',
    look: { skin: '#b08a6a', tunic: '#6a4a2a', legs: '#4a3a1a', hair: '#3a2a1a', scale: 1.5 }, gear: {},
    drops: { always: [['big_bones', 1]], table: [['coins', 30, 120, 0.7], ['steel_sword', 1, 1, 0.04], ['steel_med_helm', 1, 1, 0.04], ['iron_arrow', 10, 30, 0.15], ['gold_ore', 1, 1, 0.08]] } },
  black_knight: { name: 'Black knight', level: 33, hp: 95, att: 34, str: 32, def: 36, atkB: 20, defB: 30, maxHit: 15, speed: 4, aggro: 6, aggroCb: 70, respawn: 35, wander: 3, examine: 'A knight in sinister black armour.',
    look: { skin: '#d8b090', tunic: '#1a1a1e', legs: '#1a1a1e', hair: null }, gear: { weapon: 'steel_sword', shield: 'steel_kiteshield', head: 'steel_med_helm', body: 'steel_platebody' },
    drops: { always: [['bones', 1]], table: [['coins', 40, 160, 0.7], ['steel_sword', 1, 1, 0.06], ['steel_platelegs', 1, 1, 0.04], ['mithril_med_helm', 1, 1, 0.03], ['steel_bar', 1, 2, 0.1]] } },
  moss_giant: { name: 'Moss giant', level: 42, hp: 150, att: 42, str: 42, def: 38, atkB: 10, defB: 10, maxHit: 22, speed: 5, aggro: 0, respawn: 40, wander: 4, examine: 'Covered in moss and ill temper.',
    look: { skin: '#5a7a3a', tunic: '#3a5a2a', legs: '#2a4a1a', hair: '#2a3a1a', scale: 1.6 }, gear: {},
    drops: { always: [['big_bones', 1]], table: [['coins', 60, 220, 0.7], ['mithril_sword', 1, 1, 0.04], ['mithril_med_helm', 1, 1, 0.04], ['mithril_ore', 1, 2, 0.1], ['coal', 3, 6, 0.2]] } },
  skeleton: { name: 'Skeleton', level: 18, hp: 65, att: 20, str: 20, def: 18, atkB: 10, defB: 10, maxHit: 11, speed: 4, aggro: 6, aggroCb: 45, respawn: 30, wander: 5, examine: 'Could do with gaining a few pounds.',
    look: { build: 'skeleton', skin: '#e8e2cc', tunic: '#e8e2cc', legs: '#e8e2cc', shoes: '#d8d0b8', hair: null }, gear: { weapon: 'iron_sword', shield: 'bronze_kiteshield' },
    drops: { always: [['bones', 1]], table: [['coins', 20, 80, 0.6], ['iron_sword', 1, 1, 0.06], ['steel_sword', 1, 1, 0.04], ['steel_med_helm', 1, 1, 0.04], ['steel_kiteshield', 1, 1, 0.03], ['steel_platebody', 1, 1, 0.015], ['iron_arrow', 10, 30, 0.15], ['gold_ore', 1, 1, 0.1], ['fire_rune', 5, 15, 0.1], ['chaos_rune', 2, 6, 0.06], ['coal', 1, 3, 0.08]] } },
  lesser_demon: { name: 'Lesser demon', level: 42, hp: 160, att: 45, str: 45, def: 40, atkB: 30, defB: 30, maxHit: 26, speed: 4, aggro: 7, aggroCb: 90, respawn: 45, wander: 5, demon: true, examine: 'Lesser, but still pretty big.',
    look: { build: 'demon', scale: 1.5, skin: '#a8281e', tunic: '#8a1e16', legs: '#6a1610', shoes: '#2a1a10', hair: null },
    drops: { always: [['big_bones', 1]], table: [['smouldering_stone', 1, 1, 0.004], ['coins', 80, 260, 0.7], ['mithril_sword', 1, 1, 0.06], ['mithril_med_helm', 1, 1, 0.05], ['mithril_kiteshield', 1, 1, 0.04], ['mithril_platelegs', 1, 1, 0.03], ['adamant_med_helm', 1, 1, 0.02], ['chaos_rune', 5, 15, 0.15], ['fire_rune', 20, 40, 0.15], ['mithril_ore', 1, 2, 0.1], ['amulet_of_strength', 1, 1, 0.015], ['lobster', 1, 2, 0.1]] } },
  vazgoroth: { name: 'Vaz\'goroth', level: 50, hp: 260, att: 55, str: 55, def: 50, atkB: 40, defB: 40, maxHit: 30, speed: 5, aggro: 8, aggroCb: 200, respawn: 60, wander: 3, demon: true, needsEmberbrand: true, examine: 'A demon of ash and flame. Only Emberbrand can harm it.',
    look: { build: 'demon', scale: 1.9, skin: '#5a0e0a', tunic: '#3a0806', legs: '#2a0604', shoes: '#1a0a06', hair: null },
    drops: { always: [['ancient_bones', 1], ['coins', 500, 1000]], table: [['smouldering_stone', 1, 1, 0.02], ['adamant_sword', 1, 1, 0.1], ['adamant_platebody', 1, 1, 0.05], ['amulet_of_power', 1, 1, 0.04], ['chaos_rune', 15, 30, 0.3]] } },
  gravewarden: { name: 'Gravewarden', level: 65, hp: 450, att: 70, str: 70, def: 65, atkB: 60, defB: 60, maxHit: 40, speed: 5, aggro: 10, aggroCb: 200, respawn: 90, wander: 2, boss: true, special: true, examine: 'The undying guardian of Hollowmere Crypt.',
    look: { build: 'knight', scale: 1.7, skin: '#2a2430', tunic: '#2a2430', legs: '#2a2430', hair: null }, gear: { weapon: 'gravewarden_blade', shield: 'rune_kiteshield' },
    drops: { always: [['ancient_bones', 1], ['coins', 800, 2000]], table: [['dragon_axe', 1, 1, 0.02], ['rune_sword', 1, 1, 0.08], ['rune_med_helm', 1, 1, 0.08], ['rune_platelegs', 1, 1, 0.06], ['rune_platebody', 1, 1, 0.04], ['rune_kiteshield', 1, 1, 0.05], ['warden_greaves', 1, 1, 0.06], ['gravewarden_blade', 1, 1, 0.02], ['adamant_ore', 2, 4, 0.25], ['swordfish', 2, 4, 0.25], ['mystic_staff', 1, 1, 0.04], ['yew_longbow', 1, 1, 0.05], ['rune_arrow', 20, 50, 0.15]] } },
  // ---- The far kingdoms --------------------------------------------------------
  bandit: { name: 'Desert bandit', level: 20, hp: 55, att: 20, str: 20, def: 16, atkB: 8, defB: 8, maxHit: 10, speed: 4, aggro: 6, aggroCb: 45, respawn: 25, wander: 5, examine: 'He wants your coins.',
    look: { tunic: '#c8a878', legs: '#6a4a2a', hair: '#2a1a10', skin: '#b07850' }, gear: { weapon: 'iron_sword' },
    drops: { always: [['bones', 1]], table: [['coins', 15, 70, 0.7], ['iron_sword', 1, 1, 0.05], ['steel_med_helm', 1, 1, 0.03], ['gold_ore', 1, 1, 0.08], ['iron_arrow', 10, 25, 0.12]] } },
  frost_wolf: { name: 'Frost wolf', level: 24, hp: 70, att: 25, str: 24, def: 20, atkB: 10, defB: 10, maxHit: 12, speed: 4, aggro: 7, aggroCb: 60, respawn: 25, model: 'wolf', wander: 6, examine: 'Its breath freezes in the air.',
    drops: { always: [['bones', 1]], table: [['cowhide', 1, 1, 0.5], ['coins', 10, 40, 0.5], ['raw_beef', 1, 1, 0.3]] } },
  wisp: { name: 'Glimmer wisp', level: 26, hp: 60, att: 28, str: 22, def: 30, atkB: 20, defB: 25, maxHit: 12, speed: 4, aggro: 6, aggroCb: 60, respawn: 22, model: 'wisp', wander: 6, range: 6, magic: true, projColor: 0x8affee, examine: 'A spark of fae light. It does not like strangers.',
    drops: { always: [], table: [['air_rune', 10, 30, 0.4], ['water_rune', 10, 25, 0.3], ['earth_rune', 10, 25, 0.3], ['chaos_rune', 2, 8, 0.25], ['coins', 20, 60, 0.4], ['elder_logs', 1, 1, 0.03]] } },
  pirate: { name: 'Smuggler', level: 32, hp: 90, att: 34, str: 32, def: 30, atkB: 18, defB: 16, maxHit: 15, speed: 4, aggro: 6, aggroCb: 70, respawn: 30, wander: 4, examine: 'Smells of rum and salt.',
    look: { tunic: '#a02a2a', legs: '#1a1a1a', hair: '#1a1a1a', skin: '#c89070', beard: '#1a1a1a' }, gear: { weapon: 'steel_sword' },
    drops: { always: [['bones', 1]], table: [['coins', 40, 150, 0.8], ['steel_sword', 1, 1, 0.06], ['mithril_med_helm', 1, 1, 0.03], ['raw_lobster', 1, 2, 0.15], ['swordfish', 1, 1, 0.1], ['gold_bar', 1, 1, 0.06]] } },
  scorpion: { name: 'Sand scorpion', level: 34, hp: 95, att: 36, str: 34, def: 32, atkB: 20, defB: 30, maxHit: 16, speed: 4, aggro: 6, aggroCb: 75, respawn: 25, model: 'scorpion', wander: 5, examine: 'Mind the stinger.',
    drops: { always: [], table: [['coins', 20, 80, 0.5], ['gold_ore', 1, 2, 0.15], ['mithril_ore', 1, 1, 0.08]] } },
  bog_lurker: { name: 'Bog lurker', level: 40, hp: 140, att: 42, str: 42, def: 36, atkB: 24, defB: 24, maxHit: 20, speed: 4, aggro: 6, aggroCb: 90, respawn: 30, wander: 5, examine: 'Something slimy that lives in the mire.',
    look: { build: 'goblin', scale: 1.35, skin: '#4a6a3a', tunic: '#3a4a2a', legs: '#2a3a1a', hair: null },
    drops: { always: [['big_bones', 1]], table: [['coins', 40, 140, 0.6], ['fishing_bait', 10, 30, 0.3], ['adamant_ore', 1, 1, 0.08], ['raw_trout', 1, 2, 0.2], ['mithril_kiteshield', 1, 1, 0.03]] } },
  ghost: { name: 'Duskhollow ghost', level: 46, hp: 150, att: 48, str: 46, def: 42, atkB: 28, defB: 34, maxHit: 22, speed: 4, aggro: 7, aggroCb: 100, respawn: 30, wander: 5, magic: true, range: 5, projColor: 0xc8b0ff, examine: 'A lost soul of the abbey.',
    look: { build: 'ghost', tunic: '#cfd8ff', legs: '#cfd8ff', skin: '#e0e8ff', hair: null },
    drops: { always: [], table: [['coins', 60, 180, 0.7], ['chaos_rune', 5, 15, 0.3], ['holy_symbol', 1, 1, 0.02], ['big_bones', 1, 1, 0.4]] } },
  ice_troll: { name: 'Ice troll', level: 52, hp: 200, att: 55, str: 58, def: 48, atkB: 30, defB: 40, maxHit: 30, speed: 5, aggro: 7, aggroCb: 110, respawn: 40, wander: 4, examine: 'Big, blue and grumpy.',
    look: { scale: 1.9, skin: '#9ab0c8', tunic: '#5a6a80', legs: '#4a5a70', shoes: '#3a4a5a', hair: null },
    drops: { always: [['big_bones', 1]], table: [['coins', 60, 220, 0.7], ['mithril_ore', 1, 3, 0.2], ['adamant_ore', 1, 2, 0.12], ['raw_shark', 1, 1, 0.1], ['adamant_platelegs', 1, 1, 0.03], ['rune_med_helm', 1, 1, 0.01], ['frozen_key', 1, 1, 0.2]] } },
  sand_wraith: { name: 'Sand wraith', level: 58, hp: 210, att: 60, str: 58, def: 54, atkB: 36, defB: 44, maxHit: 30, speed: 5, aggro: 8, aggroCb: 130, respawn: 40, wander: 4, magic: true, range: 6, projColor: 0xe8c070, examine: 'Dust given terrible purpose.',
    look: { build: 'ghost', scale: 1.3, tunic: '#d8c090', legs: '#d8c090', skin: '#e8d8a8', hair: null },
    drops: { always: [], table: [['coins', 100, 300, 0.8], ['chaos_rune', 10, 25, 0.3], ['gold_bar', 1, 2, 0.15], ['adamant_sword', 1, 1, 0.04], ['mystic_staff', 1, 1, 0.01]] } },
  crystal_golem: { name: 'Crystal golem', level: 64, hp: 260, att: 66, str: 64, def: 70, atkB: 40, defB: 60, maxHit: 34, speed: 5, aggro: 8, aggroCb: 140, respawn: 45, wander: 3, examine: 'Living crystal. Very hard to hurt.',
    look: { scale: 1.8, skin: '#7fe8ff', tunic: '#4ac8e8', legs: '#3aa8c8', shoes: '#2a88a8', hair: null },
    drops: { always: [['crystal_shard', 6, 14], ], table: [['crystal_tool_seed', 1, 1, 0.012], ['coins', 120, 400, 0.8], ['runite_ore', 1, 1, 0.04], ['chaos_rune', 15, 30, 0.3], ['air_rune', 50, 120, 0.3], ['rune_arrow', 10, 30, 0.12]] } },
  fire_elemental: { name: 'Fire elemental', level: 72, hp: 300, att: 74, str: 72, def: 64, atkB: 50, defB: 50, maxHit: 38, speed: 5, aggro: 9, aggroCb: 160, respawn: 45, wander: 4, demon: true, magic: true, range: 6, projColor: 0xff6a1a, examine: 'Living flame from the heart of Mount Cinder.',
    look: { build: 'demon', scale: 1.6, skin: '#ff7a20', tunic: '#c04010', legs: '#802008', shoes: '#401004', hair: null },
    drops: { always: [], table: [['fire_rune', 60, 200, 0.6], ['coins', 150, 500, 0.8], ['runite_ore', 1, 1, 0.03], ['rune_platelegs', 1, 1, 0.02]] } },
  wraith_lord: { name: 'Wraith Lord', level: 82, hp: 600, att: 84, str: 84, def: 76, atkB: 64, defB: 64, maxHit: 45, speed: 5, aggro: 10, aggroCb: 200, respawn: 120, wander: 2, boss: true, special: true,
    specialMsg: 'The Wraith Lord unleashes a wail of the dead!', specialColor: 0x9aff9a, examine: 'The fallen abbot of Duskhollow, bound to his ruined abbey.',
    look: { build: 'ghost', scale: 2.1, tunic: '#4a7a5a', legs: '#4a7a5a', skin: '#9affb0', hair: null }, gear: { weapon: 'gravewarden_blade' },
    drops: { always: [['ancient_bones', 1], ['coins', 1000, 3000]], table: [['abyssal_key', 1, 1, 0.5], ['wraith_cloak', 1, 1, 0.08], ['rune_sword', 1, 1, 0.08], ['rune_platebody', 1, 1, 0.04], ['runite_ore', 2, 3, 0.3], ['holy_symbol', 1, 1, 0.1]] } },
  ember_drake: { name: 'Ember Drake', level: 92, hp: 900, att: 94, str: 96, def: 88, atkB: 80, defB: 80, maxHit: 52, speed: 5, aggro: 12, aggroCb: 200, respawn: 150, wander: 2, boss: true, special: true, demon: true, model: 'drake', color: '#7a1a10', scale: 1.7, radius: 1.8, breath: true,
    specialMsg: 'The Ember Drake breathes a torrent of fire!', specialColor: 0xff5a10, examine: 'The great drake of Mount Cinder. Its scales glow like coals.',
    look: { build: 'demon', scale: 2.7, skin: '#6a1410', tunic: '#3a0808', legs: '#2a0606', shoes: '#1a0404', hair: null },
    drops: { always: [['drake_bones', 1], ['coins', 2000, 5000]], table: [['dragon_pickaxe', 1, 1, 0.02], ['drakescale_shield', 1, 1, 0.06], ['ember_staff', 1, 1, 0.05], ['rune_platebody', 1, 1, 0.08], ['rune_kiteshield', 1, 1, 0.08], ['runite_ore', 3, 5, 0.4], ['shark', 3, 6, 0.3]] } },
  // ---- Dungeon dwellers ------------------------------------------------------------
  frost_wraith: { name: 'Frost wraith', level: 66, hp: 240, att: 66, str: 64, def: 60, atkB: 44, defB: 48, maxHit: 32, speed: 5, aggro: 9, aggroCb: 999, respawn: 600, wander: 3, magic: true, range: 6, projColor: 0xbfe8ff, examine: 'A spirit frozen mid-scream.',
    look: { build: 'ghost', scale: 1.4, tunic: '#bfe8ff', legs: '#bfe8ff', skin: '#e8f8ff', hair: null },
    drops: { always: [], table: [['coins', 150, 400, 0.8], ['runite_ore', 1, 1, 0.02], ['shark', 1, 2, 0.2], ['frozen_key', 1, 1, 0.02]] } },
  void_knight: { name: 'Void knight', level: 78, hp: 320, att: 80, str: 80, def: 74, atkB: 60, defB: 60, maxHit: 40, speed: 5, aggro: 9, aggroCb: 999, respawn: 600, wander: 3, examine: 'Armour with nothing inside but hunger.',
    look: { build: 'knight', scale: 1.6, skin: '#2a2430', tunic: '#2a2430', legs: '#2a2430', hair: null }, gear: { weapon: 'rune_sword', shield: 'rune_kiteshield' },
    drops: { always: [['big_bones', 1]], table: [['coins', 200, 500, 0.8], ['rune_med_helm', 1, 1, 0.04], ['runite_ore', 1, 1, 0.03], ['chaos_rune', 20, 40, 0.3]] } },
  frostfang: { name: 'Frostfang', level: 105, hp: 1200, att: 100, str: 100, def: 92, atkB: 80, defB: 80, maxHit: 55, speed: 5, aggro: 14, aggroCb: 999, respawn: 600, wander: 2, boss: true, special: true,
    model: 'wolf', color: '#e8f4ff', scale: 3.4, radius: 2.0, breath: true, specialMsg: 'Frostfang howls and breathes a storm of ice!', specialColor: 0x9fe8ff, examine: 'The great white wolf of the deep caverns.',
    drops: { always: [['drake_bones', 1], ['coins', 3000, 8000]], table: [['frostfang_chest', 1, 1, 0.15], ['runite_ore', 3, 6, 0.5], ['shark', 4, 8, 0.5], ['rune_platebody', 1, 1, 0.1], ['amulet_of_power', 1, 1, 0.08]] } },
  hollow_king: { name: 'The Hollow King', level: 120, hp: 1600, att: 115, str: 118, def: 105, atkB: 90, defB: 90, maxHit: 62, speed: 5, aggro: 14, aggroCb: 999, respawn: 600, wander: 2, boss: true, special: true,
    specialMsg: 'The Hollow King hurls a bolt of pure void!', specialColor: 0xb040ff, examine: 'A crowned shell that rules the Abyssal Vault.',
    look: { build: 'knight', scale: 2.6, skin: '#2a2430', tunic: '#2a2430', legs: '#2a2430', hair: null }, gear: { weapon: 'gravewarden_blade', shield: 'rune_kiteshield', head: 'voidwalker_hood' },
    drops: { always: [['ancient_bones', 1], ['coins', 5000, 12000]], table: [['voidwalker_chest', 1, 1, 0.15], ['wraith_cloak', 1, 1, 0.1], ['ember_staff', 1, 1, 0.05], ['runite_ore', 4, 8, 0.5], ['rune_platelegs', 1, 1, 0.12]] } },
};

// ============================================================================
// PRAYERS & SPELLS
// ============================================================================
export const PRAYERS = [
  { id: 'stone_skin', name: 'Stone Skin', level: 1, icon: '🪨', desc: '+5% Defence', drain: 5, def: 1.05, group: 'def' },
  { id: 'ox_strength', name: 'Ox Strength', level: 4, icon: '🐂', desc: '+5% Strength', drain: 5, str: 1.05, group: 'str' },
  { id: 'keen_eye', name: 'Keen Eye', level: 7, icon: '👁️', desc: '+5% Attack', drain: 5, atk: 1.05, group: 'atk' },
  { id: 'hawk_sight', name: 'Hawk Sight', level: 8, icon: '🦅', desc: '+5% Ranged', drain: 5, rng: 1.05, group: 'rng' },
  { id: 'arcane_focus', name: 'Arcane Focus', level: 9, icon: '🔮', desc: '+5% Magic', drain: 5, mag: 1.05, group: 'mag' },
  { id: 'iron_hide', name: 'Iron Hide', level: 10, icon: '🛡️', desc: '+10% Defence', drain: 10, def: 1.1, group: 'def' },
  { id: 'bull_strength', name: 'Bull Strength', level: 13, icon: '💪', desc: '+10% Strength', drain: 10, str: 1.1, group: 'str' },
  { id: 'rapid_heal', name: 'Rapid Heal', level: 16, icon: '💗', desc: '2× HP regeneration', drain: 3 },
  { id: 'ward_of_steel', name: 'Ward of Steel', level: 25, icon: '⚔️', desc: 'Protect from Melee (overhead)', drain: 20, overhead: 'ward' },
];
export const SPELLS = [
  { id: 'home_teleport', name: 'Home Teleport', level: 1, icon: '🏰', runes: {}, teleport: true },
  { id: 'wind_strike', name: 'Wind Strike', level: 1, icon: '💨', el: 'air', max: 6, xp: 5.5, runes: { air_rune: 1, mind_rune: 1 } },
  { id: 'water_strike', name: 'Water Strike', level: 5, icon: '💧', el: 'water', max: 8, xp: 7.5, runes: { air_rune: 1, water_rune: 1, mind_rune: 1 } },
  { id: 'earth_strike', name: 'Earth Strike', level: 9, icon: '🪨', el: 'earth', max: 10, xp: 9.5, runes: { air_rune: 1, earth_rune: 2, mind_rune: 1 } },
  { id: 'fire_strike', name: 'Fire Strike', level: 13, icon: '🔥', el: 'fire', max: 12, xp: 11.5, runes: { air_rune: 2, fire_rune: 3, mind_rune: 1 } },
  { id: 'wind_bolt', name: 'Wind Bolt', level: 17, icon: '🌪️', el: 'air', max: 16, xp: 13.5, runes: { air_rune: 2, chaos_rune: 1 } },
  { id: 'water_bolt', name: 'Water Bolt', level: 23, icon: '🌊', el: 'water', max: 19, xp: 16.5, runes: { air_rune: 2, water_rune: 2, chaos_rune: 1 } },
  { id: 'earth_bolt', name: 'Earth Bolt', level: 29, icon: '⛰️', el: 'earth', max: 22, xp: 19.5, runes: { air_rune: 2, earth_rune: 3, chaos_rune: 1 } },
  { id: 'fire_bolt', name: 'Fire Bolt', level: 35, icon: '☄️', el: 'fire', max: 26, xp: 22.5, runes: { air_rune: 3, fire_rune: 4, chaos_rune: 1 } },
];
const SPELL_BY_ID = Object.fromEntries(SPELLS.map((s) => [s.id, s]));
/** Lets content modules add spells after load. */
export function registerSpells(list) { for (const sp of list) { if (!SPELL_BY_ID[sp.id]) { SPELLS.push(sp); SPELL_BY_ID[sp.id] = sp; } } }
const EL_COLOR = { air: 0xe8f4ff, water: 0x3a8ae8, earth: 0x8a6a2a, fire: 0xff6a1a };

export const STYLES = {
  melee: [{ name: 'Accurate', sub: 'Attack XP', skill: 'attack', atk: 3 }, { name: 'Aggressive', sub: 'Strength XP', skill: 'strength', str: 3 }, { name: 'Controlled', sub: 'Shared XP', skill: 'shared', atk: 1, str: 1, def: 1 }, { name: 'Defensive', sub: 'Defence XP', skill: 'defence', def: 3 }],
  ranged: [{ name: 'Accurate', sub: 'Ranged XP', skill: 'ranged', rng: 3 }, { name: 'Rapid', sub: 'Faster attacks', skill: 'ranged', rapid: true }, { name: 'Longrange', sub: 'Ranged + Defence XP', skill: 'ranged', long: true, def: 3 }],
  magic: [{ name: 'Autocast', sub: 'Magic XP', skill: 'magic' }],
};

// ============================================================================
// STATE
// ============================================================================
const delayed = [];
const projectiles = [];
const splats = [];
let enemySeq = 0;
const _v = new THREE.Vector3();

function after(sec, fn) { delayed.push({ at: G.time + sec, fn }); }

// ============================================================================
// ENEMIES
// ============================================================================
const lazySpawns = [];
function offRoad(x, z) {
  if (roadDist(x, z) > 5.5) return [x, z];
  for (let r = 3; r <= 24; r += 3) for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2, nx = x + Math.sin(a) * r, nz = z + Math.cos(a) * r;
    if (roadDist(nx, nz) > 5.5 && isWalkable(nx, nz)) return [nx, nz];
  }
  return [x, z];
}
function makeSpawn(s) {
  let [x, z] = s.dg ? [s.x, s.z] : offRoad(s.x, s.z);
  for (let r = 1; r < 12 && !isWalkable(x, z); r++) {
    const a = r * 2.4;
    if (isWalkable(s.x + Math.sin(a) * r, s.z + Math.cos(a) * r)) { x = s.x + Math.sin(a) * r; z = s.z + Math.cos(a) * r; }
  }
  if (!isWalkable(x, z)) return null;
  const e = createEnemy(s.type, x, z);
  e.spawn = { x, z };
  e.lazy = s;
  e.sid = s.sid;
  adoptRemote(e);
  return e;
}
let streamT = 0;
/** Wide-world monsters are created only when you come near, and removed again when you leave. */
function streamEnemies(dt) {
  streamT -= dt;
  if (streamT > 0 || !G.player) return;
  streamT = 0.8;
  const px = G.player.pos.x, pz = G.player.pos.z;
  let liveCount = G.enemies.filter((e) => e.lazy).length;
  for (const s of lazySpawns) {
    const d = Math.hypot(s.x - px, s.z - pz);
    if (!s.live && d < 135 && liveCount < 420) { s.live = makeSpawn(s); if (!s.live) s.x = 1e9; else liveCount++; }
  }
  for (let i = G.enemies.length - 1; i >= 0; i--) {
    const e = G.enemies[i];
    if (!e.lazy || e.dead || e.target || e.returning) continue;
    if (Math.hypot(e.pos.x - px, e.pos.z - pz) > 210) {
      G.scene.remove(e.model.root); unregisterEntity(e); G.enemies.splice(i, 1); e.lazy.live = null;
      e.model.root.traverse((o) => { if (o.isSprite && o.material) { o.material.map?.dispose(); o.material.dispose(); } }); // free the name-plate textures
    }
  }
}
export function spawnEnemies() {
  ENEMY_SPAWNS.forEach((sp, i) => { sp.sid = i; });
  for (const s of ENEMY_SPAWNS) {
    if (!ENEMY_DEFS[s.type]) continue;
    if (s.lazy) { lazySpawns.push(s); continue; }
    let [x, z] = s.dg ? [s.x, s.z] : offRoad(s.x, s.z);
    for (let r = 1; r < 12 && !isWalkable(x, z); r++) {
      const a = r * 2.4;
      if (isWalkable(s.x + Math.sin(a) * r, s.z + Math.cos(a) * r)) { x = s.x + Math.sin(a) * r; z = s.z + Math.cos(a) * r; }
    }
    const e = createEnemy(s.type, x, z);
    e.spawn = { x, z };
    e.sid = s.sid;
    if (s.dg) { e.dg = s.dg; e.room = s.room; e.respawnOverride = 1e9; }
  }
}

function levelColor(lvl) {
  const d = lvl - combatLevel();
  if (d <= -10) return '#00ff00';
  if (d <= -6) return '#40ff00';
  if (d <= -3) return '#80ff00';
  if (d <= 0) return '#c0ff00';
  if (d < 3) return '#ffff00';
  if (d < 6) return '#ff8000';
  if (d < 10) return '#ff4000';
  return '#ff0000';
}

export function createEnemy(type, x, z) {
  const def = ENEMY_DEFS[type];
  let model;
  if (def.model) model = createCreature(def.model, { color: def.color, scale: def.scale, spider: def.spider });
  else {
    model = createHumanoid(def.look);
    setHumanoidGear(model, def.gear || {}, { tunic: def.look.tunic, legs: def.look.legs });
  }
  const y = groundY(x, z);
  model.root.position.set(x, y, z);
  model.root.rotation.y = Math.random() * 6;
  G.scene.add(model.root);
  const sc = model.root.scale.y || 1;
  const plate = makeTextSprite('', { parts: [{ text: def.name + ' ', color: '#ffff00' }, { text: `(level-${def.level})`, color: '#ffffff' }], worldHeight: 0.3 });
  plate.position.y = (model.height + 0.35) / sc;
  plate.scale.multiplyScalar(1 / sc);
  model.root.add(plate);
  const bar = makeHpBar(def.boss ? 1.6 : 1.0);
  bar.group.position.y = (model.height + 0.7) / sc;
  bar.group.scale.multiplyScalar(1 / sc);
  model.root.add(bar.group);
  const e = {
    kind: 'enemy', eid: ++enemySeq, type, def, name: def.name, level: def.level, pos: new THREE.Vector3(x, y, z), spawn: { x, z },
    hp: hpFor(def, type), maxHp: hpFor(def, type), model, plate, bar, dead: false, respawnAt: 0, target: null, attackTimer: 0, moveTarget: null,
    nextWander: G.time + Math.random() * 5, lastHitAt: -99, returning: false, rot: model.root.rotation.y, attacks: 0,
    radius: def.radius || (def.boss ? 1.0 : def.model === 'cow' ? 0.9 : def.look?.build === 'demon' ? 0.9 : 0.5),
    height: model.height, moves: true, minimap: '#ff2020',
    options: () => e.dead ? [] : [
      { label: 'Attack', html: `<span class="cm-verb">Attack</span> <span style="color:#ffff00">${escapeHtml(def.name)}</span> <span style="color:${levelColor(def.level)}">(level-${def.level})</span>`, instant: true, fn: () => attackTarget(e) },
      ...(def.model === 'sheep' ? [{ label: 'Shear', target: def.name, color: '#ffff00', fn: () => farmAction('shear', e) }] : []),
      { label: 'Examine', target: def.name, color: '#ffff00', instant: true, fn: () => log(def.examine) },
      ...(def.drops && (def.drops.table || []).length ? [{ label: 'Drops', target: def.name, color: '#ffff00', instant: true, fn: () => Bus.emit('showDrops', type) }] : []),
    ],
  };
  e.hitR = e.radius + 0.3;
  registerEntity(e);
  G.enemies.push(e);
  return e;
}

// ---- shared monsters (online): other players' fights are mirrored here ------------------
const remoteMobs = new Map(); // sid -> { x, z, hp, f, t, dead, tdead }
const bySid = () => { const m = new Map(); for (const e of G.enemies) if (e.sid !== undefined) m.set(e.sid, e); return m; };
function adoptRemote(e) {
  const r = remoteMobs.get(e.sid);
  if (!r) return;
  if (r.dead && G.time - r.tdead < e.def.respawn) { e.dead = true; e.respawnAt = r.tdead + e.def.respawn; e.model.root.visible = false; e.bar.group.visible = false; }
  else if (!r.dead && G.time - r.t < 2) { e.remote = r; e.pos.set(r.x, groundY(r.x, r.z), r.z); e.hp = Math.min(e.maxHp, r.hp); }
}
export function applyRemoteMobs(list) {
  const map = bySid();
  for (const m of list) {
    if (!Array.isArray(m) || m.length < 5) continue;
    const [sid, x, z, hp, f] = m;
    const r = { x: +x, z: +z, hp: +hp, f: +f, t: G.time, dead: false };
    remoteMobs.set(sid, r);
    const e = map.get(sid);
    if (e && !e.dead && e.target !== G.player) {
      if (r.hp < e.hp) { hitsplat(e, Math.round(e.hp - r.hp), 'hit'); e.bar.group.visible = true; e.lastHitAt = G.time; }
      e.remote = r; e.hp = Math.min(e.hp, r.hp) || r.hp; e.bar.set(e.hp / e.maxHp);
    }
  }
}
export function applyRemoteMobDead(sid) {
  const r = remoteMobs.get(sid) || {};
  r.dead = true; r.tdead = G.time; remoteMobs.set(sid, r);
  const e = bySid().get(sid);
  if (!e || e.dead) return;
  e.dead = true; e.remote = null;
  e.respawnAt = G.time + (e.respawnOverride || e.def.respawn);
  e.target = null; e.moveTarget = null; e.bar.group.visible = false;
  if (G.player.combatTarget === e) G.player.combatTarget = null;
  const x = e.pos.x, z = e.pos.z;
  after(1.0, () => { e.model.root.visible = false; if (G.fx) G.fx.burst(x, e.pos.y + 0.6, z, { count: 16, color: 0x888888, speed: 1.6, up: 1.5, life: 0.8, size: 0.25, gravity: -0.5 }); });
}
let mobSend = 0;
function broadcastMobs(dt) {
  mobSend -= dt;
  if (mobSend > 0 || G.mode !== 'online') return;
  mobSend = 0.25;
  const list = [];
  for (const e of G.enemies) if (!e.dead && e.sid !== undefined && (e.target === G.player || G.player.combatTarget === e)) list.push([e.sid, +e.pos.x.toFixed(1), +e.pos.z.toFixed(1), Math.ceil(e.hp), 1]);
  if (list.length) sendMobs(list.slice(0, 12));
}

/** Bring every monster of a dungeon back to full health at its post (used when a run starts). */
export function resetDungeonEnemies(dg) {
  for (const e of G.enemies) if (e.dg === dg) { respawnEnemy(e); e.pos.set(e.spawn.x, groundY(e.spawn.x, e.spawn.z), e.spawn.z); }
}
function respawnEnemy(e) {
  e.dead = false;
  e.hp = e.maxHp;
  e.pos.set(e.spawn.x, groundY(e.spawn.x, e.spawn.z), e.spawn.z);
  e.model.root.visible = true;
  e.model.root.rotation.set(0, Math.random() * 6, 0);
  e.model.body.rotation.set(0, 0, 0);
  e.model.oneShot = null;
  e.target = null;
  e.returning = false;
  e.bar.group.visible = false;
  e.attacks = 0;
  if (G.fx) G.fx.burst(e.pos.x, e.pos.y + 0.5, e.pos.z, { count: 14, color: 0xbbbbff, speed: 1.5, up: 2, life: 0.8, size: 0.2, gravity: 0 });
}

function moveEnemy(e, tx, tz, speed, dt) {
  const dx = tx - e.pos.x, dz = tz - e.pos.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.05) return false;
  const st = Math.min(d, speed * dt);
  const nx = e.pos.x + dx / d * st, nz = e.pos.z + dz / d * st;
  let moved = false;
  if (isWalkable(nx, nz)) { e.pos.x = nx; e.pos.z = nz; moved = true; }
  else if (isWalkable(nx, e.pos.z)) { e.pos.x = nx; moved = true; }
  else if (isWalkable(e.pos.x, nz)) { e.pos.z = nz; moved = true; }
  e.rot = angleLerp(e.rot, Math.atan2(dx, dz), Math.min(1, dt * 10));
  return moved;
}

let foe = null;
function enemyTick(e) {
  const p = G.player;
  const def = e.def;
  if (e.dead) {
    if (G.time >= e.respawnAt) respawnEnemy(e);
    return;
  }
  if (e.remote) {
    if (G.time - e.remote.t < 1.6 && e.target !== p) {   // another player is fighting it: mirror their fight
      const dx = e.remote.x - e.pos.x, dz = e.remote.z - e.pos.z, d = Math.hypot(dx, dz);
      if (d > 0.05) { const st = Math.min(d, 6 * 0.6); e.pos.x += dx / d * st; e.pos.z += dz / d * st; e.rot = angleLerp(e.rot, Math.atan2(dx, dz), 0.4); e.model.root.rotation.y = e.rot; }
      if (G.tickCount % 4 === 0) playOneShot(e.model, e.model.type === 'creature' ? 'peck' : meleeAnimFor(ITEMS[e.def.gear && e.def.gear.weapon] || ITEMS[e.def.look && e.def.look.gear && e.def.look.gear.weapon] || { id: 'x', icon: { shape: 'sword' } }));
      return;
    }
    e.remote = null;
  }
  if (e.attackTimer > 0) e.attackTimer--;
  const pd = dist2d(e.pos.x, e.pos.z, p.pos.x, p.pos.z);
  const fromSpawn = dist2d(e.pos.x, e.pos.z, e.spawn.x, e.spawn.z);
  if (e.target && foe && foe !== e && e.target === p) { e.target = null; e.moveTarget = null; e.nextWander = 0; return; }   // someone else is already fighting you: stand down and go back to wandering
  if (e.target) {
    if (p.dead || fromSpawn > 18 || pd > 24 || regionAt(p.pos.x, p.pos.z).safe) {
      e.target = null; e.returning = true; e.moveTarget = { x: e.spawn.x, z: e.spawn.z };
      return;
    }
    const reach = (e.def.range || 1.25) + e.radius + 0.4;
    if (pd > reach) {
      const k = (pd - reach + 0.3) / pd;
      e.moveTarget = { x: e.pos.x + (p.pos.x - e.pos.x) * k, z: e.pos.z + (p.pos.z - e.pos.z) * k };
    } else {
      e.moveTarget = null;
      if (e.attackTimer <= 0) enemyAttack(e);
    }
    return;
  }
  if (e.returning) {
    if (fromSpawn < 1.5) { e.returning = false; e.hp = e.maxHp; e.bar.group.visible = false; }
    return;
  }
  if (def.aggro && !p.dead && (!foe || foe === e) && pd < def.aggro && combatLevel() < (def.aggroCb || 999) && !regionAt(p.pos.x, p.pos.z).safe) {
    e.target = p;
    return;
  }
  // Wandering follows the shared wall clock and the monster's id, so every player in the world sees the same monster
  // walk to the same spot at the same moment (no network traffic needed). Fights are mirrored separately.
  const waitingNow = foe && foe !== e && def.aggro && pd < def.aggro + 8;
  if (!waitingNow && e.sid !== undefined) {
    const per = 7, slot = Math.floor((Date.now() / 1000 + (e.sid % 97) * 0.731) / per);
    if (slot !== e.wSlot) {
      e.wSlot = slot;
      const h = (k) => { let x = Math.imul(e.sid + 1, 0x9E3779B1) ^ Math.imul(slot + 7, 0x85EBCA77) ^ Math.imul(k + 3, 0xC2B2AE3D); x ^= x >>> 15; x = Math.imul(x, 0x2C1B3C6D); x ^= x >>> 12; return (x >>> 0) / 4294967296; };
      if (h(0) < 0.75) {   // a quarter of the time it just stands there
        const a = h(1) * Math.PI * 2, r = Math.sqrt(h(2)) * (def.wander || 4);
        const tx = e.spawn.x + Math.sin(a) * r, tz = e.spawn.z + Math.cos(a) * r;
        if (isWalkable(tx, tz) && roadDist(tx, tz) > 4.5) e.moveTarget = { x: tx, z: tz };
      }
    }
    e.nextWander = G.time + 1;
    return;
  }
  if (G.time > e.nextWander) {
    const a = Math.random() * Math.PI * 2, r = Math.random() * (def.wander || 4);
    const tx = e.spawn.x + Math.sin(a) * r, tz = e.spawn.z + Math.cos(a) * r;
    if (isWalkable(tx, tz) && roadDist(tx, tz) > 4.5) e.moveTarget = { x: tx, z: tz };   // never wander onto roads
    // enemies kept out of a fight by single-way combat keep milling about instead of standing still
    const waiting = foe && foe !== e && def.aggro && pd < def.aggro + 8;
    e.nextWander = G.time + (waiting ? 0.8 + Math.random() * 1.8 : 3 + Math.random() * 7);
  }
}

const _mv = new THREE.Vector3();
/** A cone of fire/frost from the beast's mouth toward the player, for about half a second. */
function breathFx(e, color) {
  const cols = color === 0xff5a10 ? [0xff5a10, 0xffb030, 0xffe080, 0xff3000] : [color, 0xffffff, 0xd8f4ff];
  for (let i = 0; i < 9; i++) after(0.34 + i * 0.06, () => {
    if (!G.fx || !e.model || e.dead) return;
    const m = e.model, src = m.mouth || m.head;
    if (src) src.getWorldPosition(_mv); else _mv.set(e.pos.x, (e.pos.y || 0) + 1.5, e.pos.z);
    const p = G.player.pos, py = (G.player.model.root.position.y || 0) + 1.0;
    const dx = p.x - _mv.x, dy = py - _mv.y, dz = p.z - _mv.z, d = Math.hypot(dx, dy, dz) || 1, sp = d / 0.5;
    G.fx.burst(_mv.x, _mv.y, _mv.z, { count: 10, colors: cols, speed: 0.9, up: 0.2, life: 0.5, size: 0.35, gravity: -0.6, dir: [dx / d * sp, dy / d * sp, dz / d * sp] });
  });
}

function enemyAttack(e) {
  const p = G.player;
  const def = e.def;
  e.attackTimer = def.speed;
  e.attacks++;
  e.rot = Math.atan2(p.pos.x - e.pos.x, p.pos.z - e.pos.z);
  playOneShot(e.model, e.model.type === 'creature' ? 'peck' : meleeAnimFor(ITEMS[e.def.gear && e.def.gear.weapon] || ITEMS[e.def.look && e.def.look.gear && e.def.look.gear.weapon] || { id: 'x', icon: { shape: 'sword' } }));
  const special = def.special && e.attacks % 4 === 0;
  const atkRoll = (def.att + 9) * (def.atkB + 64);
  const b = getBonuses();
  const stance = currentStanceDef();
  const defRoll = (Math.floor(boostedLevel('defence') * prayerMult('def')) + stance + 8) * (b.def + 64);
  const hitChance = accuracy(atkRoll, special ? defRoll * 0.6 : defRoll);
  const base = Math.max(1, Math.round(def.maxHit * MOB_HIT));        // old-school sized hits against old-school sized hitpoints
  const maxHit = special ? Math.max(1, Math.round(base * 0.9)) : base;
  const dmg = Math.random() < hitChance ? randInt(0, maxHit) : 0;
  if (special && def.breath && e.model.jaw) {
    // a breath attack: the beast rears back and pours a stream of fire (or frost) over you
    playOneShot(e.model, 'breath');
    Audio.magic('fire');
    breathFx(e, def.specialColor || 0xff5a10);
    after(0.75, () => { damagePlayer(dmg, e, 'magic'); Audio.magicImpact(); });
    log(def.specialMsg, { color: '#d090ff' });
  } else if (special || def.magic) {
    // Magic attacks (and boss specials) ignore Ward of Steel
    Audio.magic('fire');
    launchProjectile(e.pos, () => p.pos, special ? (def.specialColor || 0xb060ff) : (def.projColor || 0xb060ff), 'magic', () => { damagePlayer(dmg, e, 'magic'); Audio.magicImpact(); });
    if (special) log(def.specialMsg || 'The Gravewarden hurls a bolt of soulfire!', { color: '#d090ff' });
  } else {
    Audio.slash();
    after(0.3, () => damagePlayer(dmg, e, 'melee'));
  }
}

// ============================================================================
// FORMULAS
// ============================================================================
function accuracy(a, d) {
  return a > d ? 1 - (d + 2) / (2 * (a + 1)) : a / (2 * (d + 1));
}
export function prayerMult(stat) {
  let m = 1;
  for (const pr of PRAYERS) if (G.prayers[pr.id] && pr[stat]) m = Math.max(m, pr[stat]);
  return m;
}
function currentStyleList() {
  const s = activeAttackStyle();
  return STYLES[s];
}
function stance() {
  const list = currentStyleList();
  return list[Math.min(G.combat.style, list.length - 1)];
}
function currentStanceDef() { return stance().def || 0; }

function activeSpell() {
  const w = weaponDef();
  if (G.player?.pendingSpell) return SPELL_BY_ID[G.player.pendingSpell];
  if (w.style === 'magic') return SPELL_BY_ID[G.combat.autocast || 'wind_strike'];
  return null;
}
export function activeAttackStyle() {
  if (G.player?.pendingSpell) return 'magic';
  return weaponDef().style;
}

/** Lantern Warden set (from the Lantern Siege): +10% damage with all four pieces. */
const wardenSet = () => ['warden_helm', 'warden_top', 'warden_legs', 'warden_boots'].every((id) => Object.values(G.equipment || {}).some((e) => e && e.id === id));
export function playerMaxHit(styleName) { const m = baseMaxHit(styleName); return wardenSet() ? Math.floor(m * 1.1) : m; }
function baseMaxHit(styleName) {
  const b = getBonuses();
  const st = stance();
  if (styleName === 'melee') {
    const eff = Math.floor(boostedLevel('strength') * prayerMult('str')) + (st.str || 0) + 8;
    return Math.floor(1.5 + eff * (b.str + 64) / 160);
  }
  if (styleName === 'ranged') {
    const eff = Math.floor(boostedLevel('ranged') * prayerMult('rng')) + (st.rng || 0) + 8;
    const ammo = G.equipment.ammo ? ITEMS[G.equipment.ammo.id].bonus.rngStr || 0 : 0;
    return Math.floor(1.5 + eff * (ammo + 64) / 160);
  }
  const sp = activeSpell() || SPELL_BY_ID.wind_strike;
  return Math.floor(sp.max * (1 + (b.magDmg || 0) / 100) * prayerMult('mag'));
}
function playerAttackRoll(styleName) {
  const b = getBonuses();
  const st = stance();
  if (styleName === 'melee') return (Math.floor(boostedLevel('attack') * prayerMult('atk')) + (st.atk || 0) + 8) * (b.atk + 64);
  if (styleName === 'ranged') return (Math.floor(boostedLevel('ranged') * prayerMult('rng')) + (st.rng || 0) + 8) * (b.rng + 64);
  return (Math.floor(boostedLevel('magic') * prayerMult('mag')) + 8) * (b.mag + 64);
}

// ============================================================================
// PLAYER ATTACKS
// ============================================================================
export function attackTarget(target) {
  const p = G.player;
  if (!p || p.dead) return;
  if (target.kind === 'player') {
    const why = canAttackPlayer(target);
    if (why !== true) { log(why, { color: '#ff6060' }); Audio.error(); return; }
  } else if (target.dead) return;
  p.action = null;
  p.pending = null;
  p.setTool(null);
  p.combatTarget = target;
  p.chaseAt = 0;
  combatStep(p, true);
}

function targetPos(t) { return t.pos; }
function targetAlive(t) {
  if (!t || t.removed) return false;
  if (t.kind === 'enemy') return !t.dead;
  if (t.kind === 'player') return t.hp > 0 && G.remotePlayers.has(t.id);
  return false;
}

function attackRange(styleName) {
  if (styleName === 'melee') return weaponDef().range || 1.6;
  const base = styleName === 'ranged' ? (weaponDef().range || 8) : 8.5;
  return base + (stance().long ? 2 : 0);
}

function combatStep(p, immediate) {
  const t = p.combatTarget;
  if (!targetAlive(t)) { p.combatTarget = null; return; }
  const styleName = activeAttackStyle();
  const tp = targetPos(t);
  const d = dist2d(p.pos.x, p.pos.z, tp.x, tp.z);
  const reach = attackRange(styleName) + (t.radius || 0.5);
  if (d > reach) {
    if (!p.path.length || G.time > (p.chaseAt || 0)) {
      const k = Math.max(0, (d - reach + 0.6) / d);
      const gx = p.pos.x + (tp.x - p.pos.x) * k, gz = p.pos.z + (tp.z - p.pos.z) * k;
      const path = findPath(p.pos.x, p.pos.z, gx, gz);
      p.path = path || [];
      p.chaseAt = G.time + 0.6;
      if (!path) { log('I can\'t reach that!'); p.combatTarget = null; }
    }
    return;
  }
  p.path = [];
  p.face(tp.x, tp.z);
  if (p.attackTimer > 0 && !immediate) return;
  if (p.attackTimer > 0) return;
  performAttack(p, t, styleName);
}

function performAttack(p, t, styleName) {
  const w = weaponDef();
  let speed = w.speed || 4;
  if (styleName === 'ranged' && stance().rapid) speed -= 1;
  const def = t.kind === 'enemy' ? t.def : null;
  let spell = null;
  if (styleName === 'ranged') {
    if (!G.equipment.ammo) { log('There is no ammo left in your quiver.', { color: '#ff6060' }); p.combatTarget = null; Audio.error(); return; }
  }
  if (styleName === 'magic') {
    spell = activeSpell();
    if (getLevel('magic') < spell.level) { log(`You need a Magic level of ${spell.level} to cast ${spell.name}.`, { color: '#ff6060' }); p.combatTarget = null; p.pendingSpell = null; return; }
    const missing = missingRunes(spell);
    if (missing) { log(`You do not have enough ${missing} to cast this spell.`, { color: '#ff6060' }); p.combatTarget = null; p.pendingSpell = null; Audio.error(); return; }
    consumeRunes(spell);
    speed = 5;
  }
  p.attackTimer = speed;
  p.inCombatUntil = G.time + 8;
  // Roll
  let atkRoll = playerAttackRoll(styleName);
  let maxHit = playerMaxHit(styleName);
  if (def && def.demon && w.demonbane) { atkRoll *= 1.25; maxHit = Math.floor(maxHit * 1.25); }
  let defRoll;
  if (t.kind === 'enemy') defRoll = (def.def + 9) * (def.defB + 64);
  else defRoll = ((t.profile?.levels?.defence || 1) + 9) * ((t.profile?.defB || 0) + 64);
  let dmg = Math.random() < accuracy(atkRoll, defRoll) ? randInt(0, maxHit) : 0;
  const missed = dmg === 0;
  if (def && def.needsEmberbrand && w.id !== 'emberbrand') dmg = 0;
  if (t.kind === 'enemy') dmg = Math.min(dmg, t.hp);
  const tp = t.pos;
  // Animation + projectile
  if (styleName === 'melee') {
    const an = meleeAnimFor(w);
    p.triggerAnim(an);
    Audio.slash();
    broadcastFx(an, tp);
    after(0.28, () => landHit(t, dmg, styleName, spell, missed));
  } else if (styleName === 'ranged') {
    const ammo = consumeAmmo();
    p.triggerAnim('shoot');
    Audio.bow();
    broadcastFx('shoot', tp);
    after(0.3, () => launchProjectile(p.pos, () => t.pos, 0xd8c8a0, 'arrow', () => landHit(t, dmg, styleName, null, missed)));
    // 30% of arrows can be picked up below the target
    if (ammo && t.kind === 'enemy' && Math.random() < 0.3) after(1.0, () => { if (!t.dead) spawnGroundItem(ammo, 1, t.pos.x + rand(-0.6, 0.6), t.pos.z + rand(-0.6, 0.6), { owner: 'me' }); });
  } else {
    p.triggerAnim('cast');
    Audio.magic(spell.el);
    broadcastFx('cast', tp, spell.el);
    if (G.fx) G.fx.burst(p.pos.x, p.pos.y + 1.4, p.pos.z, { count: 10, color: EL_COLOR[spell.el], speed: 1.5, up: 1, life: 0.5, size: 0.18, gravity: 0 });
    after(0.35, () => launchProjectile(p.pos, () => t.pos, EL_COLOR[spell.el], 'magic', () => { Audio.magicImpact(); landHit(t, dmg, styleName, spell, missed); }));
    if (p.pendingSpell) { p.pendingSpell = null; renderSpellbook(); }
  }
  if (def && def.needsEmberbrand && w.id !== 'emberbrand') log('Your attacks have no effect! Only Emberbrand can harm Vaz\'goroth.', { color: '#ff9040' });
}

function landHit(t, dmg, styleName, spell, missed) {
  if (t.kind === 'enemy') {
    if (t.dead) return;
    t.hp = Math.max(0, t.hp - dmg);
    t.lastHitAt = G.time;
    t.bar.group.visible = true;
    t.bar.set(t.hp / t.maxHp);
    hitsplat(t, dmg, missed && dmg === 0 ? 'miss' : 'hit');
    if (dmg > 0) Audio.hit(); else Audio.block();
    playOneShot(t.model, t.model.type === 'creature' ? 'flap' : 'hit');
    if (!t.target && !t.returning) t.target = G.player;
    else if (t.returning) { t.returning = false; t.target = G.player; }
    grantCombatXp(styleName, dmg, spell, t);
    if (t.hp <= 0) killEnemy(t);
  } else if (t.kind === 'player') {
    hitsplat(t, dmg, dmg === 0 ? 'miss' : 'hit');
    if (dmg > 0) Audio.hit();
    grantCombatXp(styleName, dmg, spell, t);
    sendPvpHit(t.id, dmg, styleName);
  }
}

// OSRS-equivalent hitpoints for each monster: combat XP is 4 per OSRS damage (1.33 Hitpoints),
// so a full kill gives the same XP as the matching OSRS monster.
const OSRS_HP = { rat: 5, giant_spider: 16, zombie: 24, bear: 28, wolf: 30, rock_crab: 30, dark_wizard: 22, hill_giant: 70, black_knight: 62, moss_giant: 95, chicken: 3, cow: 8, goblin: 10, skeleton: 35, lesser_demon: 79, vazgoroth: 90, gravewarden: 150, bandit: 32, frost_wolf: 42, wisp: 45, pirate: 58, scorpion: 55, bog_lurker: 90, ghost: 100, ice_troll: 110, sand_wraith: 120, crystal_golem: 100, fire_elemental: 110, wraith_lord: 250, ember_drake: 300, frost_wraith: 110, void_knight: 130, frostfang: 400, hollow_king: 500 , ghoul: 70, frost_imp: 40, sand_scarab: 48, ogre: 80, swamp_witch: 60};
/** Real old-school hitpoints for a monster (the listed ones exactly, the rest scaled the same way). */
function hpFor(def, type) { return OSRS_HP[type] ?? Math.max(1, Math.round(def.hp / 5)); }
const MOB_HIT = 0.45;
function grantCombatXp(styleName, dmg, spell, target) {
  const scale = 1;
  const d = dmg * scale;
  if (styleName === 'magic' && spell) addXp('magic', spell.xp + d * 2);
  if (dmg <= 0) return;
  const st = stance();
  if (styleName === 'melee') {
    if (st.skill === 'shared') { addXp('attack', d * 1.33); addXp('strength', d * 1.33); addXp('defence', d * 1.33); }
    else addXp(st.skill, d * 4);
  } else if (styleName === 'ranged') {
    if (st.long) { addXp('ranged', d * 2); addXp('defence', d * 2); } else addXp('ranged', d * 4);
  }
  addXp('hitpoints', d * 1.33);
}

function killEnemy(e) {
  if (e.sid !== undefined) sendMobDead(e.sid);
  e.dead = true;
  e.respawnAt = G.time + (e.respawnOverride || e.def.respawn);
  e.target = null;
  e.moveTarget = null;
  e.bar.group.visible = false;
  Audio.enemyDie();
  const p = G.player;
  if (p.combatTarget === e) p.combatTarget = null;
  log(`You have defeated the ${e.name}.`, { color: '#a0ffa0' });
  Bus.emit('kill', e.type, weaponDef().style || 'melee');
  Bus.emit('enemyKilled', e);
  const x = e.pos.x, z = e.pos.z;
  after(1.0, () => {
    e.model.root.visible = false;
    if (G.fx) G.fx.burst(x, e.pos.y + 0.6, z, { count: 16, color: 0x888888, speed: 1.6, up: 1.5, life: 0.8, size: 0.25, gravity: -0.5 });
    dropLoot(e, x, z);
  });
}

/**
 * Drop roll with bad-luck protection. Rare drops (<= 12%) quietly become likelier once you have
 * gone past the expected number of kills without one (up to 4x), and reset when you get it.
 */
export function rollDrop(group, id, p) {
  if (p > 0.12) return Math.random() < p;
  const dry = G.dry || (G.dry = {});
  const key = group + ':' + id, n = dry[key] || 0, expected = 1 / p;
  const boost = n > expected ? Math.min(4, 1 + ((n - expected) / expected) * 0.5) : 1;
  const hit = Math.random() < p * boost;
  dry[key] = hit ? 0 : n + 1;
  return hit;
}
function scrollBoxFor(e) {
  const lv = e.level, tier = lv < 25 ? 'easy' : lv < 55 ? 'medium' : 'hard';
  const p = e.def.boss ? 0.2 : 0.02;
  return rollDrop('scrollbox', tier + (e.def.boss ? ':boss' : ''), p) ? `scroll_box_${e.def.boss ? 'hard' : tier}` : null;
}
function dropLoot(e, x, z) {
  const d = e.def.drops;
  const out = [];
  for (const [id, a, b] of d.always) out.push([id, b ? randInt(a, b) : a]);
  for (const [id, a, b, pr] of d.table) if (rollDrop(e.type, id, pr)) out.push([id, randInt(a, b)]);
  // talismans, like old-school RuneScape: any monster may drop one, the stronger ones the rarer talismans
  if (!e.def.noDrops && Math.random() < 1 / 40) {
    const lv = e.def.level || 1, pool = ['air', 'mind', 'water', 'earth'].concat(lv >= 10 ? ['fire', 'body'] : [], lv >= 25 ? ['cosmic', 'chaos'] : [], lv >= 40 ? ['nature', 'law'] : [], lv >= 55 ? ['death'] : []);
    const tid = pool[Math.floor(Math.random() * pool.length)] + '_talisman';
    if (ITEMS[tid]) out.push([tid, 1]);
  }
  for (const [qid, qq] of questDropsFor(e.type)) {          // quest drops go straight into your pack, with a message, so you never have to hunt for them on the floor
    if (canAdd(qid, qq)) { addItem(qid, qq); log(`The ${e.def.name.toLowerCase()} drops something: you pick up the ${ITEMS[qid].name}.`, { color: '#ffd24a' }); } else out.push([qid, qq]);
  }
  const herb = herbDropFor(e);
  if (herb && ITEMS[herb[0]]) out.push(herb);
  const seed = seedDropFor(e);
  if (seed && ITEMS[seed[0]]) out.push(seed);
  const box = scrollBoxFor(e);
  if (box && ITEMS[box]) out.push([box, 1]);
  Bus.emit('mobLoot', e.type, out);
  out.forEach(([id, qty], i) => {
    const a = i * 2.1;
    spawnGroundItem(id, qty, x + Math.sin(a) * 0.35 * (i > 0 ? 1 : 0), z + Math.cos(a) * 0.35 * (i > 0 ? 1 : 0), { owner: 'me' });
  });
}

// ============================================================================
// DAMAGE TO PLAYER & DEATH
// ============================================================================
export function damagePlayer(dmg, src, styleName, opts = {}) {
  const p = G.player;
  if (!p || p.dead) return;
  if (styleName === 'melee' && G.prayers.ward_of_steel) dmg = src && src.kind === 'player' ? Math.floor(dmg * 0.6) : 0;
  dmg = Math.max(0, Math.min(dmg, p.hp));
  p.hp -= dmg;
  p.inCombatUntil = G.time + 8;
  hitsplat(p, dmg, dmg === 0 ? 'miss' : 'hit');
  if (dmg > 0) { Audio.hit(); p.triggerAnim('hit'); }
  if (p.teleporting) { p.teleporting = null; hideCast(); log('Your teleport was interrupted!'); }
  Bus.emit('hp');
  if (src && G.combat.autoRetaliate && !p.combatTarget && !p.path.length && !p.pending) {
    if (src.kind === 'enemy' && !src.dead) attackTarget(src);
    else if (src.kind === 'player') attackTarget(src);
  }
  if (p.hp <= 0) playerDeath(src, opts);
}

function playerDeath(src, opts) {
  const p = G.player;
  p.dead = true;
  p.hp = 0;
  p.path = []; p.action = null; p.pending = null; p.combatTarget = null; p.teleporting = null;
  hideCast();
  for (const id of Object.keys(G.prayers)) G.prayers[id] = false;
  updateOverhead();
  Audio.playerDie();
  $('death-screen').classList.remove('hidden');
  log('Oh dear, you are dead!', { color: '#ff4040' });
  for (const e of G.enemies) if (e.target === p) { e.target = null; e.returning = true; e.moveTarget = { x: e.spawn.x, z: e.spawn.z }; }
  notifyDeath(src, opts);
  if (!src || src.kind !== 'player') onPveDeath(p.pos.x, p.pos.z);
  setTimeout(() => {
    p.dead = false;
    p.hp = p.maxHp;
    p.prayer = getLevel('prayer');
    p.teleport(CONFIG.SPAWN.x, CONFIG.SPAWN.z);
    p.model.body.rotation.set(0, 0, 0);
    $('death-screen').classList.add('hidden');
    log('You find yourself back in Lumhaven courtyard.');
    Bus.emit('hp');
    renderPrayerTab();
  }, 2600);
}

// ============================================================================
// HIT SPLATS (screen-space overlay)
// ============================================================================
export function hitsplat(target, dmg, kind = 'hit') {
  const layer = $('overlay-layer');
  if (!layer || G.settings.hitSplats === false) return;
  const el = document.createElement('div');
  el.className = `hitsplat ${kind === 'miss' ? 'miss' : kind === 'heal' ? 'heal' : ''}${dmg >= 30 ? ' big' : ''}`;
  el.textContent = String(dmg);
  el.style.visibility = 'hidden';   // shown only once positioned on the target (no sliding in from the corner)
  layer.appendChild(el);
  const n = splats.filter((s) => s.target === target).length;
  splats.push({ el, target, t: 0, off: n % 3 });
}

function updateSplats(dt) {
  const cam = G.camera;
  const w = window.innerWidth, h = window.innerHeight;
  for (let i = splats.length - 1; i >= 0; i--) {
    const s = splats[i];
    s.t += dt;
    if (s.t > 1.1) { s.el.remove(); splats.splice(i, 1); continue; }
    const tp = s.target.pos;
    const ht = (s.target.model?.height || s.target.height || 1.8) * 0.55;
    _v.set(tp.x, tp.y + ht, tp.z).project(cam);
    if (_v.z > 1) { s.el.style.display = 'none'; continue; }
    s.el.style.display = '';
    const x = (_v.x * 0.5 + 0.5) * w + (s.off === 1 ? -13 : s.off === 2 ? 13 : 0);
    const y = (-_v.y * 0.5 + 0.5) * h - s.t * 10 + (s.off ? 10 : 0);
    s.el.style.visibility = '';
    s.el.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`;   // (own property, so the pop-in scale stays centred on the icon)
    s.el.style.opacity = s.t > 0.85 ? String(1 - (s.t - 0.85) / 0.25) : '1';
  }
}

// ============================================================================
// PROJECTILES
// ============================================================================
const arrowGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.7, 4);
arrowGeo.rotateX(Math.PI / 2);
export function launchProjectile(from, toFn, color, kind, onHit) {
  let mesh;
  if (kind === 'arrow') mesh = new THREE.Mesh(arrowGeo, mat('#c8b080'));
  else {
    mesh = new THREE.Mesh(sphGeo(0.22, 8, 6), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.97 }));
    // a soft additive halo so spells are easy to read in a busy fight
    const halo = new THREE.Mesh(sphGeo(0.5, 8, 6), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false }));
    mesh.add(halo);
  }
  const start = new THREE.Vector3(from.x, from.y + 1.3, from.z);
  mesh.position.copy(start);
  G.scene.add(mesh);
  const to = toFn();
  const dist = Math.hypot(to.x - start.x, to.z - start.z);
  projectiles.push({ mesh, start, toFn, t: 0, dur: Math.max(0.15, dist / 20), onHit, color, kind });
}
function updateProjectiles(dt) {
  const lit = [];
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const pr = projectiles[i];
    pr.t += dt;
    const k = Math.min(1, pr.t / pr.dur);
    const to = pr.toFn();
    const tx = to.x, ty = to.y + 1.0, tz = to.z;
    const x = pr.start.x + (tx - pr.start.x) * k, z = pr.start.z + (tz - pr.start.z) * k;
    const y = pr.start.y + (ty - pr.start.y) * k + Math.sin(k * Math.PI) * (pr.kind === 'arrow' ? 0.6 : 0.3);
    pr.mesh.lookAt(x, y, z);
    pr.mesh.position.set(x, y, z);
    if (pr.kind === 'magic') lit.push({ x, y, z, color: typeof pr.color === 'number' ? pr.color : 0xffffff });
    if (pr.kind === 'magic' && G.fx && Math.random() < 0.8) G.fx.burst(x, y, z, { count: 1, color: pr.color, speed: 0.3, up: 0, life: 0.35, size: 0.2, gravity: 0 });
    if (k >= 1) {
      G.scene.remove(pr.mesh);
      if (pr.kind === 'magic') { pr.mesh.material.dispose(); if (G.fx) G.fx.burst(tx, ty, tz, { count: 14, color: pr.color, speed: 2.5, up: 1, life: 0.5, size: 0.2, gravity: 2 }); }
      projectiles.splice(i, 1);
      if (pr.kind === 'magic') flashes.push({ x: tx, y: ty, z: tz, color: typeof pr.color === 'number' ? pr.color : 0xffffff, until: G.time + 0.22 });   // impact flash light
      try { pr.onHit(); } catch (e) { console.error(e); }
    }
  }
  for (let i = flashes.length - 1; i >= 0; i--) { if (G.time > flashes[i].until) flashes.splice(i, 1); else lit.push(Object.assign({ flash: true }, flashes[i])); }
  setProjectileLights(lit);
}
const flashes = [];

// ============================================================================
// GROUND ITEMS
// ============================================================================
const texCache = new Map();
function iconTexture(id, qty) {
  const key = id + ':' + (id === 'coins' ? Math.min(6, String(qty).length) : 1);
  if (texCache.has(key)) return texCache.get(key);
  const tex = new THREE.TextureLoader().load(getIcon(id, qty));
  tex.colorSpace = THREE.SRGBColorSpace;
  texCache.set(key, tex);
  return tex;
}
const shadowGeo = new THREE.CircleGeometry(0.28, 10);
const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false });

export function spawnGroundItem(id, qty, x, z, opts = {}) {
  if (!ITEMS[id] || qty <= 0) return null;
  const y = groundY(x, z);
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: iconTexture(id, qty), transparent: true }));
  sp.scale.set(0.7, 0.7, 1);
  sp.position.y = 0.4;
  g.add(sp);
  const sh = new THREE.Mesh(shadowGeo, shadowMat);
  sh.rotation.x = -Math.PI / 2;
  sh.position.y = 0.04;
  g.add(sh);
  // Loot beam for valuable drops (green 1k+, blue 10k+, purple 100k+)
  const worth = (ITEMS[id].value || 0) * qty;
  let beam = null;
  if (worth >= 1000) {
    const col = worth >= 100000 ? 0xd890ff : worth >= 10000 ? 0x7ab0ff : 0x7dff7d;
    beam = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 8, 6, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }));
    beam.position.y = 4;
    beam.visible = G.settings.lootBeams !== false;
    g.add(beam);
  }
  G.scene.add(g);
  const name = ITEMS[id].name;
  const gi = {
    kind: 'item', itemId: id, qty, name, pos: new THREE.Vector3(x, y, z), radius: 0.35, hitR: 0.6, height: 0.9, range: 1.3,
    beam, group: g, sprite: sp, despawnAt: G.time + (opts.despawn || 180), phase: Math.random() * 6, owner: opts.owner,
    options: () => [
      { label: 'Take', target: name + (qty > 1 ? ` (${qty})` : ''), color: '#ff9040', fn: () => pickUp(gi) },
      { label: 'Examine', target: name, color: '#ff9040', instant: true, fn: () => log(ITEMS[id].examine || name) },
    ],
  };
  registerEntity(gi);
  G.groundItems.push(gi);
  return gi;
}
function removeGroundItem(gi) {
  G.scene.remove(gi.group);
  gi.sprite.material.dispose();
  unregisterEntity(gi);
  const i = G.groundItems.indexOf(gi);
  if (i >= 0) G.groundItems.splice(i, 1);
}
function pickUp(gi) {
  if (gi.removed) return;
  if (!canAdd(gi.itemId, ITEMS[gi.itemId].stack ? gi.qty : 1)) { backpackFull(); return; }
  let added;
  if (ITEMS[gi.itemId].stack) added = addItem(gi.itemId, gi.qty);
  else {
    added = addItem(gi.itemId, gi.qty);
    if (added < gi.qty) {
      gi.qty -= added;
      Bus.emit('itemPickup', gi.itemId);
      return;
    }
  }
  if (added > 0) Bus.emit('lootGp', (ITEMS[gi.itemId].value || 0) * (ITEMS[gi.itemId].stack ? gi.qty : added));
  if (gi.itemId === 'coins') Audio.coin(); else Audio.pick();
  G.player.triggerAnim('pickup');
  removeGroundItem(gi);
  Bus.emit('itemPickup', gi.itemId);
}

// ============================================================================
// PRAYER
// ============================================================================
export function togglePrayer(id) {
  const p = G.player;
  const pr = PRAYERS.find((x) => x.id === id);
  if (!pr || !p) return;
  if (G.prayers[id]) { G.prayers[id] = false; Audio.prayOff(); }
  else {
    if (getLevel('prayer') < pr.level) { Audio.error(); log(`You need a Prayer level of ${pr.level} to use ${pr.name}.`, { color: '#ff6060' }); return; }
    if (p.prayer <= 0) { Audio.error(); log('You have run out of prayer points. Recharge them at the chapel altar.', { color: '#ff6060' }); return; }
    if (pr.group) for (const o of PRAYERS) if (o.group === pr.group) G.prayers[o.id] = false;
    G.prayers[id] = true;
    Audio.pray();
  }
  updateOverhead();
  renderPrayerTab();
}
export function activeOverhead() {
  return G.prayers.ward_of_steel ? 'ward' : null;
}
function updateOverhead() {
  if (G.player) setOverheadIcon(G.player.model, activeOverhead());
}
export function prayAtAltar() {
  const p = G.player;
  p.triggerAnim('pray');
  Audio.pray();
  if (p.prayer >= getLevel('prayer')) { log('You already have full prayer points.'); return; }
  p.prayer = getLevel('prayer');
  log('You pray at the altar and recharge your prayer points.', { color: '#9fe0ff' });
  if (G.fx) G.fx.burst(p.pos.x, p.pos.y + 1, p.pos.z, { count: 30, color: 0xfff2b0, speed: 1.5, up: 2.5, life: 1.2, size: 0.18, gravity: -1 });
  renderPrayerTab();
}
function prayerTick() {
  const p = G.player;
  let drain = 0;
  for (const pr of PRAYERS) if (G.prayers[pr.id]) drain += pr.drain;
  if (drain <= 0) return;
  const bonus = getBonuses().pray || 0;
  p.prayer = Math.max(0, p.prayer - (drain / 100) / (1 + bonus / 30));
  if (p.prayer <= 0) {
    for (const id of Object.keys(G.prayers)) G.prayers[id] = false;
    updateOverhead();
    Audio.prayOff();
    log('You have run out of prayer points. Recharge them at an altar.', { color: '#ff6060' });
    renderPrayerTab();
  }
  if (G.prayers.rapid_heal && G.tickCount % 50 === 25 && p.hp < p.maxHp && !p.dead) { p.hp += 1; Bus.emit('hp'); }
}

export function renderPrayerTab() {
  const panel = $('panel-prayer');
  if (!panel || !G.player) return;
  const lvl = getLevel('prayer');
  panel.innerHTML = `<div class="prayer-points">Prayer: ${Math.ceil(G.player.prayer)} / ${lvl}</div><div class="prayer-grid">${PRAYERS.map((pr) => `<button class="prayer-btn ${G.prayers[pr.id] ? 'on' : ''} ${lvl < pr.level ? 'locked' : ''}" data-id="${pr.id}" title="${pr.name} (level ${pr.level}): ${pr.desc}"><span class="pi">${pr.icon}</span><span>${pr.name}</span><span class="muted small">Lv ${pr.level}</span></button>`).join('')}</div><div class="panel-note">Bury bones to train Prayer. Recharge points at the chapel altar.</div>`;
  panel.insertAdjacentHTML('beforeend', `<div class="qp-row"><button class="btn btn-small ${qpSetup ? 'on' : ''}" id="qp-set">${qpSetup ? '✔ Done choosing' : '⚡ Set quick-prayers'}</button><span class="muted small">${quickPrayers().length ? 'Quick: ' + quickPrayers().map((id) => (PRAYERS.find((x) => x.id === id) || {}).name).join(', ') : 'Click the prayer orb to switch your quick-prayers on and off.'}</span></div>`);
  panel.querySelectorAll('.prayer-btn').forEach((b) => b.addEventListener('click', () => { if (qpSetup) { const q = quickPrayers(), id = b.dataset.id, k = q.indexOf(id); if (k >= 0) q.splice(k, 1); else q.push(id); G.dirty = true; Audio.click(); renderPrayerTab(); } else togglePrayer(b.dataset.id); }));
  panel.querySelector('#qp-set').addEventListener('click', () => { qpSetup = !qpSetup; Audio.click(); renderPrayerTab(); });
  if (qpSetup) panel.querySelectorAll('.prayer-btn').forEach((b) => b.classList.toggle('qp-pick', quickPrayers().includes(b.dataset.id)));
}
let qpSetup = false;
/** Quick-prayers: a saved set you switch on and off with one click on the prayer orb. */
export function quickPrayers() { G.ach = G.ach || {}; return (G.ach.quickPray = G.ach.quickPray || []); }
export function toggleQuickPrayers() {
  const q = quickPrayers();
  if (!q.length) return false;
  const anyOn = q.some((id) => G.prayers[id]);
  for (const id of q) { if (anyOn ? G.prayers[id] : !G.prayers[id]) togglePrayer(id); }
  return true;
}

// ============================================================================
// SPELLBOOK
// ============================================================================
function staffElement() {
  const w = G.equipment.weapon;
  return w ? ITEMS[w.id].element : null;
}
function missingRunes(spell) {
  const el = staffElement();
  for (const [id, n] of Object.entries(spell.runes)) {
    if (el && id === el + '_rune') continue;
    if (countItem(id) < n) return ITEMS[id].name + 's';
  }
  return null;
}
function consumeRunes(spell) {
  const el = staffElement();
  for (const [id, n] of Object.entries(spell.runes)) {
    if (el && id === el + '_rune') continue;
    removeItem(id, n);
  }
}
function castSpell(id) {
  const sp = SPELL_BY_ID[id];
  const p = G.player;
  if (!p || p.dead) return;
  if (getLevel('magic') < sp.level) { Audio.error(); log(`You need a Magic level of ${sp.level} to cast ${sp.name}.`, { color: '#ff6060' }); return; }
  if (sp.teleport) return homeTeleport();
  if (sp.utility) {                                   // alchemy, teleports...: runes are checked here, spent by the spell itself
    const miss = missingRunes(sp);
    if (miss) { Audio.error(); log(`You do not have enough ${miss} to cast ${sp.name}.`, { color: '#ff6060' }); return; }
    sp.utility(sp, () => consumeRunes(sp), () => missingRunes(sp));
    return;
  }
  if (weaponDef().style === 'magic') {
    G.combat.autocast = id;
    G.dirty = true;
    log(`Autocast set to ${sp.name}.`);
  } else {
    p.pendingSpell = id;
    log(`Click an enemy to cast ${sp.name}. (Wield a staff to autocast.)`);
  }
  Audio.click();
  renderSpellbook();
  renderCombatTab();
}
export function homeTeleport() {
  const p = G.player;
  if (p.teleporting) return;
  if (G.time < p.inCombatUntil) { log('You can\'t teleport during combat.', { color: '#ff6060' }); Audio.error(); return; }
  const reg = regionAt(p.pos.x, p.pos.z);
  if (reg.wild && reg.wildLevel > 20) { log('A magical force stops you from teleporting this deep in the Ashlands.', { color: '#ff6060' }); return; }
  p.path = []; p.action = null; p.pending = null; p.combatTarget = null;
  p.teleporting = { t: 0, dur: 4.2, x: p.pos.x, z: p.pos.z };
  p.triggerAnim('teleport');
  playOneShot(p.model, 'teleport', 4.2);
  Audio.teleport();
  log('You begin channelling Home Teleport...');
  showCast('Home Teleport');
}
function showCast(name) { $('cast-bar')?.classList.remove('hidden'); const t = $('cast-text'); if (t) t.textContent = name; }
function hideCast() { $('cast-bar')?.classList.add('hidden'); }
function updateTeleport(dt) {
  const p = G.player;
  if (!p || !p.teleporting) return;
  const tp = p.teleporting;
  if (Math.abs(p.pos.x - tp.x) + Math.abs(p.pos.z - tp.z) > 0.3 || p.path.length) { p.teleporting = null; hideCast(); p.model.oneShot = null; log('Your teleport was interrupted.'); return; }
  tp.t += dt;
  const f = $('cast-fill');
  if (f) f.style.width = Math.min(100, tp.t / tp.dur * 100) + '%';
  if (G.fx && Math.random() < 0.6) G.fx.burst(p.pos.x + rand(-0.6, 0.6), p.pos.y + rand(0, 2), p.pos.z + rand(-0.6, 0.6), { count: 1, color: 0x9ad0ff, speed: 0.2, up: 1.5, life: 0.8, size: 0.2, gravity: -1 });
  if (tp.t >= tp.dur) {
    p.teleporting = null;
    hideCast();
    if (G.fx) G.fx.levelUp(p.pos);
    p.teleport(CONFIG.SPAWN.x + rand(-1.5, 1.5), CONFIG.SPAWN.z + rand(-1, 1));
    Audio.teleport();
    log('You teleport home to Lumhaven.', { color: '#9fe0ff' });
  }
}

export function renderSpellbook() {
  const panel = $('panel-magic');
  if (!panel) return;
  const lvl = getLevel('magic');
  const ac = weaponDef().style === 'magic' ? (G.combat.autocast || 'wind_strike') : null;
  const pend = G.player?.pendingSpell;
  panel.innerHTML = `<div class="prayer-points" style="color:#c0b0ff">Magic level ${lvl}${ac ? ' · Autocast: ' + SPELL_BY_ID[ac].name : ''}</div><div class="spell-grid">${[...SPELLS].sort((a, b) => a.level - b.level).map((s) => {
    const runes = Object.entries(s.runes).map(([id, n]) => `${n}${ITEMS[id].name[0]}`).join(' ');
    return `<button class="spell-btn ${lvl < s.level ? 'locked' : ''} ${ac === s.id || pend === s.id ? 'on' : ''}" data-id="${s.id}" title="${s.name} (level ${s.level})${s.max ? ' — max hit ' + s.max : ''}"><span class="pi">${s.icon}</span><span>${s.name}</span><span class="runes">${s.teleport ? 'Free' : runes}</span></button>`;
  }).join('')}</div><div class="panel-note">Wield a staff to autocast. Elemental staves supply their rune.</div>`;
  panel.querySelectorAll('.spell-btn').forEach((b) => b.addEventListener('click', () => castSpell(b.dataset.id)));
}

// ============================================================================
// COMBAT STYLES TAB
// ============================================================================
export function renderCombatTab() {
  const panel = $('panel-combat');
  if (!panel) return;
  const w = weaponDef();
  const s = activeAttackStyle();
  const list = STYLES[s];
  const sel = Math.min(G.combat.style, list.length - 1);
  panel.innerHTML = `
    <div class="combat-head">${escapeHtml(w.name)}</div>
    <div class="combat-sub">Combat level: ${combatLevel()} · ${s[0].toUpperCase() + s.slice(1)}</div>
    <div class="style-grid">${list.map((st, i) => `<button class="style-btn ${i === sel ? 'on' : ''}" data-i="${i}"><b>${st.name}</b><small>${st.sub}</small></button>`).join('')}</div>
    <div class="toggle-row"><span>Auto Retaliate</span><button class="toggle ${G.combat.autoRetaliate ? 'on' : ''}" id="toggle-ar" aria-label="Auto retaliate"></button></div>
    <div class="combat-stats">Max hit: <b>${playerMaxHit(s)}</b> · Speed: <b>${((w.speed || 4) - (s === 'ranged' && list[sel].rapid ? 1 : 0)) * CONFIG.TICK}s</b><br>
    ${s === 'ranged' ? `Ammo: <b>${G.equipment.ammo ? escapeHtml(ITEMS[G.equipment.ammo.id].name) + ' ×' + G.equipment.ammo.qty : 'none'}</b>` : s === 'magic' ? `Spell: <b>${escapeHtml((activeSpell() || SPELL_BY_ID.wind_strike).name)}</b>` : `Stance bonus: <b>+3 ${list[sel].skill}</b>`}</div>`;
  panel.querySelectorAll('.style-btn').forEach((b) => b.addEventListener('click', () => { G.combat.style = Number(b.dataset.i); G.dirty = true; Audio.click(); renderCombatTab(); }));
  panel.querySelector('#toggle-ar').addEventListener('click', () => { G.combat.autoRetaliate = !G.combat.autoRetaliate; G.dirty = true; Audio.click(); renderCombatTab(); });
}

// ============================================================================
// TARGET BAR
// ============================================================================
let lastTargetKey = '';
function updateTargetBar() {
  const p = G.player;
  let t = p?.combatTarget;
  if (!t || !targetAlive(t)) {
    t = G.enemies.find((e) => !e.dead && e.target === p) || null;
  }
  const bar = $('target-bar');
  if (!t) { if (lastTargetKey) { bar.classList.add('hidden'); lastTargetKey = ''; } return; }
  const hp = t.kind === 'enemy' ? t.hp : t.hp;
  const max = t.kind === 'enemy' ? t.maxHp : (t.maxHp || 10);
  const lvl = t.kind === 'enemy' ? t.level : t.profile?.cb || 3;
  const key = `${t.name}|${hp}|${max}`;
  if (key === lastTargetKey) return;
  lastTargetKey = key;
  bar.classList.remove('hidden');
  $('target-name').innerHTML = `${escapeHtml(t.name)} <span style="color:${levelColor(lvl)}">(level-${lvl})</span>`;
  $('target-hp-fill').style.width = `${clamp(hp / max, 0, 1) * 100}%`;
  $('target-hp-text').textContent = `${Math.max(0, Math.ceil(hp))} / ${max}`;
}

// ============================================================================
// PER-TICK & PER-FRAME
// ============================================================================
export function combatTick() {
  const p = G.player;
  if (!p) return;
  if (p.combatTarget && !p.dead) combatStep(p, false);
  // Single-way combat: only the monster you are fighting (or the one already fighting you) may attack you
  const ct = p.combatTarget;
  foe = ct && !ct.dead && G.enemies.includes(ct) ? ct : G.enemies.find((e) => !e.dead && e.target === p) || null;
  for (const e of G.enemies) { enemyTick(e); if (!foe && e.target === p && !e.dead) foe = e; }
  prayerTick();
  // ground item despawn
  for (let i = G.groundItems.length - 1; i >= 0; i--) if (G.time > G.groundItems[i].despawnAt) removeGroundItem(G.groundItems[i]);
}

let uiTimer = 0;
export function updateCombat(dt) {
  streamEnemies(dt);
  broadcastMobs(dt);
  for (let i = delayed.length - 1; i >= 0; i--) if (G.time >= delayed[i].at) { const d = delayed.splice(i, 1)[0]; try { d.fn(); } catch (e) { console.error(e); } }
  const p = G.player;
  for (const e of G.enemies) {
    if (e.dead) {
      if (e.model.root.visible) animateModel(e.model, dt, 'death', 0);
      continue;
    }
    const d = dist2d(e.pos.x, e.pos.z, p.pos.x, p.pos.z);
    const visible = d < 90;
    e.model.root.visible = visible;
    if (d > 112 && e.model.root.parent && !e.target) { G.scene.remove(e.model.root); continue; }     // out of sight: out of the scene (the renderer skips every part of it)
    if (d <= 100 && !e.model.root.parent) G.scene.add(e.model.root);
    if (!e.model.root.parent) continue;
    { const r = e.model.root; if (visible) r.matrixWorldAutoUpdate = true; else if (r.matrixWorldAutoUpdate) { r.updateMatrixWorld(true); r.matrixWorldAutoUpdate = false; } }   // hidden monsters: no per-frame matrix work
    let moving = false;
    if (e.moveTarget) {
      const sp = e.target ? 3.6 : e.returning ? 4.5 : 1.3;
      moving = moveEnemy(e, e.moveTarget.x, e.moveTarget.z, sp, dt);
      if (dist2d(e.pos.x, e.pos.z, e.moveTarget.x, e.moveTarget.z) < 0.15 || !moving) e.moveTarget = null;
    } else if (e.target) {
      e.rot = angleLerp(e.rot, Math.atan2(p.pos.x - e.pos.x, p.pos.z - e.pos.z), Math.min(1, dt * 8));
    }
    e.pos.y = groundY(e.pos.x, e.pos.z);
    if (visible) {
      e.model.root.position.copy(e.pos);
      e.model.root.rotation.y = e.rot;
      animateModel(e.model, dt, moving ? (e.target || e.returning ? 'run' : 'walk') : 'idle', moving ? (e.target ? 3.6 : 1.3) : 0);
      e.plate.visible = d < 30;
      if (e.bar.group.visible && G.time - e.lastHitAt > 8 && !e.target) e.bar.group.visible = false;
    }
    syncProxy(e);
  }
  // Ground items bob
  for (const gi of G.groundItems) gi.sprite.position.y = 0.4 + Math.sin(G.time * 2.5 + gi.phase) * 0.06;
  updateProjectiles(dt);
  updateSplats(dt);
  updateTeleport(dt);
  // Local player HP bar overhead during combat
  if (p) {
    if (!p.hpBar) {
      p.hpBar = makeHpBar(1.0);
      p.hpBar.group.position.y = 2.35;
      p.model.root.add(p.hpBar.group);
    }
    p.hpBar.group.visible = G.time < p.inCombatUntil && !p.dead;
    p.hpBar.set(p.hp / p.maxHp);
  }
  uiTimer += dt;
  if (uiTimer > 0.15) { uiTimer = 0; updateTargetBar(); }
}

// Re-render tabs when relevant state changes
Bus.on('equipment', () => { renderCombatTab(); renderSpellbook(); });
Bus.on('levelup', (id) => { if (id === 'prayer') renderPrayerTab(); if (id === 'magic') renderSpellbook(); renderCombatTab(); renderEquipment(); void renderSkillsTab; });
