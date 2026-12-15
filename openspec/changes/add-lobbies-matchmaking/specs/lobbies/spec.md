## ADDED Requirements
### Requirement: Join by code or link
A host SHALL be able to create a lobby and share a short code or URL; guests join without an account.
#### Scenario: Friend joins
- **WHEN** a guest opens the lobby link
- **THEN** they appear in the lobby within 2 s and can pick a faction

### Requirement: Ready check and start
The match SHALL start only when all players are ready, distributing seed, map and settings to all clients.
#### Scenario: Start
- **WHEN** all players press ready and the host starts
- **THEN** all clients begin tick 0 with identical seed, map and player slots

### Requirement: Public list and quick match
Players SHALL be able to browse public lobbies and queue for a 1v1 quick match.
#### Scenario: Queue pairing
- **WHEN** two players queue for 1v1
- **THEN** they are placed into a lobby together within 5 s of the second joining

### Requirement: Lobby hygiene
Lobbies SHALL expire when idle and the service SHALL rate limit requests.
#### Scenario: Idle lobby
- **WHEN** a lobby has no activity for 30 minutes
- **THEN** it is deleted
