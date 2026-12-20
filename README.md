# Hush

A white noise machine. Mix 40 sounds, or start from a ready-made mix for sleep, focus,
relaxing, meditating, soothing a baby or blocking out noise. Set a timer and it fades out.

A fully static, offline-capable progressive web app: no server code, no build step, no
login, and no recordings. Every sound is synthesized live, so nothing loops.

## Features

- 40 sounds in five groups: nature, noise colors, science, everyday and music. Up to eight
  play at once, each with its own volume.
- 36 ready-made mixes in six purposes, plus your own saved mixes.
- A timer for a length of time or until a clock time, with a fade-out from 10 seconds to
  15 minutes. Pausing pauses the countdown.
- Lock-screen and media-key controls.
- Light (default), Dark or System appearance.

## Files

- `index.html`, `styles.css`, `app.js`: the app.
- `catalog.js`: the sounds' names and groups, and the ready-made mixes.
- `sounds.worklet.js`: how each sound is made. It runs in an AudioWorklet.
- `player.js`: mixing, volumes, fades, the timer's fade-out and media controls.
- `sw.js`: offline cache. Bump `VERSION` whenever a cached file changes.
- `build/check.mjs`: renders every sound in Node and reports its loudness, peaks and CPU
  use. `--wav DIR` also saves them to listen to.
- `build/icons/render.sh`: renders the PNG icons with headless Chrome.

## Adding a sound

1. Add a function to `SOUNDS` in `sounds.worklet.js`.
2. Run `node build/check.mjs` and copy its `TRIM` line, which evens out the loudness.
3. Add an entry with the same id to `catalog.js`, and bump `VERSION` in `sw.js`.

## Where it lives

Published at https://mco.dev/hush/. This repo is mounted in
[mco-gh/mco.dev](https://github.com/mco-gh/mco.dev) (a Hugo site) as a git submodule
at `static/hush`, so **everything in this repo is public** at `https://mco.dev/hush/...`.

## License

Code by Marc Cohen is licensed under the [Apache License 2.0](LICENSE). If you
redistribute it or build on it, keep the [NOTICE](NOTICE) file with your copy, as the
license requires. I'd also appreciate a credit in your README and on any website or app
you make from it, such as: *Based on [Hush](https://github.com/mco-gh/hush) by Marc Cohen.*

© 2026 Marc Cohen
