// Writes a neutral starting layout (no personal paths) for the self-test: node tools/make-fixture.js <data-dir>
// Same shape as the owner's fixture-hive.json (7 folders, 30 items) so results compare across Windows and macOS.
const fs = require('fs'), path = require('path'), dir = process.argv[2]; if (!dir) throw new Error('usage: make-fixture <data-dir>');
const counts = [3, 3, 6, 1, 1, 12, 4], pos = [[0, 0], [-1.5, 0.866], [0, 1.7321], [-3, 1.7321], [-1.5, 2.5981], [-4.5, 2.5981], [-3, 0]];
let n = 0;
const state = { version: 2, settings: { style: 'jewel', shape: 'branch', font: 'Outfit', hexRadius: 74, gap: 7, margin: 34, round: 10, showLabels: true, showPreviews: false, tipSeen: true },
  folders: counts.map((c, i) => ({ id: 'f' + (i + 1), name: 'Test Group ' + (i + 1), color: 2, pos: { x: pos[i][0], y: pos[i][1] },
    items: Array.from({ length: c }, () => { n++; return { id: 'it' + n, name: 'Test App ' + n, path: path.join(dir, 'missing', 'Test App ' + n + '.txt'), target: '', icon: '' }; }) })) };
fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'hive.json'), JSON.stringify(state, null, 1));
console.log('fixture:', state.folders.length, 'folders,', n, 'items');
