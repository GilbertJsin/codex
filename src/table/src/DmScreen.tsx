import { Canvas } from '@react-three/fiber';
import { useCallback, useState } from 'react';
import type { Api } from './api';
import MapsPanel from './MapsPanel';
import type { TableEnd } from './tableConnection';
import { openTabletopDisplay } from './tabletopWindow';
import { useTable } from './useTable';

interface Props {
    name: string;
    campaignID: string;
    api: Api;
    signIn: () => void;
    onNotAvailable: () => void;
}

// The Campaign Owner's screen.
const DmScreen = ({ name, campaignID, api, signIn, onNotAvailable }: Props) => {
    const onEnded = useCallback((reason: TableEnd) => {
        if (reason === 'signed-out') signIn();
        else onNotAvailable();
    }, [signIn, onNotAvailable]);
    const { state, live, showMap } = useTable('owner', campaignID, api, onEnded);
    const [blocked, setBlocked] = useState(false);

    const displayStatus = () => {
        if (!live || !state) return 'Connecting…';
        if (state.displayConnected) return 'Tabletop Display connected';
        return blocked ? 'Your browser blocked the window. Allow pop-ups for Codex and try again.' : 'No Tabletop Display connected';
    };

    return (
        <>
            <title>{`${name} - Codex`}</title>
            <main className="dm">
                <header>
                    <h1>{name}</h1>
                    <span role="status">{displayStatus()}</span>
                    <button
                        type="button"
                        title="Drag the window to the TV, then click it once to make it full screen"
                        onClick={() => setBlocked(!openTabletopDisplay(campaignID))}
                    >
                        Open Tabletop Display
                    </button>
                </header>
                <div className="panes">
                    <MapsPanel
                        campaignID={campaignID}
                        api={api}
                        signIn={signIn}
                        shownMapID={state?.shownMap?.id ?? null}
                        canShow={live}
                        showMap={showMap}
                    />
                    <div className="scene">
                        <Canvas />
                    </div>
                </div>
            </main>
        </>
    );
};

export default DmScreen;
