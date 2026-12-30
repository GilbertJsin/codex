import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { parseRoute } from './src/route';

const SERVER = 'http://localhost:3000';

// Express serves the page at these paths (src/routes/TableRoutes.ts); the dev server has to as well.
const tableScreens = (): Plugin => ({
    name: 'table-screens',
    configureServer: (server) => {
        server.middlewares.use((req, _res, next) => {
            if (parseRoute((req.url ?? '').split('?')[0])) req.url = '/table/';
            next();
        });
    },
});

export default defineConfig({
    base: '/table/',
    plugins: [react(), tableScreens()],
    build: {
        // three.js alone is over Vite's 500 kB warning
        chunkSizeWarningLimit: 1500,
    },
    server: {
        port: 5173,
        strictPort: true,
        proxy: {
            '/socket.io': { target: SERVER, ws: true },
            // /api, and the Svelte client with its sign-in page
            '^/(?!table/|socket\\.io)': SERVER,
        },
    },
});
