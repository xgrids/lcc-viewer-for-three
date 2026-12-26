import type { CameraService } from './CameraService';
import type { CameraMode } from './types';

const isCaptureMode = (mode: CameraMode | null) => mode === 'walk' || mode === 'first-person';
/** Treat it as a user gesture when the browser does not support userActivation */
const hasUserActivation = () => (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive !== false;

/**
 * Pointer lock for gaming controls, ported from open-source code (license in THIRD-PARTY-NOTICES.md):
 * - On desktop, lock the pointer when gaming controls are on and first-person or walk is entered; unlock on leaving
 * - Unlike the original code: when Esc releases the lock or the browser refuses it, gaming controls stay on
 *   (the switch in settings is unchanged), only the pointer is released; click the view again to re-lock
 * No locking on mobile.
 */
export class PointerLockManager {
    private recentlyExited = false;
    /** Lock already requested and the browser has not answered yet: don't request again, a second request fires pointerlockerror */
    private pending = false;
    private readonly offs: Array<() => void> = [];

    constructor(
        private readonly camera: CameraService,
        private readonly canvas: HTMLElement,
        private readonly mobile: boolean
    ) {
        let prevMode = camera.mode;
        this.offs.push(
            camera.events.on('modeChange', (mode) => {
                this.onCameraModeChanged(mode, prevMode);
                prevMode = mode;
            }),
            camera.events.on('gamingChange', (value) => this.onGamingControlsChanged(value))
        );
        canvas.addEventListener('pointerdown', this.onPointerDown);
        document.addEventListener('pointerlockchange', this.onPointerLockChange);
        document.addEventListener('pointerlockerror', this.onPointerLockError);
    }

    /** The lock was just released by Esc: the keydown of that same Esc must not be handled again */
    get recentlyExitedCapture(): boolean {
        return this.recentlyExited;
    }

    dispose(): void {
        for (const off of this.offs) off();
        this.canvas.removeEventListener('pointerdown', this.onPointerDown);
        document.removeEventListener('pointerlockchange', this.onPointerLockChange);
        document.removeEventListener('pointerlockerror', this.onPointerLockError);
    }

    private onPointerLockChange = () => {
        this.pending = false;
        const { camera } = this;
        if (!document.pointerLockElement && isCaptureMode(camera.mode) && camera.gaming) {
            this.recentlyExited = true;
            requestAnimationFrame(() => {
                this.recentlyExited = false;
            });
        }
    };

    private onPointerLockError = () => {
        this.pending = false;
    };

    private onCameraModeChanged(value: CameraMode, prev: CameraMode | null) {
        if (isCaptureMode(value) && !this.mobile && this.camera.gaming) this.activate();
        else if (isCaptureMode(prev)) this.deactivate();
    }

    private onGamingControlsChanged(value: boolean) {
        if (isCaptureMode(this.camera.mode) && !this.mobile) {
            if (value) this.activate();
            else this.deactivate();
        }
    }

    private onPointerDown = () => {
        if (!this.mobile && isCaptureMode(this.camera.mode) && this.camera.gaming) this.activate();
    };

    private activate(): void {
        // Without a user gesture the browser refuses the lock (e.g. entering walk right after loading), so wait and lock when the view is clicked
        if (!hasUserActivation() || this.pending) return;
        if (document.pointerLockElement === this.canvas || !this.canvas.requestPointerLock) return;
        this.pending = true;
        const result = this.canvas.requestPointerLock() as unknown;
        // Newer browsers return a Promise: a refusal also fires pointerlockerror, this only prevents an unhandled rejection
        if (result instanceof Promise) result.catch(() => {});
    }

    private deactivate(): void {
        if (document.pointerLockElement === this.canvas) document.exitPointerLock?.();
    }
}
