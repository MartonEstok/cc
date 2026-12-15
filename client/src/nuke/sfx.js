// Procedural strike audio (WebAudio, no samples): siren, countdown pips, launch roar, the blast
// (crack, sub-bass thump, long rumble with crackle) delayed by distance, and a Geiger counter.
import { isMuted } from '../audio.js';

let ctx = null, out = null, comp = null, blastBuf = null, roarBuf = null;
export function ensureAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  ctx = new AC();
  comp = ctx.createDynamicsCompressor(); comp.threshold.value = -10; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.4;
  out = ctx.createGain(); out.gain.value = 0.6; out.connect(comp); comp.connect(ctx.destination);
  blastBuf = makeBlast(); roarBuf = makeRoar();
}
addEventListener('pointerdown', ensureAudio, { capture: true });
addEventListener('keydown', ensureAudio, { capture: true });
const live = () => ctx && !isMuted() && ctx.state === 'running';

function rnd(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

/** 14 s stereo blast: sharp crack, chest-thump sub, rolling rumble that low-passes over time, crackle bursts. */
function makeBlast() {
  const sr = ctx.sampleRate, len = Math.floor(sr * 14), b = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch), r = rnd(77 + ch * 991);
    let lp1 = 0, lp2 = 0, brown = 0, phase = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr, w = r() * 2 - 1;
      brown = (brown + w * 0.02) * 0.998;
      // rumble: brown noise, cutoff sweeping from ~900 Hz down to ~60 Hz
      const fc = 60 + 840 * Math.exp(-t / 1.6);
      const a = 1 - Math.exp(-2 * Math.PI * fc / sr);
      lp1 += (w - lp1) * a; lp2 += (lp1 - lp2) * a;
      const rumble = (lp2 * 3.2 + brown * 2.2) * (Math.min(1, t / 0.03)) * Math.exp(-t / 4.2);
      // sub thump: sine with falling pitch
      const f = 22 + 38 * Math.exp(-t / 0.5); phase += 2 * Math.PI * f / sr;
      const sub = Math.sin(phase) * Math.exp(-t / 1.4) * Math.min(1, t / 0.01) * 0.9;
      // crack: first 250 ms of bright noise
      const crack = w * Math.exp(-t / 0.06) * 0.9;
      // crackle: sparse clicks, densest after 0.5 s
      const dens = 0.004 * Math.exp(-Math.pow((t - 1.2) / 1.5, 2));
      const click = r() < dens ? (r() * 2 - 1) * 0.8 : 0;
      d[i] = Math.tanh((rumble + sub + crack + click) * 1.2) * 0.95;
    }
  }
  return b;
}
/** 6 s launch roar: low noise with a rising rocket hiss. */
function makeRoar() {
  const sr = ctx.sampleRate, len = Math.floor(sr * 6), b = ctx.createBuffer(1, len, sr), d = b.getChannelData(0), r = rnd(5);
  let lp = 0, hp = 0, prev = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr, w = r() * 2 - 1;
    lp += (w - lp) * 0.04; const hiss = w - prev; prev = w; hp += (hiss - hp) * 0.3;
    const env = Math.min(1, t / 0.4) * Math.exp(-Math.max(0, t - 1.5) / 1.6);
    d[i] = Math.tanh((lp * 4 + hp * 0.25 * Math.min(1, t / 1.5)) * env * 1.5) * 0.9;
  }
  return b;
}

function play(buf, { delay = 0, vol = 1, cutoff = 20000 } = {}) {
  if (!live()) return;
  const t0 = ctx.currentTime + delay;
  const s = ctx.createBufferSource(); s.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff;
  const g = ctx.createGain(); g.gain.value = vol;
  s.connect(f); f.connect(g); g.connect(out); s.start(t0);
}

/** Air-raid style siren: two rise-and-fall cycles. */
export function siren(vol = 0.35) {
  if (!live()) return;
  const t = ctx.currentTime, dur = 9;
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.8); g.gain.setValueAtTime(vol, t + dur - 1.2); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2200; f.Q.value = 0.7;
  f.connect(g); g.connect(out);
  for (const [type, det] of [['sawtooth', 0], ['square', 7]]) {
    const o = ctx.createOscillator(); o.type = type; o.detune.value = det;
    const fr = o.frequency; fr.setValueAtTime(220, t);
    for (let c = 0; c < 2; c++) { const s = t + c * 4.4; fr.linearRampToValueAtTime(760, s + 1.9); fr.setValueAtTime(760, s + 2.4); fr.linearRampToValueAtTime(240, s + 4.4); }
    const og = ctx.createGain(); og.gain.value = type === 'square' ? 0.25 : 0.5;
    o.connect(og); og.connect(f); o.start(t); o.stop(t + dur);
  }
}
/** Countdown pip; `hi` for the last seconds. */
export function pip(hi = false) {
  if (!live()) return;
  const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'square'; o.frequency.value = hi ? 1320 : 990;
  g.gain.setValueAtTime(0.09, t); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.13);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.15);
}
export function launchRoar(dist) {
  play(roarBuf, { vol: Math.max(0.08, 1 - dist / 260) * 0.8, cutoff: 600 + 6000 * Math.max(0, 1 - dist / 200) });
}
/** The blast as heard from `dist` world units away: later, quieter and duller with distance. */
export function blast(dist, delay) {
  const near = Math.max(0, 1 - dist / 400);
  play(blastBuf, { delay, vol: 0.35 + 0.65 * near, cutoff: 400 + 9000 * near * near });
}
export function smallBlast(dist) {
  const near = Math.max(0, 1 - dist / 300);
  play(blastBuf, { delay: dist / 30, vol: 0.12 + 0.25 * near, cutoff: 1800 * near + 300 });
}
let geigerNext = 0;
/** Call every frame with 0..1 radiation level at the camera focus; schedules random clicks. */
export function geiger(level) {
  if (!live() || level <= 0) return;
  const now = ctx.currentTime; if (geigerNext > now + 0.5) geigerNext = now;
  while (geigerNext < now + 0.1) {
    geigerNext += -Math.log(1 - Math.random()) / (3 + 55 * level);
    const t = Math.max(now, geigerNext), s = ctx.createBufferSource(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    s.buffer = blastBuf; f.type = 'highpass'; f.frequency.value = 2500;
    g.gain.setValueAtTime(0.25 * Math.min(1, level * 2 + 0.3), t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.012);
    s.connect(f); f.connect(g); g.connect(out); s.start(t, 0.001, 0.015);
  }
}

/** One bomb burst from `dist` away: a shorter, higher-pitched cut of the blast with distance delay and muffling. */
export function bomb(dist) {
  if (!live()) return;
  const near = Math.max(0, 1 - dist / 250), t0 = ctx.currentTime + dist / 30 + Math.random() * 0.02;
  const s = ctx.createBufferSource(); s.buffer = blastBuf; s.playbackRate.value = 1.6 + Math.random() * 0.3;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500 + 7000 * near * near;
  const g = ctx.createGain(); g.gain.setValueAtTime(0.12 + 0.4 * near, t0); g.gain.exponentialRampToValueAtTime(0.0005, t0 + 1.8);
  s.connect(f); f.connect(g); g.connect(out); s.start(t0); s.stop(t0 + 2);
}
/** Bomber formation passing over: droning engines that swell, then drop in pitch as they leave. */
export function bombers(dist) {
  if (!live()) return;
  const t = ctx.currentTime, dur = 11, near = Math.max(0.15, 1 - dist / 200);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22 * near, t + 5.5); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900; f.connect(g); g.connect(out);
  for (const base of [68, 71.5, 103]) {
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(base * 1.06, t); o.frequency.setValueAtTime(base * 1.06, t + 5.8); o.frequency.linearRampToValueAtTime(base * 0.93, t + 7);
    const og = ctx.createGain(); og.gain.value = 0.3; o.connect(og); og.connect(f); o.start(t); o.stop(t + dur);
  }
  const n = ctx.createBufferSource(); n.buffer = roarBuf; n.loop = true; const ng = ctx.createGain(); ng.gain.value = 0.5; n.connect(ng); ng.connect(f); n.start(t); n.stop(t + dur);
}
