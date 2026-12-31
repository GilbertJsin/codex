import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import type { Api } from './api';
import { connectTable, type TableConnection, type TableEnd, type TableView } from './tableConnection';
import type { DisplayView, MapGrid, TableChannel, TableOn } from '../../interfaces/TableEvents';

// The Campaign's table as one channel sees it, live for as long as the screen is open. onEnded must not change between renders.
export const useTable = <Channel extends TableChannel>(
    channel: Channel,
    campaignID: string,
    api: Api,
    onEnded: (reason: TableEnd) => void,
) => {
    const [table, setTable] = useState<TableView<TableOn[Channel]>>({ state: null, live: false });
    const connection = useRef<TableConnection | null>(null);

    useEffect(() => {
        const socket = io({ autoConnect: false, auth: send => send({ token: api.accessToken() }) });
        const opened = connectTable(socket, { campaignID, channel, refresh: api.refresh, onChange: setTable, onEnded });
        connection.current = opened;
        return () => opened.close();
    }, [channel, campaignID, api, onEnded]);

    const showMap = useCallback(async (mapID: string | null) => await connection.current?.showMap(mapID) ?? false, []);
    const setGrid = useCallback(async (mapID: string, grid: MapGrid) => await connection.current?.setGrid(mapID, grid) ?? false, []);
    const setView = useCallback(async (mapID: string, view: DisplayView) => await connection.current?.setView(mapID, view) ?? false, []);

    return { ...table, showMap, setGrid, setView };
};
