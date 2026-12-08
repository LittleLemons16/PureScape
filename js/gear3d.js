// ============================================================================
// PureScape — gear3d.js
// The 3D look of everything a character can wear: helmets, hats, armour, robes, legwear, boots,
// capes and amulets. player.js hands this module a small toolkit T = { THREE, M, mat, boxGeo,
// cylGeo, coneGeo, sphGeo } so there is no circular import. Every piece is built from a few
// low-poly shapes so it still reads clearly from the game camera.
// ============================================================================

const TIER = {
  bronze: { c: '#b0703a', a: '#e0a060' }, iron: { c: '#74747b', a: '#a8a8b0' }, steel: { c: '#aeb8c2', a: '#e6eef6' },
  mithril: { c: '#4256b8', a: '#7a92f0' }, adamant: { c: '#2f7a44', a: '#58c07a' }, rune: { c: '#39aec4', a: '#86eeff' },
};
const base = (id) => String(id).replace(/_plus$/, '');
const tierOf = (id) => { const t = base(id).split('_')[0]; return TIER[t] ? t : null; };
const isPlus = (id) => /_plus$/.test(String(id));

export function lit(T, hex, d) { return new T.THREE.Color(hex).offsetHSL(0, 0, d).getStyle(); }

// ---------------------------------------------------------------------------------------------
// HEADWEAR (local space: the head cube is 0.3 wide, centred at y 0.17; its top is y 0.32)
// ---------------------------------------------------------------------------------------------
const HEAD = {
  wizard_hat: { k: 'wizard', acc: '#e0c050' }, mystic_hat: { k: 'wizard', acc: '#d090ff', stars: true }, witch_hat: { k: 'wizard', acc: '#8a4ac0', bend: 1.5, buckle: true },
  leather_cowl: { k: 'cowl' }, studded_cowl: { k: 'cowl', studs: true }, drakescale_coif: { k: 'cowl', scales: '#e05a30' },
  frostfang_crown: { k: 'icecrown' }, pharaoh_crown: { k: 'pharaoh' }, treasure_crown: { k: 'crown', gems: true },
  quest_hood: { k: 'hood', trim: '#d4a017' }, voidwalker_hood: { k: 'hood', eyes: '#c060ff' }, gnarl_hood: { k: 'hood', leaves: true },
  lumberjack_hat: { k: 'lumber' }, adventurer_hat: { k: 'lumber' }, adventurer_hood: { k: 'hood' }, adventurer_wizard: { k: 'wizard', acc: '#e0c050' }, graceful_hood: { k: 'hood', trim: '#d8f0d8' }, prospector_helmet: { k: 'miner' }, delver_helm: { k: 'miner', metal: true },
  angler_hat: { k: 'angler' }, chef_hat: { k: 'chef' }, farmer_hat: { k: 'straw' }, jester_cap: { k: 'jester' }, captains_hat: { k: 'tricorn' }, santa_hat: { k: 'santa' }, pumpkin_head: { k: 'pumpkin' }, bunny_ears: { k: 'bunny' }, sun_hat: { k: 'straw' }, frog_mask: { k: 'frog' }, trail_boater: { k: 'straw' }, trail_bandana: { k: 'cowl' },
};

export function buildHead(T, h, id, c, def) {
  const { M, mat, boxGeo, cylGeo, coneGeo, sphGeo } = T, G = h.helmG;
  const b = base(id), st = HEAD[b] || (b === 'tiara' || b.endsWith('_tiara') ? { k: 'crown' } : b.endsWith('med_helm') ? { k: 'helm' } : { k: 'helm' });
  const tier = tierOf(b), acc = tier ? TIER[tier].a : (st.acc || lit(T, c, 0.18));
  const add = (m) => { G.add(m); return m; };
  h.hairGroup.visible = false;
  switch (st.k) {
    case 'helm': {                                            // metal helmet: boxy shell around the head, rounded top, brow band, cheek plates, nose guard, crest
      add(M(boxGeo(0.36, 0.13, 0.36), mat(c), 0, 0.29, 0, false));
      const cap = add(M(sphGeo(0.2, 9, 5), mat(c), 0, 0.31, 0, false)); cap.scale.set(1.0, 0.62, 1.0);
      add(M(boxGeo(0.375, 0.05, 0.375), mat(lit(T, c, -0.06)), 0, 0.235, 0, false));            // brow band
      add(M(boxGeo(0.35, 0.2, 0.05), mat(lit(T, c, -0.05)), 0, 0.15, -0.175, false));            // back guard
      add(M(boxGeo(0.045, 0.2, 0.32), mat(lit(T, c, -0.05)), -0.18, 0.14, 0, false));            // cheek plates
      add(M(boxGeo(0.045, 0.2, 0.32), mat(lit(T, c, -0.05)), 0.18, 0.14, 0, false));
      add(M(boxGeo(0.05, 0.19, 0.04), mat(c), 0, 0.14, 0.18, false));                            // nose guard
      add(M(boxGeo(0.05, 0.07, 0.3), mat(acc), 0, 0.39, -0.01, false));                           // crest
      if (isPlus(id)) add(M(boxGeo(0.385, 0.02, 0.385), mat('#ffd24a', { basic: true }), 0, 0.265, 0, false));
      break;
    }
    case 'wizard': {                                          // wide brim, tall bent cone, band and buckle
      add(M(cylGeo(0.34, 0.34, 0.03, 10), mat(lit(T, c, -0.05)), 0, 0.31, 0, false));
      add(M(cylGeo(0.2, 0.22, 0.05, 9), mat(acc), 0, 0.345, 0, false));
      add(M(coneGeo(0.2, 0.34, 8), mat(c), 0, 0.51, 0, false));
      const tip = add(M(coneGeo(0.1, 0.3, 7), mat(c), 0, 0.73, -0.05 * (st.bend || 1), false)); tip.rotation.x = -0.35 * (st.bend || 1);
      add(M(sphGeo(0.04, 5, 4), mat(acc, { basic: true }), 0, 0.89, -0.2 * (st.bend ? st.bend * 0.7 : 0.5), false));
      if (st.buckle) add(M(boxGeo(0.1, 0.075, 0.03), mat('#e8d060', { basic: true }), 0, 0.345, 0.215, false));
      if (st.stars) for (const [x, y] of [[-0.1, 0.5], [0.1, 0.45], [0.02, 0.6]]) add(M(sphGeo(0.025, 4, 3), mat('#fff6a0', { basic: true }), x, y, 0.15, false));
      break;
    }
    case 'cowl': {                                            // soft hood with an open face, stitched seam and optional studs / scales
      add(M(boxGeo(0.35, 0.12, 0.35), mat(c), 0, 0.31, 0, false));
      add(M(boxGeo(0.35, 0.32, 0.09), mat(lit(T, c, -0.04)), 0, 0.17, -0.17, false));
      add(M(boxGeo(0.07, 0.3, 0.32), mat(lit(T, c, -0.03)), -0.17, 0.17, 0, false));
      add(M(boxGeo(0.07, 0.3, 0.32), mat(lit(T, c, -0.03)), 0.17, 0.17, 0, false));
      add(M(coneGeo(0.12, 0.2, 4), mat(c), 0, 0.46, -0.1, false)).rotation.x = -0.5;          // little peak at the back
      add(M(boxGeo(0.35, 0.04, 0.04), mat(lit(T, c, 0.12)), 0, 0.245, 0.17, false));           // brow stitch
      if (st.studs) for (const x of [-0.12, -0.04, 0.04, 0.12]) add(M(sphGeo(0.022, 4, 3), mat('#d8d8e0', { basic: true }), x, 0.325, 0.178, false));
      if (st.scales) for (let i = 0; i < 4; i++) add(M(coneGeo(0.04, 0.07, 4), mat(st.scales), -0.1 + i * 0.067, 0.35, 0.16, false));
      break;
    }
    case 'hood': {                                            // deep hood with a point, optional glowing eyes / leaves
      // an open hood that frames the face (like RuneScape's): crown, back, deep sides, a rolled rim and a point falling behind
      const dk = lit(T, c, -0.08), lt = lit(T, c, 0.08);
      add(M(boxGeo(0.4, 0.13, 0.4), mat(c), 0, 0.325, -0.005, false));
      add(M(boxGeo(0.4, 0.38, 0.1), mat(dk), 0, 0.17, -0.19, false));
      for (const sx of [-1, 1]) {
        add(M(boxGeo(0.075, 0.36, 0.38), mat(c), sx * 0.19, 0.16, 0.0, false));
        add(M(boxGeo(0.06, 0.34, 0.06), mat(lt), sx * 0.19, 0.17, 0.2, false));               // rolled rim down each side of the face
      }
      add(M(boxGeo(0.42, 0.065, 0.065), mat(lt), 0, 0.285, 0.2, false));                      // rim over the brow
      add(M(boxGeo(0.44, 0.09, 0.3), mat(dk), 0, 0.0, -0.06, false));                         // gathered round the neck
      const pt = add(M(coneGeo(0.16, 0.4, 6), mat(c), 0, 0.34, -0.25, false)); pt.rotation.x = -1.15;   // the point, falling down the back
      if (st.eyes) add(M(boxGeo(0.3, 0.26, 0.04), mat('#0a0810'), 0, 0.15, 0.19, false));    // (the void hood keeps its shadowed face)
      if (st.trim) { add(M(boxGeo(0.43, 0.025, 0.03), mat(st.trim, { basic: true }), 0, 0.29, 0.238, false)); for (const sx of [-1, 1]) add(M(boxGeo(0.025, 0.34, 0.03), mat(st.trim, { basic: true }), sx * 0.19, 0.17, 0.238, false)); }
      if (st.eyes) { add(M(boxGeo(0.06, 0.04, 0.02), mat(st.eyes, { basic: true }), -0.07, 0.18, 0.215, false)); add(M(boxGeo(0.06, 0.04, 0.02), mat(st.eyes, { basic: true }), 0.07, 0.18, 0.215, false)); }
      if (st.leaves) for (const [x, z, r] of [[-0.15, 0.1, 0.6], [0.15, 0.1, -0.6], [0, -0.17, 0], [-0.1, -0.12, 0.3]]) { const l = add(M(coneGeo(0.05, 0.15, 4), mat('#4a9a3a'), x, 0.42, z, false)); l.rotation.z = r; }
      break;
    }
    case 'crown': {
      h.hairGroup.visible = true;                                  // a crown or tiara sits on the hair
      add(M(cylGeo(0.19, 0.2, 0.1, 10), mat(c), 0, 0.37, 0, false));
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; add(M(coneGeo(0.05, 0.2, 4), mat(c), Math.sin(a) * 0.17, 0.48, Math.cos(a) * 0.17, false)); if (st.gems) add(M(sphGeo(0.03, 4, 3), mat(['#e03030', '#30a0e0', '#40d060'][i % 3], { basic: true }), Math.sin(a) * 0.17, 0.6, Math.cos(a) * 0.17, false)); }
      if (st.gems) add(M(sphGeo(0.05, 5, 4), mat('#e03030', { basic: true }), 0, 0.33, 0.2, false));
      break;
    }
    case 'icecrown': {
      add(M(cylGeo(0.18, 0.2, 0.09, 8), mat('#9fdcff'), 0, 0.33, 0, false));
      for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; const sp = add(M(coneGeo(0.045, 0.1 + (i % 2) * 0.14, 4), mat('#e6f8ff', { basic: true }), Math.sin(a) * 0.17, 0.45 + (i % 2) * 0.05, Math.cos(a) * 0.17, false)); sp.rotation.z = Math.sin(a) * 0.25; sp.rotation.x = Math.cos(a) * 0.25; }
      break;
    }
    case 'pharaoh': {                                         // striped nemes headdress with a gold cobra
      const gold = '#e0b030', blue = '#2a5ac8';
      add(M(boxGeo(0.34, 0.12, 0.34), mat(gold), 0, 0.31, 0, false));
      for (let i = 0; i < 4; i++) add(M(boxGeo(0.35, 0.03, 0.35), mat(i % 2 ? blue : gold), 0, 0.26 - i * 0.0, 0, false));
      add(M(boxGeo(0.1, 0.36, 0.1), mat(blue), -0.17, 0.0, 0.02, false)); add(M(boxGeo(0.1, 0.36, 0.1), mat(blue), 0.17, 0.0, 0.02, false));
      add(M(boxGeo(0.34, 0.34, 0.08), mat(gold), 0, 0.1, -0.18, false));
      add(M(coneGeo(0.04, 0.14, 4), mat('#40c070', { basic: true }), 0, 0.42, 0.17, false));
      break;
    }
    case 'lumber': {                                          // red flannel cap with a short peak
      add(M(boxGeo(0.33, 0.12, 0.33), mat(c), 0, 0.295, -0.005, false));                       // the crown fits snugly over the (square) head
      add(M(sphGeo(0.175, 9, 5), mat(c), 0, 0.345, -0.005, false)).scale.set(1, 0.5, 1);         // a rounded top
      add(M(boxGeo(0.335, 0.03, 0.335), mat(lit(T, c, -0.12)), 0, 0.245, -0.005, false));        // band
      const peak = add(M(boxGeo(0.3, 0.03, 0.15), mat(lit(T, c, -0.1)), 0, 0.245, 0.225, false)); peak.rotation.x = 0.12;   // the peak, at the front over the eyes
      add(M(sphGeo(0.03, 5, 4), mat(lit(T, c, 0.25)), 0, 0.43, -0.005, false));                  // button
      break;
    }
    case 'miner': {                                           // hard hat with a glowing lamp
      add(M(sphGeo(0.21, 8, 5), mat(c), 0, 0.23, 0, false)).scale.set(1, 0.8, 1);
      add(M(cylGeo(0.26, 0.26, 0.03, 10), mat(lit(T, c, -0.08)), 0, 0.2, 0, false));
      add(M(boxGeo(0.1, 0.09, 0.08), mat('#3a3a40'), 0, 0.32, 0.2, false));
      add(M(sphGeo(0.045, 5, 4), mat('#fff2a0', { basic: true }), 0, 0.32, 0.25, false));
      break;
    }
    case 'angler': {                                          // floppy fishing hat with a lure on the band
      add(M(cylGeo(0.3, 0.3, 0.025, 10), mat(c), 0, 0.3, 0, false));
      add(M(cylGeo(0.2, 0.22, 0.14, 9), mat(c), 0, 0.37, 0, false));
      add(M(cylGeo(0.215, 0.215, 0.04, 9), mat('#e8e0c0'), 0, 0.32, 0, false));
      add(M(boxGeo(0.08, 0.04, 0.02), mat('#e07a4a', { basic: true }), 0.12, 0.34, 0.2, false));
      add(M(coneGeo(0.02, 0.06, 3), mat('#d0d0d8', { basic: true }), 0.12, 0.3, 0.2, false));
      break;
    }
    case 'chef': {                                            // tall white toque
      add(M(cylGeo(0.19, 0.19, 0.08, 10), mat('#f2f0ea'), 0, 0.33, 0, false));
      add(M(cylGeo(0.22, 0.2, 0.22, 10), mat('#ffffff'), 0, 0.5, 0, false));
      for (const [x, z] of [[-0.1, 0.0], [0.1, 0.0], [0, 0.1], [0, -0.1]]) add(M(sphGeo(0.1, 6, 4), mat('#ffffff'), x, 0.64, z, false));
      break;
    }
    case 'straw': {                                           // wide straw hat with a ribbon
      add(M(cylGeo(0.38, 0.38, 0.025, 12), mat('#d8b860'), 0, 0.3, 0, false));
      add(M(cylGeo(0.18, 0.2, 0.12, 9), mat('#e2c46e'), 0, 0.36, 0, false));
      add(M(cylGeo(0.205, 0.205, 0.035, 9), mat('#b04a3a'), 0, 0.325, 0, false));
      break;
    }
    case 'santa': {                                           // red stocking cap with white fur trim and a bobble
      add(M(cylGeo(0.215, 0.215, 0.07, 10), mat('#f4f4f4'), 0, 0.32, 0, false));
      const c = add(M(coneGeo(0.2, 0.42, 9), mat('#d02a2a'), 0.04, 0.53, -0.03, false)); c.rotation.z = -0.35; c.rotation.x = -0.2;
      add(M(sphGeo(0.06, 6, 4), mat('#ffffff'), 0.16, 0.66, -0.1, false));
      break;
    }
    case 'pumpkin': {                                         // a whole carved pumpkin over the head
      const p = add(M(sphGeo(0.27, 10, 7), mat('#e07a1a'), 0, 0.2, 0, false)); p.scale.y = 0.85;
      add(M(cylGeo(0.03, 0.04, 0.1, 5), mat('#3a6a2a'), 0, 0.45, 0, false));
      for (const s of [-1, 1]) add(M(boxGeo(0.07, 0.06, 0.02), mat('#ffd24a', { basic: true }), s * 0.09, 0.25, 0.25, false));
      add(M(boxGeo(0.16, 0.04, 0.02), mat('#ffd24a', { basic: true }), 0, 0.13, 0.25, false));
      break;
    }
    case 'bunny': {                                           // two tall soft ears on a band
      add(M(boxGeo(0.32, 0.03, 0.06), mat('#e8e0e8'), 0, 0.33, 0, false));
      for (const s of [-1, 1]) { const e = add(M(sphGeo(0.06, 6, 5), mat('#f0e8f0'), s * 0.09, 0.5, 0, false)); e.scale.set(0.8, 3.2, 0.5); e.rotation.z = -s * 0.15; add(M(sphGeo(0.035, 5, 4), mat('#f0a0c0'), s * 0.09, 0.5, 0.02, false)).scale.set(0.8, 3.6, 0.4); }
      break;
    }
    case 'frog': {                                            // a frog's head with big eyes
      const f = add(M(sphGeo(0.24, 9, 6), mat('#3a9a3a'), 0, 0.22, 0.02, false)); f.scale.set(1.05, 0.85, 1.05);
      for (const s of [-1, 1]) { add(M(sphGeo(0.07, 6, 5), mat('#f4f4f4'), s * 0.11, 0.4, 0.14, false)); add(M(sphGeo(0.035, 5, 4), mat('#111111', { basic: true }), s * 0.11, 0.41, 0.2, false)); }
      break;
    }
    case 'tricorn': {                                         // a three-cornered captain's hat with gold trim
      add(M(cylGeo(0.19, 0.2, 0.14, 9), mat('#2a2a3a'), 0, 0.37, 0, false));
      for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3 + Math.PI; const br = add(M(boxGeo(0.36, 0.1, 0.05), mat('#22222e'), Math.sin(a) * 0.17, 0.36, Math.cos(a) * 0.17, false)); br.rotation.y = a + Math.PI / 2; br.rotation.x = -0.35; add(M(boxGeo(0.36, 0.02, 0.055), mat('#d4a017'), Math.sin(a) * 0.17, 0.41, Math.cos(a) * 0.17, false)).rotation.y = a + Math.PI / 2; }
      break;
    }
    case 'jester': {                                          // two floppy pointed horns with bells
      add(M(cylGeo(0.18, 0.19, 0.08, 9), mat('#7a30b0'), 0, 0.32, 0, false));
      for (const s of [-1, 1]) {
        const horn = add(M(coneGeo(0.09, 0.34, 5), mat(s < 0 ? '#d03a3a' : '#e0c030'), s * 0.14, 0.5, 0, false)); horn.rotation.z = -s * 0.7;
        add(M(sphGeo(0.04, 5, 4), mat('#ffe060', { basic: true }), s * 0.3, 0.6, 0, false));
      }
      break;
    }
    default: break;
  }
}

// ---------------------------------------------------------------------------------------------
// BODY ARMOUR (torso: 0.46 wide, 0.56 tall, centred y 0.30, front face at z 0.13)
// ---------------------------------------------------------------------------------------------
const BODY = {
  leather_body: { k: 'vest' }, studded_body: { k: 'vest', studs: true }, drakescale_body: { k: 'vest', scales: '#e05a30' },
  wizard_robe: { k: 'robe', trim: '#e0c050' }, mystic_top: { k: 'robe', trim: '#d090ff', stars: true }, witch_robe: { k: 'robe', trim: '#8a4ac0' }, voidwalker_robe: { k: 'robe', trim: '#c060ff', dark: true },
  frostfang_mail: { k: 'plate', fur: '#f4fbff', acc: '#9fdcff' }, pharaoh_chest: { k: 'collar' }, delver_body: { k: 'jacket', acc: '#d0a040', pads: true },
  gnarl_tunic: { k: 'jacket', acc: '#4a9a3a', leaves: true }, lumberjack_top: { k: 'jacket', check: '#2a2a2a' }, prospector_jacket: { k: 'jacket', acc: '#d0a040', pockets: true },
  angler_top: { k: 'jacket', acc: '#e8e0c0', pockets: true }, chef_top: { k: 'jacket', acc: '#e0e0e0', buttons: true, white: true },
};

export function buildBody(T, h, id, c) {
  const { M, mat, boxGeo, cylGeo, coneGeo, sphGeo } = T;
  const b = base(id), st = BODY[b] || (b.endsWith('platebody') ? { k: 'plate' } : { k: 'jacket' });
  const tier = tierOf(b), acc = tier ? TIER[tier].a : (st.acc || lit(T, c, 0.2));
  const B = h.bodyG;
  const add = (m) => { B.add(m); return m; };
  const pad = (side, geo, mt, x, y, z) => { const m = M(geo, mt, x, y, z, false); (side < 0 ? h.padR : h.padL).add(m); return m; };
  switch (st.k) {
    case 'plate': {                                           // breastplate with ridge, belt, faulds and domed shoulder guards
      const hi = lit(T, c, 0.08), lo = lit(T, c, -0.1);
      add(M(boxGeo(0.48, 0.34, 0.06), mat(hi), 0, 0.38, 0.14, false));
      add(M(boxGeo(0.07, 0.34, 0.075), mat(lit(T, c, 0.18)), 0, 0.38, 0.145, false));           // central ridge
      add(M(boxGeo(0.5, 0.2, 0.3), mat(lo), 0, 0.05, 0, false));                                // faulds
      add(M(boxGeo(0.5, 0.06, 0.3), mat('#3a2a1a'), 0, 0.17, 0, false));                         // belt
      add(M(boxGeo(0.09, 0.07, 0.04), mat('#e0c050', { basic: true }), 0, 0.17, 0.155, false)); // buckle
      add(M(boxGeo(0.5, 0.06, 0.07), mat(acc), 0, 0.58, 0.12, false));                          // gorget rim
      add(M(boxGeo(0.4, 0.3, 0.05), mat(lo), 0, 0.38, -0.14, false));                            // back plate
      for (const s of [-1, 1]) { const dome = pad(s, sphGeo(0.15, 7, 5), mat(hi), 0.02 * -s, 0.02, 0); dome.scale.set(1.15, 0.8, 1.15); pad(s, boxGeo(0.26, 0.04, 0.24), mat(acc), 0.02 * -s, -0.04, 0); }
      if (isPlus(id)) add(M(boxGeo(0.46, 0.025, 0.02), mat('#ffd24a', { basic: true }), 0, 0.53, 0.17, false));
      if (st.fur) { add(M(cylGeo(0.26, 0.3, 0.08, 9), mat(st.fur), 0, 0.6, 0, false)); for (const s of [-1, 1]) pad(s, sphGeo(0.12, 5, 4), mat(st.fur), 0.0, 0.06, 0); }
      break;
    }
    case 'vest': {                                            // leather vest: straps crossing over the chest, belt and buckle
      add(M(boxGeo(0.48, 0.3, 0.04), mat(lit(T, c, -0.05)), 0, 0.37, 0.14, false));
      for (const s of [-1, 1]) { const st2 = add(M(boxGeo(0.06, 0.5, 0.045), mat('#4a3020'), s * 0.08, 0.32, 0.158, false)); st2.rotation.z = -s * 0.4; }
      add(M(boxGeo(0.49, 0.07, 0.29), mat('#3a2418'), 0, 0.12, 0, false));
      add(M(boxGeo(0.07, 0.06, 0.04), mat('#d8c060', { basic: true }), 0, 0.12, 0.155, false));
      for (const s of [-1, 1]) { pad(s, boxGeo(0.16, 0.08, 0.2), mat(lit(T, c, -0.08)), 0.02 * -s, 0.0, 0); }
      if (st.studs) for (const x of [-0.17, -0.09, 0.09, 0.17]) add(M(sphGeo(0.022, 4, 3), mat('#d8d8e0', { basic: true }), x, 0.5, 0.16, false));
      if (st.scales) for (let r = 0; r < 3; r++) for (let i = 0; i < 5; i++) add(M(coneGeo(0.045, 0.07, 4), mat(st.scales), -0.17 + i * 0.085, 0.5 - r * 0.1, 0.165, false)).rotation.x = Math.PI / 2;
      break;
    }
    case 'robe': {                                            // wizard robe: V neck with trim, sash with tassel, mantle, flared hem
      add(M(boxGeo(0.06, 0.4, 0.02), mat(st.trim, { basic: true }), 0, 0.37, 0.14, false));
      for (const s of [-1, 1]) { const v = add(M(boxGeo(0.05, 0.2, 0.02), mat(st.trim, { basic: true }), s * 0.08, 0.5, 0.14, false)); v.rotation.z = s * 0.5; }
      add(M(boxGeo(0.5, 0.07, 0.3), mat(lit(T, c, -0.12)), 0, 0.14, 0, false));                  // sash
      add(M(boxGeo(0.05, 0.2, 0.03), mat(st.trim), 0.1, 0.03, 0.155, false));                     // tassel
      add(M(cylGeo(0.27, 0.3, 0.1, 9), mat(lit(T, c, -0.05)), 0, 0.57, 0, false));               // mantle
      for (const s of [-1, 1]) pad(s, boxGeo(0.17, 0.1, 0.2), mat(lit(T, c, -0.05)), 0.02 * -s, 0.0, 0);
      if (st.stars) for (const [x, y] of [[-0.12, 0.45], [0.1, 0.3], [0.0, 0.22]]) add(M(sphGeo(0.022, 4, 3), mat('#fff6a0', { basic: true }), x, y, 0.145, false));
      break;
    }
    case 'collar': {                                          // pharaoh's broad gold collar and kilt belt
      add(M(cylGeo(0.3, 0.26, 0.12, 10), mat('#e0b030'), 0, 0.54, 0, false));
      for (let i = 0; i < 3; i++) add(M(cylGeo(0.285 - i * 0.03, 0.245 - i * 0.03, 0.03, 10), mat(i % 2 ? '#2a5ac8' : '#40b0a0'), 0, 0.57 - i * 0.04, 0, false));
      add(M(boxGeo(0.5, 0.06, 0.3), mat('#e0b030'), 0, 0.14, 0, false));
      for (const s of [-1, 1]) pad(s, boxGeo(0.15, 0.06, 0.2), mat('#e0b030'), 0.02 * -s, 0.0, 0);
      break;
    }
    default: {                                                // jacket / tunic: collar, hem, optional pockets, buttons, checks, leaves
      add(M(boxGeo(0.5, 0.05, 0.3), mat(lit(T, c, -0.1)), 0, 0.03, 0, false));                   // hem
      add(M(boxGeo(0.3, 0.05, 0.28), mat(acc), 0, 0.585, 0, false));                              // collar
      for (const s of [-1, 1]) pad(s, boxGeo(0.15, 0.07, 0.2), mat(st.pads ? acc : lit(T, c, -0.06)), 0.02 * -s, 0.0, 0);
      if (st.pockets) for (const s of [-1, 1]) add(M(boxGeo(0.12, 0.1, 0.03), mat(lit(T, c, -0.12)), s * 0.12, 0.2, 0.145, false));
      if (st.buttons) for (let i = 0; i < 4; i++) { for (const s of [-1, 1]) add(M(sphGeo(0.022, 4, 3), mat('#c8c8d0', { basic: true }), s * 0.06, 0.5 - i * 0.1, 0.145, false)); }
      if (st.check) for (let i = 0; i < 4; i++) { add(M(boxGeo(0.47, 0.03, 0.27), mat(st.check), 0, 0.12 + i * 0.13, 0, false)); add(M(boxGeo(0.03, 0.54, 0.275), mat(st.check), -0.15 + i * 0.1, 0.3, 0, false)); }
      if (st.leaves) for (const [x, y] of [[-0.15, 0.5], [0.12, 0.42], [-0.05, 0.22], [0.16, 0.18]]) { const l = add(M(coneGeo(0.045, 0.13, 4), mat(st.acc), x, y, 0.14, false)); l.rotation.x = Math.PI / 2; }
      break;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// LEGWEAR (attached to the limbs so it bends with them) — returns nothing; parts are tracked on h
// ---------------------------------------------------------------------------------------------
const LEGS = {
  leather_chaps: { k: 'chaps' }, studded_chaps: { k: 'chaps', studs: true }, drakescale_chaps: { k: 'chaps', scales: '#e05a30' },
  wizard_skirt: { k: 'skirt', trim: '#e0c050' }, mystic_bottom: { k: 'skirt', trim: '#d090ff' }, witch_skirt: { k: 'skirt', trim: '#8a4ac0' }, voidwalker_skirt: { k: 'skirt', trim: '#c060ff' },
  frostfang_greaves: { k: 'plate', acc: '#9fdcff' }, pharaoh_skirt: { k: 'kilt' }, angler_waders: { k: 'waders' }, chef_legs: { k: 'pants', check: true },
  lumberjack_legs: { k: 'pants' }, prospector_legs: { k: 'pants', knees: true }, gnarl_leggings: { k: 'pants', leaf: true }, delver_legs: { k: 'pants', knees: true },
};

export function buildLegs(T, h, id, c, track) {
  const { M, mat, boxGeo, cylGeo, coneGeo, sphGeo } = T;
  const b = base(id), st = LEGS[b] || (b.endsWith('platelegs') ? { k: 'plate' } : { k: 'pants' });
  const tier = tierOf(b), acc = tier ? TIER[tier].a : (st.acc || lit(T, c, 0.2));
  const both = (fn) => { for (const L of [h.legL, h.legR]) fn(L); };
  switch (st.k) {
    case 'plate':                                             // thigh plates, knee cops, shin guards, hip tassets
      both((L) => {
        track(L.thigh, M(boxGeo(0.2, 0.34, 0.21), mat(lit(T, c, 0.05)), 0, 0.03, 0, false));
        track(L.knee, M(sphGeo(0.095, 6, 4), mat(acc), 0, 0.0, 0.07, false));
        track(L.shin, M(boxGeo(0.18, 0.26, 0.19), mat(lit(T, c, -0.04)), 0, -0.04, 0.0, false));
        track(L.thigh, M(boxGeo(0.2, 0.04, 0.22), mat(acc), 0, 0.2, 0, false));
      });
      track(h.hips, M(boxGeo(0.46, 0.14, 0.3), mat(lit(T, c, -0.05)), 0, -0.05, 0, false));
      break;
    case 'chaps':                                             // leather panels down the sides of the legs with a belt
      both((L) => {
        track(L.thigh, M(boxGeo(0.06, 0.4, 0.2), mat(c), -0.1 * (L === h.legL ? -1 : 1), 0, 0, false));
        track(L.thigh, M(boxGeo(0.19, 0.4, 0.04), mat(lit(T, c, -0.05)), 0, 0, 0.1, false));
        track(L.shin, M(boxGeo(0.06, 0.36, 0.18), mat(c), -0.085 * (L === h.legL ? -1 : 1), 0, 0, false));
        if (st.studs) for (const y of [-0.12, 0.0, 0.12]) track(L.thigh, M(sphGeo(0.018, 4, 3), mat('#d8d8e0', { basic: true }), 0, y, 0.125, false));
        if (st.scales) for (const y of [-0.1, 0.05]) track(L.thigh, M(coneGeo(0.04, 0.07, 4), mat(st.scales), 0, y, 0.13, false)).rotation.x = Math.PI / 2;
      });
      break;
    case 'kilt':
      track(h.hips, M(cylGeo(0.22, 0.3, 0.3, 8), mat('#f2eadc'), 0, -0.14, 0, false));
      track(h.hips, M(cylGeo(0.305, 0.305, 0.04, 8), mat('#e0b030'), 0, -0.29, 0, false));
      both((L) => track(L.knee, M(boxGeo(0.17, 0.05, 0.18), mat('#e0b030'), 0, -0.1, 0, false)));
      break;
    case 'waders':                                            // thick waterproof trousers with straps
      both((L) => { track(L.thigh, M(boxGeo(0.2, 0.42, 0.21), mat(c), 0, 0, 0, false)); track(L.shin, M(boxGeo(0.19, 0.38, 0.2), mat(lit(T, c, -0.05)), 0, 0, 0, false)); });
      for (const s of [-1, 1]) track(h.hips, M(boxGeo(0.05, 0.5, 0.03), mat('#3a3a40'), s * 0.1, 0.3, 0.135, false));
      break;
    default:                                                  // trousers: belt, pockets, knee patches, checks, leaves
      both((L) => {
        if (st.knees) track(L.knee, M(boxGeo(0.17, 0.09, 0.05), mat(lit(T, c, -0.12)), 0, 0.0, 0.085, false));
        if (st.check) for (let i = 0; i < 3; i++) track(L.shin, M(boxGeo(0.155, 0.03, 0.165), mat('#202028'), 0, -0.1 + i * 0.1, 0, false));
        if (st.leaf) track(L.shin, M(coneGeo(0.04, 0.1, 4), mat('#4a9a3a'), 0, 0.05, 0.1, false)).rotation.x = Math.PI / 2;
      });
      track(h.hips, M(boxGeo(0.47, 0.06, 0.27), mat('#3a2a1a'), 0, 0.08, 0, false));
      break;
  }
}

/** Skirts / robe bottoms hang from the hips as one flared piece (always built, whatever the legs do). */
export function buildSkirt(T, h, id, c) {
  const { M, mat, cylGeo } = T;
  const st = LEGS[base(id)] || {};
  if (st.k !== 'skirt') return false;
  h.skirtG.add(M(cylGeo(0.21, 0.36, 0.7, 9), mat(c), 0, -0.34, 0, true));
  h.skirtG.add(M(cylGeo(0.365, 0.37, 0.05, 9), mat(st.trim), 0, -0.66, 0, false));
  h.skirtG.add(M(cylGeo(0.23, 0.23, 0.05, 9), mat(st.trim), 0, -0.02, 0, false));
  return true;
}

// ---------------------------------------------------------------------------------------------
// BOOTS (feet + a cuff just under the knee)
// ---------------------------------------------------------------------------------------------
export function buildBoots(T, h, id, c, track) {
  const { M, mat, boxGeo, cylGeo, coneGeo } = T;
  const b = base(id);
  const trim = /frostfang/.test(b) ? '#f4fbff' : /gilded|voidwalker|mystic/.test(b) ? '#e0c050' : /drakescale/.test(b) ? '#e05a30' : lit(T, c, 0.18);
  for (const L of [h.legL, h.legR]) {
    track(L.knee, M(boxGeo(0.18, 0.3, 0.19), mat(c), 0, -0.26, 0, false));                       // tall boot shaft
    track(L.knee, M(boxGeo(0.2, 0.05, 0.21), mat(trim), 0, -0.1, 0, false));                      // cuff
    track(L.knee, M(boxGeo(0.17, 0.1, 0.1), mat(lit(T, c, -0.08)), 0, -0.43, 0.11, false));        // toe cap
    track(L.knee, M(boxGeo(0.17, 0.03, 0.27), mat('#2a2018'), 0, -0.485, 0.04, false));            // sole
    if (/frostfang/.test(b)) track(L.knee, M(cylGeo(0.12, 0.1, 0.06, 7), mat('#f4fbff'), 0, -0.09, 0, false));
    if (/warden|voidwalker/.test(b)) track(L.knee, M(coneGeo(0.04, 0.12, 4), mat(trim), 0, -0.25, 0.1, false)).rotation.x = Math.PI / 2;
  }
}

// ---------------------------------------------------------------------------------------------
// CAPES (a shoulder yoke, clasps and a long hanging back panel)
// ---------------------------------------------------------------------------------------------
export function buildCape(T, h, id, c, trim) {
  const { M, mat, boxGeo, sphGeo } = T;
  const g = h.capeG;
  while (g.children.length > 1) g.remove(g.children[g.children.length - 1]);          // keep the base panel (h.cape) as child 0
  const b = base(id);
  const edge = trim || (b === 'quest_cape' ? '#d4a017' : b === 'cape_of_valor' ? '#fff0a0' : b === 'adventurer_cape' ? '#e8d28a' : lit(T, c, 0.22));
  g.add(M(boxGeo(0.48, 0.06, 0.07), mat(lit(T, c, -0.06)), 0, 0.02, 0.02, false));              // yoke across the shoulders
  g.add(M(boxGeo(0.42, 0.04, 0.045), mat(edge), 0, -0.8, 0, false));                              // bottom hem
  g.add(M(boxGeo(0.03, 0.8, 0.045), mat(edge), -0.2, -0.4, 0, false));                            // side trim
  g.add(M(boxGeo(0.03, 0.8, 0.045), mat(edge), 0.2, -0.4, 0, false));
  for (const s of [-1, 1]) g.add(M(sphGeo(0.035, 5, 4), mat('#e8d060', { basic: true }), s * 0.18, 0.02, 0.07, false));   // clasps
  if (/wraith/.test(b)) for (let i = 0; i < 5; i++) g.add(M(boxGeo(0.06, 0.12 + (i % 2) * 0.08, 0.03), mat(c), -0.17 + i * 0.085, -0.88, 0, false));   // ragged edge
  if (b === 'quest_cape' || b === 'cape_of_valor') g.add(M(boxGeo(0.12, 0.12, 0.05), mat('#d4a017', { basic: true }), 0, -0.38, -0.01, false));       // emblem
}

// ---------------------------------------------------------------------------------------------
// AMULETS
// ---------------------------------------------------------------------------------------------
export function buildNeck(T, h, id, c) {
  const { M, mat, boxGeo, sphGeo, coneGeo } = T;
  const G = h.neckG, chain = mat('#d8c060', { basic: true });
  for (let i = -3; i <= 3; i++) G.add(M(boxGeo(0.03, 0.03, 0.03), chain, i * 0.045, 0.56 - Math.abs(i) * 0.012 - (3 - Math.abs(i)) * 0.0, 0.14 + (3 - Math.abs(i)) * 0.004, false));
  G.add(M(boxGeo(0.02, 0.1, 0.02), chain, 0, 0.5, 0.145, false));
  G.add(M(boxGeo(0.1, 0.1, 0.03), mat('#8a7430'), 0, 0.43, 0.15, false));                         // setting
  const gem = /holy/.test(id) ? null : sphGeo(0.04, 5, 4);
  if (/holy/.test(id)) { G.add(M(boxGeo(0.03, 0.11, 0.03), mat('#f4f0e0', { basic: true }), 0, 0.43, 0.17, false)); G.add(M(boxGeo(0.09, 0.03, 0.03), mat('#f4f0e0', { basic: true }), 0, 0.45, 0.17, false)); }
  else G.add(M(gem, mat(c, { basic: true }), 0, 0.43, 0.17, false));
  if (/scarab/.test(id)) G.add(M(coneGeo(0.03, 0.05, 4), mat('#40c0a0', { basic: true }), 0, 0.39, 0.17, false));
}
