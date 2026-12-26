import template from './ui.html?raw';
import { initAutoHide } from './autohide';
import { initControlsPanel } from './controls-panel';
import { Disposer, part } from './dom';
import { initFullscreen } from './fullscreen';
import { installHotkeys } from './hotkeys';
import type { Translate } from './i18n';
import { setIcon } from './icons';
import { initJoystick } from './joystick';
import { createLoadingIndicator } from './loading';
import { Panels } from './panels';
import { initPivotMark } from './pivot-mark';
import { initPlayback } from './playback';
import type { UiPorts } from './ports';
import { initSettingsPanel } from './settings-panel';
import { initCameraButtons, setTip } from './toolbar';
import { initTooltip } from './tooltip';

export interface UiOptions {
    t: Translate;
    /** Mobile: show the joystick, describe controls as gestures, no tooltips */
    mobile: boolean;
    /** Error shown right away when no model URL is given */
    initialError?: string;
    /** Poster image shown while loading */
    poster?: string;
    /** The model has already loaded (used when rebuilding the UI after a language switch): show the buttons right away */
    loaded?: boolean;
    /** Element to make fullscreen; defaults to the UI's parent element (the whole viewer) */
    fullscreenTarget?: HTMLElement;
}

export interface Ui {
    destroy(): void;
}

/**
 * Create the UI overlay: camera mode and tool buttons at the bottom right, settings / controls panels, fullscreen, tooltips.
 * Each feature has its own init*, they do not reference each other, and each gets only the ports it needs. Buttons appear once the model has loaded.
 */
export function createUi(container: HTMLElement, ports: UiPorts, options: UiOptions): Ui {
    const { t, mobile } = options;
    const root = document.createElement('div');
    root.className = mobile ? 'lv-ui lv-ui--mobile' : 'lv-ui';
    root.innerHTML = template;
    container.append(root);

    const d = new Disposer();
    const chrome = part(root, 'chrome');
    chrome.hidden = true;
    let autoHide: ReturnType<typeof initAutoHide>;

    // Drop focus after a mouse / finger click on a button: otherwise pressing hotkeys like 1/2/3 later makes the browser draw a blue focus ring on it,
    // and Space would press it again. Keyboard presses (detail is 0) keep focus for keyboard use
    d.listen(root, 'click', (e) => {
        if (e.detail === 0) return;
        const button = (e.target as Element | null)?.closest?.('button');
        if (button instanceof HTMLElement) button.blur();
    });

    // ── Loading ──
    const poster = part(root, 'poster');
    if (options.poster) {
        poster.style.backgroundImage = `url("${options.poster.replace(/"/g, '%22')}")`;
        poster.hidden = false;
    }
    const loading = createLoadingIndicator(root);
    d.add(ports.load.onProgress((p) => loading.setProgress(p)));
    d.add(ports.load.onError((message) => loading.setError(t('load.failed', { message }))));
    const showLoaded = () => {
        loading.hide();
        poster.hidden = true;
        chrome.hidden = false;
        autoHide.start();
    };
    d.add(ports.load.onLoaded(showLoaded));
    if (options.initialError) loading.setError(options.initialError);

    // ── Buttons and panels ──
    d.add(initCameraButtons(root, ports.camera, t));

    const panels = new Panels();
    d.add(() => panels.dispose());
    const tool = (button: string, icon: 'setting' | 'controls', tip: Parameters<Translate>[0]) => {
        const el = part<HTMLButtonElement>(root, button);
        setIcon(part(root, `${button.replace('Button', '')}Icon`), icon);
        setTip(el, t(tip));
        el.setAttribute('aria-expanded', 'false');
        return el;
    };
    const settingsButton = tool('settingsButton', 'setting', 'tooltip.settings');
    const controlsButton = tool('controlsButton', 'controls', 'tooltip.controls');

    d.add(initSettingsPanel(root, ports, t));
    const controls = initControlsPanel(root, ports.camera, t, {
        mobile,
        roam: ports.roam,
        collision: ports.collision,
        onClose: () => panels.close('controls')
    });
    d.add(() => controls.dispose());

    panels.register('settings', part(root, 'settingsPanel'), settingsButton);
    panels.register('controls', part(root, 'controlsPanel'), controlsButton, () => controls.showGlobal(false));
    autoHide = initAutoHide({
        chrome,
        camera: ports.camera,
        roam: ports.roam,
        mobile,
        anyPanelOpen: () => panels.anyOpen(),
        closePanels: () => panels.close()
    });
    d.add(() => autoHide.dispose());
    // Restart the timer after a panel closes
    d.add(panels.onChange(() => autoHide.poke()));

    d.add(initFullscreen(root, options.fullscreenTarget ?? container, t));
    d.add(initTooltip(root, !mobile));
    d.add(initPivotMark(root, ports.camera));
    d.add(initJoystick(root, ports.camera, mobile));
    d.add(initPlayback(root, ports.roam, t));
    d.add(
        installHotkeys({
            camera: ports.camera,
            collision: ports.collision,
            roam: ports.roam,
            mobile,
            toggleControls: (global) => {
                if (global) {
                    panels.open('controls');
                    controls.showGlobal(true);
                } else {
                    panels.toggle('controls');
                }
            },
            closePanels: () => {
                if (!panels.anyOpen()) return false;
                panels.close();
                return true;
            }
        })
    );

    if (options.loaded) showLoaded();

    return {
        destroy() {
            d.dispose();
            root.remove();
        }
    };
}
