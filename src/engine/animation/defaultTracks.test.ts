import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createDefaultTrack, createFigure8Track, createRotateTrack } from './defaultTracks';
import { RoamAnimation } from './roamTrack';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const keyAt = (arr: number[], i: number) => v(arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]);

describe('default camera tracks', () => {
    it('figure-8 stays level around the start, 20 s, 24 keys, always looking at the target', () => {
        const track = createFigure8Track(v(0, 0, 2), v(5, 0, 2), 60);
        const seg = { times: track.keyframes.times, position: track.keyframes.values.position, target: track.keyframes.values.target };
        expect(track.duration).toBe(20);
        expect(track.loopMode).toBe('repeat');
        expect(track.keyframes.values.fov).toEqual(Array.from({ length: 24 }, () => 60));
        expect(seg.times).toHaveLength(24);
        for (let i = 0; i < 24; i++) {
            const p = keyAt(seg.position, i);
            expect(p.z).toBeCloseTo(2);
            expect(p.distanceTo(v(0, 0, 2))).toBeLessThanOrEqual(0.5 + 1e-9);
            expect(keyAt(seg.target, i).toArray()).toEqual([5, 0, 2]);
        }
        // Left-right extent 0.5 (sideways): looking toward +x, left-right is the y direction
        expect(Math.abs(keyAt(seg.position, 6).y)).toBeCloseTo(0.5);
    });

    it('rotate circles the target at the same height and radius, 12 keys', () => {
        const track = createRotateTrack(v(10, 0, 4), v(0, 0, 1), 60);
        const seg = { times: track.keyframes.times, position: track.keyframes.values.position, target: track.keyframes.values.target };
        expect(seg.times).toHaveLength(12);
        for (let i = 0; i < 12; i++) {
            const p = keyAt(seg.position, i);
            expect(p.z).toBeCloseTo(4);
            expect(Math.hypot(p.x, p.y)).toBeCloseTo(10);
        }
        expect(keyAt(seg.position, 0).distanceTo(v(10, 0, 4))).toBeLessThan(1e-9);
    });

    it('picks rotate for objects, figure-8 inside a scene, and loops smoothly', () => {
        expect(createDefaultTrack(v(10, 0, 4), v(0, 0, 1), 60, true).keyframes.times).toHaveLength(12);
        const track = createDefaultTrack(v(0, 0, 2), v(5, 0, 2), 60, false);
        expect(track.keyframes.times).toHaveLength(24);
        const anim = new RoamAnimation(track);
        anim.seek(0);
        const start = anim.position.clone();
        anim.seek(19.999);
        expect(anim.position.distanceTo(start)).toBeLessThan(1e-3);
    });
});
