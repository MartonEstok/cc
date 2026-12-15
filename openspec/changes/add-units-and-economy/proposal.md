## Why
Units, combat and a harvesting economy are the moment-to-moment gameplay.

## What Changes
- Data-driven unit definitions (RON/JSON compiled into the sim): hp, armor class, speed, weapon, cost, build time, prerequisites.
- Two original factions: **Meridian Accord** (high-tech, air and precision) and **Karsk Pact** (rugged, mass and demolition). MVP: 8 units each (infantry, anti-armour, scout vehicle, main tank, artillery, anti-air, harvester, builder/engineer).
- Resource economy: ore fields, harvester loop, refinery drop-off, credits, power (low power slows production).
- Combat: weapon types x armour classes damage matrix, projectiles, range/line-of-sight, fog of war, veterancy (3 ranks), stances.
- Orders: move, attack-move, guard, patrol, stop, retreat, garrison/capture (post-MVP).

## Impact
- New capability: `units-economy`. Depends on `simulation`.
- Out of scope: naval, helicopters beyond one air unit, campaign units, generals powers.
