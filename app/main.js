// Hive — main process. A transparent, click-through window on the primary monitor that lives on the
// desktop layer: above the wallpaper (Wallpaper Engine keeps running untouched), below every normal window.
const { app, BrowserWindow, screen, ipcMain, shell, dialog, Tray, Menu, nativeImage, globalShortcut } = require('electron');
const path = require('path'), fs = require('fs'), crypto = require('crypto');
const { categorize } = require('./shared/categorize');

const DATA_DIR = process.env.HIVE_DATA || path.join(app.getPath('appData'), 'Hive');
app.setPath('userData', path.join(DATA_DIR, 'electron'));
const DATA_FILE = path.join(DATA_DIR, 'hive.json'), ICON_DIR = path.join(DATA_DIR, 'icons');
fs.mkdirSync(ICON_DIR, { recursive: true });
// Keep diagnostics in Hive's own log file. Writing to inherited stdout can throw EPIPE
// after the launcher closes its pipe, which must never take down the main process.
const STARTED = Date.now();
const log = (...a) => {
  const line = `[${new Date().toISOString()}] ${a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ')}\n`;
  try { fs.appendFileSync(path.join(DATA_DIR, 'hive.log'), line); } catch (e) {}
};
// Everything Windows- or Mac-only lives in platform/win.js and platform/mac.js (same functions on both)
const MAC = process.platform === 'darwin';
const P = require(MAC ? './platform/mac' : './platform/win')({ app, shell, screen, fs, path, log, DATA_DIR });

// Single instance, with a guard against a frozen copy holding the lock. The page sends 'alive' every 5 s and
// main touches HEARTBEAT, so a fresh file proves both are working. If the lock is taken but the heartbeat is
// stale (20 s+), the old copy is frozen: end only older Hive.exe processes from this same exe, then take over.
// The file is removed on a clean quit, so a stale file at start-up means a frozen (or crashed) copy; it is
// checked before asking for the lock, because asking a frozen copy for the lock itself hangs for ~20 s.
const HEARTBEAT = path.join(DATA_DIR, 'heartbeat');
const beat = () => { try { const t = new Date(); try { fs.utimesSync(HEARTBEAT, t, t); } catch (e) { fs.writeFileSync(HEARTBEAT, ''); } } catch (e) {} };
const beatAge = () => { try { return Date.now() - fs.statSync(HEARTBEAT).mtimeMs; } catch (e) { return Infinity; } };
function endFrozenCopy(why) {
  log(why, '- ending frozen copy');
  try {
    const out = P.endFrozenCopy();
    log('ended frozen processes', out || 'none');
  } catch (e) { log('ending frozen copy failed', e.message); }
}
{ const age = beatAge(); if (age !== Infinity && age >= 20000) endFrozenCopy('heartbeat stale ' + Math.round(age / 1000) + 's at start-up'); }
if (!app.requestSingleInstanceLock()) {
  const age = beatAge();
  if (age < 20000) { app.quit(); return; } // healthy copy: it gets 'second-instance' and opens Settings
  endFrozenCopy('lock held, heartbeat ' + (age === Infinity ? 'missing' : 'stale'));
  if (!app.requestSingleInstanceLock()) { log('lock still held - giving up'); app.quit(); return; }
  log('took over from frozen copy');
}
beat();
ipcMain.on('alive', beat);
app.on('will-quit', () => { try { fs.unlinkSync(HEARTBEAT); } catch (e) {} });

// ---------- desktop layer (platform layer: user32 on Windows, window level on macOS) ----------
const W32 = P.W32 || null, hwndOf = P.hwndOf, shellNotify = (...a) => P.shellNotify(...a), pinToDesktop = P.pinToDesktop, sendToBottom = P.sendToBottom;

// ---------- data ----------
// Your folders, names and apps live in hive.json. Safety nets: every save keeps the previous file as hive.backup.json,
// one dated copy per day goes to snapshots\ (last 30 kept), a broken file is never overwritten (copied aside first and
// the backup or newest snapshot is used instead), and a save that has no folder list is refused.
const SNAP_DIR = path.join(DATA_DIR, 'snapshots');
const valid = s => s && typeof s === 'object' && Array.isArray(s.folders) && s.folders.every(f => f && typeof f.name === 'string' && Array.isArray(f.items));
const readJson = f => { try { const s = JSON.parse(fs.readFileSync(f, 'utf8')); return valid(s) ? s : null; } catch (e) { return null; } };
function load() {
  if (!fs.existsSync(DATA_FILE)) return null;
  const s = readJson(DATA_FILE); if (s) return s;
  try { fs.copyFileSync(DATA_FILE, path.join(DATA_DIR, `hive.broken-${Date.now()}.json`)); } catch (e) {}
  const snaps = fs.existsSync(SNAP_DIR) ? fs.readdirSync(SNAP_DIR).filter(f => f.endsWith('.json')).sort().reverse().map(f => path.join(SNAP_DIR, f)) : [];
  for (const f of [path.join(DATA_DIR, 'hive.backup.json'), ...snaps]) { const b = readJson(f); if (b) { log('data unreadable, restored from', f); return b; } }
  log('data unreadable and no usable backup; starting fresh (broken file kept)'); return null;
}
function save(state) {
  if (!valid(state)) { log('refused a save without a proper folder list'); return; }
  const tmp = DATA_FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(state, null, 1));
  if (readJson(DATA_FILE)) {
    fs.copyFileSync(DATA_FILE, path.join(DATA_DIR, 'hive.backup.json'));
    try { fs.mkdirSync(SNAP_DIR, { recursive: true }); const day = path.join(SNAP_DIR, `hive-${new Date().toISOString().slice(0, 10)}.json`);
      if (!fs.existsSync(day)) { fs.copyFileSync(DATA_FILE, day); fs.readdirSync(SNAP_DIR).filter(f => /^hive-\d{4}-\d\d-\d\d\.json$/.test(f)).sort().slice(0, -30).forEach(f => fs.unlinkSync(path.join(SNAP_DIR, f))); }
    } catch (e) { log('snapshot failed', e.message); }
  }
  fs.renameSync(tmp, DATA_FILE);
}

// ---------- real icons (Windows shell, 256 px, cached) ----------
const iconFile = p => path.join(ICON_DIR, crypto.createHash('md5').update(p.toLowerCase() + '|256', 'utf8').digest('hex').slice(0, 16).toUpperCase() + '.png');
const iconUrl = f => P.fileUrl(f) + '?v=' + Math.round(fs.statSync(f).mtimeMs);
const WEEK = 7 * 864e5;
async function icons(paths) {
  const out = {}, need = [];
  for (const p0 of paths) { const p = P.iconKey(p0), f = iconFile(p);
    if (fs.existsSync(f) && Date.now() - fs.statSync(f).mtimeMs < WEEK) out[p0] = iconUrl(f); else need.push([p0, p]); }
  if (need.length) { const got = await P.extractIcons(need, ICON_DIR, iconFile); for (const [orig, f] of Object.entries(got)) out[orig] = iconUrl(f); }
  return out;
}

// ---------- items ----------
function describe(paths) { return paths.map(p => P.describeOne(p)); }
// Dragging something off the desktop into Hive moves it here, so the desktop copy disappears; removing it from Hive moves it back.
const STORE = path.join(DATA_DIR, 'desktop-items');
const desktops = () => (process.env.HIVE_TEST ? [path.join(DATA_DIR, 'test-desktop')] : P.desktopDirs()).map(d => path.resolve(d).toLowerCase()); // tests never touch the real desktop
function freeName(dir, name) { const ext = path.extname(name), base = name.slice(0, name.length - ext.length); let p = path.join(dir, name);
  for (let i = 2; fs.existsSync(p); i++) p = path.join(dir, `${base} (${i})${ext}`); return p; }
function moveTo(p, dir) { try { fs.mkdirSync(dir, { recursive: true }); const dest = freeName(dir, path.basename(p)); fs.renameSync(p, dest); return dest; } catch (e) { log('move failed', p, e.message); return p; } }
const underDesktop = p => { const r = path.resolve(p).toLowerCase(); return desktops().some(d => r.startsWith(d + path.sep)); }; // desktop or any folder on it
// Hive keeps its OWN COPY of every desktop shortcut (.lnk/.url) you add, in <data>\desktop-items, so you can tidy or
// delete your desktop and Hive keeps working (2026-11-12: the owner deleted the desktop icons and every Hive app broke).
// The original is never moved or deleted; other files (documents, folders) are opened where they are.
const inStore = p => path.dirname(path.resolve(p)).toLowerCase() === path.resolve(STORE).toLowerCase();
function adopt(paths) {
  return paths.map(p => { try { if (P.isShortcut(p) && underDesktop(p) && !inStore(p) && (() => { try { fs.lstatSync(p); return true; } catch (e) { return false; } })()) { fs.mkdirSync(STORE, { recursive: true });
    const dest = freeName(STORE, path.basename(p)); P.copyShortcut(p, dest); return dest; } } catch (e) { log('copy failed', p, e.message); } return p; });
}
const VIRT = /^(?![a-z]:[\\/])[a-z][a-z0-9+.-]*:/i; // a web link or a Windows app id (shell:AppsFolder\...), not a file
// An item whose file was moved (e.g. into a folder on the desktop) is found again by its file name.
function heal(paths) {
  if (paths.every(p => VIRT.test(p) || fs.existsSync(p))) return paths;
  const idx = new Map(), walk = (d, depth) => { let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const e of es) { const f = path.join(d, e.name); if (!idx.has(e.name.toLowerCase())) idx.set(e.name.toLowerCase(), f); if (e.isDirectory() && depth > 0) walk(f, depth - 1); } };
  walk(STORE, 0); P.desktopDirs().forEach(d => walk(d, 3));
  return paths.map(p => VIRT.test(p) || fs.existsSync(p) ? p : (idx.get(path.basename(p).toLowerCase()) || p));
}
ipcMain.handle('heal', (e, paths) => heal(paths));
function release(p) { return p; } // removing an app from Hive never puts anything on your desktop; Hive's copy just stays in its own folder
ipcMain.handle('adopt', (e, paths) => adopt(paths));
ipcMain.handle('release', (e, paths) => paths.map(release));
// Import + tidy lives in organize.js (preview, run, undo; every move recorded and every shortcut re-checked)
const { RULES, colorFor } = require('./shared/categorize');
const organizer = require('./organize')({ app, shell, fs, path, crypto, log, DATA_DIR, STORE, describe, freeName, shellNotify, categorize, RULES, colorFor, P });
async function importDesktop(opts = {}) { return organizer.run(opts.known || [], { organize: !!opts.organize, starters: !!opts.starters, only: Array.isArray(opts.only) ? opts.only : null, assign: opts.assign && typeof opts.assign === 'object' ? opts.assign : null }, icons); }
// the page knows what is already in Hive; Settings asks main, main asks the page
async function knownItems() { try { const raw = await win.webContents.executeJavaScript('window.HiveUI && HiveUI.state ? JSON.stringify(HiveUI.state.folders.flatMap(f => f.items.map(i => ({ id: i.id, name: i.name, path: i.path, target: i.target })))) : "[]"', true); return JSON.parse(raw); } catch (e) { return []; } }
async function launch(p) {
  if (P.isVirtual(p)) { P.launchVirtual(p); log('launched', p); return true; } // Store and Windows apps
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(p) && !fs.existsSync(p)) { log('launch: missing', p); return false; }
  const err = /^[a-z][a-z0-9+.-]*:\/\//i.test(p) && !/^file:/i.test(p) ? (await shell.openExternal(p), '') : await shell.openPath(p);
  if (err) log('launch failed', p, err); else log('launched', p);
  return !err;
}

// ---------- window ----------
let win = null, tray = null, quitting = false; app.on('before-quit', () => { quitting = true; });
function primaryBounds() { return screen.getPrimaryDisplay().workArea; }
function createWindow() {
  const b = primaryBounds();
  win = new BrowserWindow({
    ...b, transparent: true, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, hasShadow: false, focusable: false, show: false, backgroundColor: '#00000000', title: 'Hive', ...P.windowOptions,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false },
  });
  win.setIgnoreMouseEvents(true);
  win.on('close', e => { if (!quitting) e.preventDefault(); }); // Cmd+W / Alt+F4 must not destroy the hexagon layer
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => { win.showInactive(); pinToDesktop(win); log('shown', b, 'scale', screen.getPrimaryDisplay().scaleFactor); });
  win.webContents.on('console-message', (e) => { const m = e.message || ''; if (/error|\[test\]/i.test(m) || e.level === 'error') log('renderer:', m); });
  win.webContents.on('render-process-gone', (e, d) => { log('renderer crashed', d.reason); setTimeout(() => { if (!win.isDestroyed()) win.reload(); }, 1000); });
  let hungTimer = null; // a page stuck for 6 s+ is crashed on purpose; the handler above then reloads it
  win.on('unresponsive', () => { log('page unresponsive'); clearTimeout(hungTimer); hungTimer = setTimeout(() => { if (!win.isDestroyed()) { log('page still hung - restarting it'); win.webContents.forcefullyCrashRenderer(); } }, 6000); });
  win.on('responsive', () => { if (hungTimer) { clearTimeout(hungTimer); hungTimer = null; log('page responsive again'); } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  const fit = () => { if (win && !win.isDestroyed()) win.setBounds(primaryBounds()); };
  screen.on('display-metrics-changed', fit); screen.on('display-added', fit); screen.on('display-removed', fit);
}

// Optional (Settings, off by default): hide Windows' own desktop icons while Hive runs. Only the icon layer is hidden;
// no file or Windows setting changes, and the icons come back when Hive quits or the option is turned off.
const desktopIcons = hide => P.desktopIcons(hide), iconsHiddenNow = () => P.iconsHidden();
app.on('will-quit', () => { if (!MAC && iconsHiddenNow()) desktopIcons(false); }); // macOS: Finder's own switch stays as you set it
// ---------- peek: Ctrl+Alt+Space brings Hive above every window with a search box; Esc or a click outside sends it back ----------
const HOTKEYS = ['Control+Alt+Space', 'Alt+Shift+Space', 'Control+Alt+H', 'Control+Shift+Space']; let hotkey = ''; // first one no other app has taken
function peek() { if (!win || win.isDestroyed()) return; peekingMain = true; if (MAC) app.focus({ steal: true }); win.setAlwaysOnTop(true, 'pop-up-menu'); win.setFocusable(true); win.focus(); wantInteractive = true; applyMouse(); win.webContents.send('command', 'peek'); }
ipcMain.on('peekEnd', () => { if (!win || win.isDestroyed()) return; peekingMain = false; if (!holeTimer) { win.setAlwaysOnTop(false); P.afterFloat(win); } win.blur(); win.setFocusable(false); sendToBottom(win); applyMouse(); setTimeout(applyMouse, 120); });
app.whenReady().then(() => { for (const k of HOTKEYS) { try { if (globalShortcut.register(k, peek)) { hotkey = k; break; } } catch (e) {} } log('hotkey', hotkey || 'none free'); });
ipcMain.handle('hotkey', () => P.hotkeyLabel(hotkey));
ipcMain.handle('platform', () => ({ id: P.id, labels: P.labels }));
app.on('will-quit', () => { try { globalShortcut.unregisterAll(); } catch (e) {} });

// ---------- colours from the current wallpaper (Wallpaper Engine's preview image, else the Windows wallpaper) ----------
ipcMain.handle('wallpaperColors', async () => {
  try {
    const wf = await P.wallpaperFile(), img = wf ? nativeImage.createFromPath(wf) : nativeImage.createEmpty(); if (img.isEmpty()) return [];
    const bm = img.resize({ width: 64 }).toBitmap(), bins = new Map(); // BGRA
    for (let i = 0; i < bm.length; i += 4) {
      const b = bm[i], g = bm[i + 1], r = bm[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 510, d = (mx - mn) / 255;
      if (d < .12 || l < .08 || l > .92) continue;
      const hh = ((mx === r ? ((g - b) / (mx - mn)) % 6 : mx === g ? (b - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4) * 60 + 360) % 360, k = Math.round(hh / 24) % 15;
      const e = bins.get(k) || { n: 0, r: 0, g: 0, b: 0 }; e.n += d; e.r += r * d; e.g += g * d; e.b += b * d; bins.set(k, e);
    }
    return [...bins.values()].sort((a, c) => c.n - a.n).slice(0, 8).map(e => '#' + [e.r, e.g, e.b].map(v => Math.round(v / e.n).toString(16).padStart(2, '0')).join(''));
  } catch (e) { log('wallpaper colours failed', e.message); return []; }
});

// ---------- start with Windows (Settings, off by default; never touched by test runs) ----------
let loginOn;
function startWithWindows(on) {
  if (process.env.HIVE_DATA || process.env.HIVE_TEST) return; on = !!on;
  if (MAC) { try { if (loginOn === undefined) loginOn = app.getLoginItemSettings().openAtLogin; if (loginOn !== on) { app.setLoginItemSettings({ openAtLogin: on }); loginOn = on; log('open at login', on); } } catch (e) { log('login item failed', e.message); } return; }
  try { const o = { path: process.execPath, args: [app.getAppPath()], name: 'Hive' }; // shows as "Hive" in Task Manager's Startup apps
    const old = { path: process.execPath, args: [app.getAppPath()] }; // entry made before it had a name ("electron.app.Electron")
    if (app.getLoginItemSettings(old).openAtLogin) { app.setLoginItemSettings({ ...old, openAtLogin: false }); loginOn = undefined; }
    if (loginOn === undefined) loginOn = app.getLoginItemSettings(o).openAtLogin;
    if (loginOn !== on) { app.setLoginItemSettings({ ...o, openAtLogin: on }); loginOn = on; log('start with Windows', on); } } catch (e) { log('login item failed', e.message); }
}
ipcMain.handle('load', () => { const st = load(); try { desktopIcons(st && st.settings && st.settings.hideDesktopIcons); startWithWindows(st && st.settings && st.settings.startWithWindows); } catch (e) {} return st; });
ipcMain.on('save', (e, s) => { let ok = true; try { save(s); if (!!(s.settings && s.settings.hideDesktopIcons) !== iconsHiddenNow()) desktopIcons(s.settings.hideDesktopIcons); startWithWindows(s.settings && s.settings.startWithWindows); } catch (err) { ok = false; log('save failed', err.message); } if (settingsWin && !settingsWin.isDestroyed()) { settingsWin.webContents.send('state', s); settingsWin.webContents.send('saveStatus', ok); } });
ipcMain.on('settings:command', (e, c, a) => { if (win) win.webContents.send('command', c, a); });
ipcMain.on('editorDraftResult', (e, result) => { if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send('editorDraftResult', result); });
ipcMain.handle('openDataFolder', () => shell.openPath(DATA_DIR));
ipcMain.handle('exportData', async () => {
  let state = load();
  try { const raw = await win.webContents.executeJavaScript('window.HiveUI && HiveUI.state ? JSON.stringify(HiveUI.state) : null', true); const live = raw && JSON.parse(raw); if (valid(live)) { state = live; save(live); } } catch (e) { log('backup snapshot failed', e.message); }
  if (!state) return false;
  const day = new Date().toISOString().slice(0, 10);
  const result = await dialog.showSaveDialog(settingsWin || win, { title: 'Export Hive backup', defaultPath: `Hive-backup-${day}.json`, filters: [{ name: 'Hive backup', extensions: ['json'] }] });
  if (result.canceled || !result.filePath) return false;
  try { fs.writeFileSync(result.filePath, JSON.stringify(state, null, 1)); log('backup exported'); return true; }
  catch (e) { log('backup export failed', e.message); await dialog.showMessageBox(settingsWin || win, { type: 'error', title: 'Backup could not be exported', message: 'Hive could not write the selected file.', detail: e.message }); return 'failed'; }
});
ipcMain.handle('restoreData', async () => {
  const pick = await dialog.showOpenDialog(settingsWin || win, { title: 'Choose a Hive backup', properties: ['openFile'], filters: [{ name: 'Hive backup', extensions: ['json'] }] });
  if (pick.canceled || !pick.filePaths[0]) return false;
  let incoming; try { incoming = JSON.parse(fs.readFileSync(pick.filePaths[0], 'utf8')); } catch (e) {
    await dialog.showMessageBox(settingsWin || win, { type: 'error', title: 'Backup could not be read', message: 'This file is not valid JSON.' }); return false;
  }
  if (!valid(incoming)) { await dialog.showMessageBox(settingsWin || win, { type: 'error', title: 'Not a Hive backup', message: 'The selected file does not contain a valid Hive folder layout.' }); return false; }
  const answer = await dialog.showMessageBox(settingsWin || win, { type: 'warning', title: 'Restore Hive backup?', message: 'This will replace your current folders and settings.', detail: 'Hive will keep a backup of the current layout before restoring. Apps and files themselves will not be moved.', buttons: ['Restore backup', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true });
  if (answer.response !== 0) return false;
  try { save(incoming); if (win && !win.isDestroyed()) win.webContents.send('command', 'reload'); return true; }
  catch (e) { log('backup restore failed', e.message); await dialog.showMessageBox(settingsWin || win, { type: 'error', title: 'Backup could not be restored', message: 'Hive kept the current layout.', detail: e.message }); return false; }
});
ipcMain.on('openSettings', () => openSettings());
ipcMain.on('quit', () => app.quit());
ipcMain.handle('icons', (e, paths) => icons(paths));
ipcMain.handle('describe', (e, paths) => describe(paths));
ipcMain.handle('launch', (e, p) => launch(p));
ipcMain.on('reveal', (e, p) => shell.showItemInFolder(p));
// drag an icon out of a folder: Windows gets a fresh shortcut from Hive's own temp folder, never the original file,
// so a drop can't move or overwrite anything real (and dropping on the desktop is never "same source").
const DRAG_DIR = path.join(DATA_DIR, 'drag');
// Hive's window is over the desktop during a drag-out, so a drop on empty desktop comes to Hive; it then puts the same
// shortcut on the desktop itself (a new file only; never replaces one). Test runs use a scratch folder instead.
let lastDragFile = null;
const desktopDir = () => process.env.HIVE_TEST || process.env.HIVE_DATA ? path.join(DATA_DIR, 'test-desktop') : app.getPath('desktop');
ipcMain.handle('dropToDesktop', () => {
  try { if (!lastDragFile || !fs.existsSync(lastDragFile)) return { ok: false };
    const dir = desktopDir(); fs.mkdirSync(dir, { recursive: true }); const dest = path.join(dir, path.basename(lastDragFile));
    if (fs.existsSync(dest)) return { ok: true, existed: true, path: dest }; // the same shortcut is already there: nothing to add
    organizer.ignoreOnce(dest); P.copyShortcut(lastDragFile, dest); shellNotify(0x2 /* SHCNE_CREATE */, dest); log('drag-out: shortcut put on the desktop', dest); return { ok: true, path: dest };
  } catch (e) { log('desktop drop failed', e.message); return { ok: false }; }
});
ipcMain.handle('undoDesktopDrop', (e, p) => { // only ever the shortcut Hive itself just made
  try { if (p && path.dirname(p) === desktopDir() && Date.now() - fs.lstatSync(p).birthtimeMs < 120000) { fs.unlinkSync(p); shellNotify(0x4 /* SHCNE_DELETE */, p); log('drag-out undone', p); } } catch (err) {} });
try { fs.rmSync(DRAG_DIR, { recursive: true, force: true }); } catch (e) {} // only Hive's own temp shortcuts
ipcMain.handle('dragOut', async (e, p, name, dryRun, iconUrl) => { // dryRun (self-test): make the shortcut, skip the real drag
  try {
    const isUrl = /^[a-z][a-z0-9+.-]*:\/\//i.test(p || ''), isApp = P.isVirtual(p); if (!p || (!isUrl && !isApp && !fs.existsSync(p))) return false;
    const dir = path.join(DRAG_DIR, String(Date.now())); fs.mkdirSync(dir, { recursive: true });
    const base = String(name || path.basename(p, path.extname(p))).replace(/[\\/:*?"<>|]/g, '_').slice(0, 80) || 'Shortcut';
    lastDragFile = null; const started = Date.now(); const f = P.makeDragFile(dir, p, base);
    lastDragFile = f;
    if (dryRun || process.env.HIVE_DRYDRAG) return true; // tests never start a real Windows drag (it would follow the owner's mouse)
    let img = null; try { const ip = iconUrl && /^file:/i.test(iconUrl) ? P.fromFileUrl(iconUrl) : ''; // the item's own 256 px icon, shown at 72 px
      if (ip && fs.existsSync(ip)) { const n = nativeImage.createFromPath(ip); if (!n.isEmpty()) img = n.resize({ width: 72, height: 72, quality: 'best' }); } } catch (err) {}
    if (!img) img = await app.getFileIcon(isUrl || isApp ? f : p, { size: 'large' });
    rec('drag-out start', path.basename(f)); e.sender.startDrag({ file: f, icon: img }); rec('drag-out startDrag returned');
    // tell the page only once the mouse button is up, so it never gets stuck thinking a drag is still going
    for (let i = 0; i < 1200 && (P.mouseButtons() & 1); i++) await new Promise(r => setTimeout(r, 50));
    rec('drag-out finished (button up)'); const c = screen.getCursorScreenPoint(), wb = win.getBounds();
    // Over the empty desktop Windows itself takes the drop (so the icon lands exactly where it was let go); find that new file
    let landed = null; const stem = path.basename(f, path.extname(f)).toLowerCase();
    await new Promise(r => setTimeout(r, 400)); // Explorer writes the file just after the drop
    for (const d of [desktopDir()]) { try { for (const n of fs.readdirSync(d)) { const p = path.join(d, n);
      if (n.toLowerCase().startsWith(stem) && path.extname(n).toLowerCase() === path.extname(f).toLowerCase() && fs.lstatSync(p).birthtimeMs >= started - 500) { landed = p; break; } } } catch (err) {} }
    if (landed) { organizer.ignoreOnce(landed); rec('drag-out landed on the desktop', path.basename(landed)); log('drag-out: the system put it on the desktop', landed); }
    try { e.sender.sendInputEvent({ type: 'mouseUp', x: c.x - wb.x, y: c.y - wb.y, button: 'left', clickCount: 1 }); } catch (err) {} // Windows' drag swallows the release; tell the page
    return landed ? { desktop: landed } : true;
  } catch (err) { log('drag out failed', err.message); return false; }
});
ipcMain.handle('importDesktop', (e, opts) => importDesktop(opts || {}));
ipcMain.handle('importPreview', async () => organizer.preview(await knownItems()));
ipcMain.handle('undoImport', () => organizer.undo());
ipcMain.handle('canUndoImport', () => organizer.canUndo());
ipcMain.handle('openHiveFiles', () => { const d = organizer.filesRoot(); fs.mkdirSync(d, { recursive: true }); return shell.openPath(d); });
ipcMain.on('importReport', (e, r) => { if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send('importReport', r); });
// ---------- every app on this PC, for "Add apps": Start menu shortcuts (real files), Windows/Store apps, Steam and Epic games ----------
let appsCache = null, appsAt = 0;
const JUNK_APP = /uninstall|\bhelp\b|readme|read me|documentation|manual|release notes|website|license|changelog|what.?s new|on the web|^about\b|\bsetup\b|repair|troubleshoot|debug(ger)? ?(tool|console)?$|feedback hub/i;
async function listApps() {
  if (appsCache && Date.now() - appsAt < 120000) return appsCache;
  const out = [], seen = new Set(), add = a => { const k = a.name.toLowerCase().replace(/\s+/g, ' ').trim(); if (!a.name || seen.has(k) || (MAC ? /uninstall/i : JUNK_APP).test(a.name)) return; seen.add(k); out.push(a); };
  const TEST = !!(process.env.HIVE_TEST || process.env.HIVE_DATA) && !process.env.HIVE_REAL_APPS; // reading the real list is read-only, so a test may ask for it
  await P.collectApps(add, describe, TEST);
  out.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  appsCache = out; appsAt = Date.now(); log('apps listed', out.length); return out;
}
ipcMain.handle('listApps', (e, fresh) => { if (fresh) appsCache = null; return listApps(); });
ipcMain.handle('pickFiles', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Add to Hive', defaultPath: MAC ? '/Applications' : app.getPath('desktop'), properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Apps, games and files', extensions: ['*'] }] });
  return r.canceled ? [] : r.filePaths;
});
// Click-through is owned here. Windows can silently reset it when the window's focus style changes,
// which left hexagons dead until restart; so remember what the page wants and re-apply it after every change.
let wantInteractive = false;
// No event forwarding: a 1000 Hz mouse woke Hive up to 1000x a second; the 50 ms cursor poll replaces it.
function applyMouse() { if (win && !win.isDestroyed()) win.setIgnoreMouseEvents(!wantInteractive); }
ipcMain.on('setInteractive', (e, on) => { if (wantInteractive !== !!on) rec('catching clicks', !!on); wantInteractive = !!on; applyMouse(); });
// Watch the cursor ourselves (20x a second, only reports when it moves over Hive's screen) instead of relying on
// forwarded mouse events, which stop arriving if click-through gets out of sync.
// ---------- input recorder + lost-click guard ----------
// Hive keeps the last minute or so of mouse input and its own state in memory (written to disk only in a problem report).
// If you press a mouse button on Hive and the page never receives it, Hive saves a report to <data>\reports, resets the
// page's mouse state, and reloads the page if a second click is lost within 30 s (everything is saved, so nothing is lost).
const REPORT_DIR = path.join(DATA_DIR, 'reports');
const ring = []; const rec = (...a) => { ring.push([Date.now(), a.join(' ')]); if (ring.length > 400) ring.shift(); };
let lastPt = '', lastBtn = 0, pendingPress = null, lastLost = 0, pageSaw = 0, lastReplayLog = 0;
ipcMain.on('pd', () => { pageSaw = Date.now(); pendingPress = null; });
// Windows sometimes swallows the press on Hive (Hive never takes keyboard focus, and after you've used another window
// the press that would "activate" it is eaten; only the release arrives). Found in problem reports, 2026-11-12.
// So: a left press on Hive that the page hasn't seen within 0.12 s is replayed into the page; if even that doesn't
// arrive, fall back to resetting / reloading the page.
function checkPress() {
  const pp = pendingPress; if (!pp || !win || win.isDestroyed()) return; const now = Date.now();
  if (!pp.replayed && now - pp.t > 120) {
    pp.replayed = now; const held = (P.mouseButtons() & 1) !== 0;
    rec('replayed a press the system swallowed', pp.x + ',' + pp.y, held ? '(button still down)' : '(button already released)');
    if (now - lastReplayLog > 60000) { lastReplayLog = now; log('input guard: the system swallowed a click on Hive; replayed it'); }
    try { win.webContents.sendInputEvent({ type: 'mouseDown', x: pp.x, y: pp.y, button: 'left', clickCount: 1 });
      if (!held) win.webContents.sendInputEvent({ type: 'mouseUp', x: pp.x, y: pp.y, button: 'left', clickCount: 1 }); } catch (e) {}
  } else if (pp.replayed && now - pp.replayed > 600) { pendingPress = null; clickLost({ x: pp.x + win.getBounds().x, y: pp.y + win.getBounds().y }); }
}
const simulateSwallowedPress = (x, y) => { pendingPress = { t: Date.now() - 130, x, y }; }; // self-test only
const hiveUnder = p => P.hiveUnder(p, win);
async function saveReport(reason) {
  let page;
  try { page = await Promise.race([win.webContents.executeJavaScript('window.HiveUI && HiveUI.report ? HiveUI.report() : "no report function"', true),
    new Promise(r => setTimeout(() => r('the page did not answer within 1.5 s (it may be frozen)'), 1500))]); } catch (e) { page = 'page error: ' + e.message; }
  const now = Date.now(), ago = t => ((t - now) / 1000).toFixed(2).padStart(7) + 's';
  const txt = [`Hive problem report, ${new Date(now).toString()}`, `Reason: ${reason}`,
    `Window: catching clicks=${wantInteractive} focusable=${win.isFocusable()} visible=${win.isVisible()} on top=${win.isAlwaysOnTop()}`, '',
    '--- what the system saw (mouse buttons: 1 = left, 2 = right; click-through changes; drags) ---', ...ring.map(([t, m]) => `${ago(t)}  ${m}`), '',
    '--- what the Hive page saw ---', typeof page === 'string' ? page : [JSON.stringify(page.state, null, 1), ...page.tape.map(([t, m]) => `${ago(t)}  ${m}`)].join('\r\n')].join('\r\n');
  try { fs.mkdirSync(REPORT_DIR, { recursive: true }); const f = path.join(REPORT_DIR, `problem-${new Date(now).toISOString().replace(/[:.]/g, '-')}.txt`); fs.writeFileSync(f, txt);
    const old = fs.readdirSync(REPORT_DIR).filter(n => /^problem-/.test(n)).sort(); old.slice(0, Math.max(0, old.length - 20)).forEach(n => fs.unlinkSync(path.join(REPORT_DIR, n)));
    log('problem report saved:', f); return f; } catch (e) { log('report failed', e.message); }
}
async function clickLost(p) {
  const now = Date.now(), again = now - lastLost < 30000; lastLost = now;
  log('input guard: a click on Hive never reached the page -', again ? 'second time, reloading the page' : 'resetting the mouse state');
  rec('GUARD', again ? 'reload' : 'reset'); await saveReport(again ? 'two clicks in a row never reached the page' : 'a click on Hive never reached the page'); // page's view first, then reset
  const b = win.getBounds();
  for (const button of ['left', 'right']) try { win.webContents.sendInputEvent({ type: 'mouseUp', x: p.x - b.x, y: p.y - b.y, button, clickCount: 1 }); } catch (e) {}
  win.webContents.send('command', 'unstick');
  if (again) setTimeout(() => { if (win && !win.isDestroyed()) win.webContents.reload(); }, 300);
}
setInterval(() => {
  checkPress();
  if (!win || win.isDestroyed() || !win.isVisible() || process.env.HIVE_TEST) return; // tests feed fake cursor positions instead of the real mouse
  const p = screen.getCursorScreenPoint(), b = win.getBounds(), k = p.x + ',' + p.y;
  const btn = P.mouseButtons(), held = (btn & 1) !== 0;
  const inside = p.x >= b.x && p.y >= b.y && p.x < b.x + b.width && p.y < b.y + b.height;
  if (btn !== lastBtn) {
    const press = btn & ~lastBtn, onHive = inside && wantInteractive && hiveUnder(p);
    rec('mouse buttons', btn, inside ? 'on Hive screen' : 'off Hive screen', p.x + ',' + p.y, onHive ? '(Hive window under cursor)' : '');
    if ((press & 1) && onHive && Date.now() - pageSaw > 300) pendingPress = { t: Date.now(), x: p.x - b.x, y: p.y - b.y }; // a left press the page must receive
    lastBtn = btn;
  }
  // also report leaving (e.g. straight onto another monitor), or Hive stays stuck catching clicks on the empty desktop
  const key = inside ? k + held : 'out' + held; if (key === lastPt) return; lastPt = key;
  win.webContents.send('cursor', inside ? p.x - b.x : -1, inside ? p.y - b.y : -1, held);
}, 50);
ipcMain.on('diag', (e, m) => log('diag', m));
// ---------- open folder: your other windows stay bright and usable ----------
// While a folder is open Hive floats above other windows (so the panel stays visible and takes drops), but every other
// app window is cut out of the dimmed layer and clicks, hovers, scrolls and drags there go straight to that window.
const appWindowRects = () => P.appWindowRects([win, settingsWin]);
let holeTimer = null, lastHoles = '', peekingMain = false;
function sendHoles() { const r = appWindowRects(), k = JSON.stringify(r); if (k !== lastHoles && win && !win.isDestroyed()) { lastHoles = k; win.webContents.send('holes', r); } }
ipcMain.on('folderOpen', (e, on) => {
  if (!win || win.isDestroyed()) return; clearInterval(holeTimer); holeTimer = null;
  if (on) { win.setAlwaysOnTop(true, 'floating'); lastHoles = ''; sendHoles(); holeTimer = setInterval(sendHoles, 120); } // follows windows you move or resize
  else { if (!peekingMain) { win.setAlwaysOnTop(false); P.afterFloat(win); } lastHoles = ''; win.webContents.send('holes', []); }
});
ipcMain.on('focus', (e, on) => {
  if (!win) return;
  if (on) { if (MAC) { app.focus({ steal: true }); if (!holeTimer && !peekingMain) win.setAlwaysOnTop(true, 'floating'); } win.setFocusable(true); win.focus(); } // Mac: raise above open windows (the tour); sendToBottom below puts it back
  else { win.blur(); win.setFocusable(false); if (MAC && !holeTimer && !peekingMain) win.setAlwaysOnTop(false); sendToBottom(win); }
  applyMouse(); setTimeout(applyMouse, 120);
});
ipcMain.on('anim', (e, name, r) => log('anim', name, r));

// ---------- settings window (a small normal app window) ----------
let settingsWin = null;
function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) { if (settingsWin.isMinimized()) settingsWin.restore(); settingsWin.show(); settingsWin.focus(); return; }
  settingsWin = new BrowserWindow({ width: 1000, height: 900, minWidth: 720, minHeight: 560, title: 'Hive Settings', show: false, autoHideMenuBar: true,
    backgroundColor: '#1d2026', ...P.settingsWindowOptions,
    webPreferences: { preload: path.join(__dirname, 'preload-settings.js'), contextIsolation: true, nodeIntegration: false, spellcheck: false } });
  settingsWin.setMenu(null);
  settingsWin.loadFile(path.join(__dirname, 'renderer', 'settings.html'));
  settingsWin.once('ready-to-show', () => settingsWin.show());
  if (MAC && app.dock) { app.dock.show(); settingsWin.on('closed', () => { if (app.dock) app.dock.hide(); }); } // a Dock icon only while Settings is open
  settingsWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  settingsWin.webContents.on('console-message', (e) => { if (e.level === 'error' || /error/i.test(e.message || '')) log('settings:', e.message); });
}

// ---------- tray ----------
function trayMenu() {
  return Menu.buildFromTemplate([
    { label: 'Hive settings…', click: openSettings },
    { label: win && win.isVisible() ? 'Hide hexagons' : 'Show hexagons', click: () => { if (win.isVisible()) win.hide(); else { win.showInactive(); pinToDesktop(win); } } },
    { label: 'Open Hive data folder', click: () => shell.openPath(DATA_DIR) },
    { label: 'Something went wrong: save a report', click: async () => { const f = await saveReport('saved from the tray menu'); if (f) shell.showItemInFolder(f); } },
    { type: 'separator' },
    { label: 'Quit Hive', click: () => app.quit() },
  ]);
}
function createTray() {
  let img = nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png'));
  if (MAC) { const big = nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray@2x.png')); img = nativeImage.createEmpty(); // menu bar size: 18 pt
    img.addRepresentation({ scaleFactor: 1, buffer: big.resize({ width: 18, height: 18, quality: 'best' }).toPNG() }); img.addRepresentation({ scaleFactor: 2, buffer: big.resize({ width: 36, height: 36, quality: 'best' }).toPNG() }); }
  tray = new Tray(img);
  tray.setToolTip(MAC ? 'Hive' : 'Hive — click for settings');
  if (MAC) { tray.on('click', () => tray.popUpContextMenu(trayMenu())); return; } // Mac menu bar items open their menu on click
  tray.on('click', openSettings);
  tray.on('right-click', () => tray.popUpContextMenu(trayMenu()));
}

// Low profile: every Hive process runs below normal priority, so games and other apps always win the CPU.
function lowPriority() { const os = require('os'); for (const m of app.getAppMetrics()) { try { os.setPriority(m.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) {} } }
app.whenReady().then(() => {
  if (MAC && app.dock) app.dock.hide(); // like the Windows taskbar: Hive lives on the desktop and in the menu bar
  createWindow(); createTray(); setTimeout(lowPriority, 4000);
  // new apps/files landing on the desktop: the page offers a one-click sort (Settings can turn the offer off)
  setTimeout(() => organizer.watch(list => { if (win && !win.isDestroyed()) win.webContents.send('command', 'newOnDesktop', list); }), 3000); app.on('browser-window-created', () => setTimeout(lowPriority, 3000));
  if (process.env.HIVE_TEST) {
    try {
      const testHarness = process.env.HIVE_TEST_HARNESS || path.join(__dirname, 'tools', 'selftest.js'); // a focused harness can stand in during development
      if (fs.existsSync(testHarness)) require(testHarness)(win, { P, log, W32, hwndOf, sendToBottom, DATA_DIR, openSettings, settings: () => settingsWin, clickLost, saveReport, simulateSwallowedPress });
      else log('test mode enabled; self-test harness is not included in this package');
    } catch (e) { log('self-test startup failed', e.stack || e.message || e); }
  }
});
app.on('activate', () => { if (win && !win.isDestroyed() && Date.now() - STARTED > 5000) openSettings(); }); // macOS: opening Hive again sends 'activate', not a second process
app.on('second-instance', () => { if (win) { win.showInactive(); pinToDesktop(win); } openSettings(); }); // starting Hive again opens Settings
app.on('window-all-closed', e => { /* closing Settings must not quit Hive */ });
