import type { NormPoint } from '../gestures/recognizer';

/** A still face in unmirrored video coordinates, used when the camera is off. */
export function simLandmarks(): NormPoint[] {
  const points = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  // Head at 0.7x and lower in the frame so a hat stays fully visible.
  points[1] = { x: 0.5, y: 0.543, z: 0 };
  points[10] = { x: 0.5, y: 0.431, z: 0 };
  points[152] = { x: 0.5, y: 0.669, z: 0 };
  points[33] = { x: 0.556, y: 0.515, z: 0 };
  points[133] = { x: 0.521, y: 0.515, z: 0 };
  points[362] = { x: 0.479, y: 0.515, z: 0 };
  points[263] = { x: 0.444, y: 0.515, z: 0 };
  points[234] = { x: 0.612, y: 0.571, z: 0 };
  points[454] = { x: 0.388, y: 0.571, z: 0 };
  return points;
}
