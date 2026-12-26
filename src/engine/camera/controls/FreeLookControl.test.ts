import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Emitter } from '@/engine/Emitter';
import { FreeLookControl, type LookStyle } from './FreeLookControl';

class TestLook extends FreeLookControl {
    readonly mode = 'first-person' as const;
    constructor(
        protected readonly lookSpeed: number,
        protected readonly lookStyle: LookStyle
    ) {
        const camera = new THREE.PerspectiveCamera();
        camera.up.set(0, 0, 1);
        camera.lookAt(1, 0, 0);
        super({
            camera,
            domElement: {} as HTMLElement,
            sceneSize: 10,
            collision: null,
            picker: null,
            events: new Emitter(),
            stick: null,
            gaming: false,
            mobile: false
        });
        this.restoreFromCamera();
    }
    protected move(): void {}
    dragBy(dx: number, dy: number) {
        this.look(dx, dy);
    }
    get angles() {
        return { yaw: this.yaw, pitch: this.pitch };
    }
    /** Skips event binding and steps frames directly */
    run(frames: number) {
        for (let i = 0; i < frames; i++) (this as unknown as { applyLook(dt: number): void }).applyLook(1 / 60);
    }
}

beforeEach(() => {
    vi.stubGlobal('window', { innerWidth: 1000, innerHeight: 500 });
});
afterEach(() => {
    vi.unstubAllGlobals();
});

describe('FreeLookControl look', () => {
    it('inertia: total turn is drag x speed / damping (first-person)', () => {
        const c = new TestLook(0.8, 'inertia');
        c.dragBy(-100, 0); // drag left by 1/10 of the screen width
        c.run(600);
        expect(c.angles.yaw).toBeCloseTo((0.1 * 0.8) / 0.15, 3);
    });

    it('follow: total turn is exactly drag x speed (walk)', () => {
        const c = new TestLook(2.5, 'follow');
        c.dragBy(-100, 0);
        c.run(600);
        expect(c.angles.yaw).toBeCloseTo(0.1 * 2.5, 5);
    });

    it('turns right when dragging right and looks down when dragging down', () => {
        const c = new TestLook(2.5, 'follow');
        c.dragBy(50, 25);
        c.run(600);
        expect(c.angles.yaw).toBeLessThan(0);
        expect(c.angles.pitch).toBeLessThan(0);
    });

    it('drops leftover drag when restored from the camera', () => {
        const c = new TestLook(0.8, 'inertia');
        c.dragBy(-100, 0);
        c.restoreFromCamera();
        c.run(60);
        expect(c.angles.yaw).toBeCloseTo(0, 6);
    });
});
