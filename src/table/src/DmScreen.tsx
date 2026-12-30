import { Canvas } from '@react-three/fiber';
import { useCallback, useEffect, useState } from 'react';
import type { Api } from './api';
import type { CampaignMap } from './campaignMap';
import GridEditor from './GridEditor';
import MapsPanel from './MapsPanel';
import type { TableEnd } from './tableConnection';
import { openTabletopDisplay } from './displayWindow';
import { useTable } from './useTable';
import type { MapGrid } from '../../interfaces/TableEvents';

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

    // the latest change to a map's grid that failed to save, also once its editor is closed
    const [unsaved, setUnsaved] = useState<{ map: CampaignMap, grid: MapGrid } | null>(null);

    const gridIs = useCallback((mapID: string, grid: MapGrid | null) =>
        setMaps(current => current && current.map(map => map.id === mapID ? { ...map, grid } : map)), []);

    // changed in another window
    const shownMap = state?.shownMap;
    useEffect(() => { if (shownMap) gridIs(shownMap.id, shownMap.grid); }, [shownMap, gridIs]);

    const saveGrid = async (map: CampaignMap, grid: MapGrid) => {
        const saved = await setGrid(map.id, grid);
        if (saved) gridIs(map.id, grid);
        return saved;
    };

    const gridSettled = (map: CampaignMap, saved: boolean, grid: MapGrid) =>
        setUnsaved(current => saved ? (current?.map.id === map.id ? null : current) : { map, grid });

    const retryGrid = async ({ map, grid }: { map: CampaignMap, grid: MapGrid }) => gridSettled(map, await saveGrid(map, grid), grid);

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
                <div role="alert">
                    {unsaved && (
                        <p className="unsaved">
                            The last change to the grid of {unsaved.map.name} was not saved.{' '}
                            <button type="button" disabled={!live} onClick={() => retryGrid(unsaved)}>Try again</button>{' '}
                            <button type="button" onClick={() => setUnsaved(null)}>Dismiss</button>
                        </p>
                    )}
                </div>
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
                                saveGrid={grid => saveGrid(liningUp, grid)}
                                onSettled={(saved, grid) => gridSettled(liningUp, saved, grid)}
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
