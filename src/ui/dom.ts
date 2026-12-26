/** Find a template element by its data-lv name; throw if missing so template mistakes surface immediately. */
export function part<T extends Element = HTMLElement>(root: ParentNode, name: string): T {
    const el = root.querySelector<T>(`[data-lv="${name}"]`);
    if (!el) throw new Error(`lccviewer ui: missing [data-lv="${name}"]`);
    return el;
}

/** A list of cleanup functions, run in reverse order on destroy. */
export class Disposer {
    private list: Array<() => void> = [];

    add(fn: () => void): void {
        this.list.push(fn);
    }

    listen<K extends keyof HTMLElementEventMap>(
        target: HTMLElement,
        type: K,
        fn: (e: HTMLElementEventMap[K]) => void,
        options?: AddEventListenerOptions
    ): void;
    listen<K extends keyof WindowEventMap>(target: Window, type: K, fn: (e: WindowEventMap[K]) => void, options?: AddEventListenerOptions): void;
    listen(target: EventTarget, type: string, fn: (e: Event) => void, options?: AddEventListenerOptions): void {
        target.addEventListener(type, fn, options);
        this.list.push(() => target.removeEventListener(type, fn, options));
    }

    dispose(): void {
        for (const fn of this.list.splice(0).reverse()) fn();
    }
}
