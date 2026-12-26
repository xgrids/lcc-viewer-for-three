import { Vector3 } from 'three';

/**
 * Collision query interface. Camera controls depend only on this interface and know nothing about the SDK.
 * The world is Z-up: z is height.
 */
export interface CollisionProbe {
    /** Searches down from height fromZ at (x, y) and returns the ground height, or null if none is found. */
    groundHeight(x: number, y: number, fromZ: number): number | null;
    /** If the sphere intersects the collider, returns the vector that pushes it out (pointing away from the collider); otherwise null. */
    pushOutSphere(center: Vector3, radius: number): Vector3 | null;
    /** If the capsule (two end points + radius) intersects the collider, returns the push-out vector; otherwise null. */
    pushOutCapsule(start: Vector3, end: Vector3, radius: number): Vector3 | null;
    /** Whether the capsule touches the collider (test only, no push-out). Treated as no hit when unsupported. */
    hitsCapsule?(start: Vector3, end: Vector3, radius: number): boolean;
    /** Casts a ray from origin along direction and returns the hit point within maxDistance, or null if nothing is hit. */
    raycast?(origin: Vector3, direction: Vector3, maxDistance: number): Vector3 | null;
}

/**
 * Slide along surfaces + push out:
 * first remove the part of the movement that points into the surface (slide along the wall),
 * then add the push-out vector (push out a position that is already stuck inside).
 * Modifies delta in place and returns it.
 */
export function slideAndPush(delta: Vector3, push: Vector3 | null): Vector3 {
    if (!push) return delta;
    const length = push.length();
    if (length > 1e-6) {
        const nx = push.x / length;
        const ny = push.y / length;
        const nz = push.z / length;
        const into = delta.x * nx + delta.y * ny + delta.z * nz;
        if (into < 0) {
            delta.x -= nx * into;
            delta.y -= ny * into;
            delta.z -= nz * into;
        }
    }
    return delta.add(push);
}

/** Splits a movement into steps no longer than maxStep and checks collision per step, so one step cannot cross a thin wall. */
export function stepCount(delta: Vector3, maxStep: number): number {
    return Math.max(1, Math.min(16, Math.ceil(delta.length() / maxStep)));
}
