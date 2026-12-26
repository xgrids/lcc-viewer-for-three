import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Emitter } from '@/engine/Emitter';
import { CameraService, type ControlSet } from '../camera/CameraService';
import type { CameraMode, ControlEnv, IControl } from '../camera/types';
import { AnimCursor } from './AnimCursor';
import { createRotateTrack } from './defaultTracks';
import { RoamAnimation } from './roamTrack';
import { RoamService } from './RoamService';
import { CubicSpline } from './spline';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

describe('CubicSpline', () => {
    it('passes through the keys', () => {
        const s = CubicSpline.fromPoints([0, 1, 2], [0, 10, 0]);
        expect(s.evaluate(1, [])[0]).toBeCloseTo(10);
        expect(s.evaluate(-1, [])[0]).toBe(0);
        expect(s.evaluate(5, [])[0]).toBe(0);
    });

    it('holdStill keeps a repeated value still between its keys', () => {
        const s = CubicSpline.fromPoints([0, 1, 2, 3], [0, 5, 5, 10], 1, true);
        expect(s.evaluate(1.5, [])[0]).toBeCloseTo(5);
        const plain = CubicSpline.fromPoints([0, 1, 2, 3], [0, 5, 5, 10], 1, false);
        expect(plain.evaluate(1.25, [])[0]).not.toBeCloseTo(5);
    });

    it('handles a single key', () => {
        expect(CubicSpline.fromPoints([0], [7]).evaluate(3, [])[0]).toBe(7);
    });
});

describe('AnimCursor', () => {
    it('clamps without loop and wraps with repeat', () => {
        const c = new AnimCursor(2, 'none');
        c.update(3);
        expect(c.value).toBe(2);
        expect(c.ended).toBe(true);
        const r = new AnimCursor(2, 'repeat');
        r.update(3);
        expect(r.value).toBeCloseTo(1);
    });
});

function fakeControl(mode: CameraMode): IControl {
    return {
        mode,
        enable: vi.fn(),
        disable: vi.fn(),
        update: vi.fn(),
        restoreFromCamera: vi.fn(),
        cancelNavigation: vi.fn(),
        dispose: vi.fn()
    } as never;
}

function setup() {
    const env: ControlEnv = {
        camera: new THREE.PerspectiveCamera(60, 1),
        domElement: new EventTarget() as HTMLElement,
        sceneSize: 0,
        collision: null,
        picker: null,
        events: new Emitter(),
        stick: null,
        gaming: false,
        mobile: false
    };
    const controls = { pivot: fakeControl('pivot'), 'first-person': fakeControl('first-person'), walk: fakeControl('walk') };
    const camera = new CameraService(env, controls as unknown as ControlSet);
    camera.setModel({ bounds: null, initCamera: null, collision: {} as never, picker: null });
    const roam = new RoamService(camera);
    // One turn around (0, 0, 1), radius 10, 20 s
    roam.setTrack(createRotateTrack(v(10, 0, 1), v(0, 0, 1), 60));
    return { env, controls, camera, roam };
}

describe('RoamService', () => {
    it('plays on the camera, pauses on the path and loops back to the start', () => {
        const { env, controls, camera, roam } = setup();
        expect(roam.state.available).toBe(true);
        roam.play();
        expect(controls[camera.mode!].disable).toHaveBeenCalled();
        expect(roam.state).toMatchObject({ active: true, playing: true });
        expect(camera.acceptsClicks()).toBe(false);

        camera.update(1);
        roam.update();
        expect(roam.state.time).toBeCloseTo(1);
        roam.pause();
        camera.update(1);
        expect(roam.state).toMatchObject({ active: true, playing: false });
        expect(roam.state.time).toBeCloseTo(1);

        roam.play();
        // One orbit takes 20 s: at 10 s the camera is on the opposite side
        expect(roam.state.duration).toBeCloseTo(20);
        camera.update(9);
        roam.update();
        expect(env.camera.position.x).toBeCloseTo(-10, 0);
        // Past the end it continues from the start without stopping
        camera.update(10);
        roam.update();
        expect(roam.state).toMatchObject({ active: true, playing: true });
        expect(roam.state.time).toBeCloseTo(0);
        expect(env.camera.position.x).toBeCloseTo(10);
    });

    it('a looping track ends where it starts', () => {
        const track = createRotateTrack(v(10, 0, 4), v(0, 0, 1), 60);
        const anim = new RoamAnimation(track);
        anim.seek(0);
        const start = { p: anim.position.clone(), t: anim.target.clone() };
        anim.seek(track.duration - 1e-6);
        expect(anim.position.distanceTo(start.p)).toBeLessThan(1e-3);
        expect(anim.target.distanceTo(start.t)).toBeLessThan(1e-3);
    });

    it('hands back to the user on pointer down, back to the mode it interrupted', () => {
        const { env, controls, camera, roam } = setup();
        camera.setMode('walk');
        roam.play();
        expect(controls.walk.disable).toHaveBeenCalled();
        env.domElement.dispatchEvent(new Event('pointerdown'));
        expect(roam.state.active).toBe(false);
        expect(camera.mode).toBe('walk');
        expect(controls.walk.enable).toHaveBeenCalledTimes(2);
    });

    it('seek pauses on the path; switching mode stops it', () => {
        const { camera, roam } = setup();
        roam.seek(3);
        expect(roam.state).toMatchObject({ active: true, playing: false, time: 3 });
        camera.setMode('first-person');
        expect(roam.state.active).toBe(false);
        roam.setTrack(null);
        expect(roam.state.available).toBe(false);
    });
});
