import markUrl from './icons/pivot_target.svg';
import type { CameraPort } from './ports';

/**
 * Pivot center marker: an image overlaid on the canvas (pivot_target.svg, 42×42).
 * The engine computes its position and opacity; this only draws it. Returns a cleanup function.
 */
export function initPivotMark(root: HTMLElement, camera: CameraPort): () => void {
    const el = document.createElement('img');
    el.className = 'lv-pivotMark';
    el.src = markUrl;
    el.alt = '';
    el.draggable = false;
    el.dataset.lv = 'pivotMark';
    el.style.opacity = '0';
    el.hidden = true;
    root.prepend(el);

    const off = camera.onPivotMark((state) => {
        el.hidden = !state.visible;
        if (!state.visible) return;
        el.style.opacity = String(state.opacity);
        // Only change transform so no layout is triggered
        el.style.transform = `translate3d(${state.x}px, ${state.y}px, 0) translate(-50%, -50%)`;
    });
    return () => {
        off();
        el.remove();
    };
}
