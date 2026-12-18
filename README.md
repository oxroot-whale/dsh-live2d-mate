# dsh-live2d-mate

<img src="icon.svg" width="72" height="72" alt="Live2D Mate icon" align="right" />

A customizable **Live2D desktop pet** for the [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) Web GUI.

English | [中文](README.zh.md)

![Illustration: a Live2D pet floating over the DSH chat UI](docs/preview.svg)

## Features

- **Works out of the box** — a bundled Mark-kun sample model appears at the bottom-right of the DSH Web UI, no configuration needed.
- **Bring your own Live2D models** — import a Cubism 3/4 model folder or a `.zip` (`.model3.json`), switch between models, and delete them from the pet's settings panel. Model files stay in the browser's IndexedDB and are never uploaded.
- **A pet, not a static image** — drag it anywhere, click/tap for motions and expressions, let its eyes follow your cursor, and adjust size, opacity, and speech bubbles.
- **DSH-aware reactions** — the pet reacts to the current session's running state, pending confirmation, unread completion or failure, and neutral turn end with short bubbles; the reaction can be turned off.
- **Theme and language aware** — styles use DSH theme tokens for light and dark themes; the pet UI follows DSH's language (Chinese and English copy included, other languages fall back to English).
- **Self-contained and private** — no Host routes, tools, telemetry, or external network requests. Rendering happens entirely in the browser.

## Requirements

- DSH `^0.3.0-rc.4` (tested with `0.3.0-rc.4`) and its **Web GUI**.
- A browser with WebGL, Pointer Events, IndexedDB, and `color-mix()` support (current Chrome/Edge, Firefox, and Safari; Electron-based DSH builds include these).
- Custom models must be **Cubism 3 or 4** models with a `.model3.json` settings file. Legacy Cubism 2 `.model.json` models are not supported.

## Install

### From the Plugins page

1. Open **Plugins** → **Add plugin** (Chinese UI: **插件** → **添加插件**).
2. Enter the repository address `https://github.com/oxroot-whale/dsh-live2d-mate`, or an absolute path to a local checkout.
3. Install, then make sure the `dsh-live2d-mate` bundle and its `live2d-mate` row are enabled.
4. The pet appears at the bottom-right. If the page was already open and the pet does not appear, refresh the page.

### From the command line

```sh
dsh plugin --profile web add github:oxroot-whale/dsh-live2d-mate
```

Replace `web` with your profile name when needed. For a local checkout, pass its path instead of the GitHub address:

```sh
dsh plugin --profile web add /path/to/dsh-live2d-mate
```

The repository ships the built browser bundle at `lib/client.js`, so installation does not run a build script and needs no install-script approval. To remove the plugin:

```sh
dsh plugin --profile web remove dsh-live2d-mate
```

or disable/remove it from **Plugins**.

## Use

- **Interact** — click or tap the pet (or press <kbd>Enter</kbd>/<kbd>Space</kbd> while it is focused) to play a motion/expression and show a line. Drag to move it; arrow keys nudge the focused pet.
- **Open settings** — click the settings button at the pet's top-right corner (**Open pet settings** / **打开桌宠设置**). On wide screens the panel opens beside the pet and the pet previews its size/opacity changes; on narrow screens the panel docks to the top while the pet stays visible below it.
  - **Models** — pick the built-in model or an imported model; use **Import folder** / **Import ZIP**; you can also drop a `.zip` anywhere on the settings panel. Imported models can be deleted (the second click confirms).
  - **Appearance & behavior** — size, opacity, speech bubbles, cursor gaze, and DSH status reactions.
  - **Position** — **Reset position** or **Hide pet**. A hidden pet leaves a small **Live2D desktop pet** chip in the corner; click it to restore the pet.
  - **About** — privacy notes and model credits.
- **DSH status reactions** — while the current session is running the pet can show "Thinking hard…"; when the session is waiting for confirmation it shows a reminder; an unread completed turn or unread failure produces a celebratory or worried bubble. DSH hides unread and failure flags for the open, focused session, so a viewed turn that simply stops running shows a neutral "That turn has ended." bubble instead of claiming success. Turn this off under **React to DSH session status** if you prefer a quiet pet.
- **Where state lives** — settings (position, size, opacity, selected model, toggles) are stored in `localStorage`; imported models and their files are stored in **IndexedDB** under `dsh-live2d-mate`. Nothing is sent to a server and nothing is synced across browsers or devices. If the browser refuses the settings write, the panel says so instead of silently losing changes.

## Custom models

A model folder or ZIP should contain a `.model3.json` settings file and every file it references. A typical structure:

```text
MyModel/
├── MyModel.model3.json      # required, Cubism 3/4 settings
├── MyModel.moc3             # required
├── MyModel.2048/
│   └── texture_00.png       # required (one or more)
├── MyModel.physics3.json    # optional
├── MyModel.pose3.json       # optional
├── expressions/             # optional
│   └── happy.exp3.json
└── motions/                 # optional
    └── idle.motion3.json
```

During import the plugin:

- finds the `.model3.json` (when several exist, it picks a usable one), validates that the moc and texture files exist, and rejects legacy `.model.json` models with a clear message;
- keeps only the files referenced by the model settings and drops unreferenced files;
- normalizes all paths to safe ASCII relative paths and rewrites the settings references, so folders with spaces or CJK names work;
- skips missing optional files (physics, pose, expressions, motions, etc.), reports how many optional parts were skipped, and rewrites the settings accordingly;
- rejects ZIP archives whose uncompressed contents exceed 80 MB with a readable error; folder imports are bound only by browser storage quotas.

Imported models are stored in the browser's IndexedDB for the current site origin and browser profile. They are not copied into the DSH installation or profile, and they are not shared with other browsers or devices. Deleting a model removes its files from IndexedDB; clearing site data or using a private window also removes them. Storage quotas and WebGL memory limits apply, so very large or texture-heavy models may fail to save or render.

Only import models you have the right to use. The default Mark-kun model is bundled under Live2D's sample-data terms (see below); custom models are your responsibility.

## How it integrates with DSH

- The Host half is an empty `apply()`; the plugin registers no DSH tools, commands, routes, or services and makes no network requests.
- The browser half registers one entry in the declarative `shell.overlay` slot. It uses DSH's locale service for copy and theme tokens for colors.
- Session awareness is optional: the plugin observes `sessions.list` and `uiSession.sessionStatus` when both services exist; compositions without them still run the pet with idle behavior.
- Disabling or removing the bundle removes the overlay and stops its engine and subscriptions. Stored settings and imported models remain in browser storage until cleared.

## Limitations

- **Cubism 2 is not supported** — only Cubism 3/4 `.model3.json` models can be rendered.
- **It is an in-page pet** — the pet floats inside the DSH Web GUI; it is not a native OS desktop window and does not appear over other applications.
- **Model features vary** — motions, expressions, and hit areas come from the model itself. Models without motion groups still load and can be dragged, but clicking only shows a speech bubble.
- **No audio or lip-sync** — motion sounds and microphone lip-sync are not implemented.
- **Browser-local data** — models are not synced; clearing site data loses imported models. Some browsers disable IndexedDB in private windows.
- **DSH release coupling** — the bundle targets `^0.3.0-rc.4`; a future DSH release may require updating the client bundle or slot usage.
- **Sample data terms** — Mark-kun must be used in line with Live2D's sample-data terms; see the notices below.

## Development

```sh
npm install          # install esbuild, pixi.js, pixi-live2d-display, fflate
npm test             # build, then run the Node tests (engine, storage, mood, locale, import, package)
npm run build        # regenerate vendor wrapper + embedded model, bundle lib/client.js
npm run check        # alias for npm test
npm pack --dry-run   # inspect the published file list
```

Source layout:

| Path | Role |
|---|---|
| `src/client/index.js` | Browser entry; registers locale dictionaries, mood source, and the overlay slot |
| `src/client/PetOverlay.jsx` | Floating pet, interactions, speech bubbles, settings panel |
| `src/client/engine.js` | PixiJS + `pixi-live2d-display` (Cubism 4) engine |
| `src/client/model-import.js` | Folder/ZIP import, model validation, safe path normalization |
| `src/client/storage.js` | Settings (`localStorage`) and model library (`IndexedDB`) |
| `src/client/mood.js` | Session status → pet mood derivation |
| `src/client/panel-layout.js` | Panel placement and bubble viewport clamping |
| `src/client/styles.js` | Theme-token-based component styles |
| `assets/models/mark/` | Bundled Mark-kun model and its attribution |
| `vendor/live2dcubismcore.min.js` | Unmodified Live2D Cubism Core, wrapped at build time |
| `scripts/build.mjs` | Generates `src/generated/` and builds `lib/client.js` |
| `lib/client.js` | Committed built browser bundle used by DSH and Git installs |

`lib/client.js` is committed so installing from Git works without running build scripts. After changing client sources, run `npm run build` and commit the updated `lib/client.js`. The `assets/` and `vendor/` directories are build inputs and are not needed at runtime once `lib/client.js` exists.

## Troubleshooting

- **The pet does not appear** — confirm the `live2d-mate` row is enabled under **Plugins**, then refresh the page. Check the browser console for `live2d-mate` errors. Ensure the page can use WebGL.
- **A model fails to load** — the error panel shows the underlying message. Verify it is a Cubism 3/4 `.model3.json` model and that its moc and textures are included. Try repacking it as a `.zip` and importing again. Opening **Open settings** lets you switch back to the built-in model.
- **Import says the browser storage is unavailable or full** — enable site storage / leave private mode, or free space. Storage quotas vary by browser.
- **No status bubbles** — make sure **React to DSH session status** is on, speak bubbles are on, and the profile includes DSH's Session status services (the standard Web profile does). The pet still works without them.
- **The pet is hidden** — click the small **Live2D desktop pet** chip in the corner, or re-enable the plugin.

## License and credits

The plugin's source code and documentation are released under the [MIT License](LICENSE).

Third-party components retain their own licenses — see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for details:

- **Live2D Cubism Core** © Live2D Inc. — bundled under the [Live2D Proprietary Software License Agreement](https://www.live2d.com/eula/live2d-proprietary-software-license-agreement_en.html) as Redistributable Code.
- **Mark-kun sample model** © Live2D Inc. — used under the [Live2D Free Material License Agreement](https://www.live2d.com/eula/live2d-free-material-license-agreement_en.html) and the [Terms of Use for Live2D Cubism Sample Data](https://www.live2d.com/eula/live2d-sample-model-terms_en.html). Mark-kun must keep his cartoon character nature and may not be redrawn as a handsome or dramatized illustration.
- **Cubism Web Framework** (embedded in the `pixi-live2d-display` Cubism 4 build) — Live2D Open Software License.
- **pixi.js**, **pixi-live2d-display**, and **fflate** — MIT licenses.

> This content uses sample data owned and copyrighted by Live2D Inc. The sample data are utilized in accordance with terms and conditions set by Live2D Inc. This content itself is created at the author’s sole discretion.

This is a community plugin and is not affiliated with or endorsed by Live2D Inc. or DeepSeek.
