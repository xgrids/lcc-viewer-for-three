import * as THREE from 'three';
import { slideAndPush } from '../../CollisionProbe';
import { WORLD_UP, type ControlEnv } from '../types';
import { FreeLookControl } from './FreeLookControl';
import { GestureInput } from './pivot/GestureInput';
import { speedForSceneSize } from './pivot/twoFinger';
import type { MoveInput } from './lookMath';

/** Movement tuning constants */
/** Default movement speed (m/s), used when there is no model bounding box */
const SPEED = 2.5;
/** Desktop speed per step and the allowed step range */
const PC_KEY_SPEED_PER_STEP = 0.25;
const SPEED_RANGE_PC: [number, number] = [1, 100];
/** Shift speed-up multiplier: 3 on desktop, 2 on mobile */
const SHIFT_PC = 3;
const SHIFT_MOBILE = 2;
/** Ctrl slow-down multiplier */
const SLOW = 0.25;
/** Collision sphere radius (m) */
const BODY_RADIUS = 0.25;
/** Max length of one physics sub-step under collision (m): 0.35 × collision radius, so thin walls are not skipped */
const MAX_STEP = BODY_RADIUS * 0.35;
/** Physics sub-steps per frame at 60 fps. Small sub-steps cancel out the push-out against walls within one frame, so the view does not jitter */
const PHYSICS_STEPS = 5;
/** Frame time is averaged over the last few frames */
const DT_HISTORY = 9;
/** Two-finger pinch converted to wheel amount: wheel += (finger distance ratio - 1) × 5 */
const PINCH_WHEEL_COEFF = 5;

/** Click-to-fly parameters */
/** Radius around the target that must stay in view when stopping (m) */
const STOP_VIEW_RADIUS = 0.75;
const MIN_STOP_DIST = 0.75;
const MAX_STOP_DIST = 4.0;
/** Considered arrived when closer than this to the stop point (m) */
const ARRIVAL_EPSILON = 0.03;
/** Slow down when approaching: speed never exceeds "remaining distance × this value" */
const ARRIVAL_RATE = 1.75;
/** Approaching slower than 0.25 m/s for 0.5 s counts as blocked */
const BLOCKED_SPEED = 0.25;
const BLOCKED_DURATION = 0.5;

/** How far in front of the target click-to-fly stops: keeps 0.75 m around the target in view, clamped to 0.75–4 m. */
export function flyStopDistance(fovDeg: number): number {
    const halfFov = THREE.MathUtils.degToRad(fovDeg) / 2;
    return THREE.MathUtils.clamp(STOP_VIEW_RADIUS / Math.tan(halfFov), MIN_STOP_DIST, MAX_STOP_DIST);
}

/**
 * First-person (fly) mode: mouse look and keyboard movement, plus click-to-fly.
 * - W/S move forward/back along the view direction; when W/S are not pressed, A/D strafe left/right (diagonal movement is not supported)
 * - Q/E move down/up, Shift speeds up, Ctrl slows down
 * - Wheel moves forward/back along the view direction; right-drag pans
 * - Two-finger pinch on mobile moves forward/back along the view direction: spread to move forward, pinch in to move back; converted to a wheel amount and handled by the wheel movement
 * - Clicking the model turns toward it and flies to a spot in front of it (navigateTo)
 * - When the model has collision data, walls block movement (the camera slides along them)
 */
export class FirstPersonControl extends FreeLookControl {
    readonly mode = 'first-person' as const;
    /** Look rotation speed */
    protected readonly lookSpeed = 0.8;
    protected readonly lookStyle = 'inertia' as const;

    /** Base movement speed (m/s), set from the model size, see onModelChange */
    private speed = SPEED;
    private wheelDelta = 0;
    private panX = 0;
    private panY = 0;

    private readonly right = new THREE.Vector3();
    private readonly delta = new THREE.Vector3();
    private readonly step = new THREE.Vector3();
    private readonly probeCenter = new THREE.Vector3();
    private readonly navDir = new THREE.Vector3();
    private readonly dtHistory: number[] = [];
    /** Two-finger gesture on mobile; only pinch (scale) is used */
    private readonly gesture = new GestureInput();

    constructor(env: ControlEnv) {
        super(env);
        this.gesture.enablePan = false;
    }

    override enable(): void {
        super.enable();
        this.env.domElement.addEventListener('wheel', this.onWheel, { passive: false });
        if (this.env.mobile) this.gesture.attach(this.env.domElement);
    }

    override disable(): void {
        this.env.domElement.removeEventListener('wheel', this.onWheel);
        this.gesture.detach();
        this.wheelDelta = 0;
        this.panX = 0;
        this.panY = 0;
        super.disable();
    }

    /**
     * Sets the speed from the model bounding box:
     * - Mobile: speed = speed interpolated from the diagonal length
     * - Desktop: step = round(speed / 0.25) clamped to 1–100, speed = step × 0.25
     */
    onModelChange(bounds: THREE.Box3 | null): void {
        if (!bounds) {
            this.speed = SPEED;
            return;
        }
        const speed = speedForSceneSize(bounds.getSize(new THREE.Vector3()).length());
        if (this.env.mobile) {
            this.speed = speed;
        } else {
            const ratio = THREE.MathUtils.clamp(Math.round(speed / PC_KEY_SPEED_PER_STEP), SPEED_RANGE_PC[0], SPEED_RANGE_PC[1]);
            this.speed = ratio * PC_KEY_SPEED_PER_STEP;
        }
    }

    protected override pan(dx: number, dy: number): void {
        this.panX -= dx;
        this.panY += dy;
    }

    protected override touchGestureActive(): boolean {
        return this.gesture.active;
    }

    protected move(dt: number, input: MoveInput): void {
        const { camera } = this.env;
        let speed = this.speed;
        if (input.fast) speed *= this.env.mobile ? SHIFT_MOBILE : SHIFT_PC;
        else if (input.slow) speed *= SLOW;
        camera.getWorldDirection(this.dir);
        this.right.crossVectors(this.dir, WORLD_UP).normalize();

        const delta = this.delta.set(0, 0, 0);
        if (input.forward) {
            delta.addScaledVector(this.dir, input.forward * speed * dt);
        } else if (input.right) {
            delta.addScaledVector(this.right, input.right * speed * dt);
        } else if (this.panX) {
            // Horizontal right-drag pan uses the speed without the Shift multiplier
            delta.addScaledVector(this.right, this.panX * this.speed * dt);
        }

        if (input.up) {
            delta.addScaledVector(WORLD_UP, input.up * speed * dt);
        } else if (this.panY) {
            delta.addScaledVector(WORLD_UP, this.panY * speed * dt);
        }

        // Two-finger pinch: spread to move forward, pinch in to move back, using the same movement as the wheel
        const { scaleDelta } = this.gesture.consume();
        if (scaleDelta !== 1) this.wheelDelta += (scaleDelta - 1) * PINCH_WHEEL_COEFF;

        // Wheel: one notch moves forward about 0.25 m
        const wheel = Math.abs(this.wheelDelta);
        if (wheel > 1e-5) {
            this.cancelNavigation();
            let t = Math.pow(0.95, wheel * dt) * speed * 0.2 * Math.min(1, wheel / 2);
            if (this.wheelDelta < 0) t = -t;
            delta.addScaledVector(this.dir, t);
        }

        this.wheelDelta = 0;
        this.panX = 0;
        this.panY = 0;

        if (this.nav) this.addNavStep(dt, delta);
        if (delta.lengthSq() > 0) this.applyDelta(delta, dt);
    }

    /** Click-to-fly: move toward the target, slowing down as it gets closer, and stop flyStopDistance in front of it. */
    private addNavStep(dt: number, delta: THREE.Vector3): void {
        const nav = this.nav!;
        const camera = this.env.camera;
        this.navDir.copy(nav.target).sub(camera.position);
        const distance = this.navDir.length();
        const remaining = distance - flyStopDistance(camera.fov);
        if (remaining <= ARRIVAL_EPSILON) {
            this.cancelNavigation();
            return;
        }
        const speed = Math.min(this.speed * nav.speedMul, remaining * ARRIVAL_RATE);
        // Near arrival the speed is low anyway and must not be treated as blocked: only check when the requested speed is high enough
        if (speed >= BLOCKED_SPEED) {
            if (this.trackProgress(distance, dt, BLOCKED_SPEED, BLOCKED_DURATION)) {
                this.cancelNavigation();
                return;
            }
        } else {
            nav.blockedTime = 0;
            nav.prevDist = distance;
        }
        delta.addScaledVector(this.navDir.normalize(), Math.min(speed * dt, remaining));
    }

    /**
     * With collision data, moves in physics sub-steps and slides along walls; without it, moves directly.
     * Sub-steps = ceil(average frame time × 5 / 0.016), each step's displacement is clamped to MAX_STEP, and each step does one "slide along surface + push out".
     */
    private applyDelta(delta: THREE.Vector3, dt: number): void {
        const { camera, collision } = this.env;
        if (!collision) {
            camera.position.add(delta);
            return;
        }
        this.dtHistory.push(dt);
        if (this.dtHistory.length > DT_HISTORY) this.dtHistory.shift();
        const avg = this.dtHistory.reduce((a, b) => a + b, 0) / this.dtHistory.length;
        const steps = Math.max(1, Math.ceil((avg * PHYSICS_STEPS) / 0.016));
        for (let i = 0; i < steps; i++) {
            this.step.copy(delta).divideScalar(steps);
            const len = this.step.length();
            if (len > MAX_STEP) this.step.multiplyScalar(MAX_STEP / len);
            this.probeCenter.copy(camera.position).add(this.step);
            slideAndPush(this.step, collision.pushOutSphere(this.probeCenter, BODY_RADIUS));
            camera.position.add(this.step);
        }
    }

    private onWheel = (e: WheelEvent) => {
        e.preventDefault();
        // Each wheel event counts as ±1; scrolling down moves back
        this.wheelDelta += e.deltaY > 0 ? -1 : 1;
    };
}
