# Open Video Toolkit

[日本語](README.ja.md)

A small, dependency-free toolkit for fixing chapter and subtitle timestamps after removing segments from a video.

**Version 0.1.0 — initial release candidate.** The project began as a local browser tool for recalculating chapters during video editing. Its calculation engine is now shared by an offline web app and a command-line interface so that both individual creators and developers can reuse the same timeline logic.

## Features

- Recalculate chapters for YouTube descriptions after cutting video segments.
- Retiming of standard SRT subtitles, including cues that partially overlap removed segments.
- Accept overlapping, adjacent or unsorted cut ranges and merge them without double-counting.
- Preview deleted intervals, view the edited duration and spot chapter-format warnings.
- Copy or export the result as TXT or SRT.
- English and Japanese interfaces; no accounts, API keys, tracking, uploads or dependencies.
- Reusable millisecond-based JavaScript timeline engine and CLI, with automated tests.

## Quick start

Download the source archive, extract it, and open `index.html` in a modern browser. It works without an internet connection.

1. Select **Chapters** or **SRT subtitles**.
2. Paste the original text or open a local UTF-8 TXT/SRT file.
3. Enter one removed interval per line, using **original, pre-edit video timestamps**.
4. Optionally enter the original video duration to validate bounds.
5. Copy or save the recalculated content.

Use **Load example** to try it without your own files.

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

## CLI and development

Requires Node.js 20 or newer. There are no third-party runtime packages.

```sh
node src/cli.mjs chapters examples/chapters.txt --cuts examples/cuts.txt --duration 05:00
node src/cli.mjs srt examples/subtitles.srt --cuts examples/cuts.txt --duration 05:00 > subtitles-edited.srt
npm test
npm run build
```

The CLI writes content to stdout and diagnostics to stderr. Redirect stdout to a **new filename**, never to the input file. The HTML is generated from `src/index.template.html` and `src/timeline.mjs`; rebuild it after editing either source file.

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
- Chapters export at whole-second precision, with warnings for duplicate/short timestamps. SRT supports millisecond precision, not frame/timecode-specific formats.
- Standard UTF-8 SRT only; extended cue-position settings and other subtitle formats are not supported.
- The tool cannot determine whether an entered cut matches the actual edit. Verify results against the final timeline.
- The Japanese interface translates labels and guidance; low-level input errors are currently in English.

## Roadmap

Future work will depend on actual creator feedback, not all of the following is implemented:

- Import cut lists from supported editing workflows.
- Frame-rate-aware timestamps and validation.
- Evaluate DaVinci Resolve timeline/marker interchange with synthetic test projects.
- Broaden subtitle format support and accessibility.

See [CONTRIBUTING.md](CONTRIBUTING.md) for how to report reproducible issues and propose changes. Use fictional chapter names and subtitle text in reports; do not upload private footage or credentials.

## License

MIT — see [LICENSE](LICENSE).
