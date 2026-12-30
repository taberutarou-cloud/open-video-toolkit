# Open Video Toolkit

[日本語](README.ja.md)

A small, dependency-free toolkit for fixing chapter and subtitle timestamps after removing segments from a video.

**Version 0.3.0.** The project began as a local browser tool for recalculating chapters during video editing. Its calculation engine is now shared by an offline web app and a command-line interface so that both individual creators and developers can reuse the same timeline logic.

## Features

- Recalculate chapters for YouTube descriptions after cutting video segments.
- Retiming of standard SRT subtitles, including cues that partially overlap removed segments.
- Accept overlapping, adjacent or unsorted cut ranges and merge them without double-counting.
- Enter frame-coded timestamps at 23.976/24/25/29.97/30/50/59.94/60 fps, including supported drop-frame labels.
- Import UTF-8 CSV/TSV or TXT range lists. Derive removed intervals from retained ranges when the original duration is known.
- Import supported cut-only Final Cut Pro XML (xmeml) and FCPXML timelines, automatically filling retained intervals, FPS and original duration.
- Use exact frame anchors for XML retiming to avoid accumulated millisecond rounding drift.
- Preview deleted intervals, view the edited duration and spot chapter-format warnings.
- Copy or export the result as TXT or SRT.
- English and Japanese interfaces; no accounts, API keys, tracking, uploads or dependencies.
- Reusable millisecond-based JavaScript timeline engine and CLI, with automated tests.

## Quick start

Download the source archive, extract it, and open `index.html` in a modern browser. It works without an internet connection.

1. Select **Chapters** or **SRT subtitles**.
2. Paste the original text or open a local UTF-8 TXT/SRT file.
3. Choose **Removed** or **Retained** intervals. Enter or open a range list using **original, pre-edit video timestamps**.
4. Set the original frame rate if entering frame-coded timestamps. Enter original duration (required for retained ranges).
5. Copy or save the recalculated content.

Use **Load example** or **Try 60 fps CSV** to try it without your own files.

### Chapter example

Original:
```text
00:00 Opening
01:15 Arrival
02:10 Break
03:20 Main event
04:45 Ending
```

Removed intervals:
```text
00:30 - 00:45
02:00 - 02:30
```

Output:
```text
00:00 Opening
01:00 Arrival
02:35 Main event
04:00 Ending
```

The chapter at 02:10 is within a removed interval; it is excluded rather than automatically renamed or relocated.

## Frame timecodes and CSV/TSV

Select the source frame rate, then enter zero-origin `HH:MM:SS:FF` times. For example, at 60 fps, `00:00:30:30` is 30.5 seconds. At fractional NTSC rates, colon labels use non-drop-frame timecode; semicolon labels use 29.97/59.94 drop-frame numbering. Frame boundaries are rounded to the nearest millisecond. The tool does not interpret a tape or clip's non-zero starting timecode; subtract the origin before input.

The cut-list file can be plain `START - END` lines or a UTF-8 CSV/TSV table containing exactly one `start` and one `end` header (case-insensitive, also accepts `開始` and `終了`). Extra columns are ignored. Use quoted CSV cells if a timestamp contains a decimal comma.

```csv
start,end
00:00:00:00,00:00:30:00
00:00:45:00,00:02:00:00
00:02:30:00,00:05:00:00
```

This example lists **retained** intervals on the original five-minute video. Select Retained, 60 fps, and enter original duration `00:05:00:00`. The removed intervals are calculated automatically: 30–45 seconds and 2:00–2:30.

## XML / FCPXML import (cut-only workflow)

Open the timeline XML in the **Edit intervals** file input. For a compatible file, the app automatically populates the retained ranges, source frame rate and original duration. Enter the original chapters or SRT subtitles and save the converted result. No media files are accessed and no data leaves the browser.

- Legacy XML: root `xmeml`, one sequence, exactly one non-empty video track, sequential `clipitem` elements with source in/out and timeline start/end in frames, same file ID and a source file definition with path, duration and rate.
- FCPXML: root `fcpxml`, one project, one sequence and a spine consisting of simple `asset-clip` elements referencing a single video asset with duration and format. Rational times must align to frames.
- Both require a continuous cut-only timeline beginning at zero, one source video, matching sequence/source FPS, zero timecode origin, and monotonically ordered non-overlapping source clips. Video is authoritative; audio tracks are ignored. Multiple tracks/sources, transitions, effects on clips, retiming, gaps, compound or nested clips, non-zero origins and edits that rearrange footage are not supported. Files that cannot be interpreted safely are rejected.
- While the imported range settings remain untouched, the app and CLI use absolute frame anchors and round only for millisecond output. Editing ranges, duration or FPS switches the web app back to the manual millisecond calculation.
- Only UTF-8 XML files up to 8 MB are intended. No external DTDs, custom entities, media reading or network fetching. Not a general-purpose XML validator. Typical complex editor exports may be rejected.
- Tested with synthetic examples and two previously generated Resolve-compatible interchange documents (60 fps legacy XML and 30 fps FCPXML). Not yet tested against every Resolve export variant or inside Resolve itself. Verify output against the actual video.

Try either fictional sample in `examples/cut-only-60fps.xml` and `examples/cut-only-60fps.fcpxml`. Both represent the chapter example above. EDL and native editor projects are not supported.

## CLI and development

Requires Node.js 20 or newer. There are no third-party runtime packages.

```sh
node src/cli.mjs chapters examples/chapters.txt --cuts examples/cuts.txt --duration 05:00
node src/cli.mjs srt examples/subtitles.srt --cuts examples/cuts.txt --duration 05:00 > subtitles-edited.srt
node src/cli.mjs chapters examples/chapters.txt --cuts examples/kept-60fps.csv --ranges kept --fps 60 --duration 00:05:00:00
node src/cli.mjs chapters examples/chapters.txt --xml examples/cut-only-60fps.xml
node src/cli.mjs srt examples/subtitles.srt --xml examples/cut-only-60fps.fcpxml > subtitles-edited.srt
npm test
npm run build
```

The CLI writes content to stdout and diagnostics to stderr. Redirect stdout to a **new filename**, never to the input file. The HTML is generated from `src/index.template.html` and the modules `src/timeline.mjs` and `src/xml.mjs`; rebuild it after editing either source file.

### Reuse the engine

```js
import { createTimeline, parseCuts, parseChapters, remapChapters, formatChapters }
  from "./src/timeline.mjs";

const timeline = createTimeline(parseCuts("00:30 - 00:45"), 300_000);
const result = remapChapters(parseChapters("00:00 Intro\n01:15 Arrival"), timeline);
console.log(formatChapters(result.items));
```

The engine uses integer milliseconds and half-open intervals: the start is removed; the end is retained. SRT cues with no remaining duration are discarded. A cue with surviving footage on both sides of a cut stays one continuous cue in the edited video.

## Current limitations

- Processes text timestamps only; does not edit video/audio.
- Removes intervals only. Insertions, reordering, speed ramps and time-stretch are not currently supported.
- Chapters export at whole-second precision, with warnings for duplicate/short timestamps. Standard SRT uses millisecond precision. Frame-coded input is rounded to milliseconds; this is not a frame-exact media editing engine.
- Standard UTF-8 SRT only; extended cue-position settings and other subtitle formats are not supported.
- The tool cannot determine whether an entered cut matches the actual edit. Verify results against the final timeline.
- The Japanese interface translates labels and guidance; low-level input errors are currently in English.

## Roadmap

Future work will depend on actual creator feedback, not all of the following is implemented:

- Extend XML compatibility and explore EDL import.
- Extend frame-exact calculations to manually entered interval lists.
- Evaluate DaVinci Resolve timeline/marker interchange with synthetic test projects.
- Broaden subtitle format support and accessibility.

See [CONTRIBUTING.md](CONTRIBUTING.md) for how to report reproducible issues and propose changes. Use fictional chapter names and subtitle text in reports; do not upload private footage or credentials.

## License

MIT — see [LICENSE](LICENSE).
