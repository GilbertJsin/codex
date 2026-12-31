// The calibration of the Tabletop Display: how many CSS pixels make an inch on the TV's glass, which no browser can say,
// and the TVs this browser remembers it for.
// Kept free of React and the browser so it can be tested.
import type { Size } from './grid';

export interface AcrossAndDown {
    across: number;
    down: number;
}

// CSS pixels in an inch, as decimals: rounding them would add up to a wrong size across the screen.
export type PixelsPerInch = AcrossAndDown;

const NUMBER = String.raw`\d+(?:[.,]\d*)?|[.,]\d+`;
const INCHES = new RegExp(String.raw`^(?:(${NUMBER})|(?:(\d+)[\s-]+)?(\d+)/(\d+))\s*"?$`);

// Inches as someone reads them off a tape: 43.125, 43 1/8 or 43 1/8". Null if that isn't a length.
export const parseInches = (text: string): number | null => {
    const match = INCHES.exec(text.trim());
    if (!match) return null;
    const [, decimal, whole = '0', top, bottom] = match;
    const inches = decimal ? Number(decimal.replace(',', '.')) : Number(whole) + Number(top) / Number(bottom);
    return Number.isFinite(inches) && inches > 0 ? inches : null;
};

// From the size the TV is sold as, which is a little off for many. Takes the picture to fill the glass with square pixels.
export const roughPixelsPerInch = (fullScreen: Size, diagonal: number): PixelsPerInch => {
    const perInch = Math.hypot(fullScreen.width, fullScreen.height) / diagonal;
    return { across: perInch, down: perInch };
};

// To the nearest whole pixel of the screen itself, where a line is sharp.
export const toScreenPixel = (length: number, devicePixelRatio: number) => Math.round(length * devicePixelRatio) / devicePixelRatio;

// How long to draw the bar that is measured, on a window this wide or high. The longer it is, the less a misread
// sixteenth of an inch matters.
export const barLength = (windowLength: number, devicePixelRatio: number): number =>
    Math.floor(windowLength * 0.9 * devicePixelRatio) / devicePixelRatio;

// A TV may stretch the picture a little, but this much is a slip of the tape or the keyboard, or a setting to turn off.
const MOST_STRETCH = 1.1;

// From the bars' lengths in CSS pixels and in inches; null if across and down are too different for both to be right.
export const tapedPixelsPerInch = (bars: AcrossAndDown, inches: AcrossAndDown): PixelsPerInch | null => {
    const across = bars.across / inches.across;
    const down = bars.down / inches.down;
    return Math.max(across, down) / Math.min(across, down) > MOST_STRETCH ? null : { across, down };
};

// Where to draw lines an inch apart along a window this wide or high, with one in the middle. Each is worked out from
// the middle and rounded to a pixel of the screen on its own, never the inch, so no error adds up.
export const inchLines = (pixelsPerInch: number, windowLength: number, devicePixelRatio: number): number[] => {
    const middle = windowLength / 2;
    // short of the edges, where a line couldn't be seen
    const reach = Math.max(0, Math.ceil(middle / pixelsPerInch) - 1);
    return Array.from({ length: 2 * reach + 1 }, (_, i) => toScreenPixel(middle + (i - reach) * pixelsPerInch, devicePixelRatio));
};

// The stretches of ten squares to check with the tape, or as many as fit: in the middle, and from the top left corner.
export const tenSquares = (lines: number[]) => {
    const count = Math.min(10, lines.length - 1);
    const stretch = (first: number) => ({ from: lines[first], to: lines[first + count] });
    return { count, middle: stretch(Math.floor((lines.length - 1 - count) / 2)), corner: stretch(0) };
};

// Everything the browser can tell about the TV that changes how large an inch is drawn on it.
export interface FullScreenLook {
    devicePixelRatio: number;
    screen: Size;
    // of the Tabletop Display's window while it is full screen
    fullScreen: Size;
}

// Until the window is full screen nobody can say whether the TV still matches its calibration, or which screen it is on.
export type ScreenLook = Omit<FullScreenLook, 'fullScreen'> & { fullScreen: Size | null };

export const hasFullScreen = (look: ScreenLook): look is FullScreenLook => look.fullScreen !== null;

const sameSize = (one: Size, other: Size) => one.width === other.width && one.height === other.height;

// The bars to measure on a screen that looks like this, as drawn and as reckoned with.
export const barLengths = ({ fullScreen, devicePixelRatio }: FullScreenLook): AcrossAndDown =>
    ({ across: barLength(fullScreen.width, devicePixelRatio), down: barLength(fullScreen.height, devicePixelRatio) });

// Whether a calibration made with one still holds with the other. TV settings, such as overscan, can't be seen from here.
export const looksTheSame = (one: FullScreenLook, other: FullScreenLook): boolean =>
    one.devicePixelRatio === other.devicePixelRatio
    && sameSize(one.screen, other.screen)
    && sameSize(one.fullScreen, other.fullScreen);

export interface CalibratedTv {
    // two TVs can look the same to the browser and differ in size, so the Campaign Owner tells them apart
    name: string;
    pixelsPerInch: PixelsPerInch;
    // from the diagonal, not measured
    approximate: boolean;
    look: FullScreenLook;
}

export interface SavedTvs {
    // the name of one of them
    inUse: string | null;
    tvs: CalibratedTv[];
}

export const NO_TVS: SavedTvs = { inUse: null, tvs: [] };

export const tvInUse = ({ inUse, tvs }: SavedTvs): CalibratedTv | null => tvs.find(tv => tv.name === inUse) ?? null;

export const withInUse = (saved: SavedTvs, name: string): SavedTvs => ({ ...saved, inUse: name });

// Puts it in use, in place of any with the same name.
export const withTv = ({ tvs }: SavedTvs, tv: CalibratedTv): SavedTvs => ({
    inUse: tv.name,
    tvs: tvs.some(({ name }) => name === tv.name) ? tvs.map(old => old.name === tv.name ? tv : old) : [...tvs, tv],
});

export const withoutTv = ({ inUse, tvs }: SavedTvs, name: string): SavedTvs =>
    ({ inUse: inUse === name ? null : inUse, tvs: tvs.filter(tv => tv.name !== name) });

const isLength = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0;
const isSize = (size?: Partial<Size>) => isLength(size?.width) && isLength(size?.height);

const isCalibratedTv = (tv: Partial<CalibratedTv> | null): tv is CalibratedTv =>
    typeof tv?.name === 'string'
    && isLength(tv.pixelsPerInch?.across) && isLength(tv.pixelsPerInch?.down)
    && typeof tv.approximate === 'boolean'
    && isLength(tv.look?.devicePixelRatio) && isSize(tv.look?.screen) && isSize(tv.look?.fullScreen);

// From the browser's storage, which anything on this address can write to.
export const parseSavedTvs = (text: string | null): SavedTvs => {
    try {
        const saved = JSON.parse(text ?? 'null');
        if (!Array.isArray(saved?.tvs)) return NO_TVS;
        return { inUse: typeof saved.inUse === 'string' ? saved.inUse : null, tvs: saved.tvs.filter(isCalibratedTv) };
    } catch {
        return NO_TVS;
    }
};
