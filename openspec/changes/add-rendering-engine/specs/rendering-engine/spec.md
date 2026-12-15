## ADDED Requirements
### Requirement: Procedural visuals only
All meshes, textures and effects SHALL be generated in code at load time without external art assets.
#### Scenario: Offline load
- **WHEN** the game loads with network limited to its own origin
- **THEN** all visuals render without fetching image or model files

### Requirement: Scalable unit rendering
The renderer SHALL draw at least 500 units and 150 structures at 60 fps on the reference laptop (iPad Low tier targets 30 fps) at Medium quality using instancing.
#### Scenario: Large battle
- **WHEN** 400 units fight on screen
- **THEN** frame time stays under 16.7 ms on the reference laptop (iPad Low tier targets 30 fps)

### Requirement: Render/sim separation
Rendering SHALL interpolate between ticks and SHALL NOT modify simulation state.
#### Scenario: Low frame rate
- **WHEN** the device renders at 20 fps
- **THEN** simulation tick rate and results are unchanged

### Requirement: Quality tiers
The user SHALL be able to choose Low, Medium or High quality, and the game SHALL pick a default by a short startup benchmark.
#### Scenario: Weak device
- **WHEN** the benchmark measures under 30 fps
- **THEN** Low is selected and shadows/post-processing are reduced
