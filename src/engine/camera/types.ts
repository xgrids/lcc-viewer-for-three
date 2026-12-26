import * as THREE from 'three';
import type { CollisionProbe } from '../CollisionProbe';
import type { Emitter } from '../Emitter';
import type { SurfacePicker } from '../SurfacePicker';
import type { StickInput } from './controls/lookMath';

/** Camera modes: pivot (orbit), first-person (fly), walk (on the ground + collision). */
export type CameraMode = 'pivot' | 'first-person' | 'walk';

export const CAMERA_MODES: readonly CameraMode[] = ['pivot', 'first-person', 'walk'];

export function isCameraMode(value: unknown): value is CameraMode {
    return typeof value === 'string' && (CAMERA_MODES as readonly string[]).includes(value);
}

/** World up direction. LCC scenes are Z-up. */
export const WORLD_UP = Object.freeze(new THREE.Vector3(0, 0, 1)) as THREE.Vector3;

/** Display state of the pivot center marker. x / y are CSS pixels relative to the canvas top-left corner. */
export interface PivotMarkState {
    visible: boolean;
    x: number;
    y: number;
    opacity: number;
}

/** Events reported by controls (subscribed by the UI to draw the center marker etc.). */
export interface ControlEvents extends Record<string, unknown> {
    pivotMark: PivotMarkState;
    /** Auto navigation (click to fly / walk there) started or ended */
    navigating: boolean;
}

/** Runtime environment shared by the controls. CameraService updates sceneSize and collision on model change. */
export interface ControlEnv {
    camera: THREE.PerspectiveCamera;
    domElement: HTMLElement;
    /** Approximate scene size (bounding box diagonal, meters) */
    sceneSize: number;
    /** Collision queries; null when the model has no collision data */
    collision: CollisionProbe | null;
    /** Model surface picking; null when no model is loaded */
    picker: SurfacePicker | null;
    /** Outlet for control events */
    events: Emitter<ControlEvents>;
    /** Virtual joystick (mobile); null when not being pushed */
    stick: StickInput | null;
    /** On mobile, use parameters better suited to fingers */
    mobile: boolean;
    /**
     * Gaming controls: in fly / walk, desktop locks the pointer so you can look around without holding a button,
     * and mobile shows a joystick; when off, you click to fly / walk there.
     */
    gaming: boolean;
    /** Spawn point (the return-to-origin pose); on first entering walk mode, stand on the ground directly below it */
    origin?: { position: THREE.Vector3; target: THREE.Vector3 } | null;
}

/** Speed multiplier for auto navigation: hold Shift to speed up, Ctrl to slow down. */
export interface NavigateOptions {
    speedMul?: number;
}

/** Common interface for all camera controls. */
export interface IControl {
    readonly mode: CameraMode;
    /**
     * Enable. Must rebuild internal state using the current camera pose as the single source of truth; the view must not jump.
     * rotateCenter is the previous control's rotate center; only controls that rotate around a point use it.
     */
    enable(rotateCenter?: THREE.Vector3): void;
    disable(): void;
    /** Called every frame, only while enabled. */
    update(dt: number): void;
    /** Called after the camera pose was changed directly from outside (e.g. return to origin) to rebuild internal state. */
    restoreFromCamera(rotateCenter?: THREE.Vector3): void;
    /** Called on model change; the control adjusts speed, zoom range etc. to the model size. */
    onModelChange?(bounds: THREE.Box3 | null): void;
    /** Gaming controls switch changed */
    onGamingChange?(): void;
    /** Current rotate center; not implemented by controls without one. */
    getRotateCenter?(): THREE.Vector3 | undefined;
    /** Move the rotate center to this point and turn the camera to look at it (pivot only). */
    focusOn?(point: THREE.Vector3): void;
    /** Automatically fly / walk there (implemented by fly and walk). */
    navigateTo?(point: THREE.Vector3, options?: NavigateOptions): void;
    cancelNavigation?(): void;
    dispose(): void;
}
