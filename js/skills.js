// ============================================================================
// PureScape — skills.js
// Authentic OSRS experience curve (levels 1–99), 12 skills, combat level,
// XP drops, level-up announcements and the Skills tab.
// ============================================================================
import { G, CONFIG, Bus, $, log, formatNum, clamp } from './config.js';
import { Audio } from './audio.js';

export const SKILLS = [
  { id: 'attack', name: 'Attack', icon: '⚔️', color: '#c94b3a' },
  { id: 'hitpoints', name: 'Hitpoints', icon: '❤️', color: '#d33' },
  { id: 'mining', name: 'Mining', icon: '⛏️', color: '#8a7c6a' },
  { id: 'strength', name: 'Strength', icon: '💪', color: '#2f9b4a' },
  { id: 'prayer', name: 'Prayer', icon: '🙏', color: '#e8e0a8' },
  { id: 'smithing', name: 'Smithing', icon: '🔨', color: '#7c7c88' },
  { id: 'defence', name: 'Defence', icon: '🛡️', color: '#5a78c8' },
  { id: 'magic', name: 'Magic', icon: '🔮', color: '#6a5acd' },
  { id: 'fishing', name: 'Fishing', icon: '🎣', color: '#4a9ad0' },
  { id: 'ranged', name: 'Ranged', icon: '🏹', color: '#4f7a2a' },
  { id: 'woodcutting', name: 'Woodcutting', icon: '🪓', color: '#7a5a2a' },
  { id: 'cooking', name: 'Cooking', icon: '🍳', color: '#a0522d' },
  { id: 'firemaking', name: 'Firemaking', icon: '🔥', color: '#e8701a' },
  { id: 'thieving', name: 'Thieving', icon: '🗝️', color: '#7a5aa0' },
];
export const SKILL_BY_ID = Object.fromEntries(SKILLS.map((s) => [s.id, s]));
export const MAX_XP = 200_000_000;

// XP_TABLE[L] = total XP required to reach level L (OSRS formula)
export const XP_TABLE = (() => {
  const t = [0, 0];
  let points = 0;
  for (let lvl = 1; lvl < 99; lvl++) {
    points += Math.floor(lvl + 300 * Math.pow(2, lvl / 7));
    t[lvl + 1] = Math.floor(points / 4);
  }
  return t;
})();

export function xpForLevel(level) {
  return XP_TABLE[clamp(level, 1, 99)];
}
export function levelForXp(xp) {
  let lo = 1, hi = 99;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (XP_TABLE[mid] <= xp) lo = mid; else hi = mid - 1;
  }
  return lo;
}

export function initSkills(saved) {
  G.skills = {};
  for (const s of SKILLS) {
    let xp = saved && typeof saved[s.id] === 'number' ? saved[s.id] : 0;
    if (s.id === 'hitpoints') xp = Math.max(xp, XP_TABLE[10]);
    xp = clamp(xp, 0, MAX_XP);
    G.skills[s.id] = { xp, level: levelForXp(xp) };
  }
}

export function applyClassStart(cls) {
  // Like a fresh RuneScape account: every skill starts at level 1 (0 XP); only the starting gear differs by class.
  const boosts = {};
  for (const [id, lvl] of Object.entries(boosts)) {
    G.skills[id].xp = XP_TABLE[lvl];
    G.skills[id].level = lvl;
  }
}

export const getLevel = (id) => G.skills[id]?.level || 1;
/** Temporary boosts from potions (they wear off a level a minute). */
export const boostOf = (id) => (G.boosts && G.boosts[id]) || 0;
export const boostedLevel = (id) => (G.skills[id]?.level || 1) + boostOf(id);
export const getXp = (id) => G.skills[id]?.xp || 0;

export function combatLevelFrom(lv) {
  const base = 0.25 * (lv.defence + lv.hitpoints + Math.floor(lv.prayer / 2));
  const melee = 0.325 * (lv.attack + lv.strength);
  const range = 0.325 * Math.floor(lv.ranged * 1.5);
  const mage = 0.325 * Math.floor(lv.magic * 1.5);
  return Math.floor(base + Math.max(melee, range, mage));
}
export function combatLevel() {
  const lv = {};
  for (const s of SKILLS) lv[s.id] = getLevel(s.id);
  return combatLevelFrom(lv);
}
export function totalLevel() {
  return SKILLS.reduce((a, s) => a + getLevel(s.id), 0);
}
export function totalXp() {
  return SKILLS.reduce((a, s) => a + getXp(s.id), 0);
}
export function levelsSnapshot() {
  const o = {};
  for (const s of SKILLS) o[s.id] = getLevel(s.id);
  return o;
}

/**
 * Add XP to a skill. `amount` is base (OSRS) XP; the character's XP rate is applied (1x = OSRS).
 */
export function addXp(id, amount, opts = {}) {
  const sk = G.skills[id];
  if (!sk || amount <= 0) return;
  const gained = opts.raw ? amount : amount * (G.xpRate || 1) * (G.xpBonus ? G.xpBonus(id) : 1);   // (xpBonus: skilling outfits)
  const before = sk.level;
  sk.xp = Math.min(MAX_XP, sk.xp + gained);
  sk.level = levelForXp(sk.xp);
  G.dirty = true;
  showXpDrop(id, gained);
  Bus.emit('xp', id, gained);
  if (sk.level > before) {
    onLevelUp(id, before, sk.level);
  }
  if (activeTabIsSkills()) renderSkillsTab();
}

function onLevelUp(id, from, to) {
  const s = SKILL_BY_ID[id];
  const prevCb = G._lastCombat || combatLevel();
  Audio.levelUp();
  log(`Congratulations, you've just advanced ${to - from > 1 ? (to - from) + ' ' + s.name + ' levels' : 'a ' + s.name + ' level'}. Your ${s.name} level is now ${to}.`, { color: '#ffef5e' });
  showLevelDialog(s, to, to - from);
  if (G.fx && G.player) G.fx.levelUp(G.player.pos);
  // levelling up never interrupts what you are doing: you keep chopping, mining, fishing...
  if (id === 'hitpoints' && G.player) {
    G.player.maxHp = to;
    G.player.hp = Math.min(G.player.maxHp, G.player.hp + (to - from));
  }
  if (id === 'prayer' && G.player) G.player.prayer = Math.min(to, G.player.prayer + (to - from));
  const cb = combatLevel();
  if (cb > prevCb) log(`Congratulations, your Combat level is now ${cb}.`, { color: '#ffb84d' });
  G._lastCombat = cb;
  const tot = totalLevel();
  if (Math.floor(tot / 50) > Math.floor((tot - (to - from)) / 50)) log(`You have reached a total level of ${tot}!`, { color: '#ffd24a' });
  if (to === 99) {
    log(`Well done! You have reached the highest possible level in ${s.name}.`, { color: '#ff9cf0' });
    Bus.emit('skill99', id);
  }
  Bus.emit('levelup', id, to);
}

// OSRS-style level-up box over the chat
const lvQueue = [];
let lvTimer = 0;
function showLevelDialog(skill, level, gained) {
  if (G.settings.levelDialog === false) return;
  lvQueue.push({ skill, level, gained });
  if (lvQueue.length === 1) nextLevelDialog();
}
function nextLevelDialog() {
  let box = $('lvl-dialog');
  if (!box) { box = document.createElement('div'); box.id = 'lvl-dialog'; box.className = 'stone'; document.getElementById('hud').appendChild(box); }
  const q = lvQueue[0];
  if (!q) { box.classList.add('hidden'); return; }
  box.innerHTML = `<div class="lvd-icon">${q.skill.icon}</div><div class="lvd-body"><div class="lvd-title">Congratulations, you just advanced ${q.gained > 1 ? q.gained + ' ' + q.skill.name + ' levels' : 'a ' + q.skill.name + ' level'}.</div><div class="lvd-sub">Your ${q.skill.name} level is now ${q.level}.</div><button class="lvd-cont">Click here to continue</button></div>`;
  box.classList.remove('hidden');
  const done = () => { clearTimeout(lvTimer); lvQueue.shift(); nextLevelDialog(); };
  box.querySelector('.lvd-cont').onclick = done;
  clearTimeout(lvTimer);
  lvTimer = setTimeout(done, 7000);
}

// ---------------------------------------------------------------------------
// XP drops & level banner
// ---------------------------------------------------------------------------
let xpDropOffset = 0;
function showXpDrop(id, amount) {
  const box = $('xp-drops');
  if (!box || G.settings.xpDrops === false) { updateXpTracker(); return; }
  const el = document.createElement('div');
  el.className = 'xp-drop';
  const shown = amount >= 10 ? Math.round(amount) : Math.round(amount * 10) / 10;
  el.innerHTML = `<span class="xp-icon">${SKILL_BY_ID[id].icon}</span>+${formatNum(shown)}`;
  el.style.animationDelay = `${xpDropOffset * 0.12}s`;
  xpDropOffset = (xpDropOffset + 1) % 4;
  box.appendChild(el);
  setTimeout(() => el.remove(), 2400);
  updateXpTracker();
}

export function updateXpTracker() {
  const el = $('xp-tracker');
  if (el) el.textContent = `XP: ${formatNum(totalXp())}`;
}

let bannerTimer = 0;
function showLevelBanner(skill, level) {
  const b = $('levelup-banner');
  if (!b) return;
  b.innerHTML = `<div class="lv-icon">${skill.icon}</div><div><div class="lv-title">Level Up!</div><div class="lv-sub">${skill.name} is now level <b>${level}</b></div></div>`;
  b.classList.remove('hidden', 'show');
  void b.offsetWidth;
  b.classList.add('show');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => b.classList.add('hidden'), 3600);
}

// ---------------------------------------------------------------------------
// Skills tab
// ---------------------------------------------------------------------------
let selectedSkill = null;
function activeTabIsSkills() {
  return document.getElementById('panel-skills')?.classList.contains('active');
}

export function renderSkillsTab() {
  const panel = $('panel-skills');
  if (!panel) return;
  const p = G.player;
  let html = '<div class="skills-grid">';
  for (const s of SKILLS) {
    const sk = G.skills[s.id];
    const lvl = sk.level;
    let cur = lvl;
    if (s.id === 'hitpoints' && p) cur = Math.ceil(p.hp);
    if (s.id === 'prayer' && p) cur = Math.ceil(p.prayer);
    else if (s.id !== 'hitpoints' && boostOf(s.id)) cur = lvl + boostOf(s.id);
    const lo = xpForLevel(lvl);
    const hi = lvl >= 99 ? lo : xpForLevel(lvl + 1);
    const pct = lvl >= 99 ? 100 : ((sk.xp - lo) / (hi - lo)) * 100;
    html += `<button class="skill-cell${selectedSkill === s.id ? ' sel' : ''}" data-skill="${s.id}" title="${s.name}">
      <span class="sk-icon">${s.icon}</span>
      <span class="sk-lv"><span class="sk-cur"${cur > lvl ? ' style="color:#6fe08a"' : ''}>${cur}</span><span class="sk-slash">/</span><span class="sk-max">${lvl}</span></span>
      <span class="sk-bar"><span style="width:${pct.toFixed(1)}%;background:${s.color}"></span></span>
    </button>`;
  }
  html += '</div>';
  html += `<div class="skills-total"><span>Total level: <b>${totalLevel()}</b></span><span>Combat: <b>${combatLevel()}</b></span></div>`;
  html += '<button class="btn hs-open" style="width:100%;margin:2px 0 6px">🏆 Hiscores</button>';
  if (selectedSkill) {
    const s = SKILL_BY_ID[selectedSkill];
    const sk = G.skills[selectedSkill];
    const next = sk.level >= 99 ? null : xpForLevel(sk.level + 1);
    html += `<div class="skill-detail">
      <div class="sd-title">${s.icon} ${s.name} — Level ${sk.level}</div>
      <div>XP: <b>${formatNum(sk.xp)}</b></div>
      ${next ? `<div>Next level at: <b>${formatNum(next)}</b></div><div>Remaining: <b>${formatNum(next - sk.xp)}</b></div>` : '<div>Maximum level reached!</div>'}
      <div class="sd-hint">${skillHint(selectedSkill)}</div>
      <div class="sd-hint">Click a skill to open its guide.</div>
    </div>`;
  } else {
    html += '<div class="skill-detail muted">Hover or tap a skill to see XP details.</div>';
  }
  panel.innerHTML = html;
  panel.querySelector('.hs-open')?.addEventListener('click', () => { Audio.click(); import('./hiscores.js').then((m) => m.openHiscores()); });
  panel.querySelectorAll('.skill-cell').forEach((b) => {
    const id = b.dataset.skill;
    b.addEventListener('click', () => { selectedSkill = id; renderSkillsTab(); Audio.click(); openSkillGuide(id); });
    b.addEventListener('mouseenter', () => {
      if (G.isTouch) return;
      if (selectedSkill !== id) { selectedSkill = id; renderSkillsTab(); }
    });
  });
}

function skillHint(id) {
  return {
    fletching: 'Use a knife on logs to make arrow shafts and bows, then add a bow string. Shortbow (5), Oak (20), Willow (35), Maple (50), Yew longbow (65).',
    crafting: 'Tan cowhides into leather (Needle + thread), then make boots (7), cowls (9), bodies (14) and chaps (18).',
    runecrafting: 'Wizard Orrin at the Runecrafting Circle teleports you to the Rune Essence Mine. Carry an altar\'s talisman (or wear its tiara) and craft the essence into runes there. Higher levels make more runes per essence.',
    slayer: 'Visit a Slayer master (Turael in Lumhaven, Mazchna in Highmarch) for a monster-hunting task. Every kill gives Slayer XP; finishing a task gives Slayer points to spend on rewards.',
    hunter: 'Lay bird snares and box traps in the hunting grounds (fields, woods, swamp, desert, Frostlands). Huntsman Rowan by Lumhaven\'s fields sells traps.',
    construction: 'Build your own house: rooms for coins, furniture from planks. Useful rooms: kitchen, workshop (bank chest!), chapel altar, portal chamber, restoration pools. House portal west of Lumhaven.',
    herblore: 'Mix herbs with vials of water and a second ingredient to make potions that boost your stats, restore prayer or heal. Apothecaries sell the ingredients.',
    sailing: 'Sail your own ship between the ports of the Sapphire Sea. Trim the sails, patch leaks and salvage wreckage on the way.',
    farming: 'Grow crops and herbs in the farming plots (Lumhaven, Highmarch, Qadir). They grow in real time, even offline, and never die.',
    agility: 'Run the obstacle course for XP and a lap bonus. The experience grows with your Agility level (at level 50 a lap is worth 6 times as much as at level 1), and Graceful gives 10% more.',
    attack: 'Increases melee accuracy. Unlocks Iron (1), Steel (5), Mithril (20), Adamant (30) and Rune (40) weapons.',
    strength: 'Increases your melee max hit.',
    defence: 'Improves evasion. Unlocks Steel (5), Mithril (20), Adamant (30) and Rune (40) armour.',
    hitpoints: 'Your life total (10 HP per level). Regenerates 1 HP every 6 seconds.',
    ranged: 'Bows and arrows. Oak (5), Willow (20), Maple (30) shortbows and the Yew longbow (40).',
    magic: 'Elemental Strike & Bolt spells. Needs runes; elemental staves supply their rune.',
    prayer: 'Bury bones for XP. Prayers drain points; recharge them at the chapel altar.',
    woodcutting: 'Trees: Regular (1), Oak (15), Willow (30), Maple (45), Yew (60).',
    mining: 'Rocks: Copper/Tin (1), Iron (15), Coal (30), Gold (40), Mithril (55), Adamant (70).',
    smithing: 'Smelt bars at the furnace and forge equipment at the anvil.',
    fishing: 'Net shrimp (1), bait trout (20), salmon (30), cage lobster (40), harpoon swordfish (50).',
    cooking: 'Cook on fires or ranges. Ranges burn less food. Burning stops at higher levels.',
    firemaking: 'Use a tinderbox to light logs: Logs (1), Oak (15), Willow (30), Maple (45), Yew (60), Elder (75). Cook on your own fires!',
    thieving: 'Pickpocket townsfolk: Farmers (1), Citizens (10), Fishers & sailors (25), Guards (40), Merchants (55), Lords (70). Failing stuns you.',
  }[id] || '';
}

// ---------------------------------------------------------------------------
// Skill guides (what every level unlocks)
// ---------------------------------------------------------------------------
let guideSource = null;
/** main.js registers a function returning [[level, text], ...] for a skill id. */
export function setGuideSource(fn) { guideSource = fn; }
export function openSkillGuide(id) {
  const s = SKILL_BY_ID[id];
  const sk = G.skills[id];
  const next = sk.level >= 99 ? null : xpForLevel(sk.level + 1);
  const lo = xpForLevel(sk.level);
  const pct = next ? ((sk.xp - lo) / (next - lo)) * 100 : 100;
  const rows = (guideSource ? guideSource(id) : []).sort((a, b) => a[0] - b[0]);
  import('./inventory.js').then(({ openModal }) => openModal(`${s.icon} ${s.name} Guide`, (body) => {
    body.innerHTML = `<div class="sg-head"><b>Level ${sk.level}</b> · ${formatNum(sk.xp)} XP${next ? ` · ${formatNum(next - sk.xp)} to level ${sk.level + 1}` : ' · Max level!'}</div>
      <div class="sk-bar sg-bar"><span style="width:${pct.toFixed(1)}%;background:${s.color}"></span></div>
      ${rows.length ? '' : `<div class="sg-row">${skillHint(id)}</div>`}<div class="sg-list">${rows.map(([lv, txt]) => `<div class="sg-row ${sk.level >= lv ? 'ok' : ''}"><span class="sg-lv">${lv}</span><span>${txt}</span></div>`).join('')}</div>`;
  }, { cls: 'small' }));
}
