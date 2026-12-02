<div align="center">

<img src="docs/images/logo.png" width="112" alt="Hive logo">

# Hive

### Your desktop, organized into honeycombs.

Hive turns a cluttered desktop into a set of beautiful, movable honeycomb folders for your apps, games and files.<br>
Click a hexagon to open it, launch anything in one click, and find any app from anywhere.

[![Download for Windows](https://img.shields.io/badge/Download-Windows-F2B25C?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/bhertaus/hive-desktop/releases/download/v1.0.0-beta.3/Hive-1.0.0-beta.3-Setup.exe)
[![Download for Mac (Apple Silicon)](https://img.shields.io/badge/Mac-Apple%20Silicon-1F2430?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/bhertaus/hive-desktop/releases/download/v1.0.0-beta.3/Hive-1.0.0-beta.3-mac-arm64.dmg)
[![Download for Mac (Intel)](https://img.shields.io/badge/Mac-Intel-1F2430?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/bhertaus/hive-desktop/releases/download/v1.0.0-beta.3/Hive-1.0.0-beta.3-mac-x64.dmg)

![Version](https://img.shields.io/github/v/release/bhertaus/hive-desktop?include_prereleases&label=version&color=F2B25C)
![Platforms](https://img.shields.io/badge/platforms-Windows%2010%2F11%20%C2%B7%20macOS%2012%2B-1F2430)
![License](https://img.shields.io/badge/license-MIT-1F2430)

<br>

<img src="docs/images/styles.png" alt="Eight of Hive's 23 styles: Synthwave, Aurora, Candy, Marble, Neon, Walnut, Crystal and Spectrum">

<sub>8 of Hive's 23 built-in styles</sub>

</div>

<br>

## Why Hive

| | |
|---|---|
| 🧹 **A clean desktop in one click** | **Organize my desktop** suggests folders for everything on your desktop and sorts it as you type. Apps move together with the files they need, and every shortcut that opened them is updated and checked, so games keep working. |
| ↩️ **Nothing is ever lost** | Hive never deletes your files. **Undo last organize** puts everything back exactly where it was, and your layout is saved with backups and dated snapshots. |
| ⚡ **Every app, one click away** | Click a hexagon to open a folder, click an app to launch it. A global search shortcut finds any app from anywhere. |
| ➕ **Finds all your apps for you** | **Add apps** shows a searchable list of every app on your computer — Start menu, Microsoft Store, Steam and Epic games — with their real icons. |
| 🎨 **Make it yours** | 23 styles and 16 shapes, from glossy Candy to Synthwave and real marble and walnut textures. Change colours, emoji and names, and save your favourite looks to bring back with one click. |
| 🖱️ **Stays out of your way** | While a folder is open, your other windows stay bright and usable. Drag files from File Explorer or Finder straight into a folder. |
| 🔒 **Private by design** | Everything stays on your own computer. Hive makes no network connections, needs no account, and installs without administrator access. |

<br>

<div align="center">
<img src="docs/images/settings.png" width="820" alt="Hive Settings: choose from 23 styles and 16 shapes">
</div>

<br>

## Download

| Platform | File | Size |
|---|---|---|
| **Windows 10 / 11** (64-bit) | [`Hive-1.0.0-beta.3-Setup.exe`](https://github.com/bhertaus/hive-desktop/releases/download/v1.0.0-beta.3/Hive-1.0.0-beta.3-Setup.exe) | 120 MB |
| **macOS 12+** · Apple Silicon (M1–M4) | [`Hive-1.0.0-beta.3-mac-arm64.dmg`](https://github.com/bhertaus/hive-desktop/releases/download/v1.0.0-beta.3/Hive-1.0.0-beta.3-mac-arm64.dmg) | 110 MB |
| **macOS 12+** · Intel | [`Hive-1.0.0-beta.3-mac-x64.dmg`](https://github.com/bhertaus/hive-desktop/releases/download/v1.0.0-beta.3/Hive-1.0.0-beta.3-mac-x64.dmg) | 114 MB |

All files and their SHA-256 checksums are on the [Releases page](https://github.com/bhertaus/hive-desktop/releases).

## Install

<details open>
<summary><b>Windows</b></summary>

1. Run `Hive-1.0.0-beta.3-Setup.exe`.
2. Hive isn't code-signed yet, so Windows may show **"Windows protected your PC"**. Click **More info → Run anyway**.
3. Pick a folder if you like (no administrator access needed) and finish setup.
4. Hive opens on your desktop with a short welcome tour.

</details>

<details>
<summary><b>macOS</b></summary>

1. Not sure which file? Apple menu → **About This Mac**. "Chip: Apple M…" → Apple Silicon. "Processor: Intel" → Intel.
2. Open the `.dmg` and drag **Hive** into **Applications**.
3. Hive isn't notarized by Apple yet, so the first launch needs one extra step:
   - **macOS 15 Sequoia and newer:** open Hive, click **Done**, then go to System Settings → Privacy & Security → **Open Anyway**.
   - **macOS 14 and older:** right-click (Control-click) Hive → **Open** → **Open**.
4. You only do this once. Hive lives on your desktop and in the menu bar.

</details>

## Getting started

- **Open** a folder by clicking its hexagon. Click an app to launch it.
- **Arrange** hexagons by dragging them. Right-click one to rename it, change its colour or emoji, or delete it (with Undo).
- **Organize** your desktop from Settings → Folders → **Organize my desktop**.
- **Search** with the shortcut shown in Settings (on Mac: <kbd>⌃</kbd> <kbd>⌥</kbd> <kbd>Space</kbd>).
- **Restyle** from Settings → Appearance. Click a style once to apply it, click it again to customize it.

## Your data

| | Windows | macOS |
|---|---|---|
| Layout, icons, logs & backups | `%APPDATA%\Hive` | `~/Library/Application Support/Hive` |
| Files moved by Organize | `Documents\Hive` | `Documents/Hive` |

Hive only moves desktop files when you press **Organize my desktop**, and it never deletes anything. Uninstalling keeps your layout; delete the folder above if you want it gone too. If you used Organize, press **Undo last organize** first to put your files back on the desktop.

## Build from source

Requires [Node.js](https://nodejs.org) 22+.

```bash
git clone https://github.com/bhertaus/hive-desktop.git
cd hive-desktop/app
npm ci
npm start            # run Hive from source
npm run dist:win     # build the Windows installer
npm run dist:mac     # build the macOS .dmg files (on a Mac)
```

Built with [Electron](https://www.electronjs.org) and [koffi](https://koffi.dev).

## Feedback

Found a bug or have an idea? [Open an issue](https://github.com/bhertaus/hive-desktop/issues). The tray menu's **Something went wrong: save a report** creates a report you can attach — look it over first, since it can include folder names and shortcut paths.

## License

[MIT](LICENSE)
