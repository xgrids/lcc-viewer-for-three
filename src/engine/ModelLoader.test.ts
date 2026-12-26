import { describe, expect, it, vi } from 'vitest';

// ModelLoader indirectly imports the SDK (which needs a browser); these tests only cover pure functions, so stub out the SDK layer
vi.mock('./sdk/lccSdk', () => ({
    boundsToBox3: () => null,
    createCollisionProbe: () => null,
    createQualityTarget: () => ({}),
    createSurfacePicker: () => ({}),
    loadLcc: vi.fn(),
    unloadLcc: vi.fn()
}));

import * as THREE from 'three';
import { defaultUpAxisFor, resolveModelUrl, siblingUrl, upAxisMatrix } from './ModelLoader';

describe('siblingUrl', () => {
    it('replaces the file name', () => {
        expect(siblingUrl('http://a/b/meta.lcc', 'init_camera.json')).toBe('http://a/b/init_camera.json');
    });

    it('keeps the query string', () => {
        expect(siblingUrl('http://a/b/meta.lcc2?sig=1', 'init_camera.json')).toBe('http://a/b/init_camera.json?sig=1');
    });
});

describe('resolveModelUrl', () => {
    it('keeps .lcc and .lcc2 files', () => {
        expect(resolveModelUrl('http://a/b/meta.lcc')).toBe('http://a/b/meta.lcc');
        expect(resolveModelUrl('http://a/b/meta.lcc2')).toBe('http://a/b/meta.lcc2');
        expect(resolveModelUrl('http://a/b/x.lcc?token=1')).toBe('http://a/b/x.lcc?token=1');
    });

    it('keeps .ply and .ply.gz files', () => {
        expect(resolveModelUrl('http://a/b/scene.ply')).toBe('http://a/b/scene.ply');
        expect(resolveModelUrl('http://a/b/scene.ply.gz?x=1')).toBe('http://a/b/scene.ply.gz?x=1');
    });

    it('appends meta.lcc to a directory', () => {
        expect(resolveModelUrl('http://a/b')).toBe('http://a/b/meta.lcc');
        expect(resolveModelUrl('http://a/b/')).toBe('http://a/b/meta.lcc');
    });

    it('trims whitespace', () => {
        expect(resolveModelUrl('  http://a/b/meta.lcc ')).toBe('http://a/b/meta.lcc');
    });
});

describe('defaultUpAxisFor', () => {
    it('treats PLY as -Y-up and lcc / lcc2 as Z-up', () => {
        expect(defaultUpAxisFor('http://a/b.ply')).toBe('-y');
        expect(defaultUpAxisFor('http://a/b.ply.gz?sig=1')).toBe('-y');
        expect(defaultUpAxisFor('http://a/meta.lcc2')).toBe('z');
        expect(defaultUpAxisFor('http://a/meta.lcc')).toBe('z');
    });
});

describe('upAxisMatrix', () => {
    const up = (axis: Parameters<typeof upAxisMatrix>[0], v: [number, number, number]) => {
        const matrix = upAxisMatrix(axis);
        const out = new THREE.Vector3(...v);
        if (matrix) out.applyMatrix4(matrix);
        return out.toArray().map((n) => Math.round(n * 1e6) / 1e6 + 0);
    };

    it('does not rotate a Z-up model', () => {
        expect(upAxisMatrix('z')).toBeNull();
    });

    it('turns the given up axis to +Z for every axis', () => {
        expect(up('y', [0, 1, 0])).toEqual([0, 0, 1]);
        expect(up('-y', [0, -1, 0])).toEqual([0, 0, 1]);
        expect(up('x', [1, 0, 0])).toEqual([0, 0, 1]);
        expect(up('-x', [-1, 0, 0])).toEqual([0, 0, 1]);
        expect(up('-z', [0, 0, -1])).toEqual([0, 0, 1]);
    });

    it('places a -Y-up PLY like the original viewer: model (x, y, z) -> Y-up world (-x, -y, z) -> Z-up (-x, -z, -y)', () => {
        // Model point (1, 2, 3): Y-up world of the original viewer (-1, -2, 3), which is (-1, -3, -2) in Z-up
        expect(up('-y', [1, 2, 3])).toEqual([-1, -3, -2]);
        // A Y-up model is not rotated: Z-up (1, -3, 2)
        expect(up('y', [1, 2, 3])).toEqual([1, -3, 2]);
    });

    it('keeps the model upright, not mirrored', () => {
        for (const axis of ['x', '-x', 'y', '-y', '-z'] as const) expect(upAxisMatrix(axis)!.determinant()).toBeCloseTo(1);
    });
});
