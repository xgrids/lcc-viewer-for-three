import * as THREE from 'three';
import './styles/viewer.scss';
import type { ViewerOptions } from './config/options';
import { createDefaultTrack } from './engine/animation/defaultTracks';
import { RoamService } from './engine/animation/RoamService';
import { CameraService } from './engine/camera/CameraService';
import { FirstPersonControl } from './engine/camera/controls/FirstPersonControl';
import { PivotControl } from './engine/camera/controls/PivotControl';
import { WalkControl } from './engine/camera/controls/WalkControl';
import { NavInteraction } from './engine/camera/NavInteraction';
import { PointerLockManager } from './engine/camera/PointerLock';
import type { ControlEnv } from './engine/camera/types';
import { Emitter } from './engine/Emitter';
import { Engine } from './engine/Engine';
import { ModelLoader } from './engine/ModelLoader';
import { detectPlatform, type Platform } from './engine/platform';
import { defaultQualityLevel, isQualityLevel, type QualityLevel } from './engine/quality/presets';
import { QualityService } from './engine/quality/QualityService';
import { createTranslator, resolveLocale } from './ui/i18n';
import type { UiPorts } from './ui/ports';
import { createUi } from './ui/ui';

export interface Viewer {
    readonly engine: Engine;
    readonly loader: ModelLoader;
    readonly camera: CameraService;
    readonly quality: QualityService;
    readonly roam: RoamService;
    /** Opens a model (.lcc / .lcc2 / .ply / directory) */
    open(data: string, settingsUrl?: string): Promise<void>;
    destroy(): void;
}

const QUALITY_STORAGE_KEY = 'lccviewer:quality-v2';
/** Language chosen manually by the user */
const LANGUAGE_STORAGE_KEY = 'lccviewer:language';

function readStored(key: string): string | null {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

/** The URL parameter wins, then the last choice, then the default level. */
function initialQuality(fromUrl: string | undefined, platform: Platform): QualityLevel {
    if (isQualityLevel(fromUrl)) return fromUrl;
    try {
        const saved = localStorage.getItem(QUALITY_STORAGE_KEY);
        if (isQualityLevel(saved)) return saved;
    } catch {
        // localStorage may be unavailable in private browsing
    }
    return defaultQualityLevel(platform);
}

/**
 * Distance of the orbit animation from the center: the frame-the-scene distance × this factor (smaller is closer).
 * Only used when the scene is framed automatically (no initial camera in settings.json); an author-defined initial camera is used as is.
 */
const ORBIT_DISTANCE_SCALE = 0.6;

/** Start point of the orbit animation: when the scene is framed automatically, move closer to the center along the view direction */
function orbitStart(origin: { position: THREE.Vector3; target: THREE.Vector3; source: string }): THREE.Vector3 {
    if (origin.source !== 'bounds') return origin.position;
    return origin.position.clone().sub(origin.target).multiplyScalar(ORBIT_DISTANCE_SCALE).add(origin.target);
}

/**
 * Wires up the engine and the UI. This is the only place where engine and ui meet:
 * engine services are wrapped here in the interfaces from ui/ports.ts and handed to the UI.
 */
export function createViewer(container: HTMLElement, options: ViewerOptions = {}): Viewer {
    const platform = detectPlatform();
    const mobile = platform === 'mobile';
    let locale = resolveLocale(options.lang, typeof navigator !== 'undefined' ? navigator.language : undefined, readStored(LANGUAGE_STORAGE_KEY));
    let t = createTranslator(locale);

    const root = document.createElement('div');
    root.className = 'lv-viewer';
    container.appendChild(root);

    // ── Engine ──
    const engine = new Engine(root);
    const loader = new ModelLoader(engine);

    const env: ControlEnv = {
        camera: engine.camera,
        domElement: engine.canvas,
        sceneSize: 100,
        collision: null,
        picker: null,
        events: new Emitter(),
        stick: null,
        // Gaming controls are off by default and turn on automatically when WASD is pressed
        gaming: false,
        mobile
    };
    const camera = new CameraService(env, {
        pivot: new PivotControl(env),
        'first-person': new FirstPersonControl(env),
        walk: new WalkControl(env)
    });
    const nav = new NavInteraction({ canvas: engine.canvas, camera: engine.camera, getPicker: () => env.picker, target: camera });
    const pointerLock = new PointerLockManager(camera, engine.canvas, mobile);
    const roam = new RoamService(camera);

    const quality = new QualityService({
        platform,
        display: {
            dpr: window.devicePixelRatio || 1,
            screenMinSide: Math.min(screen.width || window.innerWidth, screen.height || window.innerHeight)
        },
        initialLevel: initialQuality(options.quality, platform),
        setPixelRatio: (ratio) => engine.setPixelRatio(ratio)
    });

    engine.events.on('tick', (dt) => {
        camera.update(dt);
        roam.update();
        quality.update();
    });
    loader.events.on('created', (target) => quality.attach(target));
    camera.events.on('modeChange', (mode) => quality.setView(mode));
    loader.events.on('unloaded', () => {
        quality.attach(null);
        roam.setTrack(null);
    });
    // Spherical harmonics are off by default and reset to off when the model changes
    const sh = { available: false, enabled: false, listeners: new Set<() => void>() };
    const emitSh = () => sh.listeners.forEach((listener) => listener());
    loader.events.on('loaded', (model) => {
        quality.reveal();
        camera.setModel(model);
        sh.available = model.hasSh;
        sh.enabled = false;
        emitSh();
    });
    loader.events.on('unloaded', () => {
        sh.available = false;
        sh.enabled = false;
        emitSh();
    });
    quality.events.on('levelChange', (level) => {
        try {
            localStorage.setItem(QUALITY_STORAGE_KEY, level);
        } catch {
            // Ignore
        }
    });

    // ── UI ──
    const ports: UiPorts = {
        camera: {
            getMode: () => camera.mode,
            getAvailableModes: () => camera.availableModes(),
            setMode: (mode) => {
                camera.setMode(mode);
            },
            requestFirstPerson: () => {
                camera.requestFirstPerson();
            },
            toggleWalk: () => {
                camera.toggleWalk();
            },
            resetToOrigin: () => camera.resetToOrigin(),
            frameScene: () => camera.frameScene(),
            getGaming: () => camera.gaming,
            setGaming: (gaming) => camera.setGaming(gaming),
            cancelNavigation: () => camera.cancelNavigation(),
            recentlyExitedCapture: () => pointerLock.recentlyExitedCapture,
            setStick: (stick) => camera.setStick(stick),
            onPivotMark: (listener) => env.events.on('pivotMark', listener),
            onChange: (listener) => {
                const offs = [
                    camera.events.on('modeChange', () => listener()),
                    camera.events.on('availabilityChange', () => listener()),
                    camera.events.on('gamingChange', () => listener()),
                    camera.events.on('animationChange', () => listener())
                ];
                return () => offs.forEach((off) => off());
            }
        },
        quality: {
            getLevel: () => quality.level,
            setLevel: (level) => quality.setLevel(level),
            onChange: (listener) => quality.events.on('levelChange', listener)
        },
        collision: {
            getState: () => ({ available: camera.hasCollision, enabled: camera.collision }),
            setEnabled: (enabled) => camera.setCollision(enabled),
            onChange: (listener) => {
                const offs = [camera.events.on('collisionChange', () => listener()), camera.events.on('availabilityChange', () => listener())];
                return () => offs.forEach((off) => off());
            }
        },
        sh: {
            getState: () => ({ available: sh.available, enabled: sh.enabled }),
            setEnabled: (enabled) => {
                if (!sh.available || sh.enabled === enabled) return;
                sh.enabled = enabled;
                loader.useSh(enabled);
                emitSh();
            },
            onChange: (listener) => {
                sh.listeners.add(listener);
                return () => sh.listeners.delete(listener);
            }
        },
        roam: {
            getState: () => roam.state,
            play: () => roam.play(),
            pause: () => roam.pause(),
            toggle: () => roam.toggle(),
            seek: (time) => roam.seek(time),
            onChange: (listener) => roam.events.on('change', () => listener())
        },
        load: {
            onProgress: (listener) => loader.events.on('progress', listener),
            onLoaded: (listener) => loader.events.on('loaded', () => listener()),
            onError: (listener) => loader.events.on('error', (error) => listener(error.message))
        }
    };
    // Language switch: remember the choice and rebuild the UI
    let loaded = false;
    loader.events.on('loaded', () => (loaded = true));
    loader.events.on('unloaded', () => (loaded = false));
    const mountUi = () =>
        createUi(root, ports, {
            t,
            mobile,
            poster: options.poster,
            fullscreenTarget: root,
            loaded,
            initialError: options.data ? undefined : t('load.missing')
        });
    ports.language = {
        get locale() {
            return locale;
        },
        setLocale(next) {
            if (next === locale) return;
            locale = next;
            t = createTranslator(locale);
            try {
                localStorage.setItem(LANGUAGE_STORAGE_KEY, locale);
            } catch {
                // Ignore
            }
            ui.destroy();
            ui = mountUi();
        }
    };
    let ui = mountUi();

    let openGeneration = 0;
    const open = async (data: string, settingsUrl?: string): Promise<void> => {
        const generation = ++openGeneration;
        const model = await loader.load(data, { settings: settingsUrl });
        if (generation !== openGeneration) return;
        // Autoplay after loading:
        // if settings.json has animations and startMode is animTrack, play the first one; otherwise orbit around an object, or fly a figure-eight through a space
        const { settings } = model;
        const origin = camera.origin;
        const track =
            settings && settings.animTracks.length > 0 && settings.startMode === 'animTrack'
                ? settings.animTracks[0]
                : origin
                  ? createDefaultTrack(orbitStart(origin), origin.target, engine.camera.fov, camera.isObjectExperience)
                  : null;
        roam.setTrack(track);
        roam.play();
    };

    engine.start();
    if (options.data) {
        open(options.data, options.settings).catch(() => {
            // The error is already shown via the error event
        });
    }

    return {
        engine,
        loader,
        camera,
        quality,
        roam,
        open,
        destroy() {
            openGeneration++;
            ui.destroy();
            roam.dispose();
            nav.dispose();
            pointerLock.dispose();
            camera.dispose();
            quality.dispose();
            loader.unload();
            engine.dispose();
            root.remove();
        }
    };
}
