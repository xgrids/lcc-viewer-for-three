// @vitest-environment happy-dom
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Emitter } from '@/engine/Emitter';
import type { CollisionProbe } from '../../CollisionProbe';
import type { ControlEnv, ControlEvents } from '../types';
import { FirstPersonControl, flyStopDistance } from './FirstPersonControl';
import { WalkControl } from './WalkControl';

/** Flat ground: ground height 0, no walls. Pushes the capsule up when its bottom is below ground; downward rays hit the ground */
const flatGround: CollisionProbe = {
    groundHeight: () => 0,
    pushOutSphere: () => null,
    pushOutCapsule: (start, _end, radius) => (start.z - radius < 0 ? new THREE.Vector3(0, 0, radius - start.z) : null),
    hitsCapsule: (start, _end, radius) => start.z - radius < 0,
    raycast: (origin, direction, max) => {
        if (direction.z >= 0) return null;
        const t = -origin.z / direction.z;
        return t <= max ? origin.clone().addScaledVector(direction, t) : null;
    }
};
/** Camera height above the feet in walk mode */
const EYE = 1.5;

function env(collision: CollisionProbe | null = null, gaming = false): ControlEnv {
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
    camera.up.set(0, 0, 1);
    camera.position.set(0, 0, 1.6);
    camera.lookAt(1, 0, 1.6);
    return {
        camera,
        domElement: document.createElement('canvas'),
        sceneSize: 20,
        collision,
        picker: null,
        events: new Emitter<ControlEvents>(),
        stick: null,
        gaming,
        mobile: false
    };
}

const run = (c: { update(dt: number): void }, seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) c.update(1 / 60);
};

const press = (code: string) => window.dispatchEvent(new KeyboardEvent('keydown', { code }));
const release = (code: string) => window.dispatchEvent(new KeyboardEvent('keyup', { code }));

describe('first-person navigateTo', () => {
    it('flies to the stop distance in front of the clicked point and turns toward it', () => {
        const e = env();
        const fpv = new FirstPersonControl(e);
        fpv.enable();
        const events: boolean[] = [];
        e.events.on('navigating', (v) => events.push(v));
        const target = new THREE.Vector3(0, 10, 1.6);
        fpv.navigateTo(target);
        run(fpv, 20);
        const stop = flyStopDistance(e.camera.fov);
        expect(e.camera.position.distanceTo(target)).toBeCloseTo(stop, 1);
        const forward = e.camera.getWorldDirection(new THREE.Vector3());
        expect(forward.dot(new THREE.Vector3(0, 1, 0))).toBeGreaterThan(0.99);
        expect(events).toEqual([true, false]);
        fpv.dispose();
    });

    it('stops when the user presses a move key', () => {
        const e = env();
        const fpv = new FirstPersonControl(e);
        fpv.enable();
        fpv.navigateTo(new THREE.Vector3(0, 50, 1.6));
        run(fpv, 0.2);
        press('KeyS');
        run(fpv, 0.05);
        release('KeyS');
        const before = e.camera.position.clone();
        run(fpv, 1);
        expect(e.camera.position.distanceTo(before)).toBeLessThan(1e-6);
        fpv.dispose();
    });

    it('keeps the stop distance between 0.75 and 4 m', () => {
        expect(flyStopDistance(60)).toBeCloseTo(0.75 / Math.tan(Math.PI / 6));
        expect(flyStopDistance(170)).toBe(0.75);
        expect(flyStopDistance(5)).toBe(4);
    });
});

describe('walk navigateTo and jump', () => {
    it('walks horizontally to within 0.5 m and keeps the eye height', () => {
        const e = env(flatGround);
        const walk = new WalkControl(e);
        walk.enable();
        const target = new THREE.Vector3(6, 0, 0);
        walk.navigateTo(target);
        run(walk, 10);
        expect(Math.hypot(e.camera.position.x - target.x, e.camera.position.y - target.y)).toBeLessThan(0.5);
        expect(e.camera.position.z).toBeCloseTo(EYE, 2);
        walk.dispose();
    });

    it('gives up when blocked by a wall', () => {
        // Wall: every movement is pushed back completely
        const wall: CollisionProbe = {
            groundHeight: () => 0,
            pushOutSphere: () => null,
            pushOutCapsule: () => new THREE.Vector3(-1, 0, 0)
        };
        const e = env(wall);
        const walk = new WalkControl(e);
        walk.enable();
        const events: boolean[] = [];
        e.events.on('navigating', (v) => events.push(v));
        walk.navigateTo(new THREE.Vector3(10, 0, 0));
        run(walk, 2);
        expect(events.at(-1)).toBe(false);
        walk.dispose();
    });

    it('drops straight down onto the floor below the camera when entered, and reset goes back there', () => {
        const e = env(flatGround);
        // Camera is high up (e.g. viewing the whole scene in pivot mode), facing +Y
        e.camera.position.set(50, 40, 30);
        e.camera.lookAt(50, 41, 30);
        const walk = new WalkControl(e);
        walk.enable();
        // First lifted 0.2 m off the ground, then falls onto it
        run(walk, 0.5);
        expect(e.camera.position.x).toBeCloseTo(50);
        expect(e.camera.position.y).toBeCloseTo(40);
        expect(e.camera.position.z).toBeCloseTo(EYE, 2);
        expect(e.camera.getWorldDirection(new THREE.Vector3()).y).toBeGreaterThan(0.99);

        press('KeyW');
        run(walk, 1);
        release('KeyW');
        expect(e.camera.position.y).toBeGreaterThan(41);
        // Back to origin: returns to where walk mode was entered
        walk.restoreFromCamera();
        expect(e.camera.position.y).toBeCloseTo(40);

        // Switching in again: falls down from the camera position at that time
        walk.disable();
        e.camera.position.set(10, 10, 5);
        walk.enable();
        run(walk, 0.5);
        expect(e.camera.position.x).toBeCloseTo(10);
        expect(e.camera.position.z).toBeCloseTo(EYE, 2);
        walk.dispose();
    });
    it('stands on the floor inside a room, not on the roof above it', () => {
        // Room: floor at z = 0, ceiling slab at z = 2.6–2.8. The capsule touching any surface counts as a hit
        const surfaces = [0, 2.6, 2.8];
        const room: CollisionProbe = {
            groundHeight: () => 0,
            pushOutSphere: () => null,
            pushOutCapsule: (start, end, radius) => {
                const lo = start.z - radius;
                const hi = end.z + radius;
                const s = surfaces.find((z) => z > lo - 1e-9 && z < hi + 1e-9);
                return s === undefined ? null : new THREE.Vector3(0, 0, s - lo + 0.01);
            },
            hitsCapsule: (start, end, radius) => surfaces.some((z) => z > start.z - radius - 1e-9 && z < end.z + radius + 1e-9),
            raycast: (origin, direction, max) => {
                if (direction.z >= 0) return null;
                const below = surfaces.filter((z) => z <= origin.z && origin.z - z <= max).sort((a, b) => b - a)[0];
                return below === undefined ? null : new THREE.Vector3(origin.x, origin.y, below);
            }
        };
        const e = env(room);
        e.camera.position.set(1, 1, 1.5);
        e.camera.lookAt(2, 1, 1.5);
        const walk = new WalkControl(e);
        walk.enable();
        expect(e.camera.position.z).toBeLessThan(2.5);
        walk.dispose();
    });

    it('in pivot above a table it does not end up on the roof', () => {
        // Floor 0; tabletop 0.8 with a shelf at 1.2 above it (no room to stand on the table); ceiling 2.6–2.8; camera at 2.3 (looking at the table in pivot mode)
        const surfaces = [0, 0.8, 1.2, 2.6, 2.8];
        const inTable = (x: number, y: number) => x > 0 && x < 2 && y > 0 && y < 2;
        const active = (x: number, y: number) => surfaces.filter((z) => inTable(x, y) || (z !== 0.8 && z !== 1.2));
        const room: CollisionProbe = {
            groundHeight: () => 0,
            pushOutSphere: () => null,
            pushOutCapsule: (start, end, radius) => {
                const lo = start.z - radius;
                const s = active(start.x, start.y).find((z) => z > lo - 1e-9 && z < end.z + radius + 1e-9);
                return s === undefined ? null : new THREE.Vector3(0, 0, s - lo + 0.01);
            },
            hitsCapsule: (start, end, radius) => active(start.x, start.y).some((z) => z > start.z - radius - 1e-9 && z < end.z + radius + 1e-9),
            raycast: (origin, direction, max) => {
                const s = active(origin.x, origin.y);
                const z =
                    direction.z < 0
                        ? s.filter((v) => v <= origin.z && origin.z - v <= max).sort((a, b) => b - a)[0]
                        : s.filter((v) => v >= origin.z && v - origin.z <= max).sort((a, b) => a - b)[0];
                return z === undefined ? null : new THREE.Vector3(origin.x, origin.y, z);
            }
        };
        const e = env(room);
        e.camera.position.set(1, 1, 2.3);
        e.camera.lookAt(2, 1, 2.3);
        const walk = new WalkControl(e);
        walk.enable();
        // Must not be on the roof (above the 2.8 ceiling) right after entering
        expect(e.camera.position.z).toBeLessThan(2.6);
        walk.dispose();
    });
    it('jumps with Space, with or without gaming controls', () => {
        const e = env(flatGround, false);
        const walk = new WalkControl(e);
        walk.enable();
        run(walk, 0.5);
        press('Space');
        run(walk, 0.2);
        release('Space');
        expect(e.camera.position.z).toBeGreaterThan(EYE + 0.3);
        run(walk, 2);
        expect(e.camera.position.z).toBeCloseTo(EYE, 2);
        walk.dispose();

        const g = env(flatGround, true);
        const jumper = new WalkControl(g);
        jumper.enable();
        run(jumper, 0.5);
        press('Space');
        run(jumper, 0.2);
        release('Space');
        expect(g.camera.position.z).toBeGreaterThan(EYE + 0.3);
        run(jumper, 2);
        expect(g.camera.position.z).toBeCloseTo(EYE, 2);
        jumper.dispose();
    });
});
