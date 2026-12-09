// ============================================================================
// PureScape — guides.js
// Old-school style skill guides: click a skill to see everything each level unlocks.
// Built from the game's own tables, so the guide is always right.
// ============================================================================
import { ITEMS, FIRE_LOGS } from './inventory.js';
import { setGuideSource } from './skills.js';
import { TREE_DEFS, ROCK_DEFS, COOK_DEFS, BAR_DEFS, SMITH_RECIPES, FISH_METHODS, THIEVE } from './gathering.js';
import { ALTARS, OBSTACLES, FLETCH, CRAFT } from './skills2.js';
import { PRAYERS, SPELLS, ENEMY_DEFS } from './combat.js';
import { MASTERS } from './slayer.js';
import { CROPS } from './farming.js';
import { PORTS } from './sailing.js';
import { POTIONS } from './herblore.js';
import { constructionGuide } from './construction.js';
import { HUNTER_CREATURES } from './hunter.js';

const nm = (id) => (ITEMS[id] ? ITEMS[id].name : id);
const uniq = (rows) => { const seen = new Set(); return rows.filter(([lv, t]) => { const k = lv + t; if (seen.has(k)) return false; seen.add(k); return true; }); };

function rowsFor(skill) {
  const R = [];
  // gear that needs this level to wield or wear
  for (const [id, d] of Object.entries(ITEMS)) {
    const lv = d.req && d.req[skill];
    if (!lv || d.quest) continue;
    if (d.slot) R.push([lv, `${d.slot === 'weapon' ? 'Wield' : 'Wear'} ${d.name}`]);
    else if (d.tool) R.push([lv, `Use the ${d.name.toLowerCase()}`]);
  }
  switch (skill) {
    case 'woodcutting': for (const t of Object.values(TREE_DEFS)) if (t.name !== 'Palm tree') R.push([t.level, `Chop ${t.name.toLowerCase()}s (${t.xp} xp)`]); break;
    case 'mining': for (const r of Object.values(ROCK_DEFS)) R.push([r.level, `Mine ${r.name.toLowerCase()} (${r.xp} xp)`]); break;
    case 'fishing': for (const m of Object.values(FISH_METHODS)) for (const c of m.catches) R.push([c.level, `Catch ${nm(c.id).replace('Raw ', '').toLowerCase()} with a ${nm(m.tool).toLowerCase()} (${c.xp} xp)`]); break;
    case 'cooking': for (const c of Object.values(COOK_DEFS)) R.push([c.level, `Cook ${nm(c.out).toLowerCase()} (${c.xp} xp) — stop burning at ${c.stop}`]); break;
    case 'smithing':
      for (const b of BAR_DEFS) R.push([b.level, `Smelt a ${nm(b.id).toLowerCase()} (${b.xp} xp)`]);
      for (const r of SMITH_RECIPES) if (ITEMS[r.id]) R.push([r.level, `Smith ${nm(r.id).toLowerCase()} (${r.bars} bar${r.bars > 1 ? 's' : ''})`]);
      break;
    case 'firemaking': for (const [id, [lv, xp]] of Object.entries(FIRE_LOGS)) R.push([lv, `Light ${nm(id).toLowerCase()} (${xp} xp)`]); break;
    case 'runecrafting':
      R.push([1, 'Mine rune essence: Wizard Orrin at the Runecrafting Circle teleports you to the Rune Essence Mine']);
      for (const [rune, altar, lv, xp, step] of ALTARS) {
        R.push([lv, `Craft ${nm(rune).toLowerCase()}s at the ${altar.toLowerCase()} (${xp} xp each) — needs its talisman or tiara`]);
        if (step < 99) for (let k = 2; step * (k - 1) <= 99; k++) R.push([step * (k - 1), `${k} ${nm(rune).toLowerCase()}s per essence`]);
      }
      break;
    case 'magic': for (const s of SPELLS) R.push([s.level, `${s.name}${s.max ? ` (max hit ${s.max})` : ''}`]); break;
    case 'prayer': for (const p of PRAYERS) R.push([p.level, `${p.name}: ${p.desc}`]); break;
    case 'agility':
      for (const o of OBSTACLES) R.push([o[1], `${o[0]} on the Agility Course (${o[2]} xp)`]);
      R.push([1, 'Find Marks of grace on laps; trade them with Coach Fen for the Graceful set (+10% Agility XP)']);
      R.push([20, 'You no longer slip off the course\'s narrow obstacles']);
      break;
    case 'fletching': for (const f of FLETCH) R.push([f.level, `${f.name}${f.xp ? ` (${f.xp} xp)` : ''}`]); break;
    case 'crafting': for (const c of CRAFT) R.push([c.level, `${c.name}${c.xp ? ` (${c.xp} xp)` : ''}`]); break;
    case 'thieving': for (const [who, t] of Object.entries(THIEVE)) R.push([t.level, `Pickpocket a ${who.replace(/_/g, ' ')} (${t.xp} xp)`]); break;
    case 'slayer':
      for (const [mid, m] of Object.entries(MASTERS)) { R.push([m.minCb > 1 ? 1 : 1, `${m.name} (${m.where}) gives tasks from combat level ${m.minCb}`]); for (const [t, lo, hi] of m.tasks) if (ENEMY_DEFS[t]) R.push([Math.max(1, Math.floor((ENEMY_DEFS[t].level || 1) / 2.5)), `Task: ${ENEMY_DEFS[t].name} (${lo}-${hi}) from ${m.name}`]); }
      R.push([10, 'Wear the Slayer helmet (400 Slayer points)']);
      break;
    case 'farming':
      R.push([1, 'Farming plots at Lumhaven (west of Giles\' farm), Highmarch and Qadir: rake, compost, plant, harvest']);
      for (const c of Object.values(CROPS)) R.push([c.lvl, `Grow ${c.name.toLowerCase()} in ${c.kind === 'herb' ? 'a herb patch' : 'an allotment'} (${c.plantXp} xp to plant, ${c.harvXp} xp each harvested) — ${c.stages * c.min} minutes`]);
      break;
    case 'construction': {
      const { ROOMS, SPACES } = constructionGuide();
      R.push([1, 'Your house: the house portal west of Lumhaven. Planks from the Sawmill there; bring a saw and a hammer']);
      for (const r of Object.values(ROOMS)) if (r.cost) R.push([r.lvl, `Build a ${r.name.toLowerCase()} (${r.cost.toLocaleString('en-US')} coins)`]);
      for (const [, [, list]] of Object.entries(SPACES)) for (const f of list) R.push([f.lvl, `Build: ${f.name}`]);
      R.push([40, 'Magic: House Teleport takes you home']);
      break;
    }
    case 'hunter':
      R.push([1, 'Buy traps from Huntsman Rowan (edge of Lumhaven\'s fields). Use Lay on a trap in a hunting ground, wait nearby, then Check it']);
      for (let l = 20; l <= 80; l += 20) R.push([l, `Keep ${1 + l / 20} traps out at once`]);
      for (const c of HUNTER_CREATURES) R.push([c.lvl, `${c.name} with a ${c.trap === 'snare' ? 'bird snare' : 'box trap'} (${c.xp} xp)`]);
      break;
    case 'herblore':
      R.push([1, 'Herb + vial of water = unfinished potion; add the second ingredient to finish it. Apothecaries by the farming plots sell vials and ingredients']);
      for (const p of POTIONS) R.push([p.lvl, `${p.name}: ${ITEMS[p.herb + '_herb']?.name || p.herb} + ${nm(p.sec)} (${p.xp} xp)`]);
      break;
    case 'sailing':
      R.push([1, 'Talk to a captain at any port: Charter (instant, for coins) or Sail (sail the ship yourself for XP)']);
      R.push([1, 'While sailing: Trim sails for speed, patch leaks quickly, and click wreckage to salvage it']);
      for (const p of PORTS) R.push([p.lvl, `Sail to and from ${p.name}`]);
      R.push([1, 'Ships sail faster with every Sailing level. Bring 5 sea chart fragments to a captain for a reward']);
      break;
    case 'hitpoints': R.push([10, 'You start with 10 Hitpoints; each level is one more life point. Train by fighting.']); break;
    default: break;
  }
  return uniq(R).sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]));
}
export function initGuides() { setGuideSource(rowsFor); }
