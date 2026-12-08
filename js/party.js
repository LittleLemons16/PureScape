// ============================================================================
// PureScape — party.js
// Playing together, the way people always wanted:
//   Parties        invite players (right-click them) or use the Party Finder; up to 5 members.
//                  Members show in green on the minimap, with their health in the party box,
//                  and talk on their own channel (/p message).
//   Shared credit  a quest or Slayer kill by a party member near you counts for you too.
//   Party Finder   leaders can list their party ("Slayer, 2/5, cb 40+") for everyone in the world to see.
//   Group Ironman  group ironmen form a group from their party: they may trade with each other
//                  (nobody else) and share a group storage, kept in step whenever members meet.
// Everything is peer to peer in the current world, like the rest of multiplayer.
// ============================================================================
import { G, Bus, log, escapeHtml, sanitizeName } from './config.js';
import { Audio } from './audio.js';
import { ITEMS, openModal, closeModal, refreshModal, modalType, addItem, removeItem, countItem, canAdd, choose, closeDialogue, slotHtml } from './inventory.js';
import { NET_HANDLERS, PLAYER_OPTIONS, CMD_HOOKS, netSend } from './network.js';
import { cloudGroupStore } from './cloud.js';

const MAX = 5, SHARE_R = 40, GSTORE = 40;
const ACTS = ['Questing', 'Slayer', 'Bossing', 'Skilling', 'Sailing', 'Group ironman', 'Just chatting'];
const P = { party: null, ads: new Map(), listing: null, adT: 0 };   // party: { pid, leader, members:[names] }
const me = () => G.profile.username;
const low = (n) => String(n || '').toLowerCase();
const inParty = (name) => !!P.party && P.party.members.some((m) => low(m) === low(name));
const isLeader = () => !!P.party && low(P.party.leader) === low(me());
const remoteByName = (name) => [...G.remotePlayers.values()].find((r) => low(r.name) === low(name));
const inGroup = (name) => !!(G.profile.group && G.profile.group.members.some((m) => low(m) === low(name)));
const send = (m) => netSend(Object.assign({ t: 'pty' }, m));

export function initParty() {
  if (initParty.done) return; initParty.done = true;
  NET_HANDLERS.pty = onMsg;
  PLAYER_OPTIONS.push((rp) => {
    const o = [];
    if (!inParty(rp.name) && (!P.party || isLeader()) && (!P.party || P.party.members.length < MAX)) o.push({ label: 'Invite to party', target: rp.name, color: '#ffffff', instant: true, fn: () => invite(rp) });
    return o;
  });
  CMD_HOOKS.p = (text) => partyChat(text);
  CMD_HOOKS.party = () => openParty();
  Bus.on('openParty', openParty);
  // shared quest / slayer credit
  Bus.on('kill', (type) => { if (P.party || G.profile.group) send({ op: 'kill', type, x: Math.round(G.player.pos.x), z: Math.round(G.player.pos.z), grp: G.profile.group?.name || '', pid: P.party?.pid || '' }); });
  // group storage: when a group member appears, compare storage versions
  Bus.on('peerHello', (rp, isNew) => { if (isNew && G.profile.group && rp.profile.grp === G.profile.group.name) send({ op: 'gs', to: rp.id, ...gstore() }); if (isNew && inParty(rp.name)) paint(); });
  setInterval(tick, 1000);
}
function tick() {
  if (!G.started) return;
  // leaders advertise their listing; old listings expire
  if (P.listing && isLeader()) { if (--P.adT <= 0) { P.adT = 8; send({ op: 'ad', pid: P.party.pid, act: P.listing.act, note: P.listing.note, cb: P.listing.cb, n: P.party.members.length }); } }
  const now = Date.now();
  for (const [k, a] of P.ads) if (now - a.t > 25000) P.ads.delete(k);
  // a member who left the world drops out of the party (the leader tidies up)
  if (P.party && isLeader()) {
    const gone = P.party.members.filter((m) => low(m) !== low(me()) && !remoteByName(m));
    if (gone.length) { P.party.members = P.party.members.filter((m) => !gone.includes(m)); gone.forEach((g) => log(`${g} has left the party.`, { color: '#8ad0ff' })); broadcastState(); }
  }
  if (P.party && !isLeader() && !remoteByName(P.party.leader)) { log('Your party leader has gone.', { color: '#8ad0ff' }); leaveParty(true); }
  paint();
  if (modalType() === 'party') refreshModal();
}

// ---- messages ----------------------------------------------------------------------------------------
function onMsg(m, rp) {
  if (!rp) return;
  switch (m.op) {
    case 'invite':
      if (P.party) return send({ op: 'busy', to: rp.id });
      Audio.chat?.();
      log(`${rp.name} invites you to their party.`, { color: '#8ad0ff' });
      choose(`<b>${escapeHtml(rp.name)}</b> invites you to join their party.`, [
        ['Join party', () => { closeDialogue(); send({ op: 'join', to: rp.id, pid: m.pid }); }],
        ['No thanks', () => { closeDialogue(); send({ op: 'no', to: rp.id }); }],
      ]);
      break;
    case 'busy': log(`${rp.name} is already in a party.`, { color: '#8ad0ff' }); break;
    case 'no': log(`${rp.name} declined your party invite.`, { color: '#8ad0ff' }); break;
    case 'join': case 'req':
      if (!P.party || !isLeader() || m.pid !== P.party.pid) return;
      if (m.op === 'req' && !P.listing) return;
      if (P.party.members.length >= MAX) return send({ op: 'full', to: rp.id });
      if (!inParty(rp.name)) P.party.members.push(rp.name);
      log(`${rp.name} has joined the party.`, { color: '#6fe08a' }); Audio.click?.();
      broadcastState();
      break;
    case 'full': log('That party is full.', { color: '#ff9f6a' }); break;
    case 'state': {
      const members = (Array.isArray(m.members) ? m.members : []).map(sanitizeName).filter(Boolean).slice(0, MAX);
      const mine = members.some((x) => low(x) === low(me()));
      if (mine) {
        const was = P.party && P.party.pid === m.pid;
        P.party = { pid: m.pid, leader: sanitizeName(m.leader) || rp.name, members };
        if (!was) log(`You join ${P.party.leader}'s party. Talk with /p message.`, { color: '#6fe08a' });
        if (!isLeader()) P.listing = null;
      } else if (P.party && P.party.pid === m.pid) { P.party = null; log('You are no longer in the party.', { color: '#8ad0ff' }); }
      paint(); refreshMinimapColours();
      break;
    }
    case 'leave':
      if (!P.party || m.pid !== P.party.pid) return;
      P.party.members = P.party.members.filter((x) => low(x) !== low(rp.name));
      log(`${rp.name} has left the party.`, { color: '#8ad0ff' });
      if (low(m.next) === low(me()) || isLeader()) { P.party.leader = me(); broadcastState(); }
      paint(); refreshMinimapColours();
      break;
    case 'chat':
      if (!P.party || m.pid !== P.party.pid || !inParty(rp.name)) return;
      log(`[Party] <span class="cn">${escapeHtml(rp.name)}:</span> ${escapeHtml(String(m.text || '').slice(0, 80))}`, { channel: 'public', html: true, color: '#8ad0ff' });
      Audio.chat?.();
      break;
    case 'kill': {
      const mate = (P.party && m.pid === P.party.pid && inParty(rp.name)) || (G.profile.group && m.grp === G.profile.group.name && inGroup(rp.name));
      if (!mate || !G.player || G.player.dead) return;
      if (Math.hypot((+m.x || 0) - G.player.pos.x, (+m.z || 0) - G.player.pos.z) > SHARE_R) return;
      Bus.emit('partyKill', String(m.type || ''));
      break;
    }
    case 'ad':
      if (P.party && P.party.pid === m.pid) return;
      P.ads.set(rp.id, { from: rp.id, leader: rp.name, pid: m.pid, act: String(m.act || '').slice(0, 20), note: String(m.note || '').slice(0, 60), cb: m.cb | 0, n: Math.min(MAX, m.n | 0), t: Date.now() });
      break;
    case 'gform': {
      if (G.profile.mode !== 'group' || G.profile.group || !P.party || m.pid !== P.party.pid) return;
      const name = String(m.name || '').replace(/[^\w ']/g, '').slice(0, 20), members = (m.members || []).map(sanitizeName).filter(Boolean).slice(0, MAX);
      if (!name || !members.some((x) => low(x) === low(me()))) return;
      choose(`<b>${escapeHtml(rp.name)}</b> wants to form the iron group <b>${escapeHtml(name)}</b> with: ${members.map(escapeHtml).join(', ')}. This is for good: you will only trade with this group.`, [
        ['Join the group', () => { closeDialogue(); G.profile.group = { name, members }; G.dirty = true; log(`You are now a member of the iron group "${name}".`, { color: '#6fe08a' }); Bus.emit('equipment'); }],
        ['Not now', () => closeDialogue()],
      ]);
      break;
    }
    case 'gs':
      if (!G.profile.group || m.grp !== G.profile.group.name || !inGroup(rp.name)) return;
      if ((m.v | 0) > (gstoreRaw().v | 0) && Array.isArray(m.items)) {
        G.ach.gstore = { v: m.v | 0, items: m.items.filter((x) => x && ITEMS[x.id] && x.qty > 0).slice(0, GSTORE).map((x) => ({ id: x.id, qty: Math.floor(x.qty) })) };
        G.dirty = true; if (modalType() === 'gstore') refreshModal();
      } else if ((m.v | 0) < (gstoreRaw().v | 0)) send({ op: 'gs', to: rp.id, ...gstore() });   // they are behind: send ours
      break;
    default: break;
  }
}
function broadcastState() { if (P.party) send({ op: 'state', pid: P.party.pid, leader: P.party.leader, members: P.party.members }); paint(); refreshMinimapColours(); }

// ---- actions ---------------------------------------------------------------------------------------------
function ensureParty() { if (!P.party) P.party = { pid: Math.random().toString(36).slice(2, 10), leader: me(), members: [me()] }; }
function invite(rp) {
  if (G.mode !== 'online') return log('Parties need multiplayer (a shared world).', { color: '#ff9f6a' });
  ensureParty();
  if (!isLeader()) return log('Only the party leader can invite.', { color: '#ff9f6a' });
  if (P.party.members.length >= MAX) return log('Your party is full (5 players).', { color: '#ff9f6a' });
  send({ op: 'invite', to: rp.id, pid: P.party.pid });
  log(`You invite ${rp.name} to your party.`, { color: '#8ad0ff' }); paint();
}
function leaveParty(quiet) {
  if (!P.party) return;
  const others = P.party.members.filter((m) => low(m) !== low(me()));
  send({ op: 'leave', pid: P.party.pid, next: isLeader() ? others[0] || '' : '' });
  P.party = null; P.listing = null;
  if (!quiet) log('You leave the party.', { color: '#8ad0ff' });
  paint(); refreshMinimapColours();
}
function kick(name) { if (!isLeader()) return; P.party.members = P.party.members.filter((m) => low(m) !== low(name)); log(`You remove ${name} from the party.`, { color: '#8ad0ff' }); broadcastState(); }
function partyChat(text) {
  text = String(text || '').trim().slice(0, 80);
  if (!P.party) return log('You are not in a party. Right-click a player to invite them, or open the Party Finder with /party.', { color: '#ff9f6a' });
  if (!text) return;
  log(`[Party] <span class="cn">${escapeHtml(me())}:</span> ${escapeHtml(text)}`, { channel: 'public', html: true, color: '#8ad0ff', scroll: true });
  send({ op: 'chat', pid: P.party.pid, text });
}
function refreshMinimapColours() { for (const rp of G.remotePlayers.values()) rp.minimap = inParty(rp.name) ? '#6fe08a' : inGroup(rp.name) ? '#9fe0ff' : '#ffffff'; }

// ---- the party box on screen ------------------------------------------------------------------------------
function paint() {
  let box = document.getElementById('party-box');
  if (!P.party || P.party.members.length < 2) { box?.classList.add('hidden'); return; }
  if (!box) { box = document.createElement('div'); box.id = 'party-box'; document.getElementById('app')?.appendChild(box); box.addEventListener('click', openParty); }
  box.classList.remove('hidden');
  box.innerHTML = `<div class="pb-title">👥 Party ${P.party.members.length}/${MAX}</div>` + P.party.members.map((m) => {
    const self = low(m) === low(me()), rp = self ? null : remoteByName(m);
    const hp = self ? G.player?.hp : rp?.hp, mx = self ? G.player?.maxHp : rp?.maxHp, pc = mx ? Math.max(0, Math.min(100, 100 * hp / mx)) : 0;
    return `<div class="pb-row"><span>${low(m) === low(P.party.leader) ? '👑 ' : ''}${escapeHtml(m)}</span><div class="pb-hp"><i style="width:${pc}%;background:${pc < 35 ? '#e04a3a' : '#3fbf5f'}"></i></div></div>`;
  }).join('');
}

// ---- the party panel and finder -----------------------------------------------------------------------------
export function openParty() {
  openModal('👥 Party & Party Finder', (body) => {
    const online = G.mode === 'online';
    const mode = G.profile.mode || 'normal';
    let html = '';
    if (!online) html += '<p class="muted">You are playing solo. Join a multiplayer world to party up.</p>';
    if (P.party) {
      html += `<div class="side-title">Your party (${P.party.members.length}/${MAX})</div><div class="pty-list">${P.party.members.map((m) => `<div class="pty-row"><span>${low(m) === low(P.party.leader) ? '👑 ' : ''}${escapeHtml(m)}</span>${isLeader() && low(m) !== low(me()) ? `<button class="btn btn-small" data-kick="${escapeHtml(m)}">Remove</button>` : ''}</div>`).join('')}</div>
        <p class="muted small">Quest and Slayer kills by party members within ${SHARE_R} tiles count for everyone. Party chat: type <b>/p message</b>.</p>
        <div class="pty-btns"><button class="btn" id="pty-leave">Leave party</button></div>`;
      if (isLeader()) html += `<div class="side-title" style="margin-top:8px">List your party in the finder</div>
        <div class="pty-form"><select id="pty-act">${ACTS.map((a) => `<option ${P.listing?.act === a ? 'selected' : ''}>${a}</option>`).join('')}</select>
        <input id="pty-note" maxlength="60" placeholder="Note (e.g. 'cb 40+, Wraith Lord')" value="${escapeHtml(P.listing?.note || '')}">
        <button class="btn btn-small btn-primary" id="pty-list">${P.listing ? 'Update listing' : 'List party'}</button>${P.listing ? '<button class="btn btn-small" id="pty-unlist">Unlist</button>' : ''}</div>`;
    } else if (online) html += `<p class="muted">You are not in a party. Right-click a player and choose <b>Invite to party</b>, start one and list it below, or join one from the finder.</p><div class="pty-btns"><button class="btn btn-primary" id="pty-start">Start a party and list it</button></div>`;
    const ads = [...P.ads.values()];
    html += `<div class="side-title" style="margin-top:8px">Party Finder</div>${ads.length ? `<div class="pty-list">${ads.map((a) => `<div class="pty-row"><span><b>${escapeHtml(a.act)}</b> · ${escapeHtml(a.leader)} · ${a.n}/${MAX}${a.note ? ` · <span class="muted">${escapeHtml(a.note)}</span>` : ''}</span>${P.party ? '' : `<button class="btn btn-small" data-join="${escapeHtml(a.from)}" ${a.n >= MAX ? 'disabled' : ''}>Join</button>`}</div>`).join('')}</div>` : '<p class="muted small">No parties are listed in this world right now.</p>'}`;
    // group ironman
    if (mode === 'group') {
      const g = G.profile.group;
      html += `<div class="side-title" style="margin-top:8px">⛓ Group Ironman</div>`;
      if (g) html += `<p>Group <b>${escapeHtml(g.name)}</b>: ${g.members.map(escapeHtml).join(', ')}</p><div class="pty-btns"><button class="btn" id="pty-gs">Open group storage</button></div><p class="muted small">Use group storage at any bank. It is kept in step whenever group members are online together.</p>`;
      else html += `<p class="muted small">You have no group yet. Party up with other group ironmen, then the leader forms the group (up to 5).</p>${P.party && isLeader() ? '<div class="pty-form"><input id="pty-gname" maxlength="20" placeholder="Group name"><button class="btn btn-small btn-primary" id="pty-gform">Form iron group with my party</button></div>' : ''}`;
    } else if (mode === 'ironman') html += '<p class="muted small" style="margin-top:8px">⛓ You are an Ironman: you may party up and share quest credit, but you never trade.</p>';
    body.innerHTML = html;
    const q = (s) => body.querySelector(s);
    body.querySelectorAll('input').forEach((i) => { i.addEventListener('keydown', (e) => e.stopPropagation()); i.addEventListener('keyup', (e) => e.stopPropagation()); });
    q('#pty-leave')?.addEventListener('click', () => { leaveParty(); refreshModal(); });
    q('#pty-start')?.addEventListener('click', () => { ensureParty(); P.listing = { act: ACTS[0], note: '', cb: 0 }; P.adT = 0; paint(); refreshModal(); });
    q('#pty-list')?.addEventListener('click', () => { P.listing = { act: q('#pty-act').value, note: q('#pty-note').value.slice(0, 60), cb: 0 }; P.adT = 0; log('Your party is listed in the Party Finder.', { color: '#8ad0ff' }); refreshModal(); });
    q('#pty-unlist')?.addEventListener('click', () => { P.listing = null; refreshModal(); });
    body.querySelectorAll('[data-kick]').forEach((b) => b.addEventListener('click', () => { kick(b.dataset.kick); refreshModal(); }));
    body.querySelectorAll('[data-join]').forEach((b) => b.addEventListener('click', () => { const a = P.ads.get(b.dataset.join); if (a) { send({ op: 'req', to: a.from, pid: a.pid }); log(`You ask to join ${a.leader}'s party...`, { color: '#8ad0ff' }); } }));
    q('#pty-gs')?.addEventListener('click', () => openGroupStorage());
    q('#pty-gform')?.addEventListener('click', () => formGroup(q('#pty-gname').value));
  }, { type: 'party' });
}
function formGroup(name) {
  name = String(name || '').replace(/[^\w ']/g, '').trim().slice(0, 20);
  if (!name) return log('Give your group a name first.', { color: '#ff9f6a' });
  const others = P.party.members.filter((m) => low(m) !== low(me()));
  const bad = others.filter((m) => { const rp = remoteByName(m); return !rp || rp.profile.mode !== 'group' || rp.profile.grp; });
  if (!others.length) return log('Invite other group ironmen to your party first.', { color: '#ff9f6a' });
  if (bad.length) return log(`These party members are not group ironmen without a group: ${bad.join(', ')}.`, { color: '#ff9f6a' });
  G.profile.group = { name, members: P.party.members.slice() }; G.dirty = true;
  send({ op: 'gform', pid: P.party.pid, name, members: P.party.members });
  log(`You form the iron group "${name}". Your party members are asked to join.`, { color: '#6fe08a' });
  Bus.emit('equipment'); refreshModal();
}

// ---- group storage ----------------------------------------------------------------------------------------
const gstoreRaw = () => { G.ach = G.ach || {}; return (G.ach.gstore = G.ach.gstore || { v: 0, items: [] }); };
const gstore = () => ({ grp: G.profile.group?.name || '', v: gstoreRaw().v, items: gstoreRaw().items });
function nearBank() {
  const p = G.player; if (!p) return false;
  return G.entities.some((e) => !e.removed && e.options && Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z) < 7 && (() => { try { return e.options().some((o) => o.label === 'Bank' || o.label === 'Use'); } catch (err) { return false; } })() && /bank/i.test(e.name || ''));
}
function changedStore() { const s = gstoreRaw(); s.v++; G.dirty = true; send({ op: 'gs', ...gstore() }); cloudGroupStore(G.profile.group?.name, s); refreshModal(); }
/** With a cloud account, group storage also lives online, so members never need to be online together. */
async function pullCloudStore() {
  if (!G.profile.group) return;
  const rem = await cloudGroupStore(G.profile.group.name, gstoreRaw());
  if (rem && Array.isArray(rem.items)) { G.ach.gstore = { v: rem.v | 0, items: rem.items.filter((x) => x && ITEMS[x.id] && x.qty > 0).slice(0, GSTORE) }; G.dirty = true; if (modalType() === 'gstore') refreshModal(); }
}
export function openGroupStorage() {
  if (!G.profile.group) return;
  pullCloudStore();
  if (!nearBank()) return log('Group storage is reached through a bank. Stand by a banker or bank booth.', { color: '#ff9f6a' });
  openModal(`⛓ Group storage: ${G.profile.group.name}`, (body) => {
    const s = gstoreRaw();
    body.innerHTML = `<p class="muted small">Click an item in storage to take it, or one in your backpack to store it. ${s.items.length}/${GSTORE} slots.</p>
      <div class="side-title">Storage</div><div class="gs-grid">${s.items.map((it, i) => `<div class="slot filled" data-take="${i}" title="${escapeHtml(ITEMS[it.id]?.name || it.id)}">${slotHtml(it.id, it.qty)}</div>`).join('') || '<span class="muted">Empty.</span>'}</div>
      <div class="side-title" style="margin-top:8px">Your backpack</div><div class="gs-grid">${(G.inventory || []).map((it, i) => (it && !ITEMS[it.id]?.untradeable ? `<div class="slot filled" data-put="${i}" title="${escapeHtml(ITEMS[it.id].name)}">${slotHtml(it.id, it.qty)}</div>` : '')).join('')}</div>`;
    body.querySelectorAll('[data-take]').forEach((el) => el.addEventListener('click', () => {
      const it = s.items[+el.dataset.take]; if (!it) return;
      const n = ITEMS[it.id].stack ? it.qty : 1;
      if (!canAdd(it.id, n)) return log('Your backpack is full.', { color: '#ff6060' });
      addItem(it.id, n); it.qty -= n; if (it.qty <= 0) s.items.splice(+el.dataset.take, 1); changedStore();
    }));
    body.querySelectorAll('[data-put]').forEach((el) => el.addEventListener('click', () => {
      const it = G.inventory[+el.dataset.put]; if (!it) return;
      const ex = s.items.find((x) => x.id === it.id);
      if (!ex && s.items.length >= GSTORE) return log('Group storage is full.', { color: '#ff6060' });
      const n = ITEMS[it.id].stack ? it.qty : 1, id = it.id;
      removeItem(id, n);
      if (ex) ex.qty += n; else s.items.push({ id, qty: n });
      changedStore();
    }));
  }, { type: 'gstore' });
}
export const partyState = () => P;
