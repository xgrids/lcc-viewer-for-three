import * as THREE from 'three';
import { Emitter } from '../Emitter';
import type { CameraAnimation } from '../animation/roamTrack';
import type { CollisionProbe } from '../CollisionProbe';
import type { SurfacePicker } from '../SurfacePicker';
import type { ClickModifiers, ClickTarget } from './NavInteraction';
import {
    clipPlanesFor,
    DEFAULT_FOV,
    frameBounds,
    isObjectExperience,
    isWalkableSize,
    resolveOrigin,
    type CameraOrigin,
    type InitCamera
} from './origin';
import { WORLD_UP, type CameraMode, type ControlEnv, type IControl } from './types';

export interface CameraServiceEvents extends Record<string, unknown> {
    modeChange: CameraMode;
    /** Available modes changed (new model: with or without collision data) */
    availabilityChange: readonly CameraMode[];
    originChange: CameraOrigin;
    gamingChange: boolean;
    /** Camera animation (tour) started / stopped */
    animationChange: boolean;
    /** Collision switch changed */
    collisionChange: boolean;
}

/** How long (seconds) the view slides from the old pose to the new one when switching mode / returning to origin / framing the scene */
const TRANSITION_DURATION = 1;

/** easeOut: starts fast, slows to a stop */
const easeOut = (x: number) => (1 - 2 ** (-10 * x)) / (1 - 2 ** -10);

/** Pressing these keys (movement keys) during an animation hands control back to the user */
const TAKEOVER_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export interface CameraModel {
    bounds: THREE.Box3 | null;
    initCamera: InitCamera | null;
    collision: CollisionProbe | null;
    picker: SurfacePicker | null;
}

export type ControlSet = Record<CameraMode, IControl>;

/** Pivot: the default mode when viewing an object, and before entering walk */
const DEFAULT_MODE: CameraMode = 'pivot';

/** Speed multiplier for click-to-fly / click-to-walk */
function clickSpeedMul(mode: CameraMode, mods: ClickModifiers): number {
    if (mode === 'walk') return mods.shift ? 2 : mods.ctrl ? 0.5 : 1;
    if (mode === 'first-person') return mods.shift ? 4 : mods.ctrl ? 0.25 : 1;
    return 1;
}

/**
 * Camera mode switching, return to origin, frame the scene, click navigation. Independent of the UI;
 * controls are passed in through the constructor to keep it testable.
 * Switching modes does not make the view jump: the old control hands over its rotate center first,
 * and the new control rebuilds its state from the current camera pose.
 *
 * Clicks:
 * - Pivot: single / double click moves the rotate center to the clicked point
 * - First-person: single click flies there; double click switches to pivot centered on that point
 * - Walk: single click walks there; double click runs there
 * - First-person / walk with gaming controls: clicks do nothing
 */
export class CameraService implements ClickTarget {
    readonly events = new Emitter<CameraServiceEvents>();

    private _mode: CameraMode | null = null;
    private _origin: CameraOrigin | null = null;
    private bounds: THREE.Box3 | null = null;
    private available: CameraMode[] = ['pivot', 'first-person'];
    /** Mode before entering walk; pressing walk again (or Esc) returns to it */
    private beforeWalk: CameraMode = DEFAULT_MODE;
    /** Start point is outside the bounding box: we are looking at an object */
    private objectExperience = false;
    /** The model's collision data; kept here while collision is off (env.collision is then null) */
    private modelCollision: CollisionProbe | null = null;
    private collisionEnabled = true;
    /**
     * Camera transition in progress: the control keeps updating the "true" camera as usual,
     * while the view shows an interpolation from the old pose to the true pose, catching up within 1 s.
     */
    private transition: { fromPos: THREE.Vector3; fromFocus: THREE.Vector3; timer: number } | null = null;
    /** True pose computed by the control during a transition; restored before the control updates next frame */
    private readonly truePos = new THREE.Vector3();
    private readonly trueQuat = new THREE.Quaternion();
    private hasTrue = false;
    /** Camera animation being played; the current control is disabled while it plays */
    private anim: CameraAnimation | null = null;

    constructor(
        private readonly env: ControlEnv,
        private readonly controls: ControlSet
    ) {}

    get mode(): CameraMode | null {
        return this._mode;
    }

    get origin(): CameraOrigin | null {
        return this._origin;
    }

    get gaming(): boolean {
        return this.env.gaming;
    }

    availableModes(): readonly CameraMode[] {
        return this.available;
    }

    /** Start point outside the bounding box: viewing an object, the default animation orbits it; otherwise inside a space, the default animation follows a figure 8 */
    get isObjectExperience(): boolean {
        return this.objectExperience;
    }

    /** Whether the model has collision data */
    get hasCollision(): boolean {
        return this.modelCollision !== null;
    }

    /** Whether collision is on */
    get collision(): boolean {
        return this.collisionEnabled;
    }

    /**
     * Collision switch. When off, first-person is no longer blocked by walls; walk needs collision,
     * so it becomes unavailable, and if walking we return to the previous mode.
     */
    setCollision(enabled: boolean): void {
        if (this.collisionEnabled === enabled) return;
        this.collisionEnabled = enabled;
        if (!enabled && this._mode === 'walk') this.setMode(this.beforeWalk);
        this.applyCollision();
        this.events.emit('collisionChange', enabled);
    }

    get animation(): CameraAnimation | null {
        return this.anim;
    }

    /**
     * Play a camera animation: the current control is disabled first, and the animation places the camera every frame.
     * Stops when the user presses on the view / scrolls / presses a movement key, handing control back to the
     * previous mode (from walk, back to the mode before walk).
     * The animation does not stop by itself when it ends; the camera stays on the last frame and the animation's owner decides.
     */
    playAnimation(anim: CameraAnimation): void {
        if (!this._mode) return;
        if (this.anim === anim) return;
        if (this.anim) this.endAnimation(false);
        else {
            this.cancelNavigation();
            this.controls[this._mode].disable();
        }
        this.anim = anim;
        const el = this.env.domElement;
        el.addEventListener('pointerdown', this.onTakeover);
        el.addEventListener('wheel', this.onTakeover, { passive: true });
        if (typeof window !== 'undefined') window.addEventListener('keydown', this.onTakeoverKey);
        this.applyAnimation();
        this.events.emit('animationChange', true);
    }

    /** Stop the animation and hand control back to the user. */
    stopAnimation(): void {
        if (this.anim) this.endAnimation(true);
    }

    /** New model: recompute the origin and available modes, move the camera to the origin and enter the default mode. */
    setModel(model: CameraModel): void {
        this.stopAnimation();
        const { camera } = this.env;
        const size = model.bounds ? model.bounds.getSize(new THREE.Vector3()).length() : 100;
        this.env.sceneSize = size;
        this.modelCollision = model.collision;
        this.env.collision = this.collisionEnabled ? model.collision : null;
        this.env.picker = model.picker;
        this.bounds = model.bounds;

        const clip = clipPlanesFor(size);
        camera.near = clip.near;
        camera.far = clip.far;
        // Use the spawn point's field of view if it has one, otherwise 60°
        camera.fov = model.initCamera?.fov ?? DEFAULT_FOV;
        camera.updateProjectionMatrix();

        this.available = this.walkAllowed() ? ['pivot', 'first-person', 'walk'] : ['pivot', 'first-person'];
        this.events.emit('availabilityChange', this.available);

        this._origin = resolveOrigin({ bounds: model.bounds, initCamera: model.initCamera, fov: camera.fov });
        this.env.origin = this._origin;
        this.objectExperience = isObjectExperience(model.bounds, this._origin.position);
        // Returned to when leaving walk
        this.beforeWalk = this.objectExperience ? 'pivot' : 'first-person';
        this.events.emit('originChange', this._origin);

        for (const control of Object.values(this.controls)) control.onModelChange?.(model.bounds);

        // Place the camera first, then let the control take over
        this.placeCamera(this._origin.position, this._origin.target);
        // Use the author's mode if set; otherwise pivot for an object, walk inside a walkable space, else first-person
        const wanted = model.initCamera?.mode;
        const mode = wanted && this.available.includes(wanted) ? wanted : this.defaultMode();
        this.activate(mode, this._origin.target);
    }

    private defaultMode(): CameraMode {
        if (this.objectExperience) return 'pivot';
        return this.available.includes('walk') ? 'walk' : 'first-person';
    }

    /** Switch mode. Returns false and does nothing if the mode is unavailable. */
    setMode(mode: CameraMode): boolean {
        if (!this.available.includes(mode)) return false;
        this.stopAnimation();
        if (mode === this._mode) return true;
        if (mode === 'walk' && this._mode) this.beforeWalk = this._mode;
        this.startTransition();
        this.activate(mode);
        return true;
    }

    /**
     * A movement key was pressed in pivot / camera tour:
     * enter walk if the scene is walkable, otherwise first-person.
     */
    requestFirstPerson(): boolean {
        if (this._mode === 'walk' || this._mode === 'first-person') {
            if (this.anim) this.stopAnimation();
            return true;
        }
        const walkAllowed = this.available.includes('walk');
        return this.setMode(walkAllowed ? 'walk' : 'first-person');
    }

    /** Walk toggle: when already walking, return to the previous mode. */
    toggleWalk(): boolean {
        if (this._mode === 'walk') return this.setMode(this.beforeWalk);
        return this.setMode('walk');
    }

    /** Return to origin: put the camera back at its initial pose and rebuild the current mode's state. */
    resetToOrigin(): void {
        if (!this._origin || !this._mode) return;
        this.stopAnimation();
        this.cancelNavigation();
        this.startTransition();
        this.placeCamera(this._origin.position, this._origin.target);
        this.controls[this._mode].restoreFromCamera(this._origin.target);
    }

    /** Frame the scene: switch to pivot with a view of the whole model. */
    frameScene(): void {
        if (!this.bounds || !this._mode) return;
        this.stopAnimation();
        this.cancelNavigation();
        this.startTransition();
        const pose = frameBounds(this.bounds, this.env.camera.fov);
        this.placeCamera(pose.position, pose.target);
        if (this._mode === 'pivot') this.controls.pivot.restoreFromCamera(pose.target);
        else {
            this.controls[this._mode].disable();
            this._mode = 'pivot';
            this.controls.pivot.enable(pose.target);
            this.events.emit('modeChange', 'pivot');
        }
    }

    /** Gaming controls switch. */
    setGaming(gaming: boolean): void {
        if (this.env.gaming === gaming) return;
        this.env.gaming = gaming;
        for (const control of Object.values(this.controls)) control.onGamingChange?.();
        if (gaming) this.cancelNavigation();
        this.events.emit('gamingChange', gaming);
    }

    /** Virtual joystick input (mobile). x right, y forward, -1..1; pass null on release. */
    setStick(stick: { x: number; y: number } | null): void {
        this.env.stick = stick && (stick.x !== 0 || stick.y !== 0) ? { x: stick.x, y: stick.y } : null;
    }

    cancelNavigation(): void {
        if (this._mode) this.controls[this._mode].cancelNavigation?.();
    }

    //#region Clicks (ClickTarget)
    acceptsClicks(): boolean {
        // During an animation, pressing on the view only hands control back; it is not a click
        if (!this._mode || this.anim) return false;
        return this._mode === 'pivot' || !this.env.gaming;
    }

    onClick(point: THREE.Vector3, mods: ClickModifiers): void {
        const mode = this._mode;
        if (!mode || !this.acceptsClicks()) return;
        if (mode === 'pivot') this.focusAt(point);
        else this.controls[mode].navigateTo?.(point, { speedMul: clickSpeedMul(mode, mods) });
    }

    onDoubleClick(point: THREE.Vector3): void {
        const mode = this._mode;
        if (!mode || !this.acceptsClicks()) return;
        // In walk, double click runs there; in other modes it switches to pivot looking at this point
        if (mode === 'walk') this.controls.walk.navigateTo?.(point, { speedMul: 2 });
        else this.focusAt(point);
    }
    //#endregion

    /** Switch to pivot and move the rotate center to this point. */
    focusAt(point: THREE.Vector3): void {
        if (!this._mode) return;
        this.stopAnimation();
        if (this._mode !== 'pivot') this.setMode('pivot');
        this.controls.pivot.focusOn?.(point);
    }

    update(dt: number): void {
        // During a transition the view shows the interpolated pose: restore the true pose first so the control continues from its own state
        if (this.transition && this.hasTrue) {
            this.env.camera.position.copy(this.truePos);
            this.env.camera.quaternion.copy(this.trueQuat);
        }
        if (this.anim) {
            this.anim.update(dt);
            this.applyAnimation();
        } else if (this._mode) {
            this.controls[this._mode].update(dt);
        }
        this.applyTransition(dt);
    }

    /** Start a 1 s transition from the current view pose */
    private startTransition(): void {
        const { camera } = this.env;
        const fromPos = camera.position.clone();
        const dir = camera.getWorldDirection(new THREE.Vector3());
        this.transition = { fromPos, fromFocus: fromPos.clone().addScaledVector(dir, this.focusDistance()), timer: 0 };
        this.hasTrue = false;
    }

    /** Distance from the camera to the look-at point: the distance to the rotate center in pivot, 1 m in other modes */
    private focusDistance(): number {
        const center = this._mode ? this.controls[this._mode].getRotateCenter?.() : undefined;
        const d = center ? center.distanceTo(this.env.camera.position) : 1;
        return d > 1e-3 ? d : 1;
    }

    /** Interpolate the position and the look-at point separately */
    private applyTransition(dt: number): void {
        const tr = this.transition;
        if (!tr) return;
        tr.timer = Math.min(1, tr.timer + dt / TRANSITION_DURATION);
        const { camera } = this.env;
        if (tr.timer >= 1) {
            this.transition = null;
            this.hasTrue = false;
            return;
        }
        this.truePos.copy(camera.position);
        this.trueQuat.copy(camera.quaternion);
        this.hasTrue = true;
        const toFocus = camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(this.focusDistance()).add(camera.position);
        const t = easeOut(tr.timer);
        const pos = new THREE.Vector3().lerpVectors(tr.fromPos, this.truePos, t);
        const focus = new THREE.Vector3().lerpVectors(tr.fromFocus, toFocus, t);
        this.placeCamera(pos, focus);
    }

    dispose(): void {
        if (this.anim) this.endAnimation(false);
        for (const control of Object.values(this.controls)) control.dispose();
        this.env.events.clear();
        this.events.clear();
        this._mode = null;
    }

    private activate(mode: CameraMode, rotateCenter?: THREE.Vector3): void {
        let center = rotateCenter;
        if (this._mode) {
            const prev = this.controls[this._mode];
            center = prev.getRotateCenter?.() ?? center;
            prev.disable();
        }
        this._mode = mode;
        this.controls[mode].enable(center);
        this.events.emit('modeChange', mode);
    }

    /** Whether walk is allowed: collision is present and the ground is large enough */
    private walkAllowed(): boolean {
        return !!this.env.collision && isWalkableSize(this.bounds);
    }

    private applyCollision(): void {
        this.env.collision = this.collisionEnabled ? this.modelCollision : null;
        this.available = this.walkAllowed() ? ['pivot', 'first-person', 'walk'] : ['pivot', 'first-person'];
        this.events.emit('availabilityChange', this.available);
    }

    private applyAnimation(): void {
        const anim = this.anim!;
        this.placeCamera(anim.position, anim.target);
        // Field of view follows the animation
        const { camera } = this.env;
        if (Number.isFinite(anim.fov) && anim.fov > 0 && Math.abs(camera.fov - anim.fov) > 1e-3) {
            camera.fov = anim.fov;
            camera.updateProjectionMatrix();
        }
    }

    /** resume: hand back to the control (from walk, the mode before walk); false means the next animation is about to play or we are disposing */
    private endAnimation(resume: boolean): void {
        this.anim = null;
        const el = this.env.domElement;
        el.removeEventListener('pointerdown', this.onTakeover);
        el.removeEventListener('wheel', this.onTakeover);
        if (typeof window !== 'undefined') window.removeEventListener('keydown', this.onTakeoverKey);
        if (!resume || !this._mode) return;
        this.startTransition();
        // After the animation is interrupted, return to the previous mode (walk drops back to the ground)
        this.controls[this._mode].enable();
        this.events.emit('animationChange', false);
        this.events.emit('modeChange', this._mode);
    }

    private onTakeover = () => this.stopAnimation();

    private onTakeoverKey = (e: KeyboardEvent) => {
        if (TAKEOVER_KEYS.has(e.code) && !e.ctrlKey && !e.metaKey && !e.altKey) this.stopAnimation();
    };

    private placeCamera(position: THREE.Vector3, target: THREE.Vector3): void {
        const { camera } = this.env;
        camera.up.copy(WORLD_UP);
        camera.position.copy(position);
        camera.lookAt(target);
    }
}
