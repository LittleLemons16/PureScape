// ============================================================================
// PureLite: optional helpers in the spirit of RuneLite (switch on in Settings → PureLite).
//   Ground item labels · resource respawn timers · XP per hour · kill / loot counter ·
//   opponent info · idle notifier · item prices · inventory value · tile under your mouse (existing indicators)
// Everything here only reads the game; turning PureLite off removes every overlay.
// ============================================================================
import * as THREE from 'three';
import { G, Bus, log, formatNum } from './config.js';
import { ITEMS } from './inventory.js';
import { makeTextSprite, WB } from './world.js';
import { saveSettings } from './save.js';
import { xpForLevel, levelForXp } from './skills.js';
import { agilityStats } from './skills2.js';

export const PL_FEATURES = [
  ['labels', 'Ground item labels', 'Name and stack size above items on the floor, coloured by value'],
  ['timers', 'Resource timers', 'Seconds until a cut tree or mined rock grows back'],
  ['hud', 'Info box', 'XP per hour, kills and loot value this session, and your opponent'],
  ['idle', 'Idle notifier', 'A message when you have stood still for a minute'],
  ['prices', 'Item prices', 'Shows what an item is worth when you look at it'],
  ['lowhp', 'Low health warning', 'A red flash and a message when your health drops below a quarter'],
  ['goals', 'Level progress', 'XP left to the next level for the skill you are training'],
];
export function pl() { const s = G.settings; if (!s.pl) s.pl = { on: false, labels: true, timers: true, hud: true, idle: true, prices: true, lowhp: true, goals: true }; return s.pl; }
export const plOn = (f) => { const p = G.settings && G.settings.pl; return !!(p && p.on && (!f || p[f] !== false)); };
export function setPL(key, v) { pl()[key] = v; saveSettings(); if (!plOn()) clearAll(); else if (key === 'hud') refreshHud(true); }

// ---- session numbers ---------------------------------------------------------------------------
const S = { t0: 0, xp: {}, kills: 0, lootGp: 0, last: null };
Bus.on('xp', (id, gained) => { if (!gained) return; if (!S.t0) S.t0 = G.time || 1; S.xp[id] = (S.xp[id] || 0) + gained; S.last = id; });
Bus.on('kill', () => { S.kills++; });
Bus.on('lootGp', (gp) => { S.lootGp += gp || 0; });

// ---- 3D labels -----------------------------------------------------------------------------------
const lab = new Map();   // entity -> { sprite, text }
function label(ent, text, color, y) {
  let r = lab.get(ent);
  if (r && r.text === text && r.color === color) { r.sprite.visible = true; return; }
  if (r) { r.sprite.removeFromParent(); r.sprite.userData.dispose?.(); }
  const sprite = makeTextSprite(text, { color, worldHeight: 0.5, bg: 'rgba(0,0,0,0.5)' });
  sprite.position.set(ent.pos.x, ent.pos.y + y, ent.pos.z);
  G.scene.add(sprite);
  lab.set(ent, { sprite, text, color });
}
function hideLabels(keep) { for (const [e, r] of lab) { if (!keep.has(e)) { r.sprite.removeFromParent(); r.sprite.userData.dispose?.(); lab.delete(e); } } }
function clearAll() { hideLabels(new Set()); const h = document.getElementById('pl-box'); if (h) h.classList.add('hidden'); }

const gpColor = (v) => v >= 100000 ? '#d890ff' : v >= 10000 ? '#7ab0ff' : v >= 1000 ? '#7dff7d' : '#ffffff';

// ---- info box ------------------------------------------------------------------------------------
let hud = null, hudT = 0;
function refreshHud(force) {
  if (!plOn('hud')) { if (hud) hud.classList.add('hidden'); return; }
  if (!hud) { hud = document.createElement('div'); hud.id = 'pl-box'; document.getElementById('hud').appendChild(hud); }
  hud.classList.remove('hidden');
  const hrs = Math.max(1 / 60, (G.time - (S.t0 || G.time)) / 3600);
  const name = (id) => id[0].toUpperCase() + id.slice(1);
  const top = Object.entries(S.xp).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, x]) => `<div>${name(id)}: <b>${formatNum(Math.round(x / hrs))}</b> xp/h</div>`).join('') || '<div class="pl-muted">Train a skill to see XP/hour</div>';
  let goal = '';
  if (plOn('goals') && S.last && G.skills[S.last]) {
    const xp = G.skills[S.last].xp || 0, lv = levelForXp(xp);
    if (lv < 99) { const a = xpForLevel(lv), b = xpForLevel(lv + 1), f = Math.max(0, Math.min(1, (xp - a) / (b - a)));
      goal = `<div class="pl-goal">${name(S.last)} ${lv} → ${lv + 1}: <b>${formatNum(Math.ceil(b - xp))}</b> xp<div class="pl-bar"><i style="width:${(f * 100).toFixed(1)}%"></i></div></div>`; }
  }
  const t = G.player && G.player.combatTarget;
  const opp = t && !t.dead && t.def ? `<div class="pl-opp">⚔ ${t.def.name} (lvl ${t.def.level}) ${Math.ceil(t.hp)}/${t.maxHp}<div class="pl-bar hp"><i style="width:${(100 * Math.max(0, t.hp) / t.maxHp).toFixed(0)}%"></i></div></div>` : '';
  const packGp = G.inventory.reduce((a, it) => a + (it && ITEMS[it.id] ? (ITEMS[it.id].value || 0) * it.qty : 0), 0) + (G.coins || 0);
  const mins = Math.floor((G.time - (S.t0 || G.time)) / 60);
  let ag = ''; try { const a = agilityStats(); if (a.next) ag = `<div>🏃 Lap: obstacle ${a.next + 1}/6 · ${Math.floor(a.lapTime)}s</div>`; else if (a.laps) ag = `<div>🏃 Laps <b>${a.laps}</b> · best ${Math.floor(a.best / 60)}:${String(Math.floor(a.best % 60)).padStart(2, '0')}</div>`; } catch (e) { /* ignore */ }
  const html = `<div class="pl-title">PureLite <span class="pl-muted">${mins}m</span></div>${top}${goal}<div>Kills <b>${S.kills}</b> · Loot <b>${formatNum(S.lootGp)}</b> gp</div><div>Pack worth <b>${formatNum(packGp)}</b> gp</div>${ag}${opp}`;
  if (force || hud._html !== html) { hud.innerHTML = html; hud._html = html; }
}

// ---- idle notifier -------------------------------------------------------------------------------
let idleFor = 0, idleTold = false, lastPos = null, lowTold = false;
function flash() {
  let f = document.getElementById('pl-flash');
  if (!f) { f = document.createElement('div'); f.id = 'pl-flash'; document.body.appendChild(f); }
  f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
}

export function updatePureLite(dt) {
  if (!G.started || !G.player) return;
  if (!plOn()) { if (lab.size) clearAll(); return; }
  const p = G.player;
  // labels
  const keep = new Set();
  if (plOn('labels')) {
    for (const gi of G.groundItems) {
      if (Math.abs(gi.pos.x - p.pos.x) > 22 || Math.abs(gi.pos.z - p.pos.z) > 22) continue;
      const worth = (ITEMS[gi.itemId].value || 0) * gi.qty;
      label(gi, gi.name + (gi.qty > 1 ? ' (' + formatNum(gi.qty) + ')' : ''), gpColor(worth), 1.3); keep.add(gi);
    }
  }
  hudT -= dt;
  if (hudT <= 0) {
    hudT = 0.5;
    if (plOn('timers')) {
      for (const list of [WB.W.trees, WB.W.rocks]) for (const e of list) {
        if (!e.depleted || e.removed || !e.respawnAt) continue;
        if (Math.abs(e.pos.x - p.pos.x) > 24 || Math.abs(e.pos.z - p.pos.z) > 24) continue;
        const left = Math.max(0, Math.ceil(e.respawnAt - G.time));
        label(e, left + 's', '#ffd24a', 1.6); keep.add(e);
      }
    }
    hideLabels(keep);
    refreshHud();
  } else for (const e of lab.keys()) keep.add(e);
  // low health warning
  if (plOn('lowhp')) {
    const low = p.hp > 0 && p.hp / p.maxHp < 0.25;
    if (low && !lowTold) { lowTold = true; log('[PureLite] Your health is low!', { color: '#ff6060' }); flash(); }
    if (!low) lowTold = false;
  }
  // idle notifier
  if (plOn('idle')) {
    const moved = lastPos && Math.hypot(lastPos.x - p.pos.x, lastPos.z - p.pos.z) > 0.2;
    lastPos = { x: p.pos.x, z: p.pos.z };
    if (moved || p.action || p.combatTarget || p.moving || p.dead) { idleFor = 0; idleTold = false; }
    else { idleFor += dt; if (idleFor > 60 && !idleTold) { idleTold = true; log('[PureLite] You are idle.', { color: '#7fe0ff' }); } }
  }
}

/** The value line added to item descriptions. */
export function priceLine(id) {
  if (!plOn('prices')) return '';
  const d = ITEMS[id]; if (!d || !d.value) return '';
  return `Value ${formatNum(d.value)} gp`;
}
