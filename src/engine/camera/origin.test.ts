import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { clipPlanesFor, frameBounds, isObjectExperience, isWalkableSize, resolveOrigin, SPAWN_HEIGHT } from './origin';

describe('resolveOrigin', () => {
    const box = (min: [number, number, number], max: [number, number, number]) =>
        new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max));

    it('prefers the author camera', () => {
        const initCamera = { position: new THREE.Vector3(5, 5, 5), target: new THREE.Vector3(5, 6, 5) };
        const o = resolveOrigin({ bounds: box([-1, -1, 0], [1, 1, 1]), initCamera, fov: 60 });
        expect(o.source).toBe('init-camera');
        expect(o.position.toArray()).toEqual([5, 5, 5]);
    });

    it('frames the model when there is no author camera', () => {
        const b = box([-10, -10, 0], [10, 10, 5]);
        const o = resolveOrigin({ bounds: b, initCamera: null, fov: 85 });
        expect(o.source).toBe('bounds');
        const center = b.getCenter(new THREE.Vector3());
        expect(o.target.toArray()).toEqual(center.toArray());
        // Backs off along (2, 1, 2) in Y-up, i.e. (2, -2, 1) in Z-up, to half-diagonal / sin(fov / 2)
        const dir = o.position.clone().sub(center);
        expect(
            dir
                .clone()
                .normalize()
                .toArray()
                .map((v) => +v.toFixed(4))
        ).toEqual([2 / 3, -2 / 3, 1 / 3].map((v) => +v.toFixed(4)));
        const half = b.getSize(new THREE.Vector3()).length() / 2;
        expect(dir.length()).toBeCloseTo(half / Math.sin(THREE.MathUtils.degToRad(42.5)));
        expect(isObjectExperience(b, o.position)).toBe(true);
    });

    it('falls back to the default without bounds', () => {
        const o = resolveOrigin({ bounds: null, initCamera: null, fov: 60 });
        expect(o.source).toBe('default');
        expect(o.position.toArray()).toEqual([0, 0, SPAWN_HEIGHT]);
    });

    it('walks only in scenes at least 5 m across both horizontal axes', () => {
        expect(isWalkableSize(box([0, 0, 0], [5, 5, 1]))).toBe(true);
        expect(isWalkableSize(box([0, 0, 0], [5, 4.9, 30]))).toBe(false);
        expect(frameBounds(box([0, 0, 0], [2, 2, 2]), 90).target.toArray()).toEqual([1, 1, 1]);
    });

    it('backs off to see the whole box when the origin is outside it', () => {
        const b = box([100, 100, 0], [110, 110, 10]);
        const o = resolveOrigin({ bounds: b, initCamera: null, fov: 60 });
        expect(o.source).toBe('bounds');
        expect(o.target.toArray()).toEqual(b.getCenter(new THREE.Vector3()).toArray());
        expect(o.position.distanceTo(o.target)).toBeGreaterThan(b.getSize(new THREE.Vector3()).length() / 2);
    });
});

describe('clipPlanesFor', () => {
    it('scales far with the scene and keeps near small', () => {
        expect(clipPlanesFor(10)).toEqual({ near: 0.01, far: 1000 });
        expect(clipPlanesFor(2000).far).toBe(8000);
        expect(clipPlanesFor(1e9).near).toBe(0.1);
    });
});
