import * as THREE from 'three';
import { WORLD_UP, type CameraMode, type ControlEnv, type IControl, type NavigateOptions } from '../types';
import {
    anglesFromDirection,
    directionFromAngles,
    hasMoveIntent,
    mergeStick,
    PITCH_LIMIT,
    readMoveInput,
    shortestAngle,
    type MoveInput
} from './lookMath';

/** Rotation damping: fraction decayed per frame at 60 fps */
const ROTATE_DAMPING = 0.15;
/** A drag must exceed this many pixels to count as looking; dragging interrupts auto-navigation */
const DRAG_EPSILON = 15;
/** How fast to turn toward the target during auto-navigation (1/s) */
const NAV_TURN_RATE = 6;

/**
 * Two rotation feels:
 * - `inertia` (first-person): each frame rotates by "accumulated amount × speed", then decays the accumulated amount, so it keeps gliding after release.
 *   Total rotation is about drag amount × speed / damping.
 * - `follow` (walk): each frame rotates only part of the accumulated amount, so the camera smoothly catches up with the finger;
 *   total rotation equals exactly drag amount × speed.
 */
export type LookStyle = 'inertia' | 'follow';

interface DragState {
    pointerId: number;
    /** 0 left button / touch: look; 2 right button: pan */
    button: number;
    lastX: number;
    lastY: number;
    /** Accumulated movement (px); counts as a drag only after exceeding DRAG_EPSILON */
    moved: number;
}

/** Auto-navigation in progress */
export interface NavState {
    target: THREE.Vector3;
    speedMul: number;
    /** Distance to the target in the previous frame, used to detect being blocked */
    prevDist: number;
    blockedTime: number;
}

/**
 * Shared first-person view logic: looking around, movement intent from keyboard + joystick, and turning during auto-navigation.
 * How the camera actually moves (free fly / walking on the ground) is decided by the subclass's move().
 *
 * Two ways to look around:
 * - Normal: press and drag to look
 * - Gaming controls (env.gaming, desktop): click the view to lock the mouse, then moving the mouse looks around; Esc unlocks
 */
export abstract class FreeLookControl implements IControl {
    abstract readonly mode: CameraMode;
    /** Speed: rotation factor for dragging across the full window width (or height) */
    protected abstract readonly lookSpeed: number;
    protected abstract readonly lookStyle: LookStyle;

    protected yaw = 0;
    protected pitch = 0;
    protected readonly dir = new THREE.Vector3();
    protected readonly keys = new Set<string>();
    protected nav: NavState | null = null;

    /** Drag amount not yet applied (normalized by window size) */
    private pendingYaw = 0;
    private pendingPitch = 0;
    private drag: DragState | null = null;
    private enabled = false;
    private readonly toTarget = new THREE.Vector3();

    constructor(protected readonly env: ControlEnv) {}

    enable(): void {
        this.enabled = true;
        this.restoreFromCamera();
        const el = this.env.domElement;
        el.addEventListener('pointerdown', this.onPointerDown);
        el.addEventListener('pointermove', this.onPointerMove);
        el.addEventListener('pointerup', this.onPointerEnd);
        el.addEventListener('pointercancel', this.onPointerEnd);
        el.addEventListener('contextmenu', this.onContextMenu);
        window.addEventListener('keydown', this.onKeyDown);
        window.addEventListener('keyup', this.onKeyUp);
        window.addEventListener('blur', this.onBlur);
        if (typeof document !== 'undefined') document.addEventListener('mousemove', this.onLockedMove);
    }

    disable(): void {
        this.enabled = false;
        const el = this.env.domElement;
        el.removeEventListener('pointerdown', this.onPointerDown);
        el.removeEventListener('pointermove', this.onPointerMove);
        el.removeEventListener('pointerup', this.onPointerEnd);
        el.removeEventListener('pointercancel', this.onPointerEnd);
        el.removeEventListener('contextmenu', this.onContextMenu);
        window.removeEventListener('keydown', this.onKeyDown);
        window.removeEventListener('keyup', this.onKeyUp);
        window.removeEventListener('blur', this.onBlur);
        if (typeof document !== 'undefined') document.removeEventListener('mousemove', this.onLockedMove);
        this.releasePointerLock();
        this.keys.clear();
        this.drag = null;
        this.pendingYaw = 0;
        this.pendingPitch = 0;
        this.cancelNavigation();
    }

    onGamingChange(): void {
        if (!this.env.gaming) this.releasePointerLock();
    }

    update(dt: number): void {
        if (!this.enabled) return;
        const step = Math.min(dt, 0.1);
        this.applyLook(step);
        const input = mergeStick(readMoveInput(this.keys), this.env.stick);
        // Stop auto-navigation once the user moves
        if (this.nav && hasMoveIntent(input)) this.cancelNavigation();
        if (this.nav) this.turnTowardNav(step);
        this.move(step, input);
        this.applyOrientation();
    }

    restoreFromCamera(): void {
        this.env.camera.getWorldDirection(this.dir);
        const { yaw, pitch } = anglesFromDirection(this.dir);
        this.yaw = yaw;
        this.pitch = pitch;
        this.pendingYaw = 0;
        this.pendingPitch = 0;
        this.env.camera.up.copy(WORLD_UP);
    }

    navigateTo(point: THREE.Vector3, options: NavigateOptions = {}): void {
        const wasNavigating = this.nav !== null;
        this.nav = { target: point.clone(), speedMul: options.speedMul ?? 1, prevDist: Infinity, blockedTime: 0 };
        if (!wasNavigating) this.env.events.emit('navigating', true);
    }

    cancelNavigation(): void {
        if (!this.nav) return;
        this.nav = null;
        this.env.events.emit('navigating', false);
    }

    dispose(): void {
        this.disable();
    }

    /** Implemented by subclasses: updates camera.position from the movement intent; while this.nav is set, moves toward the target and calls cancelNavigation on arrival. */
    protected abstract move(dt: number, input: MoveInput): void;

    /** Right-drag (px). Ignored by default; first-person uses it to pan. */
    protected pan(_dx: number, _dy: number): void {}

    /** A two-finger gesture is in progress (mobile): a single finger does not look around meanwhile. No two-finger gesture by default; first-person uses pinch to move forward/back. */
    protected touchGestureActive(): boolean {
        return false;
    }

    /** Where to look during auto-navigation: at the target point by default. Walk mode only turns horizontally. */
    protected navLookPitch(toTarget: THREE.Vector3): number {
        return anglesFromDirection(toTarget).pitch;
    }

    /**
     * Detects being blocked: approaching the target slower than blockedSpeed m/s for blockedDuration seconds counts as blocked.
     */
    protected trackProgress(distance: number, dt: number, blockedSpeed: number, blockedDuration: number): boolean {
        const nav = this.nav;
        if (!nav) return false;
        if (nav.prevDist !== Infinity && dt > 0) {
            const speed = (nav.prevDist - distance) / dt;
            if (speed < blockedSpeed) {
                nav.blockedTime += dt;
                if (nav.blockedTime >= blockedDuration) return true;
            } else {
                nav.blockedTime = 0;
            }
        }
        nav.prevDist = distance;
        return false;
    }

    protected applyOrientation(): void {
        const { camera } = this.env;
        directionFromAngles(this.yaw, this.pitch, this.dir);
        camera.up.copy(WORLD_UP);
        camera.lookAt(camera.position.x + this.dir.x, camera.position.y + this.dir.y, camera.position.z + this.dir.z);
    }

    /**
     * Records the drag amount (normalized by window width/height). The actual rotation happens every frame in applyLook.
     * Direction: the camera follows the mouse; dragging right turns the view right, dragging down looks down.
     */
    protected look(dx: number, dy: number): void {
        this.pendingYaw -= dx / Math.max(window.innerWidth, 1);
        this.pendingPitch -= dy / Math.max(window.innerHeight, 1);
    }

    private applyLook(dt: number): void {
        if (this.pendingYaw === 0 && this.pendingPitch === 0) return;
        // Scaled to 60 fps so the feel does not change with frame rate
        const frames = dt * 60;
        const keep = Math.pow(1 - ROTATE_DAMPING, frames);
        const gain = this.lookStyle === 'inertia' ? this.lookSpeed * frames : this.lookSpeed * (1 - keep);
        const yaw = this.pendingYaw * gain;
        const pitch = this.pendingPitch * gain;
        this.pendingYaw *= keep;
        this.pendingPitch *= keep;
        if (Math.abs(this.pendingYaw) < 1e-6) this.pendingYaw = 0;
        if (Math.abs(this.pendingPitch) < 1e-6) this.pendingPitch = 0;

        this.yaw += yaw;
        this.pitch = THREE.MathUtils.clamp(this.pitch + pitch, -PITCH_LIMIT, PITCH_LIMIT);
    }

    /** Smoothly turns toward the target during auto-navigation */
    private turnTowardNav(dt: number): void {
        const nav = this.nav!;
        this.toTarget.copy(nav.target).sub(this.env.camera.position);
        if (this.toTarget.lengthSq() < 1e-8) return;
        const wanted = anglesFromDirection(this.toTarget);
        const f = 1 - Math.exp(-NAV_TURN_RATE * dt);
        this.yaw += shortestAngle(wanted.yaw - this.yaw) * f;
        const pitch = this.navLookPitch(this.toTarget);
        this.pitch = THREE.MathUtils.clamp(this.pitch + (pitch - this.pitch) * f, -PITCH_LIMIT, PITCH_LIMIT);
    }

    private isLocked(): boolean {
        return typeof document !== 'undefined' && document.pointerLockElement === this.env.domElement;
    }

    private releasePointerLock(): void {
        if (this.isLocked()) document.exitPointerLock?.();
    }

    // Displacement uses clientX/Y deltas instead of movementX: touch events in iOS Safari have no movementX
    private onPointerDown = (e: PointerEvent) => {
        // Gaming controls (desktop): a click locks the mouse
        if (this.env.gaming && !this.env.mobile && e.pointerType === 'mouse' && e.button === 0) {
            // Pointer lock is handled by PointerLockManager; do not request it again here, since two simultaneous requests make the browser throw
            return;
        }
        if (this.drag) return;
        if (e.pointerType === 'touch' && this.touchGestureActive()) return;
        if (e.button !== 0 && e.button !== 2) return;
        this.drag = { pointerId: e.pointerId, button: e.button, lastX: e.clientX, lastY: e.clientY, moved: 0 };
        this.env.domElement.setPointerCapture?.(e.pointerId);
    };

    private onPointerMove = (e: PointerEvent) => {
        const drag = this.drag;
        if (!drag || e.pointerId !== drag.pointerId || this.isLocked()) return;
        // A second finger went down: hand over to the two-finger gesture; this finger stops looking and does not resume after one finger lifts
        if (e.pointerType === 'touch' && this.touchGestureActive()) {
            this.endDrag();
            return;
        }
        const dx = e.clientX - drag.lastX;
        const dy = e.clientY - drag.lastY;
        drag.lastX = e.clientX;
        drag.lastY = e.clientY;
        const before = drag.moved;
        drag.moved += Math.abs(dx) + Math.abs(dy);
        // Stop auto-navigation as soon as a drag starts
        if (before < DRAG_EPSILON && drag.moved >= DRAG_EPSILON) this.cancelNavigation();
        if (drag.button === 2) this.pan(dx, dy);
        else this.look(dx, dy);
    };

    /** Mouse movement while pointer-locked: looks around without holding a button */
    private onLockedMove = (e: MouseEvent) => {
        if (!this.isLocked()) return;
        this.look(e.movementX, e.movementY);
    };

    private onPointerEnd = (e: PointerEvent) => {
        if (!this.drag || e.pointerId !== this.drag.pointerId) return;
        this.endDrag();
    };

    private endDrag(): void {
        const drag = this.drag;
        if (!drag) return;
        this.drag = null;
        const el = this.env.domElement;
        if (el.hasPointerCapture?.(drag.pointerId)) el.releasePointerCapture(drag.pointerId);
    }

    private onContextMenu = (e: Event) => e.preventDefault();

    private onKeyDown = (e: KeyboardEvent) => {
        if (isTypingTarget(e.target)) return;
        // Space is reserved for jumping: keep it from pressing the focused button or scrolling the page
        if (e.code === 'Space' && this.mode === 'walk') e.preventDefault();
        this.keys.add(e.code);
    };

    private onKeyUp = (e: KeyboardEvent) => {
        this.keys.delete(e.code);
    };

    private onBlur = () => {
        this.keys.clear();
    };
}

function isTypingTarget(target: EventTarget | null): boolean {
    return (
        typeof HTMLElement !== 'undefined' &&
        target instanceof HTMLElement &&
        (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
    );
}
