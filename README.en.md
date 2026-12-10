[简体中文](README.md) | **English** | [日本語](README.ja.md)

# RuiC Studio (Lingou Workshop)

> A **virtual Live2D-style avatar production workflow app**, rebuilt from the GitHub open-source project [HRuiCcc/RuiC-2D](https://github.com/HRuiCcc/RuiC-2D) (MIT).
> Six steps turn one image into a 2D virtual avatar that blinks, talks and can be exported. Zero dependencies, fully local, no account, no cloud upload.

> **Note:** the interface is currently in **Chinese**.

---

## Get started in one minute

**Option A (recommended)**

```bash
cd ruic-studio
node server.mjs
# open http://127.0.0.1:8797
```

Only Node.js 20+ is needed — **no `npm install`, no Python / FFmpeg dependencies**. The server binds only to `127.0.0.1`.
At start-up it automatically runs `build.mjs`, embedding `js/engine.js` into `js/engine-source.js` so the export package and the editor engine stay identical.

**Option B**: double-click `index.html` directly (it also runs under `file://`; the microphone and the clean player may be limited by browser permissions under `file://`, so Option A is recommended).

On opening, the built-in sample character "星野小偶" (Hoshino Kogu) is loaded by default; walk through **① Asset import → ⑥ Export & package** at the top.

---

## What the six steps do

| Step | What you see | Key actions |
| --- | --- | --- |
| **① Asset import** | Drop zone, asset info, facial feature correction | Drop in PNG/JPG/WebP, import several layered PNGs, or click "Try the built-in sample character". Facial features are located automatically by brightness peaks + feathered layer cutting; if it's off, click "Add facial feature points" and click left eye → right eye → mouth in turn |
| **② Model editing** | Layer tree, part properties, canvas tools | Show/hide, move up/down, rename, opacity, lock, group; four toolbar modes: **Select** (drag parts), **Anchor** (fix facial features), **Lasso** (click along an outline to make a new part), **Mesh** (drag deformation control points). 5–100 px coordinate grid, wheel to zoom, Alt+drag to pan |
| **③ Parameter binding** | 15 Live2D-style parameters, binding curve editor | "One-click auto-bind" generates a full set of default bindings; select a parameter and drag the curve's white points, double-click to add a point, right-click to delete; switch channel (move/rotate/scale/opacity/eye open/mouth shape/deform) and gain; add custom parameters |
| **④ Motions & expressions** | 6 expression cards, 6 motion presets, timeline, default motion for the finished product | Click an expression to change face instantly; play nod/shake/tilt/hop/talk; double-click the timeline to add one-off blink, nod, tilt and tail-swing events; import WAV/MP3/M4A to lip-sync to the real volume; use the "default motion" drop-down to choose which motion loops after export |
| **⑤ Live preview** | 6 live switches, lip-sync sensitivity, clean player | Breathing, random blinks, hair physics, mouse gaze following, microphone-volume-driven lip-sync; open the clean player / copy the OBS browser source URL in one click |
| **⑥ Export & package** | 6 kinds of deliverables + completion checklist | `.yxavatar`, standalone HTML player, transparent PNG, WebM, `.mavatar` compatibility description package, project JSON; the character package and JSON can both be re-imported to keep editing |

**The "pose console" on the right is always there**: at any stage, drag a parameter slider and see the effect immediately on the central canvas — turning abstract "parameters" into visible motion.

---

## Deliverables

| Format | Contents | Use |
| --- | --- | --- |
| `.yxavatar` | `manifest.json` (with `defaultMotion`) + `project.json` (complete editable project; voice-over only kept as a `packedName` reference) + `parts/*.png` (layers and variants) + `audio/*` (original voice-over, only if there is one) + `preview.png` + self-contained `player.html` + `README.txt` | **Main deliverable / the only lossless archive**: re-import to keep editing, with voice-over restored automatically on import; after unzipping, double-click `player.html` to play |
| Standalone `.html` player | Single file with the render engine and all assets embedded | Sharing, embedding in web pages, OBS browser source — no server / network needed |
| Transparent `.png` | Snapshot of the current pose | Covers, stickers, thumbnails |
| `.webm` | 30 fps animation recorded along the timeline | Short video material; whether alpha is kept depends on the browser encoder and your video editor |
| `.mavatar` | Merged base image + `rig.json` + parameter/binding description | For other tools to **reference** (not Cubism .moc3, and can't be imported directly as a RuiC-2D project) |
| `.json` | Plain-text project backup (with voice-over in base64) | Version control, re-import to keep editing |

**About voice-over**: after importing WAV/MP3/M4A in ④, the workbench lip-syncs to the real volume with Web Audio; because of browser autoplay policies, the exported player **doesn't play sound**, but the waveform envelope `audio.peaks` saved in the project (sampled at 500 points on import, normalised cap 4,096 points) makes the mouth open and close to the voice-over's rhythm, and WebM recording uses the same envelope. When you need sound, use the original files under `audio/` in the `.yxavatar` package and play them as a separate media source in OBS.

**About motions and the timeline**: once you choose a "default motion" in ④, the character package, standalone HTML player, clean player and WebM all loop that motion's track at its own length; without one, only idle driving and timeline events play. The whole product loops at the timeline's length, and events only fire within the timeline — so event positions automatically avoid the very end (which is never reached), and when the timeline is shortened, out-of-range events are moved earlier with a notice, so you never get a "dead event that never fires".

**Local saving policy**: voice-over base64 over 400 KB is not written to `localStorage` (to avoid audio eating the 5 MB quota and losing layers and tuning along with it); waveform, timeline and all editing data are saved as usual; on reload the page prompts you to restore the voice-over from the `.yxavatar`. Importing a `project.json` extracted from a character package on its own doesn't bring the `audio/` files, and the page says so clearly.

**Connecting OBS**: copy the URL in "Live preview", or after unzipping the character package run `python -m http.server 8080` and set the browser source to
`http://127.0.0.1:8080/player.html?clean=1&bg=transparent` (size ideally matching the canvas).

---

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `1` – `6` | Switch production stage |
| `Space` | Play / pause timeline |
| `Ctrl+Z` / `Ctrl+Shift+Z` | Undo / redo |
| `Ctrl+S` | Save to the local browser |
| `M` (in the clean player) | Microphone on / off |
| Wheel / `Alt`+drag | Canvas zoom / pan |

---

## Relationship with RuiC-2D

It inherits RuiC-2D's product soul: **start from one image, local first, editable, gracefully degradable, exportable**.
The rebuild turns a "single-page toolbox" into a "signposted pipeline": each stage only shows the controls you need now, the central canvas and parameter console are always there, binding is automatic by default, and every failure has a fallback (auto-location → three-point correction; no audio → procedural envelope; no camera → mouse gaze following).

| RuiC-2D | RuiC Studio |
| --- | --- |
| Three files: `rig.json` / `workspace.json` / `avatar.json` | A single `ruic-studio-project` project object |
| Python + OpenCV auto-layering | Local layer cutting with browser Canvas + procedurally drawn variants |
| WebGL2 mesh deformation runtime | Canvas strip deformation + layered affine + variant sprites |
| MediaPipe camera tracking | Mouse gaze following + microphone/audio volume driving (extension point kept) |
| `BroadcastChannel` pushing frames to the player | Unified frame loop + localStorage clean player |

Full research, architecture, data model, export package structure and concept mapping are in [`docs/IMPLEMENTATION.md`](docs/IMPLEMENTATION.md) (Chinese).
The original project's source was shallow-cloned into the workspace `reference-ruic-2d/` for comparison.

---

## Folder layout

```
ruic-studio/
├── index.html              app entry
├── player.html             clean player (for OBS)
├── server.mjs              zero-dependency local server (127.0.0.1:8797)
├── build.mjs               generates js/engine-source.js
├── css/studio.css          dark studio theme
├── js/
│   ├── engine.js           pure render engine (parameter evaluation / binding / deformation / layering / sample character)
│   ├── core.js             project schema / state / undo / ZIP / utilities
│   ├── exporter.js         six exports + re-import + standalone player template
│   ├── studio.js           shell / stage interaction / parameter console / stages 1–3
│   ├── motion.js           stages 4–6 / timeline / audio lip-sync / live driving
│   ├── app.js              start-up / frame loop / shortcuts / self-test
│   └── engine-source.js    generated automatically by build.mjs (don't edit by hand)
├── docs/                   (Chinese)
│   ├── IMPLEMENTATION.md   implementation plan, data model, research conclusions (end state of round one, historical snapshot)
│   ├── ITERATIONS.md       round one (iterations 1–33) record and overall improvement comparison
│   ├── ITERATIONS-R2.md    round two (delivery completeness audit and rebuilding regression assets)
│   ├── ITERATIONS-R3.md    round three (security/state/clock, 112 iterations)
│   ├── ITERATIONS-R4.md    round four (engine utility layer edges, 26 iterations)
│   ├── ITERATIONS-R5.md    round five (build/tool layer, 17 iterations)
│   ├── ITERATIONS-R6.md    round six (documentation accuracy/accessibility, 20 iterations)
│   ├── ITERATIONS-R7.md    round seven (ZIP/audio/test infrastructure, 20 iterations)
│   ├── ITERATIONS-R8.md    round eight (UI interaction/state/player, 20 iterations)
│   ├── ITERATIONS-R9.md    round nine (render geometry algorithms, 20 iterations)
│   ├── ITERATIONS-R10.md   round ten (motion/persistence/export formats, 20 iterations)
│   ├── ITERATIONS-R11.md   round eleven (server/build/resource management, 20 iterations)
│   ├── R3-ASSESSMENT.md    independent technical assessment for round three
│   └── TECHNICAL_REVIEW.md technical review and consistency wrap-up (historical snapshot at iteration 32)
├── tests/
│   ├── harness.mjs         Node vm offline sandbox (simulated DOM / Canvas / Image / Audio / localStorage)
│   ├── run.mjs             cumulative regression assertions (158/158)
│   ├── bench.mjs           render hot-path benchmark
│   ├── server.test.mjs     static server black-box tests
│   ├── sea-server.test.mjs EXE edition static server black-box tests
│   ├── r3-red-probe.mjs    round three defect reproduction probe
│   ├── r4-red-probe.mjs    round four defect reproduction probe
│   ├── r5-red-probe.mjs    round five tool-layer defect reproduction probe
│   ├── r6-red-probe.mjs    round six documentation/accessibility defect probe
│   ├── r7-red-probe.mjs    round seven low-level correctness defect probe
│   ├── r8-red-probe.mjs    round eight UI/state defect probe
│   ├── r9-red-probe.mjs    round nine render geometry defect probe
│   ├── r10-red-probe.mjs   round ten motion/persistence defect probe
│   └── r11-red-probe.mjs   round eleven server/build defect probe
├── tools/
│   ├── sea-entry.js        EXE launcher (no console · app window · single instance · exits when the window closes · shortcut)
│   ├── build-exe.mjs       reproducible build of RuiCStudio.exe from source (Node SEA + icon/version info + GUI subsystem)
│   ├── win-resources.ps1   writes the EXE icon and version info (Windows built-in APIs only, replacing rcedit)
│   ├── build-icon.mjs      generates the multi-size RuiCStudio.ico from tools/icon/*.svg
│   ├── icon/               app icon source files (SVG) and previews
│   ├── verify.mjs          one-click full acceptance (syntax/build/regression/both servers/8 probes/benchmark, 15 items)
│   └── browser-selftest.mjs real-browser self-test (zero-dependency CDP, verifies 33/33 and PLAYER OK)
└── exports/                reserved export folder
```

---

### Consistency wrap-up (iteration 33)

Following the conclusions of `docs/TECHNICAL_REVIEW.md`, four classes of confirmed defects were fixed together: live driving for WebM and both players unified as `E.liveFor` (gaze / blinks / hair sway / background colours no longer drift), corrupt character packages now caught by CRC32 checks on import, automatic and on-close saves unified on a snapshot that strips large voice-over and clears the "unsaved" state on success, and blink events respect amplitude with no more jumps when squinting. At the same time, 10 wiring assertions that "only checked source strings" were upgraded to behavioural assertions that "really run frames and compare values key by key". Performance and architecture were judged sufficiently optimised by the report and receive no further investment.

## Self-tests and regression

```bash
node tools/verify.mjs       # one-click full acceptance (recommended: runs all 15 items below serially and summarises; any failure exits non-zero)
# or run each item:
node build.mjs              # sync js/engine-source.js (must run after changing engine.js)
node tests/run.mjs          # offline regression assertions (Node vm sandbox) → TESTS PASS 158/158
node tests/server.test.mjs  # static server black box (random port) → SERVER TESTS PASS 18/18
node tests/sea-server.test.mjs # EXE edition static server black box → SEA SERVER TESTS PASS 11/11
node tests/bench.mjs        # render hot-path benchmark (optional; look at relative differences)
node tools/browser-selftest.mjs # real-browser self-test (optional; needs local Chrome/Edge; zero-dependency CDP)
```

> About the numbers: `TESTS PASS 59/59` and `engine-source.js` at 45,992 bytes recorded in `docs/ITERATIONS.md` and `docs/TECHNICAL_REVIEW.md`
> are **historical acceptance values from round one (iterations 1–33) in the full development workspace**.
> This delivery package is a slimmed distribution; the offline suite rebuilt in round two is a separate, offline-runnable set (`tests/`),
> currently measuring `TESTS PASS 158/158` + `SERVER TESTS PASS 18/18` + `SEA SERVER TESTS PASS 11/11`;
> after round eleven's server/resource-management hardening the embedded source is **59,578** bytes. All three suites cover the same core invariants and can be re-verified on the spot with the commands above;
> two documentation gates report precisely if the numbers drift (`docs/test-count-gate` / `docs/engine-byte-count-gate`). See
> [`docs/ITERATIONS-R2.md`](docs/ITERATIONS-R2.md), [`docs/ITERATIONS-R3.md`](docs/ITERATIONS-R3.md),
> [`docs/ITERATIONS-R4.md`](docs/ITERATIONS-R4.md), [`docs/ITERATIONS-R5.md`](docs/ITERATIONS-R5.md),
> [`docs/ITERATIONS-R6.md`](docs/ITERATIONS-R6.md), [`docs/ITERATIONS-R7.md`](docs/ITERATIONS-R7.md),
> [`docs/ITERATIONS-R8.md`](docs/ITERATIONS-R8.md), [`docs/ITERATIONS-R9.md`](docs/ITERATIONS-R9.md),
> [`docs/ITERATIONS-R10.md`](docs/ITERATIONS-R10.md) and [`docs/ITERATIONS-R11.md`](docs/ITERATIONS-R11.md).

Browser self-test: open `http://127.0.0.1:8797/?selftest=1` and the page title returns **`SELFTEST PASS 33/33`**;
`player.html?debug=1` returns **`PLAYER OK pixels=169`**. Both were verified with local headless Chrome + zero-dependency CDP
(`node tools/browser-selftest.mjs` → `BROWSER SELFTEST PASS 4/4`); the script starts the server automatically and reads the real titles.
Coverage: sample project, parameter evaluation and clamping, transparent snapshot pixels, ZIP write/read round trip, standalone player really executing and rendering inside `srcdoc`, player respecting project settings, voice-over waveform lip-sync, six panels, single-image auto-layering (including closed-eye / A·I·O variants), project normalisation, the three export outputs `.yxavatar` / `.mavatar` / JSON and the character package ZIP round trip.

`?debug=1` shows sampled pixel count and `frames / draws / refreshes` in the title; `?static=1` stops the frame loop for screenshots;
`player.html?debug=1` returns `PLAYER OK pixels=…`.

The reasons and self-test results for each iteration are in [`docs/ITERATIONS.md`](docs/ITERATIONS.md) (round one) and
[`docs/ITERATIONS-R2.md`](docs/ITERATIONS-R2.md) (this round's delivery completeness iterations).

---

## Known limits (honest notes)

- Strip deformation is a 2D approximation and **not equivalent to Live2D Cubism's triangle meshes / deformers**; large head turns still reveal occluded areas the single image doesn't provide, which need painting in.
- A single image can't conjure back or side pixels out of nothing; the "fill underneath" in auto-layering is a local blur approximation, and complex illustrations may need manual correction.
- Camera face tracking needs MediaPipe WASM and model files (about 8 MB); this version keeps the extension point and uses mouse gaze following by default instead. Microphone and audio analysis go through Web Audio and are **fully local**.
- WebM alpha support depends on the browser encoder; ZIP uses store (no compression) for a pure-JS implementation, so packages are larger than deflate ones when assets are big.
- The exported player doesn't play voice-over (browser autoplay policy + keeping the single file light) and only reproduces lip-sync from the offline waveform; for sound, use the original files in the character package's `audio/` as a separate media source.
- Large voice-over isn't auto-saved with `localStorage` and must be restored from the `.yxavatar` after reloading; the project JSON still contains the full voice-over base64, but the single file grows accordingly.
- The sample character "星野小偶" is drawn procedurally by this software and is free to use; if you use your own assets, confirm the rights yourself.

---

## License

This software's code is an original implementation, rebuilt from the design ideas of RuiC-2D; RuiC-2D itself is MIT-licensed.
The sample character and UI icons are all generated procedurally and contain no third-party character assets.
