# Contributing

Issues and pull requests are welcome in English or Japanese. 日本語でも歓迎します。

## Reporting a problem

Please include:

- The version, browser or Node.js version, and operating system.
- A small fictional example of chapters or subtitles, cut intervals and expected output.
- The actual output and the expected output, especially at exact cut boundaries.

Do not include credentials, private transcripts, identifiable recordings, or full video files.

## Making changes

1. Work on a branch.
2. Update the pure timeline logic in `src/timeline.mjs` and add a regression test in `test/`.
3. Run `npm test`.
4. If app or core code changed, run `npm run build` and include the updated `index.html`.
5. Update documentation for any user-visible behavior changes.
6. Explain what was tested in your pull request.

Start a discussion before adding network integrations, runtime dependencies or substantial new features. Preserve offline operation by default. Use synthetic data in all examples and tests.
