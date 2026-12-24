// Regression test for the camera-in-town bug: the camera must stop at a building's real wall face.
// Buildings use oriented boxes (yaw only). A box turned 45 degrees must not block points that are inside
// its axis-aligned bounding box but outside the real wall.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBlocker, blockerContains, anyBlockerContains } from '../shared/cameraBlock';

const PI = Math.PI;

test('camera blocker: a point inside the building box is blocked', () => {
  // A 15 x 7.5 x 10 citadel house at the world origin, facing along +z, base at y 0.
  const b = makeBlocker(0, 3.75, 0, 0, 7.5, 3.75, 5, 0, 0, 0);
  assert.equal(blockerContains(b, 0, 2, 0), true);
  assert.equal(blockerContains(b, 7.2, 2, 4.8), true);
});

test('camera blocker: a point outside the wall face is not blocked', () => {
  const b = makeBlocker(0, 3.75, 0, 0, 7.5, 3.75, 5, 0, 0, 0);
  // 2 m in front of the south wall: the old world-AABB test with a fat margin must not claim this point.
  assert.equal(blockerContains(b, 0, 2, 5.6), false);
  assert.equal(blockerContains(b, 7.9, 2, 0), false);
  // Above the roof and below the base.
  assert.equal(blockerContains(b, 0, 9.0, 0), false);
  assert.equal(blockerContains(b, 0, -0.6, 0), false);
});

test('camera blocker: the box turns with the building (45 degrees)', () => {
  // Same 15 x 10 house rotated 45 degrees about Y.
  const b = makeBlocker(0, 3.75, 0, PI / 4, 7.5, 3.75, 5, 0, 0, 0);
  // The old world-AABB of this house was ~8.8 m half-width in x and z. This point lies inside that fat AABB
  // (x = 8.0) but outside the real rotated wall, so it must stay clear.
  assert.equal(blockerContains(b, 8.0, 2, 0), false);
  // A point along the rotated wall direction is inside.
  const inX = Math.cos(PI / 4) * 6, inZ = -Math.sin(PI / 4) * 6;
  assert.equal(blockerContains(b, inX, 2, inZ), true);
  // A point just past the rotated front face is outside.
  const outX = Math.sin(PI / 4) * 5.6, outZ = Math.cos(PI / 4) * 5.6;
  assert.equal(blockerContains(b, outX, 2, outZ), false);
});

test('camera blocker: offset geometry inside a rotated building group', () => {
  // A wall box pushed 3 m along the building's local +z in a house turned 90 degrees.
  const b = makeBlocker(40, 4, 10, PI / 2, 6, 4, 0.5, 0, 0, 3);
  // Local +z becomes world +x after a 90 degree turn: centre is at (43, 10).
  assert.equal(blockerContains(b, 43, 3, 10), true);
  assert.equal(blockerContains(b, 40, 3, 10), false);
});

test('camera blocker: a list blocks when any building contains the point', () => {
  const list = [
    makeBlocker(30, 4, 0, 0, 6, 4, 5, 0, 0, 0),
    makeBlocker(-30, 4, 0, PI / 2, 6, 4, 5, 0, 0, 0)
  ];
  assert.equal(anyBlockerContains(list, 30, 2, 3), true);
  assert.equal(anyBlockerContains(list, 0, 2, 0), false);
  assert.equal(anyBlockerContains(list, -30, 2, -6.6), false);
});
