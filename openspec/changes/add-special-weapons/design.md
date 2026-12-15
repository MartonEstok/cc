## Gameplay vs. visuals split
The sim decides *when* and *what* is hit (integers, deterministic): launch tick, impact tick, radius, damage per distance band, radiation zone. The renderer receives events (`StrikeLaunched`, `StrikeImpact`, `ZoneExpired`) and plays an effect timeline from the impact tick. VFX never influence game state.

## Nuke animation timeline (impact at T=0)
| Time | Stage | Technique |
|---|---|---|
| T-60..T-10 s | Warning | Siren (synth), red pulsing minimap ring, UI countdown, screen-edge indicator |
| T-20..T-2 s | Missile | Silo hatch opens, launch smoke plume, missile rises on a ballistic arc, glowing exhaust trail (ribbon + particles); camera ping, optional follow-cam |
| T-0.0 s | Flash | Full-screen additive white flash (~120 ms), bloom spike, brief screen-shake, dynamic point light |
| 0-1.5 s | Fireball | Expanding emissive sphere with domain-warped noise shader, heat distortion, orange-to-dark gradient, ground glow decal |
| 0-4 s | Shockwave | Ring mesh with refraction/distortion shader expanding to blast radius; units/props in the ring get a displacement impulse (cosmetic ragdoll/blast-away) and dust/debris kick-up; sound arrives delayed by distance |
| 1-8 s | Mushroom cloud | Volumetric-looking stem + cap from ~200 billboards/impostor particles with curl-noise, rising and toroidal roll; soft-particle depth fade |
| 0-10 s | Debris | Instanced chunks (500-1500) with ballistic motion and fire trails; scorch decals stamped into terrain texture |
| 8-45 s | Aftermath | Dark cloud drifts, ash particles, glowing crater, green-tinged radiation zone overlay with Geiger crackle audio; terrain tinted/charred |
Audio (synthesised): rising whine, sub-bass boom with low-pass tail, delayed crackle; no samples needed.

## Performance budget
- Target 60 fps on a mid laptop iGPU, 30 fps on iPad; degrade by quality tier (low: no volumetric cap noise, 80 billboards, no distortion).
- Max 3000 live particles for the nuke, one draw call per particle system (instanced), 2 full-screen passes (bloom + distortion) only during the effect.
- Effect pre-warmed (shaders compiled, buffers allocated) at match start to avoid first-use hitch.
- Timeline is a pure function of (time since impact, seed), so replays and late joiners render the same effect.
