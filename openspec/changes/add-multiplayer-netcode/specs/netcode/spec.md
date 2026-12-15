## ADDED Requirements
### Requirement: Lockstep command exchange
Clients SHALL exchange only player commands, and each client SHALL simulate tick N only after receiving all players' commands for tick N.
#### Scenario: Normal play
- **WHEN** two players with 80 ms round-trip play a match
- **THEN** both simulations remain in lockstep with no visible stutter beyond the input delay

#### Scenario: Missing commands
- **WHEN** a peer's commands are late by more than 500 ms
- **THEN** the client shows a waiting indicator and resumes automatically when commands arrive

### Requirement: Direct transport
The system SHALL connect the two peers via WebRTC and SHALL report a clear error if a direct connection cannot be established within 10 seconds.
#### Scenario: Strict NAT
- **WHEN** direct connection fails
- **THEN** the players see an explanatory message and the failure is logged so a relay can be justified later

### Requirement: Desync handling
The system SHALL compare state hashes and report desyncs.
#### Scenario: Hash mismatch
- **WHEN** hashes differ at tick N
- **THEN** both players are notified and a replay + state dump can be saved

### Requirement: Reconnect and replays
A dropped player SHALL be able to rejoin by receiving the seed and command log and fast-forwarding. Every match SHALL be saved as a replay.
#### Scenario: Rejoin
- **WHEN** a player reloads the page mid-match within 60 s
- **THEN** they rejoin at the current tick after catch-up
