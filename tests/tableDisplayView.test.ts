import { fitPlacement, frameOnMap, inchesOf, movedBy, roomAround, startView, turned, viewPlacement, withinMap, type Placement } from '../src/table/src/displayView';
import type { DisplayView } from '../src/interfaces/TableEvents';

// 40 by 30 squares, a little wider than tall, with a margin before the first
const grid = { x: 12.5, y: 8.25, width: 70.4, height: 69.6 };
const image = { width: 2841, height: 2104.5 };
// a TV that stretches its picture a little: 48 by 27 inches
const pixelsPerInch = { across: 40, down: 41 };
const screen = { width: 1920, height: 1107 };

const ROTATIONS = [0, 90, 180, 270] as const;

// Where the browser draws the corner of a square, from the box's size and its CSS matrix.
const drawnAt = ({ width, height, matrix: [a, b, c, d, e, f] }: Placement, square: { x: number, y: number }) => {
    const x = (12.5 + square.x * 70.4) / 2841 * width;
    const y = (8.25 + square.y * 69.6) / 2104.5 * height;
    return { x: a * x + c * y + e, y: b * x + d * y + f };
};

const at = (rotation: DisplayView['rotation']) => viewPlacement(grid, image, { x: 20, y: 15, rotation }, pixelsPerInch, screen);

describe('the map on the Tabletop Display', () => {
    it.each(ROTATIONS)('has its square in the middle of the screen, turned by %i degrees', (rotation) => {
        const middle = drawnAt(at(rotation), { x: 20, y: 15 });

        expect(middle.x).toBeCloseTo(960, 6);
        expect(middle.y).toBeCloseTo(553.5, 6);
    });

    // ten squares are ten inches: 400 pixels across this screen, and 410 down it
    it.each([
        [0, { x: 400, y: 0 }, { x: 0, y: 410 }],
        // the TV is turned clockwise, so the map on it is turned the other way: its right is up
        [90, { x: 0, y: -410 }, { x: 400, y: 0 }],
        [180, { x: -400, y: 0 }, { x: 0, y: -410 }],
        [270, { x: 0, y: 410 }, { x: -400, y: 0 }],
    ] as const)('has ten squares measure ten inches both ways, turned by %i degrees', (rotation, right, down) => {
        const placement = at(rotation);
        const from = drawnAt(placement, { x: 3, y: 4 });
        const toRight = drawnAt(placement, { x: 13, y: 4 });
        const toBottom = drawnAt(placement, { x: 3, y: 14 });

        expect(toRight.x - from.x).toBeCloseTo(right.x, 6);
        expect(toRight.y - from.y).toBeCloseTo(right.y, 6);
        expect(toBottom.x - from.x).toBeCloseTo(down.x, 6);
        expect(toBottom.y - from.y).toBeCloseTo(down.y, 6);
    });

    it('is the whole image in the middle when it is fitted to the screen', () => {
        expect(fitPlacement({ width: 4000, height: 1000 }, { width: 1920, height: 1080 }))
            .toEqual({ width: 1920, height: 480, matrix: [1, 0, 0, 1, 0, 300] });
    });
});

describe('the frame over the map', () => {
    const tv = inchesOf(screen, pixelsPerInch);

    it('is as many squares as the TV is inches, lying down or upright', () => {
        expect(tv).toEqual({ width: 48, height: 27 });

        // 48 by 27 squares around the corner of square 20,15, which is at 1420.5, 1052.25
        const lying = { x: 1420.5 - 24 * 70.4, y: 1052.25 - 13.5 * 69.6, width: 48 * 70.4, height: 27 * 69.6 };
        const upright = { x: 1420.5 - 13.5 * 70.4, y: 1052.25 - 24 * 69.6, width: 27 * 70.4, height: 48 * 69.6 };
        const expected = { 0: lying, 90: upright, 180: lying, 270: upright };
        for (const rotation of ROTATIONS) {
            const frame = frameOnMap(grid, { x: 20, y: 15, rotation }, tv);
            for (const side of ['x', 'y', 'width', 'height'] as const) expect(frame[side]).toBeCloseTo(expected[rotation][side], 6);
        }
    });

    it.each(ROTATIONS)('goes around just what is on the TV, turned by %i degrees', (rotation) => {
        const view = { x: 7, y: -2, rotation };
        const placement = viewPlacement(grid, image, view, pixelsPerInch, screen);
        const frame = frameOnMap(grid, view, tv);
        const square = (x: number, y: number) => ({ x: (x - 12.5) / 70.4, y: (y - 8.25) / 69.6 });

        const corners = [
            drawnAt(placement, square(frame.x, frame.y)),
            drawnAt(placement, square(frame.x + frame.width, frame.y + frame.height)),
        ];
        expect(Math.min(corners[0].x, corners[1].x)).toBeCloseTo(0, 6);
        expect(Math.max(corners[0].x, corners[1].x)).toBeCloseTo(1920, 6);
        expect(Math.min(corners[0].y, corners[1].y)).toBeCloseTo(0, 6);
        expect(Math.max(corners[0].y, corners[1].y)).toBeCloseTo(1107, 6);
    });

    it('starts in the middle of the map', () => {
        expect(startView(grid, image)).toEqual({ x: 20, y: 15, rotation: 0 });
    });

    it('moves by whole squares, to the nearest', () => {
        const view: DisplayView = { x: 20, y: 15, rotation: 90 };

        expect(movedBy(grid, view, { x: 30, y: -30 })).toEqual({ x: 20, y: 15, rotation: 90 });
        expect(movedBy(grid, view, { x: 40, y: -180 })).toEqual({ x: 21, y: 12, rotation: 90 });
    });

    it('turns by 90 degrees about the same square, and comes round', () => {
        const turns = [0, 1, 2, 3].reduce<DisplayView[]>(views => [...views, turned(views[views.length - 1])], [{ x: 3, y: 4, rotation: 0 }]);

        expect(turns.map(({ rotation }) => rotation)).toEqual([0, 90, 180, 270, 0]);
        expect(turns.every(({ x, y }) => x === 3 && y === 4)).toBe(true);
    });

    it('may hang over the edge, but keeps its middle on the map so that it can be dragged back', () => {
        expect(withinMap(grid, image, { x: 0, y: 30, rotation: 0 })).toEqual({ x: 0, y: 30, rotation: 0 });
        expect(withinMap(grid, image, { x: -9, y: 99, rotation: 270 })).toEqual({ x: 0, y: 30, rotation: 270 });
    });

    it('is seen whole however far it hangs over', () => {
        const room = roomAround(grid, tv);

        for (const corner of [{ x: -99, y: -99 }, { x: 99, y: 99 }]) {
            for (const rotation of ROTATIONS) {
                const frame = frameOnMap(grid, withinMap(grid, image, { ...corner, rotation }), tv);
                expect(frame.x).toBeGreaterThan(-room.x);
                expect(frame.y).toBeGreaterThan(-room.y);
                expect(frame.x + frame.width).toBeLessThan(2841 + room.x);
                expect(frame.y + frame.height).toBeLessThan(2104.5 + room.y);
            }
        }
    });
});
