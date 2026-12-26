import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { anglesFromDirection, directionFromAngles, PITCH_LIMIT, readMoveInput, shortestAngle } from './lookMath';

describe('angles <-> direction', () => {
    it('round-trips', () => {
        const { yaw, pitch } = anglesFromDirection(directionFromAngles(1.1, 0.4));
        expect(yaw).toBeCloseTo(1.1);
        expect(pitch).toBeCloseTo(0.4);
    });

    it('uses +X for yaw 0 and +Z for looking up', () => {
        expect(directionFromAngles(0, 0).toArray()).toEqual([1, 0, 0]);
        expect(directionFromAngles(0, Math.PI / 2).z).toBeCloseTo(1);
    });

    it('clamps pitch when looking straight up', () => {
        expect(anglesFromDirection(new THREE.Vector3(0, 0, 1)).pitch).toBe(PITCH_LIMIT);
    });
});

describe('readMoveInput', () => {
    it('maps keys to intent', () => {
        expect(readMoveInput(new Set(['KeyW', 'KeyD', 'ShiftLeft']))).toEqual({ forward: 1, right: 1, up: 0, fast: true, slow: false, jump: false });
        expect(readMoveInput(new Set(['KeyS', 'KeyA', 'KeyQ']))).toEqual({ forward: -1, right: -1, up: -1, fast: false, slow: false, jump: false });
    });

    it('reads Ctrl as slow and Space as jump', () => {
        expect(readMoveInput(new Set(['ControlLeft', 'Space']))).toMatchObject({ slow: true, jump: true });
    });

    it('cancels opposite keys', () => {
        expect(readMoveInput(new Set(['KeyW', 'KeyS'])).forward).toBe(0);
    });
});

describe('shortestAngle', () => {
    it('wraps into (-pi, pi]', () => {
        expect(shortestAngle(0)).toBeCloseTo(0);
        expect(shortestAngle(Math.PI * 1.5)).toBeCloseTo(-Math.PI / 2);
        expect(shortestAngle(-Math.PI * 1.5)).toBeCloseTo(Math.PI / 2);
    });
});
