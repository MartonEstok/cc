## ADDED Requirements
### Requirement: Deterministic fixed-step simulation
The simulation SHALL advance in fixed ticks using only integer/fixed-point arithmetic and a seeded PRNG, so identical inputs yield identical state on all clients.
#### Scenario: Replay reproduces state
- **WHEN** a recorded command log and seed are replayed on two different browsers
- **THEN** the per-tick state hashes are identical for every tick

#### Scenario: No wall-clock dependence
- **WHEN** the simulation is run faster or slower than real time
- **THEN** the resulting state at tick N is unchanged

### Requirement: Command-driven input
The simulation SHALL accept player input only as timestamped commands (move, attack, build, produce, ability, stop).
#### Scenario: Command applied at scheduled tick
- **WHEN** a command is scheduled for tick N
- **THEN** it takes effect at the start of tick N for all clients

### Requirement: Pathfinding for large groups
The simulation SHALL path groups of at least 200 units across a 256x256 map within a 2 ms per-tick budget on a mid-range laptop.
#### Scenario: Group move around obstacles
- **WHEN** 100 units are ordered across a map with cliffs and water
- **THEN** all units reach the destination without passing through impassable tiles

### Requirement: Desync detection
The simulation SHALL expose a state hash every 15 ticks for peers to compare.
#### Scenario: Divergence flagged
- **WHEN** two peers report different hashes for the same tick
- **THEN** the session is marked desynced and a diagnostic dump is produced
