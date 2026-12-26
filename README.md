# lccviewer

English | [简体中文](README.zh-CN.md)

A lightweight web viewer for LCC scenes (`.lcc` / `.lcc2`) and PLY Gaussian splats (`.ply` / `.ply.gz`), built on Three.js and the LCC SDK. The UI is plain TypeScript with no UI framework. It can be deployed as a standalone page or embedded in your own page as a library.

Features:

- Camera modes: pivot / first-person / walk (walk needs collision data in the model)
- Settings panel: quality (performance / default / high / max), collision, spherical harmonics (shown only when the model has SH data, off by default), language, frame (fit the whole model), reset (back to the initial camera)
- Controls panel: the controls of the current mode; on desktop a second page lists the global shortcuts
- Click navigation: pivot sets the focus on click; first-person flies to the clicked point; walk walks there on click and runs there on double-click
- Gaming controls (desktop): turned on automatically by WASD, toggled with `G`; locks the mouse while on
- Camera tour: plays the tour from `settings.json` after loading, or a default tour when there is none; play / pause button and timeline at the bottom left; any interaction with the view stops it and hands control back
- Loading poster, button tooltips, Chinese and English UI, mobile support

## Quick start

Requirements: Node.js 26 or later, pnpm 12 or later.

```bash
pnpm install
pnpm dev
```

Open `http://127.0.0.1:5173/?data=<model url>`.

Serve local models with a static server that allows CORS:

```bash
cd <model folder>
npx http-server --port 3333 --cors
```

Then open `http://127.0.0.1:5173/?data=http://127.0.0.1:3333/<folder>/meta.lcc2`.

During development, requests to the https hosts listed in `PROXY_HOSTS` in `vite.config.ts` go through the local dev server so the browser does not block them for CORS. To add more hosts, set the environment variable `LCCVIEWER_PROXY_HOSTS` (comma-separated). Production builds have no such proxy; the file server must allow CORS itself.

## URL parameters

| Parameter | Description |
|---|---|
| `data` | Model URL. URLs ending in `.lcc` / `.lcc2` / `.ply` / `.ply.gz` are used as is; anything else is treated as a folder and `meta.lcc` is appended |
| `quality` | Initial quality `performance` / `default` / `high` / `max`. Defaults to the last choice, otherwise `default` on desktop and `performance` on mobile |
| `lang` | UI language `zh` / `en`. Defaults to the browser language |
| `poster` | URL of the poster image shown while loading |
| `settings` | URL of the scene settings `settings.json`. Defaults to `settings.json` next to the model |

## Scene settings: settings.json

Put it next to the model, or point to it with `?settings=`. Models open fine without it, and every field is optional.

Example: the initial camera stands 1.6 m high looking along +X; after loading, the tour walks around a 4 m square and loops every 12 seconds.

```json
{
    "version": 2,
    "upAxis": "z",
    "startMode": "animTrack",
    "cameras": [
        {
            "initial": {
                "position": [0, 1.6, 0],
                "target": [4, 1.6, 0],
                "fov": 60
            }
        }
    ],
    "animTracks": [
        {
            "name": "tour",
            "duration": 12,
            "frameRate": 30,
            "loopMode": "repeat",
            "interpolation": "spline",
            "smoothness": 1,
            "keyframes": {
                "times": [0, 90, 180, 270],
                "values": {
                    "position": [0, 1.6, 0, 4, 1.6, 0, 4, 1.6, 4, 0, 1.6, 4],
                    "target": [4, 1.6, 0, 4, 1.6, 4, 0, 1.6, 4, 0, 1.6, 0],
                    "fov": [60, 60, 60, 60]
                }
            }
        }
    ]
}
```

| Field | Description |
|---|---|
| `version` | Use `2` |
| `upAxis` | The up axis in the model file: `"x"` / `"-x"` / `"y"` / `"-y"` / `"z"` / `"-z"`. The viewer is Z-up; for any other value the model is rotated on load so that axis points up. Defaults to `"-y"` for PLY and `"z"` for lcc / lcc2 |
| `cameras[0].initial` | Initial camera: `position` is the camera position, `target` the point it looks at, `fov` the field of view in degrees. Reset camera (`R`) returns here. Without it the viewer frames the whole model |
| `startMode` | `"animTrack"`: play `animTracks[0]` after loading. Missing or any other value: play the default tour (a figure-eight inside a space, an orbit around an object) |
| `animTracks[].duration` | Tour length in seconds |
| `animTracks[].frameRate` | Frames per second; `keyframes.times` is in frames |
| `animTracks[].loopMode` | `"none"` stops on the last frame; `"repeat"` loops from the last keyframe back to the first; `"pingpong"` plays back and forth |
| `animTracks[].smoothness` | Smoothing between keyframes, `0` straight lines to `1` smooth |
| `animTracks[].interpolation` | Use `"spline"` |
| `keyframes.times` | Time of each keyframe, in frames |
| `keyframes.values.position` / `target` | Camera position / look-at point of each keyframe, 3 numbers per keyframe, one after another |
| `keyframes.values.fov` | Field of view of each keyframe in degrees, 1 number per keyframe |

Coordinates: positions in `settings.json` are Y-up scene coordinates. They map to model file coordinates as follows:

| Model format | A point (X, Y, Z) in the model file is written as |
|---|---|
| lcc / lcc2 (file is Z-up) | `[X, Z, -Y]` |
| PLY | `[-X, -Y, Z]` |

The `upAxis` rotation is applied after this, so the camera and the tour rotate together with the model.

To change only the model orientation, this is enough:

```json
{ "version": 2, "upAxis": "y" }
```

## Controls

Desktop:

| Input | Pivot | First-person | First-person + gaming | Walk | Walk + gaming |
|---|---|---|---|---|---|
| Click | Set focus | Fly to | - | Walk to | - |
| Double-click | Set focus | Switch to pivot on that point | - | Run to | - |
| Left drag | Orbit | Look around | - | Look around | - |
| Mouse move (locked) | - | - | Look around | - | Look around |
| Right drag | Pan | Pan | - | - | - |
| Wheel | Zoom | Forward / back | Forward / back | - | - |
| W A S D | - | Move | Move | Move | Move |
| Q / E | - | Down / up | Down / up | - | - |
| Shift / Ctrl | - | Faster / slower | Faster / slower | Run / walk slowly | Run / walk slowly |
| Space | - | - | - | - | Jump |
| Esc | - | - | Release mouse | Exit walk | Release mouse |

Mobile:

| Input | Pivot | First-person | Walk |
|---|---|---|---|
| Tap | Set focus | Fly to | Walk to |
| Double-tap | Set focus | Switch to pivot on that point | Run to |
| One-finger drag | Orbit | Look around | Look around |
| Two-finger drag | Pan | - | - |
| Pinch | Zoom | Forward / back | - |

Global shortcuts:

| Key | Action |
|---|---|
| `1` / `2` | Pivot / first-person |
| `3` | Toggle walk |
| `G` | Toggle gaming controls |
| `V` | Toggle collision |
| `Space` | Play / pause the tour |
| `F` | Frame the scene (fit the whole model) |
| `R` | Reset camera (back to the initial camera) |
| `H` / `Shift + H` | Open the controls panel / global shortcuts |
| `Esc` | Close panels, stop navigation, exit walk |

## Embedding in your page

```bash
pnpm build:lib   # output in dist-lib/
```

```ts
import { createViewer } from 'lccviewer';
import 'lccviewer/style.css';

const viewer = createViewer(document.getElementById('box')!, {
    data: 'https://example.com/scene/meta.lcc2',
    quality: 'default',
    lang: 'en'
});

viewer.camera.setMode('walk');
viewer.camera.frameScene();
viewer.camera.resetToOrigin();
viewer.camera.setCollision(false);
viewer.quality.setLevel('high');
viewer.destroy();
```

`three` and `@xgrids-sdk/lcc-sdk-three` are not bundled; install them in your project. The container needs a width and height; the viewer fills it.

## Commands

| Command | Description |
|---|---|
| `pnpm dev` | Dev server |
| `pnpm build` | Build the standalone page into `dist/` |
| `pnpm build:lib` | Build the library into `dist-lib/` |
| `pnpm check` | Type check |
| `pnpm test` | Unit tests |
| `pnpm lint` | Lint |
| `pnpm format` | Format |

Commit messages use `[type] subject`, e.g. `[feat] add walk mode`. check, lint and test run automatically before push.

## License

The code of this project is MIT-licensed, see [LICENSE](LICENSE). Some files are ported from MIT-licensed open-source code; their original copyright notices are in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

The `@xgrids-sdk/lcc-sdk-three` dependency has its own SDK license (see `LICENSE.txt` in that package) and is not MIT-licensed.
