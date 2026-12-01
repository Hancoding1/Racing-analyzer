# Development

Install Node.js with npm. Internet access is needed for the initial dependency installation. Build Windows installers on Windows x64.

```text
npm install
npm test
npm start
npm run dist
```

Installers are written to `release/`. Windows helpers: `dev.cmd`, `test.cmd`, and `build-installer.cmd`.

## Source layout

- `src/app.js`: application state and view coordination
- `src/index.html`, `src/styles.css`: layout and appearance
- `src/features/`: parsing, analysis, plots, maps, tires, and video
- `electron/`: desktop windows and local file integration
- `tests/`: automated tests
- `scripts/`: development and browser build tools
- `build/`: installer resources

Run `node scripts/build-browser.cjs <output.html>` for the standalone browser build. Keep its module list in dependency order.

Preserve native sensor units, sample rates, and missing-data gaps. Interpolation does not increase sensor resolution. Keep application identifiers stable when updating installations that must retain settings. Use isolated profiles for persistence tests. Update the map image, coordinate bounds, and bundled map module together, preserving attribution.
