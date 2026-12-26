/**
 * Cubic Hermite spline, ported from open-source code (license in THIRD-PARTY-NOTICES.md).
 *
 * Change: calcKnots has an extra holdStill option. When a dimension's value equals that of the previous or next keyframe,
 * that dimension's tangent at the keyframe is 0, so a camera tour holding at a viewpoint does not drift with the neighboring segments.
 */
export class CubicSpline {
    /** Keyframe times */
    readonly times: number[];
    /** 3 numbers per dimension per keyframe: in tangent, value, out tangent */
    readonly knots: number[];
    /** Number of dimensions per keyframe */
    readonly dim: number;

    constructor(times: number[], knots: number[]) {
        this.times = times;
        this.knots = knots;
        this.dim = knots.length / times.length / 3;
    }

    evaluate(time: number, result: number[]): number[] {
        const { times } = this;
        const last = times.length - 1;
        if (time <= times[0] || last === 0) {
            this.getKnot(0, result);
        } else if (time >= times[last]) {
            this.getKnot(last, result);
        } else {
            let seg = 0;
            while (time >= times[seg + 1]) seg++;
            this.evaluateSegment(seg, (time - times[seg]) / (times[seg + 1] - times[seg]), result);
        }
        return result;
    }

    getKnot(index: number, result: number[]): void {
        const { knots, dim } = this;
        const idx = index * 3 * dim;
        for (let i = 0; i < dim; ++i) result[i] = knots[idx + i * 3 + 1];
    }

    /** Evaluate segment `segment` at normalized time t (0..1) */
    evaluateSegment(segment: number, t: number, result: number[]): void {
        const { knots, dim } = this;
        const t2 = t * t;
        const twot = t + t;
        const omt = 1 - t;
        const omt2 = omt * omt;

        let idx = segment * dim * 3;
        for (let i = 0; i < dim; ++i) {
            const p0 = knots[idx + 1];
            const m0 = knots[idx + 2];
            const m1 = knots[idx + dim * 3];
            const p1 = knots[idx + dim * 3 + 1];
            idx += 3;
            result[i] = p0 * ((1 + twot) * omt2) + m0 * (t * omt2) + p1 * (t2 * (3 - twot)) + m1 * (t2 * (t - 1));
        }
    }

    /**
     * Compute spline knots from keyframes.
     * @param smoothness 0 = polyline, 1 = smooth
     * @param holdStill zero tangent for dimensions equal to a neighboring keyframe (hold still without drifting)
     */
    static calcKnots(times: number[], points: number[], smoothness: number, holdStill = false): number[] {
        const n = times.length;
        const dim = points.length / n;
        const knots: number[] = Array.from({ length: n * dim * 3 }, () => 0);

        for (let i = 0; i < n; i++) {
            const t = times[i];
            for (let j = 0; j < dim; j++) {
                const idx = i * dim + j;
                const p = points[idx];

                let tangent: number;
                if (n === 1) tangent = 0;
                else if (i === 0) tangent = (points[idx + dim] - p) / (times[i + 1] - t);
                else if (i === n - 1) tangent = (p - points[idx - dim]) / (t - times[i - 1]);
                else tangent = (points[idx + dim] - points[idx - dim]) / (times[i + 1] - times[i - 1]);

                if (holdStill && ((i > 0 && same(points[idx - dim], p)) || (i < n - 1 && same(points[idx + dim], p)))) tangent = 0;

                // Convert to the derivative with respect to the normalized segment parameter
                const inScale = n === 1 ? 0 : i > 0 ? times[i] - times[i - 1] : times[1] - times[0];
                const outScale = n === 1 ? 0 : i < n - 1 ? times[i + 1] - times[i] : times[i] - times[i - 1];

                knots[idx * 3] = tangent * inScale * smoothness;
                knots[idx * 3 + 1] = p;
                knots[idx * 3 + 2] = tangent * outScale * smoothness;
            }
        }
        return knots;
    }

    static fromPoints(times: number[], points: number[], smoothness = 1, holdStill = false): CubicSpline {
        return new CubicSpline(times, CubicSpline.calcKnots(times, points, smoothness, holdStill));
    }

    /** Looping spline joined end to start: append the first two points to the end and prepend the last two points, then compute the knots */
    static fromPointsLooping(length: number, times: number[], points: number[], smoothness = 1): CubicSpline {
        if (times.length < 2) {
            return CubicSpline.fromPoints(times, points);
        }

        const dim = points.length / times.length;
        const newTimes = times.slice();
        const newPoints = points.slice();

        // append first two points
        newTimes.push(length + times[0], length + times[1]);
        newPoints.push(...points.slice(0, dim * 2));

        // prepend last two points
        newTimes.splice(0, 0, times[times.length - 2] - length, times[times.length - 1] - length);
        newPoints.splice(0, 0, ...points.slice(points.length - dim * 2));

        return CubicSpline.fromPoints(newTimes, newPoints, smoothness);
    }
}

function same(a: number, b: number): boolean {
    return Math.abs(a - b) < 1e-6;
}
