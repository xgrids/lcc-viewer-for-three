import type { CameraPort, CollisionPort, RoamPort } from './ports';

export interface HotkeyActions {
    camera: CameraPort;
    collision: CollisionPort;
    roam: RoamPort;
    /** Mobile: WASD does not toggle gaming controls */
    mobile?: boolean;
    /** H: toggle the controls panel; Shift+H: open the global hotkeys */
    toggleControls(global: boolean): void;
    /** Esc closes panels first; returns true if one was closed */
    closePanels(): boolean;
}

/**
 * Global hotkeys:
 * 1 pivot / 2 first-person / 3 toggle walk / G gaming controls / V show collision / F frame the scene / R reset / H controls panel / Esc exit or cancel.
 * Returns a function that removes the listener.
 */
export function installHotkeys(actions: HotkeyActions): () => void {
    const { camera, collision, roam } = actions;
    const onKeyDown = (e: KeyboardEvent) => {
        if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
        const target = e.target;
        if (target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;

        switch (e.code) {
            case 'Digit1':
                camera.setMode('pivot');
                break;
            case 'Digit2':
                camera.setMode('first-person');
                break;
            case 'Digit3':
                camera.toggleWalk();
                break;
            case 'KeyG':
                camera.setGaming(!camera.getGaming());
                break;
            case 'KeyV':
                if (collision.getState().available) collision.setEnabled(!collision.getState().enabled);
                break;
            case 'KeyF':
                camera.frameScene();
                break;
            case 'KeyR':
                camera.resetToOrigin();
                break;
            case 'Space': {
                // Space: play / pause the camera tour; in walk mode Space jumps, unless the camera is on the route
                const state = roam.getState();
                if (!state.available || (camera.getMode() === 'walk' && !state.active)) break;
                e.preventDefault();
                roam.toggle();
                break;
            }
            case 'KeyW':
            case 'KeyA':
            case 'KeyS':
            case 'KeyD':
                // On desktop, WASD switches to first-person if not already in first-person / walk, and turns on gaming controls
                if (!actions.mobile) {
                    const mode = camera.getMode();
                    if (mode !== 'walk' && mode !== 'first-person') camera.requestFirstPerson();
                    if (!camera.getGaming()) camera.setGaming(true);
                }
                break;
            case 'KeyH':
                actions.toggleControls(e.shiftKey);
                break;
            case 'Escape':
                // Esc: ignore the press that just released pointer lock; otherwise close panels, stop auto-navigation, and leave walk mode when gaming controls are off.
                // Esc does not turn gaming controls off; that is done in settings
                if (camera.recentlyExitedCapture?.()) break;
                if (actions.closePanels()) break;
                camera.cancelNavigation();
                if (camera.getMode() === 'walk' && !camera.getGaming()) camera.toggleWalk();
                break;
        }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
}
