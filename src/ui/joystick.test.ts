import { describe, expect, it } from 'vitest';
import { stickFromOffset } from './joystick';

describe('stickFromOffset', () => {
    it('pushing up means forward', () => {
        const s = stickFromOffset(0, -60, 120);
        expect(s.x).toBeCloseTo(0);
        expect(s.y).toBeCloseTo(1);
    });

    it('clamps the knob to the edge', () => {
        const s = stickFromOffset(300, 0, 120);
        expect(s.x).toBeCloseTo(1);
        expect(s.knobX).toBeCloseTo(60);
    });

    it('ignores tiny pushes', () => {
        expect(stickFromOffset(3, 3, 120)).toMatchObject({ x: 0, y: 0 });
    });

    it('scales partial pushes', () => {
        expect(stickFromOffset(30, 0, 120).x).toBeCloseTo(0.5);
    });
});
