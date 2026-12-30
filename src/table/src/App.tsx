import { useEffect, useState } from 'react';
import DmScreen from './DmScreen';
import { parseRoute, signInUrl } from './route';
import { createApi, type Result } from './api';
import TabletopDisplay from './TabletopDisplay';

interface Table {
    name: string;
}

const api = createApi((url, init) => fetch(url, init as RequestInit));
const route = parseRoute(window.location.pathname);

// replace, so Back doesn't land here again and bounce to sign-in
const signIn = () => { if (route) window.location.replace(signInUrl(route)); };

const App = () => {
    const [table, setTable] = useState<Result<Table> | null>(route ? null : { kind: 'not-available' });

    useEffect(() => {
        if (!route) return;
        let ignore = false;
        api.get<Table>(`/api/table/${route.campaignID}`).then((result) => {
            if (ignore) return;
            if (result.kind === 'sign-in') signIn();
            else setTable(result);
        });
        return () => { ignore = true; };
    }, []);

    if (!table) return <p className="message">Loading…</p>;
    if (table.kind === 'error') return <p className="message">Something went wrong. Reload to try again.</p>;
    if (table.kind !== 'ok' || !route) return <p className="message">This page is not available.</p>;

    return route.screen === 'dm'
        ? <DmScreen name={table.data.name} campaignID={route.campaignID} api={api} signIn={signIn} />
        : <TabletopDisplay />;
};

export default App;
