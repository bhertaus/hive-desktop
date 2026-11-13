// Hive UI. Talks to the app through window.hive (preload in Electron, a mock in the design preview).
(function () {
  const Geo = window.HiveGeo, Styles = window.HiveStyles, api = window.hive;
  const $ = (s, el = document) => el.querySelector(s);
  const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const DEFAULTS = { style: 'jewel', shape: 'signature', font: 'Outfit', hexRadius: 74, gap: 7, margin: 34, round: 10, showLabels: true, showPreviews: false };

  // Springs: open has a touch of overshoot (about 2%), close is critically damped.
  const SPR = { open: Geo.spring({ stiffness: 300, damping: 27 }), close: Geo.spring({ stiffness: 420, damping: 41 }),
    move: Geo.spring({ stiffness: 340, damping: 30 }), hover: Geo.spring({ stiffness: 500, damping: 30 }) };
  document.documentElement.style.setProperty('--spring', SPR.hover.easing);
  document.documentElement.style.setProperty('--spring-soft', SPR.move.easing);

  let state = null, M = null;
  const els = new Map();
  let openId = null, openAnims = [], menuEl = null, draggingOut = false, dragSrc = null, lastDragged = null, peeking = false, peekAt = 0, tutorialEl = null;
  // ---------- input tape: the last ~300 events and state changes, kept in memory for problem reports ----------
  const tape = []; const note = (...a) => { tape.push([Date.now(), a.join(' ')]); if (tape.length > 300) tape.shift(); };
  const describe = el => { if (!el || !el.closest) return String(el && el.nodeName || '-'); const t = el.closest('.mi, .swatch, .emo, .item, .hex, .menu, .panel, .peek, .toast, .scrim, .peek-back') || el;
    return (t.className && t.className.baseVal != null ? t.className.baseVal : t.className || t.nodeName).toString().split(' ').slice(0, 2).join('.') + (t.textContent && t.matches && t.matches('.mi') ? '"' + t.textContent + '"' : ''); };
  for (const t of ['pointerdown', 'pointerup', 'pointercancel', 'lostpointercapture', 'contextmenu', 'click', 'keydown', 'dragenter', 'drop', 'blur', 'focus'])
    addEventListener(t, e => {
      if (t === 'pointerdown' && api.pd) api.pd(); // lets the lost-click guard know this press arrived
      const key = e.key ? (e.key.length === 1 ? 'a character' : e.key) : ''; // typed text is never recorded
      note(t, e.button != null ? 'button ' + e.button : '', key, e.clientX != null ? Math.round(e.clientX) + ',' + Math.round(e.clientY) : '', describe(e.target));
    }, true);
  const errTimes = []; // automatic recovery: any page error resets menus/drag/panel/search; 3 within 10 s reload the page (all data is saved)
  function recover(why) {
    const now = Date.now(); errTimes.push(now); while (errTimes.length && now - errTimes[0] > 10000) errTimes.shift();
    if (state) flushSave();
    if (errTimes.length >= 3) { api.diag && api.diag('recovery: errors keep repeating (' + why + '), reloading the page'); toast('Hive is restarting briefly to recover your layout.', null, 2200); setTimeout(() => location.reload(), 300); return; }
    try { unstick(); api.diag && api.diag('recovery: reset menus, drag, panel and search after: ' + why); toast('Hive recovered from a hiccup. You can keep going.', null, 4200); }
    catch (e) { api.diag && api.diag('recovery reset failed: ' + e); toast('Hive is restarting to recover your layout.', null, 2200); setTimeout(() => location.reload(), 300); }
  }
  addEventListener('error', e => { note('PAGE ERROR', e.message); api.diag && api.diag('page error: ' + e.message + ' at ' + (e.filename || '').split('/').pop() + ':' + e.lineno); recover(e.message); });
  addEventListener('unhandledrejection', e => { note('PAGE ERROR (promise)', String(e.reason)); api.diag && api.diag('page error (promise): ' + (e.reason && e.reason.stack || e.reason)); recover(String(e.reason)); });
  const hive = h('div'); hive.id = 'hive'; document.body.appendChild(hive);
  const slot = h('div', 'slot'); hive.appendChild(slot);
  const scrim = h('div', 'scrim'); document.body.appendChild(scrim);
  document.body.insertAdjacentHTML('beforeend', `<svg width="0" height="0" style="position:absolute"><defs>
    <linearGradient id="hiveSheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".45" stop-color="#fff" stop-opacity=".08"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <linearGradient id="hiveShade" x1="0" y1="0" x2="0" y2="1"><stop offset=".35" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".22"/></linearGradient>
  </defs></svg>`);

  const DARK_FILL = ['neon', 'rim', 'gloss', 'dot', 'crt', 'ember', 'synth'];
  const lumOf = c => { const v = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255).map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; };
  const contrast = (a, b) => { const x = lumOf(a), y = lumOf(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  const col = f => { const st = state.settings.style, c = Styles.colours(st, f.color, Math.max(0, state.folders.indexOf(f)), state.folders.length, cc(f)), pick = (state.settings.textColors || {})[st];
    if (pick === 'light') c.ink = '#FFFFFF'; else if (pick === 'dark') c.ink = '#1A1A1A'; else if (/^#[0-9a-f]{6}$/i.test(pick || '')) c.ink = pick;
    else if (!DARK_FILL.includes(Styles.get(st).kind) && /^#[0-9a-f]{6}$/i.test(c.ink) && /^#[0-9a-f]{6}$/i.test(c.base) && contrast(c.ink, c.base) < 3) // Auto: never hard to read
      c.ink = contrast('#FFFFFF', c.base) >= contrast('#1A1A1A', c.base) ? '#FFFFFF' : '#1A1A1A';
    return c; };
  // picked colours are kept per style, so each style keeps its own look
  const cc = f => (f.colors || {})[state.settings.style];
  const setC = (f, c) => { f.colors = f.colors || {}; if (c) f.colors[state.settings.style] = c; else delete f.colors[state.settings.style]; }; // ombre sets colour by position
  const setCols = (el, f) => { const c = col(f); el.style.setProperty('--base', c.base); el.style.setProperty('--ink', c.ink); };

  // ---------- metrics & positions (cell units, relative to the top-right anchor) ----------
  function metrics() {
    const s = state.settings, R = s.hexRadius, Rc = R + s.gap / Geo.SQ3, w = 2 * R, hh = Geo.SQ3 * R, st = Styles.get(s.style), de = document.documentElement;
    de.style.setProperty('--hex-w', w + 'px'); de.style.setProperty('--hex-h', hh + 'px');
    de.style.setProperty('--hive-font', `'${s.font}', 'Segoe UI Variable Display', 'Segoe UI', system-ui, sans-serif`);
    de.dataset.theme = st.id; de.dataset.kind = st.kind; de.dataset.dark = st.dark;
    M = { R, Rc, w, h: hh, ax: innerWidth - s.margin - R, ay: s.margin + hh / 2, path: Geo.hexPath(R, s.round) };
  }
  const px = p => ({ x: M.ax + p.x * M.Rc, y: M.ay + p.y * M.Rc });
  const onScreen = p => { const c = px(p); return c.x - M.R >= 4 && c.x + M.R <= innerWidth - 4 && c.y - M.h / 2 >= 4 && c.y + M.h / 2 <= innerHeight - 4; };
  const tf = p => { const c = px(p); return `translate(${c.x - M.R}px, ${c.y - M.h / 2}px)`; };
  const place = (el, p) => { el.style.transform = tf(p); };
  const others = exceptId => state.folders.filter(f => f.id !== exceptId && f.pos);
  const free = (p, exceptId) => onScreen(p) && !others(exceptId).some(f => Geo.overlaps(f.pos, p));
  // nearest free snap slot (touching an existing hex) to a point
  function nearestSlot(target, exceptId) { // anywhere you like; near another hexagon it slides along the edge and lines up exactly
    const o = others(exceptId).map(f => f.pos); if (!o.length) return free(target, exceptId) ? target : { x: 0, y: 0 };
    const p = Geo.snap(target, o, q => free(q, exceptId)); return free(p, exceptId) ? p : target;
  }

  function applyShape(name, animate = true, withLook = false) {
    const mine = (state.settings.customShapes || []).find(c => c.id === name);
    if (mine && withLook && mine.colors) { // a saved pattern brings back its colours and style too
      if (mine.style && Styles.SETS.some(x => x.id === mine.style)) state.settings.style = mine.style;
      if (mine.text) (state.settings.textColors = state.settings.textColors || {})[state.settings.style] = mine.text;
      state.folders.forEach((f, i) => { const c = mine.colors[i]; if (!c) return; f.color = c.slot; setC(f, c.hex); }); }
    const pos = mine ? mine.pos.slice(0, state.folders.length) : Geo.shapePositions(name, state.folders.length);
    state.folders.forEach((f, i) => { f.pos = pos[i] ? { x: pos[i].x, y: pos[i].y } : null; });
    state.folders.forEach(f => { if (!f.pos) f.pos = nearestSlot({ x: 0, y: 0 }, f.id); }); // more folders than the saved pattern had
    state.settings.shape = name; render(animate); save();
  }

  // ---------- rendering ----------
  const hexSvg = () => `<svg class="hex-body" width="${M.w}" height="${M.h}" viewBox="0 0 ${M.w} ${M.h}">
      <path class="fill" d="${M.path}"/><path class="shade" d="${M.path}"/><path class="sheen" d="${M.path}"/><path class="rim" d="${M.path}"/></svg>`;
  function iconsHtml(f) {
    if (!state.settings.showPreviews) return '';
    const items = f.items.filter(i => i.icon).slice(0, 4);
    if (!items.length) return '';
    return `<div class="hex-icons n${items.length}">${items.map(i => `<img src="${esc(i.icon)}" alt="">`).join('')}</div>`;
  }
  function paint(el, f) {
    if (!el) return; setCols(el, f); const s = state.settings;
    el.classList.toggle('solid', !s.showPreviews); el.classList.toggle('has-emoji', !!f.emoji); el.classList.toggle('nolabel', !s.showLabels);
    el.querySelector('.hex-inner').innerHTML = Styles.hexSvg(Styles.get(s.style), col(f), { R: M.R, round: s.round, index: Math.max(0, state.folders.indexOf(f)) }) + iconsHtml(f) + (f.emoji ? `<div class="hex-emoji">${esc(f.emoji)}</div>` : '') + (s.showLabels ? `<div class="hex-label">${esc(f.name)}</div>` : '');
    el.title = s.showLabels ? '' : f.name;
  }
  function render(animate) {
    metrics();
    slot.innerHTML = `<svg width="${M.w}" height="${M.h}" viewBox="0 0 ${M.w} ${M.h}"><path d="${M.path}"/></svg>`;
    const seen = new Set();
    for (const f of state.folders) {
      seen.add(f.id); let el = els.get(f.id), fresh = false;
      if (!el) { el = h('div', 'hex'); el.dataset.id = f.id; el.appendChild(h('div', 'hex-inner')); hive.appendChild(el); els.set(f.id, el); bindHex(el); fresh = true; }
      paint(el, f);
      if (!f.pos || !free(f.pos, f.id)) f.pos = nearestSlot(f.pos || { x: 0, y: 0 }, f.id);
      const before = el.style.transform; place(el, f.pos);
      if (animate && !fresh && before && before !== el.style.transform) el.animate([{ transform: before }, { transform: el.style.transform }], { duration: SPR.move.duration, easing: SPR.move.easing });
      else if (animate && fresh) el.animate([{ opacity: 0, transform: el.style.transform + ' scale(.6)' }, { opacity: 1, transform: el.style.transform }], { duration: SPR.open.duration, easing: SPR.open.easing });
    }
    for (const [id, el] of els) if (!seen.has(id)) { el.remove(); els.delete(id); }
    placeAddHex(animate);
  }
  // The "+" hex sits where the next folder would go.
  const addHex = h('div', 'hex add-hex'); addHex.appendChild(h('div', 'hex-inner')); hive.appendChild(addHex);
  addHex.addEventListener('click', e => { if (!e.target.closest('.fill')) return; const f = newFolder();
    setTimeout(() => { openFolder(f.id); setTimeout(() => { const p = $('.panel.on'); p && renameFolderInline(p, f); }, SPR.open.duration * .5); }, 380); });
  function nextPos() {
    const n = state.folders.length;
    if (state.settings.shape !== 'custom') { const p = Geo.shapePositions(state.settings.shape, n + 1)[n]; if (p && free(p, null)) return p; }
    const last = state.folders[n - 1]; return nearestSlot(last ? last.pos : { x: 0, y: 0 }, null);
  }
  function placeAddHex(animate) {
    addHex.querySelector('.hex-inner').innerHTML = hexSvg() + `<div class="add-plus">+</div><div class="hex-label">New folder</div>`;
    const before = addHex.style.transform; place(addHex, nextPos());
    if (animate && before && before !== addHex.style.transform) addHex.animate([{ transform: before }, { transform: addHex.style.transform }], { duration: SPR.move.duration, easing: SPR.move.easing });
  }

  // ---------- hex interaction: click = open, drag = move & snap ----------
  function bindHex(el) {
    let down = null, drag = null;
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !e.target.closest('.fill')) return;
      down = { x: e.clientX, y: e.clientY, id: el.dataset.id }; el.classList.add('pressed'); try { el.setPointerCapture(e.pointerId); } catch (err) {}
      dragFeed = (x, y, h) => { if (!down) { dragFeed = null; return; } if (h) onMove({ clientX: x, clientY: y }); else up({ type: 'pointerup' }); };
    });
    const onMove = e => {
      if (!down) return; const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (!drag && Math.hypot(dx, dy) > 6) { drag = startDrag(el); el.classList.remove('pressed'); }
      if (drag) moveDrag(drag, dx, dy);
    };
    el.addEventListener('pointermove', onMove);
    el._press = e => { down = { x: e.clientX, y: e.clientY, id: el.dataset.id }; el.classList.add('pressed'); try { el.setPointerCapture(e.pointerId); } catch (err) {}
      dragFeed = (x, y, h) => { if (!down) { dragFeed = null; return; } if (h) onMove({ clientX: x, clientY: y }); else up({ type: 'pointerup' }); }; }; // a press handed over from the dimmed layer
    const up = e => { if (!down) return; dragFeed = null; el.classList.remove('pressed');
      if (drag) endDrag(drag); else if (e.type === 'pointerup') openFolder(down.id); down = drag = null; };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', e => { if (down) up({ type: 'pointercancel' }); }); // a lost release must never leave a hex stuck mid-drag
    el.addEventListener('contextmenu', e => { if (!e.target.closest('.fill')) return; e.preventDefault(); try { hexMenu(el.dataset.id, e.clientX, e.clientY); } catch (err) { api.diag && api.diag('menu failed: ' + (err.stack || err)); unstick(); } });
  }
  function startDrag(el) {
    const f = state.folders.find(x => x.id === el.dataset.id); el.getAnimations().forEach(a => a.cancel());
    el.classList.add('dragging'); return { el, f, origin: f.pos, c: px(f.pos), target: f.pos, swap: null };
  }
  function moveDrag(d, dx, dy) {
    const x = d.c.x + dx, y = d.c.y + dy; d.el.style.transform = `translate(${x - M.R}px, ${y - M.h / 2}px)`;
    const p = { x: (x - M.ax) / M.Rc, y: (y - M.ay) / M.Rc };
    // dropping onto another hex's centre swaps the two; otherwise snap edge-to-edge (whole or half edge)
    const hit = others(d.f.id).find(f => (f.pos.x - p.x) ** 2 + (f.pos.y - p.y) ** 2 < 0.45);
    let t, swap = null;
    if (hit) { t = hit.pos; swap = hit; } else t = nearestSlot(p, d.f.id);
    if (d.target && t.x === d.target.x && t.y === d.target.y && swap === d.swap) return;
    if (d.swap && d.swap !== swap) animateTo(els.get(d.swap.id), d.swap.pos);
    d.target = t; d.swap = swap; if (swap) animateTo(els.get(swap.id), d.origin);
    slot.style.transform = tf(t); slot.classList.add('on');
  }
  function animateTo(el, p) {
    const from = getComputedStyle(el).transform; el.getAnimations().forEach(a => a.cancel()); place(el, p);
    el.animate([{ transform: from }, { transform: el.style.transform }], { duration: SPR.move.duration, easing: SPR.move.easing });
  }
  function endDrag(d) {
    slot.classList.remove('on'); d.el.classList.remove('dragging');
    if (d.swap) d.swap.pos = d.origin;
    d.f.pos = d.target; animateTo(d.el, d.target);
    state.settings.shape = 'custom'; placeAddHex(true); save();
  }

  // ---------- open / close folder (the iOS-style zoom) ----------
  let switchTo = null;
  function openFolder(id) {
    if (openId) { if (id !== openId) { switchTo = id; closeFolder(); } return; } closeMenu(); // another honeycomb: switch to it
    switchTo = null;
    const f = state.folders.find(x => x.id === id), hexEl = els.get(id); if (!f) return;
    openId = id; note('folder opened', f.name); api.setInteractive(true); scrim.classList.add('live'); api.folderOpen && api.folderOpen(true);
    const panel = buildPanel(f); document.body.appendChild(panel);
    const pr = panel.getBoundingClientRect();
    const W = pr.width, H = pr.height, lx = (innerWidth - W) / 2, ly = Math.max(40, (innerHeight - H) / 2);
    panel.style.left = lx + 'px'; panel.style.top = ly + 'px';
    const hc = px(f.pos), pc = { x: lx + W / 2, y: ly + H / 2 }, s = M.w / W;
    const shrunk = `translate(${hc.x - pc.x}px, ${hc.y - pc.y}px) scale(${s})`;
    const ghost = hexEl.querySelector('.hex-inner').cloneNode(true);
    ghost.className = 'ghost' + (state.settings.showPreviews ? '' : ' solid'); ghost.style.cssText = `width:${M.w}px;height:${M.h}px`; setCols(ghost, f);
    document.body.appendChild(ghost);
    const gs = W / M.w, gFrom = `translate(${hc.x - M.R}px, ${hc.y - M.h / 2}px)`, gTo = `translate(${pc.x - M.R}px, ${pc.y - M.h / 2}px) scale(${gs})`;
    hexEl.classList.add('hidden'); hive.classList.add('receded'); scrim.classList.add('on'); panel.classList.add('on');
    const o = SPR.open, content = panel.querySelector('.panel-content');
    openAnims = [
      panel.animate([{ transform: shrunk }, { transform: 'none' }], { duration: o.duration, easing: o.easing, fill: 'both' }),
      panel.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'ease-out', fill: 'both' }),
      content.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 0, offset: .3 }, { opacity: 1, transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' }),
      ghost.animate([{ transform: gFrom }, { transform: gTo }], { duration: o.duration, easing: o.easing, fill: 'both' }),
      ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, easing: 'ease-in', fill: 'both' }),
      scrim.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' }),
    ];
    probe('open', o.duration);
    // keyboard focus only after the motion: activating the window mid-animation cost a 200 ms frame
    openAnims[0].finished.then(() => { ghost.remove(); if (openId === id && !panel._closing) api.focus(true); }, () => {});
    panel._ctx = { f, hexEl, shrunk, ghost, gFrom, gTo };
  }
  function closeFolder() {
    const panel = $('.panel.on'); if (!panel || panel._closing) return; panel._closing = true; note('folder closing'); closeMenu(); if (pickerEl) { pickerEl.remove(); pickerEl = null; }
    const { f, hexEl } = panel._ctx, c = switchTo ? { duration: Math.round(SPR.close.duration * .5), easing: SPR.close.easing } : SPR.close; // switching folders: half-length close
    openAnims.forEach(a => { try { a.commitStyles(); } catch (e) {} a.cancel(); });
    const ghost = panel._ctx.ghost.isConnected ? panel._ctx.ghost : document.body.appendChild(panel._ctx.ghost);
    setCols(ghost, f); ghost.innerHTML = hexEl.querySelector('.hex-inner').innerHTML;
    hive.classList.remove('receded'); scrim.classList.remove('on'); panel.classList.remove('on'); setPeek(null);
    const content = panel.querySelector('.panel-content');
    const anims = [
      panel.animate([{ transform: panel.style.transform || 'none' }, { transform: panel._ctx.shrunk }], { duration: c.duration, easing: c.easing, fill: 'both' }),
      panel.animate([{ opacity: getComputedStyle(panel).opacity }, { opacity: 1, offset: .55 }, { opacity: 0 }], { duration: c.duration, easing: 'linear', fill: 'both' }),
      content.animate([{ opacity: getComputedStyle(content).opacity }, { opacity: 0 }], { duration: 120, easing: 'ease-out', fill: 'both' }),
      ghost.animate([{ transform: ghost.style.transform || panel._ctx.gTo }, { transform: panel._ctx.gFrom }], { duration: c.duration, easing: c.easing, fill: 'both' }),
      ghost.animate([{ opacity: getComputedStyle(ghost).opacity }, { opacity: 0, offset: .35 }, { opacity: 1 }], { duration: c.duration, easing: 'linear', fill: 'both' }),
      scrim.animate([{ opacity: getComputedStyle(scrim).opacity }, { opacity: 0 }], { duration: Math.min(260, c.duration), easing: 'ease-out', fill: 'both' }),
    ];
    probe('close', c.duration);
    anims[0].finished.then(() => {
      hexEl.classList.remove('hidden'); ghost.remove(); panel.remove(); scrim.getAnimations().forEach(a => a.cancel());
      scrim.style.opacity = ''; scrim.classList.remove('live'); // commitStyles() leaves an inline opacity; clear it or the dim layer stays
      openId = null; openAnims = []; if (!switchTo && api.folderOpen) api.folderOpen(false); if (!peeking) api.focus(false); refreshInteractive();
      if (switchTo) { const next = switchTo; switchTo = null; openFolder(next); }
    });
  }
  // While a folder is open the other honeycombs sit dimmed behind it, but stay live: click one to switch folders, drag one to move it.
  const hexUnder = (x, y) => { for (const el of document.elementsFromPoint(x, y)) { const fill = el.closest && el.closest('.hex .fill'); if (fill) { const hx = fill.closest('.hex'); if (!hx.classList.contains('hidden')) return hx; } } return null; };
  scrim.addEventListener('pointerdown', e => { if (e.button !== 0) return; const hx = hexUnder(e.clientX, e.clientY);
    if (hx && hx._press) { e.preventDefault(); hx._press(e); return; } // the hex decides: a click opens it (switching folders), a drag moves it
    closeFolder(); });
  // your other app windows, cut out of the dimmed layer while a folder is open (rects from the main process)
  let holes = [];
  const inHole = (x, y) => holes.some(r => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
  function paintHoles() { // the dim is drawn as an SVG with the windows masked out (rounded like Windows 11 frames)
    if (!holes.length) { scrim.classList.remove('cut'); scrim.innerHTML = ''; return; }
    const W = innerWidth, Hh = innerHeight, cut = holes.map(r => `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="9" fill="black"/>`).join('');
    scrim.innerHTML = `<svg width="${W}" height="${Hh}" viewBox="0 0 ${W} ${Hh}" style="position:absolute;inset:0;display:block"><defs>
      <radialGradient id="sg" cx="50%" cy="52%" r="75%"><stop offset="0" stop-color="#080b10" stop-opacity=".38"/><stop offset=".75" stop-color="#06090d" stop-opacity=".62"/><stop offset="1" stop-color="#040609" stop-opacity=".7"/></radialGradient>
      <mask id="sm" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${Hh}"><rect width="${W}" height="${Hh}" fill="white"/>${cut}</mask></defs>
      <rect width="${W}" height="${Hh}" fill="url(#sg)" mask="url(#sm)"/></svg>`;
    scrim.classList.add('cut');
  }
  window.__holesProbe = (x, y) => (holes.length ? inHole(x, y) : null); // self-test probe
  api.onHoles && api.onHoles(r => { holes = Array.isArray(r) ? r : []; paintHoles(); refreshInteractive(); });
  let peekHex = null;
  const setPeek = hx => { if (hx === peekHex) return; if (peekHex) peekHex.classList.remove('peek-hover'); peekHex = hx; if (hx) hx.classList.add('peek-hover'); scrim.style.cursor = hx ? 'pointer' : ''; };
  scrim.addEventListener('pointermove', e => setPeek(hexUnder(e.clientX, e.clientY)));
  scrim.addEventListener('pointerleave', () => setPeek(null));
  document.addEventListener('keydown', e => {
    const typing = document.activeElement && /INPUT/.test(document.activeElement.tagName);
    if (pickerEl) return; // the app picker handles its own keys
    if (e.key === 'Escape') { if (menuEl) closeMenu(); else if (!typing) { if ($('.panel.on')) closeFolder(); else if (peeking) endPeek(); } return; }
    if (!openId || menuEl || typing || e.ctrlKey || e.altKey || e.metaKey) return;
    const items = [...document.querySelectorAll('.panel.on .item')]; if (!items.length) return;
    let i = items.indexOf(document.activeElement); const cols = items.filter(b => b.offsetTop === items[0].offsetTop).length;
    const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.key];
    if (d) { e.preventDefault(); items[i < 0 ? 0 : Math.max(0, Math.min(items.length - 1, i + d))].focus(); return; }
    if (e.key.length === 1 && /\S/.test(e.key)) { const k = e.key.toLowerCase(), n = items.length; // jump to the next app starting with that letter
      for (let j = 1; j <= n; j++) { const b = items[(Math.max(i, 0) + (i < 0 ? j - 1 : j)) % n]; if ((b.querySelector('span').textContent || '').toLowerCase().startsWith(k)) { b.focus(); break; } } }
  });

  function buildPanel(f) {
    const panel = h('div', 'panel'); setCols(panel, f);
    panel.innerHTML = `<div class="panel-content"><header><div class="title" title="Click to rename">${esc(f.name)}</div><button class="add-apps" title="Add apps or files to this folder"><svg viewBox="0 0 24 24" width="14" height="14"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>Add apps</button></header><div class="body"></div></div>`;
    fillPanel(panel, f);
    panel.querySelector('.title').addEventListener('click', () => renameFolderInline(panel, f));
    panel.querySelector('.add-apps').addEventListener('click', () => openPicker(f));
    return panel;
  }
  function fillPanel(panel, f) {
    const body = panel.querySelector('.body');
    if (!f.items.length) { body.innerHTML = `<div class="empty"><svg viewBox="0 0 24 24" width="30" height="30"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19h14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>Drag apps, games or files here</div>`; return; }
    body.innerHTML = `<div class="grid">${f.items.map(i => `<button class="item" data-id="${i.id}" title="${esc(i.path)}"><img src="${esc(i.icon || '')}" alt=""><span>${esc(i.name)}</span></button>`).join('')}</div>`;
    body.querySelectorAll('.item').forEach(b => {
      const it = f.items.find(i => i.id === b.dataset.id);
      b.addEventListener('click', () => { if (!b.dataset.dragged) launch(it, b); });
      b.addEventListener('pointerdown', e => { if (e.button === 0) itemDrag(e, f, it, b); });
      b.addEventListener('contextmenu', e => { e.preventDefault(); itemMenu(f, it, b, e.clientX, e.clientY); });
    });
  }
  // drag an icon: inside the folder it reorders; pulled outside the folder it becomes a normal Windows file drag
  // (drop on the desktop or a File Explorer window; Windows copies or links it, the original is never moved)
  // When another window was active, Windows can eat the press on Hive; the replayed press then carries no drag. So every drag
  // also follows the cursor feed from the main process (20x a second), and ends when that feed says the button is up.
  let dragFeed = null, lastRealMove = 0;
  addEventListener('pointermove', () => { lastRealMove = Date.now(); }, true);
  // the feed only steps in when real pointer events stop (a swallowed press); otherwise its older positions would make drags jitter
  function feedDrag(x, y, h) { const f = dragFeed; if (!f) return;
    if (h) { if (Date.now() - lastRealMove > 150) f(x, y, true); } else setTimeout(() => { if (dragFeed === f) f(x, y, false); }, 160); }
  function itemDrag(e, f, it, b) {
    const x0 = e.clientX, y0 = e.clientY, grid = b.parentElement, panel = b.closest('.panel'); let moving = false;
    dragFeed = (x, y, h) => { if (h) move({ clientX: x, clientY: y }); else up(); };
    const commit = () => { const order = [...grid.children].map(x => x.dataset.id); f.items.sort((a, c) => order.indexOf(a.id) - order.indexOf(c.id)); paint(els.get(f.id), f); save(); };
    const end = () => { dragFeed = null; removeEventListener('pointermove', move); removeEventListener('pointerup', up); b.classList.remove('dragging'); };
    const move = ev => {
      if (!moving && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      if (!moving) { moving = true; b.classList.add('dragging'); }
      const r = panel.getBoundingClientRect();
      if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) {
        end(); commit(); note('drag-out start', it.name); closeFolder(); draggingOut = true; dragSrc = { f, it }; lastDragged = { f, it, t: Date.now() }; refreshInteractive();
        let fin = false; const done = () => { if (fin) return; fin = true; clearTimeout(safety); note('drag-out done'); setTimeout(() => { dragSrc = null; }, 400); if (springOpen && $('.panel.on')) { springOpen = null; closeFolder(); } if (draggingOut) { draggingOut = false; refreshInteractive(); } }; const safety = setTimeout(done, 60000); // safety net
        ended = true; Promise.resolve(api.dragOut && api.dragOut(it.path, it.name, false, it.icon)).then(r => { if (r && r.desktop) movedToDesktop(f, it, r.desktop); }).finally(done); return; }
      const over = document.elementFromPoint(ev.clientX, ev.clientY), o = over && over.closest('.item');
      if (o && o !== b && o.parentElement === grid) { const q = o.getBoundingClientRect(); grid.insertBefore(b, ev.clientX > q.left + q.width / 2 ? o.nextSibling : o); }
    };
    let ended = false; const up = () => { if (ended) return; ended = true; end(); if (!moving) return; b.dataset.dragged = '1'; setTimeout(() => delete b.dataset.dragged, 0); commit(); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  }
  const used = it => { it.uses = (it.uses || 0) + 1; it.last = Date.now(); save(); };
  function launch(it, b) {
    used(it); if (peeking) setTimeout(endPeek, 300);
    b.classList.remove('launching'); void b.offsetWidth; b.classList.add('launching');
    api.launch(it.path).then(ok => { if (ok === false) toast(`Couldn't open “${it.name}” — the file may have moved`); else setTimeout(closeFolder, 260); });
  }
  function renameFolderInline(panel, f) {
    const t = panel.querySelector('.title'); if (!t) return; const inp = h('input', 'title-edit'); inp.value = f.name; t.replaceWith(inp);
    api.focus(true); inp.focus(); inp.select(); let fin = false; // removing a focused input fires blur mid-removal: guard
    const done = ok => { if (fin) return; fin = true; if (ok && inp.value.trim()) { f.name = inp.value.trim().slice(0, 40); paint(els.get(f.id), f); save(); }
      t.textContent = f.name; inp.replaceWith(t); };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') { e.stopPropagation(); done(false); } });
    inp.addEventListener('blur', () => done(true));
  }
  function renameItemInline(f, it, b) {
    const span = b.querySelector('span'), inp = h('input'); inp.value = it.name; span.replaceWith(inp); api.focus(true); inp.focus(); inp.select(); let fin = false;
    const done = ok => { if (fin) return; fin = true; if (ok && inp.value.trim()) { it.name = inp.value.trim().slice(0, 60); save(); } span.textContent = it.name; inp.replaceWith(span); };
    inp.addEventListener('click', e => e.stopPropagation());
    inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); });
    inp.addEventListener('blur', () => done(true));
  }
  async function addItems(f, paths, at = null) {
    const known = new Set(f.items.map(i => i.path.toLowerCase()));
    paths = paths.filter(p => !known.has(p.toLowerCase())); if (!paths.length) return;
    paths = await api.adopt(paths); // desktop items move into Hive's own folder, so the desktop copy goes away
    const desc = await api.describe(paths), icons = await api.icons(paths);
    const add = desc.map(d => ({ id: uid(), name: d.name, path: d.path, target: d.target, icon: icons[d.path] || '' }));
    if (at == null) f.items.push(...add); else f.items.splice(Math.min(at, f.items.length), 0, ...add);
    paint(els.get(f.id), f); const panel = $('.panel.on'); if (panel && openId === f.id) fillPanel(panel, f);
    else { const el = els.get(f.id); el && el.animate([{ transform: el.style.transform + ' scale(1.12)' }, { transform: el.style.transform }], { duration: SPR.open.duration, easing: SPR.open.easing }); }
    save(); toast(`Added ${desc.length} to ${f.name}`);
  }

  // ---------- Add apps: every app on this PC in one searchable sheet (Start menu, Store, Steam, Epic), files as a fallback ----------
  let pickerEl = null; const iconCache = new Map();
  async function openPicker(f) {
    if (pickerEl) return; closeMenu();
    const C = window.HiveCategorize, kind = C && C.kindOf(f.name), fw = String(f.name).toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 3);
    const inHive = new Map(); for (const g of state.folders) for (const i of g.items) { inHive.set((i.path || '').toLowerCase(), g); if (i.name) inHive.set('n:' + i.name.toLowerCase(), g); }
    const where = a => inHive.get((a.path || '').toLowerCase()) || inHive.get('n:' + a.name.toLowerCase()) || null;
    const suits = a => { if (!C) return false; const n = a.name.toLowerCase(); if (fw.some(w => n.includes(w))) return true;
      if (!kind || kind === 'Misc') return false; const r = C.ruleFor({ name: a.name, ext: '.lnk', target: a.target || a.path }); return r && r.name === kind; };
    const chosen = new Set(); let apps = null, filter = 'all', q = '';
    pickerEl = h('div', 'picker-layer'); pickerEl.innerHTML = `<div class="picker" role="dialog" aria-modal="true" aria-label="Add apps to ${esc(f.name)}">
      <header><div><small>ADD TO</small><b>${esc(f.name)}</b></div><button class="pk-x" aria-label="Close">×</button></header>
      <div class="pk-search"><svg viewBox="0 0 24 24" width="16" height="16"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="m16 16 4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><input placeholder="Search every app on this ${api.platform === 'darwin' ? 'Mac' : 'PC'}" spellcheck="false"></div>
      <div class="pk-chips"></div><div class="pk-list" tabindex="-1"><div class="pk-loading">Finding your apps…</div></div>
      <footer><button class="pk-browse">Browse for a file…</button><span class="pk-count"></span><button class="pk-add" disabled>Add</button></footer></div>`;
    setCols(pickerEl.querySelector('.picker'), f); document.body.appendChild(pickerEl); api.focus(true); // wears the folder's own colours
    const list = pickerEl.querySelector('.pk-list'), input = pickerEl.querySelector('input'), addBtn = pickerEl.querySelector('.pk-add'), chips = pickerEl.querySelector('.pk-chips');
    setTimeout(() => input.focus(), 30);
    const close = () => { if (!pickerEl) return; pickerEl.remove(); pickerEl = null; const it = $('.panel.on .add-apps'); it && it.focus(); };
    const counts = () => { const n = chosen.size; addBtn.disabled = !n; addBtn.textContent = n ? `Add ${n}` : 'Add'; pickerEl.querySelector('.pk-count').textContent = n ? `${n} selected` : ''; };
    const visible = () => { if (!apps) return []; const ql = q.trim().toLowerCase();
      return apps.filter(a => (filter === 'all' ? !a.system : filter === 'sug' ? a.sug : filter === 'games' ? a.game : filter === 'store' ? (a.store || a.source === 'Microsoft Store') : filter === 'win' ? a.system : true)
        && (!ql || a.name.toLowerCase().includes(ql) || (a.source || '').toLowerCase().includes(ql))); };
    const tile = a => { const w = where(a), here = w === f, ic = iconCache.get(a.iconSrc || a.path) || a.icon || '';
      return `<button class="pk-app${chosen.has(a.path) ? ' on' : ''}${here ? ' here' : ''}" data-p="${esc(a.path)}" ${here ? 'disabled' : ''} title="${esc(a.name)}${w ? ' · in ' + esc(w.name) : ''}">
        <span class="pk-ic">${ic ? `<img src="${esc(ic)}" alt="">` : `<i>${esc(a.name.slice(0, 1).toUpperCase())}</i>`}</span><span class="pk-n">${esc(a.name)}</span>
        <small>${here ? 'Already here' : w ? 'In ' + esc(w.name) : esc(a.source)}</small><em class="pk-tick" aria-hidden="true"></em></button>`; };
    function drawChips() { const has = k => apps && apps.some(a => k(a));
      const cs = [['all', 'All apps'], ...(apps && apps.some(a => a.sug) ? [['sug', `Suggested for ${f.name}`]] : []), ...(has(a => a.game) ? [['games', 'Games']] : []), ...(has(a => a.store || a.source === 'Microsoft Store') ? [['store', api.platform === 'darwin' ? 'App Store apps' : 'Store apps']] : []), ...(has(a => a.system) ? [['win', api.platform === 'darwin' ? 'macOS tools' : 'Windows tools']] : [])];
      chips.innerHTML = cs.map(([k, l]) => `<button data-f="${k}" class="${filter === k ? 'on' : ''}">${esc(l)}</button>`).join(''); }
    let io = null;
    function draw() { const v = visible();
      if (!apps) return;
      if (!v.length) { list.innerHTML = `<div class="pk-loading">${q ? `No app called “${esc(q)}”. Try <b>Browse for a file…</b>` : 'Nothing here'}</div>`; return; }
      const sug = filter === 'all' && !q ? v.filter(a => a.sug) : [], rest = sug.length ? v.filter(a => !a.sug) : v;
      list.innerHTML = (sug.length ? `<h4>Suggested for ${esc(f.name)}</h4><div class="pk-grid">${sug.map(tile).join('')}</div><h4>All apps</h4>` : '') + `<div class="pk-grid">${rest.map(tile).join('')}</div>`;
      lazyIcons(); }
    // icons load as tiles scroll into view, 24 at a time (the shell gives real 256 px icons, cached for a week)
    let want = new Set(), iconT = null;
    function lazyIcons() { if (io) io.disconnect(); io = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { const a = apps.find(x => x.path === e.target.dataset.p); if (a && a.iconSrc && !iconCache.has(a.iconSrc)) want.add(a.iconSrc); io.unobserve(e.target); } clearTimeout(iconT); iconT = setTimeout(fetchIcons, 60); }, { root: list, rootMargin: '200px' });
      list.querySelectorAll('.pk-app').forEach(b => { const a = apps.find(x => x.path === b.dataset.p); if (a && a.iconSrc && !iconCache.has(a.iconSrc)) io.observe(b); }); }
    let fetching = false;
    async function fetchIcons() { if (fetching || !want.size || !pickerEl) return; fetching = true; const batch = [...want].slice(0, 24); batch.forEach(p => want.delete(p));
      try { const m = await api.icons(batch); for (const p of batch) { iconCache.set(p, m[p] || ''); if (!m[p] || !pickerEl) continue;
        for (const a of apps.filter(x => x.iconSrc === p)) { const b = list.querySelector(`.pk-app[data-p="${CSS.escape(a.path)}"] .pk-ic`); if (b) b.innerHTML = `<img src="${esc(m[p])}" alt="">`; } } } catch (e) {}
      fetching = false; if (want.size) fetchIcons(); }
    pickerEl.addEventListener('pointerdown', e => { if (e.target === pickerEl) close(); });
    pickerEl.addEventListener('keydown', e => { e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); if (q) { q = ''; input.value = ''; draw(); } else close(); }
      if (e.key === 'Enter' && e.target === input) { e.preventDefault(); const v = visible().filter(a => where(a) !== f); if (chosen.size) addBtn.click(); else if (v.length === 1) { chosen.add(v[0].path); addBtn.click(); } } }, true);
    input.addEventListener('input', () => { q = input.value; draw(); });
    pickerEl.querySelector('.pk-x').onclick = close;
    chips.onclick = e => { const b = e.target.closest('[data-f]'); if (!b) return; filter = b.dataset.f; drawChips(); draw(); list.scrollTop = 0; };
    list.addEventListener('click', e => { const b = e.target.closest('.pk-app'); if (!b || b.disabled) return; const p = b.dataset.p;
      chosen.has(p) ? chosen.delete(p) : chosen.add(p); list.querySelectorAll(`.pk-app[data-p="${CSS.escape(p)}"]`).forEach(x => x.classList.toggle('on', chosen.has(p))); counts(); });
    list.addEventListener('dblclick', e => { const b = e.target.closest('.pk-app'); if (!b || b.disabled) return; chosen.add(b.dataset.p); addBtn.click(); });
    pickerEl.querySelector('.pk-browse').onclick = async () => { const ps = await api.pickFiles(); if (ps && ps.length) { close(); addItems(f, ps); } };
    addBtn.onclick = async () => { if (!chosen.size) return; const pick = apps.filter(a => chosen.has(a.path)); close();
      const need = pick.filter(a => a.iconSrc && !iconCache.get(a.iconSrc)).map(a => a.iconSrc); if (need.length) { try { const m = await api.icons(need); for (const p of need) iconCache.set(p, m[p] || ''); } catch (e) {} }
      f.items.push(...pick.map(a => ({ id: uid(), name: a.name, path: a.path, target: a.target || '', icon: iconCache.get(a.iconSrc) || a.icon || '' })));
      paint(els.get(f.id), f); const panel = $('.panel.on'); if (panel && openId === f.id) fillPanel(panel, f); save(); predecode();
      toast(`Added ${pick.length} to ${f.name}`, () => { const ids = new Set(f.items.slice(-pick.length).map(i => i.id)); f.items = f.items.filter(i => !ids.has(i.id)); paint(els.get(f.id), f); const p2 = $('.panel.on'); if (p2 && openId === f.id) fillPanel(p2, f); save(); }); };
    try { apps = await api.listApps(); } catch (e) { apps = []; }
    if (!pickerEl) return;
    for (const a of apps) { a.sug = suits(a); a.game = a.source === 'Steam' || a.source === 'Epic Games' || (C && C.ruleFor({ name: a.name, ext: '.lnk', target: a.target || a.path }).name === 'Games'); }
    if (apps.some(a => a.sug) && kind && kind !== 'Misc' && kind !== 'General files') filter = 'all';
    drawChips(); draw(); counts();
  }
  window.HivePicker = { open: id => openPicker(state.folders.find(f => f.id === id)), get el() { return pickerEl; } };

  // ---------- menus ----------
  function closeMenu() { if (menuEl) { note('menu closed'); menuEl.remove(); menuEl = null; refreshInteractive(); } }
  function showMenu(x, y, build) {
    closeMenu(); note('menu opened'); menuEl = h('div', 'menu'); build(menuEl); document.body.appendChild(menuEl);
    const r = menuEl.getBoundingClientRect(), left = Math.min(x, innerWidth - r.width - 8), top = Math.min(y, innerHeight - r.height - 8);
    menuEl.style.left = left + 'px'; menuEl.style.top = top + 'px'; menuEl.style.setProperty('--ox', (x - left) + 'px'); menuEl.style.setProperty('--oy', (y - top) + 'px');
    api.setInteractive(true);
  }
  const mi = (label, fn, cls = '') => { const b = h('button', 'mi ' + cls, label); b.addEventListener('click', e => { e.stopPropagation(); note('menu item', label);
    try { fn(b); } catch (err) { note('PAGE ERROR', err.message); api.diag && api.diag('menu "' + label + '" failed: ' + (err.stack || err)); closeMenu(); } }); return b; };
  document.addEventListener('pointerdown', e => { if (menuEl && !menuEl.contains(e.target)) closeMenu(); }, true);
  function hexMenu(id, x, y) {
    const f = state.folders.find(z => z.id === id), pal = Styles.get(state.settings.style).palette;
    showMenu(x, y, m => {
      m.append(mi('Open', () => { closeMenu(); openFolder(id); }));
      m.append(mi('Rename', () => { closeMenu(); openFolder(id); setTimeout(() => { const p = $('.panel.on'); p && renameFolderInline(p, f); }, SPR.open.duration * .6); }));
      const sw = h('div', 'swatches');
      (pal || []).forEach((c, i) => { const b = h('button', 'swatch' + (i === f.color ? ' on' : '')); b.style.setProperty('--sw', c);
        b.addEventListener('click', () => { f.color = i; setC(f, null); paint(els.get(f.id), f); save(); sw.querySelectorAll('.swatch').forEach(s => s.classList.toggle('on', s === b)); }); sw.append(b); });
      if (Styles.get(state.settings.style).kind !== 'ombre') m.append(colourWheel(f, sw));
      const em = h('div', 'emoji-row'); ['🎮', '🎵', '🎨', '💼', '🌐', '💬', '🎬', '📚', '🛠️', '📷', '⭐', '✕'].forEach(x => { const b = h('button', 'emo' + ((f.emoji || '✕') === x ? ' on' : ''), x);
        b.title = x === '✕' ? 'No emoji' : 'Show on the hexagon'; b.addEventListener('click', e => { e.stopPropagation(); if (x === '✕') delete f.emoji; else f.emoji = x; paint(els.get(f.id), f); save(); em.querySelectorAll('.emo').forEach(z => z.classList.toggle('on', z === b)); }); em.append(b); });
      m.append(em);
      m.append(h('div', 'sep'));
      m.append(mi('New folder', () => { closeMenu(); newFolder(); }));
      m.append(mi('Hive settings…', () => { closeMenu(); api.openSettings && api.openSettings(); }));
      m.append(h('div', 'sep'));
      m.append(mi('Delete folder', () => { closeMenu(); deleteFolder(id); }, 'danger'));
    });
  }
  // any colour: drag on the wheel (hue round, strength outward) and set brightness with the slider
  const hsl2hex = (H, S, L) => { S /= 100; L /= 100; const k = n => (n + H / 30) % 12, a = S * Math.min(L, 1 - L),
    c = n => Math.round(255 * (L - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))).toString(16).padStart(2, '0'); return '#' + c(0) + c(8) + c(4); };
  function colourWheel(f, sw) {
    const box = h('div', 'wheel-box'), wh = h('div', 'wheel'), dot = h('i'), lt = h('input', 'light'); let hue = 0, sat = 0, set = false;
    lt.type = 'range'; lt.min = 15; lt.max = 85; lt.value = 50; lt.title = 'Brightness'; wh.title = 'Pick any colour'; wh.append(dot);
    // saved colours: the arrow saves this folder's colour; "Saved colours" opens the list (click to use, right-click to forget)
    const row = h('div', 'wheel-row'), keep = h('button', 'keep', '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>'),
      list = h('div', 'saved'), side = h('div', 'saved-col');
    keep.title = 'Save this colour'; side.append(keep, list); row.append(wh, side); box.append(row, lt);
    const saved = () => state.settings.savedColors || (state.settings.savedColors = []);
    const fillSaved = () => { list.innerHTML = ''; 
      saved().forEach(c => { const b = h('button', 'swatch'); b.style.setProperty('--sw', c); b.title = c + ' (right-click to remove)';
        b.addEventListener('click', e => { e.stopPropagation(); setC(f, c); paint(els.get(f.id), f); sw.querySelectorAll('.swatch').forEach(s => s.classList.remove('on')); save(); });
        b.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); saved().splice(saved().indexOf(c), 1); save(); fillSaved(); }); list.append(b); }); };
    keep.addEventListener('click', e => { e.stopPropagation(); const c = cc(f) || Styles.colours(state.settings.style, f.color).base; if (!saved().includes(c)) { saved().unshift(c); saved().length = Math.min(saved().length, 20); save(); }
      fillSaved(); keep.animate([{ transform: 'translateX(4px)' }, { transform: 'none' }], { duration: 250 }); });
    fillSaved();
    const apply = () => { if (!set) return; setC(f, hsl2hex(hue, sat, +lt.value)); paint(els.get(f.id), f); sw.querySelectorAll('.swatch').forEach(s => s.classList.remove('on')); };
    const pick = ev => { const r = wh.getBoundingClientRect(), R = r.width / 2, dx = ev.clientX - r.left - R, dy = ev.clientY - r.top - R, d = Math.min(R, Math.hypot(dx, dy));
      hue = (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360; sat = d / R * 100; set = true;
      const a = Math.atan2(dy, dx); dot.style.left = (R + Math.cos(a) * d) + 'px'; dot.style.top = (R + Math.sin(a) * d) + 'px'; dot.style.opacity = 1; apply(); };
    wh.addEventListener('pointerdown', ev => { ev.stopPropagation(); wh.setPointerCapture(ev.pointerId); pick(ev); wh.onpointermove = pick; });
    wh.addEventListener('pointerup', () => { wh.onpointermove = null; save(); });
    lt.addEventListener('input', () => { wh.style.setProperty('--l', lt.value + '%'); apply(); }); lt.addEventListener('change', save);
    return box;
  }
  function itemMenu(f, it, b, x, y) {
    showMenu(x, y, m => {
      m.append(mi('Open', () => { closeMenu(); launch(it, b); }));
      m.append(mi('Rename', () => { closeMenu(); renameItemInline(f, it, b); }));
      m.append(mi(api.platform === 'darwin' ? 'Show in Finder' : 'Show in File Explorer', () => { closeMenu(); api.reveal(it.path); }));
      m.append(h('div', 'sep'));
      m.append(mi('Remove from folder', () => {
        closeMenu(); const idx = f.items.indexOf(it); f.items.splice(idx, 1);
        const refresh = () => { const p = $('.panel.on'); if (p && openId === f.id) fillPanel(p, f); paint(els.get(f.id), f); save(); };
        refresh(); releaseItems([it]); toast(`Removed “${it.name}”`, async () => { f.items.splice(idx, 0, it); await adoptItems([it]); refresh(); });
      }, 'danger'));
    });
  }
  // items Hive took off the desktop go back there when removed (and come back in on undo); paths are updated and saved
  function moveItem(from, it, to, at = null) {
    const idx = from.items.indexOf(it); if (!to || idx < 0) return;
    if (to === from && (at == null || at === idx || at === idx + 1)) return; // dropped back where it was
    const redo = () => { [from, to].forEach(f => paint(els.get(f.id), f)); const p = $('.panel.on'); if (p && (p._ctx.f === to || p._ctx.f === from)) fillPanel(p, p._ctx.f); save(); };
    from.items.splice(idx, 1); let k = at == null ? to.items.length : (to === from && at > idx ? at - 1 : at); k = Math.max(0, Math.min(k, to.items.length)); to.items.splice(k, 0, it); redo();
    if (to === from) return; // a reorder needs no undo message
    toast(`Moved “${it.name}” to ${to.name}`, () => { to.items.splice(to.items.indexOf(it), 1); from.items.splice(idx, 0, it); redo(); });
  }
  function movedToDesktop(f, it, file) { // Windows put the dragged app on the desktop: it has moved there (Undo brings it back)
    const idx = f.items.indexOf(it); if (idx < 0) return; f.items.splice(idx, 1); lastDragged = null;
    const redo = () => { paint(els.get(f.id), f); const p = $('.panel.on'); if (p && p._ctx.f === f) fillPanel(p, f); save(); }; redo();
    toast(`Moved “${it.name}” to your desktop`, async () => { await api.undoDesktopDrop(file); if (!f.items.includes(it)) f.items.splice(Math.min(idx, f.items.length), 0, it); redo(); });
  }
  async function toDesktop(f, it) { // dragging an app out onto the desktop moves it there (Undo puts it back)
    const r = api.dropToDesktop ? await api.dropToDesktop() : null;
    if (!r || !r.ok) { toast(`Couldn't put “${it.name}” on the desktop`); return; }
    const idx = f.items.indexOf(it); if (idx >= 0) f.items.splice(idx, 1);
    const redo = () => { paint(els.get(f.id), f); const p = $('.panel.on'); if (p && p._ctx.f === f) fillPanel(p, f); save(); }; redo();
    toast(`Moved “${it.name}” to your desktop`, async () => { if (!r.existed) await api.undoDesktopDrop(r.path); if (!f.items.includes(it)) f.items.splice(Math.min(idx, f.items.length), 0, it); redo(); });
  }
  async function releaseItems(items) { const np = await api.release(items.map(i => i.path)); items.forEach((it, k) => { it.path = np[k]; }); save(); }
  async function adoptItems(items) { const np = await api.adopt(items.map(i => i.path)); items.forEach((it, k) => { it.path = np[k]; }); save(); }
  function newFolder() {
    const used = new Set(state.folders.map(f => f.color)); let color = 0; while (used.has(color) && color < 9) color++;
    const f = { id: uid(), name: 'New folder', color, items: [], pos: nextPos() };
    state.folders.push(f); render(true); save(); return f;
  }
  function deleteFolder(id) {
    const el = els.get(id), idx = state.folders.findIndex(f => f.id === id), gone = state.folders[idx];
    state.folders.splice(idx, 1); releaseItems(gone.items);
    const a = el.animate([{ opacity: 1, transform: el.style.transform }, { opacity: 0, transform: el.style.transform + ' scale(.6)' }], { duration: 200, easing: 'ease-in', fill: 'forwards' });
    a.finished.then(() => { els.delete(id); el.remove(); if (state.settings.shape !== 'custom') applyShape(state.settings.shape); else { render(true); save(); } });
    toast(`Deleted “${gone.name}”`, async () => {
      state.folders.splice(idx, 0, gone); await adoptItems(gone.items);
      if (state.settings.shape !== 'custom') applyShape(state.settings.shape); else { render(true); save(); }
    });
  }

  // ---------- drag & drop from File Explorer: onto a hexagon, or into an open folder ----------
  let dropHex = null;
  const inRect = (r, x, y, pad = 0) => x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
  const dropTargetAt = (x, y) => {
    const panel = $('.panel.on'); if (panel && !panel._closing && inRect(panel.getBoundingClientRect(), x, y)) return { panel, f: panel._ctx.f };
    for (const [id, el] of els) { const fl = el.querySelector('.fill'); if (!fl || el.classList.contains('hidden')) continue; const r = fl.getBoundingClientRect();
      if (inRect(r, x, y, -r.width * .06) && Math.hypot(x - (r.left + r.right) / 2, y - (r.top + r.bottom) / 2) < r.width * .5) return { hex: el, f: state.folders.find(f => f.id === id) }; }
    const ar = addHex.querySelector('.fill'); if (ar && inRect(ar.getBoundingClientRect(), x, y, -6)) return { add: true };
    return null;
  };
  // ---------- spring-loaded folders: hover a hexagon while dragging and it opens; a slot shows where the app will land ----------
  let springHex = null, springAt = 0, leaveAt = 0, ph = null, phIndex = -1, springOpen = null, pendingOpen = null;
  function placeAt(panel, x, y) {
    let grid = $('.grid', panel); if (!grid) { $('.body', panel).innerHTML = '<div class="grid"></div>'; grid = $('.grid', panel); } // empty folder: make room for the first app
    const items = [...grid.querySelectorAll('.item:not(.ph)')];
    let idx = items.length;
    for (let i = 0; i < items.length; i++) { const r = items[i].getBoundingClientRect(); if (y < r.top || (y <= r.bottom && x < r.left + r.width / 2)) { idx = i; break; } }
    if (idx === phIndex && ph && ph.isConnected) return;
    const before = new Map(items.map(el => [el, el.getBoundingClientRect()]));
    if (!ph) { ph = h('div', 'item ph'); ph.style.height = (items[0] ? items[0].offsetHeight : 112) + 'px'; }
    grid.insertBefore(ph, items[idx] || null); phIndex = idx;
    for (const el of items) { const a = before.get(el), b = el.getBoundingClientRect(), dx = a.left - b.left, dy = a.top - b.top;
      if (dx || dy) el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: SPR.move.duration, easing: SPR.move.easing }); }
    ph.animate([{ transform: 'scale(.6)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: SPR.hover.easing });
  }
  function clearPlace() { const p = ph && ph.closest('.panel'); if (ph) ph.remove(); ph = null; phIndex = -1; if (p && p._ctx && !p._ctx.f.items.length) fillPanel(p, p._ctx.f); }
  function markSource(panel) { if (dragSrc && panel && panel._ctx.f === dragSrc.f) { const b = panel.querySelector(`.item[data-id="${dragSrc.it.id}"]`); b && b.classList.add('src'); } }
  document.addEventListener('dragenter', () => api.setInteractive(true));
  document.addEventListener('dragover', e => {
    e.preventDefault(); const t = dropTargetAt(e.clientX, e.clientY), nh = t && (t.hex || (t.add && addHex)) || null;
    if (dropHex !== nh) { dropHex && dropHex.classList.remove('drop-target'); dropHex = nh; nh && nh.classList.add('drop-target'); }
    const p = $('.panel.on'); p && p.classList.toggle('drop-target', !!(t && t.panel));
    e.dataTransfer.dropEffect = t || dragSrc ? 'link' : 'none';
    const now = Date.now();
    // Folders open in the middle of the screen, away from their hexagon, so an open folder stays open while the pointer is on
    // it or on the hexagon that opened it; dwelling on another hexagon switches folders; only a pause over empty desktop closes
    // it. (Closing whenever the pointer left the folder made it flap open/shut while resting on the hexagon - owner's video.)
    const opEl = p && springOpen && p._ctx.f.id === springOpen ? els.get(springOpen) : null, opR = opEl && opEl.querySelector('.fill').getBoundingClientRect();
    const onOpener = !!(opR && inRect(opR, e.clientX, e.clientY, 8)); // its hexagon is hidden while the folder is open, so check the spot
    if (t && t.hex && !onOpener && (!p || !t.panel)) {
      if (springHex !== t.hex) { springHex = t.hex; springAt = now; }
      else if (now - springAt > 450) { springHex = null; note('spring-open', t.f.name); if (p) { closeFolder(); pendingOpen = t.f.id; } else if (!openId) { springOpen = t.f.id; openFolder(t.f.id); setTimeout(() => markSource($('.panel.on')), 30); } }
    } else springHex = null;
    if (pendingOpen && !openId) { springOpen = pendingOpen; openFolder(pendingOpen); pendingOpen = null; setTimeout(() => markSource($('.panel.on')), 30); }
    if (p && t && t.panel) { leaveAt = 0; placeAt(p, e.clientX, e.clientY); }
    else if (p) { if (ph) clearPlace(); const near = inRect(p.getBoundingClientRect(), e.clientX, e.clientY, 160); // time to carry the app across to the folder
      if (t || onOpener || near) leaveAt = 0; else if (!leaveAt) leaveAt = now; else if (now - leaveAt > 2200) { leaveAt = 0; springOpen = null; note('spring-close'); closeFolder(); } }
    if (!t && !p && !dragSrc && !peeking && interactive) { interactive = false; api.setInteractive(false); } // a file from Explorer: let it fall through to the desktop
  });
  const clearDrop = () => { if (ph) clearPlace(); springHex = null; leaveAt = 0; pendingOpen = null; dropHex && dropHex.classList.remove('drop-target'); dropHex = null; const p = $('.panel.on'); p && p.classList.remove('drop-target'); refreshInteractive(); };
  document.addEventListener('dragleave', e => { if (!e.relatedTarget) clearDrop(); });
  document.addEventListener('drop', e => {
    e.preventDefault(); const t = dropTargetAt(e.clientX, e.clientY), at = t && t.panel && phIndex >= 0 ? phIndex : null; clearDrop();
    const dropped = [...e.dataTransfer.files].map(file => api.pathForFile(file)).filter(Boolean);
    const own = dropped.some(p => /[\\/]drag[\\/]\d{10,}[\\/][^\\/]+$/i.test(p)); // Hive's own temporary shortcut from a drag-out
    const src0 = dragSrc || (own && lastDragged && Date.now() - lastDragged.t < 300000 ? lastDragged : null);
    if (src0) { // an app dragged out of a folder: always a move, never a copy
      const src = src0; dragSrc = null; lastDragged = null; note('drop', t ? (t.panel ? 'in folder at ' + at : t.add ? 'on new folder' : 'on hexagon') : 'on desktop');
      if (!t) { toDesktop(src.f, src.it); return; } // empty desktop: Hive's window is on top here, so it puts the app there itself
      moveItem(src.f, src.it, t.add ? newFolder() : t.f, at); return;
    }
    if (!t || own) return; // never add Hive's temporary drag shortcut as an app
    const paths = dropped; if (!paths.length) return;
    if (t.add) { const f = newFolder(); addItems(f, paths); } else addItems(t.f, paths, at); // dropping on "+" makes a folder with them in it
  });

  // ---------- click-through: only hexes, the open folder, menus and undo toasts catch the mouse ----------
  let interactive = null, lastPt = { x: -1, y: -1 };
  function refreshInteractive(x = lastPt.x, y = lastPt.y) {
    let on;
    if (draggingOut && !peeking) { const pn = $('.panel.on'); on = x >= 0 && (!!dropTargetAt(x, y) || !!(pn && !pn._closing && inRect(pn.getBoundingClientRect(), x, y, 60))); } // the rest of the screen: Windows places the icon where you let go
    else on = peeking || !!openId || !!menuEl || !!tutorialEl || !!pickerEl || !!document.querySelector('.hex.dragging');
    // over another app's window (with a folder open): only Hive's own things catch the mouse; the rest goes to that window
    if (on && openId && !menuEl && !pickerEl && !tutorialEl && !dragSrc && x >= 0 && inHole(x, y) && !document.querySelector('.hex.dragging')) {
      const el = document.elementFromPoint(x, y); on = !!(el && el.closest('.panel, .hex .fill, .toast.has-undo, .menu')); }
    if (!on && !draggingOut && x >= 0) { const el = document.elementFromPoint(x, y); on = !!(el && (el.closest('.hex-body .fill') || (!draggingOut && el.closest('.toast.has-undo')))); }
    if (on !== interactive) { interactive = on; note('catching clicks', on); api.setInteractive(on); }
  }
  let held = false, heldAt = 0;
  api.onCursor && api.onCursor((x, y, h) => { if (x >= 0) feedDrag(x, y, h); lastPt = { x, y }; if (h) heldAt = Date.now(); if (!!h !== held) note('left button (from Windows)', h ? 'down' : 'up', x + ',' + y); held = !!h; refreshInteractive(x, y); });
  // Self-repair, once a second: clear any state that can no longer be true, re-check click-through, and log what was fixed
  // (so a stuck Hive mends itself within a second and the log says why).
  setInterval(() => {
    if (!state) return; const fixed = [], idle = !held && Date.now() - heldAt > 1500;
    if (openId && !$('.panel')) { openId = null; openAnims = []; fixed.push('folder flag without a folder'); }
    if (menuEl && !menuEl.isConnected) { menuEl = null; fixed.push('menu flag without a menu'); }
    if (idle && document.querySelector('.hex.dragging')) { document.querySelectorAll('.hex.dragging').forEach(e => e.classList.remove('dragging')); slot.classList.remove('on'); render(false); fixed.push('hexagon stuck mid-drag'); }
    if (peeking && Date.now() - peekAt > 1500 && !document.hasFocus() && !$('.panel.on')) { endPeek(); fixed.push('search lost focus'); }
    if (fixed.length) { note('self-repair', fixed.join(', ')); api.diag && api.diag('fixed: ' + fixed.join(', ')); }
    refreshInteractive();
  }, 1000);
  setInterval(() => { if (interactive !== null) api.setInteractive(interactive); }, 2000);
  if (api.alive) { api.alive(); setInterval(api.alive, 5000); } // heartbeat: lets a relaunch tell a frozen Hive from a working one
  document.addEventListener('mousemove', e => { lastPt = { x: e.clientX, y: e.clientY }; refreshInteractive(); }, { passive: true });

  // ---------- frame timing probe (for verification) ----------
  window.__hiveAnim = {};
  function probe(name, ms) {
    const d = [], t0 = performance.now(); let last = t0;
    const tick = t => { d.push(t - last); last = t; if (t - t0 < ms + 40) requestAnimationFrame(tick); else {
      d.shift(); const s = [...d].sort((a, b) => a - b);
      const r = { slowAt: d.map((x, i) => x > 12 ? i + ':' + x.toFixed(0) : null).filter(Boolean).join(' '), frames: d.length, ms: Math.round(t - t0),
        avg: +(d.reduce((a, b) => a + b, 0) / d.length).toFixed(2), p95: +s[Math.floor(s.length * .95)].toFixed(2), max: +s[s.length - 1].toFixed(2), over20ms: d.filter(x => x > 20).length };
      window.__hiveAnim[name] = r; api.reportAnim && api.reportAnim(name, r);
    } };
    requestAnimationFrame(tick);
  }

  // ---------- misc ----------
  let toastEl = null;
  function toast(msg, undo, ms, label = 'Undo') {
    toastEl && toastEl.remove(); const life = ms || (undo ? 6000 : 2500);
    const t = toastEl = h('div', 'toast' + (undo ? ' has-undo' : ''), `<span>${esc(msg)}</span>`); t.style.animationDuration = life + 'ms';
    if (undo) { const b = h('button', 'undo', esc(label)); b.addEventListener('click', () => { undo(); t.remove(); refreshInteractive(); }); t.append(b); }
    document.body.appendChild(t); setTimeout(() => { t.remove(); if (toastEl === t) toastEl = null; refreshInteractive(); }, life);
  }
  // ---------- first-run welcome: short, then out of the way ----------
  const TOUR = [
    ['Hi, I’m Hive', 'Your desktop honeycomb. Watch your hexagons try on a few looks; they’ll be back to yours in a moment.'],
    ['Grab, drag, right-click', 'Press and hold a honeycomb to drag it anywhere. Right-click one to rename it, change its colour, or give it an emoji.'],
    ['Make it yours', 'Right-click Hive and choose Hive settings… for styles, patterns and colours. Press SEARCHKEY to find any app from anywhere.']
  ];
  const FAVES = ['pastel', 'pop', 'candy', 'onyx', 'walnut', 'metal', 'glass', 'tint', 'holo', 'aurora', 'crystal'];
  let tourAt = 0, currentHotkey = '', flashOrig = null, flashT = null;
  function tourShowcase() {
    // drawn in the Hive signature shape (the brand layout), labelled with the starter honeycombs
    const P = Geo.shapePositions('signature', 9), names = ['Games', 'Tools', 'Media', 'Social', 'Dev', 'Web', 'Files', 'Misc', 'New'];
    const S = 62, R = 54, mx = (Math.min(...P.map(p => p.x)) + Math.max(...P.map(p => p.x))) / 2, my = (Math.min(...P.map(p => p.y)) + Math.max(...P.map(p => p.y))) / 2;
    const cells = P.map((p, i) => [Math.round(290 + (p.x - mx) * S), Math.round(165 + (p.y - my) * S), names[i]]);
    const hexes = cells.map(([x,y,label],i) => {
      const pts = [...Array(6).keys()].map(k => `${(x+R*Math.cos(k*Math.PI/3)).toFixed(1)},${(y+R*Math.sin(k*Math.PI/3)).toFixed(1)}`).join(' ');
      return `<g class="sample-hex h${i}" style="--i:${i}"><polygon points="${pts}"/><text x="${x}" y="${y+5}" text-anchor="middle">${label}</text></g>`;
    }).join('');
    return `<div class="tour-stage${tourAt === TOUR.length - 1 ? ' finale' : ''}${tourAt === 0 ? ' cycling' : ''}"><svg viewBox="0 0 580 330" aria-hidden="true"><defs><linearGradient id="tour-glass" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#ffe2d9" stop-opacity=".47"/><stop offset="1" stop-color="#f5b9b5" stop-opacity=".26"/></linearGradient></defs>${hexes}</svg></div>`;
  }
  // the real hexagons try on six of the owner's favourite styles (random order), each eased in with a soft glow, then
  // return to the user's own; Next or Skip ends it at once. Nothing is saved and the shape never changes.
  function flashStyles() {
    stopFlash(); if (!state.folders.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    flashOrig = state.settings.style; const order = FAVES.filter(x => x !== flashOrig && Styles.SETS.some(z => z.id === x)).sort(() => Math.random() - .5).slice(0, 6); let k = 0;
    // a deliberate rhythm: ease in, quicker through the middle, slow down, a held beat, then home (about 5 s in all)
    const HOLD = [1000, 820, 700, 700, 820, 1150];
    const step = () => { if (flashOrig == null) return; if (k >= order.length) { stopFlash(); return; }
      state.settings.style = order[k]; render(false); glow(); flashT = setTimeout(step, HOLD[k++] || 800); };
    flashT = setTimeout(step, 750);
  }
  // each new look settles in: a soft lift of light that eases away, instead of a hard swap
  function glow() { try { hive.animate([{ opacity: .72, filter: 'brightness(1.28) saturate(1.12)', transform: 'scale(.992)' }, { opacity: 1, filter: 'none', transform: 'none' }], { duration: 520, easing: 'cubic-bezier(.16,1,.3,1)' }); } catch (e) {} }
  function stopFlash() { clearTimeout(flashT); flashT = null; if (flashOrig != null) { state.settings.style = flashOrig; flashOrig = null; render(false); glow(); } }
  function paintTour() {
    if (!tutorialEl) return;
    const [title, copy] = TOUR[tourAt], last = tourAt === TOUR.length - 1;
    tutorialEl.innerHTML = `<article class="tour-card${tourAt ? ' step' : ''}" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      ${tourShowcase()}<div class="tour-mark"><span class="tour-hex">⬡</span><span>WELCOME</span><span class="tour-count">${tourAt + 1} / ${TOUR.length}</span></div>
      <h2 id="tour-title">${esc(title)}</h2><p>${esc(copy.replace('SEARCHKEY', currentHotkey || 'the search shortcut'))}</p>
      <div class="tour-dots" aria-hidden="true">${TOUR.map((_, i) => `<i class="${i === tourAt ? 'on' : i < tourAt ? 'past' : ''}"></i>`).join('')}</div>
      <footer><button class="tour-skip" data-tour="skip">${last ? '' : 'Skip'}</button><div>${tourAt ? '<button class="tour-back" data-tour="back">Back</button>' : ''}<button class="tour-next" data-tour="next">${last ? 'OK, let’s go' : 'Next'}</button></div></footer>
    </article>`;
    const sk = tutorialEl.querySelector('[data-tour="skip"]'); if (last) sk.style.visibility = 'hidden'; sk.onclick = finishTour;
    tutorialEl.querySelector('[data-tour="back"]')?.addEventListener('click', () => { tourAt = Math.max(0, tourAt - 1); paintTour(); });
    tutorialEl.querySelector('[data-tour="next"]').onclick = () => { if (last) finishTour(); else { if (tourAt === 0) stopFlash(); tourAt++; paintTour(); } };
    tutorialEl.querySelector('[data-tour="next"]').focus();
  }
  function startTour() {
    if (!state) return; stopFlash(); closeMenu(); if ($('.panel.on')) closeFolder();
    if (!tutorialEl) { tutorialEl = h('div', 'tour-scrim'); document.body.appendChild(tutorialEl); }
    document.body.classList.add('touring'); tourAt = 0; tutorialEl.innerHTML = ''; api.setInteractive(true); api.focus(true);
    setTimeout(() => { if (tutorialEl) { paintTour(); flashStyles(); } }, 900); // the screen darkens first, then Hive drops in
    if (api.hotkey) api.hotkey().then(k => { currentHotkey = k || ''; if (tutorialEl && tourAt === TOUR.length - 1) paintTour(); }).catch(() => {});
  }
  function finishTour() {
    if (!tutorialEl) return; stopFlash();
    const el = tutorialEl; tutorialEl = null; el.classList.add('leaving'); document.body.classList.remove('touring');
    setTimeout(() => el.remove(), 260); state.settings.tutorialSeen = true; flushSave(); api.focus(false); refreshInteractive();
  }
  addEventListener('keydown', e => { if (!tutorialEl) return; if (e.key === 'Escape') { e.preventDefault(); finishTour(); } });
  const uid = () => Math.random().toString(36).slice(2, 10);
  let saveT = null; function flushSave() { clearTimeout(saveT); saveT = null; api.save(flashOrig != null ? { ...state, settings: { ...state.settings, style: flashOrig } } : state); } // a style being shown off in the welcome is never saved
  function save() { clearTimeout(saveT); saveT = setTimeout(flushSave, 250); }
  addEventListener('beforeunload', flushSave); // never drop a change made just before quitting
  addEventListener('resize', () => { if (state) render(false); });
  function setSetting(k, v) { state.settings[k] = v; if (k === 'shape') applyShape(v); else { render(true); save(); } }

  // ---------- peek + quick search: Ctrl+Alt+Space from anywhere ----------
  const peekBack = h('div', 'peek-back'); document.body.insertBefore(peekBack, document.body.firstChild);
  const peekEl = h('div', 'peek', `<div class="search"><svg viewBox="0 0 24 24" width="20" height="20"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="m16 16 4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><input placeholder="Search your apps" spellcheck="false"></div><div class="results"></div><div class="peek-hint">Enter opens · ↑ ↓ choose · Esc closes</div>`);
  document.body.append(peekEl);
  const sIn = $('input', peekEl), sRes = $('.results', peekEl); let hits = [], hi = 0;
  const score = (q, n) => { n = n.toLowerCase(); if (!q) return 1; const i = n.indexOf(q); if (i === 0) return 100; if (i > 0) return 60 - Math.min(i, 30) + (/[\s\-_.]/.test(n[i - 1]) ? 25 : 0);
    let k = 0; for (const ch of n) if (ch === q[k]) k++; return k === q.length ? 20 : 0; };
  function search() {
    const q = sIn.value.trim().toLowerCase(), now = Date.now(); hits = [];
    for (const f of state.folders) for (const it of f.items) { const sc = score(q, it.name); if (sc) hits.push({ f, it, sc: sc + Math.min(30, (it.uses || 0) * 3) + (it.last && now - it.last < 3 * 864e5 ? 10 : 0) }); }
    hits.sort((a, b) => b.sc - a.sc); hits = hits.slice(0, 8); hi = 0; drawHits();
  }
  function drawHits() {
    sRes.innerHTML = hits.length ? hits.map((x, i) => `<button class="hit${i === hi ? ' on' : ''}" data-i="${i}"><img src="${esc(x.it.icon || '')}" alt=""><span>${esc(x.it.name)}</span><small>${esc(x.f.emoji ? x.f.emoji + ' ' : '')}${esc(x.f.name)}</small></button>`).join('')
      : `<div class="none">${state.folders.some(f => f.items.length) ? 'No matching apps' : 'Add apps to a folder first'}</div>`;
  }
  function runHit(x) { if (!x) return; used(x.it); api.launch(x.it.path).then(ok => { if (ok === false) toast(`Couldn't open “${x.it.name}” — the file may have moved`); }); endPeek(); }
  function startPeek() { if (!state) return; if (!peeking) { peeking = true; peekAt = Date.now(); closeMenu(); document.body.classList.add('peeking'); sIn.value = ''; search(); refreshInteractive(); } setTimeout(() => { sIn.focus(); sIn.select(); }, 40); }
  function endPeek() { if (!peeking) return; peeking = false; document.body.classList.remove('peeking'); sIn.blur(); if ($('.panel.on')) closeFolder(); api.peekEnd && api.peekEnd(); interactive = null; refreshInteractive(); }
  sIn.addEventListener('input', search);
  sIn.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (hits.length) { hi = (hi + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length; drawHits(); } }
    else if (e.key === 'Enter') runHit(hits[hi]); else if (e.key === 'Escape') { e.stopPropagation(); endPeek(); }
  });
  sRes.addEventListener('click', e => { const b = e.target.closest('.hit'); if (b) runHit(hits[+b.dataset.i]); });
  peekBack.addEventListener('pointerdown', () => endPeek());
  addEventListener('blur', () => { if (peeking && !document.hasFocus()) setTimeout(() => { if (!document.hasFocus()) endPeek(); }, 150); }); // switched to another window

  function unstick() { note('GUARD reset');
    try { document.querySelectorAll('.menu').forEach(m => m.remove()); menuEl = null; if ($('.panel.on')) closeFolder(); if (peeking) endPeek(); } catch (e) {}
    draggingOut = false; dragSrc = null;
    document.querySelectorAll('.hex.dragging, .hex.pressed').forEach(e => e.classList.remove('dragging', 'pressed')); slot.classList.remove('on'); interactive = null; refreshInteractive(); }
  api.onCommand && api.onCommand(async (cmd, arg) => {
    if (cmd === 'tutorial') { startTour(); return; }
    if (cmd === 'reload') { location.reload(); return; }
    if (cmd === 'peek') startPeek();
    if (cmd === 'positions') { // a layout arranged in Settings: [{ id, x, y }]
      for (const p of arg.list) { const f = state.folders.find(x => x.id === p.id); if (f) f.pos = { x: p.x, y: p.y }; }
      for (const f of state.folders) if (!f.pos || !onScreen(f.pos)) f.pos = nearestSlot(f.pos || { x: 0, y: 0 }, f.id);
      state.settings.shape = arg.shape || 'custom'; render(true); save(); }
    if (cmd === 'saveShape') { const list = state.folders.map(f => arg.list.find(p => p.id === f.id) || f.pos).filter(Boolean).map(p => ({ x: p.x, y: p.y }));
      // a saved pattern keeps the look you see in the editor: each hexagon's colour (by position), the style and its text colour
      const style = arg.style || state.settings.style, look = arg.colors ? state.folders.map(f => { const c = arg.colors.find(x => x.id === f.id) || {}; return { slot: c.slot != null ? c.slot : f.color, hex: c.hex || null }; }) : null;
      const id = 'my-' + Date.now(); (state.settings.customShapes = state.settings.customShapes || []).push({ id, name: String(arg.name || 'My pattern').slice(0, 40), pos: list,
        ...(look ? { colors: look, style, text: arg.text || (state.settings.textColors || {})[style] || null } : {}) }); save(); }
    if (cmd === 'applyEditorDraft') {
      try {
        for (const c of arg.colors || []) { const f = state.folders.find(x => x.id === c.id); if (!f) continue;
          if (c.slot != null) { f.color = c.slot; setC(f, null); } else if (c.hex) setC(f, c.hex); }
        const textColors = state.settings.textColors = state.settings.textColors || {};
        for (const t of arg.textColors || []) { if (t.value) textColors[t.style] = t.value; else delete textColors[t.style]; }
        if (Array.isArray(arg.positions)) {
          for (const p of arg.positions) { const f = state.folders.find(x => x.id === p.id); if (f) f.pos = { x: p.x, y: p.y }; }
          for (const f of state.folders) if (!f.pos || !onScreen(f.pos)) f.pos = nearestSlot(f.pos || { x: 0, y: 0 }, f.id);
          state.settings.shape = arg.shape || 'custom';
        }
        render(true); flushSave(); api.editorDraftResult && api.editorDraftResult({ requestId: arg.requestId, ok: true });
      } catch (err) { api.diag && api.diag('apply editor draft failed: ' + (err.stack || err));
        api.editorDraftResult && api.editorDraftResult({ requestId: arg && arg.requestId, ok: false, message: 'Hive could not apply that preview. Your desktop was left unchanged.' }); }
    }
    if (cmd === 'textColor') { const t = state.settings.textColors = state.settings.textColors || {}; if (arg.value) t[arg.style] = arg.value; else delete t[arg.style]; render(false); save(); }
    if (cmd === 'deleteShape') { state.settings.customShapes = (state.settings.customShapes || []).filter(c => c.id !== arg); save(); }
    if (cmd === 'unstick') unstick();
    if (cmd === 'setting') setSetting(arg[0], arg[1]);
    if (cmd === 'shape' || cmd === 'preset') applyShape(arg, true, true);
    if (cmd === 'new-folder') newFolder();
    if (cmd === 'colors') { for (const c of arg) { const f = state.folders.find(x => x.id === c.id); if (!f) continue;
      if (c.slot != null) { f.color = c.slot; setC(f, null); } else setC(f, c.hex); paint(els.get(f.id), f); } save(); } // from the style editor in Settings
    if (cmd === 'import') runImport(arg);
    if (cmd === 'undoImport') undoImport();
    if (cmd === 'newOnDesktop') offerSort(arg);
  });

  // ---------- desktop import + tidy (the moving itself happens in main; this page only updates the honeycombs) ----------
  const remapPath = (list, p) => { if (!p) return p; const lp = p.toLowerCase();
    for (const m of list) { const f = m.from.toLowerCase(); if (lp === f || lp.startsWith(f + '\\') || lp.startsWith(f + '/')) return m.to + p.slice(m.from.length); } return p; };
  function remapItems(list) { if (!list || !list.length) return; for (const f of state.folders) for (const i of f.items) { i.path = remapPath(list, i.path); i.target = remapPath(list, i.target); } }
  let lastMade = []; // folders the last import created, so undo can take them away again
  function mergeFolders(groups) { let made = 0; lastMade = [];
    for (const g of groups) { let f = state.folders.find(x => x.name.trim().toLowerCase() === g.name.toLowerCase());
      if (!f) { f = { id: uid(), name: g.name, color: Styles.slotOf(g.color), items: [] }; if (state.folders.length && state.folders.every(x => x.pos)) f.pos = nextPos(); state.folders.push(f); lastMade.push(f.id); made++; }
      const have = new Set(f.items.map(i => (i.path || '').toLowerCase()));
      f.items.push(...g.items.filter(i => !have.has((i.path || '').toLowerCase()))); }
    return made; }
  function rememberMade(rep) { if (!rep || !(rep.added || rep.moved || rep.parked)) return; const st = state.settings.importFolders = state.settings.importFolders || []; st.push(lastMade.slice()); if (st.length > 10) st.shift(); }
  let importing = false;
  async function runImport(opts) {
    if (importing) return; importing = true;
    try { const known = state.folders.flatMap(f => f.items.map(i => ({ id: i.id, name: i.name, path: i.path, target: i.target })));
      const r = await api.importDesktop({ known, organize: true, assign: opts && opts.assign }); if (!r) throw new Error('no answer');
      remapItems(r.itemRemap); const made = mergeFolders(r.folders); rememberMade(r.report);
      if (made) render(true); else state.folders.forEach(f => paint(els.get(f.id), f)); save(); // your layout stays; new honeycombs join at the edge
      predecode(); const n = r.report.added + r.report.tidied;
      toast(n ? `Desktop organized: ${r.report.added} added${r.report.tidied ? `, ${r.report.tidied} already in Hive tidied` : ''}` : 'Your desktop is already tidy', null, 5000);
      api.importReport({ ok: true, ...r.report });
    } catch (e) { note('import failed ' + e.message); api.importReport({ ok: false, why: e.message }); }
    importing = false;
  }
  // something new landed on the desktop: offer to sort it (one click, undoable from Settings)
  let lastOffer = null;
  function offerSort(list) {
    if (!list || !list.length || state.settings.suggestSort === false || importing || tutorialEl) return; lastOffer = list;
    const one = list.length === 1, msg = one ? `New on your desktop: “${list[0].name}” → ${list[0].group}` : `${list.length} new things on your desktop`;
    toast(msg, () => sortNew(list.map(x => x.path)), 9000, one ? 'Sort it' : 'Sort them');
  }
  async function sortNew(paths) {
    if (importing) return; importing = true;
    try { const known = state.folders.flatMap(f => f.items.map(i => ({ id: i.id, name: i.name, path: i.path, target: i.target })));
      const r = await api.importDesktop({ known, organize: true, only: paths }); remapItems(r.itemRemap); const made = mergeFolders(r.folders); rememberMade(r.report);
      if (made) render(true); else state.folders.forEach(f => paint(els.get(f.id), f)); save(); predecode();
      const into = r.folders.filter(f => f.items.length).map(f => f.name).join(', ');
      toast(r.report.added ? `Sorted into ${into}` : r.report.problems.length ? `Could not sort: ${r.report.problems[0].why}` : 'Already in Hive: tidied off the desktop', null, 3500);
      api.importReport({ ok: true, ...r.report });
    } catch (e) { note('sort failed ' + e.message); }
    importing = false;
  }
  async function undoImport() {
    const r = await api.undoImport(); if (!r || !r.ok) { api.importReport({ ok: false, undo: true, why: (r && r.why) || 'Nothing to undo.' }); return; }
    remapItems(r.remap); const gone = new Set(r.removeIds);
    for (const f of state.folders) f.items = f.items.filter(i => !gone.has(i.id));
    const made = new Set(((state.settings.importFolders || []).pop()) || []); state.folders = state.folders.filter(f => !(made.has(f.id) && !f.items.length)); // folders that import made, now empty
    render(true); save(); toast(`Import undone: ${r.restored} item${r.restored === 1 ? '' : 's'} back on your desktop`, null, 5000);
    api.importReport({ ok: true, undo: true, restored: r.restored, problems: r.problems });
  }

  // migrate older saves: grid cells -> free positions, colour names -> slots, theme/preset -> style/shape
  function migrate(s) {
    const st = s.settings || {};
    if (st.style === 'nero') st.style = 'granite';
    if (st.style === 'ember') st.style = 'onyx'; // Ember retired // Nero marble became Granite
    if (st.style && !Styles.SETS.some(x => x.id === st.style)) st.style = 'jewel';
    if (st.font && !['Outfit', 'Nunito'].includes(st.font)) st.font = 'Outfit'; // fonts trimmed to the two clearest (2026-11-12)
    for (const f of s.folders || []) if (f.custom) { (f.colors = f.colors || {})[st.style || 'jewel'] = f.custom; delete f.custom; } // retired look-alike styles: any colour is now on the wheel
    if (st.theme && !st.style) st.style = { slate: 'graphite' }[st.theme] || st.theme;
    if (st.preset && !st.shape) st.shape = st.preset === 'bloom' ? 'bloom' : st.preset;
    delete st.theme; delete st.preset;
    for (const f of s.folders) { if (f.cell && !f.pos) f.pos = Geo.cellToPx(f.cell.q, f.cell.r); delete f.cell; f.color = Styles.slotOf(f.color); }
    s.settings = { ...DEFAULTS, ...st }; s.version = 2; return s;
  }
  async function boot() {
    state = await api.load();
    if (!state) { state = { version: 2, settings: { ...DEFAULTS, tutorialSeen: false }, folders: [] };
      // first run: the eight starter honeycombs filled from the desktop (references only, nothing moves until the owner asks),
      // plus one blank folder to name; nine fills the Corner cluster
      const r = await api.importDesktop({ starters: true, organize: false }); if (r && r.folders) mergeFolders(r.folders);
      state.folders.push({ id: uid(), name: 'New folder', color: 8, items: [] });
      migrate(state); metrics(); applyShape('signature', true);
    } else { migrate(state); if (state.settings.tutorialSeen == null) state.settings.tutorialSeen = true; metrics(); if (state.folders.some(f => !f.pos)) applyShape(state.settings.shape === 'custom' ? 'branch' : state.settings.shape, true); else { render(true); save(); } }
    { const its = state.folders.flatMap(f => f.items), np = await api.heal(its.map(i => i.path)); // re-find files that were moved
      if (its.some((it, k) => it.path !== np[k])) { its.forEach((it, k) => { it.path = np[k]; }); save(); }
      // Hive keeps its own copy of desktop shortcuts, so a tidy desktop never breaks Hive (copies only; originals untouched)
      const sc = its.filter(i => i.path && (api.platform === 'darwin' ? !/^[a-z][a-z0-9+.-]*:\/\//i.test(i.path) : /\.(lnk|url)$/i.test(i.path))); if (sc.length && api.adopt) { const cp = await api.adopt(sc.map(i => i.path));
        if (sc.some((it, k) => it.path !== cp[k])) { sc.forEach((it, k) => { it.path = cp[k]; }); save(); } } }
    const all = state.folders.flatMap(f => f.items.map(i => i.path));
    if (all.length) api.icons(all).then(map => { let ch = false; for (const f of state.folders) for (const i of f.items) if (map[i.path] && map[i.path] !== i.icon) { i.icon = map[i.path]; ch = true; } if (ch) { state.folders.forEach(f => paint(els.get(f.id), f)); save(); } });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => render(false));
    if (state.settings.tutorialSeen === false) { state.settings.tipSeen = true; save(); startTour(); }
    else if (!state.settings.tipSeen) { state.settings.tipSeen = true; save(); setTimeout(() => toast('Tip: click a hexagon to open it · drag to move · drag files onto one to add them', null, 7000), 900); }
    predecode(); setTimeout(warmUp, 1500);
  }
  // decode icons ahead of time so a folder's first open never stalls on image decoding
  const decoded = [];
  function predecode() { for (const f of state.folders) for (const i of f.items) if (i.icon) { const im = new Image(); im.src = i.icon; im.decode().catch(() => {}); decoded.push(im); } }
  // one invisible open so the GPU prepares its work now, not on the first click (first open stalled ~150 ms without it)
  function warmUp() {
    const f = state.folders.find(x => x.items.length) || state.folders[0]; if (!f || openId) return;
    const p = buildPanel(f); p.style.cssText += ';left:0;top:0;opacity:.004;pointer-events:none'; document.body.appendChild(p);
    scrim.classList.add('live'); scrim.style.opacity = '.004';
    p.animate([{ transform: 'scale(.3)' }, { transform: 'none' }], { duration: 120 }).finished.then(() => { p.remove(); scrim.style.opacity = ''; if (!openId) scrim.classList.remove('live'); });
  }
  window.HiveUI = { fakeError: () => setTimeout(() => { throw new Error('fake page error (self-test)'); }, 0), testDrag: (f, it) => { dragSrc = f ? { f, it } : null; draggingOut = !!f; heldAt = f ? Date.now() + 30000 : 0; }, report: () => ({ state: { folderOpen: openId, panelOnScreen: !!$('.panel.on'), menuOpen: !!menuEl, menuOnScreen: !!(menuEl && menuEl.isConnected), searchOpen: peeking,
      draggingOut, hexDragging: document.querySelectorAll('.hex.dragging').length, catchingClicks: interactive, leftButtonDown: held, cursor: lastPt, pageHasFocus: document.hasFocus(),
      focusedElement: describe(document.activeElement) }, tape: tape.slice() }), get interactive() { return interactive; }, startPeek, endPeek, startTour, searchFor: q => { sIn.value = q; search(); return hits.map(x => x.it.name); }, moveItem, applyShape, get state() { return state; }, get lastOffer() { return lastOffer; }, sortNew, render, setSetting, openFolder, closeFolder, newFolder };
  boot();
})();
