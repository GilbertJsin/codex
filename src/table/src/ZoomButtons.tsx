import type { useZoom } from './useZoom';

type Props = Pick<ReturnType<typeof useZoom>, 'zoomIn' | 'zoomOut' | 'zoomToWhole'>;

const ZoomButtons = ({ zoomIn, zoomOut, zoomToWhole }: Props) => (
    <span className="zoom">
        <button type="button" aria-label="Zoom out" disabled={!zoomOut} onClick={() => zoomOut?.()}>−</button>
        <button type="button" onClick={zoomToWhole}>Whole map</button>
        <button type="button" aria-label="Zoom in" disabled={!zoomIn} onClick={() => zoomIn?.()}>+</button>
    </span>
);

export default ZoomButtons;
