import { useCallback, useEffect, useRef, useState, type ChangeEvent, type Dispatch, type SetStateAction } from 'react';
import type { Api, Result } from './api';
import type { CampaignMap, MapKind } from './campaignMap';

interface Props {
    campaignID: string;
    api: Api;
    signIn: () => void;
    // null until they are loaded
    maps: CampaignMap[] | null;
    setMaps: Dispatch<SetStateAction<CampaignMap[] | null>>;
    // the one on the Tabletop Display
    shownMapID: string | null;
    canShow: boolean;
    // null to show no map any more; false if it could not be done
    showMap: (mapID: string | null) => Promise<boolean>;
    onLineUpGrid: (mapID: string) => void;
}

// As in src/util/mapFields.ts.
const MAX_NAME_LENGTH = 100;

const nameFrom = (fileName: string) =>
    fileName.replace(/\.[^.]*$/, '').trim().slice(0, MAX_NAME_LENGTH).trim() || 'Map';

const problemWith = (result: Exclude<Result<unknown>, { kind: 'ok' }>): string => {
    if (result.kind === 'refused' && result.code === 'too_large') {
        const limit = ((result.maxBytes ?? 0) / 1024 / 1024).toLocaleString(undefined, { maximumFractionDigits: 1 });
        return `it is over the limit of ${limit} MB.`;
    }
    if (result.kind === 'refused' && result.code === 'too_many_pixels') return 'it has too many pixels. Make it smaller and try again.';
    if (result.kind === 'refused' && result.code === 'not_an_image') return 'it is not a PNG, JPEG or WebP image, or it is damaged.';
    if (result.kind === 'not-available') return 'it is no longer there.';
    return 'something went wrong. Try again.';
};

// The Campaign's maps: upload, show, line up the grid, rename, change kind and delete.
const MapsPanel = ({ campaignID, api, signIn, maps, setMaps, shownMapID, canShow, showMap, onLineUpGrid }: Props) => {
    const [uploading, setUploading] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    // apart from the other, so that changing a map during an upload doesn't clear them
    const [uploadProblems, setUploadProblems] = useState<string[]>([]);
    const fileInput = useRef<HTMLInputElement>(null);
    const url = `/api/table/${campaignID}/maps`;

    const load = useCallback(async (): Promise<boolean> => {
        const result = await api.get<CampaignMap[]>(url);
        if (result.kind === 'ok') setMaps(result.data);
        else if (result.kind === 'sign-in') signIn();
        else setProblem('Could not load the maps. Reload to try again.');
        return result.kind === 'ok';
    }, [api, url, signIn, setMaps]);

    useEffect(() => { load(); }, [load]);

    // True if it worked; otherwise reports why not.
    const succeeded = <T,>(result: Result<T>, attempt: string, report: (problem: string) => void): result is Extract<Result<T>, { kind: 'ok' }> => {
        if (result.kind === 'ok') return true;
        if (result.kind === 'sign-in') signIn();
        else report(`${attempt}: ${problemWith(result)}`);
        // deleted in another window
        if (result.kind === 'not-available') load();
        return false;
    };

    const upload = async (event: ChangeEvent<HTMLInputElement>) => {
        const files = [...event.target.files ?? []];
        // so that choosing the same file again counts as a change
        event.target.value = '';
        setUploadProblems([]);
        setUploading(true);
        for (const file of files) {
            const query = new URLSearchParams({ name: nameFrom(file.name), kind: 'to-scale' });
            const result = await api.upload<CampaignMap>(`${url}?${query}`, file);
            const report = (reason: string) => setUploadProblems(earlier => [...earlier, reason]);
            if (succeeded(result, `Could not add ${file.name}`, report)) setMaps(current => [...current ?? [], result.data]);
        }
        setUploading(false);
    };

    const change = async (map: CampaignMap, changes: { name?: string, kind?: MapKind }): Promise<boolean> => {
        setProblem(null);
        const result = await api.patch<CampaignMap>(`${url}/${map.id}`, changes);
        if (!succeeded(result, `Could not change ${map.name}`, setProblem)) return false;
        // only what this changed: another change may have been answered first. The grid comes and goes
        // with the kind, and the grid editor with it, which then needs a new link to the image.
        const changed = changes.kind ? { ...changes, grid: result.data.grid, imageUrl: result.data.imageUrl } : changes;
        setMaps(current => current && current.map(other => other.id === map.id ? { ...other, ...changed } : other));
        return true;
    };

    const rename = async (map: CampaignMap, input: HTMLInputElement) => {
        const name = input.value.trim();
        if (!name || name === map.name || !await change(map, { name })) input.value = map.name;
        else input.value = name;
    };

    const remove = async (map: CampaignMap) => {
        if (!window.confirm(`Delete ${map.name}? This can't be undone.`)) return;
        setProblem(null);
        const result = await api.remove(`${url}/${map.id}`);
        if (succeeded(result, `Could not delete ${map.name}`, setProblem)) setMaps(current => current && current.filter(other => other.id !== map.id));
    };

    const show = async (map: CampaignMap) => {
        setProblem(null);
        if (!await showMap(map.id)) setProblem(`Could not show ${map.name}. Try again.`);
    };

    const stopShowing = async (map: CampaignMap) => {
        setProblem(null);
        if (!await showMap(null)) setProblem(`Could not stop showing ${map.name}. Try again.`);
    };

    // Loads the maps again first: the link to the full image is only good for a short while.
    const lineUpGrid = async (map: CampaignMap) => {
        setProblem(null);
        if (await load()) onLineUpGrid(map.id);
    };

    return (
        <section className="maps" aria-label="Maps">
            <h2>Maps</h2>
            <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={upload} />
            <button type="button" disabled={uploading || !maps} onClick={() => fileInput.current?.click()}>
                {uploading ? 'Uploading…' : 'Add maps'}
            </button>
            <div role="alert">
                {[...uploadProblems, ...(problem ? [problem] : [])].map((text, i) => <p key={i} className="problem">{text}</p>)}
            </div>
            {maps?.length === 0 && <p>No maps yet.</p>}
            <ul>
                {maps?.map(map => (
                    <li key={map.id} aria-current={map.id === shownMapID}>
                        <img src={map.thumbnailUrl} alt="" title={`${map.width} × ${map.height} pixels`} />
                        <div className="fields">
                            <input
                                type="text"
                                aria-label="Name"
                                defaultValue={map.name}
                                maxLength={MAX_NAME_LENGTH}
                                onBlur={event => rename(map, event.currentTarget)}
                                onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
                            />
                            <select
                                aria-label={`Kind of ${map.name}`}
                                value={map.kind}
                                onChange={event => change(map, { kind: event.target.value as MapKind })}
                            >
                                <option value="to-scale">To scale</option>
                                <option value="fit-to-screen">Fit to screen</option>
                            </select>
                            {map.id === shownMapID ? (
                                <button type="button" aria-label={`Stop showing ${map.name}`} disabled={!canShow} onClick={() => stopShowing(map)}>
                                    Stop showing
                                </button>
                            ) : (
                                <button type="button" aria-label={`Show ${map.name}`} disabled={!canShow} onClick={() => show(map)}>
                                    Show
                                </button>
                            )}
                            {map.kind === 'to-scale' && (
                                <button type="button" aria-label={`Line up the grid of ${map.name}`} onClick={() => lineUpGrid(map)}>Grid</button>
                            )}
                            <button type="button" aria-label={`Delete ${map.name}`} onClick={() => remove(map)}>Delete</button>
                        </div>
                        {map.kind === 'to-scale' && !map.grid && <p>No grid yet. It is shown fitted to the screen.</p>}
                    </li>
                ))}
            </ul>
        </section>
    );
};

export default MapsPanel;
