import { createHash, timingSafeEqual } from 'crypto';
import { Response } from 'express';

// Torchlit is the one registered client of Codex's OAuth endpoints (docs/adr/0003), configured
// only through TORCHLIT_CLIENT_ID, TORCHLIT_CLIENT_SECRET and TORCHLIT_REDIRECT_URIS (comma-separated).
// With all three unset the OAuth endpoints are off; with only some set, a client secret under 32 characters
// or an invalid redirect URI, Codex refuses to start. Validated on first use, then kept: Codex reads it once, on start.
export interface TorchlitClient {
    clientId: string;
    clientSecret: string;
    redirectUris: string[];
}

let client: TorchlitClient | null | undefined;

// An absolute http(s) URL with no fragment (RFC 6749 section 3.1.2).
const isRedirectUri = (value: string): boolean => {
    try {
        const url = new URL(value);
        return (url.protocol === 'https:' || url.protocol === 'http:') && !value.includes('#');
    } catch {
        return false;
    }
};

const required = (name: string): string => {
    const value = process.env[name];
    if (!value) throw new Error(`${name} is not set`);
    return value;
};

// Long enough that guessing it, even at the client authentication limit's pace, is hopeless.
export const MIN_CLIENT_SECRET_LENGTH = 32;

const clientSecret = (): string => {
    const secret = required('TORCHLIT_CLIENT_SECRET');
    if (secret.length < MIN_CLIENT_SECRET_LENGTH) {
        throw new Error(`TORCHLIT_CLIENT_SECRET must be at least ${MIN_CLIENT_SECRET_LENGTH} characters`);
    }
    return secret;
};

const parseRedirectUris = (list: string): string[] => {
    const uris = list.split(',').map((uri) => uri.trim());
    if (uris.some((uri) => uri === '')) {
        throw new Error('TORCHLIT_REDIRECT_URIS has an empty entry');
    }
    const invalid = uris.find((uri) => !isRedirectUri(uri));
    if (invalid !== undefined) {
        throw new Error(`TORCHLIT_REDIRECT_URIS has an invalid URI: ${invalid}`);
    }
    return uris;
};

// The registered Torchlit client, or null when Torchlit Sign-in is off. Throws on a partial or invalid configuration.
export const torchlitClient = (): TorchlitClient | null => {
    if (client !== undefined) return client;
    const { TORCHLIT_CLIENT_ID, TORCHLIT_CLIENT_SECRET, TORCHLIT_REDIRECT_URIS } = process.env;
    if (!TORCHLIT_CLIENT_ID && !TORCHLIT_CLIENT_SECRET && !TORCHLIT_REDIRECT_URIS) {
        client = null;
        return client;
    }
    client = {
        clientId: required('TORCHLIT_CLIENT_ID'),
        clientSecret: clientSecret(),
        redirectUris: parseRedirectUris(required('TORCHLIT_REDIRECT_URIS')),
    };
    return client;
};

// True only for Torchlit's own client_id, while Torchlit Sign-in is on.
export const isRegisteredClientId = (id: unknown): boolean => {
    const registered = torchlitClient();
    return registered !== null && typeof id === 'string' && id === registered.clientId;
};

// True only for a string equal to one of Torchlit's registered redirect URIs: never matched by prefix,
// normalised or case-folded, so a look-alike URI can't receive a one-time code.
export const isRegisteredRedirectUri = (uri: unknown): boolean => {
    const registered = torchlitClient();
    return registered !== null && typeof uri === 'string' && registered.redirectUris.includes(uri);
};

// The parts of an Express request client authentication reads.
interface ClientRequest {
    headers: { authorization?: string };
    body?: any;
}

interface ClientCredentials {
    clientId: string;
    clientSecret: string;
}

// application/x-www-form-urlencoded decoding, as RFC 6749 section 2.3.1 asks of HTTP Basic client credentials.
const formDecode = (value: string): string => decodeURIComponent(value.replace(/\+/g, ' '));

const basicCredentials = (authorization: string): ClientCredentials | null => {
    const match = /^Basic ([A-Za-z0-9+/]+=*)$/i.exec(authorization.trim());
    if (!match) return null;
    const decoded = Buffer.from(match[1], 'base64').toString('utf8');
    const colon = decoded.indexOf(':');
    if (colon < 0) return null;
    try {
        return { clientId: formDecode(decoded.slice(0, colon)), clientSecret: formDecode(decoded.slice(colon + 1)) };
    } catch {
        return null;
    }
};

// The credentials a request presents, by HTTP Basic or client_id/client_secret body parameters;
// null if it presents none, or both (RFC 6749 section 2.3: a client uses only one method).
const presentedCredentials = (req: ClientRequest): ClientCredentials | null => {
    const authorization = req.headers.authorization;
    const { client_id, client_secret } = req.body ?? {};
    const inBody = client_id !== undefined || client_secret !== undefined;
    if (authorization !== undefined) {
        return inBody ? null : basicCredentials(authorization);
    }
    if (typeof client_id !== 'string' || typeof client_secret !== 'string') return null;
    return { clientId: client_id, clientSecret: client_secret };
};

// Compares digests so neither the time taken nor an early length mismatch says how much of the value was right.
const sameSecret = (a: string, b: string): boolean =>
    timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

// True only when the request authenticates as Torchlit, with its client id and secret, over exactly one method.
export const authenticateClient = (req: ClientRequest): boolean => {
    const registered = torchlitClient();
    if (registered === null) return false;
    const presented = presentedCredentials(req);
    if (presented === null) return false;
    const idMatches = sameSecret(presented.clientId, registered.clientId);
    const secretMatches = sameSecret(presented.clientSecret, registered.clientSecret);
    return idMatches && secretMatches;
};

// The answer to a request authenticateClient refused (RFC 6749 section 5.2): 401 invalid_client,
// with a Basic challenge when the client tried HTTP Basic.
export const refuseClient = (req: ClientRequest, res: Response): Response => {
    if (req.headers.authorization !== undefined) res.set('WWW-Authenticate', 'Basic realm="codex"');
    return res.status(401).json({ error: 'invalid_client' });
};

// For tests that change the TORCHLIT_* variables: forgets the kept value so the next call reads them again.
export const resetTorchlitClient = () => {
    client = undefined;
};
