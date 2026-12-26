import { Disposer, part } from './dom';
import type { MessageKey, Translate } from './i18n';
import { setIcon } from './icons';
import type { CameraModeId, CameraPort, CollisionPort, RoamPort } from './ports';

/** One control row: action name + a list of keys (shown as text; '/' means "or") */
export type ControlRow = [action: MessageKey, ...keys: string[]];

export interface DescribeState {
    mode: CameraModeId;
    gaming: boolean;
    mobile: boolean;
    walkAllowed: boolean;
    /** A camera tour route exists */
    hasRoute?: boolean;
    /** The model has collision data (collision toggle available) */
    hasCollision?: boolean;
}

const OR = '/';

/**
 * Control list for the current mode,
 * adjusted to what this project actually implements (click sets focus in pivot mode, first-person has Q/E and right-drag pan, click to walk there in walk mode, etc.).
 * The returned keys are text: MessageKeys are translated with t(), everything else is shown as is.
 */
export function describeControls(state: DescribeState, t: Translate): ControlRow[] {
    const k = (key: MessageKey) => t(key);
    const reset: ControlRow = ['help.action.reset-camera', 'R'];
    const runSlow: ControlRow = ['help.action.run-slow', 'Shift', OR, 'Ctrl'];
    const wasd = ['W', 'A', 'S', 'D'];

    if (!state.mobile) {
        switch (state.mode) {
            case 'pivot':
                return [
                    ['help.action.orbit', k('help.key.left-drag')],
                    ['help.action.pan', k('help.key.right-drag')],
                    ['help.action.zoom', k('help.key.wheel')],
                    ['help.action.set-focus', k('help.key.click'), OR, k('help.key.double-click')],
                    ['help.action.frame-scene', 'F'],
                    reset
                ];
            case 'first-person':
                return state.gaming
                    ? [
                          ['help.action.look-around', k('help.key.mouse')],
                          ['help.action.move', ...wasd],
                          ['help.action.vertical', 'Q', 'E'],
                          runSlow,
                          reset,
                          ['help.action.release-mouse', k('help.key.esc')]
                      ]
                    : [
                          ['help.action.fly-to', k('help.key.click')],
                          ['help.action.look-around', k('help.key.left-drag')],
                          ['help.action.pan', k('help.key.right-drag')],
                          ['help.action.focus-point', k('help.key.double-click')],
                          ['help.action.move', ...wasd],
                          ['help.action.vertical', 'Q', 'E'],
                          runSlow,
                          reset
                      ];
            case 'walk':
                return state.gaming
                    ? [
                          ['help.action.look-around', k('help.key.mouse')],
                          ['help.action.move', ...wasd],
                          ['help.action.jump', k('help.key.space')],
                          runSlow,
                          reset,
                          ['help.action.release-mouse', k('help.key.esc')]
                      ]
                    : [
                          ['help.action.walk-to', k('help.key.click')],
                          ['help.action.run-to', k('help.key.double-click')],
                          ['help.action.look-around', k('help.key.left-drag')],
                          ['help.action.move', ...wasd],
                          ['help.action.jump', k('help.key.space')],
                          runSlow,
                          reset,
                          ['help.action.exit-walk', k('help.key.esc')]
                      ];
        }
    }

    switch (state.mode) {
        case 'pivot':
            return [
                ['help.action.orbit', k('help.key.one-finger-drag')],
                ['help.action.pan', k('help.key.two-finger-drag')],
                ['help.action.zoom', k('help.key.pinch')],
                ['help.action.set-focus', k('help.key.tap')]
            ];
        case 'first-person':
            return state.gaming
                ? [
                      ['help.action.look-around', k('help.key.touch-drag')],
                      ['help.action.move', k('help.key.joystick')],
                      ['help.action.forward-back', k('help.key.pinch')]
                  ]
                : [
                      ['help.action.fly-to', k('help.key.tap')],
                      ['help.action.look-around', k('help.key.touch-drag')],
                      ['help.action.forward-back', k('help.key.pinch')],
                      ['help.action.focus-point', k('help.key.double-tap')]
                  ];
        case 'walk':
            return state.gaming
                ? [
                      ['help.action.look-around', k('help.key.touch-drag')],
                      ['help.action.move', k('help.key.joystick')]
                  ]
                : [
                      ['help.action.walk-to', k('help.key.tap')],
                      ['help.action.run-to', k('help.key.double-tap')],
                      ['help.action.look-around', k('help.key.touch-drag')]
                  ];
    }
}

/** Global hotkeys, listing only those usable in this scene: walk needs collision data, and so does showing collision. null is a divider. */
export function describeGlobal(state: DescribeState, t: Translate): (ControlRow | null)[] {
    const rows: (ControlRow | null)[] = [
        ['help.action.orbit-mode', '1'],
        ['help.action.fly-mode', '2']
    ];
    if (state.walkAllowed) rows.push(['help.action.toggle-walk', '3']);
    rows.push(['help.action.toggle-gaming', 'G']);
    if (state.hasCollision) rows.push(['help.action.toggle-collision', 'V']);
    if (state.hasRoute) rows.push(['help.action.play-pause', t('help.key.space')]);
    rows.push(
        ['help.action.frame-scene', 'F'],
        ['help.action.reset-camera', 'R'],
        ['help.action.exit-cancel', t('help.key.esc')],
        null,
        ['help.action.toggle-controls', 'H'],
        ['help.action.global-controls', 'Shift', 'H']
    );
    return rows;
}

export interface ControlsPanel {
    /** On desktop, switch to the global hotkeys page */
    showGlobal(global: boolean): void;
    dispose(): void;
}

/**
 * Controls panel: lists the controls of the current camera mode, updating with the mode and gaming controls.
 * On desktop there are two tabs at the bottom, "current mode / global"; on mobile there is only a title.
 */
export function initControlsPanel(
    root: HTMLElement,
    camera: CameraPort,
    t: Translate,
    options: { mobile: boolean; roam?: RoamPort; collision?: CollisionPort; onClose(): void }
): ControlsPanel {
    const d = new Disposer();
    const rowsEl = part(root, 'controlsRows');
    const tabs = part(root, 'controlsTabs');
    const cameraTab = part<HTMLButtonElement>(root, 'controlsCameraTab');
    const globalTab = part<HTMLButtonElement>(root, 'controlsGlobalTab');
    const title = part(root, 'controlsTitle');
    const close = part<HTMLButtonElement>(root, 'controlsClose');
    setIcon(part(root, 'controlsGlobalIcon'), 'controls');
    setIcon(part(root, 'controlsCloseIcon'), 'close');
    part(root, 'controlsGlobalLabel').textContent = t('help.tab.global');
    close.setAttribute('aria-label', t('close'));
    d.listen(close, 'click', () => options.onClose());

    tabs.hidden = options.mobile;
    title.hidden = !options.mobile;
    let global = false;

    const state = (): DescribeState => ({
        mode: camera.getMode() ?? 'pivot',
        gaming: camera.getGaming(),
        mobile: options.mobile,
        walkAllowed: camera.getAvailableModes().includes('walk'),
        hasRoute: options.roam?.getState().available ?? false,
        hasCollision: options.collision?.getState().available ?? false
    });

    const renderRow = (row: ControlRow | null): HTMLElement => {
        const el = document.createElement('div');
        if (!row) {
            el.className = 'lv-controls__divider';
            return el;
        }
        el.className = 'lv-controls__row';
        const [action, ...keys] = row;
        const name = document.createElement('span');
        name.className = 'lv-controls__action';
        name.textContent = t(action);
        const keysEl = document.createElement('span');
        keysEl.className = 'lv-controls__keys';
        for (const key of keys) {
            if (key === OR) {
                const or = document.createElement('span');
                or.className = 'lv-controls__or';
                or.textContent = '/';
                keysEl.append(or);
            } else {
                const kbd = document.createElement('kbd');
                kbd.className = 'lv-controls__key';
                kbd.textContent = key;
                keysEl.append(kbd);
            }
        }
        el.append(name, keysEl);
        return el;
    };

    const render = () => {
        const s = state();
        const modeName = t(`camera.${s.mode}`);
        title.textContent = s.gaming ? `${modeName} · ${t('settings.gaming-controls')}` : modeName;
        setIcon(part(root, 'controlsCameraIcon'), s.mode);
        part(root, 'controlsCameraLabel').textContent = modeName;
        cameraTab.classList.toggle('lv-controls__tab--active', !global);
        globalTab.classList.toggle('lv-controls__tab--active', global);
        const rows = global && !options.mobile ? describeGlobal(s, t) : describeControls(s, t);
        rowsEl.replaceChildren(...rows.map(renderRow));
    };

    d.listen(cameraTab, 'click', () => {
        global = false;
        render();
    });
    d.listen(globalTab, 'click', () => {
        global = true;
        render();
    });
    render();
    d.add(camera.onChange(render));
    if (options.collision) d.add(options.collision.onChange(render));
    // Playback fires a callback every frame; only re-render when "has a route" changes
    let hadRoute = state().hasRoute;
    if (options.roam)
        d.add(
            options.roam.onChange(() => {
                const has = state().hasRoute;
                if (has !== hadRoute) {
                    hadRoute = has;
                    render();
                }
            })
        );

    return {
        showGlobal(value) {
            global = value;
            render();
        },
        dispose: () => d.dispose()
    };
}
