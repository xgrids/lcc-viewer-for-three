import { Disposer, part } from './dom';
import { LOCALES, type Locale, type Translate } from './i18n';
import { QUALITY_IDS, type CameraPort, type CollisionPort, type QualityId, type QualityPort, type ShPort } from './ports';

export interface SettingsPorts {
    camera: CameraPort;
    quality: QualityPort;
    collision: CollisionPort;
    sh: ShPort;
    /** Current language and language switching */
    language?: { locale: Locale; setLocale(locale: Locale): void };
}

/** Position of the given quality level on the slider (0..1) */
export function stopPosition(index: number): number {
    return QUALITY_IDS.length > 1 ? index / (QUALITY_IDS.length - 1) : 0;
}

/** Snap a 0..1 position to the nearest quality level */
export function nearestStop(fraction: number): number {
    const clamped = Math.min(1, Math.max(0, fraction));
    return Math.round(clamped * (QUALITY_IDS.length - 1));
}

/**
 * Settings panel:
 * - Quality: the current quality level is shown next to the title, with a stepped slider below; dragging or clicking snaps to the nearest level
 * - Collision toggle: shown only when the model has collision data
 * - Spherical harmonics toggle: shown only when the model has spherical harmonics data, off by default
 * - Frame / Reset buttons
 * Returns a cleanup function.
 */
export function initSettingsPanel(root: HTMLElement, ports: SettingsPorts, t: Translate): () => void {
    const { camera, quality, collision, sh } = ports;
    const d = new Disposer();

    // ── Quality ──
    part(root, 'qualityLabel').textContent = t('settings.quality');
    const value = part(root, 'qualityValue');
    const track = part(root, 'qualityTrack');
    const rail = part(root, 'qualityRail');
    const thumb = part(root, 'qualityThumb');
    track.setAttribute('aria-label', t('settings.quality'));
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', String(QUALITY_IDS.length - 1));
    const stops = QUALITY_IDS.map((_, i) => {
        const stop = document.createElement('div');
        stop.className = 'lv-quality__stop';
        stop.style.left = `${stopPosition(i) * 100}%`;
        rail.insertBefore(stop, thumb);
        return stop;
    });

    const renderQuality = () => {
        const level = quality.getLevel();
        const index = QUALITY_IDS.indexOf(level);
        value.textContent = t(`quality.${level}`);
        thumb.style.left = `${stopPosition(index) * 100}%`;
        stops.forEach((s, i) => s.classList.toggle('lv-quality__stop--passed', i <= index));
        track.setAttribute('aria-valuenow', String(index));
        track.setAttribute('aria-valuetext', t(`quality.${level}`));
    };

    const setFromPointer = (clientX: number) => {
        const box = rail.getBoundingClientRect();
        const index = nearestStop(box.width > 0 ? (clientX - box.left) / box.width : 0);
        quality.setLevel(QUALITY_IDS[index] as QualityId);
    };
    let dragging: number | null = null;
    d.listen(track, 'pointerdown', (e) => {
        dragging = e.pointerId;
        track.setPointerCapture?.(e.pointerId);
        setFromPointer(e.clientX);
    });
    d.listen(track, 'pointermove', (e) => {
        if (e.pointerId === dragging) setFromPointer(e.clientX);
    });
    const endDrag = (e: PointerEvent) => {
        if (e.pointerId === dragging) dragging = null;
    };
    d.listen(track, 'pointerup', endDrag);
    d.listen(track, 'pointercancel', endDrag);
    d.listen(track, 'keydown', (e) => {
        const index = QUALITY_IDS.indexOf(quality.getLevel());
        const step = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        const next = QUALITY_IDS[Math.min(QUALITY_IDS.length - 1, Math.max(0, index + step))];
        quality.setLevel(next);
    });
    renderQuality();
    d.add(quality.onChange(renderQuality));

    // ── Toggles ──
    const toggle = (el: HTMLButtonElement, on: boolean) => {
        el.classList.toggle('lv-toggle--on', on);
        el.setAttribute('aria-checked', String(on));
    };

    const collisionRow = part(root, 'collisionRow');
    const collisionToggle = part<HTMLButtonElement>(root, 'collisionToggle');
    part(root, 'collisionLabel').textContent = t('settings.collision');
    collisionToggle.setAttribute('aria-label', t('settings.collision'));
    d.listen(collisionToggle, 'click', () => collision.setEnabled(!collision.getState().enabled));
    const renderCollision = () => {
        const state = collision.getState();
        collisionRow.hidden = !state.available;
        toggle(collisionToggle, state.enabled);
    };
    renderCollision();
    d.add(collision.onChange(renderCollision));

    const shRow = part(root, 'shRow');
    const shToggle = part<HTMLButtonElement>(root, 'shToggle');
    part(root, 'shLabel').textContent = t('settings.sh');
    shToggle.setAttribute('aria-label', t('settings.sh'));
    d.listen(shToggle, 'click', () => sh.setEnabled(!sh.getState().enabled));
    const renderSh = () => {
        const state = sh.getState();
        shRow.hidden = !state.available;
        toggle(shToggle, state.enabled);
    };
    renderSh();
    d.add(sh.onChange(renderSh));

    // ── Language ──
    part(root, 'languageLabel').textContent = t('settings.language');
    const choices = part(root, 'languageChoices');
    choices.setAttribute('aria-label', t('settings.language'));
    const language = ports.language;
    choices.parentElement!.hidden = !language;
    for (const { value, label } of LOCALES) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'lv-segmented__item';
        button.textContent = label;
        button.setAttribute('role', 'radio');
        const on = language?.locale === value;
        button.classList.toggle('lv-segmented__item--on', on);
        button.setAttribute('aria-checked', String(on));
        d.listen(button, 'click', () => {
            if (language && language.locale !== value) language.setLocale(value);
        });
        choices.append(button);
    }

    // ── Frame / Reset ──
    const frame = part<HTMLButtonElement>(root, 'frameButton');
    const reset = part<HTMLButtonElement>(root, 'resetButton');
    frame.textContent = t('settings.frame');
    reset.textContent = t('settings.reset');
    d.listen(frame, 'click', () => camera.frameScene());
    d.listen(reset, 'click', () => camera.resetToOrigin());

    return () => d.dispose();
}
