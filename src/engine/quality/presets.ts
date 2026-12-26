import type { Platform } from '../platform';

/**
 * Render quality levels, ported from open-source code (license in THIRD-PARTY-NOTICES.md):
 * four levels, performance / default / high / max; each only sets a splat budget, and "performance" halves the resolution.
 */
export type QualityLevel = 'performance' | 'default' | 'high' | 'max';

export const QUALITY_LEVELS: readonly QualityLevel[] = ['performance', 'default', 'high', 'max'];

export function isQualityLevel(value: unknown): value is QualityLevel {
    return typeof value === 'string' && (QUALITY_LEVELS as readonly string[]).includes(value);
}

/** Default quality level: "default" on desktop, "performance" on mobile */
export function defaultQualityLevel(platform: Platform): QualityLevel {
    return platform === 'mobile' ? 'performance' : 'default';
}

/** Splat budget per level (millions) */
const LADDERS: Record<Platform, readonly number[]> = {
    pc: [2, 4, 8, 16],
    mobile: [1, 2, 4, 8]
};

/** Resolution scale at the "performance" level */
const PERFORMANCE_SCALE = 0.5;

/** Settings a quality level passes to the SDK and the renderer. */
export interface QualityPreset {
    /** Maximum number of Gaussian splats rendered on screen */
    splatCount: number;
    devicePixelRatio: number;
}

export interface DisplayInfo {
    /** window.devicePixelRatio */
    dpr: number;
    /** Short side of the screen (CSS pixels) */
    screenMinSide: number;
}

/**
 * Pixel ratio at full resolution: the screen's own value, but at most 2160 pixels on the screen's short side (1080 on mobile).
 */
export function canvasPixelRatio(platform: Platform, display: DisplayInfo): number {
    const maxPixelDim = platform === 'mobile' ? 1080 : 2160;
    return Math.min(maxPixelDim / Math.max(display.screenMinSide, 1), display.dpr);
}

/** Settings for each level */
export function getQualityPreset(platform: Platform, level: QualityLevel, display: DisplayInfo): QualityPreset {
    const budget = LADDERS[platform][QUALITY_LEVELS.indexOf(level)];
    const scale = level === 'performance' ? PERFORMANCE_SCALE : 1;
    return {
        splatCount: budget * 1e6,
        devicePixelRatio: canvasPixelRatio(platform, display) * scale
    };
}
