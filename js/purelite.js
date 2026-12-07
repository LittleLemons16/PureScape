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

export const PL_FEATURES = [
  ['labels', 'Ground item labels', 'Name and stack size above items on the floor, coloured by value'],
  ['timers', 'Resource timers', 'Seconds until a cut tree or mined rock grows back'],
  ['hud', 'Info box', 'XP per hour, kills and loot value this session, and your opponent'],
  ['idle', 'Idle notifier', 'A message when you have stood still for a minute'],
  ['prices', 'Item prices', 'Shows what an item is worth when you look at it'],
];
export function pl() { const s = G.settings; if (!s.pl) s.pl = { on: false, labels: true, timers: true, hud: true, idle: true, prices: true }; return s.pl; }
export const plOn = (f) => { const p = G.settings && G.settings.pl; return !!(p && p.on && (!f || p[f] !== false)); };
export function setPL(key, v) { pl()[key] = v; saveSettings(); if (!plOn()) clearAll(); else if (key === 'hud') refreshHud(true); }

// ---- session numbers ---------------------------------------------------------------------------
const S = { t0: 0, xp: {}, kills: 0, lootGp: 0, last: null };
Bus.on('xp', (id, gained) => { if (!gained) return; if (!S.t0) S.t0 = G.time || 1; S.xp[id] = (S.xp[id] || 0) + gained; });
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
  const hrs = Math.max(1 / 60, (G.time - S.t0) / 3600);
  const top = Object.entries(S.xp).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, x]) => `<div>${id[0].toUpperCase() + id.slice(1)}: <b>${formatNum(Math.round(x / hrs))}</b> xp/h</div>`).join('') || '<div class="muted">No XP yet</div>';
  const t = G.player && G.player.combatTarget;
  const opp = t && !t.dead && t.def ? `<div class="pl-opp">⚔ ${t.def.name} (lvl ${t.def.level}) — ${Math.ceil(t.hp)}/${t.maxHp}</div>` : '';
  const html = `<div class="pl-title">PureLite</div>${top}<div>Kills: <b>${S.kills}</b></div>${opp}`;
  if (force || hud._html !== html) { hud.innerHTML = html; hud._html = html; }
}

// ---- idle notifier -------------------------------------------------------------------------------
let idleFor = 0, idleTold = false, lastPos = null;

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
