// ============================================================================
// PureScape — weather.js
// Rain and storms any time of year; snow only during real-life winter (Dec–Feb).
// The weather follows the real-world clock in 8-minute slots, so every player in
// the same world sees the same sky. Everything can be switched off in Settings.
// ============================================================================
import * as THREE from 'three';
import { G, Bus, log, clamp, lerp } from './config.js';
import { regionAt, groundY, setTerrainWeather } from './world.js';

const SLOT_MS = 8 * 60 * 1000;
export const WEATHER = { type: 'clear', k: 0, target: 0 };   // k = 0..1 current intensity (smoothly fades in/out)
let rain = null, snow = null, last = '', area = { x: 0, z: 0 }, snowTex = null;

const hash = (n) => { let h = (n * 2654435761) >>> 0; h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13; return h >>> 0; };
/** Real-life winter in the northern hemisphere. */
export const isWinter = () => { const m = new Date().getMonth(); return m === 11 || m === 0 || m === 1; };
export function weatherAt(ms = Date.now()) {
  const slot = Math.floor(ms / SLOT_MS), r = hash(slot) % 100;
  if (isWinter()) return r < 32 ? { type: 'snow', i: r < 12 ? 1 : 0.65 } : { type: 'clear', i: 0 };
  return r < 12 ? { type: 'rain', i: 0.45 } : r < 20 ? { type: 'rain', i: 0.8 } : r < 24 ? { type: 'rain', i: 1.2 } : { type: 'clear', i: 0 };
}

function makeSnowTex() {
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const x = c.getContext('2d'), g = x.createRadialGradient(16, 16, 1, 16, 16, 15);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.5, 'rgba(255,255,255,0.7)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}
const BOX = { w: 44, h: 30 };
let splashes = [], splashT = 0, accum = 0, wet = 0, thin = 1, gcT = 0;
const gcache = new Map();
const HALF_BOX = BOX.w / 2, TOP = 18;
function build(scene) {
  const N = G.isMobile ? 380 : 800;       // fewer, slightly bigger flakes cost far less on weak GPUs than a thick blizzard
  // Drops live in WORLD space and stop at the real ground height, so they visibly land on the terrain
  const rp = new Float32Array(N * 6), rs = [], rg_y = new Float32Array(N);
  for (let i = 0; i < N; i++) { rs.push(18 + Math.random() * 8); rp.fill(0, i * 6, i * 6 + 6); rg_y[i] = -999; }
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
  rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xb8d4ee, transparent: true, opacity: 0.0, depthWrite: false, fog: false }));
  rain.userData = { N, speeds: rs, ground: rg_y, fresh: false }; rain.frustumCulled = false; rain.visible = false; rain.renderOrder = 20;
  scene.add(rain);
  const sp = new Float32Array(N * 3), ss = [], sg_y = new Float32Array(N);
  for (let i = 0; i < N; i++) { ss.push([1.4 + Math.random() * 1.6, Math.random() * 6]); sg_y[i] = -999; }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  snowTex = makeSnowTex();
  snow = new THREE.Points(sg, new THREE.PointsMaterial({ map: snowTex, size: 0.3, color: 0xffffff, transparent: true, opacity: 0.0, depthWrite: false, fog: false, sizeAttenuation: true }));
  snow.userData = { N, speeds: ss, ground: sg_y, fresh: false }; snow.frustumCulled = false; snow.visible = false; snow.renderOrder = 20;
  scene.add(snow);
  // a pool of little splash rings for rain hitting the ground
  const ring = new THREE.RingGeometry(0.06, 0.12, 12); ring.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xdff0ff, transparent: true, opacity: 0.45, depthWrite: false });   // one shared material: rings just grow and vanish
  for (let i = 0; i < 28; i++) {
    const m = new THREE.Mesh(ring, ringMat);
    m.visible = false; m.renderOrder = 19; scene.add(m); splashes.push({ m, t: 9 });
  }
}
function splash(x, y, z) {
  for (const s of splashes) if (s.t >= 0.28) { s.t = 0; s.m.position.set(x, y + 0.06, z); s.m.visible = true; return; }
}

export function initWeather() { if (G.scene && !rain) build(G.scene); }

const on = (k) => G.settings.weather !== false && G.settings[k] !== false;
/** Called every frame from main.js with the camera focus point. */
export function updateWeather(dt, cx, cy, cz) {
  if (!rain) return;
  if (G.settings.weather === false) {        // weather effects switched off: always clear, straight away (no fading out, no chat notes)
    if (WEATHER.k || wet || accum || rain.visible || snow.visible) {
      WEATHER.k = 0; WEATHER.target = 0; WEATHER.type = 'clear'; wet = 0; accum = 0; setTerrainWeather(0, 0);
      rain.visible = false; snow.visible = false; for (const sp of splashes) sp.m.visible = false;
    }
    G.weather = { type: 'clear', k: 0 }; last = 'clear';
    return;
  }
  const wa = G.weatherForce || weatherAt();
  let want = wa.type === 'rain' && on('rain') ? wa.i : wa.type === 'snow' && on('snow') && (isWinter() || G.weatherForce) ? wa.i : 0;
  const reg = regionAt(cx, cz);
  let indoors = !!reg.dungeon;
  if (!indoors && G.world && G.world.roofs) for (const r of G.world.roofs) if (!r.mesh.visible && cx > r.x0 - 0.5 && cx < r.x1 + 0.5 && cz > r.z0 - 0.5 && cz < r.z1 + 0.5) { indoors = true; break; }
  const type = want > 0 ? wa.type : WEATHER.type === 'clear' ? 'clear' : WEATHER.type;
  WEATHER.target = indoors ? 0 : want;
  WEATHER.k = lerp(WEATHER.k, WEATHER.target, 1 - Math.exp(-0.5 * dt));
  if (want > 0) WEATHER.type = wa.type;
  else if (WEATHER.k < 0.02) WEATHER.type = 'clear';
  G.weather = { type: WEATHER.type, k: WEATHER.k };
  // a short chat note when the weather turns (not while indoors)
  const label = want > 0 ? wa.type : 'clear';
  if (label !== last) {
    if (last !== '' && !indoors) {
      if (label === 'rain') log('☔ It starts to rain.', { color: '#9fd0ff' });
      else if (label === 'snow') log('❄️ Snow begins to fall — a winter treat!', { color: '#e8f4ff' });
      else if (last === 'rain') log('The rain eases off.', { color: '#9fd0ff' });
      else if (last === 'snow') log('The snow stops falling.', { color: '#e8f4ff' });
    }
    last = label;
  }
  const isRain = WEATHER.type === 'rain', isSnow = WEATHER.type === 'snow';
  const k = WEATHER.k;
  // the ground gets darker and shinier in rain, and slowly turns white in snow (and dries / melts afterwards)
  wet = lerp(wet, isRain ? k : 0, 1 - Math.exp(-(isRain ? 0.25 : 0.05) * dt));
  accum = lerp(accum, isSnow ? Math.min(1, k) : 0, 1 - Math.exp(-(isSnow ? 0.05 : 0.02) * dt));
  setTerrainWeather(wet, accum);
  rain.visible = isRain && k > 0.01; snow.visible = isSnow && k > 0.01;
  if (!rain.visible && !snow.visible) { for (const sp of splashes) sp.m.visible = false; return; }
  // splash rings: expand and fade
  for (const sp of splashes) if (sp.t < 0.28) { sp.t += dt; const k2 = sp.t / 0.28; sp.m.scale.setScalar(1 + k2 * 3.2); if (k2 >= 1) sp.m.visible = false; }
  // ground heights are cached per 2-unit cell (terrain lookups are the expensive part of respawning a drop)
  gcT += dt; if (gcT > 6 || gcache.size > 900) { gcache.clear(); gcT = 0; }
  const place = (x, z) => { const key = (Math.round(x / 2) + 4096) * 8192 + Math.round(z / 2) + 4096; let h = gcache.get(key); if (h === undefined) { h = groundY(x, z); gcache.set(key, h); } return h; };
  // slow device? thin the weather out automatically so the game stays smooth
  const fpsNow = G.fps || 60; thin = lerp(thin, fpsNow < 28 ? 0.35 : fpsNow < 40 ? 0.65 : 1, 1 - Math.exp(-0.3 * dt));
  if (rain.visible) {
    rain.material.opacity = Math.min(0.6, 0.15 + k * 0.4);
    const pos = rain.geometry.attributes.position, A = pos.array, U = rain.userData, n = Math.floor(U.N * clamp(k / 1.2 + 0.25, 0.25, 1) * thin);
    rain.geometry.setDrawRange(0, n * 2);
    splashT = 0;
    for (let i = 0; i < n; i++) {
      let x = A[i * 6], y = A[i * 6 + 1], z = A[i * 6 + 2];
      if (U.ground[i] === -999 || Math.abs(x - cx) > HALF_BOX || Math.abs(z - cz) > HALF_BOX) {
        x = cx + (Math.random() - 0.5) * BOX.w; z = cz + (Math.random() - 0.5) * BOX.w;
        U.ground[i] = place(x, z); y = U.ground[i] + 1 + Math.random() * (cy + TOP - U.ground[i]);
      } else {
        y -= U.speeds[i] * dt * (0.8 + k * 0.4);
        if (y <= U.ground[i]) {                                   // it hit the ground: splash, then fall again from above
          if (Math.abs(x - cx) < 16 && Math.abs(z - cz) < 16 && Math.random() < 0.12 + 0.2 * k) splash(x, U.ground[i], z);
          x = cx + (Math.random() - 0.5) * BOX.w; z = cz + (Math.random() - 0.5) * BOX.w;
          U.ground[i] = place(x, z); y = cy + TOP - Math.random() * 3;
        }
      }
      A[i * 6] = x; A[i * 6 + 1] = y; A[i * 6 + 2] = z; A[i * 6 + 3] = x - 0.06; A[i * 6 + 4] = y - 0.7; A[i * 6 + 5] = z;
    }
    pos.needsUpdate = true;
  }
  if (snow.visible) {
    snow.material.opacity = Math.min(0.95, 0.4 + k * 0.55);
    const pos = snow.geometry.attributes.position, A = pos.array, U = snow.userData, n = Math.floor(U.N * clamp(k + 0.2, 0.25, 1) * thin), t = G.time;
    snow.geometry.setDrawRange(0, n);
    for (let i = 0; i < n; i++) {
      let x = A[i * 3], y = A[i * 3 + 1], z = A[i * 3 + 2];
      if (U.ground[i] === -999 || Math.abs(x - cx) > HALF_BOX || Math.abs(z - cz) > HALF_BOX) {
        x = cx + (Math.random() - 0.5) * BOX.w; z = cz + (Math.random() - 0.5) * BOX.w;
        U.ground[i] = place(x, z); y = U.ground[i] + 0.5 + Math.random() * (cy + TOP - U.ground[i]);
      } else {
        y -= U.speeds[i][0] * dt * 0.7;
        x += Math.sin(t * 0.8 + U.speeds[i][1]) * dt * 0.6;
        if (y <= U.ground[i] + 0.04) {                            // landed: the flake settles into the snow cover
          x = cx + (Math.random() - 0.5) * BOX.w; z = cz + (Math.random() - 0.5) * BOX.w;
          U.ground[i] = place(x, z); y = cy + TOP - Math.random() * 3;
        }
      }
      A[i * 3] = x; A[i * 3 + 1] = y; A[i * 3 + 2] = z;
    }
    pos.needsUpdate = true;
  }
}
