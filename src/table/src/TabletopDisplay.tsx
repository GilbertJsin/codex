import { useEffect, useRef, useState } from 'react';
import type { Api } from './api';
import { useOnlyFullScreenClick, useScreenAwake } from './displayWindow';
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
    return <img key={failures} src={url} alt="" hidden={failed} onError={() => setFailed(true)} />;
};

// the connection has already cleared the screen; this closes it too, which browsers only allow if /dm opened it
const close = () => window.close();

// The Tabletop Display: nothing but the map, as it lies flat on the table under the Bases.
const TabletopDisplay = ({ campaignID, api }: Props) => {
    const { state } = useTable('display', campaignID, api, close);
    useOnlyFullScreenClick();
    useScreenAwake();

    return (
        <main className="tabletop">
            {state?.shownMap && <MapImage key={state.shownMap.revision} map={state.shownMap} />}
        </main>
    );
};

export default TabletopDisplay;
