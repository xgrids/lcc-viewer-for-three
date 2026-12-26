// @vitest-environment happy-dom
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Emitter } from '@/engine/Emitter';
import { PivotControl } from './PivotControl';
import { computeFitDistance, speedForSceneSize, zoomBoundsFor } from './pivot/twoFinger';

function setupMobile(bounds = new THREE.Box3(new THREE.Vector3(-5, -5, 0), new THREE.Vector3(5, 5, 3))) {
    const camera = new THREE.PerspectiveCamera(60, 2, 0.1, 1000);
    const canvas = document.createElement('canvas');
    Object.defineProperty(canvas, 'clientWidth', { value: 200 });
    Object.defineProperty(canvas, 'clientHeight', { value: 100 });
    const pivot = new PivotControl({
        camera,
        domElement: canvas,
        sceneSize: 10,
        collision: null,
        picker: null,
        events: new Emitter(),
        stick: null,
        gaming: false,
        mobile: true
    });
    camera.position.set(0, -10, 1);
    camera.lookAt(0, 0, 1);
    camera.updateMatrixWorld();
    pivot.onModelChange(bounds);
    pivot.enable(new THREE.Vector3(0, 0, 1));
    return { camera, canvas, pivot };
}

const touch = (type: string, id: number, x: number, y: number) =>
    new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, isPrimary: id === 1, bubbles: true });

function pinch(canvas: HTMLCanvasElement, from: [number, number, number, number], to: [number, number, number, number]) {
    canvas.dispatchEvent(touch('pointerdown', 1, from[0], from[1]));
    canvas.dispatchEvent(touch('pointerdown', 2, from[2], from[3]));
    canvas.dispatchEvent(touch('pointermove', 1, to[0], to[1]));
    canvas.dispatchEvent(touch('pointermove', 2, to[2], to[3]));
}

function release(canvas: HTMLCanvasElement) {
    canvas.dispatchEvent(touch('pointerup', 1, 0, 0));
    canvas.dispatchEvent(touch('pointerup', 2, 0, 0));
}

const run = (pivot: PivotControl, seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) pivot.update(1 / 60);
};

describe('PivotControl two-finger (mobile)', () => {
    it('spreading two fingers moves the camera closer', () => {
        const { camera, canvas, pivot } = setupMobile();
        const before = camera.position.distanceTo(pivot.getRotateCenter());
        pinch(canvas, [90, 50, 110, 50], [70, 50, 130, 50]);
        run(pivot, 1);
        release(canvas);
        expect(camera.position.distanceTo(pivot.getRotateCenter())).toBeLessThan(before);
    });

    it('moving two fingers together pans the camera and the center', () => {
        const { camera, canvas, pivot } = setupMobile();
        const center = pivot.getRotateCenter();
        const distance = camera.position.distanceTo(center);
        // Move the right finger first so the fingers never overlap (overlapping gives zero distance and a distorted scale ratio)
        canvas.dispatchEvent(touch('pointerdown', 1, 90, 50));
        canvas.dispatchEvent(touch('pointerdown', 2, 110, 50));
        canvas.dispatchEvent(touch('pointermove', 2, 130, 50));
        canvas.dispatchEvent(touch('pointermove', 1, 110, 50));
        run(pivot, 1);
        release(canvas);
        const moved = pivot.getRotateCenter();
        // Fingers move right → view moves right → camera and center move toward -x
        expect(moved.x).toBeLessThan(center.x);
        expect(camera.position.distanceTo(moved)).toBeCloseTo(distance, 3);
    });

    it('springs back when zoomed out past the far limit', () => {
        const { camera, canvas, pivot } = setupMobile();
        const [, max] = zoomBoundsFor(new THREE.Vector3(10, 10, 3).length(), camera.fov, camera.aspect)!;
        // Several large pinches to zoom out
        for (let i = 0; i < 6; i++) {
            pinch(canvas, [50, 50, 150, 50], [95, 50, 105, 50]);
            run(pivot, 0.05);
            release(canvas);
        }
        run(pivot, 5);
        expect(camera.position.distanceTo(pivot.getRotateCenter())).toBeLessThanOrEqual(max + 1e-3);
    });

    it('ignores mouse and non-canvas pointers', () => {
        const { camera, pivot } = setupMobile();
        const div = document.createElement('div');
        document.body.append(div);
        const before = camera.position.clone();
        div.dispatchEvent(touch('pointerdown', 1, 0, 0));
        div.dispatchEvent(touch('pointerdown', 2, 10, 0));
        run(pivot, 0.2);
        expect(camera.position.distanceTo(before)).toBeLessThan(1e-6);
    });
});

describe('twoFinger helpers', () => {
    it('maps scene size to the speed range', () => {
        expect(speedForSceneSize(0)).toBeCloseTo(0.1);
        expect(speedForSceneSize(25)).toBeCloseTo(1.3);
        expect(speedForSceneSize(500)).toBeCloseTo(2.5);
    });

    it('fits the bounding sphere in view', () => {
        expect(computeFitDistance(10, 90, 1)).toBeCloseTo(10 / Math.sin(Math.PI / 4));
        expect(computeFitDistance(10, 60, NaN)).toBe(10);
        expect(zoomBoundsFor(0, 60, 1)).toBeNull();
        expect(zoomBoundsFor(20, 60, 1)![0]).toBe(0.2);
    });
});
