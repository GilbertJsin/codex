import { useEffect, useState } from 'react';
import DmScreen from './DmScreen';
import { parseRoute, signInUrl } from './route';
import { createSession, type Result } from './session';
import TabletopScreen from './TabletopScreen';

interface Table {
    name: string;
}

const session = createSession((url, init) => fetch(url, init));
const route = parseRoute(window.location.pathname);

const App = () => {
    const [table, setTable] = useState<Result<Table> | null>(route ? null : { kind: 'not-available' });

    useEffect(() => {
        if (!route) return;
        let ignore = false;
        session.get<Table>(`/api/table/${route.campaignID}`).then((result) => {
            if (ignore) return;
            // replace, so Back doesn't land here again and bounce to sign-in
            if (result.kind === 'sign-in') window.location.replace(signInUrl(route));
            else setTable(result);
        });
        return () => { ignore = true; };
    }, []);

    if (!table) return <p className="message">Loading…</p>;
    if (table.kind === 'error') return <p className="message">Something went wrong. Reload to try again.</p>;
    if (table.kind !== 'ok' || !route) return <p className="message">This page is not available.</p>;

    return route.screen === 'dm' ? <DmScreen name={table.data.name} /> : <TabletopScreen />;
};

export default App;
