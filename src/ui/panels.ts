import { Disposer } from './dom';

export type PanelName = 'settings' | 'controls';

interface Entry {
    panel: HTMLElement;
    button: HTMLElement;
    onOpen?: () => void;
}

/**
 * The settings and controls panels: only one is open at a time,
 * clicking outside a panel and its button closes it, and the button is highlighted while open.
 */
export class Panels {
    private readonly entries = new Map<PanelName, Entry>();
    private readonly d = new Disposer();
    private readonly listeners = new Set<() => void>();

    constructor() {
        this.d.listen(window, 'pointerdown', (e) => {
            const target = e.target as Node;
            for (const [name, entry] of this.entries) {
                if (!entry.panel.hidden && !entry.panel.contains(target) && !entry.button.contains(target)) this.close(name);
            }
        });
    }

    register(name: PanelName, panel: HTMLElement, button: HTMLElement, onOpen?: () => void): void {
        this.entries.set(name, { panel, button, onOpen });
        this.d.listen(button, 'click', () => this.toggle(name));
    }

    isOpen(name: PanelName): boolean {
        return this.entries.get(name)?.panel.hidden === false;
    }

    anyOpen(): boolean {
        return [...this.entries.keys()].some((n) => this.isOpen(n));
    }

    open(name: PanelName): void {
        for (const other of this.entries.keys()) if (other !== name) this.setOpen(other, false);
        this.setOpen(name, true);
    }

    close(name?: PanelName): void {
        if (name) this.setOpen(name, false);
        else for (const n of this.entries.keys()) this.setOpen(n, false);
    }

    toggle(name: PanelName): void {
        if (this.isOpen(name)) this.close(name);
        else this.open(name);
    }

    onChange(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    dispose(): void {
        this.d.dispose();
        this.listeners.clear();
    }

    private setOpen(name: PanelName, open: boolean): void {
        const entry = this.entries.get(name);
        if (!entry || entry.panel.hidden === !open) return;
        entry.panel.hidden = !open;
        entry.button.classList.toggle('lv-button--active', open);
        entry.button.setAttribute('aria-expanded', String(open));
        if (open) entry.onOpen?.();
        for (const l of this.listeners) l();
    }
}
