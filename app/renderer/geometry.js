// Hive geometry: flat-top hexes, layout shapes, free edge-to-edge snapping, spring easing.
// Positions are stored in "cell units" (1 = one hex radius incl. gap) relative to the top-right anchor hex,
// so they survive any screen size. Flat-top hexes: the south-west neighbour sits 30 deg below horizontal,
// the slope of a 16:9 screen diagonal, so a chain of them runs corner to corner.
(function (global) {
  const SQ3 = Math.sqrt(3);
  const cellToPx = (q, r, Rc = 1) => ({ x: 1.5 * Rc * q, y: SQ3 * Rc * (r + q / 2) });
  const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
  const key = c => c.q + ',' + c.r;
  const nbrs = c => DIRS.map(([dq, dr]) => ({ q: c.q + dq, r: c.r + dr }));

  function hexPath(R, round) {
    const w = 2 * R, h = SQ3 * R, cx = w / 2, cy = h / 2, pts = [];
    for (let i = 0; i < 6; i++) { const a = Math.PI / 180 * (60 * i); pts.push([cx + R * Math.cos(a), cy + R * Math.sin(a)]); }
    const t = Math.min(0.45, round / R); let d = '';
    for (let i = 0; i < 6; i++) {
      const p = pts[i], prev = pts[(i + 5) % 6], next = pts[(i + 1) % 6];
      const a = [p[0] + (prev[0] - p[0]) * t, p[1] + (prev[1] - p[1]) * t], b = [p[0] + (next[0] - p[0]) * t, p[1] + (next[1] - p[1]) * t];
      d += (i ? 'L' : 'M') + a[0].toFixed(2) + ' ' + a[1].toFixed(2) + 'Q' + p[0].toFixed(2) + ' ' + p[1].toFixed(2) + ' ' + b[0].toFixed(2) + ' ' + b[1].toFixed(2);
    }
    return d + 'Z';
  }


  // ---- helpers for traced shapes: snap a smooth curve onto the hex grid, keeping it connected ----
  function cubeRound(q, r) { const s = -q - r; let a = Math.round(q), b = Math.round(r), c = Math.round(s);
    const da = Math.abs(a - q), db = Math.abs(b - r), dc = Math.abs(c - s); if (da > db && da > dc) a = -b - c; else if (db > dc) b = -a - c; return { q: a, r: b }; }
  const pxToCell = (x, y) => cubeRound((2 / 3) * x, -x / 3 + y / SQ3);
  const hdist = (a, b) => (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;
  function hexLine(a, b) { const N = hdist(a, b), out = []; for (let i = 0; i <= N; i++) { const t = N ? i / N : 0; out.push(cubeRound(a.q + (b.q - a.q) * t + 1e-6, a.r + (b.r - a.r) * t + 2e-6)); } return out; }
  function trace(points) { const out = [], seen = new Set(); let prev = null;
    for (const p of points) { const c = pxToCell(p.x, p.y); for (const s of prev ? hexLine(prev, c) : [c]) if (!seen.has(key(s))) { seen.add(key(s)); out.push(s); } prev = c; }
    return out; }
  const polar = (r, deg) => ({ x: r * Math.cos(deg * Math.PI / 180), y: r * Math.sin(deg * Math.PI / 180) });
  function ring(c, k) { if (!k) return [c]; const out = []; let h = { q: c.q + DIRS[4][0] * k, r: c.r + DIRS[4][1] * k };
    for (let i = 0; i < 6; i++) for (let j = 0; j < k; j++) { out.push(h); h = { q: h.q + DIRS[i][0], r: h.r + DIRS[i][1] }; } return out; }
  const interleave = lists => { const out = [], seen = new Set(); for (let i = 0; i < Math.max(...lists.map(l => l.length)); i++) for (const l of lists) if (l[i] && !seen.has(key(l[i]))) { seen.add(key(l[i])); out.push(l[i]); } return out; };
  const dedupe = cells => { const seen = new Set(); return cells.filter(c => { const k = key(c); if (seen.has(k)) return false; seen.add(k); return true; }); };
  // ---------- shapes ----------
  const L = a => a.map(([q, r]) => ({ q, r }));
  const range = n => [...Array(n).keys()];
  const SHAPES = {
    branch: { name: 'Diagonal branch', hint: 'From the top-right corner toward bottom-left', group: 'Branches', ideal: 10,
      cells: () => L([[0,0],[-1,1],[0,1],[-2,2],[-1,2],[-3,3],[-2,1],[-4,4],[-3,4],[-5,5],[0,2],[-6,6],[-4,3],[-5,6],[-7,7],[-6,5],[-8,8],[-7,8],[-9,9],[-8,7]]) },

    // ---- showpieces ----
    nautilus: { name: 'Nautilus', hint: 'A shell spiral unwinding from the corner', group: 'Showpieces', ideal: 16,
      cells: () => { const pts = []; for (let t = 0; t <= 3.3 * Math.PI; t += .04) pts.push(polar(.55 * Math.exp(.215 * t) * SQ3, 200 - t * 180 / Math.PI)); return trace(pts); } },
    galaxy: { name: 'Galaxy', hint: 'Three arms swirling round a core', group: 'Showpieces', ideal: 16, loose: true,
      cells: () => { const arms = [0, 120, 240].map(a0 => { const pts = []; for (let t = 0; t <= 1; t += .01) pts.push(polar(SQ3 * (.6 + t * 3.6), a0 + t * 150)); return trace(pts); });
        return dedupe([{ q: 0, r: 0 }, ...interleave(arms)]); } },
    drip: { name: 'Honey drip', hint: 'A comb along the top, dripping honey', group: 'Showpieces', ideal: 17,
      cells: () => { const band = [], drips = [], L = [2, 0, 3, 1, 2, 0, 1, 0];
        for (let c = 0; c < 8; c++) { const r0 = Math.ceil(c / 2); band.push({ q: -c, r: r0 }); if (L[c]) drips.push([...Array(L[c]).keys()].map(d => ({ q: -c, r: r0 + d + 1 }))); }
        return [...band, ...interleave(drips)]; } },
    ripple: { name: 'Ripple', hint: 'Rings spreading out from the corner', group: 'Showpieces', ideal: 14, loose: true,
      cells: () => { const arc = r => { const pts = []; for (let a = 92; a <= 178; a += 1.5) pts.push(polar(r, a)); return trace(pts); };
        return dedupe([{ q: 0, r: 0 }, ...arc(2 * SQ3), ...arc(4 * SQ3), ...arc(6 * SQ3)]); } },
    wreath: { name: 'Wreath', hint: 'A hollow ring of twelve', group: 'Showpieces', ideal: 12,
      cells: () => [...ring({ q: 0, r: 0 }, 2), ...ring({ q: 0, r: 0 }, 4)] },
    infinity: { name: 'Infinity', hint: 'Two linked rings', group: 'Showpieces', ideal: 12,
      cells: () => interleave([ring({ q: 0, r: 0 }, 1), ring({ q: -3, r: 3 }, 1)]) },
    sierpinski: { name: 'Sierpinski', hint: 'A self-repeating fractal triangle', group: 'Showpieces', ideal: 9, loose: true,
      cells: () => { const out = []; for (let t = 0; t < 8; t++) for (let c = 0; c <= t; c++) if ((c & (t - c)) === 0) out.push({ q: -c, r: t }); return out; } },
    heart: { name: 'Heart', hint: 'Exactly what it says', group: 'Showpieces', ideal: 22,
      // hand-drawn: column q -> rows of y (cell centres; odd columns sit half a row lower). Lobes at q=-1/-5, dip and tip at q=-3.
      cells: () => { const cols = { 0: [1, 2], [-1]: [.5, 1.5, 2.5], [-2]: [1, 2, 3, 4], [-3]: [1.5, 2.5, 3.5, 4.5], [-4]: [1, 2, 3, 4], [-5]: [.5, 1.5, 2.5], [-6]: [1, 2] };
        const out = []; for (const [q, ys] of Object.entries(cols)) for (const y of ys) out.push({ q: +q, r: y - q / 2, y });
        return out.sort((a, b) => a.y - b.y || Math.abs(a.q + 3) - Math.abs(b.q + 3)).map(({ q, r }) => ({ q, r })); } },
    rainbow: { name: 'Rainbow', hint: 'A double arc hugging the corner', group: 'Showpieces', ideal: 18,
      cells: () => { const arc = r => { const pts = []; for (let a = 90; a <= 180; a += 1) { const p = polar(r, a); pts.push({ x: p.x + 1, y: p.y - 1 }); } return trace(pts); };
        return interleave([arc(4.6 * SQ3), arc(3.6 * SQ3)]); } },
    // ---- branches with personality ----
    comet: { name: 'Comet', hint: 'A bright head with a fading tail', group: 'Branches', ideal: 13, loose: true,
      cells: () => [{ q: 0, r: 0 }, ...ring({ q: 0, r: 0 }, 1), ...[2, 3, 4, 6, 8, 11, 14, 18].map(k => ({ q: -k, r: k }))] },
    helix: { name: 'Double helix', hint: 'Two strands twisting down the diagonal', group: 'Branches', ideal: 16,
      cells: () => { const d = polar(1, 150), n = polar(1, 60), A = [], B = [];
        for (let s = 0; s <= 9; s += .05) { const o = 1.25 * SQ3 * Math.sin(s * Math.PI / 3.2), b = { x: d.x * s * SQ3, y: d.y * s * SQ3 };
          A.push({ x: b.x + n.x * o, y: b.y + n.y * o }); B.push({ x: b.x - n.x * o, y: b.y - n.y * o }); }
        return interleave([trace(A), trace(B)]); } },
    islands: { name: 'Islands', hint: 'Little trios stepping across', group: 'Branches', ideal: 12, loose: true,
      cells: () => { const out = []; for (let k = 0; k < 7; k++) { const o = { q: -3 * k, r: 3 * k - (k % 2) };
        out.push(o, { q: o.q, r: o.r + 1 }, { q: o.q - 1, r: o.r + 1 }); } return out; } },
    drift: { name: 'Drift', hint: 'The honeycomb breaking apart as it goes', group: 'Branches', ideal: 14, loose: true,
      points: n => { const cells = []; for (let k = 0; k < 20; k++) cells.push({ q: -k, r: k }, { q: -k, r: k + 1 }, { q: -k, r: k - 1 });
        return cells.slice(0, n).map(c => { const p = cellToPx(c.q, c.r), d = Math.hypot(p.x, p.y), f = 1 + Math.max(0, d - 3.5) * .11; return { x: p.x * f, y: p.y * f }; }); } },
    escalator: { name: 'Escalator', hint: 'Half-step stairs (only Hive can do this)', group: 'Branches', ideal: 8,
      points: n => [...Array(n).keys()].map(k => ({ x: -1.25 * k, y: 1.299 * k })) },
    glide: { name: 'Glide', hint: 'A long, low half-step line', group: 'Branches', ideal: 10,
      points: n => [...Array(n).keys()].map(k => ({ x: -1.75 * k, y: .433 * k })) },
    // ---- more branches (owner liked the branch; these are designed for bigger hives) ----
    thick: { name: 'Thick branch', hint: 'A three-wide band down the diagonal', group: 'Branches', ideal: 15,
      cells: () => { const out = []; for (let k = 0; k < 14; k++) out.push({ q: -k, r: k }, { q: -k, r: k + 1 }, { q: -k, r: k - 1 }); return out; } },
    twin: { name: 'Twin branches', hint: 'Two parallel diagonals', loose: true, group: 'Branches', ideal: 12,
      cells: () => { const out = []; for (let k = 0; k < 14; k++) out.push({ q: -k, r: k }, { q: -k, r: k + 2 }); return out; } },
    cascade: { name: 'Cascade', hint: 'A branch with twigs hanging off it', group: 'Branches', ideal: 16,
      cells: () => { const out = []; for (let k = 0; k < 14; k++) { out.push({ q: -k, r: k }); if (k % 3 === 1) out.push({ q: -k, r: k + 1 }, { q: -k, r: k + 2 }); if (k % 3 === 2) out.push({ q: -k, r: k - 1 }); } return out; } },
    fork: { name: 'Fork', hint: 'One trunk that splits in two', group: 'Branches', ideal: 13,
      cells: () => { const out = []; for (let k = 0; k < 3; k++) out.push({ q: -k, r: k });
        let a = { q: -2, r: 2 }, b = { q: -2, r: 2 };
        for (let i = 0; i < 12; i++) { a = { q: a.q - 1, r: a.r + 1 }; b = i % 2 ? { q: b.q - 1, r: b.r + 1 } : { q: b.q, r: b.r + 1 }; out.push(a, b); } return out; } },
    lightning: { name: 'Lightning', hint: 'A zig-zag bolt toward the corner', group: 'Branches', ideal: 12,
      cells: () => { const steps = [[-1, 1], [-1, 1], [-1, 1], [1, 0]], out = [{ q: 0, r: 0 }]; let c = { q: 0, r: 0 };
        for (let i = 0; i < 24; i++) { const [dq, dr] = steps[i % 4]; c = { q: c.q + dq, r: c.r + dr }; out.push(c); }
        const seen = new Set(); return out.filter(x => { const k = key(x); if (seen.has(k)) return false; seen.add(k); return true; }); } },
    flower: { name: 'Flower', hint: 'The classic honeycomb rosette', group: 'Classic', ideal: 7,
      cells: () => { const out = [{ q: 0, r: 0 }], seen = new Set(['0,0']); let ring = [{ q: 0, r: 0 }];
        while (out.length < 40) { const next = []; for (const c of ring) for (const n of nbrs(c)) if (!seen.has(key(n))) { seen.add(key(n)); next.push(n); }
          next.sort((a, b) => Math.atan2(cellToPx(a.q, a.r).y, cellToPx(a.q, a.r).x) - Math.atan2(cellToPx(b.q, b.r).y, cellToPx(b.q, b.r).x)); out.push(...next); ring = next; }
        return out; } },
    triangle: { name: 'Triangle', hint: 'Rows that taper to a point', group: 'Classic', ideal: 10,
      cells: () => { const out = []; for (let t = 0; t < 8; t++) for (let c = 0; c <= t; c++) out.push({ q: -c, r: (t - c) + c }); return out; } },
    arrow: { name: 'Arrow', hint: 'A chevron pointing left', group: 'Classic', ideal: 9,
      cells: n => { const m = Math.floor((n - 1) / 2), out = [];
        for (let k = 0; k < m; k++) out.push({ q: -k, r: k }, { q: -k, r: m });
        out.push({ q: -m, r: m }); if (out.length < n) out.push({ q: -m - 1, r: m }); return out; } },
    wave: { name: 'Wave', hint: 'A gentle wave along the top', group: 'Classic', ideal: 10,
      cells: () => { const h = [0, 1, 2, 1]; const out = []; for (let row = 0; row < 3; row++) for (let c = 0; c < 20; c++) out.push({ q: -c, r: (h[c % 4] + c) / 2 + row * 2 }); return out; } },
    // The Hive signature (owner's own desktop layout, 2026-11-13): the brand shape, used on first run and in the welcome tour.
    // More than nine folders keep growing from the cluster on the same honeycomb grid.
    signature: { name: 'Hive signature', hint: 'The Hive honeycomb', group: 'Classic', ideal: 9,
      points: n => { const base = [[-6,1.7321],[-1.5,0.866],[-4.5,0.8661],[-3,0],[-4.5,2.5981],[-1.5,2.5981],[-3,1.7321],[0,1.732],[-3,3.4641]].map(([x, y]) => ({ x, y }));
        const out = base.slice(0, n), H = 0.866, nb = p => [[0, 2 * H], [0, -2 * H], [1.5, H], [1.5, -H], [-1.5, H], [-1.5, -H]].map(([dx, dy]) => ({ x: +(p.x + dx).toFixed(4), y: +(p.y + dy).toFixed(4) }));
        const near = (a, b) => Math.abs(a.x - b.x) < .01 && Math.abs(a.y - b.y) < .01;
        while (out.length < n) { let best = null, bs = Infinity;
          for (const p of out) for (const q of nb(p)) { if (q.x > 0.01 || q.y < -0.01 || out.some(o => near(o, q))) continue; const sc = Math.hypot(q.x + 3, q.y - 1.8) + q.y * .15; if (sc < bs) { bs = sc; best = q; } }
          out.push(best); }
        return out; } },
    bloom: { name: 'Corner cluster', hint: 'Tucked tightly into the corner', group: 'Classic', ideal: 9,
      cells: () => L([[0,0],[-1,1],[0,1],[-2,1],[-1,2],[0,2],[-2,2],[-3,2],[-1,3],[0,3],[-2,3],[-3,3],[-4,2],[-4,3],[-3,4],[-2,4],[0,4],[-1,4],[-5,3],[-4,4]]) },
    ribbon: { name: 'Top ribbon', hint: 'A zig-zag strip along the top', group: 'Classic', ideal: 10,
      cells: () => L([[0,0],[-1,1],[-2,1],[-3,2],[-4,2],[0,1],[-5,3],[-2,2],[-6,3],[-1,2],[-7,4],[-4,3],[-8,4],[-3,3],[-9,5],[-6,4],[-10,5],[-5,4],[-11,6],[-8,5]]) },
    column: { name: 'Right column', hint: 'A zig-zag down the right edge', group: 'Classic', ideal: 10,
      cells: () => L([[0,0],[-1,1],[0,1],[-1,2],[0,2],[-1,3],[0,3],[-1,4],[0,4],[-1,5],[0,5],[-1,6],[-2,2],[-2,3],[-2,4],[-2,5],[0,6],[-2,1],[-2,6],[-2,7]]) },
  };
  // Positions for n folders, shifted so the right-most hex is at x = 0 and the top-most at y = 0 (the corner).
  function shapePositions(name, n) {
    const s = SHAPES[name] || SHAPES.branch;
    if (s.points) { const pts = s.points(n), mx = Math.max(...pts.map(p => p.x)), my = Math.min(...pts.map(p => p.y)); return pts.map(p => ({ x: +(p.x - mx).toFixed(4), y: +(p.y - my).toFixed(4) })); }
    let cells = s.cells(n).slice(0, n);
    const taken = new Set(cells.map(key));
    while (cells.length < n) { // more folders than the shape was drawn for: grow along the SW diagonal
      let best = null, bs = Infinity;
      for (const c of cells) for (const nb of nbrs(c)) { if (taken.has(key(nb))) continue; const sc = Math.abs(nb.q + nb.r) * 3 - nb.q * 0.2 + (nb.q > 0 ? 50 : 0); if (sc < bs) { bs = sc; best = nb; } }
      cells.push(best); taken.add(key(best));
    }
    const pts = cells.map(c => cellToPx(c.q, c.r));
    const mx = Math.max(...pts.map(p => p.x)), my = Math.min(...pts.map(p => p.y));
    return pts.map(p => ({ x: +(p.x - mx).toFixed(4), y: +(p.y - my).toFixed(4) }));
  }

  // ---------- free snapping (edge to edge, also half-way along an edge) ----------
  const NORMALS = range(6).map(k => { const a = Math.PI / 180 * (30 + 60 * k); return { x: Math.cos(a), y: Math.sin(a) }; });
  // Two same-size flat-top hexes overlap unless they are separated along one of the 3 edge normals.
  function overlaps(a, b) {
    for (let k = 0; k < 3; k++) { const n = NORMALS[k]; if (Math.abs((b.x - a.x) * n.x + (b.y - a.y) * n.y) >= SQ3 - 1e-3) return false; }
    return true;
  }
  // Snap slots around a hex: touching each of its 6 edges, centred or slid half an edge either way.
  function slots(p) {
    const out = [];
    for (const n of NORMALS) { const bx = p.x + n.x * SQ3, by = p.y + n.y * SQ3, t = { x: -n.y, y: n.x };
      for (const s of [0, 0.5, -0.5]) out.push({ x: +(bx + t.x * s).toFixed(4), y: +(by + t.y * s).toFixed(4), half: s !== 0 }); }
    return out;
  }

  // Snap a dragged hexagon (unit coords) against the others: near any neighbour it clicks into fixed steps along that edge -
  // centred, every quarter edge, out to corner-to-corner - the same steps on all six sides, so shapes line up exactly and
  // repeatably. Well away from every hexagon (more than about one hexagon) it stays exactly where it was put.
  // isFree(p) says whether p is allowed (no overlap, on screen).
  const STEP = 0.25;
  function snap(target, others, isFree, radius = 1.05) {
    let best = null, bd = Infinity;
    for (const o of others) for (const n of NORMALS) {
      const bx = o.x + n.x * SQ3, by = o.y + n.y * SQ3, t = { x: -n.y, y: n.x };
      const s = Math.max(-1, Math.min(1, Math.round(((target.x - bx) * t.x + (target.y - by) * t.y) / STEP) * STEP));
      const c = { x: +(bx + t.x * s).toFixed(4), y: +(by + t.y * s).toFixed(4) };
      if (!isFree(c)) continue; const d = (c.x - target.x) ** 2 + (c.y - target.y) ** 2; if (d < bd) { bd = d; best = c; }
    }
    if (best && bd <= radius * radius) return best;
    if (isFree(target)) return { x: +target.x.toFixed(4), y: +target.y.toFixed(4) };
    return best || target;
  }

  function spring({ stiffness = 260, damping = 24, mass = 1, velocity = 0, samples = 72 } = {}) {
    const dt = 1 / 600; let x = 0, v = velocity, t = 0; const trace = [[0, 0]];
    while (t < 3) { const a = (-stiffness * (x - 1) - damping * v) / mass; v += a * dt; x += v * dt; t += dt; trace.push([t, x]);
      if (t > 0.05 && Math.abs(1 - x) < 0.0008 && Math.abs(v) < 0.02) break; }
    const dur = t, pts = [];
    for (let i = 0; i <= samples; i++) { const j = Math.min(trace.length - 1, Math.round(dur * i / samples / dt)); pts.push(trace[j][1]); }
    pts[pts.length - 1] = 1;
    return { easing: 'linear(' + pts.map(p => +p.toFixed(4)).join(', ') + ')', duration: Math.round(dur * 1000), overshoot: Math.max(...pts) - 1 };
  }

  // New layouts that use corner-to-corner contact (possible with the finer snapping)
  const V = a => ({ x: Math.cos(a * Math.PI / 180), y: Math.sin(a * Math.PI / 180) });
  Object.assign(SHAPES, {
    dock: { name: 'Top dock', hint: 'One sleek row along the top, corners touching', group: 'Classic', ideal: 8,
      points: n => range(n).map(i => ({ x: -2 * (i % 10), y: Math.floor(i / 10) * SQ3 * 2 })) },
    lattice: { name: 'Lattice', hint: 'Corner-to-corner, with diamond gaps', group: 'Classic', ideal: 12,
      points: n => range(n).map(i => { const r = Math.floor(i / 4); return { x: -(2 * (i % 4) + (r % 2)), y: r * SQ3 }; }) },
    star: { name: 'Star', hint: 'A centre with satellites touching at the corners', group: 'Showpieces', ideal: 13, loose: true,
      points: n => { const out = [{ x: 0, y: 0 }]; for (let ring = 1; out.length < n; ring++) for (let k = 0; k < 6 && out.length < n * 2; k++) {
        const a = V(k * 60), b = V(30 + k * 60); out.push({ x: a.x * 2 * ring, y: a.y * 2 * ring }); out.push({ x: b.x * SQ3 * 2 * ring, y: b.y * SQ3 * 2 * ring }); }
        return [out[0], ...out.slice(1).filter((p, i) => i % 2 === 0), ...out.slice(1).filter((p, i) => i % 2 === 1)].slice(0, n); } },
    chevron: { name: 'Chevron', hint: 'A V of two wings', group: 'Showpieces', ideal: 9,
      points: n => { const out = [{ x: 0, y: 0 }], l = V(210), r = V(330); for (let k = 1; out.length < n; k++) { out.push({ x: l.x * SQ3 * k, y: l.y * SQ3 * k }); if (out.length < n) out.push({ x: r.x * SQ3 * k, y: r.y * SQ3 * k }); } return out; } },
  });
  for (const k of ['branch', 'lightning', 'triangle']) SHAPES[k].hidden = true; // plain ones: kept only so old layouts still load
  // Curated for the beta (owner, 2026-11-12): fewer, clearly different shapes.
  for (const k of ['nautilus', 'galaxy', 'drip', 'heart', 'rainbow', 'ripple', 'comet', 'helix', 'drift', 'escalator', 'glide', 'thick', 'cascade', 'fork']) delete SHAPES[k];
  const SHAPE_GROUPS = ['Classic', 'Branches', 'Showpieces'];
  global.HiveGeo = { SQ3, cellToPx, hexPath, SHAPES, SHAPE_GROUPS, shapePositions, overlaps, slots, snap, spring };
})(typeof window !== 'undefined' ? window : globalThis);
