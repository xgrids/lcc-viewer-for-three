import { Disposer } from './dom';
import type { CameraPort, RoamPort } from './ports';

/** Idle time before the buttons dim (ms) */
const IDLE_MS = 3000;
/** Time after dimming before the buttons hide (ms) */
const DIM_MS = 2500;

export interface AutoHideOptions {
    /** Button layer to fade out */
    chrome: HTMLElement;
    camera: CameraPort;
    /** While a camera tour plays the camera is in animation mode, which does not count as pointer lock */
    roam: RoamPort;
    mobile: boolean;
    /** Do not hide while a panel is open */
    anyPanelOpen(): boolean;
    /** Close panels when hiding */
    closePanels(): void;
}

/**
 * Auto-hiding buttons, ported from open-source code (license in THIRD-PARTY-NOTICES.md):
 * - After 3 s without input the buttons dim, then hide 2.5 s later; any input shows them again
 * - Do not hide while a panel is open or the mouse rests on the buttons
 * - On desktop with gaming controls on, in first-person or walk mode (pointer locked): dim and then hide
 *   right on entry; turning or moving afterwards does not bring the buttons back; restore on leaving that state
 */
export interface AutoHide {
    /** Start the timer once the model has loaded and the buttons appear */
    start(): void;
    /** Restart the timer after a panel opens or closes */
    poke(): void;
    dispose(): void;
}

export function initAutoHide(options: AutoHideOptions): AutoHide {
    const { chrome, camera } = options;
    const d = new Disposer();

    let uiTimeout: ReturnType<typeof setTimeout> | null = null;
    let dimTimeout: ReturnType<typeof setTimeout> | null = null;
    let hovering = false;
    let started = false;

    const setHidden = (value: boolean) => {
        chrome.classList.toggle('lv-faded-out', value);
        chrome.classList.toggle('lv-faded-in', !value);
    };

    // The original code checked "desktop + gaming controls + walk / fly", where Esc turns gaming controls off.
    // Here Esc does not turn gaming controls off, so check whether the pointer is actually locked; a playing camera tour does not count
    const isPointerCapturedMode = () => {
        const mode = camera.getMode();
        const locked = typeof document !== 'undefined' && !!document.pointerLockElement;
        return !options.mobile && camera.getGaming() && locked && (mode === 'walk' || mode === 'first-person') && !options.roam.getState().active;
    };

    const setDimmed = (dimmed: boolean) => chrome.classList.toggle('lv-dimmed', dimmed);

    const clearDim = () => {
        if (dimTimeout) {
            clearTimeout(dimTimeout);
            dimTimeout = null;
        }
        setDimmed(false);
    };

    const hideUI = () => {
        if (uiTimeout) {
            clearTimeout(uiTimeout);
            uiTimeout = null;
        }
        clearDim();
        hovering = false;
        options.closePanels();
        setHidden(true);
    };

    const dimThenHide = () => {
        clearDim();
        setDimmed(true);
        dimTimeout = setTimeout(hideUI, DIM_MS);
    };

    // Entering pointer lock: keep the buttons visible but dimmed, then hide them
    const dimUI = () => {
        if (uiTimeout) {
            clearTimeout(uiTimeout);
            uiTimeout = null;
        }
        options.closePanels();
        setHidden(false);
        dimThenHide();
    };

    const showUI = () => {
        if (!started) return;
        if (isPointerCapturedMode()) {
            // With the pointer locked, turning fires input continuously; do not bring the buttons back or interrupt dimming. Only close panels opened by hotkeys
            if (dimTimeout) options.closePanels();
            else hideUI();
            return;
        }
        if (uiTimeout) clearTimeout(uiTimeout);
        clearDim();
        setHidden(false);
        uiTimeout = setTimeout(() => {
            uiTimeout = null;
            // Do not hide while a panel is open or the mouse is over the buttons; closing the panel or moving away restarts the timer
            if (hovering || options.anyPanelOpen()) return;
            dimThenHide();
        }, IDLE_MS);
    };

    // Mouse enters the button area: show and keep showing
    const onEnter = (e: PointerEvent) => {
        if (!(e.target as Element | null)?.closest?.('.lv-buttons, .lv-panel, .lv-timeline')) return;
        hovering = true;
        showUI();
    };
    const onLeave = (e: PointerEvent) => {
        if (!(e.target as Element | null)?.closest?.('.lv-buttons, .lv-panel, .lv-timeline')) return;
        hovering = false;
        showUI();
    };
    d.listen(chrome, 'pointerover', onEnter);
    d.listen(chrome, 'pointerout', onLeave);

    // Any input counts
    for (const type of ['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchstart'] as const) {
        d.listen(window, type, showUI, { passive: true });
    }

    // Dim when entering pointer lock, show when leaving; other mode changes only show
    let wasCaptured = false;
    const updateCapturedUI = () => {
        if (!started) return;
        const captured = isPointerCapturedMode();
        if (captured && !wasCaptured) dimUI();
        else if (!captured) {
            clearDim();
            showUI();
        }
        wasCaptured = captured;
    };
    d.add(camera.onChange(updateCapturedUI));
    if (typeof document !== 'undefined') {
        document.addEventListener('pointerlockchange', updateCapturedUI);
        d.add(() => document.removeEventListener('pointerlockchange', updateCapturedUI));
    }
    // Camera tour start / stop is also a mode change; playback fires a callback every frame, so only act on changes
    d.add(
        options.roam.onChange(() => {
            if (isPointerCapturedMode() !== wasCaptured) updateCapturedUI();
        })
    );

    d.add(() => {
        if (uiTimeout) clearTimeout(uiTimeout);
        if (dimTimeout) clearTimeout(dimTimeout);
    });

    return {
        start() {
            if (started) return;
            started = true;
            setHidden(false);
            updateCapturedUI();
            showUI();
        },
        poke: () => showUI(),
        dispose: () => d.dispose()
    };
}
