import type { Vector3 } from 'three';

/**
 * Model surface picking: finds a point on the model along a ray. Pivot mode uses it to reset the center on double-click.
 * Implemented by the SDK adapter layer; camera controls know nothing about the SDK.
 */
export interface SurfacePicker {
    /** The point where the ray hits the model surface, or null if it misses. direction must be normalized. */
    pick(origin: Vector3, direction: Vector3): Vector3 | null;
}
