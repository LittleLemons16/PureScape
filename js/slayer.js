// ============================================================================
// PureScape — slayer.js
// Slayer, like old-school RuneScape: a Slayer master gives you a task ("kill 35 goblins"), every
// kill earns Slayer XP, finishing earns Slayer points, and the points buy rewards. Plus the
// Adventure log: a collection log of every item you have ever found, and your kill counts.
// ============================================================================
import { G, Bus, log, popText, escapeHtml, formatNum } from './config.js';
import { diaryDone } from './diaries.js';
import { Audio } from './audio.js';
import { SKILLS, SKILL_BY_ID, getLevel, addXp, combatLevel } from './skills.js';
import { ITEMS, ITEM_ACTS, defItem, addItem, canAdd, openModal, closeModal, getIcon, slotHtml, countItem, removeItem } from './inventory.js';
import { ENEMY_DEFS } from './combat.js';

// ---- state (inside G.ach, so it is saved with the character) -------------------------------------
const S = () => { G.ach = G.ach || { done: {}, kills: {}, pets: {}, c99: {} }; return (G.ach.slayer = G.ach.slayer || { task: null, points: 0, streak: 0, done: 0 }); };
export const slayerState = S;

// ---- the masters: which monsters, how many ---------------------------------------------------------
export const MASTERS = {
  turael: { name: 'Turael', minCb: 1, where: 'Lumhaven', tasks: [['rat', 20, 40], ['goblin', 20, 45], ['giant_spider', 15, 35], ['zombie', 15, 35], ['skeleton', 15, 30], ['bear', 12, 25], ['wolf', 12, 25], ['rock_crab', 15, 30], ['bandit', 12, 25]] },
  mazchna: { name: 'Mazchna', minCb: 25, where: 'Highmarch', tasks: [['skeleton', 40, 90], ['hill_giant', 25, 55], ['black_knight', 25, 50], ['dark_wizard', 30, 60], ['moss_giant', 20, 45], ['lesser_demon', 20, 45], ['bog_lurker', 25, 50], ['pirate', 30, 60], ['scorpion', 30, 60], ['frost_wolf', 30, 60], ['ghost', 20, 40], ['ice_troll', 15, 30], ['sand_wraith', 15, 30]] },
};
const taskable = (master) => master.tasks.filter(([t]) => ENEMY_DEFS[t]);
const nameOf = (t, n) => { const d = ENEMY_DEFS[t]; const base = d ? d.name.toLowerCase() : t; return n === 1 ? base : base.endsWith('s') || base.endsWith('x') ? base : base + 's'; };

function setup() {
  if (!SKILL_BY_ID.slayer) { const s = { id: 'slayer', name: 'Slayer', icon: '💀', color: '#8a3a3a' }; SKILLS.push(s); SKILL_BY_ID.slayer = s; }
  defItem('slayer_gem', { name: 'Enchanted gem', value: 0, untradeable: true, quest: false, type: 'misc', icon: { shape: 'rune', color: '#6ae0c8', glyph: 'S' }, examine: 'A gem that tells you how your Slayer task is going.' });
  defItem('slayer_helmet', { name: 'Slayer helmet', value: 0, untradeable: true, type: 'armour', slot: 'head', bonus: { def: 12, atk: 6, str: 6, rng: 6, mag: 6 }, req: { slayer: 10 }, icon: { shape: 'helm', color: '#c03a3a' }, color3d: '#c03a3a', examine: 'A snug helmet for those who hunt monsters for a living.' });
  defItem('slayer_ring', { name: 'Slayer ring', value: 0, untradeable: true, type: 'armour', slot: 'neck', bonus: { atk: 3, str: 3, def: 3 }, icon: { shape: 'amulet', color: '#c8a03a' }, color3d: '#c8a03a', examine: 'Bought with Slayer points. It also tells you how your task is going (Check).' });
}
export function initSlayer() {
  if (initSlayer.done) return; initSlayer.done = true;
  setup();
  Bus.on('partyKill', (type) => { const t = S().task; if (t && t.type === type) { t.left--; G.dirty = true; addXp('slayer', Math.max(3, Math.round((ENEMY_DEFS[type]?.hp || 10) / 2))); if (t.left <= 0) finish(S()); else if (t.left <= 5 || t.left % 10 === 0) log(`Slayer: ${t.left} ${nameOf(type, t.left)} to go (shared kill).`, { color: '#ff9f6a' }); } });
  Bus.on('kill', (type) => {
    const s = S(), t = s.task;
    if (!t || t.type !== type) return;
    const def = ENEMY_DEFS[type];
    addXp('slayer', Math.max(5, def ? def.hp : 10));
    t.left--; G.dirty = true;
    if (t.left <= 0) return finish(s);
    if (t.left <= 5 || t.left % 10 === 0) log(`Slayer: ${t.left} ${nameOf(type, t.left)} to go.`, { color: '#ff9f6a' });
  });
  for (const id of ['slayer_gem', 'slayer_ring']) ITEM_ACTS[id] = [{ label: 'Check', fn: checkTask }];
}

function finish(s) {
  const t = s.task; s.task = null; s.done++; s.streak++;
  let pts = { turael: 10, mazchna: 20 }[t.master] || 10;
  if (diaryDone('frost', 2)) pts += 2;
  if (s.streak % 10 === 0) pts *= 5; else if (s.streak % 5 === 0) pts *= 2;   // like the old game: streak bonuses on the 5th and 10th
  s.points += pts; addXp('slayer', 60 + t.total);
  Audio.questComplete?.(); popText(`Task complete! +${pts} Slayer points`);
  log(`You have completed your Slayer task: ${t.total} ${nameOf(t.type, t.total)}. You earn ${pts} Slayer points (now ${s.points}). Task streak: ${s.streak}.`, { color: '#6fe08a' });
  G.dirty = true;
}
export function checkTask() {
  const t = S().task;
  if (!t) { log('You do not have a Slayer task. Visit a Slayer master (Turael in Lumhaven, Mazchna in Highmarch).', { color: '#ff9f6a' }); return; }
  log(`Your Slayer task: kill ${t.left} more ${nameOf(t.type, t.left)} (of ${t.total}). Master: ${MASTERS[t.master].name}.`, { color: '#ff9f6a' });
}

export function getTask(masterId, combat = combatLevel()) {
  const m = MASTERS[masterId], s = S();
  if (s.task) { checkTask(); return; }
  if (combat < m.minCb) { log(`${m.name}: "You are not strong enough for my tasks yet. Come back at combat level ${m.minCb}."`, { color: '#ff9f6a' }); return; }
  const list = taskable(m).filter(([t]) => (ENEMY_DEFS[t].level || 1) <= combat + 25);
  const [type, lo, hi] = list[Math.floor(Math.random() * list.length)] || m.tasks[0];
  const n = lo + Math.floor(Math.random() * (hi - lo + 1));
  s.task = { type, left: n, total: n, master: masterId }; G.dirty = true;
  log(`${m.name}: "Your task is to kill ${n} ${nameOf(type, n)}. Good hunting."`, { color: '#ff9f6a' });
}
export function cancelTask() {
  const s = S();
  if (!s.task) { log('You have no task to cancel.', { color: '#ff9f6a' }); return; }
  if (s.points < 30) { log('Cancelling a task costs 30 Slayer points. You have ' + s.points + '.', { color: '#ff6060' }); return; }
  s.points -= 30; s.streak = 0; s.task = null; G.dirty = true;
  log('Your task is cancelled for 30 Slayer points. Your streak is reset.', { color: '#ff9f6a' });
}

// ---- rewards shop --------------------------------------------------------------------------------------
const REWARDS = [
  { id: 'slayer_helmet', cost: 400, label: 'Slayer helmet' }, { id: 'slayer_ring', cost: 300, label: 'Slayer ring' }, { id: 'slayer_gem', cost: 0, label: 'Enchanted gem (free)' },
];
export function openSlayerRewards(masterName = 'Slayer master') {
  const build = (body) => {
    const s = S();
    body.innerHTML = `<p class="small">${escapeHtml(masterName)}: "Points are earned by finishing tasks — extra for streaks of 5 and 10."</p>
      <p>Slayer points: <b>${formatNum(s.points)}</b> · Tasks done: <b>${s.done}</b> · Streak: <b>${s.streak}</b> · Slayer level <b>${getLevel('slayer')}</b></p>
      <div class="smith-grid">${REWARDS.map((r) => `<button class="smith-item ${s.points < r.cost ? 'locked' : ''}" data-id="${r.id}" data-cost="${r.cost}"><img src="${getIcon(r.id)}" alt=""><span><span class="si-name">${escapeHtml(r.label)}</span><br><span class="si-req">${r.cost} points</span></span></button>`).join('')}
      <button class="smith-item" data-cancel="1"><span><span class="si-name">Cancel task</span><br><span class="si-req">30 points</span></span></button></div>`;
    body.querySelectorAll('[data-id]').forEach((el) => el.addEventListener('click', () => {
      const id = el.dataset.id, cost = Number(el.dataset.cost);
      if (S().points < cost) { Audio.error(); log(`You need ${cost} Slayer points.`, { color: '#ff6060' }); return; }
      if (!canAdd(id)) { log('Your pack is full.', { color: '#ff6060' }); return; }
      S().points -= cost; addItem(id, 1); Audio.click(); log(`You buy the ${ITEMS[id].name.toLowerCase()} for ${cost} Slayer points.`, { color: '#6fe08a' }); G.dirty = true; build(body);
    }));
    body.querySelector('[data-cancel]').addEventListener('click', () => { cancelTask(); build(body); });
  };
  openModal('Slayer rewards', build, { cls: 'small' });
}

// ---- adventure log: collection log + kill counts ------------------------------------------------------------
export function noteItem(id) {
  const a = (G.ach = G.ach || { done: {}, kills: {}, pets: {}, c99: {} });
  const c = (a.clog = a.clog || {});
  if (c[id]) { c[id]++; return; }
  c[id] = 1;
  const d = ITEMS[id]; if (d && !d.quest && id !== 'coins' && (d.value || 0) >= 300) log(`New entry in your collection log: ${d.name}.`, { color: '#c8a0ff' });
}
// ---- loot tracker (this session) and monster drop tables ----------------------------------------------------
const lootLog = {};
Bus.on('mobLoot', (type, out) => {
  const v = (lootLog[type] = lootLog[type] || { kills: 0, value: 0, items: {} }); v.kills++;
  for (const [id, q] of out) { if (!ITEMS[id]) continue; v.items[id] = (v.items[id] || 0) + q; v.value += (id === 'coins' ? 1 : (ITEMS[id].value || 0)) * q; }
});
Bus.on('showDrops', (type) => {
  const d = ENEMY_DEFS[type]; if (!d) return;
  const rare = (p) => (p >= 0.5 ? 'Common' : p >= 0.1 ? 'Uncommon' : p >= 0.02 ? 'Rare' : 'Very rare');
  const rows = [...(d.drops.always || []).map(([id, a, b]) => [id, b ? `${a}-${b}` : a, 'Always', 1]), ...(d.drops.table || []).map(([id, a, b, p]) => [id, a === b ? a : `${a}-${b}`, `${rare(p)} (1/${Math.max(1, Math.round(1 / p))})`, p])].filter(([id]) => ITEMS[id]);
  const kc = ((G.ach || {}).kills || {})[type] || 0;
  openModal(`Drops: ${d.name}`, (body) => {
    body.innerHTML = `<p class="muted small">Level ${d.level}${kc ? ` · you have defeated ${formatNum(kc)}` : ''}. Every monster can also drop seeds, herbs, talismans and scroll boxes.</p><table class="drop-table">${rows.map(([id, q, r, p]) => `<tr><td><img src="${getIcon(id, 1)}" alt=""> ${escapeHtml(ITEMS[id].name)}</td><td>${q}</td><td style="color:${p >= 0.1 ? '#c8c0b0' : p >= 0.02 ? '#ffd24a' : '#ff9cf0'}">${r}</td></tr>`).join('')}</table>`;
  }, { cls: 'small' });
});
export function openAdventureLog(tab = 'items') {
  const a = (G.ach = G.ach || { done: {}, kills: {}, pets: {}, c99: {} });
  openModal('📖 Adventure log', (body) => {
    const clog = a.clog || {}, got = Object.keys(clog).filter((id) => ITEMS[id]);
    const ALL = Object.keys(ITEMS).filter((id) => ITEMS[id] && !ITEMS[id].quest && (ITEMS[id].value || 0) > 0 && id !== 'coins');
    const kills = Object.entries(a.kills || {}).sort((x, y) => y[1] - x[1]);
    const s = S();
    const tabs = [['items', 'Collection log'], ['pets', 'Pets & outfits'], ['bosses', 'Bosses'], ['loot', 'Loot tracker'], ['kills', 'Kill counts'], ['slayer', 'Slayer']];
    let main = '';
    const chip = (id) => (ITEMS[id] ? `<div class="slot ${clog[id] ? 'filled' : 'clog-miss'}" title="${escapeHtml(ITEMS[id].name)}${clog[id] ? ' — obtained ×' + clog[id] : ' — not found yet'}">${slotHtml(id, 1)}</div>` : '');
    if (tab === 'loot') {
      const L = Object.entries(lootLog).sort((x, y) => y[1].value - x[1].value);
      main = `<div class="muted small" style="margin:4px 0">Everything monsters dropped for you this session (whether you picked it up or not). Total: <b>${formatNum(L.reduce((a, [, v]) => a + v.value, 0))} gp</b>. <button class="btn btn-small" id="loot-reset">Reset</button></div>` + (L.length ? L.map(([t, v]) => `<div class="clog-h">${escapeHtml(ENEMY_DEFS[t]?.name || t)} <span class="muted small">× ${v.kills} · ${formatNum(v.value)} gp</span></div><div class="clog-grid">${Object.entries(v.items).sort((x, y) => (ITEMS[y[0]]?.value || 0) * y[1] - (ITEMS[x[0]]?.value || 0) * x[1]).map(([id, q]) => (ITEMS[id] ? `<div class="slot filled" title="${escapeHtml(ITEMS[id].name)} × ${q}">${slotHtml(id, q)}</div>` : '')).join('')}</div>`).join('') : '<p class="muted">Nothing yet. Go and defeat something!</p>');
    } else if (tab === 'pets') {
      // the skill pets and the skilling outfits: what you have found, what is still out there, and the XP bonus you are getting
      const owns = (id) => !!clog[id] || G.inventory.some((s) => s && s.id === id) || (G.bank || []).some((s) => s && s.id === id) || Object.values(G.equipment || {}).some((e) => e && e.id === id);
      const tile = (id, have, extra = '') => `<div class="slot ${have ? 'filled' : 'clog-miss'}" title="${escapeHtml(ITEMS[id].name)}${have ? '' : ' — not found yet'}${extra}">${slotHtml(id, 1)}</div>`;
      const pets = Object.keys(ITEMS).filter((id) => ITEMS[id].type === 'pet');
      const SK = (k) => k[0].toUpperCase() + k.slice(1);
      const petSkill = (id) => ({ pet_beaver: 'woodcutting', pet_rock_golem: 'mining', pet_heron: 'fishing', pet_chef_rat: 'cooking', pet_rocky: 'thieving', pet_rift: 'runecrafting', pet_owl: 'fletching', pet_tangleroot: 'farming', pet_herbi: 'herblore', pet_fennec: 'hunter', pet_parrot: 'sailing', pet_plank_golem: 'construction' })[id] || '';
      const petsGot = pets.filter((id) => (a.pets || {})[id]);
      main = `<div class="clog-h">Skill pets <span class="muted small">${petsGot.length}/${pets.length}</span></div>
        <div class="muted small" style="margin:2px 0 4px">Every skill has a pet: about a 1 in 3,500 chance per action, or roughly 1 in 400,000 XP. Put a pet in the 🐾 slot of your equipment and it follows you.</div>
        <div class="clog-grid">${pets.map((id) => tile(id, (a.pets || {})[id], petSkill(id) ? ' (' + SK(petSkill(id)) + ')' : '')).join('')}</div>`;
      const sets = {};
      for (const [id, d] of Object.entries(ITEMS)) if (d.xpBoost) (sets[d.xpBoost.skill] = sets[d.xpBoost.skill] || []).push(id);
      main += `<div class="muted small" style="margin:10px 0 4px">Skilling outfits turn up now and then while you train (about 1 in 380 actions). Each piece you wear gives bonus XP in its skill; the full set gives +2.5%.</div>` + Object.entries(sets).map(([sk, ids]) => {
        const have = ids.filter(owns).length, mult = G.xpBonus ? G.xpBonus(sk) : 1;
        return `<div class="clog-h">${escapeHtml(ITEMS[ids[0]].name.split(' ')[0])} outfit <span class="muted small">${SK(sk)} · ${have}/${ids.length}${mult > 1 ? ` · wearing: <b style="color:#ff9cf0">+${((mult - 1) * 100).toFixed(1)}% XP</b>` : ''}</span></div><div class="clog-grid">${ids.map((id) => tile(id, owns(id), ` (+${ITEMS[id].xpBoost.pct}% XP)`)).join('')}</div>`;
      }).join('');
    } else if (tab === 'bosses') {
      const bosses = Object.entries(ENEMY_DEFS).filter(([, d]) => d.boss).sort((x, y) => x[1].level - y[1].level);
      main = `<div class="muted small" style="margin:4px 0">Kill count and the rare drops of every boss. Greyed-out items are not found yet.</div>` + bosses.map(([t, d]) => {
        const uniq = [...new Set((d.drops?.table || []).filter((r) => r[3] <= 0.1 && ITEMS[r[0]]).map((r) => r[0]))];
        return `<div class="clog-h">${escapeHtml(d.name)} <span class="muted small">level ${d.level} · killed <b>${formatNum((a.kills || {})[t] || 0)}</b> · ${uniq.filter((id) => clog[id]).length}/${uniq.length}</span></div><div class="clog-grid">${uniq.map(chip).join('') || '<span class="muted small">No rare drops.</span>'}</div>`;
      }).join('');
    } else if (tab === 'items') {
      // the activities first, like the old game's log, then everything else by kind
      const SOURCES = [
        ['The Sunken Vault (raid)', ['tideblade', 'tidecaller_staff', 'coral_longbow', 'drowned_crown']],
        ['Lantern Siege', ['warden_helm', 'warden_top', 'warden_legs', 'warden_boots']],
        ['Treasure trails', ['trail_boater', 'trail_bandana', 'gilded_helm', 'jester_cap', 'explorer_cape', 'gilded_boots', 'treasure_crown', 'trail_cape']],
        ['Hunter', ['kebbit_fur', 'lizard_skin', 'grey_chinchompa', 'red_chinchompa', 'black_chinchompa']],
        ['Sailing', ['captains_hat', 'sea_chart']],
        ['Events & seasons', ['frog_mask', 'santa_hat', 'snow_globe', 'pumpkin_head', 'bunny_ears', 'sun_hat']],
        ['Diaries', Object.keys(ITEMS).filter((id) => /_cape_[123]$/.test(id))],
      ];
      const shown = new Set(SOURCES.flatMap((x) => x[1]));
      main = SOURCES.map(([name, ids]) => { const ok = ids.filter((id) => ITEMS[id]); return ok.length ? `<div class="clog-h">${name} <span class="muted small">${ok.filter((id) => clog[id]).length}/${ok.length}</span></div><div class="clog-grid">${ok.map(chip).join('')}</div>` : ''; }).join('');
      const groups = [['Weapons', (d) => d.type === 'weapon'], ['Armour', (d) => d.type === 'armour'], ['Skilling', (d) => ['logs', 'ore', 'bar', 'fish', 'food'].includes(d.type) || /_logs$|_ore$|_bar$|^raw_/.test(d.id || '')], ['Runes & ammo', (d) => d.type === 'rune' || d.type === 'ammo'], ['Other', () => true]];
      const taken = new Set();
      main = `<div class="muted small" style="margin:4px 0">${got.length} / ${ALL.length} items found in all</div>` + main + groups.map(([name, f]) => {
        const ids = ALL.filter((id) => !taken.has(id) && !shown.has(id) && f({ ...ITEMS[id], id })); ids.forEach((id) => taken.add(id));
        if (!ids.length) return '';
        const have = ids.filter((id) => clog[id]).length;
        return `<div class="clog-h">${name} <span class="muted small">${have}/${ids.length}</span></div><div class="clog-grid">${ids.map((id) => `<div class="slot ${clog[id] ? 'filled' : 'clog-miss'}" title="${escapeHtml(ITEMS[id].name)}${clog[id] ? ' — obtained ×' + clog[id] : ' — not found yet'}">${slotHtml(id, 1)}</div>`).join('')}</div>`;
      }).join('');
    } else if (tab === 'kills') {
      main = kills.length ? `<div class="ach-list">${kills.map(([t, n]) => `<div class="ach-row"><span class="ach-mark">⚔</span><span class="ach-name">${escapeHtml(ENEMY_DEFS[t] ? ENEMY_DEFS[t].name : t)}</span><span class="muted">${formatNum(n)}</span></div>`).join('')}</div>` : '<p class="muted">You have not defeated anything yet.</p>';
    } else {
      main = `<p>Slayer level <b>${getLevel('slayer')}</b> · points <b>${formatNum(s.points)}</b> · tasks done <b>${s.done}</b> · streak <b>${s.streak}</b></p>
        <p>${s.task ? `Current task: <b>${s.task.left}</b> × ${escapeHtml(nameOf(s.task.type, s.task.left))} left (of ${s.task.total}) — from ${MASTERS[s.task.master].name}.` : 'No task right now. Turael (Lumhaven) and Mazchna (Highmarch, combat 25+) hand them out.'}</p>`;
    }
    body.innerHTML = `<div class="ach-tabs">${tabs.map(([k, n]) => `<button class="btn btn-small ${k === tab ? 'on' : ''}" data-t="${k}">${n}</button>`).join('')}</div>${main}`;
    body.querySelectorAll('[data-t]').forEach((b) => b.addEventListener('click', () => { closeModal(); openAdventureLog(b.dataset.t); }));
    body.querySelector('#loot-reset')?.addEventListener('click', () => { for (const k of Object.keys(lootLog)) delete lootLog[k]; closeModal(); openAdventureLog('loot'); });
  }, { cls: 'wide' });
}
