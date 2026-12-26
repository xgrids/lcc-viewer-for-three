/** Zoom spring constraint for pivot mode. */
import { MathUtils, Vector3 } from 'three';

//#region Constants
/** Hard-wall multiplier / spring cushion multiplier */
const CUSHION = 1.35;
/** Spring damping (fraction kept per millisecond) — the closer to 1, the slower the spring-back */
const SPRING_DAMPING = 0.985;
/**
 * Output smoothing damping (fraction kept per millisecond) — must be smaller than SPRING_DAMPING (converge faster).
 * Two-finger pan smoothing ({@link PanSmoother}) shares this value so zoom and pan respond over the same time scale.
 */
export const CONTROLLER_DAMPING = 0.95;
//#endregion

//#region Helpers
/**
 * Frame-rate independent damping interpolation factor.
 * @param damping fraction kept per millisecond (0, 1)
 * @param dt frame interval (s)
 * @returns interpolation factor for this frame [0, 1]
 */
export function damp(damping: number, dt: number): number {
    return 1 - Math.pow(damping, dt * 1000);
}

/**
 * Spring pull-back correction (signed delta).
 *
 * - Returns 0 when within bounds
 * - When out of bounds, recovers the overshoot by the `pull` fraction and hard-caps it at `cushion`
 */
function springBack(v: number, min: number, max: number, pull: number, cushion: number): number {
    let over: number;
    if (v > max) {
        over = v - max;
    } else if (v < min) {
        over = v - min;
    } else {
        return 0;
    }

    const mag = Math.abs(over);
    const remaining = mag * (1 - pull);
    const rest = Math.min(remaining, cushion);
    return (rest - mag) * Math.sign(over);
}
//#endregion

/**
 * Zoom spring constraint — two-layer bounds (soft wall + hard wall) + spring-back + damped smooth output.
 */
export class ZoomSpring {
    private softMin = 0;
    private softMax = Infinity;
    private hardMin = 0;
    private hardMax = Infinity;

    private targetDist = 0;
    private smoothDist = 0;
    private hasBounds = false;
    private lastTarget: Vector3 | null = null;

    /**
     * Sets the viewing distance range and derives the soft/hard bounds.
     * Call once after the model loads; can be called again on reload (overwrites).
     */
    setBounds(radiusMin: number, radiusMax: number) {
        // Guard against non-finite values: NaN / Infinity would corrupt the soft/hard walls, then clamp to a NaN camera distance and render a black screen
        if (!Number.isFinite(radiusMin) || radiusMin <= 0) {
            console.warn('[ZoomSpring] invalid radiusMin, falling back to 0.2', radiusMin);
            radiusMin = 0.2;
        }
        if (!Number.isFinite(radiusMax)) {
            console.warn('[ZoomSpring] invalid radiusMax, falling back to radiusMin + 0.1', radiusMax);
            radiusMax = radiusMin + 0.1;
        }
        if (radiusMin >= radiusMax) {
            console.warn('[ZoomSpring] radiusMin >= radiusMax, auto-correcting');
            radiusMax = radiusMin + 0.1;
        }
        this.softMin = radiusMin;
        this.softMax = radiusMax;
        this.hardMin = Math.max(0.0001, radiusMin * (2 - CUSHION)); // radiusMin × 0.65
        this.hardMax = radiusMax * CUSHION; // radiusMax × 1.35
        this.hasBounds = true;
        // New bounds → reset the target snapshot so the next update reinitializes the state
        this.lastTarget = null;
    }

    /** Resets the internal state to the given distance */
    resetDistance(dist: number) {
        this.targetDist = dist;
        this.smoothDist = dist;
    }

    /** Whether bounds have been configured */
    get bounded(): boolean {
        return this.hasBounds;
    }

    /** Current hard-wall minimum (for external clamping) */
    get hardRangeMin(): number {
        return this.hardMin;
    }

    /** Current hard-wall maximum (for external clamping) */
    get hardRangeMax(): number {
        return this.hardMax;
    }

    /**
     * Per-frame update: input → spring → smoothed output.
     *
     * ## State model (the target value is the source of truth)
     * - `targetDist`: distance the user intends (including spring pull-back), persisted across frames;
     * - `smoothDist`: distance output to the camera in the previous frame, i.e. the camera distance before this frame's controller runs.
     *
     * This frame's controller change to the camera distance (zoom/wheel/two-finger) = `inputDist / smoothDist`, accumulated proportionally into
     * `targetDist`; the camera then does a frame-rate independent damped interpolation from `smoothDist` toward `targetDist`.
     * Whatever is not yet interpolated stays in `targetDist` and is chased in the next frame, **so it is not lost by re-reading the distance from the camera every frame**
     * (the old implementation took inputDist directly as targetDist every frame, discarding the smoothing remainder, so smoothing degraded into a per-frame jumping zoom gain).
     *
     * ## Jump-cut detection
     * If the target changes and the distance differs from the previous output → treated as a programmatic jump cut, and the state snaps to it.
     * During two-finger gestures (zoom + pan move the target in the same frame) / the double-click recentering tween, the caller must pass `skipTargetCheck`;
     * otherwise "frames with pan treated as jump cuts and applied 100%" alternate with "frames without pan that are smoothed", which shows up as pinch jitter.
     *
     * @param inputDist raw spherical radius computed by this frame's controller (actual distance from the camera to the target)
     * @param dt frame interval (s); at 0 or negative, no pull-back or smoothing is done, input is only accumulated and the camera stays in place
     * @param target current rotation center
     * @param skipTargetCheck when true, skips target-change detection (used during two-finger gestures / the recentering animation)
     * @returns smoothed distance to assign to the camera
     */
    update(inputDist: number, dt: number, target: Vector3, skipTargetCheck = false): number {
        if (!this.hasBounds) {
            this.targetDist = inputDist;
            this.smoothDist = inputDist;
            return inputDist;
        }

        if (!this.lastTarget) {
            // First initialization
            this.lastTarget = target.clone();
            this.resetDistance(inputDist);
            return inputDist;
        }

        const targetMoved = this.lastTarget.distanceToSquared(target) > 1e-10;
        // Sync the snapshot every frame (including frames that skip the check) so a stale snapshot is not mistaken for a jump cut after the gesture ends
        if (targetMoved) this.lastTarget.copy(target);
        // Jump cut vs pan: target changed and the distance also deviates from the previous output → jump cut, snap the state
        if (!skipTargetCheck && targetMoved && Math.abs(inputDist - this.smoothDist) > 1e-4) {
            this.resetDistance(inputDist);
            return inputDist;
        }

        // --- Step 1: accumulate this frame's input (proportionally, matching zoom's multiplicative semantics) + hard clamp ---
        const prev = this.smoothDist;
        this.targetDist = prev > 1e-9 ? this.targetDist * (inputDist / prev) : inputDist;
        this.targetDist = MathUtils.clamp(this.targetDist, this.hardMin, this.hardMax);

        // --- Step 2: spring pull-back (runs unconditionally every frame) ---
        if (dt > 0) {
            const pull = damp(SPRING_DAMPING, dt);
            let dRef: number | null = null;
            if (this.targetDist > this.softMax) {
                dRef = this.softMax;
            } else if (this.targetDist < this.softMin) {
                dRef = this.softMin;
            }
            if (dRef !== null) {
                const cushion = dRef * (CUSHION - 1); // dRef × 0.35
                this.targetDist += springBack(this.targetDist, this.softMin, this.softMax, pull, cushion);
            }
        }

        // --- Step 3: damped smooth output ---
        if (dt > 0) {
            const smooth = damp(CONTROLLER_DAMPING, dt);
            this.smoothDist = MathUtils.lerp(this.smoothDist, this.targetDist, smooth);
        } else {
            // No dt (e.g. update called synchronously inside an event): the camera stays in place; input is already accumulated in targetDist and caught up next frame
            this.smoothDist = inputDist;
        }

        return this.smoothDist;
    }
}
