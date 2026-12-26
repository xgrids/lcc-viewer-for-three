/**
 * Scene settings (settings.json); format and parsing ported from open-source code (license in THIRD-PARTY-NOTICES.md):
 * the original v1 / v2 types and importSettings / migrateV1 / migrateV2.
 * Only the fields the viewer uses are kept: initial camera cameras[0].initial, animations animTracks, startMode.
 * This project adds upAxis: which model axis points up (see UpAxis).
 *
 * Coordinates: settings.json holds world coordinates saved by the editor (Y up).
 * The editor rotates the model when loading it; here the same rotation is undone to get model coordinates (Z up).
 */

//#region Types
export type LoopMode = 'none' | 'repeat' | 'pingpong';

export interface AnimTrack {
    name: string;
    duration: number;
    frameRate: number;
    loopMode: LoopMode;
    interpolation: 'step' | 'spline';
    smoothness: number;
    keyframes: {
        times: number[];
        values: {
            position: number[];
            target: number[];
            fov: number[];
        };
    };
}

export interface CameraPose {
    position: [number, number, number];
    target: [number, number, number];
    fov: number;
}

/**
 * Which axis points up in the model file (a field added by this project, at the top level of settings.json, accepted in v1 and v2).
 * The viewer is Z up: when this is not 'z', the axis is rotated to Z on load.
 * When omitted it depends on the format: PLY is treated as '-y' (-Y up), lcc / lcc2 as 'z' (no rotation), see ModelLoader defaultUpAxisFor.
 * Example: third-party PLY files are usually Y down, write "upAxis": "-y"; for Y up write "upAxis": "y".
 */
export type UpAxis = 'x' | '-x' | 'y' | '-y' | 'z' | '-z';
export const UP_AXES: readonly UpAxis[] = ['x', '-x', 'y', '-y', 'z', '-z'];

export interface ExperienceSettings {
    version: 2;
    animTracks: AnimTrack[];
    cameras: { initial: CameraPose }[];
    startMode: 'default' | 'animTrack' | 'annotation';
    /** Which model axis points up; undefined when omitted, then it depends on the format */
    upAxis?: UpAxis;
}

/** upAxis from settings.json: returns undefined when missing or unrecognized */
export function readUpAxis(value: unknown): UpAxis | undefined {
    const axis = typeof value === 'string' ? value.trim().toLowerCase() : '';
    const normalized = axis.startsWith('+') ? axis.slice(1) : axis;
    return (UP_AXES as readonly string[]).includes(normalized) ? (normalized as UpAxis) : undefined;
}

interface AnimTrackV1 {
    name: string;
    duration: number;
    frameRate?: number;
    loopMode: LoopMode;
    interpolation: 'step' | 'spline';
    smoothness?: number;
    keyframes: { times: number[]; values: { position: number[]; target: number[] } };
}

interface SettingsV1 {
    camera: {
        fov?: number;
        position?: number[];
        target?: number[];
        startAnim?: 'none' | 'orbit' | 'animTrack';
    };
    animTracks?: AnimTrackV1[];
}
//#endregion

/** Field of view used when v1 has none; this project defaults to 60° */
const DEFAULT_CAMERA_FOV = 60;

//#region Migration
const migrateV1 = (input: SettingsV1): SettingsV1 => {
    const settings: SettingsV1 = structuredClone(input);

    if (settings.animTracks) {
        settings.animTracks?.forEach((track: AnimTrackV1) => {
            // some early settings did not have frameRate set on anim tracks
            if (!track.frameRate) {
                const defaultFrameRate = 30;

                track.frameRate = defaultFrameRate;
                const times = track.keyframes.times;
                for (let i = 0; i < times.length; i++) {
                    times[i] *= defaultFrameRate;
                }
            }

            // smoothness property added in v1.4.0
            if (!Object.prototype.hasOwnProperty.call(track, 'smoothness')) {
                track.smoothness = 0;
            }
        });
    } else {
        // some scenes were published without animTracks
        settings.animTracks = [];
    }

    return settings;
};

const migrateAnimTrackV2 = (animTrackV1: AnimTrackV1, fov: number): AnimTrack => {
    return {
        name: animTrackV1.name,
        duration: animTrackV1.duration,
        frameRate: animTrackV1.frameRate ?? 30,
        loopMode: animTrackV1.loopMode,
        interpolation: animTrackV1.interpolation,
        smoothness: animTrackV1.smoothness ?? 0,
        keyframes: {
            times: animTrackV1.keyframes.times,
            values: {
                position: animTrackV1.keyframes.values.position,
                target: animTrackV1.keyframes.values.target,
                fov: Array.from({ length: animTrackV1.keyframes.times.length }, () => fov)
            }
        }
    };
};

const migrateV2 = (v1: SettingsV1): ExperienceSettings => {
    return {
        version: 2,
        animTracks: (v1.animTracks ?? []).map((animTrackV1: AnimTrackV1) => {
            return migrateAnimTrackV2(animTrackV1, v1.camera.fov || DEFAULT_CAMERA_FOV);
        }),
        cameras:
            v1.camera.position && v1.camera.target
                ? [
                      {
                          initial: {
                              position: v1.camera.position as [number, number, number],
                              target: v1.camera.target as [number, number, number],
                              fov: v1.camera.fov || DEFAULT_CAMERA_FOV
                          }
                      }
                  ]
                : [],
        startMode: v1.camera.startAnim === 'animTrack' ? 'animTrack' : 'default'
    };
};

/** Migrate settings of any version to v2. Throws on an unknown version. */
export const importSettings = (settings: unknown): ExperienceSettings => {
    let result: ExperienceSettings;

    const version = (settings as { version?: unknown }).version;
    if (version === undefined) {
        // v1 -> v2
        result = migrateV2(migrateV1(settings as SettingsV1));
    } else if (version === 2) {
        // already v2
        const v2 = settings as Partial<ExperienceSettings>;
        result = { version: 2, animTracks: v2.animTracks ?? [], cameras: v2.cameras ?? [], startMode: v2.startMode ?? 'default' };
    } else {
        throw new Error(`Unsupported experience settings version: ${version}`);
    }

    const upAxis = readUpAxis((settings as { upAxis?: unknown }).upAxis);
    if (upAxis) result.upAxis = upAxis;
    return result;
};
//#endregion

//#region Coordinate conversion
/**
 * World coordinates (Y up) → model coordinates:
 * - lcc2: the model is rotated 270° around X (Z up → Y up); converting back gives (x, -z, y)
 * - other formats (ply etc.): the model is rotated 180° around Z; converting back gives (-x, -y, z)
 * lcc (first generation) is handled like lcc2 (also Z up).
 */
export type ToModel = (x: number, y: number, z: number) => [number, number, number];

export function toModelFor(modelUrl: string): ToModel {
    if (/\.ply(\.gz)?(\?.*)?$/i.test(modelUrl)) return (x, y, z) => [-x, -y, z];
    return (x, y, z) => [x, -z, y];
}

const convertPoints = (values: number[], toModel: ToModel): number[] => {
    const out: number[] = [];
    for (let i = 0; i + 2 < values.length; i += 3) out.push(...toModel(values[i], values[i + 1], values[i + 2]));
    return out;
};

/** Convert the cameras and animations in the settings to model coordinates */
export function settingsToModel(settings: ExperienceSettings, toModel: ToModel): ExperienceSettings {
    return {
        ...settings,
        cameras: settings.cameras.map(({ initial }) => ({
            initial: {
                position: toModel(...initial.position),
                target: toModel(...initial.target),
                fov: initial.fov
            }
        })),
        animTracks: settings.animTracks.map((track) => ({
            ...track,
            keyframes: {
                times: track.keyframes.times,
                values: {
                    position: convertPoints(track.keyframes.values.position, toModel),
                    target: convertPoints(track.keyframes.values.target, toModel),
                    fov: track.keyframes.values.fov
                }
            }
        }))
    };
}
//#endregion

/** Settings file URL: use the given one; otherwise settings.json in the model's directory (query string kept) */
export function settingsUrlFor(modelUrl: string, settingsUrl?: string): string {
    if (settingsUrl) return settingsUrl;
    const queryAt = modelUrl.indexOf('?');
    const path = queryAt < 0 ? modelUrl : modelUrl.slice(0, queryAt);
    const query = queryAt < 0 ? '' : modelUrl.slice(queryAt);
    return path.slice(0, path.lastIndexOf('/') + 1) + 'settings.json' + query;
}

/** Load settings: returns null if it cannot be fetched, is not JSON, or has an unknown version */
export async function loadSettings(url: string, fetchJson: (url: string) => Promise<unknown> = defaultFetchJson): Promise<ExperienceSettings | null> {
    try {
        const raw = await fetchJson(url);
        if (typeof raw !== 'object' || raw === null) return null;
        return importSettings(raw);
    } catch {
        return null;
    }
}

const defaultFetchJson = async (url: string): Promise<unknown> => {
    const response = await fetch(url);
    if (!response.ok) return null;
    return response.json();
};
