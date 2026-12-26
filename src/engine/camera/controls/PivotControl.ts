import * as THREE from 'three';
import { WORLD_UP, type ControlEnv, type IControl, type PivotMarkState } from '../types';
import { OrbitControls } from './orbit/OrbitControls';
import { GestureInput, GesturePhase } from './pivot/GestureInput';
import { PanSmoother } from './pivot/PanSmoother';
import { screenPanToWorld, speedForSceneSize, zoomBoundsFor } from './pivot/twoFinger';
import { ZoomSpring } from './pivot/ZoomSpring';

/**
 * Pivot mode tuning constants.
 */
/** Right-drag pan in meters per physical pixel, independent of view distance */
const PC_PIVOT_PAN_PER_PX = 0.01;
/** Left-drag rotation in radians per physical pixel (0.25°) */
const PC_PIVOT_ROTATE_PER_PX = (0.25 * Math.PI) / 180;
/** Rotation smoothing rate in 1/s (about 15% consumed per frame at 60 fps) */
const PC_ROTATE_DAMPING = 10;
/**
 * Wheel zoom: each notch multiplies the view distance by (1 ± 0.1), then damps smoothly toward the target distance.
 * - 0.1 = wheel speed 0.06 × displacement scale 1/60 × deltaY 100
 * - factor = 1 - damping^(dt×1000)
 */
const ORBIT_WHEEL_PER_NOTCH = 0.1;
const ORBIT_ZOOM_DAMPING = 0.95;
/** Rotation speed on mobile */
const PIVOT_ROTATE_SPEED_MOBILE = 1;

/** Timing for the center mark and double-click recentering */
/** Hold longer than this before the center mark appears (s) */
export const MARK_HOLD_DELAY = 0.2;
/** Mark fade-in / fade-out duration (s) */
const MARK_FADE = 0.1;
/** Mark fade-out duration after double-click recentering ends (s) */
const MARK_FADE_AFTER_RECENTER = 0.2;
/** Time for the center to move to the new point after a double-click (s) */
export const RECENTER_DURATION = 0.5;

/** Converts a wheel event to notches (-1..1, scrolling forward is positive) */
export function wheelNotches(evt: Pick<WheelEvent, 'deltaY' | 'deltaX' | 'deltaMode' | 'shiftKey'>): number {
    // On Windows the browser turns Shift+wheel into horizontal scrolling
    const delta = evt.deltaY || (evt.shiftKey ? evt.deltaX : 0);
    const unit = evt.deltaMode === 1 ? 3 : evt.deltaMode === 2 ? 1 : 100;
    return Math.max(-1, Math.min(1, -delta / unit));
}

/** Projects a world point to canvas-local CSS pixels; returns null when it is behind the camera. */
export function projectToCanvas(point: THREE.Vector3, camera: THREE.Camera, width: number, height: number): { x: number; y: number } | null {
    const toPoint = point.clone().sub(camera.position);
    if (camera.getWorldDirection(new THREE.Vector3()).dot(toPoint) <= 0) return null;
    const ndc = point.clone().project(camera);
    return { x: ((ndc.x + 1) / 2) * width, y: ((1 - ndc.y) / 2) * height };
}

const HIDDEN_MARK: PivotMarkState = { visible: false, x: 0, y: 0, opacity: 0 };

/**
 * Pivot (orbit) mode, built on a modified OrbitControls:
 * - Desktop left-drag rotates 0.25°/px, consumed smoothly over time and finished after release
 * - Desktop right-drag pans 0.01 m/px, independent of view distance
 * - Desktop wheel zooms proportionally to view distance, so small and large models feel the same
 * - Mobile uses OrbitControls' built-in touch rotation / two-finger zoom and pan, with mobile-specific parameters
 * - On entry, the center is replayed along the current view direction at the old camera-to-center distance, so the view does not jump
 * - focusOn: moves the rotation center to the given point within 0.5 s (called when the model is clicked)
 * - Shows the center mark while dragging: fades in after holding 0.2 s, fades out on release; hidden while using the wheel
 *
 * The mark logic only computes position and opacity and hands them to the UI via the pivotMark event on env.events.
 *
 * - Mobile two-finger: pinch zoom + pan in the same frame (GestureInput), zoom with spring-back (ZoomSpring), pan smoothed with the same damping (PanSmoother)
 * - Speed and zoom range are set from the model bounding box
 *
 * Not implemented: joystick rotation.
 */
export class PivotControl extends OrbitControls implements IControl {
    readonly mode = 'pivot' as const;

    /** Remaining left-drag rotation (radians), consumed smoothly over time in update */
    private readonly rotRest = new THREE.Vector2();
    /** Target view distance for wheel zoom; null when not zooming */
    private zoomTarget: number | null = null;
    private readonly env: ControlEnv;

    /** Double-click recentering in progress */
    private recenter: { to: THREE.Vector3; elapsed: number } | null = null;

    // Center mark: opacity animates over time
    private markOpacity = 0;
    private markFrom = 0;
    private markTo = 0;
    private markDuration = 0;
    private markElapsed = 0;
    /** How long the pointer has been held (s); null when not held */
    private holdTime: number | null = null;
    private lastMark: PivotMarkState = HIDDEN_MARK;

    // Mobile two-finger gestures
    private readonly gestureInput = new GestureInput();
    private readonly zoomSpring = new ZoomSpring();
    /** Whether zoom spring-back is enabled (on by default on mobile) */
    private enableZoomSpring = false;
    /** While the spring is enabled, the parent's distance limits are temporarily widened to the hard walls; the original values are stored here */
    private origMinDistance = 0;
    private origMaxDistance = 0;
    private boundsWidened = false;
    /** Whether two-finger deltas were applied this frame; the spring uses this to skip its "center jump" check */
    private gestureApplied = false;
    private readonly panSmoother = new PanSmoother();
    private readonly panMove = new THREE.Vector3();
    /** Two-finger zoom / pan sensitivity, computed from the model size */
    private twoFingerSpeed = 1;
    private readonly springDir = new THREE.Vector3();

    constructor(env: ControlEnv) {
        // OrbitControls builds its frame from camera.up in the constructor, so set Z-up first
        env.camera.up.copy(WORLD_UP);
        super(env.camera, env.domElement);
        this.env = env;

        const forward = new THREE.Vector3();
        env.camera.getWorldDirection(forward);
        this.target = forward.add(env.camera.position);
        this.target0 = this.target.clone();
        this.panSpeed = 2;
        this.zoomSpeed = 2;
        this.enabled = false;
        this.enableDamping = false;
        this.maxDistance = 2000;
        this.minDistance = 0.1;
        if (env.mobile) this.useMobileMode();

        // The parent constructor already bound wheel to its own _onMouseWheel; replace it with the pivot wheel handler
        this.domElement.removeEventListener('wheel', this._onMouseWheel);
        this._onMouseWheel = this.onPivotWheel;
        this.domElement.addEventListener('wheel', this._onMouseWheel, { passive: false });

        this.addEventListener('start', this.onInteractStart);
        this.addEventListener('end', this.onInteractEnd);
    }

    /** Mobile parameters */
    private useMobileMode(): void {
        this.panSpeed = 1;
        this.rotateSpeed = PIVOT_ROTATE_SPEED_MOBILE;
        this.zoomSpeed = 1;
        this.maxDistance = 700;
        this.minDistance = 0.01;
        this.enableZoomSpring = true;
    }

    /** Sets speed and zoom range from the model size. */
    onModelChange(bounds: THREE.Box3 | null): void {
        if (!bounds) return;
        const diagonal = bounds.getSize(new THREE.Vector3()).length();
        const speed = speedForSceneSize(diagonal);
        this.panSpeed = speed;
        this.zoomSpeed = speed;
        this.twoFingerSpeed = speed;
        const camera = this.env.camera;
        const range = zoomBoundsFor(diagonal, camera.fov, camera.aspect);
        if (range) this.zoomSpring.setBounds(range[0], range[1]);
    }

    enable(rotateCenter?: THREE.Vector3): void {
        this.enabled = true;
        if (this.env.mobile) {
            // Disable OrbitControls' built-in two-finger handling and hand two fingers to GestureInput; single-finger rotation still uses the built-in handling
            this.touches.TWO = -1;
            this.gestureInput.attach(this.env.domElement);
        }
        // Hand over the rotation center: write it first, then restoreFromCamera replays it along the current view direction at its distance from the camera
        if (rotateCenter) this.target.copy(rotateCenter);
        this.restoreFromCamera();
    }

    disable(): void {
        this.enabled = false;
        this.gestureInput.detach();
        this.panSmoother.clear();
        this.recenter = null;
        this.holdTime = null;
        this.setMarkOpacity(0);
        this.emitMark();
        this.clearPcSmooth();
        this._sphericalDelta.set(0, 0, 0);
        this._panOffset.set(0, 0, 0);
        this._scale = 1;
    }

    /** Restores from the camera so the view stays continuous. */
    restoreFromCamera(rotateCenter?: THREE.Vector3): void {
        if (rotateCenter) this.target.copy(rotateCenter);
        const camera = this.env.camera;
        const forward = new THREE.Vector3();
        camera.getWorldDirection(forward);
        const distance = Math.max(this.object.position.distanceTo(this.target), this.minDistance);
        const target = camera.position.clone().add(forward.normalize().multiplyScalar(distance));
        this.setCameraView(camera.position.clone(), target);
    }

    /** Pose jump cut: syncs position and orientation and discards all pending input. */
    setCameraView(position: THREE.Vector3, lookAt: THREE.Vector3): void {
        this.object.up.copy(WORLD_UP);
        this.object.position.copy(position);
        this.object.lookAt(lookAt.x, lookAt.y, lookAt.z);
        this.target = lookAt;
        this.recenter = null;
        // Pose jump cut: align the spring to the new distance and drop leftover two-finger pan, otherwise the view keeps moving after the cut
        this.zoomSpring?.resetDistance(position.distanceTo(lookAt));
        this.panSmoother?.clear();
        this.clearPcSmooth();
        this._sphericalDelta.set(0, 0, 0);
        this._panOffset.set(0, 0, 0);
        this._scale = 1;
    }

    getRotateCenter(): THREE.Vector3 {
        return this.target.clone();
    }

    override update(deltaTime?: number): boolean {
        if (!this.enabled) return false;
        // The parent constructor calls update() before subclass fields are initialized
        if (!this.rotRest) return super.update(deltaTime);
        const dt = deltaTime ?? 0.016;
        this.applyRecenter(dt);
        this.applyPcSmooth(dt);
        this.applyGestureDelta(dt);
        this.applyZoomSpringBefore();
        const changed = super.update(deltaTime);
        this.applyZoomSpringAfter(dt);
        this.updateMark(dt);
        return changed;
    }

    /** Right-drag pan: fixed 0.01 m per physical pixel, independent of view distance (touch pan does not go through here) */
    override _handleMouseMovePan(event: MouseEvent): void {
        this._panEnd.set(event.clientX, event.clientY);
        const scale = PC_PIVOT_PAN_PER_PX * window.devicePixelRatio;
        this._panDelta.subVectors(this._panEnd, this._panStart).multiplyScalar(scale);
        this._panLeft(this._panDelta.x, this.object.matrix);
        this._panUp(this._panDelta.y, this.object.matrix);
        this._panStart.copy(this._panEnd);
        this.update();
    }

    /** Left-drag rotation: 0.25° per physical pixel, accumulated as remaining angle and consumed smoothly in update */
    override _handleMouseMoveRotate(event: MouseEvent): void {
        this._rotateEnd.set(event.clientX, event.clientY);
        this._rotateDelta.subVectors(this._rotateEnd, this._rotateStart);
        this.rotRest.addScaledVector(this._rotateDelta, PC_PIVOT_ROTATE_PER_PX * window.devicePixelRatio);
        this._rotateStart.copy(this._rotateEnd);
    }

    override dispose(): void {
        this.gestureInput.detach();
        this.removeEventListener('start', this.onInteractStart);
        this.removeEventListener('end', this.onInteractEnd);
        this.domElement.removeEventListener('wheel', this._onMouseWheel);
        super.dispose();
    }

    private onPivotWheel = (event: WheelEvent) => {
        if (this.enabled === false || this.enableZoom === false || this.state !== -1) return;
        event.preventDefault();
        this.dispatchEvent({ type: 'start', wheel: true });
        if (!this.env.mobile) {
            // Target distance = dist * (1 + move); scrolling forward zooms in
            const base = this.zoomTarget ?? this.object.position.distanceTo(this.target);
            this.zoomTarget = this._clampDistance(base * (1 - wheelNotches(event) * ORBIT_WHEEL_PER_NOTCH));
        } else {
            this._handleMouseWheel(this._customWheelEvent(event));
        }
        this.dispatchEvent({ type: 'end', wheel: true });
    };

    /** Frame-rate independent smoothing: remaining rotation approaches zero exponentially over time, and wheel zoom glides with time-based decay */
    private applyPcSmooth(dt: number): void {
        if (this.rotRest.x !== 0 || this.rotRest.y !== 0) {
            const f = 1 - Math.exp(-PC_ROTATE_DAMPING * dt);
            this._rotateLeft(this.rotRest.x * f);
            this._rotateUp(this.rotRest.y * f);
            this.rotRest.multiplyScalar(1 - f);
            if (this.rotRest.lengthSq() < 1e-12) this.rotRest.set(0, 0);
        }
        if (this.zoomTarget !== null) {
            const current = this.object.position.distanceTo(this.target);
            if (current < 1e-6) {
                this.zoomTarget = null;
                return;
            }
            // Current distance damps toward the target distance
            const f = 1 - Math.pow(ORBIT_ZOOM_DAMPING, dt * 1000);
            let next = current + (this.zoomTarget - current) * f;
            if (Math.abs(this.zoomTarget - next) <= this.zoomTarget * 1e-4) {
                next = this.zoomTarget;
                this.zoomTarget = null;
            }
            // Applied in OrbitControls.update as radius × _scale
            this._scale = next / current;
        }
    }

    private clearPcSmooth(): void {
        this.rotRest?.set(0, 0);
        this.zoomTarget = null;
    }

    //#region Mobile two-finger gestures
    /**
     * Consumes two-finger deltas each frame: pinch changes the spherical radius; pan is converted to a world offset at the center's depth, smoothed, and applied to both the camera and the center.
     */
    private applyGestureDelta(dt: number): void {
        const { scaleDelta, panDeltaX, panDeltaY, phase } = this.gestureInput.consume();
        // On the release frame phase is already None but may still carry a final delta; frames where leftover pan is still gliding count too
        this.gestureApplied = phase === GesturePhase.Active || scaleDelta !== 1 || panDeltaX !== 0 || panDeltaY !== 0 || this.panSmoother.active;

        // During a two-finger gesture: clear OrbitControls' touch pointers and force idle, so releasing is not treated as a single-finger rotation that jumps the view
        if (phase === GesturePhase.Active) {
            this._pointers.length = 0;
            this._pointerPositions = {};
            this.state = -1;
        }

        const sens = this.twoFingerSpeed;
        if (scaleDelta !== 1) {
            if (scaleDelta > 1) this._dollyIn(Math.pow(1 / scaleDelta, sens));
            else this._dollyOut(Math.pow(scaleDelta, sens));
        }

        if (panDeltaX !== 0 || panDeltaY !== 0) {
            const move = screenPanToWorld(
                this.env.camera,
                this.target,
                panDeltaX,
                panDeltaY,
                this.env.domElement.clientHeight || window.innerHeight,
                sens,
                this.panMove
            );
            this.panSmoother.add(move);
        }
        if (this.panSmoother.active) {
            // With the spring on, distance is a smoothed output, so pan uses the same damping to keep fingers and view from swinging back and forth
            const springActive = this.enableZoomSpring && this.zoomSpring.bounded;
            const step = this.panSmoother.step(springActive ? dt : 0);
            this.object.position.add(step);
            this.target.add(step);
        }
    }

    /** Before super.update: temporarily widen the distance limits to the hard walls so the spring has room */
    private applyZoomSpringBefore(): void {
        if (!this.enableZoomSpring || !this.zoomSpring.bounded) return;
        this.origMinDistance = this.minDistance;
        this.origMaxDistance = this.maxDistance;
        this.minDistance = this.zoomSpring.hardRangeMin;
        this.maxDistance = this.zoomSpring.hardRangeMax;
        this.boundsWidened = true;
    }

    /** After super.update: restore the distance limits and correct the camera distance from the spring result */
    private applyZoomSpringAfter(dt: number): void {
        if (this.boundsWidened) {
            this.minDistance = this.origMinDistance;
            this.maxDistance = this.origMaxDistance;
            this.boundsWidened = false;
        }
        if (!this.enableZoomSpring || !this.zoomSpring.bounded) return;
        const current = this.object.position.distanceTo(this.target);
        // Double-click recentering and two-finger pan move the center and must not be treated as a jump cut
        const smooth = this.zoomSpring.update(current, dt, this.target, this.recenter !== null || this.gestureApplied);
        if (Math.abs(smooth - current) > 1e-7) {
            const dir = this.springDir.copy(this.object.position).sub(this.target);
            const length = dir.length();
            if (length > 1e-7) this.object.position.copy(this.target).add(dir.multiplyScalar(smooth / length));
        }
    }
    //#endregion

    //#region Recentering (double-click animation)
    /**
     * Moves the rotation center to this point within RECENTER_DURATION: the camera stays in place and turns to look at it.
     * Called by NavInteraction when the model is clicked.
     */
    focusOn(point: THREE.Vector3): void {
        if (!this.enabled) return;
        this.clearPcSmooth();
        // During recentering the center is driven by the tween; leftover two-finger pan would fight it
        this.panSmoother.clear();
        this.recenter = { to: point.clone(), elapsed: 0 };
        this.fadeMark(1, MARK_FADE);
    }
    /** Moves the center to the new point within RECENTER_DURATION (each frame target.lerp(newPoint, t), with t going linearly from 0 to 1) */
    private applyRecenter(dt: number): void {
        const r = this.recenter;
        if (!r) return;
        r.elapsed += dt;
        const t = Math.min(1, r.elapsed / RECENTER_DURATION);
        this.target.lerp(r.to, t);
        if (t >= 1) {
            this.recenter = null;
            this.fadeMark(0, MARK_FADE_AFTER_RECENTER);
        }
    }
    //#endregion

    //#region Center mark
    private onInteractStart = (evt: { wheel?: boolean }) => {
        // No mark during wheel zoom or double-click
        if (evt.wheel || this.recenter) {
            if (this.markOpacity > 0) this.fadeMark(0, MARK_FADE);
            return;
        }
        this.holdTime = 0;
    };

    private onInteractEnd = (evt: { wheel?: boolean }) => {
        this.holdTime = null;
        if (evt.wheel || this.recenter) {
            if (this.markOpacity > 0) this.fadeMark(0, MARK_FADE);
            return;
        }
        // For a very short press (click) the mark has not appeared yet; fading out is harmless
        this.fadeMark(0, MARK_FADE);
    };

    private fadeMark(to: number, duration: number): void {
        this.markFrom = this.markOpacity;
        this.markTo = to;
        this.markDuration = duration;
        this.markElapsed = 0;
    }

    private setMarkOpacity(opacity: number): void {
        this.markOpacity = opacity;
        this.markFrom = opacity;
        this.markTo = opacity;
        this.markDuration = 0;
    }

    private updateMark(dt: number): void {
        if (this.holdTime !== null) {
            const before = this.holdTime;
            this.holdTime += dt;
            if (before < MARK_HOLD_DELAY && this.holdTime >= MARK_HOLD_DELAY) this.fadeMark(1, MARK_FADE);
        }
        if (this.markOpacity !== this.markTo) {
            this.markElapsed += dt;
            const t = this.markDuration > 0 ? Math.min(1, this.markElapsed / this.markDuration) : 1;
            this.markOpacity = this.markFrom + (this.markTo - this.markFrom) * t;
        }
        this.emitMark();
    }

    /** Notifies the UI only when the state changes */
    private emitMark(): void {
        const el = this.env.domElement;
        const projected = this.markOpacity > 0 ? projectToCanvas(this.target, this.env.camera, el.clientWidth, el.clientHeight) : null;
        const next: PivotMarkState = projected ? { visible: true, x: projected.x, y: projected.y, opacity: this.markOpacity } : HIDDEN_MARK;
        const prev = this.lastMark;
        if (prev.visible === next.visible && prev.x === next.x && prev.y === next.y && prev.opacity === next.opacity) return;
        this.lastMark = next;
        this.env.events.emit('pivotMark', next);
    }
    //#endregion
}
