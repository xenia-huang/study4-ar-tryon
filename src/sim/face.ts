import type { NormPoint } from '../gestures/recognizer';

/** A still face in unmirrored video coordinates, used when the camera is off. */
export function simLandmarks(): NormPoint[] {
  const points = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  points[1] = { x: 0.5, y: 0.46, z: 0 };
  points[10] = { x: 0.5, y: 0.3, z: 0 };
  points[152] = { x: 0.5, y: 0.64, z: 0 };
  points[33] = { x: 0.58, y: 0.42, z: 0 };
  points[133] = { x: 0.53, y: 0.42, z: 0 };
  points[362] = { x: 0.47, y: 0.42, z: 0 };
  points[263] = { x: 0.42, y: 0.42, z: 0 };
  points[234] = { x: 0.66, y: 0.5, z: 0 };
  points[454] = { x: 0.34, y: 0.5, z: 0 };
  return points;
}
