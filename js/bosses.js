// ============================================================================
// PureScape — bosses.js
// Boss fights with real mechanics, for every boss in the realm:
//   slam    – a red ring appears under you: step out before it bursts
//   adds    – at two-thirds and one-third health the boss calls helpers
//   enrage  – below 30% health it hits harder and faster
//   switch  – it swaps between melee and magic every few attacks (Ward of Steel only stops melee)
// Plus three new bosses: the Mire Hydra (Mirefen swamp), Queen Skadi (Frostlands) and the
// Stormcaller (Sapphire Coast), each with its own unique weapon.
// ============================================================================
import * as THREE from 'three';
import { G, log } from './config.js';
import { Audio } from './audio.js';
import { defItem, ITEMS } from './inventory.js';
import { WB, groundY, unregisterEntity } from './world.js';
import { ENEMY_DEFS, createEnemy, damagePlayer } from './combat.js';

export const NEW_BOSSES = [
  ['mire_hydra', -300, 60], ['queen_skadi', 120, -520], ['stormcaller', 640, -150],
];
// which mechanics each boss uses, and what it summons
export const MECH = {
  mire_hydra: { slam: 'Poison spills across the ground!', adds: 'hydra_head', enrage: true },
  queen_skadi: { slam: 'Ice spikes rise beneath you!', enrage: true, adds: 'frost_wraith' },
  stormcaller: { slam: 'Lightning gathers where you stand!', switch: true },
  gravewarden: { adds: 'skeleton' }, wraith_lord: { slam: 'The ground fills with grasping spirits!' }, vazgoroth: { slam: 'Hellfire erupts beneath you!', enrage: true },
  ember_drake: { slam: 'Molten rock rains down!', enrage: true }, hollow_king: { adds: 'ghost', switch: true }, frostfang: { slam: 'The ice cracks under you!' },
  amunhotep: { switch: true }, morwen: { switch: true }, gravel_king: { adds: 'rock_crab' }, old_gnarl: { adds: 'wolf' },
};

export function initBosses() {
  if (initBosses.done) return; initBosses.done = true;
  const B = (id, o) => { if (!ENEMY_DEFS[id]) ENEMY_DEFS[id] = Object.assign({ respawn: 300, wander: 2, aggro: 12, aggroCb: 999, speed: 5, special: true }, o); };
  B('mire_hydra', { name: 'The Mire Hydra', level: 98, hp: 2200, att: 96, str: 98, def: 90, atkB: 80, defB: 80, maxHit: 48, boss: true, specialMsg: 'The Mire Hydra spits venom!', specialColor: 0x6ae04a,
    examine: 'Cut off one head and two more grow back. Probably.', look: { build: 'demon', scale: 2.4, skin: '#2a6a3a', tunic: '#1a4a2a', legs: '#1a3a22', shoes: '#0a2a12', hair: null },
    drops: { always: [['big_bones', 2], ['coins', 2000, 6000]], table: [['hydra_whip', 1, 1, 0.03], ['snapdragon_seed', 1, 3, 0.15], ['ranarr_herb', 3, 8, 0.25], ['rune_platelegs', 1, 1, 0.08], ['dragon_scale_dust', 5, 12, 0.3]] } });
  B('hydra_head', { name: 'Hydra head', level: 40, hp: 160, att: 40, str: 38, def: 30, atkB: 20, defB: 20, maxHit: 12, noDrops: true, respawn: 1e9, special: false, examine: 'It snaps.', look: { build: 'demon', scale: 0.9, skin: '#3a8a4a', tunic: '#2a6a3a', legs: '#2a5a32', hair: null }, drops: { always: [], table: [] } });
  B('queen_skadi', { name: 'Queen Skadi', level: 108, hp: 2600, att: 104, str: 100, def: 96, atkB: 88, defB: 88, maxHit: 50, boss: true, magic: true, range: 8, projColor: 0x9ad8ff, specialMsg: 'Queen Skadi calls a blizzard!', specialColor: 0xc8f0ff,
    examine: 'The frost obeys her. So, usually, does everyone else.', look: { build: 'ghost', scale: 2.2, skin: '#d8f0ff', tunic: '#8ac8f0', legs: '#6aa8d8', hair: null }, gear: { head: 'frostfang_crown' },
    drops: { always: [['big_bones', 2], ['coins', 2500, 7000]], table: [['frost_longbow', 1, 1, 0.03], ['rune_arrow', 50, 150, 0.3], ['red_chinchompa', 5, 15, 0.2], ['runite_ore', 2, 4, 0.2], ['shark', 4, 8, 0.25]] } });
  B('stormcaller', { name: 'The Stormcaller', level: 104, hp: 2400, att: 100, str: 102, def: 92, atkB: 84, defB: 84, maxHit: 50, boss: true, specialMsg: 'The Stormcaller hurls a thunderbolt!', specialColor: 0xfff07a,
    examine: 'Sailors whisper his name when the sky turns green.', look: { build: 'knight', scale: 2.3, skin: '#3a4a6a', tunic: '#2a3a5a', legs: '#1a2a4a', hair: null }, gear: { weapon: 'gravewarden_blade', head: 'captains_hat' },
    drops: { always: [['big_bones', 2], ['coins', 2500, 7000]], table: [['storm_staff', 1, 1, 0.03], ['sea_chart', 1, 3, 0.3], ['law_rune', 20, 60, 0.3], ['death_rune', 20, 60, 0.25], ['raw_shark', 3, 8, 0.25]] } });
  defItem('hydra_whip', { name: 'Hydra whip', value: 0, untradeable: true, type: 'weapon', slot: 'weapon', style: 'melee', speed: 3, range: 2.2, req: { attack: 75 }, bonus: { atk: 86, str: 78 }, icon: { shape: 'sword', color: '#3ac05a', glow: true }, color3d: '#3ac05a', examine: 'Quick, and it still twitches. From the Mire Hydra.' });
  defItem('frost_longbow', { name: 'Frost longbow', value: 0, untradeable: true, type: 'weapon', slot: 'weapon', twoHanded: true, style: 'ranged', speed: 5, range: 10, req: { ranged: 75 }, bonus: { rng: 80 }, icon: { shape: 'longbow', color: '#9ad8ff' }, color3d: '#9ad8ff', examine: 'Cold to hold, colder to be hit by. From Queen Skadi.' });
  defItem('storm_staff', { name: 'Storm staff', value: 0, untradeable: true, type: 'weapon', slot: 'weapon', style: 'magic', speed: 5, range: 9, element: 'air', req: { magic: 75 }, bonus: { mag: 32, magDmg: 18, atk: 4, str: 8 }, icon: { shape: 'staff', color: '#f0e05a' }, color3d: '#f0e05a', examine: 'Unlimited air runes, and a faint smell of ozone. From the Stormcaller.' });
  setInterval(tick, 250);
}

let ring = null, mark = null;
function clearMark() { if (ring) { WB.scene.remove(ring); ring = null; } mark = null; }
function ownDef(e) { if (!e._own) { e.def = Object.assign({}, e.def); e._own = true; } return e.def; }
function tick() {
  if (!G.started || !G.player) return;
  const p = G.player;
  // the whirlpool / slam ring
  if (mark) {
    mark.t -= 0.25; if (ring) ring.material.opacity = 0.35 + 0.55 * (1 - mark.t / 2.2);
    if (mark.t <= 0) {
      G.fx?.burst?.(mark.x, mark.y + 0.3, mark.z, { count: 26, color: mark.col, speed: 4, up: 4, life: 0.8, size: 0.28, gravity: 6 });
      if (!p.dead && Math.hypot(p.pos.x - mark.x, p.pos.z - mark.z) < 2.3 && mark.e && !mark.e.dead) { damagePlayer(Math.max(3, Math.round(p.maxHp * 0.22)), mark.e, 'magic'); log('You were caught in it!', { color: '#ff6060' }); }
      clearMark();
    }
  }
  for (const e of G.enemies) {
    const m = MECH[e.type];
    if (!m) continue;
    if (e.dead) { if (e._own) { e.def = ENEMY_DEFS[e.type]; e._own = false; } if (e._m) { for (const a of e._m.adds) despawn(a); e._m = null; } continue; }
    if (e.target !== p) continue;
    const st = (e._m = e._m || { slam: 6 + Math.random() * 3, step: 0, enr: false, adds: [], sw: 0 });
    const frac = e.hp / e.maxHp;
    if (m.slam && !mark) { st.slam -= 0.25; if (st.slam <= 0) { st.slam = 8 + Math.random() * 4; slam(e, m.slam); } }
    if (m.adds && ENEMY_DEFS[m.adds]) for (const [i, th] of [[1, 0.66], [2, 0.33]]) if (st.step < i && frac < th) {
      st.step = i;
      for (let k = 0; k < 2; k++) { const a = k * Math.PI + Math.random(); const s = createEnemy(m.adds, e.pos.x + Math.sin(a) * 2.5, e.pos.z + Math.cos(a) * 2.5); s.respawnOverride = 1e9; s.def = Object.assign({}, s.def, { aggro: 14, aggroCb: 999, noDrops: true }); st.adds.push(s); }
      log(`${e.def.name} calls for help!`, { color: '#ff9f6a' }); Audio.error?.();
    }
    if (m.enrage && !st.enr && frac < 0.3) { st.enr = true; const d = ownDef(e); d.speed = Math.max(2, d.speed - 2); d.maxHit = Math.round(d.maxHit * 1.2); log(`${e.def.name} becomes enraged!`, { color: '#ff6060' }); G.fx?.burst?.(e.pos.x, e.pos.y + 2, e.pos.z, { count: 30, color: 0xff3a2a, speed: 3, up: 3, life: 0.8, size: 0.3, gravity: 2 }); }
    if (m.switch && e.attacks >= st.sw + 5) {
      st.sw = e.attacks; const d = ownDef(e); d.magic = !d.magic; d.range = d.magic ? 7 : undefined; d.projColor = d.projColor || 0xb060ff;
      log(d.magic ? `${e.def.name} switches to magic attacks!` : `${e.def.name} switches to melee: Ward of Steel will block it!`, { color: '#d090ff' });
    }
  }
}
function slam(e, msg) {
  const p = G.player;
  mark = { x: p.pos.x, z: p.pos.z, y: p.pos.y, t: 2.2, e, col: e.def.specialColor || 0xff5a3a };
  ring = new THREE.Mesh(new THREE.RingGeometry(0.4, 2.2, 24), new THREE.MeshBasicMaterial({ color: 0xff3a3a, transparent: true, opacity: 0.4, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.set(p.pos.x, groundY(p.pos.x, p.pos.z) + 0.06, p.pos.z); WB.scene.add(ring);
  log(`${msg} Move!`, { color: '#ff6060' }); Audio.error?.();
}
function despawn(a) { setTimeout(() => { if (!a.dead && a.target) return; G.scene.remove(a.model.root); unregisterEntity(a); const i = G.enemies.indexOf(a); if (i >= 0) G.enemies.splice(i, 1); }, 8000); }
/** Every boss in the realm, for the boss log. */
export const allBosses = () => Object.entries(ENEMY_DEFS).filter(([, d]) => d.boss).map(([id, d]) => ({ id, name: d.name, level: d.level }));
