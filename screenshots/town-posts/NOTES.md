# Remove the round-topped posts in the Vardfjell training yard

## What was removed
Three wooden target posts ("training dummies"), each a timber post with a round target disc on top.
They stood inside the square fence of wooden pegs in the training yard (north-east quarter) of the
first citadel town, Vardfjell (Hearthvale). The request said "two" posts; the code built three of the
same round-topped post at that spot, so all three are gone and none is left inside the peg square.

## Where it was built
- `src/world/citadelLayout.ts`, in `buildAvenuesAndCourt` (called from `buildCitadelLayout`):
  the training yard loop that made `training-dummy` groups at yard offsets `(-12, -12)`, `(0, -10)`
  and `(12, 8)` from the yard centre (world-local 146,-80 / 158,-78 / 170,-60 in the citadel).
- The loop now runs only for citadel id != 0. Vardfjell (id 0) keeps the peg fence (`training-fence`),
  the sand pad and all other props. The other eight citadels are unchanged.

## Also changed
- `tests/citadelLayout.test.ts`: new test says Vardfjell keeps the peg fence and has no target posts.
- `tests/townGround.test.ts`: `training-dummy` is no longer a required prop kind for every citadel.
- `screenshots/town-posts/before.jpg`: same spot before the change, with the three target posts.
- `screenshots/town-posts/after.jpg`: live game (Ultra, 1920x1080), same training yard, peg fence
  and empty sand pad, no round-topped posts.

## Checks
- `npx tsc --noEmit`: pass.
- `npx tsx --test tests/citadelLayout.test.ts tests/townGround.test.ts`: 14/14 pass.
- Full `npm test`: 306/306 pass (EXIT=0).
- `npm run build`: pass (EXIT=0); one old warning about `src/systems/inventory.ts` remains.
- Live game: Vardfjell citadel now has 0 `training-dummy` groups and 1 `training-fence` group.
