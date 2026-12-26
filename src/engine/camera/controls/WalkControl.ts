import * as THREE from 'three';
import { WORLD_UP } from '../types';
import { FreeLookControl } from './FreeLookControl';
import type { MoveInput } from './lookMath';

/**
 * Walk-mode constants and physics: the character is a capsule with its bottom at feet, falls under gravity,
 * is pushed out of colliders, and the camera sits at eye height.
 */
/** Camera height above the feet (m). The character capsule is 1.65 m tall; eyes are at 1.5 m */
const EYE_HEIGHT = 1.5;
/** Capsule radius and height (m) */
const CAPSULE_RADIUS = 0.25;
const CAPSULE_HEIGHT = 1.65;
/** Gravity (m/s²) */
const GRAVITY = -9.8;
/** Physics sub-steps per frame at 60 fps, and the sub-step cap */
const PHYSICS_STEPS = 5;
const MAX_PHYSICS_STEPS = 8;
/** Frame time is averaged over the last 10 frames; frames whose average exceeds 0.2 s are skipped (to avoid passing through walls in one step) */
const DT_HISTORY = 10;
const MAX_FRAME_DT = 0.2;
/** Only fall when there is a collision surface within this distance below the feet (m) */
const GROUND_PROBE_DISTANCE = 200;
/** Automatic step-up: raise by 0.25 m and move forward 0.15 m to check for free space above */
const STEP_HEIGHT = 0.25;
const STEP_FORWARD_PROBE = 0.15;
const STEP_MIN_NORMAL_Z = 0.2;
const STEP_MAX_NORMAL_Z = 0.9;
/** Camera height smoothing: rate (1/s); height differences over 0.5 m (falls, teleports) are followed immediately */
const EYE_SMOOTH_RATE = 20;
const EYE_SMOOTH_MAX_STEP = 0.5;
/** Finding the ground when entering walk mode: up to 1000 m down, upward in 0.25 m steps up to 2 m; a capsule stuck in a wall is moved at most 3 radii */
const ENTRY_FLOOR_DIST = 1000;
const ENTRY_RISE_REACH = 2;
const ENTRY_RISE_STEP = 0.25;
const UNCLIP_REACH_RADII = 3;
/** After the ground is found, the capsule bottom is lifted this high before checking whether it fits; checking flush with the ground always hits the ground */
const HOVER_HEIGHT = 0.2;
/** When the surface directly below cannot be stood on, search at most this many more surfaces downward; step this far past a surface when going through it (m) */
const MAX_FLOORS_BELOW = 8;
const FLOOR_STEP_THROUGH = 0.05;
/** While on the ground, save the foothold every 3 s and return to it after falling */
const GROUND_SAVE_MS = 3000;

/** Walking speed (m/s): 2.5 on desktop, 1.5 on mobile */
const WALK_SPEED_PC = 2.5;
const WALK_SPEED_MOBILE = 1.5;
/** Running speed with Shift held (m/s); 4 is kept because it felt right in testing */
const RUN_SPEED = 4;
/** Ctrl slow-walk multiplier */
const SLOW = 0.5;
/** Initial jump velocity (m/s) */
const JUMP_SPEED = 3.9;

/** Click-to-walk parameters */
const ARRIVAL_DIST = 0.5;
const BLOCKED_SPEED = 0.6;
const BLOCKED_DURATION = 0.2;

const DOWN = Object.freeze(new THREE.Vector3(0, 0, -1)) as THREE.Vector3;
const UP = Object.freeze(new THREE.Vector3(0, 0, 1)) as THREE.Vector3;

/**
 * Walk mode: stays on the ground, has gravity, and is blocked by colliders. Looking uses the follow feel,
 * movement and collision run in physics sub-steps; also supports click-to-walk and Space to jump.
 *
 * On entry, keeps the horizontal position and heading and drops onto the ground directly below.
 * CameraService does not allow models without collision data to enter this mode.
 */
export class WalkControl extends FreeLookControl {
    readonly mode = 'walk' as const;
    /** Look rotation speed: 2.5 on desktop, 4 on mobile */
    protected get lookSpeed(): number {
        return this.env.mobile ? 4 : 2.5;
    }
    protected readonly lookStyle = 'follow' as const;

    /** Character feet position */
    private readonly feet = new THREE.Vector3();
    private readonly velocity = new THREE.Vector3();
    private onGround = false;
    /** Smoothed camera height; undefined means use the character height directly */
    private smoothEyeZ: number | undefined;
    private readonly dtHistory: number[] = [];

    /** Position and heading when walk mode was entered; going back to origin returns here */
    private entryPose: { feet: THREE.Vector3; yaw: number; pitch: number } | null = null;
    /** Currently entering (enable); distinguishes "switching in" from "back to origin" */
    private entering = false;

    /** Fall protection: last position and heading on the ground */
    private saved: { feet: THREE.Vector3; yaw: number } | null = null;
    private savedAt = 0;

    /** Checked once per frame and reused by all sub-steps: is there ground ahead / free space above the step */
    private frameMoveAllowed: boolean | undefined;
    private frameStepFree: boolean | undefined;

    private readonly moveDelta = new THREE.Vector3();
    private readonly push = new THREE.Vector3();
    private readonly capStart = new THREE.Vector3();
    private readonly capEnd = new THREE.Vector3();
    private readonly center = new THREE.Vector3();
    private readonly tmp = new THREE.Vector3();
    private readonly tmp2 = new THREE.Vector3();

    override enable(): void {
        this.entering = true;
        super.enable();
        this.entering = false;
    }

    onModelChange(): void {
        this.entryPose = null;
        this.saved = null;
    }

    /**
     * Entering walk mode:
     * - Switching in (onEnter): keep the current horizontal position and heading and drop onto the ground directly below (if none, look for ground within 2 m overhead);
     *   if there is none either, stay in place. Remember this spot and return to it when going back to origin
     * - Back to origin (resetToSpawn): return to where walk mode was entered
     */
    override restoreFromCamera(): void {
        super.restoreFromCamera();
        this.velocity.set(0, 0, 0);
        this.onGround = false;
        this.smoothEyeZ = undefined;
        this.dtHistory.length = 0;
        this.saved = null;

        if (!this.entering && this.entryPose) {
            this.feet.copy(this.entryPose.feet);
            this.yaw = this.entryPose.yaw;
            this.pitch = this.entryPose.pitch;
        } else {
            this.feet.copy(this.env.camera.position).addScaledVector(WORLD_UP, -EYE_HEIGHT);
            this.standOnFloor();
            this.entryPose = { feet: this.feet.clone(), yaw: this.yaw, pitch: this.pitch };
        }
        this.placeCamera();
        this.applyOrientation();
    }

    /**
     * Stands on the ground: first look for ground within 1000 m directly below the camera;
     * if none, step up 0.25 m at a time, up to 2 m, to find ground the camera has sunk into. Ground the capsule does not fit on does not count.
     * There are two refinements, see the comments below.
     */
    private standOnFloor(): boolean {
        const eye = this.env.camera.position;
        // Refinement 1: when the first surface directly below (e.g. a tabletop or something under the table) cannot be stood on, keep searching downward for the next surface
        // instead of searching upward right away; otherwise a pivot camera above a table would end up on the roof
        let fromZ = eye.z;
        for (let i = 0; i < MAX_FLOORS_BELOW; i++) {
            const hitZ = this.tryStandFrom(fromZ, ENTRY_FLOOR_DIST - (eye.z - fromZ));
            if (hitZ === true) return true;
            if (hitZ === null) break;
            fromZ = hitZ - FLOOR_STEP_THROUGH;
        }
        // Refinement 2: searching upward (when the camera has sunk into the ground) must not go through the ceiling overhead
        const ceiling = this.distanceAbove(eye);
        const reach = Math.min(ENTRY_RISE_REACH, ceiling - FLOOR_STEP_THROUGH);
        for (let rise = ENTRY_RISE_STEP; rise <= reach + 1e-6; rise += ENTRY_RISE_STEP) {
            if (this.tryStandFrom(eye.z + rise, rise) === true) return true;
        }
        return false;
    }

    /** Distance to the surface above the camera (upward ray); Infinity if none */
    private distanceAbove(eye: THREE.Vector3): number {
        const raycast = this.env.collision?.raycast;
        if (!raycast) return Infinity;
        const hit = raycast.call(this.env.collision, eye, UP, ENTRY_RISE_REACH + 1);
        return hit ? hit.z - eye.z : Infinity;
    }

    /**
     * Casts a ray down from fromZ and stands on the hit ground only if the capsule fits there.
     * Returns true if standing succeeded; the surface height if something was hit but the capsule does not fit; null if nothing was hit.
     */
    private tryStandFrom(fromZ: number, maxDist: number): true | number | null {
        const raycast = this.env.collision?.raycast;
        if (!raycast || maxDist <= 0) return null;
        const eye = this.env.camera.position;
        const hit = raycast.call(this.env.collision, this.tmp.set(eye.x, eye.y, fromZ), DOWN, maxDist);
        if (!hit) return null;
        // The ray starts inside a collider: this does not count as ground
        if (hit.z >= fromZ - 1e-6) return hit.z;
        const feet = this.tmp2.set(eye.x, eye.y, hit.z + HOVER_HEIGHT);
        if (!this.fit(feet)) return hit.z;
        this.feet.copy(feet);
        return true;
    }

    /** When the capsule is stuck in a wall, moves it out by the push-out amount; it fits only if the push-out is at most 3 radii and it no longer collides after moving */
    private fit(feet: THREE.Vector3): boolean {
        const collision = this.env.collision;
        if (!collision) return true;
        this.capsule(feet, this.capStart, this.capEnd);
        const push = collision.pushOutCapsule(this.capStart, this.capEnd, CAPSULE_RADIUS);
        if (!push) return true;
        const reach = CAPSULE_RADIUS * UNCLIP_REACH_RADII;
        if (push.lengthSq() > reach * reach) return false;
        const moved = this.center.copy(feet).add(push);
        this.capsule(moved, this.capStart, this.capEnd);
        if (collision.hitsCapsule?.(this.capStart, this.capEnd, CAPSULE_RADIUS)) return false;
        feet.copy(moved);
        return true;
    }

    /** During auto-walk only turn horizontally and keep the view level */
    protected override navLookPitch(): number {
        return this.pitch;
    }

    protected move(dt: number, input: MoveInput): void {
        this.dtHistory.push(dt);
        if (this.dtHistory.length > DT_HISTORY) this.dtHistory.shift();
        const avg = this.dtHistory.reduce((a, b) => a + b, 0) / this.dtHistory.length;
        if (!(avg > 0) || avg > MAX_FRAME_DT) return;

        this.guardFall();

        // Space to jump (only when on the ground)
        if (input.jump && this.onGround) {
            this.velocity.z = JUMP_SPEED;
            this.onGround = false;
        }

        const steps = Math.min(Math.ceil((avg * PHYSICS_STEPS) / 0.016), MAX_PHYSICS_STEPS);
        this.frameMoveAllowed = undefined;
        this.frameStepFree = undefined;
        for (let i = 0; i < steps; i++) this.physicsStep(avg / steps, input);
        this.smoothEyeHeight(avg);
        this.placeCamera();
    }

    /** One physics sub-step: move → gravity → collision push-out. */
    private physicsStep(h: number, input: MoveInput): void {
        const collision = this.env.collision;
        const move = this.moveDelta.set(0, 0, 0);
        if (input.forward || input.right) {
            let speed = input.fast ? RUN_SPEED : this.walkSpeed;
            if (!input.fast && input.slow) speed *= SLOW;
            move.set(Math.cos(this.yaw), Math.sin(this.yaw), 0).multiplyScalar(input.forward * speed * h);
            move.x += Math.sin(this.yaw) * input.right * speed * h;
            move.y -= Math.cos(this.yaw) * input.right * speed * h;
        } else if (this.nav) {
            this.addNavStep(h, move);
        }

        // Do not move if there is no ground where the next step lands (a hole)
        if (collision && move.lengthSq() > 1e-10) {
            if (this.frameMoveAllowed === undefined) this.frameMoveAllowed = this.checkNoGoZone(move);
            if (!this.frameMoveAllowed) move.set(0, 0, 0);
        }
        this.feet.add(move);
        if (!collision) return;

        // Gravity
        if (this.onGround) this.velocity.z = h * GRAVITY;
        else if (!this.hasGroundBelow()) this.velocity.set(0, 0, 0);
        else this.velocity.z += h * GRAVITY;
        this.feet.addScaledVector(this.velocity, h);

        const wasOnGround = this.onGround;

        // Collision: the SDK pushes the capsule out of colliders, and the push-out is added directly to the character
        this.capsule(this.feet, this.capStart, this.capEnd);
        const push = collision.pushOutCapsule(this.capStart, this.capEnd, CAPSULE_RADIUS);
        this.push.set(push?.x ?? 0, push?.y ?? 0, push?.z ?? 0);
        // Automatic step-up: when pushed back by a step edge and there is space above the step, turn the push-out into an upward lift
        if (this.isBlockedByStep(this.push, move, wasOnGround) && this.canStepUp(move)) {
            const len = this.push.length();
            const normalZ = this.push.z / len;
            this.push.set(0, 0, len / Math.max(normalZ, STEP_MIN_NORMAL_Z));
        }
        // A mostly upward push means standing on the ground
        this.onGround = this.push.z > Math.abs(h * this.velocity.z * 0.25);
        this.feet.add(this.push);
        if (!this.onGround) {
            const n = this.tmp.copy(this.push).normalize();
            this.velocity.addScaledVector(n, -n.dot(this.velocity));
        } else {
            this.velocity.set(0, 0, 0);
        }
    }

    private get walkSpeed(): number {
        return this.env.mobile ? WALK_SPEED_MOBILE : WALK_SPEED_PC;
    }

    /** Click-to-walk: walk horizontally toward the target and stop on arrival or when blocked. */
    private addNavStep(h: number, out: THREE.Vector3): void {
        const nav = this.nav!;
        const dx = nav.target.x - this.feet.x;
        const dy = nav.target.y - this.feet.y;
        const distance = Math.hypot(dx, dy);
        if (distance < ARRIVAL_DIST || this.trackProgress(distance, h, BLOCKED_SPEED, BLOCKED_DURATION)) {
            this.cancelNavigation();
            return;
        }
        const step = Math.min(this.walkSpeed * nav.speedMul * h, distance);
        out.set((dx / distance) * step, (dy / distance) * step, 0);
    }

    /** Capsule end points (world space): from r above the feet to height - r */
    private capsule(feet: THREE.Vector3, start: THREE.Vector3, end: THREE.Vector3): void {
        start.copy(feet).addScaledVector(WORLD_UP, CAPSULE_RADIUS);
        end.copy(feet).addScaledVector(WORLD_UP, CAPSULE_HEIGHT - CAPSULE_RADIUS);
    }

    private capsuleCenter(out: THREE.Vector3): THREE.Vector3 {
        return out.copy(this.feet).addScaledVector(WORLD_UP, CAPSULE_HEIGHT / 2);
    }

    /** Whether there is ground where the next step lands: casts rays from the capsule center toward "bottom end + displacement" */
    private checkNoGoZone(move: THREE.Vector3): boolean {
        const raycast = this.env.collision?.raycast;
        if (!raycast) return true;
        const center = this.capsuleCenter(this.center);
        const start = this.tmp2.copy(this.feet).addScaledVector(WORLD_UP, CAPSULE_RADIUS);
        const distance = (CAPSULE_HEIGHT - CAPSULE_RADIUS) * 2;
        const dir = this.tmp.copy(start).add(move).sub(center).normalize();
        if (raycast.call(this.env.collision, center, dir, distance)) return true;
        dir.copy(start).addScaledVector(move, 5).sub(center).normalize();
        return !!raycast.call(this.env.collision, center, dir, distance);
    }

    /** Whether a loaded collision surface exists below the feet: collision data is downloaded asynchronously in chunks, so do not fall until it arrives */
    private hasGroundBelow(): boolean {
        const raycast = this.env.collision?.raycast;
        if (!raycast) return true;
        return !!raycast.call(this.env.collision, this.capsuleCenter(this.center), DOWN, GROUND_PROBE_DISTANCE);
    }

    /** Walking forward on the ground and pushed back (slightly upward) by a step edge */
    private isBlockedByStep(push: THREE.Vector3, move: THREE.Vector3, wasOnGround: boolean): boolean {
        if (!wasOnGround && !this.onGround) return false;
        const moveLenSq = move.x * move.x + move.y * move.y;
        const pushLen = push.length();
        if (moveLenSq < 1e-10 || pushLen < 1e-6) return false;
        const normalZ = push.z / pushLen;
        if (normalZ <= STEP_MIN_NORMAL_Z * 0.25 || normalZ >= STEP_MAX_NORMAL_Z) return false;
        return push.x * move.x + push.y * move.y < 0;
    }

    /** Whether there is space above the step: the capsule can step up only if it hits nothing after being raised and moved forward; checked once per frame */
    private canStepUp(move: THREE.Vector3): boolean {
        if (this.frameStepFree === undefined) {
            const hits = this.env.collision?.hitsCapsule;
            if (!hits) {
                this.frameStepFree = false;
            } else {
                const offset = this.tmp.set(move.x, move.y, 0).normalize().multiplyScalar(STEP_FORWARD_PROBE).addScaledVector(WORLD_UP, STEP_HEIGHT);
                this.capsule(this.feet, this.capStart, this.capEnd);
                this.frameStepFree = !hits.call(this.env.collision, this.capStart.add(offset), this.capEnd.add(offset), CAPSULE_RADIUS);
            }
        }
        return this.frameStepFree;
    }

    /** Fall protection: when falling too fast, return to the last foothold, or to the spawn point if there is none */
    private guardFall(): void {
        if (this.onGround) {
            const now = performance.now();
            if (now - this.savedAt > GROUND_SAVE_MS) {
                this.savedAt = now;
                this.saved = { feet: this.feet.clone(), yaw: this.yaw };
            }
            return;
        }
        if (this.velocity.z >= GRAVITY * 1.1) return;
        if (this.saved) {
            this.feet.copy(this.saved.feet);
            this.yaw = this.saved.yaw;
            this.saved = null;
        } else if (this.entryPose) {
            // No foothold: return to where walk mode was entered
            this.feet.copy(this.entryPose.feet);
            this.yaw = this.entryPose.yaw;
        }
        this.velocity.set(0, 0, 0);
        this.onGround = true;
        this.savedAt = performance.now();
        this.smoothEyeZ = undefined;
    }

    /** When climbing steps, the camera height catches up smoothly within about 0.1 s */
    private smoothEyeHeight(dt: number): void {
        const raw = this.feet.z + EYE_HEIGHT;
        let z = this.smoothEyeZ;
        if (z === undefined || Math.abs(raw - z) > EYE_SMOOTH_MAX_STEP) z = raw;
        else z += (raw - z) * (1 - Math.exp(-EYE_SMOOTH_RATE * dt));
        this.smoothEyeZ = z;
    }

    private placeCamera(): void {
        const { camera } = this.env;
        camera.position.set(this.feet.x, this.feet.y, this.smoothEyeZ ?? this.feet.z + EYE_HEIGHT);
    }
}
