import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Emitter } from '@/engine/Emitter';
import { CameraService, type ControlSet } from './CameraService';
import type { CameraMode, ControlEnv, IControl } from './types';
import type { CollisionProbe } from '../CollisionProbe';

function fakeControl(mode: CameraMode, center?: THREE.Vector3): IControl & Record<string, ReturnType<typeof vi.fn>> {
    return {
        mode,
        enable: vi.fn(),
        disable: vi.fn(),
        update: vi.fn(),
        restoreFromCamera: vi.fn(),
        getRotateCenter: center ? vi.fn(() => center) : undefined,
        focusOn: vi.fn(),
        navigateTo: vi.fn(),
        cancelNavigation: vi.fn(),
        onGamingChange: vi.fn(),
        dispose: vi.fn()
    } as never;
}

function setup() {
    const env: ControlEnv = {
        camera: new THREE.PerspectiveCamera(60, 1),
        domElement: {} as HTMLElement,
        sceneSize: 0,
        collision: null,
        picker: null,
        events: new Emitter(),
        stick: null,
        gaming: false,
        mobile: false
    };
    const pivotCenter = new THREE.Vector3(1, 2, 3);
    const controls = {
        pivot: fakeControl('pivot', pivotCenter),
        'first-person': fakeControl('first-person'),
        walk: fakeControl('walk')
    };
    const service = new CameraService(env, controls as unknown as ControlSet);
    const probe = {} as CollisionProbe;
    const bounds = new THREE.Box3(new THREE.Vector3(-10, -10, 0), new THREE.Vector3(10, 10, 5));
    return { env, controls, service, probe, bounds, pivotCenter };
}

describe('CameraService', () => {
    it('without an author camera, starts outside framing the model and orbits it in pivot', () => {
        const { service, controls, env, bounds } = setup();
        service.setModel({ bounds, initCamera: null, collision: null, picker: null });
        expect(service.isObjectExperience).toBe(true);
        expect(service.mode).toBe('pivot');
        expect(controls.pivot.enable).toHaveBeenCalledOnce();
        expect(env.camera.fov).toBe(60);
        const center = bounds.getCenter(new THREE.Vector3());
        expect(service.origin!.target.toArray()).toEqual(center.toArray());
        expect(env.camera.position.toArray()).toEqual(service.origin!.position.toArray());
        expect(controls.pivot.enable).toHaveBeenCalledWith(center);
    });

    it('inside the scene with collision and enough room, starts in walk', () => {
        const { service, probe, bounds } = setup();
        const initCamera = { position: new THREE.Vector3(0, 0, 1.5), target: new THREE.Vector3(1, 0, 1.5) };
        service.setModel({ bounds, initCamera, collision: probe, picker: null });
        expect(service.isObjectExperience).toBe(false);
        expect(service.mode).toBe('walk');
        service.setModel({ bounds, initCamera, collision: null, picker: null });
        expect(service.mode).toBe('first-person');
    });

    it('offers walk only when the model has collision', () => {
        const { service, probe, bounds } = setup();
        service.setModel({ bounds, initCamera: null, collision: null, picker: null });
        expect(service.availableModes()).toEqual(['pivot', 'first-person']);
        expect(service.setMode('walk')).toBe(false);
        expect(service.mode).toBe('pivot');

        service.setModel({ bounds, initCamera: null, collision: probe, picker: null });
        expect(service.availableModes()).toContain('walk');
        expect(service.setMode('walk')).toBe(true);
        expect(service.mode).toBe('walk');
    });

    it('collision switch: off drops walk and wall blocking, on brings them back', () => {
        const { service, env, probe, bounds } = setup();
        service.setModel({ bounds, initCamera: null, collision: probe, picker: null });
        service.setMode('first-person');
        service.setMode('walk');
        const changes: boolean[] = [];
        service.events.on('collisionChange', (v) => changes.push(v));
        service.setCollision(false);
        expect(service.mode).toBe('first-person');
        expect(env.collision).toBeNull();
        expect(service.availableModes()).not.toContain('walk');
        expect(service.hasCollision).toBe(true);
        service.setCollision(true);
        expect(env.collision).toBe(probe);
        expect(service.availableModes()).toContain('walk');
        expect(changes).toEqual([false, true]);
    });

    it('slides the view from the old pose to the new one over 1 s when switching mode', () => {
        const { service, controls, env, bounds } = setup();
        service.setModel({ bounds, initCamera: null, collision: null, picker: null });
        const from = env.camera.position.clone();
        // The new control moves the camera elsewhere as soon as it is enabled
        const to = new THREE.Vector3(0, 0, 1.5);
        vi.mocked(controls['first-person'].enable).mockImplementation(() => void env.camera.position.copy(to));
        service.setMode('first-person');
        service.update(0.1);
        const mid = env.camera.position.clone();
        expect(mid.distanceTo(from)).toBeGreaterThan(0.01);
        expect(mid.distanceTo(to)).toBeGreaterThan(0.01);
        service.update(1);
        expect(env.camera.position.distanceTo(to)).toBeLessThan(1e-6);
    });

    it('requestFirstPerson goes to walk when the scene is walkable, else first-person', () => {
        const { service, probe, bounds } = setup();
        service.setModel({ bounds, initCamera: null, collision: probe, picker: null });
        service.setMode('pivot');
        service.requestFirstPerson();
        expect(service.mode).toBe('walk');
        service.setModel({ bounds, initCamera: null, collision: null, picker: null });
        service.setMode('pivot');
        service.requestFirstPerson();
        expect(service.mode).toBe('first-person');
    });

    it('hands the rotate center from the old control to the new one', () => {
        const { service, controls, bounds, pivotCenter } = setup();
        service.setModel({ bounds, initCamera: null, collision: null, picker: null });
        service.setMode('first-person');
        expect(controls.pivot.disable).toHaveBeenCalled();
        expect(controls['first-person'].enable).toHaveBeenCalledWith(pivotCenter);
    });

    it('does nothing when switching to the current mode', () => {
        const { service, controls, bounds } = setup();
        service.setModel({ bounds, initCamera: null, collision: null, picker: null });
        service.setMode('pivot');
        expect(controls.pivot.enable).toHaveBeenCalledOnce();
    });

    it('resets the camera to the origin and rebuilds the active control', () => {
        const { service, controls, env, bounds } = setup();
        service.setModel({ bounds, initCamera: null, collision: null, picker: null });
        env.camera.position.set(50, 50, 50);
        service.resetToOrigin();
        expect(env.camera.position.toArray()).toEqual(service.origin!.position.toArray());
        expect(controls.pivot.restoreFromCamera).toHaveBeenCalledWith(service.origin!.target);
    });

    it('uses the mode from init_camera when available', () => {
        const { service, bounds } = setup();
        service.setModel({
            bounds,
            initCamera: { position: new THREE.Vector3(1, 1, 1), target: new THREE.Vector3(1, 2, 1), mode: 'first-person' },
            collision: null,
            picker: null
        });
        expect(service.mode).toBe('first-person');
    });

    it('emits modeChange and only updates the active control', () => {
        const { service, controls, bounds } = setup();
        const modes: CameraMode[] = [];
        service.events.on('modeChange', (m) => modes.push(m));
        service.setModel({ bounds, initCamera: null, collision: null, picker: null });
        service.setMode('first-person');
        service.update(0.016);
        expect(modes).toEqual(['pivot', 'first-person']);
        expect(controls['first-person'].update).toHaveBeenCalledWith(0.016);
        expect(controls.pivot.update).not.toHaveBeenCalled();
    });
});

describe('CameraService clicks, walk toggle, gaming and frame', () => {
    const p = new THREE.Vector3(3, 4, 0);
    const none = { shift: false, ctrl: false };
    const loaded = () => {
        const s = setup();
        s.service.setModel({ bounds: s.bounds, initCamera: null, collision: s.probe, picker: null });
        return s;
    };

    it('pivot: click sets the focus', () => {
        const { service, controls } = loaded();
        service.onClick(p, none);
        expect(controls.pivot.focusOn).toHaveBeenCalledWith(p);
    });

    it('first-person: click flies there with shift 4x / ctrl 0.25x, double click focuses in pivot', () => {
        const { service, controls } = loaded();
        service.setMode('first-person');
        service.onClick(p, { shift: true, ctrl: false });
        expect(controls['first-person'].navigateTo).toHaveBeenLastCalledWith(p, { speedMul: 4 });
        service.onClick(p, { shift: false, ctrl: true });
        expect(controls['first-person'].navigateTo).toHaveBeenLastCalledWith(p, { speedMul: 0.25 });
        service.onDoubleClick(p);
        expect(service.mode).toBe('pivot');
        expect(controls.pivot.focusOn).toHaveBeenCalledWith(p);
    });

    it('walk: click walks, double click runs (2x)', () => {
        const { service, controls } = loaded();
        service.setMode('walk');
        service.onClick(p, none);
        expect(controls.walk.navigateTo).toHaveBeenLastCalledWith(p, { speedMul: 1 });
        service.onDoubleClick(p);
        expect(controls.walk.navigateTo).toHaveBeenLastCalledWith(p, { speedMul: 2 });
    });

    it('gaming controls: first-person and walk take no clicks, pivot still does', () => {
        const { service, controls } = loaded();
        service.setGaming(true);
        expect(controls.walk.onGamingChange).toHaveBeenCalled();
        expect(service.acceptsClicks()).toBe(true);
        service.setMode('first-person');
        expect(service.acceptsClicks()).toBe(false);
        service.onClick(p, none);
        expect(controls['first-person'].navigateTo).not.toHaveBeenCalled();
    });

    it('toggleWalk returns to the previous mode', () => {
        const { service } = loaded();
        service.setMode('first-person');
        service.toggleWalk();
        expect(service.mode).toBe('walk');
        service.toggleWalk();
        expect(service.mode).toBe('first-person');
    });

    it('frameScene switches to pivot and sees the whole model', () => {
        const { service, env, bounds, controls } = loaded();
        service.setMode('first-person');
        service.frameScene();
        expect(service.mode).toBe('pivot');
        const center = bounds.getCenter(new THREE.Vector3());
        const radius = bounds.getSize(new THREE.Vector3()).length() / 2;
        expect(env.camera.position.distanceTo(center)).toBeGreaterThan(radius);
        expect(controls.pivot.enable).toHaveBeenLastCalledWith(center);
    });
});
