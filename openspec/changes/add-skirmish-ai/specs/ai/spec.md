## ADDED Requirements
### Requirement: Deterministic AI player
The AI SHALL issue only normal commands from within the simulation tick so that all clients compute identical AI behaviour.
#### Scenario: Replay with AI
- **WHEN** a match with an AI is replayed
- **THEN** the AI makes the same decisions at the same ticks

### Requirement: Difficulty levels
The AI SHALL offer Easy, Normal and Hard levels differing in reaction time, build speed and tactics; resource bonuses are not used on Normal.
#### Scenario: Easy AI
- **WHEN** a new player faces Easy AI
- **THEN** the AI attacks no earlier than 8 minutes with small waves

### Requirement: Headless batch play
Developers SHALL be able to run AI-vs-AI matches headlessly to collect win-rate statistics per faction.
#### Scenario: Balance report
- **WHEN** 200 AI-vs-AI matches are run
- **THEN** a report of win rates, game length and unit usage is produced
