// macOS platform layer: the same functions as platform/win.js, done the Mac way (2026-11-13 Mac port).
//  - desktop layer: the window sits just above Finder's desktop icons (kCGDesktopIconWindowLevel + 1), on every Space,
//    below every normal window (set through the Objective-C runtime with koffi; no native addon to build)
//  - mouse buttons: CGEventSourceButtonState; other windows (folder "holes"): a small native helper, native/mac/winlist.c
//    (CGWindowListCopyWindowInfo, bounds only: needs no Screen Recording permission), in its own process
//  - icons: NSWorkspace iconForFile via a small JXA script (osascript), 256 px PNGs, the exact icon Finder shows
//  - shortcuts: .webloc / .inetloc links and symlinks; Finder aliases follow moved files by themselves
//  - apps: .app bundles in /Applications, ~/Applications, /System/Applications (+ Utilities) and Steam games
const { execFile, execFileSync } = require('child_process');
const os = require('os');
const ICONS_JXA = `ObjC.import('AppKit');
function run(argv) {
  const list = $.NSString.stringWithContentsOfFileEncodingError(argv[0], $.NSUTF8StringEncoding, null).js;
  const size = parseInt(argv[1], 10) || 256, out = [];
  for (const line of list.split('\\n')) { if (!line) continue; const parts = line.split('\\t'), src = parts[0], dest = parts[1];
    try {
      const img = $.NSWorkspace.sharedWorkspace.iconForFile(src);
      const rep = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(null, size, size, 8, 4, true, false, $.NSDeviceRGBColorSpace, 0, 0);
      $.NSGraphicsContext.saveGraphicsState;
      $.NSGraphicsContext.currentContext = $.NSGraphicsContext.graphicsContextWithBitmapImageRep(rep);
      img.drawInRectFromRectOperationFraction($.NSMakeRect(0, 0, size, size), $.NSZeroRect, $.NSCompositingOperationCopy, 1);
      $.NSGraphicsContext.restoreGraphicsState;
      const png = rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $());
      out.push((png.writeToFileAtomically(dest, true) ? 'OK|' : 'ERR|') + src + '|' + dest);
    } catch (e) { out.push('ERR|' + src + '|' + e); }
  }
  return out.join('\\n');
}`;
const WALLPAPER_JXA = `ObjC.import('AppKit');
function run() { const u = $.NSWorkspace.sharedWorkspace.desktopImageURLForScreen($.NSScreen.mainScreen); return u.isNil() ? '' : u.path.js; }`;

module.exports = function macPlatform({ app, shell, screen, fs, path, log, DATA_DIR }) {
  const home = os.homedir();
  const TEST = !!(process.env.HIVE_TEST || process.env.HIVE_DATA);
  // ---------- Objective-C runtime + CoreGraphics through koffi ----------
  let M = null;
  try {
    const koffi = require('koffi'), objc = koffi.load('/usr/lib/libobjc.A.dylib');
    const cg = koffi.load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics');
        const sel = objc.func('uintptr_t sel_registerName(const char *name)');
    const send = objc.func('objc_msgSend', 'uintptr_t', ['uintptr_t', 'uintptr_t']);
    const sendL = objc.func('objc_msgSend', 'void', ['uintptr_t', 'uintptr_t', 'int64_t']);
    const sendU = objc.func('objc_msgSend', 'void', ['uintptr_t', 'uintptr_t', 'uint64_t']);
    const sendRL = objc.func('objc_msgSend', 'int64_t', ['uintptr_t', 'uintptr_t']);
    const S = {}; const s = n => S[n] || (S[n] = sel(n));
    M = {
      window: view => Number(send(view, s('window'))),
      setLevel: (w, l) => sendL(w, s('setLevel:'), l),
      level: w => Number(sendRL(w, s('level'))),
      setCollectionBehavior: (w, b) => sendU(w, s('setCollectionBehavior:'), b),
      levelForKey: cg.func('int32_t CGWindowLevelForKey(int32_t key)'),
      buttonState: cg.func('bool CGEventSourceButtonState(int32_t state, uint32_t button)'),
    };
  } catch (e) { log('koffi unavailable on macOS, desktop level off:', e.message); M = null; }
  const nsWindow = w => { try { const v = w.getNativeWindowHandle(); return M ? M.window(Number(v.readBigUInt64LE())) : 0; } catch (e) { return 0; } };
  const hwndOf = nsWindow;
  // just above Finder's desktop icons, below every app window; on every Space, left alone by Mission Control and Cmd-`
  function sendToBottom(w) {
    if (!M || !w || w.isDestroyed()) return; const nw = nsWindow(w); if (!nw) return;
    try { M.setLevel(nw, M.levelForKey(18 /* kCGDesktopIconWindowLevelKey */) + 1); } catch (e) { log('desktop level failed', e.message); }
  }
  function pinToDesktop(w) {
    if (!w || w.isDestroyed()) return;
    try { w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false, skipTransformProcessType: true }); } catch (e) {}
    const nw = M && nsWindow(w);
    if (nw) try { M.setCollectionBehavior(nw, 1 /* canJoinAllSpaces */ | 16 /* stationary */ | 64 /* ignoresCycle */); } catch (e) {}
    sendToBottom(w);
  }
  const mouseButtons = () => { if (!M) return 0; try { return (M.buttonState(0, 0) ? 1 : 0) | (M.buttonState(0, 1) ? 2 : 0); } catch (e) { return 0; } };
  const hiveUnder = () => false; // macOS never eats the first click (acceptFirstMouse), so the replay guard stays off; without a hit-test it would fire on clicks in windows that cover a hexagon
  function endFrozenCopy() { // older copies of this same app (same executable), not this one or its helpers
    const lines = execFileSync('ps', ['-axo', 'pid=,ppid=,command='], { encoding: 'utf8', timeout: 5000 }).split('\n'), ended = [];
    for (const l of lines) { const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l); if (!m) continue; const pid = +m[1], ppid = +m[2], cmd = m[3];
      if (pid === process.pid || ppid === process.pid || !(cmd === process.execPath || cmd.startsWith(process.execPath + ' '))) continue;
      try { process.kill(pid, 'SIGKILL'); ended.push(pid); } catch (e) {} }
    return ended.join(',');
  }

  // ---------- desktop icons: Finder's own "CreateDesktop" switch (asked first in main; tests never touch it) ----------
  let iconsHidden = null;
  const finderShowsIcons = () => { try { return !/^(0|false|no)$/i.test(execFileSync('defaults', ['read', 'com.apple.finder', 'CreateDesktop'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()); } catch (e) { return true; } };
  function desktopIcons(hide) {
    hide = !!hide; if (TEST) { iconsHidden = hide; return; }
    if (iconsHidden === null) iconsHidden = hide ? !finderShowsIcons() : false; // setting off at start: Finder's own switch is left alone
    if (hide === iconsHidden) return;
    try { execFileSync('defaults', ['write', 'com.apple.finder', 'CreateDesktop', '-bool', hide ? 'false' : 'true']); execFile('killall', ['Finder'], () => {}); iconsHidden = hide; log('desktop icons', hide ? 'hidden (Finder)' : 'shown (Finder)'); }
    catch (e) { log('desktop icons switch failed', e.message); }
  }

  // ---------- other app windows (holes in the dim while a folder is open) ----------
  // A tiny native helper (native/mac/winlist.c) lists the other windows in its own process; a crash there can never take
  // Hive down (reading the list through koffi inside Hive segfaulted the CI run 43488860052). It only runs while a folder is open.
  let helper = null, helperRects = [], helperBuf = '', helperPending = [], helperLastAsk = 0, helperTimer = null, helperFails = 0, helperPath;
  function findHelper() {
    if (helperPath !== undefined) return helperPath;
    helperPath = '';
    for (const f of [path.join(process.resourcesPath || '', 'winlist'), path.join(__dirname, '..', 'build', 'winlist')]) if (fs.existsSync(f)) { helperPath = f; return f; }
    const src = path.join(__dirname, '..', 'native', 'mac', 'winlist.c'), out = path.join(DATA_DIR, 'winlist'); // run from source: build it once
    try { if (fs.existsSync(src)) { execFileSync('clang', ['-O2', src, '-framework', 'CoreGraphics', '-framework', 'CoreFoundation', '-o', out], { timeout: 60000, stdio: 'ignore' }); helperPath = out; } } catch (e) { log('window helper not built:', e.message); }
    return helperPath;
  }
  function stopHelper() { clearInterval(helperTimer); helperTimer = null; if (helper) { try { helper.kill(); } catch (e) {} helper = null; } helperRects = []; helperBuf = ''; helperPending = []; }
  function startHelper() {
    const bin = helperFails < 3 && findHelper(); if (!bin) return;
    try {
      const ch = helper = require('child_process').spawn(bin, [String(process.pid)], { stdio: ['ignore', 'pipe', 'ignore'] });
      ch.stdout.on('data', d => { helperBuf += d; let i;
        while ((i = helperBuf.indexOf('\n')) >= 0) { const line = helperBuf.slice(0, i).trim(); helperBuf = helperBuf.slice(i + 1);
          if (line === '--') { helperRects = helperPending; helperPending = []; } else { const v = line.split(' ').map(Number); if (v.length === 4 && v.every(Number.isFinite)) helperPending.push({ x: v[0], y: v[1], w: v[2], h: v[3] }); } } });
      ch.on('error', e => { helperFails++; log('window helper failed', e.message); if (helper === ch) helper = null; });
      ch.on('exit', code => { if (helper === ch) { helper = null; helperRects = []; if (Date.now() - helperLastAsk < 3000) helperFails++; } });
      helperTimer = setInterval(() => { if (Date.now() - helperLastAsk > 3000) stopHelper(); }, 1000); // nobody asks while no folder is open
    } catch (e) { helperFails++; log('window helper failed', e.message); helper = null; }
  }
  function appWindowRects() {
    helperLastAsk = Date.now(); if (!helper) startHelper();
    const wa = screen.getPrimaryDisplay().workArea, out = [];
    for (const r of helperRects) {
      const x = Math.max(r.x, wa.x), y = Math.max(r.y, wa.y), x2 = Math.min(r.x + r.w, wa.x + wa.width), y2 = Math.min(r.y + r.h, wa.y + wa.height);
      if (x2 <= x || y2 <= y || (x2 - x) * (y2 - y) > wa.width * wa.height * .9) continue; // a full-screen window counts as the background
      out.push({ x: x - wa.x, y: y - wa.y, w: x2 - x, h: y2 - y });
    }
    return out;
  }
  app.on('will-quit', stopHelper);

  // ---------- real icons (NSWorkspace, 256 px PNGs) ----------
  const iconKey = p => p;
  const fileUrl = f => require('url').pathToFileURL(f).href;
  const fromFileUrl = u => { try { return require('url').fileURLToPath(u.replace(/\?.*$/, '')); } catch (e) { return ''; } };
  const jxaFile = (name, src) => { const f = path.join(DATA_DIR, 'icons', name); try { if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== src) fs.writeFileSync(f, src); } catch (e) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, src); } return f; };
  async function extractIcons(need, ICON_DIR, iconFile) {
    const out = {}, list = path.join(ICON_DIR, `list-${process.pid}-${Date.now()}.txt`);
    const todo = need.filter(([orig]) => !/^[a-z][a-z0-9+.-]*:\/\//i.test(orig)); // links (steam://, https://) have no file icon
    if (!todo.length) return out;
    fs.writeFileSync(list, todo.map(([orig, key]) => key + '\t' + iconFile(key)).join('\n'), 'utf8');
    const stdout = await new Promise(res => execFile('osascript', ['-l', 'JavaScript', jxaFile('icons-mac.js', ICONS_JXA), list, '256'], { maxBuffer: 1 << 22, encoding: 'utf8', timeout: 60000 },
      (err, so, se) => { if (err) log('icon extractor error', se || err.message); res(so || ''); }));
    fs.rmSync(list, { force: true });
    const byKey = new Map(todo.map(([orig, key]) => [key, orig]));
    for (const line of stdout.split(/\r?\n/)) { const [k, p, f] = line.split('|'); const orig = p && byKey.get(p);
      if (k === 'OK' && orig && fs.existsSync(f)) out[orig] = f; else if (k === 'ERR') log('no icon for', p, f); }
    // anything the script missed: Electron's own (smaller) file icon
    for (const [orig, key] of todo) if (!out[orig]) { try { const img = await app.getFileIcon(key, { size: 'normal' }); if (!img.isEmpty()) { const f = iconFile(key); fs.writeFileSync(f, img.toPNG()); out[orig] = f; } } catch (e) {} }
    return out;
  }

  // ---------- shortcuts: .webloc/.inetloc links, symlinks, Finder aliases ----------
  const lstat = p => { try { return fs.lstatSync(p); } catch (e) { return null; } };
  const isLink = p => /\.(webloc|inetloc)$/i.test(p);
  const isSymlink = p => { const st = lstat(p); return !!(st && st.isSymbolicLink()); };
  function isAlias(p) { // Finder alias files hold bookmark data ("book" ... "mark")
    const st = lstat(p); if (!st || !st.isFile() || st.size > 1 << 20) return false;
    try { const fd = fs.openSync(p, 'r'), b = Buffer.alloc(16); fs.readSync(fd, b, 0, 16, 0); fs.closeSync(fd); return b.toString('latin1', 0, 4) === 'book' && b.toString('latin1', 8, 12) === 'mark'; } catch (e) { return false; }
  }
  const isShortcut = p => isLink(p) || isSymlink(p) || isAlias(p);
  const isTextShortcut = p => isLink(p);
  const textShortcutEditable = t => /^\s*<\?xml/.test(t); // binary plists are left alone (never rewritten as text)
  const isShortcutEntry = (e, dir) => e.isSymbolicLink() || isLink(e.name); // aliases are found again by Finder, they need no repair
  function readShortcut(f) {
    const st = lstat(f); if (!st || !st.isSymbolicLink()) throw new Error('not a symlink');
    const raw = fs.readlinkSync(f); return { target: path.resolve(path.dirname(f), raw), cwd: '', icon: '', iconIndex: 0, args: '' };
  }
  function writeShortcut(f, d) { const tmp = f + '.hive-tmp'; fs.rmSync(tmp, { force: true }); fs.symlinkSync(d.target, tmp); fs.renameSync(tmp, f); return true; }
  function copyShortcut(src, dest) {
    if (isSymlink(src)) return fs.symlinkSync(path.resolve(path.dirname(src), fs.readlinkSync(src)), dest);
    execFileSync('cp', ['-p', src, dest]); // keeps an alias file's Finder flags
  }
  const isBundle = p => /\.app$/i.test(p) && (() => { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } })();
  function linkUrl(p) {
    try { const t = fs.readFileSync(p, 'utf8'); const m = /<key>URL<\/key>\s*<string>([^<]*)<\/string>/.exec(t); if (m) return m[1].replace(/&amp;/g, '&').trim(); } catch (e) {}
    try { return execFileSync('plutil', ['-extract', 'URL', 'raw', '-o', '-', p], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch (e) { return ''; }
  }
  function describeOne(p) {
    let ext = path.extname(p).toLowerCase(), name = path.basename(p), target = '';
    if (isLink(p)) { name = path.basename(p, path.extname(p)); target = linkUrl(p); }
    else if (isSymlink(p)) { try { target = path.resolve(path.dirname(p), fs.readlinkSync(p)); } catch (e) {} ext = '.alias'; name = name.replace(/\.app$/i, ''); }
    else if (isAlias(p)) { ext = '.alias'; name = name.replace(/\s+alias$/i, ''); }
    else if (ext === '.app') { name = path.basename(p, '.app'); target = p; }
    name = name.replace(/®|™/g, '').trim();
    return { path: p, name, ext, target, args: '' };
  }
  const xmlEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const webloc = url => `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n\t<key>URL</key>\n\t<string>${xmlEsc(url)}</string>\n</dict>\n</plist>\n`;
  // a drag-out item Finder can take: a fresh link in Hive's own temp folder (a symlink to the app or file), never the original
  function makeDragFile(dir, p, base) {
    let f;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(p || '')) { f = path.join(dir, base + '.webloc'); fs.writeFileSync(f, webloc(p)); }
    else if (isShortcut(p)) { f = path.join(dir, path.basename(p)); copyShortcut(p, f); }
    else { f = path.join(dir, base + (/\.app$/i.test(p) ? '.app' : path.extname(p))); fs.symlinkSync(p, f); } // named like the app in Hive
    return f;
  }
  const makeShortcut = (f, target) => fs.symlinkSync(target, f); // self-test: a fake ~/Applications entry

  // ---------- places ----------
  const desktopDirs = () => [app.getPath('desktop')];
  const isSharedDesktop = () => false;
  const shortcutDirs = () => [path.join(home, 'Applications')];
  const isVirtual = () => false;
  const launchVirtual = () => {};

  // ---------- every app on this Mac ----------
  function bundles(roots, depth) {
    const out = [], walk = (d, k) => { let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
      for (const e of es) { const f = path.join(d, e.name);
        if (/\.app$/i.test(e.name) && (e.isDirectory() || e.isSymbolicLink())) out.push(f);
        else if (e.isDirectory() && k > 0 && !e.name.startsWith('.')) walk(f, k - 1); } };
    roots.forEach(r => walk(r, depth)); return out;
  }
  function steamGames() {
    const root = path.join(home, 'Library', 'Application Support', 'Steam'); if (!fs.existsSync(root)) return [];
    const libs = new Set([path.join(root)]);
    for (const vdf of [path.join(root, 'steamapps', 'libraryfolders.vdf'), path.join(root, 'config', 'libraryfolders.vdf')]) {
      try { for (const m of fs.readFileSync(vdf, 'utf8').matchAll(/"path"\s+"([^"]+)"/g)) libs.add(path.resolve(m[1])); } catch (e) {} }
    const out = [], cache = path.join(root, 'appcache', 'librarycache');
    for (const lib of libs) { let fsx = []; try { fsx = fs.readdirSync(path.join(lib, 'steamapps')).filter(n => /^appmanifest_\d+\.acf$/.test(n)); } catch (e) { continue; }
      for (const n of fsx) { try { const t = fs.readFileSync(path.join(lib, 'steamapps', n), 'utf8'), id = (/"appid"\s+"(\d+)"/.exec(t) || [])[1], name = (/"name"\s+"([^"]+)"/.exec(t) || [])[1];
        if (!id || !name || /redistributable|steamworks|proton|steam linux runtime|dedicated server|soundtrack|\bsdk\b/i.test(name)) continue;
        let icon = ''; for (const c of [path.join(cache, id + '_icon.jpg'), path.join(cache, id)]) { try { const st = fs.statSync(c);
          if (st.isFile()) { icon = c; break; } const pick = fs.readdirSync(c).find(x => /^[0-9a-f]{40}\.jpg$/i.test(x)); if (pick) { icon = path.join(c, pick); break; } } catch (e) {} }
        out.push({ name, path: 'steam://rungameid/' + id, source: 'Steam', icon: icon ? fileUrl(icon) : '' }); } catch (e) {} } }
    return out;
  }
  async function collectApps(add, describe, TESTMODE) {
    const roots = TESTMODE ? [path.join(DATA_DIR, 'test-applications')] : ['/Applications', path.join(home, 'Applications'), '/System/Applications'];
    const found = bundles(roots, 3);
    if (!TESTMODE) for (const f of ['/System/Library/CoreServices/Finder.app']) if (fs.existsSync(f)) found.push(f);
    for (const f of found) {
      const name = path.basename(f, '.app').replace(/®|™/g, '').trim(), sys = /\/Utilities\//i.test(f) || f.startsWith('/System/Library/');
      const store = (() => { try { return fs.existsSync(path.join(f, 'Contents', '_MASReceipt')); } catch (e) { return false; } })();
      add({ name, path: f, target: f, source: sys ? 'macOS tools' : store ? 'App Store' : f.startsWith('/System/') ? 'macOS' : 'Applications', store, iconSrc: f, system: sys && !/^(terminal|activity monitor|screenshot)$/i.test(name) });
    }
    if (!TESTMODE) for (const g of steamGames()) add(g);
  }

  // ---------- wallpaper: the current desktop picture, made into a small PNG with sips ----------
  async function wallpaperFile() {
    const pic = await new Promise(res => execFile('osascript', ['-l', 'JavaScript', jxaFile('wallpaper-mac.js', WALLPAPER_JXA)], { encoding: 'utf8', timeout: 8000 }, (e, so) => res((so || '').trim())));
    if (!pic || !fs.existsSync(pic) || fs.statSync(pic).isDirectory()) return '';
    const out = path.join(DATA_DIR, 'icons', 'wallpaper-sample.png');
    await new Promise(res => execFile('sips', ['-s', 'format', 'png', '-Z', '256', pic, '--out', out], { timeout: 15000 }, () => res()));
    return fs.existsSync(out) ? out : '';
  }

  const SYM = { Control: '⌃', Alt: '⌥', Shift: '⇧', Command: '⌘', Super: '⌘' };
  return {
    id: 'mac', native: M, hwndOf,
    labels: { os: 'macOS', computer: 'Mac', fileManager: 'Finder', tools: 'macOS tools', store: 'App Store apps', login: 'Open Hive at login', hideIcons: 'Hide desktop icons', menuBar: 'menu bar' },
    windowOptions: { acceptFirstMouse: true, roundedCorners: false, enableLargerThanScreen: true },
    settingsWindowOptions: {},
    pinToDesktop, sendToBottom, afterFloat: w => pinToDesktop(w), shellNotify: () => {}, mouseButtons, hiveUnder, endFrozenCopy,
    desktopIcons, iconsHidden: () => !!iconsHidden, appWindowRects, holesInfo: () => ({ running: !!helper, path: helperPath, fails: helperFails }),
    iconKey, fileUrl, fromFileUrl, extractIcons,
    isShortcut, isTextShortcut, textShortcutEditable, isShortcutEntry, readShortcut, writeShortcut, copyShortcut, isBundle, describeOne, makeDragFile, makeShortcut,
    desktopDirs, isSharedDesktop, shortcutDirs, isVirtual, launchVirtual, collectApps, wallpaperFile,
    hotkeyLabel: k => k.split('+').map(x => SYM[x] || x).join(' '),
    showInFolderLabel: 'Show in Finder',
  };
};
