# 3D dice engines for a transparent overlay on the Tabletop Display

Research for [#54](https://github.com/GilbertJsin/codex/issues/54) (child of map [#52](https://github.com/GilbertJsin/codex/issues/52)). Checked 2026-12-22 against npm, the libraries' GitHub repos and their source.

## Question

Which 3D physics dice engine fits a transparent, full-screen overlay on a 4K **Tabletop Display**: `@3d-dice/dice-box`, `@3d-dice/dice-box-threejs`, or our own three.js + cannon-es? For each: does it support results decided in advance (so the server stays authoritative), how does it perform at 4K, what die types and themes does it have, how big is it, what licence does it use, and is it maintained? Can it share a WebGL context or a page with a map renderer?

## Answer in short

- **Only `@3d-dice/dice-box-threejs` supports results decided in advance out of the box**, with `roll("1d20@17")` notation. `@3d-dice/dice-box` cannot do it. Its author has called this "deterministic rolling", and it has been an open feature request since 2022 (#47). Building our own engine could do it, but we would be rewriting what dice-box-threejs already does.
- **Lean: use `@3d-dice/dice-box-threejs`, vendored or forked.** The server rolls (Codex already depends on `@dice-roller/rpg-dice-roller`). The Tabletop Display only animates the result it is sent. The library was last released in 2022, so plan to own a fork. It is small and MIT-licensed, so a fork is cheap. Fall back to our own three.js engine only if the fork gets painful.
- **Sharing a WebGL context with the map renderer is not practical for any of the three. Sharing a page is easy for all of them.** Each candidate creates its own canvas and renderer. The right design is a second transparent canvas, absolutely positioned over the map with `pointer-events: none`. Two WebGL contexts on one page is normal.

## Comparison

| | `@3d-dice/dice-box` 1.1.4 | `@3d-dice/dice-box-threejs` 0.0.12 | Our own three.js + cannon-es |
|---|---|---|---|
| Rendering / physics | BabylonJS 5.57.1 + AmmoJS (wasm) in web workers, OffscreenCanvas when available | three.js r143 + cannon-es 0.20, main thread | three.js (latest r188) + cannon-es 0.20 (or Rapier) |
| **Results decided in advance** | **No.** Open issue #47; author: "I've had trouble getting deterministic rolling done in this project" | **Yes.** `Box.roll("6d6@4,4,4,4,4,4")`; mixed: `3d6+3d10@3,3,3,8,8,8` | Yes if we build it (same technique) |
| Transparent background | Yes (`clearColor = Color4(0,0,0,0)`), shadows only | Yes (`alpha: true`, `setClearColor(0,0)`, `ShadowMaterial` floor) | Yes |
| Die types | d4, d6, d8, d10, d12, d20, d100 (default theme `diceAvailable`) | d4, d6, d8, d10, d12, d20, d100, plus d2/coin, fate, pip/poker/etc. | Whatever we model |
| Themes | Mesh + texture themes: default, default-extras, rock, rust, wooden, gemstone, gemstoneMarble, blueGreenMetal, smooth, smooth-pip, diceOfRolling, genesys… (`@3d-dice/dice-themes`) | 51 colorsets × 33 textures × materials (none/metal/wood/glass/plastic…), optional sounds | Our own |
| Size (gzip, measured) | Main 40 KB + onscreen world 87 KB or offscreen world 411 KB + Dice 167 KB + ammo.wasm 128 KB; npm unpacked 11.4 MB (assets) | One 156 KB gzip ES bundle (**bundles its own three r143 + cannon-es**); npm unpacked 3.4 MB | cannon-es 75 KB gzip + three (tree-shaken) + our code |
| Licence | MIT | MIT (fork of MajorVictory/3DDiceRoller, Unlicense) | three MIT, cannon-es MIT (Rapier Apache-2.0) |
| Maintenance | Last npm release 2024-08-24; last commit 2024-10-21; 29 open issues; a "v2" (switching to Rapier for determinism) was announced in 2023 but never shipped | Last npm release 2022-10-26; last commit 2022-10-26; 13 open issues, including bugs in reroll/add callbacks (#19–#21) and one report of "Wrong number returned" (#12) | Ours; cannon-es itself was last released 2022-08, last commit 2024-01 |

## Results decided in advance (server stays authoritative)

**dice-box-threejs** (source: `src/DiceBox.js`) uses the technique from Teall Dice. When the notation carries `@values`, it runs the physics simulation silently first (`simulateThrow()`, with `animstate = 'simulate'`, which also mutes sounds). It reads which face lands up, then calls `swapDiceFace(dicemesh, result)` to swap the face materials so the wanted value ends on top. Then it replays the recorded throw visibly. d4 has its own path (`swapDiceFace_D4`), and d10/d100 have special handling for zero. Values are assigned left to right, and a die with no value rolls freely (author's reply on issue #3). Known gaps: forcing d2 does not work (#9). That does not matter for 5e. One report says the returned value sometimes differs from the face shown (#12). With results decided in advance we would ignore the returned value anyway, because the server's number is the truth.

**dice-box** reads the result from the physics outcome. `Dice.js` raycasts the face that ends up on top and maps it through `colliderFaceMap`. You cannot pass in a result. Issue #29 (2022) asked for this and was closed: the author was "not versed well enough in physics programming to force a specific die face". Issue #47 "Deterministic Rolls" is still open. In it the author pointed people to dice-box-threejs (2022-09). In 2023 he announced a v2 built on Rapier, but it has not appeared on npm or in any branch. Its last commit was in 2024-10. Users there were still asking in 2025 and choosing "the three-variant".

**Our own engine** would use the same simulate-then-swap (or simulate-then-rotate) technique. That is roughly the code dice-box-threejs already has, so we would only build our own if the fork proves unworkable. Rapier (`@dimforge/rapier3d-compat` 0.21.0, 2026-09, Apache-2.0) is the maintained choice for physics, and it is deterministic.

This matches the decision on the map that attacks resolve automatically and the Campaign Owner can override. The server decides the number, and the Campaign Owner can adjust it. The Tabletop Display then animates whatever final value the server sends.

## Performance at 4K

- **Resolution:** neither library applies `devicePixelRatio`. dice-box-threejs calls `renderer.setSize(clientWidth, clientHeight)`. dice-box sets `canvas.width/height` to `clientWidth/clientHeight`. If the TV browser reports 3840×2160 CSS pixels (DPR 1), they render at full 4K. If it reports 1920×1080 at DPR 2, the dice render at 1080p and get upscaled. That is soft but cheap. A one-line `setPixelRatio` in our fork would fix it if we want it.
- **Cost:** the scene is small (a few dice, one spotlight, one shadow-only floor plane, 1024² shadow map in dice-box-threejs). It only animates during a roll, which lasts a few seconds. dice-box-threejs runs physics and rendering on the main thread, and in "simulate" mode it simulates the throw first, up to `iterationLimit: 1000` steps. That is a short burst of CPU before the visible roll. dice-box moves physics and, with OffscreenCanvas, rendering into workers, and it uses Babylon's `SceneOptimizer` with a 60 fps target. That is its real advantage, and it matters most when sharing the page with a busy map. Neither project publishes 4K benchmarks. Measure on the actual TV or mini-PC before committing.
- **Overlay compositing:** a full-screen transparent canvas costs the browser compositor some fill-rate on every frame it changes. Hide the canvas, or stop its render loop, between rolls (dice-box has `canvas--hide` with a 1 s opacity fade).

## Sharing a WebGL context or a page with the map renderer

- **A shared context is not practical.** dice-box-threejs always does `new THREE.WebGLRenderer({ antialias: true, alpha: true })` and appends its own canvas. It has no option to take a renderer or context. It also bundles its own copy of three r143. Torchlit (dungeon-revealer 1.17.1) uses three 0.126. Objects from two three.js builds cannot share a renderer. dice-box is BabylonJS and, by default, renders in a worker through OffscreenCanvas, so it is a separate context by design. With our own engine, three.js's `WebGLRenderer` does accept `canvas` and `context` parameters and `autoClear = false`. We could draw dice into the map's renderer, but only if the map is on the same three.js version. That ties the dice to the map's upgrade schedule, which is a cost, not a benefit.
- **A shared page works for all three.** Use a second full-screen `<canvas>` (or container div) stacked over the map with `position: absolute; inset: 0; pointer-events: none`. Both libraries already clear to transparent. Browsers allow many WebGL contexts per page (on the order of 16) before evicting old ones, so two is fine.
- **Bundle hygiene with dice-box-threejs:** because it ships a prebuilt bundle with three inside, the Tabletop Display page would load a second copy of three (about 156 KB gzip in total). If we fork it, we can build it against our own `three` and `cannon-es` instead.

## Recommendation

1. Fork or vendor `@3d-dice/dice-box-threejs` (MIT) into the Tabletop Display client. The server rolls. The Tabletop Display receives `{notation, values}` and calls `roll("1d20@17")`.
2. Expect to fix a few things in the fork: the reroll/add promise bugs (#19–#21), adding a cleanup/dispose method (#11), adding `setPixelRatio` for crisp 4K, and possibly a newer three.
3. Mount it as its own transparent canvas over the map. Do not try to share the map's WebGL context.
4. Keep `@3d-dice/dice-box` as a fallback only for free physics rolls that are not authoritative. Do not use it while server-decided results are a requirement.

## Sources

- npm registry metadata: `registry.npmjs.org/@3d-dice/dice-box`, `/@3d-dice/dice-box-threejs`, `/@3d-dice/dice-themes`, `/cannon-es`, `/three`, `/@dimforge/rapier3d-compat` (versions, release dates, licences, unpacked sizes, dependencies)
- Dist file sizes: jsDelivr package listing, and gzip -9 of the files downloaded from `cdn.jsdelivr.net`
- https://github.com/3d-dice/dice-box: README; `src/WorldFacade.js` (config, offscreen fallback); `src/components/world/engine.js`; `src/components/world/scene.js` (transparent clear colour, SceneOptimizer); `src/components/world/canvas.js`; `src/components/world.onscreen.js` (resize); `src/components/Dice.js` (raycast result); issues #29, #47, #75, #86, #125
- `dist/assets/themes/default/theme.config.json` in the dice-box 1.1.4 package (`diceAvailable`)
- https://github.com/3d-dice/dice-themes (theme list)
- https://github.com/3d-dice/dice-box-threejs: README ("Predetermined Outcomes"); `src/DiceBox.js` (renderer, `simulateThrow`, `swapDiceFace`, `setSize`, shadow floor); `src/const/dice.js`, `colorsets.js`, `texturelist.js`, `materialtypes.js`; `package.json`; issues #3, #9, #11, #12, #19–#21
- https://github.com/MajorVictory/3DDiceRoller (upstream of dice-box-threejs; Unlicense; last push 2021-11)
- https://github.com/pmndrs/cannon-es (last commit 2024-01)
- https://github.com/mrdoob/three.js/blob/dev/src/renderers/WebGLRenderer.js (`canvas`, `context`, `alpha` parameters; `autoClear`)
- Codex `package.json` (server depends on `@dice-roller/rpg-dice-roller`)
