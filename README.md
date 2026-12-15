# <img src="dist/assets/mark.svg" width="34" alt=""> Tap4K

**Tap4K is a four-key rhythm game and beatmap editor for macOS and the web.** Play the three built-in songs, open a four-key osu!mania chart, or tap along to your own MP3 to make a beatmap. Play, edit and export offline without an account.

[**Download for Mac · v1.4.0**](https://github.com/the-11th/tap4k/releases/download/v1.4.0/Tap4K-1.4.0-macOS.dmg) · [Run in a browser](#run-in-a-browser) · [Player and editor guide](docs/guide.md) · [Build and test](docs/development.md)

![Tap4K Song select with Violet Horizon selected and the three bundled songs in the library](docs/images/song-select.webp)

## Install on Mac

On **macOS 14 or later** (Apple silicon or Intel), open the disk image, drag **Tap4K** to **Applications** and launch it from there. If you're updating, quit Tap4K first and choose **Replace**. Songs and scores live separately from the app.

<details>
<summary>What if macOS cannot verify the developer?</summary>

Tap4K is ad-hoc signed and hasn't been notarized by Apple. Check the [release and SHA-256 checksum](https://github.com/the-11th/tap4k/releases/tag/v1.4.0). If you trust the download, follow [Apple’s first-launch instructions](https://support.apple.com/en-us/102445).

</details>

## Play your first song

1. In **Song select**, choose **Play**. Use ↑ and ↓ to find **Tidal Glass**, the slowest of the three songs. Turn on **Settings → Gameplay → One-bar count-in** for four clicks before the first note.
2. Press **Enter** to start. Rest your fingers on <kbd>D</kbd> <kbd>F</kbd> <kbd>J</kbd> <kbd>K</kbd>, one per lane from left to right. Press as each note meets the line above the keys. Hit notes on the same row together.
3. Play **D J F K · J D K F**, one key per beat. Hold the second **K** through the last **F**, then release when the end of the long note reaches the line. Those eight beats repeat throughout the song.

Press **Esc** to pause or resume and **R** to retry. Change the controls in **Settings → Keybinds**. When you're ready for chords, try **Violet Horizon** at 128 BPM, then **Afterburn** at 160 BPM.

| [Playing Afterburn](docs/guide.md#practice-and-timing) | [Editing Violet Horizon](docs/guide.md#record-and-edit-notes) |
| --- | --- |
| ![Notes falling toward D F J K, with the timing meter below the lanes](docs/images/play.webp) | ![Beatmap editor with waveform, four lanes and timing controls](docs/images/editor.webp) |

## Make a beatmap

1. Choose **Edit → Import beatmap or audio → Create beatmap from MP3** on Mac, or **Import → Create beatmap from MP3** in the browser. Tap4K estimates the tempo. Use **Test BPM** to hear the grid against the song.
2. Click the waveform at the start of a chorus. Press **R** to record a drum part with **D F J K**. Press **R** again to stop. Go back and record a second layer with **Overwrite** off.
3. On Mac, choose **Save & return**, switch to **Play** and press **Enter**. In the browser, click **Return to start**, select the **Play** tab and press **Enter**.

Already have a chart? Choose **Open a beatmap** and select a four-key `.osz`, or select the `.osu` and its audio together. **Export → .osz** saves a portable copy of your chart and music. [See format support and backups](docs/guide.md#files-and-backups).

## Run in a browser

With Python 3 installed, run this command from the repository root.

```sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist
```

Open [127.0.0.1:4173](http://127.0.0.1:4173). The first session starts in **Edit**, 15 seconds into **Violet Horizon**. Click **Return to start**, select the **Play** tab at the top and press **Enter** to try the whole song.

Use the same browser, address and port to return to your work. The Mac app has a separate library.

The Mac app also offers [optional audio review](docs/guide.md#optional-audio-review-on-mac). It's off by default and uses your own paid OpenAI API key. The editor's alignment and spacing tools work offline on both platforms.
