import { useState } from 'react';
import type { Api } from './api';
import { useOnlyFullScreenClick, useScreenAwake } from './tabletopWindow';
import { useTable } from './useTable';
import type { ShownMap } from '../../interfaces/TableEvents';

interface Props {
    campaignID: string;
    api: Api;
}

// Every snapshot has a new link to the same file, and following each would load the image again and again. So this
// keeps the first, until it fails: a link lasts 10 minutes, so by then the next one may be the one that works.
const MapImage = ({ map }: { map: ShownMap }) => {
    const [url, setUrl] = useState(map.imageUrl);
    const [failed, setFailed] = useState(false);

    if (failed && url !== map.imageUrl) {
        setUrl(map.imageUrl);
        setFailed(false);
    }
    return <img src={url} alt="" hidden={failed} onError={() => setFailed(true)} />;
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
