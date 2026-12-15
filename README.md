# Tap4K

[**Download Tap4K 1.4 for Mac**](https://github.com/the-11th/tap4k/releases/download/v1.4.0/Tap4K-1.4.0-macOS.dmg) · macOS 14 or later · Apple silicon and Intel · [Release notes and checksum](https://github.com/the-11th/tap4k/releases/tag/v1.4.0)

Open the disk image, drag **Tap4K** to **Applications**, then open Tap4K from Applications. To update a previous public version, quit it first and choose **Replace** when Finder asks. The app stores songs and scores separately. No build tools or account are needed to play.

The app is ad-hoc signed without Apple notarization. If macOS says it cannot verify the developer, check that you downloaded the official release above. If you trust it, follow [Apple’s first-launch instructions](https://support.apple.com/en-us/102445) under **System Settings → Privacy & Security → Open Anyway**.

## Play or edit

Tap4K is a standalone 4K rhythm game and beatmap editor. The Mac app opens to **Song select**. Pick **Play** or **Edit**, select a song with ↑ and ↓, and press Enter. Play starts the chart. Edit opens the beat grid. The headphones button previews the song. Star ratings describe the base 4K chart. Your library and edits are saved on this Mac.

During gameplay, press **Esc** to freeze the song and open the pause menu. **Resume** keeps your score and position. **Retry** restarts the chart. **Song select** leaves the run.

## Get started

- **Browser**. Run `python3 -m http.server 4173 --bind 127.0.0.1 --directory dist` in the repository root. Open [the editor](http://127.0.0.1:4173). Keep the same address for future visits because saves are scoped to the browser origin.
- **Mac**. Use the [Mac download](https://github.com/the-11th/tap4k/releases/latest) for the song library and optional audio review. To build from source, see [Mac app](#mac-app).
- **Backup**. Export an .osz file to keep a portable copy of the chart and its audio. The browser and Mac app have separate libraries.

## Map a song

1. Choose **Import → Create beatmap from MP3** in the song library or editor dock. Automatic timing places a timing point at each sustained tempo change. Click a point in **Timing** to seek to it. Use **Edit timing points** to adjust its offset, BPM or beats per bar. **Detect BPM** previews a fresh tempo map for an existing song. Applying it supports Undo.
2. Click the waveform to choose a starting point. Press **Record**, then play **D F J K**. Brief presses make single notes. Longer presses make held notes. Simultaneous presses across lanes make chords. Record another pass to add layers. Same-lane collisions leave the existing note intact.
3. Adaptive beat snap considers straight subdivisions from a full beat through a sixteenth of a beat, plus thirds, sixths and twelfths. Turn Adaptive beat snap off to lock recording and drawing to the displayed division. An eighth note is half a quarter-note beat. The 1/3 beat grid gives eighth-note triplets.
4. Use the pencil to place a tap or drag out a hold. Drag either end of a hold to adjust only that time. When one selected hold ends exactly where another starts, drag either matching edge to move them together. The two outer ends stay fixed. Selected taps follow the drag. Drag the middle to move the hold between lanes or times while keeping its length. Double-click a note for its exact times and hitsound additions. The eraser, Delete, undo and redo support corrections. Scroll the playfield to inspect another passage.
5. Choose **Save & return** to overwrite the current difficulty and return to **Song select**. If the regular library save fails, Tap4K stores the chart and its audio in the Mac app’s local files. From **Song select**, choose **Play**, and press Enter on the chart. Press and release holds at the judgement line. Six timing grades, accuracy, combo and a million-point practice score track the run. Settings include three note skins, scroll speed, playback rate, mirrored lanes, one-bar count-in, customizable hitsounds, two volume controls, a held note threshold and universal offset.
6. **Export** downloads an .osz package with the song and chart, or a standalone .osu chart. New packages can include the selected hitsound. Export to back up your work before clearing app data.

In **Edit mode**, select a song and choose **New beatmap** to name another difficulty. It opens as an empty chart with the selected beatmap’s timing points. To start from its notes as well, choose **Duplicate beatmap**, name the copy, and edit it. The copy starts with an empty score history. Difficulties share the audio and cover and keep their own notes and local scores. Use the **Difficulty** selector under the artwork to switch charts. **Delete beatmap** removes the selected difficulty and its local scores after confirmation. If it was the last difficulty, the song stays in the library as **Unmapped** and can be mapped again. **Delete song** asks for confirmation before removing the song, all its difficulties, and their scores from this library.

## Optional audio review on Mac

Gameplay, editing, import, and export work offline. Beatmap review uses your own OpenAI API key and incurs API charges. It starts disabled each time you open the panel. The web version does not expose this feature.

1. In the Mac editor, open **Suggestions → Beatmap review**. Select the passage and review type. The default is 12 seconds from the playhead, or the highlighted selection if there is one. **Whole beatmap** sends a separate request for each passage.
2. Turn on **Enable paid OpenAI audio review**, click **Connect OpenAI** and enter your key in the native Mac sheet. The app keeps the key in memory. Use **Manage API key → Disconnect** or quit to clear it.
3. Add any musical instructions, then choose **Send request**. The request includes a WAV excerpt with up to one extra second on each side, the song and difficulty names, note and timing data, phrase summaries, timed lyric cues, your instructions and recent review edits. The app uses [GPT-Audio-1.5](https://developers.openai.com/api/docs/models/gpt-audio-1.5) with `store: false`. **Cancel** stops further requests. It cannot undo charges for passages already sent.
4. Choose **Preview edits** to compare the original with the proposals. Check or uncheck individual edits and use **Listen** or **Preview edit** to hear them. **Back** leaves the chart unchanged. **Apply** saves the selected edits as one undo step and verifies the saved chart. Use **Undo last review edit** to restore it.

**Full review** combines three checks. **Timing** checks note starts and releases against musical attacks, offbeats and vocal cues. **Patterns** suggests lane choices and additions without retiming existing notes. **Alignment** checks chord rows and spacing while keeping lane choices. Additional instructions supplement the selected checks. To mark a specific cue, enter a timestamp such as `[00:42.180]`.

Tap4K checks suggestions locally for locked notes, timing evidence, edit boundaries and collisions. A conflicting chord move is rejected as a unit. A selected note can move up to 180 ms outside the selection. The quality checks draw on the [mapping guide](https://osu.ppy.sh/wiki/en/Guides/osu%21mania_mapping_guide), [modding guide](https://osu.ppy.sh/wiki/en/Guides/osu%21mania_modding_guide) and [ranking criteria](https://osu.ppy.sh/wiki/en/Ranking_criteria/osu%21mania).

## Timing offset

In **Settings → Audio**, choose **Calibrate** and tap along after the count-in. Apply the suggested offset or enter a value in milliseconds. Positive values delay the gameplay soundtrack and scheduled hitsounds against the judgement line. Negative values advance them. This setting applies across beatmaps at every playback rate.

In the editor, the notes, mapped hitsounds, and metronome follow the song’s audio clock. Calibration changes only the timing of newly recorded inputs in the editor. It leaves playback and existing notes unchanged.

On Mac, Tap4K releases the speaker output after 30 seconds of inactivity. It reconnects automatically after idle time, display or system wake, and changes to the output device. If a device change interrupts practice or recording, Tap4K pauses so you can resume when ready.

## Compatibility

- Reads four-key mania charts with Mode 3 and CircleSize 4. Import an .osz directly or select a standalone .osu and its matching audio together. Packages containing multiple four-key difficulties offer a chooser.
- Writes integer millisecond note positions to the four column centers. Holds carry end times. Incoming object flags, hitsound fields, timing-point sample data and inherited velocity points survive editing. The playtest can apply the map’s scroll velocities and custom sample files.
- Exporting a previously imported package retains its other difficulties, audio and companion files. Unknown chart sections and event data remain in the chart. The studio uses a static cover for supported background images.
- The browser playtest is a local practice ruleset. Ranked score submission, multiplayer, replay interchange, the full mod and skin systems, storyboard animation and video rendering require the osu! client. ScoreV1-style weights here apply per judged head and tail in the selected practice section. Exact legacy and lazer scoring parity is outside the tested compatibility scope.
- Tempo analysis estimates sustained local BPM and beat phase from audio onsets. Short fills, rubato and half-time passages can need manual timing points. Imported beatmaps keep their authored timing unless you explicitly apply a new detection. Audio decoding follows browser codec support.

## Development and testing

The editor, timing engine, review validation and gameplay live in `dist/`. The Mac app packages those modules, adds `macos/desktop.css` and exposes a native WebKit bridge. `macos/BeatmapReviewer.swift` handles key entry and the audio API request. The browser needs no build step or server-side credentials.

Run the JavaScript tests with a current Node.js release. On macOS, use the native tests to check playback, local saves, import, export and review. The review fixture intercepts the API request and checks the payload with a dummy key. It does not spend API credit.

```sh
node --test tests/*.test.js
./macos/test.sh
TAP4K_TEST_LOCAL_SAVE=1 ./macos/test.sh
TAP4K_TEST_REVIEW=1 ./macos/test.sh
```

The local save test opens the same temporary library in two separate app processes. For unattended runs, add `TAP4K_TEST_BACKGROUND=1` to drive display callbacks and audio scheduling when the test window is covered.

## Format references and hosting

osu!mania maps combine a lane index with an audio timestamp and, for held notes, a release timestamp. Uninherited timing points define a section’s beat period and offset. Editor subdivisions divide that local period. [osu!mania ruleset overview](https://osu.ppy.sh/wiki/en/Game_mode/osu%21mania) · [Beat snap divisors](https://osu.ppy.sh/wiki/en/Client/Beatmap_editor/Beat_snap_divisor) · [.osu format reference](https://osu.ppy.sh/wiki/en/Client/File_formats/osu_%28file_format%29)

Practice uses the classic native-mania timing bands and a wider hold-release window. The scoring weights follow osu!’s published base and bonus scheme. [osu! timing windows](https://github.com/ppy/osu/blob/master/osu.Game.Rulesets.Mania/Scoring/ManiaHitWindows.cs) · [Hold-note handling](https://github.com/ppy/osu/blob/master/osu.Game.Rulesets.Mania/Objects/Drawables/DrawableHoldNoteTail.cs) · [Mania ScoreV1](https://osu.ppy.sh/wiki/en/Gameplay/Score/ScoreV1/osu%21mania)

For static hosting, serve only `dist/` over HTTPS. Asset URLs are relative. Use the same origin to keep existing browser data available.

## Mac app

Open **build/Tap4K.app** in Finder to run the standalone Mac version. Run `python3 macos/install.py` after building to install it in Applications. The installer preserves the storage identity of an existing installation so its library, scores and preferences stay available. It bundles the editor, four-key gameplay, demo audio and hitsounds, and uses the system WebKit renderer inside a Swift/AppKit window. All app resources load from the bundle. Music import, beat detection and autosave run locally.

Use **File → Import** (⌘O) for an audio file or beatmap, **File → Export Beatmap** (⌘S) to save a chart or package, and **Tap4K → Settings** (⌘,) for calibration. To bring a website session across, export its .osz, import that file in the Mac app and enter your universal offset once.

During gameplay and editor playback, the bottom-right FPS counter measures completed playfield draws over half-second intervals. Tap4K requests the active screen’s maximum refresh rate while the chart is moving. The renderer keeps the lanes and receptors on a cached Retina layer and redraws the visible notes and beat lines on a narrow canvas above it. Audio playback and hit judgements use the audio clock independently of the drawing rate. Run `TAP4K_TEST_FPS=1 ./macos/test.sh` for a 25-second foreground benchmark with a dense chart, DFJK input, and a separate test library. Add `TAP4K_TEST_FULLSCREEN=1` to run the same benchmark in native macOS fullscreen.

The universal binary targets macOS 14 or later on Apple silicon and Intel. With Apple's Command Line Tools installed, run `./macos/build.sh` to rebuild or `./macos/test.sh` to run the offline Mac integration check. To package the build as a disk image, run `uv run macos/package.py`. This uses an isolated packaging dependency and writes the image and its SHA-256 checksum to `build/`.

Completed plays are stored locally per beatmap. Select a beatmap to see its highest score, highest accuracy and longest combo beneath the artwork. Once a play is saved, click **Personal bests** to see the local rankings. **Score** orders plays by points, then grade. **Date completed** shows the newest plays first. Expand a row for accuracy, combo, playback settings and judgement counts.

The **WhiteCat** hitsound uses the original `normal-hitnormal.wav` from cyperdark’s WhiteCat 1.0 CK skin. The sample matches that skin’s soft and drum hitnormal files. [Archived skin and credits](https://github.com/praeludiumOrbis/whitecat-skins/tree/b926fa5c5ac818596dea456abf342b9fc2aa43dc). Imported beatmaps retain their own authored hitsounds.

Results and local play history show the classic osu!mania grade from unrounded accuracy. SS requires 100%. S, A, B and C require more than 95%, 90%, 80% and 70% respectively. Lower accuracies earn D. MAX and 300 judgements both earn full accuracy credit. [osu!mania grades](https://osu.ppy.sh/wiki/en/Gameplay/Grade#osu!mania)

MP3 imports use the embedded front cover by default. If the file has another embedded picture, Tap4K can use that image instead. When there is no usable artwork, choose from 50 bundled covers or import your own JPG or PNG. Click the pencil on the artwork in Edit mode, then use **Adjust current cover** to reframe the artwork or **Choose image** to replace it. Drag or use the arrow keys to position a square crop, adjust the zoom, or select **Full image**. Check the live song-list and selection-background previews before saving. Tap4K keeps the source image locally for later adjustments and preserves PNG transparency. Selected covers appear in the song library, editor and gameplay, and are included in exported beatmap packages. The editor shares the gameplay lane dimensions, note sizes, receptor positions and scroll geometry.

In the beatmap editor, **Timing → Trim audio** opens the waveform for an imported song. Drag the selection edges or enter start and end times in seconds, then use **Preview selection** to audition it. **Save trimmed copy** creates a separate difficulty with the selected audio, its timing changes, and the portions of notes inside the cut. The original difficulty and its scores stay in your library. Exported copies include the trimmed soundtrack as a PCM WAV.

During play, a long opening before the first note shows **Skip intro**. Click it or press **Space** to jump forward with at least two seconds to read the first notes. The opening also plays normally if you leave it alone.

## More editing controls

In **Record**, Tap4K adds the saved timing offset to each press and release before converting it to song time and snapping it to the beat grid. For example, a −100 ms offset corrects a tap that lands 100 ms late. At half speed, that moves the note 50 ms earlier in the song. Adaptive beat snap uses recent key-downs in the same tempo section to help distinguish straight subdivisions from triplets. The fixed beat snap divisor is also available.

**Overwrite** beside **Record** replaces notes across all four lanes as the recording cursor passes them, including rests. The previous notes’ hitsounds are muted while the music and optional metronome continue. You can switch between overwrite and overdub during a take. **⌘Z** restores one overwritten passage at a time.

Scroll the editor grid with the mouse wheel or trackpad to scrub. Continuous scrolling in one direction builds speed over three seconds. Pause or reverse to return to fine control. Hold **Shift** for larger jumps.

### Selection and alignment

**Shift-drag the timeline or the note chart** to highlight a section across all four lanes. You can also drag from empty lane space with the Select tool, or drag from any note with the section selection tool. Hold near the top of the grid to reach later notes or near the judgement line to reach earlier ones. Scrolling accelerates while you hold at an edge. Move back to the middle to stop scrolling and release to keep the selection. Use **−1 beat** or **+1 beat**, or choose **Place on grid** and click the destination grid line for the first selected note. Moves preserve chords and held-note lengths in beats across tempo changes.

To make a chord, highlight notes or ⌘-click individual notes to add or remove them. Press **A** or choose **Align**, then click a note or the release of a held note to set the selection’s start time. Alignment keeps each note in its lane and preserves each hold’s duration. You can also choose a note value under **Align** and click **Snap selection**. Each note moves to its nearest grid line at the local tempo. With the selection cleared, **Snap all notes** applies the same edit to the entire beatmap. Press **Esc** to cancel alignment.

Enable **Alignment suggestions** in the right timing panel to find staggered chords. In Select mode, suggested notes are outlined in gold. Set the tolerance in milliseconds. Click a gold start or release to align nearby events to that time. Alignment takes effect when you release the pointer. Dragging moves the note or resizes the grabbed end without applying the suggestion. Aligning a release keeps its start in place.

Drag a highlighted tap or the middle of a highlighted hold to move the selection together. The notes keep their spacing and hold lengths. Drag a highlighted hold’s start to move all highlighted starts together, or drag its release to move all highlighted releases. Selected taps move by the same amount as the dragged ends, preserving their spacing. The opposite ends of the holds stay fixed. The group stops before a hold would overlap another note or shrink below one millisecond. Click empty space to clear the selection.

Press **1–4** to move its earliest note to that grid line within its beat. **1** is the numbered beat line, and subsequent keys count the visible subdivisions. Press **5** to move the earliest selected note to the start of the next beat at any beat snap divisor. The move preserves all relative timestamps and held-note lengths. Press **Delete** to remove every highlighted note, **⌘Z** to undo, or **⇧⌘Z** to redo.

Use **Timing → Test BPM** to hear the song with a metronome from the cursor. Adjust tempo and beatmap offset while it plays. The test lowers the backing track and plays a distinct downbeat over it. The adjustments apply to the active timing point and can be undone.

In **Edit mode**, use the pencil beside a song title to rename the selected beatmap, or the pencil on its artwork to replace or reframe the cover. Both controls are available in song selection and in the beatmap editor. Changes stay with that difficulty and are included in its beatmap package.

Enable **Spacing suggestions** in the Timing panel to find blue runs of three or more successive note positions. Choose either Alignment or Spacing suggestions. Each keeps its own tolerance in milliseconds. Press **←** or **→** to jump to the previous or next suggested group. Navigation wraps at the ends and previews the group until you choose to apply it. For spacing, every gap between successive note starts must fall within that tolerance of the proposed interval. A pair, triple or quad at one timestamp counts as one row. The suggestion shows the inferred beat interval, or a spacing in milliseconds for a free rhythm. Hover over a blue note or a suggestion row to see the proposed positions. Click a blue note or **Space evenly** to apply the run. The same hover preview works for gold alignment suggestions. Each edit takes one undo.

The left rail shows the active time signature and playback rate. Tempo analysis checks for repeating accents in 3/4, 4/4, 5/4 and 7/4. If the accents are ambiguous, detection keeps the existing meter, or uses 4/4 for a new map. The time signature can be edited in **Timing points**.

Use the bottom scrubber to click, drag or scroll to a song position. The square-block graph shows relative note activity averaged in three-second sections, including held notes. The playback-rate selector changes the song and metronome together. Local scores record the playback rates used during a play.
