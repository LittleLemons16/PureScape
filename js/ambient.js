// ============================================================================
// PureScape — ambient.js
// Little touches of life: birds wheeling overhead, butterflies over the meadows
// (not in winter), hearth smoke from cottage chimneys, dust kicked up on paths,
// splashes when you wade, and the odd fish leaping from the water.
// Everything is cosmetic, pooled and only near the player.
// ============================================================================
import * as THREE from 'three';
import { G } from './config.js';
import { Audio } from './audio.js';
import { WB, regionAt, groundY, roadDist, waterLevelAt, heightAt, biomeAt } from './world.js';
import { isWinter } from './weather.js';

let ready = false;
const flocks = [], flies = [];
let smokeT = 0, dustT = 0, fishT = 4;

function makeBird() {
  const g = new THREE.Group();
  const m = new THREE.MeshLambertMaterial({ color: 0x2a2a30, side: THREE.DoubleSide });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.45), m); g.add(body);
  const wing = () => { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.12, 0.62, 0, 0, 0, 0, -0.14], 3)); geo.computeVertexNormals(); return new THREE.Mesh(geo, m); };
  const wl = wing(), wr = wing(); wr.scale.x = -1; g.add(wl); g.add(wr);
  g.userData = { wl, wr, ph: Math.random() * 6 };
  return g;
}
function makeFly(color) {
  const g = new THREE.Group();
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
  const w = () => { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.06, 0.16, 0, 0.1, 0.12, 0, -0.08, 0, 0, -0.04], 3)); geo.setIndex([0, 1, 2, 0, 2, 3]); return new THREE.Mesh(geo, m); };
  const a = w(), b = w(); b.scale.x = -1; g.add(a); g.add(b);
  g.userData = { a, b, ph: Math.random() * 6, home: new THREE.Vector3(), vel: new THREE.Vector3() };
  return g;
}
function init() {
  ready = true;
  for (let f = 0; f < 3; f++) {
    const birds = [];
    for (let i = 0; i < 5 + f; i++) { const b = makeBird(); b.visible = false; WB.scene.add(b); birds.push(b); }
    flocks.push({ birds, a: Math.random() * 6, r: 40 + f * 25, h: 26 + f * 6, sp: 0.06 + f * 0.015, cx: 0, cz: 0 });
  }
  const cols = [0xffd84a, 0xffffff, 0xff9a3a, 0x8ac8ff, 0xd88aff];
  for (let i = 0; i < 10; i++) { const fl = makeFly(cols[i % cols.length]); fl.visible = false; WB.scene.add(fl); flies.push(fl); }
}

export function updateAmbient(dt, night) {
  const p = G.player;
  if (!p || !G.started || !WB.scene) return;
  if (!ready) init();
  const t = G.time, px = p.pos.x, pz = p.pos.z;
  const reg = regionAt(px, pz), under = !!reg.dungeon, day = night < 0.45 && !under;
  // ---- a sheep bleats now and then when you are close to the flock ---------------------------------
  if (!under && t > (updateAmbient.nextBaa || 0)) {
    updateAmbient.nextBaa = t + 7 + Math.random() * 14;
    const near = G.enemies.filter((e) => !e.dead && e.def.model === 'sheep' && (e.pos.x - px) ** 2 + (e.pos.z - pz) ** 2 < 24 * 24);
    if (near.length) Audio.baa();
  }
  // ---- birds: loose V-ish flocks circling a point that drifts after you ----------------------------
  for (const f of flocks) {
    f.cx += (px - f.cx) * Math.min(1, dt * 0.05); f.cz += (pz - f.cz) * Math.min(1, dt * 0.05);
    f.a += dt * f.sp;
    const fx = f.cx + Math.cos(f.a) * f.r, fz = f.cz + Math.sin(f.a * 0.8) * f.r, dir = Math.atan2(-Math.sin(f.a) * f.r, Math.cos(f.a * 0.8) * 0.8 * f.r);
    f.birds.forEach((b, i) => {
      b.visible = day;
      if (!day) return;
      const side = (i % 2 ? 1 : -1) * Math.ceil(i / 2), back = Math.ceil(i / 2) * 1.6;
      b.position.set(fx + Math.cos(dir) * side * 1.4 - Math.sin(dir) * back, f.h + Math.sin(t * 0.7 + i) * 0.6, fz - Math.sin(dir) * side * 1.4 - Math.cos(dir) * back);
      b.rotation.y = dir;
      const flap = Math.sin(t * 9 + b.userData.ph) * 0.7 * (Math.sin(t * 0.6 + i) > -0.3 ? 1 : 0.15);   // flap, then glide
      b.userData.wl.rotation.z = flap; b.userData.wr.rotation.z = -flap;
    });
  }
  // ---- butterflies over grassland on summer days --------------------------------------------------
  const flyOK = day && !isWinter() && !G.weatherRaining;
  for (const fl of flies) {
    const u = fl.userData;
    if (!flyOK) { fl.visible = false; continue; }
    if (!fl.visible || fl.position.distanceToSquared(p.pos) > 30 * 30) {
      const a = Math.random() * 6.283, r = 6 + Math.random() * 16, x = px + Math.cos(a) * r, z = pz + Math.sin(a) * r;
      const b = biomeAt ? biomeAt(x, z) : 'grass';
      if (waterLevelAt(x, z) !== null || roadDist(x, z) < 2 || !/^(home|vale|glim|high|coast)$/.test(String(b))) { fl.visible = false; continue; }
      u.home.set(x, groundY(x, z) + 0.8, z); fl.position.copy(u.home); fl.visible = true;
    }
    u.ph += dt;
    u.vel.x += (Math.random() - 0.5) * dt * 6 + (u.home.x - fl.position.x) * dt * 0.4;
    u.vel.z += (Math.random() - 0.5) * dt * 6 + (u.home.z - fl.position.z) * dt * 0.4;
    u.vel.multiplyScalar(0.96);
    fl.position.x += u.vel.x * dt; fl.position.z += u.vel.z * dt;
    fl.position.y = groundY(fl.position.x, fl.position.z) + 0.7 + Math.sin(u.ph * 2.3) * 0.35;
    fl.rotation.y = Math.atan2(u.vel.x, u.vel.z);
    const w = Math.sin(u.ph * 22) * 1.1; u.a.rotation.z = w; u.b.rotation.z = -w;
  }
  if (!G.fx) return;
  // ---- hearth smoke from the cottages near you ------------------------------------------------------
  smokeT -= dt;
  if (smokeT <= 0 && !under) {
    smokeT = 0.35;
    for (const [x, y, z] of WB.W.chimneys || []) {
      if (Math.abs(x - px) > 55 || Math.abs(z - pz) > 55) continue;
      G.fx.burst(x + (Math.random() - 0.5) * 0.2, y, z + (Math.random() - 0.5) * 0.2, { count: 1, color: night > 0.5 ? 0x5a5a60 : 0x9a9a9e, speed: 0.15, up: 0.9, life: 3.2, size: 0.45, gravity: -0.12 });
    }
  }
  // ---- dust on paths and sand, splashes in shallow water --------------------------------------------
  dustT -= dt;
  if (p.moving && dustT <= 0 && !under) {
    dustT = p.running ? 0.22 : 0.4;
    const wl = waterLevelAt(px, pz);
    if (wl !== null && heightAt(px, pz) < wl) G.fx.burst(px, wl + 0.05, pz, { count: 4, color: 0xdff4ff, speed: 1.4, up: 1.6, life: 0.45, size: 0.12, gravity: 6 });
    else if (roadDist(px, pz) < 1.6 || /^(desert|coast)$/.test(biomeAt(px, pz))) G.fx.burst(px, p.pos.y + 0.08, pz, { count: 2, color: 0xb89a70, speed: 0.5, up: 0.35, life: 0.7, size: 0.22, gravity: -0.05 });
  }
  // ---- a fish leaps now and then in the water near you -------------------------------------------------
  fishT -= dt;
  if (fishT <= 0 && !under) {
    fishT = 5 + Math.random() * 9;
    for (let k = 0; k < 8; k++) {
      const a = Math.random() * 6.283, r = 6 + Math.random() * 18, x = px + Math.cos(a) * r, z = pz + Math.sin(a) * r, wl = waterLevelAt(x, z);
      if (wl === null || heightAt(x, z) > wl - 0.6) continue;
      G.fx.burst(x, wl + 0.1, z, { count: 3, color: 0x9ab8c8, speed: 1.6, up: 4.2, life: 0.7, size: 0.2, gravity: 11 });
      setTimeout(() => G.fx && G.fx.burst(x + 0.6, wl + 0.05, z, { count: 6, color: 0xe8f6ff, speed: 1.8, up: 1.6, life: 0.4, size: 0.12, gravity: 7 }), 600);
      break;
    }
  }
}
