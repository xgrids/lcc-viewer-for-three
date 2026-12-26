import * as THREE from 'three';
import type { AnimTrack } from '../settings/settings';

/**
 * Default camera animations used when there is no tour track, ported from open-source code
 * (license in THIRD-PARTY-NOTICES.md): src/animation/create-figure8-track.ts and create-rotate-track.ts.
 *
 * The original code works in Y-up coordinates (the horizontal plane is x / z). Here the inputs are converted to Y-up,
 * computed unchanged, and the results converted back to this project's Z-up: Z-up (x, y, z) = Y-up (x, -z, y).
 */

/** Z-up → Y-up */
const toYUp = (v: THREE.Vector3) => ({ x: v.x, y: v.z, z: -v.y });
/** Write a Y-up point into the array as Z-up */
const pushZUp = (out: number[], x: number, y: number, z: number) => out.push(x, -z, y);

/**
 * Figure-8 animation: traces a sideways figure 8 on the horizontal plane around the start point, always looking at the target.
 * Left-right extent is size, front-back half of that.
 */
export function createFigure8Track(position: THREE.Vector3, target: THREE.Vector3, fov: number, size = 1, keys = 24, duration = 20): AnimTrack {
    const p = toYUp(position);
    const tg = toYUp(target);
    const times = Array.from({ length: keys }, (_, i) => (i / keys) * duration);
    const positions: number[] = [];
    const targets: number[] = [];

    const amplitude = size * 0.5;

    const dx = p.x - tg.x;
    const dz = p.z - tg.z;
    const horizontalDist = Math.sqrt(dx * dx + dz * dz);

    // compute local horizontal axes relative to camera-target direction
    let rightX: number, rightZ: number;
    let fwdX: number, fwdZ: number;

    if (horizontalDist > 0.001) {
        fwdX = dx / horizontalDist;
        fwdZ = dz / horizontalDist;
        rightX = -fwdZ;
        rightZ = fwdX;
    } else {
        fwdX = 0;
        fwdZ = 1;
        rightX = 1;
        rightZ = 0;
    }

    for (let i = 0; i < keys; ++i) {
        const t = (i / keys) * Math.PI * 2;

        // lemniscate offsets: sin(t) for left-right, sin(2t)/2 for forward-back
        const offsetRight = amplitude * Math.sin(t);
        const offsetFwd = (amplitude * Math.sin(2 * t)) / 2;

        pushZUp(positions, p.x + rightX * offsetRight + fwdX * offsetFwd, p.y, p.z + rightZ * offsetRight + fwdZ * offsetFwd);
        pushZUp(targets, tg.x, tg.y, tg.z);
    }

    return {
        name: 'figure8',
        duration,
        frameRate: 1,
        loopMode: 'repeat',
        interpolation: 'spline',
        smoothness: 1,
        keyframes: { times, values: { position: positions, target: targets, fov: Array.from({ length: keys }, () => fov) } }
    };
}

/**
 * Orbit animation: one horizontal turn around the target at constant height, always looking at the target.
 */
export function createRotateTrack(position: THREE.Vector3, target: THREE.Vector3, fov: number, keys = 12, duration = 20): AnimTrack {
    const p = toYUp(position);
    const tg = toYUp(target);
    const times = Array.from({ length: keys }, (_, i) => (i / keys) * duration);
    const positions: number[] = [];
    const targets: number[] = [];

    const dx = p.x - tg.x;
    const dy = p.y - tg.y;
    const dz = p.z - tg.z;

    const horizontalRadius = Math.sqrt(dx * dx + dz * dz);
    const totalDist = Math.sqrt(dx * dx + dy * dy + dz * dz);

    // when the offset is nearly vertical, use a fraction of the total distance
    // as the orbit radius so the camera actually moves in a circle
    const minRadius = totalDist * 0.3;
    const radius = Math.max(horizontalRadius, minRadius);

    const startAngle = Math.atan2(dx, dz);

    for (let i = 0; i < keys; ++i) {
        const angle = startAngle - (i / keys) * Math.PI * 2;

        pushZUp(positions, tg.x + radius * Math.sin(angle), tg.y + dy, tg.z + radius * Math.cos(angle));
        pushZUp(targets, tg.x, tg.y, tg.z);
    }

    return {
        name: 'rotate',
        duration,
        frameRate: 1,
        loopMode: 'repeat',
        interpolation: 'spline',
        smoothness: 1,
        keyframes: { times, values: { position: positions, target: targets, fov: Array.from({ length: keys }, () => fov) } }
    };
}

/**
 * Pick the default camera animation:
 * orbit the rotate center when viewing an object (start point outside the bounding box); figure 8 inside a space.
 */
export function createDefaultTrack(position: THREE.Vector3, target: THREE.Vector3, fov: number, objectExperience: boolean): AnimTrack {
    return objectExperience ? createRotateTrack(position, target, fov) : createFigure8Track(position, target, fov);
}
