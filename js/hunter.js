// ============================================================================
// PureScape — hunter.js
// The Hunter skill. Lay bird snares and box traps in the realm's hunting grounds and wait:
// what you catch depends on where you are and your level. Check a trap for your catch, the
// XP and the trap back. You can keep more traps out as you level (1 at level 1, up to 5).
//   Fields & farmland   Crimson swift (1), Copper longtail (9), Ferret (27, box)
//   Woods & Glimmerwood Tropical wagtail (19), Grey chinchompa (53, box)
//   Mirefen swamp       Swamp kebbit (40, box)
//   Sandreach Desert    Desert swift (35), Sand lizard (45, box)
//   Frostlands          Snowy owl (70), Red chinchompa (63, box)
//   Wilderness          Black chinchompa (73, box) — dangerous!
// Huntsman Rowan, at the edge of Lumhaven's fields, sells traps and buys furs and chinchompas.
// ============================================================================
import * as THREE from 'three';
import { G, Bus, log, popText } from './config.js';
import { Audio } from './audio.js';
import { SKILLS, SKILL_BY_ID, addXp, getLevel } from './skills.js';
import { defItem, ITEMS, ITEM_ACTS, SHOPS, addItem, removeItem, hasItem, canAdd } from './inventory.js';
import { WB, groundY, isWalkable, regionAt, registerEntity, unregisterEntity } from './world.js';

// id, name, level, xp, trap, regions, loot [[id, qty]], colour
const CREATURES = [
  ['crimson_swift', 'Crimson swift', 1, 34, 'snare', ['fields', 'farm', 'vale', 'river', 'woods', 'coast', 'glim'], [['bones', 1], ['feather', 8], ['raw_bird_meat', 1]], '#d83a2a'],
  ['copper_longtail', 'Copper longtail', 9, 61, 'snare', ['fields', 'farm', 'vale', 'river'], [['bones', 1], ['feather', 12], ['raw_bird_meat', 1]], '#c87a3a'],
  ['tropical_wagtail', 'Tropical wagtail', 19, 95, 'snare', ['woods', 'glim', 'coast'], [['bones', 1], ['feather', 15], ['raw_bird_meat', 1]], '#3ac08a'],
  ['desert_swift', 'Desert swift', 35, 130, 'snare', ['desert'], [['bones', 1], ['feather', 20], ['raw_bird_meat', 1]], '#e0c060'],
  ['snowy_owl', 'Snowy owl', 70, 260, 'snare', ['frost', 'high'], [['bones', 1], ['feather', 30], ['raw_bird_meat', 2]], '#f0f0f8'],
  ['ferret', 'Ferret', 27, 115, 'box', ['fields', 'farm', 'vale', 'woods'], [['kebbit_fur', 1]], '#a07a5a'],
  ['swamp_kebbit', 'Swamp kebbit', 40, 150, 'box', ['swamp', 'dusk'], [['kebbit_fur', 2], ['bones', 1]], '#6a7a4a'],
  ['sand_lizard', 'Sand lizard', 45, 152, 'box', ['desert'], [['lizard_skin', 1]], '#d8a858'],
  ['grey_chinchompa', 'Grey chinchompa', 53, 198, 'box', ['woods', 'glim'], [['grey_chinchompa', 1]], '#a8a8b0'],
  ['red_chinchompa', 'Red chinchompa', 63, 265, 'box', ['frost', 'high', 'cinder'], [['red_chinchompa', 1]], '#d84a3a'],
  ['black_chinchompa', 'Black chinchompa', 73, 315, 'box', ['wild', 'ashen', 'roost'], [['black_chinchompa', 1]], '#2a2a30'],
].map(([id, name, lvl, xp, trap, regions, loot, col]) => ({ id, name, lvl, xp, trap, regions, loot, col }));
export const HUNTER_CREATURES = CREATURES;
const maxTraps = () => Math.min(5, 1 + Math.floor(getLevel('hunter') / 20));
const traps = [];    // { id, kind, x, z, y, state: 'set'|'caught'|'broken', c: creature, mesh, ent, t }

export function initHunter() {
  if (initHunter.done) return; initHunter.done = true;
  if (!SKILL_BY_ID.hunter) { const s = { id: 'hunter', name: 'Hunter', icon: '🪤', color: '#8a6a3a' }; SKILLS.push(s); SKILL_BY_ID.hunter = s; }
  defItem('bird_snare', { name: 'Bird snare', value: 6, type: 'misc', icon: { shape: 'bait', color: '#c8a870' }, examine: 'Lay it where birds live. Hunter.' });
  defItem('box_trap', { name: 'Box trap', value: 38, type: 'misc', icon: { shape: 'chest', color: '#8a6a3a' }, examine: 'Lay it where small animals live. Hunter level 27.' });
  defItem('raw_bird_meat', { name: 'Raw bird meat', value: 4, type: 'raw', icon: { shape: 'meat', color: '#e8a890' }, examine: 'Cook it on a fire.' });
  defItem('kebbit_fur', { name: 'Kebbit fur', value: 90, type: 'misc', icon: { shape: 'hide', color: '#a07a5a' }, examine: 'Soft fur. The Huntsman buys it.' });
  defItem('lizard_skin', { name: 'Lizard skin', value: 120, type: 'misc', icon: { shape: 'hide', color: '#d8a858' }, examine: 'Scaly. The Huntsman buys it.' });
  for (const [id, name, v, col] of [['grey_chinchompa', 'Grey chinchompa', 400, '#a8a8b0'], ['red_chinchompa', 'Red chinchompa', 900, '#d84a3a'], ['black_chinchompa', 'Black chinchompa', 2200, '#2a2a30']])
    defItem(id, { name, value: v, stack: true, type: 'misc', icon: { shape: 'egg', color: col }, examine: `A squeaky ${name.toLowerCase()}. Collectors pay well for them.` });
  ITEM_ACTS.bird_snare = [{ label: 'Lay', fn: () => lay('snare') }];
  ITEM_ACTS.box_trap = [{ label: 'Lay', fn: () => lay('box') }];
  SHOPS.hunter = { name: 'Huntsman Rowan\'s Supplies', sellRate: 1.0, buyRate: 0.75, stock: ['bird_snare', 'box_trap', 'kebbit_fur', 'lizard_skin'] };
  setInterval(tick, 3000);
  // a cooked bird is ordinary food
  try { import('./gathering.js').then((m) => { if (m.COOK_DEFS && !m.COOK_DEFS.raw_bird_meat) m.COOK_DEFS.raw_bird_meat = { out: 'cooked_chicken', level: 1, xp: 30, stop: 34, burnt: 'burnt_meat' }; }); } catch (e) { /* ignore */ }
}

const creaturesHere = (kind, x, z) => { const r = regionAt(x, z).id; return CREATURES.filter((c) => c.trap === kind && c.regions.includes(r)); };
function lay(kind) {
  const p = G.player; if (!p || p.dead || p.ride) return;
  const item = kind === 'snare' ? 'bird_snare' : 'box_trap';
  if (!hasItem(item)) return;
  if (kind === 'box' && getLevel('hunter') < 27) return log('You need a Hunter level of 27 to use box traps.', { color: '#ff6060' });
  if (traps.length >= maxTraps()) return log(`You can only have ${maxTraps()} trap${maxTraps() > 1 ? 's' : ''} out at your Hunter level.`, { color: '#ff6060' });
  const here = creaturesHere(kind, p.pos.x, p.pos.z);
  if (!here.length) return log(kind === 'snare' ? 'There are no birds to catch around here. Try the fields, woods, desert or Frostlands.' : 'There is nothing for a box trap around here. Try the woods, swamp, desert or Frostlands.', { color: '#ff9f6a' });
  const canCatch = here.filter((c) => c.lvl <= getLevel('hunter'));
  if (!canCatch.length) { const lo = here.reduce((m, c) => Math.min(m, c.lvl), 99); return log(`The creatures here need a Hunter level of ${lo}. Try somewhere easier first (the fields round Lumhaven).`, { color: '#ff9f6a' }); }
  if (regionAt(p.pos.x, p.pos.z).safe || regionAt(p.pos.x, p.pos.z).dungeon) return log('You can\'t lay a trap here.', { color: '#ff9f6a' });
  if (traps.some((t) => Math.hypot(t.x - p.pos.x, t.z - p.pos.z) < 1.4)) return log('There is already a trap here. Step to one side.', { color: '#ff9f6a' });
  removeItem(item, 1);
  p.stopMoving?.(); p.triggerAnim?.('bury');
  const t = { kind, x: p.pos.x, z: p.pos.z, y: groundY(p.pos.x, p.pos.z), state: 'set', c: null, t: performance.now() };
  traps.push(t); draw(t);
  log(`You lay a ${kind === 'snare' ? 'bird snare' : 'box trap'}. Wait nearby for something to wander in.`);
  // step off the trap
  for (let k = 0; k < 8; k++) { const a = k * 0.785, nx = p.pos.x + Math.sin(a) * 1.3, nz = p.pos.z + Math.cos(a) * 1.3; if (isWalkable(nx, nz)) { p.path = [{ x: nx, z: nz }]; break; } }
}
function draw(t) {
  if (t.mesh) WB.scene.remove(t.mesh);
  if (t.ent) unregisterEntity(t.ent);
  const g = new THREE.Group(), M = (c) => new THREE.MeshLambertMaterial({ color: new THREE.Color(c) });
  const box = (w, h, d, c, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), M(c)); m.position.set(x, y, z); g.add(m); return m; };
  if (t.kind === 'snare') {
    box(0.06, 0.5, 0.06, '#6a4a2a', 0, 0.25, 0);
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.015, 4, 12), M('#d8c8a0')); loop.rotation.x = Math.PI / 2; loop.position.y = 0.05; g.add(loop);
    if (t.state === 'caught') { const bird = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), M(t.c.col)); bird.scale.set(1.3, 0.9, 0.9); bird.position.set(0.12, 0.12, 0); g.add(bird); box(0.12, 0.02, 0.18, t.c.col, 0.12, 0.18, 0.1); }
    if (t.state === 'broken') g.children[0].rotation.z = 1.2;
  } else {
    const shut = t.state !== 'set';
    box(0.6, 0.32, 0.42, '#8a6a3a', 0, 0.16, 0); box(0.62, 0.04, 0.44, '#6a4a2a', 0, shut ? 0.34 : 0.5, shut ? 0 : -0.12);
    if (t.state === 'caught') { const c = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 5), M(t.c.col)); c.position.set(0.18, 0.2, 0.22); g.add(c); }
  }
  g.position.set(t.x, t.y, t.z); WB.scene.add(g); t.mesh = g;
  const nm = t.state === 'caught' ? `${t.kind === 'snare' ? 'Bird snare' : 'Box trap'} (${t.c.name})` : t.state === 'broken' ? 'Collapsed trap' : t.kind === 'snare' ? 'Bird snare' : 'Box trap';
  t.ent = registerEntity({ kind: 'object', name: nm, pos: new THREE.Vector3(t.x, t.y, t.z), radius: 0.4, hitR: 0.7, height: 0.6, range: 1.6, moves: true, minimap: t.state === 'caught' ? '#6fe08a' : '#c8a870',
    options: () => [{ label: t.state === 'caught' ? 'Check' : 'Dismantle', target: nm, color: '#00ffff', fn: () => collect(t) }] });
}
function collect(t) {
  const item = t.kind === 'snare' ? 'bird_snare' : 'box_trap';
  if (t.state === 'caught') {
    const c = t.c;
    for (const [id, n] of c.loot) if (ITEMS[id]) { if (id === 'feather' || canAdd(id, n)) addItem(id, n); else log(`No room for the ${ITEMS[id].name.toLowerCase()}.`, { color: '#ff9f6a' }); }
    addXp('hunter', c.xp); popText(`+${c.xp} Hunter XP`); Audio.click?.();
    log(`You've caught a ${c.name.toLowerCase()}!`, { color: '#6fe08a' });
    G.ach = G.ach || {}; G.ach.hunted = G.ach.hunted || {}; G.ach.hunted[c.id] = (G.ach.hunted[c.id] || 0) + 1; G.dirty = true;
    Bus.emit('hunted', c.id);
  } else log(t.state === 'broken' ? 'You pick up the collapsed trap.' : 'You dismantle the trap.');
  G.player?.triggerAnim?.('pickup');
  WB.scene.remove(t.mesh); unregisterEntity(t.ent); traps.splice(traps.indexOf(t), 1);
  if (canAdd(item)) addItem(item, 1);
}
function tick() {
  if (!G.started || !G.player) return;
  const lvl = getLevel('hunter'), p = G.player;
  for (const t of [...traps]) {
    if (Math.hypot(p.pos.x - t.x, p.pos.z - t.z) > 60) { WB.scene.remove(t.mesh); unregisterEntity(t.ent); traps.splice(traps.indexOf(t), 1); log('You wander too far and your trap is lost... it will be back in your pack.', { color: '#ff9f6a' }); const item = t.kind === 'snare' ? 'bird_snare' : 'box_trap'; if (canAdd(item)) addItem(item, 1); continue; }
    if (t.state !== 'set') { if (t.state === 'caught' && Math.random() < 0.006) { t.state = 'broken'; draw(t); } continue; }
    const pool = creaturesHere(t.kind, t.x, t.z).filter((c) => c.lvl <= lvl);
    if (!pool.length) continue;
    const best = pool.reduce((a, c) => (c.lvl > a.lvl ? c : a)), c = Math.random() < 0.25 && pool.length > 1 ? pool[Math.floor(Math.random() * pool.length)] : best;
    const chance = Math.min(0.32, 0.1 + (lvl - c.lvl) * 0.006);
    if (Math.random() < chance) {
      t.state = 'caught'; t.c = c; draw(t); if (Math.hypot(p.pos.x - t.x, p.pos.z - t.z) < 30) Audio.snap?.();
      G.fx?.burst?.(t.x, t.y + 0.4, t.z, { count: 10, color: new THREE.Color(c.col).getHex(), speed: 1.6, up: 2, life: 0.6, size: 0.15, gravity: 4 });
      if (Math.hypot(p.pos.x - t.x, p.pos.z - t.z) < 25) log(`Something is caught in your ${t.kind === 'snare' ? 'snare' : 'box trap'}!`, { color: '#ffd24a' });
    }
  }
}
export const hunterTraps = () => traps;
