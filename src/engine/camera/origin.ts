import * as THREE from 'three';
import type { CameraMode } from './types';

/** Spawn height (meters) when there is no bounding box. */
export const SPAWN_HEIGHT = 1;

/** Field of view (degrees) used when the spawn point has none; keeps the original 60° */
export const DEFAULT_FOV = 60;

/**
 * Direction the camera backs off from the center when framing the scene: (2, 1, 2) in Y-up,
 * which is (2, -2, 1) in this project's Z-up.
 */
const FRAME_DIRECTION = Object.freeze(new THREE.Vector3(2, -2, 1).normalize()) as THREE.Vector3;

/** Walking requires the scene to be at least 5 m in both horizontal directions */
const WALK_MIN_HORIZONTAL_RANGE = 5;

/** Spawn point: the initial viewpoint (from the model's attrs file or the project's spawn point, see spawn.ts). */
export interface InitCamera {
    position: THREE.Vector3;
    target: THREE.Vector3;
    fov?: number;
    mode?: CameraMode;
}

export interface CameraOrigin {
    position: THREE.Vector3;
    target: THREE.Vector3;
    /** Where the start pose comes from: set by the author / default spawn point (no bounding box) / frame the scene */
    source: 'init-camera' | 'default' | 'bounds';
}

/** Whether the scene is large enough to walk in. */
export function isWalkableSize(bounds: THREE.Box3 | null): boolean {
    if (!bounds) return true;
    const size = bounds.getSize(new THREE.Vector3());
    return size.x >= WALK_MIN_HORIZONTAL_RANGE && size.y >= WALK_MIN_HORIZONTAL_RANGE;
}

/** Start point outside the bounding box: we are looking at an object (orbiting it), not a space. */
export function isObjectExperience(bounds: THREE.Box3 | null, position: THREE.Vector3): boolean {
    return !!bounds && !bounds.containsPoint(position);
}

/**
 * Compute the "origin": where the camera is placed on first entry and on return to origin.
 * Use the author's view if set, otherwise frame the scene (frameBounds). The look-at point is the rotate center.
 */
export function resolveOrigin(input: { bounds: THREE.Box3 | null; initCamera: InitCamera | null; fov: number }): CameraOrigin {
    const { bounds, initCamera, fov } = input;

    if (initCamera) {
        return { position: initCamera.position.clone(), target: initCamera.target.clone(), source: 'init-camera' };
    }
    if (bounds && !bounds.isEmpty()) {
        return { ...frameBounds(bounds, fov), source: 'bounds' };
    }
    // No bounding box: stand at the coordinate origin
    return { position: new THREE.Vector3(0, 0, SPAWN_HEIGHT), target: new THREE.Vector3(0, -1, SPAWN_HEIGHT), source: 'default' };
}

/**
 * Pose that frames the scene: aim at the bounding box center and back off
 * along (2, 1, 2) to half-diagonal / sin(fov / 2).
 */
export function frameBounds(bounds: THREE.Box3, fov: number): { position: THREE.Vector3; target: THREE.Vector3 } {
    const center = bounds.getCenter(new THREE.Vector3());
    const sceneSize = bounds.getSize(new THREE.Vector3()).length() / 2;
    const distance = sceneSize / Math.sin(THREE.MathUtils.degToRad(fov) * 0.5);
    return { position: FRAME_DIRECTION.clone().multiplyScalar(distance).add(center), target: center };
}

/** Choose the camera's near / far clip planes from the scene size. */
export function clipPlanesFor(sceneSize: number): { near: number; far: number } {
    const size = Math.max(sceneSize, 1);
    return {
        near: THREE.MathUtils.clamp(size / 10000, 0.01, 0.1),
        far: Math.max(size * 4, 1000)
    };
}
