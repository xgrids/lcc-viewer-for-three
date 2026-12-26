import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

/**
 * Library build: bundles the viewer as an ES module for embedding in other pages.
 * three and the LCC SDK are not bundled; the consumer installs them (a page can have only one copy of three).
 */
export default defineConfig({
    resolve: {
        alias: {
            '@': fileURLToPath(new URL('./src', import.meta.url))
        }
    },
    build: {
        outDir: 'dist-lib',
        emptyOutDir: true,
        sourcemap: true,
        target: 'es2022',
        lib: {
            entry: fileURLToPath(new URL('./src/index.ts', import.meta.url)),
            formats: ['es'],
            fileName: () => 'lccviewer.js',
            cssFileName: 'lccviewer'
        },
        rolldownOptions: {
            external: [/^three($|\/)/, '@xgrids-sdk/lcc-sdk-three']
        }
    }
});
