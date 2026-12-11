# Racing-analyzer

MoTeC LD file, Windows x64

A desktop workspace for racing telemetry, lap and sector analysis, GPS/RTK tracks, synchronized video, tire temperatures, and vehicle setup.

## Download

[Download the latest Windows installer](https://github.com/Hancoding1/Racing-analyzer/releases/latest)

Open **Assets**, download `LD-Telemetry-Viewer-Setup.exe`, and run the installer. Launch **LD Telemetry Viewer** after installation. The existing installation name is retained for compatibility with saved settings. MATLAB, MoTeC i2, Python, and Node.js are not required to run the application.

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

<img width="1918" height="1030" alt="스크린샷 2026-12-11 182916" src="https://github.com/user-attachments/assets/a9c72330-4c26-4fc3-83bc-35d0504eab7e" />
<img width="1918" height="1030" alt="스크린샷 2026-12-11 182927" src="https://github.com/user-attachments/assets/2853a6ea-c7ff-4d87-8200-686f15f499e5" />
<img width="1918" height="1033" alt="스크린샷 2026-12-11 182937" src="https://github.com/user-attachments/assets/fa54aa31-f06f-4c4a-a746-14352b574169" />

## Development

See [DEVELOPMENT.md](DEVELOPMENT.md) for the source layout and build instructions.
