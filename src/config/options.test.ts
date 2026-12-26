import { describe, expect, it } from 'vitest';
import { parseOptions } from './options';

describe('parseOptions', () => {
    it('reads data', () => {
        expect(parseOptions('?data=http://a/b.lcc').data).toBe('http://a/b.lcc');
    });

    it('returns undefined when missing or blank', () => {
        expect(parseOptions('').data).toBeUndefined();
        expect(parseOptions('?data=%20').data).toBeUndefined();
    });

    it('reads quality and lang', () => {
        expect(parseOptions('?quality=high&lang=en')).toMatchObject({ quality: 'high', lang: 'en' });
        expect(parseOptions('?language=zh').lang).toBe('zh');
    });
});
