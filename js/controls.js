// ============================================================================
// PureScape — controls.js
// Unified input: mouse (click-to-walk/interact, right-click menus, drag orbit,
// wheel zoom), keyboard (WASD/arrows, Q/E camera, Space interact, Enter chat),
// touch (virtual joystick, tap, long-press menu, drag orbit, pinch zoom,
// context action button), click indicators and the orbit camera.
// ============================================================================
import * as THREE from 'three';
import { setWorldCursor, kindFor } from './cursors.js';
import { matches, isDown, heldKeys } from './keybinds.js';
import { G, CONFIG, $, log, clamp, dist2d, damp, escapeHtml } from './config.js';
import { Audio } from './audio.js';
import { showContextMenu, hideContextMenu, isModalOpen, closeModal, isDialogueOpen, closeDialogue } from './inventory.js';
import { groundY, pickGround } from './world.js';

export const cam = { yaw: 0.6, pitch: 0.72, dist: 15, target: new THREE.Vector3(), minDist: 4.5, maxDist: 42 };
const keys = new Set();
const joy = { active: false, id: null, x: 0, y: 0, cx: 0, cy: 0 };
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const pointers = new Map();
let pinch = null;
let canvas;
let hoverTimer = 0, lastMouse = null;
let marker = null, ripple = null;
let actionTimer = 0, actionEnt = null;

// ---------------------------------------------------------------------------
export function initControls() {
  canvas = $('game-canvas');
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove, { passive: false });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    cam.dist = clamp(cam.dist * (1 + Math.sign(e.deltaY) * Math.min(0.25, Math.abs(e.deltaY) * 0.0015)), cam.minDist, cam.maxDist);
  }, { passive: false });
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  window.addEventListener('keydown', (e) => {   // run key (Shift by default) toggles running on/off (same as the run orb)
    if (!matches('run', e.key.toLowerCase()) || e.repeat) return;
    const t = e.target && e.target.tagName;
    if (t === 'INPUT' || t === 'TEXTAREA') return;
    const p = G.player;
    if (!p || !G.started) return;
    if (p.runEnergy < 1 && !p.running) { log("You don't have enough energy to run."); return; }
    p.running = !p.running;
  });
  window.addEventListener('blur', () => keys.clear());
  document.addEventListener('pointerdown', (e) => {
    const m = $('context-menu');
    if (!m.classList.contains('hidden') && !m.contains(e.target)) hideContextMenu();
  }, true);

  initMultiTouchButtons();

  // Joystick
  const j = $('joystick');
  j.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const r = j.getBoundingClientRect();
    joy.active = true; joy.id = e.pointerId; joy.cx = r.left + r.width / 2; joy.cy = r.top + r.height / 2;
    j.setPointerCapture(e.pointerId);
    updateJoy(e.clientX, e.clientY);
  });
  j.addEventListener('pointermove', (e) => { if (joy.active && e.pointerId === joy.id) { e.preventDefault(); updateJoy(e.clientX, e.clientY); } });
  const endJoy = (e) => { if (e.pointerId !== joy.id) return; joy.active = false; joy.x = 0; joy.y = 0; $('joy-knob').style.transform = ''; };
  j.addEventListener('pointerup', endJoy);
  j.addEventListener('pointercancel', endJoy);

  // Action button
  $('action-btn').addEventListener('click', () => {
    if (actionEnt && !actionEnt.removed && G.player) { Audio.click(); G.player.interact(actionEnt); }
  });

  // Minimap tap opens the world map (see map.js); compass faces north
  $('compass').addEventListener('click', () => { cam.yaw = 0; Audio.click(); });

  // Click markers
  const xg = new THREE.Group();
  const xm = new THREE.MeshBasicMaterial({ color: 0xffff00, transparent: true, depthWrite: false });
  for (const a of [Math.PI / 4, -Math.PI / 4]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.04, 0.16), xm); b.rotation.y = a; xg.add(b); }
  xg.visible = false;
  G.scene.add(xg);
  marker = { g: xg, m: xm, t: 1 };
  const rm = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.42, 24), new THREE.MeshBasicMaterial({ color: 0xffff00, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  rm.rotation.x = -Math.PI / 2;
  rm.visible = false;
  G.scene.add(rm);
  ripple = { mesh: rm, t: 1 };
}

function updateJoy(x, y) {
  const sc = G.settings.uiScale || 1;
  const max = 46 * sc;
  let dx = x - joy.cx, dy = y - joy.cy;
  const d = Math.hypot(dx, dy);
  if (d > max) { dx = dx / d * max; dy = dy / d * max; }
  joy.x = dx / max; joy.y = dy / max;
  $('joy-knob').style.transform = `translate(${dx / sc}px, ${dy / sc}px)`;
}

function typing() {
  const a = document.activeElement;
  return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA');
}

function onKey(e) {
  if (!G.started) return;
  const k = e.key.toLowerCase();
  if (typing()) return;
  if (matches('chat', k)) { e.preventDefault(); $('chat-input').focus(); return; }
  if (k === 'escape') {
    hideContextMenu();
    if (isModalOpen()) closeModal();
    else if (isDialogueOpen()) closeDialogue();
    return;
  }
  if (matches('interact', k)) { e.preventDefault(); interactNearest(); return; }
  if (heldKeys().has(k)) {
    e.preventDefault();
    keys.add(k);
  }
}

// ---------------------------------------------------------------------------
// Pointer handling
// ---------------------------------------------------------------------------
function onDown(e) {
  if (!G.started) return;
  Audio.unlock();
  canvas.focus({ preventScroll: true });
  const isTouch = e.pointerType !== 'mouse';
  const p = { id: e.pointerId, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, t: performance.now(), button: e.button, touch: isTouch, dragged: false, long: false, lpTimer: 0 };
  pointers.set(e.pointerId, p);
  try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), dist: cam.dist };
    for (const q of pointers.values()) { q.dragged = true; clearTimeout(q.lpTimer); }
    return;
  }
  if (isTouch) {
    p.lpTimer = setTimeout(() => {
      if (!p.dragged && pointers.has(p.id)) { p.long = true; openMenuAt(p.x, p.y); }
    }, 480);
  }
}

function onMove(e) {
  const p = pointers.get(e.pointerId);
  if (!p) {
    if (e.pointerType === 'mouse' && G.started) lastMouse = { x: e.clientX, y: e.clientY, target: e.target };
    return;
  }
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (pinch && pointers.size >= 2) {
    e.preventDefault();
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (d > 10) cam.dist = clamp(pinch.dist * (pinch.d / d), cam.minDist, cam.maxDist);
    return;
  }
  if (!p.dragged && Math.hypot(p.x - p.sx, p.y - p.sy) > (p.touch ? 10 : 6)) {
    p.dragged = true;
    clearTimeout(p.lpTimer);
    canvas.classList.add('cursor-grab');
  }
  if (p.dragged) {
    const sens = p.touch ? 0.007 : 0.006;
    cam.yaw -= dx * sens;
    cam.pitch = clamp(cam.pitch + dy * sens * 0.8, 0.18, 1.38);
  }
}

function onUp(e) {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  pointers.delete(e.pointerId);
  clearTimeout(p.lpTimer);
  canvas.classList.remove('cursor-grab');
  if (pointers.size < 2) pinch = null;
  if (p.dragged || p.long) return;
  if (!G.started) return;
  if (!$('context-menu').classList.contains('hidden')) { hideContextMenu(); return; }
  if (p.touch || p.button === 0) primaryAt(p.x, p.y, p.touch);
  else if (p.button === 2) openMenuAt(p.x, p.y);
}

// ---------------------------------------------------------------------------
// Picking
// ---------------------------------------------------------------------------
function setRay(x, y) {
  ndc.set((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, G.camera);
}
function entitiesAt(x, y, touch) {
  setRay(x, y);
  const hits = raycaster.intersectObjects(G.pickables, false);
  const out = [];
  for (const h of hits) {
    const ent = h.object.userData.entity;
    if (!ent || ent.removed || out.includes(ent) || ent.dead) continue;
    if (!ent.options().length) continue;
    out.push(ent);
  }
  // People come first: when a stand, booth or counter overlaps the person behind it, clicking there should talk to the person
  { const NPC_PX = touch ? 42 : 30; const v = new THREE.Vector3(); const near = [];
    for (const ent of G.entities) {
      if (ent.kind !== 'npc' || ent.removed || ent.dead || out.includes(ent)) continue;
      if (dist2d(ent.pos.x, ent.pos.z, G.player.pos.x, G.player.pos.z) > 40) continue;
      v.set(ent.pos.x, ent.pos.y + (ent.height || 1.5) * 0.55, ent.pos.z).project(G.camera);
      if (v.z > 1) continue;
      const sx = (v.x * 0.5 + 0.5) * window.innerWidth, sy = (-v.y * 0.5 + 0.5) * window.innerHeight;
      const d = Math.hypot(sx - x, sy - y);
      if (d < NPC_PX && ent.options().length) near.push([d, ent]);
    }
    near.sort((a, b) => a[0] - b[0]);
    for (const [, ent] of near.reverse()) out.unshift(ent);
    out.sort((a, b) => (b.kind === 'npc') - (a.kind === 'npc')); }
  if (!out.length && touch) {
    // Generous touch fallback: nearest entity in screen space within 42px
    let best = null, bd = 42;
    const v = new THREE.Vector3();
    for (const ent of G.entities) {
      if (ent.removed || ent.dead) continue;
      if (dist2d(ent.pos.x, ent.pos.z, G.player.pos.x, G.player.pos.z) > 60) continue;
      if (!ent.options().length) continue;
      v.set(ent.pos.x, ent.pos.y + (ent.height || 1.5) * 0.5, ent.pos.z).project(G.camera);
      if (v.z > 1) continue;
      const sx = (v.x * 0.5 + 0.5) * window.innerWidth, sy = (-v.y * 0.5 + 0.5) * window.innerHeight;
      const d = Math.hypot(sx - x, sy - y);
      if (d < bd) { bd = d; best = ent; }
    }
    if (best) out.push(best);
  }
  return out;
}
function groundAt(x, y) {
  setRay(x, y);
  const hit = raycaster.intersectObjects([...G.world.terrainMeshes], false)[0];
  return hit ? pickGround(hit.point, raycaster) : null;
}

function primaryAt(x, y, touch) {
  const p = G.player;
  if (!p || p.dead) return;
  const ents = entitiesAt(x, y, touch);
  if (ents.length) {
    const ent = ents[0];
    const opt = ent.options()[0];
    showMarker(ent.pos.x, ent.pos.z, true);
    if (touch) showRipple(ent.pos.x, ent.pos.z, true);
    G.flag = null;
    p.interact(ent, opt);
    return;
  }
  const g = groundAt(x, y);
  if (!g) return;
  if (p.walkTo(g.x, g.z)) {
    G.flag = { x: g.x, z: g.z };
    showMarker(g.x, g.z, false);
    if (touch) showRipple(g.x, g.z, false);
  }
}

function openMenuAt(x, y) {
  const p = G.player;
  if (!p || p.dead) return;
  const ents = entitiesAt(x, y, true);
  const opts = [];
  for (const ent of ents.slice(0, 4)) {
    for (const o of ent.options()) {
      opts.push({ ...o, fn: () => { showMarker(ent.pos.x, ent.pos.z, true); if (o.instant) o.fn(); else p.interact(ent, o); } });
    }
  }
  const g = groundAt(x, y);
  if (g) opts.push({ label: 'Walk here', fn: () => { if (p.walkTo(g.x, g.z)) { G.flag = { x: g.x, z: g.z }; showMarker(g.x, g.z, false); } } });
  if (!opts.length) return;
  showContextMenu(x, y, 'Choose Option', opts);
}

function interactNearest() {
  const ent = nearestInteractable(6);
  if (ent && G.player) G.player.interact(ent);
}
function nearestInteractable(range) {
  const p = G.player;
  if (!p) return null;
  let best = null, bd = range;
  for (const ent of G.entities) {
    if (ent.removed || ent.dead || ent.kind === 'player') continue;
    const d = dist2d(ent.pos.x, ent.pos.z, p.pos.x, p.pos.z) - (ent.radius || 0.5);
    if (d < bd) {
      const opts = ent.options();
      if (!opts.length || opts[0].label === 'Examine') continue;
      bd = d; best = ent;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Click indicators
// ---------------------------------------------------------------------------
function showMarker(x, z, red) {
  if (!marker) return;
  marker.g.position.set(x, groundY(x, z) + 0.08, z);
  marker.m.color.set(0xff2020);                       // always a small red X, shown for a second after a click
  marker.t = 0;
  marker.g.visible = true;
}
function showRipple(x, z, red) {
  ripple.mesh.position.set(x, groundY(x, z) + 0.1, z);
  ripple.mesh.material.color.set(red ? 0xff3030 : 0xffff40);
  ripple.t = 0;
  ripple.mesh.visible = true;
}

// ---------------------------------------------------------------------------
// Per-frame
// ---------------------------------------------------------------------------
/** Returns world-space movement {x, z, mag} from keyboard / joystick. */
export function getMoveInput() {
  let fx = 0, fz = 0;
  if (!typing()) {
    if (isDown('forward', keys)) fz += 1;
    if (isDown('back', keys)) fz -= 1;
    if (isDown('left', keys)) fx -= 1;
    if (isDown('right', keys)) fx += 1;
  }
  let mag = Math.min(1, Math.hypot(fx, fz));
  if (joy.active) { fx = joy.x; fz = -joy.y; mag = Math.min(1, Math.hypot(fx, fz)); }
  if (mag < 0.12) return { x: 0, z: 0, mag: 0 };
  const n = Math.hypot(fx, fz);
  fx /= n; fz /= n;
  const s = Math.sin(cam.yaw), c = Math.cos(cam.yaw);
  // forward = (-sin, -cos), right = (cos, -sin)
  return { x: -s * fz + c * fx, z: -c * fz - s * fx, mag };
}

const _off = new THREE.Vector3();
export function updateControls(dt) {
  const p = G.player;
  if (!p) return;
  if (isDown('rotL', keys)) cam.yaw += dt * 2.2;
  if (isDown('rotR', keys)) cam.yaw -= dt * 2.2;
  // Camera follow
  const tx = p.pos.x, ty = p.pos.y + 1.3, tz = p.pos.z;
  cam.target.x = damp(cam.target.x, tx, 12, dt);
  cam.target.y = damp(cam.target.y, ty, 12, dt);
  cam.target.z = damp(cam.target.z, tz, 12, dt);
  if (Math.abs(cam.target.x - tx) > 30 || Math.abs(cam.target.z - tz) > 30) cam.target.set(tx, ty, tz);
  _off.set(Math.sin(cam.yaw) * Math.cos(cam.pitch), Math.sin(cam.pitch), Math.cos(cam.yaw) * Math.cos(cam.pitch)).multiplyScalar(cam.dist);
  const c = G.camera;
  c.position.copy(cam.target).add(_off);
  const gy = groundY(c.position.x, c.position.z) + 0.6;
  if (c.position.y < gy) c.position.y = gy;
  c.lookAt(cam.target);

  // Markers
  if (marker.g.visible) {
    marker.t += dt;
    const k = marker.t / 1.0;
    marker.g.scale.setScalar(0.75 - k * 0.2);
    marker.m.opacity = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
    if (k >= 1) marker.g.visible = false;
  }
  if (ripple.mesh.visible) {
    ripple.t += dt;
    const k = ripple.t / 0.5;
    ripple.mesh.scale.setScalar(1 + k * 2.2);
    ripple.mesh.material.opacity = 1 - k;
    if (k >= 1) ripple.mesh.visible = false;
  }
  if (G.flag && !p.path.length) G.flag = null;

  // Desktop hover text
  hoverTimer += dt;
  if (!G.isTouch && hoverTimer > 0.08 && lastMouse) {
    hoverTimer = 0;
    updateHover();
  }
  // Mobile context action button
  actionTimer += dt;
  if (actionTimer > 0.25) {
    actionTimer = 0;
    updateActionButton();
  }
}

function updateHover() {
  const ht = $('hover-text');
  if (lastMouse.target !== canvas || pointers.size || isModalOpen()) { ht.classList.add('hidden'); canvas.classList.remove('cursor-interact'); setWorldCursor(''); return; }
  const ents = entitiesAt(lastMouse.x, lastMouse.y, false);
  if (!ents.length) { ht.classList.add('hidden'); canvas.classList.remove('cursor-interact'); setWorldCursor(''); return; }
  const opts = ents.flatMap((e) => e.options());
  const o = opts[0];
  setWorldCursor(opts.length ? kindFor(o.label) : '');
  ht.innerHTML = (o.html || `${escapeHtml(o.label)} <span style="color:${o.color || '#ff0'}">${escapeHtml(o.target || '')}</span>`) + (opts.length > 1 ? ` <span class="ht-more">/ ${opts.length - 1} more option${opts.length > 2 ? 's' : ''}</span>` : '');
  ht.style.left = Math.min(window.innerWidth - 220, lastMouse.x + 16) + 'px';
  ht.style.top = (lastMouse.y + 18) + 'px';
  ht.classList.remove('hidden');
  canvas.classList.add('cursor-interact');
}

function updateActionButton() {
  const btn = $('action-btn');
  if (!G.isTouch && !G.settings.joystick) { btn.classList.remove('show'); return; }
  const ent = nearestInteractable(7);
  actionEnt = ent;
  if (!ent) { btn.classList.remove('show'); return; }
  const o = ent.options()[0];
  const verb = (o.label || 'Use').replace(/ down$/, '').replace(/-at$/, '').replace(/-to$/, '').replace(/-egg$/, ' egg');
  $('action-label').innerHTML = `${escapeHtml(verb)}<br><small>${escapeHtml((ent.name || '').slice(0, 14))}</small>`;
  btn.classList.add('show');
}

export function setJoystick(on) {
  G.settings.joystick = on;
  document.body.classList.toggle('joystick-on', on);
  $('btn-joystick')?.classList.toggle('off', !on);
}

// ---------------------------------------------------------------------------
// Multi-touch buttons: browsers don't send a "click" for a tap while another finger is
// already down (e.g. holding the joystick). Detect those taps ourselves so the HUD
// buttons (backpack, skills, ...) work while walking.
// ---------------------------------------------------------------------------
function initMultiTouchButtons() {
  const down = new Map();            // pointerId -> { el, x, y }
  const touches = new Set();
  let synthAt = 0, synthEl = null;
  const SEL = 'button, .slot, .tab-btn, .skill-cell, .cm-opt, .quest-item, .chat-tab, .toggle, input[type=range], [data-tab]';
  const hudTarget = (t) => (t && t.closest ? t.closest(SEL) : null);
  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    touches.add(e.pointerId);
    const el = hudTarget(e.target);
    if (el && el.id !== 'joystick' && !el.closest('#joystick')) down.set(e.pointerId, { el, x: e.clientX, y: e.clientY });
  }, true);
  const finish = (e, cancelled) => {
    if (e.pointerType === 'mouse') return;
    touches.delete(e.pointerId);
    const d = down.get(e.pointerId);
    down.delete(e.pointerId);
    if (cancelled || !d || !touches.size) return;       // only needed while another finger is down
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 16) return;
    if (!document.contains(d.el) || d.el.disabled) return;
    synthAt = performance.now(); synthEl = d.el;
    d.el.click();
  };
  document.addEventListener('pointerup', (e) => finish(e, false), true);
  document.addEventListener('pointercancel', (e) => finish(e, true), true);
  // If the browser did also deliver its own click, ignore it so nothing fires twice.
  document.addEventListener('click', (e) => {
    if (e.isTrusted && synthEl && performance.now() - synthAt < 600 && (e.target === synthEl || synthEl.contains(e.target))) { e.stopImmediatePropagation(); e.preventDefault(); }
  }, true);
}
