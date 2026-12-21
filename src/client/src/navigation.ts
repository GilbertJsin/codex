import { replace } from 'svelte-spa-router';
import type { Navigation } from './returnPath';

// The real Navigation: a full page load for paths outside the single-page app, svelte-spa-router for routes.
export const browserNavigation: Navigation = {
    assign: (path) => window.location.assign(path),
    replace: (route) => { replace(route); },
};
