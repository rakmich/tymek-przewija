// Audio engine: soft synthesized animal/object tones for "slow scroll",
// and a muted roulette click whose rate+gain scale with velocity for "fast scroll".
// All volumes kept low ("stonowane").

let ctx = null;
let masterGain = null;
let clickGain = null;
let slowGain = null;
let ready = false;
const decoded = new Map(); // itemId -> AudioBuffer (custom-uploaded sound)

export function initAudio() {
  if (ready) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  ctx = new AC();
  masterGain = ctx.createGain();
  masterGain.gain.value = 0.7;
  masterGain.connect(ctx.destination);

  clickGain = ctx.createGain();
  clickGain.gain.value = 0;
  clickGain.connect(masterGain);

  slowGain = ctx.createGain();
  slowGain.gain.value = 1;
  slowGain.connect(masterGain);

  ready = true;
  return ctx;
}

export function getContext() { return ctx; }

export async function resume() {
  if (!ctx) initAudio();
  if (ctx.state !== 'running') {
    try { await ctx.resume(); } catch (e) {}
  }
}

export function setMasterVolume(v) {
  if (!masterGain) return;
  const t = ctx.currentTime;
  masterGain.gain.cancelScheduledValues(t);
  masterGain.gain.linearRampToValueAtTime(Math.max(0, Math.min(1, v)), t + 0.05);
}

// ---- Slow sound: one-shot gentle tone (or decoded custom buffer) -----

export async function registerCustomSound(id, blob) {
  if (!ctx) initAudio();
  try {
    const buf = await blob.arrayBuffer();
    const audio = await ctx.decodeAudioData(buf);
    decoded.set(id, audio);
  } catch (e) {
    console.warn('Nie można zdekodować dźwięku', e);
  }
}

export function hasCustomSound(id) { return decoded.has(id); }
export function clearCustomSounds() { decoded.clear(); }

export function playItemSound(item) {
  if (!ready) return;
  if (item.customSoundId && decoded.has(item.customSoundId)) {
    playBuffer(decoded.get(item.customSoundId));
    return;
  }
  if (item.tone) playTone(item.tone);
}

function playBuffer(buffer) {
  const src = ctx.createBufferSource();
  const g = ctx.createGain();
  src.buffer = buffer;
  g.gain.value = 0.001;
  const t = ctx.currentTime;
  g.gain.exponentialRampToValueAtTime(0.55, t + 0.04);
  g.gain.exponentialRampToValueAtTime(0.001, t + Math.min(buffer.duration, 1.8));
  src.connect(g); g.connect(slowGain);
  src.start(t);
  src.stop(t + Math.min(buffer.duration + 0.1, 2.5));
}

function playTone({ type, freq }) {
  const t = ctx.currentTime;
  const g = ctx.createGain();
  g.gain.value = 0.0001;
  g.connect(slowGain);

  if (type === 'bell') {
    const o = ctx.createOscillator();
    o.type = 'sine'; o.frequency.value = freq;
    const o2 = ctx.createOscillator();
    o2.type = 'sine'; o2.frequency.value = freq * 2.01;
    const g2 = ctx.createGain(); g2.gain.value = 0.22;
    o2.connect(g2); g2.connect(g);
    o.connect(g);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.4);
    o.start(t); o2.start(t);
    o.stop(t + 1.5); o2.stop(t + 1.5);
    return;
  }

  // Vocal-ish (meow, woof, moo, oink, quack, chirp, neigh, baa) via FM
  const carrier = ctx.createOscillator();
  const mod = ctx.createOscillator();
  const modGain = ctx.createGain();
  const filter = ctx.createBiquadFilter();

  filter.type = 'lowpass';
  filter.frequency.value = 1800;
  filter.Q.value = 3;

  carrier.type = 'sawtooth';
  mod.type = 'sine';

  const base = freq;
  carrier.frequency.setValueAtTime(base, t);
  mod.frequency.value = base * 0.6;
  modGain.gain.value = base * 0.4;

  mod.connect(modGain);
  modGain.connect(carrier.frequency);
  carrier.connect(filter);
  filter.connect(g);

  let dur = 0.55;
  switch (type) {
    case 'meow':
      carrier.frequency.setValueAtTime(base * 0.9, t);
      carrier.frequency.linearRampToValueAtTime(base * 1.25, t + 0.18);
      carrier.frequency.linearRampToValueAtTime(base * 0.85, t + 0.5);
      dur = 0.6;
      break;
    case 'woof':
      carrier.frequency.setValueAtTime(base * 1.2, t);
      carrier.frequency.exponentialRampToValueAtTime(base * 0.7, t + 0.25);
      dur = 0.35;
      break;
    case 'moo':
      carrier.frequency.setValueAtTime(base, t);
      carrier.frequency.linearRampToValueAtTime(base * 0.85, t + 0.9);
      dur = 1.0;
      break;
    case 'oink':
      carrier.frequency.setValueAtTime(base * 1.1, t);
      carrier.frequency.linearRampToValueAtTime(base * 0.8, t + 0.2);
      dur = 0.3;
      break;
    case 'quack':
      filter.Q.value = 6;
      carrier.frequency.setValueAtTime(base, t);
      carrier.frequency.linearRampToValueAtTime(base * 0.85, t + 0.22);
      dur = 0.28;
      break;
    case 'chirp':
      carrier.type = 'sine';
      carrier.frequency.setValueAtTime(base * 0.9, t);
      carrier.frequency.exponentialRampToValueAtTime(base * 1.4, t + 0.15);
      dur = 0.25;
      break;
    case 'neigh':
      carrier.frequency.setValueAtTime(base * 1.1, t);
      carrier.frequency.linearRampToValueAtTime(base * 0.85, t + 0.35);
      carrier.frequency.linearRampToValueAtTime(base * 1.0, t + 0.55);
      dur = 0.7;
      break;
    case 'baa':
      carrier.type = 'square';
      carrier.frequency.setValueAtTime(base, t);
      // subtle vibrato
      const vib = ctx.createOscillator(); vib.frequency.value = 8;
      const vibG = ctx.createGain(); vibG.gain.value = base * 0.04;
      vib.connect(vibG); vibG.connect(carrier.frequency);
      vib.start(t); vib.stop(t + 0.7);
      dur = 0.7;
      break;
  }

  g.gain.exponentialRampToValueAtTime(0.22, t + 0.04);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  carrier.start(t); mod.start(t);
  carrier.stop(t + dur + 0.05); mod.stop(t + dur + 0.05);
}

// ---- Fast sound: roulette clicks scaled with velocity ----

// Precompute a short click buffer once.
let clickBuf = null;
function getClickBuffer() {
  if (clickBuf) return clickBuf;
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * 0.018);
  const buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const env = Math.exp(-t * 180);
    const noise = (Math.random() * 2 - 1) * 0.5;
    const tone = Math.sin(2 * Math.PI * 1400 * t) * 0.5;
    d[i] = (noise * 0.3 + tone * 0.7) * env * 0.6;
  }
  clickBuf = buf;
  return buf;
}

let lastClickAt = 0;
let clickInterval = Infinity;
let targetClickGain = 0;

export function setVelocity(vPxPerSec) {
  if (!ready) return;
  const v = Math.abs(vPxPerSec);
  // Dead zone for slow scroll
  const SLOW = 140;
  const FAST = 2400;
  if (v < SLOW) {
    targetClickGain = 0;
    clickInterval = Infinity;
  } else {
    const n = Math.min(1, (v - SLOW) / (FAST - SLOW));
    // Click frequency: 4 Hz to 35 Hz
    const rate = 4 + n * 31;
    clickInterval = 1 / rate;
    // Gain stays muted: up to 0.22
    targetClickGain = 0.05 + n * 0.17;
  }
  const t = ctx.currentTime;
  clickGain.gain.cancelScheduledValues(t);
  clickGain.gain.linearRampToValueAtTime(targetClickGain, t + 0.08);
}

export function tickClick(now) {
  if (!ready || targetClickGain <= 0.001) return;
  if (clickInterval === Infinity) return;
  if (now - lastClickAt < clickInterval * 1000) return;
  lastClickAt = now;
  const src = ctx.createBufferSource();
  src.buffer = getClickBuffer();
  src.connect(clickGain);
  src.start();
}

export function silenceAll() {
  if (!ready) return;
  const t = ctx.currentTime;
  clickGain.gain.cancelScheduledValues(t);
  clickGain.gain.linearRampToValueAtTime(0, t + 0.2);
  targetClickGain = 0;
}
