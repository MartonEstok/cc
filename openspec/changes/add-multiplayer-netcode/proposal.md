## Why
Online play is the core promise. Lockstep keeps bandwidth tiny (commands only) and supports hundreds of units.

## What Changes
- Lockstep protocol: input delay (adaptive 2-6 ticks), per-tick command exchange, stall/wait handling.
- WebRTC DataChannel transport (unreliable-ordered off; use reliable ordered); relay fallback deferred (only if direct connections fail in practice).
- Desync detection UI, reconnect for dropped peers, observer/spectator joins.
- Replay file = seed + map + command log.

## Impact
- New capability: `netcode`. Depends on `simulation`.
- Out of scope: dedicated authoritative servers, anti-cheat beyond hash checks, rollback netcode.
