# Hive on macOS — what it takes (2026-11-13)

A Mac installer (`.dmg`) can only be built and signed **on a Mac** (Apple's tools don't run on Windows), and Hive
first needs a port: most of what makes Hive work is Windows-specific. Effort estimate: a few focused sessions plus a Mac to test on.

## Windows-only pieces and their Mac equivalents
| Hive feature | Windows today | macOS replacement |
|---|---|---|
| Sitting on the desktop, under windows | `koffi` → user32 `SetWindowPos`, Progman/WorkerW | `BrowserWindow` with `type: 'desktop'` (Electron supports it on macOS) |
| Hide desktop icons | hide `SysListView32` | `defaults write com.apple.finder CreateDesktop false` + relaunch Finder (ask the user first) |
| Real app icons | `native/icons.ps1` (Windows shell) | `app.getFileIcon()` for files; for `.app` bundles read `Contents/Resources/*.icns` via `nativeImage` |
| Shortcuts (`.lnk`/`.url`) | `shell.readShortcutLink` / `writeShortcutLink` | Mac aliases/symlinks: store the target path directly; `.webloc` files for links |
| Every app on the PC (Add apps) | Start menu + `Get-StartApps` + Steam/Epic | `/Applications`, `~/Applications`, `/System/Applications` (`.app` bundles); Steam library paths on Mac |
| Organize: shortcut repair | rewrite `.lnk` target/args/"Start in" | Mac apps are bundles: move whole `.app`s; aliases follow moves by themselves |
| Lost-click guard, cursor feed | `GetAsyncKeyState`, `WindowFromPoint` | `screen.getCursorScreenPoint()` + Electron mouse events (macOS doesn't swallow the press the same way) |
| Other windows stay usable (holes) | DWM window rects | `CGWindowListCopyWindowInfo` via a tiny native helper (needs Screen Recording permission) |
| Start with Windows | Run key | `app.setLoginItemSettings` (works on Mac too) |
| Installer | NSIS `.exe` | `electron-builder --mac dmg`, signed + notarized with an Apple Developer ID (99 USD/year) |

## Suggested order
1. Wrap every Windows call in `platform/win.js`; add `platform/mac.js` with the same functions (stubs first).
2. Desktop layer + icons + app list on Mac. That's enough for a usable first Mac beta.
3. Organize and "holes" after that (the riskiest parts).
4. Build on a Mac: `npx electron-builder --mac dmg`. Unsigned builds work for friends via right-click → Open.
