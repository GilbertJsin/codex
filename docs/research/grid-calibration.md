# Calibrating a physical 1-inch grid on any TV

Research for [#56](https://github.com/GilbertJsin/codex/issues/56), a child of map [#52](https://github.com/GilbertJsin/codex/issues/52). It feeds [#66 "Measure your real TV"](https://github.com/GilbertJsin/codex/issues/66).

## Answer in one paragraph

A browser can't tell you how big an inch is on the screen, so the only reliable source is a **tape-measure calibration done on the Tabletop Display itself**. Draw a long bar of known CSS-pixel length across the screen. The Campaign Owner measures the bar with a tape measure and enters its length. Compute `cssPxPerInch = barCssPx / measuredInches`. Do it once horizontally and once vertically. This one number absorbs every unknown: the true panel size, OS scaling, `devicePixelRatio`, TV overscan, and a TV browser's internal upscaling. Entering the diagonal is a good **first guess** (within about 1% once overscan is off) but not the final value. A credit card is a fallback for small screens only. After calibrating, keep the scaling chain fixed: kiosk browser, page zoom 100%, TV overscan off. Store a fingerprint of the display state and ask for a recalibration whenever it changes. With a tape over most of the screen width, expect under 0.25% error, which is under 1/16" across a 24-square map.

## Why the browser can't just do it

- CSS `in` is not a physical inch on screens. CSS Values 4 §6.2 defines `1in = 2.54cm = 96px`. It recommends that for screen media "the anchor unit be the pixel unit". It notes: "If the anchor unit is the pixel unit, the physical units might not match their physical measurements." ([W3C CSS Values and Units 4, §6.2](https://www.w3.org/TR/css-values-4/#absolute-lengths))
- `screen.width`/`screen.height` are reported "in CSS pixels" ([CSSOM View §2.1, §2.3, §4.3](https://www.w3.org/TR/cssom-view-1/)). No web API exposes physical size.
- `devicePixelRatio` is "the ratio of the resolution in physical pixels to the resolution in CSS pixels". Page zoom changes it. Pinch-zoom does not ([MDN devicePixelRatio](https://developer.mozilla.org/en-US/docs/Web/API/Window/devicePixelRatio); the algorithm is in [CSSOM View §4](https://www.w3.org/TR/cssom-view-1/)). Pinch-zoom shows up instead in `visualViewport.scale`, "the pinch-zoom scaling factor applied to the visual viewport" ([MDN VisualViewport.scale](https://developer.mozilla.org/en-US/docs/Web/API/VisualViewport/scale)).
- OS scaling feeds into `devicePixelRatio`. On Windows, 100% scaling means 96 DPI, and per-monitor-aware apps see the display's own scale factor ([Microsoft Learn, High DPI desktop development](https://learn.microsoft.com/en-us/windows/win32/hidpi/high-dpi-desktop-application-development-on-windows)). Chromium can pin it with `--force-device-scale-factor`, which "overrides the device scale factor for the browser UI and the contents" ([Chromium `ui/display/display_switches.cc`](https://source.chromium.org/chromium/chromium/src/+/main:ui/display/display_switches.cc)).
- TV built-in browsers render at a lower resolution than the panel and upscale. LG webOS: "The default setting of graphic display resolution is 1920x1080", including on Ultra HD models ([webOS TV app resolution](https://webostv.developer.lge.com/develop/specifications/app-resolution)). Samsung Tizen lists 1920x1080 as the standard app resolution on UHD TVs. Larger apps are "automatically resized to fit the screen" ([Samsung, Managing screen resolution](https://developer.samsung.com/smarttv/develop/guides/fundamentals/managing-screen-resolution.html)). Each CSS pixel is then about 2x2 panel pixels, whatever `devicePixelRatio` says.
- TV overscan crops and enlarges the picture by a few percent unless it is turned off. Samsung calls the setting **Fit to Screen** / Screen Fit (Settings > All Settings > Picture > Picture Size Settings). Samsung notes it "may not be supported depending on the picture size setting" and may be restricted by the signal ([Samsung support](https://www.samsung.com/sg/support/tv-audio-video/adjust-the-picture-size-on-your-samsung-tv)). LG calls it **Just Scan**, which shows the picture without cutting off the edges (LG help library, Picture > Aspect Ratio; menu names vary by model and region).

Every one of these is a multiplier between "CSS pixel" and "inch on the glass". Measuring the glass covers all of them at once. Computing from specs needs every multiplier to be known and correct.

## Methods compared

| Method | How | Typical error | Verdict |
| --- | --- | --- | --- |
| **Tape-measure bar (recommended)** | App draws a bar of `N` CSS px, about 90% of the viewport width, then a second bar about 90% of the height. Campaign Owner measures each to the nearest 1/16". `pxPerInch = N / inches`. | ±1/16" over ~43" ≈ **0.15%**; ±1/16" over ~24" ≈ 0.26% | Ground truth. Absorbs overscan, OS scaling, dpr, TV-browser upscaling, odd panel sizes. |
| Diagonal + resolution | `widthIn = diag × 16/√(16²+9²)`; `pxPerInch = (screen.width in CSS px) / widthIn`. | ~0.7% from the "55-inch class" label alone (a 55" class panel is often 54.6"; 80.1 vs 80.7 ppi). **+2–5% if overscan is on.** Wrong if OS scaling or a TV browser is misreported. | Use only as the pre-filled first guess, then verify with the bar. |
| Credit card match | Resize an on-screen rectangle until it matches an ID-1 card (85.60 × 53.98 mm per ISO/IEC 7810; the standard is paywalled, value not checked against the text). | Card is 3.37"; ±1 mm alignment through the glass ≈ 1.2%, which grows to about 0.5" across a 47" screen | Fallback for small screens or no tape. Not for a 55" table. |
| Hard-coded per model | Look up the panel's active-area width. | As good as the spec sheet, but still blind to overscan and scaling | No. Doesn't work for "any TV". |

FTC note: the old TV-size rule that kept the "class" label within half an inch of the real diagonal was repealed effective 2019-01-07 ([Federal Register 2018-21803](https://www.govinfo.gov/content/pkg/FR-2018-10-09/html/2018-21803.htm)). The label is marketing, not a measurement.

Reference numbers for 16:9 panels (computed):

| Diagonal | Width | Height | 4K panel px/in | CSS px/in at 1920-wide (TV browser, or dpr 2) |
| --- | --- | --- | --- | --- |
| 43" | 37.48" | 21.08" | 102.5 | 51.2 |
| 55" | 47.94" | 26.96" | 80.1 | 40.1 |
| 60" | 52.29" | 29.42" | 73.4 | 36.7 |
| 65" | 56.65" | 31.87" | 67.8 | 33.9 |

A 1" square on the table's TV is about 73–80 panel pixels, so even a 1-pixel rounding per square is about 1.3%. **Never round the square size to whole pixels.** Keep `pxPerInch` as a float and position each grid line at `round(origin + k × pxPerInch)`. That way the error never adds up across squares; each line is within half a pixel of exact.

## Measurement method for #66 ("Measure your real TV")

Run this on the Tabletop Display in its final setup (same PC, browser flags, TV picture mode, OS scaling).

1. **Prepare the TV**: turn off overscan (Samsung: Picture Size Settings > Fit to Screen; LG: Aspect Ratio > Just Scan; others: "Screen Fit", "Full Pixel", "1:1", "Dot by Dot", "PC mode"). Use the HDMI input in PC/Game mode. Set the GPU driver's underscan/overscan to 0 if it has that setting.
2. **Prepare the browser**: kiosk mode, page zoom 100%, no pinch (see below). Record `devicePixelRatio`, `screen.width × screen.height`, `innerWidth × innerHeight`, `visualViewport.scale`.
3. **Overscan check**: the calibration page draws a 1-CSS-px border at the very edge of the viewport and tick marks every 10 px inward from each edge. All four edge lines must be visible. If not, overscan is still on; fix it before measuring. Calibration would still give a correct scale, but the cropped edges would hide map content.
4. **First guess**: the Campaign Owner enters the diagonal (pre-filled with the guess for 55"). The app computes `guess = innerWidth / (diag × 0.8716)` and draws a grid with it. This lets them see roughly 1" squares right away.
5. **Measure horizontally**: the app draws a solid bar with crisp end ticks, `Nx = floor(0.9 × innerWidth)` CSS px long, centred. Put a steel tape (or a 1 m / 48" rule) flat on the glass. Read the distance between the **inner edges** of the end ticks to 1/16" (or 1 mm). Enter it. Then `pxPerInchX = Nx / measuredX`.
6. **Measure vertically**: same with `Ny = floor(0.9 × innerHeight)`, giving `pxPerInchY`. TV pixels are square, so X and Y should agree within 0.5%. If they differ by more, a non-uniform stretch is active (aspect mode, "Zoom", custom picture size). Fix the TV setting and redo, rather than storing two scales. If a setup really can't be fixed, store both and draw rectangular cells.
7. **Verify with a ruler**: the app draws the calibrated grid with every 5th line darker. Measure **10 squares** in each direction at the centre and in one corner. Pass if each reading is 10" ± 1/16". Also check one single square with a 1" mini or a 1" grid mat tile.
8. **Save** the result with the display fingerprint from step 2.

Work it out as on the table's TV: with Chrome at dpr 1 on a 4K, 55" panel, `innerWidth = 3840`, `Nx = 3456`, and the tape reads about 43 1/8". That gives `pxPerInchX ≈ 80.14`. A 1/16" misread moves this by 0.15%. That is 0.04" across a 24-square map edge.

## Keeping it valid: kiosk setup and drift detection

Recommended Tabletop Display setup: a small PC (or mini PC) on HDMI running Chromium/Chrome in kiosk mode:

```
chromium --kiosk --force-device-scale-factor=1 --noerrdialogs --disable-session-crashed-bubble --incognito https://<lan-host>/table
```

- `--kiosk`: "Enable kiosk mode. Please note this is not Chrome OS kiosk mode." `--incognito`: opens the first browser incognito, so no remembered per-site zoom carries over ([Chromium `chrome/common/chrome_switches.h`](https://source.chromium.org/chromium/chromium/src/+/main:chrome/common/chrome_switches.h)). `--app=<url>` is a lighter, windowed alternative. `--start-fullscreen` acts "like if the user had pressed F11 right after startup" ([`content/public/common/content_switches.cc`](https://source.chromium.org/chromium/chromium/src/+/main:content/public/common/content_switches.cc)). `--force-device-scale-factor=1` makes 1 CSS px = 1 panel px no matter the OS scale ([`ui/display/display_switches.cc`](https://source.chromium.org/chromium/chromium/src/+/main:ui/display/display_switches.cc)). I did not confirm `--noerrdialogs` and `--disable-session-crashed-bubble` in current Chromium source. They are optional extras.
- The **TV's own browser** works only as a fallback. It renders at 1920x1080 and upscales (sources above), so lines are softer and a square is about 40 CSS px. Calibration still works the same way, because it measures the result. Its zoom and overscan controls are less predictable, and webOS/Tizen browsers are not something we can launch with flags.
- **No zoom**: kiosk Chrome still responds to Ctrl +/-. I found no documented switch to turn page zoom off. So **detect it rather than trying to prevent it**. On the table page, set `touch-action: none` on the map and a viewport meta with `user-scalable=no` for touch TVs. Watch `devicePixelRatio` with the `matchMedia('(resolution: Xdppx)')` re-registering pattern from [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Window/devicePixelRatio), plus `resize` and `visualViewport` `resize` events.
- **Fingerprint and invalidate**: store `{pxPerInchX, pxPerInchY, devicePixelRatio, screen.width, screen.height, innerWidth, innerHeight, measuredAt}` per Tabletop Display. On load and on any change event, compare. If `devicePixelRatio`, the screen size, or `visualViewport.scale ≠ 1` differs, show a "Display changed: recalibrate" banner to the Campaign Owner and to the table. Don't silently rescale. A dpr change from page zoom could be compensated by `pxPerInch × newDpr / oldDpr`, but overscan or TV-setting changes can't be detected at all. A banner plus the 10-square ruler check is the honest answer.
- The fingerprint can't see TV-side changes (overscan or picture-size toggles after a firmware update or input switch). The step-7 ruler check takes 30 seconds; suggest it at the start of a session.

## How Torchlit's grid fits in

Torchlit (stock dungeon-revealer 1.17.1) sets the grid in **map-image pixels**, not screen units. `ConfigureMapToolState` holds `offsetX`, `offsetY`, `columnWidth` and `columnHeight` in image coordinates. The Campaign Owner drags the red reference cell; Alt+drag moves the offset. `CompleteGrid` draws lines across the whole map ([`src/map-tools/configure-grid-map-tool.tsx`](https://github.com/GilbertJsin/torchlit/blob/master/src/map-tools/configure-grid-map-tool.tsx)). The grid is saved through the `mapUpdateGrid` GraphQL mutation (`server/graphql/modules/map.ts`). The player view fits the map to the viewport (`getOptimalDimensions`) and allows free pan/pinch zoom (`src/map-view.tsx`, `src/player-area.tsx`). It renders with `pixelRatio={window.devicePixelRatio}`. **Nothing in it ties a grid cell to a physical size.**

That is the right split to keep:

- The **map grid** (image px per square, plus offset) stays a property of the map, as Torchlit does it today.
- The **display calibration** (`pxPerInch`) is a property of the Tabletop Display.
- The Tabletop Display renders the map at a fixed scale `cssPxPerImagePx = pxPerInch / columnWidth` with zoom locked. Panning stays allowed. `pxPerInchY / columnHeight` applies vertically if the cells aren't square.

## Open points for follow-up tickets

- I couldn't verify the ISO/IEC 7810 ID-1 dimensions against the paywalled standard text (it returned 403).
- The exact LG/Samsung menu labels vary by model year and region. #66 should record the labels found on the real TV.
- What `devicePixelRatio` a webOS/Tizen 4K browser reports is not officially documented. Measure it if the TV browser is ever used.
