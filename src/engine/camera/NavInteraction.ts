import * as THREE from 'three';
import type { SurfacePicker } from '../SurfacePicker';

/** A press counts as a click only if the total movement from down to up is less than this many pixels */
export const TAP_EPSILON = 15;
/** Two presses less than this many milliseconds apart and less than DOUBLE_DIST pixels apart count as a double click */
export const DOUBLE_INTERVAL_MS = 300;
export const DOUBLE_DIST = 8;

export interface ClickModifiers {
    shift: boolean;
    ctrl: boolean;
}

/** What to do when a click lands on the model; implemented by CameraService. */
export interface ClickTarget {
    /** Whether clicks are accepted right now (clicks do nothing in first-person / walk with gaming controls) */
    acceptsClicks(): boolean;
    onClick(point: THREE.Vector3, mods: ClickModifiers): void;
    onDoubleClick(point: THREE.Vector3, mods: ClickModifiers): void;
}

export interface NavInteractionOptions {
    canvas: HTMLElement;
    camera: THREE.Camera;
    getPicker(): SurfacePicker | null;
    target: ClickTarget;
    now?: () => number;
}

/**
 * Click / double-click detection on the canvas:
 * - Single click: only if dragged less than 15 px; the second press of a double click is not a single click
 * - Double click: two presses < 300 ms apart and < 8 px apart
 * - Multi-finger touch is not a click
 * Callbacks fire only when the model is hit; what each camera mode does is up to the ClickTarget.
 */
export class NavInteraction {
    private down: { id: number; x: number; y: number; moved: number; lastX: number; lastY: number } | null = null;
    private suppressClick = false;
    private lastTap = { time: 0, x: 0, y: 0 };
    private activePointers = 0;
    private readonly raycaster = new THREE.Raycaster();
    private readonly now: () => number;

    constructor(private readonly options: NavInteractionOptions) {
        this.now = options.now ?? (() => Date.now());
        const { canvas } = options;
        canvas.addEventListener('pointerdown', this.onPointerDown);
        canvas.addEventListener('pointermove', this.onPointerMove);
        window.addEventListener('pointerup', this.onPointerUp);
        window.addEventListener('pointercancel', this.onPointerCancel);
    }

    dispose(): void {
        const { canvas } = this.options;
        canvas.removeEventListener('pointerdown', this.onPointerDown);
        canvas.removeEventListener('pointermove', this.onPointerMove);
        window.removeEventListener('pointerup', this.onPointerUp);
        window.removeEventListener('pointercancel', this.onPointerCancel);
    }

    /** Model position hit by a point on the canvas (CSS pixels within the canvas). */
    pickAt(x: number, y: number): THREE.Vector3 | null {
        const picker = this.options.getPicker();
        if (!picker) return null;
        const { canvas, camera } = this.options;
        const width = Math.max(canvas.clientWidth, 1);
        const height = Math.max(canvas.clientHeight, 1);
        this.raycaster.setFromCamera(new THREE.Vector2((x / width) * 2 - 1, -(y / height) * 2 + 1), camera);
        return picker.pick(this.raycaster.ray.origin, this.raycaster.ray.direction);
    }

    private local(e: PointerEvent): { x: number; y: number } {
        const rect = this.options.canvas.getBoundingClientRect();
        return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    private onPointerDown = (e: PointerEvent) => {
        this.activePointers++;
        if (this.activePointers > 1) {
            // A second finger went down: this is a gesture, not a click
            this.down = null;
            this.lastTap.time = 0;
            return;
        }
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (!this.options.target.acceptsClicks()) return;

        this.down = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0, lastX: e.clientX, lastY: e.clientY };

        const now = this.now();
        if (
            now - this.lastTap.time < DOUBLE_INTERVAL_MS &&
            Math.abs(e.clientX - this.lastTap.x) < DOUBLE_DIST &&
            Math.abs(e.clientY - this.lastTap.y) < DOUBLE_DIST
        ) {
            this.suppressClick = true;
            this.lastTap.time = 0;
            const { x, y } = this.local(e);
            const point = this.pickAt(x, y);
            if (point) this.options.target.onDoubleClick(point, modifiers(e));
        } else {
            this.lastTap = { time: now, x: e.clientX, y: e.clientY };
        }
    };

    private onPointerMove = (e: PointerEvent) => {
        const down = this.down;
        if (!down || down.id !== e.pointerId) return;
        down.moved += Math.abs(e.clientX - down.lastX) + Math.abs(e.clientY - down.lastY);
        down.lastX = e.clientX;
        down.lastY = e.clientY;
    };

    private onPointerUp = (e: PointerEvent) => {
        this.activePointers = Math.max(0, this.activePointers - 1);
        const down = this.down;
        if (!down || down.id !== e.pointerId) return;
        this.down = null;
        if (this.suppressClick) {
            this.suppressClick = false;
            return;
        }
        if (down.moved >= TAP_EPSILON || !this.options.target.acceptsClicks()) return;
        const rect = this.options.canvas.getBoundingClientRect();
        const point = this.pickAt(down.x - rect.left, down.y - rect.top);
        if (point) this.options.target.onClick(point, modifiers(e));
    };

    private onPointerCancel = () => {
        this.activePointers = 0;
        this.down = null;
        this.suppressClick = false;
    };
}

function modifiers(e: PointerEvent): ClickModifiers {
    return { shift: e.shiftKey, ctrl: e.ctrlKey };
}
