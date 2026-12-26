import { Disposer, part } from './dom';
import type { Translate } from './i18n';
import { setIcon } from './icons';
import type { RoamPort } from './ports';
import { setTip } from './toolbar';

/** Format seconds like 0:05 */
export function formatTime(seconds: number): string {
    const s = Math.max(0, Math.floor(seconds));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Camera tour playback controls:
 * - Play / pause button at the bottom left, shown only when a route exists
 * - Timeline shown while the camera is on the route (playing or paused); dragging seeks to that moment and pauses
 * Returns a cleanup function.
 */
export function initPlayback(root: HTMLElement, roam: RoamPort, t: Translate): () => void {
    const d = new Disposer();
    const group = part(root, 'playback');
    const button = part<HTMLButtonElement>(root, 'playButton');
    const icon = part(root, 'playIcon');
    const timeline = part(root, 'timeline');
    const handle = part(root, 'timelineHandle');
    const time = part(root, 'timelineTime');

    let shownPlaying: boolean | null = null;
    const render = () => {
        const s = roam.getState();
        group.hidden = !s.available;
        root.classList.toggle('lv-ui--playback', s.available);
        timeline.hidden = !s.available || !s.active;
        if (shownPlaying !== s.playing) {
            shownPlaying = s.playing;
            setIcon(icon, s.playing ? 'pause' : 'play');
            setTip(button, t(s.playing ? 'tooltip.pause' : 'tooltip.play'));
            button.classList.toggle('lv-button--active', s.playing);
        }
        const position = s.duration > 0 ? (s.time / s.duration) * 100 : 0;
        handle.style.left = `${position}%`;
        time.style.left = `${position}%`;
        time.textContent = formatTime(s.time);
    };

    d.listen(button, 'click', () => {
        roam.toggle();
        // Do not let the button keep focus; Space is still needed for play / pause and jump
        button.blur();
    });

    // Timeline dragging
    let pointerId: number | null = null;
    const scrub = (e: PointerEvent) => {
        const rect = timeline.getBoundingClientRect();
        if (rect.width <= 0) return;
        const fraction = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        roam.seek(roam.getState().duration * fraction);
    };
    const endDrag = (e: PointerEvent) => {
        if (e.pointerId !== pointerId) return;
        pointerId = null;
        time.hidden = true;
        if (timeline.hasPointerCapture(e.pointerId)) timeline.releasePointerCapture(e.pointerId);
    };
    d.listen(timeline, 'pointerdown', (e) => {
        if (pointerId !== null || e.button !== 0) return;
        e.preventDefault();
        pointerId = e.pointerId;
        timeline.setPointerCapture(e.pointerId);
        time.hidden = false;
        scrub(e);
    });
    d.listen(timeline, 'pointermove', (e) => {
        if (e.pointerId === pointerId) scrub(e);
    });
    d.listen(timeline, 'pointerup', endDrag);
    d.listen(timeline, 'pointercancel', endDrag);
    d.listen(timeline, 'lostpointercapture', endDrag);

    render();
    d.add(roam.onChange(render));
    return () => d.dispose();
}
