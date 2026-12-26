// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from './i18n';
import type { CameraModeId, PivotMark, QualityId, UiPorts } from './ports';
import { createUi } from './ui';

function fakePorts() {
    let mode: CameraModeId | null = null;
    let available: CameraModeId[] = ['pivot', 'first-person'];
    let level: QualityId = 'default';
    let gaming = false;
    let collision = { available: false, enabled: true };
    let sh = { available: true, enabled: false };
    let beforeWalk: CameraModeId = 'pivot';
    const cameraListeners = new Set<() => void>();
    const markListeners = new Set<(m: PivotMark) => void>();
    const qualityListeners = new Set<(l: QualityId) => void>();
    const collisionListeners = new Set<() => void>();
    const shListeners = new Set<() => void>();
    const loaded = new Set<() => void>();
    const errors = new Set<(m: string) => void>();
    const notifyCamera = () => cameraListeners.forEach((l) => l());
    let roam = { available: false, active: false, playing: false, time: 0, duration: 10 };
    const roamListeners = new Set<() => void>();

    const setMode = vi.fn((m: CameraModeId) => {
        if (!available.includes(m)) return;
        if (m === 'walk' && mode) beforeWalk = mode;
        mode = m;
        notifyCamera();
    });
    const ports: UiPorts = {
        camera: {
            getMode: () => mode,
            getAvailableModes: () => available,
            setMode,
            toggleWalk: vi.fn(() => setMode(mode === 'walk' ? beforeWalk : 'walk')),
            requestFirstPerson: vi.fn(() => setMode(available.includes('walk') ? 'walk' : 'first-person')),
            resetToOrigin: vi.fn(),
            frameScene: vi.fn(),
            getGaming: () => gaming,
            setGaming: vi.fn((g: boolean) => {
                gaming = g;
                notifyCamera();
            }),
            cancelNavigation: vi.fn(),
            setStick: vi.fn(),
            onChange: (l) => (cameraListeners.add(l), () => cameraListeners.delete(l)),
            onPivotMark: (l) => (markListeners.add(l), () => markListeners.delete(l))
        },
        quality: {
            getLevel: () => level,
            setLevel: vi.fn((l: QualityId) => {
                level = l;
                qualityListeners.forEach((fn) => fn(l));
            }),
            onChange: (l) => (qualityListeners.add(l), () => qualityListeners.delete(l))
        },
        collision: {
            getState: () => collision,
            setEnabled: vi.fn((enabled: boolean) => {
                collision = { ...collision, enabled };
                collisionListeners.forEach((l) => l());
            }),
            onChange: (l) => (collisionListeners.add(l), () => collisionListeners.delete(l))
        },
        sh: {
            getState: () => sh,
            setEnabled: vi.fn((enabled: boolean) => {
                sh = { ...sh, enabled };
                shListeners.forEach((l) => l());
            }),
            onChange: (l) => (shListeners.add(l), () => shListeners.delete(l))
        },
        roam: {
            getState: () => roam,
            play: vi.fn(() => {
                roam = { ...roam, active: true, playing: true };
                roamListeners.forEach((l) => l());
            }),
            pause: vi.fn(() => {
                roam = { ...roam, playing: false };
                roamListeners.forEach((l) => l());
            }),
            toggle: vi.fn(() => (roam.playing ? ports.roam.pause() : ports.roam.play())),
            seek: vi.fn(),
            onChange: (l) => (roamListeners.add(l), () => roamListeners.delete(l))
        },
        load: {
            onProgress: () => () => {},
            onLoaded: (l) => (loaded.add(l), () => loaded.delete(l)),
            onError: (l) => (errors.add(l), () => errors.delete(l))
        }
    };
    return {
        ports,
        finishLoad(withCollision = false) {
            if (withCollision) {
                available = ['pivot', 'first-person', 'walk'];
                collision = { available: true, enabled: true };
                collisionListeners.forEach((l) => l());
            }
            mode = 'pivot';
            notifyCamera();
            loaded.forEach((l) => l());
        },
        setRoute(available: boolean) {
            roam = { ...roam, available };
            roamListeners.forEach((l) => l());
        },
        fail: (m: string) => errors.forEach((l) => l(m)),
        mark: (m: PivotMark) => markListeners.forEach((l) => l(m))
    };
}

const t = createTranslator('zh');
const q = <T extends Element = HTMLElement>(name: string) => document.querySelector<T>(`[data-lv="${name}"]`)!;
const key = (code: string, extra: KeyboardEventInit = {}) => window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, ...extra }));

afterEach(() => {
    document.body.innerHTML = '';
});

describe('createUi', () => {
    it('shows the buttons only after the model loads', () => {
        const f = fakePorts();
        createUi(document.body, f.ports, { t, mobile: false });
        expect(q('chrome').hidden).toBe(true);
        f.finishLoad();
        expect(q('chrome').hidden).toBe(false);
    });

    it('camera buttons switch mode, highlight the current one and hide walk without collision', () => {
        const f = fakePorts();
        createUi(document.body, f.ports, { t, mobile: false });
        f.finishLoad();
        expect(q('mode-walk').hidden).toBe(true);
        expect(q('mode-pivot').classList.contains('lv-button--active')).toBe(true);
        expect(q('icon-pivot').dataset.icon).toBe('pivot');
        q<HTMLButtonElement>('mode-first-person').click();
        expect(f.ports.camera.setMode).toHaveBeenCalledWith('first-person');
        expect(q('mode-first-person').classList.contains('lv-button--active')).toBe(true);
        expect(q('mode-pivot').dataset.tip).toBe('枢轴');
    });

    it('walk button toggles walk', () => {
        const f = fakePorts();
        createUi(document.body, f.ports, { t, mobile: false });
        f.finishLoad(true);
        expect(q('mode-walk').hidden).toBe(false);
        q<HTMLButtonElement>('mode-walk').click();
        expect(f.ports.camera.getMode()).toBe('walk');
        q<HTMLButtonElement>('mode-walk').click();
        expect(f.ports.camera.getMode()).toBe('pivot');
    });

    it('opens one panel at a time', () => {
        const f = fakePorts();
        createUi(document.body, f.ports, { t, mobile: false });
        f.finishLoad();
        q<HTMLButtonElement>('settingsButton').click();
        expect(q('settingsPanel').hidden).toBe(false);
        expect(q('settingsButton').classList.contains('lv-button--active')).toBe(true);
        q<HTMLButtonElement>('controlsButton').click();
        expect(q('settingsPanel').hidden).toBe(true);
        expect(q('controlsPanel').hidden).toBe(false);
        q<HTMLButtonElement>('controlsClose').click();
        expect(q('controlsPanel').hidden).toBe(true);
        expect(document.querySelector('[data-lv="infoButton"]')).toBeNull();
    });

    it('settings: quality slider, collision and sh switches, frame and reset', () => {
        const f = fakePorts();
        createUi(document.body, f.ports, { t, mobile: false });
        f.finishLoad(true);
        expect(q('qualityValue').textContent).toBe('默认');
        expect(parseFloat(q('qualityThumb').style.left)).toBeCloseTo(100 / 3);
        q('qualityTrack').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
        expect(f.ports.quality.setLevel).toHaveBeenCalledWith('high');
        expect(q('qualityValue').textContent).toBe('高');

        expect(q('collisionRow').hidden).toBe(false);
        expect(q('collisionToggle').getAttribute('aria-checked')).toBe('true');
        expect(q('collisionLabel').textContent).toBe('碰撞');
        q<HTMLButtonElement>('collisionToggle').click();
        expect(f.ports.collision.setEnabled).toHaveBeenCalledWith(false);
        expect(q('collisionToggle').getAttribute('aria-checked')).toBe('false');

        expect(q('shRow').hidden).toBe(false);
        expect(q('shLabel').textContent).toBe('球谐');
        expect(q('shToggle').getAttribute('aria-checked')).toBe('false');
        q<HTMLButtonElement>('shToggle').click();
        expect(f.ports.sh.setEnabled).toHaveBeenCalledWith(true);
        expect(q('shToggle').getAttribute('aria-checked')).toBe('true');

        q<HTMLButtonElement>('frameButton').click();
        q<HTMLButtonElement>('resetButton').click();
        expect(f.ports.camera.frameScene).toHaveBeenCalled();
        expect(f.ports.camera.resetToOrigin).toHaveBeenCalled();
    });

    it('hides the collision switch without collision data', () => {
        const f = fakePorts();
        createUi(document.body, f.ports, { t, mobile: false });
        f.finishLoad();
        expect(q('collisionRow').hidden).toBe(true);
    });

    it('controls panel follows the mode and has a global tab on desktop', () => {
        const f = fakePorts();
        createUi(document.body, f.ports, { t, mobile: false });
        f.finishLoad();
        q<HTMLButtonElement>('controlsButton').click();
        expect(q('controlsRows').textContent).toContain('设置焦点');
        f.ports.camera.setMode('first-person');
        expect(q('controlsRows').textContent).toContain('飞至');
        q<HTMLButtonElement>('controlsGlobalTab').click();
        expect(q('controlsRows').textContent).toContain('切换游戏控制');
        expect(q('controlsRows').textContent).not.toContain('切换行走');
    });

    it('controls panel uses gestures on mobile and shows no tabs', () => {
        const f = fakePorts();
        createUi(document.body, f.ports, { t, mobile: true });
        f.finishLoad();
        expect(q('controlsTabs').hidden).toBe(true);
        expect(q('controlsRows').textContent).toContain('单指拖动');
    });

    it('hotkeys: H toggles controls, Shift+H opens global, G gaming, V collision, F frame, R reset, Esc closes', () => {
        const f = fakePorts();
        createUi(document.body, f.ports, { t, mobile: false });
        f.finishLoad(true);
        key('KeyH');
        expect(q('controlsPanel').hidden).toBe(false);
        key('KeyH');
        expect(q('controlsPanel').hidden).toBe(true);
        key('KeyH', { shiftKey: true });
        expect(q('controlsRows').textContent).toContain('切换行走');
        key('Escape');
        expect(q('controlsPanel').hidden).toBe(true);

        key('KeyG');
        expect(f.ports.camera.setGaming).toHaveBeenCalledWith(true);
        key('KeyV');
        expect(f.ports.collision.setEnabled).toHaveBeenCalledWith(false);
        key('KeyF');
        expect(f.ports.camera.frameScene).toHaveBeenCalled();
        key('KeyR');
        expect(f.ports.camera.resetToOrigin).toHaveBeenCalled();
        key('Digit3');
        expect(f.ports.camera.getMode()).toBe('walk');
    });

    it('WASD turns gaming controls on and leaves pivot for walk; clicks do not', () => {
        const f = fakePorts();
        createUi(document.body, f.ports, { t, mobile: false });
        f.finishLoad(true);
        expect(f.ports.camera.getGaming()).toBe(false);
        window.dispatchEvent(new PointerEvent('pointerdown'));
        expect(f.ports.camera.getGaming()).toBe(false);
        key('KeyW');
        expect(f.ports.camera.getMode()).toBe('walk');
        expect(f.ports.camera.getGaming()).toBe(true);
    });

    it('Esc leaves walk when not in gaming controls', () => {
        const f = fakePorts();
        createUi(document.body, f.ports, { t, mobile: false });
        f.finishLoad(true);
        key('Digit3');
        key('Escape');
        expect(f.ports.camera.cancelNavigation).toHaveBeenCalled();
        expect(f.ports.camera.getMode()).toBe('pivot');
    });

    it('shows the joystick on mobile only with gaming controls in first-person or walk', () => {
        const f = fakePorts();
        createUi(document.body, f.ports, { t, mobile: true });
        f.finishLoad();
        f.ports.camera.setMode('first-person');
        expect(q('joystick').hidden).toBe(true);
        f.ports.camera.setGaming(true);
        expect(q('joystick').hidden).toBe(false);
    });

    it('play button shows only with a route; Space toggles, but jumps in walk', () => {
        const f = fakePorts();
        createUi(document.body, f.ports, { t, mobile: false });
        f.finishLoad(true);
        expect(q('playback').hidden).toBe(true);
        key('Space');
        expect(f.ports.roam.toggle).not.toHaveBeenCalled();

        f.setRoute(true);
        expect(q('playback').hidden).toBe(false);
        expect(q('timeline').hidden).toBe(true);
        expect(q('playIcon').dataset.icon).toBe('play');
        f.ports.camera.setMode('walk');
        key('Space');
        expect(f.ports.roam.toggle).not.toHaveBeenCalled();
        f.ports.camera.setMode('pivot');
        q<HTMLButtonElement>('playButton').click();
        expect(f.ports.roam.toggle).toHaveBeenCalledTimes(1);
        expect(q('playIcon').dataset.icon).toBe('pause');
        expect(q('timeline').hidden).toBe(false);
        key('Space');
        expect(f.ports.roam.toggle).toHaveBeenCalledTimes(2);
        expect(q('playIcon').dataset.icon).toBe('play');

        q<HTMLButtonElement>('controlsButton').click();
        q<HTMLButtonElement>('controlsGlobalTab').click();
        expect(q('controlsRows').textContent).toContain('播放 / 暂停');
    });

    it('auto-hides the buttons: dim after 3 s idle, hide 2.5 s later, back on input', () => {
        vi.useFakeTimers();
        try {
            const f = fakePorts();
            createUi(document.body, f.ports, { t, mobile: false });
            f.finishLoad(true);
            const chrome = q('chrome');
            expect(chrome.classList.contains('lv-faded-in')).toBe(true);
            vi.advanceTimersByTime(3000);
            expect(chrome.classList.contains('lv-dimmed')).toBe(true);
            vi.advanceTimersByTime(2500);
            expect(chrome.classList.contains('lv-faded-out')).toBe(true);
            window.dispatchEvent(new Event('pointermove'));
            expect(chrome.classList.contains('lv-faded-in')).toBe(true);
            expect(chrome.classList.contains('lv-dimmed')).toBe(false);

            // Gaming controls + walk + pointer lock: dim right away, and moving the mouse afterwards does not bring the buttons back
            let locked: Element | null = document.body;
            Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => locked });
            f.ports.camera.setMode('walk');
            f.ports.camera.setGaming(true);
            expect(chrome.classList.contains('lv-dimmed')).toBe(true);
            vi.advanceTimersByTime(2500);
            expect(chrome.classList.contains('lv-faded-out')).toBe(true);
            window.dispatchEvent(new Event('pointermove'));
            expect(chrome.classList.contains('lv-faded-out')).toBe(true);
            // Esc releases the pointer: the buttons come back and gaming controls stay on
            locked = null;
            document.dispatchEvent(new Event('pointerlockchange'));
            expect(chrome.classList.contains('lv-faded-in')).toBe(true);
            expect(f.ports.camera.getGaming()).toBe(true);
            delete (document as { pointerLockElement?: unknown }).pointerLockElement;
        } finally {
            vi.useRealTimers();
        }
    });

    it('during the tour the buttons come back on mouse move or click, even with gaming controls in walk', () => {
        vi.useFakeTimers();
        try {
            const f = fakePorts();
            createUi(document.body, f.ports, { t, mobile: false });
            f.finishLoad(true);
            f.ports.camera.setMode('walk');
            f.ports.camera.setGaming(true);
            f.setRoute(true);
            f.ports.roam.play();
            const chrome = q('chrome');
            expect(chrome.classList.contains('lv-dimmed')).toBe(false);
            vi.advanceTimersByTime(6000);
            expect(chrome.classList.contains('lv-faded-out')).toBe(true);
            window.dispatchEvent(new Event('pointermove'));
            expect(chrome.classList.contains('lv-faded-in')).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it('keeps the buttons while a panel is open', () => {
        vi.useFakeTimers();
        try {
            const f = fakePorts();
            createUi(document.body, f.ports, { t, mobile: false });
            f.finishLoad();
            q<HTMLButtonElement>('settingsButton').click();
            vi.advanceTimersByTime(10000);
            expect(q('chrome').classList.contains('lv-faded-in')).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it('switches language from settings and keeps the buttons shown', () => {
        const f = fakePorts();
        let locale: 'zh' | 'en' = 'zh';
        const setLocale = vi.fn((l: 'zh' | 'en') => (locale = l));
        f.ports.language = {
            get locale() {
                return locale;
            },
            setLocale
        };
        createUi(document.body, f.ports, { t, mobile: false });
        f.finishLoad();
        expect(q('languageLabel').textContent).toBe('语言');
        expect(q('mode-pivot').dataset.tip).toBe('枢轴');
        const buttons = q('languageChoices').querySelectorAll('button');
        expect([...buttons].map((b) => b.textContent)).toEqual(['简体中文', 'English']);
        (buttons[1] as HTMLButtonElement).click();
        expect(setLocale).toHaveBeenCalledWith('en');
        // Rebuilt UI: already loaded, buttons appear right away, text is in English
        document.body.innerHTML = '';
        createUi(document.body, f.ports, { t: createTranslator('en'), mobile: false, loaded: true });
        expect(q('chrome').hidden).toBe(false);
        expect(q('languageLabel').textContent).toBe('Language');
    });

    it('shows the poster until loaded', () => {
        const f = fakePorts();
        createUi(document.body, f.ports, { t, mobile: false, poster: 'http://x/p.jpg' });
        expect(q('poster').hidden).toBe(false);
        expect(q('poster').style.backgroundImage).toContain('p.jpg');
        f.finishLoad();
        expect(q('poster').hidden).toBe(true);
    });

    it('draws the pivot mark where the engine says', () => {
        const f = fakePorts();
        createUi(document.body, f.ports, { t, mobile: false });
        const mark = q<HTMLImageElement>('pivotMark');
        f.mark({ visible: true, x: 100, y: 50, opacity: 0.5 });
        expect(mark.hidden).toBe(false);
        expect(mark.style.transform).toContain('100px, 50px');
    });

    it('shows load errors and cleans up on destroy', () => {
        const f = fakePorts();
        const ui = createUi(document.body, f.ports, { t, mobile: false });
        f.fail('404');
        expect(document.body.textContent).toContain('加载失败：404');
        ui.destroy();
        expect(document.querySelector('.lv-ui')).toBeNull();
    });
});
