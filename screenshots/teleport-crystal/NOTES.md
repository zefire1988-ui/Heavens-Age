# Teleport crystal: screenshots and draw-cost note

Images are from the running game (guest hero "Tester", Hearthvale citadel on continent 0, Vardfjell) at the
**Ultra** preset (4K quality: 4096 px crystal detail and roughness maps, 4096 shadow maps, full post effects),
1920 x 1080, taken with the game's own camera frozen for the still.

| File | View | What it shows |
| --- | --- | --- |
| `close-view-ultra.jpg` | Close view | The crystal floating 0.55 m above the court paving: tall slim double-terminated body (3.8 m), 12-sided flat facets, pale cyan glass shell with light rims, deep blue faceted inner core, soft halo and light pool on the paving. The hero stands at the landing spot beside it and the prompt "Use Teleport Crystal" is shown. Hearthvale hall keep and walls behind. |
| `town-view-ultra.jpg` | Town view | The crystal in the grand court of the Hearthvale citadel, beside the market stall, banner pole, brazier and the citadel hall steps, with the citadel keep, wall, gate and mountain skyline. The hero and prompt are in view; the light pool sits on the paving under the crystal. |

The crystal is the same mesh, materials and scale in all nine citadels (shared geometry, shared materials, same
court spot in local coordinates: x = 19.5 m, z = -20.5 m, clear of the well, the four market stalls, the waystone,
the central hall, the corner braziers and banners, and both avenue lanes).

## Added draw cost

Measured in the running game with `renderer.info` (whole frame, same camera, crystal shown vs hidden), plus the
crystal's own geometry counts.

| | Draw calls added | Triangles added |
| --- | --- | --- |
| Crystal itself (one scene pass) | 4 (shell, core, halo sprite, light pool) | 340 (shell 240, core 70, pool 28, halo 2) |
| Full frame, Ultra 1920 x 1080 | +10 calls (626 vs 616) | +948 (596,660 vs 595,712 = +0.16 %) |
| Full frame, Low tier | +5 calls (165 vs 160) | +606 (193,223 vs 192,617 = +0.31 %) |

No new lights (no shader recompiles, no extra per-pixel light cost), no new shadow casters, no new VFX passes.
The crystal is one shared geometry set and one shared material set; only one citadel crystal is on stage at a time
(one capital per continent). Its motion (turn 0.22 rad/s, float +/-0.11 m, light pulse) writes scalar rotation,
position and opacity values only - no allocations per frame.

## Assets

- `public/crystal4k/4k/crystal_d.webp`, `crystal_r.webp`: 4096 x 4096 detail and roughness maps (desktop high/ultra).
- `public/crystal4k/1k/crystal_d.webp`, `crystal_r.webp`: 1024 x 1024 light set (phones and low/medium tiers).
- Rebuild with `npm run crystal4k:build` (procedural, no downloads).
