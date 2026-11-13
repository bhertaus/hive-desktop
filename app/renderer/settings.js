// Hive Settings window. Style previews use the same hexagon renderer as the desktop, so what you see is what you get.
(function () {
  const Geo = window.HiveGeo, Styles = window.HiveStyles, api = window.hiveSettings, $ = s => document.querySelector(s);
  const FONTS = ['Outfit', 'Nunito']; // the two clearest; the others looked like near-copies
  const SQ3 = Math.sqrt(3), BG = '#18282b';
  const html = value => String(value).replace(/[&<>\"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;' }[c]));
  let state = null;

  function styleCard(set) {
    const cells = [[0, 0], [-1, 1], [0, 1], [-2, 1], [-1, 2]], R = 74, Rc = R + 4, ox = 470, oy = 70;
    const hexes = cells.map(([q, r], i) => { const p = Geo.cellToPx(q, r, Rc);
      return Styles.hexSvg(set, Styles.colours(set.id, i * 2, i, cells.length), { R, round: 10, index: i, cls: 'mini', xy: [ox + p.x - R, oy + p.y - R * SQ3 / 2] }); }).join('');
    return `<svg viewBox="0 0 560 400"><rect width="560" height="400" fill="${BG}"/>${hexes}</svg><span>${set.name}</span>${set.note ? `<small>${set.note}</small>` : ''}`;
  }
  // shape previews: flat hexes in the current style's colours (keeps 28 previews light)
  function flatHex(cx, cy, r, colour) {
    const pts = [...Array(6).keys()].map(k => (cx + r * Math.cos(k * Math.PI / 3)).toFixed(1) + ',' + (cy + r * Math.sin(k * Math.PI / 3)).toFixed(1)).join(' ');
    return `<polygon points="${pts}" fill="${colour}"/>`;
  }
  function shapeCard(id, shape, n, given, look) {
    const pos = given || Geo.shapePositions(id, n), st = look && look.style && Styles.SETS.some(x => x.id === look.style) ? look.style : state.settings.style;
    const xs = pos.map(p => p.x), ys = pos.map(p => p.y), w = Math.max(...xs) - Math.min(...xs) + 2, hgt = Math.max(...ys) - Math.min(...ys) + SQ3;
    const sc = Math.min(150 / w, 84 / hgt, 13), ox = 160 - 8 - sc, oy = 8 + sc * SQ3 / 2;
    const hexes = pos.map((p, i) => { const lc = look && look.colors && look.colors[i]; let c = Styles.colours(st, lc ? lc.slot : i, i, pos.length, (lc && lc.hex) || undefined); const k = Styles.get(st).kind;
      const col = ['neon', 'rim', 'gloss', 'dot', 'glass', 'crt'].includes(k) ? Styles.mix(c.base, '#1b1e24', .45) : c.base;
      return flatHex(ox + p.x * sc, oy + (p.y - Math.min(...ys)) * sc, sc * .92, col); }).join('');
    const extra = shape.ideal && shape.ideal > state.folders.length ? ` · best with ${shape.ideal} folders` : '';
    return `<svg viewBox="0 0 160 100"><rect width="160" height="100" fill="${BG}"/>${hexes}</svg><span>${html(shape.name)}</span><small>${html(shape.hint)}${extra}</small>`;
  }
  // every heading folds its section open or shut, and Settings remembers which
  let shut = {}; try { shut = JSON.parse(localStorage.getItem('hive.shut') || '{}'); } catch (e) {}
  const fold = (wrap, head, key) => { const update = () => { wrap.classList.toggle('shut', !!shut[key]); head.setAttribute('aria-expanded', String(!shut[key])); };
    update(); head.classList.add('fold'); head.setAttribute('role', 'button'); head.tabIndex = 0;
    const toggle = () => { shut[key] = !shut[key]; update(); try { localStorage.setItem('hive.shut', JSON.stringify(shut)); } catch (e) {} };
    head.onclick = toggle; head.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } }; };
  function group(box, title) { const w = document.createElement('div'); w.className = 'grp'; const h = document.createElement('h3'); h.textContent = title; const g = document.createElement('div'); g.className = 'cards';
    w.append(h, g); box.append(w); fold(w, h, box.id + ':' + title); return g; }
  const showPage = page => {
    document.querySelectorAll('.settings-nav .nav-item').forEach(b => { const on = b.dataset.page === page; b.classList.toggle('on', on); b.setAttribute('aria-current', on ? 'page' : 'false'); });
    document.querySelectorAll('.settings-pages > section').forEach(s => { s.hidden = s.dataset.page !== page; });
    try { localStorage.setItem('hive.settingsPage', page); } catch (e) {}
  };
  document.querySelectorAll('.settings-nav .nav-item').forEach(b => b.onclick = () => showPage(b.dataset.page));
  let page = 'appearance'; try { page = localStorage.getItem('hive.settingsPage') || page; if (page === 'behavior') page = 'settings'; } catch (e) {}
  showPage(page);
  const guided = { settings: false, editor: false };
  function showGuide(kind, force = false) {
    if (guided[kind] && !force) return; guided[kind] = true;
    const flag = kind === 'settings' ? 'settingsTourSeen' : 'editorTourSeen';
    const steps = kind === 'settings' ? [
      ['Choose a look', 'Each card previews the material and colours. Click once to apply a style; click the selected style again to open its colour editor.', '#styles .card.on'],
      ['Try a new layout', 'Shape cards preview different honeycomb patterns. One click applies the pattern. Click the selected shape again to edit and save your own arrangement.', '#shapes .card.on'],
      ['Everything applies as you go', 'You can return to the desktop at any time. When you open Customize, Hive will show a short guide to colours, multi-select, and arranging hexagons.', '.settings-nav']
    ] : [
      ['Select one or more folders', 'Click a hexagon to select it. Select several to recolour them together. With none selected, changes apply to every folder.', '#editor svg.ed-hexes'],
      ['Change the colour', 'Use a style colour, choose any colour, or try a preset. Text colour controls help keep folder names readable.', '#editor .ed-row:has(.sw[data-slot])'],
      ['Arrange safely', 'Drag a hexagon to move it. Your layout and colours stay in a preview until you choose Apply to desktop; Save as my pattern keeps a reusable copy.', '#editor .layout']
    ];
    // one tour at a time: a new tour (e.g. Customize, opened mid Settings tour) replaces the one showing
    document.querySelectorAll('.guide-layer.tour').forEach(l => { l.remove(); document.querySelectorAll('.guide-target').forEach(x => x.classList.remove('guide-target')); });
    let at = 0; const layer = document.createElement('div'); layer.className = 'guide-layer tour'; document.body.append(layer);
    const draw = () => {
      document.querySelectorAll('.guide-target').forEach(x => x.classList.remove('guide-target'));
      const [title, copy, sel] = steps[at], target = document.querySelector(sel); if (target) { target.classList.add('guide-target'); target.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
      layer.innerHTML = `<article class="guide-bubble" role="dialog" aria-modal="true"><div class="guide-kicker"><span>⬡</span> ${kind === 'settings' ? 'SETTINGS TOUR' : 'CUSTOMIZE TOUR'} <small>${at + 1} / ${steps.length}</small></div><h3>${title}</h3><p>${copy}</p><div class="guide-progress">${steps.map((_, i) => `<i class="${i === at ? 'on' : i < at ? 'past' : ''}"></i>`).join('')}</div><footer><button data-guide="skip">${at === steps.length - 1 ? 'Done' : 'Skip'}</button><button class="guide-next" data-guide="next">${at === steps.length - 1 ? 'Explore Hive' : 'Continue'}</button></footer></article>`;
      layer.querySelector('[data-guide="skip"]').onclick = done;
      layer.querySelector('[data-guide="next"]').onclick = () => { if (at === steps.length - 1) done(); else { at++; draw(); } };
      layer.querySelector('.guide-next').focus();
      const place = () => { // the bubble sits clear of what it explains: below it, or above when there's no room
        const b = layer.querySelector('.guide-bubble'); if (!b) return; if (!target) { b.style.cssText = ''; return; }
        const gs = target.tagName === 'svg' ? [...target.querySelectorAll('g[data-id]')].map(g => g.getBoundingClientRect()) : [], r = gs.length ? { top: Math.min(...gs.map(x => x.top)), bottom: Math.max(...gs.map(x => x.bottom)), left: Math.min(...gs.map(x => x.left)), right: Math.max(...gs.map(x => x.right)), width: Math.max(...gs.map(x => x.right)) - Math.min(...gs.map(x => x.left)) } : target.getBoundingClientRect(), bw = b.offsetWidth, bh = b.offsetHeight, gap = 16, below = r.bottom + gap + bh < innerHeight - 12;
        const top = below ? r.bottom + gap : r.top - gap - bh, left = Math.max(12, Math.min(innerWidth - bw - 12, r.left + r.width / 2 - bw / 2));
        if (top < 12) { b.style.cssText = 'position:fixed;left:' + (r.right + gap + bw < innerWidth ? r.right + gap : Math.max(12, r.left - gap - bw)) + 'px;top:' + Math.max(12, Math.min(innerHeight - bh - 12, r.top)) + 'px'; return; }
        b.style.cssText = 'position:fixed;left:' + left + 'px;top:' + top + 'px'; };
      place(); setTimeout(place, 400);
    };
    const done = () => { document.querySelectorAll('.guide-target').forEach(x => x.classList.remove('guide-target')); layer.remove(); send('setting', [flag, true]); };
    draw();
  }
  function maybeEditorGuide() { if (state && state.settings.tutorialSeen && !state.settings.editorTourSeen) setTimeout(() => showGuide('editor'), 100); }
  function render() {
    const s = state.settings, n = Math.max(3, state.folders.length);
    const S = $('#styles'), SH = $('#shapes'); S.innerHTML = ''; SH.innerHTML = ''; $('#fonts').innerHTML = '';
    for (const g of Styles.GROUPS) { const box = group(S, g); for (const set of Styles.SETS.filter(x => x.group === g)) card(box, styleCard(set), s.style === set.id, () => { if (state.settings.style === set.id) { editId = set.id; sel.clear(); drawEditor(); maybeEditorGuide(); } else send('setting', ['style', set.id]); }); }
    const mine = s.customShapes || [];
    if (mine.length) { const box = group(SH, 'Custom'); for (const c of mine) { card(box, shapeCard(c.id, { name: c.name, hint: c.pos.length + ' hexagons' + (c.colors ? ' · with its colours' : '') }, c.pos.length, c.pos, c), s.shape === c.id, () => state.settings.shape === c.id ? (openLayout(c.id, c.pos, c.name), maybeEditorGuide()) : send('shape', c.id));
      const x = document.createElement('span'); x.className = 'del'; x.title = 'Delete this pattern'; x.textContent = '×'; x.onclick = e => { e.stopPropagation(); if (confirm(`Delete your pattern "${c.name}"?`)) send('deleteShape', c.id); }; box.lastChild.append(x); } }
    for (const g of Geo.SHAPE_GROUPS) { const box = group(SH, g); for (const [id, sh] of Object.entries(Geo.SHAPES).filter(([, x]) => x.group === g && !x.hidden))
      card(box, shapeCard(id, sh, Math.max(n, sh.ideal || n)), s.shape === id, () => state.settings.shape === id ? (openLayout(id, Geo.shapePositions(id, state.folders.length), sh.name), maybeEditorGuide()) : send('shape', id)); }
    for (const f of FONTS) { const b = document.createElement('button'); b.textContent = f.replace(' Variable Display', ''); b.style.fontFamily = `'${f}'`;
      b.className = (s.font || 'Outfit') === f ? 'on' : ''; b.onclick = () => send('setting', ['font', f]); $('#fonts').append(b); }
    $('#showLabels').checked = s.showLabels !== false; $('#showPreviews').checked = !!s.showPreviews; $('#hideDesktopIcons').checked = !!s.hideDesktopIcons; $('#suggestSort').checked = s.suggestSort !== false; $('#startWithWindows').checked = !!s.startWithWindows;
    drawEditor();
    $('#status').textContent = `${Styles.SETS.length} styles · ${Object.values(Geo.SHAPES).filter(x => !x.hidden).length} shapes · ${state.folders.length} folders` + (s.shape === 'custom' ? ' · your own shape' : '');
  }
  // ---------- style editor: your real honeycomb in 2D; pick hexagons, then a colour, a preset or random ----------
  let editId = null, applyPending = null, applyTimer = null, applyMessage = '', mineOpen = false, namingLook = ''; const sel = new Set(), colorDraft = new Map(), textDraft = new Map();
  let draft = null, draftName = '', draftShape = null, frozen = null, dragging = null, justDragged = false; // draft: { id: {x, y} } while arranging
  const clearEditorDrafts = () => { draft = null; colorDraft.clear(); textDraft.clear(); };
  function openLayout(shapeId, pos, name) { // a pattern opens in the editor; the desktop keeps its layout until you choose
    clearEditorDrafts();
    draft = {}; state.folders.forEach((f, i) => { if (pos[i]) draft[f.id] = { x: pos[i].x, y: pos[i].y }; }); draftShape = shapeId; draftName = name || '';
    editId = state.settings.style; sel.clear(); drawEditor(); }
  const posOf = f => (draft && draft[f.id]) || f.pos;
  const hasEditorDraft = () => !!draft || colorDraft.size > 0 || textDraft.size > 0;
  function applyEditorDraft() {
    if (applyPending) return;
    const requestId = 'apply-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    const payload = {
      colors: [...colorDraft].map(([id, c]) => ({ id, ...c })),
      textColors: [...textDraft].map(([style, value]) => ({ style, value })),
      positions: draft ? Object.entries(draft).map(([id, p]) => ({ id, x: p.x, y: p.y })) : null,
      shape: draftShape || 'custom', requestId
    };
    applyPending = requestId; applyMessage = 'Applying your preview to the desktop…';
    clearTimeout(applyTimer); applyTimer = setTimeout(() => {
      if (applyPending !== requestId) return;
      applyPending = null; applyMessage = 'Hive did not confirm the change. Your preview is still here; try Apply again.'; drawEditor();
    }, 8000);
    send('applyEditorDraft', payload); drawEditor();
  }
  const hx2hsl = c => { const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    let h = 0, sa = 0; if (d) { sa = d / (1 - Math.abs(2 * l - 1)); h = (mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60; if (h < 0) h += 360; } return [h, sa * 100, l * 100]; };
  const hsl2hex = (H, S, L) => { S /= 100; L /= 100; const k = n => (n + H / 30) % 12, a = S * Math.min(L, 1 - L),
    c = n => Math.round(255 * (L - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))).toString(16).padStart(2, '0'); return '#' + c(0) + c(8) + c(4); };
  // presets follow each style's own mood (its palette's average strength and brightness), so Pop art stays bright and dark styles stay deep
  let wpCols = null; if (api.wallpaperColors) api.wallpaperColors().then(c => { wpCols = c && c.length ? c : null; if (editId) drawEditor(); }).catch(() => {});
  function presets(set, n) {
    const hs = set.palette.map(p => hx2hsl(p.split('|')[0])), S = hs.reduce((a, x) => a + x[1], 0) / hs.length, L = hs.reduce((a, x) => a + x[2], 0) / hs.length;
    const r = Math.random() * 360, sh = [...Array(10).keys()].sort(() => Math.random() - .5);
    return { 'Original': i => ({ slot: i % 10 }), 'Shuffle': i => ({ slot: sh[i % 10] }), 'Rainbow': i => ({ hex: hsl2hex((r + i * 360 / n) % 360, S, L) }),
      'One colour': i => ({ hex: hsl2hex(r, S, Math.max(12, Math.min(88, L + (i % 5 - 2) * 7))) }), 'Random': () => ({ hex: hsl2hex(Math.random() * 360, S, L) }),
      ...(wpCols ? { 'From wallpaper': i => { const [h, ws, wl] = hx2hsl(wpCols[i % wpCols.length]); return { hex: hsl2hex(h, (S + ws) / 2, (L + wl) / 2) }; } } : {}) };
  }
  function drawEditor() {
    let ov = $('#editor'); if (!editId) { if (ov) ov.remove(); return; }
    if (!ov) { ov = document.createElement('div'); ov.id = 'editor'; document.body.append(ov); ov.onclick = edClick; }
    const set = Styles.get(editId), fs = state.folders.filter(f => posOf(f)), ombre = set.kind === 'ombre', R = 46, sc = R; // positions are in hexagon units
    const xs = fs.map(f => posOf(f).x), ys = fs.map(f => posOf(f).y);
    const box = frozen || { mx: Math.min(...xs) - 1.2, my: Math.min(...ys) - 1.2, W: (Math.max(...xs) - Math.min(...xs) + 2.4) * sc + 2 * R + 20, H: (Math.max(...ys) - Math.min(...ys) + 2.4) * sc + SQ3 * R + 20 };
    const { mx, my, W, H } = box; ov._box = box;
    const hexes = fs.map(f => { const i = state.folders.indexOf(f), cd = colorDraft.get(f.id), slot = cd && cd.slot != null ? cd.slot : f.color,
        custom = cd ? (cd.hex || (cd.slot != null ? null : (f.colors || {})[set.id])) : (f.colors || {})[set.id],
        c = Styles.colours(set.id, slot, i, state.folders.length, custom), p = posOf(f);
      const cx = 10 + R + (p.x - mx) * sc, cy = 10 + R * SQ3 / 2 + (p.y - my) * sc, on = sel.has(f.id);
      return `<g data-id="${f.id}" class="${on ? 'on' : ''}">${Styles.hexSvg(set, c, { R: R * .94, round: 6, index: i, cls: 'mini', xy: [cx - R * .94, cy - R * .94 * SQ3 / 2] })}`
        + `${on ? flatHex(cx, cy, R * .98, 'none').replace('fill="none"', 'fill="none" stroke="#fff" stroke-width="3"') : ''}<text x="${cx}" y="${cy + 4}" fill="${c.ink}">${f.name.replace(/[<&"]/g, '').slice(0, 12)}</text></g>`; }).join('');
    const saved = state.settings.savedColors || [];
    const tc = textDraft.has(set.id) ? textDraft.get(set.id) : ((state.settings.textColors || {})[set.id] || ''), custom = /^#/.test(tc);
    const textRow = `<div class="ed-row"><span>Text</span>${[['', 'Auto'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => `<button class="chip${tc === v ? ' on' : ''}" data-tc="${v}">${l}</button>`).join('')}<label class="chip${custom ? ' on' : ''}" title="Pick any text colour">Custom <input type="color" id="tcPick" value="${custom ? tc : '#ffffff'}"></label></div>`;
    const layoutBar = `<div class="ed-row layout"><span>${draftName ? 'Pattern: ' + draftName.replace(/[<&]/g, '') : 'Preview changes'}</span>
      <small>${applyMessage || 'Colour and layout edits stay in this preview until you apply them.'}</small>
      <button class="chip go" data-act="use"${hasEditorDraft() && !applyPending ? '' : ' disabled'}>${applyPending ? 'Applying…' : 'Apply to desktop'}</button>
      ${draft ? '<button class="chip" data-act="save">Save as my pattern…</button>' : ''}${hasEditorDraft() ? '<button class="chip" data-act="reset">Discard changes</button>' : ''}</div>`;
    // My colours: saved looks (shape + colours + style) one click away; + saves the look on screen right now
    const looks = (state.settings.customShapes || []), hx = s => String(s).replace(/[<&"]/g, '');
    const lookChip = c => { const st = c.style && Styles.SETS.some(x => x.id === c.style) ? c.style : set.id, n = (c.colors || c.pos).length;
      const dots = (c.colors || c.pos.map((_, i) => ({ slot: i % 10 }))).slice(0, 5).map((k, i) => `<i style="background:${Styles.colours(st, k.slot, i, n, k.hex || undefined).base}"></i>`).join('');
      return `<button class="ed-look${state.settings.shape === c.id ? ' on' : ''}" data-look="${c.id}" title="Use ${hx(c.name)} (${n} hexagons)"><span class="ed-dots">${dots}</span>${hx(c.name)}<span class="ed-del" data-del-look="${c.id}" title="Delete">×</span></button>`; };
    const lookCard = c => `<button class="ed-look${state.settings.shape === c.id ? ' on' : ''}" data-look="${c.id}" title="Use ${hx(c.name)}">${shapeCard(c.id, { name: c.name, hint: c.pos.length + ' hexagons' }, c.pos.length, c.pos, c)}<span class="ed-del" data-del-look="${c.id}" title="Delete" aria-label="Delete ${hx(c.name)}">×</span></button>`;
    const mineRow = mineOpen ? `<aside class="ed-mine">${looks.length ? looks.map(lookCard).join('') : '<em>Nothing saved yet.<br>Press <b>+</b> to save the look you see: shape and colours together.</em>'}</aside>` : '';
    const nameRow = namingLook ? `<div class="ed-name"><input id="lookName" maxlength="40" placeholder="Name this look" value="${hx(namingLook)}"><button class="chip go" data-act="lookok">Save</button><button class="chip" data-act="lookcancel">Cancel</button></div>` : '';
    ov.innerHTML = `<div class="ed-box"><header><div class="ed-hl"><b>${set.name}</b><button class="ed-mine-t${mineOpen ? ' open' : ''}" data-act="mine">My colours${looks.length ? `<i>${looks.length}</i>` : ''}<span class="chev">▾</span></button></div>
        <span>${ombre ? 'This style colours by position.' : `Click hexagons to pick them (${sel.size ? sel.size + ' picked' : 'none picked = all'})`}</span>
        <div class="ed-hr"><button class="x">Done</button><button class="ed-plus" data-act="savelook" title="Save this look: shape and colours together" aria-label="Save this look">+</button></div></header>${nameRow}<div class="ed-main${mineOpen ? ' with-mine' : ''}">${mineRow}<div class="ed-body">
      <svg class="ed-hexes" viewBox="0 0 ${W} ${H}" style="max-height:46vh">${hexes}</svg>${layoutBar}${textRow}${ombre ? '' : `
      <div class="ed-row"><span>Style colours</span>${set.palette.map((p, i) => `<button class="sw" data-slot="${i}" style="--sw:${p.split('|')[0]}"></button>`).join('')}</div>
      <div class="ed-row"><span>Any colour</span><input type="color" id="edPick">${saved.map(c => `<button class="sw" data-hex="${c}" style="--sw:${c}"></button>`).join('')}</div>
      <div class="ed-row"><span>Presets</span>${Object.keys(presets(set, 1)).map(k => `<button class="chip" data-p="${k}">${k}</button>`).join('')}</div>`}</div></div></div>`;
    const pk = $('#edPick'); if (pk) { pk.disabled = !!applyPending; pk.onchange = () => apply(() => ({ hex: pk.value })); }
    ov.querySelector('svg.ed-hexes').onpointerdown = edDown;
    const tp = $('#tcPick'); if (tp) { tp.disabled = !!applyPending; tp.onchange = () => { textDraft.set(set.id, tp.value); drawEditor(); }; }
  }
  // drag a hexagon in the editor: same snapping as the desktop (slides along edges, lines up exactly, or sits anywhere)
  function edDown(e) {
    if (applyPending) return;
    const g = e.target.closest('g[data-id]'); if (!g || e.button !== 0) return;
    const svg = e.currentTarget, ov = $('#editor'), f = state.folders.find(x => x.id === g.dataset.id), start = { ...posOf(f) }, R = 46, toSvg = ev => { const m = svg.getScreenCTM().inverse(); return { x: ev.clientX * m.a + ev.clientY * m.c + m.e, y: ev.clientX * m.b + ev.clientY * m.d + m.f }; };
    const p0 = toSvg(e); let moved = false, now = start; frozen = ov._box;
    const move = ev => { const p = toSvg(ev); if (!moved && Math.hypot(p.x - p0.x, p.y - p0.y) < 4) return; moved = true; g.classList.add('dragging');
      const target = { x: start.x + (p.x - p0.x) / R, y: start.y + (p.y - p0.y) / R }, others = state.folders.filter(x => x !== f && posOf(x));
      const hit = others.find(x => (posOf(x).x - target.x) ** 2 + (posOf(x).y - target.y) ** 2 < 0.3); // drop on another hexagon's centre: swap them
      now = hit ? { ...posOf(hit), swap: hit.id } : Geo.snap(target, others.map(posOf), q => !others.some(x => Geo.overlaps(posOf(x), q)));
      g.setAttribute('transform', `translate(${p.x - p0.x} ${p.y - p0.y})`); // the hexagon follows the pointer; the dashed outline shows where it will land
      const b = ov._box, sx = 10 + R + (now.x - b.mx) * R, sy = 10 + R * SQ3 / 2 + (now.y - b.my) * R;
      let sl = svg.querySelector('.slot'); if (!sl) { sl = document.createElementNS('http://www.w3.org/2000/svg', 'polygon'); sl.setAttribute('class', 'slot'); svg.insertBefore(sl, svg.firstChild); }
      sl.setAttribute('points', [...Array(6).keys()].map(k => (sx + R * .97 * Math.cos(k * Math.PI / 3)).toFixed(1) + ',' + (sy + R * .97 * Math.sin(k * Math.PI / 3)).toFixed(1)).join(' ')); };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); frozen = null;
      if (!moved) return; justDragged = true; setTimeout(() => { justDragged = false; }, 0);
      if (!draft) { draft = {}; state.folders.forEach(x => { if (x.pos) draft[x.id] = { ...x.pos }; }); draftShape = null; draftName = ''; }
      if (now.swap) draft[now.swap] = { ...start }; draft[f.id] = { x: now.x, y: now.y }; drawEditor(); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  }
  function apply(fn) { const t = state.folders.filter(f => !sel.size || sel.has(f.id)); t.forEach((f, i) => colorDraft.set(f.id, fn(i))); drawEditor(); }
  const closeEditor = () => { editId = null; clearEditorDrafts(); draftShape = null; draftName = ''; drawEditor(); };
  api.onEditorDraftResult && api.onEditorDraftResult(result => {
    if (!result || result.requestId !== applyPending) return;
    clearTimeout(applyTimer); applyPending = null;
    if (result.ok) { clearEditorDrafts(); draftShape = null; draftName = ''; applyMessage = 'Applied to your desktop.'; }
    else applyMessage = result.message || 'Hive could not apply the preview. Your changes are still here.';
    drawEditor();
    setTimeout(() => { if (!applyPending) { applyMessage = ''; if (editId) drawEditor(); } }, 3500);
  });
  function lookPayload(name) { const style = editId || state.settings.style;
    const colors = state.folders.map(f => { const d = colorDraft.get(f.id); if (d) return { id: f.id, slot: d.slot != null ? d.slot : f.color, hex: d.hex || null };
      return { id: f.id, slot: f.color, hex: (f.colors || {})[style] || null }; });
    return { name, list: Object.entries(draft || {}).map(([id, p]) => ({ id, x: p.x, y: p.y })), colors, style, text: textDraft.get(style) || (state.settings.textColors || {})[style] || null }; }
  function edClick(e) {
    const t = e.target, g = t.closest('[data-id]');
    if (justDragged) return;
    const del = t.closest('[data-del-look]'); if (del) { e.stopPropagation(); const c = (state.settings.customShapes || []).find(x => x.id === del.dataset.delLook); if (c && confirm(`Delete “${c.name}”?`)) send('deleteShape', c.id); return; }
    const lk = t.closest('[data-look]'); if (lk) { const c = (state.settings.customShapes || []).find(x => x.id === lk.dataset.look); if (c && c.style && Styles.SETS.some(x => x.id === c.style)) editId = c.style; clearEditorDrafts(); draftShape = null; send('shape', lk.dataset.look); return; } // applies shape, colours and style together
    const a2 = t.closest('[data-act]'), act2 = a2 && a2.dataset.act;
    if (act2 === 'mine') { mineOpen = !mineOpen; drawEditor(); return; }
    if (act2 === 'savelook') { const base = (Styles.SETS.find(x => x.id === (editId || state.settings.style)) || { name: 'My' }).name, have = new Set((state.settings.customShapes || []).map(c => c.name)); let n = 1; while (have.has(n === 1 ? base + ' look' : `${base} look ${n}`)) n++; namingLook = n === 1 ? base + ' look' : `${base} look ${n}`; drawEditor(); const i = $('#lookName'); if (i) { i.focus(); i.select();
      i.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); $('#editor [data-act=lookok]').click(); } if (ev.key === 'Escape') { ev.stopPropagation(); namingLook = ''; drawEditor(); } }; } return; }
    if (act2 === 'lookok') { const name = (($('#lookName') || {}).value || '').trim() || namingLook; send('saveShape', lookPayload(name)); namingLook = ''; mineOpen = true; drawEditor(); return; }
    if (act2 === 'lookcancel') { namingLook = ''; drawEditor(); return; }
    if (applyPending && !t.closest('.x')) return;
    if (t.closest('.x') || t.id === 'editor') { closeEditor(); return; }
    if (t.dataset.tc != null && t.closest('.chip')) { textDraft.set(editId, t.dataset.tc); drawEditor(); return; }
    const act = t.dataset.act;
    if (act === 'use') { if (hasEditorDraft()) applyEditorDraft(); return; }
    if (act === 'reset') { clearEditorDrafts(); draftShape = null; draftName = ''; drawEditor(); return; }
    if (act === 'save') { const row = t.closest('.layout'); row.innerHTML = `<span>Name</span><input id="patName" maxlength="40" placeholder="My pattern" value="${(draftName && draftShape && !/^my-/.test(draftShape) ? 'My ' + draftName : draftName).replace(/["<&]/g, '')}"><button class="chip go" data-act="saveok">Save</button><button class="chip" data-act="savecancel">Cancel</button>`;
      const inp = $('#patName'); inp.focus(); inp.select(); inp.onkeydown = ev => { if (ev.key === 'Enter') row.querySelector('[data-act=saveok]').click(); if (ev.key === 'Escape') { ev.stopPropagation(); drawEditor(); } }; return; }
    if (act === 'saveok') { const name = ($('#patName').value || 'My pattern').trim(), style = editId || state.settings.style;
      const colors = state.folders.map(f => { const d = colorDraft.get(f.id); if (d) return { id: f.id, slot: d.slot != null ? d.slot : f.color, hex: d.hex || null };
        return { id: f.id, slot: f.color, hex: (f.colors || {})[style] || null }; });
      send('saveShape', { name, list: Object.entries(draft || {}).map(([id, p]) => ({ id, x: p.x, y: p.y })), colors, style, text: textDraft.get(style) || (state.settings.textColors || {})[style] || null }); draftName = name; drawEditor(); return; }
    if (act === 'savecancel') { drawEditor(); return; }
    if (g) { sel.has(g.dataset.id) ? sel.delete(g.dataset.id) : sel.add(g.dataset.id); drawEditor(); return; }
    if (t.dataset.slot) apply(() => ({ slot: +t.dataset.slot }));
    else if (t.dataset.hex) apply(() => ({ hex: t.dataset.hex }));
    else if (t.dataset.p) { const n = sel.size || state.folders.length; apply(presets(Styles.get(editId), n)[t.dataset.p]); }
  }
  addEventListener('keydown', e => { if (e.key === 'Escape' && editId && !(document.activeElement && document.activeElement.id === 'patName')) closeEditor(); });
  function card(box, html, on, fn) { const b = document.createElement('button'); b.className = 'card' + (on ? ' on' : ''); b.title = on ? 'In use - click to customise' : 'Click to use'; b.innerHTML = html; b.onclick = fn; box.append(b); }
  const saveState = $('#saveState'); let statusTimer = null;
  const setSaveState = (ok, message) => { saveState.textContent = message || (ok ? 'All changes saved' : 'Could not save changes'); saveState.classList.toggle('error', !ok); };
  api.onSaveStatus && api.onSaveStatus(ok => { clearTimeout(statusTimer); setSaveState(ok); });
  const send = (cmd, arg) => { setSaveState(true, 'Saving changes…'); clearTimeout(statusTimer); statusTimer = setTimeout(() => setSaveState(true, 'Changes apply as you go'), 6000); api.command(cmd, arg); };
  $('#showLabels').onchange = e => send('setting', ['showLabels', e.target.checked]);
  if (api.hotkey) api.hotkey().then(k => { const b = $('#hotkeyHint b'); if (k) b.textContent = k; else $('#hotkeyHint').textContent = 'The search shortcut is unavailable: another app has taken every key combination Hive tries.'; });
  if (window.hiveSettings.platform === 'darwin') { const L = (id, t, sm) => { const r = $(id) && $(id).closest('.row'); if (!r) return; r.querySelector('span').firstChild.textContent = t; if (sm) r.querySelector('small').textContent = sm; };
    L('#startWithWindows', 'Open Hive at login'); L('#hideDesktopIcons', 'Hide desktop icons', 'Turns off Finder’s desktop icons (Finder restarts once); your files stay where they are'); }
  $('#startWithWindows').onchange = e => send('setting', ['startWithWindows', e.target.checked]);
  $('#hideDesktopIcons').onchange = e => { // macOS: this flips Finder's own switch and restarts Finder, so ask first
    if (e.target.checked && window.hiveSettings.platform === 'darwin' && !confirm('Hide desktop icons?\n\nFinder restarts once (its windows reopen). Your files stay where they are. Turn this off here to bring the icons back.')) { e.target.checked = false; return; }
    send('setting', ['hideDesktopIcons', e.target.checked]); };
  if (window.hiveSettings.platform === 'darwin') document.querySelectorAll('.hint').forEach(p => { p.innerHTML = p.innerHTML.replace('in your Windows profile', 'in ~/Library/Application Support/Hive').replace('on this PC', 'on this Mac'); });
  $('#showPreviews').onchange = e => send('setting', ['showPreviews', e.target.checked]);
  $('#suggestSort').onchange = e => send('setting', ['suggestSort', e.target.checked]);
  $('#newFolder').onclick = () => send('new-folder');
  // Organize my desktop: a clear warning with a live preview of where everything goes, then the move; undo is one click
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const importStatus = $('#importStatus'), undoBtn = $('#undoImport');
  const setImportStatus = (t, bad) => { importStatus.textContent = t || ''; importStatus.classList.toggle('error', !!bad); };
  const refreshUndo = () => api.canUndoImport && api.canUndoImport().then(ok => { undoBtn.hidden = !ok; });
  refreshUndo();
  // The organize dialog: your folders, your names. Hive re-sorts the desktop live as you add, remove or rename folders.
  $('#import').onclick = async () => {
    const btn = $('#import'); btn.disabled = true; setImportStatus('Looking at your desktop…');
    let pv; try { pv = await api.importPreview(); } catch (e) { pv = null; } btn.disabled = false; setImportStatus('');
    if (!pv) { setImportStatus('Hive could not read your desktop.', true); return; }
    if (!pv.total) { setImportStatus('Your desktop is already empty. Nothing to organize.'); return; }
    const C = window.HiveCategorize, st = state.settings.style;
    const hiveColor = name => { const f = state.folders.find(x => x.name.trim().toLowerCase() === name.trim().toLowerCase()); if (f) return Styles.colours(st, f.color, 0, 1, (f.colors || {})[st]).base;
      const c = C.colorFor(name); return c ? Styles.colours(st, Styles.slotOf(c), 0, 1).base : 'rgba(255,255,255,.35)'; };
    const suggested = () => pv.groups.map(g => ({ name: g.name }));
    const mine = () => state.folders.filter(f => f.name.trim() && !/^new folder$/i.test(f.name.trim())).map(f => ({ name: f.name.trim() }));
    let folders = suggested(), asked = false, uid = 0, popK = null; const lastCount = new Map(); folders.forEach(f => f.k = ++uid);
    const layer = document.createElement('div'); layer.className = 'guide-layer'; document.body.append(layer);
    const sortNow = () => C.assign(pv.items.filter(i => !i.keep), folders);
    function draw(focusK) {
      const map = sortNow(), by = new Map(folders.map(f => [f.name.trim(), []])), left = [];
      for (const it of pv.items) { if (it.keep) continue; const n = map.get(it.path); if (n && by.has(n)) by.get(n).push(it); else left.push(it); }
      const hasCatch = folders.some(f => C.isCatchAll(f.name));
      const cards = folders.map(f => { const its = by.get(f.name.trim()) || [], bump = lastCount.has(f.k) && lastCount.get(f.k) !== its.length; lastCount.set(f.k, its.length);
        return `<div class="org-cat${its.length ? '' : ' empty'}${popK === f.k ? ' pop' : ''}" data-k="${f.k}" style="--c:${hiveColor(f.name)}"><i class="dot"></i>
          <input class="org-name" value="${esc(f.name)}" maxlength="32" spellcheck="false" aria-label="Folder name" data-k="${f.k}" title="Click to rename">
          <em class="${bump ? 'bump' : ''}">${its.length}</em><button class="org-del" data-del="${f.k}" title="Remove this folder" aria-label="Remove ${esc(f.name)}">×</button>
          <small>${its.length ? esc(its.slice(0, 4).map(i => i.name).join(', ')) : C.isCatchAll(f.name) ? 'Catches anything that fits nowhere else' : 'Nothing goes here yet'}</small></div>`; }).join(''); popK = null;
      const movable = pv.items.filter(i => !i.keep).length - left.length;
      layer.innerHTML = `<article class="guide-bubble org-bubble" role="alertdialog" aria-modal="true" aria-labelledby="orgTitle">
        <div class="guide-kicker"><span>⬡</span> ORGANIZE DESKTOP</div>
        <h3 id="orgTitle">Sort ${movable} desktop item${movable === 1 ? '' : 's'} into honeycombs</h3>
        <p>Each folder becomes a honeycomb. Rename them, add your own, or remove ones you don't want, and Hive re-sorts as you type.</p>
        <div class="org-start"><span>Start from</span><button data-start="suggested">Suggested</button>${mine().length ? '<button data-start="mine">My Hive folders</button>' : ''}</div>
        <div class="org-cats">${cards}<button class="org-add" data-add title="Add a folder" aria-label="Add a folder">+</button></div>
        ${left.length ? `<div class="org-left warn"><div><b>${left.length} item${left.length === 1 ? '' : 's'} without a folder</b><span>${esc(left.slice(0, 3).map(i => i.name).join(', '))}${left.length > 3 ? '…' : ''}. A catch-all folder keeps random odds and ends off your desktop.</span></div><button data-catch>+ Add “To sort”</button></div>` : `<div class="org-left"><div><b>Everything has a folder</b><span>Your desktop will be completely clear.</span></div></div>`}
        <ul class="org-notes">
          ${pv.shortcuts ? `<li><b>Shortcuts</b> leave the desktop. Hive keeps its own working copy.</li>` : ''}
          ${pv.moved ? `<li><b>Apps, files and folders</b> move to <code title="${esc(pv.root)}">${esc(pv.rootLabel || pv.root)}</code>, each app with the files it needs. Every shortcut that opens them is updated and checked so games and apps keep working.</li>` : ''}
          ${pv.items.some(i => i.keep) ? `<li>${pv.items.filter(i => i.keep).length} app data item${pv.items.filter(i => i.keep).length === 1 ? ' stays' : 's stay'} put: more than one app sits on the desktop, so Hive won't guess which one needs ${pv.items.filter(i => i.keep).length === 1 ? 'it' : 'them'}.</li>` : ''}
          ${pv.dupes ? `<li>${pv.dupes} already in Hive: tidied off the desktop, not added twice.</li>` : ''}
          ${pv.adminOnly ? `<li>${pv.adminOnly} on the shared Public desktop need${pv.adminOnly === 1 ? 's' : ''} admin rights to move, so ${pv.adminOnly === 1 ? 'it stays' : 'they stay'}. <b>Hide Windows desktop icons</b> hides ${pv.adminOnly === 1 ? 'it' : 'them'}.</li>` : ''}
          <li>Nothing is deleted. <b>Undo last organize</b> puts everything back.</li>
        </ul>
        ${asked && !hasCatch ? `<div class="org-ask" role="alert"><b>Add a catch-all folder?</b><p>Most desktops have odds and ends that fit nowhere: old downloads, random files, things to deal with later. A <b>To sort</b> folder catches them so your desktop ends up clean${left.length ? ` (${left.length} item${left.length === 1 ? '' : 's'} would stay behind)` : ''}.</p>
          <div><button class="guide-next" data-org="addcatch">Add “To sort” and organize</button><button data-org="anyway">Organize without it</button></div></div>` : ''}
        <footer><button data-org="cancel">Cancel</button><button class="guide-next" data-org="go"${movable ? '' : ' disabled'}>Organize my desktop</button></footer></article>`;
      const fi = focusK != null && layer.querySelector(`.org-name[data-k="${focusK}"]`); if (fi) { fi.focus(); fi.setSelectionRange(fi.value.length, fi.value.length); }
      if (asked && !hasCatch) layer.querySelector('[data-org="addcatch"]').focus();
    }
    const go = () => { const map = sortNow(), assign = {}; for (const [p, n] of map) if (n) assign[p] = n;
      setImportStatus('Organizing your desktop…'); send('import', { assign }); close(); };
    const close = () => { layer.remove(); removeEventListener('keydown', onKey, true); btn.focus(); };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('org-name')) { e.preventDefault(); e.target.blur(); } };
    addEventListener('keydown', onKey, true);
    let typing = null; // live re-sort while typing a name, without losing the cursor
    layer.addEventListener('input', e => { const inp = e.target.closest('.org-name'); if (!inp) return; const f = folders.find(x => x.k === +inp.dataset.k); if (!f) return;
      f.name = inp.value; clearTimeout(typing); typing = setTimeout(() => { const k = f.k, pos = inp.selectionStart; draw(k); const again = layer.querySelector(`.org-name[data-k="${k}"]`); if (again) again.setSelectionRange(pos, pos); }, 260); });
    layer.addEventListener('focusout', e => { const inp = e.target.closest && e.target.closest('.org-name'); if (!inp) return; const f = folders.find(x => x.k === +inp.dataset.k);
      if (f && !f.name.trim()) { folders = folders.filter(x => x !== f); setTimeout(() => draw(), 0); } });
    layer.onclick = e => { const t = e.target;
      if (t === layer) return close();
      const del = t.closest('[data-del]'); if (del) { const card = del.closest('.org-cat'); const k = +del.dataset.del; card.classList.add('going'); setTimeout(() => { folders = folders.filter(f => f.k !== k); draw(); }, 170); return; }
      if (t.closest('[data-catch]')) { const f = { name: 'To sort', k: ++uid }; folders.push(f); popK = f.k; draw(); return; }
      if (t.closest('[data-add]')) { const f = { name: 'New folder', k: ++uid }; folders.push(f); popK = f.k; draw(f.k); const inp = layer.querySelector(`.org-name[data-k="${f.k}"]`); if (inp) inp.select(); return; }
      const sb = t.closest('[data-start]'); if (sb) { folders = (sb.dataset.start === 'mine' ? mine() : suggested()); folders.forEach(f => f.k = ++uid); draw(); return; }
      const a = t.closest('[data-org]'); if (!a) return; const act = a.dataset.org;
      if (act === 'cancel') return close();
      if (act === 'go') { if (!folders.some(f => C.isCatchAll(f.name)) && !asked) { asked = true; draw(); return; } go(); }
      if (act === 'addcatch') { folders.push({ name: 'To sort', k: ++uid }); go(); }
      if (act === 'anyway') go();
    };
    draw(); layer.querySelector('[data-org="go"]').focus();
  };
  undoBtn.onclick = () => { undoBtn.disabled = true; setImportStatus('Putting everything back…'); send('undoImport'); };
  $('#openHiveFiles').onclick = () => api.openHiveFiles();
  api.onImportReport && api.onImportReport(r => {
    undoBtn.disabled = false; refreshUndo();
    if (!r.ok) { setImportStatus((r.undo ? 'Undo failed: ' : 'Organizing failed: ') + (r.why || 'unknown error'), true); return; }
    const probs = (r.problems || []);
    const tail = probs.length ? ` ${probs.length} item${probs.length === 1 ? '' : 's'} stayed where ${probs.length === 1 ? 'it was' : 'they were'}: ${probs.slice(0, 3).map(p => `${p.name} (${p.why})`).join(', ')}${probs.length > 3 ? '…' : ''}.` : '';
    if (r.undo) { setImportStatus(`Undone. ${r.restored} item${r.restored === 1 ? '' : 's'} back on your desktop.${tail}`, probs.length > 0); return; }
    const parts = [`${r.added} added`]; if (r.tidied) parts.push(`${r.tidied} already in Hive tidied`); if (r.fixedShortcuts) parts.push(`${r.fixedShortcuts} shortcut${r.fixedShortcuts === 1 ? '' : 's'} updated and checked`);
    setImportStatus(`Done: ${parts.join(', ')}.${tail}`, probs.length > 0);
  });
  $('#quit').onclick = () => api.quit();
  $('#replayTutorial').onclick = () => send('tutorial');
  $('#replaySettingsGuide').onclick = () => { showPage('appearance'); showGuide('settings', true); };
  $('#replayEditorGuide').onclick = () => { showPage('appearance'); editId = state.settings.style; sel.clear(); drawEditor(); showGuide('editor', true); };
  $('#openData').onclick = () => api.openDataFolder();
  $('#exportBackup').onclick = async () => { const ok = await api.exportData(); $('#dataStatus').textContent = ok === true ? 'Backup exported.' : ok === 'failed' ? 'Export failed.' : 'Export cancelled.'; };
  $('#restoreBackup').onclick = async () => { const ok = await api.restoreData(); $('#dataStatus').textContent = ok ? 'Backup restored. Hive is reloading.' : 'Restore cancelled; your current Hive is unchanged.'; };
  // keep the scroll position when the hive reports a change
  api.onState(st => { if (st) { const y = scrollY; state = st; render(); scrollTo(0, y); } });
  api.load().then(st => { state = st || { settings: {}, folders: [] }; state.settings = { style: 'pastel', shape: 'signature', ...state.settings }; render(); setSaveState(true);
    if (state.settings.tutorialSeen && !state.settings.settingsTourSeen) setTimeout(() => showGuide('settings'), 450); });
})();
