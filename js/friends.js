// ============================================================================
// PureScape — friends.js
// Friends list: search by name, add, and see who is online (via PeerJS presence).
// ============================================================================
import { G, Bus, $, log, sanitizeName, escapeHtml } from './config.js';
import { checkOnline, setPresenceHandler } from './network.js';
import { writeDeviceFriends, applyDeviceFriends, saveGame, saveSettings, listCharacters } from './save.js';
import { CONFIG } from './config.js';
import { Audio } from './audio.js';

const status = {};      // lowercase name -> {online, world, t} | null (unknown)
let result = null;      // search result {name, state: 'busy'|'online'|'offline'|'unknown'|'self'|'dup', world}
let timer = 0;
let panelActive = false;

const key = (n) => n.toLowerCase();
const isFriend = (n) => (G.friends || []).some((f) => key(f) === key(n));

const isPending = (n) => (G.friendPending || []).some((f) => key(f) === key(n));
const hasRequest = (n) => (G.friendRequests || []).some((f) => key(f) === key(n));

function becomeFriends(name) {
  G.friendPending = (G.friendPending || []).filter((f) => key(f) !== key(name));
  G.friendRequests = (G.friendRequests || []).filter((f) => key(f) !== key(name));
  if (!isFriend(name)) (G.friends = G.friends || []).push(name);
  G.dirty = true; writeDeviceFriends();
  log(`${name} is now your friend!`, { color: '#6fe08a' });
  Audio.levelUp?.();
  refreshOne(name);
  if (panelActive) render();
}

/** Send a friend request. The other player has to add you back (accept) before you are friends. */
export function addFriend(name) {
  name = sanitizeName(name);
  if (!name) return;
  if (key(name) === key(G.profile.username)) { log("You can't add yourself as a friend.", { color: '#ff9f6a' }); return; }
  if (isFriend(name)) { log(`${name} is already on your friends list.`, { color: '#ff9f6a' }); return; }
  if (hasRequest(name)) { acceptRequest(name); return; }
  if (isPending(name)) { log(`You already sent ${name} a friend request.`, { color: '#ff9f6a' }); return; }
  if ((G.friends || []).length + (G.friendPending || []).length >= 100) { log('Your friends list is full.', { color: '#ff9f6a' }); return; }
  (G.friendPending = G.friendPending || []).push(name);
  G.dirty = true; writeDeviceFriends();
  log(`Friend request sent to ${name}. They need to add you back before you are friends.`, { color: '#9fe0ff' });
  Audio.click();
  deliver(name);
  if (panelActive) render();
}
function acceptRequest(name) {
  becomeFriends(name);
  checkOnline(name, { t: 'fraccept' }); // tell them (if they're offline they'll learn on their next refresh)
}
function declineRequest(name) {
  G.friendRequests = (G.friendRequests || []).filter((f) => key(f) !== key(name));
  G.dirty = true; writeDeviceFriends();
  render();
}
function removeFriend(name) {
  G.friends = (G.friends || []).filter((f) => key(f) !== key(name));
  G.friendPending = (G.friendPending || []).filter((f) => key(f) !== key(name));
  delete status[key(name)];
  G.dirty = true; writeDeviceFriends();
  render();
}

/** (Re)send a pending request; resolves to friendship if they already accepted. */
async function deliver(name) {
  const r = await checkOnline(name, { t: 'frreq' });
  if (r && r.reply && r.reply.t === 'fracc' && isPending(name)) becomeFriends(name);
  else if (panelActive) render();
}

// Messages from other players arriving over the presence connection
setPresenceHandler((msg, fromRaw) => {
  const from = sanitizeName(fromRaw);
  if (!from || key(from) === key(G.profile.username)) return null;
  if (msg.t === 'frreq') {
    if (isFriend(from)) return { t: 'fracc' };
    if (isPending(from)) { becomeFriends(from); return { t: 'fracc' }; }
    if (!hasRequest(from)) {
      (G.friendRequests = G.friendRequests || []).push(from);
      G.dirty = true; writeDeviceFriends();
      log(`${from} wants to be your friend! Open the Friends tab to accept.`, { color: '#ffd24a' });
      Audio.chat?.();
      if (panelActive) render();
    }
    return { t: 'ack' };
  }
  if (msg.t === 'fraccept') {
    if (isPending(from)) becomeFriends(from);
    return { t: 'ack' };
  }
  return null;
});

/** The world a friend is in, if you can join it: { id, name } or null. */
export function joinableWorld(st) {
  if (!st || !st.online || !st.world) return null;
  const w = CONFIG.WORLDS.find((x) => x.live && x.name === st.world);
  return w ? { id: w.id, name: w.name } : null;
}
/** Switch to the world a friend is in: saves, then reloads straight into that world with the same character. */
export function joinFriendWorld(name) {
  const w = joinableWorld(status[key(name)]);
  if (!w) { log(`${name} isn't in a world you can join right now.`, { color: '#ff9f6a' }); return; }
  if (G.started && CONFIG.WORLD_NAME === w.name) { log(`You are already in ${w.name} with ${name}.`, { color: '#9fe0ff' }); return; }
  log(`Joining ${name} in ${w.name}...`, { color: '#9fe0ff' });
  try { if (G.started) saveGame('manual'); } catch (e) { /* ignore */ }
  G.settings.world = w.id; saveSettings();
  try { sessionStorage.setItem('purescape_autojoin', JSON.stringify({ world: w.id, char: G.started ? G.profile.username : null })); } catch (e) { /* ignore */ }
  location.reload();
}

async function refreshOne(name) {
  const prev = status[key(name)];
  const r = await checkOnline(name);
  status[key(name)] = r && { ...r, t: Date.now() };
  if (r && r.online && prev && prev.online === false && isFriend(name)) log(`${name} has logged in${r.world ? ' on ' + r.world : ''}.`, { color: '#6fe08a' });
  if (panelActive) render();
}
export async function refreshAll() {
  await Promise.all([...(G.friends || []).map((f) => refreshOne(f)), ...(G.friendPending || []).map((f) => deliver(f))]);
}

async function search(name) {
  name = sanitizeName(name);
  if (!name) return;
  if (key(name) === key(G.profile.username)) { result = { name, state: 'self' }; render(); return; }
  if (isFriend(name) || isPending(name)) { result = { name, state: 'dup' }; render(); return; }
  result = { name, state: 'busy' };
  render();
  const r = await checkOnline(name);
  if (!result || key(result.name) !== key(name)) return;
  result = r === null ? { name, state: 'unknown' } : r.online ? { name, state: 'online', world: r.world } : { name, state: 'offline' };
  render();
}

function render() {
  const panel = $('panel-friends');
  if (!panel) return;
  const list = (G.friends || []).slice().sort((a, b) => {
    const oa = status[key(a)]?.online ? 0 : 1, ob = status[key(b)]?.online ? 0 : 1;
    return oa - ob || a.localeCompare(b);
  });
  const online = list.filter((f) => status[key(f)]?.online).length;
  let res = '';
  if (result) {
    const n = escapeHtml(result.name);
    const msg = { busy: `Searching for <b>${n}</b>…`, self: "That's you!", dup: `<b>${n}</b> is already your friend (or has a pending request).`, unknown: `Couldn't check <b>${n}</b> (multiplayer unreachable). You can still send a request.`,
      online: `<b>${n}</b> is <span class="fr-on">online</span>${result.world ? ' on ' + escapeHtml(result.world) : ''}.`, offline: `No online player named <b>${n}</b>. They may be offline.` }[result.state];
    const canAdd = result.state === 'online' || result.state === 'offline' || result.state === 'unknown';
    res = `<div class="fr-result">${msg}${canAdd ? ` <button class="btn btn-small" id="fr-add">${result.state === 'online' ? 'Send request' : 'Send anyway'}</button>` : ''}</div>`;
  }
  const reqs = G.friendRequests || [], pend = G.friendPending || [];
  const reqHtml = reqs.length ? `<div class="fr-sub">Friend requests</div>${reqs.map((r) => `<div class="fr-row"><span class="fr-name">${escapeHtml(r)}</span><button class="btn btn-small fr-acc" data-f="${escapeHtml(r)}">Accept</button><button class="btn btn-small fr-dec" data-f="${escapeHtml(r)}">✕</button></div>`).join('')}` : '';
  const pendHtml = pend.length ? `<div class="fr-sub">Waiting for them to accept</div>${pend.map((p) => `<div class="fr-row"><span class="fr-name">${escapeHtml(p)}</span><span class="muted">⏳ Pending</span><button class="btn btn-small fr-del" data-f="${escapeHtml(p)}" title="Cancel">✕</button></div>`).join('')}` : '';
  panel.innerHTML = `<div class="panel-title">Friends <span class="muted small">${online}/${list.length} online</span></div>
    <button class="btn btn-small pty-open" id="fr-party">👥 Party &amp; Party Finder</button>
    <div class="fr-search"><input id="fr-input" maxlength="12" placeholder="Search player name" autocomplete="off"><button class="btn btn-small" id="fr-go">Search</button></div>
    ${res}
    ${reqHtml}
    <div class="fr-list">${list.length ? list.map((f) => {
      const st = status[key(f)];
      const txt = st === undefined ? '<span class="muted">checking…</span>' : st === null ? '<span class="muted">unknown</span>' : st.online ? `<span class="fr-on">● Online${st.world ? ' · ' + escapeHtml(st.world) : ''}</span>` : '<span class="fr-off">○ Offline</span>';
      const jw = joinableWorld(st), here = jw && G.started && CONFIG.WORLD_NAME === jw.name;
      const joinBtn = jw ? (here ? '<span class="muted small">same world</span>' : `<button class="btn btn-small btn-primary fr-join" data-f="${escapeHtml(f)}" title="Join ${escapeHtml(jw.name)}">Join ${escapeHtml(jw.name)}</button>`) : '';
      return `<div class="fr-row"><span class="fr-name ${jw && !here ? 'fr-click' : ''}" data-f="${escapeHtml(f)}">${escapeHtml(f)}</span>${txt}${joinBtn}<button class="btn btn-small fr-del" data-f="${escapeHtml(f)}" title="Remove">✕</button></div>`;
    }).join('') : '<div class="muted small" style="padding:8px">No friends yet. Search a name above, or right-click a player and choose Add friend.</div>'}</div>
    ${pendHtml}
    <button class="btn btn-small" id="fr-refresh" style="margin-top:6px">⟳ Refresh</button>`;
  const inp = panel.querySelector('#fr-input');
  if (result && result.state !== 'busy') inp.value = result.name;
  const go = () => search(inp.value);
  panel.querySelector('#fr-go').onclick = go;
  panel.querySelector('#fr-party').onclick = () => Bus.emit('openParty');
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') go(); });
  inp.addEventListener('keyup', (e) => e.stopPropagation());
  panel.querySelector('#fr-add')?.addEventListener('click', () => { addFriend(result.name); result = null; render(); });
  panel.querySelector('#fr-refresh').onclick = () => { for (const f of list) delete status[key(f)]; render(); refreshAll(); };
  panel.querySelectorAll('.fr-acc').forEach((b) => b.addEventListener('click', () => acceptRequest(b.dataset.f)));
  panel.querySelectorAll('.fr-dec').forEach((b) => b.addEventListener('click', () => declineRequest(b.dataset.f)));
  panel.querySelectorAll('.fr-join, .fr-click').forEach((b) => b.addEventListener('click', () => joinFriendWorld(b.dataset.f)));
  panel.querySelectorAll('.fr-del').forEach((b) => b.addEventListener('click', () => removeFriend(b.dataset.f)));
}

export function renderFriendsTab() { panelActive = true; render(); refreshAll(); }
export function friendsTabHidden() { panelActive = false; }

export function initFriends() {
  Bus.on('addFriend', addFriend);
  // Background check so you get "X has logged in" even with the tab closed
  clearInterval(timer);
  timer = setInterval(() => { if ((G.friends || []).length || (G.friendPending || []).length) refreshAll(); }, 45000);
  setTimeout(() => { if ((G.friends || []).length || (G.friendPending || []).length) refreshAll(); }, 6000);
}

/** The friends list on the start menu: add people, accept requests, see who is online and tap Join to go straight into their world. */
export function renderMenuFriends(box, onJoin) {
  if (!G.profile) G.profile = {};
  if (!G.profile.username) G.profile.username = G.settings?.lastChar || listCharacters()[0] || '';   // (friends only show their world to someone on their list)
  applyDeviceFriends(null);                         // load the shared friends list
  const input = document.getElementById('menu-fr-input'), addBtn = document.getElementById('menu-fr-add'), msg = document.getElementById('menu-fr-msg');
  const say = (t, ok) => { if (msg) { msg.textContent = t; msg.style.color = ok ? '#6fe08a' : '#ff9f6a'; } };
  const draw = () => {
    const list = (G.friends || []).slice().sort((a, b) => (status[key(b)]?.online ? 1 : 0) - (status[key(a)]?.online ? 1 : 0) || a.localeCompare(b));
    const reqs = G.friendRequests || [], pend = G.friendPending || [];
    const reqHtml = reqs.length ? `<div class="fr-sub">Friend requests</div>${reqs.map((r) => `<div class="fr-row"><span class="fr-name">${escapeHtml(r)}</span><button class="btn btn-small fr-acc" data-f="${escapeHtml(r)}">Accept</button><button class="btn btn-small fr-dec" data-f="${escapeHtml(r)}">Decline</button></div>`).join('')}` : '';
    const pendHtml = pend.length ? `<div class="fr-sub">Waiting for them to accept</div>${pend.map((n) => `<div class="fr-row"><span class="fr-name">${escapeHtml(n)}</span><span class="muted">⏳ Pending</span><button class="btn btn-small fr-del" data-f="${escapeHtml(n)}" title="Cancel">✕</button></div>`).join('')}` : '';
    const rows = list.length ? list.map((f) => {
      const st = status[key(f)], jw = joinableWorld(st);
      const txt = st === undefined ? '<span class="muted">checking…</span>' : st === null ? '<span class="muted">unknown</span>' : st.online ? `<span class="fr-on">● Online${st.world ? ' · ' + escapeHtml(st.world) : ''}</span>` : '<span class="fr-off">○ Offline</span>';
      return `<div class="fr-row"><span class="fr-name ${jw ? 'fr-click' : ''}" data-f="${escapeHtml(f)}">${escapeHtml(f)}</span>${txt}${jw ? `<button class="btn btn-small btn-primary fr-join" data-f="${escapeHtml(f)}">Join ${escapeHtml(jw.name)}</button>` : ''}<button class="btn btn-small fr-del" data-f="${escapeHtml(f)}" title="Remove">✕</button></div>`;
    }).join('') : '<div class="muted small" style="padding:10px">No friends yet. Type a player name above and tap Add.</div>';
    box.innerHTML = reqHtml + rows + pendHtml;
    box.querySelectorAll('.fr-join, .fr-click').forEach((b) => b.addEventListener('click', () => { const jw = joinableWorld(status[key(b.dataset.f)]); if (jw) onJoin(jw.id, b.dataset.f); }));
    box.querySelectorAll('.fr-acc').forEach((b) => b.addEventListener('click', () => { acceptRequest(b.dataset.f); draw(); }));
    box.querySelectorAll('.fr-dec').forEach((b) => b.addEventListener('click', () => { declineRequest(b.dataset.f); draw(); }));
    box.querySelectorAll('.fr-del').forEach((b) => b.addEventListener('click', () => { removeFriend(b.dataset.f); draw(); }));
  };
  const add = () => {
    const name = sanitizeName(input.value);
    if (!name) { say('Type a player name first.', false); return; }
    if (key(name) === key(G.profile.username)) { say("That's you!", false); return; }
    if (isFriend(name)) { say(`${name} is already your friend.`, false); return; }
    if (isPending(name)) { say(`You already sent ${name} a request.`, false); return; }
    addFriend(name);
    say(hasRequest(name) || isFriend(name) ? `${name} added!` : `Request sent to ${name}. They are added once they accept it.`, true);
    input.value = ''; draw();
  };
  if (addBtn && !addBtn._w) { addBtn._w = true; addBtn.onclick = add; input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') add(); }); input.addEventListener('keyup', (e) => e.stopPropagation()); }
  say('', true);
  draw();
  for (const f of G.friends || []) checkOnline(f).then((r) => { status[key(f)] = r && { ...r, t: Date.now() }; draw(); });
}
