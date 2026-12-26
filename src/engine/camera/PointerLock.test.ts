// @vitest-environment happy-dom
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Emitter } from '@/engine/Emitter';
import { CameraService, type ControlSet } from './CameraService';
import { PointerLockManager } from './PointerLock';
import type { CameraMode, ControlEnv, IControl } from './types';

const control = (mode: CameraMode): IControl =>
    ({ mode, enable: vi.fn(), disable: vi.fn(), update: vi.fn(), restoreFromCamera: vi.fn(), dispose: vi.fn() }) as never;

describe('PointerLockManager', () => {
    it('locks on entering a capture mode with gaming on, and keeps gaming on when the lock is lost (Esc)', () => {
        const canvas = document.createElement('canvas');
        const request = vi.fn();
        (canvas as unknown as { requestPointerLock: () => void }).requestPointerLock = request;
        const env: ControlEnv = {
            camera: new THREE.PerspectiveCamera(),
            domElement: canvas,
            sceneSize: 0,
            collision: null,
            picker: null,
            events: new Emitter(),
            stick: null,
            gaming: false,
            mobile: false
        };
        const camera = new CameraService(env, {
            pivot: control('pivot'),
            'first-person': control('first-person'),
            walk: control('walk')
        } as unknown as ControlSet);
        camera.setModel({ bounds: null, initCamera: null, collision: null, picker: null });
        const lock = new PointerLockManager(camera, canvas, false);
        camera.setMode('pivot');
        camera.setGaming(true);
        expect(request).not.toHaveBeenCalled();
        camera.setMode('first-person');
        expect(request).toHaveBeenCalledTimes(1);

        document.dispatchEvent(new Event('pointerlockchange'));
        expect(camera.gaming).toBe(true);
        expect(lock.recentlyExitedCapture).toBe(true);
        lock.dispose();
    });
});
