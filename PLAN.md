# Phaseform infrastructure and delivery plan

The ten planning reviews preceded implementation.

| Review | Decision |
| --- | --- |
| Hosting | Ship a standalone static directory on HTTPS with relative URLs. Sites supplies owner-private hosting and versioned deployment. The directory can move to any static web host. |
| Format | Read 4K mania .osu files and .osz archives. Preserve original sections, samples and sibling difficulties when exporting. Write v14 for newly created maps. |
| Audio | Decode user files locally. A worker estimates recurring onset spacing and phase, and reports ambiguous results. Allow manual tempo and offset correction. |
| Recording | Use independent lane presses, calibrated audio timestamps, smart or explicit beat divisions and positive-duration hold tails. |
| Gameplay | Judge independent lane queues, presses and releases. Track practice accuracy, score and combo. |
| Interaction | Provide a waveform seek strip, downscroll note editor, manipulation tools, shared transport, timing inspector and customizable skin. |
| Persistence | IndexedDB stores the current chart and song. Small preferences use localStorage. Stage a replacement before switching sessions. |
| Sound | Bundle original demo music and provide three synthesized hitsounds with separate music and hit gain. |
| QA | Exercise audio analysis, subdivisions, hold and collision handling, format preservation, browser recording and export. |
| Release | Test the static output and subpath-relative assets, publish the checked source, and verify the deployment status. |

No user audio is transmitted. Browser storage is scoped to the origin. An exported .osz is a portable copy of the chart and its media. No database, login service, realtime server or provider-specific runtime is needed.
