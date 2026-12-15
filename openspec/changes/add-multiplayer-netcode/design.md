## Decisions
- **Lockstep over rollback**: RTS state is large; rollback re-simulation is too costly. Input delay hides latency.
- **Topology**: 1v1 P2P via WebRTC (signalling by public PeerJS broker, see add-direct-match-join). Relay when ICE fails is post-MVP.
- **Host migration** not supported in v1; 1v1 has no host role during play.
- **Wire format**: compact binary (tick u32, player u8, command list). Typical < 200 bytes/s/player.
- **Pause/stall**: if a peer's commands for tick N are missing after 500 ms, show "waiting for player" and offer drop after 10 s.
## Risks
- Browser WebRTC needs STUN; TURN costs money. Mitigation: measure real failure rate in M3 before building any relay.
- Tab backgrounding throttles timers; detect and fast-forward catch-up (sim is fast) rather than stall.
