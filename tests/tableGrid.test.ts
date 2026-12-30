import {
    fitView, gridFromBox, gridFromSquaresAcross, gridLines, imageToScreen, imageToSquare, screenToImage, squareToImage,
} from '../src/table/src/grid';

// squares a little wider than tall, as in a scanned map
const grid = { x: 12.5, y: 8.25, width: 70.4, height: 69.6 };

describe('squares and image pixels', () => {
    it('puts the corner of square 0,0 at the offset, and others whole squares from it', () => {
        expect(squareToImage(grid, { x: 0, y: 0 })).toEqual({ x: 12.5, y: 8.25 });
        const far = squareToImage(grid, { x: 40, y: 30 });
        expect(far.x).toBeCloseTo(2828.5, 9);
        expect(far.y).toBeCloseTo(2096.25, 9);
        // the middle of a square
        expect(squareToImage(grid, { x: 0.5, y: 0.5 })).toEqual({ x: 47.7, y: 43.05 });
    });

    it('says where on the grid a pixel is, also before the first square', () => {
        const far = imageToSquare(grid, { x: 2828.5, y: 2096.25 });
        expect(far.x).toBeCloseTo(40, 9);
        expect(far.y).toBeCloseTo(30, 9);
        expect(Math.floor(imageToSquare(grid, { x: 5, y: 100 }).x)).toBe(-1);
    });
});

describe('image pixels and the screen', () => {
    it('fits an image wider than the screen across it, and centres it down', () => {
        const view = fitView({ width: 4000, height: 1000 }, { width: 1920, height: 1080 });

        expect(imageToScreen(view, { x: 0, y: 0 })).toEqual({ x: 0, y: 300 });
        expect(imageToScreen(view, { x: 4000, y: 1000 })).toEqual({ x: 1920, y: 780 });
        expect(screenToImage(view, { x: 960, y: 540 })).toEqual({ x: 2000, y: 500 });
    });

    it('fits an image taller than the screen down it, and centres it across', () => {
        const view = fitView({ width: 500, height: 2000 }, { width: 1920, height: 1000 });

        expect(imageToScreen(view, { x: 0, y: 0 })).toEqual({ x: 835, y: 0 });
        expect(imageToScreen(view, { x: 500, y: 2000 })).toEqual({ x: 1085, y: 1000 });
    });

    it('can have a different scale across and down, as a calibrated screen does', () => {
        const view = { x: 10, y: 20, scaleX: 0.5, scaleY: 0.25 };

        expect(imageToScreen(view, { x: 100, y: 100 })).toEqual({ x: 60, y: 45 });
        expect(screenToImage(view, { x: 60, y: 45 })).toEqual({ x: 100, y: 100 });
    });
});

describe('matching a grid', () => {
    it('to a box drawn over a known number of squares, wherever on the map it is', () => {
        // 10 by 5 squares of 70.4 × 69.6, from the corner of square 3,2
        const matched = gridFromBox({ x: 223.7, y: 147.45 }, { x: 927.7, y: 495.45 }, { across: 10, down: 5 });

        expect(matched.x).toBeCloseTo(12.5, 9);
        expect(matched.y).toBeCloseTo(8.25, 9);
        expect(matched.width).toBeCloseTo(70.4, 9);
        expect(matched.height).toBeCloseTo(69.6, 9);
    });

    it('to a box dragged from any of its corners', () => {
        const matched = gridFromBox({ x: 250, y: 30 }, { x: 50, y: 130 }, { across: 2, down: 1 });

        expect(matched).toEqual({ x: 50, y: 30, width: 100, height: 100 });
    });

    it('to a number of squares across the whole map, square ones from its corner', () => {
        expect(gridFromSquaresAcross({ width: 3000, height: 2000 }, 40)).toEqual({ x: 0, y: 0, width: 75, height: 75 });
    });

    it('agrees with the squares drawn in a 40-square-wide map at its far corner', () => {
        // the image's own lines are at 7.3 + 52.37 a square; the box was drawn to the nearest pixel over 38 by 28 squares
        const matched = gridFromBox({ x: 60, y: 60 }, { x: 2050, y: 1526 }, { across: 38, down: 28 });

        const corner = squareToImage(matched, { x: 40, y: 30 });
        expect(Math.abs(corner.x - 2102.1)).toBeLessThan(1);
        expect(Math.abs(corner.y - 1578.4)).toBeLessThan(1);
    });
});

describe('grid lines', () => {
    it('are where the squares meet, from edge to edge of the map', () => {
        expect(gridLines({ x: 10, y: 5, width: 40, height: 30 }, { width: 100, height: 70 })).toEqual({ down: [10, 50, 90], across: [5, 35, 65] });
    });

    it('also run before the offset, when that is further in than one square, and from an offset off the map', () => {
        expect(gridLines({ x: 50, y: -20, width: 40, height: 30 }, { width: 100, height: 70 })).toEqual({ down: [10, 50, 90], across: [10, 40, 70] });
    });

    it('do not add up an error across 40 squares', () => {
        const { down } = gridLines({ x: 0, y: 0, width: 70.1, height: 70.1 }, { width: 2804, height: 100 });

        expect(down).toHaveLength(41);
        expect(down[40]).toBeCloseTo(2804, 9);
    });
});
