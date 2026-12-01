# Tap4K

Tap4K is a standalone 4K rhythm game and beatmap editor. On Mac it opens to **Song select** with three playable tracks: Violet Horizon, Tidal Glass, and Afterburn. Search by song, artist, mapper, or difficulty. Use ↑ and ↓ to select a beatmap and Enter to play it. The headphones button previews the selection. **Edit** opens its chart at the saved cursor. Imported songs and edits are stored locally.

## Map a song

1. Choose **Import → Import audio** and select an MP3. Automatic timing places a timing point at each sustained tempo change. Click a point in **Timing** to seek to it. Use **Edit timing points** to adjust its offset, BPM or beats per bar. **Detect tempo changes** previews a fresh tempo map for an existing song. Applying it supports Undo.
2. Click the waveform to choose a starting point. Press **Record**, then play **D F J K**. Brief presses make taps. Longer presses make holds. Simultaneous presses across lanes make chords. Record another pass to add layers. Same-lane collisions leave the existing note intact.
3. Adaptive beat snap considers straight subdivisions from a full beat through a sixteenth of a beat, plus thirds, sixths and twelfths. Turn Adaptive beat snap off to lock recording and drawing to the displayed division. An eighth note is half a quarter-note beat. The 1/3 beat grid gives eighth-note triplets.
4. Use the pencil to place a tap or drag out a hold. The pointer moves notes between lanes and times, or resizes a hold from its far end. Double-click a note for its exact times and hitsound additions. The eraser, Delete, undo and redo support corrections. Scroll the playfield to inspect another passage.
5. Switch to **Play** and press **Play**. Press and release holds at the judgement line. Six timing grades, accuracy, combo and a million-point practice score track the run from the selected cursor. Settings include three note skins, scroll speed, playback rate, mirrored lanes, one-bar count-in, three hitsound kits, two volume controls, a long note threshold and universal offset.
6. **Export** downloads an .osz package with the song and chart, or a standalone .osu chart. New packages can include the selected hitsound. Export to back up your work before clearing app data.

## Universal offset

In **Settings → Audio**, enter a universal offset or choose **Calibrate**. Listen to the two-beat lead-in, tap eight metronome clicks, then apply the suggested millisecond value. A positive offset brings notes earlier relative to the music. A negative value brings them later. This device preference applies to the playfield, judgements, metronome, preview hitsounds and live recording across beatmaps. Beatmap timing points and existing exported note timestamps stay in song time. [osu! universal offset](https://osu.ppy.sh/wiki/en/Offset/Universal_offset)

## Compatibility

- Reads four-key mania charts with Mode 3 and CircleSize 4. Import an .osz directly or select a standalone .osu and its matching audio together. Packages containing multiple four-key difficulties offer a chooser.
- Writes integer millisecond note positions to the four column centers. Holds carry end times. Incoming object flags, hitsound fields, timing-point sample data and inherited velocity points survive editing. The playtest can apply the map’s scroll velocities and custom sample files.
- Exporting a previously imported package retains its other difficulties, audio and companion files. Unknown chart sections and event data remain in the chart. The studio uses a static cover for supported background images.
- The browser playtest is a local practice ruleset. Ranked score submission, multiplayer, replay interchange, the full mod and skin systems, storyboard animation and video rendering require the osu! client. ScoreV1-style weights here apply per judged head and tail in the selected practice section. Exact legacy and lazer scoring parity is outside the tested compatibility scope.
- Tempo analysis estimates sustained local BPM and beat phase from audio onsets. Short fills, rubato and half-time passages can need manual timing points. Imported beatmaps keep their authored timing unless you explicitly apply a new detection. Audio decoding follows browser codec support.

## Local run

Serve the contents of `dist` using `python3 -m http.server 4173 --directory dist` and open [the local studio](http://localhost:4173). The buildless ES modules, worker, sample audio and vendored JSZip library are self-contained. Run `node --test tests/*.test.js` with modern Node.js for the core regression suite.

## Research and hosting

osu!mania maps combine a lane index with an audio timestamp and, for long notes, a release timestamp. Uninherited timing points define a section’s beat period and offset. Editor subdivisions divide that local period. [osu!mania ruleset overview](https://osu.ppy.sh/wiki/en/Game_mode/osu%21mania) · [Beat snap divisors](https://osu.ppy.sh/wiki/en/Client/Beatmap_editor/Beat_snap_divisor) · [.osu format reference](https://osu.ppy.sh/wiki/en/Client/File_formats/osu_%28file_format%29)

Practice uses the classic native-mania timing bands and a wider hold-release window. The scoring weights follow osu!’s published base and bonus scheme. [osu! timing windows](https://github.com/ppy/osu/blob/master/osu.Game.Rulesets.Mania/Scoring/ManiaHitWindows.cs) · [Hold-note handling](https://github.com/ppy/osu/blob/master/osu.Game.Rulesets.Mania/Objects/Drawables/DrawableHoldNoteTail.cs) · [Mania ScoreV1](https://osu.ppy.sh/wiki/en/Gameplay/Score/ScoreV1/osu%21mania)

The ten-agent hosting and architecture plan is in [PLAN.md](PLAN.md). Production publishes the same static directory used for local tests. Only app files are served by the host. File decoding, onset analysis, playback, chart editing, autosave and package generation run on the device.

## Mac app

Open **build/Tap4K.app** in Finder to run the standalone Mac version. You can also drag it into Applications. It bundles the editor, four-key gameplay, demo audio and hitsounds, and uses the system WebKit renderer inside a Swift/AppKit window. All app resources load from the bundle. Imported music, beat detection and autosave stay on the Mac.

Use **File → Import** (⌘O) for an audio file or beatmap, **File → Export Beatmap** (⌘S) to save a chart or package, and **Tap4K → Settings** (⌘,) for calibration. To bring a website session across, export its .osz, import that file in the Mac app and enter your universal offset once.

The universal binary targets macOS 14 or later on Apple silicon and Intel. With Apple's Command Line Tools installed, run `./macos/build.sh` to rebuild or `./macos/test.sh` to run the offline Mac integration check. The local build uses an ad-hoc signature. Public distribution would require Developer ID signing and notarization for the usual Gatekeeper experience.
