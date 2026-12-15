# Ironveil: roadmap (planning only, nothing is built yet)

"Ironveil" is a working title. The game is a Generals-style RTS: base building, harvesting, combined-arms armies and superweapons (including a nuke with a multi-stage animation). Everything is original: names, factions, art and sound. No EA or C&C assets, names or trademarks. All art and audio are generated in code.

## 1. Recommendation: browser, Rust/Wasm sim, Three.js
| Option | Pros | Cons |
|---|---|---|
| **Browser (recommended)** | Matches Kapitál and Lotus Racing; hosting is free on GitHub Pages; join by link, no install; works on iPad | WebGL2 perf ceiling; WebRTC NAT quirks; Safari audio/timer quirks |
| Native (Unity/Godot/Bevy) | Best raw performance, WebGPU-class features, easier big-asset pipeline | Install friction, app-store/signing, no instant "send a link" play, iPad needs a store build |
| Hybrid (browser now, Tauri wrapper later) | Keeps browser reach, optional native later | Extra packaging work, only worth it if perf demands |

Chosen stack: **Rust -> Wasm** for the simulation (fixed-point, deterministic), **TypeScript + Vite + Three.js** for rendering/UI with **WebGPU as the primary high-fidelity path and WebGL2 as fallback** (decided 2026-12-15: iPad first and fidelity over speed; verify WebGPU on Marton's iPad in M0), and **WebRTC DataChannels** for play.

**No lobby service (decided 2026-12-15).** For 1v1 with a friend the only thing needed is the WebRTC handshake. We reuse the free public PeerJS broker, as Lotus Racing does: the host gets a short code or link, the friend opens it, and the game connects directly. No server to run or pay for, no accounts. A relay, public lobby list or quick match is only worth building if direct connections fail often or the game goes public. Fallback if the broker is blocked: copy/paste or QR handshake.

Networking model: **deterministic lockstep**. Only commands are exchanged (a few hundred bytes/s), so hundreds of units are cheap on the wire. Cost: the sim must be bit-exact across browsers, so no floats in simulation code, seeded RNG, ordered iteration, and a state hash every second for desync detection.

## 2. Realistic scope
A full Generals clone (3 sides x 9 generals, campaigns, ~100 units, ranked ladder) is a multi-year team effort. The MVP target for one person with Claude is:
- 1 map (plus 2 later), 2 original factions, 8 units each, 10 structures, 1v1 online by join code, skirmish AI, one superweapon (nuke) plus one smaller strike, HU/EN UI, iPad-playable.
Everything else is explicitly post-MVP.

## 3. Milestones
| M | Goal | OpenSpec changes | Done when |
|---|---|---|---|
| M0 | Foundations | add-core-simulation, add-rendering-engine (scaffold) | Headless sim replays give identical hashes in Chrome/Safari/Firefox; a camera flies over procedural terrain; Pages deploy works |
| M1 | **Playable vertical slice** (single-player vs. dummy) | add-units-and-economy, add-base-building, add-ui-and-controls (core) | Build base, harvest, make units, fight on one map, win/lose |
| M2 | **Nuke slice** + skirmish AI | add-special-weapons, add-skirmish-ai, add-procedural-audio | Silo charges, strike launches, full animation sequence at target fps, interceptor works, AI opponent usable |
| M3 | **Online 1v1** | add-multiplayer-netcode, add-direct-match-join | Two people on different networks finish a match with no desync; replays save |
| M4 | Depth and balance | remaining tasks in units/UI/AI | Second faction feels distinct, veterancy, touch UI, balance from 200 AI-vs-AI runs |
| M5 | Polish and release | rendering polish, optional WebGPU | Quality tiers, tutorial, settings, stats, 2-4 players, 3 maps |
Suggested order within M1 is strictly vertical: one unit type shooting another comes before any menu polish.

## 4. The nuke (summary; full design in `openspec/changes/add-special-weapons/design.md`)
Sim decides timing and damage (deterministic). Renderer plays: warning (siren, minimap ring) -> missile arc with trail -> white flash and bloom -> noise-warped fireball -> distortion shockwave ring that pushes debris and units -> mushroom cloud from ~200 soft billboards with curl noise -> instanced debris and scorch decals -> lingering ash and green radiation zone. Budget: <=3000 particles, 1 draw call per system, 2 extra full-screen passes only during the effect, pre-warmed shaders, Low/Med/High tiers (Low keeps all stages simplified). Fidelity decision: the budget above is the iPad *High* tier target and the realistic-modern look (PBR-style materials, soft shadows, volumetric-style smoke, heat distortion, motion blur on projectiles) is the goal even if it costs schedule; laptop gets higher tiers on top. The effect is a pure function of (time since impact, seed) so replays and late joiners match.

## 5. Procedural art and audio plan
- Models: parametric kit (hull boxes, wedge armour, turrets, tracks/wheels, rotor discs, building modules) with faction palettes and team colour. Instanced; no skeletal animation (turret rotation, recoil, bobbing).
- Terrain: seeded noise heightmap, slope/height splat shader, generated roads and ore fields.
- Audio: WebAudio synthesis (noise bursts, filters, envelopes), no samples; no voice acting, subtitles in HU/EN.
- Colours: own faction palettes; Marton's brand colours are not used.

## 6. Risks
| Risk | Mitigation |
|---|---|
| Determinism bugs across browsers | Fixed-point only, golden-hash CI, cross-browser test in M0 before anything else |
| Pathfinding/perf with many units | Flow fields, per-tick budget, headless benchmarks |
| NAT/WebRTC failures | Test early in M3; relay (needs TURN or own service) only if real failures show up |
| Procedural art looks bland | Strong silhouettes, team colour, lighting and post-processing; invest in VFX and readability first |
| Scope creep | Hold to MVP list; every new feature needs an OpenSpec change |
| iPad performance, Safari WebGPU and audio quirks | iPad is the reference device: test every milestone, thermal throttling check in 10 min sessions, WebGL2 fallback |
| Balance with no playtesters | AI-vs-AI batch stats, data-driven stats, quick patches |
| IP/legal | Original names and assets only; keep the "no EA/C&C" rule in `openspec/config.yaml` |
| Sandbox limits (headless Chrome ~20 fps, some hosts blocked) | Real perf numbers must be measured on Marton's devices |

## 7. Decisions so far (Marton, 2026-12-15)
- Reference device: M1 iPad Pro; WebGPU in Safari needs a recent iPadOS, checked in M0 along with per-tab memory limits.
- Names Ironveil, Meridian Accord and Karsk Pact are OK. 1v1 only for release one. Realistic modern look. iPad first. Longer schedule is fine if it buys fidelity. No lobby service.
- Still open (not blocking): public play vs. friends only (assumed friends only), and how realistic vs. readable at RTS zoom (assumed: realistic materials and effects, strongly readable silhouettes).

## 8. Device check result (2026-12-15, M1 iPad Pro, Safari 27.2)
- `navigator.gpu` present. Wasm determinism hash matched native Rust and Node/V8 (`7652958560049642147`): first Safari/JavaScriptCore confirmation.
- 2000 animated instances held a steady 60.0 fps from t=825 s to t=975 s: no thermal throttling seen at this load.
- Caveat: the screenshot cut off the "Renderer backend" line, so WebGPU vs. WebGL2 fallback is still unconfirmed. Safari reports a desktop-class Mac user agent on iPad. The load is light; the nuke and a 500-unit battle still need their own stress tests.

### Terrain scene check (same day, iPad, Brave on iPadOS 18.7, Safari engine 27.2.1)
- `Renderer backend: WebGPU` confirmed; Determinism PASS with the same hash; 500 Wasm-simulated units on terrain with shadows held 60.0 fps from t=10 s to t=65 s (38.5 fps during the first 5 s warm-up). WebGPU works on iPadOS 18.7 here, so no WebGL2 fallback is needed on the reference device.

## 9. Progress (updated 2026-12-15)
- **M0 done.** Deterministic Rust/Wasm sim, replay verify, headless runner, CI + Pages, iPad WebGPU 60 fps check.
- **M1 mostly done and playable at the Pages URL:** simulation-owned terrain, flow-field pathing, separation, combat with projectiles, economy (ore, harvesters, refinery), production queues, building placement with power and tech tree, sell, built-in AI (easy/normal/hard), minimap, Hungarian/English UI, tap controls for iPad.
- **M1 gaps:** fog of war, box select, rally points, repair, model polish (units are still boxes), audio. Roster is 3 units and 5 structures with one shared look, not yet 2 distinct factions.
- **Next: M2** nuke slice (silo, charge, strike rules, interceptor, multi-stage VFX), AI superweapon use, procedural audio.

## 10. Working agreements
Short time-capped test runs, regular progress updates, small changes via OpenSpec (`openspec/changes/<id>/`), and each milestone ends with something Marton can open and play via a link.
