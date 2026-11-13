// Sorts desktop items into Hive's starter folders by name/type (owner's list, 2026-11-13). Order matters: first match wins,
// and Misc is always last: it holds what nothing else claimed, waiting to be sorted.
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.HiveCategorize = factory(); })(this, function () {
  const SHORTCUT = ['.lnk', '.url', '.exe', '.appref-ms', '.app', '.webloc', '.inetloc', '.alias']; // Windows + macOS apps and shortcuts
  const RULES = [
    // Games before Tools so game launchers (Steam, Epic) land here; folders are never games
    { name: 'Games', color: 'peach', test: (n, ext, target) => ext !== '' && (/call of duty|black flag|dawnwalker|\bgames?\b|epic games|battle\.net|riot client|minecraft|fortnite|valorant|^roblox$|^roblox player|^steam$|ea app|ubisoft|gog galaxy|xbox|rockstar|league of legends|overwatch|counter-strike|apex legends|genshin/i.test(n) || /^steam:\/\/rungameid|^com\.epicgames/i.test(target)) },
    // Tools: video/photo editors, local AI agents and models, everyday utilities
    { name: 'Tools', color: 'butter', test: n => /\bai\b|claude|chatgpt|codex|ollama|honcho|lm studio|comfyui|pattern lab|copilot|coder|privatelm|davinci|resolve|premiere|after effects|capcut|blender|photoshop|krita|gimp|paint\.net|audacity|\bobs\b|handbrake|figma|downloader|jdownloader|7-zip|winrar|g hub|logitech|razer|corsair|powertoys|windhawk|everything|ccleaner|settings|control panel|task manager|\bmsi\b|nvidia|geforce|radeon/i.test(n) },
    { name: 'Media', color: 'rose', test: n => /youtube|spotify|music|tiktok|instagram|netflix|disney|prime video|hulu|\bvlc\b|plex|twitch|crunchyroll|anime|ani\.pm|wallpaper engine|podcast|soundcloud|apple tv/i.test(n) },
    { name: 'Social', color: 'sky', test: n => /discord|slack|\bteams\b|telegram|whatsapp|zoom|messenger|signal|reddit|facebook|snapchat|twitter|^x$|threads|skype/i.test(n) },
    { name: 'Development', color: 'lavender', test: n => /roblox studio|visual studio|vs ?code|android studio|unity|unreal|godot|github|\bgit\b|python|node\.?js|docker|terminal|powershell|\bcmd\b|command prompt|pycharm|intellij|jetbrains|arduino|postman|rojo|opencode|cursor|windsurf|sublime|notepad\+\+/i.test(n) },
    { name: 'Web', color: 'aqua', test: (n, ext, target) => /chrome|edge|firefox|brave|opera|vivaldi|browser|gmail|outlook|google/i.test(n) || (/^\.(url|webloc|inetloc)$/.test(ext) && /^https?:/i.test(target)) },
    // loose documents, pictures, zips and folders (anything that is not an app or a shortcut)
    { name: 'General files', color: 'sage', test: (n, ext) => !SHORTCUT.includes(ext) },
    { name: 'Misc', color: 'lilac', test: () => true },
  ];
  // The eight starter honeycombs plus one blank folder the owner names themself (nine fills the default Corner cluster).
  const STARTERS = RULES.map(r => r.name);
  function ruleFor(it) { const n = it.name, ext = (it.ext || '').toLowerCase(), target = it.target || ''; return RULES.find(r => r.test(n, ext, target)); }
  function categorize(items) {
    const groups = new Map();
    for (const it of items) { const rule = ruleFor(it);
      if (!groups.has(rule.name)) groups.set(rule.name, { name: rule.name, color: rule.color, items: [] });
      groups.get(rule.name).items.push(it); }
    return RULES.map(r => groups.get(r.name)).filter(Boolean);
  }
  // ---- your own folders (Organize dialog, 2026-11-13): any names; each item goes to the folder that fits best ----
  // a folder's name tells Hive which kind of thing it holds; "Misc", "Junk", "To sort"... catch everything else
  const KINDS = [
    ['Misc', /misc|junk|unsort|to ?sort|tbd|to be|catch|inbox|leftover/],
    ['Games', /game|gaming|play|steam|epic|fun|arcade/],
    ['Development', /dev|code|coding|program|build|project|engineer|script/],
    ['Media', /media|music|video|watch|stream|entertain|movie|film|tv|anime|listen/],
    ['Social', /social|chat|friend|messag|talk|comm|call/],
    ['Web', /web|browser|internet|online|site|surf/],
    ['General files', /file|doc|general|download|picture|photo|image|paper|school|work/],
    ['Tools', /tool|util|apps?$|program|\bai\b|edit|creat|design|art|studio|system/],
  ];
  const kindOf = name => { const n = String(name || '').toLowerCase(); const k = KINDS.find(([, re]) => re.test(n)); return k ? k[0] : /other|random|stuff|later|whatever|extra/.test(n) ? 'Misc' : null; }; // 'Gaming stuff' is games; plain 'Stuff' is a catch-all
  const isCatchAll = name => kindOf(name) === 'Misc';
  const words = s => String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 3);
  // items: [{ path, name, cat }]; folders: [{ name }] -> Map(path -> folder name, or null to leave it on the desktop)
  function assign(items, folders) {
    const fs = folders.filter(f => String(f.name || '').trim()).map(f => ({ name: f.name.trim(), kind: kindOf(f.name), words: words(f.name) }));
    const catchAll = fs.find(f => f.kind === 'Misc'), out = new Map();
    for (const it of items) {
      const iw = words(it.name);
      const byName = fs.find(f => f.kind !== 'Misc' && f.words.some(w => iw.includes(w) || (w.length >= 4 && String(it.name).toLowerCase().includes(w))));
      const byKind = fs.find(f => f.kind && f.kind === it.cat && f.kind !== 'Misc');
      out.set(it.path, (byName || byKind || catchAll || {}).name || null);
    }
    return out;
  }
  const colorFor = name => { const k = kindOf(name), r = k && RULES.find(x => x.name === k); return r ? r.color : null; };
  return { categorize, ruleFor, RULES, STARTERS, assign, kindOf, isCatchAll, colorFor };
});
