import { Disposer, part } from './dom';
import type { CameraPort } from './ports';

/** Joystick travel from center to edge, as a fraction of its size: pushing this far is full speed */
const MAX_TRAVEL = 0.5;
/** Very light pushes do nothing, so resting a finger on it does not start moving */
const DEAD_ZONE = 0.12;

/** Convert the finger offset from the center (pixels) to joystick values in -1..1. Positive y is up (forward). */
export function stickFromOffset(dx: number, dy: number, size: number): { x: number; y: number; knobX: number; knobY: number } {
    const travel = Math.max(size * MAX_TRAVEL, 1);
    const length = Math.hypot(dx, dy);
    const scale = length > travel ? travel / length : 1;
    const knobX = dx * scale;
    const knobY = dy * scale;
    const magnitude = Math.min(length / travel, 1);
    if (magnitude < DEAD_ZONE) return { x: 0, y: 0, knobX, knobY };
    return { x: knobX / travel, y: -knobY / travel, knobX, knobY };
}

/**
 * Mobile virtual joystick: with gaming controls on, shown at the bottom left in first-person and walk mode; push it to move.
 * Returns a cleanup function.
 */
export function initJoystick(root: HTMLElement, camera: CameraPort, enabled: boolean): () => void {
    const base = part(root, 'joystick');
    const knob = part(root, 'joystickKnob');
    if (!enabled) return () => {};

    const d = new Disposer();
    let pointerId: number | null = null;

    const release = () => {
        pointerId = null;
        knob.style.transform = '';
        base.classList.remove('lv-joystick--active');
        camera.setStick(null);
    };

    const update = (e: PointerEvent) => {
        const rect = base.getBoundingClientRect();
        const s = stickFromOffset(e.clientX - (rect.left + rect.width / 2), e.clientY - (rect.top + rect.height / 2), rect.width);
        knob.style.transform = `translate(${s.knobX}px, ${s.knobY}px)`;
        camera.setStick({ x: s.x, y: s.y });
    };

    d.listen(base, 'pointerdown', (e) => {
        if (pointerId !== null) return;
        e.preventDefault();
        e.stopPropagation();
        pointerId = e.pointerId;
        base.setPointerCapture(e.pointerId);
        base.classList.add('lv-joystick--active');
        update(e);
    });
    d.listen(base, 'pointermove', (e) => {
        if (e.pointerId === pointerId) update(e);
    });
    d.listen(base, 'pointerup', (e) => {
        if (e.pointerId === pointerId) release();
    });
    d.listen(base, 'pointercancel', (e) => {
        if (e.pointerId === pointerId) release();
    });

    const sync = () => {
        const mode = camera.getMode();
        const visible = camera.getGaming() && (mode === 'first-person' || mode === 'walk');
        if (!visible && pointerId !== null) release();
        base.hidden = !visible;
    };
    sync();
    d.add(camera.onChange(sync));
    d.add(release);
    return () => d.dispose();
}
