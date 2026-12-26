# lccviewer

[English](README.md) | 简体中文

LCC 模型（`.lcc` / `.lcc2`）和 PLY 高斯模型（`.ply` / `.ply.gz`）的轻量在线查看器，基于 Three.js 和 LCC SDK，界面是原生 TypeScript，没有界面框架。可以单独部署成页面，也可以作为库嵌进自己的页面。

功能：

- 相机模式：枢轴 / 第一人称 / 行走（行走需要模型带碰撞数据）
- 设置面板：画质（性能 / 默认 / 高 / 最高）、碰撞、球谐（模型有球谐数据时才显示，默认关）、语言、适应（看全模型）、重置（回到初始相机）
- 操作面板：列出当前模式的操作；电脑上另有一页通用快捷键
- 点击导航：枢轴单击设焦点；第一人称单击飞过去；行走单击走过去、双击跑过去
- 游戏控制（电脑）：按 WASD 自动打开，按 `G` 开关，打开后锁定鼠标
- 运镜：加载完自动播放 `settings.json` 里的运镜，没有时播默认运镜；左下角播放 / 暂停和时间轴，在画面上操作就停下交还给用户
- 加载海报、按钮悬停提示、中英文界面、支持手机

## 快速开始

环境：Node.js 26 及以上，pnpm 12 及以上。

```bash
pnpm install
pnpm dev
```

打开 `http://127.0.0.1:5173/?data=<模型地址>`。

本地模型用支持跨域的静态服务提供：

```bash
cd <模型所在目录>
npx http-server --port 3333 --cors
```

然后打开 `http://127.0.0.1:5173/?data=http://127.0.0.1:3333/<目录>/meta.lcc2`。

开发时，`vite.config.ts` 里 `PROXY_HOSTS` 列出的 https 域名会经本地 dev server 转发，避免跨域被拦；要加别的域名，设环境变量 `LCCVIEWER_PROXY_HOSTS`（逗号分隔）。打包后的版本没有这个转发，需要文件服务器自己允许跨域。

## URL 参数

| 参数 | 说明 |
|---|---|
| `data` | 模型地址。以 `.lcc` / `.lcc2` / `.ply` / `.ply.gz` 结尾的直接用；其余当目录，自动补 `meta.lcc` |
| `quality` | 初始画质 `performance` / `default` / `high` / `max`；不填时用上次的选择，默认电脑 `default`、手机 `performance` |
| `lang` | 界面语言 `zh` / `en`；不填时跟随浏览器 |
| `poster` | 加载时显示的海报图地址 |
| `settings` | 场景设置 `settings.json` 的地址；不填时读模型同目录下的 `settings.json` |

## 场景设置 settings.json

放在模型同目录下，或用 `?settings=` 指定地址。没有这个文件也能打开模型，文件里的字段也都可以不写。

示例：初始相机站在 1.6 米高处朝 +X 看；加载完播放运镜，沿 4 米见方的正方形走一圈，12 秒循环。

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

| 字段 | 说明 |
|---|---|
| `version` | 写 `2` |
| `upAxis` | 模型文件里朝上的轴：`"x"` / `"-x"` / `"y"` / `"-y"` / `"z"` / `"-z"`。查看器是 Z 朝上，不是 `"z"` 时加载时把这个轴转到朝上。不写时 PLY 当作 `"-y"`，lcc / lcc2 当作 `"z"` |
| `cameras[0].initial` | 初始相机：`position` 相机位置，`target` 看向的点，`fov` 视场角（度）。重置相机（`R`）也回到这里。不写时看全模型 |
| `startMode` | `"animTrack"`：加载完播放 `animTracks[0]`；不写或其他值：播放默认运镜（在场景里走 8 字，看物体时绕着转） |
| `animTracks[].duration` | 运镜时长（秒） |
| `animTracks[].frameRate` | 每秒帧数，`keyframes.times` 以帧为单位 |
| `animTracks[].loopMode` | `"none"` 播完停在最后一帧；`"repeat"` 从最后一个关键帧接回第一个循环；`"pingpong"` 来回播放 |
| `animTracks[].smoothness` | 关键帧之间的平滑程度，`0` 走折线，`1` 平滑 |
| `animTracks[].interpolation` | 写 `"spline"` |
| `keyframes.times` | 每个关键帧的时间（帧） |
| `keyframes.values.position` / `target` | 每个关键帧的相机位置 / 看向的点，每帧 3 个数，依次排开 |
| `keyframes.values.fov` | 每个关键帧的视场角（度），每帧 1 个数 |

坐标：`settings.json` 里的坐标是 Y 朝上的场景坐标，和模型文件坐标的对应关系：

| 模型格式 | 模型文件里的点 (X, Y, Z) 写成 |
|---|---|
| lcc / lcc2（文件 Z 朝上） | `[X, Z, -Y]` |
| PLY | `[-X, -Y, Z]` |

`upAxis` 的旋转在这之后，相机和运镜跟着模型一起转。

只改模型朝向时，最少写成：

```json
{ "version": 2, "upAxis": "y" }
```

## 操作

电脑：

| 操作 | 枢轴 | 第一人称 | 第一人称 + 游戏控制 | 行走 | 行走 + 游戏控制 |
|---|---|---|---|---|---|
| 单击 | 设置焦点 | 飞至 | - | 走到 | - |
| 双击 | 设置焦点 | 切到枢轴看该点 | - | 跑到 | - |
| 左键拖动 | 环绕 | 环顾 | - | 环顾 | - |
| 移动鼠标（锁定后） | - | - | 环顾 | - | 环顾 |
| 右键拖动 | 平移 | 平移 | - | - | - |
| 滚轮 | 缩放 | 前后 | 前后 | - | - |
| W A S D | - | 移动 | 移动 | 移动 | 移动 |
| Q / E | - | 下 / 上 | 下 / 上 | - | - |
| Shift / Ctrl | - | 加速 / 减速 | 加速 / 减速 | 跑 / 慢走 | 跑 / 慢走 |
| 空格 | - | - | - | - | 跳 |
| Esc | - | - | 释放鼠标 | 退出行走 | 释放鼠标 |

手机：

| 操作 | 枢轴 | 第一人称 | 行走 |
|---|---|---|---|
| 点击 | 设置焦点 | 飞至 | 走到 |
| 双击 | 设置焦点 | 切到枢轴看该点 | 跑到 |
| 单指拖动 | 环绕 | 环顾 | 环顾 |
| 双指拖动 | 平移 | - | - |
| 双指捏合 | 缩放 | 前后 | - |

通用快捷键：

| 键 | 作用 |
|---|---|
| `1` / `2` | 枢轴 / 第一人称 |
| `3` | 切换行走 |
| `G` | 切换游戏控制 |
| `V` | 切换碰撞 |
| `空格` | 播放 / 暂停运镜 |
| `F` | 适应场景（看全模型） |
| `R` | 重置相机（回到初始相机） |
| `H` / `Shift + H` | 打开操作面板 / 通用快捷键 |
| `Esc` | 关闭面板、停下导航、退出行走 |

## 嵌入到自己的页面

```bash
pnpm build:lib   # 产物在 dist-lib/
```

```ts
import { createViewer } from 'lccviewer';
import 'lccviewer/style.css';

const viewer = createViewer(document.getElementById('box')!, {
    data: 'https://example.com/scene/meta.lcc2',
    quality: 'default',
    lang: 'zh'
});

viewer.camera.setMode('walk');
viewer.camera.frameScene();
viewer.camera.resetToOrigin();
viewer.camera.setCollision(false);
viewer.quality.setLevel('high');
viewer.destroy();
```

`three` 和 `@xgrids-sdk/lcc-sdk-three` 不打进包里，需要使用方安装。容器要有宽高，查看器会铺满它。

## 命令

| 命令 | 作用 |
|---|---|
| `pnpm dev` | 开发服务 |
| `pnpm build` | 构建独立页面，产物在 `dist/` |
| `pnpm build:lib` | 构建库，产物在 `dist-lib/` |
| `pnpm check` | 类型检查 |
| `pnpm test` | 单元测试 |
| `pnpm lint` | 代码检查 |
| `pnpm format` | 格式化 |

提交信息格式 `[type] subject`，例如 `[feat] add walk mode`。推送前会自动跑 check、lint、test。

## 许可证

本项目代码使用 MIT 许可，见 [LICENSE](LICENSE)。部分文件移植自 MIT 许可的开源代码，原版权声明见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。

依赖的 `@xgrids-sdk/lcc-sdk-three` 使用它自己的 SDK 许可（见该包内的 `LICENSE.txt`），不属于 MIT。
