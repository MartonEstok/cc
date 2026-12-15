## 1. M3 Online play
- [x] 1.1 Command wire format + lockstep scheduler with adaptive delay (client/src/net/lockstep.js; JSON frames, per-player adaptive delay 2-12 ticks)
- [x] 1.2 WebRTC transport (PeerJS; its default ICE list includes PeerJS's free TURN relays, so relay fallback is automatic) + same-device two-tab link
- [x] 1.3 Stall/waiting UI, drop handling (waiting banner after 0.5 s, 'end match' offer after 10 s), pause, surrender, chat
- [x] 1.4 Hash exchange every 15 ticks, desync screen and downloadable dump (`node tools/net-test.mjs --dump file.json` replays it)
- [x] 1.5 Reconnect via resend + catch-up, rejoin after a reload (peer sends history, sim fast-forwards). Spectator join: not done
- [ ] 1.6 Replay save/load
- [x] 1.7 Network simulation test harness (tools/net-test.mjs, in CI) + two-tab browser smoke test (tools/net-e2e.mjs)
