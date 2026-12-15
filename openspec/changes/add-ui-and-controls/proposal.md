## Why
RTS play lives or dies on selection, hotkeys and information clarity.

## What Changes
- Mouse+keyboard: box select, double-click select-all-of-type, control groups (Ctrl+1..9), right-click context orders, attack-move, hotkeys, edge/WASD scroll, camera bookmarks.
- Sidebar build menu, minimap with pings and superweapon warnings, resource/power bars, selected-unit panel, tooltips, notifications.
- Touch/iPad profile (tap select, two-finger pan, on-screen command buttons), since Marton uses an iPad.
- i18n: Hungarian and English string tables, runtime switch, font with HU diacritics (ő, ű).
- Accessibility: colour-blind safe team colours, UI scale, remappable keys.
- UI styling uses its own palette, not the owner's brand colours.

## Impact
- New capability: `ui`. Depends on `rendering-engine`, `units-economy`.
- Out of scope: gamepad, voice chat.
