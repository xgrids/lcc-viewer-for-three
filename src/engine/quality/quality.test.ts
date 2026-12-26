import { describe, expect, it, vi } from 'vitest';
import { canvasPixelRatio, defaultQualityLevel, getQualityPreset, isQualityLevel } from './presets';
import { QualityService, wantsLodAutoLevelUp, type QualityTarget } from './QualityService';

const display = { dpr: 2, screenMinSide: 900 };

describe('presets', () => {
    it('gives the budget per level, desktop and mobile', () => {
        expect(['performance', 'default', 'high', 'max'].map((l) => getQualityPreset('pc', l as never, display).splatCount)).toEqual([
            2e6, 4e6, 8e6, 16e6
        ]);
        expect(['performance', 'default', 'high', 'max'].map((l) => getQualityPreset('mobile', l as never, display).splatCount)).toEqual([
            1e6, 2e6, 4e6, 8e6
        ]);
    });

    it('halves the resolution only at performance, capping the screen short side at 2160 (1080 mobile)', () => {
        expect(canvasPixelRatio('pc', display)).toBe(2);
        expect(canvasPixelRatio('mobile', display)).toBeCloseTo(1.2);
        expect(getQualityPreset('pc', 'performance', display).devicePixelRatio).toBe(1);
        expect(getQualityPreset('pc', 'max', display).devicePixelRatio).toBe(2);
    });

    it('defaults to default on desktop and performance on mobile; validates levels', () => {
        expect(defaultQualityLevel('pc')).toBe('default');
        expect(defaultQualityLevel('mobile')).toBe('performance');
        expect(isQualityLevel('max')).toBe(true);
        expect(isQualityLevel('medium')).toBe(false);
    });
});

function fakeTarget(lodInfos?: number[]): QualityTarget & Record<string, ReturnType<typeof vi.fn>> {
    return {
        setMaxSplats: vi.fn(),
        setMaxNodeSplats: vi.fn(),
        setMaxDistance: vi.fn(),
        setStartLod: vi.fn(),
        setLodAutoLevelUp: vi.fn(),
        getLodInfos: vi.fn(() => lodInfos)
    } as never;
}

describe('QualityService', () => {
    it('sets the budget, no distance limit, and the pixel ratio', () => {
        const setPixelRatio = vi.fn();
        const s = new QualityService({ platform: 'pc', display, initialLevel: 'default', setPixelRatio });
        const t = fakeTarget();
        s.attach(t);
        expect(t.setMaxSplats).toHaveBeenLastCalledWith(4e6);
        expect(t.setMaxNodeSplats).toHaveBeenLastCalledWith(4e6);
        expect(setPixelRatio).toHaveBeenLastCalledWith(2);
        const levels: string[] = [];
        s.events.on('levelChange', (l) => levels.push(l));
        s.setLevel('performance');
        expect(t.setMaxSplats).toHaveBeenLastCalledWith(2e6);
        expect(setPixelRatio).toHaveBeenLastCalledWith(1);
        expect(levels).toEqual(['performance']);
    });

    it('loads at the coarsest LOD, then opens all levels once revealed', () => {
        const s = new QualityService({ platform: 'pc', display, initialLevel: 'high', setPixelRatio: vi.fn() });
        const t = fakeTarget([1e5, 4e5, 1.6e6]);
        s.attach(t);
        s.update();
        expect(t.setStartLod).toHaveBeenLastCalledWith(2);
        s.setLevel('max');
        expect(t.setStartLod).toHaveBeenLastCalledWith(2);
        s.reveal();
        expect(t.setStartLod).toHaveBeenLastCalledWith(0);
        s.setLevel('default');
        expect(t.setStartLod).toHaveBeenLastCalledWith(0);
    });
});

describe('LOD auto level-up per camera mode', () => {
    it('is on for pivot, only on high / max for first-person, off for walk and on mobile', () => {
        expect(wantsLodAutoLevelUp('pc', 'default', 'pivot')).toBe(true);
        expect(wantsLodAutoLevelUp('pc', 'default', 'first-person')).toBe(false);
        expect(wantsLodAutoLevelUp('pc', 'high', 'first-person')).toBe(true);
        expect(wantsLodAutoLevelUp('pc', 'max', 'walk')).toBe(false);
        expect(wantsLodAutoLevelUp('mobile', 'max', 'pivot')).toBe(false);
    });
});
