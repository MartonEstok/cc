// Procedural audio: every sound is synthesised with WebAudio, no sample files.
let ctx = null, master = null, noise = null, muted = false;
const last = {};
let voices = 0;
const MAX_VOICES = 28;

export function initAudio() { // call from a user gesture (iOS requires it)
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
  const len = ctx.sampleRate; noise = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = noise.getChannelData(0); let seed = 12345;
  for (let i = 0; i < len; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; d[i] = (seed / 2147483648) - 1; }
}
export function setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.5; }
export function isMuted() { return muted; }

function ok(key, minGap) { // per-sound rate limit and voice cap
  if (!ctx || muted || voices >= MAX_VOICES) return false;
  const t = ctx.currentTime; if (last[key] && t - last[key] < minGap) return false; last[key] = t; return true;
}
function burst({ dur, type = 'lowpass', f0, f1, q = 1, vol, tone, tone0, tone1 }) {
  const t = ctx.currentTime; voices++;
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); g.connect(master);
  const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(f1, 20), t + dur);
  src.connect(f); f.connect(g); src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
  let osc = null;
  if (tone) { osc = ctx.createOscillator(); osc.type = tone; osc.frequency.setValueAtTime(tone0, t); osc.frequency.exponentialRampToValueAtTime(Math.max(tone1, 20), t + dur);
    const og = ctx.createGain(); og.gain.setValueAtTime(vol * 0.9, t); og.gain.exponentialRampToValueAtTime(0.0008, t + dur); osc.connect(og); og.connect(master); osc.start(t); osc.stop(t + dur + 0.02); }
  src.onended = () => { voices--; };
}
// vol: 0..1 distance attenuation computed by the caller
export function shot(weapon, vol = 1) {
  if (!ok('shot' + weapon, weapon === 0 ? 0.045 : 0.08)) return;
  if (weapon === 0) burst({ dur: 0.07, type: 'highpass', f0: 2500, f1: 1800, vol: 0.18 * vol });
  else if (weapon === 1) burst({ dur: 0.22, f0: 1200, f1: 200, vol: 0.4 * vol, tone: 'sine', tone0: 140, tone1: 45 });
  else burst({ dur: 0.35, type: 'bandpass', f0: 500, f1: 2600, q: 0.8, vol: 0.3 * vol });
}
export function boom(size = 1, vol = 1) {
  if (!ok('boom', 0.06)) return;
  burst({ dur: 0.5 + 0.5 * size, f0: 900 / (0.6 + size), f1: 60, vol: 0.55 * vol, tone: 'sine', tone0: 90, tone1: 28 });
}
export function click() {
  if (!ok('click', 0.03)) return; const t = ctx.currentTime;
  const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(760, t); o.frequency.exponentialRampToValueAtTime(1100, t + 0.05);
  g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.07); o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.08);
}
export function chime() { // production or construction complete
  if (!ok('chime', 0.2)) return; const t = ctx.currentTime;
  [660, 880].forEach((f, i) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t + i * 0.11); g.gain.exponentialRampToValueAtTime(0.16, t + i * 0.11 + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.11 + 0.3); o.connect(g); g.connect(master); o.start(t + i * 0.11); o.stop(t + i * 0.11 + 0.32); });
}
export function alert() { // base under attack
  if (!ok('alert', 4)) return; const t = ctx.currentTime;
  for (let i = 0; i < 3; i++) { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'square'; o.frequency.value = i % 2 ? 520 : 720;
    g.gain.setValueAtTime(0.07, t + i * 0.16); g.gain.setValueAtTime(0.0001, t + i * 0.16 + 0.13); o.connect(g); g.connect(master); o.start(t + i * 0.16); o.stop(t + i * 0.16 + 0.14); }
}
