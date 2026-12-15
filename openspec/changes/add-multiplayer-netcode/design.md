## Decisions
- **Lockstep over rollback**: RTS state is large; rollback re-simulation is too costly. Input delay hides latency.
- **Topology**: 2-4 players full mesh P2P via WebRTC; relay (WebSocket via the lobby service) when ICE fails (symmetric NAT).
- **Host migration** not supported in v1; if the lobby host leaves mid-game, play continues (host only matters for lobby).
- **Wire format**: compact binary (tick u32, player u8, command list). Typical < 200 bytes/s/player.
- **Pause/stall**: if a peer's commands for tick N are missing after 500 ms, show "waiting for player" and offer drop after 10 s.
## Risks
- Browser WebRTC needs STUN; TURN costs money. Mitigation: relay fallback through own Worker (low volume).
- Tab backgrounding throttles timers; detect and fast-forward catch-up (sim is fast) rather than stall.
