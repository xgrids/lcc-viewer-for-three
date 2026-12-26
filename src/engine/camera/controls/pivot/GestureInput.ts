/**
 * No forced-landscape transform is applied (this project does not simulate landscape orientation).
 */
/**
 * GestureInput — two-finger gesture capture (native pointer tracking)
 *
 * Three responsibilities:
 * 1. Interaction: tracks the two touch pointers directly (pointerdown/move/up/cancel) and maintains the two-finger session
 * 2. Values: zoom delta (per-frame distance ratio) and pan delta (per-frame midpoint pixel offset)
 * 3. Switches: enableZoom / enablePan control whether each delta is captured
 *
 * Consumers (FirstPersonControl / PivotControl) call consume() every frame to read the deltas and apply them as needed.
 *
 * Zoom convention:
 * - scaleDelta = 1: no change
 * - scaleDelta > 1: fingers spread, zoom in
 * - scaleDelta < 1: fingers pinch together, zoom out
 *
 * Design notes (compared with an earlier Hammer.js recognizer + mutual exclusion approach):
 * - No gesture recognizer and no pinch/pan mutual exclusion (Deciding→Pinch|Pan).
 * - Each pointermove computes zoom (distance ratio) and pan (midpoint offset) from "the same two fingers at the same moment",
 *   and both are **output in parallel in the same frame**; consumers consume and apply once per frame,
 *   which removes the jitter and misdetection caused by recognizer switching / midpoint drift at the root.
 * - Deltas accumulate in the event callbacks (scaleDelta multiplied, panDelta summed) and are reset after consume() reads them.
 */

/** Gesture phase, lets consumers track the gesture lifecycle */
export const enum GesturePhase {
    None = 0,
    /** Two-finger gesture in progress (zoom + pan in parallel) */
    Active = 1
}

/** Delta snapshot returned by consume() */
export interface GestureDelta {
    /** Per-frame zoom ratio: 1 no change, >1 zoom in, <1 zoom out */
    scaleDelta: number;
    /** Per-frame pan offset in pixels */
    panDeltaX: number;
    panDeltaY: number;
    /** Current gesture phase */
    phase: GesturePhase;
}

/**
 * Two-finger gesture capturer.
 *
 * Lifecycle:
 * - attach(container) binds native pointer events and starts capturing
 * - detach() unbinds events and stops capturing
 * - consume() reads and resets the deltas each frame (called by consumers in update)
 * - reset() forcibly clears all accumulated deltas and touch points
 */
export class GestureInput {
    //#region Switches
    enableZoom = true;
    enablePan = true;
    //#endregion

    //#region Accumulated deltas (written by event callbacks, reset after consume reads them)
    private _scaleDelta = 1;
    private _panDeltaX = 0;
    private _panDeltaY = 0;
    private _phase: GesturePhase = GesturePhase.None;
    //#endregion

    //#region Native pointer tracking state
    /** Bound container, unbound on detach */
    private _container: HTMLElement | null = null;
    /** The container's touch-action before attach, restored on detach */
    private _prevTouchAction = '';
    /** Touch point positions: pointerId → screen coordinates (Map keeps insertion order, so the first two fingers are stable) */
    private _points = new Map<number, { x: number; y: number }>();
    /** Distance between the two fingers in the previous frame; its change is the zoom amount */
    private _lastDist = 0;
    /** Midpoint of the two fingers in the previous frame; its displacement is the pan amount */
    private _lastMid = { x: 0, y: 0 };
    //#endregion

    /**
     * Attaches to the given container and binds native touch pointer events to start capturing two-finger gestures.
     * Only handles pointerType === 'touch'; desktop mouse input does not go through this module (each consumer handles it itself).
     */
    attach(container: HTMLElement) {
        if (this._container) return;
        this._container = container;
        // Keep the browser from consuming touch events (prevents iOS page zoom from firing pointercancel and interrupting the gesture)
        this._prevTouchAction = container.style.touchAction;
        container.style.touchAction = 'none';
        container.addEventListener('pointerdown', this._onPointerDown);
        container.addEventListener('pointermove', this._onPointerMove);
        container.addEventListener('pointerup', this._onPointerUp);
        container.addEventListener('pointercancel', this._onPointerUp);
    }

    /** Unbinds events and stops capturing */
    detach() {
        if (this._container) {
            this._container.removeEventListener('pointerdown', this._onPointerDown);
            this._container.removeEventListener('pointermove', this._onPointerMove);
            this._container.removeEventListener('pointerup', this._onPointerUp);
            this._container.removeEventListener('pointercancel', this._onPointerUp);
            this._container.style.touchAction = this._prevTouchAction;
            this._container = null;
        }
        this.reset();
    }

    /** Reads the current frame's deltas and resets them; consumers call this once per frame */
    consume(): GestureDelta {
        const result: GestureDelta = {
            scaleDelta: this._scaleDelta,
            panDeltaX: this._panDeltaX,
            panDeltaY: this._panDeltaY,
            phase: this._phase
        };
        // Reset the frame deltas; phase is maintained by gesture start/end and left untouched here
        this._scaleDelta = 1;
        this._panDeltaX = 0;
        this._panDeltaY = 0;
        return result;
    }

    /** Forcibly clears all accumulated deltas and touch points (called on scene / mode switches) */
    reset() {
        this._scaleDelta = 1;
        this._panDeltaX = 0;
        this._panDeltaY = 0;
        this._phase = GesturePhase.None;
        this._points.clear();
        this._lastDist = 0;
        this._lastMid = { x: 0, y: 0 };
    }

    /** Whether a two-finger gesture is currently active */
    get active(): boolean {
        return this._phase === GesturePhase.Active;
    }

    //#region Native pointer callbacks (arrow functions bind this)

    private _onPointerDown = (evt: PointerEvent) => {
        if (evt.pointerType !== 'touch') return;
        // Only count touches on the canvas: fingers on UI layers such as the joystick (target is not the canvas) are ignored,
        // so "joystick finger + touch-area finger" is not mistaken for a two-finger gesture that blocks single-finger rotation
        if (!(evt.target instanceof HTMLCanvasElement)) return;
        this._points.set(evt.pointerId, { x: evt.clientX, y: evt.clientY });
        // The second finger going down starts a two-finger session
        if (this._points.size >= 2 && this._phase === GesturePhase.None) {
            this._phase = GesturePhase.Active;
            this._updateReference();
        }
    };

    private _onPointerMove = (evt: PointerEvent) => {
        if (evt.pointerType !== 'touch' || !this._points.has(evt.pointerId)) return;
        this._points.set(evt.pointerId, { x: evt.clientX, y: evt.clientY });
        if (this._phase === GesturePhase.Active && this._points.size >= 2) {
            this._sample();
        }
    };

    private _onPointerUp = (evt: PointerEvent) => {
        if (evt.pointerType !== 'touch') return;
        if (!this._points.delete(evt.pointerId)) return;
        if (this._phase !== GesturePhase.Active) return;
        if (this._points.size >= 2) {
            // Finger swap with three fingers: reset the reference to avoid zoom/pan jumps
            this._updateReference();
        } else {
            // Down to one or zero fingers: end the session (consumers handle any remaining single finger)
            this._phase = GesturePhase.None;
            this._lastDist = 0;
        }
    };

    //#endregion

    /** Returns the first two current touch points (by insertion order) */
    private _firstTwo(): [{ x: number; y: number }, { x: number; y: number }] | null {
        if (this._points.size < 2) return null;
        const pts = Array.from(this._points.values());
        return [pts[0], pts[1]];
    }

    /** Resets the distance/midpoint reference from the current first two fingers; deltas are measured from it */
    private _updateReference() {
        const pts = this._firstTwo();
        if (!pts) return;
        this._lastDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        this._lastMid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
    }

    /**
     * Per-frame sampling: computes zoom and pan from the same two fingers at the same moment and accumulates them into the frame deltas (reset after consume reads them).
     * Zoom and pan are output **in parallel in the same frame**, with no mutual exclusion.
     */
    private _sample() {
        const pts = this._firstTwo();
        if (!pts) return;
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;

        // Zoom: ratio of finger distances (larger distance = zoom in, matching scaleDelta); multiplying keeps multiple samples per frame correct
        if (this.enableZoom && this._lastDist > 0) {
            this._scaleDelta *= dist / this._lastDist;
        }

        // Pan: pixel offset of the two-finger midpoint
        if (this.enablePan) {
            const dx = midX - this._lastMid.x;
            const dy = midY - this._lastMid.y;
            this._panDeltaX += dx;
            this._panDeltaY += dy;
        }

        this._lastDist = dist;
        this._lastMid = { x: midX, y: midY };
    }
}
