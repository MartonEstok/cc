## 1. M0 Foundations
- [x] 1.1 Cargo workspace, wasm build, size budget check (size budget check still to do)
- [x] 1.2 Q16.16 fixed-point type, sqrt, seeded PRNG (trig tables still to do)
- [ ] 1.3 Entity storage + spatial hash
- [x] 1.4 Terrain grid + deterministic A* (flow field built (~5 ms per 256x256 field, computed per group order not per tick); A* 256x256 corner-to-corner ~0.1 ms native)
- [x] 1.5 Command queue, tick loop, state hash (skeleton)
- [x] 1.6 Replay record/verify + golden-hash CI test ; headless runner: `cargo run -p sim --bin headless -- replays/sample.txt --verify`
- [ ] 1.7 Cross-browser determinism test: Chrome, Safari (iPad) PASS; Firefox dropped (Marton only cares about Chrome and Safari)
