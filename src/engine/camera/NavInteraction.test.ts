// @vitest-environment happy-dom
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { NavInteraction, TAP_EPSILON, type ClickTarget } from './NavInteraction';

function setup(accepts = true) {
    const canvas = document.createElement('canvas');
    Object.defineProperty(canvas, 'clientWidth', { value: 200 });
    Object.defineProperty(canvas, 'clientHeight', { value: 100 });
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0, toJSON() {} }) as DOMRect;
    const camera = new THREE.PerspectiveCamera(60, 2, 0.1, 100);
    camera.position.set(0, 0, 5);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const hit = new THREE.Vector3(1, 2, 3);
    const target = {
        acceptsClicks: () => accepts,
        onClick: vi.fn<ClickTarget['onClick']>(),
        onDoubleClick: vi.fn<ClickTarget['onDoubleClick']>()
    };
    let now = 1000;
    const nav = new NavInteraction({ canvas, camera, getPicker: () => ({ pick: () => hit.clone() }), target, now: () => now });
    return { canvas, target, nav, hit, advance: (ms: number) => (now += ms) };
}

const ptr = (type: string, x: number, y: number, extra: PointerEventInit = {}) =>
    new PointerEvent(type, { pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: y, isPrimary: true, bubbles: true, ...extra });

function click(canvas: HTMLElement, x: number, y: number, extra: PointerEventInit = {}) {
    canvas.dispatchEvent(ptr('pointerdown', x, y, extra));
    window.dispatchEvent(ptr('pointerup', x, y, extra));
}

describe('NavInteraction', () => {
    it('reports a click on the model with modifier keys', () => {
        const { canvas, target, hit } = setup();
        click(canvas, 100, 50, { shiftKey: true });
        expect(target.onClick).toHaveBeenCalledOnce();
        expect(target.onClick.mock.calls[0][0].equals(hit)).toBe(true);
        expect(target.onClick.mock.calls[0][1]).toEqual({ shift: true, ctrl: false });
    });

    it('does not treat a drag as a click', () => {
        const { canvas, target } = setup();
        canvas.dispatchEvent(ptr('pointerdown', 100, 50));
        canvas.dispatchEvent(ptr('pointermove', 100 + TAP_EPSILON, 50));
        window.dispatchEvent(ptr('pointerup', 100 + TAP_EPSILON, 50));
        expect(target.onClick).not.toHaveBeenCalled();
    });

    it('detects a double click and suppresses the second single click', () => {
        const { canvas, target, advance } = setup();
        click(canvas, 100, 50);
        advance(150);
        click(canvas, 103, 52);
        expect(target.onDoubleClick).toHaveBeenCalledOnce();
        expect(target.onClick).toHaveBeenCalledOnce();
    });

    it('two slow clicks are two single clicks', () => {
        const { canvas, target, advance } = setup();
        click(canvas, 100, 50);
        advance(400);
        click(canvas, 100, 50);
        expect(target.onDoubleClick).not.toHaveBeenCalled();
        expect(target.onClick).toHaveBeenCalledTimes(2);
    });

    it('ignores right clicks, multi-touch and modes that take no clicks', () => {
        const { canvas, target } = setup();
        click(canvas, 100, 50, { button: 2 });
        canvas.dispatchEvent(ptr('pointerdown', 100, 50, { pointerType: 'touch' }));
        canvas.dispatchEvent(ptr('pointerdown', 120, 50, { pointerType: 'touch', pointerId: 2, isPrimary: false }));
        window.dispatchEvent(ptr('pointerup', 100, 50, { pointerType: 'touch' }));
        window.dispatchEvent(ptr('pointerup', 120, 50, { pointerType: 'touch', pointerId: 2 }));
        expect(target.onClick).not.toHaveBeenCalled();

        const g = setup(false);
        click(g.canvas, 100, 50);
        expect(g.target.onClick).not.toHaveBeenCalled();
    });
});
