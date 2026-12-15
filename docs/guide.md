# Tap4K player and editor guide

[Back to Tap4K](../README.md) · [Practice](#practice-and-timing) · [Scores](#read-your-results) · [Editor](#record-and-edit-notes) · [Files](#files-and-backups) · [Audio review](#optional-audio-review-on-mac)

## Practice and timing

On Mac, **Song select** opens your library. Press **P** for Play or **E** for Edit, use ↑ and ↓ to highlight a chart, then press **Enter**. The headphones button previews the music. Search by song or artist, or sort by **Difficulty** to find an easier chart. Stars describe the chart at its original speed.

In a browser, **Edit** opens your last session. Select **Play** at the top and press **Enter** to play from the current position. To play the entire chart, click **Return to start** first. The first browser session opens 15 seconds into *Violet Horizon*.

### Find a comfortable speed

| What you notice | What to try |
| --- | --- |
| The rhythm is too fast to play. | Set **Playback rate** to **½×** to hear the pattern slowly. Return to **1×** when you can play it evenly. |
| Notes crowd together. | Increase **Scroll speed** to put more space between notes. The song keeps its tempo. |
| The first note catches you by surprise. | Turn on **One-bar count-in** in **Settings → Gameplay** before playing. **Settings → Editor** has the same switch for recording. |
| You keep missing a chord with one hand. | Turn on **Mirror columns** and try the same rhythm with the hands reversed. |
| You want to hear the intended rhythm. | Choose **Settings → Audio → Gameplay hitsounds → Beatmap**. Every mapped note sounds, even on a miss. **Auto** plays sounds on your presses. |
| Gameplay hitsounds have gone quiet. | Check the hitsound volume, the **Off** setting and timing offset. Offsets of −100 ms or lower, or +100 ms or higher, mute gameplay hitsounds. |

The **Gameplay** tab is available in Play mode. It also lets you choose a note skin, toggle the hit error meter and apply a beatmap's scroll velocity changes. **Settings → Keybinds** lists the current controls. This guide uses the defaults.

### During a run

- **D F J K** cover the four lanes from left to right. A hold earns separate judgements for its start and release. The release has a wider timing window.
- **Space** skips a long opening when **Skip intro** appears. You'll have at least two seconds to read the first notes.
- **Esc** pauses and resumes at the same position with your score intact. Use ↑, ↓ and **Enter** to choose a pause action. **R** retries from the start, including while paused. **Tab** restarts during play.
- The blocks above the bottom scrubber show note activity in three-second sections. A tall stretch helps you locate a busy passage in the editor.

### Calibrate your setup

If several songs feel early or late in the same direction, try **Settings → Audio → Calibrate** with your usual headphones or speakers. Listen for four clicks, then tap a lane key on each beat for 16 beats. Check the preview and choose **Apply offset**. For manual adjustments, ← and → change the preview by 1 ms. Hold **Shift** for 5 ms.

A positive offset delays gameplay audio relative to the judgement line. A negative offset advances it. This applies across charts and playback rates. In the editor, the song, metronome and mapped hitsounds stay together. Calibration adjusts new presses and releases before snapping. For example, −100 ms moves a newly recorded tap 50 ms earlier in the song at half speed. Existing notes stay put.

If only one chart drifts, [check its tempo and beatmap offset](#check-the-beat-grid). On Mac, changing audio outputs can pause a run or recording. Resume once the device is ready.

## Read your results

![Afterburn results showing an SS grade, 122 MAX and 14 300 judgements, and a timing distribution](images/results.webp)

**How can 100% accuracy score less than a million?** In this run, 122 **MAX** and 14 **300** judgements all earned full accuracy credit. A MAX earns more points than a 300, so the run finished at 996,783. The eight hold releases explain why this 128-note chart has 136 judgements.

- **Grade** uses unrounded accuracy. SS requires 100%. S, A, B and C require more than 95%, 90%, 80% and 70% respectively. At 70% or below, the grade is D.
- **Combo** counts consecutive successful judgements. A miss breaks it.
- **Timing** shows how early or late your successful key presses landed. The graph excludes releases and misses. Check for a consistent pattern across runs before changing your global offset.

On Mac, open **Personal bests** beneath the artwork to sort by **Score** or **Date completed**. Expand a run to see its judgements, accuracy, max combo, playback rates and mirror setting. A run must start at the beginning, finish and include at least one successful judgement to enter the local history.

## Record and edit notes

### Check the beat grid

Import an MP3 to start an empty chart. Tap4K estimates the beat and adds timing points at sustained tempo changes. **Test BPM** plays a metronome over a quieter backing track. Listen near the start and again later in the song.

- If the clicks stay the same distance ahead of or behind the beat, adjust **Beatmap offset**.
- If the gap grows over time, adjust **Tempo**.
- If the gap starts at a tempo change, click the relevant point under **Timing points**. Use **Edit timing points** for its offset, BPM and beats per bar. Automatic meter detection checks 3/4, 4/4, 5/4 and 7/4.

**Detect BPM** previews a new tempo map. Imported charts retain their timing until you apply a change. You can undo it.

### Work on a phrase

1. Click the waveform to seek. Scroll the grid to scrub, hold **Shift** for larger jumps or use ← and → for half-beat steps.
2. Shift-drag the timeline or lanes to highlight a phrase, then click **Use selection**. Alternatively, press <kbd>[</kbd> at the start and <kbd>]</kbd> at the end. **L** toggles the loop. With no marks or selection, **L** loops one bar from the cursor.
3. Press **Space** to listen. Loops repeat editor playback only. Press **M** to bookmark a position and use <kbd>,</kbd> and <kbd>.</kbd> to jump between bookmarks.
4. Stop playback and press **R** to record. Tap for short notes, hold for sustained notes and press several keys together for chords. Change **Held note threshold** in **Settings → Editor** if taps turn into holds.

With **Overwrite** off, another pass adds notes where the lane is free. **Overwrite** replaces all four lanes as the cursor passes, including rests. You can switch it during a take. Undo restores one overwritten passage at a time.

**Adaptive beat snap** considers straight divisions and triplets. For a fixed rhythm, turn it off and pick a divisor. In 4/4, half a beat gives eighth notes, a third gives eighth-note triplets and a quarter gives sixteenth notes.

### Shape a pattern

| Action | Default controls |
| --- | --- |
| Select, draw or erase | **V**, **B** or **E**. With the pencil, click for a tap or drag for a hold. Double-click a note to edit exact times and hitsounds. |
| Select several notes | **Shift**-drag a range or **⌘/Ctrl**-click individual notes. Drag near the grid edge to scroll. **Highlight line** selects starts and releases on a row. |
| Adjust a hold | Drag an end to resize it, or drag the middle to move the whole hold. For selected holds that meet, drag the shared edge to move both matching ends. |
| Move a group | Drag a selected tap or hold body. Drag a selected hold's start or release to move the matching ends together. The opposite ends stay fixed. |
| Move by beats | **−1 beat**, **+1 beat** or **Place on grid** preserve the pattern in beats across tempo changes. **1–4** place the earliest selected note on that subdivision within its beat. **5** moves it to the next beat. |
| Make a chord | Select the notes, press **A** and click the start or release you want to align to. **Esc** cancels. |
| Snap to the grid | Choose a division under **Align**, then **Snap selection**. Clear the selection to use **Snap all notes**. **T** locks or unlocks timing for snapping, suggestions and review. |
| Reuse a pattern | **⌘/Ctrl+C** copies. **⌘/Ctrl+V** pastes at the playhead. Add **Shift** to paste mirrored. **H** mirrors a selection in place. |
| Correct a mistake | **Delete** removes the selection. **⌘/Ctrl+Z** undoes an edit. Add **Shift** to redo. |

Under **Suggestions**, choose one of the two offline checks. Set its tolerance in milliseconds, then use ← and → to visit groups. Hover to preview the change.

- **Alignment** marks staggered chord starts and releases in gold. Click the edge that should anchor the chord. Dragging edits the note instead.
- **Spacing** marks runs of three or more nearly even rows in blue. A chord counts as one row. Click a marked note or **Space evenly** to apply the suggested interval.

For a larger experiment, use **Revisions → Save checkpoint**. Tap4K keeps up to 12 recent versions of the notes, timing and bookmarks. **Ghost** overlays an earlier version. You can undo **Restore**.

## Files and backups

| File | How to use it |
| --- | --- |
| MP3 | **Create beatmap from MP3** imports audio and estimates timing. You place or record the notes. |
| `.osz` | **Open a beatmap** loads a package. Choose a four-key difficulty if prompted. Exporting an imported package preserves the other included charts, audio and companion files. |
| `.osu` | Select the chart and matching audio together. Chart-only export saves the note and timing data without music. |

Tap4K reads osu!mania charts with `Mode: 3` and `CircleSize: 4`. Audio decoding depends on the browser or system codecs. Supported backgrounds appear as static covers. Tap4K uses local practice scoring. It doesn't submit ranked scores, play multiplayer, exchange replays or render storyboards and video.

To move work between the browser and Mac, open the chart in **Edit**, choose **Export**, select **.osz** and click **Download beatmap**. New packages can include the selected hitsound. Export each difficulty you've edited before clearing local data. Scores, preferences and revision history stay local.

### Manage a song on Mac

In **Song select → Edit**, use **New beatmap** for an empty difficulty with the same timing, or **Duplicate beatmap** to copy the notes too. The new chart starts with an empty score history. Use **Difficulty** beneath the artwork to switch charts.

- **Save & return** writes the current difficulty. **Delete beatmap** removes that difficulty and its scores after confirmation. Deleting the last difficulty leaves an **Unmapped** song. **Delete song** removes the song, all its charts and scores after confirmation.
- The pencil buttons edit title, artist, difficulty and cover. Tap4K reads embedded MP3 artwork. You can also pick a bundled cover or import a JPG or PNG. Drag or use the arrow keys to adjust the crop, or choose **Full image**.
- For imported audio, **Timing → Trim audio** lets you preview a range and **Save trimmed copy**. Notes and timing move with the cut. The original chart and scores remain intact. The copy exports with PCM WAV audio.

## Optional audio review on Mac

**Paid OpenAI API requests are off each time you open the panel.** Local editing, timing detection and the two suggestion tools above work without a key.

1. Open **Suggestions → Beatmap review**. Start with the highlighted selection or **12 seconds** from the playhead. **Whole beatmap** sends a separate request for each passage.
2. Choose **Timing** for note starts and releases, **Patterns** for lane choices and additions, or **Alignment** for chord rows and spacing. **Full review** combines all three. Add a cue such as `[00:42.180]` to focus on a vocal entrance.
3. Turn on **Enable paid OpenAI audio review**, choose **Connect OpenAI** and enter your API key in the Mac dialog. The key stays in memory until **Manage API key → Disconnect** or quit.
4. **Send request** shares a WAV excerpt with up to one extra second on each side, song and difficulty names, chart and timing data, phrase summaries, timed lyric cues, instructions and recent review edits with OpenAI. Tap4K requests [GPT-Audio-1.5](https://developers.openai.com/api/docs/models/gpt-audio-1.5) with `store: false`. **Cancel** stops further requests. Charges for passages already sent still apply.
5. Choose **Preview edits**. Use **Listen** for the original and **Preview edit** for the proposal. Tap4K checks locks, timing, boundaries and collisions locally. Selected notes may move up to 180 ms beyond the selection. A conflicting chord move is rejected as a group.
6. Check the edits you want and choose **Apply** to save them as one undo step. **Back** leaves the chart unchanged. **Undo last review edit** restores the previous version.
