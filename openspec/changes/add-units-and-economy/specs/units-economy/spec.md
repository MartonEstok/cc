## ADDED Requirements
### Requirement: Data-driven unit definitions
Units SHALL be defined in data files so balance can change without code changes.
#### Scenario: Balance tweak
- **WHEN** a unit's cost is changed in the data file and the sim is rebuilt
- **THEN** the new cost applies in-game and old replays are tagged with their data version

### Requirement: Harvesting economy
Harvesters SHALL automatically collect from resource fields and deliver to the nearest refinery.
#### Scenario: Autonomous harvest
- **WHEN** a harvester is built next to a refinery and a field
- **THEN** it loops harvest-deliver without orders and credits rise by the delivered amount

### Requirement: Combat with damage matrix
Damage SHALL depend on weapon type and target armour class, with projectile travel time and range limits.
#### Scenario: Counter relationship
- **WHEN** anti-armour infantry attack a tank and a tank attacks the same infantry
- **THEN** the anti-armour infantry deal more damage per cost than the tank deals to them

### Requirement: Fog of war
Players SHALL only see enemy units within their own units' or structures' sight radius, with explored terrain remembered.
#### Scenario: Hidden enemy
- **WHEN** an enemy unit is outside all vision
- **THEN** it is not rendered and cannot be targeted directly

### Requirement: Power
Structures SHALL consume power and low power SHALL slow production and disable certain buildings.
#### Scenario: Power shortage
- **WHEN** consumption exceeds generation
- **THEN** production speed is reduced and the UI shows a warning
