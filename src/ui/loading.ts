/** Loading progress bar. DOM only, no dependency on three / engine. */
export interface LoadingIndicator {
    setProgress(percent: number): void;
    setError(message: string): void;
    hide(): void;
}

export function createLoadingIndicator(root: HTMLElement): LoadingIndicator {
    const wrap = document.createElement('div');
    wrap.className = 'lv-loading';
    const text = document.createElement('div');
    text.className = 'lv-loading__text';
    const bar = document.createElement('div');
    bar.className = 'lv-loading__bar';
    const fill = document.createElement('div');
    fill.className = 'lv-loading__fill';
    bar.appendChild(fill);
    wrap.append(text, bar);
    root.appendChild(wrap);

    return {
        setProgress(percent) {
            const p = Math.max(0, Math.min(100, Math.round(percent)));
            text.textContent = `${p}%`;
            fill.style.width = `${p}%`;
        },
        setError(message) {
            wrap.classList.add('lv-loading--error');
            text.textContent = message;
            bar.hidden = true;
        },
        hide() {
            wrap.remove();
        }
    };
}
