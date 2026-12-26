import * as THREE from 'three';
import { Emitter } from './Emitter';
import { disposeLcc, setLccCamera, updateLcc } from './sdk/lccSdk';

export interface EngineEvents extends Record<string, unknown> {
    /** Every frame, before rendering. The payload is the seconds since the last frame. */
    tick: number;
    resize: { width: number; height: number };
}

/** Renderer, scene, camera and main loop. Does not depend on the UI. */
export class Engine {
    readonly canvas: HTMLCanvasElement;
    readonly renderer: THREE.WebGLRenderer;
    readonly scene = new THREE.Scene();
    readonly camera: THREE.PerspectiveCamera;
    readonly events = new Emitter<EngineEvents>();

    private container: HTMLElement;
    private resizeObserver: ResizeObserver;
    private rafId = 0;
    private lastTime = 0;
    private disposed = false;

    constructor(container: HTMLElement) {
        this.container = container;
        this.canvas = document.createElement('canvas');
        this.canvas.className = 'lv-canvas';
        container.appendChild(this.canvas);

        this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, alpha: false });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.renderer.setClearColor(0x000000, 1);

        this.camera = new THREE.PerspectiveCamera(60, 1, 0.1, 5000);
        // LCC scenes are Z-up
        this.camera.up.set(0, 0, 1);
        setLccCamera(this.camera);

        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(container);
        this.resize();
    }

    /** Changes the pixel ratio (used by quality levels). */
    setPixelRatio(ratio: number): void {
        if (this.renderer.getPixelRatio() === ratio) return;
        this.renderer.setPixelRatio(ratio);
        this.resize();
    }

    start(): void {
        if (this.rafId || this.disposed) return;
        this.lastTime = performance.now();
        const loop = (now: number) => {
            this.rafId = requestAnimationFrame(loop);
            const dt = (now - this.lastTime) / 1000;
            this.lastTime = now;
            this.events.emit('tick', dt);
            updateLcc();
            this.renderer.render(this.scene, this.camera);
        };
        this.rafId = requestAnimationFrame(loop);
    }

    stop(): void {
        cancelAnimationFrame(this.rafId);
        this.rafId = 0;
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.stop();
        this.resizeObserver.disconnect();
        this.events.clear();
        disposeLcc();
        this.renderer.dispose();
        this.canvas.remove();
    }

    private resize(): void {
        const width = Math.max(1, this.container.clientWidth);
        const height = Math.max(1, this.container.clientHeight);
        this.renderer.setSize(width, height, false);
        this.camera.aspect = width / height;
        this.camera.updateProjectionMatrix();
        this.events.emit('resize', { width, height });
    }
}
