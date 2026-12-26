/** Viewer startup options. Kept free of imports so it is easy to test on its own and to export as a public type. */
export interface ViewerOptions {
    /** Model URL (.lcc / .lcc2 / .ply / directory), from the URL parameter `data` */
    data?: string;
    /** Initial quality level performance / default / high / max, from the URL parameter `quality`; defaults to the last choice */
    quality?: string;
    /** UI language zh / en, from the URL parameter `lang`; defaults to the browser language */
    lang?: string;
    /** URL of the poster image shown while loading, from the URL parameter `poster` */
    poster?: string;
    /** URL of the scene settings file settings.json (initial camera, animations), from the URL parameter `settings`; defaults to settings.json in the model's directory */
    settings?: string;
}

/** Parses startup options from a URL query string. */
export function parseOptions(search: string): ViewerOptions {
    const params = new URLSearchParams(search);
    const read = (name: string) => params.get(name)?.trim() || undefined;
    return {
        data: read('data'),
        quality: read('quality'),
        lang: read('lang') ?? read('language'),
        poster: read('poster'),
        settings: read('settings')
    };
}
