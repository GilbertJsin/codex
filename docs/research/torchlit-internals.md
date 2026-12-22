# How Torchlit models and syncs maps, fog, grid and tokens

Research for [#53](https://github.com/GilbertJsin/codex/issues/53), child of the map [#52](https://github.com/GilbertJsin/codex/issues/52).

Primary source: Torchlit at commit `2fab4fd`, which is stock dungeon-revealer 1.17.1 (`package.json` `"version": "1.17.1"`) with no custom commits. Paths below are relative to the Torchlit repo root unless they start with `codex:`, which means this repo. Line numbers are from that commit.

## Answer in brief

- **Maps, grid and tokens are not in SQLite.** Each map is a folder `data/maps/<uuid>/` holding the map image, two fog PNGs and a `settings.json` with the grid and the whole token array. The server loads every `settings.json` into memory at boot and rewrites the whole file on each change. SQLite (`data/db.sqlite`) holds only notes, a legacy file-upload table and token-image metadata.
- **Fog is a raster image, not geometry.** The Campaign Owner paints on a 2D `<canvas>` in the browser and uploads the result as a PNG. There are two copies: *progress* (the Campaign Owner's working copy) and *live* (what Players see, replaced only when the Campaign Owner presses Send or Ctrl+S). The map image itself is sent to Players unfogged; the fog is an overlay their browser draws on top.
- **Sync is GraphQL live queries over Socket.IO, but writes are mostly REST.** Clients run `@live` queries; when the server calls `liveQueryStore.invalidate("Map:<id>")` it re-runs the query and pushes a JSON diff patch. Token moves, fog uploads and setting the active map go over plain HTTP (`PATCH /api/map/:id/token/:tokenId`, `POST /api/map/:id/fog|send`, `POST /api/active-map`). Only token add/update-many/remove, grid, title, map create/delete and pings are GraphQL mutations.
- **The map scene is three.js 0.126 through react-three-fiber 5**, but it is a flat 2D scene: one plane with the map texture, one with a canvas-drawn grid texture, one with the fog texture, then token meshes. There is no notion of physical size: the map is fitted to the browser viewport, so nothing here calibrates a grid to inches on a TV.
- **Auth is two shared passwords** (`DM_PASSWORD`, `PC_PASSWORD` env vars). No users, no campaigns. An unset password means anyone gets that role. The password travels as a Bearer header, as a query parameter, inside image URLs the server builds, and in the socket `authenticate` event.
- **One global table.** There is one `currentMapId` for the whole instance (`data/settings.json`) and one flat map library. Nothing is scoped to a campaign, and tokens link only to Torchlit notes, never to a character.

Cost, in short: **bridging** keeps a working map and fog editor but means teaching Torchlit Codex sign-in (ADR 0003 has the Codex half), adding campaign scoping and a character link to a store that has neither, building a second real-time channel between two servers, and still upgrading React 17 / Relay 10 / three 0.126 later. **Porting** means rewriting about 5,000 lines of React/r3f client (map view, DM map, eight map tools) in Svelte, but the server side is small (about 1,300 lines across `maps.ts`, `map-lib.ts`, `routes/map.js` and the GraphQL map module) and maps cleanly onto a Mongo collection plus files, Codex's Session auth and Codex's Campaign rooms. Calibration, the Tabletop Display, dice and the phone flow are new work on either route. Details and what can be lifted as-is are in [Porting vs bridging](#porting-vs-bridging).

## 1. Storage

### 1.1 Data directory layout

`DATA_DIRECTORY` (env, default `<repo>/data`; `server/env.ts:12`, `server/util.ts:12-20`) holds:

| Path | What | Source |
|---|---|---|
| `db.sqlite` | SQLite database | `server/server.ts:34-37` |
| `settings.json` | `{ "currentMapId": string \| null }`: the one map shown to Players | `server/settings.ts:4-10,16` |
| `maps/<uuid>/settings.json` | The map record: title, file names, grid, tokens, fog revisions | `server/maps.ts:134,152-155,226-229` |
| `maps/<uuid>/map.<ext>` | The map image as uploaded | `server/maps.ts:208,225` |
| `maps/<uuid>/fog.progress.png` | The Campaign Owner's working fog | `server/maps.ts:272` |
| `maps/<uuid>/fog.live.png` | The fog Players see | `server/maps.ts:293` |
| `files/token-image/<sha256>.<ext>` | Token images, content-addressed | `server/token-image-lib.ts:118,123-124,156-159` |
| `files/map-image/<sha256>_<uuid>.<ext>` | Map uploads in flight, moved into `maps/<uuid>/` on create | `server/map-lib.ts:161,173,191-192,212-230` |
| `files/…` | Legacy generic uploads (`file_uploads` table) | `server/file-storage.js:152` |

### 1.2 The map record (`maps/<uuid>/settings.json`)

`MapEntity` (`server/maps.ts:102-114`):

```ts
{ id, title, mapPath, fogProgressPath, fogLivePath,
  showGrid, showGridToPlayers,
  grid: null | { color, offsetX, offsetY, columnWidth, columnHeight },
  tokens: MapTokenEntity[],
  fogLiveRevision, fogProgressRevision }   // UUIDs, used as cache busters
```

- **Grid** (`server/maps.ts:37-43`) is in **map-image pixels**: an offset of the first line and a column width and height, so grids can be non-square. The Campaign Owner sets it with the configure-grid tool by dragging (Alt+drag moves the offset; `src/map-tools/configure-grid-map-tool.tsx:7-12,27-37`), saved by the `mapUpdateGrid` mutation (`server/map-lib.ts:271-295`). Legacy `{x, y, sideLength}` grids are upgraded on load (`server/maps.ts:63-84`).
- **Token** (`server/maps.ts:45-61`): `id, x, y` (map-image pixels), `radius, rotation, color, label, isVisibleForPlayers, isMovableByPlayers, isLocked, reference: null | {type: "note", id}, tokenImageId`. Records also carry `type` (always `"entity"`), `title` and `description` (`server/maps.ts:8-35`). New tokens default to radius = half a grid column, hidden from Players, not movable by Players (`server/maps.ts:376-390`). There is no HP, initiative, AC, size category or owner: a token knows nothing about who controls it.

Every write goes through `_updateMapSettings`, which `Object.assign`s into the in-memory record and rewrites the whole `settings.json` (`server/maps.ts:237-246`). Writes to one map are serialised by a per-resource promise queue (`server/util.ts:37-56`, keyed `map:<id>`). All maps are read into memory at startup (`server/maps.ts:137,144-182`); there is no lazy loading and no index, and `getPaginatedMaps` filters the in-memory array (`server/map-lib.ts:87-126`).

### 1.3 SQLite schema

Migrations run by `PRAGMA user_version` with fall-through `switch` cases (`server/database.ts:18-44`). The whole schema:

| Migration | Tables | Source |
|---|---|---|
| 0 → 1 | `file_uploads(id TEXT PK, title, path, created_at INT)` | `server/migrations/0.ts` |
| 1 → 2 | `notes(id TEXT PK, title, content, created_at, updated_at)`; imports legacy `data/notes/*.json` | `server/migrations/1.ts` |
| 2 → 3 | `notes` gains `type` (`'admin'`/`'public'`) and `is_entry_point`; index on `created_at DESC, id DESC`; FTS5 table `notes_search(id UNINDEXED, title, content, access)` | `server/migrations/2.ts` |
| 3 → 4 | `tokenImages(id INTEGER PK, title, sha256 BLOB UNIQUE, sourceSha256 BLOB, extension, createdAt)` | `server/migrations/3.ts` |

No map, fog, grid or token table exists. A migration of Torchlit data into Codex therefore reads the `maps/*/settings.json` files and the `tokenImages` table plus `files/token-image/`, and optionally `notes` for token references.

### 1.4 Small defects seen in the code

These matter if any of `maps.ts` is lifted:

- On load, `fogLiveRevision` is set from `rawMap.fogProgressRevision` (`server/maps.ts:174-177`), so after a restart the live cache buster equals the progress one.
- `updateMapImage` calls `fs.remove(map.mapPath)` with the bare file name, relative to the process's working directory, not the map folder (`server/maps.ts:338-340`).
- `PATCH /map/:id/token/:tokenId` reads `map.tokens` before checking `map` exists (`server/routes/map.js:267-270`), so an unknown map id throws instead of answering 404.

## 2. Real-time sync

### 2.1 Transport

- One Socket.IO 4.4 server on path `/api/socket.io` (`server/server.ts:42-44`). The client opens it with `io(getPublicHost(), { path: buildApiUrl("/socket.io") })` (`src/socket.ts:10-12`).
- GraphQL runs over that socket with `@n1ru4l/socket-io-graphql-server` 0.12 / `-client` 0.11 (`server/routes/graphql.ts:122-153`, `src/relay-environment.ts:39`). The schema is built code-first with `gqtx` (`server/graphql/index.ts:1,114-120`).
- Live queries: `@n1ru4l/in-memory-live-query-store` 0.8 wraps `execute` (`server/routes/graphql.ts:75,111-115`). Results are diffed with `@n1ru4l/graphql-live-query-patch-jsondiffpatch`, and the client applies the patches before handing results to Relay (`src/relay-environment.ts:48-58`). The `@live` directive is registered on the schema (`server/graphql/index.ts:119`).
- Invalidation keys are strings: `Map:<id>` (the store's default `Typename:id` key) and `Query.activeMap`. Server code invalidates directly (`server/live-query-store.ts:11-22`, e.g. `server/map-lib.ts:43,58,83,260,290`) or by emitting `invalidate` on a shared `EventEmitter` that REST routes use (`server/routes/graphql.ts:77-79`, `server/routes/map.js:156,187,328`). On invalidation the store re-runs the entire query for every subscriber and sends the diff; there is no per-field delta from the writer.
- Plain pub/sub (`@graphql-yoga/subscription`) is used for events that are not state: `mapPing` (`server/graphql/modules/map.ts:388-403,769-779`), chat and user presence.

### 2.2 What each client subscribes to

- **Player** (`/`): `query playerArea_PlayerMap_ActiveMapQuery @live { activeMap { id ...mapView_MapFragment } }` (`src/player-area.tsx:61-68`). It re-fetches when the tab becomes visible again (`src/player-area.tsx:105-117`).
- **Campaign Owner** (`/dm`): `query dmArea_MapQuery($loadedMapId, $noMap) @live { map(id: $loadedMapId) { ... } activeMap { id } }` (`src/dm-area/dm-area.tsx:104-114`). The Campaign Owner edits a *loaded* map that may differ from the *active* (shown) map.
- Role filtering happens in resolvers: `Map.tokens` returns only `isVisibleForPlayers` tokens unless the session is `admin` (`server/graphql/modules/map.ts:581-588`); `map(id)` and `maps` require admin, `activeMap` only requires auth (`server/map-lib.ts:297-315`).

### 2.3 Write paths

| Action | Path | Auth | Then |
|---|---|---|---|
| Move / edit one token | `PATCH /api/map/:id/token/:tokenId` (REST) | PC may change only `x,y`, only if the token is visible, unlocked and movable by players; DM may change every field | `invalidate Map:<id>` (`server/routes/map.js:266-331`) |
| Add / update-many / remove tokens | `mapTokenAddMany`, `mapTokenUpdateMany`, `mapTokenRemoveMany` (GraphQL) | admin | `invalidate Map:<id>` (`server/map-lib.ts:19-85`) |
| Save fog progress | `POST /api/map/:id/fog` multipart PNG | DM | new `fogProgressRevision`, `invalidate Map:<id>` (`server/routes/map.js:137-164`, `server/maps.ts:258-283`) |
| Send fog to Players | `POST /api/map/:id/send` multipart PNG | DM | writes both `fog.live.png` and `fog.progress.png`, new `fogLiveRevision`, **sets `currentMapId` to this map**, `invalidate Query.activeMap` (`server/routes/map.js:166-192`, `server/maps.ts:285-324`) |
| Show / hide map | `POST /api/active-map` | DM | `invalidate Query.activeMap` (`server/server.ts:164-185`) |
| Grid, title, create, delete | GraphQL mutations | admin | `invalidate Map:<id>` (`server/map-lib.ts:194-295`) |
| Ping | `mapPing` mutation → pub/sub | any authenticated | fan-out to `mapPing(mapId)` subscribers (`server/graphql/modules/map.ts:388-403`) |

Token drags are debounced 100 ms on the client and sent as a PATCH (`src/map-view.tsx:202-210`, `src/player-area.tsx:119-135`, `src/dm-area/dm-area.tsx:162-173`). Each PATCH rewrites `settings.json` and makes the server re-run and diff the map query for every connected client.

The fog flow, end to end: the brush and area tools draw into `mapContext.fogCanvas` with `destination-out` to reveal and `source-over` to shroud (`src/canvas-draw-utilities.tsx:21-25`, `src/map-tools/brush-map-tool.tsx:208-232`, `src/map-tools/area-select-map-tool.tsx:257-273`). On stroke end the canvas is `toBlob`'d and posted as progress (`src/dm-area/dm-map.tsx:768-772`, `src/dm-area/dm-area.tsx:233-272`). Send (button or Ctrl/Cmd+S) posts the same canvas as live (`src/dm-area/dm-map.tsx:700-714,1011-1018`, `src/dm-area/dm-area.tsx:191-231`). Players see the new `fogLiveImageUrl` (its `cache_buster` changed) through the live query and download the full PNG again (`src/map-view.tsx:1714-1745`). Fog never travels over the socket.

### 2.4 Images

`mapImageUrl`, `fogProgressImageUrl` and `fogLiveImageUrl` are built by resolvers as `/api/map/<id>/{map,fog,fog-live}?authorization=<password>&cache_buster=<revision>` with the role's password from `process.env` (`server/graphql/modules/map.ts:521-566`). The REST handlers stream the files with `res.sendFile` (`server/routes/map.js:38-106`). `/api/map/:id/map` and `/fog-live` need only the PC role, so **any Player can fetch the whole unfogged map image**; fog hides it only on screen. Token images are under `/files/…`, served by `express.static` with no auth (`server/routes/graphql.ts:193-198`); uploads go through a one-time capability URL (`PUT /files/token-image/…`, `server/routes/graphql.ts:156-191`).

## 3. Map scene (three.js / react-three-fiber)

- Stack: `three` 0.126.1, `react-three-fiber` 5.3.22 (the pre-`@react-three/fiber` package name), `@react-spring/three` (via `react-spring` 9.0.0-rc.3), `react-use-gesture` 9, `troika-three-text`, `leva` 0.9 for the token panel (`package.json` devDependencies; imports at `src/map-view.tsx:1-52`). `react-three-fiber` is imported in five files: `src/map-view.tsx`, `src/canvas-text.tsx`, `src/three-line.tsx`, `src/map-tools/map-tool.tsx`, `src/map-tools/area-select-map-tool.tsx`.
- `<Canvas camera={{ position: [0, 0, 5] }}>` (r3f's default perspective camera) with an ambient light and a custom raycast filter that orders hits by `renderOrder` (`src/map-view.tsx:1749-1792`).
- Layers, in order (`src/map-view.tsx:1239-1323`): a plane with the map as a `CanvasTexture`; if enabled for this role (`showGrid` for DM, `showGridToPlayers` for Players), a plane with the grid drawn by Canvas2D into another `CanvasTexture` (`src/map-view.tsx:1058-1158`); a plane with the fog `CanvasTexture`, opacity 1 for Players (`src/player-area.tsx:246`) and 0.5 for the Campaign Owner (`src/dm-area/dm-map.tsx:827`); then tokens and pings.
- Map and fog are redrawn into canvases capped at `maximumSideLength`, derived from the GPU's `MAX_TEXTURE_SIZE` (`src/map-view.tsx:1121-1130,1360-1415`). Coordinates convert between image pixels (what the server stores), canvas pixels and three units through `helper.coordinates.{imageToCanvas, canvasToThree, threeToCanvas}` (`src/map-view.tsx:1437-1470`).
- Zoom and pan are spring-animated scale and position of the scene group, driven by gestures (`src/map-tools/drag-pan-zoom-map-tool.tsx`). The map always starts fitted to the viewport (`src/map-view.tsx:1382-1387`).
- **No physical calibration.** Nothing relates grid columns to screen pixels or inches; zoom is free. A Tabletop Display (one grid square = one inch on any TV) needs a new orthographic, fixed-scale view on either route.
- Map tools (`src/map-tools/`): drag-pan-zoom, brush (fog), area-select (fog rectangles), configure-grid, mark-area, token-marker (place tokens), player-map-tool (Players' ping and mark). The `MapTool` interface is a React component plus gesture handlers (`src/map-tools/map-tool.tsx`).

## 4. Campaign Owner and Player areas

- Routing is by path only: `/dm` loads `DmArea`, everything else `PlayerArea`; `?map_only` hides the Player toolbar (`src/index.tsx:32-50`). The server returns `index.html` for `/` and `/dm` (`server/server.ts:227-233`).
- **DM area** (`src/dm-area/dm-area.tsx`, `dm-map.tsx`): map library and upload, token image library and cropper, notes editor, grid configuration, fog brush and area tools with Send, show/hide map, token editing through a leva panel, a context menu to add tokens, ping, and chat with dice.
- **Player area** (`src/player-area.tsx`): the active map with live fog, movable tokens (where allowed), ping, mark area, notes marked public, and chat with dice. With no active map it shows a splash screen (`src/player-area.tsx:91`).
- The Campaign Owner can open the Player view on the same password: the socket keeps `desiredRole` when the password is the DM's (`server/server.ts:300-304`, `src/authenticated-app-shell.tsx:250-254`).

## 5. Auth

- Roles come from comparing the given password with `PC_PASSWORD` and `DM_PASSWORD` (`server/server.ts:68-85`). **If a password is unset, every request gets that role**, so with no `DM_PASSWORD` everyone is DM.
- HTTP: the password comes from `Authorization: Bearer <pw>` or `?authorization=<pw>` (`server/server.ts:87-100`); `requiresPcRole` / `requiresDmRole` gate routes (`server/server.ts:102-135`). The client stores the password in local storage and adds the header to every fetch (`src/player-area.tsx:386-416`, `src/dm-area/dm-area.tsx:140-157`).
- Socket: a socket starts `unauthenticated`; the client emits `authenticate { password, desiredRole }`, the server maps `DM` → `desiredRole` (`admin` or `user`) and `PC` → `user`, then registers the socket with the GraphQL server and replies `authenticated` (`server/server.ts:276-314`). The role sits in a `WeakMap<Socket, {id, role}>` (`server/socket-session-store.ts`) and resolvers check it with `requireAdmin` / `requireAuth` (`server/auth.ts`).
- There are no users, no identity beyond a chosen display name, no expiry and no campaigns. Passwords appear in image URLs (section 2.4), so they end up in browser history and proxy logs.
- Codex already has the other half of a shared sign-in: authorization code + PKCE at `/api/auth/authorize` and `/api/auth/token`, refresh and `/api/auth/revoke` for Torchlit's backend (`codex:docs/adr/0003-torchlit-sign-in-shares-the-session.md`, `codex:README.md` line 43). Nothing on Torchlit's side uses it yet.

## 6. Codex today, for comparison

- Server: Express 4 + Socket.IO 4.5 + MongoDB driver 4 (`codex:package.json`). Collections include `users`, `campaigns`, `characters`, `sessions`, `authCodes` (`codex:src/db/Mongo.ts:113-125,213-222`).
- Sockets: the handshake carries a Codex access token (`auth: { token }`), checked against the Session; sockets join `user:<id>` and `session:<sid>` rooms and a Campaign room named by the Campaign id via `join-room`; they end with the Session or the token (`codex:src/sockets.ts:15-138`). Events today: `join-room`, `chat-message`, `change-character`, `add-character`, `delete-character`, relayed by `SocketsController` (`codex:src/controllers/SocketsIO/SocketsController.ts`). Codex has its own dice (`codex:src/services/DiceHandler.ts`).
- Client: Svelte 3, Rollup, `svelte-spa-router`, `socket.io-client` 4.5 (`codex:src/client/package.json`). No canvas, three.js or map code.

So Codex already has the things Torchlit lacks for this plan: people, Campaign Owner versus Player per Campaign, Session-bound sockets, per-Campaign rooms, and characters to link tokens to. Torchlit has what Codex lacks: a working map, grid, fog and token editor.

## Porting vs bridging

### Porting into Codex

| Piece | Work | Notes |
|---|---|---|
| Map store | Small | A `maps` collection with `campaignID`, the `MapEntity` fields and tokens as an array or a `tokens` collection; images and fog PNGs on disk or GridFS. Per-token updates (`$set` on one array element) replace whole-file rewrites. |
| Map REST and mutations | Small | About 1,300 lines in Torchlit (`maps.ts` 602, `map-lib.ts` 336, `routes/map.js` 334, the GraphQL map module 779 including schema boilerplate). Most of it is plumbing that becomes Express routes with Codex auth middleware. |
| Sync | Small to medium | Socket.IO events in the Campaign room (`token-moved`, `fog-updated`, `map-shown`, `ping`) instead of GraphQL live queries. Role filtering (hidden tokens, progress fog) has to happen when emitting, per socket, the way `SocketsController` already addresses people. |
| Auth | None new | Codex Sessions and Campaign roles. |
| Client map view and tools | **Large** | About 5,000 lines of React + r3f + Relay + leva (`map-view.tsx` 1,829, `dm-map.tsx` 1,290, map tools about 1,440, `player-area.tsx` 457), rewritten in Svelte. The scene is 2D planes, so it could be plain three.js, Canvas2D or a 2D library; it does not need r3f. |
| Data migration | Small | Read `data/maps/*/settings.json` and images, `tokenImages` and `files/token-image/`. Optionally notes. |
| Calibration, Tabletop Display, dice, phone flow | New either way | Not present in Torchlit. |

### Bridging Torchlit and Codex

| Piece | Work | Notes |
|---|---|---|
| Identity | Medium | Torchlit has to drop passwords for Codex sign-in (ADR 0003's client side: authorize redirect, token swap, refresh loop, revoke on sign-out) and map Codex Campaign roles to `admin`/`user`. Today's role model is one bit per socket. |
| Campaign scoping | Medium | Torchlit has one global `currentMapId` and one map library; scoping means changing the store, every resolver and the REST routes, or running one Torchlit per Campaign. |
| Token ↔ character link | Medium | Tokens only reference notes; HP, AC, conditions and ownership would have to live in Codex and be joined across apps. |
| Shared real-time layer | Medium to large | Two Socket.IO servers with different auth and paths. Either Codex speaks Torchlit's GraphQL-over-socket protocol, Torchlit joins Codex rooms, or a third broker sits between them. Every event in the shared schema (token moves, fog, dice, effects, combat feed) needs a defined owner and direction. |
| Old stack | Large, deferred | React 17, Relay 10 (`babel-plugin-relay/macro`, `relay-hooks`), `react-three-fiber` 5 (renamed package, breaking API changes to reach current `@react-three/fiber`), three 0.126 (`planeBufferGeometry` and other since-removed names in use, e.g. `src/map-view.tsx:1248-1251`), Vite 2, `patch-package` patches (`patches/`). Staying on it means no upgrades; upgrading is its own project. |
| Operations | Small | Two apps behind Nginx Proxy Manager (already the case). |

The bridge keeps a working editor on day one, but every item on the map's priority list (calibrated grid, Tabletop Display, dice on the table, phone sheets that act on tokens) needs either new Torchlit code on the old stack or new cross-app plumbing.

### Reusable as-is or nearly so

- **The data model and its rules**: the `MapEntity` / grid / token shape (`server/maps.ts:37-114`), the token permission rule (PC moves only visible, unlocked, movable tokens; `server/routes/map.js:280-317`), hidden-token filtering for Players, the progress-vs-live fog split, and revision UUIDs as cache busters. These are plain TypeScript with no framework ties.
- **The per-resource task queue** (`server/util.ts:37-56`): small, framework-free.
- **Fog as a raster mask** with `destination-out` / `source-over` brush compositing (`src/canvas-draw-utilities.tsx`): Canvas2D code that ports to any framework.
- **Grid drawing** (`drawGridToContext`, `src/map-view.tsx:1058-1091`): pure Canvas2D.
- **Coordinate helpers** (image ↔ canvas ↔ scene, `src/map-view.tsx:1437-1470`) and texture-size capping (`src/map-view.tsx:1121-1130`): plain math.
- **The data on disk**: simple JSON and PNG files, easy to migrate.
- License: ISC (`LICENSE`), which permits copying with the notice kept.

### Tied to Torchlit's old stack

- Everything under `src/` that renders: React 17 components, Relay fragments compiled by `relay-compiler` 10 into `__generated__/`, r3f 5 JSX, `@react-spring/three` animation, `react-use-gesture` handlers, leva panels, Chakra UI and Emotion styling.
- The GraphQL layer: `gqtx` schema, n1ru4l live-query store and Socket.IO transport, `fp-ts` ReaderTask wrappers. Codex would have no use for it after a port.
- The password auth and the `WeakMap` socket session.

## Open points this research does not settle

- Whether a port should keep fog as a raster PNG (simple, matches Torchlit, coarse to sync) or move to vector reveal shapes (small events over the socket, which suits a shared real-time schema better). Torchlit offers no evidence for either beyond working with PNGs.
- Which renderer a Svelte port should use; this was not evaluated here.
- Whether Players' phones should receive the unfogged map image at all, given that Torchlit sends it to anyone with the PC password (section 2.4). For the Tabletop Display it does not matter; for phone views it is a spoiler leak.
