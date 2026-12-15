// Runs the Wasm sim in Node (V8) and compares with the native Rust golden hash.
import { readFileSync } from 'node:fs';
const wasmPath = process.argv[2] ?? 'target/wasm32-unknown-unknown/release/sim.wasm';
const GOLDEN = 7652958560049642147n;
const { instance } = await WebAssembly.instantiate(readFileSync(wasmPath), {});
const s = instance.exports;
s.sim_init(42, 0, 500);
for (let id = 0; id < 500; id++) s.sim_command_move(3, id, (100 + (id % 50)) << 16, 200 << 16);
s.sim_step(600);
const h = (BigInt(s.sim_hash_hi() >>> 0) << 32n) | BigInt(s.sim_hash_lo() >>> 0);
console.log('tick', s.sim_tick(), 'hash', h.toString());
if (h !== GOLDEN) { console.error('MISMATCH vs native golden', GOLDEN.toString()); process.exit(1); }
console.log('OK: Wasm (V8) matches native Rust hash');
