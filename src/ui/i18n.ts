/**
 * UI text. Only Chinese and English, picked by ?lang= or the browser language.
 * Camera mode names follow this project's naming.
 */

const zh = {
    'camera.pivot': '枢轴',
    'camera.first-person': '第一人称',
    'camera.walk': '行走',
    'tooltip.settings': '设置',
    'tooltip.controls': '操作',
    'tooltip.fullscreen': '全屏',
    'tooltip.exit-fullscreen': '退出全屏',
    'tooltip.play': '播放漫游',
    'tooltip.pause': '暂停',
    close: '关闭',
    'settings.quality': '画质',
    'quality.performance': '性能',
    'quality.default': '默认',
    'quality.high': '高',
    'quality.max': '最高',
    'settings.collision': '碰撞',
    'settings.sh': '球谐',
    'settings.gaming-controls': '游戏控制',
    'settings.frame': '适应',
    'settings.reset': '重置',
    'settings.language': '语言',
    'help.tab.global': '通用',
    'help.action.orbit': '环绕',
    'help.action.pan': '平移',
    'help.action.zoom': '缩放',
    'help.action.set-focus': '设置焦点',
    'help.action.fly-to': '飞至',
    'help.action.fly-to-point': '飞至该点',
    'help.action.walk-to': '走到',
    'help.action.run-to': '跑到',
    'help.action.look-around': '环顾',
    'help.action.move': '移动',
    'help.action.vertical': '垂直',
    'help.action.forward-back': '前后',
    'help.action.jump': '跳跃',
    'help.action.run-slow': '奔跑 / 慢走',
    'help.action.focus-point': '焦点',
    'help.action.frame-scene': '适应场景',
    'help.action.reset-camera': '重置相机',
    'help.action.orbit-mode': '枢轴',
    'help.action.fly-mode': '第一人称',
    'help.action.toggle-walk': '切换行走',
    'help.action.toggle-gaming': '切换游戏控制',
    'help.action.toggle-collision': '切换碰撞',
    'help.action.toggle-controls': '切换操作',
    'help.action.global-controls': '通用控制',
    'help.action.exit-cancel': '退出 / 取消',
    'help.action.release-mouse': '释放鼠标',
    'help.action.exit-walk': '退出行走',
    'help.action.play-pause': '播放 / 暂停',
    'help.key.click': '单击',
    'help.key.double-click': '双击',
    'help.key.left-drag': '左键拖动',
    'help.key.right-drag': '右键拖动',
    'help.key.wheel': '滚轮',
    'help.key.mouse': '移动鼠标',
    'help.key.double-tap': '双击',
    'help.key.tap': '点击',
    'help.key.touch-drag': '触摸 + 拖动',
    'help.key.one-finger-drag': '单指拖动',
    'help.key.two-finger-drag': '双指拖动',
    'help.key.pinch': '捏合',
    'help.key.joystick': '摇杆',
    'help.key.space': '空格',
    'help.key.esc': 'Esc',
    'load.missing': '缺少模型地址，请在网址后加 ?data=<模型地址>',
    'load.failed': '加载失败：{message}'
} as const;

export type MessageKey = keyof typeof zh;

const en: Record<MessageKey, string> = {
    'camera.pivot': 'Orbit',
    'camera.first-person': 'First Person',
    'camera.walk': 'Walk',
    'tooltip.settings': 'Settings',
    'tooltip.controls': 'Controls',
    'tooltip.fullscreen': 'Fullscreen',
    'tooltip.exit-fullscreen': 'Exit Fullscreen',
    'tooltip.play': 'Play Tour',
    'tooltip.pause': 'Pause',
    close: 'Close',
    'settings.quality': 'Quality',
    'quality.performance': 'Performance',
    'quality.default': 'Default',
    'quality.high': 'High',
    'quality.max': 'Max',
    'settings.collision': 'Collision',
    'settings.sh': 'Spherical Harmonics',
    'settings.gaming-controls': 'Gaming Controls',
    'settings.frame': 'Frame',
    'settings.reset': 'Reset',
    'settings.language': 'Language',
    'help.tab.global': 'Global',
    'help.action.orbit': 'Orbit',
    'help.action.pan': 'Pan',
    'help.action.zoom': 'Zoom',
    'help.action.set-focus': 'Set Focus',
    'help.action.fly-to': 'Fly To',
    'help.action.fly-to-point': 'Fly to Point',
    'help.action.walk-to': 'Walk To',
    'help.action.run-to': 'Run To',
    'help.action.look-around': 'Look Around',
    'help.action.move': 'Move',
    'help.action.vertical': 'Vertical',
    'help.action.forward-back': 'Forward / Back',
    'help.action.jump': 'Jump',
    'help.action.run-slow': 'Run / Slow',
    'help.action.focus-point': 'Focus Point',
    'help.action.frame-scene': 'Frame Scene',
    'help.action.reset-camera': 'Reset Camera',
    'help.action.orbit-mode': 'Orbit',
    'help.action.fly-mode': 'First Person',
    'help.action.toggle-walk': 'Toggle Walk',
    'help.action.toggle-gaming': 'Toggle Gaming Controls',
    'help.action.toggle-collision': 'Toggle Collision',
    'help.action.toggle-controls': 'Toggle Controls',
    'help.action.global-controls': 'Global Controls',
    'help.action.exit-cancel': 'Exit / Cancel',
    'help.action.release-mouse': 'Release Mouse',
    'help.action.exit-walk': 'Exit Walk',
    'help.action.play-pause': 'Play / Pause',
    'help.key.click': 'Click',
    'help.key.double-click': 'Double-click',
    'help.key.left-drag': 'Left Drag',
    'help.key.right-drag': 'Right Drag',
    'help.key.wheel': 'Wheel',
    'help.key.mouse': 'Move Mouse',
    'help.key.double-tap': 'Double-tap',
    'help.key.tap': 'Tap',
    'help.key.touch-drag': 'Touch + Drag',
    'help.key.one-finger-drag': 'One Finger Drag',
    'help.key.two-finger-drag': 'Two Finger Drag',
    'help.key.pinch': 'Pinch',
    'help.key.joystick': 'Joystick',
    'help.key.space': 'Space',
    'help.key.esc': 'Esc',
    'load.missing': 'No model given. Add ?data=<model url> to the address',
    'load.failed': 'Failed to load: {message}'
};

export type Locale = 'zh' | 'en';
export type Translate = (key: MessageKey, params?: Record<string, string>) => string;

/** Available languages and the names shown in the language list (Chinese and English only) */
export const LOCALES: readonly { value: Locale; label: string }[] = [
    { value: 'zh', label: '简体中文' },
    { value: 'en', label: 'English' }
];

const toLocale = (value: string | null | undefined): Locale | undefined => {
    const v = (value || '').toLowerCase();
    if (!v) return undefined;
    return v.startsWith('zh') ? 'zh' : 'en';
};

/**
 * Pick the language:
 * the URL lang / language parameter first, then the user's last manual choice, then the browser language (Chinese for Chinese, English otherwise).
 */
export function resolveLocale(lang: string | undefined, browserLanguage: string | undefined, saved?: string | null): Locale {
    return toLocale(lang) ?? toLocale(saved) ?? (toLocale(browserLanguage) === 'zh' ? 'zh' : 'en');
}

export function createTranslator(locale: Locale): Translate {
    const table: Record<MessageKey, string> = locale === 'zh' ? zh : en;
    return (key, params) => {
        let text = table[key];
        if (params) for (const [k, v] of Object.entries(params)) text = text.replace(`{${k}}`, v);
        return text;
    };
}
