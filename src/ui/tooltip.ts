import { Disposer, part } from './dom';

/** Hover time before the tooltip appears (ms) */
const SHOW_DELAY = 300;

/**
 * Button tooltips: when the mouse rests on a button with data-tip, a line of text appears above it.
 * Mobile has no hover, so nothing is shown there. Returns a cleanup function.
 */
export function initTooltip(root: HTMLElement, enabled: boolean): () => void {
    const tip = part(root, 'tooltip');
    if (!enabled) {
        tip.remove();
        return () => {};
    }
    const d = new Disposer();
    let timer = 0;
    let current: HTMLElement | null = null;

    const hide = () => {
        clearTimeout(timer);
        current = null;
        tip.hidden = true;
    };

    const show = (el: HTMLElement) => {
        const text = el.dataset.tip;
        if (!text) return;
        tip.textContent = text;
        tip.hidden = false;
        const box = el.getBoundingClientRect();
        const host = root.getBoundingClientRect();
        const width = tip.offsetWidth;
        const left = Math.min(Math.max(box.left + box.width / 2 - host.left - width / 2, 4), host.width - width - 4);
        tip.style.transform = `translate(${left}px, ${box.top - host.top - tip.offsetHeight - 8}px)`;
    };

    d.listen(root, 'pointerover', (e) => {
        if (e.pointerType !== 'mouse') return;
        const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]');
        if (!el || el === current) return;
        hide();
        current = el;
        timer = window.setTimeout(() => current === el && show(el), SHOW_DELAY);
    });
    d.listen(root, 'pointerout', (e) => {
        const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]');
        if (el && el === current && !el.contains(e.relatedTarget as Node)) hide();
    });
    d.listen(root, 'pointerdown', hide);
    d.add(hide);
    return () => d.dispose();
}
