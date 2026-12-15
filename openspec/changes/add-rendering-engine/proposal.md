## Why
A readable, performant, fully procedural look is needed with no artist.

## What Changes
- Three.js WebGL2 renderer: RTS camera (pan, zoom, rotate-limited, edge scroll), heightmap terrain with splat shading, water, fog-of-war overlay, shadows (one cascade).
- Procedural models: units and buildings built from parametric primitives with per-faction palettes and team colour; LOD and GPU instancing for 500+ units.
- Particle system (instanced, GPU-driven where possible), decals, post-processing (bloom, tone map, distortion).
- Interpolated rendering between sim ticks; quality tiers (Low/Med/High); render never writes to sim state.
- Palette: faction palettes chosen independently of the owner's brand colours.

## Impact
- New capability: `rendering-engine`. Depends on `simulation`.
- Out of scope: WebGPU backend (evaluate at M5), skeletal animation (use procedural bobbing/turrets/tracks).
