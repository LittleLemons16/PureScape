// ============================================================================
// PureScape — clues.js
// Treasure trails. A scroll box can still be opened straight away, or you can "Start trail":
// it becomes a clue scroll with a riddle. Solve it by going to the place it describes; a
// glittering clue spot appears when you are close: search it (or dig, with a spade) for the
// next riddle. Easy trails have 2-3 steps, medium 3-4, hard 4-6 (hard ones may lead into
// the Wilderness). The last step gives a casket worth three boxes, with a much better chance
// of rare rewards and a hat you can only get from trails. Stuck? "Hint" names the area.
// ============================================================================
import * as THREE from 'three';
import { G, Bus, log, popText } from './config.js';
import { Audio } from './audio.js';
import { defItem, ITEMS, ITEM_ACTS, addItem, removeItem, hasItem, canAdd, countItem } from './inventory.js';
import { WB, groundY, isWalkable, registerEntity, unregisterEntity } from './world.js';
import { openBoxOnce } from './content.js';
import { HOUSE } from './construction.js';

const ent = (name) => () => { const e = G.entities.find((x) => !x.removed && x.name === name); return e ? [e.pos.x, e.pos.z] : null; };
const at = (x, z) => () => [x, z];
// name, riddle, area hint, where, tier (1 easy, 2 medium, 3 hard), dig?
const SPOTS = [
  ['Lumhaven fountain', 'Where water dances in the heart of the castle town, the next clue waits.', 'Lumhaven', at(0, 7), 1],
  ['Lumhaven bank', 'Count your coins where Osric keeps them safe.', 'Lumhaven', ent('Banker Osric'), 1],
  ['the General Store', 'Edda sells buckets and pots; search near her counter.', 'Lumhaven', ent('Shopkeeper Edda'), 1],
  ['the Runecrafting Circle', 'Stones in a ring hum with the power of runes.', 'east of Lumhaven', () => (G.sites && G.sites.rc ? [G.sites.rc.x, G.sites.rc.z + 6] : null), 1],
  ['the Agility Course', 'Ask the coach who watches the logs and ropes.', 'near Lumhaven', ent('Coach Fen'), 1],
  ['the Lumhaven farming plot', 'Elsie tends the cabbages; dig among the weeds.', 'west of Lumhaven', ent('Gardener Elsie'), 1, true],
  ['the house portal', 'Step through to your own walls... but search outside them first.', 'west of Lumhaven', () => [HOUSE.portal.x, HOUSE.portal.z + 2], 1],
  ['the Lantern Siege', 'A sergeant guards the way to a lantern that must never go out.', 'east of Lumhaven', ent('Siege Sergeant'), 2],
  ['Highmarch square', 'The Iron Stag looks down on the busiest square in the realm.', 'Highmarch', at(420, 420), 2],
  ['the Grand Exchange', 'Clerks in a ring of pillars buy and sell for all.', 'north-west of Highmarch', ent('Grand Exchange Clerk'), 2],
  ['Saltmere Harbour', 'Where the long pier meets the Sapphire Sea, a captain waits.', 'the east coast', ent('Captain Marlow'), 2],
  ['the lighthouse', 'Red and white, it turns all night to keep ships off the rocks.', 'the east coast', at(646, 12), 2, true],
  ['Qadir Oasis', 'Palms around the only water in the sands.', 'the southern desert', at(8, 520), 2],
  ['Port Qadir', 'Sand meets sea where a captain sails for the south.', 'the southern coast', ent('Captain Yusra'), 2],
  ["Hjalmar's Rest", 'Warm yourself by the longhall fire in the snowy north.', 'the Frostlands', at(33, -560), 3],
  ['Greymantle', 'Grey walls, a grey square: search where the waystone stands.', 'the north-east', at(451, -356), 3],
  ['Duskhaven', 'The lilac-roofed city of the west keeps a secret in its square.', 'the far west', at(-489, 364), 3],
  ['the Sunken Vault', 'Stairs go down to a drowned king; search beside the warden.', 'north-east, beyond Greymantle', ent('Vault Warden'), 3],
  ['the Prism Spire', 'A tower of light in the northern hills.', 'the north-east hills', at(520, -470), 3, true],
  ["Drake's Roost", 'Brave the Wilderness: dig where the drakes nest.', 'the Wilderness (beware!)', at(-392, -392), 3, true],
];
const TIER = ['easy', 'medium', 'hard'];
const STEPS = { easy: [2, 3], medium: [3, 4], hard: [4, 6] };
const T = () => (G.ach = G.ach || {}, G.ach.trail || null);

export function initClues() {
  if (initClues.done) return; initClues.done = true;
  for (const [t, col] of [['easy', '#9ad08a'], ['medium', '#7ab0ff'], ['hard', '#d890ff']]) {
    defItem(`clue_${t}`, { name: `Clue scroll (${t})`, value: 0, untradeable: true, type: 'misc', icon: { shape: 'sack', color: '#e8dcb8' }, examine: 'Read it for the riddle. Solve it by going where it says.' });
    ITEM_ACTS[`clue_${t}`] = [{ label: 'Read', fn: readClue }, { label: 'Hint', fn: hint }];
    defItem(`casket_${t}`, { name: `Casket (${t})`, value: 0, untradeable: true, type: 'misc', icon: { shape: 'chest', color: col }, examine: 'The end of a treasure trail. Open it!' });
    ITEM_ACTS[`casket_${t}`] = [{ label: 'Open', fn: () => openCasket(t) }];
    const box = ITEMS[`scroll_box_${t}`]; if (box) box.examine += ' Or use "Start trail" for a treasure hunt with better rewards.';
    ITEM_ACTS[`scroll_box_${t}`] = [{ label: 'Start-trail', fn: () => startTrail(t) }];
  }
  defItem('trail_boater', { name: 'Trail boater', value: 0, untradeable: true, type: 'armour', slot: 'head', bonus: { def: 1 }, icon: { shape: 'hat', color: '#e8d070' }, color3d: '#e8d070', examine: 'A smart straw boater. Only found at the end of easy treasure trails.' });
  defItem('trail_bandana', { name: 'Trail bandana', value: 0, untradeable: true, type: 'armour', slot: 'head', bonus: { def: 2 }, icon: { shape: 'hat', color: '#c83a3a' }, color3d: '#c83a3a', examine: 'Tied by a treasure hunter. Only found on medium treasure trails.' });
  defItem('gilded_helm', { name: 'Gilded full helm', value: 0, untradeable: true, type: 'armour', slot: 'head', req: { defence: 40 }, bonus: { def: 22, str: 2 }, icon: { shape: 'helm', color: '#f0c419' }, color3d: '#f0c419', examine: 'Rune steel trimmed with gold. Only found on hard treasure trails.' });
  setInterval(tick, 800);
}
function startTrail(t) {
  if (T()) return log('You are already on a treasure trail. Finish it first (read your clue scroll).', { color: '#ff9f6a' });
  if (!hasItem(`scroll_box_${t}`)) return;
  const lvl = TIER.indexOf(t) + 1, pool = SPOTS.map((s, i) => i).filter((i) => SPOTS[i][4] <= lvl && SPOTS[i][4] >= lvl - 1);
  const [a, b] = STEPS[t], n = a + Math.floor(Math.random() * (b - a + 1)), steps = [];
  while (steps.length < n && pool.length) steps.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  removeItem(`scroll_box_${t}`, 1); addItem(`clue_${t}`, 1);
  G.ach.trail = { t, steps, i: 0 }; G.dirty = true;
  Audio.click?.(); log(`You unroll a ${t} clue scroll. ${n} steps to the treasure!`, { color: '#ffd24a' });
  readClue();
}
function readClue() { const tr = T(); if (!tr) return log('This clue has gone blank.'); const s = SPOTS[tr.steps[tr.i]]; log(`📜 Clue ${tr.i + 1}/${tr.steps.length}: "${s[1]}"${s[5] ? ' (Bring a spade.)' : ''}`, { color: '#ffd24a' }); }
function hint() { const tr = T(); if (!tr) return; log(`📜 Hint: try ${SPOTS[tr.steps[tr.i]][2]}.`, { color: '#9fe0ff' }); }

let spot = null;   // { mesh, ent, idx }
function clearSpot() { if (spot) { WB.scene.remove(spot.mesh); unregisterEntity(spot.ent); spot = null; } }
function tick() {
  const tr = T(), p = G.player;
  if (!tr || !p || !G.started) { clearSpot(); return; }
  const idx = tr.steps[tr.i], s = SPOTS[idx], where = s && s[3]();
  if (!where) return;
  let [x, z] = where;
  if (spot && spot.idx !== idx) clearSpot();
  if (Math.hypot(p.pos.x - x, p.pos.z - z) > 16) { clearSpot(); return; }
  if (spot) { spot.mesh.rotation.y += 0.15; return; }
  for (let r = 1.6, k = 0; k < 24 && !(isWalkable(x, z) && isWalkable(x + 0.6, z) && isWalkable(x, z + 0.6)); k++, r += 0.25) { x = where[0] + Math.sin(k * 2.4) * r; z = where[1] + Math.cos(k * 2.4) * r; }
  const y = groundY(x, z), g = new THREE.Group();
  const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.28), new THREE.MeshBasicMaterial({ color: 0xffe060 })); star.position.y = 0.9; g.add(star);
  const ringM = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.62, 16), new THREE.MeshBasicMaterial({ color: 0xffe060, transparent: true, opacity: 0.6, side: THREE.DoubleSide })); ringM.rotation.x = -Math.PI / 2; ringM.position.y = 0.04; g.add(ringM);
  g.position.set(x, y, z); WB.scene.add(g);
  const dig = !!s[5], label = dig ? 'Dig' : 'Search';
  const e = registerEntity({ kind: 'object', name: 'Clue spot', pos: new THREE.Vector3(x, y, z), radius: 0.5, hitR: 0.9, height: 1.2, range: 1.8, moves: true, minimap: '#ffe060',
    options: () => [{ label, target: 'Clue spot', color: '#00ffff', fn: () => solve(dig) }] });
  spot = { mesh: g, ent: e, idx };
  log('✨ Something glitters nearby: you have found the clue spot!', { color: '#ffe060' });
}
function solve(dig) {
  const tr = T(); if (!tr) return;
  if (dig && !hasItem('spade')) return log('You need a spade to dig here.', { color: '#ff6060' });
  G.player?.triggerAnim?.(dig ? 'bury' : 'pickup'); Audio.click?.();
  clearSpot();
  tr.i++; G.dirty = true;
  if (tr.i >= tr.steps.length) {
    removeItem(`clue_${tr.t}`, countItem(`clue_${tr.t}`)); addItem(`casket_${tr.t}`, 1); G.ach.trail = null;
    G.ach.trails = (G.ach.trails || 0) + 1;
    Audio.questComplete?.(); popText('Treasure found!');
    return log(`You ${dig ? 'dig up' : 'find'} a casket! Open it for your reward. (Treasure trails completed: ${G.ach.trails})`, { color: '#6fe08a' });
  }
  log(`You ${dig ? 'dig up' : 'find'} another clue!`, { color: '#ffd24a' }); readClue();
}
const EXCLUSIVE = { easy: 'trail_boater', medium: 'trail_bandana', hard: 'gilded_helm' };
function openCasket(t) {
  if (!hasItem(`casket_${t}`)) return;
  removeItem(`casket_${t}`, 1);
  const got = new Map();
  for (let k = 0; k < 3; k++) for (const [id, q] of openBoxOnce(t)) got.set(id, (got.get(id) || 0) + q);
  if (Math.random() < { easy: 0.18, medium: 0.12, hard: 0.08 }[t]) got.set(EXCLUSIVE[t], 1);
  for (const [id, q] of got) { if (id === 'coins' || canAdd(id, q)) addItem(id, q); else log(`No room for ${ITEMS[id].name}: it drops at your feet... and is lost. Sorry!`, { color: '#ff9f6a' }); }
  const rare = got.has(EXCLUSIVE[t]);
  log(`You open the casket: ${[...got].map(([id, q]) => (q > 1 ? q + ' x ' : '') + ITEMS[id].name).join(', ')}.`, { color: rare ? '#ff9cf0' : '#ffd24a' });
  if (rare) popText(`Trail reward: ${ITEMS[EXCLUSIVE[t]].name}!`);
}
