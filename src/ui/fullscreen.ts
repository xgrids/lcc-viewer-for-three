import { Disposer, part } from './dom';
import type { Translate } from './i18n';
import { setIcon } from './icons';
import { setTip } from './toolbar';

/**
 * Fullscreen button: puts the whole viewer in fullscreen; click again to exit. Hidden when the browser has no fullscreen support (e.g. iPhone).
 * Returns a cleanup function.
 */
export function initFullscreen(root: HTMLElement, target: HTMLElement, t: Translate): () => void {
    const button = part<HTMLButtonElement>(root, 'fullscreenButton');
    const icon = part(root, 'fullscreenIcon');
    const d = new Disposer();
    if (typeof document === 'undefined' || !document.fullscreenEnabled || !target.requestFullscreen) {
        button.hidden = true;
        return () => {};
    }
    const render = () => {
        const on = document.fullscreenElement === target;
        setIcon(icon, on ? 'exit-fullscreen' : 'fullscreen');
        setTip(button, t(on ? 'tooltip.exit-fullscreen' : 'tooltip.fullscreen'));
    };
    d.listen(button, 'click', () => {
        if (document.fullscreenElement === target) void document.exitFullscreen();
        else void target.requestFullscreen();
    });
    const onChange = () => render();
    document.addEventListener('fullscreenchange', onChange);
    d.add(() => document.removeEventListener('fullscreenchange', onChange));
    render();
    return () => d.dispose();
}
