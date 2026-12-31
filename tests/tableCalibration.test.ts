import {
    barLength, barLengths, inchLines, looksTheSame, NO_TVS, parseInches, parseSavedTvs, roughPixelsPerInch, tapedPixelsPerInch, tenSquares,
    tvInUse, withInUse, withoutTv, withTv,
} from '../src/table/src/calibration';

describe('inches as typed', () => {
    it('can be a decimal, or a fraction as a tape has them', () => {
        expect(parseInches('43.125')).toBe(43.125);
        expect(parseInches(' 43 1/8 ')).toBe(43.125);
        expect(parseInches('43 1/8"')).toBe(43.125);
        expect(parseInches('43-1/8')).toBe(43.125);
        expect(parseInches('3/4')).toBe(0.75);
        expect(parseInches('43,5')).toBe(43.5);
        expect(parseInches('.5')).toBe(0.5);
    });

    it.each(['', ' ', '0', '0.0', '0/8', '-5', 'abc', '43in x', '43 1/0', '4 3', '1e3', 'Infinity', '.', '9'.repeat(400)])('cannot be %j', (text) => {
        expect(parseInches(text)).toBeNull();
    });
});

describe('a rough setting from the diagonal', () => {
    it('is the same both ways, whatever the shape and resolution of the screen', () => {
        // 3-4-5 triangles
        expect(roughPixelsPerInch({ width: 1600, height: 1200 }, 20)).toEqual({ across: 100, down: 100 });
        // 16:9, 55 inches is 47.94 across
        expect(roughPixelsPerInch({ width: 3840, height: 2160 }, 55).across).toBeCloseTo(80.1, 1);
    });
});

describe('a setting from the taped bars', () => {
    it('has a bar of nine tenths of the window, in whole pixels of the screen', () => {
        expect(barLength(3840, 1)).toBe(3456);
        expect(barLength(1283, 1)).toBe(1154);
        // 1154.7 is 1732.05 of the screen's own pixels
        expect(barLength(1283, 1.5)).toBeCloseTo(1732 / 1.5, 9);
    });

    it('keeps the pixels in an inch as decimals, for each direction', () => {
        const taped = tapedPixelsPerInch({ across: 3456, down: 1944 }, { across: 43.125, down: 24.25 });

        expect(taped?.across).toBeCloseTo(80.1391, 4);
        expect(taped?.down).toBeCloseTo(80.1649, 4);
    });

    it('allows a TV that stretches the picture a little, but not across and down that are wildly different', () => {
        const bars = { across: 1000, down: 1000 };

        expect(tapedPixelsPerInch(bars, { across: 10, down: 10.5 })).toEqual({ across: 100, down: 1000 / 10.5 });
        expect(tapedPixelsPerInch(bars, { across: 10, down: 12 })).toBeNull();
        expect(tapedPixelsPerInch(bars, { across: 12, down: 10 })).toBeNull();
    });
});

describe('lines an inch apart', () => {
    it('have one in the middle of the window and are as far apart as was measured', () => {
        expect(inchLines(100, 450, 1)).toEqual([25, 125, 225, 325, 425]);
        // one on the far edge could not be seen
        expect(inchLines(100, 400, 1)).toEqual([100, 200, 300]);
    });

    it('are each on a whole pixel of the screen, without the error adding up', () => {
        const lines = inchLines(80.14, 3840, 1);

        expect(lines).toHaveLength(47);
        expect(lines.every(Number.isInteger)).toBe(true);
        // 46 squares of 80.14 are 3686.44; squares rounded to 80 would be 6 pixels short
        expect(Math.abs(lines[46] - lines[0] - 3686.44)).toBeLessThanOrEqual(1);
    });

    it('go by the pixels of the screen, not CSS pixels, when it is scaled', () => {
        const lines = inchLines(40.07, 1920, 2);

        expect(lines.every(line => Number.isInteger(line * 2))).toBe(true);
        expect(lines.some(line => !Number.isInteger(line))).toBe(true);
    });
});

describe('the ten squares to measure', () => {
    it('are in the middle and in the first corner', () => {
        const lines = inchLines(100, 4000, 1);
        const { count, middle, corner } = tenSquares(lines);

        expect(count).toBe(10);
        expect(middle).toEqual({ from: 1500, to: 2500 });
        expect(corner).toEqual({ from: 100, to: 1100 });
    });

    it('are as many as fit on a screen smaller than that', () => {
        expect(tenSquares(inchLines(100, 750, 1))).toEqual({ count: 6, middle: { from: 75, to: 675 }, corner: { from: 75, to: 675 } });
    });
});

const look = { devicePixelRatio: 1, screen: { width: 3840, height: 2160 }, fullScreen: { width: 3840, height: 2160 } };

it('has a bar to measure each way', () => {
    expect(barLengths(look)).toEqual({ across: 3456, down: 1944 });
});

describe('whether the screen has changed since it was calibrated', () => {
    it('has not if it looks the same', () => {
        expect(looksTheSame(look, structuredClone(look))).toBe(true);
    });

    it.each([
        ['the browser zoom', { ...look, devicePixelRatio: 1.1, fullScreen: { width: 3491, height: 1964 } }],
        ['the pixel ratio alone', { ...look, devicePixelRatio: 2 }],
        ['the resolution', { ...look, screen: { width: 1920, height: 1080 }, fullScreen: { width: 1920, height: 1080 } }],
        ['the size of the full-screen window alone', { ...look, fullScreen: { width: 3840, height: 2100 } }],
        ['which way up it is', { ...look, screen: { width: 2160, height: 3840 }, fullScreen: { width: 2160, height: 3840 } }],
    ])('has if %s is different', (_, now) => {
        expect(looksTheSame(look, now)).toBe(false);
    });
});

describe('the TVs a browser remembers', () => {
    const den = { name: 'Den', pixelsPerInch: { across: 80.14, down: 80.16 }, approximate: false, look };
    const club = { ...den, name: 'Club', pixelsPerInch: { across: 40.1, down: 40.1 }, approximate: true };
    const both = withTv(withTv(NO_TVS, den), club);

    it('are kept side by side, and the last one calibrated is in use', () => {
        expect(both.tvs).toEqual([den, club]);
        expect(tvInUse(both)).toEqual(club);
        expect(tvInUse(NO_TVS)).toBeNull();
    });

    it('take a new calibration of the same TV instead of its old one', () => {
        const again = { ...den, pixelsPerInch: { across: 79, down: 79 } };
        const saved = withTv(both, again);

        expect(saved.tvs).toEqual([again, club]);
        expect(tvInUse(saved)).toEqual(again);
    });

    it('can be switched between, and forgotten', () => {
        expect(tvInUse(withInUse(both, 'Den'))).toEqual(den);
        const forgotten = withoutTv(both, 'Club');
        expect(forgotten.tvs).toEqual([den]);
        // never silently a TV of another size
        expect(tvInUse(forgotten)).toBeNull();
    });

    it('come back from the browser storage as they were', () => {
        expect(parseSavedTvs(JSON.stringify(both))).toEqual(both);
    });

    it('are none if the storage has nothing, or something unreadable', () => {
        expect(parseSavedTvs(null)).toEqual(NO_TVS);
        expect(parseSavedTvs('{"tvs":')).toEqual(NO_TVS);
        expect(parseSavedTvs('null')).toEqual(NO_TVS);
        expect(parseSavedTvs('{"inUse":"Den"}')).toEqual(NO_TVS);
    });

    it('leave out one that is damaged', () => {
        const damaged = { ...den, name: 'Attic', pixelsPerInch: { across: 0, down: null } };
        expect(parseSavedTvs(JSON.stringify({ inUse: 'Den', tvs: [damaged, null, { name: 'Bare' }, den] }))).toEqual({ inUse: 'Den', tvs: [den] });
    });
});
