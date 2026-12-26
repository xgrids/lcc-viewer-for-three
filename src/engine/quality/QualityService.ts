import { Emitter } from '../Emitter';
import type { Platform } from '../platform';
import { getQualityPreset, type DisplayInfo, type QualityLevel, type QualityPreset } from './presets';

/** SDK capabilities the quality service needs (implemented by the sdk layer; this module does not know the SDK). */
export interface QualityTarget {
    setMaxSplats(count: number): void;
    setMaxNodeSplats(count: number): void;
    setMaxDistance(distance: number): void;
    setStartLod(lod: number): void;
    /** Splat count per LOD level (index = level); empty until the metadata arrives */
    getLodInfos(): readonly number[] | undefined;
    /** Automatically load the next finer level once the camera stops (LOD auto level-up) */
    setLodAutoLevelUp(enabled: boolean): void;
}

/** Camera mode: decides whether LOD auto level-up is used */
export type ViewKind = 'pivot' | 'first-person' | 'walk';

/** No distance limit on detail: use a distance that is far enough */
const NO_DISTANCE_LIMIT = 1e6;

/**
 * Whether to enable LOD auto level-up (load the next finer level once the camera stops):
 * - Mobile: always off
 * - Pivot: on
 * - First-person: on only at the "high" and "max" quality levels
 * - Walk: off (leveling up while walking makes the view flicker)
 */
export function wantsLodAutoLevelUp(platform: Platform, level: QualityLevel, view: ViewKind | null): boolean {
    if (platform === 'mobile' || !view) return false;
    if (view === 'pivot') return true;
    if (view === 'first-person') return level === 'high' || level === 'max';
    return false;
}

export interface QualityServiceEvents extends Record<string, unknown> {
    levelChange: QualityLevel;
}

export interface QualityServiceOptions {
    platform: Platform;
    display: DisplayInfo;
    initialLevel: QualityLevel;
    /** Change the render pixel ratio */
    setPixelRatio(ratio: number): void;
}

/**
 * Render quality levels:
 * - Each level only sets a splat budget (the per-node limit equals the total limit), with no distance limit;
 *   the pixel ratio is halved at the "performance" level
 * - While loading, only the coarsest LOD is used so the whole scene shows up as fast as possible;
 *   all levels are opened once the model has loaded (reveal)
 */
export class QualityService {
    readonly events = new Emitter<QualityServiceEvents>();

    private _level: QualityLevel;
    private target: QualityTarget | null = null;
    private view: ViewKind | null = null;
    /** Model has loaded; all LODs are open */
    private revealed = false;
    /** Coarsest level used while loading; undefined until the level info is available */
    private coarseLod: number | undefined;

    constructor(private readonly options: QualityServiceOptions) {
        this._level = options.initialLevel;
    }

    get level(): QualityLevel {
        return this._level;
    }

    get preset(): QualityPreset {
        return getQualityPreset(this.options.platform, this._level, this.options.display);
    }

    setLevel(level: QualityLevel): void {
        if (level === this._level) return;
        this._level = level;
        this.apply();
        this.events.emit('levelChange', level);
    }

    /** Camera mode changed: turn LOD auto level-up on or off for the mode */
    setView(view: ViewKind | null): void {
        if (view === this.view) return;
        this.view = view;
        this.target?.setLodAutoLevelUp(wantsLodAutoLevelUp(this.options.platform, this._level, view));
    }

    /** Called on model change; null means the model was unloaded. */
    attach(target: QualityTarget | null): void {
        this.target = target;
        this.revealed = false;
        this.coarseLod = undefined;
        this.apply();
    }

    /** Model has loaded: open all LODs */
    reveal(): void {
        if (this.revealed) return;
        this.revealed = true;
        this.target?.setStartLod(0);
    }

    /** Called every frame: while loading, lock to the coarsest level once the level info is available */
    update(): void {
        if (!this.target || this.revealed || this.coarseLod !== undefined) return;
        const infos = this.target.getLodInfos();
        if (!infos?.length) return;
        this.coarseLod = infos.length - 1;
        this.target.setStartLod(this.coarseLod);
    }

    dispose(): void {
        this.events.clear();
        this.target = null;
    }

    private apply(): void {
        const preset = this.preset;
        this.options.setPixelRatio(preset.devicePixelRatio);
        if (!this.target) return;
        this.target.setMaxSplats(preset.splatCount);
        this.target.setMaxNodeSplats(preset.splatCount);
        this.target.setMaxDistance(NO_DISTANCE_LIMIT);
        this.target.setStartLod(this.revealed ? 0 : (this.coarseLod ?? 0));
        this.target.setLodAutoLevelUp(wantsLodAutoLevelUp(this.options.platform, this._level, this.view));
    }
}
