// ============================================================================
// PureScape — network.js
// Room-based P2P multiplayer over PeerJS (WebRTC) with host election, an
// optional Supabase Realtime transport, remote player rendering, overhead &
// global chat, inspect, trading, duels, Ashlands PvP and a silent solo fallback.
// ============================================================================
import * as THREE from 'three';
import { G, CONFIG, Bus, $, log, escapeHtml, sanitizeName, clamp, dist2d, angleLerp, damp } from './config.js';
import { Audio } from './audio.js';
import { combatLevel, levelsSnapshot, SKILLS, totalLevel } from './skills.js';
import { ITEMS, promptNumber, getBonuses, openModal, closeModal, refreshModal, modalType, slotHtml, addItem, removeItem, countItem, canAdd, freeSlots, choose, closeDialogue, isStack, itemStats } from './inventory.js';
import { createHumanoid, setHumanoidGear, setToolOverride, animateModel, playOneShot, setOverheadIcon, gearOf } from './player.js';
import { buildPetModel, followOwner } from './pets3d.js';
import { makeTextSprite, makeHpBar, registerEntity, unregisterEntity, syncProxy, groundY, regionAt, depleteResource } from './world.js';
import { shipModel } from './sailing.js';
import { attackTarget, damagePlayer, hitsplat, spawnGroundItem, activeOverhead, launchProjectile, applyRemoteMobs, applyRemoteMobDead } from './combat.js';

let transport = null;
let myId = 'solo-' + Math.random().toString(36).slice(2, 8);
let sendTimer = 0, profileTimer = 0, lastSent = '';
let duelWith = null;
let trade = null;
let reconnecting = false;
let retries = 0;

// ---------------------------------------------------------------------------
// Status pill
// ---------------------------------------------------------------------------
function setStatus(kind, text) {
  G.netStatus = kind;
  const el = $('net-status');
  if (!el) return;
  el.className = 'net-pill ' + kind;
  el.textContent = text;
}
let pillWired = false;
function refreshStatus() {
  if (!pillWired) { const pill = $('net-status'); if (pill) { pillWired = true; pill.style.cursor = 'pointer'; pill.title = 'Tap to retry the connection'; pill.addEventListener('click', () => { if (G.mode === 'online' && transport && transport.ready) return; wantOnline = wantOnline || (G.settings.world > 0); retryMultiplayer(); }); } }
  if (G.mode !== 'online') { setStatus('offline', '● Solo'); return; }
  if (!transport || !transport.ready) { setStatus('connecting', '● Connecting…'); return; }
  setStatus('online', `● ${CONFIG.WORLD_NAME} · ${G.remotePlayers.size + 1} online`);
}

// ---------------------------------------------------------------------------
// Transport: PeerJS star topology with host election
// ---------------------------------------------------------------------------
function loadScript(src, timeout) {
  return new Promise((resolve, reject) => {
    if (window.Peer) { resolve(window.Peer); return; }
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    const to = setTimeout(() => reject(new Error('timeout')), timeout);
    s.onload = () => { clearTimeout(to); window.Peer ? resolve(window.Peer) : reject(new Error('missing')); };
    s.onerror = () => { clearTimeout(to); reject(new Error('blocked')); };
    document.head.appendChild(s);
  });
}

function peerTransport(Peer) {
  const t = { ready: false, isHost: false, peer: null, conns: new Map(), hostConn: null };
  const room = CONFIG.WORLD_ROOM;

  t.send = (msg) => {
    msg.from = myId;
    const data = msg;
    if (t.isHost) {
      if (msg.to) { const c = t.conns.get(msg.to); if (c && c.open) c.send(data); }
      else for (const c of t.conns.values()) if (c.open) c.send(data);
    } else if (t.hostConn && t.hostConn.open) t.hostConn.send(data);
  };
  t.close = () => {
    clearInterval(t.beat); clearInterval(t.watch);
    try { t.peer?.destroy(); } catch (e) { /* ignore */ }
    t.ready = false;
  };

  const onHostData = (fromId, msg) => {
    if (!msg || typeof msg !== 'object') return;
    msg.from = fromId;
    if (!msg.to || msg.to === myId) handle(msg);
    if (msg.to && msg.to !== myId) { const c = t.conns.get(msg.to); if (c && c.open) c.send(msg); return; }
    if (!msg.to) for (const [id, c] of t.conns) if (id !== fromId && c.open) c.send(msg);
  };

  const pushRoster = () => { const m = { t: 'roster', order: [...t.order] }; for (const c of t.conns.values()) if (c.open) { try { c.send(m); } catch (e) { /* ignore */ } } };
  const becomeHost = (peer, seed) => {
    t.peer = peer;
    t.isHost = true;
    t.lost = false;
    t.ready = true;
    t.order = Array.isArray(seed) ? seed.slice() : [];       // join order: the first one in line takes over if the host leaves
    myId = peer.id;
    retries = 0;
    reconnecting = false;
    refreshStatus();
    log(`Connected to ${CONFIG.WORLD_NAME}. You are hosting this world shard.`, { channel: 'system' });
    peer.on('connection', (conn) => {
      if (conn.metadata && conn.metadata.probe) {
        // Lightweight head-count request from the world-select screen
        conn.on('open', () => { try { conn.send({ t: 'count', n: t.conns.size + 1 }); } catch (e) { /* ignore */ } setTimeout(() => { try { conn.close(); } catch (e) { /* ignore */ } }, 400); });
        return;
      }
      conn.on('open', () => {
        if (t.conns.size >= CONFIG.MAX_PEERS) { conn.close(); return; }
        conn.lastData = Date.now();
        t.conns.set(conn.peer, conn);
        if (!t.order.includes(conn.peer)) t.order.push(conn.peer);
        pushRoster();
        sendHello(conn.peer);
        // Introduce everyone already here to the newcomer
        for (const rp of G.remotePlayers.values()) if (rp.lastHello) conn.send(Object.assign({}, rp.lastHello, { from: rp.id }));
      });
      conn.on('data', (d) => { conn.lastData = Date.now(); onHostData(conn.peer, d); });
      const drop = () => {
        if (!t.conns.has(conn.peer)) return;
        t.conns.delete(conn.peer);
        t.order = t.order.filter((x) => x !== conn.peer);
        removeRemote(conn.peer);
        for (const c of t.conns.values()) if (c.open) c.send({ t: 'leave', from: conn.peer });
        pushRoster();
      };
      conn.on('close', drop);
      conn.on('error', drop);
    });
    // keep-alive: tell every client we're still here, and drop clients that have gone silent (closed tab, dead phone connection)
    t.beat = setInterval(() => {
      const now = Date.now();
      for (const [id, c] of [...t.conns]) {
        if (now - (c.lastData || now) > 25000) { try { c.close(); } catch (e) { /* ignore */ } t.conns.delete(id); t.order = t.order.filter((x) => x !== id); removeRemote(id); for (const o of t.conns.values()) if (o.open) o.send({ t: 'leave', from: id }); continue; }
        if (c.open) { try { c.send({ t: 'beat', from: myId, order: t.order }); } catch (e) { /* ignore */ } }
      }
    }, 3000);
    peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) { /* ignore */ } });
    peer.on('error', () => { /* runtime errors (e.g. a peer vanished) are non-fatal for the host */ });
  };

  const joinAsClient = (reuse) => {
    const peer = reuse && !reuse.destroyed ? reuse : new Peer(undefined, CONFIG.PEER_OPTIONS);
    t.peer = peer;
    let opened = false;
    const fail = () => { if (!opened) { opened = true; hostLost(); } };       // a reused peer keeps its id, so nobody looks "new" to the others
    const timer = setTimeout(fail, CONFIG.NET_CONNECT_TIMEOUT);
    t.onPeerError = (err) => { if (!opened && (err.type === 'peer-unavailable' || err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error')) { clearTimeout(timer); fail(); } };
    if (!peer._psErr) { peer._psErr = true; peer.on('error', (err) => { try { t.onPeerError && t.onPeerError(err); } catch (e) { /* ignore */ } }); }
    const go = (id) => {
      myId = id;
      const conn = peer.connect(room, { reliable: true });
      t.hostConn = conn;
      // say WHY a join fails (the usual cause is a network that blocks direct player-to-player connections)
      let diagT = setInterval(() => {
        const pc = conn.peerConnection; if (!pc) return;
        const st = pc.iceConnectionState;
        if (st === 'failed' || st === 'disconnected') { clearInterval(diagT); if (!opened) { log(`Could not link to the world host (connection state: ${st}). One of your networks is blocking direct connections — try another Wi-Fi or mobile data on either side.`, { channel: 'system', color: '#ff9f6a' }); } }
        else if (st === 'connected' || st === 'completed') clearInterval(diagT);
      }, 1500);
      setTimeout(() => clearInterval(diagT), CONFIG.NET_CONNECT_TIMEOUT + 2000);
      conn.on('open', () => {
        opened = true;
        clearTimeout(timer);
        t.ready = true;
        t.isHost = false;
        t.lost = false;
        t.lastHostMsg = Date.now();
        clearInterval(t.watch);
        t.watch = setInterval(() => { if (t.ready && !t.isHost && Date.now() - t.lastHostMsg > 12000) hostLost(); }, 4000);   // host silent for 12s = gone
        retries = 0;
        reconnecting = false;
        refreshStatus();
        log(`Connected to ${CONFIG.WORLD_NAME}.`, { channel: 'system' });
        sendHello();
      });
      conn.on('data', (d) => { t.lastHostMsg = Date.now(); if (d && typeof d === 'object') { if ((d.t === 'roster' || d.t === 'beat') && Array.isArray(d.order)) t.roster = d.order; handle(d); } });
      conn.on('close', () => { if (opened) hostLost(); });
      conn.on('error', () => { if (opened) hostLost(); });
    };
    if (peer.open || peer.id && !peer.disconnected && reuse) go(peer.id); else peer.on('open', go);
  };

  const tryHost = (seed) => {
    setStatus('connecting', '● Connecting…');
    let settled = false;
    const prev = t.peer;
    let peer;
    try { peer = new Peer(room, CONFIG.PEER_OPTIONS); } catch (e) { goSolo('WebRTC is unavailable in this browser.'); return; }
    const timer = setTimeout(() => { if (!settled) { settled = true; try { peer.destroy(); } catch (e) { /* ignore */ } goSolo('Could not reach the matchmaking server.'); } }, CONFIG.NET_CONNECT_TIMEOUT);
    peer.on('open', () => { if (settled) return; settled = true; clearTimeout(timer); becomeHost(peer, Array.isArray(seed) ? seed : undefined); if (prev && prev !== peer) { try { prev.destroy(); } catch (e) { /* ignore */ } } });
    peer.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { peer.destroy(); } catch (e) { /* ignore */ }
      if (err.type === 'unavailable-id') joinAsClient(prev && !prev.destroyed ? prev : undefined);
      else goSolo('The multiplayer service is unreachable right now.');
    });
  };

  const hostLost = () => {
    if (t.lost && t.ready === false && t.lostAt && Date.now() - t.lostAt < 800) return;   // one lost-host episode at a time
    t.lost = true; t.lostAt = Date.now();
    const oldHost = t.hostConn ? t.hostConn.peer : room;
    t.ready = false;
    t.hostConn = null;
    clearInterval(t.beat); clearInterval(t.watch);
    removeRemote(oldHost);                                    // only the player who hosted is gone: everyone else stays on screen
    if (G.mode !== 'online') return;
    if (retries++ > 12) { goSolo('Lost connection to the world.'); return; }
    if (!reconnecting) log('The world host left. Reconnecting — the next player in line takes over...', { channel: 'system' });
    reconnecting = true;
    refreshStatus();
    const order = (t.roster || []).filter((id) => id !== oldHost);
    const idx = order.indexOf(myId);
    const keep = t.peer && !t.peer.destroyed ? t.peer : null;
    if (retries <= 3 && idx === 0) {                          // first in line: take over right away
      setTimeout(() => tryHost(order.filter((id) => id !== myId)), 250);
    } else if (retries <= 3) {                                // everyone else: join the new host a little later, in order
      const wait = idx > 0 ? 1400 + idx * 700 : 1800 + order.length * 700 + Math.random() * 1200;
      setTimeout(() => joinAsClient(keep), wait);
    } else {                                                  // the planned successor never showed up: first to claim the room wins
      try { t.peer?.destroy(); } catch (e) { /* ignore */ }
      setTimeout(() => tryHost(), 600 + Math.random() * 2600 + Math.min(retries, 8) * 700);
    }
  };

  t.hostLostNow = hostLost;
  t.start = tryHost;
  return t;
}

async function supabaseTransport() {
  const S = CONFIG.SUPABASE;
  const mod = await import(/* @vite-ignore */ S.clientUrl);
  const client = mod.createClient(S.url, S.anonKey);
  const ch = client.channel(S.channel, { config: { broadcast: { self: false } } });
  const t = { ready: false, isHost: false };
  myId = 'sb-' + Math.random().toString(36).slice(2, 10);
  ch.on('broadcast', { event: 'm' }, ({ payload }) => { if (payload && payload.from !== myId) handle(payload); });
  t.send = (msg) => { msg.from = myId; ch.send({ type: 'broadcast', event: 'm', payload: msg }); };
  t.close = () => { try { client.removeChannel(ch); } catch (e) { /* ignore */ } };
  t.start = () => new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('timeout')), CONFIG.NET_CONNECT_TIMEOUT);
    ch.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        clearTimeout(to);
        t.ready = true;
        refreshStatus();
        log(`Connected to ${CONFIG.WORLD_NAME} (Supabase Realtime).`, { channel: 'system' });
        sendHello();
        resolve();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { clearTimeout(to); reject(new Error(status)); }
    });
  });
  return t;
}

/** Ask each world's host how many players it has. Resolves {room: count|0|null} (null = unreachable). */
export async function probeWorlds(rooms, onResult) {
  const out = {};
  try {
    if (!window.RTCPeerConnection) throw new Error('webrtc');
    const Peer = await loadScript(CONFIG.PEERJS_URL, 7000);
    const peer = new Peer(undefined, CONFIG.PEER_OPTIONS);
    await new Promise((res, rej) => { peer.on('open', res); peer.on('error', rej); setTimeout(rej, 7000); });
    await Promise.all(rooms.map((room) => new Promise((resolve) => {
      let done = false;
      const fin = (v) => { if (done) return; done = true; out[room] = v; try { onResult && onResult(room, v); } catch (e) { /* ignore */ } resolve(); };
      try {
        const conn = peer.connect(room, { reliable: true, metadata: { probe: true } });
        conn.on('data', (d) => { if (d && d.t === 'count') fin(d.n); });
        conn.on('close', () => fin(0));
        conn.on('error', () => fin(0));
        setTimeout(() => fin(0), 6000); // nobody hosting = empty world
      } catch (e) { fin(null); }
    })));
    try { peer.destroy(); } catch (e) { /* ignore */ }
  } catch (e) {
    for (const r of rooms) if (!(r in out)) { out[r] = null; try { onResult && onResult(r, null); } catch (e2) { /* ignore */ } }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Friends presence: every online player claims a PeerJS id derived from their name,
// so a friend is "online" when that id can be reached.
// ---------------------------------------------------------------------------
const presenceId = (name) => 'purescape-u-' + String(name).toLowerCase().replace(/[^a-z0-9]+/g, '_') + '-p';
let presencePeer = null;   // claims our own id (when playing online)
let probePeer = null;      // anonymous fallback used only to look friends up
let probeReady = null;
let presenceHandler = null;
/** friends.js registers this to answer friend-request messages: (msg, fromName) -> reply|null */
export function setPresenceHandler(fn) { presenceHandler = fn; }
function answerPresence(peer) {
  peer.on('connection', (conn) => {
    if (!(conn.metadata && conn.metadata.presence)) { try { conn.close(); } catch (e) { /* ignore */ } return; }
    const from = String(conn.metadata.from || '');
    const isFriend = (G.friends || []).some((f) => f.toLowerCase() === from.toLowerCase());
    conn.on('open', () => {
      // Only mutual friends get to see which world you are on
      try { conn.send({ t: 'status', name: G.profile.username, world: isFriend ? (G.mode === 'online' ? CONFIG.WORLD_NAME : 'Solo') : '' }); } catch (e) { /* ignore */ }
      setTimeout(() => { try { conn.close(); } catch (e) { /* ignore */ } }, 2500);
    });
    conn.on('data', (d) => {
      if (!d || typeof d !== 'object' || !presenceHandler) return;
      let reply = null;
      try { reply = presenceHandler(d, from); } catch (e) { /* ignore */ }
      if (reply) { try { conn.send(reply); } catch (e) { /* ignore */ } }
    });
  });
}
async function startPresence(Peer) {
  stopPresence();
  try {
    const peer = new Peer(presenceId(G.profile.username), CONFIG.PEER_OPTIONS);
    presencePeer = peer;
    answerPresence(peer);
    peer.on('error', (err) => { if (err.type === 'unavailable-id' && presencePeer === peer) { try { peer.destroy(); } catch (e) { /* ignore */ } presencePeer = null; } });
    peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) { /* ignore */ } });
  } catch (e) { presencePeer = null; }
}
function stopPresence() { try { presencePeer?.destroy(); } catch (e) { /* ignore */ } presencePeer = null; }

async function lookupPeer() {
  if (presencePeer && presencePeer.open) return presencePeer;
  if (probePeer && probePeer.open) return probePeer;
  if (!probeReady) {
    probeReady = (async () => {
      if (!window.RTCPeerConnection) throw new Error('webrtc');
      const Peer = await loadScript(CONFIG.PEERJS_URL, 7000);
      const peer = new Peer(undefined, CONFIG.PEER_OPTIONS);
      await new Promise((res, rej) => { peer.on('open', res); peer.on('error', rej); setTimeout(rej, 7000); });
      peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) { /* ignore */ } });
      probePeer = peer;
      return peer;
    })().finally(() => { probeReady = null; });
  }
  return probeReady;
}

/** Is a player with this name online right now? -> {online, world} or null if we could not check. */
export async function checkOnline(name, msg) {
  let peer;
  try { peer = await lookupPeer(); } catch (e) { return null; }
  const id = presenceId(name);
  if (peer.id === id) return { online: true, world: G.mode === 'online' ? CONFIG.WORLD_NAME : 'Solo' };
  return new Promise((resolve) => {
    let done = false;
    const onErr = (err) => { if (String(err && err.message).includes(id)) fin({ online: false }); };
    const fin = (v) => { if (done) return; done = true; peer.off('error', onErr); try { conn.close(); } catch (e) { /* ignore */ } resolve(v); };
    peer.on('error', onErr);
    let conn;
    try { conn = peer.connect(id, { reliable: true, metadata: { presence: true, from: G.profile.username } }); } catch (e) { fin(null); return; }
    let st = null;
    conn.on('data', (d) => {
      if (!d) return;
      if (d.t === 'status') {
        st = { online: true, world: d.world || '' };
        if (msg) { try { conn.send(msg); } catch (e) { /* ignore */ } setTimeout(() => fin(st), 2500); } else fin(st);
      } else if (st) fin({ ...st, reply: d });
    });
    conn.on('error', () => fin(st || { online: false }));
    setTimeout(() => fin(st || { online: false }), 6500);
  });
}

let wantOnline = false, autoRetries = 0, retryTimer = 0;
function goSolo(reason) {
  if (transport) { try { transport.close(); } catch (e) { /* ignore */ } }
  transport = null;
  G.mode = 'solo';
  for (const id of [...G.remotePlayers.keys()]) removeRemote(id);
  refreshStatus();
  log(`${reason} Playing in Solo mode — your progress still saves normally.${wantOnline ? ' The game will keep trying to reconnect (or tap the Solo label to try now).' : ''}`, { channel: 'system' });
  clearTimeout(retryTimer);
  if (wantOnline && autoRetries < 8) retryTimer = setTimeout(() => { autoRetries++; retryMultiplayer(true); }, 30000 + autoRetries * 15000);
}
/** Try to (re)join the world: called by the retry timer, by tapping the status pill, and when the tab wakes up. */
export function retryMultiplayer(quiet) {
  if (!wantOnline || !G.started) return;
  if (G.mode === 'online' && transport && transport.ready) return;
  clearTimeout(retryTimer);
  if (!quiet) log('Trying to reconnect to the world...', { channel: 'system' });
  if (transport) { try { transport.close(); } catch (e) { /* ignore */ } }
  transport = null; retries = 0; reconnecting = false;
  initNetwork('online', true);
}
document.addEventListener('visibilitychange', () => {   // a phone that slept has probably lost its connection: check right away
  if (document.visibilityState !== 'visible' || !wantOnline || !G.started) return;
  if (!transport || !transport.ready) { retryMultiplayer(true); return; }
  if (!transport.isHost && Date.now() - (transport.lastHostMsg || 0) > 8000) { try { transport.hostLostNow && transport.hostLostNow(); } catch (e) { /* ignore */ } }
});

export async function initNetwork(mode, isRetry) {
  if (!isRetry) initChat();
  G.mode = mode;
  wantOnline = mode === 'online';
  if (!isRetry) autoRetries = 0;
  refreshStatus();
  if (mode !== 'online') return;
  try {
    if (CONFIG.SUPABASE.enabled && CONFIG.SUPABASE.url && CONFIG.SUPABASE.anonKey) {
      transport = await supabaseTransport();
      await transport.start();
      return;
    }
    if (!window.RTCPeerConnection) { goSolo('Your browser does not support WebRTC.'); return; }
    const Peer = await loadScript(CONFIG.PEERJS_URL, CONFIG.NET_CONNECT_TIMEOUT);
    transport = peerTransport(Peer);
    transport.start();
    startPresence(Peer);
  } catch (e) {
    goSolo('Multiplayer could not start.');
  }
}

/** Other modules (parties, group ironman) add their own message types and player options here. */
export const NET_HANDLERS = {};
export const CMD_HOOKS = {};
export const PLAYER_OPTIONS = [];
export function netSend(msg) { return send(msg); }
export const netId = () => myId;
/** Ironmen stand alone; group ironmen only deal with their own group. Returns a reason, or null if allowed. */
export function ironBlock(rp) {
  const me = G.profile.mode || 'normal', them = (rp.profile && rp.profile.mode) || 'normal';
  const sameGroup = me === 'group' && them === 'group' && G.profile.group && rp.profile.grp && G.profile.group.name === rp.profile.grp;
  if (me === 'ironman') return 'You are an Ironman. You stand alone.';
  if (me === 'group' && !sameGroup) return 'As a Group Ironman you can only trade with your own group.';
  if (them === 'ironman') return `${rp.name} is an Ironman and stands alone.`;
  if (them === 'group' && !sameGroup) return `${rp.name} is a Group Ironman and only trades with their group.`;
  return null;
}
export const modeTag = (mode) => (mode === 'ironman' ? '<span class="iron-tag" title="Ironman">⛓</span>' : mode === 'group' ? '<span class="iron-tag gim" title="Group Ironman">⛓</span>' : '');
function send(msg) {
  if (!transport || !transport.ready || G.mode !== 'online') return false;
  try { transport.send(msg); return true; } catch (e) { return false; }
}

// ---------------------------------------------------------------------------
// Profile / state broadcasting
// ---------------------------------------------------------------------------
function myProfile() {
  const b = getBonuses();
  return {
    t: 'hello', name: G.profile.username, cls: G.profile.cls, colors: G.profile.colors, gear: gearOf(G.equipment),
    ver: CONFIG.VERSION, ed: G.profile.edited ? 1 : 0, mode: G.profile.mode || 'normal', grp: (G.profile.group && G.profile.group.name) || '', cb: combatLevel(), total: totalLevel(), levels: levelsSnapshot(), defB: b.def, maxHp: G.player?.maxHp || 10,
  };
}
function sendHello(to) {
  const m = myProfile();
  if (to) m.to = to;
  send(m);
}
Bus.on('equipment', () => { profileTimer = CONFIG.NET_PROFILE_INTERVAL - 0.3; });
Bus.on('levelup', () => { profileTimer = CONFIG.NET_PROFILE_INTERVAL - 0.3; });

function stateMsg() {
  const p = G.player;
  const reg = regionAt(p.pos.x, p.pos.z);
  return { t: 'st', x: +p.pos.x.toFixed(2), z: +p.pos.z.toFixed(2), r: +p.rotY.toFixed(2), a: p.model.anim, hp: Math.ceil(p.hp), mhp: p.maxHp, oh: activeOverhead(), w: reg.wild ? reg.wildLevel : 0, d: p.dead ? 1 : 0, tl: p.model.toolOverride || 0, sh: p.ride ? 1 : 0 };
}

export function broadcastFx(kind, tp, el) {
  send({ t: 'fx', k: kind, tx: +tp.x.toFixed(2), tz: +tp.z.toFixed(2), el });
}

// ---------------------------------------------------------------------------
// Incoming messages
// ---------------------------------------------------------------------------
function handle(msg) {
  if (!msg || msg.from === myId) return;
  if (msg.to && msg.to !== myId) return;
  switch (msg.t) {
    case 'hello': return onHello(msg);
    case 'st': return onState(msg);
    case 'chat': return onChat(msg);
    case 'leave': return removeRemote(msg.from);
    case 'fx': return onFx(msg);
    case 'hit': return onHit(msg);
    case 'died': return onDied(msg);
    case 'loot': return onLoot(msg);
    case 'trade': return onTrade(msg);
    case 'duel': return onDuel(msg);
    case 'mob': return sameVer(msg) && applyRemoteMobs(msg.m || []);
    case 'mdead': return sameVer(msg) && applyRemoteMobDead(msg.s | 0);
    case 'res': return sameVer(msg) && onRes(msg);
    default: return NET_HANDLERS[msg.t] ? NET_HANDLERS[msg.t](msg, G.remotePlayers.get(msg.from)) : undefined;
  }
}

/** Shared-world messages only make sense between identical game versions (same spawn tables). */
function sameVer(msg) { const rp = G.remotePlayers.get(msg.from); return !!rp && rp.ver === CONFIG.VERSION; }
export function sendMobs(list) { send({ t: 'mob', m: list }); }
export function sendMobDead(sid) { send({ t: 'mdead', s: sid }); }
Bus.on('resDeplete', (rid, secs) => send({ t: 'res', i: rid, s: Math.round(secs) }));
function onRes(msg) {
  const ent = G.resources[msg.i | 0];
  if (ent && !ent.depleted) depleteResource(ent, clamp(+msg.s || 10, 1, 600), true);
}

function onHello(msg) {
  const name = sanitizeName(msg.name) || 'Player';
  let rp = G.remotePlayers.get(msg.from);
  if (!rp) {                       // same player under a new id (they became the host)? keep their body and just re-key it
    const old = [...G.remotePlayers.values()].find((r) => r.name && r.name.toLowerCase() === name.toLowerCase());
    if (old && old.id !== msg.from) { G.remotePlayers.delete(old.id); old.id = msg.from; G.remotePlayers.set(old.id, old); rp = old; }
  }
  const isNew = !rp;
  if (!rp) rp = createRemote(msg.from, msg);
  rp.lastHello = msg;
  rp.ver = msg.ver;
  if (isNew && msg.ver !== CONFIG.VERSION) log(`${name} is playing version ${msg.ver || 'older'} (you have ${CONFIG.VERSION}). Different versions see different buildings, monsters and altars, so both of you should reload the game.`, { channel: 'system', color: '#ff9f6a' });
  if (isNew && msg.ver && msg.ver !== CONFIG.VERSION) {
    const cmp = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
    if (cmp(msg.ver, CONFIG.VERSION) > 0) Bus.emit('peerNewer', name, msg.ver);       // they have a newer game: offer the update right away
    else log(`${name} is on an older version (${msg.ver}). Ask them to press Reload on the update banner, or refresh the page.`, { channel: 'system', color: '#ff9f6a' });
    Bus.emit('checkUpdate');
  }
  rp.profile = { ed: !!msg.ed, mode: ['ironman', 'group'].includes(msg.mode) ? msg.mode : 'normal', grp: typeof msg.grp === 'string' ? msg.grp.slice(0, 20) : '', levels: msg.levels || {}, cb: msg.cb | 0, total: msg.total | 0, defB: msg.defB | 0, cls: msg.cls, gear: msg.gear || {} };
  rp.maxHp = msg.maxHp || 10;
  const isFriend = (G.friends || []).some((f) => f.toLowerCase() === name.toLowerCase());
  if (rp.name !== name || rp.cbShown !== rp.profile.cb || rp.friendShown !== isFriend) {
    rp.name = name;
    rp.cbShown = rp.profile.cb;
    rp.friendShown = isFriend;
    if (rp.plate) { rp.model.root.remove(rp.plate); rp.plate.userData.dispose?.(); }
    rp.plate = makeTextSprite('', { parts: [{ text: name + ' ', color: isFriend ? '#7dff7d' : '#ffffff' }, { text: `(level-${rp.profile.cb})`, color: '#ffff00' }], worldHeight: 0.58, bg: 'rgba(0,0,0,0.45)' });
    rp.plate.position.y = 2.5;
    rp.model.root.add(rp.plate);
  }
  setHumanoidGear(rp.model, msg.gear || {}, msg.colors || {});
  if (isNew) {
    log(`${name} has logged in.`, { channel: 'system', color: '#7fc8ff' });
    sendHello(msg.from);
    refreshStatus();
  }
  Bus.emit('peerHello', rp, isNew);
}

function createRemote(id, msg) {
  const col = msg.colors || {};
  const model = createHumanoid({ skin: col.skin || '#e0ac7e', hair: col.hair || '#3b2414', tunic: col.tunic || '#2f6fbf', legs: col.legs || '#4a3a28' });
  G.scene.add(model.root);
  const hpBar = makeHpBar(1.0);
  hpBar.group.position.y = 2.6;
  model.root.add(hpBar.group);
  const rp = {
    kind: 'player', id, name: sanitizeName(msg.name) || 'Player', model, plate: null, hpBar, pos: new THREE.Vector3(0, -50, 0),
    tgt: null, rot: 0, anim: 'idle', hp: 10, maxHp: 10, lastSeen: G.time, moves: true, radius: 0.45, hitR: 0.6, height: 2.0, range: 1.9,
    chat: null, chatUntil: 0, wild: 0, dead: false, profile: {}, minimap: '#ffffff', speed: 0,
    options: () => {
      const list = [];
      const can = canAttackPlayer(rp) === true;
      if (can) list.push({ label: 'Attack', html: `<span class="cm-verb">Attack</span> <span style="color:#fff">${escapeHtml(rp.name)}</span> <span style="color:#ff0">(level-${rp.profile.cb || 3})</span>`, instant: true, fn: () => attackTarget(rp) });
      list.push({ label: 'Trade with', target: rp.name, color: '#ffffff', fn: () => requestTrade(rp) });
      list.push({ label: 'Duel', target: rp.name, color: '#ffffff', fn: () => requestDuel(rp) });
      list.push({ label: 'Inspect', target: rp.name, color: '#ffffff', instant: true, fn: () => inspect(rp) });
      for (const f of PLAYER_OPTIONS) { try { list.push(...(f(rp) || [])); } catch (e) { /* ignore */ } }
      if (!(G.friends || []).some((f) => f.toLowerCase() === rp.name.toLowerCase())) list.push({ label: 'Add friend', target: rp.name, color: '#ffffff', instant: true, fn: () => Bus.emit('addFriend', rp.name) });
      return list;
    },
  };
  model.root.visible = false;
  registerEntity(rp);
  G.remotePlayers.set(id, rp);
  return rp;
}

function removeRemote(id) {
  const rp = G.remotePlayers.get(id);
  if (!rp) return;
  G.scene.remove(rp.model.root); rp.ship?.removeFromParent(); rp.petModel?.removeFromParent();
  rp.plate?.userData.dispose?.();
  unregisterEntity(rp);
  G.remotePlayers.delete(id);
  if (G.player?.combatTarget === rp) G.player.combatTarget = null;
  if (duelWith === id) { duelWith = null; log('Your duel opponent left.', { channel: 'system' }); }
  if (trade && trade.with === id) { closeTrade(); log('The other player left the trade.', { channel: 'trade' }); }
  log(`${rp.name} has logged out.`, { channel: 'system', color: '#7fc8ff' });
  refreshStatus();
}

function onState(msg) {
  let rp = G.remotePlayers.get(msg.from);
  if (!rp) { send({ t: 'hello', to: msg.from, ...myProfile() }); return; }
  rp.lastSeen = G.time;
  const first = !rp.tgt;
  const prev = rp.tgt, dtS = G.time - (rp.tAt || G.time);
  const nx = +msg.x || 0, nz = +msg.z || 0;
  // estimate how fast they are moving so we can glide them forward between updates (hides network jitter)
  const vmax = msg.sh ? 80 : 12;   // ships are much faster than feet
  if (prev && dtS > 0.02 && dtS < 0.6 && (msg.a !== 'idle' || msg.sh)) { rp.vx = clamp((nx - prev.x) / dtS, -vmax, vmax); rp.vz = clamp((nz - prev.z) / dtS, -vmax, vmax); } else { rp.vx = 0; rp.vz = 0; }
  rp.tAt = G.time;
  rp.tgt = { x: nx, z: nz, r: +msg.r || 0 };
  rp.sailing = !!msg.sh;
  if (first || Math.hypot(rp.pos.x - rp.tgt.x, rp.pos.z - rp.tgt.z) > (msg.sh ? 60 : 18)) {
    rp.pos.set(rp.tgt.x, groundY(rp.tgt.x, rp.tgt.z), rp.tgt.z);
    rp.rot = rp.tgt.r;
  }
  rp.anim = typeof msg.a === 'string' ? msg.a : 'idle';
  const prevHp = rp.hp;
  rp.hp = clamp(msg.hp | 0, 0, 990);
  rp.maxHp = msg.mhp || rp.maxHp;
  if (rp.hp < prevHp || rp.hp < rp.maxHp) rp.hpShowUntil = G.time + 6;
  rp.wild = msg.w | 0;
  rp.dead = !!msg.d;
  { const tl = typeof msg.tl === 'string' ? msg.tl : ''; if (tl !== (rp.tool || '')) { rp.tool = tl; try { setToolOverride(rp.model, tl || null, (rp.lastHello && rp.lastHello.gear) || {}, (rp.lastHello && rp.lastHello.colors) || {}); } catch (e) { /* ignore */ } } }   // the axe or pickaxe they are working with
  setOverheadIcon(rp.model, msg.oh === 'ward' ? 'ward' : null);
  rp.model.root.visible = true;
}

function onFx(msg) {
  const rp = G.remotePlayers.get(msg.from);
  if (!rp) return;
  rp.rot = Math.atan2(msg.tx - rp.pos.x, msg.tz - rp.pos.z);
  if (['slash', 'stab', 'crush', 'smash', 'punch'].includes(msg.k)) playOneShot(rp.model, msg.k);
  else if (msg.k === 'shoot') { playOneShot(rp.model, 'shoot'); launchProjectile(rp.pos, () => ({ x: msg.tx, y: groundY(msg.tx, msg.tz), z: msg.tz }), 0xd8c8a0, 'arrow', () => {}); }
  else if (msg.k === 'cast') { playOneShot(rp.model, 'cast'); launchProjectile(rp.pos, () => ({ x: msg.tx, y: groundY(msg.tx, msg.tz), z: msg.tz }), { air: 0xe8f4ff, water: 0x3a8ae8, earth: 0x8a6a2a, fire: 0xff6a1a }[msg.el] || 0xffffff, 'magic', () => {}); }
}

// ---------------------------------------------------------------------------
// PvP & duels
// ---------------------------------------------------------------------------
/** Minigames can decide who may fight whom (return true, a reason string, or undefined to use the normal rules). */
export const PVP_HOOKS = [];
/** Minigames where a PvP death costs nothing (return true to make it safe). */
export const SAFE_PVP = [];
export function canAttackPlayer(rp) {
  if (!rp || !G.remotePlayers.has(rp.id)) return 'That player is no longer here.';
  if (rp.dead) return 'That player is already dead.';
  for (const h of PVP_HOOKS) { const r = h(rp); if (r !== undefined) return r; }
  if (duelWith === rp.id) return true;
  const me = regionAt(G.player.pos.x, G.player.pos.z);
  if (!me.wild) return 'You can only attack players in the Ashlands, or by challenging them to a duel.';
  if (!rp.wild) return 'That player is not in the Ashlands.';
  const lvlRange = Math.min(me.wildLevel, rp.wild);
  const diff = Math.abs(combatLevel() - (rp.profile.cb || 3));
  if (diff > lvlRange + 5) return `The difference in combat levels is too great. Venture deeper into the Ashlands.`;
  return true;
}
export function sendPvpHit(toId, dmg, style) {
  send({ t: 'hit', to: toId, dmg: Math.max(0, dmg | 0), style, duel: duelWith === toId ? 1 : 0 });
}
function onHit(msg) {
  const rp = G.remotePlayers.get(msg.from);
  const p = G.player;
  if (!rp || !p || p.dead) return;
  const me = regionAt(p.pos.x, p.pos.z);
  if (!(msg.duel && duelWith === rp.id) && !me.wild) return; // ignore illegitimate hits
  const dmg = clamp(msg.dmg | 0, 0, 120);
  damagePlayer(dmg, rp, msg.style === 'melee' ? 'melee' : msg.style, { pvp: !msg.duel, duel: !!msg.duel, killer: rp });
}
export function notifyDeath(src, opts = {}) {
  if (!src || src.kind !== 'player') return;
  send({ t: 'died', killer: src.id, duel: opts.duel ? 1 : 0 });
  if (!opts.duel && SAFE_PVP.some((f) => f())) { log(`${src.name} knocks you out! (No items are lost in minigames.)`, { color: '#ff8080' }); return; }
  if (opts.duel) {
    log(`You have been defeated in your duel by ${src.name}.`, { color: '#ff8080' });
    duelWith = null;
    return;
  }
  // Ashlands death: keep the 3 most valuable items, the rest of the inventory is dropped for the killer
  const all = G.inventory.map((s, i) => (s ? { i, id: s.id, qty: s.qty, v: ITEMS[s.id].value * s.qty } : null)).filter(Boolean);
  all.sort((a, b) => b.v - a.v);
  const kept = new Set(all.slice(0, 3).map((x) => x.i));
  const lost = [];
  for (const x of all) {
    if (kept.has(x.i) || ITEMS[x.id].untradeable) continue;
    lost.push({ id: x.id, qty: x.qty });
    G.inventory[x.i] = null;
  }
  const coinLoss = Math.floor((G.coins || 0) * 0.2);
  if (coinLoss > 0) { G.coins -= coinLoss; lost.push({ id: 'coins', qty: coinLoss }); }
  Bus.emit('inventory');
  G.dirty = true;
  if (lost.length) {
    send({ t: 'loot', to: src.id, items: lost, x: G.player.pos.x, z: G.player.pos.z });
    log(`You lost ${lost.length} item stack${lost.length > 1 ? 's' : ''} to ${src.name}. You kept your 3 most valuable items.`, { color: '#ff8080' });
  }
}
function onDied(msg) {
  const rp = G.remotePlayers.get(msg.from);
  if (!rp) return;
  if (msg.killer === myId) {
    log(msg.duel ? `You have won the duel against ${rp.name}!` : `You have defeated ${rp.name}!`, { color: '#7dff7d' });
    Audio.questComplete();
    if (msg.duel) duelWith = null;
    if (G.player.combatTarget === rp) G.player.combatTarget = null;
  }
}
function onLoot(msg) {
  if (!Array.isArray(msg.items)) return;
  if (G.profile.mode === 'ironman' || G.profile.mode === 'group') { log('As an Ironman you leave your opponent\'s loot where it lies.', { color: '#9fe0ff' }); return; }
  let n = 0;
  for (const it of msg.items.slice(0, 28)) {
    if (!ITEMS[it.id] || ITEMS[it.id].untradeable) continue;
    spawnGroundItem(it.id, clamp(it.qty | 0, 1, 1e9), (+msg.x || 0) + (Math.random() - 0.5) * 1.2, (+msg.z || 0) + (Math.random() - 0.5) * 1.2, { owner: 'me' });
    n++;
  }
  if (n) log(`Your opponent dropped ${n} item stack${n > 1 ? 's' : ''}! Pick up the loot.`, { color: '#ffd24a' });
}

function requestDuel(rp) {
  send({ t: 'duel', to: rp.id, op: 'req' });
  log(`Sending duel request to ${rp.name}...`, { channel: 'trade' });
}
function onDuel(msg) {
  const rp = G.remotePlayers.get(msg.from);
  if (!rp) return;
  if (msg.op === 'req') {
    log(`${rp.name} wishes to duel with you.`, { channel: 'trade', color: '#e49cff' });
    Audio.chat();
    choose(`<b>${escapeHtml(rp.name)}</b> (level-${rp.profile.cb}) challenges you to a duel! No items are lost.`, [
      ['Accept the duel', () => { closeDialogue(); duelWith = rp.id; send({ t: 'duel', to: rp.id, op: 'accept' }); log(`Duel accepted! Fight ${rp.name}.`, { channel: 'trade' }); }],
      ['Decline', () => { closeDialogue(); send({ t: 'duel', to: rp.id, op: 'decline' }); }],
    ]);
  } else if (msg.op === 'accept') {
    duelWith = rp.id;
    log(`${rp.name} accepted your duel. Attack them!`, { channel: 'trade', color: '#e49cff' });
  } else if (msg.op === 'decline') log(`${rp.name} declined your duel.`, { channel: 'trade' });
}

// ---------------------------------------------------------------------------
// Inspect
// ---------------------------------------------------------------------------
function inspect(rp) {
  openModal(`Inspect: ${rp.name}`, (body) => {
    const lv = rp.profile.levels || {};
    const gear = Object.values(rp.profile.gear || {}).filter(Boolean);
    body.innerHTML = `<div class="inspect-head"><span>Combat level ${rp.profile.cb || 3}</span><span>Total level ${rp.profile.total || '?'}</span>${rp.profile.ed ? '<span style="color:#ff9f6a" title="This character\'s save was changed outside the game">✎ edited save</span>' : ''}</div>
      <div class="inspect-grid">${SKILLS.map((s) => `<div>${s.icon} ${s.name}: <b style="color:#ff0">${lv[s.id] || 1}</b></div>`).join('')}</div>
      <div class="side-title" style="margin-top:8px">Equipment</div>
      <div class="inspect-gear">${gear.length ? gear.map((id) => ITEMS[id] ? `<div class="slot filled" title="${escapeHtml(ITEMS[id].name)}">${slotHtml(id, 1)}</div>` : '').join('') : '<span class="muted">Nothing worn.</span>'}</div>
      <div class="inspect-actions"><button class="btn" data-a="trade">Trade</button><button class="btn" data-a="duel">Duel</button>${canAttackPlayer(rp) === true ? '<button class="btn" data-a="attack">Attack</button>' : ''}</div>`;
    body.querySelector('[data-a="trade"]').addEventListener('click', () => { closeModal(); G.player.interact(rp, { label: 'Trade', fn: () => requestTrade(rp) }); });
    body.querySelector('[data-a="duel"]').addEventListener('click', () => { closeModal(); requestDuel(rp); });
    body.querySelector('[data-a="attack"]')?.addEventListener('click', () => { closeModal(); attackTarget(rp); });
  }, { cls: 'small' });
}

// ---------------------------------------------------------------------------
// Trading
// ---------------------------------------------------------------------------
function requestTrade(rp) {
  if (trade) { log('You are already trading.'); return; }
  { const why = ironBlock(rp); if (why) { log(why, { channel: 'trade', color: '#ff9f6a' }); return; } }
  send({ t: 'trade', to: rp.id, op: 'req' });
  log(`Sending trade offer to ${rp.name}...`, { channel: 'trade' });
}
function onTrade(msg) {
  const rp = G.remotePlayers.get(msg.from);
  if (!rp) return;
  switch (msg.op) {
    case 'req':
      if (trade) { send({ t: 'trade', to: rp.id, op: 'busy' }); return; }
      if (ironBlock(rp)) { send({ t: 'trade', to: rp.id, op: 'decline' }); return; }
      Audio.chat();
      log(`${rp.name} wishes to trade with you.`, { channel: 'trade', color: '#e49cff' });
      choose(`<b>${escapeHtml(rp.name)}</b> wishes to trade with you.`, [
        ['Accept trade', () => { closeDialogue(); send({ t: 'trade', to: rp.id, op: 'open' }); openTrade(rp); }],
        ['Decline', () => { closeDialogue(); send({ t: 'trade', to: rp.id, op: 'decline' }); }],
      ]);
      break;
    case 'open': openTrade(rp); break;
    case 'busy': log(`${rp.name} is busy right now.`, { channel: 'trade' }); break;
    case 'decline': log(`${rp.name} declined your trade.`, { channel: 'trade' }); break;
    case 'offer':
      if (!trade || trade.with !== rp.id) return;
      trade.theirs = (Array.isArray(msg.items) ? msg.items : []).filter((x) => ITEMS[x.id] && x.qty > 0 && !ITEMS[x.id].untradeable).slice(0, 28).map((x) => ({ id: x.id, qty: x.qty | 0 }));
      trade.myAccept = false; trade.theirAccept = false;
      renderTrade();
      break;
    case 'accept':
      if (!trade || trade.with !== rp.id) return;
      trade.theirAccept = true;
      if (trade.myAccept) completeTrade(); else renderTrade();
      break;
    case 'cancel':
      if (trade && trade.with === rp.id) { closeTrade(); log(`${rp.name} declined the trade.`, { channel: 'trade' }); }
      break;
    default: break;
  }
}
let tradeQty = 1;
Bus.on('modalFresh', () => { tradeQty = 1; });
function openTrade(rp) {
  trade = { with: rp.id, name: rp.name, mine: [], theirs: [], myAccept: false, theirAccept: false };
  openModal(`Trading with ${rp.name}`, buildTrade, { type: 'trade', cls: 'wide', onClose: (silent) => { if (!silent && trade) { send({ t: 'trade', to: trade.with, op: 'cancel' }); trade = null; } } });
}
function offeredCount(id) { return trade.mine.filter((x) => x.id === id).reduce((a, x) => a + x.qty, 0); }
function buildTrade(body) {
  if (!trade) return;
  const offerGrid = (list) => list.length ? list.map((x) => `<div class="slot filled" title="${escapeHtml(ITEMS[x.id].name + (itemStats(x.id) ? ' — ' + itemStats(x.id) : ''))}">${slotHtml(x.id, x.qty)}</div>`).join('') : '<span class="muted small">Nothing offered.</span>';
  const value = (list) => list.reduce((a, x) => a + ITEMS[x.id].value * x.qty, 0);
  body.innerHTML = `
    <div class="trade-wrap">
      <div class="trade-box"><h4>Your offer</h4><div class="trade-grid" id="trade-mine">${offerGrid(trade.mine)}</div><div class="trade-wealth">Value: ${value(trade.mine).toLocaleString()} gp</div></div>
      <div class="trade-box"><h4>${escapeHtml(trade.name)}'s offer</h4><div class="trade-grid">${offerGrid(trade.theirs)}</div><div class="trade-wealth">Value: ${value(trade.theirs).toLocaleString()} gp</div></div>
    </div>
    <div class="trade-status">${trade.theirAccept ? `${escapeHtml(trade.name)} has accepted.` : trade.myAccept ? 'Waiting for the other player...' : 'Click your items to offer them. Click your offer to remove.'}</div>
    <div class="bank-bottom"><button class="btn btn-small" id="trade-coins">🪙 Offer coins (${(G.coins || 0).toLocaleString()})</button><span class="lbl">Offer:</span>${[1, 5, 10, 'All'].map((q) => `<button class="btn qty-btn ${String(tradeQty) === String(q) || (q === 'All' && tradeQty === Infinity) ? 'on' : ''}" data-q="${q}">${q}</button>`).join('')}</div>
    <div class="side-title">Your inventory</div>
    <div class="inv-grid mini" style="grid-template-columns:repeat(7,1fr)">${G.inventory.map((s, i) => {
      if (!s) return '<div class="slot"></div>';
      const left = s.qty - (isStack(s.id) ? offeredCount(s.id) : 0);
      return `<div class="slot ${left > 0 ? 'filled' : ''}" data-ii="${i}" title="${left > 0 ? escapeHtml(ITEMS[s.id].name + (itemStats(s.id) ? ' — ' + itemStats(s.id) : '')) : ''}">${left > 0 ? slotHtml(s.id, left) : ''}</div>`;
    }).join('')}</div>
    <div class="trade-actions"><button class="btn btn-primary" id="trade-accept" ${trade.myAccept ? 'disabled' : ''}>Accept</button><button class="btn" id="trade-decline">Decline</button></div>`;
  body.querySelector('#trade-coins')?.addEventListener('click', () => promptNumber('How many coins?', (v) => { const have = G.coins || 0; const already = trade.mine.filter((x) => x.id === 'coins').reduce((a, x) => a + x.qty, 0); const n = Math.min(v, have - already); if (n <= 0) return; const ex = trade.mine.find((x) => x.id === 'coins'); if (ex) ex.qty += n; else trade.mine.push({ id: 'coins', qty: n }); changed(); openTrade2(); }));
  body.querySelectorAll('.qty-btn').forEach((b) => b.addEventListener('click', () => { tradeQty = b.dataset.q === 'All' ? Infinity : Number(b.dataset.q); renderTrade(); }));
  body.querySelectorAll('[data-ii]').forEach((el) => el.addEventListener('click', () => offerSlot(Number(el.dataset.ii))));
  body.querySelectorAll('#trade-mine .slot').forEach((el, i) => el.addEventListener('click', () => { trade.mine.splice(i, 1); changed(); }));
  body.querySelector('#trade-accept').addEventListener('click', () => { trade.myAccept = true; send({ t: 'trade', to: trade.with, op: 'accept' }); if (trade.theirAccept) completeTrade(); else renderTrade(); });
  body.querySelector('#trade-decline').addEventListener('click', () => closeModal());
}
function renderTrade() { if (modalType() === 'trade') refreshModal(); }
function openTrade2() { if (trade) openModal(`Trading with ${trade.name}`, buildTrade, { type: 'trade', cls: 'wide', onClose: (silent) => { if (!silent && trade) { send({ t: 'trade', to: trade.with, op: 'cancel' }); trade = null; } } }); }
function offerSlot(i) {
  const s = G.inventory[i];
  if (!s) return;
  if (ITEMS[s.id].untradeable) { log('You can\'t trade that item.', { channel: 'trade' }); return; }
  if (isStack(s.id)) {
    const left = s.qty - offeredCount(s.id);
    const n = Math.min(left, tradeQty);
    if (n <= 0) return;
    const ex = trade.mine.find((x) => x.id === s.id);
    if (ex) ex.qty += n; else trade.mine.push({ id: s.id, qty: n, slot: i });
  } else {
    if (trade.mine.some((x) => x.slot === i)) return;
    trade.mine.push({ id: s.id, qty: 1, slot: i });
  }
  changed();
}
function changed() {
  trade.myAccept = false; trade.theirAccept = false;
  send({ t: 'trade', to: trade.with, op: 'offer', items: trade.mine.map((x) => ({ id: x.id, qty: x.qty })) });
  renderTrade();
}
function completeTrade() {
  const tr = trade;
  // Verify our side still holds everything
  for (const x of tr.mine) if (countItem(x.id) < x.qty) { log('Trade failed: you no longer have the offered items.', { channel: 'trade' }); closeTrade(); return; }
  for (const x of tr.mine) removeItem(x.id, x.qty);
  let dropped = 0;
  for (const x of tr.theirs) {
    const got = canAdd(x.id, isStack(x.id) ? x.qty : 1) ? addItem(x.id, x.qty) : 0;
    if (got < x.qty) { spawnGroundItem(x.id, x.qty - got, G.player.pos.x, G.player.pos.z, { owner: 'me' }); dropped++; }
  }
  Audio.coin();
  log(`Trade with ${tr.name} accepted.`, { channel: 'trade', color: '#e49cff' });
  if (dropped) log('Some items were placed on the ground because your backpack is full.', { channel: 'trade' });
  closeTrade();
}
function closeTrade() {
  trade = null;
  if (modalType() === 'trade') closeModal(true);
}

// ---------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------
let chatInit = false;
export function initChat() {
  if (chatInit) return;
  chatInit = true;
  const form = $('chat-form'), input = $('chat-input');
  $('chat-name').textContent = G.profile.username + ':';
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    input.value = '';
    if (text) sendChat(text);
    input.blur();
    $('game-canvas').focus();
  });
  input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { input.blur(); $('game-canvas').focus(); } });
  document.querySelectorAll('.chat-tab').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.chat-tab').forEach((x) => x.classList.toggle('active', x === b));
    b.classList.remove('flash');
    const box = $('chat-log');
    box.className = 'filter-' + b.dataset.ch;
    box.scrollTop = box.scrollHeight;
  }));
}

function cleanText(t) { return String(t).replace(/[\u0000-\u001f]/g, '').slice(0, 80); }

export function sendChat(text) {
  text = cleanText(text);
  if (text.startsWith('/')) return command(text);
  const label = G.mode === 'online' ? `[${CONFIG.WORLD_NAME}]` : '[Solo]';
  log(`${label} ${modeTag(G.profile.mode)}<span class="cn">${escapeHtml(G.profile.username)}:</span> ${escapeHtml(text)}`, { channel: 'public', html: true, scroll: true });
  showOverheadChat(G.player.model, text);
  send({ t: 'chat', text });
}
function onChat(msg) {
  const rp = G.remotePlayers.get(msg.from);
  if (!rp) return;
  const text = cleanText(msg.text || '');
  if (!text) return;
  log(`[${CONFIG.WORLD_NAME}] ${modeTag(rp.profile.mode)}<span class="cn">${escapeHtml(rp.name)}:</span> ${escapeHtml(text)}`, { channel: 'public', html: true });
  showOverheadChat(rp.model, text);
  Audio.chat();
  const tab = document.querySelector('.chat-tab[data-ch="public"]');
  if (tab && !tab.classList.contains('active') && !document.querySelector('.chat-tab[data-ch="all"]').classList.contains('active')) tab.classList.add('flash');
}
function command(text) {
  const [cmd] = text.slice(1).split(/\s+/);
  switch (cmd.toLowerCase()) {
    case 'players':
    case 'online': {
      const names = [G.profile.username, ...[...G.remotePlayers.values()].map((r) => r.name)];
      log(`Players online (${names.length}): ${names.join(', ')}`, { channel: 'system' });
      break;
    }
    case 'pos': log(`Position: ${G.player.pos.x.toFixed(1)}, ${G.player.pos.z.toFixed(1)} — ${regionAt(G.player.pos.x, G.player.pos.z).name}`, { channel: 'system' }); break;
    case 'help':
    default:
      if (CMD_HOOKS[cmd.toLowerCase()]) return CMD_HOOKS[cmd.toLowerCase()](text.slice(cmd.length + 2));
      log('Commands: /players — list players, /pos — your location, /p message — party chat, /party — party & finder. Right-click (or long-press) players to trade, duel or inspect.', { channel: 'system' });
  }
}

export function showOverheadChat(model, text) {
  if (model._chat) { model.root.remove(model._chat); model._chat.userData.dispose?.(); }
  const s = makeTextSprite(text, { color: '#ffff00', worldHeight: 0.3, size: 28, depthTest: false });
  s.renderOrder = 12;
  s.position.y = ((model.height || 1.95) / (model.root.scale.y || 1)) + 0.65;
  model.root.add(s);
  model._chat = s;
  model._chatUntil = G.time + CONFIG.OVERHEAD_SECONDS;
}
function expireChat(model) {
  if (model._chat && G.time > model._chatUntil) { model.root.remove(model._chat); model._chat.userData.dispose?.(); model._chat = null; }
}

// ---------------------------------------------------------------------------
// Per-frame update
// ---------------------------------------------------------------------------
export function updateNetwork(dt) {
  const p = G.player;
  if (!p) return;
  expireChat(p.model);
  // Remote players
  for (const rp of G.remotePlayers.values()) {
    if (G.time - rp.lastSeen > 15) { removeRemote(rp.id); continue; }
    if (rp.tgt) {
      const lead = Math.min(G.time - (rp.tAt || G.time), 0.3);       // predict ahead a little, never more than 0.3s
      const dx = rp.tgt.x + (rp.vx || 0) * lead - rp.pos.x, dz = rp.tgt.z + (rp.vz || 0) * lead - rp.pos.z;
      const d = Math.hypot(dx, dz);
      const k = 1 - Math.exp(-12 * dt);
      rp.pos.x += dx * k;
      rp.pos.z += dz * k;
      rp.speed = damp(rp.speed, d / Math.max(dt, 0.001) * k, 8, dt);
      rp.rot = angleLerp(rp.rot, rp.tgt.r, 1 - Math.exp(-12 * dt));
    }
    rp.pos.y = rp.sailing ? -0.15 : groundY(rp.pos.x, rp.pos.z);
    // a player out sailing stands on their own ship
    if (rp.sailing && !rp.ship) { rp.ship = shipModel(); rp.model.root.parent?.add(rp.ship); }
    if (!rp.sailing && rp.ship) { rp.ship.removeFromParent(); rp.ship = null; }
    if (rp.ship) { rp.ship.position.set(rp.pos.x + Math.sin(rp.rot) * 2.2, -1.1 + Math.sin(G.time * 1.7) * 0.1, rp.pos.z + Math.cos(rp.rot) * 2.2); rp.ship.rotation.set(Math.sin(G.time * 0.9) * 0.03, rp.rot, Math.sin(G.time * 1.3) * 0.05, 'YXZ'); }
    const m = rp.model;
    m.root.position.copy(rp.pos);
    m.root.rotation.y = rp.rot;
    { // their pet, if they have one in their pet slot
      const pid = rp.profile && rp.profile.gear && rp.profile.gear.pet;
      if ((rp.petModel && rp.petModel.userData.pid) !== pid) {
        if (rp.petModel) { rp.petModel.removeFromParent(); rp.petModel = null; }
        if (pid) { const pm = buildPetModel(pid); if (pm) { pm.userData.pid = pid; pm.position.set(rp.pos.x - 1, rp.pos.y, rp.pos.z - 1); G.scene.add(pm); rp.petModel = pm; } }
      }
      if (rp.petModel) { rp.petModel.visible = m.root.visible !== false && !rp.sailing; followOwner(rp.petModel, rp.pos.x, rp.pos.z, rp.rot, dt, G.time, groundY); }
    }
    const dist = dist2d(rp.pos.x, rp.pos.z, p.pos.x, p.pos.z);
    m.root.visible = !!rp.tgt && dist < 110;
    if (rp.plate) rp.plate.visible = dist < 90;      // names are readable from far away
    let anim = rp.dead ? 'death' : rp.anim;
    if ((anim === 'walk' || anim === 'run') && rp.speed < 0.3) anim = 'idle';
    animateModel(m, dt, anim, Math.min(rp.speed, CONFIG.RUN_SPEED));
    rp.hpBar.group.visible = G.time < (rp.hpShowUntil || 0) && !rp.dead;
    rp.hpBar.set(rp.hp / (rp.maxHp || 10));
    expireChat(m);
    syncProxy(rp);
  }
  if (!transport || !transport.ready) return;
  sendTimer += dt;
  profileTimer += dt;
  if (sendTimer >= CONFIG.NET_SEND_INTERVAL) {
    sendTimer = 0;
    const st = stateMsg();
    const key = JSON.stringify(st);
    if (key !== lastSent || Math.random() < 0.1) { send(st); lastSent = key; }
  }
  if (profileTimer >= CONFIG.NET_PROFILE_INTERVAL) { profileTimer = 0; sendHello(); refreshStatus(); }
  if (duelWith && G.remotePlayers.has(duelWith)) {
    const rp = G.remotePlayers.get(duelWith);
    if (dist2d(rp.pos.x, rp.pos.z, p.pos.x, p.pos.z) > 60) { duelWith = null; log('The duel has ended — you moved too far apart.', { channel: 'trade' }); }
  }
}

export function leaveWorld() {
  stopPresence();
  send({ t: 'leave' });
  if (transport) { try { transport.close(); } catch (e) { /* ignore */ } }
}
window.addEventListener('beforeunload', () => { try { leaveWorld(); } catch (e) { /* ignore */ } });
