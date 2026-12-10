// ============================================================================
// PureScape — player.js
// Articulated low-poly humanoids & creatures, visible gear, procedural
// animation, and the local player controller (movement, pathing, interaction).
// ============================================================================
import * as THREE from 'three';
import { G, CONFIG, clamp, damp, angleLerp, log, Bus, dist2d } from './config.js';
import { ITEMS, METALS } from './inventory.js';
import { Audio } from './audio.js';
import * as Gear3D from './gear3d.js';
import { groundY, findPath, isWalkable, lineWalkable, regionAt } from './world.js';

// ---------------------------------------------------------------------------
// Shared material & geometry caches
// ---------------------------------------------------------------------------
const matCache = new Map();
export function mat(color, opts = {}) {
  const key = String(color) + '|' + (opts.basic ? 'b' : 'l') + '|' + (opts.opacity ?? 1) + '|' + (opts.emissive ?? '') + '|' + (opts.side ?? '');
  let m = matCache.get(key);
  if (!m) {
    const transparent = opts.opacity !== undefined && opts.opacity < 1;
    if (opts.basic) {
      m = new THREE.MeshBasicMaterial({ color, transparent, opacity: opts.opacity ?? 1, depthWrite: !transparent, side: opts.side ?? THREE.FrontSide });
    } else {
      m = new THREE.MeshLambertMaterial({ color, flatShading: true, transparent, opacity: opts.opacity ?? 1, emissive: opts.emissive ?? 0x000000, side: opts.side ?? THREE.FrontSide });
    }
    matCache.set(key, m);
  }
  return m;
}
const geoCache = new Map();
export function boxGeo(w, h, d) {
  const key = `b${w},${h},${d}`;
  let g = geoCache.get(key);
  if (!g) { g = new THREE.BoxGeometry(w, h, d); geoCache.set(key, g); }
  return g;
}
export function cylGeo(rt, rb, h, seg = 6) {
  const key = `c${rt},${rb},${h},${seg}`;
  let g = geoCache.get(key);
  if (!g) { g = new THREE.CylinderGeometry(rt, rb, h, seg); geoCache.set(key, g); }
  return g;
}
export function coneGeo(r, h, seg = 6) {
  const key = `k${r},${h},${seg}`;
  let g = geoCache.get(key);
  if (!g) { g = new THREE.ConeGeometry(r, h, seg); geoCache.set(key, g); }
  return g;
}
export function sphGeo(r, w = 6, h = 4) {
  const key = `s${r},${w},${h}`;
  let g = geoCache.get(key);
  if (!g) { g = new THREE.SphereGeometry(r, w, h); geoCache.set(key, g); }
  return g;
}
const blobGeo = new THREE.CircleGeometry(1, 18);
blobGeo.rotateX(-Math.PI / 2);
const blobMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
/** A soft dark disc at the feet so characters read as standing on the ground (even with shadows off). */
export function addBlobShadow(root, r) {
  const b = new THREE.Mesh(blobGeo, blobMat);
  b.scale.set(r, 1, r);
  b.position.y = 0.04;
  b.renderOrder = 1;
  root.add(b);
  return b;
}
function M(geo, material, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  return m;
}

const METAL_COLORS = { bronze: '#b0703a', iron: '#74747b', steel: '#aeb8c2', mithril: '#4256b8', adamant: '#2f7a44', rune: '#39aec4' };
function itemColor(id, fallback = '#888') {
  const d = ITEMS[id];
  if (!d) return fallback;
  if (d.color3d) return d.color3d;
  if (d.metal) return METAL_COLORS[d.metal];
  return d.icon?.color || fallback;
}

// ---------------------------------------------------------------------------
// HUMANOID
// ---------------------------------------------------------------------------
/**
 * opts: { skin, hair, tunic, legs, shoes, scale, build, beard, capeColor }
 * build: normal | goblin | skeleton | demon | knight | ghost | dwarf
 */
function shade(hex, k) {   // lighten (k>0) or darken (k<0) a colour
  const c = new THREE.Color(hex); c.offsetHSL(0, 0, k); return '#' + c.getHexString();
}
export function createHumanoid(opts = {}) {
  const o = Object.assign({ skin: '#e0ac7e', hair: '#3b2414', tunic: '#2f6fbf', legs: '#4a3a28', shoes: '#3a2a1a', scale: 1, build: 'normal' }, opts);
  const ghost = o.build === 'ghost';
  const skel = o.build === 'skeleton';
  const mo = ghost ? { opacity: 0.55 } : {};
  const skinM = mat(o.skin, mo);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const hips = new THREE.Group();
  hips.position.y = 0.92;
  body.add(hips);

  const tw = skel ? 0.3 : o.build === 'dwarf' ? 0.56 : 0.46;
  const torso = M(boxGeo(tw, 0.56, 0.26), mat(o.tunic, mo), 0, 0.3, 0);
  hips.add(torso);
  const pelvis = M(boxGeo(tw - 0.02, 0.16, 0.25), mat(o.legs, mo), 0, 0.0, 0);
  hips.add(pelvis);
  if (o.build === 'normal') {
    hips.add(M(boxGeo(tw + 0.02, 0.06, 0.28), mat('#4a3420'), 0, 0.075, 0, false));                      // belt
    hips.add(M(boxGeo(0.07, 0.07, 0.03), mat('#d4b24a', { basic: true }), 0, 0.075, 0.147, false));      // buckle
    hips.add(M(boxGeo(0.26, 0.05, 0.28), mat(shade(o.tunic, 0.14)), 0, 0.575, 0, false));                // collar
  }
  if (skel) {
    for (let i = 0; i < 3; i++) hips.add(M(boxGeo(0.4, 0.04, 0.27), mat('#d8d0b8'), 0, 0.15 + i * 0.12, 0, false));
  }

  // Head
  const headG = new THREE.Group();
  headG.position.set(0, 0.62, 0);
  hips.add(headG);
  const head = M(boxGeo(0.3, 0.32, 0.3), skinM, 0, 0.17, 0);
  headG.add(head);
  const eyeM = (o.build === 'demon' || o.build === 'knight') ? mat(o.build === 'knight' ? '#c070ff' : '#ffd000', { basic: true }) : skel ? mat('#111') : mat('#1a1a1a');
  const eyeS = skel ? 0.07 : 0.045;
  headG.add(M(boxGeo(eyeS, eyeS, 0.02), eyeM, -0.07, 0.2, 0.152, false));
  headG.add(M(boxGeo(eyeS, eyeS, 0.02), eyeM, 0.07, 0.2, 0.152, false));
  const hairGroup = new THREE.Group();
  headG.add(hairGroup);
  if (!skel && o.build !== 'demon' && o.build !== 'knight' && o.hair) {
    hairGroup.add(M(boxGeo(0.32, 0.09, 0.32), mat(o.hair, mo), 0, 0.345, 0, false));
    hairGroup.add(M(boxGeo(0.32, 0.22, 0.07), mat(o.hair, mo), 0, 0.23, -0.13, false));
  }
  // a friendlier, more finished face and head for ordinary people: brows, nose, mouth, ears, a neck, a fringe and sideburns
  if (o.build === 'normal' && !skel && !ghost) {
    const darker = mat(shade(o.skin, -0.12));
    headG.add(M(boxGeo(0.06, 0.07, 0.05), darker, 0, 0.14, 0.168, false));                              // nose
    headG.add(M(boxGeo(0.1, 0.018, 0.02), mat('#6a2a2a'), 0, 0.075, 0.153, false));                     // mouth
    if (o.hair) { const bm = mat(o.hair, mo); headG.add(M(boxGeo(0.085, 0.022, 0.02), bm, -0.07, 0.245, 0.153, false)); headG.add(M(boxGeo(0.085, 0.022, 0.02), bm, 0.07, 0.245, 0.153, false)); }   // brows
    headG.add(M(boxGeo(0.04, 0.09, 0.06), skinM, -0.17, 0.15, 0, false)); headG.add(M(boxGeo(0.04, 0.09, 0.06), skinM, 0.17, 0.15, 0, false));   // ears
    hips.add(M(boxGeo(0.13, 0.1, 0.13), skinM, 0, 0.6, 0, false));                                      // neck
    if (o.hair) { const hm = mat(o.hair, mo); hairGroup.add(M(boxGeo(0.31, 0.07, 0.05), hm, 0, 0.305, 0.14, false)); hairGroup.add(M(boxGeo(0.04, 0.14, 0.2), hm, -0.165, 0.27, 0, false)); hairGroup.add(M(boxGeo(0.04, 0.14, 0.2), hm, 0.165, 0.27, 0, false)); }   // fringe + sideburns
  }
  if (o.beard) headG.add(M(boxGeo(0.26, 0.2, 0.08), mat(o.beard), 0, 0.02, 0.14, false));
  if (o.build === 'goblin') {
    headG.add(M(boxGeo(0.16, 0.06, 0.04), skinM, -0.2, 0.2, 0, false));
    headG.add(M(boxGeo(0.16, 0.06, 0.04), skinM, 0.2, 0.2, 0, false));
    headG.add(M(boxGeo(0.06, 0.08, 0.08), skinM, 0, 0.12, 0.17, false));
  }
  if (o.build === 'demon') {
    const hornM = mat('#2a1a10');
    const h1 = M(coneGeo(0.05, 0.22, 4), hornM, -0.11, 0.42, 0, false); h1.rotation.z = 0.4;
    const h2 = M(coneGeo(0.05, 0.22, 4), hornM, 0.11, 0.42, 0, false); h2.rotation.z = -0.4;
    headG.add(h1, h2);
    const wingM = mat('#4a1410', { side: THREE.DoubleSide });
    const w1 = M(boxGeo(0.7, 0.5, 0.03), wingM, -0.38, 0.45, -0.18); w1.rotation.set(0.2, 0.5, 0.35);
    const w2 = M(boxGeo(0.7, 0.5, 0.03), wingM, 0.38, 0.45, -0.18); w2.rotation.set(0.2, -0.5, -0.35);
    hips.add(w1, w2);
  }

  // Arms
  const mkArm = (side) => {
    const sh = new THREE.Group();
    sh.position.set(side * (tw / 2 + 0.075), 0.52, 0);
    hips.add(sh);
    const upper = M(boxGeo(skel ? 0.07 : 0.13, 0.3, skel ? 0.07 : 0.14), mat(o.tunic, mo), 0, -0.15, 0);
    sh.add(upper);
    const el = new THREE.Group();
    el.position.y = -0.3;
    sh.add(el);
    const fore = M(boxGeo(skel ? 0.06 : 0.12, 0.28, skel ? 0.06 : 0.13), skinM, 0, -0.14, 0);
    el.add(fore);
    const hand = M(boxGeo(0.11, 0.1, 0.11), skinM, 0, -0.31, 0, false);
    el.add(hand);
    const anchor = new THREE.Group();
    anchor.position.y = -0.33;
    anchor.rotation.x = Math.PI / 2;
    el.add(anchor);
    return { sh, el, upper, fore, hand, anchor };
  };
  const armL = mkArm(1);
  const armR = mkArm(-1);

  // Legs
  const mkLeg = (side) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.12, 0, 0);
    hips.add(hip);
    const thigh = M(boxGeo(skel ? 0.08 : 0.17, 0.44, skel ? 0.08 : 0.18), mat(o.legs, mo), 0, -0.22, 0);
    hip.add(thigh);
    const knee = new THREE.Group();
    knee.position.y = -0.44;
    hip.add(knee);
    const shin = M(boxGeo(skel ? 0.07 : 0.15, 0.4, skel ? 0.07 : 0.16), mat(o.legs, mo), 0, -0.2, 0);
    knee.add(shin);
    const foot = M(boxGeo(0.16, 0.1, 0.26), mat(o.shoes, mo), 0, -0.43, 0.04);
    knee.add(foot);
    if (ghost) { thigh.visible = false; shin.visible = false; foot.visible = false; }
    return { hip, knee, thigh, shin, foot };
  };
  const legL = mkLeg(1);
  const legR = mkLeg(-1);
  if (ghost) {
    const tail = M(coneGeo(0.24, 0.8, 6), mat(o.tunic, mo), 0, -0.35, 0);
    tail.rotation.x = Math.PI;
    hips.add(tail);
  }

  // Cape (hidden until worn)
  const capeG = new THREE.Group();
  capeG.position.set(0, 0.56, -0.145);
  hips.add(capeG);
  const cape = M(boxGeo(0.42, 0.82, 0.03), mat(o.capeColor || '#b02a2a'), 0, -0.41, 0);
  capeG.add(cape);
  capeG.visible = !!o.capeColor;

  // Gear groups
  const helmG = new THREE.Group(); headG.add(helmG);
  const bodyG = new THREE.Group(); hips.add(bodyG);
  const neckG = new THREE.Group(); hips.add(neckG);
  const skirtG = new THREE.Group(); hips.add(skirtG);
  const padL = new THREE.Group(); armL.sh.add(padL);
  const padR = new THREE.Group(); armR.sh.add(padR);

  root.scale.setScalar(o.scale);
  if (o.build !== 'ghost') addBlobShadow(root, 0.42);
  const h = {
    type: 'humanoid', root, body, hips, torso, pelvis, headG, head, hairGroup, armL, armR, legL, legR, capeG, cape,
    helmG, bodyG, neckG, skirtG, padL, padR, opts: o, gearIds: {}, held: { R: null, L: null },
    phase: 0, t: 0, oneShot: null, height: 1.95 * o.scale, anim: 'idle', moveSpeed: 0,
  };
  if (o.build === 'knight') applyKnightLook(h);
  return h;
}

function applyKnightLook(h) {
  const dark = mat('#2a2430');
  h.torso.material = dark;
  h.armL.upper.material = dark; h.armR.upper.material = dark;
  h.armL.fore.material = dark; h.armR.fore.material = dark;
  h.legL.thigh.material = dark; h.legR.thigh.material = dark;
  h.legL.shin.material = dark; h.legR.shin.material = dark;
  h.head.material = dark;
  h.helmG.add(M(boxGeo(0.34, 0.1, 0.34), mat('#3a3040'), 0, 0.36, 0, false));
  h.helmG.add(M(coneGeo(0.05, 0.3, 4), mat('#5a1a8a'), 0, 0.52, 0, false));
  h.padL.add(M(boxGeo(0.22, 0.14, 0.24), mat('#3a3040'), 0.02, 0.02, 0));
  h.padR.add(M(boxGeo(0.22, 0.14, 0.24), mat('#3a3040'), -0.02, 0.02, 0));
  h.capeG.visible = true;
  h.cape.material = mat('#3a1a5a');
}

/** Visible equipment. gear: {head, cape, neck, weapon, body, shield, legs, boots} item ids or null. */
export function setHumanoidGear(h, gear, colors) {
  const o = h.opts;
  const tunic = colors?.tunic || o.tunic;
  const legsC = colors?.legs || o.legs;
  const capeC = colors?.cape || '#b02a2a';
  const hatC = colors?.hat || '';
  const key = JSON.stringify(gear) + tunic + legsC + capeC + hatC + (h.toolOverride || '');
  if (h._gearKey === key) return;
  h._gearKey = key;
  const clear = (g) => { while (g.children.length) g.remove(g.children[0]); };

  // remove limb-mounted gear from the previous outfit
  for (const [par, m] of h._limb || []) par.remove(m);
  h._limb = [];
  const T = { THREE, M, mat, boxGeo, cylGeo, coneGeo, sphGeo };
  const track = (par, m) => { par.add(m); h._limb.push([par, m]); return m; };

  // HEAD
  clear(h.helmG);
  h.hairGroup.visible = true;
  const head = gear.head ? ITEMS[gear.head] : null;
  if (head) Gear3D.buildHead(T, h, head.id, head.profileColor && hatC ? hatC : itemColor(head.id), head);
  // BODY
  clear(h.bodyG); clear(h.padL); clear(h.padR);
  const bd = gear.body ? ITEMS[gear.body] : null;
  let bodyColor = tunic;
  if (bd) {
    bodyColor = itemColor(bd.id);
    Gear3D.buildBody(T, h, bd.id, bodyColor);
  }
  if (h.opts.build !== 'knight') {
    h.torso.material = mat(bodyColor);
    h.armL.upper.material = mat(bodyColor);
    h.armR.upper.material = mat(bodyColor);
  }
  if (bd && bd.id.endsWith('_plus')) { h.bodyG.add(M(boxGeo(0.12, 0.12, 0.04), mat('#e0b030', { basic: true }), 0, 0.36, 0.17, false)); h.bodyG.add(M(boxGeo(0.06, 0.06, 0.045), mat('#fff0a0', { basic: true }), 0, 0.36, 0.18, false)); }   // reinforced: a gold crest on the chest
  if (head && head.id.endsWith('_plus')) h.helmG.add(M(boxGeo(0.33, 0.04, 0.33), mat('#e0b030', { basic: true }), 0, 0.22, 0, false));
  // LEGS
  clear(h.skirtG);
  const lg = gear.legs ? ITEMS[gear.legs] : null;
  let legColor = legsC;
  if (lg) {
    legColor = itemColor(lg.id);
    const from = h._limb.length;
    if (!Gear3D.buildSkirt(T, h, lg.id, legColor)) Gear3D.buildLegs(T, h, lg.id, legColor, track);
    // boots cover the lower leg: leg-armour shin guards would poke through the boot shafts, so they are hidden while boots are on
    if (gear.boots) for (const [par, m] of h._limb.slice(from)) if (par === h.legL.shin || par === h.legR.shin) m.visible = false;
  }
  if (h.opts.build !== 'knight') {
    h.legL.thigh.material = mat(legColor); h.legR.thigh.material = mat(legColor);
    h.legL.shin.material = mat(legColor); h.legR.shin.material = mat(legColor);
    h.pelvis.material = mat(legColor);
  }
  // BOOTS
  const bt = gear.boots ? ITEMS[gear.boots] : null;
  const shoe = bt ? itemColor(bt.id) : o.shoes;
  h.legL.foot.material = mat(shoe); h.legR.foot.material = mat(shoe);
  if (bt) Gear3D.buildBoots(T, h, bt.id, shoe, track);
  // CAPE
  const cp = gear.cape ? ITEMS[gear.cape] : null;
  if (h.opts.build !== 'knight') {
    h.capeG.visible = !!cp;
    if (cp) {
      const cc = cp.profileColor ? capeC : itemColor(cp.id);
      h.cape.material = mat(cc, cp.glow3d ? { basic: true } : {});
      Gear3D.buildCape(T, h, cp.id, cc);
    }
  }
  // NECK
  clear(h.neckG);
  const nk = gear.neck ? ITEMS[gear.neck] : null;
  if (nk) Gear3D.buildNeck(T, h, nk.id, itemColor(nk.id));
  // HANDS
  setHeld(h, 'R', null);
  setHeld(h, 'L', null);
  const shieldId = gear.shield;
  const weaponId = h.toolOverride || gear.weapon;
  const wd = weaponId ? ITEMS[weaponId] : null;
  if (wd && (wd.icon.shape === 'bow' || wd.icon.shape === 'longbow')) setHeld(h, 'L', weaponId);
  else if (weaponId) setHeld(h, 'R', weaponId);
  if (shieldId && !(wd && (wd.icon.shape === 'bow' || wd.icon.shape === 'longbow'))) setHeld(h, 'L', shieldId);
}

function setHeld(h, side, id) {
  const arm = side === 'R' ? h.armR : h.armL;
  if (h.held[side]) { arm.anchor.remove(h.held[side]); h.held[side] = null; }
  if (!id) return;
  const m = makeHeldModel(id);
  if (!m) return;
  arm.anchor.add(m);
  h.held[side] = m;
}

/** Temporarily show a tool (axe, pickaxe, net...) in the right hand. */
export function setToolOverride(h, toolId, gear, colors) {
  if (h.toolOverride === toolId) return;
  h.toolOverride = toolId || null;
  h._gearKey = null;
  setHumanoidGear(h, gear, colors);
}

export function makeHeldModel(id) {
  const d = ITEMS[id];
  if (!d) return null;
  const g = new THREE.Group();
  const c = itemColor(id);
  const wood = mat('#6b4a2a');
  const metal = d.icon.glow ? mat(c, { basic: true }) : mat(c);
  switch (d.icon.shape) {
    case 'sword': {
      g.userData.blade = true;
      const big = id === 'gravewarden_blade';
      const vr = d.icon.variant;
      const tier = Math.max(0, METALS.findIndex((m) => m.id === d.metal));                    // 0 bronze ... 5 rune: better metals get grander weapons
      const accent = mat(['#8a5a2a', '#55555e', '#9ab0c8', '#3a4a9a', '#2f7a44', '#2fb0c8'][tier] || '#5a4a2a');
      const glint = tier >= 4 ? mat(['#9fffb0', '#9ffcff'][tier - 4], { basic: true }) : null;
      if (vr === 'mace') {   // blunt weapons: a heavy head on a short haft; flanges from steel, spikes from mithril
        g.add(M(cylGeo(0.03, 0.03, 0.55, 5), wood, 0, 0.3, 0));
        g.add(M(boxGeo(0.07, 0.07, 0.07), accent, 0, 0.03, 0, false));
        if (tier >= 2) { for (const a2 of [0, Math.PI / 2]) { const f = M(boxGeo(0.05, 0.22, 0.2 + tier * 0.02), metal, 0, 0.66, 0); f.rotation.y = a2; g.add(f); } }
        else g.add(M(boxGeo(0.16, 0.2, 0.16), metal, 0, 0.66, 0));
        g.add(M(boxGeo(0.12, 0.12, 0.12), metal, 0, 0.66, 0));
        if (tier >= 3) for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const sp = M(coneGeo(0.035, 0.1 + tier * 0.012, 4), metal, sx * 0.12, 0.66, sz * 0.12, false); sp.rotation.set(sz * Math.PI / 2, 0, -sx * Math.PI / 2); g.add(sp); }
        if (glint) g.add(M(boxGeo(0.05, 0.05, 0.05), glint, 0, 0.8, 0, false));
        g.rotation.x = -0.6;   // blade forward and up, clear of the body
        break;
      }
      const L = (big ? 1.3 : vr === 'dagger' ? 0.4 : vr === 'great' ? 1.5 : 0.8) * (1 + tier * 0.04);
      const wBase = big ? 0.12 : vr === 'great' ? 0.15 : vr === 'dagger' ? 0.06 : 0.07, w = wBase * (1 + tier * 0.1);
      g.add(M(boxGeo(w, L, 0.025), metal, 0, 0.14 + L / 2, 0));                                       // blade
      const tip = M(coneGeo(w * 0.72, w * 1.6, 4), metal, 0, 0.14 + L + w * 0.7, 0, false); tip.rotation.y = Math.PI / 4; tip.scale.set(1, 1, 0.35); g.add(tip);   // a pointed tip
      if (vr !== 'dagger') g.add(M(boxGeo(w * 0.28, L * 0.8, 0.034), mat(new THREE.Color(c).offsetHSL(0, 0, -0.12).getStyle()), 0, 0.16 + L * 0.42, 0, false));   // fuller down the middle
      if (glint) g.add(M(boxGeo(0.012, L * 0.95, 0.03), glint, w / 2, 0.14 + L / 2, 0, false));      // a glowing edge on adamant and rune
      const gw = vr === 'dagger' ? 0.16 : vr === 'great' ? 0.42 : 0.24 + tier * 0.02;
      g.add(M(boxGeo(gw, 0.05, 0.07), accent, 0, 0.12, 0, false));                                   // crossguard
      if (vr === 'great' || tier >= 3) for (const sx of [-1, 1]) g.add(M(boxGeo(0.04, 0.09, 0.07), accent, sx * gw / 2, 0.15, 0, false));   // up-turned quillons
      g.add(M(boxGeo(0.05, vr === 'great' ? 0.34 : 0.2, 0.05), mat('#3a2a1a'), 0, vr === 'great' ? -0.06 : 0.0, 0, false));   // grip
      g.add(M(sphGeo(0.045, 5, 4), accent, 0, vr === 'great' ? -0.24 : -0.11, 0, false));            // pommel
      g.rotation.x = -0.6;   // blade forward and up, clear of the body
      break;
    }
    case 'axe': {
      const tier = Math.max(0, METALS.findIndex((m) => m.id === d.metal)), sc = 1 + tier * 0.07;
      if (d.icon.variant === 'battleaxe') {
        // a double-bitted battleaxe: a long haft with a leather grip, an iron socket, two crescent blades that flare out
        // into curved edges, and a spike on top
        g.add(M(cylGeo(0.03, 0.034, 1.1, 6), wood, 0, 0.32, 0));
        g.add(M(cylGeo(0.036, 0.036, 0.22, 6), mat('#3a2a1a'), 0, -0.05, 0, false));                     // leather grip
        g.add(M(cylGeo(0.05, 0.05, 0.2 * sc, 6), metal, 0, 0.8, 0));                                     // the socket round the haft
        const bitMat = metal, edgeMat = mat(new THREE.Color(c).offsetHSL(0, 0, 0.14).getStyle());
        for (const side of [1, -1]) {
          const bit = new THREE.Mesh(axeBitGeo(), bitMat); bit.scale.setScalar(sc); bit.position.set(0, 0.8, 0); bit.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2; bit.castShadow = true; g.add(bit);
          const edge = new THREE.Mesh(axeEdgeGeo(), edgeMat); edge.scale.setScalar(sc); edge.position.set(0, 0.8, 0); edge.rotation.y = bit.rotation.y; g.add(edge);   // a bright honed edge
        }
        g.add(M(coneGeo(0.035, 0.18, 5), metal, 0, 0.98 + 0.06 * sc, 0, false));                       // a spike on top
        g.add(M(cylGeo(0.042, 0.042, 0.04, 6), mat(['#8a5a2a', '#55555e', '#9ab0c8', '#3a4a9a', '#2f7a44', '#2fb0c8'][tier] || '#5a4a2a'), 0, 0.67, 0, false));   // a tier-coloured collar
        g.userData.blade = true;   // carried upright like a sword, not sticking straight out
        break;
      }
      if (d.tool && d.tool.felling) {   // felling axe: a much longer, bound handle and a broad bearded blade
        g.add(M(cylGeo(0.028, 0.032, 1.15, 5), mat('#5a3a1a'), 0, 0.42, 0));
        for (const by of [0.05, 0.16]) g.add(M(cylGeo(0.04, 0.04, 0.05, 6), mat('#c8a050'), 0, by, 0, false));
        g.add(M(boxGeo(0.04, 0.24 * sc, 0.26 * sc), metal, 0, 0.9, 0.12 * sc));
        g.add(M(boxGeo(0.042, 0.08, 0.1), metal, 0, 0.78, 0.2 * sc, false));
        break;
      }
      g.add(M(cylGeo(0.025, 0.025, 0.75, 5), wood, 0, 0.25, 0));
      g.add(M(boxGeo(0.04, 0.17 * sc, 0.22 * sc), metal, 0, 0.55, 0.1 * sc));
      g.add(M(boxGeo(0.045, 0.05, 0.05), metal, 0, 0.55, -0.02, false));                              // the poll behind the blade
      break;
    }
    case 'pickaxe':
      g.add(M(cylGeo(0.025, 0.025, 0.75, 5), wood, 0, 0.25, 0));
      g.add(M(boxGeo(0.045, 0.06, 0.55), metal, 0, 0.6, 0.0));
      { const tipm = M(coneGeo(0.03, 0.12, 4), metal, 0, 0.6, 0.33); tipm.rotation.x = Math.PI / 2; g.add(tipm); }
      break;
    case 'bow':
    case 'longbow': {
      // the left hand grips the middle of the wooden bow (not the string); the string sits behind it, towards the body
      const r = d.icon.shape === 'longbow' ? 0.62 : 0.45;
      const inner = new THREE.Group(); g.add(inner);
      const bow = new THREE.Mesh(new THREE.TorusGeometry(r, 0.028, 4, 10, Math.PI), mat(c));
      bow.rotation.set(0, -Math.PI / 2, -Math.PI / 2);
      bow.castShadow = true; inner.add(bow);
      bow.updateMatrix();
      const tf = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(bow.matrix);
      const apex = tf(0, r, 0), e1 = tf(r, 0, 0), e2 = tf(-r, 0, 0);
      inner.position.copy(apex).multiplyScalar(-1);                    // put the grip in the hand
      inner.add(M(boxGeo(0.05, 0.12, 0.05), mat('#4a2e14'), apex.x, apex.y, apex.z, false));    // a leather grip
      const fwd = apex.clone().normalize();
      const strMat = mat('#eeeeee');
      const seg = () => { const m2 = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1, 3), strMat); inner.add(m2); return m2; };
      const s1 = seg(), s2 = seg();
      const ar = new THREE.Group();                                     // an arrow, nocked on the string while drawing
      { const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.62, 4), mat('#c8a46a')); sh.position.y = 0.31; ar.add(sh);
        const hd = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.07, 4), mat('#d0d0d8')); hd.position.y = 0.64; ar.add(hd);
        const ft = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.004), mat('#f4f4f4')); ft.position.y = 0.04; ar.add(ft); }
      ar.visible = false; inner.add(ar);
      const up = new THREE.Vector3(0, 1, 0);
      const place = (m2, a, b2) => { const dv = b2.clone().sub(a); m2.position.copy(a).add(b2).multiplyScalar(0.5); m2.scale.set(1, dv.length(), 1); m2.quaternion.setFromUnitVectors(up, dv.normalize()); };
      /** k = 0 (string at rest) .. 1 (fully drawn back to the cheek). */
      g.userData.setDraw = (k, arrow) => {
        const nock = fwd.clone().multiplyScalar(-k * r * 1.1);
        place(s1, e1, nock); place(s2, e2, nock);
        ar.visible = !!arrow; if (arrow) { ar.position.copy(nock); ar.quaternion.setFromUnitVectors(up, fwd); }
      };
      g.userData.setDraw(0, false);
      g.position.z = 0.02;
      g.userData.kind = 'bow';
      break;
    }
    case 'staff': {
      const s = new THREE.Group();
      const wand = d.icon.variant === 'wand', len = wand ? 0.7 : 1.5, top = wand ? 0.5 : 1.04;
      const shaft = mat('#6a4a28'), dark = mat('#3e2a16');
      s.add(M(cylGeo(wand ? 0.026 : 0.03, wand ? 0.034 : 0.04, len, 6), shaft, 0, wand ? 0.1 : 0.42, 0));             // the shaft, a little thicker at the foot
      if (!wand) {
        for (const wy of [0.12, 0.2, 0.28]) s.add(M(cylGeo(0.047, 0.047, 0.035, 6), dark, 0, wy, 0, false));             // leather grip wraps where the hand holds it
        s.add(M(cylGeo(0.05, 0.03, 0.14, 6), dark, 0, -0.38, 0, false));                                                 // a ferrule at the foot
        for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.4; const claw = M(coneGeo(0.028, 0.3, 4), shaft, Math.sin(a) * 0.1, top + 0.02, Math.cos(a) * 0.1, false); claw.rotation.set(Math.cos(a) * 0.35, 0, -Math.sin(a) * 0.35); s.add(claw); }   // four claws cradling the orb
        s.add(M(cylGeo(0.07, 0.045, 0.1, 6), dark, 0, top - 0.12, 0, false));                                            // collar under the orb
      }
      const orb = M(sphGeo(wand ? 0.06 : 0.1, 8, 6), mat(c, { basic: true }), 0, top + (wand ? 0 : 0.1), 0, false);
      const halo = new THREE.Mesh(new THREE.SphereGeometry(wand ? 0.1 : 0.17, 10, 8), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.28, depthWrite: false }));
      halo.position.copy(orb.position);
      s.add(orb); s.add(halo);
      g.userData.orb = orb; g.userData.halo = halo; g.userData.kind = 'staff';
      s.rotation.x = -1.42;   // upright beside the body, leaning a little forward
      g.add(s);
      break;
    }
    case 'net':
      g.add(M(cylGeo(0.02, 0.02, 0.6, 5), wood, 0, 0.2, 0));
      g.add(M(new THREE.TorusGeometry(0.18, 0.015, 3, 10), mat('#c8b88a'), 0, 0.65, 0));
      g.add(M(boxGeo(0.3, 0.3, 0.01), mat('#c8b88a', { opacity: 0.4 }), 0, 0.65, 0, false));
      g.rotation.x = -0.6;
      break;
    case 'rod':
      g.add(M(cylGeo(0.012, 0.025, 1.6, 4), wood, 0, 0.7, 0));
      g.rotation.x = -0.7;
      break;
    case 'harpoon':
      g.add(M(cylGeo(0.02, 0.02, 1.2, 5), wood, 0, 0.45, 0));
      if (d.icon.variant === 'spear') {   // a leaf-shaped head on a wrapped socket
        const tier = Math.max(0, METALS.findIndex((m) => m.id === d.metal));
        g.add(M(boxGeo(0.06, 0.1, 0.06), mat(['#8a5a2a', '#55555e', '#9ab0c8', '#3a4a9a', '#2f7a44', '#2fb0c8'][tier] || '#5a4a2a'), 0, 1.04, 0, false));
        const leaf = M(boxGeo(0.1 + tier * 0.012, 0.3 + tier * 0.03, 0.025), metal, 0, 1.24, 0); g.add(leaf);
        const lt = M(coneGeo(0.06 + tier * 0.008, 0.16, 4), metal, 0, 1.46 + tier * 0.015, 0, false); lt.rotation.y = Math.PI / 4; lt.scale.set(1, 1, 0.3); g.add(lt);
      } else g.add(M(coneGeo(0.05, 0.2, 4), metal, 0, 1.12, 0));
      break;
    case 'cage':
      g.add(M(boxGeo(0.35, 0.25, 0.35), mat('#9a7a4a', { opacity: 0.7 }), 0, 0, 0.1));
      break;
    case 'shield': {
      const s = new THREE.Group();
      s.add(M(boxGeo(0.42, 0.4, 0.05), mat(c), 0, 0.05, 0));
      const tip = M(boxGeo(0.3, 0.3, 0.05), mat(c), 0, -0.15, 0);
      tip.rotation.z = Math.PI / 4;
      s.add(tip);
      s.add(M(boxGeo(0.1, 0.1, 0.03), mat(new THREE.Color(c).offsetHSL(0, 0, 0.15).getStyle()), 0, 0.05, -0.04, false));
      // Anchor frame: Y = forward, Z = down the arm, X = outward (left arm).
      const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0));
      s.quaternion.setFromRotationMatrix(basis);
      s.position.set(0.1, 0, -0.04);
      g.add(s);
      break;
    }
    default:
      return null;
  }
  if (id.endsWith('_plus')) { const band = M(cylGeo(0.05, 0.05, 0.05, 8), mat('#e0b030', { basic: true }), 0, 0.05, 0, false); (g.children[0] && g.children[0].isGroup ? g.children[0] : g).add(band); }   // reinforced: a gold band at the grip
  g.userData.baseX = g.rotation.x;
  return g;
}

// ---------------------------------------------------------------------------
// CREATURES (chicken, cow)
// ---------------------------------------------------------------------------
export function createCreature(kind, opts = {}) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const c = { type: 'creature', kind, root, body, legs: [], head: null, t: 0, phase: 0, oneShot: null, anim: 'idle' };
  if (kind === 'chicken') {
    const white = mat(opts.color || '#f4f0e6');
    body.add(M(boxGeo(0.32, 0.3, 0.42), white, 0, 0.36, 0));
    body.add(M(boxGeo(0.2, 0.18, 0.12), white, 0, 0.42, -0.24));
    const wL = M(boxGeo(0.05, 0.2, 0.3), white, 0.18, 0.37, 0); const wR = M(boxGeo(0.05, 0.2, 0.3), white, -0.18, 0.37, 0);
    body.add(wL, wR);
    c.wings = [wL, wR];
    const head = new THREE.Group();
    head.position.set(0, 0.55, 0.2);
    head.add(M(boxGeo(0.16, 0.18, 0.16), white, 0, 0.05, 0));
    { const beak = M(coneGeo(0.04, 0.1, 4), mat('#f0a020'), 0, 0.03, 0.12); beak.rotation.x = Math.PI / 2; head.add(beak); }
    head.add(M(boxGeo(0.04, 0.08, 0.1), mat('#d02020'), 0, 0.17, 0.02, false));
    head.add(M(boxGeo(0.03, 0.03, 0.02), mat('#111'), 0.07, 0.08, 0.06, false));
    head.add(M(boxGeo(0.03, 0.03, 0.02), mat('#111'), -0.07, 0.08, 0.06, false));
    body.add(head);
    c.head = head;
    for (const s of [1, -1]) {
      const leg = new THREE.Group();
      leg.position.set(s * 0.08, 0.22, 0);
      leg.add(M(boxGeo(0.03, 0.22, 0.03), mat('#e0a020'), 0, -0.11, 0, false));
      leg.add(M(boxGeo(0.08, 0.02, 0.1), mat('#e0a020'), 0, -0.21, 0.03, false));
      body.add(leg);
      c.legs.push(leg);
    }
    c.height = 0.75;
  } else if (kind === 'cow') {
    const base = mat(opts.color || '#f2efe8');
    const spot = mat('#2a2522');
    body.add(M(boxGeo(0.75, 0.7, 1.45), base, 0, 0.95, 0));
    body.add(M(boxGeo(0.76, 0.35, 0.4), spot, 0, 1.05, 0.2, false));
    body.add(M(boxGeo(0.4, 0.3, 0.3), spot, 0.2, 1.15, -0.45, false));
    body.add(M(boxGeo(0.3, 0.12, 0.35), mat('#f0a0a0'), 0, 0.56, -0.25, false));
    const head = new THREE.Group();
    head.position.set(0, 1.15, 0.78);
    head.add(M(boxGeo(0.42, 0.42, 0.5), base, 0, 0, 0.1));
    head.add(M(boxGeo(0.36, 0.22, 0.12), mat('#e8b0a0'), 0, -0.1, 0.38, false));
    head.add(M(coneGeo(0.04, 0.2, 4), mat('#e8e0c8'), 0.22, 0.25, 0.05, false));
    head.add(M(coneGeo(0.04, 0.2, 4), mat('#e8e0c8'), -0.22, 0.25, 0.05, false));
    head.add(M(boxGeo(0.04, 0.05, 0.02), mat('#111'), 0.13, 0.08, 0.36, false));
    head.add(M(boxGeo(0.04, 0.05, 0.02), mat('#111'), -0.13, 0.08, 0.36, false));
    body.add(head);
    c.head = head;
    for (const [x, z] of [[0.26, 0.5], [-0.26, 0.5], [0.26, -0.5], [-0.26, -0.5]]) {
      const leg = new THREE.Group();
      leg.position.set(x, 0.62, z);
      leg.add(M(boxGeo(0.16, 0.62, 0.16), base, 0, -0.31, 0));
      leg.add(M(boxGeo(0.17, 0.1, 0.17), mat('#3a2a1a'), 0, -0.58, 0, false));
      body.add(leg);
      c.legs.push(leg);
    }
    const tail = M(boxGeo(0.05, 0.5, 0.05), base, 0, 0.95, -0.75, false);
    tail.rotation.x = 0.3;
    body.add(tail);
    c.height = 1.5;
  }
  else if (kind === 'wolf') {
    const fur = mat(opts.color || '#d8dde4'), dark = mat('#6a7078');
    body.add(M(boxGeo(0.5, 0.5, 1.15), fur, 0, 0.78, 0));
    body.add(M(boxGeo(0.56, 0.4, 0.4), fur, 0, 0.86, 0.38));
    const head = new THREE.Group();
    head.position.set(0, 0.98, 0.62);
    head.add(M(boxGeo(0.36, 0.34, 0.36), fur, 0, 0, 0.1));
    head.add(M(boxGeo(0.2, 0.11, 0.3), fur, 0, -0.025, 0.38));                       // upper muzzle
    head.add(M(boxGeo(0.08, 0.06, 0.05), mat('#111'), 0, 0.0, 0.54, false));
    { const jaw = new THREE.Group(); jaw.position.set(0, -0.09, 0.24); head.add(jaw);   // the lower jaw opens and snaps shut when it bites
      jaw.add(M(boxGeo(0.17, 0.06, 0.28), fur, 0, -0.02, 0.14, false));
      for (const s2 of [1, -1]) { const f2 = M(coneGeo(0.018, 0.06, 4), mat('#f4f0e0'), s2 * 0.06, 0.03, 0.25, false); jaw.add(f2);
        const f3 = M(coneGeo(0.018, 0.06, 4), mat('#f4f0e0'), s2 * 0.06, -0.075, 0.4, false); f3.rotation.x = Math.PI; head.add(f3); }
      c.jaw = jaw; }
    head.add(M(coneGeo(0.07, 0.2, 4), fur, 0.11, 0.24, 0.05, false));
    head.add(M(coneGeo(0.07, 0.2, 4), fur, -0.11, 0.24, 0.05, false));
    head.add(M(boxGeo(0.05, 0.05, 0.02), mat('#7fd0ff', { basic: true }), 0.09, 0.06, 0.29, false));
    head.add(M(boxGeo(0.05, 0.05, 0.02), mat('#7fd0ff', { basic: true }), -0.09, 0.06, 0.29, false));
    body.add(head);
    c.head = head;
    for (const [x, z] of [[0.18, 0.42], [-0.18, 0.42], [0.18, -0.42], [-0.18, -0.42]]) {
      const leg = new THREE.Group();
      leg.position.set(x, 0.56, z);
      leg.add(M(boxGeo(0.12, 0.56, 0.12), fur, 0, -0.28, 0));
      leg.add(M(boxGeo(0.13, 0.06, 0.16), dark, 0, -0.54, 0.02, false));
      body.add(leg);
      c.legs.push(leg);
    }
    const tail = M(boxGeo(0.1, 0.1, 0.55), fur, 0, 0.9, -0.75, false);
    tail.rotation.x = 0.5;
    body.add(tail);
    c.height = 1.3;
  } else if (kind === 'scorpion' && opts.spider) {
    // Eight-legged spider: round abdomen, small head with glowing eyes, no tail
    const shell = mat(opts.color || '#2a2a2e'), lite = mat('#3a3a40');
    body.add(M(boxGeo(0.7, 0.45, 0.8), shell, 0, 0.5, -0.25));
    body.add(M(boxGeo(0.45, 0.3, 0.45), lite, 0, 0.42, 0.3));
    const head = new THREE.Group();
    head.position.set(0, 0.45, 0.55);
    for (const s2 of [1, -1]) head.add(M(boxGeo(0.08, 0.08, 0.06), mat('#ff3030', { basic: true }), s2 * 0.12, 0.1, 0.12, false));
    c.fangs = [];
    for (const s2 of [1, -1]) { const fg = new THREE.Group(); fg.position.set(s2 * 0.08, 0.02, 0.18); const fm = M(coneGeo(0.035, 0.16, 4), mat('#d8d0b8'), 0, -0.08, 0, false); fm.rotation.x = Math.PI; fg.add(fm); head.add(fg); c.fangs.push(fg); }
    body.add(head);
    c.head = head;
    for (let i = 0; i < 8; i++) {
      const side = i % 2 ? 1 : -1, z = -0.25 + Math.floor(i / 2) * 0.22;
      const leg = new THREE.Group();
      leg.position.set(side * 0.28, 0.45, z);
      const up = M(boxGeo(0.4, 0.05, 0.05), shell, side * 0.2, 0.1, 0, false); up.rotation.z = side * 0.5;
      const lo = M(boxGeo(0.05, 0.5, 0.05), shell, side * 0.42, -0.1, 0, false); lo.rotation.z = side * -0.15;
      leg.add(up); leg.add(lo);
      body.add(leg);
      c.legs.push(leg);
    }
    c.height = 0.9;
  } else if (kind === 'scorpion') {
    const shell = mat(opts.color || '#6a3a1a'), lite = mat('#8a5a2a');
    body.add(M(boxGeo(0.9, 0.3, 1.0), shell, 0, 0.36, 0));
    body.add(M(boxGeo(0.6, 0.22, 0.4), lite, 0, 0.42, 0.6));
    const head = new THREE.Group();
    head.position.set(0, 0.4, 0.78);
    for (const s2 of [1, -1]) {
      head.add(M(boxGeo(0.12, 0.1, 0.5), shell, s2 * 0.35, 0, 0.25, false));
      head.add(M(boxGeo(0.2, 0.14, 0.25), lite, s2 * 0.38, 0, 0.6, false));
    }
    body.add(head);
    c.head = head;
    for (let i = 0; i < 6; i++) {
      const side = i % 2 ? 1 : -1, z = -0.3 + Math.floor(i / 2) * 0.3;
      const leg = new THREE.Group();
      leg.position.set(side * 0.45, 0.36, z);
      const seg = M(boxGeo(0.45, 0.06, 0.06), shell, side * 0.22, -0.12, 0, false);
      seg.rotation.z = side * -0.6;
      leg.add(seg);
      body.add(leg);
      c.legs.push(leg);
    }
    const tail = new THREE.Group();
    tail.position.set(0, 0.45, -0.5);
    let parent = tail;
    for (let i = 0; i < 4; i++) {
      const seg = new THREE.Group();
      seg.position.set(0, i === 0 ? 0 : 0.3, i === 0 ? 0 : -0.05);
      seg.rotation.x = i === 0 ? 0 : 0.6;                                   // each segment bends further forward: the tail arches up and over the back
      seg.add(M(boxGeo(0.2 - i * 0.03, 0.32, 0.2 - i * 0.03), shell, 0, 0.15, 0, false));
      parent.add(seg);
      parent = seg;
    }
    parent.add(M(coneGeo(0.08, 0.3, 4), mat('#ffd040', { basic: true }), 0, 0.42, 0.05, false));
    body.add(tail);
    c.tail = tail;
    c.height = 1.2;
  } else if (kind === 'drake') {
    // A wyvern-like drake: long neck, horned head with a hinged jaw, bat wings, a spiked tail
    const hide = mat(opts.color || '#7a1a10'), belly = mat('#c8642a'), dark = mat('#2a0806'), horn = mat('#e8dcc0');
    body.add(M(boxGeo(0.95, 0.8, 1.7), hide, 0, 1.25, 0));
    body.add(M(boxGeo(0.8, 0.2, 1.4), belly, 0, 0.86, 0.05, false));
    for (let i = 0; i < 4; i++) { const sp = M(coneGeo(0.08, 0.28, 4), dark, 0, 1.74, 0.6 - i * 0.4, false); body.add(sp); }
    const neck = new THREE.Group(); neck.position.set(0, 1.45, 0.8); body.add(neck);
    { const n1 = M(boxGeo(0.42, 0.42, 0.8), hide, 0, 0.3, 0.3); n1.rotation.x = -0.75; neck.add(n1);
      const n2 = M(boxGeo(0.32, 0.12, 0.7), belly, 0, 0.18, 0.4, false); n2.rotation.x = -0.75; neck.add(n2); }
    const head = new THREE.Group(); head.position.set(0, 0.68, 0.62); neck.add(head);
    head.add(M(boxGeo(0.5, 0.4, 0.55), hide, 0, 0, 0.05));
    head.add(M(boxGeo(0.36, 0.18, 0.5), hide, 0, 0.02, 0.5));
    for (const s2 of [1, -1]) {
      const h1 = M(coneGeo(0.06, 0.45, 4), horn, s2 * 0.17, 0.24, -0.25, false); h1.rotation.x = -1.1; head.add(h1);
      head.add(M(boxGeo(0.08, 0.06, 0.03), mat('#ffd000', { basic: true }), s2 * 0.18, 0.1, 0.3, false));
      const tooth = M(coneGeo(0.022, 0.08, 4), horn, s2 * 0.12, -0.1, 0.68, false); tooth.rotation.x = Math.PI; head.add(tooth);
    }
    { const jaw = new THREE.Group(); jaw.position.set(0, -0.12, 0.15); head.add(jaw);
      jaw.add(M(boxGeo(0.32, 0.1, 0.62), hide, 0, -0.04, 0.3, false));
      jaw.add(M(boxGeo(0.24, 0.04, 0.5), mat('#ff6a2a', { basic: true }), 0, 0.02, 0.28, false));   // the glowing throat, seen when it opens
      c.jaw = jaw; }
    const mouth = new THREE.Object3D(); mouth.position.set(0, -0.08, 0.8); head.add(mouth); c.mouth = mouth;
    c.head = head; c.neck = neck;
    for (const [x, z] of [[0.36, 0.55], [-0.36, 0.55], [0.36, -0.55], [-0.36, -0.55]]) {
      const leg = new THREE.Group(); leg.position.set(x, 0.95, z);
      leg.add(M(boxGeo(0.26, 0.95, 0.3), hide, 0, -0.45, 0));
      leg.add(M(boxGeo(0.3, 0.1, 0.4), dark, 0, -0.9, 0.06, false));
      body.add(leg); c.legs.push(leg);
    }
    const wingM = mat('#5a1008', { side: THREE.DoubleSide });
    c.wings = [];
    for (const s2 of [1, -1]) {
      const w = new THREE.Group(); w.position.set(s2 * 0.45, 1.58, 0.4); body.add(w);
      const inner = new THREE.Group(); inner.rotation.set(0, s2 * 0.55, -s2 * 1.15); w.add(inner);   // at rest: folded down along the flank and swept back
      inner.add(M(boxGeo(1.4, 0.07, 0.1), dark, s2 * 0.7, 0, 0, false));                              // the leading arm bone
      const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(s2 * 1.45, 0); sh.lineTo(s2 * 1.05, 0.75); sh.lineTo(s2 * 0.55, 0.95); sh.lineTo(0, 0.7); sh.closePath();
      const mg = new THREE.ShapeGeometry(sh); mg.rotateX(-Math.PI / 2);
      const memb = new THREE.Mesh(mg, wingM); memb.castShadow = true; inner.add(memb);               // a ragged triangular membrane trailing behind the arm
      for (const k of [0.55, 1.05]) { const fgr = M(boxGeo(0.04, 0.04, 0.85), dark, s2 * k, 0.01, -0.38, false); fgr.rotation.y = -s2 * 0.35; inner.add(fgr); }
      c.wings.push(w);
    }
    const tail = new THREE.Group(); tail.position.set(0, 1.25, -0.85); body.add(tail);
    { let par = tail; for (let i = 0; i < 4; i++) { const seg = new THREE.Group(); seg.position.set(0, 0, i === 0 ? 0 : -0.45); seg.rotation.x = 0.12; seg.add(M(boxGeo(0.4 - i * 0.08, 0.34 - i * 0.06, 0.5), hide, 0, 0, -0.22, false)); par.add(seg); par = seg; }
      const tip = M(coneGeo(0.12, 0.35, 4), dark, 0, 0, -0.55, false); tip.rotation.x = -Math.PI / 2; par.add(tip); }
    c.tail = tail;
    c.height = 2.6;
  } else if (kind === 'sheep') {
    // a woolly sheep: a lumpy cream fleece, a black face with ears sticking out sideways, thin black legs
    const wool = mat(opts.color || '#eeebe2'), face = mat('#2a2622'), woolG = new THREE.DodecahedronGeometry(1, 0);
    for (const [x, y, z, s] of [[0, 0.72, 0, 0.42], [0.16, 0.78, 0.22, 0.3], [-0.16, 0.78, 0.22, 0.3], [0.15, 0.76, -0.22, 0.3], [-0.15, 0.76, -0.22, 0.3], [0, 0.92, 0, 0.3]]) { const m = new THREE.Mesh(woolG, wool); m.position.set(x, y, z); m.scale.set(s, s * 0.85, s * 1.05); m.rotation.set(x * 3, z * 4, y); m.castShadow = true; body.add(m); }
    const head = new THREE.Group(); head.position.set(0, 0.86, 0.5); body.add(head);
    head.add(M(boxGeo(0.24, 0.26, 0.32), face, 0, 0, 0.06));
    head.add(M(sphGeo(0.16, 6, 5), wool, 0, 0.14, -0.04, false));                     // a woolly topknot
    for (const s of [1, -1]) { const ear = M(boxGeo(0.16, 0.05, 0.08), face, s * 0.17, 0.06, 0, false); ear.rotation.z = s * -0.3; head.add(ear); head.add(M(boxGeo(0.04, 0.04, 0.02), mat('#d8c060'), s * 0.08, 0.05, 0.22, false)); }
    c.head = head; c.fleece = body.children.filter((m) => m.isMesh).map((m) => ({ m, s: m.scale.clone(), y: m.position.y }));
    for (const [x, z] of [[0.17, 0.26], [-0.17, 0.26], [0.17, -0.26], [-0.17, -0.26]]) {
      const leg = new THREE.Group(); leg.position.set(x, 0.5, z);
      leg.add(M(boxGeo(0.08, 0.5, 0.08), face, 0, -0.25, 0));
      body.add(leg); c.legs.push(leg);
    }
    c.height = 1.15;
  } else if (kind === 'wisp') {
    const core = M(sphGeo(0.28, 10, 8), mat(opts.color || '#8affee', { basic: true }), 0, 1.3, 0, false);
    const halo = M(sphGeo(0.55, 10, 8), mat(opts.color || '#8affee', { basic: true, opacity: 0.25 }), 0, 1.3, 0, false);
    body.add(core, halo);
    for (let i = 0; i < 3; i++) body.add(M(sphGeo(0.09, 6, 4), mat('#ffffff', { basic: true }), Math.sin(i * 2.1) * 0.5, 1.1 - i * 0.15, Math.cos(i * 2.1) * 0.5, false));
    c.core = core;
    c.halo = halo;
    c.height = 1.9;
  }
  root.scale.setScalar(opts.scale || 1);
  c.height *= opts.scale || 1;
  if (kind !== 'wisp') addBlobShadow(root, { chicken: 0.3, cow: 0.95, wolf: 0.7, scorpion: 0.75, drake: 1.3, sheep: 0.6 }[kind] || 0.6);
  return c;
}

// ---------------------------------------------------------------------------
// OVERHEAD PRAYER ICONS
// ---------------------------------------------------------------------------
const overheadTex = new Map();
function overheadTexture(kind) {
  if (overheadTex.has(kind)) return overheadTex.get(kind);
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const x = cv.getContext('2d');
  x.lineWidth = 4;
  x.strokeStyle = '#000';
  if (kind === 'ward') {
    x.fillStyle = '#e8e0c8';
    x.beginPath(); x.moveTo(32, 6); x.lineTo(56, 14); x.lineTo(52, 38); x.lineTo(32, 58); x.lineTo(12, 38); x.lineTo(8, 14); x.closePath(); x.fill(); x.stroke();
    x.fillStyle = '#7a4a1a'; x.fillRect(29, 16, 6, 30); x.fillRect(20, 24, 24, 6);
  } else if (kind === 'skull') {
    x.fillStyle = '#e8e2cc'; x.beginPath(); x.arc(32, 28, 20, 0, Math.PI * 2); x.fill(); x.stroke();
    x.fillRect(22, 40, 20, 14); x.strokeRect(22, 40, 20, 14);
    x.fillStyle = '#c00'; x.beginPath(); x.arc(24, 28, 6, 0, Math.PI * 2); x.arc(40, 28, 6, 0, Math.PI * 2); x.fill();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  overheadTex.set(kind, t);
  return t;
}
export function setOverheadIcon(model, kind) {
  if (model._ohKind === kind) return;
  model._ohKind = kind;
  if (model._oh) { model.root.remove(model._oh); model._oh = null; }
  if (!kind) return;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: overheadTexture(kind), depthTest: false, transparent: true }));
  s.scale.set(0.55, 0.55, 1);
  s.renderOrder = 10;
  s.position.y = (model.height || 1.9) / (model.root.scale.y || 1) + 0.75;
  model.root.add(s);
  model._oh = s;
}

// ---------------------------------------------------------------------------
// ANIMATION
// ---------------------------------------------------------------------------
const ONE_SHOT_DUR = { stab: 0.55, crush: 0.7, smash: 0.95, punch: 0.45, slash: 0.62, shoot: 0.85, cast: 0.9, bury: 1.7, hit: 0.3, cook: 0.9, smith: 0.6, pickup: 0.5, eat: 1.1, teleport: 3.0, pray: 1.0, flap: 0.6, peck: 0.6, breath: 1.2 };
let _axeBit = null, _axeEdge = null;
/** One crescent axe blade in its own plane (x = out from the haft, y = up), 0.04 thick: narrow at the socket, flaring to a curved edge. */
function axeBitGeo() {
  if (_axeBit) return _axeBit;
  const sh = new THREE.Shape();
  sh.moveTo(0.03, 0.06); sh.lineTo(0.1, 0.075); sh.quadraticCurveTo(0.17, 0.1, 0.21, 0.19);
  sh.quadraticCurveTo(0.29, 0.0, 0.21, -0.19); sh.quadraticCurveTo(0.17, -0.1, 0.1, -0.075); sh.lineTo(0.03, -0.06); sh.closePath();
  _axeBit = new THREE.ExtrudeGeometry(sh, { depth: 0.036, bevelEnabled: false, curveSegments: 6 }); _axeBit.translate(0, 0, -0.018);
  return _axeBit;
}
/** The honed strip along the curved edge of a blade (slightly proud of it, so it catches the light). */
function axeEdgeGeo() {
  if (_axeEdge) return _axeEdge;
  const sh = new THREE.Shape();
  sh.moveTo(0.205, 0.19); sh.quadraticCurveTo(0.285, 0.0, 0.205, -0.19); sh.lineTo(0.19, -0.175); sh.quadraticCurveTo(0.262, 0.0, 0.19, 0.175); sh.closePath();
  _axeEdge = new THREE.ExtrudeGeometry(sh, { depth: 0.042, bevelEnabled: false, curveSegments: 6 }); _axeEdge.translate(0, 0, -0.021);
  return _axeEdge;
}
/** Which attack animation a melee weapon uses: stab (daggers, spears), crush (maces, hammers), smash (two-handers, battleaxes), punch (no weapon), slash (swords, scimitars, axes). */
export function meleeAnimFor(d) {
  if (!d || !d.id || !d.icon) return 'punch';
  const v = d.icon.variant, sh = d.icon.shape;
  if (v === 'dagger' || v === 'spear' || sh === 'harpoon') return 'stab';
  if (v === 'mace' || v === 'warhammer' || sh === 'hammer') return 'crush';
  if (v === 'great' || v === 'battleaxe' || d.twoHanded) return 'smash';
  return 'slash';
}
/** Burying bones: a little hole is scraped, the bones laid in, the earth patted down into a mound, then a glimmer of prayer. */
Bus.on('buryFx', (big) => {
  const p = G.player; if (!p || !p.model) return;
  const r = p.model.root, a = r.rotation.y, x = r.position.x + Math.sin(a) * 0.75, z = r.position.z + Math.cos(a) * 0.75, y = groundY(x, z);
  const g = new THREE.Group(); g.position.set(x, y, z); G.scene.add(g);
  const hole = new THREE.Mesh(new THREE.CircleGeometry(0.32, 10), new THREE.MeshBasicMaterial({ color: 0x2a1a0e })); hole.rotation.x = -Math.PI / 2; hole.position.y = 0.02; g.add(hole);
  const bone = new THREE.Group(); bone.add(M(boxGeo(0.42, 0.06, 0.07), mat('#ece4cc'), 0, 0.05, 0)); bone.add(M(sphGeo(0.05, 5, 4), mat('#ece4cc'), 0.21, 0.05, 0)); bone.add(M(sphGeo(0.05, 5, 4), mat('#ece4cc'), -0.21, 0.05, 0));
  if (big) bone.scale.setScalar(1.4); bone.visible = false; g.add(bone);
  const mound = M(sphGeo(0.36, 8, 5), mat('#5a3e22'), 0, 0, 0); mound.scale.set(1, 0.001, 0.85); g.add(mound);
  let t = 0;
  const tick = () => {
    t += 0.05;
    if (t > 0.85 && t < 1.15) bone.visible = true;
    if (t >= 1.15) { bone.visible = false; hole.visible = false; mound.scale.y = Math.min(0.35, (t - 1.15) * 1.2); }
    if (t > 1.5 && !g.userData.glow && G.fx) { g.userData.glow = true; G.fx.burst(x, y + 0.3, z, { count: 14, color: 0xffe590, speed: 0.6, up: 2.6, life: 1.2, size: 0.12, gravity: -0.6 }); }
    if (t > 6) { mound.scale.multiplyScalar(0.92); }
    if (t > 8) { G.scene.remove(g); return; }
    setTimeout(tick, 50);
  };
  tick();
});
export function playOneShot(model, name, dur) {
  model.oneShot = { name, t: 0, dur: dur || ONE_SHOT_DUR[name] || 0.6 };
}

const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const easeIn = (t) => Math.pow(clamp(t, 0, 1), 3);
const lerpN = (a, b, t) => a + (b - a) * t;
/** Chips / sparks where a tool meets its target (once per swing). */
function impactFx(m, kind) {
  if (!G.fx || !m.root) return;
  const r = m.root, a = r.rotation.y, sc = r.scale.y || 1;
  const x = r.position.x + Math.sin(a) * 1.0 * sc, z = r.position.z + Math.cos(a) * 1.0 * sc, y = r.position.y + 1.1 * sc;
  if (kind === 'wood') {
    G.fx.burst(x, y, z, { count: 5, color: 0xb98a52, speed: 1.8, up: 1.6, life: 0.5, size: 0.14, gravity: 4 });
    // the tree shudders and drops a few leaves with every blow
    const tr = G.world && G.world.trees && G.world.trees.find((t) => !t.removed && !t.depleted && Math.abs(t.pos.x - x) < 2.4 && Math.abs(t.pos.z - z) < 2.4);
    if (tr) { tr.shake = 0.45; G.fx.burst(tr.pos.x, tr.pos.y + 3.2 * (tr.group.scale.y || 1), tr.pos.z, { count: 4, color: 0x3f8a2a, speed: 1.2, up: 0.4, life: 1.4, size: 0.16, gravity: 1.2 }); }
  }
  else G.fx.burst(x, y - 0.4, z, { count: 7, color: 0xffd080, speed: 2.4, up: 1.6, life: 0.35, size: 0.1, gravity: 3 });
}
/** A short-lived bright arc that follows a weapon swing. */
function swingTrail(m, p0, p1, color) {
  if (!m.trail) {
    const g = new THREE.RingGeometry(0.85, 1.3, 20, 1, 0, 2.0);
    const t = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    t.position.set(0, 1.25, 0.55); t.visible = false; t.renderOrder = 6;
    m.root.add(t); m.trail = t;
  }
  const t = m.trail;
  if (p0 === null) { t.visible = false; return; }
  t.visible = true;
  t.material.opacity = 0.38 * (1 - p1) * Math.min(1, p0 * 8);
  t.rotation.x = -1.25;
  t.rotation.z = lerpN(-1.9, 1.0, p0);
  t.rotation.y = 0;
  t.position.set(0, 1.2, 0.7);
}

function dampRot(obj, x, y, z, k, dt) {
  obj.rotation.x = damp(obj.rotation.x, x, k, dt);
  obj.rotation.y = damp(obj.rotation.y, y, k, dt);
  obj.rotation.z = damp(obj.rotation.z, z, k, dt);
}

/**
 * Animate any model. anim: idle|walk|run|chop|mine|fish|cook|smith|death|float
 * speed: movement speed in units/sec (for walk cycle timing)
 */
export function animateModel(m, dt, anim, speed = 0) {
  m.t += dt;
  if (m.type === 'creature') return animateCreature(m, dt, anim, speed);
  const t = m.t;
  const snap = (G.settings.fx && G.settings.fx.snap === false) ? 1 : 1.8;   // classic snappy motion (less blending between poses)
  const k = 14 * snap;
  // Default pose targets
  let shL = [0, 0, 0.06], shR = [0, 0, -0.06], elL = [-0.15, 0, 0], elR = [-0.15, 0, 0];
  let hipL = [0, 0, 0], hipR = [0, 0, 0], knL = [0, 0, 0], knR = [0, 0, 0];
  let torsoY = 0, hipsX = 0, bodyY = 0, headX = 0, headY = 0, capeX = 0.08, bodyRotX = 0, hipsY = 0.92;

  if (anim === 'walk' || anim === 'run') {
    const run = anim === 'run';
    const a = run ? 0.95 : 0.7;
    // Advance the cycle by distance travelled: one full cycle = two strides of the legs
    const cycle = 4 * 0.88 * Math.sin(a) * (m.root.scale.y || 1);
    m.phase += dt * Math.max(0.8, speed) / cycle * Math.PI * 2;
    const s = Math.sin(m.phase), c = Math.cos(m.phase);
    // Legs: thigh swings, knee folds while the leg travels forward (swing phase) and
    // softens slightly at heel strike, so feet clear the ground and plant naturally.
    hipL = [-s * a, 0, 0.03]; hipR = [s * a, 0, -0.03];
    const fold = run ? 1.9 : 1.25;
    knL = [0.08 + Math.max(0, c) * a * fold + Math.max(0, -s) * 0.12, 0, 0];
    knR = [0.08 + Math.max(0, -c) * a * fold + Math.max(0, s) * 0.12, 0, 0];
    // Arms swing opposite the legs, elbows bend more on the forward swing
    const arm = run ? 0.95 : 0.6;
    shL = [s * arm, 0, 0.1]; shR = [-s * arm, 0, -0.1];
    elL = [-(run ? 1.1 : 0.25) - Math.max(0, -s) * 0.35, 0, 0];
    elR = [-(run ? 1.1 : 0.25) - Math.max(0, s) * 0.35, 0, 0];
    // Body: dips at each footfall, rises mid-stride; hips twist with the legs,
    // torso counter-twists, head stays steady looking ahead.
    bodyY = (1 - Math.abs(s)) * (run ? 0.08 : 0.035);
    hipsY = 0.92 - Math.abs(s) * (run ? 0.03 : 0.015);
    hipsX = run ? 0.2 : 0.05;
    capeX = (run ? 0.75 : 0.35) + Math.abs(c) * 0.08;
    torsoY = -s * (run ? 0.12 : 0.09);
    headY = s * (run ? 0.08 : 0.06);
    headX = run ? -0.12 : -0.03;
    m.hips.rotation.z = damp(m.hips.rotation.z, c * (run ? 0.05 : 0.04), 14, dt);
  } else if (anim === 'chop') {
    // windup (slow overhead raise) -> fast strike -> impact -> recover
    const per = 1.1, p = (t % per) / per;
    const wind = p < 0.5 ? easeOut(p / 0.5) : p < 0.62 ? 1 - easeIn((p - 0.5) / 0.12) : p < 0.72 ? 0 : 0;
    const rec = p >= 0.72 ? easeOut((p - 0.72) / 0.28) : 0;
    const up = p < 0.5 ? wind : p < 0.62 ? 1 - easeIn((p - 0.5) / 0.12) : 0;
    const hit = p >= 0.62 && p < 0.78 ? 1 - (p - 0.62) / 0.16 : 0;
    const raise = p >= 0.72 ? rec * 0.0 + 0 : up;
    const sh = -0.5 - raise * 2.2 + hit * 0.25 + (p >= 0.72 ? -(rec) * 0.5 : 0);
    shR = [sh, 0, -0.35 + raise * 0.15]; elR = [-0.5 - raise * 0.6 + hit * 0.3, 0, 0];
    shL = [sh * 0.95 - 0.1, 0, 0.55 - raise * 0.2]; elL = [-0.9 + raise * 0.3, 0, 0];
    torsoY = lerpN(0.45, -0.1, easeOut(p < 0.5 ? p / 0.5 : 1)) * (p < 0.62 ? 1 : 1 - hit * 0.4) - 0.3 + hit * 0.25;
    hipsX = 0.1 + raise * -0.12 + hit * 0.42;
    hipL = [-0.3, 0, 0.1]; knL = [0.3 + hit * 0.1, 0, 0]; hipR = [0.18, 0, -0.1]; knR = [0.2, 0, 0];
    headX = hit * 0.25; hipsY = 0.9 - hit * 0.03;
    if (p >= 0.6 && !m._hitDone) { m._hitDone = true; impactFx(m, 'wood'); }
    if (p < 0.3) m._hitDone = false;
  } else if (anim === 'mine' || anim === 'smith') {
    const smith = anim === 'smith';
    const per = smith ? 0.8 : 1.25, p = (t % per) / per;
    const up = p < 0.55 ? easeOut(p / 0.55) : p < 0.68 ? 1 - easeIn((p - 0.55) / 0.13) : 0;
    const hit = p >= 0.66 && p < 0.84 ? 1 - (p - 0.66) / 0.18 : 0;
    shR = [-0.6 - up * 2.1 + hit * 0.3, 0, -0.15]; elR = [-0.5 - up * 0.5 + hit * 0.4, 0, 0];
    shL = smith ? [-0.8 + hit * 0.1, 0, 0.15] : [-0.7 - up * 1.9 + hit * 0.3, 0, 0.2];
    elL = smith ? [-0.7, 0, 0] : [-0.5 - up * 0.4, 0, 0];
    hipsX = 0.14 + hit * 0.34 - up * 0.1;
    torsoY = -0.1 + up * 0.12 - hit * 0.12;
    knL = [0.3, 0, 0]; knR = [0.3, 0, 0]; hipL = [-0.3, 0, 0.1]; hipR = [-0.15, 0, -0.1];
    hipsY = 0.88 - hit * 0.03; headX = hit * 0.2;
    if (p >= 0.65 && !m._hitDone) { m._hitDone = true; impactFx(m, 'spark'); if (!smith && G.player && m === G.player.model) Audio.mine(); }   // a clink on every pickaxe strike
    if (p < 0.3) m._hitDone = false;
  } else if (anim === 'fish') {
    // cast out -> let the net/line drift -> small tugs -> haul it in, then repeat
    const per = 4.2, p = (t % per) / per;
    const back = p < 0.12 ? easeOut(p / 0.12) : p < 0.2 ? 1 : 0;                           // wind the arms back
    const cast = p >= 0.12 && p < 0.26 ? easeOut((p - 0.12) / 0.14) : p >= 0.26 && p < 0.8 ? 1 : 0;   // throw forward and hold low over the water
    const haul = p >= 0.8 ? easeOut((p - 0.8) / 0.15) * (p < 0.95 ? 1 : 1 - (p - 0.95) / 0.05) : 0; // lift it up and in
    const tug = p >= 0.4 && p < 0.8 ? Math.max(0, Math.sin(t * 7)) * 0.06 * (Math.sin(t * 1.3) > 0.2 ? 1 : 0.3) : 0;
    const sway = Math.sin(t * 1.6) * 0.04;
    shR = [-0.5 + back * 0.9 - cast * 0.9 - haul * 1.1 + tug, 0, -0.25 + back * 0.1];
    elR = [-0.5 + back * 0.4 - cast * 0.2 - haul * 0.5, 0, 0];
    shL = [-0.45 + back * 0.8 - cast * 0.95 - haul * 1.0 + sway, 0, 0.3 - back * 0.1];
    elL = [-0.45 + back * 0.4 - haul * 0.5, 0, 0];
    hipsX = 0.1 - back * 0.1 + cast * 0.18 - haul * 0.12;
    torsoY = (cast ? -0.1 : 0) + Math.sin(t * 0.9) * 0.04;
    headX = cast * 0.2 - haul * 0.1; hipsY = 0.9 - cast * 0.02;
    hipL = [-0.2, 0, 0.1]; hipR = [0.15, 0, -0.1]; knL = [0.2, 0, 0]; knR = [0.1, 0, 0];
  } else if (anim === 'balance') {
    // careful small steps along a log or rope, arms held out to the sides and wobbling
    const ph = t * 4.2, s = Math.sin(ph), wob = Math.sin(t * 2.3) * 0.18;
    hipL = [-s * 0.32, 0, 0.02]; hipR = [s * 0.32, 0, -0.02]; knL = [0.15 + Math.max(0, Math.cos(ph)) * 0.4, 0, 0]; knR = [0.15 + Math.max(0, -Math.cos(ph)) * 0.4, 0, 0];
    shL = [0, 0, 1.35 + wob]; shR = [0, 0, -1.35 + wob]; elL = [-0.1, 0, 0]; elR = [-0.1, 0, 0];
    m.hips.rotation.z = damp(m.hips.rotation.z, wob * 0.35, 10, dt); headX = 0.25; hipsY = 0.9;
  } else if (anim === 'climb') {
    // hand over hand: one arm reaches up while the other pulls, knees come up in turn
    const ph = t * 5, s = Math.sin(ph);
    shL = [-2.6 - s * 0.45, 0, 0.25]; shR = [-2.6 + s * 0.45, 0, -0.25]; elL = [-0.3 - Math.max(0, s) * 0.8, 0, 0]; elR = [-0.3 - Math.max(0, -s) * 0.8, 0, 0];
    hipL = [-0.6 - Math.max(0, s) * 0.6, 0, 0.05]; hipR = [-0.6 - Math.max(0, -s) * 0.6, 0, -0.05]; knL = [0.9 + Math.max(0, s) * 0.5, 0, 0]; knR = [0.9 + Math.max(0, -s) * 0.5, 0, 0];
    headX = -0.35; hipsX = -0.05;
  } else if (anim === 'vault') {
    // a crouch, both hands on the wall, legs swung over together
    const p = (t % 1.3) / 1.3, up = Math.sin(Math.min(1, p) * Math.PI);
    shL = [-1.4 + up * 0.4, 0, 0.3]; shR = [-1.4 + up * 0.4, 0, -0.3]; elL = [-0.2, 0, 0]; elR = [-0.2, 0, 0];
    hipL = [-1.2 * up, 0, 0.25]; hipR = [-1.2 * up, 0, -0.25]; knL = [1.3 * up, 0, 0]; knR = [1.3 * up, 0, 0];
    hipsX = 0.35 * up; headX = 0.2;
  } else if (anim === 'crawl') {
    // on hands and knees through the pipe
    const ph = t * 6, s = Math.sin(ph);
    bodyRotX = 1.15; hipsY = 0.5;
    shL = [-1.5 + s * 0.4, 0, 0.1]; shR = [-1.5 - s * 0.4, 0, -0.1]; elL = [0, 0, 0]; elR = [0, 0, 0];
    hipL = [-1.3 - s * 0.3, 0, 0.05]; hipR = [-1.3 + s * 0.3, 0, -0.05]; knL = [1.6, 0, 0]; knR = [1.6, 0, 0]; headX = -0.9;
  } else if (anim === 'cook') {
    // lean over the fire, turn the food with one hand, flip it now and then
    const per = 1.5, p = (t % per) / per;
    const turn = Math.sin(p * Math.PI * 2) * 0.25;
    const flip = p > 0.72 && p < 0.92 ? Math.sin((p - 0.72) / 0.2 * Math.PI) : 0;
    shR = [-1.05 - flip * 0.7, turn * 0.8, -0.25]; elR = [-0.75 - flip * 0.4, 0, 0];
    shL = [-0.75, -0.1, 0.35]; elL = [-0.85 + Math.sin(p * Math.PI * 4) * 0.08, 0, 0];
    hipsX = 0.28 + flip * 0.06; knL = [0.4, 0, 0]; knR = [0.4, 0, 0]; hipL = [-0.35, 0, 0]; hipR = [-0.3, 0, 0];
    hipsY = 0.83; headX = 0.28 + Math.sin(t * 0.8) * 0.05; torsoY = turn * 0.25;
  } else if (anim === 'float') {
    bodyY = 0.25 + Math.sin(t * 1.5) * 0.12;
    shL = [-0.3, 0, 0.4]; shR = [-0.3, 0, -0.4];
  } else if (anim === 'death') {
    bodyRotX = -Math.PI / 2;
    bodyY = 0.25;
    shL = [-1.2, 0, 0.6]; shR = [-1.2, 0, -0.6];
  } else {
    // idle breathing
    const br = Math.sin(t * 1.8);
    shL = [0.04 * br, 0, 0.07]; shR = [-0.04 * br, 0, -0.07];
    headX = Math.sin(t * 0.5) * 0.03; headY = Math.sin(t * 0.37) * 0.15;
    m.torso.scale.y = 1 + br * 0.015;
    m.hips.rotation.z = damp(m.hips.rotation.z, Math.sin(t * 0.55) * 0.025, 4, dt);   // slow weight shift
    torsoY = Math.sin(t * 0.37 + 1) * 0.05;
    hipL = [Math.max(0, Math.sin(t * 0.55)) * 0.05, 0, 0.02]; hipR = [Math.max(0, -Math.sin(t * 0.55)) * 0.05, 0, -0.02];
    headY += Math.sin(t * 0.9) > 0.97 ? 0.35 : 0;                                    // an occasional glance
  }

  // A staff is carried like a staff: planted beside you in a bent right arm, the left arm free to swing
  const hs = m.held && m.held.R && m.held.R.userData && m.held.R.userData.kind === 'staff' ? m.held.R : null;
  if (hs) {
    const wal = anim === 'walk' || anim === 'run', br = Math.sin(t * 1.8);
    const sw = anim === 'run' ? 0.38 : 0.24;                                         // the staff arm swings with the stride, more when running
    if (wal) { shR = [-0.3 + Math.sin(m.phase) * sw, 0, -0.16 - Math.abs(Math.sin(m.phase)) * 0.05]; elR = [-0.55 - (anim === 'run' ? 0.25 : 0.1) - Math.max(0, Math.sin(m.phase)) * 0.15, 0, 0]; }
    else if (anim === 'idle') { shR = [-0.3 + br * 0.02, 0, -0.16]; elR = [-0.55, 0, 0]; }
    if (hs.userData.orb) { const pulse = 1 + Math.sin(t * 3.2) * 0.12; hs.userData.orb.scale.setScalar(pulse); hs.userData.halo.scale.setScalar(1 + Math.sin(t * 3.2 + 1) * 0.2); }
  }

  // A bow is carried at the side, low and relaxed, the arm swinging gently; the string hand stays near the hip
  { const hb0 = m.held && m.held.L;
    if (hb0 && hb0.userData.kind === 'bow' && !m.oneShot && (anim === 'idle' || anim === 'walk' || anim === 'run')) {
      const wal = anim !== 'idle', sw = wal ? Math.sin(m.phase) * (anim === 'run' ? 0.3 : 0.18) : Math.sin(t * 1.8) * 0.02;
      shL = [-0.55 + sw * 0.5, 0.12, 0.1]; elL = [-1.0 - (wal ? Math.max(0, -Math.sin(m.phase)) * 0.1 : 0), 0, 0];   // elbow bent, the hand held out in front at the waist, gripping the bow
    } }

  // One-shot overrides
  if (m.oneShot) {
    const os = m.oneShot;
    os.t += dt;
    const p = clamp(os.t / os.dur, 0, 1);
    const swing = p < 0.45 ? p / 0.45 : 1 - (p - 0.45) / 0.55;
    switch (os.name) {
      case 'slash': {
        // A proper cut: the sword is drawn back and up over the shoulder, then whipped down and across the body, and recovered.
        const wind = easeOut(p / 0.28), cut = easeOut((p - 0.28) / 0.2), rec = easeOut((p - 0.55) / 0.45);
        if (p < 0.28) { shR = [lerpN(-0.7, -2.2, wind), lerpN(0, -0.55, wind), lerpN(-0.2, -0.45, wind)]; elR = [-0.5 - wind * 0.5, 0, 0]; }
        else if (p < 0.48) { shR = [lerpN(-2.2, -0.65, cut), lerpN(-0.55, 0.85, cut), lerpN(-0.45, -0.1, cut)]; elR = [lerpN(-1.0, -0.12, cut), 0, 0]; }
        else { shR = [lerpN(-0.65, -0.6, rec), lerpN(0.85, 0, rec), -0.15]; elR = [lerpN(-0.12, -0.4, rec), 0, 0]; }
        shL = [-0.5 + (p < 0.28 ? -wind * 0.25 : cut * 0.3), 0, 0.5];
        torsoY = p < 0.28 ? lerpN(0, -0.75, wind) : p < 0.48 ? lerpN(-0.75, 0.9, cut) : lerpN(0.9, 0, rec);
        hipsX = p < 0.28 ? -0.08 * wind : p < 0.48 ? lerpN(-0.08, 0.3, cut) : lerpN(0.3, 0.05, rec);
        hipL = [p < 0.28 ? 0.2 * wind : -0.5 * cut * (1 - rec), 0, 0.05]; knL = [0.15 + cut * 0.4 * (1 - rec), 0, 0];
        hipR = [p < 0.28 ? -0.25 * wind : 0.25 * (1 - rec), 0, -0.05]; knR = [0.1, 0, 0];
        headY = p < 0.28 ? -0.2 * wind : lerpN(-0.2, 0.3, cut) * (1 - rec);
        swingTrail(m, p >= 0.28 && p < 0.52 ? (p - 0.28) / 0.24 : null, (p - 0.28) / 0.24, 0xcfe8ff);
        break;
      }
      case 'shoot': {
        // an archer's stance: turn side-on, bow arm straight out at the target, nock and draw to the cheek, hold, loose with a recoil
        const aim = easeOut(p / 0.2), draw = p < 0.2 ? 0 : easeOut((p - 0.2) / 0.4), rel = p >= 0.62 ? easeOut((p - 0.62) / 0.25) : 0, back = 1 - rel;
        const loosed = p >= 0.62;
        torsoY = -0.75 * aim * (loosed ? 1 - rel * 0.3 : 1);
        shL = [-1.5 * aim - (loosed ? 0.06 * back : 0), 0.7 * aim, 0.05]; elL = [-0.05 * aim, 0, 0];                   // bow arm: straight, a hair high, toward the target
        shR = [-1.35 * aim, 0.75 * aim - draw * 0.5 * (loosed ? back : 1) - rel * 0.35, -0.2 + rel * 0.3];           // string arm: elbow comes back and out
        elR = [-0.3 - draw * 2.0 * (loosed ? back : 1) - (loosed ? 0 : 0), 0, 0];
        hipsX = -0.04 - draw * 0.05 * (loosed ? back : 1) + (loosed ? 0.08 * back : 0); hipsY = 0.9;
        hipL = [-0.28 * aim, 0, 0.14 * aim]; hipR = [0.28 * aim, 0, -0.14 * aim]; knL = [0.08, 0, 0]; knR = [0.16, 0, 0];   // a braced stance
        headY = 0.6 * aim; headX = -0.04;                                                                                 // eyes down the arrow
        break;
      }
      case 'cast': {
        // channel: staff & free hand rise and circle, then a forward thrust as the spell is released
        const ch = easeOut(p / 0.5), thr = p >= 0.55 ? easeOut((p - 0.55) / 0.2) * (1 - easeOut((p - 0.8) / 0.2)) : 0;
        const circ = Math.sin(os.t * 10) * 0.12 * (p < 0.55 ? 1 : 0);
        const stf = m.held && m.held.R && m.held.R.userData.kind === 'staff';   // with a staff: raise it in front of you and thrust it at the target, not over your head
        shR = stf ? [-0.5 - ch * 0.75 - thr * 0.35 + circ, 0, -0.2] : [-0.7 - ch * 1.5 + thr * 1.0 + circ, 0, -0.25 + circ * 0.5]; elR = stf ? [-0.7 + thr * 0.5, 0, 0] : [-0.4 - ch * 0.2 + thr * 0.3, 0, 0];
        shL = [-0.6 - ch * 1.3 + thr * 0.9 - circ, 0, 0.4 - circ * 0.4]; elL = [-0.5, 0, 0];
        torsoY = -0.1; hipsX = -0.12 * ch + thr * 0.3;
        headX = -0.25 * ch + thr * 0.2; hipL = [-0.15, 0, 0.1]; hipR = [0.15, 0, -0.1];
        if (G.fx && p < 0.55 && Math.random() < 0.5) { const r = m.root, a = r.rotation.y; G.fx.burst(r.position.x + Math.sin(a) * 0.5, r.position.y + 1.9 * (r.scale.y || 1), r.position.z + Math.cos(a) * 0.5, { count: 1, color: 0x9ad0ff, speed: 0.5, up: 0.6, life: 0.4, size: 0.12, gravity: -0.3 }); }
        break;
      }
      case 'eat': {
        // hand to mouth twice, a little head tilt while chewing
        const bite = Math.abs(Math.sin(p * Math.PI * 2)) * (p < 0.9 ? 1 : (1 - p) / 0.1);
        shR = [-1.9 * bite - 0.3, 0.2 * bite, -0.25]; elR = [-2.1 * bite - 0.3, 0, 0];
        shL = [-0.5, 0, 0.3]; elL = [-0.6, 0, 0];
        headX = -0.18 * bite; headY = Math.sin(os.t * 14) * 0.04 * bite; hipsX = 0.04;
        break;
      }
      case 'stab': {
        // daggers and spears: pull the hand back to the ribs (point still on the target), then drive it straight out on a lunge, and recover
        const ch = p < 0.3 ? easeOut(p / 0.3) : 0, th = p >= 0.3 && p < 0.46 ? easeOut((p - 0.3) / 0.16) : 0, rec = p >= 0.46 ? easeOut((p - 0.46) / 0.54) : 0;
        const out = p < 0.3 ? 0 : p < 0.46 ? th : 1 - rec, cock = p < 0.3 ? ch : p < 0.46 ? 1 - th : 0;
        shR = [lerpN(-0.6, -0.15, cock) - out * 0.95, -0.1 * cock, -0.2 + 0.12 * out]; elR = [-0.6 - cock * 1.3 + out * 0.55, 0, 0];
        shL = [-0.5 + 0.35 * cock - 0.2 * out, 0, 0.4]; elL = [-0.8, 0, 0];
        torsoY = -0.45 * cock + 0.35 * out; hipsX = -0.06 * cock + 0.3 * out;
        hipL = [-0.55 * out, 0, 0.06]; knL = [0.1 + 0.45 * out, 0, 0]; hipR = [0.4 * out + 0.1 * cock, 0, -0.06]; knR = [0.12, 0, 0];
        headX = 0.12 * out; headY = 0.15 * cock - 0.2 * out;
        swingTrail(m, null);
        break;
      }
      case 'crush': {
        // maces and hammers: the head is swung back behind the shoulder, then brought over the top and down onto the target
        const up = p < 0.38 ? easeOut(p / 0.38) : 0, hit = p >= 0.38 && p < 0.54 ? easeIn((p - 0.38) / 0.16) : 0, rec = p >= 0.54 ? easeOut((p - 0.54) / 0.46) : 0;
        if (p < 0.38) { shR = [lerpN(-0.6, -2.75, up), -0.2 * up, lerpN(-0.2, -0.3, up)]; elR = [lerpN(-0.4, -1.3, up), 0, 0]; }
        else if (p < 0.54) { shR = [lerpN(-2.75, -0.95, hit), -0.2 * (1 - hit), -0.3 + 0.12 * hit]; elR = [lerpN(-1.3, -0.1, hit), 0, 0]; }
        else { shR = [lerpN(-0.95, -0.6, rec), 0, -0.18]; elR = [lerpN(-0.1, -0.4, rec), 0, 0]; }
        const dn = p < 0.38 ? 0 : p < 0.54 ? hit : 1 - rec;
        shL = [-0.35 - 0.3 * up + 0.2 * dn, 0, 0.5]; elL = [-0.6, 0, 0];
        torsoY = -0.35 * up + 0.3 * dn; hipsX = -0.14 * up + 0.4 * dn; hipsY = 0.92 - 0.07 * dn;
        hipL = [-0.35 * dn, 0, 0.08]; knL = [0.1 + 0.4 * dn, 0, 0]; hipR = [0.2 * dn, 0, -0.08]; knR = [0.1 + 0.25 * dn, 0, 0];
        headX = -0.1 * up + 0.25 * dn;
        swingTrail(m, null);
        break;
      }
      case 'smash': {
        // two-handed swords and battleaxes: both hands on the grip, raised high behind the head, then a heavy chop straight down
        const wind = p < 0.4 ? easeOut(p / 0.4) : 0, cut = p >= 0.4 && p < 0.58 ? easeIn((p - 0.4) / 0.18) : 0, rec = p >= 0.58 ? easeOut((p - 0.58) / 0.42) : 0;
        const dn = p < 0.4 ? 0 : p < 0.58 ? cut : 1 - rec;
        if (p < 0.4) { shR = [lerpN(-0.7, -2.7, wind), -0.25 * wind, lerpN(-0.25, -0.05, wind)]; elR = [lerpN(-0.6, -0.7, wind), 0, 0];
                       shL = [lerpN(-0.7, -2.7, wind), 0.3 * wind, lerpN(0.35, 0.12, wind)]; elL = [lerpN(-0.8, -0.75, wind), 0, 0]; }
        else if (p < 0.58) { shR = [lerpN(-2.7, -0.8, cut), lerpN(-0.25, -0.1, cut), -0.05]; elR = [lerpN(-0.7, -0.1, cut), 0, 0];
                             shL = [lerpN(-2.7, -0.85, cut), lerpN(0.3, 0.45, cut), 0.12]; elL = [lerpN(-0.75, -0.15, cut), 0, 0]; }
        else { shR = [lerpN(-0.8, -0.65, rec), -0.1 * (1 - rec), lerpN(-0.05, -0.2, rec)]; elR = [lerpN(-0.1, -0.5, rec), 0, 0];
               shL = [lerpN(-0.85, -0.6, rec), 0.45 * (1 - rec), lerpN(0.12, 0.35, rec)]; elL = [lerpN(-0.15, -0.7, rec), 0, 0]; }
        torsoY = -0.2 * wind - 0.2 * dn; hipsX = -0.16 * wind + 0.5 * dn; hipsY = 0.92 - 0.1 * dn;
        hipL = [0.1 * wind - 0.55 * dn, 0, 0.12]; knL = [0.1 + 0.6 * dn, 0, 0]; hipR = [0.35 * dn, 0, -0.12]; knR = [0.1 + 0.3 * dn, 0, 0];
        headX = -0.2 * wind + 0.3 * dn;
        swingTrail(m, p >= 0.4 && p < 0.62 ? (p - 0.4) / 0.22 : null, (p - 0.4) / 0.22, 0xffe0b0);
        break;
      }
      case 'punch': {
        // bare fists: hands up in a guard, a snapping left jab, then a right cross thrown with the hips
        const jab = p < 0.14 ? easeOut(p / 0.14) : p < 0.22 ? 1 : p < 0.36 ? 1 - easeOut((p - 0.22) / 0.14) : 0;
        const crs = p < 0.42 ? 0 : p < 0.56 ? easeOut((p - 0.42) / 0.14) : p < 0.64 ? 1 : p < 0.82 ? 1 - easeOut((p - 0.64) / 0.18) : 0;
        shL = [lerpN(-0.85, -1.55, jab), 0.25 * jab, lerpN(0.35, 0.05, jab)]; elL = [lerpN(-2.0, -0.08, jab), 0, 0];
        shR = [lerpN(-0.85, -1.55, crs), 0.4 * crs, lerpN(-0.35, -0.02, crs)]; elR = [lerpN(-2.0, -0.08, crs), 0, 0];
        torsoY = 0.3 * jab - 0.6 * crs; hipsY = 0.9; hipsX = 0.08 + 0.12 * crs;
        hipL = [-0.3, 0, 0.1]; knL = [0.25, 0, 0]; hipR = [0.15, 0, -0.1]; knR = [0.3 + 0.15 * crs, 0, 0];
        headX = 0.12; headY = -0.15 * jab + 0.3 * crs;
        break;
      }
      case 'bury': {
        // kneel on one knee, scrape a hole with the hand, lay the bones in, pat the earth down, stand
        const down = Math.min(1, p / 0.18) * (p < 0.86 ? 1 : 1 - (p - 0.86) / 0.14);
        const dig = p > 0.18 && p < 0.5 ? Math.sin((p - 0.18) / 0.32 * Math.PI * 4) : 0, place = p >= 0.5 && p < 0.66 ? Math.sin((p - 0.5) / 0.16 * Math.PI) : 0, pat = p >= 0.66 && p < 0.86 ? Math.abs(Math.sin((p - 0.66) / 0.2 * Math.PI * 3)) : 0;
        hipsY = 0.92 - 0.44 * down; hipsX = 0.18 * down;
        hipL = [-1.55 * down, 0, 0.06]; knL = [1.5 * down, 0, 0];            // front foot flat, thigh level
        hipR = [-0.18 * down, 0, -0.06]; knR = [1.6 * down, 0, 0];           // back knee on the ground, shin flat behind
        shR = [-1.0 * down - 0.25 * dig + 0.25 * pat, 0, -0.15]; elR = [-0.45 - 0.35 * Math.abs(dig) - 0.3 * pat, 0, 0];
        shL = [-0.9 * down - 0.4 * place, 0, 0.25]; elL = [-0.5 - 0.5 * place, 0, 0];
        headX = 0.45 * down;
        if (m.root && G.fx && dig > 0.9 && !m._digFx) { m._digFx = true; const r = m.root, a = r.rotation.y; G.fx.burst(r.position.x + Math.sin(a) * 0.7, r.position.y + 0.15, r.position.z + Math.cos(a) * 0.7, { count: 6, color: 0x6a4a2a, speed: 1.6, up: 2.2, life: 0.6, size: 0.13, gravity: 6 }); }
        if (dig < 0.5) m._digFx = false;
        break;
      }
      case 'pickup':
        hipsX = 0.6 * swing; hipsY = 0.92 - 0.25 * swing;
        knL = [0.8 * swing, 0, 0]; knR = [0.8 * swing, 0, 0]; hipL = [-0.7 * swing, 0, 0]; hipR = [-0.7 * swing, 0, 0];
        shR = [-1.2 * swing, 0, 0]; elR = [-0.3, 0, 0];
        break;
      case 'teleport':
      case 'pray':
        shL = [-2.6, 0, 0.5 + Math.sin(os.t * 6) * 0.1]; shR = [-2.6, 0, -0.5 - Math.sin(os.t * 6) * 0.1];
        elL = [-0.2, 0, 0]; elR = [-0.2, 0, 0];
        headX = -0.3;
        break;
      case 'hit':
        hipsX = -0.15 * swing; headX = -0.2 * swing;
        break;
      case 'cook':
        shR = [-1.0, 0, -0.1]; elR = [-0.6, 0, 0]; hipsX = 0.3; hipsY = 0.84; knL = [0.4, 0, 0]; knR = [0.4, 0, 0]; hipL = [-0.35, 0, 0]; hipR = [-0.35, 0, 0];
        break;
      case 'smith':
        shR = [-0.4 - swing * 2, 0, 0]; elR = [-0.4, 0, 0];
        break;
      default: break;
    }
    if (os.t >= os.dur) m.oneShot = null;
  }

  // Aim the weapon, not just the arm: a thrust points the blade at the target, a wind-up holds it up over the shoulder
  { const hw = m.held && m.held.R;
    if (hw && hw.userData.baseX !== undefined && hw.userData.kind !== 'staff') {
      let aim = null; const os = m.oneShot, q = os ? clamp(os.t / os.dur, 0, 1) : 0;
      if (os && os.name === 'stab') aim = 0.02;   // the point stays on the target through the whole thrust
      else if (os && os.name === 'slash') aim = q < 0.28 ? lerpN(-1.2, -2.25, easeOut(q / 0.28)) : q < 0.48 ? lerpN(-2.25, 0.35, easeOut((q - 0.28) / 0.2)) : lerpN(0.35, -1.15, easeOut((q - 0.48) / 0.52));   // blade back over the shoulder, then whipped down through the target
      else if (os && os.name === 'smash') aim = q < 0.4 ? lerpN(-1.3, -2.5, easeOut(q / 0.4)) : q < 0.58 ? lerpN(-2.5, 0.4, easeIn((q - 0.4) / 0.18)) : lerpN(0.4, -1.15, easeOut((q - 0.58) / 0.42));   // blade back behind the head, then chopped down in front
      else if (os && os.name === 'crush') aim = q < 0.38 ? lerpN(-1.0, -2.5, easeOut(q / 0.38)) : q < 0.54 ? lerpN(-2.5, 0.55, easeIn((q - 0.38) / 0.16)) : lerpN(0.55, -0.9, easeOut((q - 0.54) / 0.46));   // the mace head drops behind the shoulder, then comes over onto the target
      else if (!os && (anim === 'idle' || anim === 'walk' || anim === 'run') && hw.userData.blade) aim = -1.15;   // swords are carried blade-up, leaning a little forward (not sticking straight out)
      else if (!os && anim === 'chop') { const pc = (t % 1.1) / 1.1; aim = pc < 0.5 ? -1.7 : pc < 0.7 ? lerpN(-1.7, 0.15, (pc - 0.5) / 0.2) : lerpN(0.15, -0.6, (pc - 0.7) / 0.3); }   // the axe bit is raised behind, then driven into the trunk
      else if (!os && anim === 'mine') { const pc = (t % 1.25) / 1.25; aim = pc < 0.55 ? -1.9 : pc < 0.72 ? lerpN(-1.9, 0.75, (pc - 0.55) / 0.17) : lerpN(0.75, -0.6, (pc - 0.72) / 0.28); }   // the pick comes over the head and down into the rock
      const want = aim === null ? hw.userData.baseX : aim - (shR[0] + elR[0]);
      hw.rotation.x = damp(hw.rotation.x, want, 26, dt);
    }
    // a staff stays upright in the hand whatever the arm does (it used to tilt back through the forearm); when a spell is cast it is
    // raised, leaning forward, then pointed at the target as the spell flies
    if (hw && hw.userData.kind === 'staff') {
      const os = m.oneShot, q = os ? clamp(os.t / os.dur, 0, 1) : 0;
      const walking = !os && (anim === 'walk' || anim === 'run');
      // walking, the staff rocks forward and back with the stride like a walking staff (not frozen upright)
      const pitch = os && os.name === 'cast' ? (q < 0.55 ? -1.4 : -1.0) : -1.5 + (walking ? Math.sin(m.phase) * (anim === 'run' ? 0.3 : 0.2) : 0);
      hw.rotation.x = damp(hw.rotation.x, pitch + 1.42 - (shR[0] + elR[0]), walking ? 14 : 22, dt);
      hw.rotation.z = damp(hw.rotation.z, walking ? Math.sin(m.phase * 2) * 0.06 : 0, 10, dt);
    } }
  // the bow is held upright in the left hand: at your side when resting, out in front when shooting
  { const hb = m.held && m.held.L;
    if (hb && hb.userData.kind === 'bow') hb.rotation.x = damp(hb.rotation.x, -1.55 - (shL[0] + elL[0]), 22, dt);
    if (hb && hb.userData.setDraw) { const os = m.oneShot, q = os && os.name === 'shoot' ? os.t / os.dur : -1;   // the right hand draws the string back, the arrow nocked on it, then it snaps forward
      const k = q < 0.2 ? 0 : q < 0.6 ? easeOut((q - 0.2) / 0.4) : q < 0.62 ? 1 : Math.max(0, 1 - (q - 0.62) / 0.06); hb.userData.setDraw(k, q >= 0.12 && q < 0.62); } }
  if (m.trail && !(m.oneShot && ['slash', 'smash'].includes(m.oneShot.name))) m.trail.visible = false;
  const kk = (m.oneShot ? 34 : (anim === 'chop' || anim === 'mine' || anim === 'smith') ? 24 : 14) * snap;
  dampRot(m.armL.sh, shL[0], shL[1], shL[2], kk, dt);
  dampRot(m.armR.sh, shR[0], shR[1], shR[2], kk, dt);
  dampRot(m.armL.el, elL[0], elL[1], elL[2], kk, dt);
  dampRot(m.armR.el, elR[0], elR[1], elR[2], kk, dt);
  dampRot(m.legL.hip, hipL[0], hipL[1], hipL[2], kk, dt);
  dampRot(m.legR.hip, hipR[0], hipR[1], hipR[2], kk, dt);
  dampRot(m.legL.knee, knL[0], knL[1], knL[2], kk, dt);
  dampRot(m.legR.knee, knR[0], knR[1], knR[2], kk, dt);
  m.hips.rotation.x = damp(m.hips.rotation.x, hipsX, kk, dt);
  m.hips.rotation.y = damp(m.hips.rotation.y, torsoY, kk, dt);
  m.hips.position.y = damp(m.hips.position.y, hipsY, kk, dt);
  m.headG.rotation.x = damp(m.headG.rotation.x, headX, 8, dt);
  m.headG.rotation.y = damp(m.headG.rotation.y, headY, 8, dt);
  m.body.position.y = damp(m.body.position.y, bodyY, anim === 'walk' || anim === 'run' ? 30 : 10, dt);
  m.body.rotation.x = damp(m.body.rotation.x, bodyRotX, 6, dt);
  m.capeG.rotation.x = damp(m.capeG.rotation.x, capeX + Math.sin(t * 3) * 0.04, 6, dt);
}

function animateCreature(c, dt, anim, speed) {
  const t = c.t;
  let legA = 0, headX = 0, bodyY = 0, bodyRotX = 0, wing = 0, lunge = 0, sway = 0, jaw = 0, fang = 0, frontLeg = 0, tailX = null, neckX = 0;
  if (anim === 'walk' || anim === 'run') {
    const cyc = ({ chicken: 0.45, cow: 2.0, wolf: 1.9, scorpion: 0.9, drake: 2.4, sheep: 1.2 }[c.kind] || 1.5) * (c.root.scale.y || 1);
    c.phase += dt * Math.max(0.6, speed) / cyc * Math.PI * 2;
    legA = Math.sin(c.phase) * (c.kind === 'chicken' ? 0.7 : 0.45);
    bodyY = Math.abs(Math.sin(c.phase)) * 0.03;
    headX = Math.sin(c.phase * 2) * 0.1;
    sway = Math.sin(c.phase) * 0.06;                 // body rolls with the stride
    bodyRotX = Math.sin(c.phase * 2) * 0.03;
  } else if (anim === 'death') {
    bodyRotX = 0;
    c.body.rotation.z = damp(c.body.rotation.z, Math.PI / 2, 6, dt);
    bodyY = 0.1;
  } else {
    // idle: graze / peck occasionally
    const cyc = (t + c.root.id * 0.7) % 6;
    headX = cyc > 4 ? (c.kind === 'chicken' ? 0.9 : c.kind === 'sheep' ? 0.8 : 0.6) * Math.sin((cyc - 4) / 2 * Math.PI) : 0;   // grazing
    bodyY = Math.sin(t * 2 + c.root.id) * 0.012;      // breathing
  }
  if (c.oneShot) {
    c.oneShot.t += dt;
    const p = c.oneShot.t / c.oneShot.dur;
    if (c.oneShot.name === 'flap' || c.oneShot.name === 'hit') wing = Math.sin(p * Math.PI * 6) * 0.8;
    const nm = c.oneShot.name;
    if ((nm === 'slash' || nm === 'peck') && (c.kind === 'wolf' || c.kind === 'drake')) {
      // crouch with a snarl, spring forward with the jaws wide, snap them shut on the target, settle back
      const crouch = p < 0.35 ? easeOut(p / 0.35) : 0, spring = p >= 0.35 && p < 0.7 ? Math.sin((p - 0.35) / 0.35 * Math.PI) : 0;
      lunge = -0.18 * crouch + (c.kind === 'drake' ? 0.35 : 0.6) * spring; bodyY = -0.08 * crouch + 0.1 * spring; bodyRotX = 0.1 * crouch - 0.08 * spring;
      headX = -0.35 * crouch + 0.3 * spring; neckX = -0.3 * crouch + 0.45 * spring;
      jaw = p < 0.2 ? 0 : p < 0.45 ? 0.7 * easeOut((p - 0.2) / 0.25) : p < 0.52 ? 0.7 * (1 - (p - 0.45) / 0.07) : 0;
      if (c.kind === 'drake') wing = 0.6 * crouch + 0.4 * spring;
    } else if ((nm === 'slash' || nm === 'peck') && c.kind === 'scorpion' && c.fangs) {
      // the spider rears up on its back legs, front legs raised, then pounces and sinks its fangs in
      const rear = p < 0.4 ? easeOut(p / 0.4) : 0, pounce = p >= 0.4 && p < 0.75 ? Math.sin((p - 0.4) / 0.35 * Math.PI) : 0;
      bodyRotX = -0.4 * rear + 0.12 * pounce; bodyY = 0.08 * rear; lunge = -0.1 * rear + 0.65 * pounce;
      frontLeg = 0.9 * rear + 0.3 * pounce; fang = p < 0.4 ? -0.6 * rear : p < 0.55 ? lerpN(-0.6, 0.5, (p - 0.4) / 0.15) : 0.5 * (1 - (p - 0.55) / 0.45);
    } else if ((nm === 'slash' || nm === 'peck') && c.kind === 'scorpion') {
      // the scorpion cocks its tail back, then whips the sting over its head into the target, pincers snapping forward
      tailX = p < 0.35 ? lerpN(-0.55, -1.0, easeOut(p / 0.35)) : p < 0.5 ? lerpN(-1.0, 0.5, easeIn((p - 0.35) / 0.15)) : lerpN(0.5, -0.55, easeOut((p - 0.5) / 0.5));
      lunge = p >= 0.35 && p < 0.7 ? Math.sin((p - 0.35) / 0.35 * Math.PI) * 0.3 : 0; bodyRotX = 0.08 * (lunge > 0 ? 1 : 0);
      headX = p >= 0.3 && p < 0.6 ? -0.25 : 0;
    } else if (nm === 'slash' || nm === 'peck') {
      headX = Math.sin(p * Math.PI) * 1.0;
      lunge = (p < 0.4 ? -0.12 * (p / 0.4) : Math.sin(Math.min(1, (p - 0.4) / 0.35) * Math.PI) * 0.5);   // wind back, then lunge at the target
      bodyRotX = p > 0.35 && p < 0.75 ? 0.18 : 0;
    }
    if (nm === 'breath') {
      // rear back drawing breath (wings flared), then thrust the head forward with the jaws wide open while the fire pours out
      const rear = p < 0.3 ? easeOut(p / 0.3) : 0, blast = p >= 0.3 && p < 0.85 ? 1 : p >= 0.85 ? 1 - (p - 0.85) / 0.15 : 0;
      bodyRotX = -0.22 * rear + 0.06 * blast; lunge = -0.15 * rear + 0.15 * blast;
      headX = -0.5 * rear + 0.2 * blast + Math.sin(p * 40) * 0.03 * blast; neckX = -0.4 * rear + 0.35 * blast;
      jaw = 0.25 * rear + 0.85 * blast; wing = c.kind === 'drake' ? 1.6 * rear + 1.1 * blast * (p < 0.85 ? 1 : 1 - (p - 0.85) / 0.15) : 0;   // wings flared wide
    }
    if (c.oneShot.name === 'hit' || c.oneShot.name === 'flap') { lunge = -Math.sin(Math.min(1, p) * Math.PI) * 0.22; sway = Math.sin(p * Math.PI * 8) * 0.12; }
    if (c.oneShot.t >= c.oneShot.dur) c.oneShot = null;
  }
  if (c.kind === 'wisp') {
    c.body.position.y = Math.sin(t * 2.2) * 0.25;
    c.body.rotation.y += dt * 1.5;
    const pulse = 1 + Math.sin(t * 5) * 0.12;
    c.halo.scale.setScalar(pulse);
    if (anim === 'death') c.body.scale.setScalar(Math.max(0.01, c.body.scale.x - dt * 1.5)); else c.body.scale.setScalar(1);
    if (c.oneShot) { c.oneShot.t += dt; if (c.oneShot.t >= c.oneShot.dur) c.oneShot = null; }
    return;
  }
  if (c.tail) c.tail.rotation.x = tailX !== null ? damp(c.tail.rotation.x, tailX, 22, dt) : Math.sin(t * 2) * 0.15 + (c.kind === 'scorpion' ? -0.55 : 0) + (c.oneShot && c.kind !== 'drake' ? -0.3 : 0);
  if (c.tail && c.kind === 'drake') c.tail.rotation.y = Math.sin(t * 1.3) * 0.25;
  if (c.jaw) c.jaw.rotation.x = damp(c.jaw.rotation.x, jaw, 28, dt);
  if (c.neck) c.neck.rotation.x = damp(c.neck.rotation.x, neckX, 12, dt);
  if (c.fangs) for (const fg of c.fangs) fg.rotation.x = damp(fg.rotation.x, fang, 24, dt);
  c.legs.forEach((l, i) => {
    if (c.kind === 'scorpion') { l.rotation.y = damp(l.rotation.y, Math.sin(c.phase + i) * legA, 20, dt); return; }
    l.rotation.x = damp(l.rotation.x, (i % 2 === 0 ? 1 : -1) * legA * (i >= 2 ? -1 : 1), 20, dt);
  });
  if (c.fangs) for (const i of [6, 7]) { const l = c.legs[i]; if (l) l.rotation.z = damp(l.rotation.z, (i % 2 ? 1 : -1) * frontLeg, 20, dt); }   // front legs lift as it rears
  if (c.fleece) { const k = (c.shearedUntil || 0) > G.time ? 0.5 : 1; c.fleeceK = damp(c.fleeceK ?? 1, k, 3, dt); for (const f of c.fleece) { f.m.scale.set(f.s.x * c.fleeceK, f.s.y * c.fleeceK, f.s.z * c.fleeceK); f.m.position.y = 0.45 + (f.y - 0.45) * c.fleeceK; } }   // a shorn sheep is slim; the fleece grows back
  if (c.head) c.head.rotation.x = damp(c.head.rotation.x, headX, 10, dt);
  if (c.kind === 'drake') { if (anim === 'walk' || anim === 'run') wing += Math.sin(c.phase) * 0.08; else wing += Math.sin(t * 1.4) * 0.04; wing = -wing; }   // a drake's wings flare upward (and breathe with it at rest)
  if (c.wings) { c.wings[0].rotation.z = damp(c.wings[0].rotation.z, -wing, c.kind === 'drake' ? 10 : 30, dt); c.wings[1].rotation.z = damp(c.wings[1].rotation.z, wing, c.kind === 'drake' ? 10 : 30, dt); }
  c.body.position.y = damp(c.body.position.y, bodyY, 20, dt);
  if (anim !== 'death') c.body.rotation.z = damp(c.body.rotation.z, sway, 10, dt);
  c.body.position.z = damp(c.body.position.z, lunge, 18, dt);
  c.body.rotation.x = damp(c.body.rotation.x, bodyRotX, 6, dt);
}

// ============================================================================
// LOCAL PLAYER CONTROLLER
// ============================================================================
export function gearOf(equipment) {
  const g = {};
  for (const s of ['head', 'cape', 'neck', 'weapon', 'body', 'shield', 'legs', 'boots']) g[s] = equipment[s]?.id || null;
  if (equipment.pet) g.pet = equipment.pet.id;   // (sent to other players so they see your pet too)
  return g;
}

export function createLocalPlayer(spawn) {
  const col = G.profile.colors;
  const model = createHumanoid({ skin: col.skin, hair: col.hair, tunic: col.tunic, legs: col.legs });
  setHumanoidGear(model, gearOf(G.equipment), col);
  G.scene.add(model.root);
  const p = {
    model,
    pos: new THREE.Vector3(spawn.pos.x, 0, spawn.pos.z),
    rotY: Math.PI,
    path: [],
    moving: false,
    moveSpeed: 0,
    movedThisTick: false,
    running: spawn.running !== false,
    runEnergy: spawn.run ?? 100,
    maxHp: G.skills.hitpoints?.level || 10,
    hp: G.skills.hitpoints?.level || 10,
    prayer: 1,
    action: null,
    pending: null,
    combatTarget: null,
    attackTimer: 0,
    eatCooldown: 0,
    buryCooldown: 0,
    regenTicks: 0,
    dead: false,
    inCombatUntil: 0,
    lastAttacker: null,
    teleporting: null,
    repathAt: 0,
    manualMove: false,
  };
  p.hp = clamp(spawn.hp ?? p.maxHp, 1, p.maxHp);
  p.prayer = clamp(spawn.prayer ?? (G.skills.prayer?.level || 1), 0, G.skills.prayer?.level || 1);
  if (!isWalkable(p.pos.x, p.pos.z)) { p.pos.x = CONFIG.SPAWN.x; p.pos.z = CONFIG.SPAWN.z; }
  p.pos.y = groundY(p.pos.x, p.pos.z);

  p.walkTo = (x, z, opts = {}) => {
    if (p.dead || p.teleporting) return false;
    if (G.time < (p.stunUntil || 0)) { log('You are stunned!'); return false; }
    if (!opts.keepAction) { p.action = null; p.pending = opts.pending || null; }
    if (!opts.keepCombat) p.combatTarget = null;
    clearTool(p);
    const path = findPath(p.pos.x, p.pos.z, x, z);
    if (!path || path.length === 0) { p.path = []; p.goal = null; return false; }
    p.path = path;
    p.goal = path.partial ? { x, z } : null;
    return true;
  };
  p.stopMoving = () => { p.path = []; p.goal = null; };
  p.stopActions = () => { p.action = null; p.pending = null; p.combatTarget = null; clearTool(p); };
  p.triggerAnim = (name) => playOneShot(p.model, name);
  p.face = (x, z) => { p.targetRot = Math.atan2(x - p.pos.x, z - p.pos.z); };
  p.teleport = (x, z) => {
    p.pos.set(x, groundY(x, z), z);
    p.path = [];
    p.goal = null;
    p.pending = null;
    p.action = null;
    p.agility = null;
    p.combatTarget = null;
    Bus.emit('teleported');
  };
  p.interact = (ent, opt) => interact(p, ent, opt);
  p.setTool = (id) => {
    setToolOverride(p.model, id, gearOf(G.equipment), G.profile.colors);
  };
  Bus.on('equipment', () => { p.model._gearKey = null; setHumanoidGear(p.model, gearOf(G.equipment), G.profile.colors); });
  G.player = p;
  return p;
}

function clearTool(p) {
  if (p.model.toolOverride) setToolOverride(p.model, null, gearOf(G.equipment), G.profile.colors);
}

function entRange(ent, opt) {
  return opt?.range ?? ent.range ?? (ent.radius || 0.6) + 1.1;
}

function interact(p, ent, opt) {
  if (p.dead) return;
  if (!opt) opt = ent.options()[0];
  if (!opt) return;
  if (opt.instant) { opt.fn(); return; }
  p.action = null;
  p.combatTarget = null;
  clearTool(p);
  if (ent.kind === 'npc') ent.holdUntil = G.time + 20;
  p.pending = { ent, opt };
  const range = entRange(ent, opt);
  if (dist2d(p.pos.x, p.pos.z, ent.pos.x, ent.pos.z) <= range) { p.path = []; arrive(p); return; }
  pathToEntity(p, ent, range);
}

export function pathToEntity(p, ent, range) {
  // Choose the reachable approach point closest to the player
  const r0 = Math.max(0.6, Math.min(range - 0.35, (ent.radius || 0.6) + 0.7));
  let best = null, bestD = Infinity;
  // NPCs can be talked to across a counter/stall, so approach from the nearest side instead of walking around
  const radii = ent.kind === 'npc' && range > 2.5 ? [range - 0.3, (r0 + range) / 2, r0] : [r0, (r0 + range) / 2, Math.max(r0, range - 0.3)];
  for (const r of radii) {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const x = ent.pos.x + Math.sin(a) * r, z = ent.pos.z + Math.cos(a) * r;
      if (!isWalkable(x, z)) continue;
      const d = dist2d(p.pos.x, p.pos.z, x, z);
      if (d < bestD) { bestD = d; best = { x, z }; }
    }
    if (best) break;
  }
  const tgt = best || { x: ent.pos.x, z: ent.pos.z };
  const path = findPath(p.pos.x, p.pos.z, tgt.x, tgt.z);
  p.path = path || [];
  p.repathAt = G.time + 1.0;
  if (!path) { log('I can\'t reach that!'); p.pending = null; }
  return !!path;
}

function arrive(p) {
  const pend = p.pending;
  p.pending = null;
  if (!pend) return;
  p.face(pend.ent.pos.x, pend.ent.pos.z);
  if (pend.ent.removed) return;
  pend.opt.fn();
}

/** Per-frame movement and animation. input: {x, z, mag} world-space direction */
export function updatePlayer(dt, input) {
  const p = G.player;
  if (!p) return;
  const prev = { x: p.pos.x, z: p.pos.z };
  let moving = false;
  const canRun = p.running && p.runEnergy > 0;

  const stunned = G.time < (p.stunUntil || 0) || !!p.agility || !!p.ride;
  if (!p.dead && !p.teleporting && !stunned && input && input.mag > 0.12) {
    // Direct (WASD / joystick) movement
    if (p.path.length || p.pending || p.action || p.combatTarget) { p.path = []; p.pending = null; p.action = null; p.combatTarget = null; clearTool(p); }
    const sp = (canRun && input.mag > 0.65 ? CONFIG.RUN_SPEED : CONFIG.WALK_SPEED) * Math.min(1, input.mag * 1.15);
    const nx = p.pos.x + input.x * sp * dt, nz = p.pos.z + input.z * sp * dt;
    if (isWalkable(nx, nz)) { p.pos.x = nx; p.pos.z = nz; }
    else if (isWalkable(nx, p.pos.z)) p.pos.x = nx;
    else if (isWalkable(p.pos.x, nz)) p.pos.z = nz;
    p.targetRot = Math.atan2(input.x, input.z);
    moving = true;
    p.moveSpeed = sp;
  } else if (!p.dead && !p.teleporting && !stunned && p.path.length) {
    let step = (canRun ? CONFIG.RUN_SPEED : CONFIG.WALK_SPEED) * dt;
    p.moveSpeed = step / dt;
    while (step > 0 && p.path.length) {
      const wp = p.path[0];
      const dx = wp.x - p.pos.x, dz = wp.z - p.pos.z;
      const d = Math.hypot(dx, dz);
      if (d <= step) {
        p.pos.x = wp.x; p.pos.z = wp.z;
        step -= d;
        p.path.shift();
      } else {
        p.pos.x += (dx / d) * step;
        p.pos.z += (dz / d) * step;
        p.targetRot = Math.atan2(dx, dz);
        step = 0;
      }
    }
    moving = true;
    // Arrived near a pending interaction target?
    if (p.pending) {
      const ent = p.pending.ent;
      const range = entRange(ent, p.pending.opt);
      if (dist2d(p.pos.x, p.pos.z, ent.pos.x, ent.pos.z) <= range && (ent.kind === 'npc' || lineWalkable(p.pos.x, p.pos.z, ent.pos.x, ent.pos.z, true))) {
        p.path = [];
        arrive(p);
        moving = false;
      } else if (ent.moves && G.time > p.repathAt) {
        pathToEntity(p, ent, range);
      }
    }
    if (!p.path.length && p.pending) {
      const ent = p.pending.ent;
      if (dist2d(p.pos.x, p.pos.z, ent.pos.x, ent.pos.z) <= entRange(ent, p.pending.opt) + 0.6) arrive(p);
      else { log('I can\'t reach that!'); p.pending = null; }
    }
  } else {
    p.moveSpeed = 0;
  }
  // Long walks are planned in stages: continue toward the final goal when a stage ends
  if (!p.path.length && p.goal && !p.pending && !p.dead) {
    const g = p.goal;
    p.goal = null;
    if (Math.hypot(g.x - p.pos.x, g.z - p.pos.z) > 1.5) {
      const np = findPath(p.pos.x, p.pos.z, g.x, g.z);
      if (np && np.length) { p.path = np; if (np.partial) p.goal = g; }
    }
  }
  if (p.agility) {                                          // an agility obstacle: glide across it (walk / climb / vault) instead of jumping
    const a = p.agility; a.t += dt; const k = Math.min(1, a.t / a.dur);
    p.pos.x = a.fx + (a.tx - a.fx) * k; p.pos.z = a.fz + (a.tz - a.fz) * k;
    p.targetRot = Math.atan2(a.tx - a.fx, a.tz - a.fz); p.path = []; p.pending = null; moving = true; p.moveSpeed = CONFIG.WALK_SPEED * 0.8;
    if (k >= 1) { p.agility = null; if (a.done) a.done(); }
  }
  if (p.ride) { p.path = []; p.goal = null; p.pending = null; p.pos.x = p.ride.x; p.pos.z = p.ride.z; moving = false; }   // on a ship: the ship carries you
  p.moving = moving;
  if (moving && (Math.abs(prev.x - p.pos.x) + Math.abs(prev.z - p.pos.z) > 0.0001)) p.movedThisTick = true;
  p.pos.y = p.ride ? p.ride.y : groundY(p.pos.x, p.pos.z);
  if (p.agility) { const a = p.agility, k = Math.min(1, a.t / a.dur); p.pos.y += a.h * Math.max(0, Math.min(1, k * 5, (1 - k) * 5)); }

  // Facing
  if (p.targetRot !== undefined) p.rotY = angleLerp(p.rotY, p.targetRot, 1 - Math.exp(-14 * dt));
  const m = p.model;
  m.root.position.copy(p.pos);
  m.root.rotation.y = p.rotY;

  // Choose animation
  let anim = 'idle';
  if (p.dead) anim = 'death';
  else if (p.agility && p.agility.anim) anim = p.agility.anim;
  else if (moving) anim = canRun && p.moveSpeed > CONFIG.WALK_SPEED + 0.5 ? 'run' : 'walk';
  else if (p.action && p.action.anim) anim = p.action.anim;
  m.anim = anim;
  animateModel(m, dt, anim, p.moveSpeed);
}

/** Called every 0.6s game tick */
export function playerTick() {
  const p = G.player;
  if (!p) return;
  if (p.attackTimer > 0) p.attackTimer--;
  if (p.eatCooldown > 0) p.eatCooldown--;
  if (p.buryCooldown > 0) p.buryCooldown--;
  // Run energy
  // Run energy is free outside combat (it only drains while fighting, in the Ashlands, or with a monster on you)
  const fighting = p.combatTarget || regionAt(p.pos.x, p.pos.z).wild || G.enemies.some((e) => e.target === p && !e.dead);
  if (G.settings.freeRun !== false && !fighting) { p.runEnergy = 100; }
  else if (p.movedThisTick && p.running && p.moveSpeed > CONFIG.WALK_SPEED + 0.5) {
    p.runEnergy = Math.max(0, p.runEnergy - 0.7);
    if (p.runEnergy <= 0) { p.running = false; log('You are out of run energy.'); Bus.emit('run'); }
  } else {
    p.runEnergy = Math.min(100, p.runEnergy + (p.movedThisTick ? 0.25 : 0.55));
  }
  p.movedThisTick = false;
  // HP regen: 1 HP per minute (100 ticks), like old-school
  if (!p.dead && p.hp < p.maxHp) {
    p.regenTicks++;
    if (p.regenTicks >= 100) { p.regenTicks = 0; p.hp = Math.min(p.maxHp, p.hp + 1); Bus.emit('hp'); }
  } else p.regenTicks = 0;
}
