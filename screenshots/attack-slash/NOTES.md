# Attack slash and cross slash: screenshots and cost note

All shots are from the running game in the Hearthvale avenue, 1440x900, captured at game clock frames (60 fps
stepping, hero faces away from camera towards the gate; the camera sits front-right of the hero). The blade trail
VFX is switched off in these stills so the sword pose stays readable. The hero is the Mercenary greatsword look.

## Slash (shape 3, clip 0.40 s, contact at p = 0.58)

| File | Progress | What it shows |
| --- | --- | --- |
| `slash-windup.jpg` | p = 0.33 | Sword raised high on the hero's side, chest opened right, weight back. |
| `slash-contact.jpg` | p = 0.58 | Contact frame: blade has swept down across the body to the front centre, body lunged forward, front foot planted. |
| `slash-follow.jpg` | p = 0.71 | Follow-through low on the other side before the step back and recover. |

## Cross slash (shape 4, clip 0.58 s, contact at p = 0.34)

| File | Progress | What it shows |
| --- | --- | --- |
| `cross-windup.jpg` | p = 0.23 | Wind-up: blade cocked high on the upper left. |
| `cross-contact.jpg` | p = 0.34 | Contact frame of the first sweep: blade crosses the front centre on its way from upper left to lower right. |
| `cross-sweep1.jpg` | p = 0.46 | End of the first sweep on the lower right. |
| `cross-chamber.jpg` | p = 0.63 | Short chamber up to the upper right for the second sweep. |
| `cross-sweep2.jpg` | p = 0.86 | End of the second sweep on the lower left; the two sweeps cross in front of the hero. |

## Animation cost before and after

Method: Node 22 + tsx benchmark on this VM, high-detail Mercenary rig, 15,000 calls of `rig.update(1/60, t, anim)`
plus `root.updateMatrixWorld(true)` per call; attack frames walk a full clip (p = 0..1) per shape, idle frames
breathe. Numbers are CPU time per call (ms per frame).

| Build | Attack avg | Attack p50 | Attack p95 | Idle avg |
| --- | --- | --- | --- | --- |
| Before (`bd0d798`, 3 shapes / 0.44 s) | 0.00956 | 0.00911 | 0.01319 | 0.00722 |
| After (5 shapes, slash 0.40 s, cross 0.58 s) run 1 | 0.00959 | 0.00763 | 0.01200 | 0.00694 |
| After run 2 | 0.01036 | 0.00749 | 0.01344 | 0.01028 |
| After run 3 | 0.01062 | 0.00752 | 0.01081 | 0.00968 |

The new shapes add about 0.0005-0.001 ms (0.5-1 µs) per frame at most, inside run-to-run noise; the animation
update is still about 0.01 ms per frame, far below a 16.7 ms 60 fps frame. No extra draw calls or textures: the
new shapes use the existing skeleton bones and existing blade-trail / slash VFX pools.
