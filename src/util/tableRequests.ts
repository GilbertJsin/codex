import { z } from 'zod';
import type { TableRequests } from '../interfaces/TableEvents';

// What each request of the table events must look like. Extra fields are dropped.

export type DataOf<Name extends keyof TableRequests> = Parameters<TableRequests[Name]>[0];

const id = z.string().regex(/^[0-9a-f]{24}$/);

export const TABLE_REQUESTS: { [Name in keyof TableRequests]: z.ZodType<DataOf<Name>> } = {
    'join-table': z.object({ campaignID: id, channel: z.enum(['owner', 'players', 'display']) }),
    'get-snapshot': z.object({}),
    'show-map': z.object({ mapID: id.nullable() }),
};
