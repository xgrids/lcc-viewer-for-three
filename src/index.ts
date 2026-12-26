/**
 * Public entry point: import from here when embedding the viewer in your own page.
 *
 * ```ts
 * import { createViewer } from 'lccviewer';
 * import 'lccviewer/style.css';
 * const viewer = createViewer(document.getElementById('box')!, { data: 'https://.../meta.lcc' });
 * ```
 */
export { createViewer, type Viewer } from './viewer';
export type { ViewerOptions } from './config/options';
export type { CameraMode } from './engine/camera/types';
export type { QualityLevel } from './engine/quality/presets';
