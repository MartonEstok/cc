## Decisions
- **Fixed-point Q16.16 integers** instead of floats: identical results on every JS engine/CPU. Trig via lookup tables; sqrt via integer routine.
- **Tick rate 15 Hz**, render interpolates at 60 fps. Commands scheduled for tick N+input_delay.
- **Entity layout**: struct-of-arrays, stable indices + generation, iteration in index order (no hash-order dependence).
- **Pathfinding**: per-destination flow fields cached for groups; local avoidance by separation steering in fixed-point.
- **State hash**: FNV/xxhash of positions, health, resources every 15 ticks; exchanged between peers.
- **Wasm boundary**: batch commands in, snapshot buffer out (typed array views), no per-entity calls.
## Risks
- Pathfinding cost with 300+ units: budget 2 ms per tick, amortise over frames.
- Saving/loading mid-game requires full serialisation; design struct layout for it from day one.
