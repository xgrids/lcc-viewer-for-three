// @vitest-environment happy-dom
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Emitter } from '@/engine/Emitter';
import type { ControlEvents, PivotMarkState } from '../types';
import { MARK_HOLD_DELAY, PivotControl, RECENTER_DURATION, wheelNotches } from './PivotControl';

function setup(pick: THREE.Vector3 | null = null) {
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
    const el = document.createElement('div');
    // OrbitControls calls lookAt on the default center when constructed, so create the controller first and then place the camera (the viewer also creates the controller first and places the camera after the model loads)
    const pivot = new PivotControl({
        camera,
        domElement: el,
        sceneSize: 10,
        collision: null,
        picker: { pick: () => pick?.clone() ?? null },
        events: new Emitter(),
        stick: null,
        gaming: false,
        mobile: false
    });
    camera.position.set(0, 0, 1);
    camera.lookAt(0, 5, 1);
    camera.updateMatrixWorld();
    Object.defineProperty(el, 'clientWidth', { value: 200 });
    Object.defineProperty(el, 'clientHeight', { value: 100 });
    el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0, toJSON() {} }) as DOMRect;
    return { camera, pivot, el };
}

const forwardOf = (camera: THREE.Camera) => camera.getWorldDirection(new THREE.Vector3());

describe('PivotControl', () => {
    it('keeps the view unchanged when enabled with a handed-over center', () => {
        const { camera, pivot } = setup();
        const before = forwardOf(camera);
        pivot.enable(new THREE.Vector3(0, 5, 1));
        pivot.update(0.016);
        expect(forwardOf(camera).distanceTo(before)).toBeLessThan(1e-6);
        expect(pivot.getRotateCenter().distanceTo(new THREE.Vector3(0, 5, 1))).toBeLessThan(1e-6);
    });

    it('replays the old center distance along the new view after the camera moved', () => {
        const { camera, pivot } = setup();
        pivot.enable(new THREE.Vector3(0, 5, 1));
        pivot.disable();

        // Another mode moved and turned the camera
        camera.position.set(3, 0, 1);
        camera.lookAt(3, -10, 1);
        const before = forwardOf(camera);
        const expectedDistance = camera.position.distanceTo(new THREE.Vector3(0, 5, 1));

        pivot.enable();
        pivot.update(0.016);
        expect(forwardOf(camera).distanceTo(before)).toBeLessThan(1e-6);
        expect(camera.position.distanceTo(new THREE.Vector3(3, 0, 1))).toBeLessThan(1e-6);
        expect(camera.position.distanceTo(pivot.getRotateCenter())).toBeCloseTo(expectedDistance, 5);
    });

    it('does not move the camera while disabled', () => {
        const { camera, pivot } = setup();
        pivot.disable();
        const before = camera.position.clone();
        pivot.update(0.016);
        expect(camera.position.equals(before)).toBe(true);
    });
});

function run(pivot: PivotControl, seconds: number) {
    for (let t = 0; t < seconds; t += 1 / 60) pivot.update(1 / 60);
}

describe('PivotControl recenter and mark', () => {
    it('focusOn moves the rotation center to the point without moving the camera', () => {
        const hit = new THREE.Vector3(2, 8, 0);
        const { camera, pivot } = setup();
        pivot.enable(new THREE.Vector3(0, 5, 1));
        const position = camera.position.clone();
        pivot.focusOn(hit);
        run(pivot, RECENTER_DURATION + 0.1);
        expect(pivot.getRotateCenter().distanceTo(hit)).toBeLessThan(1e-6);
        expect(camera.position.distanceTo(position)).toBeLessThan(1e-6);
        // The camera has turned to look at the new center
        const forward = camera.getWorldDirection(new THREE.Vector3());
        expect(forward.dot(hit.clone().sub(camera.position).normalize())).toBeGreaterThan(0.999);
    });

    it('focusOn is ignored while disabled', () => {
        const { pivot } = setup();
        pivot.enable(new THREE.Vector3(0, 5, 1));
        pivot.disable();
        pivot.focusOn(new THREE.Vector3(9, 9, 9));
        pivot.enable();
        run(pivot, RECENTER_DURATION + 0.1);
        expect(pivot.getRotateCenter().distanceTo(new THREE.Vector3(9, 9, 9))).toBeGreaterThan(1);
    });
    it('shows the mark after holding 0.2 s and hides it after release', () => {
        const { pivot } = setup();
        const marks: PivotMarkState[] = [];
        (pivot as unknown as { env: { events: Emitter<ControlEvents> } }).env.events.on('pivotMark', (m) => marks.push(m));
        pivot.enable(new THREE.Vector3(0, 5, 1));

        pivot.dispatchEvent({ type: 'start' });
        run(pivot, MARK_HOLD_DELAY / 2);
        expect(marks.length).toBe(0);
        run(pivot, MARK_HOLD_DELAY);
        const shown = marks.at(-1)!;
        expect(shown).toMatchObject({ visible: true, opacity: 1 });
        // The center is in the middle of the view (camera faces the center)
        expect(shown.x).toBeCloseTo(100);
        expect(shown.y).toBeCloseTo(50);

        pivot.dispatchEvent({ type: 'end' });
        run(pivot, 0.2);
        expect(marks.at(-1)!.visible).toBe(false);
    });

    it('never shows the mark for a quick click or a wheel', () => {
        const { pivot } = setup();
        const marks: PivotMarkState[] = [];
        (pivot as unknown as { env: { events: Emitter<ControlEvents> } }).env.events.on('pivotMark', (m) => marks.push(m));
        pivot.enable(new THREE.Vector3(0, 5, 1));
        pivot.dispatchEvent({ type: 'start' });
        run(pivot, 0.05);
        pivot.dispatchEvent({ type: 'end' });
        pivot.dispatchEvent({ type: 'start', wheel: true });
        pivot.dispatchEvent({ type: 'end', wheel: true });
        run(pivot, 0.5);
        expect(marks.every((m) => !m.visible)).toBe(true);
    });
});

describe('wheelNotches', () => {
    it('maps one mouse notch to one step, forward positive', () => {
        expect(wheelNotches({ deltaY: -100, deltaX: 0, deltaMode: 0, shiftKey: false })).toBe(1);
        expect(wheelNotches({ deltaY: 100, deltaX: 0, deltaMode: 0, shiftKey: false })).toBe(-1);
        expect(wheelNotches({ deltaY: -10, deltaX: 0, deltaMode: 0, shiftKey: false })).toBeCloseTo(0.1);
        expect(wheelNotches({ deltaY: 0, deltaX: 100, deltaMode: 0, shiftKey: true })).toBe(-1);
    });
});
