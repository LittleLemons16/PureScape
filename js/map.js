// ============================================================================
// PureScape — map.js
// Full-screen, pannable & zoomable world map with labelled towns, regions,
// services, resources, monsters, NPCs and players. Open with the 🗺️ button or M.
// ============================================================================
import { matches } from './keybinds.js';
import { G, $, clamp, cbColor } from './config.js';
import { HALF, MAP_LABELS, regionAt, dungeonAt, drawDungeonMap } from './world.js';
import { QUESTS } from './inventory.js';

const FILTERS = [
  ['places', '🏰 Places', true], ['services', '🛠️ Services', true], ['resources', '🌲 Resources', true],
  ['monsters', '☠️ Monsters', true], ['npcs', '🙂 NPCs', true], ['players', '👥 Players', true],
];
const state = { open: false, view: { cx: 0, cz: 0, z: 1 }, filters: Object.fromEntries(FILTERS.map(([k, , on]) => [k, on])) };
let root, cv, ctx, whereEl, raf = 0, W = 0, H = 0, dpr = 1;
const pointers = new Map();
const ZF = HALF / 200;   // label zoom thresholds are written for the original 400-tile map
let pinch = null, hover = null;

const base = () => Math.min(W, H) / (HALF * 2) * 0.96;
const ppu = () => base() * state.view.z;
const toX = (x) => W / 2 + (x - state.view.cx) * ppu();
const toY = (z) => H / 2 + (z - state.view.cz) * ppu();
const toWorld = (sx, sy) => ({ x: state.view.cx + (sx - W / 2) / ppu(), z: state.view.cz + (sy - H / 2) / ppu() });

const STYLE = {
  town: { font: 'bold 14px Georgia, serif', color: '#ffe08a', cat: 'places', pri: 9 },
  danger: { font: 'bold 10px "Trebuchet MS", sans-serif', color: '#ff8a70', cat: 'places', pri: 7 },
  area: { font: 'bold 10px "Trebuchet MS", sans-serif', color: '#ffffff', cat: 'places', pri: 8 },
  water: { font: 'italic bold 8px "Trebuchet MS", sans-serif', color: '#a8e0ff', cat: 'places', pri: 6 },
  road: { font: 'italic 8px "Trebuchet MS", sans-serif', color: '#ecdcb4', cat: 'places', pri: 1 },
  lm: { font: '8px "Trebuchet MS", sans-serif', color: '#e8e0cc', cat: 'places', pri: 3, dot: '#cfc8b4' },
  svc: { font: 'bold 8px "Trebuchet MS", sans-serif', color: '#ffd24a', cat: 'services', pri: 5, dot: '#ffd24a' },
  res: { font: '8px "Trebuchet MS", sans-serif', color: '#8dffa6', cat: 'resources', pri: 4, dot: '#3fe070' },
  mon: { font: 'bold 8px "Trebuchet MS", sans-serif', color: '#ff9a9a', cat: 'monsters', pri: 4, dot: '#ff3a3a' },
};

export function initWorldMap() {
  if (root) return;
  root = document.createElement('div');
  root.id = 'worldmap';
  root.className = 'hidden';
  root.innerHTML = `
    <div class="wm-head">
      <span class="wm-title">🗺️ World Map</span>
      <span class="wm-where" id="wm-where"></span>
      <span class="wm-search"><input id="wm-search" placeholder="🔍 Search places & people" autocomplete="off"><span class="wm-results" id="wm-results"></span></span>
      <button class="wm-btn" id="wm-out" aria-label="Zoom out">−</button>
      <button class="wm-btn" id="wm-in" aria-label="Zoom in">+</button>
      <button class="wm-btn" id="wm-me" aria-label="Centre on me" title="Centre on me">◎</button>
      <button class="wm-btn close" id="wm-close" aria-label="Close map">✕</button>
    </div>
    <div class="wm-body"><canvas id="wm-canvas"></canvas></div>
    <div class="wm-filters" id="wm-filters">${FILTERS.map(([k, label]) => `<button class="wm-chip ${state.filters[k] ? 'on' : ''}" data-f="${k}">${label}</button>`).join('')}<span class="wm-hint">Drag to pan · scroll / pinch to zoom · zoom in for more labels</span></div>`;
  $('app').appendChild(root);
  cv = $('wm-canvas');
  ctx = cv.getContext('2d');
  whereEl = $('wm-where');

  $('minimap')?.addEventListener('click', () => setOpen(true));
  $('wm-close').onclick = () => setOpen(false);
  $('wm-in').onclick = () => zoomAt(W / 2, H / 2, 1.5);
  $('wm-out').onclick = () => zoomAt(W / 2, H / 2, 1 / 1.5);
  $('wm-me').onclick = centreOnMe;
  // search: places on the map and every person in the realm
  const sIn = $('wm-search'), sOut = $('wm-results');
  const findAll = (q) => {
    q = q.trim().toLowerCase(); if (q.length < 2) return [];
    const seen = new Set(), out = [];
    for (const l of MAP_LABELS) { const n = String(l.name).replace(/^[^\w']+\s*/u, ''); if (n.toLowerCase().includes(q) && !seen.has(n)) { seen.add(n); out.push({ name: n, x: l.x, z: l.z + 4, kind: 'place' }); } }
    for (const e of G.entities) if (e.kind === 'npc' && e.name && e.name.toLowerCase().includes(q) && !seen.has(e.name)) { seen.add(e.name); out.push({ name: e.name, x: e.home ? e.home.x : e.pos.x, z: e.home ? e.home.z : e.pos.z, kind: 'person' }); }
    return out.slice(0, 8);
  };
  sIn.addEventListener('keydown', (e) => e.stopPropagation());
  sIn.addEventListener('keyup', (e) => e.stopPropagation());
  sIn.addEventListener('input', () => {
    const res = findAll(sIn.value);
    sOut.innerHTML = res.map((r, i) => `<button class="wm-res" data-i="${i}">${r.kind === 'person' ? '🧑' : '📍'} ${r.name.replace(/[<>&]/g, '')}</button>`).join('') || (sIn.value.trim().length >= 2 ? '<span class="wm-res none">Nothing found</span>' : '');
    sOut.querySelectorAll('[data-i]').forEach((b) => (b.onclick = () => { const r = res[+b.dataset.i]; state.view.cx = r.x; state.view.cz = r.z; if (state.view.z < 4 * ZF) state.view.z = 4 * ZF; clampView(); state.find = { x: r.x, z: r.z, t: performance.now(), name: r.name }; sOut.innerHTML = ''; sIn.blur(); }));
  });
  root.querySelectorAll('.wm-chip').forEach((b) => b.addEventListener('click', () => {
    state.filters[b.dataset.f] = !state.filters[b.dataset.f];
    b.classList.toggle('on', state.filters[b.dataset.f]);
  }));
  window.addEventListener('keydown', (e) => {
    if (!G.started) return;
    const a = document.activeElement;
    if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) return;
    const k = e.key.toLowerCase();
    if (matches('map', k)) { e.preventDefault(); toggle(); } else if (k === 'escape' && state.open) { setOpen(false); }
  });
  window.addEventListener('resize', () => { if (state.open) resize(); });

  cv.addEventListener('wheel', (e) => { e.preventDefault(); const r = cv.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.18 : 1 / 1.18); }, { passive: false });
  cv.addEventListener('pointerdown', (e) => {
    cv.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: state.view.z }; }
    cv.classList.add('drag');
  });
  cv.addEventListener('pointermove', (e) => {
    const r = cv.getBoundingClientRect();
    const p = pointers.get(e.pointerId);
    if (!p) { hover = toWorld(e.clientX - r.left, e.clientY - r.top); updateWhere(hover); return; }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
      if (d > 10) zoomAt(mx, my, (pinch.z * d / pinch.d) / state.view.z);
      return;
    }
    state.view.cx -= dx / ppu();
    state.view.cz -= dy / ppu();
    clampView();
    hover = toWorld(e.clientX - r.left, e.clientY - r.top);
    updateWhere(hover);
  });
  const up = (e) => { pointers.delete(e.pointerId); if (pointers.size < 2) pinch = null; if (!pointers.size) cv.classList.remove('drag'); };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
}

function updateWhere(w) {
  if (!w || Math.abs(w.x) > HALF || Math.abs(w.z) > HALF) { whereEl.textContent = ''; return; }
  const r = regionAt(w.x, w.z);
  whereEl.textContent = `${r.name}${r.wild ? ' ☠ PvP' : r.safe ? ' ✔ safe' : ''}  (${Math.round(w.x)}, ${Math.round(w.z)})`;
}

function clampView() {
  state.view.cx = clamp(state.view.cx, -HALF, HALF);
  state.view.cz = clamp(state.view.cz, -HALF, HALF);
}
function zoomAt(sx, sy, f) {
  const before = toWorld(sx, sy);
  state.view.z = clamp(state.view.z * f, 1, 14 * ZF);
  const after = toWorld(sx, sy);
  state.view.cx += before.x - after.x;
  state.view.cz += before.z - after.z;
  clampView();
}
function centreOnMe() {
  const p = G.player;
  if (!p) return;
  state.view.cx = p.pos.x; state.view.cz = p.pos.z;
  if (state.view.z < 2.5 * ZF) state.view.z = 2.5 * ZF;
  const dg = dungeonAt(p.pos.x, p.pos.z);
  if (dg) {   // underground: frame the whole dungeon
    state.view.cx = (dg.x0 + dg.x1) / 2; state.view.cz = (dg.z0 + dg.z1) / 2;
    state.view.z = clamp(Math.min((W * 0.8) / ((dg.x1 - dg.x0) * base()), (H * 0.75) / ((dg.z1 - dg.z0) * base())), 1, 14 * ZF);
  }
  clampView();
}

function resize() {
  const r = cv.getBoundingClientRect();
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
}
function toggle() { setOpen(!state.open); }
function setOpen(on) {
  if (on === state.open) return;
  state.open = on; G.mapOpen = on;   // (the world map paints its sharp tiles quickly while open, slowly in the background otherwise)
  root.classList.toggle('hidden', !on);
  if (on) {
    resize();
    state.view.z = 1;
    state.view.cx = 0;
    state.view.cz = 0;
    if (G.player && dungeonAt(G.player.pos.x, G.player.pos.z)) centreOnMe();   // underground the map opens on the dungeon you are in
    loop();
  } else cancelAnimationFrame(raf);
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------
let placed = [];
function place(text, font, x, y, pad = 3) {
  ctx.font = font;
  const w = ctx.measureText(text).width;
  const r = { x0: x - w / 2 - pad, x1: x + w / 2 + pad, y0: y - 8 - pad, y1: y + 8 + pad };
  for (const o of placed) if (r.x0 < o.x1 && r.x1 > o.x0 && r.y0 < o.y1 && r.y1 > o.y0) return null;
  placed.push(r);
  return w;
}
function text(str, x, y, font, color, align = 'center') {
  ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(0,0,0,0.9)';
  ctx.lineJoin = 'round';
  ctx.strokeText(str, x, y);
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

/** Map markers for the current step of every quest in progress (talk / bring steps point at the NPC). */
function questTargets() {
  const out = [];
  const o = G.questObjective && G.questObjective(); if (o) out.push({ x: o.x, z: o.z, label: 'Your quest' });
  for (const q of QUESTS) {
    const st = G.quests && G.quests[q.id];
    if (!st || st.done || st.stage < 1 || !q.def) continue;
    const step = q.def.steps[st.stage - 1];
    if (!step || !step.npc) continue;
    const n = G.npcs.find((m) => m.npcId === step.npc);
    if (n) out.push({ x: n.pos.x, z: n.pos.z, label: q.name });
  }
  return out;
}
function draw() {
  const wm = G.world && G.world.mapCanvas;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#0b0a07';
  ctx.fillRect(0, 0, W, H);
  if (!wm) return;
  const s = ppu();
  // Underground the map shows only the dungeon you are in; on the surface no dungeon is shown at all
  const dg = G.player ? dungeonAt(G.player.pos.x, G.player.pos.z) : null;
  const okw = (wx, wz) => (dg ? dungeonAt(wx, wz, 12) === dg : !dungeonAt(wx, wz, 12));
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (dg) {
    drawDungeonMap(ctx, dg, toX, toY, s);
    text(dg.name.toUpperCase(), W / 2, 26, 'bold 16px Georgia, serif', '#ffd890');
  } else {
  ctx.drawImage(wm, toX(-HALF), toY(-HALF), HALF * 2 * s, HALF * 2 * s);
  // Danger zone tint + border
  ctx.fillStyle = 'rgba(170,20,10,0.20)';
  ctx.fillRect(toX(-HALF), toY(-HALF), (HALF - 60) * s, (HALF - 78) * s);
  ctx.save();
  ctx.setLineDash([8, 6]);
  ctx.strokeStyle = '#ff5a3a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(toX(-HALF), toY(-78)); ctx.lineTo(toX(-60), toY(-78)); ctx.lineTo(toX(-60), toY(-HALF));
  ctx.stroke();
  ctx.restore();
  // Safe zone ring around the castle
  ctx.strokeStyle = 'rgba(120,255,140,0.55)';
  ctx.lineWidth = 2;
  ctx.setLineDash([4, 4]);
  ctx.strokeRect(toX(-30), toY(-30), 60 * s, 60 * s);
  ctx.setLineDash([]);
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 3;
  ctx.strokeRect(toX(-HALF), toY(-HALF), HALF * 2 * s, HALF * 2 * s);
  }

  const z = state.view.z / ZF;
  const f = state.filters;
  const margin = 80;
  const vis = (x, y) => x > -margin && y > -margin && x < W + margin && y < H + margin;
  placed = [];

  // --- Dots for live things (drawn under labels)
  if (f.resources) {
    if (z >= 1.8) {
      for (const t of G.world.trees || []) { if (t.depleted || !okw(t.pos.x, t.pos.z)) continue; const x = toX(t.pos.x), y = toY(t.pos.z); if (vis(x, y)) dot(x, y, 2.5, '#2fe060'); }
      for (const r of G.world.rocks || []) { if (!okw(r.pos.x, r.pos.z)) continue; const x = toX(r.pos.x), y = toY(r.pos.z); if (vis(x, y)) dot(x, y, 3, r.depleted ? '#666' : r.minimap || '#bbb'); }
    }
    for (const sp of G.world.spots || []) { if (!okw(sp.pos.x, sp.pos.z)) continue; const x = toX(sp.pos.x), y = toY(sp.pos.z); if (vis(x, y)) dot(x, y, z >= 1.8 ? 3.5 : 2.5, '#59c6ff'); }
  }
  if (f.monsters && z >= 1.8) for (const e of G.enemies) { if (e.dead || !okw(e.pos.x, e.pos.z)) continue; const x = toX(e.pos.x), y = toY(e.pos.z); if (vis(x, y)) dot(x, y, 3.5, '#ff2a2a'); }
  if (f.npcs) for (const n of G.npcs) { if (!okw(n.pos.x, n.pos.z)) continue; const x = toX(n.pos.x), y = toY(n.pos.z); if (vis(x, y)) dot(x, y, 3.5, '#ffff00'); }
  if (f.players) for (const rp of G.remotePlayers.values()) { const x = toX(rp.pos.x), y = toY(rp.pos.z); if (vis(x, y)) { dot(x, y, 4.5, '#ffffff'); text(rp.name, x, y - 11, 'bold 12px "Trebuchet MS", sans-serif', '#fff'); } }

  // --- Static labels, highest priority first so they win collisions
  const list = MAP_LABELS.filter((l) => { const st = STYLE[l.t]; return f[st.cat] && (z >= l.min || dg) && okw(l.x, l.z); }).sort((a, b) => STYLE[b.t].pri - STYLE[a.t].pri);
  for (const l of list) {
    const st = STYLE[l.t];
    const x = toX(l.x), y = toY(l.z);
    if (!vis(x, y)) continue;
    const str = l.t === 'area' || l.t === 'danger' ? l.name.toUpperCase() : l.name;
    const offX = st.dot ? 7 : 0;
    const w = place(str, st.font, x + offX, y);
    if (w == null) continue;
    if (st.dot) { dot(x, y, 4, st.dot, true); }
    text(str, x + offX, y, st.font, st.color);
  }
  // --- NPC / monster names at high zoom
  if (z >= 4.5) {
    if (f.npcs) for (const n of G.npcs) { const x = toX(n.pos.x), y = toY(n.pos.z) - 10; if (vis(x, y) && place(n.name, '9px "Trebuchet MS", sans-serif', x, y) != null) text(n.name, x, y, '9px "Trebuchet MS", sans-serif', '#ffff90'); }
    if (f.monsters) for (const e of G.enemies) { if (e.dead) continue; const lbl = `${e.name} (${e.level})`; const x = toX(e.pos.x), y = toY(e.pos.z) - 10; if (vis(x, y) && place(lbl, '9px "Trebuchet MS", sans-serif', x, y) != null) text(lbl, x, y, '9px "Trebuchet MS", sans-serif', '#ffa0a0'); }
  }

  // --- Quest stars: where your active quests send you next
  for (const t of questTargets()) { if (!okw(t.x, t.z)) continue; const x = toX(t.x), y = toY(t.z); if (vis(x, y)) { text('★', x, y - 4, 'bold 18px Georgia, serif', '#ffe040'); if (z >= 1.2) text(t.label, x, y - 20, '10px "Trebuchet MS", sans-serif', '#fff3a0'); } }
  // --- Walk target & player
  if (G.flag) { const x = toX(G.flag.x), y = toY(G.flag.z); ctx.fillStyle = '#ff3030'; ctx.fillRect(x - 1, y - 14, 2, 14); ctx.fillRect(x, y - 14, 9, 5); }
  const p = G.player;
  if (p) {
    const x = toX(p.pos.x), y = toY(p.pos.z);
    const pulse = 10 + Math.sin(G.time * 4) * 3;
    ctx.beginPath(); ctx.arc(x, y, pulse, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI - p.rotY);
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    text('You', x, y + 20, 'bold 12px "Trebuchet MS", sans-serif', '#ffffff');
    if (state.view.z < 3) { ctx.beginPath(); ctx.arc(x, y, 18, 0, Math.PI * 2); ctx.strokeStyle = '#ffff00'; ctx.lineWidth = 2.5; ctx.stroke(); }
  }

  // --- the place or person you searched for
  if (state.find && performance.now() - state.find.t < 12000) {
    const fx = toX(state.find.x), fy = toY(state.find.z), ph = (performance.now() / 400) % 1;
    ctx.beginPath(); ctx.arc(fx, fy, 10 + ph * 22, 0, Math.PI * 2); ctx.strokeStyle = `rgba(255,210,74,${1 - ph})`; ctx.lineWidth = 3; ctx.stroke();
    dot(fx, fy, 6, '#ffd24a', true); text(state.find.name, fx, fy - 18, 'bold 13px "Trebuchet MS", sans-serif', '#ffd24a');
  }
  // --- Compass & scale bar
  text('N ▲', W - 34, 22, 'bold 15px Georgia, serif', '#ffd77a');
  const bar = (state.view.z < 3 ? 200 : 50) * s;
  const bx = 14, by = H - 16;
  ctx.fillStyle = '#000'; ctx.fillRect(bx - 2, by - 5, bar + 4, 10);
  ctx.fillStyle = '#e8e0cc'; ctx.fillRect(bx, by - 3, bar, 6);
  text(state.view.z < 3 ? '200 tiles' : '50 tiles', bx + bar + 8, by, '9px "Trebuchet MS", sans-serif', '#e8e0cc', 'left');
}

function dot(x, y, r, color, outline) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = cbColor(color); ctx.fill();
  ctx.lineWidth = outline ? 1.5 : 1; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.stroke();
}

function loop() {
  if (!state.open) return;
  try { draw(); } catch (e) { console.error(e); }
  raf = requestAnimationFrame(loop);
}
export const isWorldMapOpen = () => state.open;
