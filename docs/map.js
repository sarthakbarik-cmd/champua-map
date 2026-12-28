// Draws one sheet (title, map, key, caution) in "design units". Printing only changes how many mm one unit is,
// so every size of the same map has the same layout.
'use strict';
const D = window.MAP, $ = id => document.getElementById(id);
const LAYERS = [
  ['circles', 'RI circle boundaries'], ['ri', 'RI offices'], ['gp', 'GP offices'], ['gpb', 'GP boundaries'],
  ['roads', 'Roads'], ['water', 'Rivers'], ['ac', 'Assembly boundary'],
  ['vb', 'Village boundaries'], ['vn', 'Village names'], ['forest', 'Forest'], ['nb', 'Neighbouring areas'], ['note', 'Caution note'], ['colour', 'Colour'],
];
const T = {
  en: { ri: 'RI office', gp: 'GP office', gpb: 'GP boundary', forest: 'Forest', circle: 'RI circle', nh: 'National highway', major: 'Main road (PWD)', other: 'Rural road', water: 'River', ac: 'Assembly boundary', vb: 'Village boundary', vill: 'villages',
    caution: ['For reference only. Not a legal boundary and not for measurement of land. Positions can be off by up to about 100 m.', 'Boundaries, roads and rivers: Odisha 4K GEO (ORSAC). Villages in each RI circle: Bhunaksha, Dec 2026. Village names: Bhulekh, English spellings mostly 4K GEO.'] },
  or: { ri: 'ଆର୍.ଆଇ. କାର୍ଯ୍ୟାଳୟ', gp: 'ଗ୍ରାମ ପଞ୍ଚାୟତ କାର୍ଯ୍ୟାଳୟ', gpb: 'ଗ୍ରାମ ପଞ୍ଚାୟତ ସୀମା', forest: 'ଜଙ୍ଗଲ', circle: 'ଆର୍.ଆଇ. ସର୍କଲ', nh: 'ଜାତୀୟ ରାଜପଥ', major: 'ମୁଖ୍ୟ ରାସ୍ତା (PWD)', other: 'ଗ୍ରାମ୍ୟ ରାସ୍ତା', water: 'ନଦୀ', ac: 'ବିଧାନସଭା ସୀମା', vb: 'ଗ୍ରାମ ସୀମା', vill: 'ଗ୍ରାମ',
    caution: ['କେବଳ ସୂଚନା ପାଇଁ। ଏହା ଆଇନଗତ ସୀମା ନୁହେଁ ଏବଂ ଜମି ମାପ ପାଇଁ ନୁହେଁ। ସ୍ଥାନରେ ପ୍ରାୟ ୧୦୦ ମିଟର ପର୍ଯ୍ୟନ୍ତ ତଫାତ୍ ହୋଇପାରେ।', 'ସୀମା, ରାସ୍ତା ଓ ନଦୀ: Odisha 4K GEO (ORSAC)। ଗ୍ରାମ ତାଲିକା: ଭୂନକ୍ସା, ଡିସେମ୍ବର ୨୦୨୬। ଗ୍ରାମ ନାମ: ଭୂଲେଖ।'] },
};
const FONT = 'Odia, Helvetica, Arial, sans-serif', FT = 304.8, MAPMAX = 170, SIDE = 17, MINW = 132;
const ctx = document.createElement('canvas').getContext('2d');
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const width = (s, size, bold) => { ctx.font = `${bold ? 700 : 400} 100px ${FONT}`; return ctx.measureText(s).width * size / 100; };
const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

const state = { area: 'T', lang: 'en', size: 'A4', on: {} };
const defaults = area => ({ circles: true, ri: true, gp: true, gpb: true, roads: true, water: true, ac: true, note: true, vb: true, vn: true, forest: true, nb: true, colour: true });
let sheet;

// Every way to break a name over up to four lines, shortest longest-line first
function wrap(name) {
  const words = name.split(' '), all = [];
  for (let mask = 0; mask < 2 ** (words.length - 1); mask++) {
    const ls = [words[0]]; words.slice(1).forEach((w, i) => { if (mask >> i & 1) ls.push(w); else ls[ls.length - 1] += ` ${w}`; });
    if (ls.length < 5) all.push(ls);
  }
  const longest = ls => Math.max(...ls.map(l => l.length));
  return all.sort((a, b) => a.length - b.length || longest(a) - longest(b));
}
// Tries in order: [letter size, share of the name that must lie inside its village]
const TRIES = {
  whole: [[1.7, 1], [1.45, 1], [1.25, 1], [1.1, 1], [1.25, .8], [1.1, .7], [.95, 1], [.95, .7], [.85, .6], [.75, .5], [.7, .3]],
  circle: [[2.5, 1], [2.2, 1], [1.9, 1], [1.7, 1], [1.9, .85], [1.7, .75], [1.5, 1], [1.5, .7], [1.3, .6], [1.1, .4]],
};

function build() {
  const { area, on, lang } = state, whole = area === 'T', m = D.maps[area], t = T[lang], nm = o => lang === 'or' ? o.od : o.en;
  const [bx0, by0, bx1, by1] = m.box, u = Math.max(bx1 - bx0, by1 - by0) / MAPMAX;           // metres per unit
  const mw = (bx1 - bx0) / u, mh = (by1 - by0) / u, W = Math.max(mw + 2 * SIDE, MINW), top = 20, band = on.nb ? 12 : 4;
  const ox = (W - mw) / 2, oy = top + band, X = x => ox + (x - bx0) / u, Y = y => oy + (y - by0) / u;
  const outline = whole ? D.tahasil : D.circles[area].d, shape = new Path2D(outline);
  const inside = (x, y) => ctx.isPointInPath(shape, bx0 + (x - ox) * u, by0 + (y - oy) * u);
  const taken = [], out = [], g = [], missing = [], small = [];
  const halo = on.colour ? '#fff' : '#fff', ink = on.colour ? { ri: '#8f0000', gp: '#111', dot: '#d81e1e', nh: '#d4161c', major: '#d4161c', other: '#c0501a', water: '#4fa9dc', wt: '#0d5c8c', ac: '#7a1fa2' } : { ri: '#000', gp: '#000', dot: '#000', nh: '#000', major: '#333', other: '#555', water: '#bbb', wt: '#444', ac: '#000' };
  const fw = on.colour ? '#e9ecdf' : '#fff', RW = { nh: 1, major: .55, other: .3 };
  const triangle = (x, y, s) => `<path d="M${x} ${y - s * .62}l${s * .58} ${s * 1.05}h${-s * 1.16}z" fill="#fff" stroke="#111" stroke-width=".5" stroke-linejoin="round"/><path d="M${x} ${y - s * .18}l${s * .24} ${s * .42}h${-s * .48}z" fill="#111"/>`;
  const dot = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${ink.dot}" stroke="#111" stroke-width=".4"/>`;
  const text = (x, y, s, size, o = {}) => `<text x="${x.toFixed(2)}" y="${y.toFixed(2)}" font-size="${size}" text-anchor="${o.a || 'middle'}" fill="${o.f || '#000'}"${o.b ? ' font-weight="700"' : ''}${o.i ? ' letter-spacing=".15"' : ''}${o.h === 0 ? '' : ` paint-order="stroke" stroke="${halo}" stroke-width="${size * .28}" stroke-linejoin="round"`}>${esc(s)}</text>`;

  // Shapes, in metres
  const P = (d, a) => `<path d="${d}" ${a}/>`, sw = w => `stroke-width="${(w * u).toFixed(1)}"`;
  const villages = D.villages.filter(v => whole || v.ci === +area);
  if (on.forest) g.push(P(m.forest, `fill="${fw}" fill-rule="evenodd"`), P(m.forest, 'fill="url(#trees)" fill-rule="evenodd"'));
  for (const v of villages) g.push(P(v.d, `data-c="${v.c}" fill="${!on.colour ? '#fff' : !whole ? D.gpinfo[v.gp].col : on.circles ? D.circles[v.ci].col : '#fff'}" fill-rule="evenodd"`));
  const lines = `<clipPath id="cut"><path d="${outline}" clip-rule="evenodd"/></clipPath><pattern id="trees" width="${1.9 * u}" height="${1.9 * u}" patternUnits="userSpaceOnUse"><path d="M${.3 * u} ${.8 * u}l${.35 * u} ${-.5 * u} ${.35 * u} ${.5 * u}M${1.2 * u} ${1.7 * u}l${.35 * u} ${-.5 * u} ${.35 * u} ${.5 * u}" fill="none" stroke="#4d5b45" stroke-width="${.13 * u}"/></pattern>`;
  if (on.vb) g.push(P(villages.map(v => v.d).join(''), `fill="none" stroke="#333" ${sw(.13)} pointer-events="none"`));
  if (on.gpb) g.push(P(D.gps.join(''), `fill="none" stroke="#222" ${sw(.32)} clip-path="url(#cut)" pointer-events="none"`));
  if (on.water) g.push(P(m.water, `fill="${ink.water}" stroke="${ink.water}" ${sw(.25)} pointer-events="none"`));
  if (on.circles && whole) g.push(P(Object.values(D.circles).map(c => c.d).join(''), `fill="none" stroke="#111" ${sw(.55)} stroke-linejoin="round" pointer-events="none"`));
  g.push(P(outline, `fill="none" stroke="#000" ${sw(.8)} stroke-linejoin="round" pointer-events="none"`));

  if (on.ac) g.push(P(D.assembly, `fill="none" stroke="${ink.ac}" ${sw(.6)} stroke-dasharray="${2 * u} ${.8 * u} ${.5 * u} ${.8 * u}" clip-path="url(#cut)" pointer-events="none"`));
  if (on.roads) for (const k of ['other', 'major', 'nh']) {
    if (k === 'nh') g.push(P(D.roads.nh, `fill="none" stroke="#fff" ${sw(1.5)} clip-path="url(#cut)" pointer-events="none"`));
    g.push(P(D.roads[k], `fill="none" stroke="${ink[k]}" ${sw(RW[k])} stroke-linejoin="round" clip-path="url(#cut)" pointer-events="none"${k === 'other' ? ` stroke-dasharray="${1.3 * u} ${.5 * u}"` : ''}`));
  }

  // Furniture that labels must keep clear of
  const free = r => !taken.some(q => hit(r, q));
  const kx = W - 11, ky = top + 2;
  out.push(`<path d="M${kx} ${ky + 3}l-2.2 6.5 2.2-1.6 2.2 1.6z"/>`, text(kx, ky + 2, 'N', 3.6, { b: 1, h: 0 })); taken.push([kx - 4, ky - 2, kx + 4, ky + 10]);

  // Office marks first, then their names
  const marks = [];
  if (on.ri) for (const o of D.ri) if (whole || o.ci === +area) marks.push({ x: X(o.at[0]), y: Y(o.at[1]), s: 3, ri: 1, name: whole ? `RI ${nm(D.circles[o.ci])}` : t.ri });
  if (on.gp) for (const o of D.gp) if (whole || o.ci === +area) {
    const x = X(o.at[0]), y = Y(o.at[1]), near = marks.some(k => k.ri && Math.hypot(k.x - x, k.y - y) < 3.2);
    marks.push({ x: near ? x + 3.6 : x, y, s: 2.2, name: whole ? nm(o) : `GP ${nm(o)}` });
  }
  for (const k of marks) taken.push([k.x - k.s / 2 - .3, k.y - k.s / 2 - .3, k.x + k.s / 2 + .3, k.y + k.s / 2 + .3]);
  for (const k of marks) {
    const c = k.ri ? ink.ri : ink.gp, h = k.s / 2; k.color = c;
    out.push(k.ri ? triangle(k.x, k.y, k.s) : dot(k.x, k.y, h));
    k.spots = (k.ri ? [2.9, 2.4] : [2.6, 2.1]).flatMap((size, z) => {
      const w = width(k.name, size, 1), l = k.y + size * .35, up = k.y - h - .9, down = k.y + h + size;
      return [[k.x + h + .7, l], [k.x - h - .7 - w, l], [k.x - w / 2, up], [k.x - w / 2, down], [k.x - h, up], [k.x + h - w, up], [k.x - h, down], [k.x + h - w, down], [k.x - w / 2, up - 2], [k.x - w / 2, down + 2]]
        .map(([x, y], i) => ({ x, y, size, r: [x, y - size * .85, x + w, y + size * .25], cost: i * .1 + z * 3 }));
    });
    for (const q of k.spots) {
      if (!free(q.r)) q.cost += 10;
      if (q.r[0] < 1 || q.r[2] > W - 1) q.cost += 50;
      const my = (q.r[1] + q.r[3]) / 2; if (!inside(q.r[0], my) || !inside(q.r[2], my)) q.cost += 1;
    }
    k.at = k.spots[0];
  }
  const total = (k, q) => q.cost + 10 * marks.filter(o => o !== k && hit(o.at.r, q.r)).length;
  for (let round = 0; round < 8; round++) for (const k of marks) k.at = k.spots.reduce((b, q) => total(k, q) < total(k, b) ? q : b);
  for (const k of marks) { k.bad = total(k, k.at) >= 10; taken.push(k.at.r); out.push(text(k.at.x, k.at.y, k.name, k.at.size, { a: 'start', b: 1, f: k.color })); }

  // Highway numbers on the road itself
  if (on.roads) for (const n of m.nh) {
    const w = width(n.t, 2.2, 1) + 1.4;
    for (const [px, py] of n.p) { const x = X(px), y = Y(py), r = [x - w / 2, y - 1.6, x + w / 2, y + 1.6]; if (!free(r)) continue; taken.push(r); out.push(`<rect x="${r[0]}" y="${r[1]}" width="${w}" height="3.2" rx=".6" fill="#fff" stroke="${ink.nh}" stroke-width=".3"/>`, text(x, y + .8, n.t, 2.2, { b: 1, h: 0, f: ink.nh })); break; }
  }

  // Village names: as large as fits, then smaller, wrapped, slanted or slightly over the village line
  if (on.vn) for (const v of [...villages].sort((a, b) => (a.b[2] - a.b[0]) * (a.b[3] - a.b[1]) - (b.b[2] - b.b[0]) * (b.b[3] - b.b[1]))) {
    const p = new Path2D(v.d), inV = (x, y) => ctx.isPointInPath(p, bx0 + (x - ox) * u, by0 + (y - oy) * u, 'evenodd');
    const x0 = X(v.b[0]), y0 = Y(v.b[1]), x1 = X(v.b[2]), y1 = Y(v.b[3]), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, pts = [], breaks = wrap(nm(v));
    for (let i = 1; i < 20; i++) for (let j = 1; j < 20; j++) { const x = x0 + (x1 - x0) * i / 20, y = y0 + (y1 - y0) * j / 20; if (inV(x, y)) pts.push([x, y]); }
    pts.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy));
    const span = Math.hypot(x1 - x0, y1 - y0);
    const fit = (ls, size, share, deg) => {
      const w = Math.max(...ls.map(l => width(l, size))) + .4, h = ls.length * size * 1.12, co = Math.cos(deg * Math.PI / 180), si = Math.sin(deg * Math.PI / 180);
      const n = deg ? Math.max(2, Math.ceil(w / h * 1.5)) : 1; let best;
      if (share === 1 && w > span) return;
      for (const [x, y] of pts) {
        // a slanted name is kept clear of others with a row of small boxes along it
        const cells = deg ? Array.from({ length: n }, (_, i) => { const d = (w - h) * (i / (n - 1) - .5), e = h * (Math.abs(co) + Math.abs(si)) / 2; return [x + d * co - e, y + d * si - e, x + d * co + e, y + d * si + e]; }) : [[x - w / 2, y - h / 2, x + w / 2, y + h / 2]];
        if (!cells.every(free)) continue;
        // 27 points over the name, ends first; stop as soon as too many fall outside
        let left = best ? 26 - best.k : 27 - Math.ceil(share * 27 - 1e-9);
        for (const i of [0, 8, 1, 7, 2, 6, 3, 5, 4]) { for (const f of [-.5, .5, 0]) { const a = w * (i / 8 - .5), b = h * f; if (!inV(x + a * co - b * si, y + a * si + b * co) && --left < 0) break; } if (left < 0) break; }
        if (left < 0) continue;
        if (share === 1) return { x, y, h, deg, cells };
        best = { k: best ? best.k + 1 + left : Math.ceil(share * 27 - 1e-9) + left, x, y, h, deg, cells };
      }
      return best;
    };
    let done;
    for (const [size, share] of TRIES[whole ? 'whole' : 'circle']) {
      for (const deg of [0, -30, 30, -55, 55, -80]) { for (const ls of breaks) if ((done = fit(ls, size, share, deg))) { done.ls = ls; done.size = size; break; } if (done) break; }
      if (done) break;
    }
    if (!done) { missing.push(v.en); continue; }
    const { x, y, h, deg, ls, size, cells } = done; taken.push(...cells); small.push([size, v.en]);
    out.push(`<g class="v"${deg ? ` transform="rotate(${deg} ${x.toFixed(2)} ${y.toFixed(2)})"` : ''}>${ls.map((l, i) => text(x, y - h / 2 + size * (.86 + i * 1.12), l, size, { f: '#111' })).join('')}</g>`);
  }

  // The white gap is a village of another tahasil
  if (area === '10' && on.nb) {
    const ls = lang === 'or' ? ['କୁଟୁପଶି', '(ଝୁମ୍ପୁରା)'] : ['Kutupashi', '(Jhumpura)'], x = X(D.hole[0]), y = Y(D.hole[1]), s = 2.2;
    ls.forEach((l, i) => out.push(text(x, y + (i - .1) * s * 1.2, l, s, { f: '#555', h: 0 })));
  }

  // Key: for the tahasil it sits in the empty bottom-left corner
  const legend = [], row = (x, y, icon, label) => legend.push(icon(x, y), text(x + 5.4, y + .95, label, 2.7, { a: 'start', h: 0 }));
  const rows = [], box = (fill, extra = 'stroke="#333" stroke-width=".3"') => (x, y) => `<rect x="${x}" y="${y - 1.4}" width="3.8" height="2.8" fill="${fill}" ${extra}/>`;
  const rule = (c, w, dash) => (x, y) => `<path d="M${x} ${y}h4" stroke="${c}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
  if (on.circles && whole) for (const [id, c] of Object.entries(D.circles)) rows.push([box(on.colour ? c.col : '#fff'), `${nm(c)} (${D.villages.filter(v => v.ci === +id).length} ${t.vill})`]);
  if (!whole && on.colour) for (const p of Object.values(D.gpinfo)) if (p.ci === +area) rows.push([box(p.col), `${nm(p)} (${p.n} ${p.n === 1 && t.vill === 'villages' ? 'village' : t.vill})`]);
  if (whole && on.nb) rows.push([box('#fff', 'stroke="#000" stroke-width=".6"'), lang === 'or' ? 'କୁଟୁପଶି (ଝୁମ୍ପୁରା ତହସିଲ)' : 'Kutupashi (Jhumpura tahasil)']);
  const split = rows.length;
  if (on.ri) rows.push([(x, y) => triangle(x + 1.9, y, 2.8), t.ri]);
  if (on.gp) rows.push([(x, y) => dot(x + 1.9, y, 1.1), t.gp]);
  if (on.roads) { if (whole || m.km.nh > .2) rows.push([rule(ink.nh, 1), t.nh]); if (whole || m.km.major > .2) rows.push([rule(ink.major, .55), t.major]); rows.push([rule(ink.other, .35, '1.3 .5'), t.other]); }
  if (on.water && m.water) rows.push([rule(ink.water, 1.2), t.water]);
  if (on.forest && m.forest) rows.push([(x, y) => box(fw)(x, y) + `<path d="M${x + .5} ${y + .5}l.5-.9.5.9M${x + 2} ${y + .5}l.5-.9.5.9" fill="none" stroke="#4d5b45" stroke-width=".2"/>`, t.forest]);
  if (on.ac && (whole || ['4', '7', '10', '8'].includes(area))) rows.push([rule(ink.ac, .6, '1.6 .5 .4 .5'), t.ac]);
  if (on.gpb) rows.push([rule('#222', .35), t.gpb]);
  if (on.vb) rows.push([rule('#333', .15), t.vb]);
  let y = oy + mh + band; const barKm = whole ? 5 : 2, bar = barKm * 1000 / u;
  const scale = (x, yy) => legend.push(`<path d="M${x} ${yy}h${bar}M${x} ${yy - 1}v2M${x + bar / 2} ${yy - .7}v1.4M${x + bar} ${yy - 1}v2" stroke="#000" stroke-width=".5" fill="none"/>`, text(x, yy + 4, '0', 2.5, { h: 0 }), text(x + bar, yy + 4, `${barKm} km`, 2.5, { h: 0 }), `<text id="scale" x="${x + bar + 6}" y="${yy + 1}" font-size="2.9" font-weight="700"></text>`);
  if (whole) { // two columns: circles, then symbols
    const cols = [rows.slice(0, split), rows.slice(split)].filter(c => c.length), n = Math.max(0, ...cols.map(c => c.length)), h = n * 4.3 + 9, ly = oy + mh - h + 5; let x = 7;
    for (const c of cols) { c.forEach(([i, l], k) => row(x, ly + k * 4.3, i, l)); x += Math.max(...c.map(r => width(r[1], 2.7))) + 9; }
    scale(8, ly + n * 4.3 + 1.5); taken.push([5, ly - 3, Math.max(x - 2, bar + 34), ly + h]);
  } else {
    let x = 8; for (const [i, l] of rows) { const w = width(l, 2.7) + 10; if (x > 8 && x + w > W - 4) { x = 8; y += 4.8; } row(x, y, i, l); x += w; }
    y += 6; scale(8, y); y += 8;
  }

  // Names outside the border (and river names, which may be fully inside or fully outside)
  const lost = [];
  const seek = (ls, points, sizes, bold, river) => {
    const edge = points.map(([px, py]) => [X(px), Y(py)]);
    for (const size of sizes) {
      const w = Math.max(...ls.map((l, i) => width(l, i ? size * .8 : size, bold) + l.length * .15)) + .6, h = ls.length * size * 1.15, spots = [];
      for (let x = 2 + w / 2; x < W - 2 - w / 2; x += 1.2) for (let yy = top + h / 2; yy < oy + mh + band - 1 - h / 2; yy += 1.2) {
        let cost = 99; // distance from the label to the shared border, preferring its middle
        edge.forEach(([ex, ey], i) => { const d = Math.hypot(Math.max(0, Math.abs(ex - x) - w / 2), Math.max(0, Math.abs(ey - yy) - h / 2)) + i * .12; if (d < cost) cost = d; });
        if (cost < (river ? 9 : 22)) spots.push([cost + (river ? 0 : .3 * Math.hypot(x - edge[0][0], yy - edge[0][1])), x, yy]);
      }
      spots.sort((a, b) => a[0] - b[0]);
      for (const [, x, yy] of spots) {
        const q = [x - w / 2, yy - h / 2, x + w / 2, yy + h / 2]; if (!free(q)) continue;
        let n = 0; for (let i = 0; i <= 14; i++) for (let j = 0; j <= 4; j++) if (inside(q[0] - 1 + (w + 2) * i / 14, q[1] - 1 + (h + 2) * j / 4)) n++;
        if (n === 0 || (river && n === 75)) return { q, x, size };
      }
    }
  };
  const put = (o, sizes, look, river) => {
    const ls = (lang === 'or' ? o.od : o.en).split('|'), best = seek(ls, o.p, sizes, look.b, river);
    if (!best) { if (!river) lost.push(ls[0]); return; }
    taken.push(best.q); ls.forEach((l, i) => out.push(text(best.x, best.q[1] + best.size * (.88 + i * 1.12), l, +(i ? best.size * .8 : best.size).toFixed(2), { ...look, b: look.b && !i, i: 1 })));
  };
  if (on.nb) for (const o of m.ex) put(o, [2.7, 2.3], { b: 1, f: '#111' });
  if (on.nb) for (const n of [...m.nb].sort((a, b) => b.n - a.n)) put(n, [3.4, 2.7], { b: 1, f: '#3d3d3d' });
  if (on.water) for (const r of m.rv) put(r, [2.2, 1.8], { f: ink.wt }, true);

  // Title and caution
  const c = D.circles[area], title = whole ? ['Champua Tahasil', 'ଚମ୍ପୁଆ ତହସିଲ'] : [`${c.en} RI Circle`, `${c.od} ଆର୍.ଆଇ. ସର୍କଲ`];
  const sub = whole ? ['District Kendujhar, Odisha', 'ଜିଲ୍ଲା କେନ୍ଦୁଝର, ଓଡ଼ିଶା'] : [`Champua Tahasil, District Kendujhar · ${villages.length} villages`, `ଚମ୍ପୁଆ ତହସିଲ, ଜିଲ୍ଲା କେନ୍ଦୁଝର · ${villages.length} ଗ୍ରାମ`];
  if (lang === 'or') { title.reverse(); sub.reverse(); }
  out.push(text(W / 2, 9, title.join('  ·  '), 6, { b: 1, h: 0 }), text(W / 2, 15, sub[0], 3.4, { f: '#333', h: 0 }));
  if (on.note) {
    y += 1; legend.push(`<path d="M6 ${y}H${W - 6}" stroke="#777" stroke-width=".2"/>`); y += 3.6;
    t.caution.forEach((l, i) => { let line = ''; for (const word of l.split(' ')) { if (width(`${line} ${word}`, 2.4) > W - 16) { legend.push(text(W / 2, y, line, 2.4, { h: 0, b: !i })); y += 3.2; line = word; } else line = line ? `${line} ${word}` : word; } legend.push(text(W / 2, y, line, 2.4, { h: 0, b: !i })); y += 3.3; });
  }
  const H = Math.ceil(y + 1);
  sheet = { W, H, u, lost, bad: marks.filter(k => k.bad).map(k => k.name), missing, small, map: [mw, mh] };
  $('sheet').innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="${FONT}" role="img" aria-label="${esc(title[0])} map"><rect width="${W}" height="${H}" fill="#fff"/><g transform="translate(${ox} ${oy}) scale(${1 / u}) translate(${-bx0} ${-by0})">${lines}${g.join('')}</g><g pointer-events="none">${out.join('')}${legend.join('')}</g></svg>`;
  view = [0, 0, W, H]; $('village').hidden = true; sizePage();
}

const UNIT = { ft: FT, in: 25.4, cm: 10 };
function sizePage() {
  const { W, H, u } = sheet, size = state.size, per = s => 1000 * u / s;                    // mm per unit at scale 1:s
  const fit = (pw, ph) => { const s = Math.max(1000 * u * W / pw, 1000 * u * H / ph), step = s > 20000 ? 500 : 100; return Math.ceil(s / step) * step; };
  let s, pw, ph, wrong = false; const paper = { A4: [210, 297], A3: [297, 420], A2: [420, 594], A1: [594, 841], A0: [841, 1189] }[size];
  if (paper) {
    const a = fit(paper[0] - 16, paper[1] - 16), b = fit(paper[1] - 16, paper[0] - 16);
    [s, pw, ph] = a <= b ? [a, paper[0], paper[1]] : [b, paper[1], paper[0]];
  } else if (size === 'custom') {
    const mm = id => { const v = (+$(id).value || 0) * UNIT[$('cu').value]; if (v < 100 || v > 4900) wrong = true; return Math.min(4900, Math.max(100, v)); }; pw = mm('cw'); ph = mm('ch'); s = fit(pw, ph);
  } else { s = +size.slice(1); pw = W * per(s); ph = H * per(s); }
  const w = W * per(s), h = H * per(s), flex = !paper, feet = x => (x / FT).toFixed(1), inUnit = x => +(x / UNIT[$('cu').value]).toFixed(1), big = Math.max(pw, ph) > 5000;
  const svg = $('sheet').firstChild; svg.querySelector('#scale').textContent = `1:${s.toLocaleString('en-IN')}`;
  const rs = document.documentElement.style; rs.setProperty('--w', `${w}mm`); rs.setProperty('--h', `${h - .3}mm`);
  $('page-size').textContent = `@page{size:${pw.toFixed(2)}mm ${ph.toFixed(2)}mm;margin:${((ph - h) / 2).toFixed(2)}mm ${((pw - w) / 2).toFixed(2)}mm}`;
  $('info').textContent = `Scale 1:${s.toLocaleString('en-IN')}. ${size === 'custom' ? `Size ${inUnit(pw)} × ${inUnit(ph)} ${$('cu').selectedOptions[0].text} (width × height).` : flex ? `Flex size ${feet(pw)} × ${feet(ph)} ft (width × height).` : `${size} ${pw > ph ? 'landscape' : 'portrait'}.`}`;
  // Printed height of the smallest village name's letters
  const tiny = state.on.vn && sheet.small.length ? Math.min(...sheet.small.map(n => n[0])) * .72 * per(s) : 99;
  $('warn').hidden = tiny >= 1.2; $('warn').textContent = `The smallest village names will be only ${tiny.toFixed(1)} mm high, too small to read easily. Choose a larger size${state.area === 'T' ? ', print one RI circle,' : ''} or untick "Village names".`;
  if (wrong) { $('info').textContent = `Enter a width and height from ${inUnit(102)} to ${inUnit(4877)} ${$('cu').selectedOptions[0].text}.`; $('warn').hidden = true; }
  $('tip').textContent = wrong ? '' : big ? 'This is too large for one PDF page. Please choose a smaller size.' : size === 'custom' || flex ? 'Use Chrome on a computer and choose "Save as PDF". Tell the print shop: print at 100%, do not fit to page.' : `In the print window choose ${size} and scale 100%.`;
  document.querySelector('#panel button').disabled = big || wrong;
  Object.assign(sheet, { s, pw, ph });
  const q = new URLSearchParams({ area: state.area, lang: state.lang, size: state.size, off: LAYERS.filter(([k]) => !state.on[k]).map(l => l[0]).join('.') });
  if (size === 'custom') for (const k of ['cw', 'ch', 'cu']) q.set(k, $(k).value);
  history.replaceState(null, '', `#${q}`);
}

// On-screen zoom and move (never affects printing)
let view; const fingers = new Map(); let moved = 0;
const show = () => $('sheet').firstChild.setAttribute('viewBox', view.join(' '));
const pos = e => { const p = new DOMPoint(e.clientX, e.clientY).matrixTransform($('sheet').firstChild.getScreenCTM().inverse()); return [p.x, p.y]; };
function zoom(f, [x, y]) {
  const w = Math.min(sheet.W, Math.max(sheet.W / 14, view[2] / f)), k = w / view[2];
  view = [x - (x - view[0]) * k, y - (y - view[1]) * k, w, view[3] * k]; if (w === sheet.W) view = [0, 0, sheet.W, sheet.H]; show();
}
const stage = $('sheet');
stage.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * .002), pos(e)); }, { passive: false });
stage.addEventListener('pointerdown', e => { fingers.set(e.pointerId, e); moved = fingers.size > 1 ? 99 : 0; stage.setPointerCapture(e.pointerId); });
stage.addEventListener('pointermove', e => {
  const old = fingers.get(e.pointerId); if (!old) return;
  if (fingers.size === 1) { const a = pos(old), b = pos(e); view[0] += a[0] - b[0]; view[1] += a[1] - b[1]; moved += Math.hypot(e.clientX - old.clientX, e.clientY - old.clientY); show(); }
  else { const o = [...fingers.values()].find(f => f.pointerId !== e.pointerId), d = f => Math.hypot(f.clientX - o.clientX, f.clientY - o.clientY); zoom(d(e) / (d(old) || 1), pos({ clientX: (e.clientX + o.clientX) / 2, clientY: (e.clientY + o.clientY) / 2 })); }
  fingers.set(e.pointerId, e);
});
const lift = e => { fingers.delete(e.pointerId); if (e.type === 'pointerup' && moved < 6) tap(e); };
stage.addEventListener('pointerup', lift); stage.addEventListener('pointercancel', lift);
function tap(e) {
  const code = document.elementFromPoint(e.clientX, e.clientY)?.dataset?.c, v = D.villages.find(o => o.c === +code), box = $('village');
  box.hidden = !v; if (!v) return;
  const c = D.circles[v.ci]; box.innerHTML = `<b>${esc(v.en)} · ${esc(v.od)}</b><br>RI circle: ${esc(c.en)} ${esc(c.od)}<br>${esc(D.gpinfo[v.gp].en)} · ${esc(D.gpinfo[v.gp].od)}<br>Bhulekh village code: ${v.c}`;
}
$('zoom').addEventListener('click', e => { const z = e.target.dataset.z; if (z === undefined) return; if (+z) zoom(+z, [view[0] + view[2] / 2, view[1] + view[3] / 2]); else { view = [0, 0, sheet.W, sheet.H]; show(); } });

// Controls
$('area').innerHTML = `<option value="T">Whole tahasil</option>${Object.entries(D.circles).map(([id, c]) => `<option value="${id}">RI ${c.en} · ${c.od}</option>`).join('')}`;
$('layers').innerHTML = LAYERS.map(([k, l]) => `<label><input type="checkbox" value="${k}">${l}</label>`).join('');
function sync() { $('area').value = state.area; $('lang').value = state.lang; $('size').value = state.size; $('custom').hidden = state.size !== 'custom'; for (const i of $('layers').querySelectorAll('input')) i.checked = state.on[i.value]; }
$('area').onchange = e => { state.area = e.target.value; sync(); build(); };
$('lang').onchange = e => { state.lang = e.target.value; build(); };
$('layers').onchange = e => { state.on[e.target.value] = e.target.checked; build(); };
$('size').onchange = e => { state.size = e.target.value; sync(); sizePage(); };
$('cw').oninput = $('ch').oninput = sizePage;
let unit = 'ft';
$('cu').onchange = () => { for (const k of ['cw', 'ch']) $(k).value = +((+$(k).value || 0) * UNIT[unit] / UNIT[$('cu').value]).toFixed(1); unit = $('cu').value; sizePage(); };
const whole = () => { view = [0, 0, sheet.W, sheet.H]; show(); };
addEventListener('beforeprint', whole);
$('panel').onsubmit = e => { e.preventDefault(); whole(); print(); };

const q = new URLSearchParams(location.hash.slice(1)), pick = (k, ok) => (ok.includes(q.get(k)) ? q.get(k) : null);
state.area = pick('area', Object.keys(D.maps)) || 'T'; state.lang = pick('lang', ['en', 'or']) || 'en';
state.size = pick('size', [...$('size').options].map(o => o.value)) || 'A4'; state.on = defaults(state.area);
if (q.has('off')) { const off = q.get('off').split('.'); for (const [k] of LAYERS) state.on[k] = !off.includes(k); }
for (const k of ['cw', 'ch']) if (+q.get(k)) $(k).value = +q.get(k);
if (UNIT[q.get('cu')]) $('cu').value = unit = q.get('cu');
sync(); build();
// Names are measured, so lay the sheet out again once the Odia font has arrived
Promise.all([400, 700].flatMap(w => [document.fonts.load(`${w} 16px Odia`, 'ଚମ୍ପୁଆ'), document.fonts.load(`${w} 16px Odia`, 'Champua')])).then(() => { build(); document.body.dataset.ready = '1'; });
