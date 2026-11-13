// Desktop import + tidy (owner request 2026-11-13). Sorts what is on the desktop into Hive's honeycombs and clears the desktop:
//  - shortcuts (.lnk/.url): Hive keeps its own copy (desktop-items); the desktop original is parked in <data>\desktop-removed
//  - apps, files and folders: moved into Documents\Hive\<category>\ (loose documents share one "Desktop files" folder,
//    an .exe takes its same-named neighbours with it) and every shortcut that pointed at the old place is rewritten and re-checked
// Nothing is ever deleted. Each run writes last-import.json so "Undo last import" puts everything back.
module.exports = function organizer({ app, shell, fs, path, crypto, log, DATA_DIR, STORE, describe, freeName, shellNotify, categorize, RULES, colorFor, P }) {
  const TEST = !!(process.env.HIVE_TEST || process.env.HIVE_DATA); // tests only ever touch scratch folders inside the data dir
  const desktops = () => TEST ? [path.join(DATA_DIR, 'test-desktop')] : P.desktopDirs();
  const filesRoot = () => TEST ? path.join(DATA_DIR, 'test-documents', 'Hive') : path.join(app.getPath('documents'), 'Hive');
  const PARK = path.join(DATA_DIR, 'desktop-removed'), UNDO = path.join(DATA_DIR, 'last-import.json');
  const scanDirs = () => TEST ? [STORE, ...desktops(), filesRoot(), path.join(DATA_DIR, 'test-startmenu'), path.join(DATA_DIR, 'test-applications')] : [STORE, ...desktops(), filesRoot(), ...P.shortcutDirs()];
  const low = p => path.resolve(p).toLowerCase();
  const isShortcut = p => P.isShortcut(p);
  const id = () => crypto.randomBytes(5).toString('hex');
  const safeName = s => String(s).replace(/[\\/:*?"<>|]/g, '_').replace(/[. ]+$/, '').slice(0, 80) || 'Item';
  const exists = p => { try { fs.lstatSync(p); return true; } catch (e) { return false; } };
  const hiveExe = low(process.execPath);

  // what is on the desktop right now (top level only), described and categorised
  function scan() {
    const out = [];
    for (const d of desktops()) { let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { continue; }
      for (const e of es) { if (/^desktop\.ini$|^thumbs\.db$/i.test(e.name) || e.name.startsWith('~$') || e.name.startsWith('.')) continue;
        out.push(path.join(d, e.name)); } }
    return describe(out).map(d => {
      let dir = false; try { dir = !isShortcut(d.path) && !P.isBundle(d.path) && fs.statSync(d.path).isDirectory(); } catch (e) {} // a Mac .app is an app, not a folder
      if (dir) d.ext = ''; d.dir = dir; d.publicDesk = !TEST && P.isSharedDesktop(path.dirname(d.path));
      return d;
    }).filter(d => !(d.target && low(d.target) === hiveExe) && !/^hive$/i.test(d.name)); // Hive's own shortcut stays put
  }
  const keyOf = d => d.target ? 't:' + d.target.toLowerCase() + '|' + (d.args || '').toLowerCase() : 'n:' + (d.name || '').toLowerCase() + '|' + (d.ext || '');
  // items already in Hive: matched by file, and by what a shortcut opens, so a renamed or re-copied shortcut still counts
  function knownIndex(known) {
    const byKey = new Map();
    const paths = known.map(k => k.path).filter(p => p && !/^[a-z][a-z0-9+.-]*:\/\//i.test(p) && exists(p)), desc = describe(paths);
    known.forEach(k => { if (k.path) byKey.set('p:' + k.path.toLowerCase(), k); if (k.target) byKey.set('t:' + k.target.toLowerCase() + '|', k); });
    desc.forEach((d, i) => { const k = known.find(x => x.path === paths[i]); if (k) byKey.set(keyOf(d), k); });
    return byKey;
  }
  function plan(known = [], only = null) {
    const kn = knownIndex(known); let items = scan();
    for (const d of items) { const hit = kn.get('p:' + d.path.toLowerCase()) || kn.get(keyOf(d)) || (d.target && kn.get('t:' + d.target.toLowerCase() + '|'));
      d.existing = hit ? hit.id || true : null; }
    // an .exe takes the files it needs with it, so it still runs after the move: neighbours that share its name
    // (Game.exe + Game.dll + Game_Data), and app data (dlls, paks, configs, data/bin/assets folders) when it is the only app there.
    // With several loose apps and no name match, app data stays put rather than guessing which app owns it.
    const exes = items.filter(d => d.ext === '.exe');
    const DEP_EXT = /^\.(dll|pak|dat|ini|cfg|bin|so|vpk|asar|json|xml|lua|sav|db|bundle|assets|resource|resources|manifest|config|pdb|ocx|sys|ttf|wad|big|arc|rpf)$/i;
    const DEP_DIR = /_data$|^(data|bin|lib|libs|assets?|resources?|plugins?|mods?|saves?|content|locales?|runtime|engine|redist|binaries|game|config)$/i;
    for (const d of items) { if (d.ext === '.exe' || isShortcut(d.path) || d.ext === '.appref-ms') continue;
      const here = exes.filter(x => low(path.dirname(x.path)) === low(path.dirname(d.path)));
      let owner = here.find(x => x.name.length >= 3 && d.name.toLowerCase().startsWith(x.name.toLowerCase()));
      const looksLikeAppData = d.dir ? DEP_DIR.test(d.name) : DEP_EXT.test(d.ext);
      if (!owner && looksLikeAppData) { if (here.length === 1) owner = here[0]; else if (here.length > 1) d.keep = 'an app on the desktop may need it'; }
      if (owner) { d.companionOf = owner.path; (owner.companions = owner.companions || []).push(d); } }
    if (only) { const want = new Set(only.map(p => low(p))); items = items.filter(d => want.has(low(d.path)) || (d.companionOf && want.has(low(d.companionOf)))); }
    const groups = categorize(items).map(g => ({ name: g.name, color: g.color, items: g.items }));
    for (const g of groups) for (const d of g.items) d.cat = g.name;
    return { items, groups };
  }
  function preview(known) {
    const { items, groups } = plan(known);
    return { total: items.length, added: items.filter(d => !d.existing && !d.companionOf).length, dupes: items.filter(d => d.existing).length,
      shortcuts: items.filter(d => isShortcut(d.path)).length, moved: items.filter(d => !isShortcut(d.path)).length,
      adminOnly: items.filter(d => d.publicDesk).length, root: filesRoot(), rootLabel: filesRoot().replace(require('os').homedir() + path.sep, ''),
      groups: groups.map(g => ({ name: g.name, color: g.color, count: g.items.filter(d => !d.companionOf).length, sample: g.items.filter(d => !d.companionOf).slice(0, 4).map(d => d.name) })).filter(g => g.count),
      // every item, so the dialog can re-sort them live into whatever folders you name
      items: items.filter(d => !d.companionOf).map(d => ({ path: d.path, name: d.name, cat: d.cat, existing: !!d.existing, keep: d.keep || null, withFiles: (d.companions || []).length })) };
  }

  // ---- moving, with a record of every step ----
  function move(from, toDir, moves, problems, kind) {
    try { fs.mkdirSync(toDir, { recursive: true }); const to = freeName(toDir, path.basename(from)); fs.renameSync(from, to);
      if (!exists(to) || exists(from)) throw new Error('move could not be confirmed');
      moves.push({ from, to, kind }); shellNotify(0x4 /* SHCNE_DELETE */, from); return to;
    } catch (e) { problems.push({ name: path.basename(from), why: e.code === 'EXDEV' ? 'on a different drive' : e.code === 'EPERM' || e.code === 'EACCES' ? (P.id === 'mac' ? 'macOS has not allowed Hive into this folder (System Settings > Privacy & Security > Files and Folders)' : 'needs admin rights') : e.code === 'EBUSY' ? 'in use' : e.message });
      log('import: could not move', from, e.message); return null; }
  }
  const under = (p, from) => { const a = p.toLowerCase(), b = from.toLowerCase(); return a === b || a.startsWith(b.endsWith(path.sep) ? b : b + path.sep); };
  const remapWith = list => p => { if (!p || /^[a-z][a-z0-9+.-]*:\/\//i.test(p)) return p; for (const m of list) if (under(p, m.from)) return m.to + p.slice(m.from.length); return p; };
  // old paths written inside text (shortcut arguments, .url files), with \ or / separators
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const remapText = list => t => { if (!t) return t; let o = t;
    for (const m of list) for (const [from, to] of [[m.from, m.to], [m.from.replace(/\\/g, '/'), m.to.replace(/\\/g, '/')], [encodeURI(m.from.replace(/\\/g, '/')), encodeURI(m.to.replace(/\\/g, '/'))]])
      o = o.replace(new RegExp(reEsc(from) + '(?=$|[\\\\/"\'\\s;,<])', 'gi'), () => to);
    return o; };
  function lnkFiles(dir, depth, out) { let es = []; try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return out; }
    for (const e of es) { const f = path.join(dir, e.name); if (e.isDirectory() && depth > 0 && !/\.app$/i.test(e.name)) lnkFiles(f, depth - 1, out); else if (P.isShortcutEntry(e, dir)) out.push(f); } return out; }
  // every shortcut that opened something we moved is pointed at the new place, then read back and checked
  function fixShortcuts(list) {
    const fixed = [], broken = [], map = remapWith(list), text = remapText(list), seen = new Set();
    for (const dir of scanDirs()) for (const f of lnkFiles(dir, 4, [])) { if (seen.has(f.toLowerCase())) continue; seen.add(f.toLowerCase());
      if (P.isTextShortcut(f)) { // internet shortcuts (.url / .webloc): file:/// links and IconFile= lines
        let t; try { t = fs.readFileSync(f, 'utf8'); } catch (e) { continue; } if (P.textShortcutEditable && !P.textShortcutEditable(t)) continue; const nt = text(t); if (nt === t) continue;
        try { fs.writeFileSync(f, nt); if (fs.readFileSync(f, 'utf8') !== nt) throw new Error('could not rewrite'); fixed.push({ file: f, text: t }); }
        catch (e) { broken.push({ name: path.basename(f, path.extname(f)), why: e.message }); } continue; }
      let s; try { s = P.readShortcut(f); } catch (e) { continue; }
      const nt = map(s.target), ni = map(s.icon), na = text(s.args || '');
      // "Start in" that was the app's own folder follows the app (a game started from the wrong folder can't find its files)
      const nc = s.cwd && nt !== s.target && low(s.cwd) === low(path.dirname(s.target)) ? path.dirname(nt) : map(s.cwd);
      if (nt === s.target && nc === s.cwd && ni === s.icon && na === (s.args || '')) continue;
      const before = { target: s.target, cwd: s.cwd, icon: s.icon, iconIndex: s.iconIndex, args: s.args || '' };
      try { const ok = P.writeShortcut(f, { target: nt, cwd: nc || '', icon: ni || '', iconIndex: s.iconIndex || 0, args: na });
        const back = ok && P.readShortcut(f);
        // double check: the shortcut now says the new place, and the new place is really there
        const ba = back ? back.args || '' : '', argsOk = ba === na || (ba.length >= 250 && na.startsWith(ba)); // Windows reads back only ~260 characters of arguments
        if (!back || low(back.target) !== low(nt) || !exists(nt) || !argsOk || (nc && !exists(nc))) throw new Error('shortcut still points at the old place');
        fixed.push({ file: f, before, after: { target: nt, cwd: nc, icon: ni, iconIndex: s.iconIndex, args: na } });
      } catch (e) { broken.push({ name: path.basename(f, path.extname(f)), why: e.message || 'needs admin rights' }); log('import: shortcut fix failed', f, e.message);
        try { P.writeShortcut(f, before); } catch (err) {} } // never leave a half-fixed shortcut
    }
    return { fixed, broken };
  }

  async function run(known, { organize = true, starters = false, only = null, assign = null } = {}, icons) {
    let { items, groups } = plan(known, only); const moves = [], problems = [], itemRemap = [], added = [], created = [];
    const root = filesRoot(), stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19), parkDir = path.join(PARK, stamp);
    if (assign) { const by = new Map(), skip = []; let k = 0; const spare = ['peach', 'butter', 'mint', 'sky', 'lavender', 'rose', 'sage', 'lilac', 'aqua', 'coral'];
      for (const d of items) { if (d.companionOf) continue; const name = assign[d.path];
        if (!name) { skip.push(d.name); continue; }
        if (!by.has(name)) by.set(name, { name, color: (colorFor && colorFor(name)) || spare[k++ % spare.length], items: [] });
        by.get(name).items.push(d); }
      groups = [...by.values()]; if (skip.length) log('import: left on the desktop (no folder):', skip.length); }
    const looseItems = new Set();
    for (const g of groups) {
      const cat = path.join(root, safeName(g.name)), looseDir = path.join(cat, 'Desktop files');
      for (const d of g.items) {
        if (d.companionOf) continue; // travels with its .exe
        if (organize && d.keep) { problems.push({ name: d.name, why: d.keep }); continue; } // left where it is
        let p = d.path;
        if (organize) {
          if (isShortcut(d.path)) { // Hive keeps its own copy; the desktop original is parked (never deleted)
            fs.mkdirSync(STORE, { recursive: true });
            const inStore = low(path.dirname(d.path)) === low(STORE);
            const copy = inStore ? d.path : freeName(STORE, path.basename(d.path));
            try { if (!inStore) P.copyShortcut(d.path, copy); } catch (e) { problems.push({ name: d.name, why: e.message }); continue; }
            created.push(copy); p = copy; itemRemap.push({ from: d.path, to: copy });
            if (!move(d.path, parkDir, moves, problems, 'park')) { /* left on the desktop (e.g. shared desktop needs admin) */ }
          } else if (d.ext === '.exe' && d.companions && d.companions.length) { // an app with its files: keep them together
            const box = freeName(cat, safeName(d.name)); const to = move(d.path, box, moves, problems, 'file');
            if (to) { p = to; itemRemap.push({ from: d.path, to }); for (const c of d.companions) { const ct = move(c.path, box, moves, problems, 'file'); if (ct) itemRemap.push({ from: c.path, to: ct }); } }
          } else if (!d.dir && d.cat === 'General files') { // loose documents share one "Desktop files" folder in their honeycomb
            const to = move(d.path, looseDir, moves, problems, 'file');
            if (to) { itemRemap.push({ from: d.path, to }); p = looseDir; if (!d.existing) { if (looseItems.has(looseDir)) continue; looseItems.add(looseDir); } }
          } else { const to = move(d.path, cat, moves, problems, 'file'); if (to) { p = to; itemRemap.push({ from: d.path, to }); } }
        }
        if (d.existing) continue; // already in Hive: tidied, not added twice
        if (p === looseDir && known.some(k => k.path && low(k.path) === low(looseDir))) continue; // the shared folder is already an item
        added.push({ group: g.name, color: g.color, item: { id: id(), name: p === looseDir ? 'Desktop files' : d.name, path: p, target: d.target || '' } });
      }
    }
    const fileMoves = moves.filter(m => m.kind === 'file'), sc = fileMoves.length ? fixShortcuts(fileMoves) : { fixed: [], broken: [] };
    // second check: everything Hive now shows must exist, and every move must have landed
    const missing = added.filter(a => !/^[a-z][a-z0-9+.-]*:\/\//i.test(a.item.path) && !exists(a.item.path)).map(a => a.item.name);
    moves.forEach(m => { if (!exists(m.to)) missing.push(path.basename(m.to)); });
    const ic = icons ? await icons(added.map(a => a.item.path)) : {};
    added.forEach(a => { a.item.icon = ic[a.item.path] || ''; a.item.target = remapWith(itemRemap)(a.item.target); });
    // folders: one per category that got something (all eight on first run), merged by name in the page
    const names = starters ? RULES.map(r => ({ name: r.name, color: r.color })) : [];
    for (const g of groups) if (!names.some(n => n.name === g.name)) names.push({ name: g.name, color: g.color });
    const out = names.map(n => ({ name: n.name, color: n.color, items: added.filter(a => a.group === n.name).map(a => a.item) })).filter(g => starters || g.items.length);
    if (organize && (moves.length || added.length)) {
      try { const runs = readRuns(); runs.push({ when: new Date().toISOString(), moves, fixed: sc.fixed, created, addedIds: added.map(a => a.item.id), itemRemap });
        fs.writeFileSync(UNDO, JSON.stringify({ runs: runs.slice(-10) }, null, 1)); } catch (e) { log('import: undo record failed', e.message); }
    }
    if (moves.length) desktops().forEach(d => shellNotify(0x1000 /* SHCNE_UPDATEDIR */, path.join(d, 'x')));
    const report = { added: added.length, tidied: items.filter(d => d.existing).length, moved: moves.filter(m => m.kind === 'file').length, parked: moves.filter(m => m.kind === 'park').length,
      fixedShortcuts: sc.fixed.length, problems: [...problems, ...sc.broken, ...missing.map(n => ({ name: n, why: 'not found after moving' }))], root, canUndo: organize && fs.existsSync(UNDO) };
    log('import:', JSON.stringify({ ...report, problems: report.problems.length }));
    return { folders: out, itemRemap, report };
  }

  function readRuns() { try { const j = JSON.parse(fs.readFileSync(UNDO, 'utf8')); return Array.isArray(j.runs) ? j.runs : j.moves ? [j] : []; } catch (e) { return []; } }
  function undo() {
    const runs = readRuns(), rec = runs.pop(); if (!rec) return { ok: false, why: 'Nothing to undo.' };
    const back = [], problems = [];
    for (const m of [...rec.moves].reverse()) { try { if (!exists(m.to)) throw new Error('missing');
      const to = exists(m.from) ? freeName(path.dirname(m.from), path.basename(m.from)) : m.from; fs.mkdirSync(path.dirname(to), { recursive: true }); fs.renameSync(m.to, to);
      back.push({ from: m.to, to }); shellNotify(0x2 /* SHCNE_CREATE */, to); } catch (e) { problems.push({ name: path.basename(m.from), why: e.message }); } }
    for (const f of rec.fixed || []) { try { if (f.text != null) fs.writeFileSync(f.file, f.text);
      else P.writeShortcut(f.file, f.before); } catch (e) { problems.push({ name: path.basename(f.file), why: e.message }); } }
    // shortcuts the import added to Hive's own folder are only removed if nothing else in Hive still uses them (the page decides)
    try { if (runs.length) fs.writeFileSync(UNDO, JSON.stringify({ runs }, null, 1)); else fs.rmSync(UNDO, { force: true }); } catch (e) {}
    back.forEach(b => ignoreOnce(b.to)); // things put back on the desktop are not new
    // clear empty folders the import left in Documents\Hive
    const prune = d => { try { for (const e of fs.readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) prune(path.join(d, e.name)); if (!fs.readdirSync(d).length && low(d) !== low(filesRoot())) fs.rmdirSync(d); } catch (e) {} };
    prune(filesRoot());
    desktops().forEach(d => shellNotify(0x1000, path.join(d, 'x')));
    log('import undone:', back.length, 'moved back,', problems.length, 'problems');
    return { ok: true, remap: back.filter(b => !rec.moves.find(m => m.to === b.from && m.kind === 'park')), removeIds: rec.addedIds || [], created: rec.created || [], restored: back.length, problems };
  }
  const canUndo = () => readRuns().length > 0;

  // ---- new things on the desktop (installers, downloads): tell the page so it can offer to sort them ----
  const ignored = new Map(); // path -> until (Hive's own drops and undo restores are not "new")
  function ignoreOnce(p, ms = 30000) { ignored.set(low(p), Date.now() + ms); }
  const partial = /\.(crdownload|part|partial|tmp|download|!ut|opdownload)$/i;
  function watch(onNew) {
    let timer = null; const pending = new Set(), known = new Set();
    for (const d of desktops()) { try { fs.readdirSync(d).forEach(n => known.add(low(path.join(d, n)))); } catch (e) {} }
    const flush = () => { timer = null; const now = Date.now(), fresh = [];
      for (const p of pending) { const k = low(p); if (known.has(k) || !exists(p)) continue; known.add(k);
        const until = ignored.get(k); if (until && until > now) continue;
        const n = path.basename(p); if (partial.test(n) || n.startsWith('~$') || /^desktop\.ini$|^thumbs\.db$/i.test(n) || /^(Screenshot|Screen Recording) /i.test(n) || n.startsWith('.')) { known.delete(k); continue; }
        fresh.push(p); }
      pending.clear();
      if (!fresh.length) return;
      const { items, groups } = plan([], fresh);
      const out = groups.flatMap(g => g.items.filter(d => !d.companionOf).map(d => ({ name: d.name, path: d.path, group: g.name })));
      if (out.length) onNew(out); };
    for (const d of desktops()) { try { fs.mkdirSync(d, { recursive: true }); fs.watch(d, (ev, name) => { if (!name) return; const p = path.join(d, String(name));
        if (!exists(p)) { known.delete(low(p)); return; } pending.add(p); clearTimeout(timer); timer = setTimeout(flush, 3500); }); } catch (e) { log('desktop watch failed', d, e.message); } }
  }
  return { preview, run, undo, canUndo, filesRoot, watch, ignoreOnce };
};
