# Build and test Tap4K

[Back to Tap4K](../README.md) · [Player and editor guide](guide.md)

## Browser

Run the [local server](../README.md#run-in-a-browser) from the repository root. The files in [`dist/`](../dist/) are the editor and game source. There is no JavaScript build step. For static hosting, serve only `dist/` over HTTPS. Assets use relative paths and browser saves belong to the origin.

Run the web tests with a current Node.js release.

```sh
node --test tests/*.test.js
```

## Mac app

Install Apple’s Command Line Tools on macOS, then build the app from the repository root.

```sh
./macos/build.sh
```

Open `build/Tap4K.app` in Finder. The universal binary targets macOS 14 or later on Apple silicon and Intel. To install the build in Applications, quit Tap4K and run `python3 macos/install.py`. To package the current public build, run `uv run macos/package.py`. This writes a disk image and SHA-256 checksum to `build/`.

The [build script](../macos/build.sh) bundles `dist/` with [the desktop stylesheet](../macos/desktop.css). [PlayerWindow.swift](../macos/PlayerWindow.swift) hosts WebKit and connects the display clock, file dialogs and native services. [BeatmapReviewer.swift](../macos/BeatmapReviewer.swift) handles API key entry and optional audio requests.

### Integration checks

Run these from the repository root. Each check uses an isolated test library.

```sh
./macos/test.sh
TAP4K_TEST_LOCAL_SAVE=1 ./macos/test.sh
TAP4K_TEST_REVIEW=1 ./macos/test.sh
```

The first check covers the offline workflow, including import, editing, play and export. The save check reopens a temporary library in a second process. The review fixture intercepts the request with a dummy key and incurs no API charges. For unattended tests, add `TAP4K_TEST_BACKGROUND=1` to drive display and audio scheduling while the window is covered.

For a 25-second foreground benchmark with a dense chart and simulated lane input, run `TAP4K_TEST_FPS=1 ./macos/test.sh`. Add `TAP4K_TEST_FULLSCREEN=1` to benchmark native fullscreen. The FPS counter measures completed playfield draws in half-second intervals. The audio clock drives playback and judgements independently of frame rate.

## Compatibility and credits

- **Files.** [The chart parser and writer](../dist/core.js) use integer millisecond timestamps, four column centers and end times for holds. They retain object flags, hitsounds, timing samples, inherited velocity points, events and unknown chart sections. [Package export](../dist/io.js) keeps companion files. See the [.osu format](https://osu.ppy.sh/wiki/en/Client/File_formats/osu_%28file_format%29) and [beat snap divisors](https://osu.ppy.sh/wiki/en/Client/Beatmap_editor/Beat_snap_divisor).
- **Play.** Tap4K draws on the [osu!mania ruleset](https://osu.ppy.sh/wiki/en/Game_mode/osu%21mania), [timing windows](https://github.com/ppy/osu/blob/master/osu.Game.Rulesets.Mania/Scoring/ManiaHitWindows.cs), [hold releases](https://github.com/ppy/osu/blob/master/osu.Game.Rulesets.Mania/Objects/Drawables/DrawableHoldNoteTail.cs), [ScoreV1 weights](https://osu.ppy.sh/wiki/en/Gameplay/Score/ScoreV1/osu%21mania) and [grades](https://osu.ppy.sh/wiki/en/Gameplay/Grade#osu!mania). Practice scoring counts each judged start and release. Exact score parity with osu! clients is outside the tested scope.
- **Mapping.** Review checks draw on the osu!mania [mapping guide](https://osu.ppy.sh/wiki/en/Guides/osu%21mania_mapping_guide), [modding guide](https://osu.ppy.sh/wiki/en/Guides/osu%21mania_modding_guide) and [ranking criteria](https://osu.ppy.sh/wiki/en/Ranking_criteria/osu%21mania).
- **Audio.** The WhiteCat hitsound comes from `normal-hitnormal.wav` in cyperdark’s [WhiteCat 1.0 CK skin](https://github.com/praeludiumOrbis/whitecat-skins/tree/b926fa5c5ac818596dea456abf342b9fc2aa43dc). Imported charts retain their authored hitsounds.
- **Fonts.** [DM Sans](../dist/assets/DMSans-LICENSE.txt), [Figtree](../dist/assets/Figtree-LICENSE.txt) and [Orbitron](../dist/assets/Orbitron-LICENSE.txt) include their licenses in the asset directory.
