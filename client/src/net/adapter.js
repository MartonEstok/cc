// Bridges the lockstep engine to the raw Wasm exports (no DOM; shared by the browser and tools/net-test.mjs).
// A wire command is [name, ...int args], e.g. ['attack_move', id, x, y]; it maps to sim_command_<name>(tick, ...args).

/** Commands whose first argument is a team; every other command's first argument is an entity id. */
export const TEAM_ARG = new Set(['produce', 'rally', 'build', 'debug_strike', 'debug_carpet']);
const META_ST = 7;

export function rawHash(s) { return (BigInt(s.sim_hash_hi() >>> 0) << 32n) | BigInt(s.sim_hash_lo() >>> 0); }

/**
 * Lockstep view of a raw sim. apply() drops commands a player may not give (another team's units or base,
 * unknown names, non-integer args). The check runs at the same tick with the same state on both sides,
 * so it is deterministic.
 */
export function simAdapter(s) {
  return {
    tick: () => s.sim_tick(),
    step: () => s.sim_step(1),
    hash: () => rawHash(s),
    apply(team, cmd) {
      if (!Array.isArray(cmd) || typeof cmd[0] !== 'string') return;
      const name = cmd[0], args = cmd.slice(1);
      const fn = s['sim_command_' + name];
      if (typeof fn !== 'function' || !args.length || args.some((v) => !Number.isInteger(v))) return;
      if (TEAM_ARG.has(name)) { if (args[0] !== team) return; }
      else {
        const id = args[0], n = s.sim_count();
        if (id < 0 || id >= n) return;
        const meta = new Int32Array(s.memory.buffer, s.sim_meta(), n * META_ST);
        if (meta[id * META_ST] !== team) return;
      }
      fn(s.sim_tick(), ...args);
    },
  };
}
