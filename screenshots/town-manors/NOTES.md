# Vardfjell manors: screenshots and draw-cost note

Images are from the running game (guest hero "Tester", Hearthvale citadel on continent 0, Vardfjell) at the
**Ultra** preset (4K quality: 4096 px town detail maps for plaster, stone, slate roof, timber, door, metal and
paving; 4096 shadow maps; full post effects), 1920 x 1080, with the game's own camera frozen for the still.

| File | View | What it shows |
| --- | --- | --- |
| `town-wide.jpg` | Wide town view | Aerial view over the west avenue. Medieval and Gothic manors line both sides of the avenue in two rows, with the keep, great hall, stave-spire landmark, grand court, teleport crystal and the wall behind. Paving, lamps, banners, benches and the road lanes stay clear. |
| `close-manors.jpg` | Close view (both kinds) | Foreground right: a medieval manor (dressed stone ground floor, jettied timber-framed plaster upper floor, shutters, hooded plank door, stone chimney, steep snow-covered slate roof). Centre: a Gothic manor (stepped corner buttresses with spire pinnacles, tall narrow pointed windows with stone tracery and stepped tympanum, pointed-arch portal with double plank door, wheel window in the front gable, steep roof with a central flèche, octagonal stair turret). The town hall, crystal and banners are behind. |
| `gothic-front.jpg` | Close view (Gothic front) | Front of a Gothic manor on the east avenue: pointed-arch portal, pointed windows, buttresses, gable wheel window, flèche and corner pinnacle, with the east gate and wall behind. |

## What was added

- 28 manors in Vardfjell only (first citadel): 15 medieval, 13 Gothic. They line the four avenues in two rows
  (front row facade about 18 m from the avenue centre line, back row about 42 m), with varied widths
  (11-15 m), depths (9-11 m), spacing (3-20 m) and handedness. No two overlap, none stands on an avenue lane,
  the grand court, a plaza, a role building or its door path, the keep, chapel, landmark, terraces, training
  yard, garden, outer bailey, service quarter, gates or any lamp, statue, brazier, banner, bench or planter.
  All stay inside the walls. The other eight citadels have no manors and are unchanged.
- Both kinds reuse the citadel's own materials (plaster wall, dressed stone, slate roof, timber, plank door,
  glass, iron, gold trim and snow) and the town 4K map set on high/ultra, 1K set on phones and low/medium.
  No new material, texture, light, sprite or shadow caster is created.

## Added draw cost

Citadel geometry measured from the built Vardfjell citadel before and after this change; whole-frame count is
from the running game at the wide view above, Ultra 1920 x 1080 (`renderer.info`).

| | Before manors | With 28 manors | Added |
| --- | --- | --- | --- |
| Citadel merge buckets (draw calls) | 31 | 31 | **0** |
| Merged static meshes | 127 | 127 | **0** |
| Glow sprites / lights | 15 | 15 | **0** |
| Citadel triangle count (all meshes) | 91,460 | 137,052 | **+45,592** (+49.9 %) |
| Merged static triangles | 52,678 | 98,270 | **+45,592** |
| Source pieces folded by mergeCitadel | 3,197 | 6,746 | +3,549 |

Per manor: medieval 1,544 triangles, Gothic 1,660 triangles. Run-time whole frame at the wide Ultra view:
1,110 draw calls, 818,812 triangles (includes terrain chunks, hero, sky, post chain and shadow passes).

The manors fold into the existing per-material buckets, so they add no draw calls and no per-manor material or
shader state. `tests/citadel.test.ts` keeps the 95k triangle cap for the other eight citadels and lets Vardfjell
use a 140k cap; the citadel mesh cap (130 meshes) and draw-bucket cap (80) stay the same.

## Footprint and walk rules

- `MANORS` and `manorFootprint` / `manorContains` live in `shared/citadelSpec.ts` (single source).
- The analytic floor field (`citadelField.ts`, `manors: true` for continent 0 only) blocks every manor
  footprint at wall height; avenue lanes, door strips and role doorways stay walkable.
- The ground flush audit (`townGround.ts`) tags each manor (`manor-medieval` / `manor-gothic`) and checks its
  base on the drawn floor (all 28 sit flush, gap 0.0 mm).
- Merged manors also get the near-camera fade shader through the shared materials and camera blocker boxes
  through the normal merge pass; no boom blocker sits on the spawn camera path.
