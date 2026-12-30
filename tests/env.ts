import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';

// Runs before each test file's imports, so it wins over values dotenv would load from a local .env.
process.env.PINO_LOG_LEVEL = 'silent';
process.env.MONGO_INITDB_DATABASE = 'codex-test';
// Empty rather than deleted: dotenv only fills in variables that don't exist yet.
process.env.ADMIN_USER_ID = '';
process.env.COOKIE_SECURE = '';
process.env.ALLOW_SIGNUP = '';
// Each test file gets its own fresh key directory; Codex generates current.pem in it on first use.
process.env.KEYS_DIR = mkdtempSync(path.join(tmpdir(), 'codex-test-keys-'));
// Likewise a fresh folder for the maps' image files.
process.env.MAPS_DIR = mkdtempSync(path.join(tmpdir(), 'codex-test-maps-'));
process.env.MAX_MAP_SIZE_MB = '';
// Required: Codex refuses to start without a valid issuer URL.
process.env.CODEX_ISSUER = 'https://codex.test';
// Torchlit Sign-in on, with one registered client; files testing it off set these empty before their imports.
process.env.TORCHLIT_CLIENT_ID = 'torchlit';
process.env.TORCHLIT_CLIENT_SECRET = 'torchlit-test-secret-at-least-32-characters';
process.env.TORCHLIT_REDIRECT_URIS = 'https://torchlit.test/auth/callback';
