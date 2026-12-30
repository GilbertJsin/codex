# Codex
A self-hosted, LAN-only campaign, character-sheet and monster app that we use alongside Torchlit, our map and fog-of-war app, for in-person D&D 5E games.

## Key Features
- **Campaign Management** - Create, destroy and join campaigns, invite/kick players
- **Live Games** - See/edit your character sheet, send messages to fellow players, roll some dice
- **Game Overview for GMs** - All character/NPC sheets in one place with system specific useful info
- **Maps** - The Campaign Owner's battlemaps, world maps and pictures, kept with each Campaign
- **Character Sheets** - All the things you would expect from digital character sheets, fully incorporated rolling and more
- **Import/Export** - Import/export your characters into simple .json files or between campaigns.
- **Language Module** - Transcribe message into a fantasy language (supports elvish, dwarvish and gnomish)

### D&D 5E
- **Quick-Create** - Create a new character quickly with 5E SRD Classes, Races, Spells and Equipment included *(I)*
- **Roll20 Import** - Import characters exported from Roll20 using the [VTTES](https://github.com/justas-d/roll20-enhancement-suite) plugin.
- **SRD Monsters** - As a GM, view, save, add and modify monsters in your campaigns (with all SRD monsters included)
- **GM Overview** - Includes initiative tracker and simple ordered views of characters' armor class and passive perceptions

*(I)* As there are no subclasses/backgrounds under the OGL, these still have to be added manually.

### Other systems
The code inherited from upstream also supports Cairn (character reroll, GM overview with Cairn SRD monsters) and Shadowdark (character sheet and ShadowDarklings import). We don't use them at the table.


## Dev Environment
You will need the following variables in a `.env` file in the repo root:
```
MONGO_INITDB_DATABASE=codex
MONGO_URL=mongodb://mongo/codex?readPreference=primary
CODEX_ISSUER=http://localhost:3000
```
`CODEX_ISSUER` is the `iss` claim of every access token: the URL Codex is reached at, such as `https://codex.example.org`. Codex refuses to start if it is unset or not an http(s) URL. Anything that checks Codex's tokens (such as Torchlit) must expect exactly this value; after a change, tokens already issued stop verifying in Codex and recover through one refresh. Access tokens carry `sub` (the User's `_id`), `preferred_username`, `iss`, `aud` (`codex`, or `torchlit` for tokens Codex issues to Torchlit), `iat` and `exp`, plus the private claims `sid` (the Session) and `mustChangePassword` (only when true).

Access tokens are signed with RS256 by a private key kept in `KEYS_DIR` (defaults to `keys` in the working directory, see `docs/adr/0002-asymmetric-access-token-signing.md`). On first start Codex generates `current.pem` there (a 2048-bit RSA private key, PKCS#8, file mode `0600`); the public key is derived from it and never stored. Codex refuses to start if `KEYS_DIR` is not writable; it creates `KEYS_DIR` itself but not its parent directories. The production image sets `KEYS_DIR=/keys`: in production, mount a named volume there (for example `docker run -v codex-keys:/keys ...`) so the key survives container rebuilds: with a new key, every access token signed by the old one stops verifying, and anything else that checks Codex's tokens (such as Torchlit) sees a different key. Never commit or share the files in it.

Codex publishes the public keys at `GET /.well-known/jwks.json` (no sign-in needed, `Cache-Control: public, max-age=300`): `current` and, after a rotation, `previous`, each with its RFC 7638 thumbprint as `kid`, `alg: RS256` and `use: sig`. Verifiers such as Torchlit pick the key whose `kid` matches the token header, and must re-fetch the JWKS when they see a `kid` they don't know rather than reject the token, because the cached copy may predate a rotation. To rotate, run `yarn rotate-keys` where Codex runs, with the same `KEYS_DIR` (for example `docker exec <container> yarn rotate-keys`), then restart Codex: it replaces `previous.pem` with `current.pem` and generates a new `current.pem`, never leaving `KEYS_DIR` without a `current.pem` (with no `current.pem`, it keeps `previous.pem` and only generates a new `current.pem`). Tokens signed by the dropped key stop verifying, so it warns if that key was still signing less than 10 minutes ago; wait 10 minutes between rotations so no token still in use is rejected.

Torchlit Sign-in (see `docs/adr/0003-torchlit-sign-in-shares-the-session.md`) is off unless Torchlit is registered as Codex's one OAuth client, with all three of `TORCHLIT_CLIENT_ID` (the `client_id` Torchlit sends), `TORCHLIT_CLIENT_SECRET` (its client secret: a random string of at least 32 characters, for example from `openssl rand -base64 32`; never commit it) and `TORCHLIT_REDIRECT_URIS` (the comma-separated URLs Codex may send Torchlit's one-time codes back to, such as `https://torchlit.example.org/auth/callback`). Redirect URIs are matched exactly as written, never by prefix, so list each one Torchlit uses, including any port; each must be an absolute http(s) URL with no `#` fragment. Torchlit authenticates with its client id and secret either as HTTP Basic or as `client_id` and `client_secret` form parameters, not both. After 10 failed client authentications from one IP in 15 minutes, `/api/auth/token` and `/api/auth/revoke` answer 429 `{"error":"temporarily_unavailable"}` until the window passes; Torchlit's successful requests and failed grants never count. With the three variables unset, `/api/auth/authorize`, `/api/auth/token` and `/api/auth/revoke` answer 404 as if they didn't exist; with only some of them set, a client secret under 32 characters or an invalid redirect URI, Codex refuses to start, and the startup log says whether Torchlit Sign-in is on. There is no client registry and no admin screen for it: change the variables and restart.

A Torchlit Sign-in starts with Torchlit sending the browser to `GET /api/auth/authorize?response_type=code&client_id=...&redirect_uri=...&state=...&code_challenge=...&code_challenge_method=S256` (authorization code with PKCE, RFC 6749 and RFC 7636; `S256` only, and `state` is required). An unknown `client_id` or a `redirect_uri` not in `TORCHLIT_REDIRECT_URIS` gets a 400 error page and is never redirected to; any other invalid request redirects to `redirect_uri` with `error=invalid_request` and the `state`. There is no consent screen. If the browser's refresh cookie names a live Session, Codex redirects straight back to `redirect_uri` with `code` and `state`, without rotating the cookie: the Torchlit Sign-in joins that Session, so `sid` is the same in both apps' tokens. Otherwise it sends the browser to the Codex sign-in page (`/#/auth?return=...`), which goes back to the authorize request after sign-in (also after a Sign-up and then sign-in, or a forced Password Change); the page only follows a `return` that starts with `/api/auth/authorize?` or is exactly a table screen's path (`/dm/<campaign id>` or `/tabletop/<campaign id>`), and ignores anything else. A User with a Temporary Password gets no code until they have done the Password Change. The code is single use, lasts 60 seconds and is bound to the PKCE challenge, the redirect URI and the Session; Codex stores only its hash, in the `authCodes` collection.

Torchlit's backend swaps the code at `POST /api/auth/token` (RFC 6749, `application/x-www-form-urlencoded`, with its client credentials, rate-limited like sign-in), with `grant_type=authorization_code`, `code`, `code_verifier` and the same `redirect_uri`. Codex answers `{"access_token", "token_type": "Bearer", "expires_in": 600, "refresh_token"}` with `Cache-Control: no-store` and no `id_token`: the access token has `aud` `torchlit`, the same claims and keys as Codex's own, and the `sid` of the Session the sign-in joined. A code that is unknown, expired or already used, a wrong `code_verifier` or `redirect_uri`, or a Session or User that is gone answers 400 `{"error": "invalid_grant"}`; a code is used up even by a failed attempt, and a reused code doesn't end the Session. With `grant_type=refresh_token` and `refresh_token`, Torchlit gets a new access token and a new refresh token. Torchlit's refresh token is its own, separate from Codex's cookie, and stored (as a hash) on the Session: it rotates on every use and extends the Session as a Codex refresh does, and a new code exchange on the same Session replaces it. The previous refresh token still gets an access token for 30 seconds after a rotation, but then the response has no `refresh_token` (Torchlit keeps the one the first request got). A refresh answers `invalid_grant` once the Session has ended: signed out of Codex on that device, signed out everywhere, a Password Reset, expired after 90 days unused, or its User deleted. Wrong or missing client credentials answer 401 `{"error": "invalid_client"}`, a missing parameter `invalid_request`, and any other `grant_type` `unsupported_grant_type`.

Signing out works across both apps without Codex ever calling Torchlit. When the person signs out of Torchlit, Torchlit's backend sends `POST /api/auth/revoke` (RFC 7009, `application/x-www-form-urlencoded`, with its client credentials as for `/api/auth/token`) with `token` set to its refresh token (the current one, or the previous one within 30 seconds of a rotation). That ends the whole Session, so the person is signed out of Codex on that device too, and its sockets are closed. Codex answers 200 with an empty body whether or not the token named a Session (unknown, already revoked or expired tokens included), ignores `token_type_hint`, and answers 400 `{"error": "invalid_request"}` without a `token` and 401 `{"error": "invalid_client"}` for wrong or missing client credentials. In the other direction, signing out of Codex on a device, signing out everywhere, a Password Reset, or a Password Change (which ends the User's other Sessions) ends the Session Torchlit's sign-in shares, so Torchlit's next refresh answers `invalid_grant`: Torchlit learns of it within 10 minutes, the access token's lifetime, and should then sign the person out.

Torchlit reads Campaign membership with two endpoints, which accept an access token (`Authorization: Bearer ...`) with `aud` `torchlit` or `codex`; every other endpoint accepts only `codex`. `GET /api/campaigns/:id/role` answers `{"role": "owner" | "player" | "none"}`: `owner` for the Campaign Owner, `player` for a Player, and `none` otherwise, including for a Campaign that does not exist or an id that is not a Campaign id. `GET /api/my-campaigns` answers an array of the Campaigns the User owns or plays in, each as `{"_id", "name", "system", "role"}` with `role` `owner` or `player`. Without a token both answer 403, with an invalid one 401, and while the User must change their password 403 `{"code": "password_change_required"}`.

If no other Admin can do a Password Reset for someone (for example, a sole Admin who has forgotten their password), run `yarn reset-password <username>` where Codex runs, with the same `MONGO_URL` (for example `docker exec <container> yarn reset-password <username>`). It works for any User. It prints a new Temporary Password once, which the User must replace with a Password Change when they next sign in, and it ends all of that User's Sessions. It never takes the password as an argument, so none lands in shell history. It runs outside the Codex server, so a socket that User still has open closes when its access token expires, within 10 minutes, rather than at once.

Optional: `ALLOW_SIGNUP` (set to `true` to let people sign up themselves; off by default, so Admins create Users from the admin users screen. While the instance has no Users at all, Sign-up is open anyway and that first User becomes the Admin, see `docs/adr/0001-first-user-becomes-admin.md`), `ADMIN_USER_ID` (the `_id` of the User the startup migration marks as Admin, only while no Admin exists; it never removes the flag from anyone, and other Admins are managed from the admin users screen), `PORT` (server port, defaults to `3000`), `DEV` (if set, the startup log prints a localhost URL), `PINO_LOG_LEVEL` (defaults to `info`) and `COOKIE_SECURE` (set to `true` to add the `Secure` flag to the refresh cookie, so browsers only send it over HTTPS; off by default because the instance is LAN-only over plain HTTP, and the startup log says whether it is on).

Campaigns' maps are kept as image files in `MAPS_DIR` (defaults to `maps` in the working directory), under names Codex makes up, with everything else about them in the `maps` collection. Like `KEYS_DIR`, Codex creates the folder itself but not its parents, and refuses to start if it isn't writable. The production image sets `MAPS_DIR=/maps`: mount a named volume there (for example `docker run -v codex-maps:/maps ...`), or a rebuild loses the images. Back it up together with the database, as neither is any use alone. A map can be a PNG, JPEG or WebP of up to `MAX_MAP_SIZE_MB` megabytes (defaults to `50`; Codex refuses to start if it isn't a number above 0) and about 268 megapixels (16383 × 16383). Only the Campaign Owner can reach a Campaign's maps. Their files are served from links that Codex signs for one file each and that stop working after 10 minutes, so anyone given such a link can open that file until then.

### Docker
There is a Docker dev setup (Linux recommended, WSL2 should work as well):
- `./bin/start-dev.sh` ~ creates the needed Docker volumes and starts separate client, server and MongoDB containers via `docker-compose.dev.yml`
- `./bin/stop-dev.sh` ~ stops the containers; you can also just Ctrl+C the running process, which calls this script to exit cleanly

You might need to add the execution permission for both of these, like so: `chmod +x <script>`.

The server listens on port `3000` and the client dev server on `8080`.

### Manual MongoDB
You can also run your own local MongoDB instance and run Codex like this (Node 18 recommended):
1. Create a local Docker MongoDB container ~ `docker run -d -p 27017:27017 -v ~/mongodb_data:/data/db --name codex-mongo-local mongo:latest`.
2. Change the `MONGO_URL` variable in `.env` to `mongodb://localhost:27017`.
3. Run either the full stack with `yarn run-stack-dev` OR in two separate terminals: `yarn server-dev` in the repo root and `yarn dev` in `src/client`.

### Table screens
The Campaign Owner's screen (`/dm/<campaign id>`) and the Tabletop Display (`/tabletop/<campaign id>`) are a separate React front end in `src/table`, built with Vite (see `docs/adr/0004-one-app-with-react-table-screens.md`). It has its own `package.json` and `yarn.lock`, and works on Node 18. Only the Campaign Owner can open either one, from the "Open table" link on a D&D 5E Campaign's screen. They use the device's existing Session, and send the User to the Codex sign-in page and back if there is none.

To use the TV as the Tabletop Display, set it to extend the desktop rather than mirror it. Press **Open Tabletop Display** on the Campaign Owner's screen, drag the new window to the TV and press **Full screen** in its top right corner. The button hides itself, and comes back when the mouse moves over the window. **Show** on a map puts it there, and **Stop showing** leaves the TV black. **Grid** on a to-scale map lines up its squares with the image: drag a box over squares you can count and type how many it covers, or say how many squares wide the map is, then nudge the numbers until the lines agree at the far corner. Changes are saved as you make them, and the lines are only drawn on the TV if you turn that on. The browser only keeps the TV awake when Codex is opened over HTTPS or on `localhost`; otherwise turn off sleep on the computer.

Both screens are kept up to date over Socket.IO by the table events (see `docs/adr/0005-table-events-cut-per-audience-with-snapshots.md`), whose types are in `src/interfaces/TableEvents.ts` for the server and the front end alike.

- **Build:** `yarn build-table` installs its packages and builds it into `src/table/dist`, which the server serves on port `3000`. `yarn build-prod` includes it, and so does the production image, which runs `build-prod` when it starts, and `yarn run-stack-dev`. The Docker dev setup and `yarn server-dev` on its own don't, so run it once there before using "Open table".
- **Develop:** run `yarn install` in `src/table` once, then `yarn dev-table` in the repo root with the server already running on port `3000` (Docker or not). Open `http://localhost:5173/dm/<campaign id>`: changes to `src/table` show at once, and everything else, including `/api`, `/socket.io` and the sign-in page, is passed on to the server. The sign-in page needs the Svelte client to be built (`yarn build-client`).


## Credits
Codex is a fork of [morii-vtt](https://github.com/fjallnari/morii-vtt) by fjallnari, licensed under the MIT License. The original [LICENSE](LICENSE) and [Legal.md](Legal.md) are kept as-is.


## 📝 Licenses
-   **Notice of Open Game Content:** This project uses *open game content* under the [Open Gaming License, Version 1.0a](Legal.md).
-   **Designation of Open Game Content:** This project contains classes, races, spells, equipment and general rules contained in SRD5 under the aforementioned OGL license.
-   **Source Code:** The source code itself (typescript, svelte etc.) is licensed under the [MIT License](LICENSE).
-   **Race Icons:** All 5E race icons were created by fjallnari using Midjourney.
-   **Class Icons:** All 5E class icons were created by [Jime Mosqueda](https://www.artstation.com/jimemosqueda).
-   **Fonts:** *Midjungards* (the elvish font) was made by [Robert Pfeffer](http://robert-pfeffer.net). *Moonrune* (the dwarvish & gnomish font) was made by Morten Bek.
-   **Cairn:** All Cairn-related info comes from [Cairn SRD](https://cairnrpg.com/cairn-srd/), created by Yochai Gal and provided under the [CC-BY-SA 4.0.](https://creativecommons.org/licenses/by-sa/4.0/) license.
