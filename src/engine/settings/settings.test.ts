import { describe, expect, it } from 'vitest';
import { RoamAnimation } from '../animation/roamTrack';
import { importSettings, loadSettings, readUpAxis, settingsToModel, settingsUrlFor, toModelFor } from './settings';

describe('settings.json', () => {
    it('reads v2 cameras, animTracks and startMode', () => {
        const s = importSettings({
            version: 2,
            cameras: [{ initial: { position: [1, 2, 3], target: [4, 5, 6], fov: 50 } }],
            animTracks: [],
            startMode: 'animTrack'
        });
        expect(s.cameras[0].initial).toEqual({ position: [1, 2, 3], target: [4, 5, 6], fov: 50 });
        expect(s.startMode).toBe('animTrack');
    });

    it('migrates v1: frameRate 30 when missing, smoothness 0, startAnim', () => {
        const s = importSettings({
            camera: { position: [0, 1, 0], target: [1, 1, 0], startAnim: 'animTrack' },
            animTracks: [
                {
                    name: 'a',
                    duration: 2,
                    loopMode: 'repeat',
                    interpolation: 'spline',
                    keyframes: { times: [0, 1], values: { position: [0, 0, 0, 1, 0, 0], target: [0, 0, 1, 1, 0, 1] } }
                }
            ]
        });
        expect(s.startMode).toBe('animTrack');
        expect(s.cameras[0].initial.fov).toBe(60);
        const t = s.animTracks[0];
        expect(t.frameRate).toBe(30);
        expect(t.keyframes.times).toEqual([0, 30]);
        expect(t.smoothness).toBe(0);
        expect(t.keyframes.values.fov).toEqual([60, 60]);
    });

    it('rejects unknown versions; missing file gives null', async () => {
        expect(() => importSettings({ version: 9 })).toThrow();
        expect(await loadSettings('x', async () => null)).toBeNull();
        expect(await loadSettings('x', async () => ({ version: 9 }))).toBeNull();
    });

    it('converts Y-up settings coords back to the model', () => {
        expect(toModelFor('a/meta.lcc2')(1, 2, 3)).toEqual([1, -3, 2]);
        expect(toModelFor('a/scene.ply')(1, 2, 3)).toEqual([-1, -2, 3]);
        const s = settingsToModel(
            importSettings({
                version: 2,
                cameras: [{ initial: { position: [1, 2, 3], target: [0, 0, 0], fov: 60 } }],
                animTracks: [],
                startMode: 'default'
            }),
            toModelFor('m.lcc2')
        );
        expect(s.cameras[0].initial.position).toEqual([1, -3, 2]);
    });

    it('plays a settings track with its frame rate', () => {
        const s = importSettings({
            version: 2,
            cameras: [],
            startMode: 'animTrack',
            animTracks: [
                {
                    name: 't',
                    duration: 2,
                    frameRate: 30,
                    loopMode: 'none',
                    interpolation: 'spline',
                    smoothness: 0,
                    keyframes: { times: [0, 60], values: { position: [0, 0, 0, 10, 0, 0], target: [0, 1, 0, 10, 1, 0], fov: [60, 40] } }
                }
            ]
        });
        const anim = new RoamAnimation(s.animTracks[0]);
        anim.seek(1);
        expect(anim.position.x).toBeCloseTo(5);
        expect(anim.fov).toBeCloseTo(50);
        anim.seek(2);
        expect(anim.position.x).toBeCloseTo(10);
    });

    it('looks for settings.json next to the model unless a url is given', () => {
        expect(settingsUrlFor('http://a/b/meta.lcc2?s=1')).toBe('http://a/b/settings.json?s=1');
        expect(settingsUrlFor('http://a/b/meta.lcc2', 'http://x/s.json')).toBe('http://x/s.json');
    });
});

describe('settings.json upAxis', () => {
    it('is undefined when missing or unknown', () => {
        expect(importSettings({ version: 2 }).upAxis).toBeUndefined();
        expect(importSettings({ camera: {} }).upAxis).toBeUndefined();
        expect(readUpAxis('w')).toBeUndefined();
        expect(readUpAxis(3)).toBeUndefined();
    });

    it('reads upAxis from v1 and v2, case and + sign tolerant', () => {
        expect(importSettings({ version: 2, upAxis: 'y' }).upAxis).toBe('y');
        expect(importSettings({ camera: {}, upAxis: '-Y' }).upAxis).toBe('-y');
        expect(readUpAxis('+x')).toBe('x');
    });
});
