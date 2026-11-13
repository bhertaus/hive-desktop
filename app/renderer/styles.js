// Hive style sets + the hexagon renderer. Each set has a "kind" (how a hexagon is drawn) and its own palette.
// A folder stores a colour slot (0-9); ombre sets instead colour by position in the honeycomb (corner -> tip).
// hexSvg() draws one hexagon as a self-contained SVG (its own gradients, textures and ids), so the desktop
// and the Settings previews render identically. Everything is static: textures are drawn once, never animated.
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.HiveStyles = factory(); })(this, function () {
  const SQ3 = Math.sqrt(3);
  const ACCENT = ['#FF8A65', '#FFD54F', '#4DD0A1', '#4FC3F7', '#9F8CFF', '#F48FB1', '#AED581', '#CE93D8', '#4DD0E1', '#FF8A80'];
  const SETS = [
    // ---- Solid ----
    { id: 'pastel', name: 'Pastel', group: 'Solid', kind: 'fill', dark: false,
      palette: ['#FFCDB2', '#FFEDA6', '#BDEFD3', '#BFE2FF', '#D8CFFF', '#FFC8DC', '#D6E8C3', '#EBCBF6', '#B9EEE8', '#FFC4BA'],
      ink: ['#7A3E22', '#6A5410', '#1F5E3F', '#1D4E79', '#43337E', '#7D2949', '#3F5626', '#5C2A70', '#1C5B55', '#7E2E23'] },
    { id: 'jewel', name: 'Jewel', group: 'Solid', kind: 'fill', dark: true, ink: '#FFFFFF',
      palette: ['#0F7B5F', '#1F4FA8', '#6A2C91', '#A3203B', '#B86E0A', '#0E7C86', '#2D3A8C', '#8B2F6A', '#3E7D1E', '#B4501F'] },
    { id: 'candy', name: 'Candy', group: 'Solid', kind: 'candy', dark: true, ink: '#FFFFFF', note: 'Glossy 3D buttons',
      palette: ['#FF5C8A', '#FFB23F', '#3DDC97', '#4CC9F0', '#9D4EDD', '#FF6B6B', '#2EC4B6', '#F72585', '#FFC93F', '#5E60CE'] },
    { id: 'pop', name: 'Pop art', group: 'Solid', kind: 'pop', dark: false, ink: '#111111', note: 'Comic-book halftone',
      palette: ['#FFE135', '#FF3B3F', '#2E86FF', '#FF7AC6', '#4ADE80', '#FF9F1C', '#A855F7', '#22D3EE', '#F43F5E', '#FACC15'] },
    // ---- Dark ----
    { id: 'onyx', name: 'Onyx', group: 'Dark', kind: 'gloss', dark: true, ink: 'accent',
      palette: ['#E8C66A', '#D9DDE3', '#E3A27B', '#9ED9C4', '#B9A8FF', '#F2A7C3', '#C9DE8E', '#8FD3F5', '#F5CF8F', '#E89B9B'] },
    { id: 'midnight', name: 'Midnight', group: 'Dark', kind: 'rim', dark: true, ink: '#EEF0F4', palette: ACCENT },
    { id: 'neon', name: 'Neon', group: 'Dark', kind: 'neon', dark: true, ink: 'accent',
      palette: ['#39FF88', '#00E5FF', '#FF3EA5', '#FFE14D', '#B26BFF', '#FF7A1A', '#4D7CFF', '#7CFFEA', '#FF4D6D', '#C6FF3D'] },
    { id: 'synth', name: 'Synthwave', group: 'Dark', kind: 'synth', dark: true, ink: '#FFFFFF', note: 'Retro sun, cyan edge',
      palette: ['#FFD319|#FF2975', '#FF901F|#F222FF', '#FF2975|#8C1EFF', '#F9C80E|#FF4365', '#FF6C11|#C3195D', '#FD3777|#7B2CBF', '#FFB3D9|#FF2E97', '#FFE66D|#FF6B6B', '#FF8E3C|#D7263D', '#F72585|#3A0CA3'] },
    { id: 'terminal', name: 'Terminal', group: 'Dark', kind: 'crt', dark: true, ink: 'accent', note: 'Phosphor screen, scanlines',
      palette: ['#33FF66', '#FFB000', '#33FF66', '#00E5FF', '#7CFF00', '#FFB000', '#33FF66', '#00E5FF', '#FF5555', '#7CFF00'] },
    { id: 'graphite', name: 'Graphite', group: 'Dark', kind: 'dot', dark: true, ink: '#E7EAEF', palette: ACCENT },
    // ---- Textured ----
    { id: 'marble', name: 'Marble', group: 'Textured', kind: 'marble', dark: false, ink: '#3A3530', note: 'Every slab is veined differently',
      palette: ['#F5F3EF|#9C9890', '#F3EEE6|#B59B72', '#F2EFF0|#8E8A96', '#EEF1EE|#7E9488', '#F7F1EC|#C2A58A', '#F1F1F3|#6F7685', '#F6F2EA|#A89472', '#EFEDEB|#8A8580', '#F4EFEF|#B08E8E', '#F0F2F4|#8C99A6'] },
    { id: 'granite', name: 'Granite', group: 'Textured', kind: 'marble', mat: 'granite', dark: true, ink: 'auto', note: 'Polished speckled stone',
      palette: ['#8A8D92', '#5D6066', '#9A8174', '#6F7D8C', '#7D7468', '#4A4D52', '#A39C94', '#6B5B52', '#58646E', '#8F8A85'] },
    { id: 'walnut', name: 'Walnut', group: 'Textured', kind: 'grain', dark: true, ink: 'auto', note: 'Walnut, oak, cherry, maple…',
      palette: ['#6B4430|#3E2416', '#B58450|#7A532A', '#8E3B2A|#5A1F14', '#D9B380|#A8814E', '#2E2320|#120C0A', '#9A6A3A|#5F3E1E', '#7A5A44|#4A3426', '#C48A5A|#8A5A30', '#5C3A2E|#311C14', '#A57C52|#6D4E30'] },
    { id: 'metal', name: 'Polished metal', group: 'Textured', kind: 'metal', dark: true, ink: '#2A2622', note: 'Gold, rose gold, chrome, titanium…',
      palette: ['#F7E7A1|#B8862B|#E9C46A', '#F6C7B6|#B9735F|#E8A48C', '#F2F4F7|#8E949C|#D5D9DE', '#E6B98A|#8A5523|#CD8F55', '#D8E1EA|#6B7A8A|#B4C2D0', '#F5B38A|#A0522D|#E08A5B', '#C3C9D0|#4A5058|#8D959E', '#F8EBD4|#C2A47A|#EAD7B7', '#EADB8A|#9C7A1E|#D4BC55', '#FFFFFF|#7C8794|#C9D1DB'] },
    { id: 'blueprint', name: 'Blueprint', group: 'Textured', kind: 'blueprint', dark: true, ink: '#FFFFFF', note: 'Drafting paper grid',
      palette: ['#1D4E89', '#1B3F73', '#21579A', '#163A66', '#2563A8', '#1A4780', '#204F8F', '#183F70', '#2A5FA0', '#1C4A85'] },
    { id: 'crystal', name: 'Crystal', group: 'Textured', kind: 'facet', dark: true, ink: '#FFFFFF', note: 'Cut-gem facets',
      palette: ['#2EC4B6', '#7B2FF7', '#F72585', '#4361EE', '#06D6A0', '#FF9F1C', '#E63946', '#3A86FF', '#8338EC', '#FB5607'] },
    { id: 'stained', name: 'Stained glass', group: 'Textured', kind: 'stained', dark: true, ink: '#FFFFFF', note: 'Lead lines, light through glass',
      palette: ['#B5179E', '#1E6091', '#C1121F', '#2B9348', '#E9A03B', '#5A189A', '#0096C7', '#D00000', '#55A630', '#F4A261'] },
    // ---- Gradient ----
    { id: 'aurora', name: 'Aurora', group: 'Gradient', kind: 'duo', dark: true, ink: '#FFFFFF', note: 'Northern-lights two-tone',
      palette: ['#43E8B0|#2B5DE8', '#7CF29C|#1C8C9E', '#4FD8F0|#7B3FE4', '#B6F36B|#0E9C8A', '#3FE0D0|#C04BE8', '#8DF5C8|#3A47D9', '#5BE7A9|#8E2DE2', '#2FE6E6|#1F4FC8', '#A6F2A0|#2C7FB8', '#6EF0D2|#5A35C9'] },
    { id: 'holo', name: 'Holographic', group: 'Gradient', kind: 'holo', dark: false, ink: '#3B3354', note: 'Iridescent foil',
      palette: ['#FFD6F5|#C8F4FF|#E9D9FF', '#D9FFF1|#FFE3C7|#E3D4FF', '#C9E8FF|#FFD1EC|#DFFFE5', '#FFF0C9|#D6CCFF|#C7FFF4', '#E8D4FF|#C9FFE9|#FFD8D0', '#D0F7FF|#F7D0FF|#FFF4CC', '#FFE0F0|#D4F0FF|#E8FFD6', '#DCD6FF|#FFE6CC|#CCF5FF', '#CCFFF0|#F0D4FF|#FFE4D6', '#FFD9E8|#D9FFEF|#D9E0FF'] },
    { id: 'ombre-dusk', name: 'Ombre dusk', group: 'Gradient', kind: 'ombre', dark: true, ink: 'auto', note: 'Flows from the corner outward',
      stops: ['#FFB86B', '#FF6F91', '#C3407E', '#6A3093', '#2C2A6B'] },
    { id: 'spectrum', name: 'Spectrum', group: 'Gradient', kind: 'ombre', dark: true, ink: 'auto', note: 'A soft rainbow along the shape',
      stops: ['#FF6B6B', '#FFB347', '#FFE66D', '#7BE495', '#4CC9F0', '#7B8CFF', '#C77DFF'] },
    // ---- Glass ----
    { id: 'glass', name: 'Glass', group: 'Glass', kind: 'glass', dark: true, ink: '#FFFFFF', palette: ACCENT },
    { id: 'tint', name: 'Tinted glass', group: 'Glass', kind: 'tint', dark: true, ink: '#FFFFFF', note: 'Coloured glass over your wallpaper',
      palette: ['#FF6B9A', '#4CC9F0', '#80ED99', '#FFD166', '#B388FF', '#FF8C61', '#64DFDF', '#F15BB5', '#9BF6FF', '#CDB4DB'] },
  ];
  const GROUPS = ['Solid', 'Dark', 'Textured', 'Gradient', 'Glass'];
  const OLD_IDS = ['peach', 'butter', 'mint', 'sky', 'lavender', 'rose', 'sage', 'lilac', 'aqua', 'coral'];
  const get = id => SETS.find(s => s.id === id) || SETS[0];

  // ---- colour maths ----
  const hex2 = c => { const n = parseInt(c.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const toHex = a => '#' + a.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  const mix = (a, b, t) => { const x = hex2(a), y = hex2(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); };
  const shade = (c, t) => t < 0 ? mix(c, '#000000', -t) : mix(c, '#ffffff', t);
  const lum = c => { const [r, g, b] = hex2(c).map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  function colours(setId, slot, index = 0, total = 1, custom) { // custom: a colour picked on the wheel (any set but ombre)
    const s = get(setId); let parts;
    if (s.kind === 'ombre') { const t = total > 1 ? index / (total - 1) : 0, k = (s.stops.length - 1) * t, i = Math.min(s.stops.length - 2, Math.floor(k));
      parts = [mix(s.stops[i], s.stops[i + 1], k - i)]; }
    else if (custom) { const n = s.palette[0].split('|').length; parts = [custom, n > 1 ? shade(custom, -.45) : '', n > 2 ? shade(custom, .3) : ''].filter(Boolean); }
    else parts = s.palette[((slot | 0) % 10 + 10) % 10].split('|');
    const base = parts[0], base2 = parts[1] || shade(base, -.3), base3 = parts[2] || base;
    const i = ((slot | 0) % 10 + 10) % 10;
    const ink = Array.isArray(s.ink) ? s.ink[i] : s.ink === 'accent' ? base : s.ink === 'auto' ? (lum(base) > .42 ? shade(base, -.72) : '#FFFFFF') : s.ink;
    return { base, base2, base3, ink };
  }
  const slotOf = c => typeof c === 'number' ? c : Math.max(0, OLD_IDS.indexOf(c));

  // ---- geometry for the renderer ----
  function hexPath(R, round, cx, cy) {
    const pts = [...Array(6).keys()].map(i => [cx + R * Math.cos(Math.PI / 3 * i), cy + R * Math.sin(Math.PI / 3 * i)]);
    const t = Math.min(.45, round / R); let d = '';
    pts.forEach((p, i) => { const pr = pts[(i + 5) % 6], nx = pts[(i + 1) % 6];
      d += (i ? 'L' : 'M') + f2(p[0] + (pr[0] - p[0]) * t) + ' ' + f2(p[1] + (pr[1] - p[1]) * t) + 'Q' + f2(p[0]) + ' ' + f2(p[1]) + ' ' + f2(p[0] + (nx[0] - p[0]) * t) + ' ' + f2(p[1] + (nx[1] - p[1]) * t); });
    return d + 'Z';
  }
  const f2 = v => (+v).toFixed(2);
  const verts = (R, cx, cy, k = 1) => [...Array(6).keys()].map(i => [cx + R * k * Math.cos(Math.PI / 3 * i), cy + R * k * Math.sin(Math.PI / 3 * i)]);
  const poly = (pts, attrs) => `<polygon points="${pts.map(p => f2(p[0]) + ',' + f2(p[1])).join(' ')}" ${attrs}/>`;
  const LIGHT = [-.45, -.89]; // light from the top, slightly left
  const sideLight = k => { const a = Math.PI / 180 * (30 + 60 * k); return Math.cos(a) * LIGHT[0] + Math.sin(a) * LIGHT[1]; };
  const tone = (v, up = .26, down = .32) => v >= 0 ? `fill="#fff" fill-opacity="${f2(v * up)}"` : `fill="#000" fill-opacity="${f2(-v * down)}"`;
  let uidN = 0;

  // One hexagon. o = { R, round, index, size (display width, optional), cls }
  const TEX = '../assets/textures/'; // relative to renderer/ (desktop page and Settings both live there)
  // Studio tiles rendered in Blender (tools/render_materials.py): a real bevelled hexagon with polish, reflections and light,
  // in greyscale; the folder's colour tints it (luminosity blend), so gold / silver / marble / walnut all follow the palette.
  const MAT = { marble: 'marble', granite: 'granite', walnut: 'walnut', metal: 'chrome', ember: 'lava' };
  function hexSvg(set, c, o) {
    const R = o.R, w = 2 * R, h = SQ3 * R, cx = R, cy = h / 2, P = hexPath(R, o.round || 10, cx, cy), id = 'x' + (++uidN), idx = o.index || 0;
    const V = verts(R, cx, cy);
    let defs = '', body = '', tex = '', fill = c.base, fillOp = 1, stroke = 'rgba(255,255,255,.75)', sw = 1.4, sheen = 1, shadeOp = .5, over = '';
    const grad = (gid, stops, x2 = 0, y2 = 1, tr = '') => `<linearGradient id="${gid}" x1="0" y1="0" x2="${x2}" y2="${y2}"${tr}>${stops.map(([o2, col, op = 1]) => `<stop offset="${o2}" stop-color="${col}" stop-opacity="${op}"/>`).join('')}</linearGradient>`;
    const noise = (fid, freq, oct, seed, table, colour) => `<filter id="${fid}" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="${oct}" seed="${seed}" result="n"/>
      <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1 0 0 0 0" result="a"/><feComponentTransfer in="a" result="v"><feFuncA type="table" tableValues="${table}"/></feComponentTransfer>
      <feFlood flood-color="${colour}"/><feComposite in2="v" operator="in"/></filter>`;
    const img = (n, tr = '', blend = '', op = 1) => `<image href="${TEX}${n}.png" width="${w}" height="${f2(h)}" preserveAspectRatio="none"${tr}${blend ? ` clip-path="url(#c${id})" style="mix-blend-mode:${blend}" opacity="${op}" pointer-events="none"` : ''}/>`;
    const bevel = op => img('bevel', '', 'overlay', op);
    const mat = MAT[set.id];
    if (mat) { // rendered material: fill = folder colour, the render supplies all light and texture
      const t = idx % 4, flip = idx % 8 >= 4 ? ` transform="matrix(-1 0 0 1 ${w} 0)"` : '';
      // light materials take the folder's hue with the render's brightness; dark ones (wood, stone, lava) multiply so they stay rich
      const blend = mat === 'marble' || mat === 'chrome' ? 'luminosity' : 'multiply';
      fill = c.base; tex = img('m-' + mat + '-' + t, flip, blend, 1) + (mat === 'lava' ? img('m-' + mat + '-' + t, flip, 'screen', .3) : '');
      if (mat === 'lava') tex = tex.replace(/style="mix-blend-mode:/g, 'style="filter:contrast(1.7);mix-blend-mode:'); // black crust, bright cracks
      stroke = set.id === 'metal' ? 'rgba(0,0,0,.55)' : 'rgba(0,0,0,.32)'; sw = 1; sheen = 0; shadeOp = 0;
    } else switch (set.kind) {
      case 'fill': if (set.dark) { stroke = 'rgba(255,255,255,.28)'; sw = 1.2; sheen = .42; shadeOp = 1; } break;
      case 'neon': fill = '#0a0b10'; stroke = c.base; sw = 2.4; sheen = .12; shadeOp = 0; break;
      case 'rim': fill = '#1b1e24'; stroke = c.base; sw = 2.2; sheen = .18; shadeOp = 0; break;
      case 'gloss': fill = '#0b0c0f'; stroke = 'rgba(255,255,255,.16)'; sw = 1.2; sheen = .55; shadeOp = 0; break;
      case 'dot': // Graphite: dark anodised spun metal (Blender map), lit chamfer, a thin accent line
        defs += grad('g' + id, [[0, '#4e555f'], [.5, '#30353d'], [1, '#1c2025']], .3, 1); fill = `url(#g${id})`;
        const spin = ` transform="rotate(${(idx * 37) % 180} ${cx} ${f2(cy)})"`;
        tex = img('spun', spin, 'overlay', 1) + img('spun', spin, 'soft-light', .9) + bevel(1);
        over = `<path d="${hexPath(R * .9, 7, cx, cy)}" fill="none" stroke="${c.base}" stroke-opacity=".45" stroke-width="1.2" pointer-events="none"/>`;
        stroke = 'rgba(0,0,0,.55)'; sw = 1.2; sheen = .16; shadeOp = 0; break;
      case 'glass': fill = '#ffffff'; fillOp = .16; stroke = 'rgba(255,255,255,.6)'; sheen = .7; shadeOp = 0; break;
      case 'tint': fillOp = .42; stroke = 'rgba(255,255,255,.55)'; sw = 1.3; sheen = .55; shadeOp = 0; break;
      case 'ombre': stroke = 'rgba(255,255,255,.25)'; sw = 1.1; sheen = .38; shadeOp = .7; break;
      case 'duo':
        defs += grad('g' + id, [[0, c.base], [1, c.base2]], .55, 1); fill = `url(#g${id})`; stroke = 'rgba(255,255,255,.32)'; sw = 1.2; sheen = .35; shadeOp = .3; break;
      case 'holo': {
        const rot = (idx * 47) % 180;
        defs += grad('g' + id, [[0, c.base], [.33, c.base2], [.66, c.base3], [1, c.base]], 1, 1, ` gradientTransform="rotate(${rot} .5 .5)"`);
        defs += grad('f' + id, [[.38, '#fff', 0], [.52, '#fff', .75], [.64, '#fff', 0]], 1, .35, ` gradientTransform="rotate(${(rot + 90) % 180} .5 .5)"`);
        fill = '#F7F5FF'; body = `<rect width="${w}" height="${h}" fill="url(#g${id})"/><rect width="${w}" height="${h}" fill="url(#f${id})"/>`;
        stroke = 'rgba(255,255,255,.95)'; sw = 1.6; sheen = .45; shadeOp = .12; break; }
      case 'ember': { // molten cracks through dark basalt (Blender maps); the glow takes the folder's colours
        const t = idx % 4, flip = idx % 8 >= 4 ? ` transform="matrix(-1 0 0 1 ${w} 0)"` : '';
        fill = '#140d0b';
        defs += `<mask id="v${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${f2(h)}">${img('ember-crack-' + t, flip)}</mask>`
          + `<radialGradient id="g${id}" cx=".5" cy=".6" r=".75"><stop offset="0" stop-color="${c.base}"/><stop offset=".6" stop-color="${mix(c.base, c.base2, .5)}"/><stop offset="1" stop-color="${c.base2}"/></radialGradient>`;
        body = `${img('ember-rock-' + t, flip)}<rect width="${w}" height="${f2(h)}" fill="#120806" opacity=".8"/>`
          + `<rect width="${w}" height="${f2(h)}" fill="url(#g${id})" mask="url(#v${id})"/><rect width="${w}" height="${f2(h)}" fill="#ffe7a0" opacity=".14" mask="url(#v${id})"/>`;
        tex = bevel(.75);
        over = `<path d="${P}" fill="none" stroke="${c.base2}" stroke-opacity=".5" stroke-width="2" pointer-events="none"/>`;
        stroke = '#1a0a06'; sw = 1.4; sheen = .1; shadeOp = 0; break; }
      case 'synth': { // retro sunset: sky, banded sun, glowing horizon and a perspective grid, lit bevel on top
        const hz = h * .6, sr = w * .3, gy = y => f2(hz + (h - hz) * y), grid = '#36F1F7';
        defs += grad('k' + id, [[0, '#120624'], [.75, mix(c.base2, '#120624', .35)], [1, c.base2]]) + grad('s' + id, [[0, c.base], [1, c.base2]])
          + grad('z' + id, [[0, '#2a0b45'], [1, '#07020f']]) + `<clipPath id="u${id}"><rect width="${w}" height="${f2(hz)}"/></clipPath>`;
        fill = `url(#k${id})`;
        const cuts = [[.7, 1.6], [.79, 2.6], [.88, 3.8], [.96, 5]].map(([y, t]) => `<rect x="0" y="${f2(hz - sr + sr * y)}" width="${w}" height="${t}" fill="${mix(c.base2, '#120624', .3)}"/>`).join('');
        const lines = []; for (let k = -7; k <= 7; k++) lines.push(`M${f2(cx + k * 3)} ${f2(hz)}L${f2(cx + k * w * .17)} ${f2(h)}`);
        for (const y of [.08, .2, .36, .56, .8]) lines.push(`M0 ${gy(y)}H${w}`);
        const d = lines.join('');
        body = `<g clip-path="url(#u${id})"><circle cx="${cx}" cy="${f2(hz)}" r="${f2(sr)}" fill="url(#s${id})"/>${cuts}</g>`
          + `<rect y="${f2(hz)}" width="${w}" height="${f2(h - hz)}" fill="url(#z${id})"/>`
          + `<path d="${d}" stroke="${grid}" stroke-opacity=".22" stroke-width="3.2" fill="none"/><path d="${d}" stroke="${grid}" stroke-opacity=".9" stroke-width=".9" fill="none"/>`
          + `<rect y="${f2(hz - 1.5)}" width="${w}" height="3" fill="${c.base}"/><rect y="${f2(hz - 9)}" width="${w}" height="18" fill="${c.base}" opacity=".18"/>`;
        tex = bevel(.85); stroke = grid; sw = 1.6; sheen = .18; shadeOp = 0; break; }
      case 'crt':
        fill = '#050906';
        defs += `<pattern id="p${id}" width="4" height="3" patternUnits="userSpaceOnUse"><rect width="4" height="1" fill="${c.base}" fill-opacity=".16"/></pattern>
          <radialGradient id="v${id}" cx=".5" cy=".5" r=".6"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".65"/></radialGradient>`;
        body = `<rect width="${w}" height="${h}" fill="url(#p${id})"/><rect width="${w}" height="${h}" fill="url(#v${id})"/>`;
        stroke = c.base; sw = 1.6; sheen = .07; shadeOp = 0; break;
      case 'blueprint':
        defs += `<pattern id="p${id}" width="9" height="9" patternUnits="userSpaceOnUse"><path d="M9 0H0V9" fill="none" stroke="#fff" stroke-opacity=".11" stroke-width=".8"/></pattern>
          <pattern id="q${id}" width="45" height="45" patternUnits="userSpaceOnUse"><path d="M45 0H0V45" fill="none" stroke="#fff" stroke-opacity=".24" stroke-width="1"/></pattern>`;
        body = `<rect width="${w}" height="${h}" fill="url(#p${id})"/><rect width="${w}" height="${h}" fill="url(#q${id})"/>` +
          poly(verts(R, cx, cy, .8), 'fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1" stroke-dasharray="5 4"');
        stroke = 'rgba(255,255,255,.85)'; sw = 1.1; sheen = .1; shadeOp = .2; break;
      // Blender-rendered tiles (tools/render_textures.py): greyscale maps, so each folder's colour still sets the hue.
      // Masks paint veins/grain in the folder's second colour; overlays add brushed streaks and a lit, bevelled edge.
      case 'marble': case 'grain': {
        const t = idx % 4, flip = idx % 8 >= 4 ? ` transform="matrix(-1 0 0 1 ${w} 0)"` : '', name = set.kind === 'marble' ? 'marble' : 'walnut';
        defs += `<mask id="v${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${f2(h)}">${img(name + '-' + t, flip)}</mask>`;
        body = `<rect width="${w}" height="${f2(h)}" fill="${c.base2}" mask="url(#v${id})"${set.kind === 'grain' ? ' opacity=".9"' : ''}/>`;
        tex = bevel(set.dark ? .7 : .9);
        if (set.kind === 'marble') { stroke = '#C9A55C'; sw = 2; sheen = set.dark ? .16 : .38; shadeOp = set.dark ? 0 : .15; }
        else { stroke = 'rgba(0,0,0,.38)'; sw = 1.2; sheen = .22; shadeOp = .45; }
        break; }
      case 'metal':
        defs += grad('g' + id, [[0, c.base2], [.22, c.base], [.45, c.base2], [.62, c.base3], [.8, c.base], [1, c.base2]], 1, .9);
        fill = `url(#g${id})`; tex = img('metal-' + (idx % 4), '', 'overlay', .95) + bevel(.9);
        over = `<path d="${hexPath(R * .93, 8, cx, cy)}" fill="none" stroke="#fff" stroke-opacity=".3" stroke-width="1" pointer-events="none"/>`;
        stroke = c.base2; sw = 1.6; sheen = .2; shadeOp = .2; break;
      case 'facet': { // cut gem: six bevels lit from the top, a flat table in the middle
        const I = verts(R, cx, cy, .55);
        body = V.map((p, k) => poly([p, V[(k + 1) % 6], I[(k + 1) % 6], I[k]], tone(sideLight(k)))).join('') +
          poly(I, 'fill="#fff" fill-opacity=".10"') + V.map((p, k) => `<line x1="${f2(p[0])}" y1="${f2(p[1])}" x2="${f2(I[k][0])}" y2="${f2(I[k][1])}" stroke="#fff" stroke-opacity=".28" stroke-width=".9"/>`).join('') +
          poly(I, 'fill="none" stroke="#fff" stroke-opacity=".3" stroke-width=".9"');
        stroke = 'rgba(255,255,255,.45)'; sw = 1.2; sheen = .12; shadeOp = 0; break; }
      case 'stained':
        fillOp = .82;
        body = V.map((p, k) => poly([[cx, cy], p, V[(k + 1) % 6]], tone(sideLight(k) * .9, .3, .28))).join('') +
          V.map(p => `<line x1="${cx}" y1="${f2(cy)}" x2="${f2(p[0])}" y2="${f2(p[1])}" stroke="#1b140f" stroke-width="2.6"/>`).join('') +
          poly(verts(R, cx, cy, .42), 'fill="none" stroke="#1b140f" stroke-width="2.4"');
        stroke = '#1b140f'; sw = 4.4; sheen = .25; shadeOp = 0; break;
      case 'candy':
        defs += grad('h' + id, [[0, '#fff', .85], [1, '#fff', 0]]) + grad('s' + id, [[.45, '#000', 0], [1, '#000', .32]]);
        body = `<rect width="${w}" height="${h}" fill="url(#s${id})"/><ellipse cx="${cx}" cy="${f2(h * .3)}" rx="${f2(R * .7)}" ry="${f2(h * .21)}" fill="url(#h${id})"/>` +
          `<ellipse cx="${f2(R * .6)}" cy="${f2(h * .19)}" rx="8" ry="4.2" fill="#fff" fill-opacity=".85" transform="rotate(-18 ${f2(R * .6)} ${f2(h * .19)})"/>`;
        over = `<path d="${P}" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="3" pointer-events="none" transform="translate(${cx} ${cy}) scale(.955) translate(${-cx} ${-cy})"/>`;
        stroke = shade(c.base, -.3); sw = 1.6; sheen = 0; shadeOp = 0; break;
      case 'pop':
        defs += `<pattern id="p${id}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><circle cx="3" cy="3" r="1.55" fill="#000"/></pattern>` +
          grad('g' + id, [[.35, '#fff', 0], [1, '#fff', 1]], 1, 1) + `<mask id="k${id}"><rect width="${w}" height="${h}" fill="url(#g${id})"/></mask>`;
        body = `<rect width="${w}" height="${h}" fill="url(#p${id})" fill-opacity=".26" mask="url(#k${id})"/>`;
        stroke = '#111'; sw = 3.4; sheen = 0; shadeOp = 0; break;
    }
    if (sheen) defs += grad('sh' + id, [[0, '#fff', .55], [.45, '#fff', .08], [1, '#fff', 0]]);
    if (shadeOp) defs += grad('sd' + id, [[.35, '#000', 0], [1, '#000', .22]]);
    const size = o.size ? ` width="${f2(o.size)}" height="${f2(o.size * SQ3 / 2)}"` : ` width="${w}" height="${f2(h)}"`;
    return `<svg class="${o.cls || 'hex-body'} k-${set.kind}"${size} viewBox="0 0 ${w} ${f2(h)}"${o.xy ? ` x="${f2(o.xy[0])}" y="${f2(o.xy[1])}"` : ''} overflow="visible">
      <defs><clipPath id="c${id}"><path d="${P}"/></clipPath>${defs}</defs>
      <path class="fill" d="${P}" fill="${fill}" fill-opacity="${fillOp}"/>
      ${body ? `<g clip-path="url(#c${id})" pointer-events="none">${body}</g>` : ''}
      ${tex}${shadeOp ? `<path d="${P}" fill="url(#sd${id})" opacity="${shadeOp}" pointer-events="none"/>` : ''}
      ${sheen ? `<path d="${P}" fill="url(#sh${id})" opacity="${sheen}" pointer-events="none"/>` : ''}
      ${over}<path class="rim" d="${P}" fill="none" stroke="${stroke}" stroke-width="${sw}" pointer-events="none"/></svg>`;
  }
  return { SETS, GROUPS, get, colours, slotOf, hexSvg, mix, shade };
});
