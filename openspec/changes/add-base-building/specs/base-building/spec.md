## ADDED Requirements
### Requirement: Placement
Players SHALL place structures only on valid terrain within their base radius, with a live legality preview.
#### Scenario: Invalid spot
- **WHEN** the cursor is over water or too near another structure
- **THEN** the ghost is shown red and placement is rejected

### Requirement: Tech prerequisites
Structures and units SHALL require their prerequisite structures to exist.
#### Scenario: Locked unit
- **WHEN** the prerequisite is destroyed
- **THEN** dependent items are greyed out and queued items pause

### Requirement: Production queues
Each production structure SHALL have a queue with rally point; credits are spent progressively.
#### Scenario: Insufficient funds
- **WHEN** credits run out mid-build
- **THEN** progress pauses until funds are available

### Requirement: Sell and repair
Players SHALL be able to sell structures for a partial refund and repair damaged ones for credits.
#### Scenario: Sell
- **WHEN** a structure is sold
- **THEN** 50% of its cost is refunded and a short deconstruct animation plays
