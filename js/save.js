// ============================================================================
// PureScape — save.js
// localStorage persistence (auto-save every 10s + on level-up / pickups /
// quest completion), multiple characters per browser, and portable
// Export / Import save codes for moving between PC and mobile.
// ============================================================================
import { G, CONFIG, Bus, $, log, sanitizeName } from './config.js';
import { initSkills, applyClassStart, SKILLS } from './skills.js';
import { ITEMS } from './inventory.js';
const ITEMS_OK = (id) => !!ITEMS[id];
import { initInventory, initEquipment, initBank, initQuests, giveStarterKit, sweepInventory } from './inventory.js';

const CODE_PREFIX = '3DR1.';
let autosaveTimer = null;
let pendingSave = null;

function keyFor(name) { return CONFIG.SAVE_PREFIX + name.toLowerCase(); }
// ---- save signature: a save edited by hand is noticed (a deterrent only: there is no game server) ----------
function signOf(data) {
  const { sig, ...rest } = data; void sig;
  const str = 'ps1|' + JSON.stringify(rest);
  let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}
const signed = (data) => { data.sig = signOf(data); return data; };
// ---- automatic backups: the last 3 saves of each character, at least 10 minutes apart ------------------------
const bakKey = (name) => keyFor(name) + '_bak';
export function listBackups(name) { try { return JSON.parse(localStorage.getItem(bakKey(name)) || '[]'); } catch (e) { return []; } }
function keepBackup(name) {
  try {
    const raw = localStorage.getItem(keyFor(name)); if (!raw) return;
    const cur = JSON.parse(raw), list = listBackups(name);
    if (list.length && (cur.savedAt || 0) - (list[0].savedAt || 0) < 10 * 60 * 1000) return;
    list.unshift(cur); localStorage.setItem(bakKey(name), JSON.stringify(list.slice(0, 3)));
  } catch (e) { /* storage full: backups are a bonus */ }
}
/** Puts an older save back (the current one becomes a backup first). */
export function restoreBackup(name, i) {
  const b = listBackups(name)[i]; if (!b) return false;
  keepBackup(name);
  b.savedAt = Date.now(); localStorage.setItem(keyFor(name), JSON.stringify(signed(b)));
  return true;
}

function storageOk() {
  try {
    const k = '__3dr_test__';
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    return true;
  } catch (e) {
    return false;
  }
}
const HAS_STORAGE = storageOk();
try { localStorage.removeItem('purescape_shared_stash_v1'); localStorage.removeItem('purescape_shared_stash_v1_ts'); } catch (e) { /* ignore */ }   // the Shared Stash was removed: characters share nothing

/** Deleted characters are remembered by name + time. Any save of that name created BEFORE the delete (even one re-saved by a stale tab or
 *  another device still running the old copy) is the old character and is never brought back; a character made afterwards is new. */
const TOMB_KEY = 'purescape_deleted_v1';
export const readTombs = () => { try { return JSON.parse(localStorage.getItem(TOMB_KEY) || '{}') || {}; } catch (e) { return {}; } };
export const writeTombs = (t) => { try { localStorage.setItem(TOMB_KEY, JSON.stringify(t)); } catch (e) { /* ignore */ } };
export function isStale(data, tombs) {
  if (!data || !data.username) return false;
  const tb = (tombs || readTombs())[String(data.username).toLowerCase()];
  return !!tb && (data.born === undefined ? true : data.born < tb);
}
// ---- friends belong to the PLAYER (this device), not to one character: deleting or creating characters never loses them ----
const DF_KEY = 'purescape_friends_v1';
const cleanNames = (a) => (Array.isArray(a) ? a.map((f) => sanitizeName(f)).filter(Boolean).slice(0, 100) : []);
const uniqNames = (a) => { const seen = new Set(), out = []; for (const n of a) { const k = n.toLowerCase(); if (!seen.has(k)) { seen.add(k); out.push(n); } } return out; };
function readDeviceFriends() {
  try { const d = JSON.parse(localStorage.getItem(DF_KEY) || 'null'); return d && typeof d === 'object' ? { friends: cleanNames(d.friends), pending: cleanNames(d.pending), requests: cleanNames(d.requests), ts: Number(d.ts) || 0 } : null; } catch (e) { return null; }
}
const sameLists = (a, b) => ['friends', 'pending', 'requests'].every((k) => JSON.stringify(a[k].map((n) => n.toLowerCase()).sort()) === JSON.stringify(b[k].map((n) => n.toLowerCase()).sort()));
/** Saves the current friends / requests so every character (old and new) on this device shares them. Only a real change moves the "last changed" time. */
export function writeDeviceFriends() {
  if (!HAS_STORAGE) return;
  try {
    const cur = { friends: uniqNames(G.friends || []), pending: uniqNames(G.friendPending || []), requests: uniqNames(G.friendRequests || []) };
    const old = readDeviceFriends();
    const changed = !old || !sameLists(old, cur);
    localStorage.setItem(DF_KEY, JSON.stringify({ ...cur, ts: changed ? Date.now() : (old.ts || 0) }));
    if (changed) Bus.emit('friendsChanged');
  } catch (e) { /* ignore */ }
}
/** The shared friends lists as stored on this device (for cloud sync). */
export function deviceFriendsSnapshot() { return HAS_STORAGE ? (readDeviceFriends() || { friends: [], pending: [], requests: [], ts: 0 }) : { friends: [], pending: [], requests: [], ts: 0 }; }
/** Takes friends from the cloud: newer cloud wins; if this device never recorded a change time, the two lists are merged. Returns the lists to upload, or null. */
export function mergeCloudFriends(remote) {
  const local = deviceFriendsSnapshot();
  const rem = { friends: cleanNames(remote.friends), pending: cleanNames(remote.pending), requests: cleanNames(remote.requests), ts: Number(remote.ts) || 0 };
  let next, push = false;
  if (!local.ts && (local.friends.length || local.pending.length || local.requests.length)) { next = { friends: uniqNames([...local.friends, ...rem.friends]), pending: uniqNames([...local.pending, ...rem.pending]), requests: uniqNames([...local.requests, ...rem.requests]) }; push = true; }
  else if (rem.ts > local.ts) next = rem;
  else if (local.ts > rem.ts) return { push: true, lists: local };
  else return { push: false, lists: local };
  const fl = new Set(next.friends.map((n) => n.toLowerCase()));
  next.pending = next.pending.filter((n) => !fl.has(n.toLowerCase())); next.requests = next.requests.filter((n) => !fl.has(n.toLowerCase()));
  try { localStorage.setItem(DF_KEY, JSON.stringify({ friends: next.friends, pending: next.pending, requests: next.requests, ts: push ? Date.now() : rem.ts })); } catch (e) { /* ignore */ }
  if (G.started) { G.friends = next.friends; G.friendPending = next.pending; G.friendRequests = next.requests; G.dirty = true; }
  return { push, lists: { ...next, ts: push ? Date.now() : rem.ts } };
}
/** Puts the shared friends list onto the current character. The first time ever, it gathers the friends from every existing character. */
export function applyDeviceFriends(own) {
  let d = HAS_STORAGE ? readDeviceFriends() : null;
  if (!d) {
    const all = { friends: [...(own?.friends || [])], pending: [...(own?.pending || [])], requests: [...(own?.requests || [])] };
    for (const n of listCharacters()) { try { const raw = JSON.parse(localStorage.getItem(keyFor(n)) || 'null'); if (raw) { all.friends.push(...cleanNames(raw.friends)); all.pending.push(...cleanNames(raw.friendPending)); all.requests.push(...cleanNames(raw.friendRequests)); } } catch (e) { /* ignore */ } }
    d = { friends: uniqNames(all.friends), pending: uniqNames(all.pending), requests: uniqNames(all.requests) };
  }
  const fl = new Set(d.friends.map((n) => n.toLowerCase()));
  G.friends = d.friends;
  G.friendPending = d.pending.filter((n) => !fl.has(n.toLowerCase()));
  G.friendRequests = d.requests.filter((n) => !fl.has(n.toLowerCase()));
  writeDeviceFriends();
}
export function listCharacters() {
  if (!HAS_STORAGE) return [];
  try {
    const arr = JSON.parse(localStorage.getItem(CONFIG.SAVE_INDEX) || '[]');
    const tombs = readTombs();
    return Array.isArray(arr) ? arr.filter((n) => {
      const raw = localStorage.getItem(keyFor(n)); if (!raw) return false;
      if (Object.keys(tombs).length) { try { if (isStale(JSON.parse(raw), tombs)) { localStorage.removeItem(keyFor(n)); return false; } } catch (e) { /* keep */ } }
      return true;
    }) : [];
  } catch (e) { return []; }
}
function addToIndex(name) {
  const list = listCharacters().filter((n) => n.toLowerCase() !== name.toLowerCase());
  list.unshift(name);
  localStorage.setItem(CONFIG.SAVE_INDEX, JSON.stringify(list.slice(0, 12)));
}

export function loadCharacter(name) {
  if (!HAS_STORAGE || !name) return null;
  try {
    const raw = localStorage.getItem(keyFor(name));
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (isStale(data)) { localStorage.removeItem(keyFor(name)); return null; }
    return validate(data) ? data : null;
  } catch (e) { return null; }
}

export function deleteCharacter(name) {
  if (!HAS_STORAGE) return;
  localStorage.removeItem(keyFor(name));
  { const tomb = readTombs(); tomb[String(name).toLowerCase()] = Date.now(); writeTombs(tomb); }   // remember the delete so the old character can never come back
  const list = listCharacters().filter((n) => n.toLowerCase() !== name.toLowerCase());
  localStorage.setItem(CONFIG.SAVE_INDEX, JSON.stringify(list));
  Bus.emit('charDeleted', name);
}

/** Removes a local save without recording a delete (used when another device deleted the character). */
export function removeLocalSave(name) { if (HAS_STORAGE) localStorage.removeItem(keyFor(name)); }
/** Raw read/write used by the cloud sync (js/cloud.js). */
export function readLocalSave(name) { return loadCharacter(name); }
export function writeLocalSave(data) {
  if (!HAS_STORAGE || !validate(data) || isStale(data)) return false;
  data.username = sanitizeName(data.username) || 'Adventurer';
  localStorage.setItem(keyFor(data.username), JSON.stringify(data));
  addToIndex(data.username);
  return true;
}

function validate(d) {
  return d && typeof d === 'object' && typeof d.username === 'string' && d.skills && typeof d.skills === 'object';
}

export function buildSaveData() {
  const p = G.player;
  const skills = {};
  for (const s of SKILLS) skills[s.id] = Math.floor((G.skills[s.id]?.xp || 0) * 10) / 10;
  return {
    v: 1,
    game: CONFIG.GAME_NAME,
    username: G.profile.username,
    cls: G.profile.cls,
    mode: G.profile.mode || 'normal', group: G.profile.group || null, edited: !!G.profile.edited,
    colors: { ...G.profile.colors },
    pos: p ? { x: +(G.sailSafe || p.pos).x.toFixed(2), z: +(G.sailSafe || p.pos).z.toFixed(2) } : { ...CONFIG.SPAWN },   // never saved at sea
    hpv: 1,
    hp: p ? Math.max(1, Math.round(p.hp)) : 10,
    prayer: p ? +p.prayer.toFixed(2) : 1,
    run: p ? +p.runEnergy.toFixed(1) : 100,
    running: p ? !!p.running : true,
    skills,
    inv: G.inventory.map((s) => (s ? (s.out ? { id: s.id, qty: s.qty, out: 1 } : { id: s.id, qty: s.qty }) : null)),
    equip: Object.fromEntries(Object.entries(G.equipment).map(([k, v]) => [k, v ? { id: v.id, qty: v.qty } : null])),
    bank: G.bank.map((s) => ({ id: s.id, qty: s.qty })),
    quests: JSON.parse(JSON.stringify(G.quests)),
    ach: JSON.parse(JSON.stringify(G.ach || { done: {}, kills: {}, pets: {}, c99: {} })),
    combat: { style: G.combat.style, autoRetaliate: G.combat.autoRetaliate, autocast: G.combat.autocast },
    waystones: [...(G.waystones || [])],
    friends: [...(G.friends || [])],
    coins: Math.floor(G.coins || 0),
    toolbelt: Object.keys(G.toolbelt || {}),
    dry: G.dry || {},
    geOffers: (G.geOffers || []).map((o) => (o ? { ...o } : null)),
    friendPending: [...(G.friendPending || [])],
    friendRequests: [...(G.friendRequests || [])],
    tracked: G.trackedQuest || null,
    born: G.born || Date.now(),
    playTime: Math.floor(G.playTime),
    savedAt: Date.now(),
  };
}

export function saveGame(reason = 'auto') {
  writeDeviceFriends();
  if (!G.started || !HAS_STORAGE || G.noSave) return false;   // (noSave: an older save is being restored)
  try {
    const data = signed(buildSaveData());
    keepBackup(data.username);
    localStorage.setItem(keyFor(data.username), JSON.stringify(data));
    addToIndex(data.username);
    G.dirty = false;
    flashSaved(reason);
    Bus.emit('saved', data);
    return true;
  } catch (e) {
    if (reason === 'manual') log('Saving failed: browser storage is unavailable or full.', { color: '#ff6060' });
    return false;
  }
}

function flashSaved(reason) {
  const el = $('save-indicator');
  if (!el) return;
  el.textContent = reason === 'manual' ? '💾 Game saved' : '💾 Saved';
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
}

/** Debounced immediate save used for important events. */
export function saveSoon(reason = 'event') {
  clearTimeout(pendingSave);
  pendingSave = setTimeout(() => saveGame(reason), 350);
}

export function startAutosave() {
  clearInterval(autosaveTimer);
  autosaveTimer = setInterval(() => saveGame('auto'), CONFIG.AUTOSAVE_SECONDS * 1000);
  Bus.on('levelup', () => saveSoon('levelup'));
  Bus.on('itemPickup', () => saveSoon('pickup'));
  Bus.on('questComplete', () => saveSoon('quest'));
  window.addEventListener('beforeunload', () => saveGame('unload'));
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveGame('hidden'); });
}

/**
 * Applies a save (or creates a fresh character when data is null).
 * Returns spawn info for the player controller.
 */
export function applySave(data, fresh) {
  if (data) {
    G.profile.username = sanitizeName(data.username) || 'Adventurer';
    G.profile.edited = !!data.edited || (!!data.sig && data.sig !== signOf(data));   // a save changed by hand outside the game
    if (G.profile.edited && !data.edited) log('This save was changed outside the game. It still works, but it is marked as edited.', { color: '#ff9f6a' });
    G.profile.cls = data.cls || 'warrior';
    G.profile.mode = ['ironman', 'group'].includes(data.mode) ? data.mode : 'normal';
    G.profile.group = data.group && Array.isArray(data.group.members) ? data.group : null;
    G.profile.colors = Object.assign({}, G.profile.colors, data.colors || {});
    initSkills(data.skills);
    initInventory(data.inv);
    initEquipment(data.equip);
    initBank(data.bank);
    initQuests(data.quests);
    G.ach = Object.assign({ done: {}, kills: {}, pets: {}, c99: {} }, data.ach || {});
    G.combat.style = data.combat?.style | 0;
    G.combat.autoRetaliate = data.combat?.autoRetaliate !== false;
    G.combat.autocast = data.combat?.autocast || null;
    G.playTime = data.playTime || 0; G.trackedQuest = data.tracked || null; G.born = data.born !== undefined ? data.born : Date.now();
    G.waystones = new Set(['lumhaven', ...(Array.isArray(data.waystones) ? data.waystones : [])]);
    G.geOffers = Array.isArray(data.geOffers) ? data.geOffers.slice(0, 8).map((o) => (o && ITEMS_OK(o.id) ? o : null)) : [];
    G.coins = Math.max(0, Math.floor(data.coins || 0)); G.toolbelt = Object.fromEntries((Array.isArray(data.toolbelt) ? data.toolbelt : []).map((k) => [k, true])); G.dry = data.dry && typeof data.dry === 'object' ? data.dry : {};
    sweepInventory();   // older saves kept coins / tools in backpack slots
    const nm = (a) => (Array.isArray(a) ? a.map((f) => sanitizeName(f)).filter(Boolean).slice(0, 100) : []);
    G.friendPending = nm(data.friendPending); G.friendRequests = nm(data.friendRequests);
    G.friends = Array.isArray(data.friends) ? data.friends.map((f) => sanitizeName(f)).filter(Boolean).slice(0, 100) : [];
    applyDeviceFriends({ friends: G.friends, pending: G.friendPending, requests: G.friendRequests });
    return {
      pos: data.pos && Number.isFinite(data.pos.x) ? data.pos : { ...CONFIG.SPAWN },
      hp: data.hpv ? data.hp : (data.hp ? Math.max(1, Math.round(data.hp / 10)) : undefined),    // older saves counted hitpoints x10
      prayer: data.prayer,
      run: data.run ?? 100,
      running: data.running !== false,
    };
  }
  // Fresh character
  G.ach = { done: {}, kills: {}, pets: {}, c99: {} }; G.coins = 0; G.toolbelt = {}; G.dry = {};
  initSkills(null);
  applyClassStart(fresh.cls);
  G.profile.cls = fresh.cls;
  G.profile.mode = ['ironman', 'group'].includes(fresh.mode) ? fresh.mode : 'normal'; G.profile.group = null;
  initBank([]);
  initQuests(null);
  G.combat = { style: 0, autoRetaliate: true, autocast: null };
  giveStarterKit(fresh.cls);
  G.playTime = 0; G.trackedQuest = null; G.born = Date.now();
  G.waystones = new Set(['lumhaven']);
  G.geOffers = [];
  G.friends = []; G.friendPending = []; G.friendRequests = [];
  applyDeviceFriends(null);   // a brand-new character keeps the friends you already have
  return { pos: { ...CONFIG.SPAWN }, hp: 10, prayer: 1, run: 100, running: true };
}

// ---------------------------------------------------------------------------
// Export / Import
// ---------------------------------------------------------------------------
export function exportSave() {
  const data = buildSaveData();
  const json = JSON.stringify(data);
  const b64 = btoa(unescape(encodeURIComponent(json)));
  return CODE_PREFIX + b64;
}

export function importSave(code) {
  try {
    let s = String(code || '').trim().replace(/\s+/g, '');
    if (s.startsWith(CODE_PREFIX)) s = s.slice(CODE_PREFIX.length);
    const json = decodeURIComponent(escape(atob(s)));
    const data = JSON.parse(json);
    if (!validate(data)) return { ok: false, error: 'That save code is not valid.' };
    data.username = sanitizeName(data.username) || 'Adventurer';
    if (!HAS_STORAGE) return { ok: false, error: 'Browser storage is unavailable.' };
    if (data.sig && data.sig !== signOf(data)) data.edited = true;   // a save code changed by hand stays marked as edited
    data.born = Date.now(); data.savedAt = Date.now();     // importing is a deliberate restore: it counts as newer than any earlier delete
    localStorage.setItem(keyFor(data.username), JSON.stringify(signed(data)));
    addToIndex(data.username);
    return { ok: true, data };
  } catch (e) {
    return { ok: false, error: 'Could not read that save code. Make sure you copied all of it.' };
  }
}

// ---------------------------------------------------------------------------
// Global settings (graphics, audio, controls)
// ---------------------------------------------------------------------------
export function loadSettings() {
  if (!HAS_STORAGE) return null;
  try { return JSON.parse(localStorage.getItem(CONFIG.SETTINGS_KEY) || 'null'); } catch (e) { return null; }
}
export function saveSettings() {
  if (!HAS_STORAGE) return;
  try { localStorage.setItem(CONFIG.SETTINGS_KEY, JSON.stringify(G.settings)); } catch (e) { /* ignore */ }
}
export function lastUsername() {
  return listCharacters()[0] || '';
}
