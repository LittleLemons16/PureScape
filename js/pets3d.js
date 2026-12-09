// ============================================================================
// PureScape — pets3d.js
// The skill pets' 3D models: each one built from low-poly parts with its own little animation
// (the beaver waddles and slaps its tail, the heron steps on long legs and bobs its neck, the
// rift guardian floats with rune shards circling it...). Every model faces +z (the way it walks).
// buildPetModel(id) -> THREE.Group with userData.update(t, moving, dt).
// ============================================================================
import * as THREE from 'three';

const mats = new Map();
const L = (hex, o = {}) => { const k = hex + JSON.stringify(o); if (!mats.has(k)) mats.set(k, o.glow ? new THREE.MeshBasicMaterial({ color: hex }) : new THREE.MeshLambertMaterial({ color: hex, flatShading: true })); return mats.get(k); };
const geo = {
  sph: new THREE.SphereGeometry(1, 9, 7), box: new THREE.BoxGeometry(1, 1, 1), cyl: new THREE.CylinderGeometry(1, 1, 1, 8), cone: new THREE.ConeGeometry(1, 1, 7),
  dode: new THREE.DodecahedronGeometry(1, 0), ico: new THREE.IcosahedronGeometry(1, 0), oct: new THREE.OctahedronGeometry(1, 0),
};
/** A part: shape, colour, position, scale (x, y, z), optional rotation. */
function P(parent, g, hex, x, y, z, sx, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0, o) {
  const m = new THREE.Mesh(geo[g], L(hex, o)); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.set(rx, ry, rz);
  m.castShadow = !(o && o.glow); parent.add(m); return m;
}
const pivot = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
const eyes = (head, x, y, z, r = 0.045, white = true) => { for (const s of [-1, 1]) { if (white) P(head, 'sph', '#f4f0e8', s * x, y, z, r * 1.25); P(head, 'sph', '#111111', s * x, y, z + r * (white ? 0.75 : 0), r); P(head, 'sph', '#ffffff', s * x + r * 0.35, y + r * 0.35, z + r * (white ? 1.5 : 0.8), r * 0.3); } };
/** Four little legs on pivots (front pair, back pair) that swing when walking. */
function legs4(body, hex, fx, fz, bz, y, len, r) {
  const out = [];
  for (const [x, z] of [[fx, fz], [-fx, fz], [fx, bz], [-fx, bz]]) { const p = pivot(body, x, y, z); P(p, 'cyl', hex, 0, -len / 2, 0, r, len, r); P(p, 'sph', hex, 0, -len, 0.02, r * 1.25, r * 0.8, r * 1.5); out.push(p); }
  return out;
}
const swing4 = (legs, t, k) => legs.forEach((l, i) => { l.rotation.x = Math.sin(t + (i === 0 || i === 3 ? 0 : Math.PI)) * k; });

const BUILD = {
  // ---- Beaver: a round brown body, a blunt head with buck teeth, little ears and a flat scaly paddle tail
  pet_beaver(g) {
    const fur = '#7a4a24', dark = '#4a2a14', light = '#a8784a';
    const body = pivot(g, 0, 0.28, 0);
    P(body, 'sph', fur, 0, 0, 0, 0.3, 0.26, 0.4);
    P(body, 'sph', light, 0, -0.06, 0.08, 0.22, 0.17, 0.28);                         // paler belly
    const head = pivot(body, 0, 0.1, 0.36);
    P(head, 'sph', fur, 0, 0, 0, 0.2, 0.18, 0.2);
    P(head, 'sph', light, 0, -0.05, 0.14, 0.12, 0.09, 0.1);                          // muzzle
    P(head, 'sph', '#2a1a10', 0, -0.01, 0.235, 0.04, 0.03, 0.025);                  // nose
    for (const s of [-1, 1]) P(head, 'box', '#f0e0b0', s * 0.022, -0.12, 0.2, 0.036, 0.07, 0.02);   // the buck teeth
    for (const s of [-1, 1]) P(head, 'sph', dark, s * 0.14, 0.12, -0.02, 0.05, 0.05, 0.03);   // round ears
    eyes(head, 0.085, 0.06, 0.15, 0.03, false);
    for (const s of [-1, 1]) for (const k of [0, 1]) P(head, 'box', '#ddd6c8', s * 0.13, -0.05 + k * 0.025, 0.17, 0.1, 0.006, 0.006, 0, s * 0.3, s * (k ? 0.12 : -0.12));   // whiskers
    const tail = pivot(body, 0, -0.08, -0.36);
    P(tail, 'cyl', dark, 0, 0, -0.2, 0.13, 0.04, 0.22);                              // the flat paddle tail, lying flat behind it
    for (let i = 0; i < 3; i++) P(tail, 'box', '#3a2010', 0, 0.022, -0.1 - i * 0.09, 0.22, 0.006, 0.012);   // scales
    const legs = legs4(body, dark, 0.17, 0.2, -0.18, -0.12, 0.14, 0.05);
    g.userData.update = (t, mv) => {
      const w = mv ? t * 12 : 0;
      swing4(legs, w, mv ? 0.6 : 0);
      body.rotation.z = mv ? Math.sin(w) * 0.08 : 0;                                    // a waddle
      body.position.y = 0.28 + (mv ? Math.abs(Math.sin(w)) * 0.025 : Math.sin(t * 2) * 0.006);
      tail.rotation.x = mv ? Math.sin(w * 0.5) * 0.15 : (Math.sin(t * 0.9) > 0.92 ? -0.7 : 0) + Math.sin(t * 3) * 0.04;   // an occasional tail slap
      head.rotation.x = mv ? 0 : Math.sin(t * 1.3) * 0.08; head.rotation.y = mv ? 0 : Math.sin(t * 0.7) * 0.3;
    };
  },
  // ---- Rock golem: boulders stacked into a stubby body, a smaller head with glowing eyes, mossy shoulders
  pet_rock_golem(g) {
    const rock = '#8a8a92', rock2 = '#6e6e76', moss = '#5a8a3a';
    const body = pivot(g, 0, 0.42, 0);
    P(body, 'dode', rock, 0, 0, 0, 0.27, 0.25, 0.22, 0.3, 0.4, 0);
    P(body, 'dode', rock2, 0, -0.14, 0.02, 0.2, 0.14, 0.18, 0.7, 0, 0.2);
    P(body, 'sph', moss, 0.12, 0.17, -0.02, 0.1, 0.04, 0.1); P(body, 'sph', moss, -0.15, 0.14, 0.05, 0.07, 0.03, 0.08);
    const head = pivot(body, 0, 0.27, 0.04);
    P(head, 'ico', rock, 0, 0, 0, 0.15, 0.13, 0.14, 0.2, 0.5, 0);
    for (const s of [-1, 1]) P(head, 'box', '#ffb040', s * 0.06, 0.01, 0.12, 0.045, 0.025, 0.02, 0, 0, s * 0.15, { glow: true });   // glowing eyes
    P(head, 'box', '#3a3a40', 0, -0.06, 0.12, 0.08, 0.015, 0.02);                    // a crack of a mouth
    const arms = [];
    for (const s of [-1, 1]) { const a = pivot(body, s * 0.27, 0.08, 0); P(a, 'dode', rock2, 0, -0.12, 0, 0.09, 0.13, 0.09); P(a, 'dode', rock, 0, -0.27, 0.02, 0.1); arms.push(a); }
    const legs = [];
    for (const s of [-1, 1]) { const l = pivot(body, s * 0.12, -0.22, 0); P(l, 'dode', rock2, 0, -0.08, 0, 0.09, 0.11, 0.09); legs.push(l); }
    g.userData.update = (t, mv) => {
      const w = mv ? t * 8 : 0;
      legs[0].rotation.x = Math.sin(w) * (mv ? 0.5 : 0); legs[1].rotation.x = -legs[0].rotation.x;
      arms[0].rotation.x = -legs[0].rotation.x * 0.8 - 0.1; arms[1].rotation.x = legs[0].rotation.x * 0.8 - 0.1;
      body.rotation.z = mv ? Math.sin(w) * 0.1 : 0;                                    // a heavy rocking stomp
      body.position.y = 0.42 + (mv ? Math.abs(Math.cos(w)) * 0.03 : 0);
      head.rotation.y = mv ? 0 : Math.sin(t * 0.6) * 0.35;
    };
  },
  // ---- Heron: tall thin legs, a slim grey-blue body, an S-curved neck, a long yellow beak and a black crest
  pet_heron(g) {
    const grey = '#9ab0c4', white = '#eef2f4', dark = '#3a4250', leg = '#c8a040';
    const legs = [];
    for (const s of [-1, 1]) { const l = pivot(g, s * 0.06, 0.62, 0); P(l, 'cyl', leg, 0, -0.3, 0, 0.016, 0.6, 0.016); P(l, 'box', leg, 0, -0.6, 0.05, 0.03, 0.01, 0.14); legs.push(l); }
    const body = pivot(g, 0, 0.7, 0);
    P(body, 'sph', grey, 0, 0, 0, 0.14, 0.13, 0.27, -0.25, 0, 0);
    for (const s of [-1, 1]) P(body, 'sph', '#7a90a8', s * 0.11, 0.02, -0.04, 0.05, 0.1, 0.24, -0.2, 0, 0);   // folded wings
    P(body, 'cone', dark, 0, -0.05, -0.3, 0.07, 0.18, 0.04, -Math.PI / 2 - 0.3, 0, 0);   // tail feathers
    const neck = pivot(body, 0, 0.06, 0.2);
    P(neck, 'cyl', white, 0, 0.1, 0.03, 0.035, 0.22, 0.035, 0.35, 0, 0);
    const neck2 = pivot(neck, 0, 0.2, 0.07);
    P(neck2, 'cyl', white, 0, 0.08, -0.02, 0.03, 0.18, 0.03, -0.3, 0, 0);
    const head = pivot(neck2, 0, 0.18, -0.02);
    P(head, 'sph', white, 0, 0, 0, 0.055, 0.05, 0.07);
    P(head, 'cone', '#e0b030', 0, -0.01, 0.15, 0.022, 0.2, 0.022, Math.PI / 2, 0, 0);   // the long dagger beak
    P(head, 'box', dark, 0, 0.035, -0.03, 0.02, 0.02, 0.12, 0.4, 0, 0);               // the black crest plume
    P(head, 'box', dark, 0, 0.012, 0.0, 0.112, 0.014, 0.06);                           // the black eye-stripe
    for (const s of [-1, 1]) P(head, 'sph', '#f0d040', s * 0.05, 0.012, 0.02, 0.012);
    g.userData.update = (t, mv) => {
      const w = mv ? t * 7 : 0;
      legs[0].rotation.x = mv ? Math.sin(w) * 0.5 : 0; legs[1].rotation.x = mv ? -Math.sin(w) * 0.5 : 0;
      neck.rotation.x = mv ? Math.sin(w * 2) * 0.12 : Math.sin(t * 0.8) * 0.05;         // the head bobs with each step
      neck2.rotation.x = mv ? -Math.sin(w * 2) * 0.15 : 0;
      head.rotation.y = mv ? 0 : Math.sin(t * 0.5) * 0.5;
      body.position.y = 0.7 + (mv ? Math.abs(Math.sin(w)) * 0.02 : 0);
    };
  },
  // ---- Chef rat: a grey rat in a white chef's hat and apron, pink ears, nose and a long pink tail
  pet_chef_rat(g) {
    const fur = '#8a8078', pink = '#e8a0a8', white = '#f6f4ee';
    const body = pivot(g, 0, 0.2, 0);
    P(body, 'sph', fur, 0, 0, 0, 0.17, 0.15, 0.28);
    P(body, 'sph', white, 0, -0.02, 0.06, 0.15, 0.13, 0.18);                          // the apron
    const head = pivot(body, 0, 0.07, 0.26);
    P(head, 'sph', fur, 0, 0, 0, 0.12, 0.11, 0.13);
    P(head, 'cone', fur, 0, -0.02, 0.15, 0.07, 0.14, 0.07, Math.PI / 2, 0, 0);         // a pointed snout
    P(head, 'sph', pink, 0, -0.02, 0.225, 0.025);
    for (const s of [-1, 1]) { P(head, 'sph', fur, s * 0.09, 0.1, -0.02, 0.06, 0.06, 0.02); P(head, 'sph', pink, s * 0.09, 0.1, -0.005, 0.045, 0.045, 0.01); }   // round ears
    eyes(head, 0.055, 0.03, 0.1, 0.022, false);
    P(head, 'cyl', white, 0, 0.17, -0.01, 0.07, 0.1, 0.07);                            // the chef's hat
    P(head, 'sph', white, 0, 0.25, -0.01, 0.1, 0.06, 0.1);
    for (const s of [-1, 1]) for (const k of [0, 1]) P(head, 'box', '#d8d2c8', s * 0.08, -0.03 + k * 0.02, 0.17, 0.09, 0.005, 0.005, 0, s * 0.3, s * (k ? 0.1 : -0.1));
    const tail = pivot(body, 0, -0.02, -0.26);
    const segs = [];
    let par = tail; for (let i = 0; i < 4; i++) { const sgp = pivot(par, 0, 0, i ? -0.1 : 0); P(sgp, 'cyl', pink, 0, 0, -0.05, 0.016 - i * 0.003, 0.1, 0.016 - i * 0.003, Math.PI / 2, 0, 0); segs.push(sgp); par = sgp; }
    const legs = legs4(body, pink, 0.1, 0.13, -0.13, -0.1, 0.09, 0.03);
    g.userData.update = (t, mv) => {
      const w = mv ? t * 16 : 0;
      swing4(legs, w, mv ? 0.7 : 0);
      body.position.y = 0.2 + (mv ? Math.abs(Math.sin(w)) * 0.02 : 0);
      segs.forEach((s, i) => { s.rotation.y = Math.sin(t * 5 - i * 0.8) * 0.3; s.rotation.x = 0.08; });   // the tail swishes in a wave
      head.rotation.x = mv ? 0 : Math.sin(t * 6) * 0.04 * (Math.sin(t * 0.7) > 0.5 ? 1 : 0);   // sniffing
    };
  },
  // ---- Rocky: a raccoon: grey fur, a black mask over white cheeks, pointed ears and a fat ringed tail
  pet_rocky(g) {
    const fur = '#8e8e90', dark = '#2a2a2e', white = '#e8e8e4';
    const body = pivot(g, 0, 0.27, 0);
    P(body, 'sph', fur, 0, 0, 0, 0.21, 0.19, 0.33);
    const head = pivot(body, 0, 0.1, 0.3);
    P(head, 'sph', fur, 0, 0, 0, 0.15, 0.13, 0.14);
    P(head, 'sph', white, 0, -0.03, 0.08, 0.12, 0.08, 0.09);                           // white cheeks
    P(head, 'cone', white, 0, -0.04, 0.17, 0.05, 0.1, 0.05, Math.PI / 2, 0, 0);
    P(head, 'sph', dark, 0, -0.04, 0.225, 0.022);
    P(head, 'box', dark, 0, 0.025, 0.1, 0.24, 0.05, 0.08);                             // the bandit mask
    eyes(head, 0.06, 0.028, 0.145, 0.022, false);
    for (const s of [-1, 1]) { P(head, 'cone', fur, s * 0.09, 0.13, -0.02, 0.045, 0.09, 0.03); P(head, 'cone', white, s * 0.09, 0.125, -0.005, 0.028, 0.06, 0.01); }
    const tail = pivot(body, 0, 0.04, -0.3);
    for (let i = 0; i < 5; i++) P(tail, 'sph', i % 2 ? dark : '#b0b0b2', 0, 0.03 + i * 0.03, -0.06 - i * 0.075, 0.075 - i * 0.006, 0.075 - i * 0.006, 0.06);   // the ringed tail
    const legs = legs4(body, dark, 0.12, 0.17, -0.16, -0.12, 0.13, 0.04);
    g.userData.update = (t, mv) => {
      const w = mv ? t * 13 : 0;
      swing4(legs, w, mv ? 0.65 : 0);
      body.position.y = 0.27 + (mv ? Math.abs(Math.sin(w)) * 0.025 : 0);
      tail.rotation.y = Math.sin(t * 3) * 0.3; tail.rotation.x = -0.2 + Math.sin(t * 2) * 0.08;
      head.rotation.y = mv ? 0 : Math.sin(t * 0.9) * 0.4;                                // looking about for things to pinch
    };
  },
  // ---- Rift guardian: a floating crystal heart with a single eye, rune shards circling it
  pet_rift(g) {
    const core = pivot(g, 0, 0.7, 0);
    P(core, 'oct', '#7a5ae0', 0, 0, 0, 0.17, 0.26, 0.17);
    P(core, 'oct', '#c8b0ff', 0, 0, 0, 0.1, 0.18, 0.1, 0, 0, 0, { glow: true });
    P(core, 'sph', '#fff4c0', 0, 0.02, 0.13, 0.04, 0.04, 0.02, 0, 0, 0, { glow: true });   // a glowing eye
    const ring = pivot(g, 0, 0.7, 0);
    const runeCols = ['#ff7a4a', '#4ad0ff', '#7aff8a', '#ffe04a', '#ff6ad0', '#c8c8ff'];
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; P(ring, 'box', runeCols[i], Math.cos(a) * 0.32, 0, Math.sin(a) * 0.32, 0.07, 0.09, 0.02, 0, -a, 0, { glow: true }); }
    P(g, 'cyl', '#5a3aa0', 0, 0.02, 0, 0.12, 0.01, 0.12);                               // a faint shadow-glow below
    g.userData.update = (t) => {
      core.position.y = 0.7 + Math.sin(t * 2.2) * 0.06; core.rotation.y = t * 0.8;
      ring.position.y = core.position.y; ring.rotation.y = -t * 1.6; ring.rotation.z = Math.sin(t * 0.7) * 0.25;
    };
  },
  // ---- Owl: a round brown body, a pale facial disc, big amber eyes, ear tufts, a hooked beak; it turns its head and hops
  pet_owl(g) {
    const fur = '#8a6a40', light = '#e0c898', dark = '#5a4020';
    const body = pivot(g, 0, 0.27, 0);
    P(body, 'sph', fur, 0, 0, 0, 0.18, 0.22, 0.17);
    P(body, 'sph', light, 0, -0.03, 0.08, 0.13, 0.16, 0.1);                            // speckled breast
    for (let i = 0; i < 5; i++) P(body, 'box', dark, (i % 3 - 1) * 0.06, -0.08 + Math.floor(i / 3) * 0.08, 0.175, 0.02, 0.015, 0.01);
    const wings = [];
    for (const s of [-1, 1]) { const wp = pivot(body, s * 0.16, 0.06, -0.01); P(wp, 'sph', dark, 0, -0.08, 0, 0.05, 0.15, 0.13); wings.push(wp); }
    const head = pivot(body, 0, 0.24, 0.01);
    P(head, 'sph', fur, 0, 0, 0, 0.16, 0.14, 0.14);
    P(head, 'sph', light, 0, -0.01, 0.07, 0.13, 0.11, 0.08);                            // the facial disc
    for (const s of [-1, 1]) { P(head, 'sph', '#ffb020', s * 0.055, 0.01, 0.125, 0.045, 0.045, 0.02); P(head, 'sph', '#111111', s * 0.055, 0.01, 0.14, 0.024, 0.024, 0.012); P(head, 'sph', '#ffffff', s * 0.055 + 0.01, 0.02, 0.15, 0.007); }
    P(head, 'cone', '#3a3020', 0, -0.04, 0.15, 0.022, 0.05, 0.02, Math.PI * 0.6, 0, 0);   // the hooked beak
    for (const s of [-1, 1]) P(head, 'cone', dark, s * 0.1, 0.13, 0, 0.035, 0.1, 0.03, 0, 0, -s * 0.35);   // ear tufts
    for (const s of [-1, 1]) for (const k of [-1, 0, 1]) P(body, 'cone', '#c8a040', s * 0.06 + k * 0.02, -0.22, 0.06, 0.012, 0.05, 0.012, Math.PI / 2, 0, 0);   // talons
    g.userData.update = (t, mv, dt = 0.016) => {
      body.position.y = 0.27 + (mv ? Math.abs(Math.sin(t * 9)) * 0.12 : 0);             // hops along
      wings.forEach((w, i) => { w.rotation.z = (i ? -1 : 1) * (mv ? Math.max(0, Math.sin(t * 9)) * 0.9 : 0); });
      const want = mv ? 0 : Math.sin(t * 0.45) > 0.6 ? 1.3 : Math.sin(t * 0.45) < -0.6 ? -1.3 : 0;   // the owl's head swivel: it looks right round, holds, looks back
      head.rotation.y += (want - head.rotation.y) * Math.min(1, dt * 6);
      head.rotation.z = mv ? 0 : Math.sin(t * 0.8) * 0.12;
    };
  },
};

/** The 3D model for a pet, or null for an unknown id (the caller falls back to a plain model). */
export function buildPetModel(id) {
  const fn = typeof id === 'string' && Object.prototype.hasOwnProperty.call(BUILD, id) ? BUILD[id] : null; if (!fn) return null;   // (ids can come from other players)
  const g = new THREE.Group(); fn(g);
  g.userData.turn = 0;
  return g;
}
export const PET_MODEL_IDS = Object.keys(BUILD);

/**
 * Moves a pet model after its owner (a little behind and to the side) and animates it. Shared by your own pet and
 * other players' pets. Returns nothing; keeps its state on the model.
 */
export function followOwner(g, ox, oz, orot, dt, t, groundFn) {
  const bx = ox - Math.sin(orot) * 1.6 + Math.cos(orot) * 0.9, bz = oz - Math.cos(orot) * 1.6 - Math.sin(orot) * 0.9;
  const dx = bx - g.position.x, dz = bz - g.position.z, d = Math.hypot(dx, dz);
  const ud = g.userData; ud.moving = d > (ud.moving ? 0.35 : 0.7);
  const turn = (want, k) => { g.rotation.y += ((((want - g.rotation.y) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI) * Math.min(1, dt * k); };
  if (d > 14) { g.position.x = bx; g.position.z = bz; }
  else if (ud.moving) { const sp = Math.min(d, (4 + d * 1.6) * dt); g.position.x += dx / d * sp; g.position.z += dz / d * sp; turn(Math.atan2(dx, dz), 10); }
  else turn(Math.atan2(ox - g.position.x, oz - g.position.z), 3);
  const gy = groundFn ? groundFn(g.position.x, g.position.z) : g.position.y;
  g.position.y += (gy - g.position.y) * Math.min(1, dt * 10);
  if (ud.update) ud.update(t, ud.moving, dt);
}
