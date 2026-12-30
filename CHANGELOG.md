# Changelog

## 0.3.0 — 2026-12-30

- Added restricted single-source cut-only interchange XML import (legacy xmeml and FCPXML), with automatic FPS, source duration and retained intervals.
- Added absolute frame-anchor mapping for imported timelines to prevent cumulative rounding drift.
- Added CLI `--xml`, offline XML file selection, fail-closed handling and sample XML fixtures.
- Reject unsupported entities, inconsistent durations, gaps, multiple sources, reordered clips and unsupported timeline structures.
- Expanded bilingual documentation and automated tests, including a 3,000-clip fractional-rate timeline.

## 0.2.0

- Added integer and fractional frame-rate timecode input, including 29.97/59.94 drop-frame validation.
- Added generic CSV/TSV interval import, file selection and an interactive 60 fps example.
- Added a retained-range mode to derive deleted intervals from original video duration.
- Extended the CLI and automated tests; updated the GitHub Actions dependencies to Node.js 24-based versions.
- Documented millisecond rounding, zero-origin timecodes and supported input formats.

## 0.1.0 — initial release candidate

- Offline web interface for adjusting chapter and SRT subtitle times after cuts.
- English and Japanese interface.
- Shared timeline module, zero-dependency CLI and example fixtures.
- Tests for interval merging, exact-boundary mapping, input validation and subtitle truncation.
