## Why
Base building and tech progression define the RTS loop between fights.

## What Changes
- Construction yard deploys; placement grid with legality preview (terrain, spacing, adjacency to existing base radius).
- MVP structures: command center, power plant, refinery, barracks, vehicle factory, airfield (1 air unit), defense turret, anti-air site, tech lab, superweapon silo.
- Tech tree via prerequisites; sell and repair; build queues per factory with rally points.
- Destruction: structures have damage states and collapse animation; chain explosions for power plants.
- Capture-by-infantry deferred.

## Impact
- New capability: `base-building`. Depends on `units-economy`.
- Out of scope: walls/gates, naval yards, garrisonable civilian buildings.
