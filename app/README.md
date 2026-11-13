# Hive — desktop honeycomb launcher

Hive keeps app and file shortcuts in movable desktop folders. This beta build is intended for a friend’s review; it is unsigned and may show a Windows SmartScreen warning.

## Install

Run `Hive-1.0.0-beta.1-Setup.exe` and follow the per-user installer. It does not require administrator access. The setup can create Start menu and desktop shortcuts and can launch Hive when setup finishes. Starting Hive with Windows remains an optional setting inside Hive.

## First run

Hive can group existing desktop shortcuts into starter folders. It makes managed shortcut copies under `%APPDATA%\Hive\store`; the originals stay in place. The quick tour covers opening folders, moving hexagons, adding shortcuts, customization, and search. After the tour, the desktop stays fully interactive. The first time you open Settings, a separate guide explains styles and shapes. Opening Customize shows another short guide for multi-select, colour, and layout drafts. All three guides can be replayed from **Settings → Data & help**.

## Use Hive

- Click a hexagon to open a folder; click an app to launch it.
- Drag hexagons to arrange them. Drag shortcuts from File Explorer into folders. Hover over another folder while dragging to open it and place the item precisely.
- Right-click a hexagon for rename, colour, emoji, new folder, and delete with Undo.
- Use the search shortcut shown in Settings to find apps from anywhere. The key combo may differ if another app already uses the preferred shortcut.
- Open Settings from the tray icon or a hexagon menu. Pick a style or shape once to apply it; select the active card again to customize it.

## Your data

Hive stores its folder layout, app metadata, icons, logs, recovery reports, and managed shortcut copies under `%APPDATA%\Hive`. It does not move or delete the original apps or files. Layout saves keep a backup and dated snapshots. Use **Settings → Data & help** to export a JSON backup, restore one, or open the data folder. Backups contain local shortcut paths; share them only if you are comfortable disclosing those paths.

Uninstalling removes the Hive application, shortcuts, and Hive's optional startup registration while preserving `%APPDATA%\Hive`. To remove personal data, delete that folder after uninstalling.

## Beta feedback

Try the first-run tour, open Settings, apply a different style and shape, open Customize, and test app launch, right-click, drag between folders, Undo, and search. If something misbehaves, use the tray menu’s **Something went wrong: save a report** action; review the report before sharing it because it can contain folder and shortcut names.

## Developer notes

- Install the locked development dependencies: `npm ci`
- Run from source: `npm start`
- Windows installer: `npm run dist:win`
- Self-test: use an empty scratch folder with `HIVE_TEST=1` and `HIVE_DATA=<scratch-folder>`, then launch `node_modules\electron\dist\Hive.exe .`. The test writes its report and screenshots to that scratch folder.
- Electron and Electron Builder package the app; `koffi` supplies the Windows desktop-layer calls and is rebuilt for Electron during packaging.
