// ============================================================================
// PureScape — coach.js
// A short first-time walkthrough for brand-new characters: five cards, each pointing at the
// part of the screen it talks about (moving, the quest tracker, the backpack, skills, the map).
// Skippable at any time, shown once per device, and it never blocks the game.
// ============================================================================
import { G } from './config.js';

const STEPS = [
  { sel: () => (G.isMobile ? '#joystick' : null), title: 'Moving', text: () => (G.isMobile ? 'Drag the round stick to walk, or tap the ground. Tap things to use them; hold your finger on something for more choices.' : 'Click the ground to walk (or use WASD). Click things to use them; right-click for more choices. Drag with the right mouse button to turn the camera.') },
  { sel: () => '#quest-tracker', title: 'Your next step', text: () => 'This box always tells you what to do next. Follow the yellow ★ on your minimap: it marks where to go.' },
  { sel: () => '[data-tab="inventory"]', title: 'Backpack', text: () => 'Your items. You start with an axe, a pickaxe, fishing gear, a tinderbox and food. Tap an item to use, eat or wear it.' },
  { sel: () => '[data-tab="skills"]', title: 'Skills', text: () => 'Every skill starts at level 1. Tap a skill to open its guide: it shows what each level unlocks and where to train.' },
  { sel: () => '#minimap-wrap', title: 'Map', text: () => 'Tap the minimap for the world map. Banks, shops, quests and new places are all marked. Have fun!' },
];
let i = 0, box = null, ring = null;
const done = () => { try { localStorage.setItem('ps_coach', '1'); } catch (e) { /* ignore */ } box?.remove(); ring?.remove(); box = ring = null; };
function show() {
  const s = STEPS[i]; if (!s) return done();
  const sel = s.sel(), el = sel && document.querySelector(sel);
  if (sel && (!el || !el.getBoundingClientRect().width)) { i++; return show(); }     // that part isn't on screen (e.g. no joystick on a PC): skip it
  if (!box) { box = document.createElement('div'); box.id = 'coach'; document.getElementById('app')?.appendChild(box); ring = document.createElement('div'); ring.id = 'coach-ring'; document.getElementById('app')?.appendChild(ring); }
  box.innerHTML = `<div class="co-step">${i + 1} / ${STEPS.length}</div><b>${s.title}</b><p>${s.text()}</p><div class="co-btns"><button class="btn btn-small" id="co-skip">Skip</button><button class="btn btn-small btn-primary" id="co-next">${i === STEPS.length - 1 ? 'Got it!' : 'Next'}</button></div>`;
  box.querySelector('#co-skip').onclick = done;
  box.querySelector('#co-next').onclick = () => { i++; show(); };
  if (el) {
    const r = el.getBoundingClientRect(), W = innerWidth, H = innerHeight;
    Object.assign(ring.style, { display: 'block', left: `${r.left - 6}px`, top: `${r.top - 6}px`, width: `${r.width + 12}px`, height: `${r.height + 12}px` });
    // the card sits beside the highlighted part, towards the middle of the screen
    const bw = Math.min(300, W - 20), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const left = Math.max(10, Math.min(W - bw - 10, cx < W / 2 ? r.right + 14 : r.left - bw - 14));
    const top = Math.max(10, Math.min(H - 170, cy - 60));
    Object.assign(box.style, { left: `${left}px`, top: `${top}px`, width: `${bw}px` });
  } else { ring.style.display = 'none'; Object.assign(box.style, { left: `${innerWidth / 2 - 150}px`, top: '30%', width: '300px' }); }
}
/** Starts the walkthrough for a brand-new character (once per device). */
export function startCoach() {
  try { if (localStorage.getItem('ps_coach')) return; } catch (e) { return; }
  i = 0; setTimeout(show, 1800);
}
