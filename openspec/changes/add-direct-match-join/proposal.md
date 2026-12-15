## Why
A 1v1 with a friend only needs a way to connect two browsers. A lobby/matchmaking service would add hosting, cost and abuse handling for no MVP benefit (decided with Marton, 2026-12-15; replaces the earlier add-lobbies-matchmaking proposal).

## What Changes
- Host creates a match and gets a short code and share link; guest opens it and connects peer-to-peer via the free public PeerJS broker (same approach as Lotus Racing).
- Pre-game screen: faction, colour, map, ready; host's settings and seed distributed to both.
- Fallback handshake by copy/paste or QR code if the broker is unreachable.
- Rejoin token for reloads (works with netcode catch-up).

## Impact
- New capability: `match-join`. Depends on `netcode`.
- Out of scope: own server, public lobby list, quick match, accounts, ranked, relay/TURN (revisit only if direct connections fail in practice).
