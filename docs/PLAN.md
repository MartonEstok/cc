# Ironveil: roadmap (planning only, nothing is built yet)

"Ironveil" is a working title. The game is a Generals-style RTS: base building, harvesting, combined-arms armies and superweapons (including a nuke with a multi-stage animation). Everything is original: names, factions, art and sound. No EA or C&C assets, names or trademarks. All art and audio are generated in code.

## 1. Recommendation: browser, Rust/Wasm sim, Three.js
| Option | Pros | Cons |
|---|---|---|
| **Browser (recommended)** | Matches Kapitál and Lotus Racing; hosting is free on GitHub Pages; join by link, no install; works on iPad | WebGL2 perf ceiling; WebRTC NAT quirks; Safari audio/timer quirks |
| Native (Unity/Godot/Bevy) | Best raw performance, WebGPU-class features, easier big-asset pipeline | Install friction, app-store/signing, no instant "send a link" play, iPad needs a store build |
| Hybrid (browser now, Tauri wrapper later) | Keeps browser reach, optional native later | Extra packaging work, only worth it if perf demands |

Chosen stack: **Rust -> Wasm** for the simulation (fixed-point, deterministic), **TypeScript + Vite + Three.js (WebGL2)** for rendering/UI, **WebRTC DataChannels** with a **WebSocket relay fallback**, and a tiny **lobby/signalling service** (Cloudflare Worker + Durable Object; free tier is enough). WebGPU is an optional upgrade after the slice proves out.

Networking model: **deterministic lockstep**. Only commands are exchanged (a few hundred bytes/s), so hundreds of units are cheap on the wire. Cost: the sim must be bit-exact across browsers, so no floats in simulation code, seeded RNG, ordered iteration, and a state hash every second for desync detection.

## 2. Realistic scope
A full Generals clone (3 sides x 9 generals, campaigns, ~100 units, ranked ladder) is a multi-year team effort. The MVP target for one person with Claude is:
- 1 map (plus 2 later), 2 original factions, 8 units each, 10 structures, 1v1 online, skirmish AI, one superweapon (nuke) plus one smaller strike, HU/EN UI, iPad-playable.
Everything else is explicitly post-MVP.

## 3. Milestones
| M | Goal | OpenSpec changes | Done when |
|---|---|---|---|
| M0 | Foundations | add-core-simulation, add-rendering-engine (scaffold) | Headless sim replays give identical hashes in Chrome/Safari/Firefox; a camera flies over procedural terrain; Pages deploy works |
| M1 | **Playable vertical slice** (single-player vs. dummy) | add-units-and-economy, add-base-building, add-ui-and-controls (core) | Build base, harvest, make units, fight on one map, win/lose |
| M2 | **Nuke slice** + skirmish AI | add-special-weapons, add-skirmish-ai, add-procedural-audio | Silo charges, strike launches, full animation sequence at target fps, interceptor works, AI opponent usable |
| M3 | **Online 1v1** | add-multiplayer-netcode, add-lobbies-matchmaking | Two people on different networks finish a match with no desync; replays save |
| M4 | Depth and balance | remaining tasks in units/UI/AI | Second faction feels distinct, veterancy, touch UI, balance from 200 AI-vs-AI runs |
| M5 | Polish and release | rendering polish, optional WebGPU | Quality tiers, tutorial, settings, stats, 2-4 players, 3 maps |
Suggested order within M1 is strictly vertical: one unit type shooting another comes before any menu polish.

## 4. The nuke (summary; full design in `openspec/changes/add-special-weapons/design.md`)
Sim decides timing and damage (deterministic). Renderer plays: warning (siren, minimap ring) -> missile arc with trail -> white flash and bloom -> noise-warped fireball -> distortion shockwave ring that pushes debris and units -> mushroom cloud from ~200 soft billboards with curl noise -> instanced debris and scorch decals -> lingering ash and green radiation zone. Budget: <=3000 particles, 1 draw call per system, 2 extra full-screen passes only during the effect, pre-warmed shaders, Low/Med/High tiers (Low keeps all stages simplified). The effect is a pure function of (time since impact, seed) so replays and late joiners match.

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
| NAT/WebRTC failures | Relay fallback via the lobby service; test early in M3 |
| Procedural art looks bland | Strong silhouettes, team colour, lighting and post-processing; invest in VFX and readability first |
| Scope creep | Hold to MVP list; every new feature needs an OpenSpec change |
| iPad performance and Safari quirks | Test on iPad each milestone; Low tier defaults |
| Balance with no playtesters | AI-vs-AI batch stats, data-driven stats, quick patches |
| IP/legal | Original names and assets only; keep the "no EA/C&C" rule in `openspec/config.yaml` |
| Sandbox limits (headless Chrome ~20 fps, some hosts blocked) | Real perf numbers must be measured on Marton's devices |

## 7. Open questions for Marton
1. Is "Ironveil" OK as a working title, and should the faction names stay Meridian Accord and Karsk Pact?
2. How many players for the first online release: 1v1 only (recommended) or up to 4?
3. Setting/tone: modern-realistic (closest to Generals) or a more stylised/near-future look?
4. Target device priority: iPad first, laptop first, or both equally?
5. Is a free-tier Cloudflare account acceptable for the lobby service (needs an account/API token later), or should it run on something else?
6. Public play or just you and friends? This affects lobby listing, abuse controls and anti-cheat effort.

## 8. Working agreements
Short time-capped test runs, regular progress updates, small changes via OpenSpec (`openspec/changes/<id>/`), and each milestone ends with something Marton can open and play via a link.
