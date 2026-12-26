/** Two-finger pan smoothing. */
import { Vector3 } from 'three';
import { CONTROLLER_DAMPING, damp } from './ZoomSpring';

/** When the remaining pan (squared, world units) drops below this, flush it all at once instead of approaching forever */
const FLUSH_EPS_SQ = 1e-12;

/**
 * Two-finger pan smoother — uses the same damping as the distance output of {@link ZoomSpring}, so zoom and pan respond over the same time scale.
 *
 * Why it is needed: ZoomSpring damps the distance, while pan applied instantly each frame would respond on a different time scale.
 * When touch events and render frames are misaligned (0 events in one frame, 2 in the next), instant pan takes everything at once while smoothed zoom keeps going by inertia,
 * so on 0-event frames only the leftover zoom moves and the view swings back and forth relative to the fingers — the jitter seen when zooming and panning with two fingers at the same time.
 * With both going through the same damping, uneven input is low-passed the same way and the motion stays coherent.
 *
 * Usage: on input frames {@link add} a world offset; each frame {@link step} returns the offset to apply this frame, applied to both the camera and the target.
 */
export class PanSmoother {
    private _pending = new Vector3();
    private _step = new Vector3();

    /** Accumulates a world offset to apply */
    add(move: Vector3) {
        this._pending.add(move);
    }

    /**
     * Returns the offset to apply this frame (an internally reused vector; callers must not keep it).
     * @param dt frame interval (s); when ≤0, flushes everything at once, equivalent to no smoothing
     */
    step(dt: number): Vector3 {
        if (dt <= 0 || this._pending.lengthSq() < FLUSH_EPS_SQ) {
            this._step.copy(this._pending);
            this._pending.set(0, 0, 0);
            return this._step;
        }
        this._step.copy(this._pending).multiplyScalar(damp(CONTROLLER_DAMPING, dt));
        this._pending.sub(this._step);
        return this._step;
    }

    /** Whether there is pan left to apply */
    get active(): boolean {
        return this._pending.lengthSq() > 0;
    }

    /** Discards the leftover (called when the view is set programmatically, on recentering, or when leaving the mode) */
    clear() {
        this._pending.set(0, 0, 0);
    }
}
