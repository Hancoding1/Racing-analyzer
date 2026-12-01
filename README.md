# Racing-analyzer

**MoTeC LD ver. | Windows x64**

A desktop workspace for racing telemetry, lap and sector analysis, GPS/RTK tracks, synchronized video, tire temperatures, and vehicle setup.

## Download

[Download the latest Windows installer](https://github.com/Hancoding1/Racing-analyzer/releases/latest)

Open **Assets**, download `LD-Telemetry-Viewer-Setup-0.40.8.exe`, and run the installer. Launch **LD Telemetry Viewer** after installation. The existing installation name is retained for compatibility with saved settings. MATLAB, MoTeC i2, Python, and Node.js are not required to run the application.

## Features

- Lap and sector selection with time and course-distance comparisons
- Multi-channel overlays, XY plots, and G-G diagrams
- GPS/RTK track review and synchronized video comparison
- Tire sensor visualization and configurable percentile bands
- Session conditions and vehicle setup records
- Detachable windows and reusable workspaces

## Getting started

1. Add your LD files.
2. Expand a session and select the laps to review.
3. Add channels and choose a time, distance, or XY axis.
4. Select a course section to review a corner or sequence.
5. Enter session conditions and vehicle setup beside the file name.
6. Open the tire or video view as needed.

Video and RTK views require matching files and valid synchronization information. Video mappings may need to be relinked on another computer.

## Updating

Close the application before installing an update. Keep your LD files and their `.analysis.json` files. Use the same Windows account to retain local settings. Changed file paths or drive letters may require relinking. Back up important analysis records before updating.

## Development

See [DEVELOPMENT.md](DEVELOPMENT.md) for the source layout and build instructions.
