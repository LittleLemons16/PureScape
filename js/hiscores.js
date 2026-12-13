// ============================================================================
// PureScape — hiscores.js
// Hiscores window (🏆 in the Skills tab). Three boards:
//   World     — every signed-in player's characters, from the cloud (needs the "hiscores" Firestore rule)
//   Online    — players in your world right now (from their hello messages)
//   Device    — every character saved on this device
// Ranked by total XP (Overall) or by one skill's XP.
// ============================================================================
import { G, escapeHtml, formatNum } from './config.js';
import { SKILLS, SKILL_BY_ID, levelForXp, xpForLevel } from './skills.js';
import { openModal, refreshModal, isModalOpen, modalType } from './inventory.js';
import { listCharacters, readLocalSave, buildSaveData } from './save.js';
import { cloudConfigured, cloudSignedIn, cloudHiscores, hiscoreRow } from './cloud.js';

let scope = 'world', skill = 'overall';
let cache = { key: '', at: 0, res: null, busy: false };

const modeIcon = (m) => (m === 'ironman' ? ' <span title="Ironman">⛓</span>' : m === 'group' ? ' <span title="Group Ironman" style="color:#7fc8ff">⛓</span>' : '');

function myRow() { try { return hiscoreRow(buildSaveData()); } catch (e) { return null; } }

function deviceRows() {
  const rows = [];
  for (const n of listCharacters()) { const d = readLocalSave(n); if (d && d.skills) rows.push(hiscoreRow(d)); }
  return rows;
}
function onlineRows() {
  const rows = [];
  const me = myRow(); if (me) rows.push(me);
  for (const rp of G.remotePlayers?.values?.() || []) {
    const pr = rp.profile; if (!pr || !rp.name) continue;
    const x = {}; let xp = 0;           // peers send levels, not XP: rank them by the XP each level needs
    for (const s of SKILLS) { const l = pr.levels?.[s.id] || 1; x[s.id] = xpForLevel(l); xp += x[s.id]; }
    rows.push({ name: rp.name, mode: pr.mode, total: pr.total, cb: pr.cb, xp, x, approx: true });
  }
  return rows;
}
const val = (r) => (skill === 'overall' ? r.xp : (r.x?.[skill] || 0));
const lvlOf = (r) => (skill === 'overall' ? r.total : levelForXp(r.x?.[skill] || 0));

function fetchWorld() {
  const key = skill;
  if (cache.busy || (cache.key === key && Date.now() - cache.at < 30000)) return;
  cache = { key, at: Date.now(), res: null, busy: true };
  cloudHiscores(skill, cloudSignedIn() && !G.profile.edited ? myRow() : null).then((res) => {
    cache.res = res; cache.busy = false;
    if (isModalOpen() && modalType() === 'hiscores') refreshModal();
  });
}

function table(rows, opts = {}) {
  const me = String(G.profile.username || '').toLowerCase();
  if (!rows.length) return `<div class="muted" style="padding:10px">${opts.empty || 'Nobody here yet.'}</div>`;
  let h = '<table class="hs-table"><tr><th>#</th><th>Name</th><th>' + (skill === 'overall' ? 'Total' : 'Level') + '</th><th>XP</th></tr>';
  rows.forEach((r, i) => {
    const mine = String(r.name).toLowerCase() === me;
    h += `<tr${mine ? ' class="hs-me"' : ''}><td>${i + 1}</td><td>${escapeHtml(r.name)}${modeIcon(r.mode)}${skill === 'overall' && r.cb ? ` <span class="muted">(cb ${r.cb})</span>` : ''}</td><td>${lvlOf(r)}</td><td>${r.approx ? '~' : ''}${formatNum(Math.floor(val(r)))}</td></tr>`;
  });
  return h + '</table>';
}

function build(body) {
  const tabs = [['world', '🌍 World'], ['online', '🟢 Online'], ['device', '📱 This device']];
  let h = '<div class="hs-tabs">' + tabs.map(([k, n]) => `<button class="btn hs-scope${scope === k ? ' sel' : ''}" data-k="${k}">${n}</button>`).join('') + '</div>';
  h += '<select class="hs-skill"><option value="overall">⭐ Overall</option>' + SKILLS.map((s) => `<option value="${s.id}"${skill === s.id ? ' selected' : ''}>${s.icon} ${s.name}</option>`).join('') + '</select>';
  let list = '';
  if (scope === 'world') {
    if (!cloudConfigured()) list = '<div class="muted" style="padding:10px">World hiscores need cloud accounts, which are not set up for this game.</div>';
    else {
      fetchWorld();
      const res = cache.key === skill ? cache.res : null;
      if (!res) list = '<div class="muted" style="padding:10px">Loading…</div>';
      else if (!res.ok) list = `<div class="muted" style="padding:10px">Couldn't load the World hiscores: ${escapeHtml(res.error)}</div>`;
      else {
        const note = !cloudSignedIn() ? 'Sign in with ☁️ Account on the start menu to put your characters on the World board.'
          : G.profile.edited ? 'This character\'s save was edited, so it is kept off the World board.'
            : res.rank ? `Your rank: <b>#${formatNum(res.rank)}</b> (updates every couple of minutes as you play)` : 'Your character appears here shortly after your next save.';
        list = `<div class="hs-note">${note}</div>` + table(res.rows, { empty: 'Nobody is on the World board yet. Be the first!' });
      }
    }
  } else {
    const rows = (scope === 'online' ? onlineRows() : deviceRows()).sort((a, b) => val(b) - val(a));
    if (scope === 'online') list = '<div class="hs-note">Everyone in your world right now. XP shown is the minimum for their levels.</div>';
    list += table(rows);
  }
  body.innerHTML = h + `<div class="hs-list">${list}</div>`;
  body.querySelectorAll('.hs-scope').forEach((b) => b.addEventListener('click', () => { scope = b.dataset.k; refreshModal(); }));
  body.querySelector('.hs-skill').value = skill;
  body.querySelector('.hs-skill').addEventListener('change', (e) => { skill = e.target.value; refreshModal(); });
}

export function openHiscores() {
  if (!SKILL_BY_ID[skill] && skill !== 'overall') skill = 'overall';
  cache.at = 0;
  openModal('🏆 Hiscores', build, { type: 'hiscores', cls: 'hs-modal' });
}
