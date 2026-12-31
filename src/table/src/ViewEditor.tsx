import { useState, type PointerEvent } from 'react';
import type { CalibratedTv } from './calibration';
import { frameOnMap, inchesOf, movedBy, roomAround, sameView, startView, turned, withinMap } from './displayView';
import type { GridPlace, Point, Size } from './grid';
import GridLines from './GridLines';
import MapImage from './MapImage';
import { useZoom } from './useZoom';
import ZoomButtons from './ZoomButtons';
import type { DisplayView, ShownMap } from '../../interfaces/TableEvents';

interface Props {
    map: ShownMap;
    // null until it is known
    name: string | null;
    // whether it can be shown at 1 square to the inch, once it has a grid
    isToScale: boolean;
    // the one in use
    tv: CalibratedTv | null;
    canSend: boolean;
    // false if it could not be sent
    send: (view: DisplayView) => Promise<boolean>;
}

const NO_ROOM: Point = { x: 0, y: 0 };

interface FrameProps {
    kind: 'live' | 'prepared';
    grid: GridPlace;
    view: DisplayView;
    // the TV's, in inches
    size: Size;
}

// The outline of what the TV shows with this view, with a thick line along the TV's top.
const Frame = ({ kind, grid, view, size }: FrameProps) => {
    const { x, y, width, height } = frameOnMap(grid, view, size);
    const [right, bottom] = [x + width, y + height];
    const top = {
        0: { x1: x, y1: y, x2: right, y2: y },
        90: { x1: right, y1: y, x2: right, y2: bottom },
        180: { x1: x, y1: bottom, x2: right, y2: bottom },
        270: { x1: x, y1: y, x2: x, y2: bottom },
    }[view.rotation];
    return (
        <g className={`frame ${kind}`}>
            <rect x={x} y={y} width={width} height={height} />
            <line className="top" {...top} />
        </g>
    );
};

// The shown map, with a frame the size of the TV to choose the part of it on the Tabletop Display. What is prepared
// here stays here until Send, as every shift leaves the physical figures on the wrong squares.
const ViewEditor = ({ map, name, isToScale, tv, canSend, send }: Props) => {
    // null while it is the same as on the TV
    const [draft, setDraft] = useState<DisplayView | null>(null);
    const [drag, setDrag] = useState<{ from: Point, view: DisplayView } | null>(null);
    const [sending, setSending] = useState(false);
    const [failed, setFailed] = useState(false);

    const { grid } = map;
    const size = tv && inchesOf(tv.look.fullScreen, tv.pixelsPerInch);
    const framed = grid && size && { grid, size };
    const live = grid && (map.view ?? startView(grid, map));
    const prepared = grid && live && (draft ? withinMap(grid, map, draft) : live);
    const isSent = !live || !prepared || sameView(live, prepared);

    const room = framed ? roomAround(framed.grid, map, framed.size) : NO_ROOM;
    const whole = { width: map.width + 2 * room.x, height: map.height + 2 * room.y };
    const { viewport, onScroll, scale, ...zoom } = useZoom(whole);

    const prepare = (view: DisplayView) => {
        if (!grid) return;
        setFailed(false);
        setDraft(withinMap(grid, map, view));
    };

    // in image pixels; only good for telling how far something was dragged
    const pointOn = (event: PointerEvent<SVGElement>): Point => {
        const { left, top, width } = event.currentTarget.ownerSVGElement!.getBoundingClientRect();
        const perPixel = whole.width / width;
        return { x: (event.clientX - left) * perPixel, y: (event.clientY - top) * perPixel };
    };

    const startDrag = (event: PointerEvent<SVGElement>) => {
        if (event.button !== 0 || !prepared) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        setDrag({ from: pointOn(event), view: prepared });
    };

    const dragTo = (event: PointerEvent<SVGElement>) => {
        if (!drag || !grid || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const to = pointOn(event);
        prepare(movedBy(grid, drag.view, { x: to.x - drag.from.x, y: to.y - drag.from.y }));
    };

    const sendPrepared = async () => {
        if (!prepared) return;
        setSending(true);
        setFailed(false);
        const sent = await send(prepared);
        setSending(false);
        setFailed(!sent);
        // unless it was moved on meanwhile
        if (sent) setDraft(current => current && sameView(current, prepared) ? null : current);
    };

    const preparedFrame = framed && prepared && frameOnMap(framed.grid, prepared, framed.size);

    return (
        <section className="view-editor" aria-label="What the Tabletop Display shows">
            <div className="tools">
                <h2>{name}</h2>
                <ZoomButtons {...zoom} />
                {framed && prepared && (
                    <>
                        <button type="button" onClick={() => prepare(turned(prepared))}>Turn 90°</button>
                        <button type="button" disabled={isSent} onClick={() => setDraft(null)}>Reset</button>
                        <button type="button" className="send" disabled={isSent || sending || !canSend} onClick={sendPrepared}>Send</button>
                    </>
                )}
            </div>

            {framed && (
                <p role="status">
                    {isSent
                        ? 'The frame is what the TV shows. Drag it to prepare another part; the thick side is the top of the TV.'
                        : 'Not sent yet. The dashed frame is what the TV shows now.'}
                </p>
            )}
            {isToScale && !framed && (
                <p>
                    The TV shows the whole map, not 1 square to the inch.
                    {!grid && ' The map has no grid yet: press Grid under the map to line it up.'}
                    {!tv && ' No calibrated TV is in use: choose one at the top, or press Calibrate TV.'}
                </p>
            )}
            <div role="alert">
                {failed && <p className="problem">Could not send it to the TV. Try again.</p>}
            </div>

            <div ref={viewport} className="viewport" onScroll={onScroll}>
                {scale && (
                    <div className="whole" style={{ width: whole.width * scale, height: whole.height * scale }}>
                        <div
                            className="map"
                            style={{ left: room.x * scale, top: room.y * scale, width: map.width * scale, height: map.height * scale }}
                        >
                            <MapImage map={map}>
                                {grid?.drawn && <GridLines image={map} grid={grid} colour={grid.colour} strength={grid.strength} />}
                            </MapImage>
                        </div>
                        {framed && live && prepared && preparedFrame && (
                            <svg className="frames" viewBox={`${-room.x} ${-room.y} ${whole.width} ${whole.height}`}>
                                {!isSent && <Frame kind="live" view={live} {...framed} />}
                                <Frame kind="prepared" view={prepared} {...framed} />
                                <rect
                                    className="handle"
                                    x={preparedFrame.x}
                                    y={preparedFrame.y}
                                    width={preparedFrame.width}
                                    height={preparedFrame.height}
                                    onPointerDown={startDrag}
                                    onPointerMove={dragTo}
                                    onPointerUp={() => setDrag(null)}
                                    onPointerCancel={() => setDrag(null)}
                                />
                            </svg>
                        )}
                    </div>
                )}
            </div>
        </section>
    );
};

export default ViewEditor;
