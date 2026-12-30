export interface TableRoute {
    screen: 'dm' | 'tabletop';
    campaignID: string;
}

// A new screen also needs its path in src/routes/TableRoutes.ts, src/client/src/returnPath.ts and vite.config.ts.
const TABLE_PATH = /^\/(dm|tabletop)\/([0-9a-f]{24})\/?$/;

export const parseRoute = (pathname: string): TableRoute | null => {
    const match = TABLE_PATH.exec(pathname);
    return match && { screen: match[1] as TableRoute['screen'], campaignID: match[2] };
};

// The Svelte client's sign-in page, told to come back here. It follows only the exact paths that
// src/client/src/returnPath.ts allows, so this builds the path again rather than passing on what was typed.
export const signInUrl = ({ screen, campaignID }: TableRoute): string =>
    `/#/auth?return=${encodeURIComponent(`/${screen}/${campaignID}`)}`;
