/**
 * Everything the UI can use. The UI only knows these interfaces and does not import engine.
 * viewer.ts wraps the engine services in these interfaces and passes them in.
 */

export type CameraModeId = 'pivot' | 'first-person' | 'walk';
export type QualityId = 'performance' | 'default' | 'high' | 'max';

export const CAMERA_MODE_IDS: readonly CameraModeId[] = ['pivot', 'first-person', 'walk'];
export const QUALITY_IDS: readonly QualityId[] = ['performance', 'default', 'high', 'max'];

/** Pivot center marker: x / y are CSS pixels relative to the canvas top-left corner */
export interface PivotMark {
    visible: boolean;
    x: number;
    y: number;
    opacity: number;
}

/** Unsubscribe */
export type Unsubscribe = () => void;

export interface CameraPort {
    getMode(): CameraModeId | null;
    getAvailableModes(): readonly CameraModeId[];
    setMode(mode: CameraModeId): void;
    /** A movement key was pressed: go from pivot / camera tour to walk (when walking is possible) or first-person */
    requestFirstPerson(): void;
    /** Walk toggle: when already walking, go back to the previous mode */
    toggleWalk(): void;
    resetToOrigin(): void;
    /** Show the whole model */
    frameScene(): void;
    getGaming(): boolean;
    setGaming(gaming: boolean): void;
    /** Stop click-to-fly / click-to-walk */
    cancelNavigation(): void;
    /** Pointer lock was just released by Esc */
    recentlyExitedCapture?(): boolean;
    /** Virtual joystick: x right, y forward, -1..1; pass null on release */
    setStick(stick: { x: number; y: number } | null): void;
    /** Called when the mode, the available modes or the gaming controls toggle change */
    onChange(listener: () => void): Unsubscribe;
    /** Called when the pivot center marker changes */
    onPivotMark(listener: (mark: PivotMark) => void): Unsubscribe;
}

export interface QualityPort {
    getLevel(): QualityId;
    setLevel(level: QualityId): void;
    onChange(listener: (level: QualityId) => void): Unsubscribe;
}

export interface CollisionPort {
    /** available: whether the model has collision data; enabled: whether collision is on (when off, walls do not block and walking is unavailable) */
    getState(): { available: boolean; enabled: boolean };
    setEnabled(enabled: boolean): void;
    onChange(listener: () => void): Unsubscribe;
}

/** Spherical harmonics (detailed lighting): available = whether the model has spherical harmonics data; enabled = whether it is on (off by default) */
export interface ShPort {
    getState(): { available: boolean; enabled: boolean };
    setEnabled(enabled: boolean): void;
    onChange(listener: () => void): Unsubscribe;
}

/** Camera tour */
export interface RoamPort {
    /**
     * available: a camera tour route exists; active: the camera is following the route (playing, or paused on the route);
     * time / duration: seconds
     */
    getState(): { available: boolean; active: boolean; playing: boolean; time: number; duration: number };
    play(): void;
    pause(): void;
    toggle(): void;
    /** Seek to the given second and pause */
    seek(time: number): void;
    /** Called when the state changes or the time advances during playback */
    onChange(listener: () => void): Unsubscribe;
}

export interface LoadPort {
    onProgress(listener: (percent: number) => void): Unsubscribe;
    onLoaded(listener: () => void): Unsubscribe;
    onError(listener: (message: string) => void): Unsubscribe;
}

import type { Locale } from './i18n';

export interface UiPorts {
    camera: CameraPort;
    quality: QualityPort;
    collision: CollisionPort;
    sh: ShPort;
    roam: RoamPort;
    load: LoadPort;
    /** Language switching; when omitted, settings do not show the language option */
    language?: { locale: Locale; setLocale(locale: Locale): void };
}
