// ============================================================================
// PureScape — construction.js
// Construction and your own house, old-school style with the comforts people wished for.
//   The house portal (west of Lumhaven, by the Estate Agent and the Sawmill) takes you home.
//   Your house is a 3 x 3 plot: you start with a garden; build rooms next to it (coins + level),
//   then fill each room's furniture spaces with planks (saw + hammer from your toolbelt) for XP.
//   Useful things you can build: a range and larder, a sink, a bank chest, a tool rack,
//   a chapel altar (more Prayer XP for bones), portals to the cities, a costume box for
//   your cosmetics, and restoration pools that refill your health and prayer.
//   No nails, no butler fees, and the "House Teleport" spell (Magic 40) takes you home.
// Your house is your own: it is built in a hidden pocket of the world, like the dungeons.
// ============================================================================
import * as THREE from 'three';
import { G, Bus, log, popText, escapeHtml, formatNum } from './config.js';
import { Audio } from './audio.js';
import { SKILLS, SKILL_BY_ID, addXp, getLevel } from './skills.js';
import { defItem, ITEMS, ITEM_ACTS, BELT, SHOPS, addItem, removeItem, countItem, hasItem, canAdd, openModal, closeModal, refreshModal, openBank, openShop, slotHtml, getIcon } from './inventory.js';
import { WB, DUNGEON_ZONES, regionAt, isWalkable, registerEntity, unregisterEntity, heightAt as heightAtFn } from './world.js';
import { startCook } from './gathering.js';
import { registerSpells } from './combat.js';
import { diaryDone } from './diaries.js';

const FY = 0.6, R = 12, N = 3;
export const HOUSE = { id: 'house', name: 'Your house', ox: 236, oz: 724, portal: { x: -30, z: -30 } };
const X1 = HOUSE.ox + R * N, Z1 = HOUSE.oz + R * N;
const slotC = (i, j) => [HOUSE.ox + i * R + R / 2, HOUSE.oz + j * R + R / 2];
const GARDEN = [1, 2];
const PLANKS = { plank: ['Plank', 'logs', 10, 29, '#b08a5a'], oak_plank: ['Oak plank', 'oak_logs', 25, 60, '#9a7040'], maple_plank: ['Maple plank', 'maple_logs', 50, 90, '#c88a4a'], yew_plank: ['Yew plank', 'yew_logs', 120, 140, '#7a4a28'] };

// ---- furniture: [id, name, level, planks, extras] per kind of space -------------------------------------
const F = (id, name, lvl, planks, ex = {}) => ({ id, name, lvl, planks, ...ex });
const SPACES = {
  centre: ['Centrepiece', [F('g_tree', 'Small oak', 1, { plank: 1 }, { mesh: 'tree' }), F('g_fountain', 'Fountain', 12, { plank: 2, oak_plank: 1 }, { mesh: 'fountain', water: true }), F('g_statue', 'Statue', 30, { oak_plank: 3 }, { mesh: 'statue' })]],
  bench: ['Garden bench', [F('bench1', 'Wooden bench', 1, { plank: 2 }, { mesh: 'bench' }), F('bench2', 'Oak bench', 22, { oak_plank: 2 }, { mesh: 'bench', col: '#9a7040' })]],
  chair: ['Chair', [F('chair1', 'Crude chair', 1, { plank: 2 }, { mesh: 'chair' }), F('chair2', 'Oak armchair', 26, { oak_plank: 2 }, { mesh: 'chair', col: '#9a7040' }), F('chair3', 'Maple armchair', 50, { maple_plank: 2 }, { mesh: 'chair', col: '#c88a4a' })]],
  bookcase: ['Bookcase', [F('book1', 'Wooden bookcase', 4, { plank: 4 }, { mesh: 'bookcase' }), F('book2', 'Oak bookcase', 29, { oak_plank: 3 }, { mesh: 'bookcase', col: '#9a7040' })]],
  rug: ['Rug', [F('rug1', 'Brown rug', 2, { plank: 1 }, { mesh: 'rug', col: '#8a4a2a' }), F('rug2', 'Fancy rug', 25, { oak_plank: 1 }, { mesh: 'rug', col: '#7a1a3a' })]],
  fire: ['Fireplace', [F('fire1', 'Stone fireplace', 3, { plank: 2 }, { mesh: 'fireplace' })]],
  stove: ['Stove', [F('stove1', 'Firepit', 5, { plank: 2 }, { mesh: 'stove', range: true }), F('stove2', 'Iron range', 34, { oak_plank: 2 }, { mesh: 'stove', range: true, col: '#3a3a40' })]],
  larder: ['Larder', [F('larder1', 'Wooden larder', 9, { plank: 4 }, { mesh: 'larder', food: 'bread' }), F('larder2', 'Oak larder', 33, { oak_plank: 4 }, { mesh: 'larder', food: 'cake', col: '#9a7040' })]],
  sink: ['Sink', [F('sink1', 'Pump and drain', 7, { plank: 2 }, { mesh: 'sink', water: true })]],
  table: ['Table', [F('table1', 'Wooden table', 10, { plank: 4 }, { mesh: 'table' }), F('table2', 'Oak table', 32, { oak_plank: 4 }, { mesh: 'table', col: '#9a7040' })]],
  workbench: ['Workbench', [F('wb1', 'Workbench', 17, { plank: 5 }, { mesh: 'workbench', saw: true })]],
  chest: ['Chest space', [F('bankchest', 'Bank chest', 30, { oak_plank: 5 }, { mesh: 'chest', bank: true })]],
  rack: ['Tool rack', [F('rack1', 'Tool rack', 15, { plank: 3 }, { mesh: 'rack', tools: true })]],
  bed: ['Bed', [F('bed1', 'Wooden bed', 20, { plank: 3 }, { mesh: 'bed' }), F('bed2', 'Oak bed', 40, { oak_plank: 4 }, { mesh: 'bed', col: '#9a7040' })]],
  wardrobe: ['Wardrobe', [F('ward1', 'Oak wardrobe', 42, { oak_plank: 3 }, { mesh: 'wardrobe', costume: true })]],
  clock: ['Clock', [F('clock1', 'Oak clock', 25, { oak_plank: 2 }, { mesh: 'clock' })]],
  costume: ['Costume box', [F('cbox1', 'Costume box', 42, { oak_plank: 4 }, { mesh: 'chest', col: '#7a3a6a', costume: true })]],
  altar: ['Altar', [F('altar1', 'Oak altar', 45, { oak_plank: 4 }, { mesh: 'altar', mult: 2 }), F('altar2', 'Maple altar', 60, { maple_plank: 4 }, { mesh: 'altar', mult: 2.5, col: '#c88a4a' }), F('altar3', 'Gilded altar', 75, { yew_plank: 4 }, { mesh: 'altar', mult: 3.5, col: '#e8c040' })]],
  lamps: ['Lamps', [F('lamp1', 'Torches', 45, { oak_plank: 2 }, { mesh: 'torches' })]],
  portal: ['Portal frame', [
    F('pt_highmarch', 'Highmarch portal', 50, { maple_plank: 3 }, { mesh: 'portal', tele: [430, 432, 'Highmarch'], col: '#8ab0ff' }),
    F('pt_saltmere', 'Saltmere portal', 52, { maple_plank: 3 }, { mesh: 'portal', tele: [604, 56, 'Saltmere'], col: '#6ad0d0' }),
    F('pt_qadir', 'Qadir portal', 56, { maple_plank: 3 }, { mesh: 'portal', tele: [8, 520, 'Qadir'], col: '#f0c060' }),
    F('pt_greymantle', 'Greymantle portal', 60, { maple_plank: 3 }, { mesh: 'portal', tele: [451, -360, 'Greymantle'], col: '#c0c0d0' }),
    F('pt_hjalmar', 'Hjalmar\'s Rest portal', 64, { yew_plank: 3 }, { mesh: 'portal', tele: [47, -564, 'Hjalmar\'s Rest'], col: '#e0f0ff' }),
    F('pt_duskhaven', 'Duskhaven portal', 70, { yew_plank: 3 }, { mesh: 'portal', tele: [-489, 360, 'Duskhaven'], col: '#a080d0' }),
  ]],
  pool: ['Pool', [F('pool1', 'Restoration pool', 65, { maple_plank: 5 }, { mesh: 'pool', restore: 1, col: '#6ad0ff' }), F('pool2', 'Rejuvenation pool', 82, { yew_plank: 5 }, { mesh: 'pool', restore: 2, col: '#e0a0ff' })]],
};
// rooms: level, cost, floor and wall colours, and their furniture spaces [kind, x, z] relative to the room centre
const ROOMS = {
  garden: { name: 'Garden', lvl: 1, cost: 0, floor: '#4a8a3a', wall: null, spaces: [['centre', 0, -1.5], ['bench', 3.6, 3.2]] },
  parlour: { name: 'Parlour', lvl: 1, cost: 1000, floor: '#8a6a48', wall: '#c8b898', spaces: [['chair', -2.2, 0.6], ['chair', 2.2, 0.6], ['bookcase', 0, -5], ['rug', 0, 0.5], ['fire', 5, 0]] },
  kitchen: { name: 'Kitchen', lvl: 5, cost: 2500, floor: '#9a8a70', wall: '#d8c8a8', spaces: [['stove', -5, 0], ['larder', 0, -5], ['sink', 5, -2.5], ['table', 0, 1.5]] },
  workshop: { name: 'Workshop', lvl: 15, cost: 5000, floor: '#7a6a5a', wall: '#a89a88', spaces: [['workbench', 0, -5], ['chest', 5, 0], ['rack', -5, 0]] },
  bedroom: { name: 'Bedroom', lvl: 20, cost: 5000, floor: '#8a5a3a', wall: '#d0b8c8', spaces: [['bed', 0, -3.6], ['wardrobe', -5, 2], ['clock', 5, -3], ['rug', 0, 2]] },
  costume: { name: 'Costume room', lvl: 42, cost: 20000, floor: '#6a4a6a', wall: '#b8a0c0', spaces: [['costume', 0, -5], ['wardrobe', -5, 0]] },
  chapel: { name: 'Chapel', lvl: 45, cost: 25000, floor: '#8a8a98', wall: '#e0e0e8', spaces: [['altar', 0, -3.5], ['lamps', 0, -5.2], ['rug', 0, 1.5]] },
  portalroom: { name: 'Portal chamber', lvl: 50, cost: 50000, floor: '#4a4a6a', wall: '#8a8aa8', spaces: [['portal', -5, 0], ['portal', 0, -5], ['portal', 5, 0]] },
  supgarden: { name: 'Superior garden', lvl: 65, cost: 75000, floor: '#3a7a3a', wall: null, spaces: [['pool', 0, -1], ['centre', 0, 4.2], ['bench', -4, 4]] },
};
const ROOM_ORDER = ['parlour', 'kitchen', 'workshop', 'bedroom', 'costume', 'chapel', 'portalroom', 'supgarden'];
const ST = () => { G.ach = G.ach || {}; const h = (G.ach.house = G.ach.house || { rooms: {}, furn: {}, costume: [] }); if (!h.rooms[GARDEN.join(',')]) h.rooms[GARDEN.join(',')] = 'garden'; return h; };
const fdef = (id) => { for (const [, [, list]] of Object.entries(SPACES)) for (const f of list) if (f.id === id) return f; return null; };
const plankXp = (planks) => Object.entries(planks).reduce((a, [id, n]) => a + (PLANKS[id] ? PLANKS[id][3] * n : 0), 0);

export function initConstruction() {
  if (initConstruction.done) return; initConstruction.done = true;
  if (!SKILL_BY_ID.construction) { const s = { id: 'construction', name: 'Construction', icon: '🔨', color: '#a07a48' }; SKILLS.push(s); SKILL_BY_ID.construction = s; }
  for (const [id, [name, logs, v, , col]] of Object.entries(PLANKS)) defItem(id, { name, value: (ITEMS[logs]?.value || 5) + v,   // worth the logs plus the sawmill fee: no free money
 type: 'resource', icon: { shape: 'plank', color: col }, examine: 'A plank of wood, ready for Construction.' });
  defItem('saw', { name: 'Saw', value: 13, type: 'tool', icon: { shape: 'knife', color: '#b8b8c0' }, examine: 'For Construction. Kept on your toolbelt.' });
  BELT.add('saw');
  SHOPS.construction = { name: 'Sawmill Supplies', sellRate: 1.0, buyRate: 0.4, stock: ['saw', 'hammer', 'plank', 'oak_plank'] };
  registerSpells([{ id: 'house_tele', name: 'House Teleport', level: 40, icon: '🏠', runes: { air_rune: 1, earth_rune: 1, law_rune: 1 }, xpCast: 30, utility: (sp, pay) => {
    const p = G.player; if (!p || p.dead) return;
    if (G.time < (p.inCombatUntil || 0)) return log('You can\'t teleport during combat.', { color: '#ff6060' });
    pay(); addXp('magic', 30); enterHouse('You cast House Teleport...');
  } }]);
  setInterval(tick, 400);
}

// ---- outside: the house portal, the Estate Agent and the Sawmill (built by extras.js) -------------------------
export function buildHouseArea(at, helpers) {
  const { registerNpcLines, joinRoad } = helpers, B = WB.B;
  const [x, z] = at, y = helpers.heightAt(x, z);
  WB.addFlatZone(x + 2, z + 3, 9, y, true);   // a level yard for the portal, the flower beds and the sawmill (the hillside here slopes)
  buildHouseShell();
  HOUSE.portal = { x, z: z + 3 };
  // the portal: a stone arch with a glowing sheet
  B.box(0.7, 3.6, 0.7, '#8a8478', x - 1.6, y + 1.8, z); B.box(0.7, 3.6, 0.7, '#8a8478', x + 1.6, y + 1.8, z); B.box(4.1, 0.7, 0.8, '#8a8478', x, y + 3.9, z);
  B.box(2.5, 3.2, 0.1, '#e0c080', x, y + 1.6, z, 0, 'glow', 0);
  WB.blockRect(x - 2, z - 0.5, x + 2, z + 0.5);
  registerEntity({ kind: 'object', name: 'House portal', pos: new THREE.Vector3(x, y, z), radius: 1.6, hitR: 1.8, height: 3.6, range: 2.6, minimap: '#e0c080',
    options: () => [{ label: 'Home', target: 'House portal', color: '#00ffff', fn: () => enterHouse() }, { label: 'Examine', target: 'House portal', color: '#00ffff', instant: true, fn: () => log('The way into your own house.') }] });
  registerNpcLines({ estate_agent: ['Estate Agent', 'Welcome! The house is yours, free of charge: step through the portal. You start with a garden.', 'Build rooms from the House options in your garden. Each room costs coins and needs a Construction level.', 'Furniture is made of planks: get them at the Sawmill next door. Bring a saw and a hammer!'], sawmill: ['Sawmill Operator', 'I turn your logs into planks for a small fee. Oak, maple and yew too!'] }, { estate_agent: 'construction' });
  WB.addNPC('estate_agent', 'Estate Agent', x - 4, z + 3, { tunic: '#2a3a6a', legs: '#2a2a2a', hair: '#8a5a2a' }, { wander: 0.6, extra: [{ label: 'Trade', fn: () => openShop('construction') }] });
  WB.addNPC('sawmill', 'Sawmill Operator', x + 4.5, z + 3, { tunic: '#8a5a2a', legs: '#3a3a4a', hair: '#c8a050', beard: '#c8a050' }, { wander: 0.6, extra: [{ label: 'Buy-planks', fn: openSawmill }] });
  // block the sawmill and the flower beds BEFORE the path is laid, so it routes round them (as it always has)
  WB.blockRect(x + 5.4, z + 1.3, x + 8.6, z + 5.9);
  for (const side of [-1, 1]) WB.blockRect(x + side * 3.6 - 1.2, z + 1.0, x + side * 3.6 + 1.2, z + 2.2);
  joinRoad(x, z + 6, 90);
  dressPortalArea(B, x, z, y);
}
/**
 * The sawmill shed, the dressed portal arch, flower beds and a flagstone path. The ground here slopes (and the path to
 * the portal reshapes it), so every piece sits on the lowest ground under its own footprint and is sunk in a little,
 * instead of all of them using the portal's height (which left them floating or half-buried).
 */
function dressPortalArea(B, x, z, y) {
  const H = heightAtFn;   // the terrain function itself (cached ground heights can still be stale while the world is being built)
  const gnd = (px, pz, hw = 0.3, hd = 0.3) => Math.min(H(px, pz), H(px - hw, pz - hd), H(px + hw, pz - hd), H(px - hw, pz + hd), H(px + hw, pz + hd));
  // a box standing on the ground: its bottom sunk 0.3 below the lowest point under it
  const stand = (w, h, d, c, px, pz, ry = 0, group = 'solid') => { const g0 = gnd(px, pz, w / 2, d / 2) - 0.3; B.box(w, h + 0.3, d, c, px, g0 + (h + 0.3) / 2, pz, ry, group, 0); return g0 + 0.3; };
  // the sawmill: an open shed over a saw bench, with a stack of logs lying on their sides
  const sm = '#5a3e24', sx = x + 7, sz = z + 3.6, roofY = gnd(sx, sz, 1.9, 2.5) + 2.75;
  for (const [a, b] of [[-1.5, -2.1], [1.5, -2.1], [-1.5, 2.1], [1.5, 2.1]]) { const g0 = gnd(sx + a, sz + b, 0.11, 0.11) - 0.3; B.box(0.22, roofY - g0, 0.22, sm, sx + a, (roofY + g0) / 2, sz + b, 0, 'solid', 0); }
  B.boxR(3.8, 0.14, 5, '#6a3a2a', sx, roofY + 0.05, sz, 0, 0, 0.18, 'solid', 0);                                  // a lean-to roof
  const benchY = gnd(sx - 0.2, sz - 0.8, 1.1, 0.5) + 0.85;
  B.box(2.2, 0.16, 1.0, '#9a7a4a', sx - 0.2, benchY, sz - 0.8, 0, 'solid', 0);                                // the saw bench
  for (const [a, b] of [[-1.1, -1.2], [0.7, -1.2], [-1.1, -0.4], [0.7, -0.4]]) { const g0 = gnd(sx + a, sz + b, 0.06, 0.06) - 0.3; B.box(0.12, benchY - g0, 0.12, sm, sx + a, (benchY + g0) / 2, sz + b, 0, 'solid', 0); }
  B.add(SAWBLADE, '#b8b8c0', sx - 0.2, benchY + 0.23, sz - 0.8, Math.PI / 2, 0, 0, 1, 1, 1, 'solid', 0);       // the big round blade
  const logY = gnd(sx + 0.1, sz + 1.0, 1.3, 1.0);
  for (let i = 0; i < 5; i++) {
    const ly = logY + 0.22 + (i > 2 ? 0.48 : 0), lz = sz + 1.0 + (i > 2 ? (i - 3.5) * 0.56 : (i - 1) * 0.56);
    B.add(LOG, '#7a5a3a', sx + 0.1, ly, lz, 0, 0, Math.PI / 2, 1, 1, 1, 'solid', 0);
    B.add(LOGEND, '#c8a070', sx + 1.32, ly, lz, 0, 0, Math.PI / 2, 1, 1, 1, 'solid', 0);                    // pale sawn ends
  }
  // the portal arch dressed in stone: bases, capitals and a glowing keystone (the arch itself stands at the portal's height)
  for (const a of [-1.6, 1.6]) { stand(0.95, 0.3, 0.95, '#a8a296', x + a, z); B.box(0.95, 0.25, 0.95, '#a8a296', x + a, y + 3.5, z, 0, 'solid', 0); }
  B.box(0.7, 0.9, 0.95, '#b8b2a6', x, y + 4.15, z, 0, 'solid', 0); B.box(0.3, 0.3, 0.05, '#e0c080', x, y + 4.15, z + 0.5, 0, 'glow', 0);
  // two raised flower beds either side of the path
  const flowers = ['#e04a6a', '#f0c040', '#9a5ae0', '#ffffff', '#f08030'];
  for (const side of [-1, 1]) {
    const bx = x + side * 3.6, bz = z + 1.6;
    const top = stand(2.4, 0.3, 1.2, '#7a6a5a', bx, bz);
    B.box(2.2, 0.06, 1.0, '#4a3020', bx, top + 0.01, bz, 0, 'solid', 0);
    for (let i = 0; i < 6; i++) { const fx = bx - 0.85 + (i % 3) * 0.85, fz = bz - 0.25 + Math.floor(i / 3) * 0.5; B.box(0.05, 0.3, 0.05, '#3a7a2a', fx, top + 0.15, fz, 0, 'solid', 0); B.cone(0.16, 0.18, 5, flowers[(i + (side > 0 ? 2 : 0)) % 5], fx, top + 0.37, fz, 0, 'solid', 0); }
  }
  // flagstones, each following the ground under it
  for (let i = 0; i < 4; i++) { const fx = x + (i % 2 ? 0.2 : -0.2), fz = z + 1.4 + i * 1.1, g = H(fx, fz); B.box(1.4, 0.3, 0.8, i % 2 ? '#9a948a' : '#a8a298', fx, g - 0.1, fz, 0, 'solid', 0); }
}
function openSawmill() {
  openModal('🪚 Sawmill', (body) => {
    body.innerHTML = `<p class="muted">The operator saws your logs into planks for a small fee. Click to convert all of that kind.</p><div class="saw-grid">${Object.entries(PLANKS).map(([id, [name, logs, fee]]) => `<button class="btn saw-btn" data-p="${id}"><img src="${getIcon(id, 1)}" alt=""><span><b>${name}</b><br><small>${ITEMS[logs]?.name || logs} + ${fee} gp · you have ${countItem(logs)}</small></span></button>`).join('')}</div>`;
    body.querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => {
      const [name, logs, fee] = PLANKS[b.dataset.p]; let n = countItem(logs);
      n = Math.min(n, Math.floor((G.coins || 0) / fee));
      if (!n) return log(countItem(logs) ? 'You can\'t afford the fee.' : `You have no ${ITEMS[logs]?.name.toLowerCase() || logs}.`, { color: '#ff6060' });
      removeItem(logs, n); G.coins -= n * fee; addItem(b.dataset.p, n); Bus.emit('inventory'); Audio.click?.();
      log(`The operator saws ${n} ${name.toLowerCase()}${n > 1 ? 's' : ''} for ${formatNum(n * fee)} coins.`); refreshModal();
    }));
  });
}

// ---- inside: entering, leaving, drawing the house ---------------------------------------------------------------
export function enterHouse(msg) {
  const p = G.player; if (!p || p.dead) return;
  if (G.time < (p.inCombatUntil || 0)) return log('You can\'t go home during combat.', { color: '#ff6060' });
  ST(); build();
  const [gx, gz] = slotC(...GARDEN);
  Audio.teleport?.(); if (msg) log(msg, { color: '#e0c080' });
  p.teleport(gx, gz + 3.5);
  log('Welcome home! Use the portal to leave, or open House options to build rooms.', { color: '#e0c080' });
}
function leaveHouse() { const p = G.player; if (!p) return; Audio.teleport?.(); let { x, z } = HOUSE.portal; for (let r = 0; r < 8 && !isWalkable(x, z); r++) z += 0.8; p.teleport(x, z); }

let group = null, ents = [], built = false, inside = false;
const SAWBLADE = new THREE.CylinderGeometry(0.55, 0.55, 0.04, 16), LOG = new THREE.CylinderGeometry(0.28, 0.28, 2.4, 7), LOGEND = new THREE.CylinderGeometry(0.24, 0.24, 0.02, 7);
export function buildHouseShell() {
  // the plot: a floor level for the whole house (used by the walk grid), hidden until you are inside
  WB.decks.push({ x0: HOUSE.ox, x1: X1, z0: HOUSE.oz, z1: Z1, y: FY });
  WB.setRect(HOUSE.ox, HOUSE.oz, X1, Z1, 0);
  WB.W.mapFloors.push({ x0: HOUSE.ox, z0: HOUSE.oz, x1: X1, z1: Z1, color: '#5a4a38' });
  DUNGEON_ZONES.push({ id: HOUSE.id, name: HOUSE.name, dark: 0.12, x0: HOUSE.ox - 2, x1: X1 + 2, z0: HOUSE.oz - 2, z1: Z1 + 2 });
}
function box(g, w, h, d, col, x, y, z, ry = 0, basic) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), basic ? new THREE.MeshBasicMaterial({ color: col }) : new THREE.MeshLambertMaterial({ color: col }));
  m.position.set(x, y, z); m.rotation.y = ry; g.add(m); return m;
}
function cyl(g, r0, r1, h, col, x, y, z, basic) { const m = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, 10), basic ? new THREE.MeshBasicMaterial({ color: col }) : new THREE.MeshLambertMaterial({ color: col })); m.position.set(x, y, z); g.add(m); return m; }
/** The mesh for a piece of furniture (local coordinates; faces +z). */
function furnMesh(f) {
  const g = new THREE.Group(), c = f.col || '#b08a5a', d = '#5a3a1e';
  switch (f.mesh) {
    case 'tree': cyl(g, 0.15, 0.22, 1.6, '#6a4a2a', 0, 0.8, 0); { const t = new THREE.Mesh(new THREE.SphereGeometry(1.1, 8, 6), new THREE.MeshLambertMaterial({ color: '#3a7a2a' })); t.position.y = 2.1; g.add(t); } break;
    case 'fountain': cyl(g, 1.3, 1.4, 0.5, '#a8a49a', 0, 0.25, 0); cyl(g, 1.1, 1.1, 0.1, '#4a8ad0', 0, 0.48, 0, true); cyl(g, 0.15, 0.2, 1.4, '#a8a49a', 0, 0.9, 0); cyl(g, 0.5, 0.3, 0.2, '#a8a49a', 0, 1.6, 0); break;
    case 'statue': box(g, 1, 0.5, 1, '#8a8478', 0, 0.25, 0); box(g, 0.45, 1.1, 0.35, '#c8c4b8', 0, 1.05, 0); { const h = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), new THREE.MeshLambertMaterial({ color: '#c8c4b8' })); h.position.y = 1.8; g.add(h); } break;
    case 'bench': box(g, 2, 0.12, 0.6, c, 0, 0.5, 0); box(g, 0.12, 0.5, 0.5, d, -0.85, 0.25, 0); box(g, 0.12, 0.5, 0.5, d, 0.85, 0.25, 0); box(g, 2, 0.5, 0.1, c, 0, 0.8, -0.28); break;
    case 'chair': box(g, 0.8, 0.12, 0.8, c, 0, 0.5, 0); for (const [a, b] of [[-0.32, -0.32], [0.32, -0.32], [-0.32, 0.32], [0.32, 0.32]]) box(g, 0.1, 0.5, 0.1, d, a, 0.25, b); box(g, 0.8, 0.9, 0.1, c, 0, 1, -0.36); break;
    case 'bookcase': box(g, 2.4, 2.2, 0.6, c, 0, 1.1, 0); for (let i = 0; i < 3; i++) for (let k = 0; k < 7; k++) box(g, 0.22, 0.5, 0.45, ['#8a2a2a', '#2a4a8a', '#3a7a3a', '#c8a050'][(i + k) % 4], -0.9 + k * 0.3, 0.4 + i * 0.7, 0.1); break;
    case 'rug': box(g, 3.2, 0.03, 2.2, c, 0, 0.02, 0); box(g, 2.8, 0.035, 1.8, '#d8b060', 0, 0.025, 0); box(g, 2.6, 0.04, 1.6, c, 0, 0.03, 0); break;
    case 'fireplace': box(g, 2.2, 2, 0.8, '#8a8478', 0, 1, 0); box(g, 1.2, 0.9, 0.5, '#2a2018', 0, 0.45, 0.2); box(g, 0.7, 0.35, 0.3, '#ff8a2a', 0, 0.2, 0.3, 0, true); break;
    case 'stove': box(g, 1.6, 1, 1, c === '#b08a5a' ? '#6a6058' : c, 0, 0.5, 0); box(g, 1.2, 0.08, 0.8, '#2a2a2a', 0, 1.02, 0); box(g, 0.5, 0.3, 0.05, '#ff7a2a', 0, 0.4, 0.51, 0, true); break;
    case 'larder': box(g, 1.8, 2, 0.8, c, 0, 1, 0); box(g, 0.05, 1.8, 0.02, d, 0, 1, 0.41); break;
    case 'sink': box(g, 1.2, 0.9, 0.7, '#8a8478', 0, 0.45, 0); box(g, 0.9, 0.06, 0.5, '#4a8ad0', 0, 0.91, 0, 0, true); cyl(g, 0.05, 0.05, 0.6, '#7a7a80', 0, 1.2, -0.25); break;
    case 'table': box(g, 2.2, 0.12, 1.2, c, 0, 0.8, 0); for (const [a, b] of [[-0.95, -0.5], [0.95, -0.5], [-0.95, 0.5], [0.95, 0.5]]) box(g, 0.12, 0.8, 0.12, d, a, 0.4, b); break;
    case 'workbench': box(g, 2.4, 0.15, 1, c, 0, 0.9, 0); for (const a of [-1, 1]) box(g, 0.15, 0.9, 0.9, d, a, 0.45, 0); box(g, 0.6, 0.06, 0.2, '#b8b8c0', 0.5, 1.0, 0.1); break;
    case 'chest': box(g, 1.4, 0.8, 0.9, c === '#b08a5a' ? '#7a5a32' : c, 0, 0.4, 0); box(g, 1.45, 0.1, 0.95, '#c8a040', 0, 0.82, 0); box(g, 0.2, 0.2, 0.05, '#e8d060', 0, 0.6, 0.46, 0, true); break;
    case 'rack': box(g, 2, 1.6, 0.15, c, 0, 1, 0); for (let i = 0; i < 4; i++) box(g, 0.08, 0.7, 0.08, '#8a8a90', -0.7 + i * 0.45, 1.1, 0.12); break;
    case 'bed': box(g, 1.8, 0.5, 2.6, c, 0, 0.25, 0); box(g, 1.7, 0.2, 2.4, '#e8e0d0', 0, 0.55, 0.05); box(g, 1.7, 0.22, 1.4, '#8a2a3a', 0, 0.6, 0.55); box(g, 1.8, 1.1, 0.15, c, 0, 0.55, -1.25); break;
    case 'wardrobe': box(g, 1.4, 2.2, 0.8, c === '#b08a5a' ? '#9a7040' : c, 0, 1.1, 0); box(g, 0.04, 2, 0.02, d, 0, 1.1, 0.41); break;
    case 'clock': box(g, 0.6, 2.2, 0.4, c, 0, 1.1, 0); cyl(g, 0.22, 0.22, 0.05, '#f0e8d0', 0, 1.8, 0.2); break;
    case 'altar': box(g, 2.2, 1, 1.1, '#d8d8e0', 0, 0.5, 0); box(g, 2.4, 0.12, 1.3, c === '#b08a5a' ? '#9a7040' : c, 0, 1.05, 0); box(g, 0.12, 0.7, 0.12, '#e8c040', 0, 1.45, 0); box(g, 0.45, 0.12, 0.12, '#e8c040', 0, 1.6, 0); break;
    case 'torches': for (const a of [-1.6, 1.6]) { cyl(g, 0.06, 0.08, 1.8, '#5a3a1e', a, 0.9, 0); cyl(g, 0.12, 0.05, 0.25, '#ffb040', a, 1.9, 0, true); } break;
    case 'portal': box(g, 0.4, 3, 0.4, '#8a8478', -1.2, 1.5, 0); box(g, 0.4, 3, 0.4, '#8a8478', 1.2, 1.5, 0); box(g, 2.8, 0.4, 0.4, '#8a8478', 0, 3.1, 0); box(g, 2, 2.8, 0.08, c, 0, 1.45, 0, 0, true); break;
    case 'pool': cyl(g, 1.6, 1.7, 0.5, '#d8d0c0', 0, 0.25, 0); cyl(g, 1.4, 1.4, 0.06, c, 0, 0.5, 0, true); break;
    default: box(g, 1, 1, 1, c, 0, 0.5, 0);
  }
  return g;
}
function build() {
  const h = ST();
  if (group) { WB.scene.remove(group); group = null; }
  for (const e of ents) unregisterEntity(e); ents = [];
  group = new THREE.Group(); group.visible = inside;
  WB.setRect(HOUSE.ox, HOUSE.oz, X1, Z1, 0);
  const has = (i, j) => i >= 0 && j >= 0 && i < N && j < N && !!h.rooms[`${i},${j}`];
  for (const [key, type] of Object.entries(h.rooms)) {
    const [i, j] = key.split(',').map(Number), room = ROOMS[type]; if (!room) continue;
    const [cx, cz] = slotC(i, j), x0 = cx - R / 2, z0 = cz - R / 2;
    box(group, R, 0.3, R, room.floor, cx, FY - 0.15, cz);
    WB.setRect(x0 + 1.1, z0 + 1.1, x0 + R - 1.1, z0 + R - 1.1, 1);
    // walls with a doorway wherever a room is next door (gardens get a low hedge instead)
    const wallC = room.wall || '#3a6a2a', wh = room.wall ? 3.2 : 1.1;
    for (const [side, di, dj] of [['n', 0, -1], ['s', 0, 1], ['w', -1, 0], ['e', 1, 0]]) {
      const door = has(i + di, j + dj), horiz = side === 'n' || side === 's';
      const wx = side === 'w' ? x0 + 0.3 : side === 'e' ? x0 + R - 0.3 : cx, wz = side === 'n' ? z0 + 0.3 : side === 's' ? z0 + R - 0.3 : cz;
      const segs = door ? [[-R / 2, -1.6], [1.6, R / 2]] : [[-R / 2, R / 2]];
      for (const [a, b] of segs) { const L = b - a, m = (a + b) / 2; if (horiz) box(group, L, wh, 0.5, wallC, wx + m, FY + wh / 2, wz); else box(group, 0.5, wh, L, wallC, wx, FY + wh / 2, wz + m); }
      if (door) { if (horiz) WB.setRect(cx - 1.4, wz - 1.2, cx + 1.4, wz + 1.2, 1); else WB.setRect(wx - 1.2, cz - 1.4, wx + 1.2, cz + 1.4, 1); }
    }
    if (type === 'garden' && i === GARDEN[0] && j === GARDEN[1]) {     // the exit portal and the house options board
      const px = cx, pz = cz + 4.3;
      const pm = furnMesh({ mesh: 'portal', col: '#e0c080' }); pm.position.set(px, FY, pz + 0.6); group.add(pm);
      WB.blockRect(px - 1.5, pz + 0.3, px + 1.5, pz + 0.9);
      ents.push(registerEntity({ kind: 'object', name: 'Exit portal', pos: new THREE.Vector3(px, FY, pz + 0.6), radius: 1.2, hitR: 1.6, height: 3, range: 2.4, minimap: '#e0c080', options: () => [{ label: 'Enter', target: 'Exit portal', color: '#00ffff', fn: leaveHouse }, { label: 'House-options', target: 'Exit portal', color: '#00ffff', fn: openHouseOptions }] }));
      const bm = new THREE.Group(); box(bm, 0.12, 1.4, 0.12, '#6a4a2a', 0, 0.7, 0); box(bm, 1.2, 0.8, 0.08, '#a07a48', 0, 1.3, 0); bm.position.set(cx - 3.6, FY, cz + 4.4); group.add(bm);
      ents.push(registerEntity({ kind: 'object', name: 'House options', pos: new THREE.Vector3(cx - 3.6, FY, cz + 4.4), radius: 0.6, hitR: 0.9, height: 1.8, range: 2, options: () => [{ label: 'Read', target: 'House options', color: '#00ffff', fn: openHouseOptions }] }));
      WB.blockCircle(cx - 3.6, cz + 4.4, 0.5);
    }
    room.spaces.forEach(([kind, dx, dz], k) => {
      const sx = cx + dx, sz = cz + dz, fid = h.furn[`${key}:${k}`], f = fid && fdef(fid);
      const face = Math.atan2(-dx, -dz);    // furniture faces the middle of the room
      if (f) {
        const m = furnMesh(f); m.position.set(sx, FY, sz); m.rotation.y = Math.abs(dx) < 0.1 && Math.abs(dz) < 0.1 ? 0 : face; group.add(m);
        if (f.mesh !== 'rug') WB.blockCircle(sx, sz, f.mesh === 'bed' || f.mesh === 'pool' || f.mesh === 'fountain' ? 1.4 : f.mesh === 'tree' ? 0.6 : 0.8);
        ents.push(registerEntity({ kind: f.range ? 'fire' : 'object', isRange: !!f.range, name: f.name, pos: new THREE.Vector3(sx, FY, sz), radius: 0.8, hitR: 1.1, height: 1.4, range: f.mesh === 'pool' ? 2.6 : 2.2, options: () => furnOptions(f, key, k, sx, sz) }));
      } else {
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 16), new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.55, side: THREE.DoubleSide })); ring.rotation.x = -Math.PI / 2; ring.position.set(sx, FY + 0.03, sz); group.add(ring);
        ents.push(registerEntity({ kind: 'object', name: `${SPACES[kind][0]} space`, pos: new THREE.Vector3(sx, FY, sz), radius: 0.5, hitR: 0.8, height: 0.4, range: 2, options: () => [{ label: 'Build', target: `${SPACES[kind][0]} space`, color: '#00ffff', fn: () => openBuild(kind, key, k) }] }));
      }
    });
  }
  houseGrounds(group, h);
  WB.scene.add(group); built = true;
}
/**
 * Around the plot: a meadow with trees and a low stone wall, so the house no longer floats in a black void, and each
 * empty plot is staked out with string so you can see where a new room would go. Inside the garden: flower beds and a
 * stepping-stone path from the portal.
 */
function houseGrounds(g, h) {
  const cx = (HOUSE.ox + X1) / 2, cz = (HOUSE.oz + Z1) / 2, S = R * N;
  const meadow = new THREE.Mesh(new THREE.PlaneGeometry(S + 70, S + 70), new THREE.MeshLambertMaterial({ color: '#4f7a34' }));
  meadow.rotation.x = -Math.PI / 2; meadow.position.set(cx, FY - 0.32, cz); g.add(meadow);
  // a low dry-stone wall round the edge of the plot
  for (const [w, d, x, z] of [[S + 1, 0.6, cx, HOUSE.oz - 0.6], [S + 1, 0.6, cx, Z1 + 0.6], [0.6, S + 1, HOUSE.ox - 0.6, cz], [0.6, S + 1, X1 + 0.6, cz]]) box(g, w, 0.7, d, '#8a8478', x, FY + 0.03, z);
  // trees in a ring outside the wall (fixed positions, so they don't move between visits)
  for (let i = 0; i < 26; i++) {
    const a = i / 26 * Math.PI * 2 + (i % 3) * 0.07, r = S / 2 + 9 + (i * 7 % 5) * 3.2, tx = cx + Math.cos(a) * r, tz = cz + Math.sin(a) * r, sc = 0.8 + (i * 13 % 7) / 10;
    cyl(g, 0.22 * sc, 0.3 * sc, 2.2 * sc, '#5e4026', tx, FY + 0.8 * sc, tz);
    const top = new THREE.Mesh(new THREE.ConeGeometry(1.5 * sc, 3.4 * sc, 7), new THREE.MeshLambertMaterial({ color: i % 4 ? '#2f6a2a' : '#3e7a30' })); top.position.set(tx, FY + 3.2 * sc, tz); g.add(top);
  }
  // empty plots: four corner stakes joined by string, and a scuff of bare earth
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    if (h.rooms[`${i},${j}`]) continue;
    const [px, pz] = slotC(i, j), e = R / 2 - 1.2;
    box(g, R - 2.6, 0.04, R - 2.6, '#6a5a3a', px, FY - 0.29, pz);
    for (const [a, b] of [[-e, -e], [e, -e], [-e, e], [e, e]]) box(g, 0.12, 0.72, 0.12, '#8a6a42', px + a, FY + 0.04, pz + b);
    for (const [w, d, a, b] of [[2 * e, 0.03, 0, -e], [2 * e, 0.03, 0, e], [0.03, 2 * e, -e, 0], [0.03, 2 * e, e, 0]]) box(g, w, 0.03, d, '#e8e0c8', px + a, FY + 0.35, pz + b);
  }
  // the starting garden: flower beds along the hedges and stepping stones from the portal to the middle
  const [gx, gz] = slotC(...GARDEN), cols = ['#e04a6a', '#f0c040', '#9a5ae0', '#ffffff', '#f08030'];
  const flMat = cols.map((c) => new THREE.MeshLambertMaterial({ color: c })), flGeo = new THREE.ConeGeometry(0.17, 0.2, 5);
  for (const side of [-1, 1]) for (const [z0, z1] of [[gz - 4.6, gz - 2.1], [gz + 2.1, gz + 3.4]]) {     // two beds a side, leaving the doorway in the middle clear
    const bx = gx + side * (R / 2 - 1.4), bz = (z0 + z1) / 2;
    box(g, 1.2, 0.2, z1 - z0, '#4a3020', bx, FY + 0.1, bz);
    for (let fz = z0 + 0.35, k = 0; fz < z1; fz += 0.6, k++) { cyl(g, 0.03, 0.03, 0.35, '#3a7a2a', bx, FY + 0.35, fz); const fl = new THREE.Mesh(flGeo, flMat[(k + (side > 0 ? 2 : 0)) % 5]); fl.position.set(bx, FY + 0.58, fz); g.add(fl); }
    WB.blockRect(bx - 0.6, z0, bx + 0.6, z1);
  }
  for (let k = 0; k < 4; k++) box(g, 0.9, 0.05, 0.7, k % 2 ? '#9a948a' : '#a8a298', gx + (k % 2 ? 0.25 : -0.25), FY + 0.03, gz + 3.2 - k * 1.3);
}
function tick() {
  if (!G.started || !G.player) return;
  const now = regionAt(G.player.pos.x, G.player.pos.z).dungeonId === HOUSE.id;
  if (now && !built) build();
  if (now !== inside) { inside = now; if (group) group.visible = now; }
}

// ---- furniture ------------------------------------------------------------------------------------------------
function furnOptions(f, key, k, x, z) {
  const o = (label, fn, instant) => ({ label, target: f.name, color: '#00ffff', fn, instant });
  const list = [];
  if (f.range) list.push(o('Cook-at', () => startCook({ isRange: true, name: f.name, pos: new THREE.Vector3(x, FY, z) })));
  if (f.food) list.push(o('Search', () => { if (!canAdd(f.food)) return log('Your backpack is full.'); addItem(f.food, 1); log(`You take some ${ITEMS[f.food].name.toLowerCase()} from the larder.`); }));
  if (f.water) list.push(o('Fill-vials', () => { const n = countItem('vial'); if (!n) return log('You have no empty vials.'); removeItem('vial', n); addItem('vial_of_water', n); log(`You fill ${n} vial${n > 1 ? 's' : ''}.`); }));
  if (f.bank) list.push(o('Bank', () => openBank()));
  if (f.saw) list.push(o('Saw-logs', () => sawAtBench()));
  if (f.tools) list.push(o('Take-tools', () => { let n = 0; for (const t of ['saw', 'hammer', 'knife', 'chisel', 'spade', 'rake', 'seed_dibber', 'needle', 'tinderbox']) if (ITEMS[t] && !hasItem(t)) { addItem(t, 1); n++; } log(n ? 'You take the tools you were missing from the rack.' : 'You already have every tool on the rack.'); }));
  if (f.costume) list.push(o('Open', () => openCostume()));
  if (f.mult) list.push(o('Offer-bones', () => offerBones(f)));
  if (f.tele) list.push(o('Enter', () => { const p = G.player; Audio.teleport?.(); let [tx, tz, nm] = f.tele; for (let r = 0; r < 8 && !isWalkable(tx, tz); r++) tx += 0.8; p.teleport(tx, tz); log(`The portal takes you to ${nm}.`, { color: '#9fe0ff' }); }));
  if (f.restore) list.push(o('Drink', () => { const p = G.player; p.hp = p.maxHp; p.prayer = getLevel('prayer'); p.runEnergy = 100; if (f.restore > 1) { G.boosts = G.boosts || {}; } Audio.levelUp?.(); log(f.restore > 1 ? 'The rejuvenation pool restores your health, prayer and energy completely.' : 'The restoration pool restores your health, prayer and energy.', { color: '#6fe08a' }); Bus.emit('stats'); }));
  list.push(o('Remove', () => { delete ST().furn[`${key}:${k}`]; G.dirty = true; log(`You remove the ${f.name.toLowerCase()}.`); build(); }));
  list.push(o('Examine', () => log(`Your ${f.name.toLowerCase()}.`), true));
  return list;
}
function openBuild(kind, key, k) {
  const [title, opts] = SPACES[kind], lvl = getLevel('construction');
  const tools = hasItem('saw') && hasItem('hammer');
  openModal(`🔨 Build: ${title}`, (body) => {
    body.innerHTML = `${tools ? '' : '<p style="color:#ff8a6a">You need a saw and a hammer (Sawmill Supplies, by the house portal).</p>'}<div class="smith-grid">${opts.map((f, i) => {
      const ok = lvl >= f.lvl && Object.entries(f.planks).every(([id, n]) => countItem(id) >= n) && tools;
      return `<button class="smith-item ${ok ? '' : 'locked'}" data-i="${i}"><span><span class="si-name">${escapeHtml(f.name)}</span><span class="si-sub">Lv ${f.lvl} · ${plankXp(f.planks)} xp · ${Object.entries(f.planks).map(([id, n]) => `${n} ${ITEMS[id].name.toLowerCase()}${n > 1 ? 's' : ''} (${countItem(id)})`).join(', ')}</span></span></button>`;
    }).join('')}</div>`;
    body.querySelectorAll('[data-i]').forEach((b) => (b.onclick = () => {
      const f = opts[+b.dataset.i];
      if (!tools) return log('You need a saw and a hammer to build.', { color: '#ff6060' });
      if (lvl < f.lvl) return log(`You need a Construction level of ${f.lvl} to build that.`, { color: '#ff6060' });
      if (!Object.entries(f.planks).every(([id, n]) => countItem(id) >= n)) return log(`You need ${Object.entries(f.planks).map(([id, n]) => `${n} ${ITEMS[id].name.toLowerCase()}s`).join(' and ')}.`, { color: '#ff6060' });
      for (const [id, n] of Object.entries(f.planks)) removeItem(id, n);
      ST().furn[`${key}:${k}`] = f.id; G.dirty = true;
      const xp = Math.round(plankXp(f.planks) * (diaryDone('desert', 2) ? 1.1 : 1)); addXp('construction', xp); G.player?.triggerAnim?.('smash'); Audio.saw?.(); setTimeout(() => Audio.anvil?.(), 450);
      log(`You build ${/^[aeiou]/i.test(f.name) ? 'an' : 'a'} ${f.name.toLowerCase()}. (+${xp} Construction XP)`, { color: '#6fe08a' });
      closeModal(); build();
    }));
  }, { cls: 'wide' });
}
function sawAtBench() {
  const lvl = getLevel('construction'); let n = 0;
  for (const [id, [, logs]] of Object.entries(PLANKS)) { const need = { plank: 1, oak_plank: 30, maple_plank: 55, yew_plank: 70 }[id]; if (lvl < need) continue; const c = countItem(logs); if (c) { removeItem(logs, c); addItem(id, c); n += c; } }
  log(n ? `You saw ${n} logs into planks at your workbench (no fee!).` : 'You have no logs your Construction level lets you saw (oak 30, maple 55, yew 70).');
}
function offerBones(f) {
  let total = 0, n = 0;
  for (const s of [...G.inventory]) { if (!s || ITEMS[s.id]?.type !== 'bones') continue; const d = ITEMS[s.id]; const q = s.qty; removeItem(s.id, q); total += (d.prayerXp || 0) * q * f.mult; n += q; }
  if (!n) return log('You have no bones to offer.');
  addXp('prayer', total); G.player?.triggerAnim?.('bury'); Audio.pray?.();
  log(`You offer ${n} bones on the ${f.name.toLowerCase()}: +${Math.round(total)} Prayer XP (${f.mult}x).`, { color: '#9fe0ff' });
}
function openCostume() {
  const h = ST();
  openModal('🎭 Costume storage', (body) => {
    const mine = (G.inventory || []).map((s, i) => (s && ITEMS[s.id]?.slot && ITEMS[s.id]?.untradeable ? i : -1)).filter((i) => i >= 0);
    body.innerHTML = `<p class="muted small">Store outfits, hats and other untradeable wearables here: as many as you like. Click to take or store.</p>
      <div class="side-title">Stored (${h.costume.length})</div><div class="gs-grid">${h.costume.map((id, i) => `<div class="slot filled" data-take="${i}" title="${escapeHtml(ITEMS[id]?.name || id)}">${slotHtml(id, 1)}</div>`).join('') || '<span class="muted">Empty.</span>'}</div>
      <div class="side-title" style="margin-top:8px">In your backpack</div><div class="gs-grid">${mine.map((i) => `<div class="slot filled" data-put="${i}" title="${escapeHtml(ITEMS[G.inventory[i].id].name)}">${slotHtml(G.inventory[i].id, 1)}</div>`).join('') || '<span class="muted">No untradeable wearables in your pack.</span>'}</div>`;
    body.querySelectorAll('[data-take]').forEach((el) => (el.onclick = () => { const id = h.costume[+el.dataset.take]; if (!canAdd(id)) return log('Your backpack is full.'); h.costume.splice(+el.dataset.take, 1); addItem(id, 1); G.dirty = true; refreshModal(); }));
    body.querySelectorAll('[data-put]').forEach((el) => (el.onclick = () => { const s = G.inventory[+el.dataset.put]; if (!s) return; h.costume.push(s.id); removeItem(s.id, 1); G.dirty = true; refreshModal(); }));
  });
}

// ---- rooms ------------------------------------------------------------------------------------------------------
export function openHouseOptions() {
  const h = ST(), lvl = getLevel('construction');
  openModal('🏠 House options', (body) => {
    const cells = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const key = `${i},${j}`, type = h.rooms[key];
      const next = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => h.rooms[`${i + a},${j + b}`]);
      cells.push(type ? `<div class="ho-cell built"><b>${ROOMS[type].name}</b>${type === 'garden' && i === GARDEN[0] && j === GARDEN[1] ? '<small>entrance</small>' : `<button class="btn btn-small" data-rm="${key}">Remove</button>`}</div>`
        : next ? `<div class="ho-cell empty"><select data-k="${key}"><option value="">Build a room...</option>${ROOM_ORDER.map((r) => `<option value="${r}" ${lvl < ROOMS[r].lvl ? 'disabled' : ''}>${ROOMS[r].name} (lv ${ROOMS[r].lvl}, ${formatNum(ROOMS[r].cost)} gp)</option>`).join('')}</select></div>` : '<div class="ho-cell none"></div>');
    }
    body.innerHTML = `<p class="muted small">Your plot is 3 by 3 rooms. Build next to a room you already have. North is at the top. Construction level: <b>${lvl}</b>. Coins: <b>${formatNum(G.coins || 0)}</b>.</p><div class="ho-grid">${cells.join('')}</div>`;
    body.querySelectorAll('select[data-k]').forEach((s) => (s.onchange = () => {
      const r = ROOMS[s.value]; if (!r) return;
      if (lvl < r.lvl) return log(`You need Construction level ${r.lvl}.`, { color: '#ff6060' });
      if ((G.coins || 0) < r.cost) return log(`A ${r.name.toLowerCase()} costs ${formatNum(r.cost)} coins.`, { color: '#ff6060' });
      G.coins -= r.cost; h.rooms[s.dataset.k] = s.value; G.dirty = true; Bus.emit('inventory'); Audio.levelUp?.();
      log(`You build a ${r.name.toLowerCase()}! Furnish it by clicking the glowing spaces.`, { color: '#6fe08a' }); build(); refreshModal();
    }));
    body.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => {
      const key = b.dataset.rm;
      const others = Object.keys(h.rooms).filter((k) => k !== key);
      // keep every other room connected to the garden
      const seen = new Set([GARDEN.join(',')]), q = [GARDEN.join(',')];
      while (q.length) { const [i, j] = q.shift().split(',').map(Number); for (const [a, c] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = `${i + a},${j + c}`; if (others.includes(k) && !seen.has(k)) { seen.add(k); q.push(k); } } }
      if (seen.size !== others.length) return log('That room connects other rooms to your garden. Remove those first.', { color: '#ff6060' });
      delete h.rooms[key]; for (const fk of Object.keys(h.furn)) if (fk.startsWith(key + ':')) delete h.furn[fk];
      G.dirty = true; log('You knock the room down.'); build(); refreshModal();
      const p = G.player; if (p && !isWalkable(p.pos.x, p.pos.z)) { const [gx, gz] = slotC(...GARDEN); p.teleport(gx, gz + 3.5); }
    }));
  });
}
export const constructionGuide = () => ({ ROOMS, SPACES, PLANKS });
