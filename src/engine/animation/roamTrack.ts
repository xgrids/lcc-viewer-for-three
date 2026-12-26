import * as THREE from 'three';
import type { AnimTrack } from '../settings/settings';
import { AnimCursor } from './AnimCursor';
import { CubicSpline } from './spline';

export type { AnimTrack };

/** Camera animation: gives the camera position, look-at point and field of view every frame. Used by CameraService during playback. */
export interface CameraAnimation {
    readonly position: THREE.Vector3;
    readonly target: THREE.Vector3;
    /** Field of view (degrees) */
    readonly fov: number;
    update(dt: number): void;
}

/**
 * Plays an animation track, ported from open-source code (license in THIRD-PARTY-NOTICES.md):
 * playhead + spline (position, look-at point, field of view).
 * Adds pause and seek for the play button and the timeline.
 */
export class RoamAnimation implements CameraAnimation {
    readonly cursor: AnimCursor = new AnimCursor(0, 'none');
    readonly position = new THREE.Vector3();
    readonly target = new THREE.Vector3();
    fov = 60;
    /** Paused: the camera stays on the current frame and does not advance */
    paused = false;
    private readonly spline: CubicSpline;
    private readonly frameRate: number;
    private readonly result: number[] = [];

    constructor(track: AnimTrack) {
        const { keyframes, duration, frameRate, loopMode, smoothness } = track;
        const { times, values } = keyframes;
        const { position, target, fov } = values;

        // construct the points array containing position, target and fov
        const points: number[] = [];
        for (let i = 0; i < times.length; i++) {
            points.push(position[i * 3], position[i * 3 + 1], position[i * 3 + 2]);
            points.push(target[i * 3], target[i * 3 + 1], target[i * 3 + 2]);
            points.push(fov[i]);
        }

        const extra = duration === times[times.length - 1] / frameRate ? 1 : 0;

        // 'repeat' wraps the path from the last key back to the first; 'none' and
        // 'pingpong' clamp at the outer keys, holding the end poses instead
        this.spline =
            loopMode === 'repeat'
                ? CubicSpline.fromPointsLooping((duration + extra) * frameRate, times, points, smoothness)
                : CubicSpline.fromPoints(times, points, smoothness);
        this.cursor.reset(duration, loopMode);
        this.frameRate = frameRate;
        this.evaluate();
    }

    get duration(): number {
        return this.cursor.duration;
    }

    get ended(): boolean {
        return this.cursor.ended;
    }

    /** Current playback time (seconds) */
    get time(): number {
        return this.cursor.value;
    }

    /** Jump to the given second */
    seek(time: number): void {
        this.cursor.value = time;
        this.evaluate();
    }

    update(dt: number): void {
        if (!this.paused) this.cursor.update(dt);
        this.evaluate();
    }

    private evaluate(): void {
        const { result } = this;
        this.spline.evaluate(this.cursor.value * this.frameRate, result);
        if (result.every(Number.isFinite)) {
            this.position.set(result[0], result[1], result[2]);
            this.target.set(result[3], result[4], result[5]);
            this.fov = result[6];
        }
    }
}
