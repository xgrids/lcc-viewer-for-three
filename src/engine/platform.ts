/** Runtime platform. Controls feel and quality are tuned with separate parameter sets for mobile and PC. */
export type Platform = 'mobile' | 'pc';

let cached: Platform | undefined;

/** Counts as mobile when input is mainly by finger (phones, tablets). The result is cached for the page lifetime. */
export function detectPlatform(): Platform {
    if (cached) return cached;
    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    // Safari on iPadOS 13+ reports itself as Macintosh; fall back to the touch point count
    const touchMac = /Macintosh/.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1;
    cached = coarse || touchMac || /Android|iPhone|iPad|iPod|Mobile/i.test(ua) ? 'mobile' : 'pc';
    return cached;
}

export function isMobile(): boolean {
    return detectPlatform() === 'mobile';
}
