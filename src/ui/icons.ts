/**
 * Icons are SVG files in ./icons.
 * They are drawn as a CSS mask: the SVG is the mask and the color comes from currentColor.
 */
import closeUrl from './icons/close.svg';
import exitFullscreenUrl from './icons/exit_fullscreen.svg';
import firstPersonUrl from './icons/first_person_view.svg';
import fullscreenUrl from './icons/fullscreen.svg';
import helpUrl from './icons/help_info.svg';
import pivotUrl from './icons/pivot_mode.svg';
import settingUrl from './icons/set_v2.svg';
import pauseUrl from './icons/viewpoint_pause.svg';
import playUrl from './icons/viewpoint_play.svg';
import walkUrl from './icons/walk_mode.svg';

const ICONS = {
    pivot: pivotUrl,
    'first-person': firstPersonUrl,
    walk: walkUrl,
    setting: settingUrl,
    controls: helpUrl,
    fullscreen: fullscreenUrl,
    'exit-fullscreen': exitFullscreenUrl,
    close: closeUrl,
    play: playUrl,
    pause: pauseUrl
} as const;

export type IconName = keyof typeof ICONS;

/** Turn an element into the given icon (the element needs the lv-icon class). */
export function setIcon(el: HTMLElement, name: IconName): void {
    const url = `url("${ICONS[name]}")`;
    el.style.maskImage = url;
    el.style.setProperty('-webkit-mask-image', url);
    el.dataset.icon = name;
}

export function createIcon(name: IconName): HTMLElement {
    const el = document.createElement('i');
    el.className = 'lv-icon';
    el.setAttribute('aria-hidden', 'true');
    setIcon(el, name);
    return el;
}
