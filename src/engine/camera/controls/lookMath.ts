import * as THREE from 'three';

/** Pitch limit of 85° (dot(up) <= cos 5°), which also keeps lookAt from degenerating. */
export const PITCH_LIMIT = THREE.MathUtils.degToRad(85);

/** Direction from yaw (around Z) and pitch in a Z-up world. yaw=0 faces +X, pitch>0 looks up. */
export function directionFromAngles(yaw: number, pitch: number, out = new THREE.Vector3()): THREE.Vector3 {
    const c = Math.cos(pitch);
    return out.set(c * Math.cos(yaw), c * Math.sin(yaw), Math.sin(pitch));
}

export function anglesFromDirection(dir: THREE.Vector3): { yaw: number; pitch: number } {
    const d = dir.clone().normalize();
    return { yaw: Math.atan2(d.y, d.x), pitch: THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(d.z, -1, 1)), -PITCH_LIMIT, PITCH_LIMIT) };
}

/** Wraps an angle difference to (-π, π] so turning takes the short way. */
export function shortestAngle(angle: number): number {
    const a = (((angle + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    return a - Math.PI;
}

export interface MoveInput {
    /** -1 back, 1 forward; a continuous value in -1..1 with the joystick */
    forward: number;
    /** -1 left, 1 right */
    right: number;
    /** -1 down, 1 up (first-person only) */
    up: number;
    /** Shift: speed up / run */
    fast: boolean;
    /** Ctrl: slow down */
    slow: boolean;
    /** Space: jump (walk + gaming controls) */
    jump: boolean;
}

/** Virtual joystick input: x positive to the right, y positive forward, both in -1..1. */
export interface StickInput {
    x: number;
    y: number;
}

const KEY_GROUPS: Record<'forward' | 'back' | 'left' | 'right' | 'up' | 'down', string[]> = {
    forward: ['KeyW', 'ArrowUp'],
    back: ['KeyS', 'ArrowDown'],
    left: ['KeyA', 'ArrowLeft'],
    right: ['KeyD', 'ArrowRight'],
    up: ['KeyE'],
    down: ['KeyQ']
};

/** Converts pressed keys (KeyboardEvent.code) into movement intent. */
export function readMoveInput(keys: ReadonlySet<string>): MoveInput {
    const any = (codes: string[]) => codes.some((c) => keys.has(c));
    return {
        forward: (any(KEY_GROUPS.forward) ? 1 : 0) - (any(KEY_GROUPS.back) ? 1 : 0),
        right: (any(KEY_GROUPS.right) ? 1 : 0) - (any(KEY_GROUPS.left) ? 1 : 0),
        up: (any(KEY_GROUPS.up) ? 1 : 0) - (any(KEY_GROUPS.down) ? 1 : 0),
        fast: keys.has('ShiftLeft') || keys.has('ShiftRight'),
        slow: keys.has('ControlLeft') || keys.has('ControlRight'),
        jump: keys.has('Space')
    };
}

/** Whether there is any movement intent (keyboard or joystick). */
export function hasMoveIntent(input: MoveInput): boolean {
    return input.forward !== 0 || input.right !== 0 || input.up !== 0;
}

/** Merges keyboard and joystick: keyboard wins, the joystick is used when no key is pressed. */
export function mergeStick(input: MoveInput, stick: StickInput | null): MoveInput {
    if (!stick || (input.forward === 0 && input.right === 0 && stick.x === 0 && stick.y === 0)) return input;
    return {
        ...input,
        forward: input.forward || stick.y,
        right: input.right || stick.x
    };
}
