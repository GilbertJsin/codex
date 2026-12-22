# Rendering spell and projectile effects over the map

Research for [#55](https://github.com/GilbertJsin/codex/issues/55), a child of the map [#52](https://github.com/GilbertJsin/codex/issues/52).

**Question.** What's the best way to render animated projectiles and area spells (arrow, lightning bolt, fireball with a lingering scorch mark, cone and circle templates) over a battlemap at high frame rates on a 4K **Tabletop Display**? The candidates are a PixiJS overlay, effects drawn inside Torchlit's three.js scene, or plain Canvas 2D. The comparison covers particle tooling, layering over fog and tokens, frame rates on modest GPUs, and describing effects as data.

## Lean

**Draw effects inside Torchlit's existing three.js scene** as a new effects layer. Give it two `renderOrder` slots: one under the tokens for ground effects (scorch marks, cone and circle templates) and one over the tokens for projectiles and bursts. Drive it from an effect event that the server broadcasts, the same way Torchlit already handles map pings. For v1, use hand-built textured quads, instanced sprites and sprite-sheet or video textures. Adopt `three.quarks` for particles only after the three.js upgrade, because current releases need `three >= 0.182`.

Use PixiJS only if Torchlit's renderer is replaced outright. If that happens, PixiJS v8 is the natural 2D map engine, because Foundry VTT's canvas is built on PixiJS. A *separate* PixiJS overlay on top of Torchlit's canvas is the weakest option, and plain Canvas 2D is ruled out for animated effects at 4K.

## How Torchlit renders the map today

From `src/map-view.tsx` in the read-only Torchlit clone (stock dungeon-revealer 1.17.1, `react-three-fiber` 5.3.22, `three` 0.126.1):

- **One WebGL canvas.** One react-three-fiber `<Canvas camera={{ position: [0, 0, 5] }} pixelRatio={window.devicePixelRatio}>` holds everything. Pan and zoom are applied as a react-spring `scale` and position on the scene, not as a DOM transform.
- **Layering by `renderOrder`.** An enum sets the order: `map = 0, mapGrid = 1, token = 2, tokenTextBackground = 3, tokenText = 4, tokenGesture = 5, marker = 6, outline = 7`.
- **Map, grid and fog share one group.** The map image, the grid (a `CanvasTexture`) and the fog (a transparent `meshBasicMaterial` with a `CanvasTexture` drawn from the fog PNG) all sit in the `renderOrder={map}` group. Tokens render above that group. Fog therefore covers the *map* but never the tokens. Players see a token only when its `isVisibleForPlayers` is set.
- **Map pings already work like effects.** `MapPingRenderer` subscribes to `mapPing` (GraphQL subscription) events carrying `{ id, x, y }`. Each event mounts a `MarkedAreaRenderer`: a `ringBufferGeometry` animated with react-spring (scale up and fade out over 2000 ms) that removes itself on rest. Positions convert from image to scene coordinates with `calculateX`/`calculateY` and the shared `ratio`. A spell effect is the same shape of problem: a broadcast event with a type, points and a lifetime.

## Comparison

| | Inside Torchlit's three.js scene | PixiJS overlay (separate canvas) | Plain Canvas 2D overlay |
|---|---|---|---|
| **Layering with fog and tokens** | Full control. The effects group gets a `renderOrder` below tokens (ground effects) or above them (projectiles). Effects can be kept out of fogged areas by sampling the fog texture or by placing them under the fog. | Only *above* everything, because it is a second DOM layer over the whole WebGL canvas. Going under tokens or under fog means rebuilding token and fog masks in PixiJS. | Same as PixiJS: above everything only. |
| **Pan, zoom and calibration** | Free. Effects live in scene coordinates and reuse the image-to-scene helpers. | You must mirror Torchlit's pan, zoom and calibration transform into the PixiJS stage every frame. | Same as PixiJS, by hand. |
| **Particle tooling** | `three.quarks` (MIT): batched WebGL and WebGPU renderers, trails, emitter shapes, behaviours, JSON export from a visual editor. Its peer is `three >= 0.182.0` (0.18.0, Nov 2026). The last line that accepts 0.126 is 0.5.x (2022, `>= 0.120.0 < 0.138.3`). `three-nebula` 13.3.0 accepts `three >= 0.122.0`. Plain instancing also works. | v8 has a built-in `ParticleContainer`/`Particle`, which the docs describe as "experimental". `@pixi/particle-emitter` 5.0.10 still peers on PixiJS `>=6.0.4 <8.0.0`, so it does not support v8. | None. You draw everything yourself on the CPU. |
| **4K frame rate** | GPU. Shares the map's single canvas and draw loop, so it adds no second compositing layer. Effects cost overdraw on transparent quads. | GPU, but it adds a second full-screen transparent WebGL canvas the browser must composite. A shared-context mode avoids that cost. | CPU rasterised. An animated overlay redraws ~8.3 M pixels (3840x2160) every frame. Fine for static templates, poor for particles. |
| **Fits the current code** | Yes: React components in the existing tree, like map pings. | New dependency and second renderer next to three 0.126 and React 17. | Yes, but limited. |

### Notes behind the table

- **three.js `renderOrder`.** The docs say it lets "the default rendering order of scene graph objects to be overridden although opaque and transparent objects remain sorted independently. When this property is set for an instance of Group, all descendants objects will be sorted and rendered together." ([Object3D docs](https://threejs.org/docs/pages/Object3D.html)) So an effects group with its own order slot is the native way to layer. Because fog sits in the same group as the map, putting effects *under* the fog would need either a split of that group or a fog-texture lookup in the effect's material. Ground effects should be hidden where players can't see. Projectiles and bursts can stay above the fog.
- **PixiJS can share three.js's context.** The PixiJS v8 guide "Mixing PixiJS and Three.js" passes Three.js's WebGL context into `PIXI.WebGLRenderer.init()` with `clearBeforeRender: false`. You call `resetState()` on each renderer before it draws, and the order can interleave (for example PixiJS → Three.js → PixiJS). Caveats: enable `stencil: true` on the three renderer for PixiJS masks, resize both renderers together, and note that textures are not shared between them ([PixiJS guide](https://pixijs.com/8.x/guides/third-party/mixing-three-and-pixi)). This takes away the double-compositing cost but not the coordinate mirroring. It also requires driving Torchlit's render loop by hand, which react-three-fiber 5 owns.
- **PixiJS overlay basics.** A transparent overlay uses `backgroundAlpha: 0`. `resolution` with `autoDensity` handles high-DPI, and `preference` picks WebGL or WebGPU ([PixiJS Application guide](https://pixijs.com/8.x/guides/components/application)).
- **PixiJS particles.** `ParticleContainer` claims "hundreds of thousands or millions of particles at high FPS", but gives no benchmark. Particles lack "children, events, or filters", and all particles in a container share one blend mode ([PixiJS ParticleContainer guide](https://pixijs.com/8.x/guides/components/scene-objects/particle-container)). The older emitter library's README recommends PixiJS v6 ([particle-emitter](https://github.com/pixijs-userland/particle-emitter)). Versions and peers above come from the npm registry (`registry.npmjs.org`), queried 2026-12-22.
- **VTT precedent.** Foundry VTT's canvas is "a WebGL-powered canvas which uses the PixiJS library" ([Foundry API docs](https://foundryvtt.com/api/)). Foundry is a whole 2D VTT renderer built on PixiJS, *not* an overlay on another engine. That supports PixiJS as a renderer choice, not as an add-on to Torchlit.
- **Canvas 2D.** MDN's optimisation advice exists because Canvas 2D work is costly. It recommends layering several canvases so static parts aren't redrawn, avoiding `shadowBlur`, using integer coordinates, and pre-rendering sprites to offscreen canvases or `ImageBitmap` ([MDN, Optimizing canvas](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas)). Glow, blur and additive blending are exactly what spell effects need, and they are GPU-cheap but CPU-expensive. Torchlit already uses Canvas 2D the right way: it draws fog and grid once into a `CanvasTexture`.

## Frame rates on modest GPUs

No primary source publishes comparable benchmarks for these three options, so this section is guidance, not measurement.

- **Draw calls.** react-three-fiber's performance guide suggests "no more than 1000 as the very maximum, and optimally a few hundred or less". Instancing puts "hundreds of thousands of objects in a single draw call". Its `PerformanceMonitor` and regression API lower `dpr` when frame rate drops. The guide's example moves `dpr` between 1 and 2 ([r3f scaling performance](https://r3f.docs.pmnd.rs/advanced/scaling-performance)). Batched particle libraries (three.quarks) exist for this reason.
- **Fill rate.** At 4K the real limit on a modest GPU is fill rate: large transparent, additive quads (fireball bursts, full-cone templates) drawn over 8.3 M pixels. Torchlit sets `pixelRatio={window.devicePixelRatio}`. On a 4K TV, keep the effects layer's resolution adaptive (lower `dpr` while effects play, or render effects to a half-resolution target), and keep effects few and large rather than many and full-screen.
- **Render only when needed.** Torchlit's map is mostly still, and r3f documents on-demand rendering (`frameloop="demand"` with `invalidate()` in current r3f). Rendering continuously only while an effect is alive keeps the TV's GPU idle between spells. This works the same in any engine.
- **Verify with a prototype.** Before committing, time a fireball (burst particles + video or sprite-sheet + lingering scorch decal) and a lightning bolt on the actual table PC at 4K.

## Describing effects as data

Foundry's Sequencer module (the most-used VTT effects API) shows the vocabulary an effect event needs ([Sequencer effect API](https://github.com/fantasycalendar/FoundryVTT-Sequencer/blob/master/docs/api/effect.md)):

- `.file(...)`: the animated asset (JB2A `.webm` files or a database key).
- `.atLocation(token | {x,y})` and `.stretchTo(token | {x,y})`: source and target. A bolt or arrow stretches between them.
- `.persist()`: the effect stays until it is removed, for example a scorch mark or a concentration zone.
- `.missed()`: target "a location close to the given location, but not on it". This fits the automatic-hit flow, and lets the Campaign Owner's override change the visual.
- `.belowTokens()` and `.aboveLighting()`, the latter "rendered above the lighting, darkness, and fog-of-war layers": layering is a property of the effect.
- `.mask(...)` and `.constrainedByWalls(...)`: clip to vision or walls.

A minimal shape for the shared event schema, in map image coordinates like `mapPing`:

```ts
type SpellEffect = {
  id: string;
  type: "projectile" | "beam" | "burst" | "template";
  preset: string;           // "arrow", "lightning-bolt", "fireball", ...
  source: { x: number; y: number } | { tokenId: string };
  target:
    | { x: number; y: number }
    | { tokenId: string }
    | { shape: "circle"; center: Point; radiusFt: number }
    | { shape: "cone"; origin: Point; direction: number; lengthFt: number }
    | { shape: "line"; from: Point; to: Point; widthFt: number };
  layer: "belowTokens" | "aboveTokens";
  missed?: boolean;
  durationMs?: number;      // omitted = play the preset once
  persist?: boolean;        // scorch marks, lingering zones; removed by id
  startedAt: number;        // server time, so all screens play in sync
};
```

Distances in feet convert to pixels through the calibrated grid (5 ft = one grid cell). The Tabletop Display therefore draws templates at true size on any TV.

**Video assets.** three.js `VideoTexture` updates itself each new frame (using `requestVideoFrameCallback` where supported) ([VideoTexture docs](https://threejs.org/docs/pages/VideoTexture.html)). Sequencer-style `.webm` spell animations can therefore be played on a quad inside the three.js scene without a particle library.

## Open points for the map

- The one-app-or-two decision and the three.js/React upgrade decide whether `three.quarks` (needs three >= 0.182) is available, or whether v1 uses hand-built instanced sprites and video quads on three 0.126.
- Whether ground effects must hide under fog (needs the fog-texture lookup), or whether all effects are only fired into revealed areas.
- A hand-triggered library of spell and environment effects for the Campaign Owner (already under "Not yet specified") can reuse the same `SpellEffect` event.
