// ============================================================================
// PureScape — audio.js
// 100% procedural Web Audio API sound synthesizer. No audio files are loaded.
// ============================================================================
import { G } from './config.js';

let ctx = null;
let master = null;
let noiseBuf = null;
let ambientNodes = null;

function ensure() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try {
    ctx = new AC();
  } catch (e) {
    return null;
  }
  master = ctx.createGain();
  master.gain.value = G.settings.mute ? 0 : G.settings.volume;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 4;
  master.connect(comp);
  comp.connect(ctx.destination);
  // 2 seconds of white noise reused by noise-based effects
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return ctx;
}

function ready() {
  if (!ensure()) return false;
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return !G.settings.mute;
}

function env(gainNode, t, a, peak, d, sustain = 0.0001) {
  const g = gainNode.gain;
  g.cancelScheduledValues(t);
  g.setValueAtTime(0.0001, t);
  g.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + a);
  g.exponentialRampToValueAtTime(Math.max(sustain, 0.0001), t + a + d);
}

function tone({ type = 'sine', freq = 440, freqEnd = null, start = 0, dur = 0.2, vol = 0.3, attack = 0.005, dest = null, detune = 0 }) {
  const t = ctx.currentTime + start;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.detune.value = detune;
  if (freqEnd) o.frequency.exponentialRampToValueAtTime(Math.max(freqEnd, 1), t + dur);
  env(g, t, attack, vol, dur);
  o.connect(g);
  g.connect(dest || master);
  o.start(t);
  o.stop(t + attack + dur + 0.05);
  return o;
}

function noise({ start = 0, dur = 0.2, vol = 0.3, filter = 'lowpass', freq = 1200, freqEnd = null, q = 1, attack = 0.003, dest = null }) {
  const t = ctx.currentTime + start;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = filter;
  f.frequency.setValueAtTime(freq, t);
  if (freqEnd) f.frequency.exponentialRampToValueAtTime(Math.max(freqEnd, 20), t + dur);
  f.Q.value = q;
  const g = ctx.createGain();
  env(g, t, attack, vol, dur);
  src.connect(f);
  f.connect(g);
  g.connect(dest || master);
  src.start(t, Math.random() * 1.5);
  src.stop(t + attack + dur + 0.05);
  return src;
}

const N = (n) => 440 * Math.pow(2, (n - 69) / 12); // midi -> Hz

export const Audio = {
  unlock() {
    if (!ensure()) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  },
  setMuted(m) {
    G.settings.mute = m;
    if (master) master.gain.setTargetAtTime(m ? 0 : G.settings.volume, ctx.currentTime, 0.05);
  },
  setVolume(v) {
    G.settings.volume = v;
    if (master && !G.settings.mute) master.gain.setTargetAtTime(v, ctx.currentTime, 0.05);
  },

  // ---- Skilling ---------------------------------------------------------
  chop() {
    if (!ready()) return;
    tone({ type: 'sine', freq: 140, freqEnd: 60, dur: 0.18, vol: 0.5 });
    noise({ dur: 0.12, vol: 0.35, filter: 'bandpass', freq: 900, q: 1.5 });
    tone({ type: 'triangle', freq: 320, freqEnd: 200, dur: 0.06, vol: 0.12 });
  },
  treeFall() {
    if (!ready()) return;
    noise({ dur: 0.9, vol: 0.3, filter: 'lowpass', freq: 1800, freqEnd: 200 });
    tone({ type: 'sine', freq: 90, freqEnd: 40, start: 0.5, dur: 0.4, vol: 0.5 });
  },
  mine() {
    if (!ready()) return;
    const base = 1800 + Math.random() * 500;
    tone({ type: 'square', freq: base, dur: 0.07, vol: 0.08 });
    tone({ type: 'sine', freq: base * 1.51, dur: 0.25, vol: 0.12 });
    tone({ type: 'sine', freq: base * 2.76, dur: 0.15, vol: 0.06 });
    noise({ dur: 0.05, vol: 0.25, filter: 'highpass', freq: 3000 });
  },
  rockDeplete() {
    if (!ready()) return;
    noise({ dur: 0.4, vol: 0.3, filter: 'lowpass', freq: 600, freqEnd: 150 });
  },
  // ---- sounds for the newer skills and minigames -----------------------------------------------------------
  dig() {           // a spade or rake in soft earth
    if (!ready()) return;
    noise({ dur: 0.22, vol: 0.3, filter: 'lowpass', freq: 700, freqEnd: 300, q: 0.7 });
    noise({ start: 0.12, dur: 0.18, vol: 0.18, filter: 'bandpass', freq: 1400, q: 1.2 });
  },
  harvest() {       // a cheerful pop as the crop comes out
    if (!ready()) return;
    tone({ type: 'sine', freq: 420, freqEnd: 880, dur: 0.12, vol: 0.18 });
    tone({ type: 'triangle', freq: 990, dur: 0.1, vol: 0.08, start: 0.1 });
  },
  gulp() {          // drinking a potion
    if (!ready()) return;
    for (let i = 0; i < 2; i++) tone({ type: 'sine', freq: 260 - i * 40, freqEnd: 140, dur: 0.12, vol: 0.2, start: i * 0.18 });
    tone({ type: 'triangle', freq: 1200, freqEnd: 1800, dur: 0.15, vol: 0.05, start: 0.4 });
  },
  saw() {           // Construction
    if (!ready()) return;
    for (let i = 0; i < 3; i++) noise({ start: i * 0.16, dur: 0.12, vol: 0.18, filter: 'bandpass', freq: 3000 + (i % 2) * 900, q: 3 });
  },
  cannon() {        // a ship's cannon
    if (!ready()) return;
    noise({ dur: 0.7, vol: 0.55, filter: 'lowpass', freq: 900, freqEnd: 80, q: 0.6 });
    tone({ type: 'sine', freq: 90, freqEnd: 40, dur: 0.5, vol: 0.4 });
  },
  waves() {         // water against the hull while you sail
    if (!ready()) return;
    noise({ dur: 1.6, vol: 0.09, filter: 'lowpass', freq: 600, freqEnd: 1200, q: 0.5, attack: 0.6 });
  },
  creak() {         // the ship's timbers
    if (!ready()) return;
    tone({ type: 'sawtooth', freq: 140, freqEnd: 110, dur: 0.35, vol: 0.035, attack: 0.08 });
  },
  snap() {          // a trap springs shut
    if (!ready()) return;
    noise({ dur: 0.06, vol: 0.4, filter: 'highpass', freq: 2500, q: 0.8 });
    tone({ type: 'square', freq: 1800, freqEnd: 600, dur: 0.08, vol: 0.06 });
  },
  horn() {          // Banner Wars capture / start
    if (!ready()) return;
    for (const [f, s] of [[294, 0], [392, 0.22], [440, 0.44]]) tone({ type: 'sawtooth', freq: f, dur: 0.32, vol: 0.09, start: s, attack: 0.03 });
  },
  bell() {          // a new wave in the Lantern Siege
    if (!ready()) return;
    tone({ type: 'sine', freq: 660, dur: 1.2, vol: 0.18 }); tone({ type: 'sine', freq: 1320, dur: 0.8, vol: 0.06 }); tone({ type: 'sine', freq: 1985, dur: 0.5, vol: 0.03 });
  },
  splash() {
    if (!ready()) return;
    noise({ dur: 0.45, vol: 0.35, filter: 'bandpass', freq: 2500, freqEnd: 500, q: 0.8 });
    tone({ type: 'sine', freq: 600, freqEnd: 1400, dur: 0.12, vol: 0.08, start: 0.05 });
  },
  sizzle() {
    if (!ready()) return;
    noise({ dur: 1.1, vol: 0.14, filter: 'highpass', freq: 4000, q: 0.7 });
    for (let i = 0; i < 6; i++) {
      noise({ dur: 0.03, vol: 0.12, filter: 'highpass', freq: 5000 + Math.random() * 3000, start: Math.random() * 0.9 });
    }
    tone({ type: 'sine', freq: 180, dur: 0.15, vol: 0.06 });
  },
  burn() {
    if (!ready()) return;
    noise({ dur: 0.6, vol: 0.25, filter: 'lowpass', freq: 500 });
    tone({ type: 'sawtooth', freq: 120, freqEnd: 70, dur: 0.4, vol: 0.06 });
  },
  furnace() {
    if (!ready()) return;
    noise({ dur: 0.9, vol: 0.3, filter: 'lowpass', freq: 400, freqEnd: 1200 });
    tone({ type: 'sine', freq: 70, dur: 0.8, vol: 0.2 });
  },
  anvil() {
    if (!ready()) return;
    tone({ type: 'square', freq: 1250, dur: 0.05, vol: 0.1 });
    tone({ type: 'sine', freq: 2480, dur: 0.6, vol: 0.12 });
    tone({ type: 'sine', freq: 3720, dur: 0.4, vol: 0.06 });
    noise({ dur: 0.04, vol: 0.3, filter: 'highpass', freq: 2000 });
  },
  pick() {
    if (!ready()) return;
    noise({ dur: 0.12, vol: 0.15, filter: 'bandpass', freq: 2500, q: 2 });
  },

  // ---- Combat -----------------------------------------------------------
  slash() {
    if (!ready()) return;
    noise({ dur: 0.18, vol: 0.32, filter: 'bandpass', freq: 1500, freqEnd: 5000, q: 2 });
    tone({ type: 'sawtooth', freq: 400, freqEnd: 900, dur: 0.1, vol: 0.04 });
  },
  bow() {
    if (!ready()) return;
    tone({ type: 'triangle', freq: 220, freqEnd: 110, dur: 0.12, vol: 0.2 });
    noise({ dur: 0.2, vol: 0.18, filter: 'highpass', freq: 2500, freqEnd: 6000, start: 0.03 });
  },
  magic(element = 'air') {
    if (!ready()) return;
    const base = { air: 520, water: 380, earth: 220, fire: 300 }[element] || 440;
    const o = tone({ type: 'sine', freq: base, freqEnd: base * 2.2, dur: 0.45, vol: 0.18 });
    tone({ type: 'triangle', freq: base * 1.5, freqEnd: base * 3, dur: 0.35, vol: 0.08, start: 0.05 });
    noise({ dur: 0.4, vol: 0.12, filter: 'bandpass', freq: base * 4, freqEnd: base * 8, q: 3 });
    // vibrato
    const lfo = ctx.createOscillator();
    const lg = ctx.createGain();
    lfo.frequency.value = 12;
    lg.gain.value = 25;
    lfo.connect(lg);
    lg.connect(o.frequency);
    lfo.start();
    lfo.stop(ctx.currentTime + 0.5);
  },
  magicImpact() {
    if (!ready()) return;
    noise({ dur: 0.3, vol: 0.25, filter: 'bandpass', freq: 1200, freqEnd: 300, q: 1 });
    tone({ type: 'sine', freq: 900, freqEnd: 300, dur: 0.25, vol: 0.1 });
  },
  hit() {
    if (!ready()) return;
    tone({ type: 'sine', freq: 160, freqEnd: 50, dur: 0.16, vol: 0.5 });
    noise({ dur: 0.08, vol: 0.3, filter: 'lowpass', freq: 1500 });
  },
  block() {
    if (!ready()) return;
    tone({ type: 'square', freq: 700, freqEnd: 500, dur: 0.06, vol: 0.06 });
    noise({ dur: 0.06, vol: 0.15, filter: 'highpass', freq: 2500 });
  },
  enemyDie() {
    if (!ready()) return;
    tone({ type: 'sawtooth', freq: 300, freqEnd: 60, dur: 0.5, vol: 0.12 });
    noise({ dur: 0.4, vol: 0.18, filter: 'lowpass', freq: 800, freqEnd: 100 });
  },
  playerDie() {
    if (!ready()) return;
    [64, 60, 57, 52].forEach((n, i) => tone({ type: 'triangle', freq: N(n), dur: 0.35, vol: 0.2, start: i * 0.22 }));
  },

  // ---- Items & UI -------------------------------------------------------
  coin() {
    if (!ready()) return;
    tone({ type: 'square', freq: N(88), dur: 0.08, vol: 0.06 });
    tone({ type: 'sine', freq: N(93), dur: 0.25, vol: 0.12, start: 0.07 });
    tone({ type: 'sine', freq: N(100), dur: 0.2, vol: 0.06, start: 0.1 });
  },
  eat() {
    if (!ready()) return;
    for (let i = 0; i < 3; i++) noise({ dur: 0.07, vol: 0.2, filter: 'bandpass', freq: 1800 + i * 300, q: 1.5, start: i * 0.13 });
  },
  bury() {
    if (!ready()) return;
    noise({ dur: 0.35, vol: 0.25, filter: 'lowpass', freq: 700, freqEnd: 250 });
    tone({ type: 'sine', freq: N(72), dur: 0.4, vol: 0.06, start: 0.25 });
  },
  pray() {
    if (!ready()) return;
    tone({ type: 'sine', freq: N(76), dur: 0.5, vol: 0.12 });
    tone({ type: 'sine', freq: N(83), dur: 0.6, vol: 0.08, start: 0.06 });
  },
  prayOff() {
    if (!ready()) return;
    tone({ type: 'sine', freq: N(71), freqEnd: N(64), dur: 0.3, vol: 0.08 });
  },
  click() {
    if (!ready()) return;
    tone({ type: 'square', freq: 1100, dur: 0.025, vol: 0.04 });
  },
  equip() {
    if (!ready()) return;
    noise({ dur: 0.1, vol: 0.18, filter: 'bandpass', freq: 3000, q: 3 });
    tone({ type: 'sine', freq: 1500, dur: 0.12, vol: 0.05 });
  },
  error() {
    if (!ready()) return;
    tone({ type: 'square', freq: 180, dur: 0.12, vol: 0.06 });
  },
  teleport() {
    if (!ready()) return;
    for (let i = 0; i < 8; i++) tone({ type: 'sine', freq: N(72 + i * 2), dur: 0.25, vol: 0.06, start: i * 0.06 });
    noise({ dur: 1.0, vol: 0.12, filter: 'bandpass', freq: 800, freqEnd: 6000, q: 2 });
  },
  chat() {
    if (!ready()) return;
    tone({ type: 'sine', freq: N(84), dur: 0.06, vol: 0.05 });
  },
  questComplete() {
    if (!ready()) return;
    const seq = [[60, 0], [64, 0.15], [67, 0.3], [72, 0.45], [67, 0.65], [72, 0.8], [76, 1.0]];
    seq.forEach(([n, t]) => {
      tone({ type: 'triangle', freq: N(n), dur: 0.35, vol: 0.18, start: t });
      tone({ type: 'square', freq: N(n), dur: 0.2, vol: 0.03, start: t });
    });
    [60, 64, 67, 72].forEach((n) => tone({ type: 'sine', freq: N(n), dur: 1.4, vol: 0.07, start: 1.15 }));
  },
  levelUp() {
    if (!ready()) return;
    // Triumphant fanfare: rising arpeggio then held major chord
    const arp = [67, 72, 76, 79, 84];
    arp.forEach((n, i) => {
      tone({ type: 'triangle', freq: N(n), dur: 0.22, vol: 0.2, start: i * 0.09 });
      tone({ type: 'square', freq: N(n), dur: 0.12, vol: 0.035, start: i * 0.09 });
    });
    [72, 76, 79, 84].forEach((n) => {
      tone({ type: 'triangle', freq: N(n), dur: 1.3, vol: 0.12, start: 0.5, attack: 0.02 });
      tone({ type: 'sine', freq: N(n - 12), dur: 1.3, vol: 0.08, start: 0.5, attack: 0.02 });
    });
    noise({ dur: 0.8, vol: 0.05, filter: 'highpass', freq: 7000, start: 0.5 });
  },

  // ---- Ambient: gentle wind + occasional birds ---------------------------
  startAmbient() {
    if (!ensure() || ambientNodes) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 380;
    const g = ctx.createGain();
    g.gain.value = 0.035;
    const lfo = ctx.createOscillator();
    const lg = ctx.createGain();
    lfo.frequency.value = 0.08;
    lg.gain.value = 0.02;
    lfo.connect(lg);
    lg.connect(g.gain);
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start();
    lfo.start();
    ambientNodes = { src, g, lfo, f };
  },
  // ---- Zone sounds + gentle music (called about once a second from main.js) ---------------------
  zoneTick(zone, night, nearWater, inFight) {
    if (!ready() || !ambientNodes) return;
    const W = { field: [380, 0.035], town: [320, 0.02], frost: [760, 0.065], desert: [300, 0.05], swamp: [260, 0.03], dungeon: [140, 0.02], coast: [520, 0.045] }[zone] || [380, 0.035];
    const t = ctx.currentTime;
    ambientNodes.f.frequency.setTargetAtTime(nearWater ? Math.max(W[0], 900) : W[0], t, 1.5);
    ambientNodes.g.gain.setTargetAtTime(nearWater ? Math.max(W[1], 0.05) : W[1], t, 1.5);
    const r = Math.random();
    if (zone === 'swamp' && r < 0.35) { const f0 = 120 + Math.random() * 40; tone({ type: 'square', freq: f0, freqEnd: f0 * 0.6, dur: 0.16, vol: 0.02 }); tone({ type: 'square', freq: f0 * 1.1, freqEnd: f0 * 0.65, dur: 0.14, vol: 0.016, start: 0.22 }); }
    else if (zone === 'dungeon' && r < 0.3) { const b = 900 + Math.random() * 500; tone({ type: 'sine', freq: b, freqEnd: b * 0.5, dur: 0.12, vol: 0.03 }); tone({ type: 'sine', freq: b, freqEnd: b * 0.5, dur: 0.12, vol: 0.012, start: 0.28 }); }
    else if (zone === 'town' && r < 0.25) noise({ dur: 0.9, vol: 0.02, filter: 'bandpass', freq: 500 + Math.random() * 300, q: 1 });
    else if (zone === 'coast' && r < 0.3) { noise({ dur: 2.4, vol: 0.05, filter: 'lowpass', freq: 700, freqEnd: 260 }); }
    else if (zone === 'frost' && r < 0.15) tone({ type: 'sine', freq: 520 + Math.random() * 120, freqEnd: 480, dur: 1.4, vol: 0.012, attack: 0.5 });
    else if (night > 0.5 && (zone === 'field' || zone === 'swamp' || zone === 'coast') && r < 0.55) { for (let i = 0; i < 3; i++) tone({ type: 'sine', freq: 4200 + Math.random() * 300, dur: 0.05, vol: 0.012, start: i * 0.09 }); }   // crickets
    // music: a few soft notes now and then, in a scale that suits the place
    if (G.settings.music === false || G.settings.mute) return;
    if (!this._musicAt) this._musicAt = t + 6;
    if (t < this._musicAt) return;
    const SC = { field: [0, 2, 4, 7, 9], town: [0, 2, 4, 7, 9], coast: [0, 2, 5, 7, 9], frost: [0, 2, 3, 7, 10], desert: [0, 1, 4, 5, 7], swamp: [0, 3, 5, 7, 10], dungeon: [0, 1, 5, 6, 10] };
    const scale = SC[zone] || SC.field, root = { dungeon: 45, frost: 52, desert: 50, swamp: 48 }[zone] || 55;
    const n = 3 + Math.floor(Math.random() * 3);
    let deg = Math.floor(Math.random() * scale.length), at = 0;
    for (let i = 0; i < n; i++) {
      deg = Math.max(0, Math.min(scale.length * 2 - 1, deg + (Math.random() < 0.5 ? -1 : 1) * (1 + Math.floor(Math.random() * 2))));
      const semi = scale[deg % scale.length] + (deg >= scale.length ? 12 : 0), fq = 440 * Math.pow(2, (root + semi - 69) / 12);
      tone({ type: 'triangle', freq: fq, dur: 2.4, vol: inFight ? 0.04 : 0.028, start: at, attack: 0.35 });
      tone({ type: 'sine', freq: fq / 2, dur: 2.8, vol: 0.02, start: at, attack: 0.5 });
      at += (inFight ? 0.7 : 1.3) + Math.random() * 0.9;
    }
    this._musicAt = t + at + (inFight ? 6 : 14 + Math.random() * 14);
  },
  /** A sheep's 'baa': a wobbly, nasal bleat that dips at the end. */
  baa() {
    if (!ready()) return;
    const base = 300 + Math.random() * 90;
    tone({ type: 'sawtooth', freq: base * 1.15, freqEnd: base * 0.82, dur: 0.42, vol: 0.035 });
    tone({ type: 'square', freq: base * 2.3, freqEnd: base * 1.7, dur: 0.38, vol: 0.012, start: 0.02 });
  },
  bird() {
    if (!ready()) return;
    const base = 2200 + Math.random() * 1400;
    const n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      tone({ type: 'sine', freq: base, freqEnd: base * (1.2 + Math.random() * 0.4), dur: 0.08, vol: 0.025, start: i * 0.13 });
    }
  },
};
