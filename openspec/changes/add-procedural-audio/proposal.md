## Why
Without sound files the game still needs convincing gunfire, explosions and the nuke.

## What Changes
- WebAudio synthesis library: noise bursts + filters + envelopes for weapons, explosions; oscillators for UI; synthesised siren, whine and sub-boom for superweapons.
- Positional audio with distance attenuation and voice limiting; simple procedural ambient music loop per faction; unit acknowledgements as synthesised blips/robotic voice-less cues (no voice acting; text subtitles HU/EN).

## Impact
- New capability: `audio`. Depends on `rendering-engine`.
- Out of scope: recorded voice, licensed music.
