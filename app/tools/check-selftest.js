// Grades a self-test result: node tools/check-selftest.js <data-dir>/selftest.json  (exit code = number of failed checks)
const fs = require('fs'), R = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const g = (p) => p.split('.').reduce((o, k) => (o == null ? undefined : o[k]), R);
const checks = [
  ['no script error', () => !R.error],
  ['welcome tour runs and leaves the desktop alone', () => g('welcome.finished') && g('welcome.desktopUnchanged') && g('welcome.neverSavedBorrowedStyle')],
  ['every shape: no overlaps, all touching', () => R.shapes && Object.values(R.shapes).every(v => v === '0 overlaps, 0 not touching')],
  ['hexagon drag snaps to a half slot', () => g('drag.onHalfSlot') && g('drag.overlaps') === 0],
  ['settings window lists styles and shapes', () => g('settings.styles') > 10 && g('settings.shapes') > 10],
  ['Customize editor: drafts, apply, discard', () => R.editorDraft && Object.values(R.editorDraft).every(Boolean)],
  ['arranging: patterns, drag, save as mine', () => ['appliedAtOnce', 'untouched', 'editorUp', 'stillUntouched', 'applied', 'customCard', 'folds'].every(k => g('arrange.' + k))],
  ['saved look brings back colours + style', () => { const l = g('arrange.look'); return l && l.saved && l.styleBack && l.slotsBack && l.hexBack; }],
  ['click-through follows the cursor', () => g('clickThroughCursor.overHex') === true && g('clickThroughCursor.leftScreen') === false && g('clickThroughCursor.backOnHex') === true && g('clickThroughCursor.emptyDesktop') === false],
  ['folder opens with its items', () => g('panel.items') >= 3 && g('afterClose.panelGone')],
  ['launching an app works', () => g('launch.returned') === true && g('launch.markerWritten') === true],
  ['missing app reports failure', () => R.launchMissing === false],
  ['desktop shortcuts: Hive keeps its own copy', () => R.adopt && Object.values(R.adopt).every(Boolean)],
  ['spring-loaded folders', () => g('spring.opened') && g('spring.moved.firstInB') && g('springSteady.closedAfterLeaving')],
  ['swallowed press replayed', () => g('swallowedPress.folderOpened')],
  ['lost-click guard: report + reload', () => g('guard.menuBefore') && !g('guard.menuAfter') && g('guard.report') >= 1 && g('guard.reloadedOk')],
  ['page error recovery', () => g('recovery.alive') && g('recovery.menuClosed')],
  ['peek + search', () => R.peekShown && R.peekEnded && R.searchAll > 0],
  ['move between folders + undo', () => g('move.undone')],
  ['drag-out makes a temp link, original untouched', () => R.dragOut && R.dragOutOriginalOk && (R.dragOutFiles || []).length > 0],
  ['Organize: dialog edits and runs', () => g('organize.modal.open') && g('organize.undoShown')],
  ['Organize: desktop cleared, shortcut repaired', () => (g('organize.desktopAfter') || ['x']).filter(n => !/^(Spring test|Hive selftest item)/.test(n)).length === 0 && g('organize.startMenuRepointed')
    && (g('organize.missingItems') || ['x']).filter(p => /test-documents|desktop-items/.test(p)).length === 0], // earlier steps leave their own test links; fixture items may point at files that aren't there
  ['Organize: undo puts it all back', () => g('organize.undo.desktopBack') === g('organize.desktopBefore') && g('organize.undo.startMenuBack')],
  ['new desktop item offered and sorted', () => g('newItem.leftDesktop') && g('newItem.inGames')],
  ['switch folders without closing', () => g('switchFolder.opened') && g('switchFolder.panelOnScreen')],
  ['Add apps picker: list, search, add, Esc', () => g('picker.open') && g('picker.tiles') > 0 && g('picker.added') >= 1 && g('picker.closed') && g('picker.escClosesOnlyPicker')],
];
if (/^darwin/.test(R.platform || '')) checks.push(
  ['Mac: Hive sits on the desktop level, below app windows', () => g('macDesktop.belowNormal') && g('macDesktop.level') === g('macDesktop.iconLevel') + 1],
  ['Mac: mouse buttons readable, window-list helper running', () => g('macDesktop.buttons') === 0 && g('macDesktop.windowRects') >= 0 && g('macDesktop.helper.running') === true],
  ['Mac: real app icons in the picker', () => g('picker.iconsLoaded') > 0]);
let bad = 0; for (const [name, fn] of checks) { let ok = false; try { ok = !!fn(); } catch (e) {} if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + name); }
if (R.error) console.log('error:', R.error);
console.log(`${checks.length - bad}/${checks.length} passed on ${R.platform || 'unknown'}`); process.exit(bad);
