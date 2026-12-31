import { useEffect, useRef, useState } from 'react';
import type { Api } from './api';
import CalibrationPattern from './CalibrationPattern';
import { useCalibrationPattern } from './displayLink';
import { useControlsShown, useFullScreen, useIgnoredInput, useScreenAwake } from './displayWindow';
import GridLines from './GridLines';
import { useTable } from './useTable';
import type { ShownMap } from '../../interfaces/TableEvents';

interface Props {
    campaignID: string;
    api: Api;
}

const RETRY_AFTER = 2000;

// Every snapshot has a new link to the same file, and following each would load the image again and again. So this
// keeps the link it has until that fails, then tries again with the latest one.
const MapImage = ({ map }: { map: ShownMap }) => {
    const [url, setUrl] = useState(map.imageUrl);
    const [failures, setFailures] = useState(0);
    const [failed, setFailed] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const latestUrl = useRef(map.imageUrl);

    useEffect(() => { latestUrl.current = map.imageUrl; }, [map.imageUrl]);

    useEffect(() => {
        if (!failed) return;
        const retry = setTimeout(() => {
            setUrl(latestUrl.current);
            setFailures(count => count + 1);
            setFailed(false);
        }, RETRY_AFTER);
        return () => clearTimeout(retry);
    }, [failed]);

    // the key makes it a new element, as the same one with the same link wouldn't load again
    return (
        <>
            <img key={failures} src={url} alt="" hidden={failed} onLoad={() => setLoaded(true)} onError={() => setFailed(true)} />
            {loaded && map.grid?.drawn && <GridLines image={map} grid={map.grid} colour={map.grid.colour} strength={map.grid.strength} />}
        </>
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
    const pattern = useCalibrationPattern(campaignID);
    useIgnoredInput();
    useScreenAwake();

    return (
        <main className={controlsShown ? 'tabletop' : 'tabletop idle'}>
            {state?.shownMap && <MapImage key={state.shownMap.revision} map={state.shownMap} />}
            {pattern && <CalibrationPattern pattern={pattern} />}
            {controlsShown && (
                <button type="button" onClick={toggle}>{isFullScreen ? 'Exit full screen' : 'Full screen'}</button>
            )}
        </main>
    );
};

export default TabletopDisplay;
