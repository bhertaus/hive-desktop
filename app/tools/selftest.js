// Self-test (run with HIVE_TEST=1 and HIVE_DATA=<scratch dir>). Drives the real app, writes selftest.json + PNGs, then quits.
const { app, screen } = require('electron'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
module.exports = (win, { P, log, W32, hwndOf, sendToBottom, DATA_DIR, openSettings, settings, clickLost, saveReport, simulateSwallowedPress }) => {
  const R = {}, js = c => win.webContents.executeJavaScript(c, true), wait = ms => new Promise(r => setTimeout(r, ms));
  const shot = async name => { const img = await win.webContents.capturePage(); fs.writeFileSync(path.join(DATA_DIR, name), img.toPNG()); };
  const phys = (x, y) => { const p = screen.dipToScreenPoint({ x: x + win.getBounds().x, y: y + win.getBounds().y }); return p; };
  const hitIsHive = (x, y) => { const p = phys(x, y); const packed = (BigInt(p.y) << 32n) | BigInt(p.x >>> 0);
    const h = Number(W32.WindowFromPoint(packed)); return Number(W32.GetAncestor(h, 2)) === hwndOf(win) || h === hwndOf(win); };
  const MAC = process.platform === 'darwin';
  // macOS stand-ins for the Windows test files: a tiny .app that writes the marker, .webloc links, symlinks for shortcuts
  const macApp = (dir, name, script) => { const a = path.join(dir, name + '.app'), m = path.join(a, 'Contents', 'MacOS'); fs.mkdirSync(m, { recursive: true });
    fs.writeFileSync(path.join(a, 'Contents', 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleExecutable</key><string>run</string><key>CFBundleIdentifier</key><string>com.hive.selftest.${name.replace(/\W/g, '')}</string><key>CFBundlePackageType</key><string>APPL</string><key>LSUIElement</key><true/></dict></plist>`);
    fs.writeFileSync(path.join(m, 'run'), '#!/bin/sh\n' + (script || 'exit 0') + '\n', { mode: 0o755 }); return a; };
  const webloc = url => `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>URL</key><string>${url}</string></dict></plist>`;
  win.webContents.once('did-finish-load', async () => {
    try {
      await wait(6000); // first-run import + icon extraction
      R.boot = await js(`({ folders: HiveUI.state.folders.length, items: HiveUI.state.folders.reduce((a,f)=>a+f.items.length,0),
        withIcon: HiveUI.state.folders.reduce((a,f)=>a+f.items.filter(i=>i.icon).length,0), names: HiveUI.state.folders.map(f=>f.name+'('+f.items.length+')').join(' '),
        hexes: document.querySelectorAll('.hex:not(.add-hex)').length, font: getComputedStyle(document.querySelector('.hex-label')).fontFamily,
        fontLoaded: document.fonts.check('600 18px Outfit'), win: [innerWidth, innerHeight], dpr: devicePixelRatio })`);
      // first-run welcome: illustrative nine-folder honeycomb, style showcase, and a clean handoff to the user's own desktop
      { const before = await js(`JSON.stringify(HiveUI.state.folders.map(f => ({ name:f.name, pos:f.pos })))`);
        const ownStyle = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'hive.json'), 'utf8')).settings.style; // saved style: the first-run tour may still be borrowing one on screen
        await js(`HiveUI.startTour()`); await wait(300); const darkFirst = await js(`!!document.querySelector('.tour-scrim') && !document.querySelector('.tour-card')`); await wait(900);
        const first = await js(`({ title:document.querySelector('#tour-title')?.textContent, hexes:document.querySelectorAll('.tour-stage .sample-hex').length, cycling:document.querySelector('.tour-stage').classList.contains('cycling'), dropped:getComputedStyle(document.querySelector('.tour-card')).animationName })`);
        await wait(1500); const flashing = await js(`HiveUI.state.settings.style`) !== ownStyle; await shot('selftest-welcome.png');
        await js(`window.dispatchEvent(new Event('beforeunload'))`); await wait(400); // forces a save mid-show
        const savedDuringFlash = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'hive.json'), 'utf8')).settings.style;
        await js(`document.querySelector('[data-tour="next"]').click()`); await wait(100); const restored = await js(`HiveUI.state.settings.style`) === ownStyle;
        await js(`document.querySelector('[data-tour="next"]').click()`); await wait(100);
        const last = await js(`({ title:document.querySelector('#tour-title')?.textContent, ok:document.querySelector('[data-tour="next"]').textContent })`);
        await js(`document.querySelector('[data-tour="next"]').click()`); await wait(400);
        R.welcome = { darkFirst, first, flashing, restored, neverSavedBorrowedStyle: savedDuringFlash === ownStyle, last, finished: !(await js(`!!document.querySelector('.tour-card')`)), clicksPassThrough: (await js(`HiveUI.interactive`)) !== true,
          desktopUnchanged: before === await js(`JSON.stringify(HiveUI.state.folders.map(f => ({ name:f.name, pos:f.pos })))`) }; }
      // layout: no two hexes overlap and every hex touches another, for every shape
      R.shapes = await js(`(() => { const out = {}; for (const k of Object.keys(HiveGeo.SHAPES)) { HiveUI.applyShape(k, false);
        const P = HiveUI.state.folders.map(f => f.pos); let ov = 0, lonely = 0;
        P.forEach((a, i) => { let touch = false; P.forEach((b, j) => { if (i === j) return; if (HiveGeo.overlaps(a, b)) ov++; if (Math.hypot(a.x - b.x, a.y - b.y) < 2.01) touch = true; }); if (!touch && !HiveGeo.SHAPES[k].loose) lonely++; });
        out[k] = ov / 2 + ' overlaps, ' + lonely + ' not touching'; } HiveUI.applyShape('branch', false); return out; })()`);
      // drag test: move the last hex next to the first one, half an edge along; it must snap there without overlapping
      R.drag = await js(`(async () => { const fs = HiveUI.state.folders, f = fs[fs.length - 1], el = document.querySelector('.hex[data-id="' + f.id + '"]');
        const slots = fs.slice(0, -1).flatMap(g => HiveGeo.slots(g.pos)).filter(s => s.half && s.x <= -0.01 && s.y >= 0.01 && !fs.slice(0, -1).some(g => HiveGeo.overlaps(g.pos, s)));
        const t = slots[0]; const fill = el.querySelector('.fill').getBoundingClientRect(); const sx = fill.x + fill.width / 2, sy = fill.y + fill.height / 2;
        const Rc = 74 + 7 / Math.sqrt(3), ax = innerWidth - 34 - 74, ay = 34 + Math.sqrt(3) * 74 / 2, tx = ax + t.x * Rc, ty = ay + t.y * Rc;
        const ev = (type, x, y) => (type === 'pointerdown' ? el.querySelector('.fill') : el).dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId: 7, button: 0 }));
        ev('pointerdown', sx, sy); for (let i = 1; i <= 12; i++) { ev('pointermove', sx + (tx - sx) * i / 12, sy + (ty - sy) * i / 12); await new Promise(r => setTimeout(r, 16)); }
        ev('pointerup', tx, ty); await new Promise(r => setTimeout(r, 700));
        const P = HiveUI.state.folders.map(g => g.pos); let ov = 0; P.forEach((a, i) => P.forEach((b, j) => { if (i < j && HiveGeo.overlaps(a, b)) ov++; }));
        return { target: t, landed: f.pos, onHalfSlot: Math.abs(f.pos.x - t.x) < 1e-3 && Math.abs(f.pos.y - t.y) < 1e-3, overlaps: ov, shape: HiveUI.state.settings.shape }; })()`);
      // styles: every set renders without errors; capture three for a look
      R.styleMs = {}; for (const st of await js('HiveStyles.SETS.map(x => x.id)')) { R.styleMs[st] = await js(`new Promise(r => { const t = performance.now(); HiveUI.setSetting('style', '${st}'); requestAnimationFrame(() => requestAnimationFrame(() => r(Math.round(performance.now() - t)))); })`); await wait(450); await shot(`selftest-style-${st}.png`); }
      await js(`HiveUI.setSetting('showLabels', false)`); await wait(400); await shot('selftest-nolabel.png'); await js(`HiveUI.setSetting('showLabels', true)`);
      await js(`HiveUI.setSetting('style', 'jewel')`); await js(`HiveUI.applyShape('branch', false)`); await wait(500);
      // settings window
      openSettings(); await wait(2500); const sw = settings();
      if (sw) { sw.setSize(1000, 1400); await wait(600); for (const [i, sel] of ['#styles', '#shapes'].entries()) { await sw.webContents.executeJavaScript(`document.querySelector('${sel}').scrollIntoView()`); await wait(400); const img = await sw.webContents.capturePage(); fs.writeFileSync(path.join(DATA_DIR, 'selftest-settings-' + i + '.png'), img.toPNG()); }
        R.settings = await sw.webContents.executeJavaScript(`({ styles: document.querySelectorAll('#styles .card').length, shapes: document.querySelectorAll('#shapes .card').length, on: [...document.querySelectorAll('.card.on span')].map(s => s.textContent) })`);
        await sw.webContents.executeJavaScript(`document.querySelectorAll('#styles .card')[1].click()`); await wait(700); // first click: use it
        await sw.webContents.executeJavaScript(`document.querySelectorAll('#styles .card')[1].click()`); await wait(500); // second click: customise
        R.settingsClickChangedStyle = await js(`HiveUI.state.settings.style`);
        // color edits are preview-only until Apply to desktop; closing/discarding leaves the desktop untouched
        R.editorHexes = await sw.webContents.executeJavaScript(`document.querySelectorAll('#editor g[data-id]').length`);
        { const S = c => sw.webContents.executeJavaScript(c, true), snap = () => js(`JSON.stringify(HiveUI.state.folders.map(f => ({ id:f.id, color:f.color, colors:f.colors || {} })))`);
          const before = await snap(), markup = await S(`document.querySelector('#editor svg.ed-hexes').innerHTML`);
          const ids = await S(`(() => { let g=[...document.querySelectorAll('#editor g[data-id]')]; const ids=[g[0].dataset.id,g[1].dataset.id]; g[0].dispatchEvent(new MouseEvent('click',{bubbles:true})); g=[...document.querySelectorAll('#editor g[data-id]')]; g[1].dispatchEvent(new MouseEvent('click',{bubbles:true})); return ids; })()`);
          R.editorSelectionCount = await S(`document.querySelectorAll('#editor g.on').length`);
          await S(`document.querySelector('#editor [data-p="Rainbow"]').click()`); await wait(300);
          R.editorDraft = { desktopUnchanged: before === await snap(), previewChanged: markup !== await S(`document.querySelector('#editor svg.ed-hexes').innerHTML`), applyAvailable: await S(`!document.querySelector('#editor [data-act=use]').disabled`) };
          const renderedBefore = await js(`JSON.stringify(${JSON.stringify(ids)}.map(id => document.querySelector('.hex[data-id="'+id+'"] .fill')?.getAttribute('fill')))`);
          await S(`document.querySelector('#editor [data-act=use]').click()`); await wait(700); const applied=await snap();
          const beforeMap=JSON.parse(before), afterMap=JSON.parse(applied), changed=afterMap.filter((f,i)=>JSON.stringify(f)!==JSON.stringify(beforeMap[i])).map(f=>f.id);
          R.editorDraft.applied = applied !== before; R.editorDraft.appliedOnlySelected = changed.length === 2 && changed.every(id=>ids.includes(id));
          const renderedAfter = await js(`JSON.stringify(${JSON.stringify(ids)}.map(id => document.querySelector('.hex[data-id="'+id+'"] .fill')?.getAttribute('fill')))`);
          R.editorDraft.desktopRendered = renderedBefore !== renderedAfter;
          await S(`document.querySelector('#editor .sw[data-slot="2"]').click()`); await wait(250); R.editorDraft.palettePreviewOnly = applied === await snap();
          await S(`document.querySelector('#editor [data-act=reset]').click()`); await wait(100); R.editorDraft.discardPreservedDesktop = applied === await snap(); }
        R.editorColors = await js(`HiveUI.state.folders.map(f => JSON.stringify(f.colors || {}))`);
        R.editorResetSlot = await js(`HiveUI.state.folders.map(f => f.color + ':' + Object.keys(f.colors || {}).length)`);
        R.wallpaperColors = await sw.webContents.executeJavaScript(`window.hiveSettings.wallpaperColors()`); await wait(300);
        R.wallpaperPreset = await sw.webContents.executeJavaScript(`!!document.querySelector('#editor [data-p="From wallpaper"]')`);
        // arranging: a pattern opens in the editor without touching the desktop; dragging works there; "Use on desktop" applies it;
        // "Save as my pattern" adds it under Custom; headings fold
        { const S = c => sw.webContents.executeJavaScript(c, true), posNow = () => js(`JSON.stringify(HiveUI.state.folders.map(f => f.pos))`);
          await S(`document.querySelector('#editor .x').click()`); await wait(200);
          const before = await posNow();
          await S(`[...document.querySelectorAll('#shapes .card')].find(c => !c.classList.contains('on')).click()`); await wait(900); // first click: applies at once
          const appliedAtOnce = (await posNow()) !== before; const before2 = await posNow();
          await S(`document.querySelector('#shapes .card.on').click()`); await wait(400); // second click: editor, desktop unchanged
          const untouched = (await posNow()) === before2, editorUp = await S(`!!document.querySelector('#editor [data-act=use]')`);
          const dragged = await S(`(() => { const g = document.querySelector('#editor g[data-id]'), r = g.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
            g.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1 }));
            for (let k = 1; k <= 6; k++) dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: x - k * 40, clientY: y + k * 25, pointerId: 1 }));
            dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: x - 240, clientY: y + 150, pointerId: 1 })); return true; })()`); await wait(300);
          const stillUntouched = (await posNow()) === before2;
          await S(`document.querySelector('#editor [data-act=use]').click()`); await wait(900); const applied = (await posNow()) !== before2;
          await S(`document.querySelector('#shapes .card.on').click()`); await wait(300);
          await S(`document.querySelector('#editor [data-act=save]').click()`); await wait(150);
          await S(`document.querySelector('#patName').value = 'Test pattern'; document.querySelector('#editor [data-act=saveok]').click()`); await wait(700);
          const custom = await js(`(HiveUI.state.settings.customShapes || []).map(c => c.name + ':' + c.pos.length)`);
          const customCard = await S(`[...document.querySelectorAll('#shapes .grp h3')].some(h => h.textContent === 'Custom')`);
          // a saved pattern keeps its colours + style: scramble both, re-apply the pattern, both come back
          const look = await js(`(() => { const c = HiveUI.state.settings.customShapes.at(-1); if (!c.colors) return { saved: false };
            const want = { style: c.style, slots: c.colors.map(x => x.slot).join(), hex: c.colors.map(x => x.hex || '').join() };
            HiveUI.state.folders.forEach(f => { f.color = (f.color + 3) % 10; }); HiveUI.setSetting('style', c.style === 'pop' ? 'onyx' : 'pop');
            HiveUI.applyShape(c.id, false, true); const fs = HiveUI.state.folders, st = HiveUI.state.settings.style;
            return { saved: true, styleBack: st === want.style, slotsBack: fs.slice(0, c.colors.length).map(f => f.color).join() === want.slots,
              hexBack: fs.slice(0, c.colors.length).map(f => (f.colors || {})[st] || '').join() === want.hex }; })()`);
          await S(`document.querySelector('#styles .grp h3').click()`); await wait(100); const folds = await S(`document.querySelector('#styles .grp').classList.contains('shut')`);
          await S(`document.querySelector('#styles .grp h3').click()`);
          R.arrange = { appliedAtOnce, untouched, editorUp, dragged, stillUntouched, applied, custom, customCard, folds, look }; }
        sw.close(); await js(`HiveUI.setSetting('style', 'jewel')`); }
      await shot('selftest-hive.png');
      // z-order: hive must be below normal windows and above the desktop (Progman)
      if (W32) { let h = Number(W32.GetTopWindow(0)), i = 0, me = -1, pm = -1, visAbove = 0; const mine = hwndOf(win), progman = Number(W32.FindWindowW('Progman', null));
        while (h && i < 5000) { if (h === mine) me = i; if (h === progman) pm = i; if (me < 0 && W32.IsWindowVisible(h)) visAbove++; h = Number(W32.GetWindow(h, 2)); i++; }
        R.zorder = { hiveIndex: me, progmanIndex: pm, visibleWindowsAbove: visAbove, belowEverythingButDesktop: me >= 0 && pm > me }; }
      // macOS: Hive sits on the desktop-icon level + 1 (below normal windows, level 0), reads mouse buttons, and can list other windows
      if (MAC && P && P.native) { const M = P.native, nw = P.hwndOf(win);
        P.appWindowRects(); await wait(900); const rects = P.appWindowRects(), hh = P.holesInfo(); // the helper process lists other windows (own process: cannot crash Hive)
        R.macDesktop = { level: nw ? M.level(nw) : null, iconLevel: M.levelForKey(18), belowNormal: nw ? M.level(nw) < 0 : false, buttons: P.mouseButtons(), windowRects: Array.isArray(rects) ? rects.length : -1, helper: hh };
        try { const wf = await P.wallpaperFile(); R.macWallpaper = { file: !!wf }; } catch (e) { R.macWallpaper = { error: String(e.message || e) }; } } // informational only: a runner may have no desktop picture
      // click-through at the OS level (hive briefly lifted on top so WindowFromPoint can see it)
      if (W32) {
        const hex = await js(`(() => { const r = document.querySelector('.hex:not(.add-hex) .fill').getBoundingClientRect(); return [r.x + r.width/2, r.y + r.height/2]; })()`);
        win.setAlwaysOnTop(true, 'screen-saver'); await wait(150);
        win.setIgnoreMouseEvents(true, { forward: true }); await wait(100);
        const emptyPassesThrough = !hitIsHive(300, 700);
        const pageEmpty = await js(`!document.elementFromPoint(300, 700).closest('.hex')`);
        win.setIgnoreMouseEvents(false); await wait(100); const hexCatches = hitIsHive(hex[0], hex[1]);
        win.setIgnoreMouseEvents(true, { forward: true }); win.setAlwaysOnTop(false); sendToBottom(win);
        R.clickThrough = { emptyPassesThrough, pageSeesNothingThere: pageEmpty, hexCatchesClick: hexCatches };
      }
      // open / close a folder (the zoom animation), measure frames
      const id = await js(`HiveUI.state.folders.find(f => f.items.length >= 3).id`);
      await js(`HiveUI.openFolder(${JSON.stringify(id)})`); await wait(1100);
      R.panel = await js(`({ items: document.querySelectorAll('.panel .item').length, iconPx: [...document.querySelectorAll('.panel .item img')].map(i => i.naturalWidth),
        broken: [...document.querySelectorAll('.panel .item img')].filter(i => !i.naturalWidth).length })`);
      await shot('selftest-open.png');
      await js(`HiveUI.closeFolder()`); await wait(900);
      await js(`HiveUI.openFolder(${JSON.stringify(id)})`); await wait(900); await js(`HiveUI.closeFolder()`); await wait(900);
      const ids = await js(`HiveUI.state.folders.map(f => f.id)`); R.opens = [];
      for (const [k, fid] of ids.slice(0, 4).entries()) { if (k === 2) await js(`document.querySelector('.scrim').style.backdropFilter = 'none'`);
        await js(`HiveUI.openFolder(${JSON.stringify(fid)})`); await wait(900); R.opens.push((k >= 2 ? 'noblur ' : 'blur ') + (await js(`window.__hiveAnim.open.slowAt`)));
        await js(`HiveUI.closeFolder()`); await wait(900); }
      await js(`document.querySelector('.scrim').style.backdropFilter = ''`);
      R.anim = await js(`window.__hiveAnim`); R.refreshHz = screen.getPrimaryDisplay().displayFrequency;
      R.afterClose = await js(`({ scrim: getComputedStyle(document.querySelector('.scrim')).opacity, panelGone: !document.querySelector('.panel') })`);
      // launch: a shortcut to a harmless command that writes a marker file, run through the same path a click uses
      const marker = path.join(DATA_DIR, 'launch-marker.txt'), lnk = path.join(DATA_DIR, MAC ? 'Launch test.app' : 'Launch test.lnk'); fs.rmSync(marker, { force: true });
      if (MAC) macApp(DATA_DIR, 'Launch test', `echo launched > "${marker}"`); else execFileSync('powershell.exe', ['-NoProfile', '-Command', `$s=(New-Object -ComObject WScript.Shell).CreateShortcut('${lnk}'); $s.TargetPath='cmd.exe'; $s.Arguments='/c echo launched> "${marker}"'; $s.WindowStyle=7; $s.Save()`]);
      R.launch = { returned: await js(`window.hive.launch(${JSON.stringify(lnk)})`) }; await wait(2500); R.launch.markerWritten = fs.existsSync(marker);
      await wait(6000); app.getAppMetrics(); await wait(4000);
      R.idleCpuPercent = app.getAppMetrics().map(m => ({ type: m.type, cpu: +m.cpu.percentCPUUsage.toFixed(2) }));
      // desktop shortcuts: Hive keeps its own copy (the original stays put); removing one never puts anything on the desktop.
      // A test folder stands in for the desktop (HIVE_TEST): tests never touch the real desktop.
      { const td = path.join(DATA_DIR, 'test-desktop'); fs.mkdirSync(td, { recursive: true }); const dt = path.join(td, MAC ? 'Hive selftest item.webloc' : 'Hive selftest item.lnk'); if (MAC) fs.writeFileSync(dt, webloc('https://example.com/')); else fs.copyFileSync(lnk, dt);
        const [copy] = await js(`window.hive.adopt([${JSON.stringify(dt)}])`); R.adopt = { originalStays: fs.existsSync(dt), copyInStore: copy !== dt && fs.existsSync(copy) && copy.includes('desktop-items') };
        const [back] = await js(`window.hive.release([${JSON.stringify(copy)}])`); R.adopt.releaseLeavesDesktopAlone = back === copy;
        const [outside] = await js(`window.hive.adopt([${JSON.stringify(lnk)}])`); R.adopt.nonDesktopUntouched = outside === lnk && fs.existsSync(lnk); }
      R.launchMissing =await js(`window.hive.launch('C:\\\\nope\\\\missing.exe')`);
      // peek + search, and moving an app between folders (with undo)
      for (let k = 0; k < 20 && await js(`!!document.querySelector('.panel, .ghost, .hex.hidden')`); k++) await wait(150); // earlier steps' folder animations finish first
      // click-through with fake cursor positions (never the real mouse): over a hexagon it catches clicks; leaving
      // Hive's screen (e.g. straight onto another monitor) or empty desktop lets them through again
      { const c = await js(`(() => { const r = document.querySelector('.hex:not(.add-hex) .fill').getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]; })()`);
        const at = async (x, y) => { win.webContents.send('cursor', x, y, false); await wait(250); return js(`HiveUI.interactive`); };
        R.clickThroughCursor = { overHex: await at(c[0], c[1]), leftScreen: await at(-1, -1), backOnHex: await at(c[0], c[1]), emptyDesktop: await at(5, 5) }; }
      // spring-loaded folders (synthetic drag events, never the real mouse): hover a hexagon -> it opens; a slot shows
      // where the app lands; drop puts it there; a drop on empty desktop makes a shortcut (scratch folder in tests)
      { log('[test] step spring'); const D = `(t, x, y) => document.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: new DataTransfer() }))`;
        const ids = await js(`(() => { const fs = HiveUI.state.folders.filter(f => f.items.length); const a = fs[0], b = fs[1]; HiveUI.testDrag(a, a.items[0]); return [a.id, b.id, a.items[0].id, a.items.length, b.items.length]; })()`);
        const c = await js(`(() => { const r = document.querySelector('.hex[data-id="${ids[1]}"] .fill').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
        for (let k = 0; k < 8; k++) { await js(`(${D})('dragover', ${c[0]}, ${c[1]})`); await wait(90); }
        await wait(800); const opened = await js(`!!document.querySelector('.panel.on') && document.querySelector('.panel.on')._ctx.f.id === '${ids[1]}'`);
        const it = await js(`(() => { const r = document.querySelector('.panel.on .item').getBoundingClientRect(); return [r.x + 8, r.y + r.height / 2]; })()`);
        await js(`(${D})('dragover', ${it[0]}, ${it[1]})`); await wait(350);
        const slot = await js(`(() => { const g = document.querySelector('.panel.on .grid'); const ph = g && g.querySelector('.ph'); return ph ? [...g.children].indexOf(ph) : -1; })()`);
        await js(`(${D})('drop', ${it[0]}, ${it[1]})`); await wait(400);
        const moved = await js(`(() => { const a = HiveUI.state.folders.find(f => f.id === '${ids[0]}'), b = HiveUI.state.folders.find(f => f.id === '${ids[1]}'); return { firstInB: b.items[0].id === '${ids[2]}', aCount: a.items.length, bCount: b.items.length }; })()`);
        await js(`HiveUI.closeFolder()`); await wait(900);
        await js(`window.hive.dragOut(${JSON.stringify(process.execPath)}, 'Spring test', true)`);
        await js(`(() => { const b = HiveUI.state.folders.find(f => f.id === '${ids[1]}'); HiveUI.testDrag(b, b.items[0]); })()`);
        await js(`(${D})('drop', 12, ${Math.round(win.getBounds().height - 12)})`); await wait(500); await js(`HiveUI.testDrag(null)`);
        const td = path.join(DATA_DIR, 'test-desktop');
        R.spring = { opened, slot, moved, before: [ids[3], ids[4]], desktopShortcut: fs.existsSync(td) ? fs.readdirSync(td) : [] }; }
      // no flapping: resting on the hexagon that opened a folder keeps it open; a pause over empty desktop closes it
      { log('[test] step spring-steady'); const D = `(t, x, y) => document.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: new DataTransfer() }))`;
        const ids = await js(`(() => { const fs = HiveUI.state.folders.filter(f => f.items.length); HiveUI.testDrag(fs[0], fs[0].items[0]); return [fs[1].id]; })()`);
        const c = await js(`(() => { const r = document.querySelector('.hex[data-id="${ids[0]}"] .fill').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
        const states = []; for (let k = 0; k < 30; k++) { await js(`(${D})('dragover', ${c[0]}, ${c[1]})`); await wait(80); if (k % 5 === 4) states.push(await js(`!!document.querySelector('.panel.on')`)); }
        for (let k = 0; k < 40; k++) { await js(`(${D})('dragover', 20, 20)`); await wait(80); } // ~3.2 s over empty desktop (Windows keeps sending these)
        await wait(900); const closedAfterLeaving = !(await js(`!!document.querySelector('.panel.on')`));
        await js(`(${D})('dragleave', -1, -1)`); await js(`HiveUI.testDrag(null)`);
        R.springSteady = { openWhileOnHexagon: states, closedAfterLeaving }; }
      // swallowed press: Windows delivered only the release; Hive replays the press, so the hexagon still opens
      { log('[test] step swallowed press'); const c = await js(`(() => { const r = document.querySelector('.hex:not(.add-hex) .fill').getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]; })()`);
        simulateSwallowedPress(c[0], c[1]); await wait(1200);
        R.swallowedPress = { folderOpened: await js(`!!document.querySelector('.panel.on')`) };
        await js(`HiveUI.closeFolder()`); await wait(900); }
      // lost-click guard: with a menu open, a click that never reaches the page closes the menu and writes a report;
      // a second lost click reloads the page, which comes back with the same folders
      { log('[test] step guard'); const n = (await js(`HiveUI.state.folders.length`));
        await js(`document.querySelector('.hex:not(.add-hex) .fill').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 300, clientY: 300 }))`); await wait(300);
        const menuBefore = await js(`!!document.querySelector('.menu')`); clickLost({ x: 300, y: 300 }); await wait(2200);
        const rd = path.join(DATA_DIR, 'reports'), reports = fs.existsSync(rd) ? fs.readdirSync(rd) : [], txt = reports.length ? fs.readFileSync(path.join(rd, reports[reports.length - 1]), 'utf8') : '';
        R.guard = { menuBefore, menuAfter: await js(`!!document.querySelector('.menu')`), report: reports.length, reportHasPageTape: /menu opened/.test(txt) && /what the Hive page saw/.test(txt) };
        clickLost({ x: 300, y: 300 }); await wait(5000); R.guard.reloadedOk = await js(`!!window.HiveUI && !!HiveUI.state && HiveUI.state.folders.length === ${n}`); }
      log('[test] step recovery'); await js('document.body.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true}))'); await js('HiveUI.fakeError()'); await wait(600); R.recovery = { alive: await js('!!HiveUI.state'), menuClosed: !(await js('!!document.querySelector(".menu")')) };
      log('[test] step peek'); await js(`HiveUI.startPeek()`); await wait(300); R.peekShown = await js(`document.body.classList.contains('peeking')`);
      R.searchAll = (await js(`HiveUI.searchFor('')`)).length; R.searchFirstLetter = await js(`HiveUI.searchFor(HiveUI.state.folders.flatMap(f => f.items)[0].name.slice(0, 3))`);
      await js(`HiveUI.endPeek()`); await wait(300); R.peekEnded = !(await js(`document.body.classList.contains('peeking')`));
      log('[test] step move'); R.move = await js(`(() => { const [a, b] = HiveUI.state.folders.filter(f => f.items.length); const it = a.items[0], n = [a.items.length, b.items.length]; HiveUI.moveItem(a, it, b);
        const after = [a.items.length, b.items.length, b.items.includes(it)]; document.querySelector('.toast.has-undo button, .toast.has-undo .undo') && document.querySelector('.toast.has-undo button, .toast.has-undo .undo').click(); return { n, after, undone: a.items.includes(it) && !b.items.includes(it) }; })()`);
      // drag-out makes its own temp shortcut (no mouse held, so the drag ends at once); the original is untouched
      R.dragOut = await js(`window.hive.dragOut(${JSON.stringify(process.execPath)}, 'Test app', true)`); log('[test] step drag-out done');
      const dd = path.join(DATA_DIR, 'drag'); R.dragOutFiles = fs.existsSync(dd) ? fs.readdirSync(dd).flatMap(d => fs.readdirSync(path.join(dd, d))) : [];
      R.dragOutOriginalOk = fs.existsSync(process.execPath);
      // Organize my desktop (2026-11-13): warning with preview -> organize -> desktop empty, shortcuts repointed -> undo puts it back.
      // Runs on the scratch test-desktop only; a fake game (exe + dll) and a start-menu shortcut to it prove repair + re-check.
      { log('[test] step organize'); const td = path.join(DATA_DIR, 'test-desktop'), sm = path.join(DATA_DIR, MAC ? 'test-applications' : 'test-startmenu'); fs.mkdirSync(sm, { recursive: true });
        const SC = path.join(sm, MAC ? 'Selftest Game.app' : 'Selftest Game.lnk'), readSC = () => P.readShortcut(SC); // Windows: a Start menu shortcut; Mac: a symlink in ~/Applications
        if (MAC) macApp(td, 'Selftest Game'); else { fs.writeFileSync(path.join(td, 'Selftest Game.exe'), 'MZ'); fs.writeFileSync(path.join(td, 'Selftest Game.dll'), 'x'); }
        fs.writeFileSync(path.join(td, 'loose note.txt'), 'x');
        P.makeShortcut(SC, path.join(td, MAC ? 'Selftest Game.app' : 'Selftest Game.exe'), td);
        const before = fs.readdirSync(td).filter(n => !/^desktop\.ini$/i.test(n));
        openSettings(); await wait(1500); const sw = settings(), sj = c => sw.webContents.executeJavaScript(c, true);
        await sj(`document.querySelector('.nav-item[data-page="folders"]').click(); document.querySelector('#import').click()`); await wait(1500);
        const cards = () => sj(`[...document.querySelectorAll('.org-cat')].map(c => c.querySelector('.org-name').value + ':' + c.querySelector('em').textContent)`);
        const modal = { open: await sj(`!!document.querySelector('.org-bubble')`), title: await sj(`document.querySelector('#orgTitle').textContent`), cards: await cards() };
        { const img = await sw.webContents.capturePage(); fs.writeFileSync(path.join(DATA_DIR, 'selftest-organize-warning.png'), img.toPNG()); }
        // edit the folders like a person: remove the catch-all, rename Games, add "Selftest" (claims the game by name)
        await sj(`[...document.querySelectorAll('.org-cat')].filter(c => /^(misc|to sort)$/i.test(c.querySelector('.org-name').value)).forEach(c => c.querySelector('.org-del').click())`); await wait(150);
        await sj(`(() => { const i = [...document.querySelectorAll('.org-name')].find(x => x.value === 'Games'); i.value = 'Gaming'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await wait(450);
        await sj(`document.querySelector('[data-add]').click()`); await wait(150);
        await sj(`(() => { const i = document.activeElement; i.value = 'Selftest'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await wait(450);
        modal.edited = await cards(); modal.leftLine = await sj(`document.querySelector('.org-left').textContent`);
        await sj(`document.querySelector('[data-org="go"]').click()`); await wait(300);
        modal.askedForCatchAll = await sj(`!!document.querySelector('.org-ask')`);
        { const img = await sw.webContents.capturePage(); fs.writeFileSync(path.join(DATA_DIR, 'selftest-organize-ask.png'), img.toPNG()); }
        await sj(`document.querySelector('[data-org="addcatch"]').click()`); await wait(5000);
        const status = await sj(`document.querySelector('#importStatus').textContent`), undoShown = await sj(`!document.querySelector('#undoImport').hidden`);
        const after = fs.readdirSync(td).filter(n => !/^desktop\.ini$/i.test(n)), link = readSC();
        const st = await js(`({ names: HiveUI.state.folders.map(f => f.name + '(' + f.items.length + ')').join(' '), allExist: true, paths: HiveUI.state.folders.flatMap(f => f.items.map(i => i.path)) })`);
        { const img = await win.webContents.capturePage(); fs.writeFileSync(path.join(DATA_DIR, 'selftest-organized.png'), img.toPNG()); }
        R.organize = { modal, status, undoShown, desktopBefore: before.length, desktopAfter: after, startMenuRepointed: !link.target.includes('test-desktop') && fs.existsSync(link.target), cwdFollowed: !link.cwd.includes('test-desktop'),
          hive: st.names, selftestFolder: await js(`(HiveUI.state.folders.find(f => f.name === 'Selftest') || { items: [] }).items.map(i => i.name)`), toSort: await js(`(HiveUI.state.folders.find(f => f.name === 'To sort') || { items: [] }).items.length`), missingItems: st.paths.filter(p => !/^[a-z][a-z0-9+.-]*:\/\//i.test(p) && !fs.existsSync(p)) };
        await sj(`document.querySelector('#undoImport').click()`); await wait(4000);
        R.organize.undo = { status: await sj(`document.querySelector('#importStatus').textContent`), desktopBack: fs.readdirSync(td).filter(n => !/^desktop\.ini$/i.test(n)).length,
          startMenuBack: readSC().target.includes('test-desktop'), hive: await js(`HiveUI.state.folders.map(f => f.name + '(' + f.items.length + ')').join(' ')`) };
        // something new lands on the desktop -> Hive offers to sort it; undo restores never count as new
        await wait(4500); const offerAfterUndo = await js(`HiveUI.lastOffer && HiveUI.lastOffer.map(x => x.name)`);
        const fresh = path.join(td, MAC ? 'Fresh Arrival Game.webloc' : 'Fresh Arrival Game.url'); fs.writeFileSync(fresh, MAC ? webloc('steam://rungameid/42') : '[InternetShortcut]\r\nURL=steam://rungameid/42\r\n'); await wait(5500);
        const offer = await js(`HiveUI.lastOffer`), toastText = await js(`document.querySelector('.toast') && document.querySelector('.toast').textContent`);
        await js(`HiveUI.sortNew(${JSON.stringify([fresh])})`); await wait(2500);
        R.newItem = { offerAfterUndo, offer, toastText, leftDesktop: !fs.existsSync(fresh), inGames: await js(`HiveUI.state.folders.find(f => f.name === 'Games').items.some(i => i.name === 'Fresh Arrival Game')`), undoStill: await sj(`!document.querySelector('#undoImport').hidden`) }; }
      // open folder A, click honeycomb B behind it: Hive switches folders (no need to close first)
      { log('[test] step switch'); { const s2 = settings(); if (s2 && !s2.isDestroyed()) s2.close(); } await wait(400);
        const ids = await js(`HiveUI.state.folders.slice(0, 2).map(f => f.id)`); await js(`HiveUI.openFolder(${JSON.stringify(ids[0])})`); await wait(900);
        const c = await js(`(() => { const r = document.querySelector('.hex[data-id="${ids[1]}"] .fill').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
        await js(`(() => { const s = document.querySelector('.scrim'), o = { bubbles: true, clientX: ${c[0]}, clientY: ${c[1]}, pointerId: 9, button: 0 }; s.dispatchEvent(new PointerEvent('pointerdown', o)); document.querySelector('.hex[data-id="${ids[1]}"]').dispatchEvent(new PointerEvent('pointerup', o)); })()`);
        await wait(1500); R.switchFolder = { opened: await js(`HiveUI.report().state.folderOpen`) === ids[1], panelOnScreen: await js(`!!document.querySelector('.panel.on')`) };
        // Add apps: the picker lists every app (test start menu here), search narrows it, a click + Add puts it in the folder
        const before = await js(`HiveUI.state.folders.find(f => f.id === '${ids[1]}').items.length`);
        await js(`document.querySelector('.panel.on .add-apps').click()`); await wait(2500);
        const pk = { open: await js(`!!HivePicker.el`), tiles: await js(`document.querySelectorAll('.pk-app').length`), chips: await js(`[...document.querySelectorAll('.pk-chips button')].map(b => b.textContent)`) };
        await wait(1500); await shot('selftest-picker.png'); pk.iconsLoaded = await js(`document.querySelectorAll('.pk-app .pk-ic img').length`);
        await js(`(() => { const i = document.querySelector('.pk-search input'); i.value = 'selftest'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await wait(300);
        pk.afterSearch = await js(`[...document.querySelectorAll('.pk-app .pk-n')].map(n => n.textContent)`);
        await js(`document.querySelector('.pk-app:not([disabled])').click()`); await wait(200); pk.addLabel = await js(`document.querySelector('.pk-add').textContent`);
        await shot('selftest-picker-selected.png');
        await js(`document.querySelector('.pk-add').click()`); await wait(1500);
        pk.added = (await js(`HiveUI.state.folders.find(f => f.id === '${ids[1]}').items.length`)) - before; pk.closed = !(await js(`!!HivePicker.el`));
        pk.escClosesOnlyPicker = await (async () => { await js(`document.querySelector('.panel.on .add-apps').click()`); await wait(1200);
          await js(`document.querySelector('.pk-search input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(300);
          return !(await js(`!!HivePicker.el`)) && await js(`!!document.querySelector('.panel.on')`); })();
        R.picker = pk; await js(`HiveUI.closeFolder()`); await wait(800); }
    } catch (e) { R.error = e.stack || String(e); }
    R.platform = process.platform + '-' + process.arch; fs.writeFileSync(path.join(DATA_DIR, 'selftest.json'), JSON.stringify(R, null, 1)); log('[test] done'); app.quit();
  });
};
