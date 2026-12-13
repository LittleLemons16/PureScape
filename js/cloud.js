// ============================================================================
// PureScape — cloud.js
// Optional email + password accounts (Firebase Auth) with cloud saves (Firestore), so the same
// characters are available on every device. Local saves keep working with no account; signing in
// merges the two (the newest copy of each character wins) and every save is then mirrored online.
// ============================================================================
import { Bus, G } from './config.js';
import { FIREBASE_CONFIG } from './firebase-config.js';
import { SKILLS, levelForXp, combatLevelFrom } from './skills.js';
import { readLocalSave, writeLocalSave, listCharacters, removeLocalSave, readTombs, writeTombs, isStale , deviceFriendsSnapshot, mergeCloudFriends } from './save.js';

const OLD_STASH_ID = '__stash';      // the removed Shared Stash: any copy left in the cloud is deleted
const DEL_ID = '__deleted';
const FR_ID = '__friends';        // your friends list: shared by every device signed in to the account

const V = '10.12.2';
const CDN = (m) => `https://www.gstatic.com/firebasejs/${V}/firebase-${m}.js`;

let fb = null;          // { auth, db, A, F } once the SDK is loaded
let loading = null;
let user = null;
const pushTimers = new Map();
let lastPush = new Map();

export const cloudConfigured = () => !!(FIREBASE_CONFIG && FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.projectId);
export const cloudEmail = () => (user ? user.email : '');
export const cloudSignedIn = () => !!user;

async function load() {
  if (!cloudConfigured()) throw new Error('Cloud accounts are not set up yet.');
  if (fb) return fb;
  if (!loading) {
    loading = (async () => {
      const [app, A, F] = await Promise.all([import(CDN('app')), import(CDN('auth')), import(CDN('firestore'))]);
      const a = app.initializeApp(FIREBASE_CONFIG);
      fb = { auth: A.getAuth(a), db: F.getFirestore(a), A, F };
      await new Promise((res) => {
        const off = A.onAuthStateChanged(fb.auth, (u) => { user = u; res(); off(); });
      });
      A.onAuthStateChanged(fb.auth, (u) => { user = u; Bus.emit('cloudAuth', u); });
      if (user && !G.started) {      // already signed in on this device: quietly fetch anything newer from the cloud
        cloudSync().then((r) => {
          if (r.ok && r.pulled && !G.started) { try { sessionStorage.setItem('3dr_acct_msg', `Synced: ${r.pulled} character${r.pulled > 1 ? 's' : ''} updated from your account.`); } catch (e) { /* ignore */ } location.reload(); }
        }).catch(() => {});
      }
      return fb;
    })().catch((e) => { loading = null; throw e; });
  }
  return loading;
}

/** Call once at start-up: restores a previous sign-in quietly. */
export function initCloud() {
  if (!cloudConfigured()) return;
  load().catch(() => {});
}

function niceError(e) {
  const c = String(e && e.code || '');
  if (c.includes('invalid-email')) return 'That email address is not valid.';
  if (c.includes('email-already-in-use')) return 'That email already has an account. Use Sign in.';
  if (c.includes('weak-password')) return 'Password must be at least 6 characters.';
  if (c.includes('invalid-credential') || c.includes('wrong-password') || c.includes('user-not-found')) return 'Wrong email or password.';
  if (c.includes('too-many-requests')) return 'Too many tries. Please wait a minute.';
  if (c.includes('network')) return 'No connection. Check your internet and try again.';
  if (c.includes('permission-denied')) return 'Cloud saves are not allowed yet (Firestore rules need setting up).';
  return (e && e.message) || 'Something went wrong.';
}

export async function cloudSignUp(email, password) {
  try { const f = await load(); await f.A.createUserWithEmailAndPassword(f.auth, email, password); user = f.auth.currentUser || user; return { ok: true }; }
  catch (e) { return { ok: false, error: niceError(e) }; }
}
export async function cloudSignIn(email, password) {
  try { const f = await load(); await f.A.signInWithEmailAndPassword(f.auth, email, password); user = f.auth.currentUser || user; return { ok: true }; }
  catch (e) { return { ok: false, error: niceError(e) }; }
}
export async function cloudSignOut() {
  try { const f = await load(); await f.A.signOut(f.auth); lastPush = new Map(); return { ok: true }; }
  catch (e) { return { ok: false, error: niceError(e) }; }
}
export async function cloudReset(email) {
  try { const f = await load(); await f.A.sendPasswordResetEmail(f.auth, email); return { ok: true }; }
  catch (e) { return { ok: false, error: niceError(e) }; }
}

const deleteLocalOnly = (name) => removeLocalSave(name);
const mine = new Map();   // newest savedAt this device has uploaded, per character
const docId = (name) => encodeURIComponent(String(name).toLowerCase());
const charsCol = (f) => f.F.collection(f.db, 'users', user.uid, 'chars');

/** Friends: newest change wins (or a merge the first time); uploads when this device has the newer list. */
async function syncFriendsDoc(f, remoteDoc) {
  try {
    let rem = { friends: [], pending: [], requests: [], ts: 0 };
    if (remoteDoc) { try { rem = { ...rem, ...JSON.parse(remoteDoc.json) }; } catch (e) { /* ignore */ } }
    const r = mergeCloudFriends(rem);
    const same = remoteDoc && Number(rem.ts) === Number(r.lists.ts) && r.push === false;
    if (r.push || (!remoteDoc && (r.lists.friends.length || r.lists.pending.length || r.lists.requests.length))) {
      await f.F.setDoc(f.F.doc(f.db, 'users', user.uid, 'chars', FR_ID), { name: 'Friends', savedAt: Date.now(), json: JSON.stringify({ friends: r.lists.friends, pending: r.lists.pending, requests: r.lists.requests, ts: r.lists.ts || Date.now() }) });
    }
    void same;
  } catch (e) { /* offline: try again next sync */ }
}
let frTimer = 0;
Bus.on('friendsChanged', () => { if (!user) return; clearTimeout(frTimer); frTimer = setTimeout(() => { cloudSync().catch(() => {}); }, 2500); });

/** Group Ironman storage in the cloud (groups/{name}): the newer copy wins. Returns the cloud copy if it is newer,
 *  null otherwise. Needs a signed-in player and the "groups" Firestore rule (see README); quietly does nothing without them. */
export async function cloudGroupStore(name, local) {
  if (!user || !name) return null;
  try {
    const f = await load(), ref = f.F.doc(f.db, 'groups', encodeURIComponent(String(name).toLowerCase()));
    const snap = await f.F.getDoc(ref);
    let rem = null; if (snap.exists()) { try { rem = JSON.parse(snap.data().json); } catch (e) { rem = null; } }
    if (rem && (rem.v | 0) > (local.v | 0)) return rem;
    if (!rem || (local.v | 0) > (rem.v | 0)) await f.F.setDoc(ref, { name: String(name), savedAt: Date.now(), json: JSON.stringify({ v: local.v | 0, items: local.items || [] }) });
    return null;
  } catch (e) { return null; }
}

/** Merges this device with the cloud. Returns how many characters changed on this device. */
export async function cloudSync() {
  if (!user && fb) user = fb.auth.currentUser || null;
  if (!user) return { ok: false, error: 'Not signed in.' };
  try {
    const f = await load();
    const snap = await f.F.getDocs(charsCol(f));
    const remote = new Map();
    snap.forEach((d) => { const v = d.data(); if (v && v.json) remote.set(d.id, v); });
    let pulled = 0, pushed = 0;
    { const fr = remote.get(FR_ID); remote.delete(FR_ID); await syncFriendsDoc(f, fr); }
    if (remote.has(OLD_STASH_ID)) { remote.delete(OLD_STASH_ID); try { await f.F.deleteDoc(f.F.doc(f.db, 'users', user.uid, 'chars', OLD_STASH_ID)); } catch (e) { /* ignore */ } }
    // characters deleted on ANY device: merge the delete lists, then remove those characters everywhere
    const tombs = readTombs();
    { const rd = remote.get(DEL_ID); remote.delete(DEL_ID); let rm = {}; try { rm = rd ? JSON.parse(rd.json) : {}; } catch (e) { rm = {}; }
      let changed = !rd;
      for (const [k, ts] of Object.entries(rm)) if ((tombs[k] || 0) < ts) { tombs[k] = ts; changed = true; }
      for (const k of Object.keys(tombs)) if ((rm[k] || 0) < tombs[k]) changed = true;
      if (changed && Object.keys(tombs).length) { writeTombs(tombs); await f.F.setDoc(f.F.doc(f.db, 'users', user.uid, 'chars', DEL_ID), { name: 'Deleted characters', savedAt: Date.now(), json: JSON.stringify(tombs) }); } }
    listCharacters();                                        // also purges any local save made before its delete
    const seen = new Set();
    for (const [id, v] of remote) {
      let data; try { data = JSON.parse(v.json); } catch (e) { continue; }
      const local = readLocalSave(data.username);
      seen.add(id);
      if (isStale(data, tombs)) {                            // the old, deleted character: remove the cloud copy instead of restoring it
        try { await f.F.deleteDoc(f.F.doc(f.db, 'users', user.uid, 'chars', id)); } catch (e) { /* retry next sync */ }
        continue;
      }
      const rt = v.savedAt || data.savedAt || 0;
      const lt = local ? (local.savedAt || 0) : -1;
      if (rt > lt) { if (writeLocalSave(data)) pulled++; }
      else if (lt > rt) { await pushNow(local); pushed++; }
    }
    for (const name of listCharacters()) {
      if (seen.has(docId(name))) continue;
      const local = readLocalSave(name);
      if (local) { await pushNow(local); pushed++; }
    }
    return { ok: true, pulled, pushed };
  } catch (e) { return { ok: false, error: niceError(e) }; }
}

async function pushNow(data) {
  if (!user || !fb || !data || !data.username) return;
  const f = fb;
  await f.F.setDoc(f.F.doc(f.db, 'users', user.uid, 'chars', docId(data.username)), {
    name: data.username, savedAt: data.savedAt || Date.now(), json: JSON.stringify(data),
  });
  mine.set(String(data.username).toLowerCase(), data.savedAt || 0);
  pushHiscore(data).catch(() => {});
}

// ---------------------------------------------------------------------------
// Hiscores (hiscores/{uid}_{name}): one public row per character, readable by anyone, written only by its owner.
// Needs the "hiscores" Firestore rule (README). Edited saves never go on the board.
// ---------------------------------------------------------------------------
const hsDocId = (name) => `${user.uid}_${docId(name)}`;
const lastHs = new Map();
export function hiscoreRow(data) {
  const x = {}; let xp = 0, total = 0; const lv = {};
  for (const s of SKILLS) { const v = Math.floor(Number((data.skills || {})[s.id]) || 0); x[s.id] = v; xp += v; lv[s.id] = levelForXp(v); total += lv[s.id]; }
  return { name: String(data.username).slice(0, 16), mode: data.mode || 'normal', total, xp, cb: combatLevelFrom(lv), x, ts: Date.now() };
}
async function pushHiscore(data) {
  if (!user || !fb || !data || !data.username || data.edited) return;
  const key = String(data.username).toLowerCase();
  if (Date.now() - (lastHs.get(key) || 0) < 120000) return;     // at most every 2 minutes per character
  lastHs.set(key, Date.now());
  await fb.F.setDoc(fb.F.doc(fb.db, 'hiscores', hsDocId(data.username)), hiscoreRow(data));
}
/** Top 50 for "overall" or a skill id, plus the rank of `mine` (a hiscoreRow) if given. */
export async function cloudHiscores(skill, mine) {
  try {
    const f = await load(), F = f.F, col = F.collection(f.db, 'hiscores');
    const field = skill === 'overall' ? 'xp' : `x.${skill}`;
    const snap = await F.getDocs(F.query(col, F.orderBy(field, 'desc'), F.limit(50)));
    const rows = []; snap.forEach((d) => rows.push(d.data()));
    let rank = 0;
    if (mine && F.getCountFromServer) {
      const v = skill === 'overall' ? mine.xp : mine.x[skill];
      try { rank = (await F.getCountFromServer(F.query(col, F.where(field, '>', v)))).data().count + 1; } catch (e) { rank = 0; }
    }
    return { ok: true, rows, rank };
  } catch (e) {
    const c = String(e && (e.code || e.message) || '');
    if (c.includes('permission-denied')) return { ok: false, error: 'the World board is not switched on yet (the game owner needs to add the "hiscores" Firestore rule).' };
    if (/fetch|network|unavailable/i.test(c)) return { ok: false, error: 'no connection to the hiscores server. Check your internet and try again.' };
    return { ok: false, error: niceError(e) };
  }
}

// Mirror every local save to the cloud (at most once every 20 s per character; the last change always goes up).
Bus.on('saved', (data) => {
  if (!user || !fb || !data) return;
  const key = String(data.username).toLowerCase();
  clearTimeout(pushTimers.get(key));
  const since = Date.now() - (lastPush.get(key) || 0);
  const wait = since > 8000 ? 500 : 8000 - since;
  pushTimers.set(key, setTimeout(() => { lastPush.set(key, Date.now()); pushNow(data).catch(() => {}); }, wait));
});
// leaving the page: send anything still waiting right now
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'hidden' || !user || !fb) return;
  for (const [key, t] of pushTimers) { clearTimeout(t); const d = readLocalSave(key); if (d) pushNow(d).catch(() => {}); }
  pushTimers.clear();
});
Bus.on('charDeleted', (name) => {
  if (!user || !fb) return;
  fb.F.deleteDoc(fb.F.doc(fb.db, 'users', user.uid, 'chars', docId(name))).catch(() => {});
  fb.F.deleteDoc(fb.F.doc(fb.db, 'hiscores', hsDocId(name))).catch(() => {});
  (async () => {     // tell the other devices too
    const ref = fb.F.doc(fb.db, 'users', user.uid, 'chars', DEL_ID);
    const snap = await fb.F.getDoc(ref); let all = {};
    try { all = snap.exists() ? JSON.parse(snap.data().json) : {}; } catch (e) { all = {}; }
    const t = readTombs(); for (const [k, ts] of Object.entries(t)) if ((all[k] || 0) < ts) all[k] = ts;
    await fb.F.setDoc(ref, { name: 'Deleted characters', savedAt: Date.now(), json: JSON.stringify(all) });
  })().catch(() => {});
});

// Played (or deleted) on another device while this one was left open? Follow the account instead of overwriting it.
async function followAccount() {
  if (document.visibilityState !== 'visible' || !user || !fb) return;
  try {
    if (G.started) { const f0 = await load(); const fs0 = await fb.F.getDoc(fb.F.doc(fb.db, 'users', user.uid, 'chars', FR_ID)); await syncFriendsDoc(f0, fs0.exists() ? fs0.data() : null); }
    if (G.started && G.profile && G.profile.username) {
      const name = G.profile.username, key = String(name).toLowerCase();
      const snap = await fb.F.getDoc(fb.F.doc(fb.db, 'users', user.uid, 'chars', docId(name)));
      const v = snap.exists() ? snap.data() : null;
      const local = readLocalSave(name);
      // deleted on another device?
      const ds = await fb.F.getDoc(fb.F.doc(fb.db, 'users', user.uid, 'chars', DEL_ID));
      let tombs = {}; try { tombs = ds.exists() ? JSON.parse(ds.data().json) : {}; } catch (e) { tombs = {}; }
      if (tombs[key] && (G.born === undefined ? true : G.born < tombs[key])) {                // this character was deleted somewhere else
        G.started = false; removeLocalSave(name);
        try { sessionStorage.setItem('3dr_acct_msg', 'That character was deleted on another device.'); } catch (e) { /* ignore */ }
        location.reload(); return;
      }
      if (v && v.json && (v.savedAt || 0) > (mine.get(key) || 0) + 1500 && (v.savedAt || 0) > (local ? local.savedAt || 0 : 0)) {
        const data = JSON.parse(v.json);
        G.started = false;                                   // stop autosave from overwriting the newer cloud copy
        writeLocalSave(data);
        try { sessionStorage.setItem('3dr_acct_msg', 'You played on another device — loaded your latest progress.'); sessionStorage.setItem('3dr_autologin', JSON.stringify({ name: data.username, mode: G.mode === 'online' ? 'online' : 'solo' })); } catch (e) { /* ignore */ }
        location.reload();
      }
    } else if (!G.started) {
      const r = await cloudSync();
      if (r.ok && r.pulled && !G.started) location.reload();
    }
  } catch (e) { /* offline: ignore */ }
}
document.addEventListener('visibilitychange', followAccount);
setInterval(followAccount, 60000);
