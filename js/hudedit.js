// ============================================================================
// PureScape — hudedit.js
// "Configure HUD": drag any on-screen element to where you want it. Positions
// are stored as a fraction of the screen so they survive resizes and rotation.
// ============================================================================
import { G, $ } from './config.js';
import { saveSettings } from './save.js';

const PARTS = [
  ['minimap-wrap', 'Minimap'], ['quest-tracker', 'Quest tracker'], ['target-bar', 'Target bar'], ['top-buttons', 'Top buttons'],
  ['xp-tracker', 'XP counter'], ['chatbox', 'Chat'], ['side-panel', 'Tabs & backpack'], ['joystick', 'Joystick'],
  ['action-btn', 'Action button'], ['btn-chat-toggle', 'Chat button'], ['btn-panel-toggle', 'Panel button'],
  ['orb-hp', 'Health orb'], ['orb-prayer', 'Prayer orb'], ['orb-run', 'Run orb'], ['fps-counter', 'FPS counter'],
];
const MOBILE_ONLY = new Set(['joystick', 'btn-chat-toggle', 'btn-panel-toggle']);   // not shown on PC, so not offered there
let editing = false;
let selected = null;
const labelOf = (id) => (PARTS.find((p) => p[0] === id) || [id, id])[1];
function selectPart(id) {
  selected = id;
  for (const [pid] of PARTS) $(pid)?.classList.toggle('hud-selected', pid === id);
  updateSizeUi();
}
function updateSizeUi() {
  const ui = document.getElementById('hud-size-ctl');
  if (!ui) return;
  const sc = selected ? ((G.settings.hudScale || {})[selected] || 1) : 1;
  ui.querySelector('.hud-sel').textContent = selected ? labelOf(selected) : 'Tap an element';
  ui.querySelector('b').textContent = Math.round(sc * 100) + '%';
  ui.querySelectorAll('button').forEach((b) => { b.disabled = !selected; });
}
function bumpScale(d) {
  if (!selected) return;
  const m = (G.settings.hudScale = G.settings.hudScale || {});
  const v = Math.round(Math.min(2, Math.max(0.5, (m[selected] || 1) + d)) * 20) / 20;
  if (v === 1) delete m[selected]; else m[selected] = v;
  G.settings.hudCustom = true;                 // resizing is customising too: never re-arranged for you afterwards
  saveSettings(); applyHudLayout(); updateSizeUi();
}

const layout = () => (G.settings.hud = G.settings.hud || {});

/** The centre of a HUD part where the stylesheet puts it (no saved move applied). Hidden parts are measured briefly. */
function naturalCentre(el) {
  const prevT = el.style.translate; el.style.translate = '';
  const hid = getComputedStyle(el).display === 'none';
  if (hid) { el.style.display = 'block'; el.style.visibility = 'hidden'; }
  const r = el.getBoundingClientRect();
  if (hid) { el.style.display = ''; el.style.visibility = ''; }
  el.style.translate = prevT;
  return r.width || r.height ? [r.left + r.width / 2, r.top + r.height / 2] : null;
}
/**
 * Apply saved positions (called at start, on resize, and after every drag).
 * Positions are kept as where the part's CENTRE sits on the screen (fractions of the width and height), so an update
 * that changes a part's default spot or size never moves the layout you chose. Layouts saved by older versions
 * (offsets from the default spot) are converted the first time they are seen.
 */
export function applyHudLayout(only) {
  const L = layout(), W = window.innerWidth, H = window.innerHeight;
  let changed = false;
  for (const [id] of PARTS) {
    if (only && !only.has(id)) continue;
    const el = $(id);
    if (!el) continue;
    const sc = (G.settings.hudScale || {})[id];
    el.style.scale = sc && sc !== 1 ? String(sc) : '';        // per-element size (set in Configure HUD)
    let o = L[id];
    if (!o) { el.style.translate = ''; continue; }
    const nat = naturalCentre(el);
    if (!nat) continue;
    if (Array.isArray(o)) { o = L[id] = { c: [(nat[0] + o[0] * W) / W, (nat[1] + o[1] * H) / H] }; changed = true; }   // old offset format -> screen position
    el.style.translate = `${(o.c[0] * W - nat[0]).toFixed(1)}px ${(o.c[1] * H - nat[1]).toFixed(1)}px`;
    if (!editing) { const cur = (el.style.translate || '0px 0px').split(' ').map((v) => parseFloat(v) || 0); const [cx, cy] = clampIntoScreen(el, cur[0], cur[1]); el.style.translate = `${cx}px ${cy}px`; }   // always fully on screen
  }
  if (changed) saveSettings();
}

function clampIntoScreen(el, dx, dy) {
  // dx/dy are the offsets that would be applied; keep the whole element on screen
  const r = el.getBoundingClientRect();
  const cur = (el.style.translate || '0px 0px').split(' ').map((v) => parseFloat(v) || 0);
  const baseL = r.left - cur[0], baseT = r.top - cur[1];
  const minX = -baseL, maxX = window.innerWidth - r.width - baseL;
  const minY = -baseT, maxY = window.innerHeight - r.height - baseT;
  return [Math.min(Math.max(maxX, minX), Math.max(minX, dx)), Math.min(Math.max(maxY, minY), Math.max(minY, dy))];
}

function enableDrag(el, id) {
  let sx = 0, sy = 0, ox = 0, oy = 0, drag = false;
  el._hudDown = (e) => {
    if (!editing) return;
    e.preventDefault(); e.stopPropagation();
    selectPart(id);
    drag = true;
    const cur = (el.style.translate || '0px 0px').split(' ').map((v) => parseFloat(v) || 0);
    ox = cur[0]; oy = cur[1]; sx = e.clientX; sy = e.clientY;
    el.setPointerCapture?.(e.pointerId);
    el.classList.add('hud-dragging');
  };
  el._hudMove = (e) => {
    if (!drag) return;
    const [x, y] = clampIntoScreen(el, ox + e.clientX - sx, oy + e.clientY - sy);
    el.style.translate = `${x}px ${y}px`;
  };
  el._hudUp = () => {
    if (!drag) return;
    drag = false;
    el.classList.remove('hud-dragging');
    const r = el.getBoundingClientRect();
    layout()[id] = { c: [(r.left + r.width / 2) / window.innerWidth, (r.top + r.height / 2) / window.innerHeight] };   // where you put it on the screen
    G.settings.hudCustom = true;               // you placed something yourself: don't re-arrange the layout for you when the screen turns
    saveSettings();
  };
  el.addEventListener('pointerdown', el._hudDown);
  el.addEventListener('pointermove', el._hudMove);
  el.addEventListener('pointerup', el._hudUp);
  el.addEventListener('pointercancel', el._hudUp);
}

let bar = null;
export function enterHudEdit() {
  if (editing) return;
  editing = true;
  document.body.classList.add('hud-editing');
  document.body.classList.remove('panel-collapsed');
  // show every element so it can be placed (even mobile-only ones)
  for (const [id, label] of PARTS) {
    const el = $(id);
    if (!el || (!G.isMobile && MOBILE_ONLY.has(id) && !(id === 'joystick' && document.body.classList.contains('joystick-on')))) continue;
    el.classList.add('hud-movable');
    el.dataset.hudLabel = label;
    if (!el._hudDown) enableDrag(el, id);
  }
  bar = document.createElement('div');
  bar.id = 'hud-edit-bar';
  bar.innerHTML = '<span class="hud-grip" title="Drag this to move the bar">✥ Drag me · drag items to move</span><span class="hud-size-ctl" id="hud-size-ctl"><span class="hud-sel"></span><button class="btn btn-small" id="hud-minus" aria-label="Smaller">−</button><b></b><button class="btn btn-small" id="hud-plus" aria-label="Larger">+</button></span><button class="btn btn-small" id="hud-reset">Reset all</button><button class="btn btn-primary btn-small" id="hud-done">Done</button>';
  document.body.appendChild(bar);
  selected = null; updateSizeUi();
  // the editor bar can be dragged out of the way (grab its left label)
  { const grip = bar.querySelector('.hud-grip'); let sx = 0, sy = 0, ox = 0, oy = 0, on = false;
    grip.addEventListener('pointerdown', (e) => { on = true; sx = e.clientX; sy = e.clientY; const c = (bar.style.translate || '0px 0px').split(' ').map((v) => parseFloat(v) || 0); ox = c[0]; oy = c[1]; grip.setPointerCapture?.(e.pointerId); e.preventDefault(); e.stopPropagation(); });
    grip.addEventListener('pointermove', (e) => { if (on) bar.style.translate = `${ox + e.clientX - sx}px ${oy + e.clientY - sy}px`; });
    const end = () => { on = false; }; grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end); }
  bar.querySelector('#hud-minus').onclick = () => bumpScale(-0.1);
  bar.querySelector('#hud-plus').onclick = () => bumpScale(0.1);
  bar.querySelector('#hud-reset').onclick = () => { G.settings.hud = {}; G.settings.hudScale = {}; saveSettings(); applyHudLayout(); updateSizeUi(); };
  bar.querySelector('#hud-done').onclick = exitHudEdit;
}
export function exitHudEdit() {
  editing = false;
  document.body.classList.remove('hud-editing');
  for (const [id] of PARTS) $(id)?.classList.remove('hud-movable', 'hud-selected');
  selected = null;
  bar?.remove(); bar = null;
  applyHudLayout();
}
export function resetHudPart(id) { delete layout()[id]; if (G.settings.hudScale) delete G.settings.hudScale[id]; saveSettings(); applyHudLayout(); }
export const isHudEditing = () => editing;

/** Drag the chat box by its tab strip (or the ✥ handle) to move it anywhere; a plain click on a tab still switches tabs. */
function initChatHandle() {
  const strip = $('chat-tabs'), box = $('chatbox'), h = $('chat-move');
  if (!strip || !box || strip._ready) return;
  strip._ready = true;
  strip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('#chat-grip')) return;
    const sx = e.clientX, sy = e.clientY;
    const cur0 = (box.style.translate || '0px 0px').split(' ').map((v) => parseFloat(v) || 0);
    let moved = false;
    const move = (ev) => {
      if (!moved) { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return; moved = true; box.classList.add('hud-dragging'); }
      const [x, y] = clampIntoScreen(box, cur0[0] + ev.clientX - sx, cur0[1] + ev.clientY - sy);
      box.style.translate = `${x}px ${y}px`;
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      if (!moved) return;
      box.classList.remove('hud-dragging');
      const cur = (box.style.translate || '0px 0px').split(' ').map((v) => parseFloat(v) || 0);
      layout().chatbox = [cur[0] / window.innerWidth, cur[1] / window.innerHeight];
      saveSettings();
      const swallow = (c) => { c.stopImmediatePropagation(); c.preventDefault(); };   // a drag must not also switch chat tabs
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, true), 60);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  });
  if (h) { h.title = 'Drag the chat box to move it (double-click to reset)'; h.addEventListener('dblclick', () => resetHudPart('chatbox')); }
}

// ---- the recommended phone layout ---------------------------------------------------------------
// Where each piece sits, as a fraction of the screen: [x, y, anchor]. Anchors: c = centre, tl / tr / br = that corner.
const PHONE_LAYOUT = {
  'minimap-wrap': [0.011, 0.022, 'tl'],        // minimap + orbs tucked into the top-left corner (a hair in so the rings and the orbs are not cut off)
  'btn-chat-toggle': [0.211, 0.070, 'c'],      // chat bubble up beside the health orbs
  'top-buttons': [0.995, 0.020, 'tr'],
  'xp-tracker': [0.995, 0.132, 'tr'],
  'fps-counter': [0.995, 0.205, 'tr'],         // under the XP counter (it used to sit on top of it)
  'side-panel': [0.998, 0.978, 'br'],          // tab strip: bottom right, right against the screen edge
  'joystick': [0.111, 0.739, 'c'],
  'action-btn': [0.822, 0.86, 'c'],            // right beside the tab strip
};
/** Moves the phone HUD to the recommended layout (works at any screen size). */
export function applyRecommendedLayout() {
  G.settings.hudCustom = false;
  const L = layout(), W = window.innerWidth, H = window.innerHeight;
  const body = document.body, wasCollapsed = body.classList.contains('panel-collapsed');
  body.classList.add('panel-collapsed');                       // measure the tab strip on its own
  delete L['quest-tracker']; { const q = $('quest-tracker'); if (q) q.style.translate = ''; }     // the quest box simply follows the minimap (stylesheet puts it right under it)
  for (const id of Object.keys(PHONE_LAYOUT)) { delete L[id]; const el = $(id); if (el) el.style.translate = ''; if (G.settings.hudScale) delete G.settings.hudScale[id]; if (el) el.style.scale = ''; }
  for (const [id, [fx, fy, anchor]] of Object.entries(PHONE_LAYOUT)) {
    const el = $(id); if (!el) continue;
    const hid = getComputedStyle(el).display === 'none';
    if (hid) { el.style.display = 'block'; el.style.visibility = 'hidden'; }
    const r = el.getBoundingClientRect();
    const cur = anchor === 'c' ? [r.left + r.width / 2, r.top + r.height / 2] : anchor === 'tl' ? [r.left, r.top] : anchor === 'tr' ? [r.right, r.top] : [r.right, r.bottom];
    if (hid) { el.style.display = ''; el.style.visibility = ''; }
    L[id] = [(fx * W - cur[0]) / W, (fy * H - cur[1]) / H];
  }
  if (!wasCollapsed) body.classList.remove('panel-collapsed');
  applyHudLayout();
  saveSettings();
}

export function initHudEdit() {
  delete layout().chatbox;     // the chat box always starts in its default spot; moving it only lasts for this session
  if (G.settings.phoneLayoutPending && G.isMobile) { G.settings.phoneLayoutPending = false; applyRecommendedLayout(); }   // new phone players start with the recommended layout
  // one-time tidy-up for phone layouts saved by older versions (the tab strip and top buttons sat a little off the screen edge)
  // A phone layout you never changed yourself is rebuilt fresh every start (positions measured on an earlier visit, or by an older
  // version, can be off: then the minimap or the tab strip ended up in the wrong place after an update). Layouts you arranged stay.
  const autoPhone = () => G.isMobile && !G.settings.hudCustom && !editing;
  if (autoPhone()) applyRecommendedLayout();
  G.settings.hudV = 5;
  applyHudLayout();
  initChatHandle();
  // A part that changes size after it was placed (the 'Solo' pill becoming 'World 1', the XP number growing, icons and fonts
  // that finish loading late, which happens on the first start after every update) used to drift away from where you put it,
  // because it is anchored to a screen edge. Re-place everything whenever any part changes size, and once fonts are ready.
  // (The tab panel, the chat and the quest box are left out: they are meant to grow from their edge when they open or fill up.)
  let szT = 0; const dirtyParts = new Set();
  const replace = (ids) => { if (ids) ids.forEach((i) => dirtyParts.add(i)); clearTimeout(szT); szT = setTimeout(() => { if (!editing) applyHudLayout(dirtyParts.size ? new Set(dirtyParts) : null); dirtyParts.clear(); }, 60); };
  const GROWS = new Set(['side-panel', 'chatbox', 'quest-tracker']);
  if (window.ResizeObserver) { const ro = new ResizeObserver((entries) => replace(entries.map((e) => e.target.id))); for (const [id] of PARTS) { const el = $(id); if (el && !GROWS.has(id)) ro.observe(el); } }
  const small = () => { if (autoPhone()) { applyRecommendedLayout(); return; } replace(PARTS.map(([id]) => id).filter((id) => !GROWS.has(id))); };   // once everything has loaded, set the phone layout again
  document.fonts?.ready?.then(small);
  window.addEventListener('load', small);
  setTimeout(small, 1500); setTimeout(small, 5000);
  // turning the phone: layouts you never changed are re-fitted to the new shape (so the tab strip stays against the screen edge)
  let rotT = 0;
  const refit = () => { clearTimeout(rotT); rotT = setTimeout(() => { if (editing) return; if (G.isMobile && !G.settings.hudCustom) applyRecommendedLayout(); else applyHudLayout(); }, 350); };
  window.addEventListener('resize', refit);
  window.addEventListener('orientationchange', refit);
}
