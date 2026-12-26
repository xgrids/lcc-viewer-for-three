import { describe, expect, it } from 'vitest';
import { Emitter } from './Emitter';

describe('Emitter', () => {
    it('delivers payload to subscribers', () => {
        const e = new Emitter<{ a: number }>();
        const got: number[] = [];
        e.on('a', (v) => got.push(v));
        e.emit('a', 1);
        e.emit('a', 2);
        expect(got).toEqual([1, 2]);
    });

    it('stops delivering after unsubscribe', () => {
        const e = new Emitter<{ a: number }>();
        const got: number[] = [];
        const off = e.on('a', (v) => got.push(v));
        e.emit('a', 1);
        off();
        e.emit('a', 2);
        expect(got).toEqual([1]);
    });

    it('allows a handler to unsubscribe itself while emitting', () => {
        const e = new Emitter<{ a: number }>();
        let count = 0;
        const off = e.on('a', () => {
            count++;
            off();
        });
        e.on('a', () => count++);
        e.emit('a', 1);
        expect(count).toBe(2);
    });
});
