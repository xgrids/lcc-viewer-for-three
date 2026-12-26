/**
 * LCC SDK adapter layer: the only place in the project that imports `@xgrids-sdk/lcc-sdk-three`.
 * Switching to an open-source SDK later only requires changing this file; the rest of the engine is unaffected.
 */
import * as THREE from 'three';
import { LCCRender, type LccBounds, type LccMeta, type LccObject } from '@xgrids-sdk/lcc-sdk-three';
import type { CollisionProbe } from '../CollisionProbe';
import type { QualityTarget } from '../quality/QualityService';
import type { SurfacePicker } from '../SurfacePicker';

export type { LccBounds, LccMeta, LccObject };

export interface LccLoadParams {
    url: string;
    camera: THREE.Camera;
    scene: THREE.Scene;
    renderer: THREE.WebGLRenderer;
    canvas: HTMLCanvasElement;
    onProgress?: (percent: number) => void;
    /** Called as soon as the SDK creates the model handle (before loading finishes), to set quality early */
    onCreated?: (handle: LccObject) => void;
    /** Placement matrix for the model (e.g. to turn a Y-up model Z-up); no transform when omitted */
    modelMatrix?: THREE.Matrix4;
}

export interface LccLoadResult {
    /** Model handle returned by the SDK, used for later tuning and unloading */
    handle: LccObject;
    /** Root node added to the scene */
    object: THREE.Object3D;
}

/** Loads a model. Rejects on failure. */
export function loadLcc(params: LccLoadParams): Promise<LccLoadResult> {
    return new Promise((resolve, reject) => {
        // The SDK may call back before load returns, so capture the results in variables first
        let handle: LccObject | undefined;
        let pendingObject: THREE.Object3D | undefined;
        handle = LCCRender.load(
            {
                camera: params.camera,
                scene: params.scene,
                dataPath: params.url,
                renderLib: THREE,
                renderer: params.renderer,
                canvas: params.canvas,
                useEnv: true,
                useIndexDB: true,
                pointsColor: 'rainbow',
                // Precise picking: more accurate ground following and collision in walk mode
                usePrecisionRaycast: true,
                ...(params.modelMatrix ? { modelMatrix: params.modelMatrix } : {})
            },
            (object: THREE.Object3D) => {
                if (handle) resolve({ handle, object });
                else pendingObject = object;
            },
            (percent: number) => params.onProgress?.(percent),
            (error: Error) => reject(error)
        );
        // Mip filter on by default. LOD auto level-up starts off; QualityService toggles it per camera mode
        handle.setMipFilter(true);
        handle.setLodAutoLevelUp(false);
        params.onCreated?.(handle);
        if (pendingObject) resolve({ handle, object: pendingObject });
    });
}

/** Called every frame before render; drives LOD and data streaming. */
export function updateLcc(): void {
    LCCRender.update();
}

export function setLccCamera(camera: THREE.Camera): void {
    LCCRender.setCamera(camera);
}

export function unloadLcc(handle: LccObject): void {
    LCCRender.unload(handle);
}

export function disposeLcc(): void {
    LCCRender.dispose();
}

/** SDK capabilities used by the quality service. */
export function createQualityTarget(handle: LccObject): QualityTarget {
    return {
        setMaxSplats: (count) => handle.setMaxSplats(count),
        setMaxNodeSplats: (count) => handle.setMaxNodeSplats(count),
        setMaxDistance: (distance) => handle.setMaxDistance(distance),
        setStartLod: (lod) => handle.setStartLod(lod),
        setLodAutoLevelUp: (enabled) => handle.setLodAutoLevelUp(enabled),
        getLodInfos: () => handle.getLodInfos?.()
    };
}

const toPoint = (v: THREE.Vector3) => ({ x: v.x, y: v.y, z: v.z });

/** Lower bound of the maximum picking distance (meters) */
const PICK_MAX_DISTANCE_MIN = 100;
/** Picking ignores Gaussian splats with opacity below this value */
const PICK_OPACITY_THRESHOLD = 0.5;

/**
 * Model surface picking:
 * uses the SDK's raycastFromOrigin with radius 0.1; the maximum distance is 2× the bounding box diagonal (at least 100 m).
 */
export function createSurfacePicker(handle: LccObject, sceneSize: number): SurfacePicker {
    const maxDistance = Math.max(PICK_MAX_DISTANCE_MIN, Number.isFinite(sceneSize) && sceneSize > 0 ? sceneSize * 2 : 0);
    return {
        pick(origin, direction) {
            const hit = handle.raycastFromOrigin({
                origin: toPoint(origin),
                direction: toPoint(direction),
                maxDistance,
                radius: 0.1,
                opacityThreshold: PICK_OPACITY_THRESHOLD
            });
            return hit ? new THREE.Vector3(hit.x, hit.y, hit.z) : null;
        }
    };
}

/** Wraps the SDK's collision queries in the engine's own CollisionProbe; returns null when the model has no collision data. */
export function createCollisionProbe(handle: LccObject): CollisionProbe | null {
    const { intersectsRayFromOriginExt, intersectsCapsule, intersectsSphere } = handle;
    if (!handle.hasCollision() || !intersectsRayFromOriginExt || !intersectsCapsule || !intersectsSphere) return null;

    return {
        groundHeight(x, y, fromZ) {
            const hit = intersectsRayFromOriginExt.call(handle, {
                origin: { x, y, z: fromZ },
                direction: { x: 0, y: 0, z: -1 },
                maxDistance: 20
            });
            return hit ? hit.point.z : null;
        },
        pushOutSphere(center, radius) {
            const result = intersectsSphere.call(handle, { center: toPoint(center), radius });
            return result?.hit ? new THREE.Vector3(result.delta.x, result.delta.y, result.delta.z) : null;
        },
        pushOutCapsule(start, end, radius) {
            const result = intersectsCapsule.call(handle, { start: toPoint(start), end: toPoint(end), radius });
            return result?.hit ? new THREE.Vector3(result.delta.x, result.delta.y, result.delta.z) : null;
        },
        hitsCapsule(start, end, radius) {
            return !!intersectsCapsule.call(handle, { start: toPoint(start), end: toPoint(end), radius, noDelta: true })?.hit;
        },
        raycast(origin, direction, maxDistance) {
            const hit = intersectsRayFromOriginExt.call(handle, { origin: toPoint(origin), direction: toPoint(direction), maxDistance });
            return hit ? new THREE.Vector3(hit.point.x, hit.point.y, hit.point.z) : null;
        }
    };
}

/** Converts the SDK bounding box to a three.js Box3; returns null when there is none. */
export function boundsToBox3(bounds: LccBounds | null): THREE.Box3 | null {
    if (!bounds) return null;
    const { min, max } = bounds;
    return new THREE.Box3(new THREE.Vector3(min.x, min.y, min.z), new THREE.Vector3(max.x, max.y, max.z));
}
