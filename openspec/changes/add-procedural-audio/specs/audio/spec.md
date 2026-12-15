## ADDED Requirements
### Requirement: Synthesised sound only
All sound effects and music SHALL be synthesised at runtime without audio files.
#### Scenario: Offline audio
- **WHEN** the game runs without fetching audio assets
- **THEN** weapons, explosions, UI and ambient music all play

### Requirement: Voice limiting and positional mixing
The mixer SHALL cap concurrent voices and attenuate by distance from the camera.
#### Scenario: Big battle
- **WHEN** 200 units fire simultaneously
- **THEN** no more than 32 voices play and CPU audio load stays low

### Requirement: Nuke soundscape
The strike SHALL have a siren warning, launch roar, delayed boom scaled by distance, and radiation crackle.
#### Scenario: Distant impact
- **WHEN** the impact is far from the camera
- **THEN** the boom is delayed and low-passed accordingly
