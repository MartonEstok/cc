## ADDED Requirements
### Requirement: Selection and orders
Players SHALL select units by click, box, double-click and control groups, and issue orders by right-click or hotkey.
#### Scenario: Control group
- **WHEN** the player presses Ctrl+1 with units selected and later presses 1
- **THEN** the same units are selected again and double-press centres the camera on them

### Requirement: Bilingual interface
All user-facing text SHALL come from Hungarian and English tables and be switchable at runtime.
#### Scenario: Switch language
- **WHEN** the player selects Magyar in settings
- **THEN** all menus, tooltips and notifications update without reloading, including characters such as ő and ű

### Requirement: Touch support
The UI SHALL be fully playable on a tablet with touch controls.
#### Scenario: iPad play
- **WHEN** the game runs on an iPad in landscape
- **THEN** selection, camera pan/zoom, building and ordering are possible without a keyboard

### Requirement: Minimap and alerts
A minimap SHALL show terrain, own and visible enemy units, and alerts for attacks and superweapon launches.
#### Scenario: Base under attack
- **WHEN** a structure is attacked outside the camera view
- **THEN** a ping appears on the minimap and an alert sounds, throttled to once per 10 s
