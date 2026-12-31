import { Canvas } from '@react-three/fiber';
import { useCallback, useEffect, useState } from 'react';
import type { Api } from './api';
import { hasFullScreen, looksTheSame, tvInUse, withInUse, withoutTv, withTv } from './calibration';
import CalibrationSetup from './CalibrationSetup';
import type { CampaignMap } from './campaignMap';
import GridEditor from './GridEditor';
import MapsPanel from './MapsPanel';
import type { TableEnd } from './tableConnection';
import { useDisplayLink } from './displayLink';
import { openTabletopDisplay } from './displayWindow';
import { useSavedTvs } from './savedTvs';
import { useTable } from './useTable';
import ViewEditor from './ViewEditor';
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
    const { state, live, showMap, setGrid, setView } = useTable('owner', campaignID, api, onEnded);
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

    const { look, showPattern } = useDisplayLink(campaignID);
    const { saved: savedTvs, change: changeTvs } = useSavedTvs();
    const [calibrating, setCalibrating] = useState(false);
    const tv = tvInUse(savedTvs);
    const tvChanged = tv !== null && look !== null && hasFullScreen(look) && !looksTheSame(tv.look, look);

    const lineUpGrid = (mapID: string) => {
        setCalibrating(false);
        setLiningUpID(mapID);
    };

    // not there if it was added in another window, always as a to-scale map
    const shownInList = maps?.find(map => map.id === shownMap?.id);
    const editing = calibrating || liningUp !== undefined;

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
                    {savedTvs.tvs.length > 0 && (
                        <select aria-label="TV in use" value={tv?.name ?? ''} onChange={event => changeTvs(saved => withInUse(saved, event.target.value))}>
                            {!tv && <option value="">Choose a TV</option>}
                            {savedTvs.tvs.map(({ name: tvName, approximate }) => (
                                <option key={tvName} value={tvName}>{approximate ? `${tvName} (approximate)` : tvName}</option>
                            ))}
                        </select>
                    )}
                    <button type="button" onClick={() => setCalibrating(true)}>Calibrate TV</button>
                </header>
                <div role="alert">
                    {tvChanged && !calibrating && (
                        <p className="notice">
                            The TV’s zoom or resolution has changed since {tv.name} was calibrated. Change it back, or recalibrate.
                            Zooming this window zooms the TV too.{' '}
                            <button type="button" onClick={() => setCalibrating(true)}>Recalibrate</button>
                        </p>
                    )}
                    {unsaved && (
                        <p className="notice">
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
                        onLineUpGrid={lineUpGrid}
                    />
                    <div className="scene">
                        {/* only covered by the others, so that a prepared view isn't lost */}
                        <div className={editing ? 'covered' : 'uncovered'}>
                            {shownMap ? (
                                <ViewEditor
                                    key={`${shownMap.id} ${shownMap.revision}`}
                                    map={shownMap}
                                    name={shownInList?.name ?? null}
                                    isToScale={maps !== null && shownInList?.kind !== 'fit-to-screen'}
                                    tv={tv}
                                    canSend={live}
                                    send={view => setView(shownMap.id, view)}
                                />
                            ) : <Canvas />}
                        </div>
                        {calibrating ? (
                            <CalibrationSetup
                                look={look}
                                tvs={savedTvs.tvs}
                                name={tv?.name ?? 'TV'}
                                save={calibrated => changeTvs(saved => withTv(saved, calibrated))}
                                forget={forgotten => changeTvs(saved => withoutTv(saved, forgotten))}
                                showPattern={showPattern}
                                onClose={() => setCalibrating(false)}
                            />
                        ) : liningUp ? (
                            <GridEditor
                                key={liningUp.id}
                                map={liningUp}
                                saveGrid={grid => saveGrid(liningUp, grid)}
                                onSettled={(saved, grid) => gridSettled(liningUp, saved, grid)}
                                onClose={() => setLiningUpID(null)}
                            />
                        ) : null}
                    </div>
                </div>
            </main>
        </>
    );
};

export default DmScreen;
