// ============================================================================
// PureScape — config.js
// Global configuration, shared game state (G), event bus and small utilities.
// ============================================================================

import { TURN_SERVERS } from './turn-config.js';
export const CONFIG = {
  VERSION: '3.123.3',
  GAME_NAME: 'PureScape',

  // OSRS-style game tick (seconds)
  TICK: 0.6,


  // World / room
  WORLD_NAME: 'World 1',
  WORLD_ROOM: 'purescape-world-1',

  // Selectable worlds (each live world is its own multiplayer room). id 0 = offline.
  WORLDS: [
    { id: 1, name: 'World 1', room: 'purescape-world-1', type: 'Free', activity: 'General · PvP in the Ashlands', live: true },
    { id: 2, name: 'World 2', room: 'purescape-world-2', type: 'Classic', activity: 'Classic deaths (gravestones) · PvP in the Ashlands', live: true, deaths: 'classic' },
    { id: 3, name: 'World 3', room: 'purescape-world-3', type: 'Free', activity: 'Friends & skilling', live: true },
    { id: 0, name: 'Solo / Offline', room: '', type: 'Offline', activity: 'No multiplayer · plays anywhere', live: false },
  ],

  // PeerJS (WebRTC) — loaded lazily from CDN. If it fails the game stays in Solo mode.
  PEERJS_URL: 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js',
  // More relay (TURN) servers than PeerJS ships with, so friends behind strict routers or mobile networks can still connect.
  PEER_OPTIONS: {
    debug: 0,
    config: {
      iceCandidatePoolSize: 4,
      iceServers: [
        { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:global.stun.twilio.com:3478', 'stun:stun.cloudflare.com:3478'] },
        { urls: 'turn:eu-0.turn.peerjs.com:3478', username: 'peerjs', credential: 'peerjsp' },
        { urls: 'turn:us-0.turn.peerjs.com:3478', username: 'peerjs', credential: 'peerjsp' },
        { urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443', 'turns:openrelay.metered.ca:443?transport=tcp'], username: 'openrelayproject', credential: 'openrelayproject' },
      ],
    },
  },
  NET_CONNECT_TIMEOUT: 9000,
  NET_SEND_INTERVAL: 0.066,   // position updates per second = ~15
  NET_PROFILE_INTERVAL: 5,  // full profile re-broadcast (seconds)
  MAX_PEERS: 30,

  // Optional Supabase Realtime transport. Fill url + anonKey and set enabled:true
  // to use a Supabase broadcast channel instead of PeerJS (no other changes needed).
  SUPABASE: {
    enabled: false,
    url: '',
    anonKey: '',
    channel: 'purescape-world-1',
    clientUrl: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm',
  },

  // Persistence
  SAVE_PREFIX: 'purescape_save_v1:',
  SAVE_INDEX: 'purescape_chars_v1',
  SETTINGS_KEY: 'purescape_settings_v1',
  AUTOSAVE_SECONDS: 10,

  // World
  WORLD_HALF: 200,          // world spans -200..200 on X and Z
  DAY_LENGTH: 720,          // seconds for a full day/night cycle
  SPAWN: { x: 0, z: 12 },   // Lumhaven courtyard

  // Movement (world units per second)
  WALK_SPEED: 4.2,
  RUN_SPEED: 7.4,

  // Chat
  OVERHEAD_SECONDS: 5,
  CHAT_MAX_LINES: 160,
};

// Graphics quality presets
// The game used to be called "3D Realm MMO": copy any saves/settings stored under the old names to the new ones (originals are kept).
try {
  const OLD = [['3drealm_mmo_save_v1:', 'purescape_save_v1:'], ['3drealm_mmo_chars_v1', 'purescape_chars_v1'], ['3drealm_mmo_settings_v1', 'purescape_settings_v1'], ['3drealm_mmo_shared_stash_v1', 'purescape_shared_stash_v1']];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    for (const [a, b] of OLD) if (k && k.startsWith(a)) { const nk = b + k.slice(a.length); if (localStorage.getItem(nk) === null) localStorage.setItem(nk, localStorage.getItem(k)); }
  }
} catch (e) { /* storage unavailable */ }

export const GFX_LEVELS = ['low', 'medium', 'high', 'ultra'];
export const GFX = {
  low:    { maxPixels: 1.3e6, label: 'Low',    pixelRatio: 1,   shadows: false, shadowSize: 1024, shadowRange: 30, particles: 0.35, fog: 140, far: 600, lights: false },
  medium: { maxPixels: 2.6e6, label: 'Medium', pixelRatio: 1.5, shadows: true,  shadowSize: 1024, shadowRange: 30, particles: 0.7,  fog: 170, far: 750, lights: true },
  high:   { maxPixels: 4.5e6, label: 'High',   pixelRatio: 2,   shadows: true,  shadowSize: 2048, shadowRange: 38, particles: 1,    fog: 200, far: 900, lights: true },
  ultra:  { maxPixels: 8.5e6, label: 'Ultra',  pixelRatio: 3,   shadows: true,  shadowSize: 4096, shadowRange: 50, particles: 1.6,  fog: 260, far: 1100, lights: true },
};
export const gfx = () => GFX[G.settings.gfx] || GFX.high;


// ---------------------------------------------------------------------------
// Shared mutable game state. Every module imports G and reads/writes fields.
// ---------------------------------------------------------------------------
export const G = {
  scene: null,
  camera: null,
  renderer: null,
  time: 0,           // seconds since the world started
  tickCount: 0,
  dayPhase: 0.3,     // 0..1, 0.25 = noon-ish rising, 0.75 = night
  started: false,
  isMobile: false,
  isTouch: false,
  mode: 'solo',      // 'solo' | 'online'
  netStatus: 'offline',
  settings: {
    gfx: 'high',
    mute: false,
    volume: 0.7,
    joystick: false,
    showFps: false,
    uiScale: 1,
    fpsCap: 60,         // frame-rate limit (0 = unlimited)
    world: 1,
    autoOptimize: true, // adapt render resolution to keep the frame rate smooth
    uiAuto: false,      // (legacy) HUD size follows the screen size; off by default, HUD starts at 100%
    lastChar: '',
    detected: false,    // first-launch device detection has run
  },
  profile: {
    username: 'Adventurer',
    cls: 'warrior',
    colors: { tunic: '#2f6fbf', cape: '#b02a2a', legs: '#4a3a28', hair: '#3b2414', skin: '#e0ac7e' },
  },
  player: null,
  skills: {},
  inventory: [],
  equipment: {},
  bank: [],
  quests: {},
  questPoints: 0,
  combat: { style: 0, autoRetaliate: true, autocast: null },
  prayers: {},
  entities: [],      // interactable entities (trees, rocks, npcs, enemies, items, players)
  pickables: [],     // invisible hitbox meshes for raycasts
  enemies: [],
  npcs: [],
  resources: [],
  groundItems: [],
  remotePlayers: new Map(),
  fx: null,          // particle system (main.js)
  world: null,       // world refs (world.js)
  playTime: 0,
  geOffers: [], friends: [], friendPending: [], friendRequests: [],
  xpRate: 1,         // per character: 1 = authentic OSRS rates
  dirty: false,      // something worth saving changed
};

// ---------------------------------------------------------------------------
// Event bus
// ---------------------------------------------------------------------------
const listeners = new Map();
export const Bus = {
  on(evt, fn) {
    if (!listeners.has(evt)) listeners.set(evt, new Set());
    listeners.get(evt).add(fn);
    return () => listeners.get(evt).delete(fn);
  },
  off(evt, fn) { listeners.get(evt)?.delete(fn); },
  emit(evt, ...args) {
    const set = listeners.get(evt);
    if (!set) return;
    for (const fn of [...set]) {
      try { fn(...args); } catch (e) { console.error(`[Bus:${evt}]`, e); }
    }
  },
};

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const rand = (a, b) => a + Math.random() * (b - a);
export const randInt = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
export const chance = (p) => Math.random() < p;
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const dist2d = (ax, az, bx, bz) => { const dx = ax - bx, dz = az - bz; return Math.sqrt(dx * dx + dz * dz); };   // (Math.hypot is several times slower, and this runs thousands of times a frame)
export const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
export const damp = (current, target, lambda, dt) => lerp(current, target, 1 - Math.exp(-lambda * dt));
export function angleLerp(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2));
  if (d < 0) d += Math.PI * 2;
  return a + (d - Math.PI) * t;
}
export const $ = (id) => document.getElementById(id);
export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export function formatNum(n) {
  n = Math.floor(n);
  if (n >= 10_000_000) return Math.floor(n / 1_000_000) + 'M';
  if (n >= 100_000) return Math.floor(n / 1000) + 'K';
  return n.toLocaleString('en-US');
}
export function uid(len = 8) {
  const c = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  for (let i = 0; i < len; i++) s += c[Math.floor(Math.random() * c.length)];
  return s;
}
export function sanitizeName(s) {
  return String(s || '').replace(/[^A-Za-z0-9 _-]/g, '').trim().slice(0, 12);
}
export function detectMobile() {
  const touch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
  const ua = navigator.userAgent || '';
  const mobileUA = /Android|iPhone|iPad|iPod|Mobile|Silk|Kindle|Opera Mini/i.test(ua);
  const smallScreen = Math.min(window.innerWidth, window.innerHeight) < 820;
  return { touch, mobile: mobileUA || (touch && smallScreen) };
}

// ---------------------------------------------------------------------------
// Chat box logging. channel: 'game' | 'public' | 'trade' | 'system'
// ---------------------------------------------------------------------------
/** A small line of text that floats up and fades (e.g. "You pick some wheat."). */
export function popText(text) {
  const hud = document.getElementById('hud');
  if (!hud || !text || G.settings.pickupText === false) return;   // can be switched off in Settings
  let feed = document.getElementById('pickup-feed');
  if (!feed) { feed = document.createElement('div'); feed.id = 'pickup-feed'; hud.appendChild(feed); }
  const el = document.createElement('div');
  el.className = 'pickup-pop';
  el.textContent = text;
  feed.appendChild(el);
  while (feed.childElementCount > 4) feed.firstElementChild.remove();
  setTimeout(() => el.remove(), 2200);
}

/** Big on-screen message that pops up for a couple of seconds (same box as "Your backpack is full!"). */
export function showToast(text, force) {
  if (G.settings.toasts === false && !force) return;
  const app = document.getElementById('app'); if (!app) return;
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; app.appendChild(t); }
  t.textContent = text;
  t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
}

/** A small, quiet one-line hint for "you need level X" messages. */
export function showNeed(text) {
  const app = document.getElementById('app'); if (!app) return;
  let t = document.getElementById('need-toast');
  if (!t) { t = document.createElement('div'); t.id = 'need-toast'; app.appendChild(t); }
  t.textContent = text;
  t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
}

export function log(text, opts = {}) {
  // "You need a Woodcutting level of 15 to chop this tree" and friends also pop up on screen so you notice straight away
  if (opts.color === '#ff6060' && /^You (need|do not have a|don't have)/.test(String(text)) && !/backpack|ammo|bait|runes/i.test(String(text))) showNeed(text);     // always shown (small and quiet): you should know why nothing happened
  const box = document.getElementById('chat-log');
  if (!box) return;
  const ch = opts.channel || 'game';
  const line = document.createElement('div');
  line.className = `msg ch-${ch}`;
  if (opts.color) line.style.color = opts.color;
  if (opts.html) line.innerHTML = text; else line.textContent = text;
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 30;
  box.appendChild(line);
  while (box.childElementCount > CONFIG.CHAT_MAX_LINES) box.firstElementChild.remove();
  if (atBottom || opts.scroll) box.scrollTop = box.scrollHeight;
}
// your own relay servers (js/turn-config.js) are tried first, then the built-in ones
try { if (Array.isArray(TURN_SERVERS) && TURN_SERVERS.length) CONFIG.PEER_OPTIONS.config.iceServers.unshift(...TURN_SERVERS); } catch (e) { /* ignore */ }

/** Colour-blind friendly colours (Settings > Accessibility): red-green pairs become orange-blue. */
const CB = { '#ff2020': '#ff9a00', '#1fbf3a': '#3a8cff', '#2ecc40': '#3a8cff', '#ff5a3a': '#ff60ff', '#6fe08a': '#5ab0ff', '#ff4040': '#ff9a00', '#4080ff': '#4080ff' };
export const cbColor = (c) => (G.settings && G.settings.cb && CB[String(c).toLowerCase()]) || c;

