## Why
Superweapons are the signature moments of the genre. The strategic missile ("Sunspear" for Meridian, "Hammerfall" for Karsk; original names) needs both a fair gameplay rule set and a convincing multi-stage animation.

## What Changes
- Superweapon silo with charge timer (e.g. 6 min), public countdown visible to all players once armed, target selection on the minimap/world.
- Strategic strike sim rules: launch delay, missile flight time (~20 s), blast radius with damage falloff, structure/unit damage, lingering radiation zone (damage over time, blocks harvesting) for ~45 s.
- Interceptable by a counter structure (anti-ballistic site) with a limited window.
- Second weapon for MVP+: orbital/air bombardment ("Skyfall", carpet strike) sharing the same targeting UI.
- VFX pipeline for the nuke (see design.md), strictly render-side.

## Impact
- New capability: `special-weapons`. Depends on `base-building`, `rendering-engine`.
- Out of scope: real-world nuclear accuracy; gore; chemical/bio weapons.
