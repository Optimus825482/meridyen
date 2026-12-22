import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampInsideStudio,
  isTextInputElement,
  stepWalkthroughPosition,
  WALK_ROOM_BOUNDS,
} from './officeWalkthrough.ts';

test('stepWalkthroughPosition moves forward along view direction and respects studio walls', () => {
  const res = stepWalkthroughPosition(
    { x: 0, y: WALK_ROOM_BOUNDS.eyeY, z: 4.0 },
    { x: 0, y: 1.5, z: 2.0 },
    { forward: true, backward: false, left: false, right: false, sprint: false },
    0.05
  );
  assert.equal(res.moved, true);
  assert.ok(res.nextPos.z < 4.0);
  assert.equal(res.nextPos.y, WALK_ROOM_BOUNDS.eyeY);
  assert.ok(Math.abs(res.nextTarget.z - (2.0 + (res.nextPos.z - 4.0))) < 1e-5);
});

test('clampInsideStudio pushes position cleanly outside the shared desk obstacle and wall bounds', () => {
  const pushedDesk = clampInsideStudio(0.2, 0.4);
  assert.ok(
    pushedDesk.x <= -2.15 || pushedDesk.x >= 2.15 || pushedDesk.z <= -0.95 || pushedDesk.z >= 1.75
  );
  const clampedWall = clampInsideStudio(15, -10);
  assert.equal(clampedWall.x, WALK_ROOM_BOUNDS.maxX);
  assert.equal(clampedWall.z, WALK_ROOM_BOUNDS.minZ);
});

test('isTextInputElement detects inputs and textareas so WASD never hijacks typing', () => {
  assert.equal(isTextInputElement({ tagName: 'INPUT' }), true);
  assert.equal(isTextInputElement({ tagName: 'textarea' }), true);
  assert.equal(isTextInputElement({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isTextInputElement({ tagName: 'CANVAS' }), false);
});
