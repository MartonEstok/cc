# Project context

Working title: **Ironveil**. An original, browser-based, multiplayer real-time strategy
game in the spirit of modern-era base-building RTS games: harvest resources, build a
base, tech up, command combined-arms armies, and unlock devastating special weapons
(including a nuclear-style strategic missile).

## Principles
1. **Original IP only.** Own factions, unit names, art, audio. Gameplay genre is the only inspiration.
2. **Deterministic lockstep.** Only commands cross the network; every client simulates identically.
3. **Procedural everything.** Meshes from primitives/lathe/extrusion, textures from noise, audio from synthesis.
4. **Vertical slice first.** One map, two factions, ~8 units, ~8 buildings, one superweapon, 1v1.
5. **Bilingual UI** (Hungarian, English).

## Stack
- `sim/` Rust -> Wasm, fixed-point (Q16.16), ECS-lite, flow-field pathfinding, command log + state hash.
- `client/` TypeScript, Vite, Three.js (WebGPU primary, WebGL2 fallback; iPad is the reference device), instanced rendering.
- `net/` WebRTC DataChannel (lockstep); relay only if needed later.
- `server/` none planned: signalling via public PeerJS broker (no own lobby service).
- `tools/` headless sim runner, replay verifier, desync fuzzer, map/asset generators.

## Conventions
- Specs live in `openspec/specs/<capability>/spec.md`; changes in `openspec/changes/<id>/`.
- Each change maps to a milestone in `docs/PLAN.md`.
- Sim code has no `f32/f64`, no `std::time`, no `HashMap` iteration in logic (use ordered maps / indices).
- Tests: Rust unit tests + golden replay hashes in CI; keep CI runs under ~3 minutes.

## Out of scope (initially)
Campaign, ranked ladder, mobile phone UI, mod tools, user-generated maps editor, 3+ factions.
