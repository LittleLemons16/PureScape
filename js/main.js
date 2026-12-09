// ============================================================================
// PureScape — main.js
// Engine bootstrap: renderer, scene, sky dome, day/night lighting, fog,
// particle system, login & character creation, HUD wiring, 0.6s game tick
// and the 60 FPS render loop.
// ============================================================================
import * as THREE from 'three';
import { G, CONFIG, GFX, GFX_LEVELS, gfx, Bus, $, log, clamp, lerp, smoothstep, sanitizeName, detectMobile, formatNum, escapeHtml } from './config.js';
import { Audio } from './audio.js';
import { renderSkillsTab, updateXpTracker, combatLevel, levelForXp, combatLevelFrom, SKILLS } from './skills.js';
import { renderInventory, renderEquipment, renderQuests, updateQuestTracker, openModal, closeModal, isDialogueOpen, closeDialogue, dialogueAnchor, hideContextMenu, getIcon } from './inventory.js';
import { listCharacters, loadCharacter, applySave, startAutosave, saveGame, exportSave, importSave, loadSettings, saveSettings, deleteCharacter, listBackups, restoreBackup } from './save.js';
import { setUnderground, groundY, riverX as riverXNow, setTerrainDetail, updateWaterLighting, buildWorld, updateWorld, drawMinimap, regionAt, preloadChunks } from './world.js';
import { createLocalPlayer, updatePlayer, playerTick, createHumanoid, setHumanoidGear, animateModel } from './player.js';
import { skillTick } from './gathering.js';
import { toggleQuickPrayers, spawnEnemies, combatTick, updateCombat, renderCombatTab, renderPrayerTab, renderSpellbook } from './combat.js';
import { initControls, updateControls, getMoveInput, cam, setJoystick } from './controls.js';
import { initNetwork, updateNetwork, probeWorlds } from './network.js';
import { initWorldMap } from './map.js';
import { initTiles, updateTiles } from './tiles.js';
import { initWeather, updateWeather } from './weather.js';
import { fx as fxOpts, applyFx, initFxLights, updateFxLights, setFxApplyHook, openGraphicsSettings } from './hdfx.js';
import { updateAttention } from './attention.js';
import { updateAmbient } from './ambient.js';
import { updatePureLite, pl, plOn, setPL, PL_FEATURES } from './purelite.js';
import { renderFriendsTab, friendsTabHidden, initFriends, renderMenuFriends } from './friends.js';
import './content.js';
import { matches, ACTIONS, getKeys, setKey, resetKeys, keyLabel, canBind } from './keybinds.js';
import { initCursors, applyCursorSetting } from './cursors.js';
import { initSkills2 } from './skills2.js';
import { initGuides } from './guides.js';
import { initSlayer } from './slayer.js';
import { initDeathRules } from './deathrules.js';
import { initFarming } from './farming.js';
import { initHerblore } from './herblore.js';
import { initConstruction } from './construction.js';
import { initSiege } from './siege.js';
import { initDiaries } from './diaries.js';
import { initRaid } from './raid.js';
import { initClues } from './clues.js';
import { startCoach } from './coach.js';
import { initHunter } from './hunter.js';
import { initBosses } from './bosses.js';
import { initBannerWars } from './bannerwars.js';
import { initSailing, updateSailing } from './sailing.js';
import { initParty } from './party.js';
import { initEvents, updateEvents } from './events.js';
import { initAchievements, updatePet } from './achievements.js';
import { initQuests2 } from './quests2.js';
import { initCloud, cloudConfigured, cloudSignedIn, cloudEmail, cloudSignUp, cloudSignIn, cloudSignOut, cloudReset, cloudSync } from './cloud.js';
import { initGE } from './ge.js';
import { initHudEdit, enterHudEdit, resetHudPart } from './hudedit.js';

window.__gameBooted = true;

// ============================================================================
// RENDERER / SCENE
// ============================================================================
const canvas = $('game-canvas');
let renderer, scene, camera, sun, hemi, ambient, sky, stars, sunSprite, moonSprite;
const clock = new THREE.Clock();
const fogDay = new THREE.Color(), tmpC = new THREE.Color();

function setupRenderer() {
  const dm = detectMobile();
  G.isMobile = dm.mobile;
  G.isTouch = dm.touch;
  document.body.classList.toggle('mobile', G.isMobile);
  document.body.classList.toggle('desktop', !G.isMobile);
  const saved = loadSettings();
  G.settings.gfx = G.isMobile ? 'low' : 'high';
  G.settings.joystick = G.isMobile;
  if (saved) Object.assign(G.settings, saved);
  if (G.isMobile && G.settings.joystick === false && !G.settings.joystickChosen) G.settings.joystick = true;   // on a phone the joystick is on unless you switched it off yourself
  // HUD size: 100% for everyone unless they chose a size themselves. (Older saves used "auto", which could start at 110%+.)
  if (!saved || saved.uiV !== 2) {
    G.settings.uiV = 2;
    if (!saved || saved.uiAuto !== false) { G.settings.uiAuto = false; G.settings.uiScale = 1; }
  }
  if (typeof G.settings.toasts !== 'boolean') G.settings.toasts = G.isMobile; // on-screen alerts: on for phones, off for PC by default
  if (!GFX[G.settings.gfx]) G.settings.gfx = G.isMobile ? 'low' : 'high';
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !G.isMobile, powerPreference: 'high-performance', alpha: false });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.type = THREE.PCFShadowMap;   // (soft PCF costs several times more per pixel for a barely visible difference)
  scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xbfd8ea, 60, 190);
  camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 900);
  camera.position.set(0, 20, 30);
  G.renderer = renderer; G.scene = scene; G.camera = camera;
  detectAndApply(!G.settings.detected);

  hemi = new THREE.HemisphereLight(0xcfe8ff, 0x4a5a2a, 0.75);
  scene.add(hemi);
  ambient = new THREE.AmbientLight(0xffffff, 0.18);
  scene.add(ambient);
  sun = new THREE.DirectionalLight(0xfff2d8, 1.5);
  sun.position.set(40, 80, 20);
  sun.shadow.camera.left = -38; sun.shadow.camera.right = 38; sun.shadow.camera.top = 38; sun.shadow.camera.bottom = -38;
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 220;
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);

  // Sky dome
  sky = new THREE.Mesh(new THREE.SphereGeometry(500, 24, 12), new THREE.ShaderMaterial({
    uniforms: { top: { value: new THREE.Color('#4f95d8') }, horizon: { value: new THREE.Color('#cfe6f5') }, bottom: { value: new THREE.Color('#8aa0a8') } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom; varying vec3 vDir;
      void main(){ float h = vDir.y; vec3 c = h > 0.0 ? mix(horizon, top, pow(clamp(h,0.0,1.0), 0.55)) : mix(horizon, bottom, clamp(-h*3.0,0.0,1.0)); gl_FragColor = vec4(c,1.0);
      #include <colorspace_fragment>
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  }));
  sky.renderOrder = -10;
  scene.add(sky);
  const sp = [];
  for (let i = 0; i < 700; i++) {
    const th = Math.random() * Math.PI * 2, ph = Math.random() * Math.PI * 0.48;
    sp.push(Math.cos(th) * Math.sin(ph) * 480, Math.cos(ph) * 480, Math.sin(th) * Math.sin(ph) * 480);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false }));
  scene.add(stars);
  const disc = (color, glow) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const x = cv.getContext('2d');
    const g = x.createRadialGradient(64, 64, 10, 64, 64, 64);
    g.addColorStop(0, color); g.addColorStop(0.35, color); g.addColorStop(0.4, glow); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false }));
    s.scale.set(60, 60, 1);
    scene.add(s);
    return s;
  };
  sunSprite = disc('#fff8e0', 'rgba(255,220,140,0.35)');
  moonSprite = disc('#e8eef8', 'rgba(160,180,220,0.25)');
  moonSprite.scale.set(36, 36, 1);

  buildSkyExtras();
  G.fx = new Particles(scene);
  applyGraphics();
  onResize();
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', () => setTimeout(onResize, 250));
  if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);
}

function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  applyPixelRatio();
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (G.settings.uiAuto) { const v = autoUiScale(); if (v !== G.settings.uiScale) { G.settings.uiScale = v; applyUiScale(); } }
  if (G.fx) G.fx.setScale(h * renderer.getPixelRatio());
}

// ============================================================================
// DEVICE DETECTION & AUTO-OPTIMISE
// ============================================================================
let renderScale = 1;            // dynamic resolution multiplier (0.6 – 1)
const device = { info: '', gpu: '', preset: 'high' };

function readGpuName() {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return String((ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || '');
  } catch (e) { return ''; }
}
/** Pick a sensible graphics preset from the device's capabilities. */
function chooseGfxPreset() {
  const gpu = device.gpu;
  const mem = navigator.deviceMemory || 0;            // GB (Chromium only)
  const cores = navigator.hardwareConcurrency || 4;
  const dpr = window.devicePixelRatio || 1;
  const px = Math.max(screen.width, screen.height) * dpr * Math.min(screen.width, screen.height) * dpr;
  if (/swiftshader|llvmpipe|software|basic render|softpipe/i.test(gpu)) return 'low';
  if (G.isMobile) {
    const adreno = /adreno.*?(\d{3})/i.exec(gpu);
    const strong = (adreno && Number(adreno[1]) >= 700) || /apple/i.test(gpu) || /mali-g(7\d|8\d|9\d)|immortalis/i.test(gpu);
    if (strong && cores >= 6 && (!mem || mem >= 4)) return 'medium';
    return 'low';
  }
  if (cores <= 2 || (mem && mem <= 2)) return 'low';
  if (cores <= 4 || (mem && mem <= 4)) return 'medium';
  if (/intel/i.test(gpu) && !/arc/i.test(gpu)) return px > 4.5e6 ? 'medium' : 'high';
  if (/nvidia|geforce|rtx|gtx|radeon (rx|pro)|apple m\d|arc/i.test(gpu) && cores >= 8 && (!mem || mem >= 8)) return 'ultra';
  return 'high';
}
/** HUD size that suits the current viewport. */
function autoUiScale() {
  const w = window.innerWidth, h = window.innerHeight;
  const s = Math.min(w, h);
  if (G.isMobile) return s < 360 ? 0.8 : s < 400 ? 0.9 : s < 500 ? 1 : s < 700 ? 1.1 : 1.2;
  return s < 600 ? 0.9 : s < 900 ? 1 : s < 1200 ? 1.1 : s < 1500 ? 1.2 : 1.3;
}
function describeDevice() {
  const dpr = window.devicePixelRatio || 1;
  device.info = `${Math.round(screen.width * dpr)}×${Math.round(screen.height * dpr)} px (${window.innerWidth}×${window.innerHeight} view @ ${dpr.toFixed(dpr % 1 ? 2 : 0)}×) · ${G.isMobile ? 'Phone / tablet' : 'Desktop'}${device.gpu ? ' · ' + device.gpu.replace(/ANGLE \(|\)$/g, '').slice(0, 48) : ''}`;
}
function detectAndApply(firstLaunch) {
  device.gpu = readGpuName();
  if (firstLaunch) {
    G.settings.gfx = chooseGfxPreset();
    G.settings.joystick = G.isMobile;
    G.settings.autoOptimize = true;
    G.settings.uiAuto = false;
    G.settings.uiScale = 1;
    G.settings.phoneLayoutPending = G.isMobile;     // first launch on a phone: use the recommended HUD layout once the HUD exists
    G.settings.detected = true;
  }
  if (G.settings.uiAuto) G.settings.uiScale = autoUiScale();
  describeDevice();
  applyUiScale();
  if (firstLaunch) saveSettings();
}
export function redetectDevice() {
  renderScale = 1;
  detectAndApply(true);
  applyGraphics();
  setJoystick(G.settings.joystick);
}

// Dynamic resolution: lower the render scale if the frame rate drops, restore it when there is headroom.
let fpsAcc = 0, fpsFrames2 = 0, goodWindows = 0;
function adaptResolution(rawDt) {
  if (!G.settings.autoOptimize) { if (renderScale !== 1) { renderScale = 1; applyPixelRatio(); } return; }
  if (rawDt > 0.5) { fpsAcc = 0; fpsFrames2 = 0; return; } // tab was hidden / stalled
  fpsAcc += rawDt; fpsFrames2++;
  if (fpsAcc < 2) return;
  const fps = fpsFrames2 / fpsAcc;
  fpsAcc = 0; fpsFrames2 = 0;
  const target = Number(G.settings.fpsCap ?? 60) || 60;   // judge smoothness against the chosen frame-rate limit
  if (fps < target * 0.7 && renderScale > 0.6) { renderScale = Math.max(0.6, renderScale - 0.1); goodWindows = 0; applyPixelRatio(); }
  else if (fps > target * 0.95) { if (++goodWindows >= 3 && renderScale < 1) { renderScale = Math.min(1, renderScale + 0.1); goodWindows = 0; applyPixelRatio(); } }
  else goodWindows = 0;
}
function applyPixelRatio() {
  const q = gfx();
  const w = window.innerWidth, h = window.innerHeight;
  let pr = Math.min(window.devicePixelRatio || 1, q.pixelRatio);
  pr = Math.min(pr, Math.sqrt((q.maxPixels || 4.5e6) / Math.max(1, w * h)));
  const final = pr * renderScale;
  renderer.setPixelRatio(Number.isFinite(final) ? Math.max(0.5, final) : 1);
  renderer.setSize(w, h, false);
  if (G.fx) G.fx.setScale(h * renderer.getPixelRatio());
}

export function applyUiScale() {
  const v = clamp(Math.round((G.settings.uiScale || 1) * 10) / 10, 0.7, 1.4);
  G.settings.uiScale = v;
  document.documentElement.style.setProperty('--ui', String(v));
}

function applyGraphics() {
  const q = gfx();
  const wasShadow = renderer.shadowMap.enabled;
  renderer.shadowMap.enabled = q.shadows;
  sun.castShadow = q.shadows;
  const sc = sun.shadow.camera;
  sc.left = -q.shadowRange; sc.right = q.shadowRange; sc.top = q.shadowRange; sc.bottom = -q.shadowRange;
  sc.updateProjectionMatrix();
  const size = G.isMobile ? Math.min(q.shadowSize, 2048) : q.shadowSize;
  if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); sun.shadow.map?.dispose(); sun.shadow.map = null; }
  if (wasShadow !== q.shadows) scene.traverse((o) => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.needsUpdate = true; }); });
  camera.far = q.far * fxOpts().draw;
  camera.updateProjectionMatrix();
  // HD: filmic tone mapping + detailed ground. Off = the classic flat low-poly look.
  const hd = G.settings.hd !== false;
  const tm = hd ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
  if (renderer.toneMapping !== tm) { renderer.toneMapping = tm; scene.traverse((o) => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.needsUpdate = true; }); }); }
  renderer.toneMappingExposure = hd ? 1.18 : 1;
  applyFx(renderer, sun, camera);
  onResize();
}

// ============================================================================
// PARTICLES
// ============================================================================
class Particles {
  constructor(sc) {
    this.max = 1500;
    this.pos = new Float32Array(this.max * 3);
    this.col = new Float32Array(this.max * 3);
    this.size = new Float32Array(this.max);
    this.alpha = new Float32Array(this.max);
    this.vel = new Float32Array(this.max * 3);
    this.life = new Float32Array(this.max);
    this.maxLife = new Float32Array(this.max);
    this.grav = new Float32Array(this.max);
    this.baseSize = new Float32Array(this.max);
    this.next = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 800 } },
      vertexShader: `attribute vec3 aColor; attribute float aSize; attribute float aAlpha; uniform float uScale; varying vec3 vC; varying float vA;
        void main(){ vC = aColor; vA = aAlpha; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = min(aSize * uScale / max(0.1, -mv.z), 72.0); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vC; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(vC, vA * (1.0 - d * 1.8));
        #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 20;
    sc.add(this.points);
    this.c = new THREE.Color();
    this.timers = [];
  }
  setScale(h) { this.mat.uniforms.uScale.value = h * 0.5; }
  burst(x, y, z, o = {}) {
    let n = o.count || 10;
    n = Math.max(1, Math.round(n * gfx().particles));
    this.c.set(o.color ?? 0xffffff);
    const sp = o.speed ?? 2, up = o.up ?? 2;
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.max;
      const a = Math.random() * Math.PI * 2, r = Math.random() * sp;
      this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
      this.vel[i * 3] = Math.cos(a) * r; this.vel[i * 3 + 1] = up * (0.5 + Math.random() * 0.7); this.vel[i * 3 + 2] = Math.sin(a) * r;
      if (o.dir) { const j = 0.75 + Math.random() * 0.5; this.vel[i * 3] += o.dir[0] * j; this.vel[i * 3 + 1] += o.dir[1] * j; this.vel[i * 3 + 2] += o.dir[2] * j; }   // a directed stream (breath, sprays)
      const cc = o.colors ? tmpC.set(o.colors[k % o.colors.length]) : this.c;
      this.col[i * 3] = cc.r; this.col[i * 3 + 1] = cc.g; this.col[i * 3 + 2] = cc.b;
      this.life[i] = this.maxLife[i] = (o.life ?? 1) * (0.7 + Math.random() * 0.6);
      this.baseSize[i] = o.size ?? 0.2;
      this.grav[i] = o.gravity ?? 6;
    }
  }
  levelUp(pos) {
    const cols = [0xffd24a, 0xff5a5a, 0x5affa0, 0x5ab4ff, 0xff8af0, 0xffffff];
    for (let i = 0; i < 6; i++) {
      this.timers.push({ at: G.time + i * 0.22, fn: () => {
        const a = Math.random() * Math.PI * 2;
        const x = pos.x + Math.cos(a) * 1.5, z = pos.z + Math.sin(a) * 1.5;
        this.burst(x, pos.y + 3.5 + Math.random() * 1.5, z, { count: 40, color: cols[i % cols.length], speed: 4, up: 1.5, life: 1.2, size: 0.28, gravity: 3 });
      } });
    }
    for (let k = 0; k < 36; k++) {
      const a = (k / 36) * Math.PI * 2;
      this.burst(pos.x + Math.cos(a) * 0.9, pos.y + 0.2, pos.z + Math.sin(a) * 0.9, { count: 2, color: 0xffd24a, speed: 0.4, up: 3.5, life: 1.4, size: 0.3, gravity: 0.5 });
    }
  }
  update(dt) {
    for (let i = this.timers.length - 1; i >= 0; i--) if (G.time >= this.timers[i].at) { const t = this.timers.splice(i, 1)[0]; t.fn(); }
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { if (this.alpha[i] !== 0) { this.alpha[i] = 0; this.size[i] = 0; } continue; }
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.maxLife[i]);
      this.vel[i * 3 + 1] -= this.grav[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.alpha[i] = Math.min(1, k * 1.6);
      this.size[i] = this.baseSize[i] * (0.4 + k * 0.6);
    }
    const a = this.geo.attributes;
    a.position.needsUpdate = true; a.aColor.needsUpdate = true; a.aSize.needsUpdate = true; a.aAlpha.needsUpdate = true;
  }
}

// ============================================================================
// DAY / NIGHT
// ============================================================================
const SKY = {
  dayTop: new THREE.Color('#4f95d8'), dayHor: new THREE.Color('#cfe6f5'),
  duskTop: new THREE.Color('#3a4a8a'), duskHor: new THREE.Color('#f2a066'),
  nightTop: new THREE.Color('#050a1c'), nightHor: new THREE.Color('#1c2440'),
  crypt: new THREE.Color('#1a1424'), ash: new THREE.Color('#3a2418'),
};
let nightF = 0, darkF = 0, regionDark = 0;
// ---------------------------------------------------------------------------
// Clouds & northern lights
// ---------------------------------------------------------------------------
const clouds = [];
let aurora = null;
function cloudTexture(seed) {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 128;
  const x = cv.getContext('2d');
  let r = seed;
  const rnd = () => { r = (r * 9301 + 49297) % 233280; return r / 233280; };
  for (let i = 0; i < 14; i++) {
    const cx = 40 + rnd() * 176, cy = 54 + rnd() * 34, rad = 20 + rnd() * 34;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, rad);
    g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.6, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.beginPath(); x.arc(cx, cy, rad, 0, Math.PI * 2); x.fill();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function buildSkyExtras() {
  const texes = [1, 2, 3, 4].map((k) => cloudTexture(k * 7919));
  for (let i = 0; i < 26; i++) {
    const m = new THREE.SpriteMaterial({ map: texes[i % 4], transparent: true, depthWrite: false, fog: false, opacity: 0.85 });
    const sp = new THREE.Sprite(m);
    const w = 70 + Math.random() * 90;
    sp.scale.set(w, w * 0.42, 1);
    sp.position.set((Math.random() - 0.5) * 900, 85 + Math.random() * 40, (Math.random() - 0.5) * 900);
    sp.renderOrder = -5;
    scene.add(sp);
    clouds.push(sp);
  }
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uAlpha: { value: 0 } },
    vertexShader: `uniform float uTime; varying vec2 vUv;
      void main(){ vUv = uv; vec3 p = position; p.y += sin(p.x * 0.018 + uTime * 0.35) * 12.0; p.z += sin(p.x * 0.011 + uTime * 0.2) * 40.0;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
    fragmentShader: `uniform float uTime; uniform float uAlpha; varying vec2 vUv;
      void main(){ vec3 c = mix(vec3(0.2, 1.0, 0.55), vec3(0.6, 0.35, 1.0), vUv.y);
      float a = uAlpha * smoothstep(0.0, 0.25, vUv.y) * (1.0 - vUv.y) * (0.55 + 0.45 * sin(vUv.x * 60.0 + uTime * 1.5));
      gl_FragColor = vec4(c * 0.9, a); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  });
  aurora = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(600, 80, 80, 1), mat);
    m.position.set((i - 1) * 140, i * 18, -i * 60);
    m.rotation.y = (i - 1) * 0.25;
    aurora.add(m);
  }
  aurora.visible = false;
  scene.add(aurora);
  aurora.userData.mat = mat;
}
function updateSkyExtras(dt, day, hidden = false) {
  const cx = camera.position.x, cz = camera.position.z;
  const tint = 0.32 + 0.68 * day;
  for (const c of clouds) {
    c.position.x += dt * 4;
    if (c.position.x - cx > 450) c.position.x -= 900; else if (c.position.x - cx < -450) c.position.x += 900;
    if (c.position.z - cz > 450) c.position.z -= 900; else if (c.position.z - cz < -450) c.position.z += 900;
    c.material.color.setScalar(tint);
    c.visible = !hidden;
    c.material.opacity = 0.55 + 0.3 * day;
  }
  const p = G.player;
  const north = p ? THREE.MathUtils.smoothstep(-p.pos.z, 230, 330) : 0;
  const a = north * smoothstep(0.55, 0.9, nightF);
  aurora.visible = a > 0.01;
  if (aurora.visible) {
    aurora.userData.mat.uniforms.uAlpha.value = a * 0.8;
    aurora.userData.mat.uniforms.uTime.value = G.time;
    aurora.position.set(cx, 150, cz - 320);
  }
}

function updateDayNight(dt) {
  G.dayPhase = ((G.time + G.dayOffset) / CONFIG.DAY_LENGTH) % 1;
  const ang = G.dayPhase * Math.PI * 2;
  const sunH = Math.sin(ang);
  const day = smoothstep(-0.12, 0.3, sunH);
  const dusk = clamp(1 - Math.abs(sunH) * 4, 0, 1) * (sunH > -0.25 ? 1 : 0);
  nightF = 1 - day;
  const p = G.player;
  const reg = p ? regionAt(p.pos.x, p.pos.z) : { dark: 0 };
  regionDark = lerp(regionDark, reg.dark || 0, 1 - Math.exp(-1.5 * dt));
  darkF = regionDark;
  const top = tmpC.copy(SKY.nightTop).lerp(SKY.dayTop, day).lerp(SKY.duskTop, dusk * 0.6);
  sky.material.uniforms.top.value.copy(top);
  const hor = new THREE.Color().copy(SKY.nightHor).lerp(SKY.dayHor, day).lerp(SKY.duskHor, dusk * 0.7);
  if (darkF > 0.01) hor.lerp(reg.wild ? SKY.ash : SKY.crypt, darkF * 0.8);
  sky.material.uniforms.horizon.value.copy(hor);
  sky.material.uniforms.bottom.value.copy(hor).multiplyScalar(0.7);
  fogDay.copy(hor);
  scene.fog.color.copy(fogDay);
  const fo = fxOpts();
  const wx = G.weather ? G.weather.k * (G.weather.type === 'snow' ? 0.6 : 1) : 0;
  if (wx > 0.01) { hor.lerp(G.weather.type === 'snow' ? WX_SNOW : WX_RAIN, 0.55 * wx); scene.fog.color.copy(hor); sky.material.uniforms.horizon.value.copy(hor); sky.material.uniforms.top.value.lerp(WX_TOP, 0.5 * wx); }
  const far = gfx().fog * fo.draw * lerp(1, 0.4, darkF) * (1 - 0.3 * wx);
  scene.fog.near = far * Math.min(0.9, 0.5 / fo.fog);   // clear view out to half the draw distance, then a soft fade (like OSRS's draw-distance haze)
  scene.fog.far = far;
  scene.background = null;
  // Lights
  const light = lerp(1, 0.55, darkF);
  sun.intensity = (0.25 + 1.45 * day) * light;
  sun.color.setRGB(1, lerp(0.75, 0.95, day), lerp(0.6, 0.85, day)).lerp(new THREE.Color(0.6, 0.7, 1), nightF);
  hemi.intensity = (0.45 + 0.5 * day) * light * (1 + (1 - fxOpts().shadowStr) * 0.5) * (1 + 0.1 * wx);
  sun.intensity *= (1 - (1 - fxOpts().shadowStr) * 0.3) * (1 - 0.45 * wx);
  ambient.intensity = 0.12 + 0.1 * nightF;
  const target = p ? p.pos : new THREE.Vector3();
  const sdir = new THREE.Vector3(Math.cos(ang) * 0.8, Math.max(0.25, Math.abs(sunH)), 0.45).normalize();
  sun.position.set(target.x + sdir.x * 90, target.y + sdir.y * 90, target.z + sdir.z * 90);
  sun.target.position.copy(target);
  sun.target.updateMatrixWorld();
  { const hd = G.settings.hd !== false && fxOpts().water; const sc = sun.color.clone().multiplyScalar(Math.max(0.2, day)); updateWaterLighting(sdir, scene.fog.color.clone().lerp(new THREE.Color('#8ec6f4'), 0.35 * day), sc, hd); document.body.classList.toggle('hd-on', G.settings.hd !== false && !G.isMobile); }
  sky.position.copy(camera.position);
  stars.position.copy(camera.position);
  stars.material.opacity = smoothstep(0.5, 1, nightF);
  sunSprite.position.set(camera.position.x + Math.cos(ang) * 420, camera.position.y + sunH * 420, camera.position.z + 120);
  sunSprite.visible = sunH > -0.15;
  moonSprite.position.set(camera.position.x - Math.cos(ang) * 420, camera.position.y - sunH * 420, camera.position.z - 120);
  moonSprite.visible = sunH < 0.15;
  // Dungeons: no sky, close dark fog, torch-lit
  const inDungeon = !!reg.dungeon;
  setUnderground(inDungeon);
  sky.visible = !inDungeon;
  stars.visible = !inDungeon;
  if (inDungeon && reg.under) {
    // the mines are worked places, well lit by lamps: bright, with a warm dusty haze far off instead of a black wall
    scene.fog.color.set(0x3a2e22);
    scene.fog.near = 45;
    scene.fog.far = 160;
    sun.intensity = 1.8;
    hemi.intensity = 2.0;
    ambient.intensity = 0.45;
    sunSprite.visible = false;
    moonSprite.visible = false;
  } else if (inDungeon) {
    scene.fog.color.set(0x07060c);
    scene.fog.near = 10;
    scene.fog.far = 75;
    sun.intensity = 0.5;
    hemi.intensity = 0.65;
    sunSprite.visible = false;
    moonSprite.visible = false;
  }
  updateSkyExtras(dt, day, inDungeon);
}

// ============================================================================
// FULL SCREEN
// ============================================================================
function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
function fsSupported() { const d = document.documentElement; return !!(d.requestFullscreen || d.webkitRequestFullscreen); }
const isInstalled = () => window.matchMedia('(display-mode: fullscreen)').matches || window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function fsHelp(title, html) { openModal(title, (b) => { b.innerHTML = html; }, { cls: 'small' }); }
export async function toggleFullscreen() {
  if (!fsSupported()) {
    fsHelp('Full screen on iPhone', '<p>iPhone Safari does not allow web pages to go full screen.</p><p>Tap <b>Share → Add to Home Screen</b>, then open PureScape from your home screen for a full-screen experience.</p>');
    return;
  }
  try {
    if (fsElement()) {
      autoFs = false; // you left on purpose; stay out until reload
      await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    } else {
      autoFs = true;
      const el = document.documentElement;
      await (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
      try { await screen.orientation?.lock?.('landscape'); } catch (e) { /* not allowed / unsupported */ }
    }
  } catch (e) {
    if (isInstalled()) fsHelp('Already full screen', '<p>The game is running as an installed app, which is already full screen.</p>');
    else fsHelp('Full screen blocked', '<p>Your browser refused full screen here.</p><p>For a true full-screen game on Android: remove the old home-screen icon, open the site in Chrome, tap <b>⋮ → Install app</b> (or <b>Add to Home screen → Install</b>), then launch it from the new icon.</p>');
  }
}
// Auto full screen: browsers only allow it from a click or touch, so the first click / tap anywhere requests it.
let autoFs = true;
function tryAutoFs() {
  if (!autoFs || fsElement() || !fsSupported()) return;
  if (!G.isTouch && (G.isMobile || G.settings.autoFullscreen === false)) return;   // PC: first click goes full screen (can be switched off in Settings)
  const el = document.documentElement;
  try {
    const r = (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
    if (r && r.then) r.then(() => { try { screen.orientation?.lock?.('landscape').catch(() => {}); } catch (e) { /* ignore */ } }).catch(() => {});
  } catch (e) { /* retry on the next tap */ }
}
document.addEventListener('pointerup', tryAutoFs, true);
document.addEventListener('touchend', tryAutoFs, true);

function syncFs() {
  const on = !!fsElement();
  if (!on && !G.isMobile) autoFs = false;   // on PC, leaving full screen (Esc / F11) is respected until the page is reloaded
  document.querySelectorAll('#btn-fullscreen').forEach((b) => { b.textContent = on ? '🗗' : '⛶'; b.classList.toggle('on', on); });
  setTimeout(onResize, 150);
}
// Right-click belongs to the game (context menus), not the browser: block Chrome's menu everywhere except text boxes (copy / paste).
document.addEventListener('contextmenu', (e) => {
  const t = e.target;
  if (t && t.closest && t.closest('input, textarea, [contenteditable="true"]')) return;
  e.preventDefault();
});
document.addEventListener('fullscreenchange', syncFs);
document.addEventListener('webkitfullscreenchange', syncFs);
window.addEventListener('keydown', (e) => {
  if (!matches('fullscreen', e.key.toLowerCase()) || e.ctrlKey || e.metaKey || e.altKey || !G.started) return;
  const a = document.activeElement;
  if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) return;
  toggleFullscreen();
});

// ============================================================================
// LOGIN SCREEN
// ============================================================================
const TUNICS = ['#2f6fbf', '#b02a2a', '#2f8a3f', '#7a3ab0', '#d4a017', '#2a2a2a', '#e8e8e8', '#c06020', '#1f8a8a', '#a04a6a'];
const CAPES = ['#b02a2a', '#2f6fbf', '#2f8a3f', '#d4a017', '#5a2a7a', '#1a1a1a', '#e8e8e8', '#e06a1a', '#1f8a8a', '#ff6ab0'];
const HAIRS = ['#3b2414', '#1a1a1a', '#8a4a1a', '#d4a84a', '#c8c8c8', '#a02a1a', '#5a3a8a', '#f0e0b0'];
const SKINS_C = ['#f2c9a0', '#e0ac7e', '#c68a5a', '#a06840', '#7a4a2a', '#5a3420'];
const LEGS_C = ['#4a3a28', '#2a2a3a', '#3a4a2a', '#5a4a3a', '#2a3a5a', '#1a1a1a', '#6a2a2a', '#8a7a5a'];
const HAT_ITEM = { cap: 'adventurer_hat', hood: 'adventurer_hood', wizard: 'adventurer_wizard' };
const HATS = ['#b02a2a', '#2f6fbf', '#2f8a3f', '#7a3ab0', '#d4a017', '#2a2a2a', '#e8e8e8', '#c06020', ''];   // '' = no hat
const login = { cls: 'warrior', colors: { tunic: TUNICS[0], cape: CAPES[0], hair: HAIRS[0], legs: '#4a3a28', skin: '#e0ac7e', hat: HATS[0], hatStyle: 'cap' }, existing: null };

// ---- World selection (start menu) ----
function currentWorld() { return CONFIG.WORLDS.find((w) => w.id === G.settings.world) || CONFIG.WORLDS[0]; }
function applyWorld() {
  const w = currentWorld();
  G.settings.world = w.id;
  if (w.live) { CONFIG.WORLD_NAME = w.name; CONFIG.WORLD_ROOM = w.room; }
  return w;
}
const worldMode = () => (currentWorld().live ? 'online' : 'solo');

// Scale the login panel down (never up) so it always fits inside the visible screen.
function fitLogin() {
  const panel = $('login-panel');
  if (!panel || $('login-screen').classList.contains('hidden')) return;
  panel.style.transform = 'none';
  const vv = window.visualViewport;
  const vw = vv ? vv.width : window.innerWidth, vh = vv ? vv.height : window.innerHeight;
  const w = panel.offsetWidth, h = panel.offsetHeight;
  const k = Math.min(0.78, (vw - 10) / w, (vh - 10) / h); // start menu is shown at ~78% size
  panel.style.transform = k < 1 ? `scale(${k.toFixed(3)})` : 'none';
}
window.addEventListener('resize', fitLogin);
window.addEventListener('orientationchange', () => setTimeout(fitLogin, 300));
if (window.visualViewport) window.visualViewport.addEventListener('resize', fitLogin);

const WX_SNOW = new THREE.Color('#dfe6ee'), WX_RAIN = new THREE.Color('#7f8a96'), WX_TOP = new THREE.Color('#8a96a4');
// ---- "a newer version is out": tell the player instead of letting them play an old copy ----------------
let updateShown = false;
async function checkForUpdate() {
  if (updateShown) return;
  try {
    const txt = await (await fetch('js/config.js?u=' + Date.now(), { cache: 'no-store' })).text();
    const m = /VERSION:\s*'([\d.]+)'/.exec(txt);
    if (!m || m[1] === CONFIG.VERSION) return;
    updateShown = true;
    let b = document.getElementById('update-banner');
    if (!b) { b = document.createElement('div'); b.id = 'update-banner'; document.body.appendChild(b); }
    b.innerHTML = `<span>🔄 New version ${m[1]} is ready.</span> <button id="update-go" class="btn btn-small">Reload</button> <button id="update-x" class="btn btn-small">Later</button>`;
    b.classList.add('show');
    b.querySelector('#update-go').onclick = () => { try { if (G.started) saveGame('manual'); } catch (e) { /* ignore */ } hardReload(); };
    b.querySelector('#update-x').onclick = () => b.classList.remove('show');
  } catch (e) { /* offline: ignore */ }
}
Bus.on('checkUpdate', () => { checkForUpdate(); });
Bus.on('peerNewer', (who, ver) => {
  openModal('🔄 Update needed', (body) => {
    body.innerHTML = `<p><b>${escapeHtml(who)}</b> is playing <b>version ${escapeHtml(ver)}</b>, but you have ${CONFIG.VERSION}.</p><p class="small muted">Different versions place altars, buildings and monsters differently, so you would not see the same world. Your game is saved first.</p><div class="login-row"><button class="btn btn-primary" id="pn-go">Update now</button><button class="btn" id="pn-later">Later</button></div>`;
    body.querySelector('#pn-go').onclick = () => { try { if (G.started) saveGame('manual'); } catch (e) { /* ignore */ } hardReload(); };
    body.querySelector('#pn-later').onclick = () => closeModal();
  }, { cls: 'small' });
});
setTimeout(checkForUpdate, 4000);
setInterval(checkForUpdate, 5 * 60 * 1000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkForUpdate(); });

/** Reload that really fetches the new version: forgets the service worker and cached copies, re-downloads every script from the server, then reloads. */
export async function hardReload() {
  try {
    const btn = document.getElementById('update-go'); if (btn) btn.textContent = 'Updating…';
    if ('serviceWorker' in navigator) for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    if (window.caches) for (const k of await caches.keys()) await caches.delete(k);
    const urls = [...new Set(performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.startsWith(location.origin) && /\.(js|css|html|webmanifest)(\?|$)/.test(u)))];
    await Promise.all([...urls, location.pathname].map((u) => fetch(u, { cache: 'reload' }).catch(() => null)));      // refresh the browser's own copy of every file
  } catch (e) { /* reload anyway */ }
  location.replace(location.pathname + '?r=' + Date.now());
}
function showLogin() {
  const vt = $('version-tag');
  vt.textContent = `PureScape · Version ${CONFIG.VERSION}`;
  vt.classList.remove('hidden');
  $('loading-screen').classList.add('hidden');
  $('login-screen').classList.remove('hidden');
  const nameIn = $('login-name');
  const chars = listCharacters();
  const panel = $('login-panel');
  panel.classList.toggle('has-chars', chars.length > 0);
  applyWorld();
  const refreshWorld = () => {
    const w = applyWorld();
    $('cs-world').textContent = `🌐 ${w.name} ▸ Switch`;
    $('btn-world').textContent = `🌐 ${w.name} ▸ Switch`;
    $('cs-play').textContent = w.live ? `▶ Play on ${w.name}` : '▶ Play Offline';
    $('btn-enter-play').textContent = w.live ? `▶ Enter ${w.name}` : '▶ Play Offline';
  };
  let worldBack = 'title';
  const pops = {};
  const probe = () => { const rooms = CONFIG.WORLDS.filter((w) => w.live).map((w) => w.room); for (const r of rooms) delete pops[r]; probeWorlds(rooms, (room, n) => { pops[room] = n; const el = document.querySelector(`.w-pop[data-room="${room}"]`); if (el) el.textContent = n === null ? '?' : n + ' online'; }); };
  const renderWorlds = () => {
    const rows = CONFIG.WORLDS.map((w) => `<button class="world-row ${w.id === G.settings.world ? 'sel' : ''}" data-w="${w.id}"><span class="w-name">${w.name}</span><span class="${w.live ? 'w-on' : 'w-off'}">${w.live ? '● Multiplayer' : '● Offline'}</span><span class="w-pop" data-room="${w.room}">${w.live ? (pops[w.room] === undefined ? '…' : pops[w.room] === null ? '?' : pops[w.room] + ' online') : '—'}</span><span>${w.live ? 'Global (P2P)' : 'This device'}</span><span>${w.type}</span><span>${w.activity}</span></button>`).join('');
    $('world-table').innerHTML = `<div class="world-row head"><span>World</span><span>Status</span><span>Players</span><span>Region</span><span>Type</span><span>Activity</span></div>${rows}`;
    $('world-table').querySelectorAll('[data-w]').forEach((b) => b.addEventListener('click', () => { Audio.unlock(); Audio.click(); G.settings.world = Number(b.dataset.w); saveSettings(); refreshWorld(); if (worldBack === 'title') afterWorld(); else setView(worldBack); }));
  };
  const openWorlds = (from) => { worldBack = from; renderWorlds(); $('ws-chars').classList.toggle('hidden', from !== 'title' || !listCharacters().length); setView('worlds'); probe(); };
  // Like RuneScape: Start Game -> pick a world -> straight in with your character (only new players see character creation)
  const afterWorld = () => {
    const list = listCharacters();
    if (list.length) {
      const last = G.settings.lastChar && list.find((n) => n.toLowerCase() === String(G.settings.lastChar).toLowerCase());
      picked = last || list[0];
      playPicked(worldMode());
    } else {
      nameIn.value = ''; setCls('warrior'); onName(); setView('create'); setTimeout(() => nameIn.focus(), 50);
    }
  };
  const setView = (v) => { panel.dataset.view = v; fitLogin(); setTimeout(fitLogin, 60); };
  let picked = chars[0] || null;
  const CLS_ICON = { warrior: '⚔️ Warrior', ranger: '🏹 Ranger', mage: '🔮 Mage' };
  const cardInfo = (name) => {
    const d = loadCharacter(name);
    if (!d) return null;
    const lv = {};
    let total = 0;
    for (const sk of SKILLS) { lv[sk.id] = levelForXp(d.skills[sk.id] || 0); if (sk.id === 'hitpoints') lv[sk.id] = Math.max(10, lv[sk.id]); total += lv[sk.id]; }
    const mins = Math.floor((d.playTime || 0) / 60);
    return { d, cb: combatLevelFrom(lv), total, played: mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m` };
  };
  const renderCards = () => {
    const list = $('cs-list');
    list.innerHTML = '';
    for (const n of listCharacters()) {
      const info = cardInfo(n);
      if (!info) continue;
      const card = document.createElement('button');
      card.className = 'cs-card' + (n === picked ? ' sel' : '');
      card.innerHTML = `<canvas width="160" height="220"></canvas><span class="cs-name">${escapeHtml(info.d.username)}</span><span class="cs-cls">${CLS_ICON[info.d.cls] || 'Adventurer'}</span><span class="cs-lv">Combat <b>${info.cb}</b> · Total <b>${info.total}</b></span><span class="cs-meta">Played ${info.played}</span>${n === picked ? '<span class="cs-tick">✔ Selected</span>' : ''}`;
      drawPreview(card.querySelector('canvas'), Object.assign({ legs: '#4a3a28', skin: '#e0ac7e', hair: '#3b2414', tunic: '#2f6fbf', cape: '#b02a2a' }, info.d.colors || {}), info.d.cls || 'warrior');
      card.addEventListener('click', () => { Audio.unlock(); Audio.click(); picked = n; renderCards(); });
      card.addEventListener('dblclick', () => playPicked(worldMode()));
      list.appendChild(card);
    }
    const add = document.createElement('button');
    add.className = 'cs-card cs-add';
    add.innerHTML = '<span class="cs-plus">+</span><span class="cs-name">New character</span><span class="cs-cls">Start a fresh adventurer</span>';
    add.addEventListener('click', () => { Audio.unlock(); Audio.click(); $('cs-new').click(); });
    list.appendChild(add);
    const nChars = listCharacters().length;
    $('cs-count').textContent = nChars === 1 ? '1 character' : `${nChars} characters`;
    $('cs-delete').disabled = !picked;
    fitLogin();
  };
  // Start Game: pick which of your characters to play (or make your first one)
  const startFlow = () => {
    const list = listCharacters();
    if (list.length) {
      const last = G.settings.lastChar && list.find((n) => n.toLowerCase() === String(G.settings.lastChar).toLowerCase());
      picked = picked && list.includes(picked) ? picked : (last || list[0]);
      panel.classList.add('has-chars'); renderCards(); setView('select');
    } else { nameIn.value = ''; setCls('warrior'); onName(); setView('create'); setTimeout(() => nameIn.focus(), 50); }
  };
  const playPicked = (mode) => { if (!picked) return; nameIn.value = picked; onName(); enter(mode); };
  $('cs-play').onclick = () => playPicked(worldMode());
  $('cs-world').onclick = () => openWorlds('select');
  $('cs-back').onclick = () => setView('title');
  $('cs-new').onclick = () => { nameIn.value = ''; setCls('warrior'); onName(); setView('create'); setTimeout(() => nameIn.focus(), 50); };
  $('cs-import').onclick = () => openImport();
  $('cs-account').onclick = () => openAccount();
  $('cs-fs').onclick = () => toggleFullscreen();
  $('cs-delete').onclick = () => {
    if (!picked) return;
    const who = picked;
    openModal('Delete character?', (body) => {
      body.innerHTML = `<p>Permanently delete <b>${escapeHtml(who)}</b> from this device? Export a save code first if you want a backup.</p><div class="login-row"><button class="btn" id="cs-del-yes" style="background:#6a1a10">Delete forever</button><button class="btn" id="cs-del-no">Cancel</button></div>`;
      body.querySelector('#cs-del-no').onclick = () => closeModal();
      body.querySelector('#cs-del-yes').onclick = () => { deleteCharacter(who); closeModal(); picked = listCharacters()[0] || null; panel.classList.toggle('has-chars', !!picked); if (picked) renderCards(); else { nameIn.value = ''; onName(); setView('create'); } };
    }, { cls: 'small' });
  };
  $('btn-back-chars').onclick = () => { picked = picked || listCharacters()[0]; renderCards(); setView('select'); };
  const charBox = $('login-chars');
  const renderChars = () => {
    charBox.innerHTML = chars.length ? `<span class="muted small" style="width:100%">Your characters on this device:</span>${chars.map((n) => `<button class="char-chip ${n.toLowerCase() === nameIn.value.trim().toLowerCase() ? 'sel' : ''}" data-n="${escapeHtml(n)}">${escapeHtml(n)}</button>`).join('')}` : '';
    charBox.querySelectorAll('.char-chip').forEach((b) => b.addEventListener('click', () => { nameIn.value = b.dataset.n; onName(); }));
  };
  const swatches = (id, list, key) => {
    const box = $(id);
    box.innerHTML = list.map((c) => `<button class="swatch ${(login.colors[key] || '') === c ? 'sel' : ''}" style="background:${c || 'repeating-linear-gradient(45deg,#555,#555 4px,#333 4px,#333 8px)'}" data-c="${c}" aria-label="${c || 'no hat'}" title="${c ? '' : 'No hat'}"></button>`).join('');
    box.querySelectorAll('.swatch').forEach((b) => b.addEventListener('click', () => { login.colors[key] = b.dataset.c; swatches(id, list, key); drawPreview(); }));
  };
  const modes = () => { document.querySelectorAll('#acct-mode [data-am]').forEach((b) => b.classList.toggle('sel', (login.mode || 'normal') === b.dataset.am)); const h = $('acct-hint'); if (h) h.textContent = { normal: 'Trade, use the Grand Exchange and play however you like.', ironman: 'Ironman: no trading and no Grand Exchange. Everything you own, you earned yourself.', group: 'Group Ironman: like Ironman, but you can trade with your group (form it with your party) and share a group storage.' }[login.mode || 'normal']; };
  document.querySelectorAll('#acct-mode [data-am]').forEach((b) => b.addEventListener('click', () => { Audio.click(); login.mode = b.dataset.am; modes(); }));
  modes();
  const hatStyles = () => { document.querySelectorAll('#hat-style [data-hs]').forEach((b) => b.classList.toggle('sel', (login.colors.hatStyle || 'cap') === b.dataset.hs)); };
  document.querySelectorAll('#hat-style [data-hs]').forEach((b) => b.addEventListener('click', () => { Audio.click(); login.colors.hatStyle = b.dataset.hs; if (!login.colors.hat) login.colors.hat = HATS[0]; onName(); }));
  $('pv-left').onclick = () => { pv.yaw -= 0.8; pv.idle = 3; };
  $('pv-right').onclick = () => { pv.yaw += 0.8; pv.idle = 3; };
  $('pv-rand').onclick = () => { Audio.click(); const pick = (a) => a[Math.floor(Math.random() * a.length)]; Object.assign(login.colors, { tunic: pick(TUNICS), cape: pick(CAPES), hair: pick(HAIRS), skin: pick(SKINS_C), legs: pick(LEGS_C), hat: pick(HATS), hatStyle: pick(['cap', 'hood', 'wizard']) }); onName(); };
  const setCls = (c) => {
    login.cls = c;
    document.querySelectorAll('.cls-btn').forEach((b) => b.classList.toggle('sel', b.dataset.cls === c));
    drawPreview();
  };
  const onName = () => {
    const n = sanitizeName(nameIn.value);
    const data = n ? loadCharacter(n) : null;
    login.existing = data;
    if (data) {
      Object.assign(login.colors, data.colors || {});
      setCls(data.cls || 'warrior');
      $('login-msg').textContent = `Welcome back, ${data.username}! Your saved progress will load.`;
      $('login-msg').style.color = '#9f9';
    } else {
      $('login-msg').textContent = n ? 'A new adventurer! Choose a class and colours.' : '';
      $('login-msg').style.color = '#ffd77a';
    }
    swatches('sw-tunic', TUNICS, 'tunic'); swatches('sw-cape', CAPES, 'cape'); swatches('sw-hair', HAIRS, 'hair'); swatches('sw-hat', HATS, 'hat'); swatches('sw-skin', SKINS_C, 'skin'); swatches('sw-legs', LEGS_C, 'legs'); hatStyles();
    if (data) login.mode = data.mode || 'normal';
    document.querySelectorAll('#acct-mode [data-am]').forEach((b) => { b.disabled = !!data; }); modes();   // an account type is chosen once, when the character is made
    renderChars();
    drawPreview();
    fitLogin();
  };
  document.querySelectorAll('.cls-btn').forEach((b) => b.addEventListener('click', () => { Audio.unlock(); Audio.click(); setCls(b.dataset.cls); }));
  nameIn.addEventListener('input', onName);
  // Enter on an existing character's name plays it; for a brand-new name it only moves on to the look options (it used to create the character before it could be customised)
  nameIn.addEventListener('keydown', (e) => { if (e.key !== 'Enter') return; e.preventDefault(); if (login.existing) enter(worldMode()); else { nameIn.blur(); $('login-msg').textContent = 'Now pick your class and colours, spin your character round, then press Play.'; $('login-msg').style.color = '#ffd77a'; } });
  nameIn.value = '';
  setCls('warrior');
  onName();
  setView('title');
  $('btn-enter-play').onclick = () => enter(worldMode());
  $('btn-world').onclick = () => openWorlds('create');
  $('btn-back-title').onclick = () => setView('title');
  $('ws-back').onclick = () => setView(worldBack);
  // friends on the start menu: tap Join to go straight into the world a friend is in
  let friendsBack = 'title';
  const openFriends = (from) => { friendsBack = from; renderMenuFriends($('menu-friends'), (wid) => { G.settings.world = wid; saveSettings(); refreshWorld(); afterWorld(); }); setView('friends'); };
  $('tv-friends').onclick = () => { Audio.unlock(); Audio.click(); openFriends('title'); };
  $('cs-friends').onclick = () => { Audio.unlock(); Audio.click(); openFriends('select'); };
  $('fv-back').onclick = () => setView(friendsBack);
  // arrived here from "Join" in the friends list while playing: go straight back in
  try { const aj = JSON.parse(sessionStorage.getItem('purescape_autojoin') || 'null'); sessionStorage.removeItem('purescape_autojoin'); if (aj && aj.world) { G.settings.world = aj.world; refreshWorld(); if (aj.char) G.settings.lastChar = aj.char; setTimeout(() => afterWorld(), 400); } } catch (e) { /* ignore */ }
  $('tv-start').onclick = () => { Audio.unlock(); Audio.click(); startFlow(); };
  $('ws-chars').onclick = () => { picked = picked || listCharacters()[0]; renderCards(); setView('select'); };
  $('tv-import').onclick = () => openImport();
  $('tv-account').onclick = () => openAccount();
  initCloud();
  initCursors();
  $('tv-fs').onclick = () => toggleFullscreen();
  refreshWorld();
  $('btn-login-import').onclick = () => openImport();
  $('btn-login-fs').onclick = () => toggleFullscreen();
  fitLogin();
  setTimeout(fitLogin, 200);
  if (window.ResizeObserver) new ResizeObserver(fitLogin).observe($('login-chars'));
  document.fonts?.ready?.then(fitLogin);
  const acctMsg = sessionStorage.getItem('3dr_acct_msg');
  if (acctMsg) { sessionStorage.removeItem('3dr_acct_msg'); setTimeout(() => openModal('☁️ Account', (b) => { b.innerHTML = `<p class="small">${escapeHtml(acctMsg)}</p>`; }, { cls: 'small' }), 600); }
  const auto = sessionStorage.getItem('3dr_autologin');
  if (auto) {
    sessionStorage.removeItem('3dr_autologin');
    try { const a = JSON.parse(auto); nameIn.value = a.name; onName(); enter(a.mode || 'solo'); } catch (e) { /* ignore */ }
  }
}

// ---- 3D character preview on the creation screen: drag to turn it, or let it turn by itself ------------------
const KIT = { warrior: { weapon: 'bronze_sword', shield: 'bronze_kiteshield' }, ranger: { weapon: 'shortbow', ammo: 'bronze_arrow' }, mage: { weapon: 'staff_of_air' } };
const pv = { r: null, scene: null, cam: null, h: null, yaw: 0.5, drag: null, idle: 0, raf: 0 };
function preview3D() {
  const cv = $('login-preview');
  try {
    if (!pv.r) {
      pv.r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
      pv.r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); pv.r.setClearColor(0x000000, 0);
      pv.scene = new THREE.Scene(); pv.scene.add(new THREE.AmbientLight(0xffffff, 1.1)); const dl = new THREE.DirectionalLight(0xffffff, 1.3); dl.position.set(2, 5, 4); pv.scene.add(dl);
      { const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.7, 0.12, 28), new THREE.MeshLambertMaterial({ color: 0x5a4d38 })); ped.position.y = -0.06; pv.scene.add(ped);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.025, 6, 40), new THREE.MeshBasicMaterial({ color: 0xffb34a })); rim.rotation.x = Math.PI / 2; pv.scene.add(rim); }
      pv.cam = new THREE.PerspectiveCamera(30, 160 / 220, 0.1, 50); pv.cam.position.set(0, 1.05, 4.6); pv.cam.lookAt(0, 0.95, 0);
      cv.style.touchAction = 'none'; cv.style.cursor = 'grab'; cv.title = 'Drag to turn your character';
      cv.addEventListener('pointerdown', (e) => { pv.drag = { x: e.clientX, y: pv.yaw }; pv.idle = 4; try { cv.setPointerCapture(e.pointerId); } catch (er) { /* ignore */ } });
      cv.addEventListener('pointermove', (e) => { if (pv.drag) { pv.yaw = pv.drag.y + (e.clientX - pv.drag.x) * 0.02; pv.idle = 4; } });
      const up = () => { pv.drag = null; };
      cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
      const loop = (t) => {
        pv.raf = requestAnimationFrame(loop);
        if (document.getElementById('login-screen').classList.contains('hidden') || G.started) return;
        const w = cv.clientWidth, hgt = cv.clientHeight; if (!w || !hgt) return;
        if (cv.width !== Math.round(w * pv.r.getPixelRatio())) { pv.r.setSize(w, hgt, false); pv.cam.aspect = w / hgt; pv.cam.updateProjectionMatrix(); }
        const dt = Math.min(0.1, (t - (pv.t || t)) / 1000); pv.t = t;
        if (pv.idle > 0) pv.idle -= dt; else if (!pv.drag) pv.yaw += dt * 0.7;
        if (pv.h) { pv.h.root.rotation.y = pv.yaw; try { animateModel(pv.h, dt, 'idle', 0); } catch (e) { /* cosmetic */ } }
        pv.r.render(pv.scene, pv.cam);
      };
      pv.raf = requestAnimationFrame(loop);
    }
    if (pv.h) pv.scene.remove(pv.h.root);
    const c = login.colors;
    pv.h = createHumanoid({ skin: c.skin, hair: c.hair, tunic: c.tunic, legs: c.legs });
    const gear = Object.assign({ cape: 'adventurer_cape', boots: 'leather_boots' }, KIT[login.cls] || KIT.warrior); if (c.hat) gear.head = HAT_ITEM[c.hatStyle] || 'adventurer_hat';
    setHumanoidGear(pv.h, gear, c);
    pv.scene.add(pv.h.root);
    return true;
  } catch (e) { console.warn('3D preview unavailable', e); return false; }
}
function drawPreview(cv = $('login-preview'), c = login.colors, cls = login.cls) {
  if (cv === $('login-preview') && preview3D()) return;
  const x = cv.getContext('2d');
  x.clearRect(0, 0, cv.width, cv.height);
  x.save();
  x.translate(80, 18);
  const R = (col, X, Y, W, H) => { x.fillStyle = col; x.fillRect(X, Y, W, H); x.strokeStyle = 'rgba(0,0,0,0.6)'; x.lineWidth = 2; x.strokeRect(X, Y, W, H); };
  R(c.cape, -26, 52, 52, 78);
  R(c.legs, -22, 118, 18, 64); R(c.legs, 4, 118, 18, 64);
  R('#3a2a1a', -24, 176, 22, 12); R('#3a2a1a', 2, 176, 22, 12);
  R(c.tunic, -28, 50, 56, 72);
  R(c.tunic, -42, 52, 14, 34); R(c.tunic, 28, 52, 14, 34);
  R(c.skin, -42, 86, 14, 30); R(c.skin, 28, 86, 14, 30);
  R(c.skin, -18, 10, 36, 38);
  R(c.hair, -20, 4, 40, 12); R(c.hair, -20, 4, 8, 26); R(c.hair, 12, 4, 8, 26);
  x.fillStyle = '#111'; x.fillRect(-10, 24, 5, 5); x.fillRect(5, 24, 5, 5);
  if (cls === 'warrior') { R('#b0703a', 32, 40, 6, 78); R('#5a4a2a', 26, 112, 18, 6); R('#b0703a', -56, 70, 22, 34); }
  else if (cls === 'ranger') { x.strokeStyle = '#a8783e'; x.lineWidth = 5; x.beginPath(); x.arc(-50, 100, 40, -1.2, 1.2); x.stroke(); x.strokeStyle = '#ddd'; x.lineWidth = 1; x.beginPath(); x.moveTo(-36, 63); x.lineTo(-36, 137); x.stroke(); }
  else { R('#7a5a30', 34, 20, 6, 150); x.fillStyle = '#cfe8ff'; x.beginPath(); x.arc(37, 16, 9, 0, 7); x.fill(); x.fillStyle = '#2a3a9a'; x.beginPath(); x.moveTo(-22, 8); x.lineTo(22, 8); x.lineTo(0, -16); x.fill(); }
  x.restore();
}

/** Email account dialog: sign in / create account / sync characters between devices. */
function openAccount() {
  const reloadWith = (msg) => { try { sessionStorage.setItem('3dr_acct_msg', msg); } catch (e) { /* ignore */ } location.reload(); };
  openModal('☁️ Account', (body) => {
    const stop = (el) => el.addEventListener('keydown', (e) => e.stopPropagation());
    if (!cloudConfigured()) {
      body.innerHTML = `<p class="muted small">Email accounts are not switched on yet. Characters are saved on this device only. Use <b>Import / Export save codes</b> to move them for now.</p>`;
      return;
    }
    if (cloudSignedIn()) {
      body.innerHTML = `<p class="small">Signed in as <b>${escapeHtml(cloudEmail())}</b></p><p class="muted small">Your characters are saved online and sync to every device you sign in on.</p><div class="login-row"><button class="btn btn-primary" id="ac-sync">🔄 Sync now</button><button class="btn" id="ac-out">Sign out</button></div><div id="ac-msg" class="login-msg"></div>`;
      const msg = body.querySelector('#ac-msg');
      body.querySelector('#ac-sync').onclick = async () => {
        msg.textContent = 'Syncing...';
        const r = await cloudSync();
        if (!r.ok) { msg.textContent = r.error; return; }
        if (r.pulled) reloadWith(`Synced: ${r.pulled} character${r.pulled > 1 ? 's' : ''} updated from the cloud.`);
        else msg.textContent = r.pushed ? `Uploaded ${r.pushed} character${r.pushed > 1 ? 's' : ''}. Everything is up to date.` : 'Everything is up to date.';
      };
      body.querySelector('#ac-out').onclick = async () => { await cloudSignOut(); closeModal(); };
      return;
    }
    body.innerHTML = `<p class="muted small">Sign in with your email to use the same characters on every device.</p>
      <label class="login-label" for="ac-email">Email</label><input id="ac-email" class="login-input" type="email" autocomplete="email" spellcheck="false" placeholder="you@example.com">
      <label class="login-label" for="ac-pass">Password</label><input id="ac-pass" class="login-input" type="password" autocomplete="current-password" placeholder="At least 6 characters">
      <div class="login-row"><button class="btn btn-primary" id="ac-in">Sign in</button><button class="btn" id="ac-new">Create account</button></div>
      <div class="login-row"><button class="btn btn-small" id="ac-forgot">Forgot password?</button></div><div id="ac-msg" class="login-msg"></div>`;
    const em = body.querySelector('#ac-email'), pw = body.querySelector('#ac-pass'), msg = body.querySelector('#ac-msg');
    stop(em); stop(pw);
    const go = async (fn) => {
      const e = em.value.trim();
      if (!e || !pw.value) { msg.textContent = 'Enter your email and password.'; return; }
      msg.textContent = 'Please wait...';
      const r = await fn(e, pw.value);
      if (!r.ok) { msg.textContent = r.error; return; }
      msg.textContent = 'Syncing your characters...';
      const s = await cloudSync();
      if (s.ok && s.pulled) reloadWith(`Signed in. ${s.pulled} character${s.pulled > 1 ? 's' : ''} loaded from the cloud.`);
      else { msg.textContent = s.ok ? 'Signed in!' : s.error; setTimeout(() => closeModal(), 900); }
    };
    body.querySelector('#ac-in').onclick = () => go(cloudSignIn);
    body.querySelector('#ac-new').onclick = () => go(cloudSignUp);
    pw.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(cloudSignIn); });
    body.querySelector('#ac-forgot').onclick = async () => {
      const e = em.value.trim(); if (!e) { msg.textContent = 'Type your email first.'; return; }
      const r = await cloudReset(e); msg.textContent = r.ok ? 'Password reset email sent.' : r.error;
    };
  }, { cls: 'small' });
}

/** Keyboard configuration dialog (PC). Click a key box, then press the key you want. */
function openKeybinds() {
  let listening = null;   // {id, slot, fn}
  const stopListen = () => { if (listening) { window.removeEventListener('keydown', listening.fn, true); listening = null; } };
  openModal('⌨️ Keyboard controls', (body) => {
    const draw = () => {
      body.innerHTML = `<p class="muted small">Click a key box, then press the key you want to use. <b>Backspace</b> clears a box, <b>Esc</b> cancels. Two keys can be set for each action.</p>
        <div class="kb-list">${ACTIONS.map((a) => { const ks = getKeys(a.id); return `<div class="kb-row"><span>${escapeHtml(a.label)}</span>${[0, 1].map((i) => `<button class="btn btn-small kb-key" data-a="${a.id}" data-s="${i}">${listening && listening.id === a.id && listening.slot === i ? 'Press a key…' : keyLabel(ks[i])}</button>`).join('')}</div>`; }).join('')}</div>
        <div class="login-row"><button class="btn btn-small" id="kb-reset">↺ Reset to defaults</button></div><div id="kb-msg" class="login-msg"></div>`;
      body.querySelectorAll('.kb-key').forEach((b) => b.addEventListener('click', () => {
        stopListen();
        const id = b.dataset.a, slot = +b.dataset.s;
        const fn = (e) => {
          e.preventDefault(); e.stopImmediatePropagation();
          const k = e.key.toLowerCase();
          if (k === 'escape') { stopListen(); draw(); return; }
          if (k === 'backspace' || k === 'delete') setKey(id, slot, '');
          else if (canBind(k)) setKey(id, slot, k);
          else { body.querySelector('#kb-msg').textContent = 'That key can’t be used.'; return; }
          stopListen(); saveSettings(); draw();
        };
        listening = { id, slot, fn };
        window.addEventListener('keydown', fn, true);
        draw();
      }));
      body.querySelector('#kb-reset').onclick = () => { stopListen(); resetKeys(); saveSettings(); draw(); };
    };
    draw();
  }, { cls: 'small', onClose: stopListen });
}

function openImport() {
  openModal('Import Save Code', (body) => {
    body.innerHTML = `<p class="muted small">Paste a save code exported from another device. It will be saved on this device and loaded.</p><textarea class="save-code" id="imp-code" placeholder="3DR1...."></textarea><div class="login-row"><button class="btn btn-primary" id="imp-go">Import &amp; Play</button></div><div id="imp-msg" class="login-msg"></div>`;
    const ta = body.querySelector('#imp-code');
    ta.addEventListener('keydown', (e) => e.stopPropagation());
    body.querySelector('#imp-go').addEventListener('click', () => {
      const r = importSave(ta.value);
      if (!r.ok) { body.querySelector('#imp-msg').textContent = r.error; return; }
      sessionStorage.setItem('3dr_autologin', JSON.stringify({ name: r.data.username, mode: G.started ? G.mode : 'solo' }));
      if (G.started) { G.started = false; location.reload(); return; }
      closeModal();
      location.reload();
    });
  }, { cls: 'small' });
}

/** Accessibility: text size classes on the page (colour-blind colours are read where things are drawn). */
function applyA11y() {
  document.body.classList.toggle('txt-l', G.settings.textSize === 'l');
  document.body.classList.toggle('txt-xl', G.settings.textSize === 'xl');
  document.body.classList.toggle('cb-mode', !!G.settings.cb);
}
applyA11y();
/** A one-time "What's new" window for returning players: every new thing to try and where to find it. */
function showNews() {
  if (!G.started || G.settings.seenNews === 'n5') return;
  G.settings.seenNews = 'n5'; saveSettings();
  const R = [
    ['🌱', 'Farming', 'Farming plots west of Lumhaven, by Highmarch and by Qadir. Crops grow while you are away and never die.'],
    ['⚗️', 'Herblore', 'Herbs + vials of water + an ingredient make potions. Apothecaries stand by every farming plot.'],
    ['⛵', 'Sailing', 'Six ports round the coast. Charter a trip, or sail yourself: trim sails, patch leaks, salvage wreckage, beat pirates.'],
    ['🔨', 'Construction', 'Your own house! The house portal, Estate Agent and Sawmill are west of Lumhaven.'],
    ['🏮', 'Lantern Siege', 'A team minigame east of Lumhaven. Earn points for the Lantern Warden set.'],
    ['🌊', 'The Sunken Vault', 'A raid for 1-5 players, north-east of Greymantle. Combat 60+ recommended.'],
    ['👥', 'Parties', 'Right-click a player to invite them, or use Friends → Party Finder. Quest and Slayer kills are shared.'],
    ['📒', 'Diaries & trails', 'Achievement diaries in the Quests tab. Scroll boxes can start treasure trails.'],
    ['🪤', 'Hunter', 'Buy snares and box traps from Huntsman Rowan by Lumhaven\'s fields. Catch birds, kebbits, lizards and chinchompas.'],
    ['🐉', 'New bosses', 'The Mire Hydra, Queen Skadi and the Stormcaller, and every boss now has mechanics: step out of red rings! Boss log in the Adventure log.'],
    ['🚩', 'Banner Wars', 'Team capture-the-flag by the Banner Marshal, east of Lumhaven. Nothing is lost if you are knocked out.'],
    ['📜', 'Story quests', 'The Drowned Crown, Roots of the Mire and A Home of One\'s Own.'],
    ['🎉', 'Events', 'Friendly random visitors bring gifts, and seasonal events come and go (Winterfest in December!).'],
  ];
  openModal("✨ What's new in PureScape", (body) => {
    body.innerHTML = `<div class="news-list">${R.map(([i, t, d]) => `<div class="news-row"><span class="news-ic">${i}</span><span><b>${t}</b><br><small>${d}</small></span></div>`).join('')}</div><p class="muted small">New places are marked on the world map. Every skill's guide (click it in the Skills tab) lists what each level unlocks.</p>`;
  });
}
/** Every session begins the same way: no pop-ups open and the side panel folded away (click a tab to open it); phones also fold the chat. */
function startLayout() {
  closeModal(true); closeDialogue(); hideContextMenu();
  document.body.classList.remove('hud-editing');
  setTab('inventory', true);
  document.body.classList.add('panel-collapsed');
  document.body.classList.toggle('chat-collapsed', !!G.isMobile);
}

initSkills2();   // the extra skills, items and the rune essence rock
initEvents();    // kind random events and seasonal events
initParty();     // parties, party finder, shared quest credit, group ironman
initSailing();   // the Sailing skill: ports, ships, voyages, salvage
initFarming();   // the Farming skill: patches, seeds, real-time growth
initBannerWars(); // the Banner Wars team PvP minigame
initBosses();    // boss mechanics and three new bosses
initHunter();    // the Hunter skill
initClues();     // treasure trails from scroll boxes
initRaid();      // the Sunken Vault raid
initDiaries();   // achievement diaries per region
initSiege();     // the Lantern Siege team minigame
initConstruction(); // Construction and your own house
initHerblore();  // Herblore: potions and boosts (after Farming: it uses the herbs)
initDeathRules(); // gentle or classic deaths (gravestones)
initSlayer();    // the Slayer skill, masters and rewards
initGuides();    // every skill guide lists what each level unlocks
// "Add to home screen": the icon made from inside the game always opens the game itself (play.html), never the landing page.
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; });
function installApp() {
  if (deferredInstall) { deferredInstall.prompt(); deferredInstall.userChoice.finally(() => { deferredInstall = null; }); return; }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  openModal('📲 Add to home screen', (body) => {
    body.innerHTML = ios
      ? '<p class="small">Tap the <b>Share</b> button in Safari, then <b>Add to Home Screen</b>.</p><p class="muted small">Do this while the game is open, so your icon starts the game directly.</p>'
      : '<p class="small">Open your browser menu (⋮) and choose <b>Install app</b> or <b>Add to Home screen</b>.</p><p class="muted small">Do this while the game is open, so your icon starts the game directly.</p>';
  }, { cls: 'small' });
}

let entering = false;
/** Runs a non-critical start-up step; a failure is reported but never blocks play. */
function safe(name, fn) {
  try { return fn(); } catch (e) { console.error(`[start-up] ${name} failed`, e); try { log(`(${name} failed to start: ${e.message})`, { color: '#ff9060' }); } catch (e2) { /* ignore */ } return undefined; }
}
function startFailed(e) {
  console.error('[start-up] failed', e);
  entering = false;
  openModal('Could not start the game', (body) => {
    body.innerHTML = `<p>Something went wrong while starting. Please send a screenshot of this to the developer.</p><p class="muted small" style="word-break:break-word">${escapeHtml((e && (e.stack || e.message)) || String(e)).slice(0, 600)}</p><div class="login-row"><button class="btn btn-primary" id="sf-reload">Reload</button></div>`;
    body.querySelector('#sf-reload').onclick = () => location.reload();
  }, { cls: 'small' });
}

async function enter(mode) {
  if (entering) return;
  // Ask for a landscape lock, but never wait for it (some phone browsers never answer).
  try { if (G.isMobile) screen.orientation?.lock?.('landscape')?.catch?.(() => {}); } catch (e) { /* needs full screen on most browsers */ }
  Audio.unlock();
  const name = sanitizeName($('login-name').value);
  if (name.length < 2) { $('login-msg').textContent = 'Please enter a username (2–12 letters or numbers).'; $('login-msg').style.color = '#ff9080'; return; }
  entering = true;
  G.settings.lastChar = name; saveSettings();
  let data = null;
  try {
    data = loadCharacter(name);
    G.profile.username = name;
    G.profile.colors = Object.assign({}, G.profile.colors, login.colors);
    const spawn = applySave(data, data ? null : { cls: login.cls, mode: login.mode });
    if (data) G.profile.colors = Object.assign({}, G.profile.colors, login.colors);
    G.profile.username = data ? data.username : name;
    // Critical: the player, the monsters and the controls. If these fail the game cannot run.
    preloadChunks(spawn.pos.x, spawn.pos.z, 1);
    createLocalPlayer(spawn);
    cam.yaw = 0.6;
    { const z = Number(G.settings.camDist); if (z >= cam.minDist && z <= 60) { cam.maxDist = Math.max(cam.maxDist, z); cam.dist = z; } }   // zoom level from last time
    spawnEnemies();
    initControls();
    G._lastCombat = combatLevel();
    G.started = true;
    $('version-tag').classList.add('hidden');
    $('login-screen').classList.add('hidden');
    $('hud').classList.remove('hidden');
  } catch (e) { startFailed(e); return; }
  // Everything below is optional UI; each step is isolated so one failure cannot stop the game.
  safe('HUD', wireHud);
  safe('Start layout', startLayout);
  safe('Cursors', initCursors);
  safe('Achievements', initAchievements);
  safe('World map', initWorldMap);
  safe('Tile markers', initTiles);
  safe('Weather', initWeather);
  safe('Fx lights', () => { initFxLights(scene); setFxApplyHook(applyGraphics); applyGraphics(); });
  safe('Quests', initQuests2);
  safe('Grand Exchange', initGE);
  safe('HUD layout', initHudEdit);
  safe('Auto-save', startAutosave);
  safe('Sound', () => Audio.startAmbient());
  safe('Welcome', () => {
    log(`Welcome to ${CONFIG.GAME_NAME}, ${escapeHtml(G.profile.username)}!`, { color: '#ffd24a', scroll: true });
    if (!data) {
      log('Tip: click (or tap) trees, rocks, fishing spots and monsters to interact. Right-click or long-press for more options.', { color: '#bfe0ff' });
      log('Your backpack has everything to start: an axe, pickaxe, fishing gear, a tinderbox, a bucket and some food.', { color: '#bfe0ff' });
      log('Try: chop a tree (Woodcutting), light a fire with logs (Firemaking), net shrimp at the river and cook them on the fire.', { color: '#bfe0ff' });
      log('Visit the Quest Board in the courtyard to start your adventure. Tap the 📊 tab to see your skills.', { color: '#bfe0ff' });
    } else log(`Your progress was loaded. Total play time: ${Math.floor(G.playTime / 60)} minutes.`, { color: '#bfe0ff' });
  });
  safe('Coach', () => { if (!data) startCoach(); });
  safe('Cloud tip', () => { if (data && cloudConfigured() && !cloudSignedIn() && (G.playTime || 0) > 3600) setTimeout(() => log('💾 Tip: sign in with ☁️ Account on the start menu to keep your characters safe online, on every device.', { color: '#9fe0ff' }), 9000); });
  safe('What\'s new', () => { if (data && G.settings.seenNews !== 'n5') setTimeout(showNews, 2500); });
  safe('Save', () => saveGame('event'));
  try { (await import('./gathering.js')).registerToolActs(); } catch (e) { console.error('[start-up] tool actions failed', e); }
  try { initFriends(); } catch (e) { console.error('[start-up] friends failed', e); }
  try { await initNetwork(mode); } catch (e) { console.error('[start-up] network failed', e); }
}

// ============================================================================
// HUD
// ============================================================================
let activeTab = 'inventory';
function setTab(tab, force) {
  const mobile = G.isMobile;
  if (!force && tab === activeTab && !document.body.classList.contains('panel-collapsed')) {   // clicking the open tab again closes the panel (PC + mobile)
    document.body.classList.add('panel-collapsed');
    return;
  }
  if (tab !== 'friends') friendsTabHidden();
  activeTab = tab;
  document.body.classList.remove('panel-collapsed');
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === 'panel-' + tab));
  renderTab(tab);
}
function renderTab(tab) {
  switch (tab) {
    case 'combat': renderCombatTab(); break;
    case 'skills': renderSkillsTab(); break;
    case 'quests': renderQuests(); break;
    case 'inventory': renderInventory(); break;
    case 'equipment': renderEquipment(); break;
    case 'prayer': renderPrayerTab(); break;
    case 'magic': renderSpellbook(); break;
    case 'settings': renderSettings(); break;
    case 'friends': renderFriendsTab(); break;
    default: break;
  }
}

function setupChatResize() {
  const box = $('chatbox');
  if (!box || box.querySelector('#chat-grip')) return;
  const grip = document.createElement('div');
  grip.id = 'chat-grip';
  grip.title = 'Drag to resize the chat (double-tap to reset)';
  grip.innerHTML = '<span></span>';
  box.appendChild(grip);
  const scale = () => G.settings.uiScale || 1;
  const apply = (w, h) => {
    const k = scale();
    const nw = clamp(w, 240, window.innerWidth / k - 16), nh = clamp(h, 90, window.innerHeight / k - 24);
    box.style.width = nw + 'px';
    box.style.height = nh + 'px';
    return [nw, nh];
  };
  if (G.settings.chatW && G.settings.chatH) apply(G.settings.chatW, G.settings.chatH);
  window.addEventListener('resize', () => { if (box.style.width) apply(box.offsetWidth, box.offsetHeight); });
  let drag = null, lastTap = 0;
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    const now = performance.now();
    if (now - lastTap < 350) { box.style.width = ''; box.style.height = ''; G.settings.chatW = G.settings.chatH = 0; saveSettings(); lastTap = 0; return; }
    lastTap = now;
    grip.setPointerCapture(e.pointerId);
    drag = { sx: e.clientX, sy: e.clientY, w: box.offsetWidth, h: box.offsetHeight };
    grip.classList.add('drag');
  });
  grip.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const k = scale();
    apply(drag.w + (e.clientX - drag.sx) / k, drag.h - (e.clientY - drag.sy) / k);
    const log = $('chat-log'); log.scrollTop = log.scrollHeight;
  });
  const end = () => { if (!drag) return; drag = null; grip.classList.remove('drag'); if (box.style.width) { G.settings.chatW = box.offsetWidth; G.settings.chatH = box.offsetHeight; saveSettings(); } };
  grip.addEventListener('pointerup', end);
  grip.addEventListener('pointercancel', end);
}

function wireHud() {
  document.querySelectorAll('.tab-btn').forEach((b) => b.addEventListener('click', () => { Audio.click(); setTab(b.dataset.tab); }));
  if (G.isMobile) document.body.classList.add('panel-collapsed', 'chat-collapsed');
  setJoystick(G.settings.joystick);
  const muteBtn = $('btn-mute');
  const syncMute = () => { muteBtn.textContent = G.settings.mute ? '🔇' : '🔊'; muteBtn.classList.toggle('off', G.settings.mute); };
  muteBtn.onclick = () => { Audio.setMuted(!G.settings.mute); syncMute(); saveSettings(); if (activeTab === 'settings') renderSettings(); };
  syncMute();
  $('btn-fullscreen').onclick = () => toggleFullscreen();
  $('btn-joystick').onclick = () => { setJoystick(!G.settings.joystick); G.settings.joystickChosen = true; saveSettings(); Audio.click(); };
  $('btn-panel-toggle').onclick = () => { document.body.classList.toggle('panel-collapsed'); Audio.click(); if (!document.body.classList.contains('panel-collapsed')) renderTab(activeTab); };
  $('btn-chat-toggle').onclick = () => { document.body.classList.toggle('chat-collapsed'); Audio.click(); const b = $('chat-log'); b.scrollTop = b.scrollHeight; };
  $('orb-run').onclick = () => { const p = G.player; if (p.runEnergy < 1 && !p.running) { log('You don\'t have enough energy to run.'); return; } p.running = !p.running; Audio.click(); };
  $('orb-prayer').onclick = () => { Audio.click(); if (!toggleQuickPrayers()) setTab('prayer', true); };   // quick-prayers on/off (or open the prayer tab when none are set)
  $('orb-prayer').oncontextmenu = (e) => { e.preventDefault(); setTab('prayer', true); };
  $('orb-hp').onclick = () => log(`Hitpoints: ${Math.ceil(G.player.hp)} / ${G.player.maxHp}`);
  // Chat resize: drag the corner grip (top-right of the chat box) to make it wider and taller.
  setupChatResize();
  $('modal-backdrop').addEventListener('pointerdown', (e) => { if (e.target === $('modal-backdrop')) closeModal(); });
  Bus.on('quest', () => { if (activeTab === 'quests') renderQuests(); });
  Bus.on('xp', () => { if (activeTab === 'combat') renderCombatTab(); });
  setTab('inventory', true);
  if (G.isMobile) document.body.classList.add('panel-collapsed');
  renderEquipment();
  updateQuestTracker();
  updateXpTracker();
  $('chat-name').textContent = G.profile.username + ':';
  $('fps-counter').classList.toggle('hidden', !G.settings.showFps);
}

const settingsOpen = new Set();   // which sections are unfolded (kept between re-renders)
function renderSettings() {
  const panel = $('panel-settings');
  const on = (v) => (v ? 'on' : '');
  const tog = (id, v, label) => `<button class="toggle ${on(v)}" id="${id}" aria-label="${label}"></button>`;
  const row = (label, ctl, hint = '', stack = false) => `<div class="set-row${stack ? ' stack' : ''}"><span class="set-lbl">${label}${hint ? `<small>${hint}</small>` : ''}</span><span class="set-ctl">${ctl}</span></div>`;
  const sec = (id, icon, title, rows) => `<details class="set-sec" data-sec="${id}" ${settingsOpen.has(id) ? 'open' : ''}><summary><span>${icon}</span>${title}</summary><div class="set-body">${rows.filter(Boolean).join('')}</div></details>`;
  const pc = !G.isMobile;
  panel.innerHTML = `
    <div class="panel-title">⚙️ Settings</div>
    <div class="settings-list">
      ${sec('display', '🖥️', 'Display & performance', [
        row('Graphics quality', GFX_LEVELS.map((k) => `<button class="btn btn-small ${on(G.settings.gfx === k)}" data-gfx="${k}">${GFX[k].label}</button>`).join(''), '', true),
        row('Frame rate limit', [30, 60, 90, 120, 0].map((f) => `<button class="btn btn-small ${on(Number(G.settings.fpsCap ?? 60) === f)}" data-fps="${f}">${f || 'Max'}</button>`).join(''), 'Lower = cooler PC, longer battery', true),
        row('HUD size', `<span class="hud-size"><button class="btn btn-small" id="ui-minus" aria-label="Smaller">−</button><b>${Math.round((G.settings.uiScale || 1) * 100)}%</b><button class="btn btn-small" id="ui-plus" aria-label="Larger">+</button><button class="btn btn-small" id="ui-reset">100%</button></span>`, '', true),
        row('Camera zoom', `<input type="range" min="4.5" max="60" step="0.5" value="${cam.dist.toFixed(1)}" id="set-zoom">`, '', true),
        row('Full screen', '<button class="btn btn-small" id="set-fs">⛶ Toggle</button>'),
        pc ? row('Full screen on first click', tog('set-autofs', G.settings.autoFullscreen !== false, 'Auto full screen')) : '',
        row('Show FPS', tog('set-fps', G.settings.showFps, 'FPS')),
        row('Performance', '<span id="set-perf-txt" class="small">measuring…</span>', 'Live frame time, draw calls and your graphics card — handy when something feels slow'),
      ])}
      ${sec('effects', '✨', 'Graphics & effects', [
        row('HD graphics', tog('set-hd', G.settings.hd !== false, 'HD graphics'), 'Detailed ground & lighting'),
        row('Auto-optimize', tog('set-auto', G.settings.autoOptimize, 'Auto optimize'), 'Lowers detail if the game stutters'),
        row('Weather effects', tog('set-wx', G.settings.weather !== false, 'Weather effects'), 'Rain, snow, wet or snowy ground and stormy skies. Off = always clear weather.'),
        G.settings.weather !== false ? row('Rain', tog('set-rain', G.settings.rain !== false, 'Rain')) : '',
        G.settings.weather !== false ? row('Snow', tog('set-snow', G.settings.snow !== false, 'Snow'), 'Winter only (Dec–Feb)') : '',
        row('Loot beams', tog('set-beams', G.settings.lootBeams !== false, 'Loot beams'), 'Light on valuable drops'),
        row('Tile indicators', tog('set-tiles', G.settings.tiles === true, 'Tile indicators')),
        row('More options', '<button class="btn btn-small" id="set-gfx2">🎨 Graphics…</button>'),
        row('Screen setup', '<button class="btn btn-small" id="set-redetect">🔍 Re-detect</button>', escapeHtml(device.info)),
      ])}
      ${sec('purelite', '🧰', 'PureLite', [
        row('PureLite mode', tog('pl-on', pl().on, 'PureLite mode'), 'Helpful extras in the spirit of RuneLite. Turn it off any time.'),
        ...(pl().on ? PL_FEATURES.map(([k, name, hint]) => row(name, tog('pl-' + k, pl()[k] !== false, name), hint)) : []),
      ])}
      ${sec('rules', '⚰️', 'Game rules', [
        row('Deaths', ['gentle', 'classic'].map((k) => `<button class="btn btn-small ${on((G.settings.deathRule || 'gentle') === k)}" data-death="${k}">${k === 'gentle' ? 'Gentle' : 'Classic'}</button>`).join(''), 'Gentle: keep everything. Classic: keep 3 items, the rest wait in a gravestone for 15 minutes. (World 2 always uses Classic.)', true),
        row('Random events', tog('set-revents', G.settings.randomEvents !== false, 'Random events'), 'Friendly visitors with gifts every so often. Never harmful.'),
      ])}
      ${sec('backups', '💾', 'Saves & backups', [
        `<div class="set-row"><div class="muted small">The game keeps your last 3 saves of this character (at least 10 minutes apart). Restoring one reloads the game.${cloudSignedIn() ? ' You are signed in, so your character is also kept online.' : ' Sign in with ☁️ Account on the start menu to keep your characters online too.'}</div></div>`,
        ...listBackups(G.profile.username).map((b, i) => row(`${new Date(b.savedAt || 0).toLocaleString()}`, `<button class="btn btn-small" data-bak="${i}">Restore</button>`, `Total level ${Object.values(b.skills || {}).reduce((a, s) => a + (s.level || 1), 0)} · ${Math.floor((b.playTime || 0) / 60)} min played`)),
      ])}
      ${sec('access', '♿', 'Accessibility', [
        row('Colour-blind friendly', tog('set-cb', !!G.settings.cb, 'Colour-blind friendly'), 'Red/green become orange/blue: monsters on the map, health bars and party markers.'),
        row('Text size', ['n', 'l', 'xl'].map((k) => `<button class="btn btn-small ${on((G.settings.textSize || 'n') === k)}" data-tsz="${k}">${{ n: 'Normal', l: 'Large', xl: 'Extra large' }[k]}</button>`).join(''), 'Bigger chat, windows and quest text (handy on phones).', true),
      ])}
      ${sec('interface', '🧩', 'Interface', [
        row('On-screen alerts', tog('set-toasts', G.settings.toasts, 'On-screen alerts'), 'e.g. backpack full'),
        row('XP gain numbers', tog('set-xpdrops', G.settings.xpDrops !== false, 'XP gain numbers')),
        row('Hit splats', tog('set-splats', G.settings.hitSplats !== false, 'Hit splats')),
        row('Level-up box', tog('set-lvl', G.settings.levelDialog !== false, 'Level-up box')),
        row('Area name pop-up', tog('set-area', G.settings.areaToast !== false, 'Area name pop-up')),
        row('Item pop-up text', tog('set-pickup', G.settings.pickupText !== false, 'Item pop-up text')),
        row('Quest tracker', `<span class="hud-size"><button class="btn btn-small" id="set-qt-show">${G.settings.questTracker !== false ? '👁 Shown' : '🚫 Hidden'}</button><button class="btn btn-small" id="set-qt-move">✋ Move</button><button class="btn btn-small" id="set-qt-reset" title="Reset position">↺</button></span>`, '', true),
        row('Move the HUD', '<button class="btn btn-small" id="set-hud">✋ Configure HUD</button>', 'Drag any element where you want it'),
        (navigator.standalone === true || matchMedia('(display-mode: standalone)').matches) ? '' : row('Home screen icon', '<button class="btn btn-small" id="set-install">📲 Add</button>', 'Opens the game straight from your icon'),
        !pc ? row('Phone layout', '<button class="btn btn-small" id="set-phonelayout">📱 Use recommended</button>', 'Puts everything in the suggested spots') : '',
      ])}
      ${sec('controls', '🎮', 'Controls', [
        row('Free running', tog('set-freerun', G.settings.freeRun !== false, 'Free running'), 'No run-energy use outside combat'),
        pc ? row('Keyboard keys', '<button class="btn btn-small" id="set-keys">⌨️ Configure…</button>', 'Change what each key does') : '',
        pc ? row('Game cursors', tog('set-cursors', G.settings.cursors !== false, 'Custom cursors')) : '',
        !pc ? row('Touch joystick', tog('set-joy', G.settings.joystick, 'Joystick')) : '',
      ])}
      ${sec('sound', '🔊', 'Sound', [
        row('Sound', tog('set-mute', !G.settings.mute, 'Sound')),
        row('Music', tog('set-music', G.settings.music !== false, 'Music'), 'Soft background tunes that change with the area'),
        row('Volume', `<input type="range" min="0" max="1" step="0.05" value="${G.settings.volume}" id="set-vol">`, '', true),
      ])}
      ${sec('data', '💾', 'Save & account', [
        `<div class="set-btns"><button class="btn" id="set-save">💾 Save now</button><button class="btn" id="set-account">☁️ Account</button><button class="btn" id="set-export">📤 Export</button><button class="btn" id="set-import">📥 Import</button></div>`,
        `<div class="set-btns"><button class="btn btn-primary" id="set-mainmenu">🏠 Main menu</button><button class="btn" id="set-logout">🚪 Log out</button><button class="btn btn-danger" id="set-delete">🗑️ Delete character</button></div>`,
      ])}
      <div class="set-info">${escapeHtml(G.profile.username)} · ${G.mode === 'online' ? CONFIG.WORLD_NAME + ' (Live)' : 'Solo'} · Played ${Math.floor(G.playTime / 60)} min<br>Auto-saves every ${CONFIG.AUTOSAVE_SECONDS}s · v${CONFIG.VERSION}</div>
    </div>`;
  panel.querySelectorAll('details.set-sec').forEach((d) => d.addEventListener('toggle', () => { if (d.open) settingsOpen.add(d.dataset.sec); else settingsOpen.delete(d.dataset.sec); }));
  const acc = panel.querySelector('#set-account'); if (acc) acc.onclick = () => openAccount();
  panel.querySelectorAll('[data-fps]').forEach((b) => b.addEventListener('click', () => { G.settings.fpsCap = Number(b.dataset.fps); nextFrameAt = 0; saveSettings(); renderSettings(); }));
  panel.querySelectorAll('[data-gfx]').forEach((b) => b.addEventListener('click', () => { G.settings.gfx = b.dataset.gfx; applyGraphics(); saveSettings(); renderSettings(); }));
  const bump = (d) => {
    if (d === 0) { G.settings.uiAuto = false; G.settings.uiScale = 1; }
    else { G.settings.uiAuto = false; G.settings.uiScale = (G.settings.uiScale || 1) + d; }
    applyUiScale(); saveSettings(); renderSettings();
  };
  panel.querySelector('#set-auto').onclick = () => { G.settings.autoOptimize = !G.settings.autoOptimize; saveSettings(); renderSettings(); };
  const curBtn = panel.querySelector('#set-cursors'); if (curBtn) curBtn.onclick = () => { G.settings.cursors = G.settings.cursors === false; applyCursorSetting(); saveSettings(); renderSettings(); };
  const keysBtn = panel.querySelector('#set-keys'); if (keysBtn) keysBtn.onclick = () => openKeybinds();
  panel.querySelector('#set-redetect').onclick = () => { redetectDevice(); saveSettings(); renderSettings(); log(`Screen detected: ${device.info}. Graphics set to ${gfx().label}, HUD ${Math.round(G.settings.uiScale * 100)}%.`, { color: '#9fe0ff' }); };
  panel.querySelector('#ui-minus').onclick = () => bump(-0.1);
  panel.querySelector('#ui-plus').onclick = () => bump(0.1);
  panel.querySelector('#ui-reset').onclick = () => bump(0);
  for (const [id, key] of [['set-xpdrops', 'xpDrops'], ['set-splats', 'hitSplats'], ['set-lvl', 'levelDialog'], ['set-area', 'areaToast']]) panel.querySelector('#' + id).onclick = () => { G.settings[key] = G.settings[key] === false; saveSettings(); renderSettings(); };
  const afs = panel.querySelector('#set-autofs'); if (afs) afs.onclick = () => { G.settings.autoFullscreen = G.settings.autoFullscreen === false; saveSettings(); renderSettings(); };
  panel.querySelector('#set-pickup').onclick = () => { G.settings.pickupText = G.settings.pickupText === false; saveSettings(); renderSettings(); };
  panel.querySelector('#set-toasts').onclick = () => { G.settings.toasts = !G.settings.toasts; saveSettings(); renderSettings(); };
  panel.querySelectorAll('[data-bak]').forEach((b) => b.addEventListener('click', () => {
    if (!confirm('Go back to this older save? Progress since then will be lost (your current save is kept as a backup).')) return;
    G.noSave = true;
    if (restoreBackup(G.profile.username, +b.dataset.bak)) location.reload();
  }));
  panel.querySelector('#set-cb').onclick = () => { G.settings.cb = !G.settings.cb; saveSettings(); applyA11y(); renderSettings(); log(G.settings.cb ? 'Colour-blind friendly colours on (health bars change as monsters appear).' : 'Colour-blind friendly colours off.'); };
  panel.querySelectorAll('[data-tsz]').forEach((b) => b.addEventListener('click', () => { G.settings.textSize = b.dataset.tsz; saveSettings(); applyA11y(); Audio.click(); renderSettings(); }));
  panel.querySelector('#set-revents').onclick = () => { G.settings.randomEvents = G.settings.randomEvents === false; saveSettings(); renderSettings(); };
  panel.querySelector('#set-hd').onclick = () => { G.settings.hd = G.settings.hd === false; applyGraphics(); saveSettings(); renderSettings(); };
  for (const [id, key] of [['set-wx', 'weather'], ['set-rain', 'rain'], ['set-snow', 'snow']]) if (panel.querySelector('#' + id)) panel.querySelector('#' + id).onclick = () => { G.settings[key] = G.settings[key] === false; saveSettings(); renderSettings(); };
  panel.querySelector('#set-gfx2').onclick = () => { Audio.click(); openGraphicsSettings(); };
  panel.querySelector('#set-tiles').onclick = () => { const on = G.settings.tiles === true; G.settings.tiles = !on; saveSettings(); renderSettings(); };
  panel.querySelectorAll('[data-death]').forEach((b) => b.addEventListener('click', () => { G.settings.deathRule = b.dataset.death; saveSettings(); Audio.click(); renderSettings(); }));
  panel.querySelector('#pl-on').onclick = () => { Audio.click(); setPL('on', !pl().on); if (pl().on) log('PureLite is on: ground labels, resource timers, an info box, idle alerts and item prices.', { color: '#7fe0ff' }); renderSettings(); };
  for (const [k] of PL_FEATURES) { const b = panel.querySelector('#pl-' + k); if (b) b.onclick = () => { Audio.click(); setPL(k, pl()[k] === false); renderSettings(); }; }
  panel.querySelector('#set-beams').onclick = () => { G.settings.lootBeams = G.settings.lootBeams === false; for (const gi of G.groundItems) if (gi.beam) gi.beam.visible = G.settings.lootBeams !== false; saveSettings(); renderSettings(); };
  panel.querySelector('#set-zoom').oninput = (e) => { cam.maxDist = Math.max(cam.maxDist, 60); cam.dist = Number(e.target.value); };
  panel.querySelector('#set-freerun').onclick = () => { G.settings.freeRun = G.settings.freeRun === false; saveSettings(); renderSettings(); };
  panel.querySelector('#set-qt-move').onclick = () => { Audio.click(); enterHudEdit(); };
  panel.querySelector('#set-qt-show').onclick = () => { G.settings.questTracker = G.settings.questTracker === false; saveSettings(); updateQuestTracker(); renderSettings(); };
  panel.querySelector('#set-qt-reset').onclick = () => { resetHudPart('quest-tracker'); };
  const instBtn = panel.querySelector('#set-install'); if (instBtn) instBtn.onclick = () => { Audio.click(); installApp(); };
  const plBtn = panel.querySelector('#set-phonelayout'); if (plBtn) plBtn.onclick = () => { Audio.click(); import('./hudedit.js').then((m) => { m.applyRecommendedLayout(); log('The recommended phone layout is on.', { color: '#9fe0ff' }); }); };
  panel.querySelector('#set-hud').onclick = () => { Audio.click(); enterHudEdit(); };
  panel.querySelector('#set-fs').onclick = () => toggleFullscreen();
  panel.querySelector('#set-mute').onclick = () => { Audio.setMuted(!G.settings.mute); $('btn-mute').textContent = G.settings.mute ? '🔇' : '🔊'; saveSettings(); renderSettings(); };
  const musicBtn = panel.querySelector('#set-music'); if (musicBtn) musicBtn.onclick = () => { G.settings.music = G.settings.music === false; saveSettings(); renderSettings(); };
  panel.querySelector('#set-vol').oninput = (e) => { Audio.setVolume(Number(e.target.value)); saveSettings(); };
  const joyBtn = panel.querySelector('#set-joy'); if (joyBtn) joyBtn.onclick = () => { setJoystick(!G.settings.joystick); G.settings.joystickChosen = true; saveSettings(); renderSettings(); };
  panel.querySelector('#set-fps').onclick = () => { G.settings.showFps = !G.settings.showFps; $('fps-counter').classList.toggle('hidden', !G.settings.showFps); saveSettings(); renderSettings(); };
  panel.querySelector('#set-save').onclick = () => { if (saveGame('manual')) log('Your game has been saved.', { color: '#9f9' }); };
  panel.querySelector('#set-export').onclick = () => {
    saveGame('manual');
    const code = exportSave();
    openModal('Export Save Code', (body) => {
      body.innerHTML = `<p class="muted small">Copy this code and use <b>Import</b> on your other device (PC ↔ mobile).</p><textarea class="save-code" readonly id="exp-code">${escapeHtml(code)}</textarea><div class="login-row"><button class="btn btn-primary" id="exp-copy">📋 Copy</button></div><div id="exp-msg" class="login-msg"></div>`;
      const ta = body.querySelector('#exp-code');
      body.querySelector('#exp-copy').addEventListener('click', async () => {
        ta.select();
        let ok = false;
        try { await navigator.clipboard.writeText(code); ok = true; } catch (e) { try { ok = document.execCommand('copy'); } catch (e2) { ok = false; } }
        body.querySelector('#exp-msg').textContent = ok ? 'Copied to clipboard!' : 'Select the text and copy it manually.';
      });
    }, { cls: 'small' });
  };
  panel.querySelector('#set-import').onclick = () => openImport();
  panel.querySelector('#set-mainmenu').onclick = () => { saveGame('manual'); G.started = false; try { sessionStorage.removeItem('3dr_autologin'); } catch (e) { /* ignore */ } location.reload(); };
  panel.querySelector('#set-logout').onclick = () => { saveGame('manual'); G.started = false; location.reload(); };
  panel.querySelector('#set-delete').onclick = () => {
    openModal('Delete character?', (body) => {
      body.innerHTML = `<p>Permanently delete <b>${escapeHtml(G.profile.username)}</b> from this device? Export a save code first if you want a backup.</p><div class="login-row"><button class="btn" id="del-yes" style="background:#6a1a10">Delete forever</button><button class="btn" id="del-no">Cancel</button></div>`;
      body.querySelector('#del-no').onclick = () => closeModal();
      body.querySelector('#del-yes').onclick = () => { G.started = false; deleteCharacter(G.profile.username); location.reload(); };
    }, { cls: 'small' });
  };
}

// Orbs, region & misc HUD -------------------------------------------------------
const regionSeen = {}; let lastRegionToast = -1e9;
let hudTimer = 0, lastRegion = '', fpsFrames = 0, fpsTime = 0;
function setOrb(id, cur, max, label) {
  const orb = $(id);
  const pct = clamp(cur / max, 0, 1);
  orb.querySelector('.orb-fill').style.height = (pct * 100).toFixed(0) + '%';
  orb.querySelector('.orb-val').textContent = label;
  orb.classList.toggle('low', pct < 0.25);
  orb.classList.toggle('mid', pct >= 0.25 && pct < 0.5);
}
function updateHud(dt) {
  const p = G.player;
  fpsFrames++; fpsTime += dt;
  if (fpsTime >= 0.5) {
    G.fps = Math.round(fpsFrames / fpsTime); $('fps-counter').textContent = `${G.fps} FPS`;
    const inf = G.renderer && G.renderer.info;
    G.perf = { ms: +(1000 * fpsTime / Math.max(1, fpsFrames)).toFixed(1), calls: inf ? inf.render.calls : 0, tris: inf ? inf.render.triangles : 0, gpu: G.perf && G.perf.gpu ? G.perf.gpu : (readGpuName() || 'unknown') };
    const pe = document.getElementById('set-perf-txt'); if (pe) pe.innerHTML = `<b>${G.perf.ms} ms</b> / frame · <b>${G.perf.calls}</b> draw calls · <b>${(G.perf.tris / 1000).toFixed(0)}k</b> triangles<br><span class="muted small">${G.perf.gpu.slice(0, 70)}</span>`;
    fpsFrames = 0; fpsTime = 0;
  }
  hudTimer += dt;
  if (hudTimer < 0.2) return;
  hudTimer = 0;
  setOrb('orb-hp', p.hp, p.maxHp, String(Math.ceil(p.hp)));
  const pl = G.skills.prayer.level;
  setOrb('orb-prayer', p.prayer, pl, String(Math.ceil(p.prayer)));
  $('orb-prayer').classList.toggle('on', Object.values(G.prayers).some(Boolean));
  setOrb('orb-run', p.runEnergy, 100, String(Math.floor(p.runEnergy)));
  $('orb-run').classList.toggle('on', p.running);
  const reg = regionAt(p.pos.x, p.pos.z);
  $('region-label').textContent = reg.name;
  if (reg.id !== lastRegion) {
    if (lastRegion) {
      // the banner is only for places you have not seen for a while (the name under the minimap is always there)
      const nowS = performance.now() / 1000, seenAt = regionSeen[reg.id] ?? -1e9;
      regionSeen[reg.id] = nowS;
      if (G.settings.areaToast !== false && nowS - seenAt > 300 && nowS - lastRegionToast > 8) {
        lastRegionToast = nowS;
        const t = $('region-toast');
        t.textContent = reg.name;
        t.classList.remove('hidden');
        t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
      }
      if (reg.wild) log('You have entered the Ashlands! Other players can attack you here. If you die, you keep only your 3 most valuable items.', { color: '#ff6060' });
    }
    lastRegion = reg.id;
  }
  regionSeen[reg.id] = performance.now() / 1000;      // standing in a place keeps it "fresh"
  const wi = $('wild-indicator');
  if (reg.wild) { wi.classList.remove('hidden'); wi.innerHTML = `<span class="skull">☠</span>Ashlands Level ${reg.wildLevel}<br><small>PvP enabled</small>`; }
  else wi.classList.add('hidden');
  $('compass').firstElementChild.style.transform = `rotate(${cam.yaw}rad)`;
  // Close dialogue if walked away
  const anchor = dialogueAnchor();
  if (anchor && isDialogueOpen() && Math.hypot(anchor.x - p.pos.x, anchor.z - p.pos.z) > 7) closeDialogue();
  if (activeTab === 'prayer' && Object.values(G.prayers).some(Boolean)) {
    const el = document.querySelector('#panel-prayer .prayer-points');
    if (el) el.textContent = `Prayer: ${Math.ceil(p.prayer)} / ${pl}`;
  }
  if (activeTab === 'skills' && G.tickCount % 5 === 0) renderSkillsTab();
}
Bus.on('hp', () => { if (G.player) setOrb('orb-hp', G.player.hp, G.player.maxHp, String(Math.ceil(G.player.hp))); });

// ============================================================================
// MAIN LOOP
// ============================================================================
let tickAcc = 0, mmTimer = 0, birdTimer = 8, dustT = 0;
const mmCtx = () => $('minimap').getContext('2d');
let mm = null;

function gameTick() {
  G.tickCount++;
  playerTick();
  skillTick();
  combatTick();
}

// Frame-rate limit (Settings). Rendering faster than needed only heats the PC / drains the battery.
let nextFrameAt = 0, zoomSaveT = 0, zoneT = 0, lastRaf = 0, rafMs = 16.7;
function frame() {
  requestAnimationFrame(frame);
  const cap = Number(G.settings.fpsCap ?? 60);
  {
    // measure the screen's own refresh rate (60, 120, 144, 165 Hz...)
    const now = performance.now();
    if (lastRaf) { const d = now - lastRaf; if (d > 2 && d < 50) rafMs = rafMs * 0.95 + d * 0.05; }
    lastRaf = now;
    // A limit at or above the screen's refresh rate is no limit at all. Skipping frames there used to halve the
    // frame rate on 144 Hz monitors (a 120 limit gave ~72 fps), so only throttle when the limit is clearly lower.
    if (cap > 0 && cap < 0.92 * (1000 / rafMs)) {
      const step = 1000 / cap;
      if (now < nextFrameAt - rafMs * 0.5) return;            // half a refresh of slack: no aliasing between the two rates
      nextFrameAt = Math.max(nextFrameAt + step, now - step);
    }
  }
  const rawDt = clock.getDelta();
  const dt = Math.min(rawDt, 0.1);
  adaptResolution(rawDt);
  if (!G.started) {
    G.time += dt;
    if (G.world) {
      // Attract-mode camera orbit behind the login screen
      const a = G.time * 0.05;
      camera.position.set(Math.sin(a) * 60, 30, Math.cos(a) * 60);
      camera.lookAt(0, 2, 0);
      updateWorld(dt, nightF);
      updateDayNight(dt);
      G.fx.update(dt);
      renderer.render(scene, camera);
    }
    return;
  }
  G.time += dt;
  G.playTime += dt;
  tickAcc += dt;
  while (tickAcc >= CONFIG.TICK) { tickAcc -= CONFIG.TICK; try { gameTick(); } catch (e) { console.error(e); } }
  try {
    try { updateSailing(dt); updateEvents(dt); } catch (e) { console.error(e); }
    updatePlayer(dt, getMoveInput());
    dustT += dt;
    const pl = G.player;
    if (pl && pl.moving && pl.moveSpeed > CONFIG.WALK_SPEED + 0.5 && dustT > 0.16) {
      dustT = 0;
      const rid = regionAt(pl.pos.x, pl.pos.z).id;
      const col = ['frost', 'hjalmar', 'lake', 'colossus'].includes(rid) ? 0xf4f8ff : ['desert', 'qadir', 'ziggurat', 'statue'].includes(rid) ? 0xe0c890 : 0x9a8466;
      G.fx.burst(pl.pos.x - Math.sin(pl.rotY) * 0.3, pl.pos.y + 0.1, pl.pos.z - Math.cos(pl.rotY) * 0.3, { count: 3, color: col, speed: 0.7, up: 0.8, life: 0.6, size: 0.24, gravity: 1 });
    }
    updateControls(dt);
    updatePet(dt, groundY);
    zoomSaveT += dt;
    if (zoomSaveT > 2) { zoomSaveT = 0; const z = Math.round(cam.dist * 10) / 10; if (z !== G.settings.camDist) { G.settings.camDist = z; saveSettings(); } }   // remember the zoom level
    updateWorld(dt, nightF);
    updateCombat(dt);
    updateNetwork(dt);
    try { updatePureLite(dt); updateAmbient(dt, nightF); updateTiles(dt); updateAttention(); updateFxLights(dt); updateWeather(dt, camera.position.x, camera.position.y, camera.position.z); } catch (e) { /* cosmetic */ }
    updateDayNight(dt);
    G.fx.update(dt);
    updateHud(dt);
    mmTimer += dt;
    if (mmTimer > (G.isMobile ? 0.066 : 0.033)) { mmTimer = 0; if (!mm) mm = mmCtx(); drawMinimap(mm, 180, cam.yaw); }
    zoneT += dt;
    if (zoneT > 1) {
      zoneT = 0;
      const rg = regionAt(G.player.pos.x, G.player.pos.z), id = rg.id;
      const zone = rg.dungeon || ['crypt', 'mine'].includes(id) ? 'dungeon' : ['frost', 'hjalmar', 'lake', 'colossus'].includes(id) ? 'frost' : ['desert', 'qadir', 'ziggurat', 'statue'].includes(id) ? 'desert' : ['swamp', 'bogwater'].includes(id) ? 'swamp' : ['coast', 'saltmere'].includes(id) ? 'coast' : rg.safe ? 'town' : 'field';
      Audio.zoneTick(zone, nightF, Math.abs(G.player.pos.x - riverXNow(G.player.pos.z)) < 16, !!G.player.combatTarget);
    }
    birdTimer -= dt;
    if (birdTimer < 0) { birdTimer = 6 + Math.random() * 14; if (nightF < 0.5 && !regionAt(G.player.pos.x, G.player.pos.z).dark) Audio.bird(); }
  } catch (e) { console.error(e); }
  renderer.render(scene, camera);
}

/**
 * Thousands of building parts (roofs, chimneys, walls) never move, yet three.js recomputed every one of their matrices every
 * frame. A plain group at the origin holding only meshes is static scenery: compute its matrices once and skip it from then on.
 * (Anything that animates is a positioned/rotated group, has nested pivots, or belongs to an entity, NPC or monster.)
 */
function freezeStatic() {
  const dyn = new Set();
  for (const e of G.entities || []) { if (e.group) dyn.add(e.group); if (e.model && e.model.root) dyn.add(e.model.root); }
  for (const n of G.npcs || []) dyn.add(n.model.root);
  for (const e of G.enemies || []) dyn.add(e.model.root);
  const frozen = [];
  for (const c of scene.children) {
    if (!c.isGroup || c.matrixWorldAutoUpdate === false || dyn.has(c) || c.userData.dynamic) continue;
    if (c.position.lengthSq() !== 0 || c.rotation.x || c.rotation.y || c.rotation.z || c.scale.x !== 1 || c.scale.y !== 1 || c.scale.z !== 1) continue;
    if (!c.children.length) continue;
    let ok = true; c.traverse((k) => { if (k !== c && (!k.isMesh || k.isSkinnedMesh || k.isInstancedMesh)) ok = false; });   // only plain meshes all the way down
    if (!ok) continue;
    c.updateMatrixWorld(true);
    c.matrixWorldAutoUpdate = false;
    frozen.push(c);
  }
  G._frozenStatic = frozen;
}

// ============================================================================
// BOOT
// ============================================================================
async function boot() {
  const fill = $('loading-fill'), txt = $('loading-text');
  const progress = (p, t) => { fill.style.width = Math.round(p * 100) + '%'; if (t) txt.textContent = t; };
  try {
    progress(0.05, 'Preparing the renderer...');
    setupRenderer();
    G.dayOffset = CONFIG.DAY_LENGTH * 0.32;
    requestAnimationFrame(frame);
    await buildWorld(scene, progress);
    progress(0.95, 'Warming up shaders...');
    freezeStatic();
    renderer.compile(scene, camera);
    progress(1, 'Ready!');
    // Preload a few icons so the first inventory render is instant
    ['coins', 'bronze_axe', 'bronze_pickaxe', 'shrimp'].forEach((id) => getIcon(id));
    setTimeout(showLogin, 150);
  } catch (e) {
    console.error(e);
    txt.innerHTML = 'Something went wrong while loading the realm.<br><small>' + escapeHtml(e.message || String(e)) + '</small>';
    txt.style.color = '#ff8080';
  }
}
window.addEventListener('pointerdown', () => Audio.unlock(), { once: true });
document.addEventListener('gesturestart', (e) => e.preventDefault());
boot();
