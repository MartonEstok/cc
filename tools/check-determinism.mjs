// Runs the Wasm sim in Node (V8) and compares with the native Rust golden hash.
import { readFileSync } from 'node:fs';
const wasmPath = process.argv[2] ?? 'target/wasm32-unknown-unknown/release/sim.wasm';
const GOLDEN = 62818994616034425n;
const { instance } = await WebAssembly.instantiate(readFileSync(wasmPath), {});
const s = instance.exports;
s.sim_init(42, 0, 500);
for (let id = 0; id < 500; id++) s.sim_command_move(3, id, 100 + (id % 10) * 3, 200);
s.sim_step(600);
const h = (BigInt(s.sim_hash_hi() >>> 0) << 32n) | BigInt(s.sim_hash_lo() >>> 0);
console.log('tick', s.sim_tick(), 'hash', h.toString());
if (h !== GOLDEN) { console.error('MISMATCH vs native golden', GOLDEN.toString()); process.exit(1); }
console.log('OK: Wasm (V8) matches native Rust hash');

// Nuke replay: the Wasm build must reproduce the native hashes stored in replays/nuke.txt
// (skirmish, AI on both sides, debug strike), including the blast front and radiation zone.
{
  const lines = readFileSync(new URL('../replays/nuke.txt', import.meta.url), 'utf8').split('\n').map((l) => l.trim().split(/\s+/));
  const get = (k) => lines.filter((p) => p[0] === k);
  const seed = BigInt(get('seed')[0][1]);
  s.sim_init_skirmish(Number(seed & 0xffffffffn), Number(seed >> 32n));
  for (const [, team, level] of get('ai')) s.sim_set_ai(+team, +level);
  for (const [, t, team, x, y, prep, flight] of get('strike')) s.sim_command_debug_strike(+t, +team, +x, +y, +prep, +flight);
  for (const [, t, team, x, y, prep, flight] of get('carpet')) s.sim_command_debug_carpet(+t, +team, +x, +y, +prep, +flight);
  const want = new Map(get('hash').map(([, t, hex]) => [+t, BigInt('0x' + hex)]));
  const ticks = +get('ticks')[0][1];
  let bad = 0;
  for (let t = 15; t <= ticks; t += 15) {
    s.sim_step(15);
    const hh = (BigInt(s.sim_hash_hi() >>> 0) << 32n) | BigInt(s.sim_hash_lo() >>> 0);
    if (hh !== want.get(t)) { console.error('nuke replay MISMATCH at tick', t); bad = 1; break; }
  }
  if (bad) process.exit(1);
  console.log(`OK: Wasm nuke replay matches native (${want.size} checkpoints)`);
}
