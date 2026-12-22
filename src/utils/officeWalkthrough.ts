/**
 * Deterministic camera kinematics & collision bounds for the 3D Studio WASD Walkthrough mode.
 */

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface WalkthroughKeys {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  sprint: boolean;
}

export interface ObstacleBox2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

// Room perimeter (inside walls with generous camera clearance)
export const WALK_ROOM_BOUNDS = {
  minX: -6.4,
  maxX: 6.4,
  minZ: -3.0,
  maxZ: 6.6,
  eyeY: 1.68,
};

// Desk footprints with personal buffer so the camera glides around furniture naturally
export const STUDIO_OBSTACLES: ObstacleBox2D[] = [
  // Shared central desk
  { minX: -2.15, maxX: 2.15, minZ: -0.95, maxZ: 1.75 },
  // Erkan's desk (left)
  { minX: -5.85, maxX: -2.85, minZ: -1.15, maxZ: 1.95 },
  // Yiğit's desk (right)
  { minX: 2.85, maxX: 5.85, minZ: -1.15, maxZ: 1.95 },
];

export function clampInsideStudio(x: number, z: number): { x: number; z: number } {
  let nx = Math.max(WALK_ROOM_BOUNDS.minX, Math.min(WALK_ROOM_BOUNDS.maxX, x));
  let nz = Math.max(WALK_ROOM_BOUNDS.minZ, Math.min(WALK_ROOM_BOUNDS.maxZ, z));

  for (const box of STUDIO_OBSTACLES) {
    if (nx > box.minX && nx < box.maxX && nz > box.minZ && nz < box.maxZ) {
      const dxLeft = Math.abs(nx - box.minX);
      const dxRight = Math.abs(box.maxX - nx);
      const dzBack = Math.abs(nz - box.minZ);
      const dzFront = Math.abs(box.maxZ - nz);
      const minPen = Math.min(dxLeft, dxRight, dzBack, dzFront);
      if (minPen === dxLeft) nx = box.minX;
      else if (minPen === dxRight) nx = box.maxX;
      else if (minPen === dzBack) nz = box.minZ;
      else nz = box.maxZ;
    }
  }

  return { x: nx, z: nz };
}

export function stepWalkthroughPosition(
  pos: Vec3Tuple,
  target: Vec3Tuple,
  keys: WalkthroughKeys,
  dt: number
): { nextPos: Vec3Tuple; nextTarget: Vec3Tuple; moved: boolean } {
  const moveForward = (keys.forward ? 1 : 0) - (keys.backward ? 1 : 0);
  const moveRight = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  if (moveForward === 0 && moveRight === 0) {
    return { nextPos: pos, nextTarget: target, moved: false };
  }

  let fx = target.x - pos.x;
  let fz = target.z - pos.z;
  const fLen = Math.hypot(fx, fz);
  if (fLen < 1e-4) {
    fx = 0;
    fz = -1;
  } else {
    fx /= fLen;
    fz /= fLen;
  }

  // Right vector on XZ plane: forward × up (0, 1, 0) = (-fz, fx) -> wait:
  // In Three.js right-handed coords: forward=(0,0,-1), up=(0,1,0) => right = forward × up = (+1, 0, 0) = (-fz, +fx)
  const rx = -fz;
  const rz = fx;

  let dirX = fx * moveForward + rx * moveRight;
  let dirZ = fz * moveForward + rz * moveRight;
  const dLen = Math.hypot(dirX, dirZ) || 1;
  dirX /= dLen;
  dirZ /= dLen;

  const speed = keys.sprint ? 5.2 : 3.4;
  const step = speed * Math.min(dt, 0.08);
  const clamped = clampInsideStudio(pos.x + dirX * step, pos.z + dirZ * step);
  const deltaX = clamped.x - pos.x;
  const deltaZ = clamped.z - pos.z;

  return {
    nextPos: { x: clamped.x, y: WALK_ROOM_BOUNDS.eyeY, z: clamped.z },
    nextTarget: { x: target.x + deltaX, y: target.y, z: target.z + deltaZ },
    moved: Math.hypot(deltaX, deltaZ) > 1e-5,
  };
}

export function isTextInputElement(el: unknown): boolean {
  if (!el || typeof el !== 'object') return false;
  const node = el as { tagName?: string; isContentEditable?: boolean };
  if (node.isContentEditable) return true;
  const tag = (node.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}
