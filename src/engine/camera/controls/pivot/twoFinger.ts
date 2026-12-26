import * as THREE from 'three';

/**
 * Two-finger helpers:
 * - screenPanToWorld: screen pan to world offset
 * - Speed / zoom range: speed from the bounding box, zoom bounds and fit distance
 * - BOX_RANGE / BASE_SPEED_RANGE: speed mapping ranges
 */

/** Range of bounding-box diagonals mapped to speed (m) */
const BOX_RANGE: [number, number] = [0, 50];
/** Speed range */
const BASE_SPEED_RANGE: [number, number] = [0.1, 2.5];
/** Minimum zoom distance (m) */
const ZOOM_RADIUS_MIN = 0.2;

const _panUp = new THREE.Vector3();

/**
 * Converts a screen pixel pan to a world offset at the depth of the rotation center (1:1 with the finger).
 * Finger moves right → camera moves left (view moves right); finger moves down → camera moves up (view moves down), same as OrbitControls.
 */
export function screenPanToWorld(
    camera: THREE.PerspectiveCamera,
    target: THREE.Vector3,
    dxPx: number,
    dyPx: number,
    viewportHeight: number,
    panSensitivity = 1,
    out = new THREE.Vector3()
): THREE.Vector3 {
    out.set(0, 0, 0);
    if ((dxPx === 0 && dyPx === 0) || viewportHeight <= 0) return out;
    const px = dxPx * panSensitivity;
    const py = dyPx * panSensitivity;
    const dist = camera.position.distanceTo(target);
    const worldPerPx = (2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / viewportHeight;
    const up = _panUp.setFromMatrixColumn(camera.matrix, 1);
    return out
        .setFromMatrixColumn(camera.matrix, 0)
        .multiplyScalar(-px * worldPerPx)
        .addScaledVector(up, py * worldPerPx);
}

/** Camera speed from the bounding-box diagonal (shared by the pivot speed and the two-finger base speed). */
export function speedForSceneSize(diagonal: number): number {
    const t = THREE.MathUtils.clamp((diagonal - BOX_RANGE[0]) / (BOX_RANGE[1] - BOX_RANGE[0]), 0, 1);
    return BASE_SPEED_RANGE[0] + t * (BASE_SPEED_RANGE[1] - BASE_SPEED_RANGE[0]);
}

/** Distance at which a perspective camera fits a bounding sphere of radius r entirely in view; returns r for invalid input. */
export function computeFitDistance(boundingRadius: number, fovDeg: number, aspect: number): number {
    if (!Number.isFinite(aspect) || aspect <= 0) return boundingRadius;
    const vFov = THREE.MathUtils.degToRad(fovDeg);
    if (!Number.isFinite(vFov) || vFov <= 0) return boundingRadius;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
    const sin = Math.sin(Math.min(vFov, hFov) / 2);
    if (!(sin > 1e-4)) return boundingRadius;
    const dist = boundingRadius / sin;
    return Number.isFinite(dist) && dist > 0 ? dist : boundingRadius;
}

/** Zoom range: 0.2 m near, far enough to frame the whole model. */
export function zoomBoundsFor(diagonal: number, fovDeg: number, aspect: number): [number, number] | null {
    if (!(diagonal > 0)) return null;
    const boundingRadius = diagonal / 2;
    const max = Math.max(boundingRadius, computeFitDistance(boundingRadius, fovDeg, aspect), ZOOM_RADIUS_MIN + 0.1);
    return [ZOOM_RADIUS_MIN, max];
}
