import dotenv from "dotenv";
import { createServer } from "http";
import { Server } from "socket.io";
import express from "express";
import { getCollection, setUpDB } from './db/Mongo';
import routes from './routes/Routes';
import userRoutes from './routes/UserRoutes';
import ownerRoutes from './routes/OwnerRoutes';
import adminRoutes from './routes/AdminRoutes';
import oauthRoutes from './routes/OAuthRoutes';
import tableRoutes from './routes/TableRoutes';
import cookieParser from 'cookie-parser';
import logger from './logger';
import { setUpSockets } from './sockets';
import { isCookieSecure } from './util/refreshCookie';
import { codexIssuer } from './util/issuer';
import { torchlitClient } from './util/torchlitClient';
import { configuredKeysDir, describeKeys, initSigningKeys } from './util/signingKeys';
import { configuredMapsDir, maxMapBytes } from './services/mapFiles';
import { ensureWritableDir } from './util/writableDir';

dotenv.config();

// Before anything is served: Codex refuses to start without a valid CODEX_ISSUER, a usable KEYS_DIR
// or a usable MAPS_DIR, or with an invalid MAX_MAP_SIZE_MB or a partial or invalid Torchlit client configuration.
try {
    logger.info(`issuing access tokens as ${codexIssuer()}`);
    const keys = initSigningKeys();
    logger.info(`signing access tokens with ${describeKeys({ current: keys.current.kid, previous: keys.previous?.kid })}`);
    ensureWritableDir('MAPS_DIR', configuredMapsDir());
    logger.info(`keeping maps of up to ${maxMapBytes()} bytes each in ${configuredMapsDir()}`);
    const torchlit = torchlitClient();
    logger.info(torchlit
        ? `Torchlit Sign-in is on for client ${torchlit.clientId}, redirecting only to ${torchlit.redirectUris.join(', ')}`
        : 'Torchlit Sign-in is off: TORCHLIT_CLIENT_ID, TORCHLIT_CLIENT_SECRET and TORCHLIT_REDIRECT_URIS are not set');
} catch (error) {
    logger.fatal({ issuer: process.env.CODEX_ISSUER, keysDir: configuredKeysDir(), mapsDir: configuredMapsDir() }, `cannot start: ${(error as Error).message}`);
    process.exit(1);
}

setUpDB();

const PORT = process.env.PORT || 3000;
const DEV = process.env.DEV || false;

process.on('uncaughtException', (err) => {
    logger.error(err);
    process.exit(1);
});

process.on('unhandledRejection', (err) => {
    logger.error(err);
    process.exit(1);
});

const main = async () => {
    const app = express();
    const httpServer = createServer(app);

    const io = new Server(httpServer);
    setUpSockets(io);

    app.use(express.static('src/client/public'));
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));
    app.use(cookieParser());

    app.use('/', routes);
    app.use('/', userRoutes);
    app.use('/', ownerRoutes);
    app.use('/', adminRoutes);
    app.use('/', oauthRoutes);
    app.use('/', tableRoutes);

    app.use((err: any, req: any, res:any, next:any) => {
        res.status(err.status || 500);
        res.json({ error: err });
    });

    httpServer.listen(PORT, () => {
        logger.info(`server started on ${DEV ? `http://localhost:${PORT}/?#` : `port ${PORT}`}`);
        logger.info(`COOKIE_SECURE is ${isCookieSecure() ? 'on: the refresh cookie is only sent over HTTPS' : 'off: the refresh cookie is also sent over plain HTTP'}`);
    });
}

main();