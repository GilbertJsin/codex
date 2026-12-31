// The part of a to-scale map on the Tabletop Display, where an inch is a square: how to draw it there, and the frame
// around it on /dm. Kept free of React and the browser so it can be tested.
import type { PixelsPerInch } from './calibration';
import { fitView, imageToSquare, squareToImage, type GridPlace, type Point, type Size } from './grid';
import type { DisplayView } from '../../interfaces/TableEvents';

type Rotation = DisplayView['rotation'];

// How to draw an image on the screen, in CSS pixels: the size of its box, and the CSS matrix() that turns the box about
// its top left corner and moves it into place. Sized rather than scaled, so that lines over it keep their thickness.
export interface Placement extends Size {
    matrix: [a: number, b: number, c: number, d: number, e: number, f: number];
}

// Written out, as Math.cos and Math.sin aren't quite 0 and 1.
const TURNS: Record<Rotation, { cos: number, sin: number }> = {
    0: { cos: 1, sin: 0 },
    90: { cos: 0, sin: 1 },
    180: { cos: -1, sin: 0 },
    270: { cos: 0, sin: -1 },
};

const isUpright = (rotation: Rotation) => rotation === 90 || rotation === 270;

// The whole image, as large as fits.
export const fitPlacement = (image: Size, screen: Size): Placement => {
    const { x, y, scaleX, scaleY } = fitView(image, screen);
    return { width: image.width * scaleX, height: image.height * scaleY, matrix: [1, 0, 0, 1, x, y] };
};

// Every square an inch, with the view's square in the middle of the screen.
export const viewPlacement = (grid: GridPlace, image: Size, view: DisplayView, pixelsPerInch: PixelsPerInch, screen: Size): Placement => {
    const { cos, sin } = TURNS[view.rotation];
    const { across, down } = pixelsPerInch;
    // from the view's square to the image's top left corner, in squares: first along the map, then along the screen
    const square = imageToSquare(grid, { x: 0, y: 0 });
    const map = { x: square.x - view.x, y: square.y - view.y };
    // the Tabletop Display is turned clockwise over the map, so the map on it is turned the other way
    const corner = { x: map.x * cos + map.y * sin, y: map.y * cos - map.x * sin };
    // the map's own across runs down the screen when that is turned upright
    const upright = isUpright(view.rotation);
    return {
        width: image.width / grid.width * (upright ? down : across),
        height: image.height / grid.height * (upright ? across : down),
        matrix: [cos, -sin, sin, cos, screen.width / 2 + corner.x * across, screen.height / 2 + corner.y * down],
    };
};

// How large a screen is in inches, and so in squares.
export const inchesOf = (screen: Size, { across, down }: PixelsPerInch): Size => ({ width: screen.width / across, height: screen.height / down });

// The part of the map that a view shows on a TV of this many inches, in image pixels. It can hang over the map's edges.
export const frameOnMap = (grid: GridPlace, view: DisplayView, tv: Size): Point & Size => {
    const squares = isUpright(view.rotation) ? { width: tv.height, height: tv.width } : tv;
    return {
        ...squareToImage(grid, { x: view.x - squares.width / 2, y: view.y - squares.height / 2 }),
        width: squares.width * grid.width,
        height: squares.height * grid.height,
    };
};

const between = (least: number, most: number, value: number) => Math.min(most, Math.max(least, value));

// The nearest view with its middle on the map, so that the frame can always be reached.
export const withinMap = (grid: GridPlace, image: Size, view: DisplayView): DisplayView => {
    const first = imageToSquare(grid, { x: 0, y: 0 });
    const last = imageToSquare(grid, { x: image.width, y: image.height });
    // + 0, as rounding can give -0
    const along = (from: number, to: number, value: number) => between(Math.round(from), Math.round(to), value) + 0;
    return { ...view, x: along(first.x, last.x, view.x), y: along(first.y, last.y, view.y) };
};

// What a map shows until a view of it is sent: its middle, the way up it is.
export const startView = (grid: GridPlace, image: Size): DisplayView => {
    const middle = imageToSquare(grid, { x: image.width / 2, y: image.height / 2 });
    return { x: Math.round(middle.x) + 0, y: Math.round(middle.y) + 0, rotation: 0 };
};

// Dragged this far, in image pixels: to the nearest whole square.
export const movedBy = (grid: GridPlace, view: DisplayView, dragged: Point): DisplayView => ({
    ...view,
    x: view.x + Math.round(dragged.x / grid.width),
    y: view.y + Math.round(dragged.y / grid.height),
});

export const turned = (view: DisplayView): DisplayView => ({ ...view, rotation: (view.rotation + 90) % 360 as Rotation });

export const sameView = (one: DisplayView, other: DisplayView): boolean =>
    one.x === other.x && one.y === other.y && one.rotation === other.rotation;

// How much to show around the map on /dm, on each side and in image pixels: for the frame to hang over, and to be seen
// whole around a map smaller than the TV. The same whichever way the frame is turned, so that turning it doesn't zoom.
export const roomAround = (grid: GridPlace, image: Size, tv: Size): Point => {
    const longest = Math.max(tv.width, tv.height);
    const along = (squares: number) => Math.max(longest / 4, (longest - squares) / 2 + 2);
    return { x: along(image.width / grid.width) * grid.width, y: along(image.height / grid.height) * grid.height };
};
