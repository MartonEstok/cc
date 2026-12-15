// Deterministic lockstep for a 1v1 match. DOM-free and transport-agnostic, so the same code runs in the
// browser and in the headless two-peer test (tools/net-test.mjs).
//
// Each player owns a stream of "frames": frame T holds the commands that player issued for sim tick T.
// A player seals its frames `delay` ticks ahead of its own sim and sends them to the peer. The sim may step
// from tick T to T+1 only when both players' frame T is known; then player 0's commands are applied before
// player 1's, in issue order. Every HASH_EVERY ticks each side sends its state hash; a mismatch is a desync.
//
// Wire messages (plain objects, JSON-safe):
//   { t:'f', s, c:[cmds...], a, k, h:[[tick, hash]...] }   frames s.. s+c.length-1, ack of the peer's frames, my tick, my hashes
//   { t:'ping', ts, a, k } / { t:'pong', ts, a, k }
export const HASH_EVERY = 15;
export const TICK_MS = 1000 / 15;

export function createLockstep({ me, sim, send, now = () => performance.now(), initialDelay = 3, minDelay = 2, maxDelay = 12, onDesync = () => {} }) {
  const other = 1 - me;
  const frames = [new Map(), new Map()]; // tick -> command list, per player (team)
  const hashes = [new Map(), new Map()]; // tick -> hash string, per player
  let sealed = -1; // last tick of my own sealed frames
  let recvTop = -1; // last tick of the peer's frames with no gaps before it
  let peerAck = -1; // last of my frames the peer confirmed
  let peerTick = 0;
  let pending = []; // my commands waiting for the next sealed frame
  let outHashes = [];
  let delay = initialDelay;
  let rtt = 0, rttDev = 0, rttN = 0;
  let paused = false, stopped = false, desync = null;
  let stallStart = 0;
  let started = false;

  function sealTo(t) {
    if (t <= sealed) return;
    const first = sealed + 1, c = [];
    for (let k = first; k <= t; k++) { const cmds = k === first ? pending : []; frames[me].set(k, cmds); c.push(cmds); }
    pending = [];
    sealed = t;
    send({ t: 'f', s: first, c, a: recvTop, k: sim.tick(), h: takeHashes() });
  }
  function takeHashes() { const h = outHashes; outHashes = []; return h; }
  function check(t) {
    const a = hashes[0].get(t), b = hashes[1].get(t);
    if (a === undefined || b === undefined || desync) return;
    if (a !== b) { desync = { tick: t, mine: hashes[me].get(t), theirs: hashes[other].get(t) }; onDesync(desync); }
  }
  function updateDelay() {
    // One-way latency plus jitter margin, in ticks, plus one tick for render/frame scheduling slack.
    const ms = rtt / 2 + 2 * rttDev + 10;
    delay = Math.min(maxDelay, Math.max(minDelay, Math.ceil(ms / TICK_MS) + 1));
  }

  const api = {
    me,
    /** Seal the opening frames. Call once on both sides when the match starts. */
    start() { if (started) return; started = true; sealTo(sim.tick() + delay); },
    /** Queue a local command: [name, ...int args] (no tick; it is assigned here). */
    issue(cmd) { if (!stopped) pending.push(cmd); },
    /** Try to advance the sim by one tick. Returns false while waiting for the peer, paused, or after a desync. */
    step() {
      if (!started || paused || stopped || desync) return false;
      const T = sim.tick();
      if (sealed < T) sealTo(T);
      if (sealed < T + delay) sealTo(Math.min(T + delay, sealed + 2)); // grow the buffer by at most 1 extra tick per step
      if (!frames[other].has(T)) { if (!stallStart) stallStart = now(); return false; }
      stallStart = 0;
      for (const p of [0, 1]) for (const c of frames[p].get(T)) sim.apply(p, c);
      sim.step();
      const t1 = T + 1;
      if (t1 % HASH_EVERY === 0) {
        const h = String(sim.hash());
        hashes[me].set(t1, h); outHashes.push([t1, h]); check(t1);
      }
      return true;
    },
    receive(m) {
      if (!m || typeof m !== 'object') return false;
      if (m.t === 'f') {
        if (Array.isArray(m.c)) for (let i = 0; i < m.c.length; i++) { const k = m.s + i; if (!frames[other].has(k)) frames[other].set(k, m.c[i]); }
        while (frames[other].has(recvTop + 1)) recvTop++;
        if (Array.isArray(m.h)) for (const [t, h] of m.h) { hashes[other].set(t, String(h)); check(t); }
      } else if (m.t === 'ping') send({ t: 'pong', ts: m.ts, a: recvTop, k: sim.tick(), h: takeHashes() });
      else if (m.t === 'pong') {
        const s = now() - m.ts;
        if (rttN++ === 0) { rtt = s; rttDev = s / 4; } else { rttDev += (Math.abs(s - rtt) - rttDev) / 4; rtt += (s - rtt) / 8; }
        updateDelay();
        if (Array.isArray(m.h)) for (const [t, h] of m.h) { hashes[other].set(t, String(h)); check(t); }
      } else return false;
      if (typeof m.a === 'number') peerAck = Math.max(peerAck, m.a);
      if (typeof m.k === 'number') peerTick = Math.max(peerTick, m.k);
      return true;
    },
    ping() { send({ t: 'ping', ts: now(), a: recvTop, k: sim.tick(), h: takeHashes() }); },
    /** After a reconnect: send every frame and hash the peer may have missed. */
    resend() {
      const s = peerAck + 1, c = [];
      for (let k = s; k <= sealed; k++) c.push(frames[me].get(k));
      send({ t: 'f', s, c, a: recvTop, k: sim.tick(), h: [...hashes[me].entries()].filter(([t]) => t > sim.tick() - 600) });
    },
    /** Ticks the peer is ahead of us (positive: we should catch up by stepping faster). */
    lag() { return peerTick - sim.tick(); },
    stallMs() { return stallStart ? now() - stallStart : 0; },
    setPaused(p) { paused = !!p; if (paused) stallStart = 0; },
    stop() { stopped = true; },
    get paused() { return paused; },
    get delay() { return delay; },
    get rtt() { return rtt; },
    get desync() { return desync; },
    get sealed() { return sealed; },
    get recvTop() { return recvTop; },
    /** Full history, for the desync dump, replays and rejoining. frames[p] is dense from tick 0. */
    exportState() {
      const dense = (p, top) => { const a = []; for (let k = 0; k <= top; k++) a.push(frames[p].get(k) ?? null); return a; };
      return { tick: sim.tick(), me, delay, frames: [0, 1].map((p) => dense(p, p === me ? sealed : recvTop)), hashes: [0, 1].map((p) => [...hashes[p].entries()]) };
    },
    /**
     * Rejoin after a reload: adopt the history the peer kept, then fast-forward the sim (which must be freshly
     * initialised with the same seed) as far as both players' frames reach, checking hashes on the way.
     */
    adopt(state, onProgress) {
      for (const p of [0, 1]) state.frames[p].forEach((c, k) => { if (c) frames[p].set(k, c); });
      for (const p of [0, 1]) for (const [t, h] of state.hashes[p]) hashes[p].set(t, String(h));
      while (frames[me].has(sealed + 1)) sealed++;
      while (frames[other].has(recvTop + 1)) recvTop++;
      peerAck = sealed; started = true;
      const target = Math.min(sealed, recvTop);
      while (sim.tick() <= target && !desync) {
        const T = sim.tick();
        for (const p of [0, 1]) for (const c of frames[p].get(T)) sim.apply(p, c);
        sim.step();
        const t1 = T + 1;
        if (t1 % HASH_EVERY === 0) { const h = String(sim.hash()); hashes[me].set(t1, h); check(t1); }
        if (onProgress && t1 % 1500 === 0) onProgress(t1, target);
      }
      if (sealed < sim.tick() + delay) sealTo(sim.tick() + delay);
    },
  };
  return api;
}
