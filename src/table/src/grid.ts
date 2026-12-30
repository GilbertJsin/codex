// The one place that converts between a map's squares, the pixels of its image and the screen. Kept free of React and
// the browser so it can be tested.
//   square:  counted from the corner of square 0,0, so 2.5 is the middle of the third square; can be negative
//   image:   pixels of the map's image, from its top left corner
//   screen:  CSS pixels, from the top left corner of whatever the map is drawn in
import type { MapGrid } from '../../interfaces/TableEvents';

export interface Point {
    x: number;
    y: number;
}

export interface Size {
    width: number;
    height: number;
}

export type GridPlace = Pick<MapGrid, 'x' | 'y' | 'width' | 'height'>;

// Where the image is on the screen: its top left corner, and how many screen pixels one of its pixels takes.
export interface View {
    x: number;
    y: number;
    scaleX: number;
    scaleY: number;
}

export const squareToImage = (grid: GridPlace, square: Point): Point =>
    ({ x: grid.x + square.x * grid.width, y: grid.y + square.y * grid.height });

export const imageToSquare = (grid: GridPlace, image: Point): Point =>
    ({ x: (image.x - grid.x) / grid.width, y: (image.y - grid.y) / grid.height });

export const imageToScreen = (view: View, image: Point): Point =>
    ({ x: view.x + image.x * view.scaleX, y: view.y + image.y * view.scaleY });

export const screenToImage = (view: View, screen: Point): Point =>
    ({ x: (screen.x - view.x) / view.scaleX, y: (screen.y - view.y) / view.scaleY });

// The whole image, as large as fits, in the middle.
export const fitView = (image: Size, screen: Size): View => {
    const scale = Math.min(screen.width / image.width, screen.height / image.height);
    return {
        x: (screen.width - image.width * scale) / 2,
        y: (screen.height - image.height * scale) / 2,
        scaleX: scale,
        scaleY: scale,
    };
};

// The offset is brought back to the first square, so that changing the size afterwards moves the far corner most.
const firstCorner = (position: number, size: number) => ((position % size) + size) % size;

// The grid whose squares fill the box between two opposite corners, in image pixels.
export const gridFromBox = (from: Point, to: Point, squares: { across: number, down: number }): GridPlace => {
    const width = Math.abs(to.x - from.x) / squares.across;
    const height = Math.abs(to.y - from.y) / squares.down;
    return {
        x: firstCorner(Math.min(from.x, to.x), width),
        y: firstCorner(Math.min(from.y, to.y), height),
        width,
        height,
    };
};

export const gridFromSquaresAcross = (image: Size, across: number): GridPlace =>
    ({ x: 0, y: 0, width: image.width / across, height: image.width / across });

// a hair of a square, so that rounding doesn't lose the line on the map's far edge
const HAIR = 1e-6;

const linesAlong = (offset: number, size: number, length: number): number[] => {
    const first = Math.ceil(-offset / size - HAIR);
    const last = Math.floor((length - offset) / size + HAIR);
    // each from the offset, never from the line before it, so no error adds up
    return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => offset + (first + i) * size);
};

// Where the grid's lines cross the image: the x of those that run down, and the y of those that run across.
export const gridLines = (grid: GridPlace, image: Size) => ({
    down: linesAlong(grid.x, grid.width, image.width),
    across: linesAlong(grid.y, grid.height, image.height),
});
