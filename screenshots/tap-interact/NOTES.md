# Tap / click to interact: NPCs and teleport crystal

Branch: `tap-interact`

One pointer ray picks the target on a short tap or click release. It checks NPCs and the citadel teleport crystal
first, then monsters, then the ground. Only a hit inside the prompt range reacts (NPC talk range 4.0 m, crystal
5.5 m). A tap or click on an NPC or crystal out of range does nothing: no move order, no attack order.
The tap and the click set the same target and call the existing `interact()` path (the E key and the prompt
button use that path too). No second copy of the NPC talk or crystal panel logic exists.

## Screenshots

| File | View | Action | Result |
| --- | --- | --- | --- |
| `desktop-npc.png` | Desktop, 1280 x 800 | Mouse click on Banker Keeper Yrsa at 2.9 m | Bank panel opens; no move target, no attack target |
| `desktop-crystal.png` | Desktop, 1280 x 800 | Mouse click on the teleport crystal at 1.2 m | Teleport Crystal panel opens with all 9 crystals |
| `phone-tap-npc.png` | Phone size, 390 x 844 | Touch tap on Banker Keeper Yrsa at 2.9 m | Bank panel opens; no move target, no attack target |
| `phone-tap-crystal.png` | Phone size, 390 x 844 | Touch tap on the teleport crystal at 3.3 m | Teleport Crystal panel opens; no move target |

The phone touches were real touch events (`touchstart` then `touchend`) on the game canvas. The desktop clicks
were real left-button press and release on the game canvas.

## Checks

- `npx tsc --noEmit`: pass.
- `npm test`: 316 / 316 pass. New `tests/tapInteract.test.ts` has 5 tests: in-range NPC and crystal hits,
  out-of-range no-op, pick order (nearest NPC or crystal on the ray, then monsters, then ground), shared
  `interact()` path, and one raycast on release only.
- `npm run build`: pass.

## Cost

- No per-frame work: the pick runs only in `handleClick`, which fires on the short tap or click release signal.
- One reused `THREE.Raycaster` and one `intersectObjects` call per tap or click, against the nearest NPC and
  crystal groups only (23 NPCs and 1 crystal in Hearthvale).
- No new draw calls, lights, textures or geometry. The crystal light pool and halo are marked `noPick`, so a tap
  on the paving beside the crystal still moves the hero.
