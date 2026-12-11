// ============================================================================
// PureScape — farming.js
// The Farming skill, old-school style with the bits people always wished for:
//   - allotment and herb patches in three farming plots (Lumhaven, Highmarch, Qadir)
//   - crops grow in real time, even while you are logged out
//   - rake the weeds, add compost, plant seeds (rake, dibber and spade live on your toolbelt)
//   - crops never get diseased or die: they wait for you
//   - you are told when a patch is ready, and any gardener shows every patch's progress
//   - one click harvests the whole patch (as much as your backpack holds)
//   - the compost bin turns weeds and spare crops into compost on the spot
// Your patches are your own (like the old game's instanced patches), so other players never take them.
// ============================================================================
import * as THREE from 'three';
import { G, Bus, log, popText, escapeHtml } from './config.js';
import { Audio } from './audio.js';
import { SKILLS, SKILL_BY_ID, addXp, getLevel } from './skills.js';
import { defItem, ITEMS, BELT, SHOPS, addItem, removeItem, countItem, hasItem, canAdd, openModal, closeModal, getIcon, openShop } from './inventory.js';
import { WB, groundY, registerEntity } from './world.js';
import { diaryDone } from './diaries.js';

// id: [kind, name, level, stages, minutes per stage, plant xp, harvest xp, seed value, produce value, heal, produce colour, leaf colour]
const C = [
  ['potato', 'allot', 'Potato', 1, 4, 1.0, 8, 9, 4, 6, 2, '#c8a060', '#5a9a3a'],
  ['onion', 'allot', 'Onion', 5, 4, 1.0, 9.5, 10.5, 6, 8, 2, '#e8d8a0', '#7ab04a'],
  ['cabbage', 'allot', 'Cabbage', 7, 4, 1.2, 10, 11.5, 8, 10, 2, '#7ac05a', '#5aa03a'],
  ['tomato', 'allot', 'Tomato', 12, 4, 1.5, 12.5, 14, 12, 18, 3, '#e8402a', '#4a8a2a'],
  ['sweetcorn', 'allot', 'Sweetcorn', 20, 6, 1.5, 17, 19, 25, 40, 6, '#f0d040', '#6aa03a'],
  ['strawberry', 'allot', 'Strawberry', 31, 6, 1.8, 26, 29, 50, 70, 6, '#e8304a', '#3a8a3a'],
  ['watermelon', 'allot', 'Watermelon', 47, 8, 2.0, 48.5, 54.5, 120, 160, 10, '#3a8a3a', '#4a9a3a'],
  ['guam', 'herb', 'Guam leaf', 9, 4, 2.0, 11, 12.5, 10, 25, 0, '#6ac04a', '#6ac04a'],
  ['marrentill', 'herb', 'Marrentill', 14, 4, 2.0, 13.5, 15, 15, 35, 0, '#5ab07a', '#5ab07a'],
  ['tarromin', 'herb', 'Tarromin', 19, 4, 2.0, 16, 18, 25, 60, 0, '#8ab04a', '#8ab04a'],
  ['harralander', 'herb', 'Harralander', 26, 4, 2.0, 21.5, 24, 60, 140, 0, '#a0a03a', '#a0a03a'],
  ['ranarr', 'herb', 'Ranarr weed', 32, 4, 2.0, 27, 30.5, 120, 260, 0, '#4a9a5a', '#4a9a5a'],
  ['irit', 'herb', 'Irit leaf', 44, 4, 2.0, 43, 48.5, 150, 350, 0, '#c0c04a', '#c0c04a'],
  ['kwuarm', 'herb', 'Kwuarm', 56, 4, 2.0, 54.5, 69, 250, 550, 0, '#7a8a3a', '#7a8a3a'],
  ['snapdragon', 'herb', 'Snapdragon', 62, 4, 2.0, 87.5, 98.5, 700, 1500, 0, '#e06a4a', '#4a8a3a'],
  ['torstol', 'herb', 'Torstol', 85, 4, 2.0, 199.5, 224.5, 1200, 2500, 0, '#c8a8e0', '#6a5a8a'],
];
export const CROPS = {};
for (const [id, kind, name, lvl, stages, min, plantXp, harvXp, seedV, v, heal, col, leaf] of C)
  CROPS[id] = { id, kind, name, lvl, stages, min, plantXp, harvXp, seedV, v, heal, col, leaf, seed: id + '_seed', out: kind === 'herb' ? id + '_herb' : id, seeds: kind === 'allot' ? 3 : 1 };
const PATCH_SIZE = { allot: [5, 2.6], herb: [2.4, 2.4] };
export const FARM_PATCHES = [];   // { id, site, kind, x, z, y, w, d, group, key }

const ST = () => { G.ach = G.ach || {}; return (G.ach.farm = G.ach.farm || {}); };
const stateOf = (pt) => { const s = ST(); return (s[pt.id] = s[pt.id] || { c: null, t: 0, comp: 0, clean: false }); };
const stageOf = (s) => { const c = CROPS[s.c]; if (!c) return 0; return Math.min(c.stages, Math.floor((Date.now() - s.t) / (c.min * 60000))); };
const isReady = (s) => !!s.c && stageOf(s) >= CROPS[s.c].stages;
const msLeft = (s) => { const c = CROPS[s.c]; return c ? Math.max(0, s.t + c.stages * c.min * 60000 - Date.now()) : 0; };
const plural = (c, n = 2) => { const w = c.name.toLowerCase(); return n === 1 ? w : w.endsWith('leaf') ? w.replace(/leaf$/, 'leaves') : /o$/.test(w) ? w + 'es' : c.kind === 'herb' || w.endsWith('corn') ? w : w.endsWith('y') ? w.slice(0, -1) + 'ies' : w + 's'; };
const fmtLeft = (ms) => { const m = Math.ceil(ms / 60000); return m <= 1 ? 'under a minute' : `about ${m} minutes`; };

/** Skill, tools, seeds and produce. Called once from main.js. */
export function initFarming() {
  if (initFarming.done) return; initFarming.done = true;
  if (!SKILL_BY_ID.farming) { const s = { id: 'farming', name: 'Farming', icon: '🌱', color: '#5aa03a' }; SKILLS.push(s); SKILL_BY_ID.farming = s; }
  defItem('rake', { name: 'Rake', value: 6, type: 'tool', icon: { shape: 'rake', color: '#8a8a90' }, examine: 'Clears the weeds from a farming patch. Kept on your toolbelt.' });
  defItem('seed_dibber', { name: 'Seed dibber', value: 6, type: 'tool', icon: { shape: 'dibber', color: '#a07a48' }, examine: 'Makes holes for seeds. Kept on your toolbelt.' });
  BELT.add('rake'); BELT.add('seed_dibber');
  defItem('weeds', { name: 'Weeds', value: 1, stack: true, type: 'misc', icon: { shape: 'herb', color: '#9aa04a' }, examine: 'Put them in a compost bin.' });
  defItem('compost', { name: 'Compost', value: 35, stack: true, type: 'misc', icon: { shape: 'compost', color: '#5a3e26' }, examine: 'Spread on a farming patch for a bigger harvest.' });
  defItem('supercompost', { name: 'Supercompost', value: 100, stack: true, type: 'misc', icon: { shape: 'compost', color: '#3a2a4a' }, examine: 'The best compost there is: an even bigger harvest.' });
  for (const c of Object.values(CROPS)) {
    defItem(c.seed, { name: `${c.name.replace(/ (leaf|weed)$/, '')} seed`, value: c.seedV, stack: true, type: 'misc', icon: { shape: 'seeds', color: c.col }, examine: `Plant ${c.seeds > 1 ? c.seeds + ' of these' : 'it'} in ${c.kind === 'herb' ? 'a herb patch' : 'an allotment'}. Farming level ${c.lvl}.` });
    if (c.out === 'cabbage') continue;   // cabbages already exist
    if (c.kind === 'herb') defItem(c.out, { name: c.name, value: c.v, type: 'misc', icon: { shape: 'herb', color: c.col }, examine: `A fresh ${c.name.toLowerCase()}. Apothecaries pay well for it.` });
    else defItem(c.out, { name: c.name, value: c.v, type: 'food', heal: c.heal, icon: { shape: c.id === 'sweetcorn' ? 'wheat' : 'egg', color: c.col }, examine: `A fresh ${c.name.toLowerCase()}, grown by hand.` });
  }
  SHOPS.farming = { name: 'Gardening Supplies', sellRate: 1.0, buyRate: 0.4, stock: ['rake', 'seed_dibber', 'spade', 'compost', 'potato_seed', 'onion_seed', 'cabbage_seed', 'tomato_seed', 'sweetcorn_seed', 'guam_seed', 'marrentill_seed', 'tarromin_seed'] };
  setInterval(tick, 2000);
}

/** Seeds from monsters, like the old game's seed drops: stronger monsters, rarer seeds. */
export function seedDropFor(e) {
  if (!e || !e.def || e.def.noDrops || Math.random() > 1 / 14) return null;
  const lv = e.def.level || 1;
  const pool = Object.values(CROPS).filter((c) => c.lvl <= lv + 15 && (c.lvl < 30 || Math.random() < 0.35));
  if (!pool.length) return null;
  const c = pool[Math.floor(Math.random() * pool.length)];
  return [c.seed, c.kind === 'allot' ? 2 + Math.floor(Math.random() * 3) : 1];
}

// ---- building the plots (called from extras.js while the world is built) -----------------------------
/** A farming plot: two allotments, a herb patch, a compost bin and a gardener who sells tools and seeds. */
export function addFarmSite(site, x, z) {
  const B = WB.B, y = groundY(x, z);
  WB.addFlatZone(x, z, 12, y);
  const soil = '#5a3e26', edge = '#7a5a3a';
  const patch = (kind, px, pz) => {
    const [w, d] = PATCH_SIZE[kind];
    B.box(w + 0.5, 0.22, d + 0.5, edge, px, y + 0.06, pz);
    B.box(w, 0.26, d, soil, px, y + 0.08, pz);
    for (let i = 0; i < (kind === 'herb' ? 3 : 4); i++) B.box(w - 0.3, 0.05, 0.12, '#4a3220', px, y + 0.22, pz - d / 2 + (i + 0.75) * d / (kind === 'herb' ? 3.5 : 4.5));   // furrows
    WB.blockRect(px - w / 2, pz - d / 2, px + w / 2, pz + d / 2);
    const pt = { id: `${site.toLowerCase()}_${kind}${FARM_PATCHES.filter((q) => q.site === site && q.kind === kind).length + 1}`, site, kind, x: px, z: pz, y, w, d, group: null, key: null };
    FARM_PATCHES.push(pt);
    registerEntity({ kind: 'object', name: kind === 'herb' ? 'Herb patch' : 'Allotment', pos: new THREE.Vector3(px, y, pz), radius: kind === 'herb' ? 1.2 : 1.8, hitR: kind === 'herb' ? 1.2 : 1.9, height: 0.6, range: kind === 'herb' ? 2.4 : 3.2, minimap: '#8a6a3a', options: () => patchOptions(pt) });
  };
  patch('allot', x - 3, z - 3.2); patch('allot', x - 3, z + 3.2); patch('herb', x + 3.6, z);
  // the compost bin
  const bx = x + 4, bz = z - 3.6;
  B.box(1.8, 1.0, 1.4, '#6a4a2a', bx, y + 0.5, bz); B.box(1.9, 0.12, 1.5, '#4a3220', bx, y + 1.05, bz);
  for (let i = -1; i <= 1; i++) B.box(0.06, 0.9, 1.42, '#3a2818', bx + i * 0.6, y + 0.5, bz);
  WB.blockRect(bx - 1, bz - 0.8, bx + 1, bz + 0.8);
  registerEntity({ kind: 'object', name: 'Compost bin', pos: new THREE.Vector3(bx, y, bz), radius: 1, hitR: 1, height: 1.2, range: 2.2,
    options: () => [{ label: 'Fill', target: 'Compost bin', color: '#00ffff', fn: () => fillBin(false) }, { label: 'Add-vegetables', target: 'Compost bin', color: '#00ffff', fn: () => fillBin(true) }, { label: 'Examine', target: 'Compost bin', color: '#00ffff', instant: true, fn: () => log('Fill it with weeds to make compost (4 weeds each), or add vegetables for supercompost (3 each).') }] });
  // a wee sign
  B.box(0.12, 1.2, 0.12, '#6a4a2a', x + 4.8, y + 0.6, z + 3.4); B.box(1.3, 0.6, 0.08, '#a07a48', x + 4.8, y + 1.25, z + 3.4);
  dressFarm(B, x, z, y);
  return { gx: x + 3.6, gz: z + 3.6 };
}
/**
 * Makes a farm plot look lived-in: a low fence with a gap in every side, a scarecrow, a water butt, a tool rack and
 * a row of flowers. (No random colour jitter here, so adding it does not shift the rest of the world's layout.)
 */
function dressFarm(B, x, z, y) {
  const post = '#6a4a2a', rail = '#8a6a42', X0 = x - 7.5, X1 = x + 7, Z0 = z - 6, Z1 = z + 6, GAP = 1.6;
  const run = (ax, az, bx, bz) => {               // a run of fence: posts every ~2 units and two rails
    const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / 2)), horiz = az === bz;
    for (let i = 0; i <= n; i++) { const t = i / n; B.box(0.16, 1.0, 0.16, post, ax + (bx - ax) * t, y + 0.5, az + (bz - az) * t, 0, 'solid', 0); }
    for (const h of [0.45, 0.85]) B.box(horiz ? L : 0.08, 0.1, horiz ? 0.08 : L, rail, (ax + bx) / 2, y + h, (az + bz) / 2, 0, 'solid', 0);
    WB.blockSeg(ax, az, bx, bz, 0.35);
  };
  run(X0, Z0, x - GAP, Z0); run(x + GAP, Z0, X1, Z0); run(X0, Z1, x - GAP, Z1); run(x + GAP, Z1, X1, Z1);
  run(X0, Z0, X0, z - GAP); run(X0, z + GAP, X0, Z1); run(X1, Z0, X1, z - GAP); run(X1, z + GAP, X1, Z1);
  // the scarecrow: a post, a crossbar, a sack head and a straw hat
  const sx = x - 6.2, sz = z + 4.8;
  B.box(0.14, 2.2, 0.14, post, sx, y + 1.1, sz, 0, 'solid', 0); B.box(1.6, 0.12, 0.12, post, sx, y + 1.6, sz, 0, 'solid', 0);
  B.box(0.7, 0.8, 0.35, '#7a5a8a', sx, y + 1.45, sz, 0, 'solid', 0); B.box(0.42, 0.42, 0.4, '#d8c08a', sx, y + 2.15, sz, 0, 'solid', 0);
  B.cyl(0.55, 0.55, 0.06, 8, '#c8a84a', sx, y + 2.38, sz, 'solid', 0); B.cone(0.3, 0.32, 8, '#c8a84a', sx, y + 2.55, sz, 0, 'solid', 0);
  for (const d of [-0.85, 0.85]) B.box(0.18, 0.12, 0.14, '#d8c070', sx + d, y + 1.6, sz, 0, 'solid', 0);   // straw poking out of the sleeves
  WB.blockCircle(sx, sz, 0.4);
  // a water butt with a dipper
  const wx = x + 6.1, wz = z + 2.5;
  B.cyl(0.5, 0.45, 1.0, 10, '#7a5a32', wx, y + 0.5, wz, 'solid', 0); B.cyl(0.52, 0.52, 0.06, 10, '#4a4a50', wx, y + 0.3, wz, 'solid', 0); B.cyl(0.52, 0.52, 0.06, 10, '#4a4a50', wx, y + 0.8, wz, 'solid', 0);
  B.cyl(0.42, 0.42, 0.02, 10, '#3a6a9a', wx, y + 0.98, wz, 'solid', 0);
  WB.blockCircle(wx, wz, 0.55);
  // a tool rack against the west fence: a rake, a spade and a hoe
  const tx = x - 6.9, tz = z - 3.8;
  B.box(0.12, 1.4, 0.12, post, tx, y + 0.7, tz - 0.8, 0, 'solid', 0); B.box(0.12, 1.4, 0.12, post, tx, y + 0.7, tz + 0.8, 0, 'solid', 0); B.box(0.1, 0.1, 1.7, rail, tx, y + 1.3, tz, 0, 'solid', 0);
  B.box(0.05, 1.5, 0.05, '#9a7a4a', tx + 0.15, y + 0.75, tz - 0.4, 0, 'solid', 0); B.box(0.08, 0.06, 0.45, '#8a8a90', tx + 0.15, y + 0.05, tz - 0.4, 0, 'solid', 0);
  B.box(0.05, 1.3, 0.05, '#9a7a4a', tx + 0.15, y + 0.75, tz + 0.1, 0, 'solid', 0); B.box(0.06, 0.32, 0.24, '#8a8a90', tx + 0.15, y + 0.16, tz + 0.1, 0, 'solid', 0);
  B.box(0.05, 1.4, 0.05, '#9a7a4a', tx + 0.15, y + 0.75, tz + 0.55, 0, 'solid', 0); B.box(0.2, 0.05, 0.22, '#8a8a90', tx + 0.2, y + 0.06, tz + 0.55, 0, 'solid', 0);
  WB.blockRect(tx - 0.3, tz - 1, tx + 0.4, tz + 1);
  // flowers along the south fence
  const cols = ['#e04a6a', '#f0c040', '#9a5ae0', '#f08030', '#ffffff'];
  for (let i = 0; i < 12; i++) { const fx = x - 6.6 + i * 0.55 + (i >= 6 ? 2.4 : 0); if (Math.abs(fx - x) < GAP + 0.3) continue;
    B.box(0.05, 0.35, 0.05, '#3a7a2a', fx, y + 0.18, Z1 - 0.45, 0, 'solid', 0); B.cone(0.14, 0.16, 5, cols[i % cols.length], fx, y + 0.42, Z1 - 0.45, 0, 'solid', 0); }
}

/** The gardener's extra options (Trade + Patches), for WB.addNPC. */
export const gardenerActions = () => [{ label: 'Trade', fn: () => openShop('farming') }, { label: 'Patches', fn: openPatchList }];

// ---- what you can do with a patch -----------------------------------------------------------------
function patchOptions(pt) {
  const s = stateOf(pt), nm = pt.kind === 'herb' ? 'Herb patch' : 'Allotment', o = (label, fn, instant) => ({ label, target: nm, color: '#00ffff', fn, instant });
  const list = [];
  if (!s.c && !s.clean) list.push(o('Rake', () => work(pt, 'rake')));
  else if (!s.c) { list.push(o('Plant', () => choosePlant(pt))); if (!s.comp) list.push(o('Compost', () => work(pt, 'compost'))); }
  else if (isReady(s)) list.push(o('Harvest', () => work(pt, 'harvest')));
  else { if (!s.comp) list.push(o('Compost', () => work(pt, 'compost'))); list.push(o('Dig-up', () => work(pt, 'dig'))); }
  list.push(o('Inspect', () => inspect(pt), true));
  return list;
}
function inspect(pt) {
  const s = stateOf(pt), c = CROPS[s.c], comp = s.comp === 2 ? ' It has supercompost.' : s.comp ? ' It has compost.' : '';
  if (!c) return log(s.clean ? `This patch is clear and ready for seeds.${comp}` : 'This patch is overgrown with weeds. Rake it first.', { color: '#9fe0ff' });
  if (isReady(s)) return log(`Your ${c.name.toLowerCase()} ${c.kind === 'herb' ? 'is' : 'crop is'} fully grown and ready to harvest.${comp}`, { color: '#6fe08a' });
  log(`${c.name}: stage ${stageOf(s) + 1} of ${c.stages + 1}. Ready in ${fmtLeft(msLeft(s))}. Crops in PureScape never get diseased.${comp}`, { color: '#9fe0ff' });
}

let busy = null;
const $ = (id) => document.getElementById(id);
function stopBusy() { if (busy) { clearInterval(busy); busy = null; } $('cast-bar')?.classList.add('hidden'); }
/** Timed patch jobs with the cast bar, cancelled if you walk away. */
function work(pt, kind, arg) {
  const p = G.player; if (!p || p.dead || busy) return;
  const s = stateOf(pt);
  if (kind === 'rake' && !hasItem('rake')) return log('You need a rake. Gardeners sell them.', { color: '#ff6060' });
  if (kind === 'plant' && !hasItem('seed_dibber')) return log('You need a seed dibber to plant seeds. Gardeners sell them.', { color: '#ff6060' });
  if (kind === 'dig' && !hasItem('spade')) return log('You need a spade to dig up the patch.', { color: '#ff6060' });
  if (kind === 'compost' && !hasItem('compost') && !hasItem('supercompost')) return log('You have no compost. Gardeners sell it, or fill a compost bin with weeds.', { color: '#ff6060' });
  if (kind === 'harvest') { const c = CROPS[s.c]; if (!canAdd(c.out)) return log('Your backpack is too full to harvest anything.', { color: '#ff6060' }); }
  const dur = { rake: 2.4, plant: 1.4, compost: 1.2, harvest: 1.6, dig: 1.6 }[kind];
  const bar = $('cast-bar'), fill = $('cast-fill'), txt = $('cast-text');
  bar?.classList.remove('hidden'); if (txt) txt.textContent = { rake: 'Raking...', plant: 'Planting...', compost: 'Spreading compost...', harvest: 'Harvesting...', dig: 'Digging...' }[kind]; if (fill) fill.style.width = '0%';
  p.stopMoving?.(); p.triggerAnim?.(kind === 'harvest' ? 'pickup' : 'bury');
  const sx = p.pos.x, sz = p.pos.z, t0 = performance.now();
  busy = setInterval(() => {
    const k = (performance.now() - t0) / 1000 / dur;
    if (Math.hypot(p.pos.x - sx, p.pos.z - sz) > 0.6 || p.dead) return stopBusy();
    if (fill) fill.style.width = Math.min(100, k * 100) + '%';
    if (k >= 1) { stopBusy(); finishWork(pt, kind, arg); }
  }, 50);
}
function finishWork(pt, kind, arg) {
  const s = stateOf(pt);
  if (kind === 'rake') {
    const n = 2 + Math.floor(Math.random() * 3);
    s.clean = true; addItem('weeds', n); addXp('farming', 4 * n); Audio.dig?.();
    log(`You rake the patch clear and collect ${n} weeds.`);
  } else if (kind === 'compost') {
    const sup = hasItem('supercompost');
    removeItem(sup ? 'supercompost' : 'compost', 1); s.comp = sup ? 2 : 1; addXp('farming', sup ? 26 : 18);
    log(`You spread ${sup ? 'supercompost' : 'compost'} on the patch: a bigger harvest awaits.`);
  } else if (kind === 'plant') {
    const c = CROPS[arg];
    if (!c || countItem(c.seed) < c.seeds) return;
    removeItem(c.seed, c.seeds); s.c = c.id; s.t = Date.now(); s.n = false; s.left = 0;
    addXp('farming', c.plantXp); Audio.dig?.();
    log(`You plant ${c.seeds > 1 ? c.seeds + ' ' : 'a '}${ITEMS[c.seed].name.toLowerCase()}${c.seeds > 1 ? 's' : ''}. Ready in ${fmtLeft(c.stages * c.min * 60000)}.`, { color: '#6fe08a' });
  } else if (kind === 'dig') {
    s.c = null; s.t = 0; s.comp = 0; s.left = 0; log('You dig up the patch. It is clear for new seeds.');
  } else if (kind === 'harvest') {
    const c = CROPS[s.c]; if (!c) return;
    if (!s.left) s.left = (c.kind === 'herb' ? 3 + Math.floor(Math.random() * (2 + getLevel('farming') / 30)) : 3 + Math.floor(Math.random() * (3 + getLevel('farming') / 20))) + (s.comp || 0) * (c.kind === 'herb' ? 1 : 2) + (diaryDone('lumhaven', 2) ? 1 : 0);
    let got = 0;
    while (s.left > 0 && canAdd(c.out)) { addItem(c.out, 1); s.left--; got++; }
    if (got) { addXp('farming', c.harvXp * got); popText(`+${got} ${c.name}`); Audio.harvest?.(); }
    if (s.left > 0) log(`You harvest ${got} ${plural(c, got)}. Your backpack is full: ${s.left} more are waiting in the patch.`, { color: '#ffd24a' });
    else { log(`You harvest ${got} ${plural(c, got)}. The patch is clear for new seeds.`, { color: '#6fe08a' }); s.c = null; s.t = 0; s.comp = 0; s.left = 0; Bus.emit('farmHarvest', c.id, got); }
  }
  pt.key = null; G.dirty = true; refreshPatch(pt);
}
function choosePlant(pt) {
  const lvl = getLevel('farming'), mine = Object.values(CROPS).filter((c) => c.kind === pt.kind);
  openModal(pt.kind === 'herb' ? 'Plant a herb' : 'Plant an allotment', (body) => {
    body.innerHTML = `<p class="muted">Allotments take 3 seeds, herb patches 1. Your Farming level: <b>${lvl}</b>.</p><div class="farm-seeds">${mine.map((c) => {
      const have = countItem(c.seed), ok = lvl >= c.lvl && have >= c.seeds;
      return `<button class="btn farm-seed ${ok ? '' : 'off'}" data-c="${c.id}" ${ok ? '' : 'disabled'}><img src="${getIcon(c.seed, Math.max(1, have))}" alt=""><span><b>${escapeHtml(c.name)}</b><br><small>Lvl ${c.lvl} · ${have}/${c.seeds} seeds · ${c.stages * c.min} min</small></span></button>`;
    }).join('')}</div>`;
    body.querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => { closeModal(); work(pt, 'plant', b.dataset.c); }));
  });
}
function fillBin(withCrops) {
  const weeds = withCrops ? 0 : countItem('weeds'), crops = withCrops ? Object.values(CROPS).filter((c) => c.kind === 'allot').reduce((a, c) => a + countItem(c.out), 0) : 0;
  if (!withCrops && weeds < 4) return log('You need at least 4 weeds to make compost. Rake a patch to get some.', { color: '#ff6060' });
  if (withCrops && crops < 3) return log('You need at least 3 vegetables to make supercompost.', { color: '#ff6060' });
  let comp = 0, sup = 0;
  while (!withCrops && countItem('weeds') >= 4) { removeItem('weeds', 4); comp++; }
  const veg = Object.values(CROPS).filter((c) => c.kind === 'allot');
  let need = Math.floor(crops / 3) * 3; sup = need / 3;
  for (const c of veg) { const take = Math.min(need, countItem(c.out)); if (take) { removeItem(c.out, take); need -= take; } }   // the cheapest crops go in first
  if (comp) addItem('compost', comp);
  if (sup) addItem('supercompost', sup);
  addXp('farming', comp * 4.5 + sup * 8.5); Audio.click?.();
  log(`The bin rots it down at once: ${[comp && comp + ' compost', sup && sup + ' supercompost'].filter(Boolean).join(' and ')}.`, { color: '#6fe08a' });
}

// ---- the crops you see ------------------------------------------------------------------------------
const GEO = { sprout: new THREE.ConeGeometry(0.09, 0.25, 5), leaf: new THREE.SphereGeometry(0.2, 6, 4), fruit: new THREE.SphereGeometry(0.11, 6, 4), weed: new THREE.ConeGeometry(0.06, 0.45, 4), stalk: new THREE.CylinderGeometry(0.03, 0.04, 1, 5) };
const MATS = {};
const mat = (c) => (MATS[c] = MATS[c] || new THREE.MeshLambertMaterial({ color: new THREE.Color(c) }));
function refreshPatch(pt) {
  const s = stateOf(pt), st = s.c ? stageOf(s) : -1, key = `${s.c}|${st}|${s.clean}|${s.comp}`;
  if (pt.key === key && pt.group) return;
  pt.key = key;
  if (pt.group) { WB.scene.remove(pt.group); pt.group = null; }
  const g = new THREE.Group(); g.position.set(pt.x, pt.y + 0.22, pt.z);
  const add = (geo, color, x, y, z, sx = 1, sy = 1, sz = 1, ry = 0) => { const m = new THREE.Mesh(geo, mat(color)); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.y = ry; g.add(m); return m; };
  const h = (i) => { const v = Math.sin(i * 12.9898 + pt.x * 78.233 + pt.z * 3.1) * 43758.5453; return v - Math.floor(v); };
  const cols = pt.kind === 'herb' ? 3 : 5, rows = pt.kind === 'herb' ? 3 : 3;
  if (!s.c && !s.clean) {      // weeds everywhere
    for (let i = 0; i < cols * rows * 3; i++) add(GEO.weed, h(i) < 0.5 ? '#8a9a3a' : '#a8a848', (h(i + 50) - 0.5) * pt.w * 0.9, 0.18, (h(i + 90) - 0.5) * pt.d * 0.9, 1, 0.6 + h(i + 7) * 0.8, 1, h(i) * 6);
  } else if (s.comp) {
    add(new THREE.BoxGeometry(pt.w * 0.92, 0.03, pt.d * 0.9), s.comp === 2 ? '#3a2a3a' : '#3a2818', 0, 0.01, 0);
  }
  if (s.c) {
    const c = CROPS[s.c], f = Math.min(1, (st + 1) / (c.stages + 1)), ready = st >= c.stages;
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
      const x = (k - (cols - 1) / 2) * (pt.w / cols), z = (r - (rows - 1) / 2) * (pt.d / rows), i = r * cols + k, j = 0.85 + h(i) * 0.3;
      if (st === 0) { add(GEO.sprout, c.leaf, x, 0.1, z, 0.8, 0.8, 0.8); continue; }
      if (c.id === 'sweetcorn') { add(GEO.stalk, c.leaf, x, f * 0.7, z, 1, f * 1.4 * j, 1); add(GEO.leaf, c.leaf, x, f * 1.1, z, 0.5 * f, 0.9 * f, 0.5 * f); if (ready) add(GEO.fruit, c.col, x + 0.1, f * 0.9, z, 0.8, 1.8, 0.8); continue; }
      const sz = (c.kind === 'herb' ? 0.9 : 1.0) * f * j;
      add(GEO.leaf, c.leaf, x, 0.12 * sz, z, sz, sz * (c.kind === 'herb' ? 1.3 : 0.75), sz, h(i) * 6);
      if (ready || (st >= c.stages - 1 && c.kind === 'allot')) {
        const big = c.id === 'watermelon' ? 2.6 : c.id === 'cabbage' ? 2.0 : c.id === 'potato' || c.id === 'onion' ? 1.2 : 1;
        if (c.kind === 'allot') add(GEO.fruit, c.col, x + 0.12, 0.1 * big, z + 0.06, big, big * (c.id === 'onion' ? 1.2 : 0.9), big);
        else if (ready) add(GEO.fruit, c.col, x, 0.32 * sz + 0.1, z, 0.6, 0.6, 0.6);
      }
    }
    if (ready) { const ring = new THREE.Mesh(new THREE.RingGeometry(Math.max(pt.w, pt.d) * 0.5, Math.max(pt.w, pt.d) * 0.5 + 0.14, 24), new THREE.MeshBasicMaterial({ color: 0x8aff6a, transparent: true, opacity: 0.45, side: THREE.DoubleSide })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04; ring.scale.set(pt.w / Math.max(pt.w, pt.d), pt.d / Math.max(pt.w, pt.d), 1); g.add(ring); }
  }
  WB.scene.add(g); pt.group = g;
}
function tick() {
  if (!G.started || !G.player) return;
  const px = G.player.pos.x, pz = G.player.pos.z;
  for (const pt of FARM_PATCHES) {
    const s = stateOf(pt);
    if (s.c && !s.n && isReady(s)) { s.n = true; G.dirty = true; log(`🌱 Your ${plural(CROPS[s.c])} at the ${pt.site} farming plot are ready to harvest.`, { color: '#6fe08a' }); }
    if (Math.hypot(pt.x - px, pt.z - pz) < 160) refreshPatch(pt);
    else if (pt.group) { WB.scene.remove(pt.group); pt.group = null; pt.key = null; }
  }
}
/** Every patch in the realm at a glance (talk to any gardener). */
export function openPatchList() {
  openModal('Your farming patches', (body) => {
    const rows = FARM_PATCHES.map((pt) => {
      const s = stateOf(pt), c = CROPS[s.c];
      const what = c ? `${c.name}` : s.clean ? '<span class="muted">empty, raked</span>' : '<span class="muted">weeds</span>';
      const left = c ? (isReady(s) ? '<b style="color:#6fe08a">Ready!</b>' : fmtLeft(msLeft(s))) : '';
      const pc = c ? Math.round(100 * (1 - msLeft(s) / (c.stages * c.min * 60000))) : 0;
      return `<tr><td>${pt.site}</td><td>${pt.kind === 'herb' ? 'Herb' : 'Allotment'}</td><td>${what}${s.comp ? (s.comp === 2 ? ' ✦✦' : ' ✦') : ''}</td><td><div class="farm-bar"><i style="width:${pc}%"></i></div>${left}</td></tr>`;
    }).join('');
    body.innerHTML = `<table class="farm-table"><tr><th>Plot</th><th>Patch</th><th>Crop</th><th>Growth</th></tr>${rows}</table><p class="muted">✦ compost, ✦✦ supercompost. Crops keep growing while you are logged out and never die.</p>`;
  });
}
