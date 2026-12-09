// ============================================================================
// PureScape — deathrules.js
// Two ways to die, chosen per world (or in Settings when playing solo):
//   Gentle  – you keep everything (the default most players wished for).
//   Classic – like old-school: you keep your 3 most valuable items; the rest wait for you in a
//             gravestone where you fell for 15 minutes, then crumble to dust.
// The gravestone is saved with your character, so logging out does not lose it.
// ============================================================================
import * as THREE from 'three';
import { G, CONFIG, Bus, log } from './config.js';
import { ITEMS, addItem, canAdd } from './inventory.js';
import { WB, groundY, registerEntity, unregisterEntity, regionAt } from './world.js';
const regionAtSafe = (x, z) => ['siege', 'raid', 'banner'].includes(regionAt(x, z).dungeonId);

const GRAVE_MS = 15 * 60 * 1000;
export function deathRule() {
  const w = CONFIG.WORLDS.find((x) => x.id === G.settings.world);
  if (w && w.deaths) return w.deaths;
  return G.settings.deathRule === 'classic' ? 'classic' : 'gentle';
}
let grave = null;   // { mesh, ent }
function removeGraveMesh() { if (grave) { WB.scene.remove(grave.mesh); unregisterEntity(grave.ent); grave = null; } }
function buildGrave() {
  removeGraveMesh();
  const g = G.ach && G.ach.grave; if (!g) return;
  const y = groundY(g.x, g.z), grp = new THREE.Group(); grp.position.set(g.x, y, g.z);
  const st = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.2, 0.25), new THREE.MeshLambertMaterial({ color: 0x8a8a88 })); st.position.y = 0.6; grp.add(st);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.25, 10), new THREE.MeshLambertMaterial({ color: 0x8a8a88 })); top.rotation.x = Math.PI / 2; top.position.y = 1.2; grp.add(top);
  const glow = new THREE.Mesh(new THREE.RingGeometry(0.7, 0.95, 20), new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.6, side: THREE.DoubleSide })); glow.rotation.x = -Math.PI / 2; glow.position.y = 0.05; grp.add(glow);
  WB.scene.add(grp);
  const ent = { kind: 'object', name: 'Your gravestone', pos: new THREE.Vector3(g.x, y, g.z), radius: 0.8, hitR: 1.2, height: 1.4, range: 2.2, minimap: '#ffd24a',
    options: () => [{ label: 'Loot', target: 'Gravestone', color: '#00ffff', fn: lootGrave }, { label: 'Check', target: 'Gravestone', color: '#00ffff', instant: true, fn: () => { const left = Math.max(0, Math.ceil((g.t + GRAVE_MS - Date.now()) / 60000)); log(`Your gravestone holds ${g.items.length} item stacks. It will crumble in ${left} minute${left === 1 ? '' : 's'}.`, { color: '#ffd24a' }); } }] };
  registerEntity(ent);
  grave = { mesh: grp, ent };
}
function lootGrave() {
  const g = G.ach && G.ach.grave; if (!g) return;
  const left = [];
  for (const it of g.items) { if (it.id === 'coins' || canAdd(it.id, ITEMS[it.id]?.stack ? it.qty : 1)) { const got = addItem(it.id, it.qty); if (got < it.qty) left.push({ id: it.id, qty: it.qty - got }); } else left.push(it); }
  if (left.length) { g.items = left; log('Your pack is full: some items are still in your gravestone.', { color: '#ffd24a' }); }
  else { G.ach.grave = null; removeGraveMesh(); log('You take back everything from your gravestone.', { color: '#6fe08a' }); }
  G.dirty = true;
}
/** Called when you die to a monster: what happens to your things. */
export function onPveDeath(x, z) {
  if (G.ach && regionAtSafe(x, z)) { log('(Minigame deaths are safe: you keep all your items.)', { color: '#9fe0ff' }); return; }
  if (deathRule() !== 'classic') { log('(Gentle deaths: you keep all your items.)', { color: '#9fe0ff' }); return; }
  const all = G.inventory.map((s, i) => (s ? { i, id: s.id, qty: s.qty, v: (ITEMS[s.id].value || 0) * s.qty } : null)).filter(Boolean);
  for (const [sl, e] of Object.entries(G.equipment)) if (e) all.push({ sl, id: e.id, qty: e.qty, v: (ITEMS[e.id].value || 0) * e.qty });
  all.sort((a, b) => b.v - a.v);
  const keep = new Set(all.slice(0, 3));
  const items = [];
  for (const x of all) {
    if (keep.has(x) || ITEMS[x.id].untradeable) continue;
    items.push({ id: x.id, qty: x.qty });
    if (x.sl) G.equipment[x.sl] = null; else G.inventory[x.i] = null;
  }
  if (G.ach && G.ach.grave) log('Your old gravestone crumbles as a new one rises.', { color: '#ff9f6a' });
  G.ach = G.ach || {};
  G.ach.grave = items.length ? { x, z, items, t: Date.now() } : null;
  Bus.emit('inventory'); Bus.emit('equipment'); G.dirty = true;
  if (items.length) { buildGrave(); log(`Classic deaths: you kept your 3 most valuable items. The rest wait in a gravestone where you fell for 15 minutes.`, { color: '#ff9f6a' }); }
}
export function initDeathRules() {
  setInterval(() => {
    if (!G.started) return;
    const g = G.ach && G.ach.grave;
    if (g && Date.now() > g.t + GRAVE_MS) { G.ach.grave = null; removeGraveMesh(); log('Your gravestone has crumbled to dust, and with it the items inside.', { color: '#ff6060' }); G.dirty = true; return; }
    if (g && !grave) buildGrave();
    if (!g && grave) removeGraveMesh();
  }, 3000);
}
