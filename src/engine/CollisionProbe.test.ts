import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { slideAndPush, stepCount } from './CollisionProbe';

describe('slideAndPush', () => {
    it('keeps the delta when nothing is hit', () => {
        expect(slideAndPush(new Vector3(1, 2, 3), null).toArray()).toEqual([1, 2, 3]);
    });

    it('removes the part going into the wall and adds the push', () => {
        // The wall is in the +x direction; the push-out vector points to -x
        const delta = slideAndPush(new Vector3(1, 1, 0), new Vector3(-0.1, 0, 0));
        expect(delta.x).toBeCloseTo(-0.1);
        expect(delta.y).toBeCloseTo(1);
    });

    it('keeps the part moving away from the wall', () => {
        const delta = slideAndPush(new Vector3(-1, 0, 0), new Vector3(-0.1, 0, 0));
        expect(delta.x).toBeCloseTo(-1.1);
    });
});

describe('stepCount', () => {
    it('splits long moves', () => {
        expect(stepCount(new Vector3(0, 0, 0), 0.1)).toBe(1);
        expect(stepCount(new Vector3(0.35, 0, 0), 0.1)).toBe(4);
        expect(stepCount(new Vector3(100, 0, 0), 0.1)).toBe(16);
    });
});
