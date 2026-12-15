## Why
Players need to find each other without accounts or servers that cost much.

## What Changes
- Lobby service (Cloudflare Worker + Durable Object, or Node ws): create/join by 5-letter code or link, list public games, ready check, faction/colour/team/map selection.
- Signalling for WebRTC and relay fallback.
- Quick match queue (1v1) with simple rating (post-MVP), rejoin token, name entry (no accounts initially).
- Basic abuse controls: rate limits, kick, lobby TTL.

## Impact
- New capability: `lobbies`. Depends on `netcode`.
- Out of scope: accounts/login, ranked ladders, chat moderation tooling, payments.
