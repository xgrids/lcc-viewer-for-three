/** Minimal typed event bus. The engine notifies the UI through it without depending on the UI directly. */
export class Emitter<Events extends Record<string, unknown>> {
    private handlers = new Map<keyof Events, Set<(payload: never) => void>>();

    on<K extends keyof Events>(type: K, handler: (payload: Events[K]) => void): () => void {
        let set = this.handlers.get(type);
        if (!set) {
            set = new Set();
            this.handlers.set(type, set);
        }
        set.add(handler as (payload: never) => void);
        return () => this.off(type, handler);
    }

    off<K extends keyof Events>(type: K, handler: (payload: Events[K]) => void): void {
        this.handlers.get(type)?.delete(handler as (payload: never) => void);
    }

    emit<K extends keyof Events>(type: K, payload: Events[K]): void {
        // Iterate over a copy so a handler can unsubscribe inside its callback
        for (const handler of Array.from(this.handlers.get(type) ?? [])) {
            (handler as (payload: Events[K]) => void)(payload);
        }
    }

    clear(): void {
        this.handlers.clear();
    }
}
