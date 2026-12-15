## ADDED Requirements
### Requirement: Superweapon charge and launch
A superweapon silo SHALL charge for a fixed time, after which the owner MAY select a target point; all players see a countdown once launched.
#### Scenario: Launch
- **WHEN** the owner selects a target on a charged silo
- **THEN** all players see a warning and countdown, and impact occurs at the scheduled tick on every client

### Requirement: Deterministic strike effects
Strike damage SHALL be computed in the simulation with falloff by distance and SHALL apply identically on all clients.
#### Scenario: Blast radius
- **WHEN** a strike impacts
- **THEN** units at the centre are destroyed, units at the edge take partial damage, and a radiation zone starts

### Requirement: Radiation aftermath
A radiation zone SHALL damage infantry over time and prevent harvesting for its duration.
#### Scenario: Zone expiry
- **WHEN** the zone timer ends
- **THEN** damage stops and the visual overlay fades out

### Requirement: Interception
An anti-ballistic structure SHALL be able to destroy an incoming missile when it is in range during flight.
#### Scenario: Intercepted
- **WHEN** a missile flies through a ready interceptor's coverage
- **THEN** it detonates harmlessly high in the air with a small visual effect

### Requirement: Multi-stage nuke visuals
The renderer SHALL present the strike as warning, missile flight, flash, fireball, shockwave, mushroom cloud, debris and lingering aftermath within the performance budget.
#### Scenario: Quality tiers
- **WHEN** the quality setting is Low
- **THEN** a simplified version of all stages still plays and the frame rate stays above 30 fps on the reference device

#### Scenario: Late observer
- **WHEN** a spectator joins 10 s after impact
- **THEN** the aftermath stage is rendered consistently with other clients
