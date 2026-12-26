import type { CameraService } from '../camera/CameraService';
import { Emitter } from '../Emitter';
import { RoamAnimation, type AnimTrack } from './roamTrack';

export interface RoamState {
    /** A track exists */
    available: boolean;
    /** The camera is following the track (playing or paused on it) */
    active: boolean;
    playing: boolean;
    /** Current time and total duration (seconds) */
    time: number;
    duration: number;
}

export interface RoamServiceEvents extends Record<string, unknown> {
    /** State or playback time changed (once per frame while playing) */
    change: RoamState;
}

/**
 * Camera tour playback: animated camera + play / pause / timeline:
 * - The track is the default camera animation (defaultTracks: figure 8 / orbit), played in a loop by CameraService
 * - When paused the camera stays on the track; dragging the timeline jumps to a moment (and pauses)
 * - Interacting with the view hands control back to the previous camera mode (handled by CameraService);
 *   playing again resumes from where it left off
 */
export class RoamService {
    readonly events = new Emitter<RoamServiceEvents>();
    private anim: RoamAnimation | null = null;
    private readonly off: () => void;

    constructor(private readonly camera: CameraService) {
        this.off = camera.events.on('animationChange', () => this.emit());
    }

    get state(): RoamState {
        const anim = this.anim;
        const active = this.active;
        return {
            available: anim !== null,
            active,
            playing: active && !anim!.paused,
            time: anim?.time ?? 0,
            duration: anim?.duration ?? 0
        };
    }

    private get active(): boolean {
        return this.anim !== null && this.camera.animation === this.anim;
    }

    /** Set a track directly, played in a loop */
    setTrack(track: AnimTrack | null): void {
        if (this.active) this.camera.stopAnimation();
        this.anim = track && track.keyframes.times.length ? new RoamAnimation(track) : null;
        this.emit();
    }

    play(): void {
        const anim = this.anim;
        if (!anim) return;
        if (anim.ended) anim.seek(0);
        anim.paused = false;
        if (!this.active) this.camera.playAnimation(anim);
        this.emit();
    }

    pause(): void {
        if (!this.anim || !this.active || this.anim.paused) return;
        this.anim.paused = true;
        this.emit();
    }

    toggle(): void {
        if (this.state.playing) this.pause();
        else this.play();
    }

    /** Jump to a given second and pause (timeline drag) */
    seek(time: number): void {
        const anim = this.anim;
        if (!anim) return;
        anim.paused = true;
        anim.seek(time);
        if (!this.active) this.camera.playAnimation(anim);
        this.emit();
    }

    /** Called every frame after CameraService.update: reports the time while playing, pauses on the last frame when done */
    update(): void {
        const anim = this.anim;
        if (!anim || !this.active || anim.paused) return;
        if (anim.ended) anim.paused = true;
        this.emit();
    }

    dispose(): void {
        this.off();
        this.events.clear();
    }

    private emit(): void {
        this.events.emit('change', this.state);
    }
}
