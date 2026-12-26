/**
 * Animation playhead supporting no loop / repeat / ping-pong.
 * Ported from open-source code, license in THIRD-PARTY-NOTICES.md.
 */
export type LoopMode = 'none' | 'repeat' | 'pingpong';

const mod = (n: number, m: number) => ((n % m) + m) % m;

export class AnimCursor {
    duration = 0;
    loopMode: LoopMode = 'none';
    cursor = 0;

    constructor(duration: number, loopMode: LoopMode) {
        this.reset(duration, loopMode);
    }

    update(deltaTime: number): void {
        this.cursor += deltaTime;
        if (this.cursor >= this.duration) {
            switch (this.loopMode) {
                case 'none':
                    this.cursor = this.duration;
                    break;
                case 'repeat':
                    this.cursor = this.duration > 0 ? this.cursor % this.duration : 0;
                    break;
                case 'pingpong':
                    this.cursor = this.duration > 0 ? this.cursor % (this.duration * 2) : 0;
                    break;
            }
        }
    }

    reset(duration: number, loopMode: LoopMode): void {
        this.duration = duration;
        this.loopMode = loopMode;
        this.cursor = 0;
    }

    /** A non-looping animation has reached the end */
    get ended(): boolean {
        return this.loopMode === 'none' && this.cursor >= this.duration;
    }

    set value(value: number) {
        this.cursor = this.loopMode === 'repeat' ? (this.duration > 0 ? mod(value, this.duration) : 0) : Math.max(0, Math.min(this.duration, value));
    }

    get value(): number {
        return this.cursor > this.duration ? 2 * this.duration - this.cursor : this.cursor;
    }
}
