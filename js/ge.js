// ============================================================================
// PureScape — ge.js
// The Grand Exchange: 8 offer slots. Place buy / sell offers on any tradeable
// item; the (simulated) market fills them over time at the day's guide price.
// Offers keep filling while you are away.
// ============================================================================
import { G, Bus, log, escapeHtml, formatNum, $ } from './config.js';
import { Audio } from './audio.js';
import { setPriceFloor } from './inventory.js';
import { FLETCH, CRAFT } from './skills2.js';
import { BAR_DEFS, SMITH_RECIPES } from './gathering.js';
import { herbloreRecipes } from './herblore.js';
import { ITEMS, SHOPS, openModal, closeModal, refreshModal, addItem, removeItem, countItem, slotHtml, freeSlots } from './inventory.js';

export const GE_SLOTS = 8;
const TAX = 0.02;

const hash = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
export const tradeable = (id) => { const d = ITEMS[id]; return !!d && !d.untradeable && !d.quest && d.type !== 'currency' && id !== 'coins' && (d.value || 0) > 0; };
/** Market: every item's guide price drifts a little each day (the same for every player), like the real Grand Exchange.
 *  Prices are a smooth random walk of the item's base value, within about ±12%, so cheap days and dear days come and go. */
const DAY = 86400000;
const dayNow = () => Math.floor(Date.now() / DAY);
const noise = (id, k) => (hash(id + ':' + k) % 2001) / 1000 - 1;                   // -1..1, fixed for an item and a point in time
function priceOn(id, day) {
  const base = Math.max(1, ITEMS[id].value || 1) * (0.97 + (hash(id) % 7) / 100);
  const t = day / 2.2, k = Math.floor(t), f = t - k, sm = f * f * (3 - 2 * f);       // value noise: a new target every ~2 days, blended smoothly
  const wave = noise(id, k) * (1 - sm) + noise(id, k + 1) * sm;
  const amp = base < 20 ? 0.05 : 0.12;                                               // cheap things barely move
  let p = Math.max(1, Math.round(base * (1 + wave * amp)));
  const cap = shopCap(id); if (cap && p > cap) p = cap;                              // never more than a shop sells it for: no buy-from-shop, sell-on-the-Exchange loops
  return p;
}
let capMap = null;
function shopCap(id) {
  if (!capMap) { capMap = new Map(); for (const sh of Object.values(SHOPS)) for (const sid of sh.stock || []) if (ITEMS[sid]) { const c = Math.max(1, Math.floor(ITEMS[sid].value * (sh.sellRate || 1) * 0.97)); capMap.set(sid, Math.min(capMap.get(sid) ?? 1e12, c)); } }
  return capMap.get(id) || 0;
}
export function guide(id) { return priceOn(id, dayNow()); }
export const history = (id, days = 14) => Array.from({ length: days }, (_, i) => priceOn(id, dayNow() - (days - 1 - i)));
export function trend(id) { const h = history(id, 8), a = h[0], b = h[h.length - 1]; const pc = ((b - a) / Math.max(1, a)) * 100; return { pc, arrow: pc > 1 ? '▲' : pc < -1 ? '▼' : '▬', cls: pc > 1 ? 'ge-up' : pc < -1 ? 'ge-down' : 'ge-flat' }; }
const sparkline = (id) => {
  const h = history(id, 14), lo = Math.min(...h), hi = Math.max(...h), r = Math.max(1, hi - lo), W = 180, H = 44;
  const pts = h.map((v, i) => `${((i / (h.length - 1)) * W).toFixed(1)},${(H - 4 - ((v - lo) / r) * (H - 8)).toFixed(1)}`).join(' ');
  return `<svg class="ge-spark" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><polyline points="${pts}" fill="none" stroke="#7fe0ff" stroke-width="2"/><circle cx="${W}" cy="${(H - 4 - ((h[h.length - 1] - lo) / r) * (H - 8)).toFixed(1)}" r="3" fill="#ffd24a"/></svg>`;
};
/** Buy limit like the old game: cheap goods in big numbers, rare ones a few at a time, refreshed every 4 hours. */
export const buyLimit = (id) => { const v = ITEMS[id].value || 1; return v < 20 ? 10000 : v < 200 ? 2000 : v < 2000 ? 500 : v < 20000 ? 100 : v < 200000 ? 25 : 8; };
const limits = () => ((G.ach = G.ach || {}).geLim = G.ach.geLim || {});
function limitLeft(id) {
  const L = limits()[id], now = Date.now();
  if (!L || now - L.t0 > 4 * 3600 * 1000) return buyLimit(id);
  return Math.max(0, buyLimit(id) - L.n);
}
function useLimit(id, n) { const L = limits(), now = Date.now(); if (!L[id] || now - L[id].t0 > 4 * 3600 * 1000) L[id] = { n: 0, t0: now }; L[id].n += n; }
const limitReset = (id) => { const L = limits()[id]; if (!L) return ''; const m = Math.max(0, Math.ceil((L.t0 + 4 * 3600 * 1000 - Date.now()) / 60000)); return m ? ` (resets in ${Math.floor(m / 60)}h ${m % 60}m)` : ''; };
const offers = () => (G.geOffers = G.geOffers && G.geOffers.length === GE_SLOTS ? G.geOffers : Array.from({ length: GE_SLOTS }, () => null));
const isStack = (id) => !!ITEMS[id].stack;

// ---- simulation --------------------------------------------------------------
/** How many of an offer have filled so far. */
function filledOf(o, now = Date.now()) {
  if (o.cancelled) return o.filled;
  const g = guide(o.id);
  const f = o.type === 'buy' ? (o.price >= g ? 1 : o.price >= g * 0.95 ? 0.25 : 0) : (o.price <= g ? 1 : o.price <= g * 1.05 ? 0.25 : 0);
  const T = Math.min(150, 12 + o.qty * 0.6);                    // seconds for the full amount at full speed
  return Math.min(o.qty, Math.max(o.filled || 0, Math.floor(o.qty * ((now - o.t0) / 1000) * f / T)));
}
const unitBuy = (o) => Math.min(o.price, guide(o.id));
function pending(o) {
  const filled = filledOf(o);
  if (o.type === 'buy') {
    const refund = filled * (o.price - unitBuy(o)) + (o.extraRefund || 0) - (o.refunded || 0);
    return { items: filled - (o.taken || 0), coins: Math.max(0, Math.floor(refund)), filled };
  }
  const earned = Math.floor(filled * guide(o.id) * (1 - TAX)) - (o.paid || 0);
  return { items: o.returnItems ? o.returnItems - (o.taken || 0) : 0, coins: Math.max(0, earned), filled };
}
const complete = (o) => filledOf(o) >= o.qty || o.cancelled;
function done(o) { const p = pending(o); return complete(o) && p.items <= 0 && p.coins <= 0; }

function collect(i) {
  const o = offers()[i];
  if (!o) return;
  const p = pending(o);
  let got = false;
  if (p.items > 0) {
    const n = isStack(o.id) ? p.items : Math.min(p.items, freeSlots());
    const a = n > 0 ? addItem(o.id, n) : 0;
    if (a > 0) { o.taken = (o.taken || 0) + a; got = true; } else log('Your backpack is full.', { color: '#ff9f6a' });
  }
  if (p.coins > 0) {
    if (addItem('coins', p.coins) > 0) { if (o.type === 'buy') o.refunded = (o.refunded || 0) + p.coins; else o.paid = (o.paid || 0) + p.coins; got = true; }
    else log('Your backpack is full.', { color: '#ff9f6a' });
  }
  if (got) { Audio.click(); G.dirty = true; }
  if (done(o)) offers()[i] = null;
}
function abort(i) {
  const o = offers()[i];
  if (!o || complete(o)) return;
  const f = filledOf(o), left = o.qty - f;
  o.filled = f;
  if (o.type === 'buy') o.extraRefund = (o.extraRefund || 0) + left * o.price;
  else o.returnItems = left + (o.taken || 0) * 0 + 0 + (o.returnedBase || 0);
  if (o.type === 'sell') o.returnItems = left;
  o.cancelled = true; o.qty = f;
  G.dirty = true;
  log('Grand Exchange: offer cancelled. Collect your items and coins.', { color: '#ffd24a' });
}

// ---- notifications ---------------------------------------------------------------
let timer = 0;
function check() {
  if (!G.player || !G.geOffers) return;
  let any = false;
  offers().forEach((o) => {
    if (!o || o.notified || o.cancelled) return;
    if (filledOf(o) >= o.qty) {
      o.notified = true; any = true;
      log(`Grand Exchange: your offer to ${o.type} ${o.qty} x ${ITEMS[o.id].name} has completed. Collect it at the Grand Exchange.`, { color: '#6fe08a' });
    }
  });
  if (any) { Audio.questComplete?.(); G.dirty = true; if (modalOpen) refreshModal(); }
}

// ---- UI ----------------------------------------------------------------------------
let modalOpen = false;
let ui = { view: 'main', slot: 0, id: null, qty: 1, price: 1, search: '' };

export function openGE() {
  if (G.profile.mode === 'ironman' || G.profile.mode === 'group') { log('As an Ironman you cannot use the Grand Exchange. You stand alone (or with your group)!', { color: '#ff9f6a' }); return; }
  ui = { view: 'main', slot: 0, id: null, qty: 1, price: 1, search: '' };
  modalOpen = true;
  Audio.click();
  openModal('Grand Exchange', render, { type: 'ge', cls: 'wide', onClose: () => { modalOpen = false; } });
}
const nm = (id) => escapeHtml(ITEMS[id].name);
const kbd = (el) => el.addEventListener('keydown', (e) => e.stopPropagation());

function render(body) {
  if (ui.view === 'main') return renderMain(body);
  if (ui.view === 'pick-buy') return renderPickBuy(body);
  if (ui.view === 'pick-sell') return renderPickSell(body);
  return renderOffer(body);
}
function renderMain(body) {
  const list = offers();
  body.innerHTML = `<div class="ge-top"><span>Offers fill over time, even while you're away.</span> <button class="btn btn-small" id="ge-all">Collect all</button></div>
  <div class="ge-grid">${list.map((o, i) => {
    if (!o) return `<div class="ge-slot"><div class="ge-empty">Empty</div><div class="ge-btns"><button class="btn btn-small" data-buy="${i}">Buy</button><button class="btn btn-small" data-sell="${i}">Sell</button></div></div>`;
    const p = pending(o), fin = complete(o), pct = o.qty ? Math.round(p.filled / o.qty * 100) : 100;
    return `<div class="ge-slot ${fin ? 'ge-done' : ''}"><div class="ge-item"><div class="slot filled">${slotHtml(o.id, Math.max(1, o.qty))}</div><div><b>${o.cancelled ? 'Cancelled' : o.type === 'buy' ? 'Buying' : 'Selling'}</b> ${nm(o.id)}<br><span class="muted small">${formatNum(o.qty)} @ ${formatNum(o.price)} gp</span></div></div>
      <div class="ge-bar"><span style="width:${pct}%"></span></div><div class="muted small">${formatNum(p.filled)} / ${formatNum(o.qty)}${p.items > 0 || p.coins > 0 ? ` · ready: ${p.items > 0 ? formatNum(p.items) + ' item' + (p.items > 1 ? 's' : '') : ''}${p.items > 0 && p.coins > 0 ? ' + ' : ''}${p.coins > 0 ? formatNum(p.coins) + ' gp' : ''}` : ''}</div>
      <div class="ge-btns"><button class="btn btn-small" data-col="${i}" ${p.items > 0 || p.coins > 0 ? '' : 'disabled'}>Collect</button>${fin ? '' : `<button class="btn btn-small" data-abort="${i}">Abort</button>`}</div></div>`;
  }).join('')}</div>`;
  body.querySelectorAll('[data-buy]').forEach((b) => b.addEventListener('click', () => { ui = { ...ui, view: 'pick-buy', slot: +b.dataset.buy, search: '' }; refreshModal(); }));
  body.querySelectorAll('[data-sell]').forEach((b) => b.addEventListener('click', () => { ui = { ...ui, view: 'pick-sell', slot: +b.dataset.sell }; refreshModal(); }));
  body.querySelectorAll('[data-col]').forEach((b) => b.addEventListener('click', () => { collect(+b.dataset.col); refreshModal(); }));
  body.querySelectorAll('[data-abort]').forEach((b) => b.addEventListener('click', () => { abort(+b.dataset.abort); refreshModal(); }));
  body.querySelector('#ge-all').onclick = () => { for (let i = 0; i < GE_SLOTS; i++) collect(i); refreshModal(); };
}
function renderPickBuy(body) {
  const q = ui.search.toLowerCase();
  const ids = Object.keys(ITEMS).filter((id) => tradeable(id) && (!q || ITEMS[id].name.toLowerCase().includes(q))).sort((a, b) => ITEMS[a].name.localeCompare(ITEMS[b].name)).slice(0, 60);
  body.innerHTML = `<div class="ge-top"><button class="btn btn-small" id="ge-back">← Back</button><input class="bank-search" id="ge-search" placeholder="Search an item to buy..." value="${escapeHtml(ui.search)}"></div>
    <div class="ge-list">${ids.map((id) => `<button class="ge-row" data-id="${id}"><div class="slot filled">${slotHtml(id, 1)}</div><span>${nm(id)}</span><span class="muted">${formatNum(guide(id))} gp <b class="${trend(id).cls}">${trend(id).arrow}</b></span></button>`).join('') || '<div class="muted" style="padding:10px">No items match.</div>'}</div>`;
  const s = body.querySelector('#ge-search');
  kbd(s);
  s.addEventListener('input', () => { ui.search = s.value; const pos = s.selectionStart; refreshModal(); const s2 = document.getElementById('ge-search'); if (s2) { s2.focus(); s2.setSelectionRange(pos, pos); } });
  body.querySelector('#ge-back').onclick = () => { ui.view = 'main'; refreshModal(); };
  body.querySelectorAll('.ge-row').forEach((b) => b.addEventListener('click', () => { const id = b.dataset.id; ui = { ...ui, view: 'offer', type: 'buy', id, qty: 1, price: guide(id) }; refreshModal(); }));
  setTimeout(() => s.focus(), 30);
}
function renderPickSell(body) {
  const seen = new Map();
  for (const s of G.inventory) if (s && tradeable(s.id)) seen.set(s.id, (seen.get(s.id) || 0) + s.qty);
  body.innerHTML = `<div class="ge-top"><button class="btn btn-small" id="ge-back">← Back</button><span>Choose an item from your backpack to sell</span></div>
    <div class="ge-list">${[...seen].map(([id, n]) => `<button class="ge-row" data-id="${id}"><div class="slot filled">${slotHtml(id, n)}</div><span>${nm(id)}</span><span class="muted">${formatNum(guide(id))} gp <b class="${trend(id).cls}">${trend(id).arrow}</b></span></button>`).join('') || '<div class="muted" style="padding:10px">You have nothing the Exchange will take.</div>'}</div>`;
  body.querySelector('#ge-back').onclick = () => { ui.view = 'main'; refreshModal(); };
  body.querySelectorAll('.ge-row').forEach((b) => b.addEventListener('click', () => { const id = b.dataset.id; ui = { ...ui, view: 'offer', type: 'sell', id, qty: seen.get(id), price: guide(id) }; refreshModal(); }));
}
function renderOffer(body) {
  const id = ui.id, g = guide(id), buy = ui.type === 'buy', have = buy ? countItem('coins') : countItem(id);
  body.innerHTML = `<div class="ge-top"><button class="btn btn-small" id="ge-back">← Back</button><b>${buy ? 'Buy' : 'Sell'} ${nm(id)}</b></div>
    <div class="ge-market"><div>${sparkline(id)}<div class="muted small">14-day price</div></div><div class="small">Guide price <b>${formatNum(g)} gp</b> <b class="${trend(id).cls}">${trend(id).arrow} ${trend(id).pc >= 0 ? '+' : ''}${trend(id).pc.toFixed(1)}%</b> this week<br>Range: ${formatNum(Math.min(...history(id)))}–${formatNum(Math.max(...history(id)))} gp${buy ? `<br>Buy limit: <b>${formatNum(limitLeft(id))}</b> left${limitReset(id)}` : '<br>Selling tax: 2%'}</div></div>
    <div class="ge-offer"><div class="slot filled">${slotHtml(id, 1)}</div>
    <div class="ge-form">
      <label>Quantity <input type="number" id="ge-qty" min="1" value="${ui.qty}"></label>
      <div class="ge-presets">${(buy ? [1, 10, 100, 1000] : [1, 10, 100]).map((n) => `<button class="btn btn-small" data-q="${n}">${n}</button>`).join('')}${buy ? '' : `<button class="btn btn-small" data-q="${have}">All</button>`}</div>
      <label>Price each (gp) <input type="number" id="ge-price" min="1" value="${ui.price}"></label>
      <div class="ge-presets"><button class="btn btn-small" data-p="-5">-5%</button><button class="btn btn-small" data-p="0">Guide (${formatNum(g)})</button><button class="btn btn-small" data-p="5">+5%</button></div>
      <div class="muted small" id="ge-sum"></div>
      <button class="btn btn-primary" id="ge-ok">Confirm offer</button>
    </div></div>`;
  const qty = body.querySelector('#ge-qty'), price = body.querySelector('#ge-price'), sum = body.querySelector('#ge-sum');
  kbd(qty); kbd(price);
  const upd = () => { ui.qty = Math.max(1, Math.floor(+qty.value || 1)); ui.price = Math.max(1, Math.floor(+price.value || 1)); const tot = ui.qty * ui.price; sum.innerHTML = buy ? `Total: <b>${formatNum(tot)} gp</b> (you have ${formatNum(have)})${ui.price < g * 0.95 ? ' · <span style="color:#ff9f6a">below the guide price — may never fill</span>' : ''}` : `Expected: <b>${formatNum(Math.floor(tot * (1 - TAX)))} gp</b> after the ${TAX * 100}% Exchange tax (you have ${formatNum(have)} items)${ui.price > g * 1.05 ? ' · <span style="color:#ff9f6a">above the guide price — may never fill</span>' : ''}`; };
  qty.addEventListener('input', upd); price.addEventListener('input', upd); upd();
  body.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => { qty.value = b.dataset.q; upd(); }));
  body.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => { price.value = Math.max(1, Math.round(g * (1 + +b.dataset.p / 100))); upd(); }));
  body.querySelector('#ge-back').onclick = () => { ui.view = buy ? 'pick-buy' : 'pick-sell'; refreshModal(); };
  body.querySelector('#ge-ok').onclick = () => {
    upd();
    const total = ui.qty * ui.price;
    if (buy && ui.qty > limitLeft(id)) { Audio.error(); log(`Grand Exchange buy limit: you can buy ${formatNum(limitLeft(id))} more of those for now${limitReset(id)}.`, { color: '#ff6060' }); return; }
    if (buy) { if (countItem('coins') < total) { Audio.error(); log('You do not have enough coins for that offer.', { color: '#ff6060' }); return; } removeItem('coins', total); useLimit(id, ui.qty); }
    else { if (countItem(id) < ui.qty) { Audio.error(); log("You don't have that many to sell.", { color: '#ff6060' }); return; } removeItem(id, ui.qty); }
    offers()[ui.slot] = { type: ui.type, id, qty: ui.qty, price: ui.price, t0: Date.now(), filled: 0 };
    G.dirty = true; Audio.click();
    log(`Grand Exchange: offer placed to ${ui.type} ${ui.qty} x ${ITEMS[id].name}.`, { color: '#9fe0ff' });
    ui.view = 'main'; refreshModal();
  };
}

export function initGE() {
  Bus.on('openGE', openGE);
  clearInterval(timer);
  timer = setInterval(check, 4000);
  setTimeout(check, 1500);
}

// ---- price floors: what each ingredient is really worth once you make something from it -------------------------------
let floors = null;
function buildFloors() {
  floors = new Map();
  const R = [];
  try { for (const r of FLETCH) R.push([r.needs, r.out.id, r.out.qty || 1]); for (const r of CRAFT) R.push([r.needs, r.out.id, r.out.qty || 1]); } catch (e) { /* ignore */ }
  try { for (const b of BAR_DEFS) R.push([b.needs, b.id, 1]); for (const r of SMITH_RECIPES) R.push([{ [r.bar]: r.bars }, r.id, r.qty || 1]); } catch (e) { /* ignore */ }
  try { for (const r of herbloreRecipes()) R.push([r.needs, r.out.id, 1]); } catch (e) { /* ignore */ }
  const val = (id) => Math.max(ITEMS[id]?.value || 0, floors.get(id) || 0);
  for (let pass = 0; pass < 3; pass++) {           // three passes, so ore -> bar -> platebody chains carry through
    for (const [needs, out, q] of R) {
      if (!ITEMS[out]) continue;
      const total = Object.entries(needs).reduce((a, [id, n]) => a + (ITEMS[id]?.value || 1) * n, 0) || 1, worth = val(out) * q * 0.98;
      for (const [id, n] of Object.entries(needs)) { if (!ITEMS[id]) continue; const share = worth * ((ITEMS[id].value || 1) * n / total) / n; if (share > (floors.get(id) || 0)) floors.set(id, share); }
    }
  }
}
setPriceFloor((id) => { if (!floors) buildFloors(); const f = floors.get(id) || 0; return f > (ITEMS[id]?.value || 0) ? Math.min(f * 1.03, (ITEMS[id]?.value || 1) * 4) : 0; });   // (never more than 4x its usual price)

