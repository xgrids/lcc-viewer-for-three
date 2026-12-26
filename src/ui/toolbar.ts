import { Disposer, part } from './dom';
import type { Translate } from './i18n';
import { setIcon } from './icons';
import { CAMERA_MODE_IDS, type CameraPort } from './ports';

/** Button tooltip text: tooltip.ts shows data-tip, screen readers read aria-label. */
export function setTip(el: HTMLElement, text: string): void {
    el.dataset.tip = text;
    el.setAttribute('aria-label', text);
}

/**
 * Camera mode button group.
 * The walk button is a toggle: clicking it again in walk mode returns to the previous mode. Returns a cleanup function.
 */
export function initCameraButtons(root: HTMLElement, camera: CameraPort, t: Translate): () => void {
    const d = new Disposer();
    const buttons = CAMERA_MODE_IDS.map((mode) => {
        const button = part<HTMLButtonElement>(root, `mode-${mode}`);
        setIcon(part(root, `icon-${mode}`), mode);
        setTip(button, t(`camera.${mode}`));
        d.listen(button, 'click', () => (mode === 'walk' ? camera.toggleWalk() : camera.setMode(mode)));
        return { mode, button };
    });

    const render = () => {
        const current = camera.getMode();
        const available = camera.getAvailableModes();
        for (const { mode, button } of buttons) {
            button.hidden = !available.includes(mode);
            button.classList.toggle('lv-button--active', mode === current);
            button.setAttribute('aria-pressed', String(mode === current));
        }
    };
    render();
    d.add(camera.onChange(render));
    return () => d.dispose();
}
