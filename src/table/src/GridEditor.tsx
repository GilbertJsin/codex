import { useState, type PointerEvent } from 'react';
import type { CampaignMap } from './campaignMap';
import { gridFromBox, gridFromSquaresAcross, screenToImage, type GridPlace, type Point } from './grid';
import GridLines from './GridLines';
import { latestOnly } from './latestOnly';
import { useZoom } from './useZoom';
import type { MapGrid } from '../../interfaces/TableEvents';

interface Props {
    map: CampaignMap;
    // Puts it in map.grid once it is saved; false if it could not be. The latest one may be answered after this is closed.
    saveGrid: (grid: MapGrid) => Promise<boolean>;
    // whether the latest change was saved
    onSettled: (saved: boolean, grid: MapGrid) => void;
    onClose: () => void;
}

// As in src/util/tableRequests.ts.
const MIN_SQUARE = 4;
const MAX_SIZE = 100_000;

const NEW_GRID_STYLE = { drawn: false, colour: '#000000', strength: 0.5 };
// for lining up a grid that isn't drawn on the Tabletop Display: easy to tell from lines in the image
const GUIDE = { colour: '#ff00d4', strength: 0.9 };

// in screen pixels; anything smaller was a click
const SMALLEST_BOX = 4;

interface NumberFieldProps {
    label: string;
    value: number;
    min: number;
    max: number;
    step: number;
    onChange: (value: number) => void;
}

// Keeps what is being typed as it is, and passes it on whenever it is a number that will do.
const NumberField = ({ label, value, min, max, step, onChange }: NumberFieldProps) => {
    const [typed, setTyped] = useState<string | null>(null);
    return (
        <label>
            {label}
            <input
                type="number"
                step={step}
                value={typed ?? String(Number(value.toFixed(4)))}
                onChange={(event) => {
                    const text = event.target.value;
                    setTyped(text);
                    const number = Number(text);
                    if (text !== '' && number >= min && number <= max) onChange(number);
                }}
                onBlur={() => setTyped(null)}
            />
        </label>
    );
};

// Lines a to-scale map's grid up with its image. Every change is saved at once, and so is live if the map is shown.
const GridEditor = ({ map, saveGrid, onSettled, onClose }: Props) => {
    // what was changed here and isn't saved yet; otherwise the map's own, which another window may change too
    const [draft, setDraft] = useState<MapGrid | null>(null);
    const grid = draft ?? map.grid;
    const [box, setBox] = useState<{ from: Point, to: Point } | null>(null);
    const [squares, setSquares] = useState({ across: '', down: '' });
    const [wide, setWide] = useState('');
    const [problem, setProblem] = useState<string | null>(null);

    const [save] = useState(() => latestOnly(
        saveGrid,
        (saved, changed) => {
            if (saved) setDraft(null);
            onSettled(saved, changed);
        },
    ));

    const change = (changes: Partial<MapGrid> & GridPlace) => {
        const changed = { ...NEW_GRID_STYLE, ...grid, ...changes };
        setProblem(null);
        setDraft(changed);
        save(changed);
    };

    const match = (place: GridPlace): boolean => {
        const fits = [place.width, place.height].every(size => size >= MIN_SQUARE && size <= MAX_SIZE);
        if (fits) change(place);
        else setProblem('That makes the squares too small or too large. Check the number of squares.');
        return fits;
    };

    const { viewport, onScroll, scale, zoomIn, zoomOut, zoomToWhole } = useZoom(map);

    const pointOn = (event: PointerEvent<HTMLElement>): Point => {
        const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
        const view = { x: left, y: top, scaleX: width / map.width, scaleY: height / map.height };
        const { x, y } = screenToImage(view, { x: event.clientX, y: event.clientY });
        return { x: Math.min(map.width, Math.max(0, x)), y: Math.min(map.height, Math.max(0, y)) };
    };

    const startBox = (event: PointerEvent<HTMLElement>) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const at = pointOn(event);
        setBox({ from: at, to: at });
    };

    const dragBox = (event: PointerEvent<HTMLElement>) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const to = pointOn(event);
        setBox(current => current && { ...current, to });
    };

    const endBox = () => setBox((current) => {
        if (!current || !scale) return null;
        const sides = [current.to.x - current.from.x, current.to.y - current.from.y];
        return sides.every(side => Math.abs(side) * scale >= SMALLEST_BOX) ? current : null;
    });

    const across = Number(squares.across);
    const down = Number(squares.down);
    const lines = grid?.drawn ? grid : GUIDE;

    return (
        <section className="grid-editor" aria-label={`Grid of ${map.name}`}>
            <div className="tools">
                <h2>{map.name}</h2>
                <span className="zoom">
                    <button type="button" aria-label="Zoom out" disabled={!zoomOut} onClick={() => zoomOut?.()}>−</button>
                    <button type="button" onClick={zoomToWhole}>Whole map</button>
                    <button type="button" aria-label="Zoom in" disabled={!zoomIn} onClick={() => zoomIn?.()}>+</button>
                </span>
                <button type="button" onClick={onClose}>Done</button>
            </div>

            <form className="tools" onSubmit={(event) => {
                event.preventDefault();
                if (box && match(gridFromBox(box.from, box.to, { across, down }))) setBox(null);
            }}>
                {box ? (
                    <>
                        <span>How many squares does the box cover?</span>
                        <label>
                            Across
                            <input type="number" min={1} step={1} required value={squares.across} onChange={event => setSquares({ ...squares, across: event.target.value })} />
                        </label>
                        <label>
                            Down
                            <input type="number" min={1} step={1} required value={squares.down} onChange={event => setSquares({ ...squares, down: event.target.value })} />
                        </label>
                        <button type="submit">Match grid</button>
                        <button type="button" onClick={() => setBox(null)}>Cancel</button>
                    </>
                ) : (
                    <span>Drag a box over squares you can count, the more the better.</span>
                )}
            </form>

            <form className="tools" onSubmit={(event) => {
                event.preventDefault();
                if (match(gridFromSquaresAcross(map, Number(wide)))) setBox(null);
            }}>
                <label>
                    Or the whole map is
                    <input type="number" min={0.1} step="any" required value={wide} onChange={event => setWide(event.target.value)} />
                    squares wide
                </label>
                <button type="submit">Use</button>
            </form>

            {grid ? (
                <>
                    <div className="tools" title="In pixels of the image. Match the top left corner first, then the size at the far corner.">
                        <NumberField label="Left" value={grid.x} min={-MAX_SIZE} max={MAX_SIZE} step={0.5} onChange={x => change({ ...grid, x })} />
                        <NumberField label="Top" value={grid.y} min={-MAX_SIZE} max={MAX_SIZE} step={0.5} onChange={y => change({ ...grid, y })} />
                        <NumberField label="Square width" value={grid.width} min={MIN_SQUARE} max={MAX_SIZE} step={0.05} onChange={width => change({ ...grid, width })} />
                        <NumberField label="Square height" value={grid.height} min={MIN_SQUARE} max={MAX_SIZE} step={0.05} onChange={height => change({ ...grid, height })} />
                    </div>
                    <div className="tools">
                        <label>
                            <input type="checkbox" checked={grid.drawn} onChange={event => change({ ...grid, drawn: event.target.checked })} />
                            Draw the lines on the Tabletop Display
                        </label>
                        <label>
                            Colour
                            <input type="color" disabled={!grid.drawn} value={grid.colour} onChange={event => change({ ...grid, colour: event.target.value })} />
                        </label>
                        <label>
                            Strength
                            <input type="range" disabled={!grid.drawn} min={0.05} max={1} step={0.05} value={grid.strength} onChange={event => change({ ...grid, strength: Number(event.target.value) })} />
                        </label>
                    </div>
                </>
            ) : <p>This map has no grid yet.</p>}

            <div role="alert">
                {problem && <p className="problem">{problem}</p>}
            </div>

            <div ref={viewport} className="viewport" onScroll={onScroll}>
                {scale && (
                    <div
                        className="map"
                        style={{ width: map.width * scale, height: map.height * scale }}
                        onPointerDown={startBox}
                        onPointerMove={dragBox}
                        onPointerUp={endBox}
                        onPointerCancel={() => setBox(null)}
                    >
                        <img src={map.imageUrl} alt="" draggable={false} />
                        <GridLines image={map} grid={grid} colour={lines.colour} strength={lines.strength}>
                            {box && (
                                <rect
                                    className="box"
                                    stroke={GUIDE.colour}
                                    fill={GUIDE.colour}
                                    fillOpacity={0.15}
                                    x={Math.min(box.from.x, box.to.x)}
                                    y={Math.min(box.from.y, box.to.y)}
                                    width={Math.abs(box.to.x - box.from.x)}
                                    height={Math.abs(box.to.y - box.from.y)}
                                />
                            )}
                        </GridLines>
                    </div>
                )}
            </div>
        </section>
    );
};

export default GridEditor;
