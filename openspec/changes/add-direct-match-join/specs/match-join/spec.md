## ADDED Requirements
### Requirement: Join by code or link
A host SHALL be able to create a match and share a short code or URL; the guest joins without an account or installing anything.
#### Scenario: Friend joins
- **WHEN** the guest opens the link
- **THEN** both players see each other in the pre-game screen within 5 s

### Requirement: Synchronised start
The match SHALL start only when both players are ready, with identical seed, map and settings.
#### Scenario: Start
- **WHEN** both press ready
- **THEN** both clients begin tick 0 together

### Requirement: Broker-less fallback
If the broker is unreachable, the players SHALL be able to connect by exchanging a code or QR image.
#### Scenario: Broker blocked
- **WHEN** the broker connection fails
- **THEN** the UI offers the manual handshake

### Requirement: Reload rejoin
A player who reloads mid-match SHALL be able to rejoin using a stored token.
#### Scenario: Reload
- **WHEN** the page is reloaded within 60 s
- **THEN** the player rejoins and catches up
