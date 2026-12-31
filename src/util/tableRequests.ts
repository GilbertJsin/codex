import { z } from 'zod';
import type { TableRequests } from '../interfaces/TableEvents';

// What each request of the table events must look like. Extra fields are dropped.

export type DataOf<Name extends keyof TableRequests> = Parameters<TableRequests[Name]>[0];

const id = z.string().regex(/^[0-9a-f]{24}$/);

// Far beyond any map, but enough to keep out numbers that would make a screen draw lines without end.
// The same in src/table/src/GridEditor.tsx.
const position = z.number().min(-100_000).max(100_000);
const squareSize = z.number().min(4).max(100_000);

const grid = z.object({
    x: position,
    y: position,
    width: squareSize,
    height: squareSize,
    drawn: z.boolean(),
    colour: z.string().regex(/^#[0-9a-f]{6}$/i),
    strength: z.number().min(0).max(1),
});

const squareNumber = z.number().int().min(-100_000).max(100_000);

const view = z.object({
    x: squareNumber,
    y: squareNumber,
    rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
});

export const TABLE_REQUESTS: { [Name in keyof TableRequests]: z.ZodType<DataOf<Name>> } = {
    'join-table': z.object({ campaignID: id, channel: z.enum(['owner', 'players', 'display']) }),
    'get-snapshot': z.object({}),
    'show-map': z.object({ mapID: id.nullable() }),
    'set-grid': z.object({ mapID: id, grid }),
    'set-view': z.object({ mapID: id, view }),
};
