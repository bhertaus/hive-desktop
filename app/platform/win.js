// Windows platform layer: every Windows-only call Hive makes (user32/dwmapi/shell32 through koffi, .lnk/.url shortcuts,
// the PowerShell icon extractor, the Start menu / Get-StartApps app list, desktop-icon hiding, window "holes").
// platform/mac.js exposes the same functions. Code here moved out of main.js / organize.js unchanged (2026-11-13 Mac port).
const { execFile, execFileSync } = require('child_process');
module.exports = function winPlatform({ app, shell, screen, fs, path, log, DATA_DIR }) {
  // ---------- Win32 ----------
  let W32 = null;
  try {
    const koffi = require('koffi'), u = koffi.load('user32.dll');
    W32 = {
      SetWindowPos: u.func('bool __stdcall SetWindowPos(intptr_t hWnd, intptr_t after, int x, int y, int cx, int cy, uint32_t flags)'),
      FindWindowW: u.func('intptr_t __stdcall FindWindowW(str16 cls, str16 name)'),
      SetWindowLongPtrW: u.func('intptr_t __stdcall SetWindowLongPtrW(intptr_t hWnd, int idx, intptr_t val)'),
      GetWindow: u.func('intptr_t __stdcall GetWindow(intptr_t hWnd, uint32_t cmd)'),
      GetTopWindow: u.func('intptr_t __stdcall GetTopWindow(intptr_t hWnd)'),
      IsWindowVisible: u.func('bool __stdcall IsWindowVisible(intptr_t hWnd)'),
      WindowFromPoint: u.func('intptr_t __stdcall WindowFromPoint(int64_t pt)'),
      GetAncestor: u.func('intptr_t __stdcall GetAncestor(intptr_t hWnd, uint32_t flags)'),
      FindWindowExW: u.func('intptr_t __stdcall FindWindowExW(intptr_t parent, intptr_t after, str16 cls, str16 name)'),
      ShowWindow: u.func('bool __stdcall ShowWindow(intptr_t hWnd, int cmd)'),
      GetAsyncKeyState: u.func('int16_t __stdcall GetAsyncKeyState(int key)'),
      IsIconic: u.func('bool __stdcall IsIconic(intptr_t hWnd)'),
      GetWindowLongPtrW: u.func('intptr_t __stdcall GetWindowLongPtrW(intptr_t hWnd, int idx)'),
      GetClassNameW: u.func('int __stdcall GetClassNameW(intptr_t hWnd, void *buf, int n)'),
      DwmGetWindowAttribute: koffi.load('dwmapi.dll').func('long __stdcall DwmGetWindowAttribute(intptr_t hWnd, uint32_t attr, void *out, uint32_t size)'),
    };
  } catch (e) { log('koffi unavailable, desktop-layer pinning off:', e.message); }
  // Tell Explorer when Hive adds or removes a desktop file, so it shows up (or goes) without a manual refresh
  let shellNotify = () => {};
  try { const s32 = require('koffi').load('shell32.dll'), SHChangeNotify = s32.func('void __stdcall SHChangeNotify(int32_t ev, uint32_t flags, str16 a, void *b)');
    shellNotify = (ev, p) => { try { SHChangeNotify(ev, 0x0005 | 0x1000, p, null); SHChangeNotify(0x1000, 0x0005 | 0x1000, path.dirname(p), null); } catch (e) {} }; // SHCNF_PATHW|FLUSH, then UPDATEDIR
  } catch (e) {}
  const hwndOf = w => Number(w.getNativeWindowHandle().readBigUInt64LE());
  function sendToBottom(w) { if (W32 && w && !w.isDestroyed()) W32.SetWindowPos(hwndOf(w), 1 /* HWND_BOTTOM */, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010 /* NOSIZE|NOMOVE|NOACTIVATE */); }
  function pinToDesktop(w) {
    if (!W32) return;
    const h = hwndOf(w), progman = Number(W32.FindWindowW('Progman', null));
    // Owned by the desktop window: Win+D / "show desktop" leaves it visible, and it can never sit below the wallpaper.
    if (progman) W32.SetWindowLongPtrW(h, -8 /* GWLP_HWNDPARENT */, progman);
    sendToBottom(w);
  }
  // left (1) and right (2) mouse buttons, as Windows sees them right now
  const mouseButtons = () => W32 && W32.GetAsyncKeyState ? ((W32.GetAsyncKeyState(1) & 0x8000) ? 1 : 0) | ((W32.GetAsyncKeyState(2) & 0x8000) ? 2 : 0) : 0;
  function hiveUnder(p, win) {
    if (!W32) return true;
    try { const s = screen.dipToScreenPoint(p), h = Number(W32.WindowFromPoint((BigInt.asUintN(32, BigInt(s.y)) << 32n) | BigInt.asUintN(32, BigInt(s.x))));
      return h === hwndOf(win) || Number(W32.GetAncestor(h, 2)) === hwndOf(win); } catch (e) { return true; }
  }
  // a frozen older copy of this same exe holds the single-instance lock: end only those processes
  function endFrozenCopy() {
    const ps = "$me=(Get-Process -Id $env:HIVE_GUARD_PID).StartTime.AddSeconds(-2);" +
      "$old=@(Get-Process Hive -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $env:HIVE_GUARD_EXE -and $_.StartTime -lt $me });" +
      "$old | Stop-Process -Force -ErrorAction SilentlyContinue; ($old | ForEach-Object { $_.Id }) -join ','; Start-Sleep -Milliseconds 1500";
    return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps],
      { env: { ...process.env, HIVE_GUARD_PID: String(process.pid), HIVE_GUARD_EXE: process.execPath }, windowsHide: true, timeout: 20000 }).toString().trim();
  }

  // ---------- desktop icons (Explorer's SysListView32: hidden while Hive runs, never a setting change) ----------
  let iconsHidden = false, iconTimer = null;
  function iconLayer() {
    if (!W32) return 0; const find = (p, c) => Number(W32.FindWindowExW(p, 0, c, null));
    let dv = find(Number(W32.FindWindowW('Progman', null)), 'SHELLDLL_DefView');
    for (let w = 0, n = 0; !dv && n < 50; n++) { w = Number(W32.FindWindowExW(0, w, 'WorkerW', null)); if (!w) break; dv = find(w, 'SHELLDLL_DefView'); }
    return dv ? find(dv, 'SysListView32') : 0;
  }
  function desktopIcons(hide) {
    hide = !!hide; const lv = iconLayer(); if (lv && (hide || iconsHidden)) W32.ShowWindow(lv, hide ? 0 : 8 /* SW_HIDE : SW_SHOWNA */);
    if (hide !== iconsHidden) log('desktop icons', hide ? 'hidden' : 'shown');
    iconsHidden = hide; clearInterval(iconTimer); iconTimer = hide ? setInterval(() => { const l = iconLayer(); if (l && W32.IsWindowVisible(l)) W32.ShowWindow(l, 0); }, 5000) : null; // Explorer restarts re-show them
  }

  // ---------- other app windows (the "holes" cut out of the dim while a folder is open) ----------
  const SKIP_CLASS = /^(Progman|WorkerW|Shell_TrayWnd|Shell_SecondaryTrayWnd|NotifyIconOverflowWindow|Windows\.UI\.Core\.CoreWindow|ForegroundStaging|MultitaskingViewFrame|XamlExplorerHostIslandWindow)$/;
  function appWindowRects(ownWins) {
    if (!W32 || !W32.DwmGetWindowAttribute || (process.env.HIVE_TEST && !process.env.HIVE_HOLES)) return [];
    const own = new Set(ownWins.filter(w => w && !w.isDestroyed()).map(hwndOf)), wa = screen.getPrimaryDisplay().workArea, out = [];
    const cls = Buffer.alloc(512), rb = Buffer.alloc(16), cb = Buffer.alloc(4);
    for (let h = Number(W32.GetTopWindow(0)), n = 0; h && n < 600; h = Number(W32.GetWindow(h, 2 /* GW_HWNDNEXT */)), n++) {
      try {
        if (!W32.IsWindowVisible(h) || W32.IsIconic(h) || own.has(h)) continue;
        const ex = Number(W32.GetWindowLongPtrW(h, -20 /* GWL_EXSTYLE */)); if (ex & 0x80 /* TOOLWINDOW */ || ex & 0x20 /* TRANSPARENT */ || ex & 0x08000000 /* NOACTIVATE */) continue;
        if (W32.DwmGetWindowAttribute(h, 14 /* CLOAKED */, cb, 4) === 0 && cb.readUInt32LE(0)) continue; // hidden on another virtual desktop etc.
        const len = W32.GetClassNameW(h, cls, 256); if (SKIP_CLASS.test(cls.toString('utf16le', 0, len * 2))) continue;
        if (W32.DwmGetWindowAttribute(h, 9 /* EXTENDED_FRAME_BOUNDS: the visible frame */, rb, 16) !== 0) continue;
        const r = screen.screenToDipRect(null, { x: rb.readInt32LE(0), y: rb.readInt32LE(4), width: rb.readInt32LE(8) - rb.readInt32LE(0), height: rb.readInt32LE(12) - rb.readInt32LE(4) });
        if (r.width < 60 || r.height < 40) continue;
        const x = Math.max(r.x, wa.x), y = Math.max(r.y, wa.y), x2 = Math.min(r.x + r.width, wa.x + wa.width), y2 = Math.min(r.y + r.height, wa.y + wa.height);
        if (x2 <= x || y2 <= y) continue;
        if ((x2 - x) * (y2 - y) > wa.width * wa.height * .9) continue; // a full-screen window: treat it as the background (dimmed, click closes)
        out.push({ x: x - wa.x, y: y - wa.y, w: x2 - x, h: y2 - y });
      } catch (e) {}
    }
    return out;
  }

  // ---------- real icons (Windows shell, 256 px) ----------
  const iconKey = p => p.replace(/\//g, '\\'); // the extractor and the cache both use Windows paths
  const fileUrl = f => 'file:///' + f.replace(/\\/g, '/');
  const fromFileUrl = u => decodeURIComponent(u.replace(/^file:\/+/i, '').replace(/\?.*$/, ''));
  // need: [[original, key]]; returns { original: png } with every png renamed to iconFile(key)
  async function extractIcons(need, ICON_DIR, iconFile) {
    const out = {};
    const list = path.join(ICON_DIR, `list-${process.pid}-${Date.now()}.txt`);
    fs.writeFileSync(list, '\ufeff' + need.map(n => n[1]).join('\r\n'), 'utf8');
    const script = app.isPackaged ? path.join(process.resourcesPath, 'app.asar.unpacked', 'native', 'icons.ps1') : path.join(__dirname, '..', 'native', 'icons.ps1');
    const stdout = await new Promise(res => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-OutDir', ICON_DIR, '-Size', '256', '-ListFile', list],
      { windowsHide: true, maxBuffer: 1 << 22, encoding: 'utf8' }, (err, so, se) => { if (err) log('icon extractor error', se || err.message); res(so || ''); }));
    fs.rmSync(list, { force: true });
    const byWin = new Map(need.map(n => [n[1].toLowerCase(), n[0]]));
    for (const line of stdout.split(/\r?\n/)) { const [k, p, f] = line.split('|'); const orig = p && byWin.get(p.toLowerCase());
      if (k === 'OK' && orig && fs.existsSync(f)) { // the extractor names files the same way; normalise to our name
        const mine = iconFile(iconKey(orig)); if (path.resolve(f) !== path.resolve(mine)) fs.renameSync(f, mine); out[orig] = mine;
      } else if (k === 'ERR') log('no icon for', p, f); }
    return out;
  }

  // ---------- shortcuts (.lnk / .url) ----------
  const SHORTCUT_RE = /\.(lnk|url)$/i;
  const isShortcut = p => SHORTCUT_RE.test(p);
  const isTextShortcut = p => /\.url$/i.test(p); // internet shortcuts: plain text, fixed by rewriting the text
  const isShortcutEntry = e => SHORTCUT_RE.test(e.name); // a directory entry (Dirent) that is a shortcut file
  const readShortcut = f => shell.readShortcutLink(f); // throws when it is not a shortcut
  const writeShortcut = (f, d) => shell.writeShortcutLink(f, 'update', { target: d.target, cwd: d.cwd || '', icon: d.icon || '', iconIndex: d.iconIndex || 0, args: d.args || '' });
  const copyShortcut = (src, dest) => fs.copyFileSync(src, dest);
  const isBundle = () => false; // Windows apps are files
  function describeOne(p) {
    const ext = path.extname(p).toLowerCase(); let name = path.basename(p), target = '';
    if (['.lnk', '.url', '.exe', '.appref-ms'].includes(ext)) name = path.basename(p, path.extname(p));
    let args = '';
    if (ext === '.lnk') { try { const l = shell.readShortcutLink(p); target = l.target || ''; args = l.args || ''; } catch (e) {} }
    if (ext === '.url') { try { const m = /^URL=(.*)$/m.exec(fs.readFileSync(p, 'utf8')); target = m ? m[1].trim() : ''; } catch (e) {} }
    name = name.replace(/®|™/g, '').replace(/\s+[-—–]\s+Shortcut$/i, '').trim();
    return { path: p, name, ext, target, args };
  }
  // a drag-out file Windows can take: a fresh shortcut in Hive's own temp folder, never the original
  function makeDragFile(dir, p, base) {
    const isUrl = /^[a-z][a-z0-9+.-]*:\/\//i.test(p || ''), isApp = /^shell:/i.test(p || ''); let f;
    if (isUrl) { f = path.join(dir, base + '.url'); fs.writeFileSync(f, `[InternetShortcut]\r\nURL=${p}\r\n`); }
    else if (isApp) { f = path.join(dir, base + '.lnk'); shell.writeShortcutLink(f, 'create', { target: path.join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe'), args: p }); }
    else if (/\.(lnk|url)$/i.test(p)) { f = path.join(dir, path.basename(p)); fs.copyFileSync(p, f); }
    else { f = path.join(dir, base + '.lnk'); shell.writeShortcutLink(f, 'create', { target: p, cwd: path.dirname(p) }); }
    return f;
  }
  // test helper: a shortcut file to `target` (the self-test's fake Start menu entries)
  const makeShortcut = (f, target, cwd) => shell.writeShortcutLink(f, 'create', { target, cwd: cwd || path.dirname(target) });

  // ---------- places ----------
  const publicDesktop = () => path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'Desktop');
  const desktopDirs = () => [app.getPath('desktop'), publicDesktop()];
  const isSharedDesktop = d => path.resolve(d).toLowerCase() === path.resolve(publicDesktop()).toLowerCase();
  const shortcutDirs = () => [path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    path.join(app.getPath('appData'), 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar')];
  const isVirtual = p => /^shell:/i.test(p || ''); // Store and Windows apps
  function launchVirtual(p) { execFile('explorer.exe', [p], () => {}); }

  // ---------- every app on this PC: Start menu shortcuts, Windows/Store apps, Steam and Epic games ----------
  const psJson = cmd => new Promise(res => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${cmd}`], { windowsHide: true, maxBuffer: 1 << 23, encoding: 'utf8' },
    (err, so) => { try { const j = JSON.parse(so || 'null'); res(Array.isArray(j) ? j : j ? [j] : []); } catch (e) { res([]); } }));
  const regValue = (key, name) => new Promise(res => execFile('reg.exe', ['query', key, '/v', name], { windowsHide: true, encoding: 'utf8' }, (err, so) => { const m = /REG_\w+\s+(.+)$/m.exec(so || ''); res(m ? m[1].trim() : ''); }));
  async function steamGames() {
    const root = (await regValue('HKCU\\Software\\Valve\\Steam', 'SteamPath')) || (await regValue('HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', 'InstallPath')); if (!root) return [];
    const libs = new Set([path.resolve(root)]); try { for (const m of fs.readFileSync(path.join(root, 'steamapps', 'libraryfolders.vdf'), 'utf8').matchAll(/"path"\s+"([^"]+)"/g)) libs.add(path.resolve(m[1].replace(/\\\\/g, '\\'))); } catch (e) {}
    const out = [], cache = path.join(root, 'appcache', 'librarycache');
    for (const lib of libs) { let fsx = []; try { fsx = fs.readdirSync(path.join(lib, 'steamapps')).filter(n => /^appmanifest_\d+\.acf$/.test(n)); } catch (e) { continue; }
      for (const n of fsx) { try { const t = fs.readFileSync(path.join(lib, 'steamapps', n), 'utf8'), id = (/"appid"\s+"(\d+)"/.exec(t) || [])[1], name = (/"name"\s+"([^"]+)"/.exec(t) || [])[1];
        if (!id || !name || id === '228980' || /redistributable|steamworks|proton|steam linux runtime|dedicated server|soundtrack|\bsdk\b/i.test(name)) continue;
        let icon = ''; for (const c of [path.join(cache, id + '_icon.jpg'), path.join(cache, id)]) { try { const st = fs.statSync(c);
          if (st.isFile()) { icon = c; break; } const pick = fs.readdirSync(c).find(x => /^[0-9a-f]{40}\.jpg$/i.test(x)); if (pick) { icon = path.join(c, pick); break; } } catch (e) {} }
        out.push({ name, path: 'steam://rungameid/' + id, source: 'Steam', icon: icon ? fileUrl(icon) : '' }); } catch (e) {} } }
    return out;
  }
  function epicGames() {
    const dir = path.join(process.env.ProgramData || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests'), out = [];
    let fsx = []; try { fsx = fs.readdirSync(dir).filter(n => /\.item$/i.test(n)); } catch (e) { return out; }
    for (const n of fsx) { try { const j = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')); if (!j.LaunchExecutable || !j.AppName || j.bIsApplication === false) continue;
      out.push({ name: j.DisplayName || j.AppName, path: `com.epicgames.launcher://apps/${encodeURIComponent(j.AppName)}?action=launch&silent=true`, source: 'Epic Games', iconSrc: path.join(j.InstallLocation || '', j.LaunchExecutable) }); } catch (e) {} }
    return out;
  }
  // add(app) is main's de-duplicating collector; describe() is main's item describer
  async function collectApps(add, describe, TEST) {
    const menus = TEST ? [path.join(DATA_DIR, 'test-startmenu')] : shortcutDirs().slice(0, 2);
    const files = []; const walk = (d, depth) => { let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
      for (const e of es) { const f = path.join(d, e.name); if (e.isDirectory() && depth > 0 && !/^startup$/i.test(e.name)) walk(f, depth - 1); else if (/\.(lnk|url)$/i.test(e.name)) files.push(f); } };
    menus.forEach(d => walk(d, 5));
    const sysRoot = (process.env.SystemRoot || 'C:\\Windows').toLowerCase(), SYS_DIR = /\\(windows tools|administrative tools|accessibility|system tools|windows powershell|maintenance|windows kits|windows accessories\\system tools)\\/i;
    for (const d of describe(files)) { if (/\.(chm|txt|pdf|html?|rtf|md|log)$/i.test(d.target)) continue;
      const system = SYS_DIR.test(d.path) || (d.target || '').toLowerCase().startsWith(sysRoot); // Windows' own admin tools: listed, but under "Windows tools"
      add({ name: d.name, path: d.path, target: d.target, source: system ? 'Windows tools' : 'Start menu', iconSrc: d.path, system }); }
    if (!TEST) {
      for (const a of await psJson('Get-StartApps | Select-Object Name, AppID | ConvertTo-Json -Compress')) { if (!a || !a.AppID || /\.(chm|txt|pdf|html?|url|rtf)$/i.test(a.AppID)) continue;
        const p = 'shell:AppsFolder\\' + a.AppID; const store = a.AppID.includes('!'), system = !store || /^(microsoft\.windows\.|windows\.)/i.test(a.AppID);
        add({ name: a.Name, path: p, target: '', source: store ? 'Microsoft Store' : 'Windows tools', store, iconSrc: p, system: system && !/^microsoft\.(windowscalculator|windowscamera|windowsalarms|zunemusic|zunevideo|photos|paint|windowsnotepad|windowsterminal|screensketch|xbox)/i.test(a.AppID) }); }
      for (const g of await steamGames()) add(g);
      for (const g of epicGames()) add(g);
    }
  }

  // ---------- wallpaper (Wallpaper Engine's preview image, else the Windows wallpaper) ----------
  async function wallpaperFile() {
    const pf = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    for (const c of ['C:\\steam\\steamapps\\common\\wallpaper_engine\\config.json', path.join(pf, 'Steam', 'steamapps', 'common', 'wallpaper_engine', 'config.json')]) {
      try { const j = JSON.parse(fs.readFileSync(c, 'utf8'));
        for (const u of Object.values(j)) { const sel = u && u.general && u.general.wallpaperconfig && u.general.wallpaperconfig.selectedwallpapers, m = sel && Object.values(sel)[0];
          if (m && m.file) { const d = path.dirname(m.file), f = ['preview.jpg', 'preview.png'].map(n => path.join(d, n)).find(x => fs.existsSync(x)); if (f) return f; } } } catch (e) {}
    }
    return path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Themes', 'TranscodedWallpaper');
  }

  return {
    id: 'win', W32, hwndOf, native: W32,
    labels: { os: 'Windows', computer: 'PC', fileManager: 'File Explorer', tools: 'Windows tools', store: 'Store apps', login: 'Start Hive with Windows', hideIcons: 'Hide Windows desktop icons', menuBar: 'tray' },
    windowOptions: {}, settingsWindowOptions: { backgroundMaterial: 'mica', icon: path.join(__dirname, '..', 'assets', 'hive.ico') },
    pinToDesktop, sendToBottom, afterFloat: () => {}, shellNotify: (...a) => shellNotify(...a), mouseButtons, hiveUnder, endFrozenCopy,
    desktopIcons, iconsHidden: () => iconsHidden, appWindowRects,
    iconKey, fileUrl, fromFileUrl, extractIcons,
    isShortcut, isTextShortcut, isShortcutEntry, readShortcut, writeShortcut, copyShortcut, isBundle, describeOne, makeDragFile, makeShortcut,
    desktopDirs, isSharedDesktop, shortcutDirs, isVirtual, launchVirtual, collectApps, wallpaperFile,
    hotkeyLabel: k => k.replace('Control', 'Ctrl').split('+').join(' + '),
    showInFolderLabel: 'Show in File Explorer',
  };
};
