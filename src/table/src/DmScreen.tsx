import { Canvas } from '@react-three/fiber';
import { useCallback, useState } from 'react';
import type { Api } from './api';
import type { CampaignMap } from './campaignMap';
import GridEditor from './GridEditor';
import MapsPanel from './MapsPanel';
import type { TableEnd } from './tableConnection';
import { openTabletopDisplay } from './displayWindow';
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
    const { state, live, showMap, setGrid } = useTable('owner', campaignID, api, onEnded);
    const [blocked, setBlocked] = useState(false);
    const [maps, setMaps] = useState<CampaignMap[] | null>(null);
    const [liningUpID, setLiningUpID] = useState<string | null>(null);
    // none once it is deleted or made fit-to-screen
    const liningUp = maps?.find(map => map.id === liningUpID && map.kind === 'to-scale');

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
                        title="Drag the window to the TV, then press Full screen in its corner"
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
                        maps={maps}
                        setMaps={setMaps}
                        shownMapID={state?.shownMap?.id ?? null}
                        canShow={live}
                        showMap={showMap}
                        onLineUpGrid={setLiningUpID}
                    />
                    <div className="scene">
                        {liningUp ? (
                            <GridEditor
                                key={liningUp.id}
                                map={liningUp}
                                setGrid={setGrid}
                                onSaved={grid => setMaps(current => current && current.map(map => map.id === liningUp.id ? { ...map, grid } : map))}
                                onClose={() => setLiningUpID(null)}
                            />
                        ) : <Canvas />}
                    </div>
                </div>
            </main>
        </>
    );
};

export default DmScreen;
