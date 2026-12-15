// Thin loader for the Rust/Wasm simulation.
export async function loadSim(url) {
  const { instance } = await WebAssembly.instantiateStreaming(fetch(url), {});
  const s = instance.exports;
  const hash = () => (BigInt(s.sim_hash_hi() >>> 0) << 32n) | BigInt(s.sim_hash_lo() >>> 0);
  // Copy positions (tile units, float) out of Wasm memory. Render-only; never fed back into the sim.
  const positions = (out) => {
    const n = s.sim_count();
    const ptr = s.sim_snapshot();
    const v = new Int32Array(s.memory.buffer, ptr, n * 2);
    for (let i = 0; i < n * 2; i++) out[i] = v[i] / 65536;
    return n;
  };
  return { ...s, hash, positions };
}
// Same scenario as the Rust golden test and tools/check-determinism.mjs.
export const GOLDEN = 7652958560049642147n;
export async function determinismCheck(url) {
  const s = await loadSim(url);
  s.sim_init(42, 0, 500);
  for (let id = 0; id < 500; id++) s.sim_command_move(3, id, (100 + (id % 50)) << 16, 200 << 16);
  s.sim_step(600);
  const h = s.hash();
  return { ok: h === GOLDEN, hash: h.toString() };
}
