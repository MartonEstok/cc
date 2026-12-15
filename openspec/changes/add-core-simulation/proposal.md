## Why
Everything else (netcode, units, weapons, AI) depends on a deterministic, fast simulation core. It must be built and proven (replay hash equality across browsers) before gameplay is layered on.

## What Changes
- New Rust crate `sim` compiled to Wasm with a fixed 15 Hz tick (66.6 ms), fixed-point math, seeded PRNG.
- Entity storage, spatial hash, terrain grid with passability, flow-field + A* hybrid pathfinding.
- Command queue API and per-tick state hash for desync detection.
- Headless runner and replay recorder/verifier tool.

## Impact
- New capability: `simulation`.
- Out of scope: any unit/building content, rendering, networking.
