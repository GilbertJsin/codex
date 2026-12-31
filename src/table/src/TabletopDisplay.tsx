import type { Api } from './api';
import { tvInUse } from './calibration';
import CalibrationPattern from './CalibrationPattern';
import { useLinkToDm } from './displayLink';
import { fitPlacement, startView, viewPlacement } from './displayView';
import { useControlsShown, useFullScreen, useIgnoredInput, useScreenAwake, useWindowSize } from './displayWindow';
import GridLines from './GridLines';
import MapImage from './MapImage';
import { useSavedTvs } from './savedTvs';
import { useTable } from './useTable';
import type { ShownMap } from '../../interfaces/TableEvents';

interface Props {
    campaignID: string;
    api: Api;
}

// An inch to a square, once the TV is calibrated and the map has a grid; until then, and for a fit-to-screen map, the
// whole map as large as fits.
const DisplayedMap = ({ map }: { map: ShownMap }) => {
    const screen = useWindowSize();
    const tv = tvInUse(useSavedTvs().saved);
    const { grid } = map;
    const { width, height, matrix } = tv && grid
        ? viewPlacement(grid, map, map.view ?? startView(grid, map), tv.pixelsPerInch, screen)
        : fitPlacement(map, screen);

    return (
        <div className="map" style={{ width, height, transform: `matrix(${matrix.join(', ')})` }}>
            <MapImage key={map.revision} map={map}>
                {grid?.drawn && <GridLines image={map} grid={grid} colour={grid.colour} strength={grid.strength} />}
            </MapImage>
        </div>
    );
};

// the connection has already cleared the screen; this closes it too, which browsers only allow if /dm opened it
const close = () => window.close();

// The Tabletop Display: nothing but the map and its grid, as it lies flat on the table under the Bases, a pattern
// to measure while it is calibrated, and a button for setting the window up that is only there while the mouse moves.
const TabletopDisplay = ({ campaignID, api }: Props) => {
    const { state } = useTable('display', campaignID, api, close);
    const { isFullScreen, toggle } = useFullScreen();
    const controlsShown = useControlsShown();
    const pattern = useLinkToDm(campaignID);
    useIgnoredInput();
    useScreenAwake();

    return (
        <main className={controlsShown ? 'tabletop' : 'tabletop idle'}>
            {state?.shownMap && <DisplayedMap map={state.shownMap} />}
            {pattern && <CalibrationPattern pattern={pattern} />}
            {controlsShown && (
                <button type="button" onClick={toggle}>{isFullScreen ? 'Exit full screen' : 'Full screen'}</button>
            )}
        </main>
    );
};

export default TabletopDisplay;
