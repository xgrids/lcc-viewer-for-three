import * as THREE from 'three';
import type { CollisionProbe } from './CollisionProbe';
import { Emitter } from './Emitter';
import type { Engine } from './Engine';
import type { InitCamera } from './camera/origin';
import { loadSettings, settingsToModel, settingsUrlFor, toModelFor, type ExperienceSettings, type ToModel, type UpAxis } from './settings/settings';
import type { QualityTarget } from './quality/QualityService';
import type { SurfacePicker } from './SurfacePicker';
import {
    boundsToBox3,
    createCollisionProbe,
    createQualityTarget,
    createSurfacePicker,
    loadLcc,
    unloadLcc,
    type LccMeta,
    type LccObject
} from './sdk/lccSdk';

export interface LoadedModel {
    /** Model bounding box; null when the SDK does not provide one */
    bounds: THREE.Box3 | null;
    meta: LccMeta | undefined;
    /** Collision queries; null when the model has no collision data (needed by walk mode) */
    collision: CollisionProbe | null;

    /** Whether the model has spherical harmonics data (the spherical harmonics toggle is hidden otherwise) */
    hasSh: boolean;

    /** Model surface picking (used by click navigation) */
    picker: SurfacePicker;
    /** Initial camera: cameras[0] from settings.json; null when absent, which frames the scene */
    initCamera: InitCamera | null;
    /** settings.json (already converted to model coordinates); null when absent */
    settings: ExperienceSettings | null;
}

export interface ModelLoaderEvents extends Record<string, unknown> {
    /** The model handle exists and data is still loading: quality can be set from now on */
    created: QualityTarget;
    /** Load progress 0~100 */
    progress: number;
    loaded: LoadedModel;
    error: Error;
    /** The model has been unloaded */
    unloaded: void;
}

/**
 * Turns the user-supplied address into a file URL the SDK can read.
 * URLs ending in .lcc / .lcc2 / .ply / .ply.gz are used as is (the SDK detects ply by extension); anything else is treated as a directory and gets meta.lcc appended.
 * (For an lcc2 directory, point directly at meta.lcc2.)
 */
export function resolveModelUrl(input: string): string {
    const url = input.trim();
    if (/\.(lcc2?|ply|ply\.gz)(\?.*)?$/i.test(url)) return url;
    return url.replace(/\/+$/, '') + '/meta.lcc';
}

const AXIS_VECTORS: Record<UpAxis, [number, number, number]> = {
    x: [1, 0, 0],
    '-x': [-1, 0, 0],
    y: [0, 1, 0],
    '-y': [0, -1, 0],
    z: [0, 0, 1],
    '-z': [0, 0, -1]
};

/** Orientation when settings.json has no upAxis: PLY is treated as -Y-up (typical for 3DGS-trained PLY files), lcc / lcc2 are Z-up */
export function defaultUpAxisFor(modelUrl: string): UpAxis {
    return isPlyUrl(modelUrl) ? '-y' : 'z';
}

/** Whether this is a PLY (.ply / .ply.gz, optionally with a query string) */
export function isPlyUrl(modelUrl: string): boolean {
    return /\.ply(\.gz)?(\?.*)?$/i.test(modelUrl);
}

/** Rotates the model's upAxis to the viewer's Z-up; returns null (no rotation) when it is already 'z' */
export function upAxisMatrix(upAxis: UpAxis): THREE.Matrix4 | null {
    if (upAxis === 'z') return null;
    if (upAxis === '-z') return new THREE.Matrix4().makeRotationX(Math.PI);
    // Y-up / -Y-up follow the original viewer's placement (both up and forward directions match):
    // in the original Y-up world, a -Y-up model is rotated 180° around Z and a Y-up model is not rotated;
    // then convert to this project's Z-up: Z-up (x, y, z) = Y-up (x, -z, y)
    if (upAxis === 'y') return new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1);
    if (upAxis === '-y') return new THREE.Matrix4().set(-1, 0, 0, 0, 0, 0, -1, 0, 0, -1, 0, 0, 0, 0, 0, 1);
    const from = new THREE.Vector3(...AXIS_VECTORS[upAxis]);
    const q = new THREE.Quaternion().setFromUnitVectors(from, new THREE.Vector3(0, 0, 1));
    return new THREE.Matrix4().makeRotationFromQuaternion(q);
}

/** settings.json coordinates → model coordinates → world coordinates after placement (cameras and animations rotate with the model) */
function toWorldFor(modelUrl: string, modelMatrix: THREE.Matrix4 | null): ToModel {
    const toModel = toModelFor(modelUrl);
    if (!modelMatrix) return toModel;
    const v = new THREE.Vector3();
    return (x, y, z) => {
        v.set(...toModel(x, y, z)).applyMatrix4(modelMatrix);
        return [v.x, v.y, v.z];
    };
}

/** URL of another file in the model file's directory, keeping the original query string (signatures etc.). */
export function siblingUrl(modelUrl: string, fileName: string): string {
    const queryAt = modelUrl.indexOf('?');
    const path = queryAt < 0 ? modelUrl : modelUrl.slice(0, queryAt);
    const query = queryAt < 0 ? '' : modelUrl.slice(queryAt);
    return path.slice(0, path.lastIndexOf('/') + 1) + fileName + query;
}

/** cameras[0].initial from settings.json → initial camera */
function initCameraFrom(settings: ExperienceSettings | null): InitCamera | null {
    const pose = settings?.cameras[0]?.initial;
    if (!pose) return null;
    const position = new THREE.Vector3(...pose.position);
    const target = new THREE.Vector3(...pose.target);
    if (![...pose.position, ...pose.target].every(Number.isFinite) || position.distanceToSquared(target) < 1e-12) return null;
    return { position, target, fov: pose.fov > 0 && pose.fov < 180 ? pose.fov : undefined };
}

/** Loads and unloads models. Only one model is kept at a time. */
export class ModelLoader {
    readonly events = new Emitter<ModelLoaderEvents>();

    private handle?: LccObject;
    private generation = 0;

    constructor(private readonly engine: Engine) {}

    /**
     * Loads the model and reads settings.json:
     * from options.settings if given, otherwise settings.json in the model's directory.
     */
    async load(input: string, options: { settings?: string } = {}): Promise<LoadedModel> {
        this.unload();
        const generation = ++this.generation;
        const url = resolveModelUrl(input);
        const isCurrent = () => generation === this.generation;
        try {
            // Read settings first: upAxis decides the model placement and must be passed to the SDK at load time
            const rawSettings = await loadSettings(settingsUrlFor(url, options.settings));
            if (!isCurrent()) throw new Error('load superseded');
            const modelMatrix = upAxisMatrix(rawSettings?.upAxis ?? defaultUpAxisFor(url));
            const settings = rawSettings ? settingsToModel(rawSettings, toWorldFor(url, modelMatrix)) : null;

            const { handle, object } = await loadLcc({
                url,
                camera: this.engine.camera,
                scene: this.engine.scene,
                renderer: this.engine.renderer,
                canvas: this.engine.canvas,
                modelMatrix: modelMatrix ?? undefined,
                onCreated: (created) => {
                    if (!isCurrent()) return;
                    this.handle = created;
                    this.events.emit('created', createQualityTarget(created));
                },
                onProgress: (percent) => {
                    if (isCurrent()) this.events.emit('progress', percent);
                }
            });
            if (!isCurrent()) {
                // The model was switched during loading: discard this result
                unloadLcc(handle);
                throw new Error('load superseded');
            }
            this.handle = handle;
            // The bounding box must match the placed model:
            // - PLY: the SDK's getBounds already applies the model's matrixWorld (including modelMatrix), so do not transform again; update the matrix first so it takes effect
            // - lcc / lcc2: the SDK returns the model's own coordinates, so a rotated model's box must be transformed here
            const sdkAppliesMatrix = isPlyUrl(url);
            if (sdkAppliesMatrix) object.updateMatrixWorld(true);
            const bounds = boundsToBox3(handle.getBounds());
            if (bounds && modelMatrix && !sdkAppliesMatrix) bounds.applyMatrix4(modelMatrix);
            const model: LoadedModel = {
                bounds,
                meta: handle.getMeta(),
                collision: createCollisionProbe(handle),
                hasSh: !!handle.hasShcoef?.(),
                picker: createSurfacePicker(handle, bounds ? bounds.getSize(new THREE.Vector3()).length() : 0),
                initCamera: initCameraFrom(settings),
                settings
            };
            this.events.emit('loaded', model);
            return model;
        } catch (error) {
            const err = error instanceof Error ? error : new Error(String(error));
            if (isCurrent()) this.events.emit('error', err);
            throw err;
        }
    }

    /** Toggles spherical harmonics; the first time it is enabled the SDK downloads the data, progress 0~100 */
    useSh(enabled: boolean, onProgress?: (percent: number) => void): void {
        this.handle?.useShcoef(enabled, (percent: number) => onProgress?.(Math.max(0, Math.min(1, percent)) * 100));
    }

    unload(): void {
        this.generation++;
        if (this.handle) {
            unloadLcc(this.handle);
            this.handle = undefined;
            this.events.emit('unloaded', undefined);
        }
    }
}
