// Headless two-peer lockstep test: two Wasm sims, the real lockstep engine, and a simulated network with
// latency, jitter, reordering, a dropped connection and a rejoin after a "reload". Runs on a virtual clock,
// so a full match takes seconds. Usage: node tools/net-test.mjs [path/to/sim.wasm] [--quick]
// Also: node tools/net-test.mjs --dump ironveil-desync.json   (replays a desync dump and prints where it diverges)
import { readFileSync } from 'node:fs';
import { createLockstep, HASH_EVERY, TICK_MS } from '../client/src/net/lockstep.js';
import { simAdapter, rawHash } from '../client/src/net/adapter.js';

const args = process.argv.slice(2);
const wasmPath = args.find((a) => a.endsWith('.wasm')) ?? 'target/wasm32-unknown-unknown/release/sim.wasm';
const wasm = readFileSync(wasmPath);
const QUICK = args.includes('--quick');
const T0 = Date.now();
const newSim = async () => (await WebAssembly.instantiate(wasm, {})).instance.exports;

function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

if (args.includes('--dump')) { await replayDump(JSON.parse(readFileSync(args[args.indexOf('--dump') + 1], 'utf8'))); process.exit(0); }

/** Simulated link with a virtual clock: per-message latency + jitter; jitter larger than the gap between sends reorders. */
function makeNet(opts, rand) {
  const q = []; let clock = 0; let up = true;
  return {
    get now() { return clock; },
    set up(v) { up = v; },
    get up() { return up; },
    sender(to) { return (m) => { if (!up) return; const d = opts.latency + rand() * opts.jitter + (rand() < opts.reorder ? opts.jitter * 2 : 0); q.push({ at: clock + d, to, m: JSON.parse(JSON.stringify(m)) }); }; },
    purge(to) { for (let i = q.length - 1; i >= 0; i--) if (q[i].to === to) q.splice(i, 1); }, // a closed connection loses what was in flight
    advance(dt, deliver) { clock += dt; q.sort((a, b) => a.at - b.at); while (q.length && q[0].at <= clock) { const e = q.shift(); if (up) deliver(e.to, e.m); } },
  };
}

const SILO = 9, FACTORY = 4;
function meta(s) { return new Int32Array(s.memory.buffer, s.sim_meta(), s.sim_count() * 7); }

/** A scripted "human": every so often issues an order for its own team through the lockstep queue. */
const BUILD_ORDER = [6, 7, 6, 14, 6, 9, 6, 16];
function spot(s, team, kind) { // first free spot around the team's factory, scanning in a fixed order
  const n = s.sim_count(), m = meta(s);
  for (let i = 0; i < n; i++) if (m[i * 7] === team && m[i * 7 + 1] === FACTORY && m[i * 7 + 3]) {
    const p = new Int32Array(s.memory.buffer, s.sim_snapshot(), n * 2), fx = p[i * 2] >> 16, fy = p[i * 2 + 1] >> 16;
    for (let r = 4; r < 22; r += 2) for (let dy = -r; dy <= r; dy += 2) for (let dx = -r; dx <= r; dx += 2) if (s.sim_can_place(team, kind, fx + dx, fy + dy)) return [fx + dx, fy + dy];
  }
  return null;
}
function builder(team, s, ls, stats) {
  let step = 0;
  return () => {
    const t = s.sim_tick(), n = s.sim_count(), m = meta(s);
    if (t % 60 === 0 && step < BUILD_ORDER.length) {
      const k = BUILD_ORDER[step], have = [...Array(n).keys()].filter((i) => m[i * 7] === team && m[i * 7 + 3] && m[i * 7 + 1] === k).length;
      const want = BUILD_ORDER.slice(0, step + 1).filter((x) => x === k).length;
      if (have >= want) step++;
      else { const p = spot(s, team, k); if (p) ls.issue(['build', team, k, p[0], p[1]]); }
    }
    if (t % 150 === 0) ls.issue(['produce', team, 5]);
    if (process.env.NETDBG && t % 600 === 0) console.log('builder', t, 'step', step, 'credits', s.sim_credits(team), 'power', s.sim_power(team));
    for (let i = 0; i < n; i++) if (m[i * 7] === team && m[i * 7 + 3] && (m[i * 7 + 1] === SILO || m[i * 7 + 1] === 16) && m[i * 7 + 6] === 100 && s.sim_silo_charge(i) >= s.sim_charge_need(m[i * 7 + 1])) {
      for (let j = 0; j < n; j++) if (m[j * 7] !== team && m[j * 7 + 3] && m[j * 7 + 1] === FACTORY) { const p = new Int32Array(s.memory.buffer, s.sim_snapshot(), n * 2); ls.issue(['launch', i, p[j * 2] >> 16, p[j * 2 + 1] >> 16]); stats.launch++; stats.launchKinds.add(m[i * 7 + 1]); break; }
    }
  };
}
function human(team, s, ls, rand, stats) {
  return () => {
    const t = s.sim_tick(), n = s.sim_count(), m = meta(s);
    const r = rand();
    if (r < 0.25) { // attack-move a few own army units towards the enemy side
      for (let i = 0, k = 0; i < n && k < 4; i++) if (m[i * 7] === team && m[i * 7 + 3] && [0, 1, 2, 11, 12, 13, 18, 19, 20].includes(m[i * 7 + 1]) && rand() < 0.3) { ls.issue(['attack_move', i, (rand() * 256) | 0, (rand() * 256) | 0]); k++; }
    } else if (r < 0.45) ls.issue(['produce', team, [0, 1, 2, 11, 20][(rand() * 5) | 0]]);
    else if (r < 0.5) ls.issue(['rally', team, (rand() * 256) | 0, (rand() * 256) | 0]);
    else if (r < 0.55) ls.issue(['build', team, [6, 7, 8][(rand() * 3) | 0], 20 + ((rand() * 216) | 0), 20 + ((rand() * 216) | 0)]);
    else if (r < 0.57) { for (let i = 0; i < n; i++) if (m[i * 7] === team && m[i * 7 + 3] && m[i * 7 + 1] === 6) { ls.issue(['sell', i]); break; } }
    else if (r < 0.6) { for (let i = 0; i < n; i++) if (m[i * 7] === team && m[i * 7 + 3]) { ls.issue(['stance', i, (rand() * 2) | 0]); break; } }
    for (let i = 0; i < n; i++) if (m[i * 7] === team && m[i * 7 + 3] && m[i * 7 + 1] === SILO && s.sim_silo_charge(i) >= s.sim_charge_need(SILO)) {
      for (let j = 0; j < n; j++) if (m[j * 7] !== team && m[j * 7 + 3] && m[j * 7 + 1] === FACTORY) { ls.issue(['launch', i, 0, 0]); stats.launch++; break; }
    }
    // A cheating attempt each player makes once: order an enemy unit. Both sides must drop it identically.
    if (t === 400) { for (let i = 0; i < n; i++) if (m[i * 7] !== team && m[i * 7 + 3]) { ls.issue(['move', i, 5, 5]); ls.issue(['produce', 1 - team, 2]); break; } }
    if (t === 900 && team === 0) ls.issue(['debug_strike', 0, 200, 128, 45, 150]);
    if (t === 1300 && team === 1) ls.issue(['debug_carpet', 1, 60, 128, 30, 60]);
  };
}

async function match(name, { seed = 4242, net = { latency: 30, jitter: 5, reorder: 0 }, maxTicks = 9000, drop = null, rejoin = null, inject = null, ai = 2, builderTeam = -1 } = {}) {
  const rand = rng(seed * 7 + 1);
  const setAi = (s) => { for (const t of [0, 1]) if (t !== builderTeam) s.sim_set_ai(t, ai); };
  const peers = [];
  const N = makeNet(net, rand);
  const stats = { launch: 0, stalls: 0, maxDelay: 0, strikes: new Set(), launchKinds: new Set() };
  const mk = async (team) => {
    const s = await newSim();
    s.sim_init_skirmish(seed, 0);
    setAi(s); // AI-driven bases (deterministic, inside the sim) plus scripted human orders
    const p = { team, s, acc: rand() * TICK_MS };
    p.ls = createLockstep({ me: team, sim: simAdapter(s), send: (m) => N.sender(1 - team)(m), now: () => N.now, onDesync: (d) => { p.desync = d; } });
    p.act = team === builderTeam ? builder(team, s, p.ls, stats) : human(team, s, p.ls, rng(seed + team * 99), stats);
    return p;
  };
  peers.push(await mk(0), await mk(1));
  peers.forEach((p) => p.ls.start());
  let pingT = 0, lastActTick = [-1, -1], end = '';
  const deliver = (to, m) => peers[to].ls.receive(m);
  for (let iter = 0; iter < maxTicks * 6 && !end; iter++) {
    const dt = 16 + rand() * 6; // render frames at ~55-60 fps with jitter
    N.advance(dt, deliver);
    if ((pingT += dt) >= 1000) { pingT = 0; peers.forEach((p) => p.ls.ping()); }
    if (drop && N.now >= drop.at && N.now < drop.at + drop.ms) N.up = false;
    else if (drop && !N.up) { N.up = true; peers.forEach((p) => p.ls.resend()); drop.done = true; }
    for (const p of peers) {
      if (rejoin && !rejoin.done && p.team === rejoin.team && p.s.sim_tick() >= rejoin.tick) { // the page reloads: fresh sim, history from the peer
        const other = peers[1 - p.team];
        N.purge(other.team);
        const s = await newSim(); s.sim_init_skirmish(seed, 0); setAi(s);
        const q = { team: p.team, s, acc: 0 };
        q.ls = createLockstep({ me: p.team, sim: simAdapter(s), send: (m) => N.sender(1 - p.team)(m), now: () => N.now, onDesync: (d) => { q.desync = d; } });
        q.act = human(p.team, s, q.ls, rng(seed + 555), stats);
        q.ls.adopt(JSON.parse(JSON.stringify(other.ls.exportState())));
        peers[p.team] = q; rejoin.done = true; rejoin.at = s.sim_tick(); other.ls.resend();
        continue;
      }
      p.acc += dt;
      const lag = p.ls.lag(), burst = lag > 3 ? Math.min(lag - 2, 8) : 0;
      let steps = 0;
      while (p.acc >= TICK_MS || (steps < burst)) {
        if (inject && p.team === inject.team && p.s.sim_tick() === inject.tick && !inject.done) { const m = meta(p.s); for (let i = 0; i < p.s.sim_count(); i++) if (m[i * 7] === p.team && m[i * 7 + 3] && m[i * 7 + 1] === 5) { p.s.sim_command_move(p.s.sim_tick(), i, 128, 128); break; } inject.done = true; /* bypasses lockstep: only this peer sees it */ }
        if (!p.ls.step()) { p.acc = Math.min(p.acc, TICK_MS); if (p.ls.stallMs() > 0) stats.stalls++; break; }
        steps++; p.acc = Math.max(0, p.acc - TICK_MS);
        const t = p.s.sim_tick();
        if (t % 10 === 0 && lastActTick[p.team] !== t) { lastActTick[p.team] = t; p.act(); }
        for (let k = 0; k < p.s.sim_strike_count(); k++) stats.strikes.add(new Int32Array(p.s.memory.buffer, p.s.sim_strikes(), (k + 1) * 17)[k * 17 + 16]);
      }
      stats.maxDelay = Math.max(stats.maxDelay, p.ls.delay);
      if (p.desync) { end = 'desync'; break; }
    }
    const t = Math.min(peers[0].s.sim_tick(), peers[1].s.sim_tick());
    if (t >= maxTicks) end = 'tick cap';
    if (t > 30 && t % 15 === 0) { const m = meta(peers[0].s), f = [0, 0]; for (let i = 0; i < peers[0].s.sim_count(); i++) if (m[i * 7 + 1] === FACTORY && m[i * 7 + 3]) f[m[i * 7]]++; if (!f[0] || !f[1]) end = `team ${f[0] ? 0 : 1} won`; }
  }
  // Run both to the same tick, then compare every shared hash and check against an offline replay of the merged log.
  const st = peers.map((p) => p.ls.exportState());
  const h = st.map((x) => new Map(x.hashes[x.me]));
  let common = 0, mismatch = null;
  for (const [t, v] of h[0]) if (h[1].has(t)) { common++; if (h[1].get(t) !== v && !mismatch) mismatch = t; }
  const ref = await newSim(); ref.sim_init_skirmish(seed, 0); setAi(ref);
  const A = simAdapter(ref), upto = Math.min(peers[0].s.sim_tick(), peers[1].s.sim_tick());
  let refBad = null;
  const f0 = st[0].frames[0], f1 = st[1].frames[1];
  while (ref.sim_tick() < upto) { const T = ref.sim_tick(); for (const c of f0[T]) A.apply(0, c); for (const c of f1[T]) A.apply(1, c); ref.sim_step(1); const t1 = T + 1; if (t1 % HASH_EVERY === 0 && h[0].has(t1) && String(rawHash(ref)) !== h[0].get(t1) && !refBad) refBad = t1; }
  const res = { name, end, ticks: upto, checkpoints: common, mismatch, offlineMismatch: refBad, desync: peers.find((p) => p.desync)?.desync ?? null, launches: stats.launch, launchKinds: [...stats.launchKinds], strikeKinds: [...stats.strikes].sort(), maxDelay: stats.maxDelay, rejoinAt: rejoin?.at ?? null };
  console.log(JSON.stringify(res));
  return res;
}

async function replayDump(d) {
  const s = await newSim(); s.sim_init_skirmish(d.seed, 0);
  const A = simAdapter(s), mine = new Map(d.state.hashes[d.state.me]), theirs = new Map(d.state.hashes[1 - d.state.me]);
  const top = Math.min(d.state.frames[0].length, d.state.frames[1].length);
  while (s.sim_tick() < top) {
    const T = s.sim_tick(); for (const p of [0, 1]) for (const c of d.state.frames[p][T] ?? []) A.apply(p, c); s.sim_step(1);
    const t1 = T + 1; if (t1 % HASH_EVERY) continue;
    const h = String(rawHash(s));
    if (mine.has(t1) && mine.get(t1) !== h) { console.log(`this build diverges from the dump owner's sim at tick ${t1}`); return; }
    if (theirs.has(t1) && theirs.get(t1) !== h) { console.log(`opponent diverged at tick ${t1} (this build matches the dump owner)`); return; }
  }
  console.log(`no divergence found up to tick ${top}`);
}

const results = [];
const fail = (msg) => { console.error('FAIL:', msg); process.exitCode = 1; };
const cap = QUICK ? 3000 : 9000;
results.push(await match('clean LAN', { net: { latency: 15, jitter: 5, reorder: 0 }, maxTicks: cap }));
results.push(await match('wan jitter+reorder', { seed: 99, net: { latency: 110, jitter: 90, reorder: 0.2 }, maxTicks: cap }));
results.push(await match('drop 4s + resend', { seed: 7, net: { latency: 60, jitter: 30, reorder: 0.1 }, maxTicks: QUICK ? 2400 : 4000, drop: { at: 40000, ms: 4000 } }));
results.push(await match('rejoin after reload', { seed: 11, net: { latency: 50, jitter: 20, reorder: 0.05 }, maxTicks: QUICK ? 2400 : 4000, rejoin: { team: 1, tick: 1500 } }));
results.push(await match('human silo + uplink launches', { seed: 31, ai: 0, builderTeam: 0, net: { latency: 80, jitter: 60, reorder: 0.1 }, maxTicks: 9600 }));
const inj = await match('injected desync', { seed: 5, maxTicks: 1500, inject: { team: 1, tick: 600 } });
for (const r of results) {
  if (r.mismatch || r.offlineMismatch || r.desync) fail(`${r.name}: hashes differ (${JSON.stringify({ mismatch: r.mismatch, offline: r.offlineMismatch, desync: r.desync })})`);
  if (r.checkpoints < 50) fail(`${r.name}: only ${r.checkpoints} shared checkpoints`);
}
if (!results[0].strikeKinds.length) fail('no superweapon fired in the clean match');
if (results[4].launchKinds.length < 2) fail('scripted player did not launch both the nuke and the carpet strike through lockstep');
if (results[3].rejoinAt === null) fail('rejoin did not happen');
if (!inj.desync || inj.desync.tick > 630) fail('injected desync was not detected within 2 checkpoints: ' + JSON.stringify(inj.desync));
console.log(process.exitCode ? 'NET TEST FAILED' : `OK: lockstep net test passed in ${((Date.now() - T0) / 1000).toFixed(1)} s`);
