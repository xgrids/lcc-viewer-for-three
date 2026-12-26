import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';
import { corsProxy } from './vite/corsProxy';

/**
 * CDN hosts routed through the local proxy during development (these CDNs do not grant CORS access to localhost).
 * To add more hosts, set the environment variable LCCVIEWER_PROXY_HOSTS (comma-separated).
 */
const PROXY_HOSTS = ['d1zwkiggqw4fl5.cloudfront.net', 'cdn-buklcc1.xgrids.cloud', ...(process.env.LCCVIEWER_PROXY_HOSTS?.split(',').map((h) => h.trim()).filter(Boolean) ?? [])];

export default defineConfig({
    plugins: [corsProxy({ hosts: PROXY_HOSTS })],
    resolve: {
        alias: {
            '@': fileURLToPath(new URL('./src', import.meta.url))
        }
    },
    server: {
        // Lets other machines on the LAN connect by IP
        host: true,
        port: 5173
    },
    build: {
        target: 'es2022',
        sourcemap: true,
        // The LCC SDK alone is about 2.4 MB and gets its own chunk; raise the warning limit so every build does not warn
        chunkSizeWarningLimit: 3000,
        rolldownOptions: {
            output: {
                manualChunks: (id: string) => (id.includes('node_modules') ? 'vendor' : undefined)
            }
        }
    },
    test: {
        environment: 'node',
        include: ['src/**/*.{test,spec}.ts']
    }
});

