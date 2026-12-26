import { describe, expect, it } from 'vitest';
import { createTranslator, resolveLocale } from './i18n';

describe('resolveLocale', () => {
    it('url first, then the saved choice, then the browser', () => {
        expect(resolveLocale('en', 'zh-CN', 'zh')).toBe('en');
        expect(resolveLocale(undefined, 'zh-CN', 'en')).toBe('en');
        expect(resolveLocale(undefined, 'zh-CN', null)).toBe('zh');
        expect(resolveLocale(undefined, 'fr-FR', null)).toBe('en');
    });
});

describe('i18n', () => {
    it('picks zh for Chinese and en otherwise', () => {
        expect(resolveLocale(undefined, 'zh-CN')).toBe('zh');
        expect(resolveLocale(undefined, 'en-US')).toBe('en');
        expect(resolveLocale('en', 'zh-CN')).toBe('en');
        expect(resolveLocale(undefined, undefined)).toBe('en');
    });

    it('fills parameters', () => {
        expect(createTranslator('zh')('load.failed', { message: 'x' })).toBe('加载失败：x');
        expect(createTranslator('en')('settings.reset')).toBe('Reset');
    });
});
