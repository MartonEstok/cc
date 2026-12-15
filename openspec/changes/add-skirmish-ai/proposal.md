## Why
A scripted opponent is the fastest way to test balance, load-test the sim and give the first playable slice a meaningful opponent before multiplayer is ready. Also fills empty slots.

## What Changes
- Rule/utility-based AI running inside the sim as a deterministic player (same commands as humans, fog respected, no cheating by default).
- Build orders, expansion, army composition counter, attack waves, superweapon use, 3 difficulty levels.
- Headless AI-vs-AI batch runs for balance statistics.

## Impact
- New capability: `ai`. Depends on `units-economy`, `base-building`.
- Out of scope: learning-based/ML AI, campaign scripting.
