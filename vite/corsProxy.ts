import type { Plugin } from 'vite';

/**
 * CORS proxy for development.
 *
 * Production CDNs do not grant CORS access to localhost, so the browser blocks the requests.
 * During development, fetch / XHR requests to these hosts are rewritten to the local dev server's `/__cors-proxy?url=...`,
 * which fetches the resource and passes it to the browser. Only active in `pnpm dev`; production builds do not include it.
 */
export interface CorsProxyOptions {
    /** Hosts to proxy: exact matches or their subdomains */
    hosts: string[];
    /** Proxy path, defaults to /__cors-proxy */
    proxyPath?: string;
}

export function corsProxy(options: CorsProxyOptions): Plugin {
    const { hosts, proxyPath = '/__cors-proxy' } = options;
    const allowed = (hostname: string) => hosts.some((h) => hostname === h || hostname.endsWith('.' + h));

    return {
        name: 'lccviewer-cors-proxy',
        apply: 'serve',

        configureServer(server) {
            server.middlewares.use(proxyPath, async (req, res) => {
                const target = new URL(req.url ?? '', 'http://localhost').searchParams.get('url');
                if (!target) {
                    res.statusCode = 400;
                    res.end('Missing ?url= parameter');
                    return;
                }
                let parsed: URL;
                try {
                    parsed = new URL(target);
                } catch {
                    res.statusCode = 400;
                    res.end('Bad url');
                    return;
                }
                // Only forward https hosts on the list, so the dev server is not an open proxy
                if (parsed.protocol !== 'https:' || !allowed(parsed.hostname)) {
                    res.statusCode = 403;
                    res.end('Host not allowed');
                    return;
                }
                try {
                    const range = req.headers.range;
                    const response = await fetch(parsed, range ? { headers: { range } } : undefined);
                    res.setHeader('Access-Control-Allow-Origin', '*');
                    res.statusCode = response.status;
                    for (const name of ['content-type', 'content-range', 'accept-ranges']) {
                        const value = response.headers.get(name);
                        if (value) res.setHeader(name, value);
                    }
                    res.end(Buffer.from(await response.arrayBuffer()));
                } catch (e) {
                    res.statusCode = 502;
                    res.end(`Proxy fetch failed: ${e instanceof Error ? e.message : String(e)}`);
                }
            });
        },

        transformIndexHtml() {
            return [
                {
                    tag: 'script',
                    injectTo: 'head-prepend',
                    children: `
(function () {
    var HOSTS = ${JSON.stringify(hosts)};
    var PROXY = ${JSON.stringify(proxyPath)};
    function shouldProxy(url) {
        try {
            var u = new URL(url, location.href);
            return u.protocol === 'https:' && HOSTS.some(function (h) { return u.hostname === h || u.hostname.endsWith('.' + h); });
        } catch (e) { return false; }
    }
    function toProxy(url) { return PROXY + '?url=' + encodeURIComponent(new URL(url, location.href).href); }
    var originalFetch = window.fetch;
    window.fetch = function (input, init) {
        var url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
        if (!shouldProxy(url)) return originalFetch.call(this, input, init);
        if (input instanceof Request) return originalFetch.call(this, new Request(toProxy(url), input), init);
        return originalFetch.call(this, toProxy(url), init);
    };
    var originalOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
        if (typeof url === 'string' && shouldProxy(url)) arguments[1] = toProxy(url);
        return originalOpen.apply(this, arguments);
    };
})();
`
                }
            ];
        }
    };
}
