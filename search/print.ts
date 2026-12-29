// "Print to scale": one plot with its boundary plots at 16 or 32 inches to a mile, on A4 or A3.
// Details are read from Bhulekh only for what is ticked, and kept in memory only.
import { $, h, svg, type Child } from './dom';
import { cachedPlots, fetchRoR, loadVillagePlots, type RoRRecord, type VillageRef } from './lib/bhulekhIndex';
import { latinHint } from './lib/odiaMatch';
import { ORSAC, cleanVillageName, layersInView, type PlotFeature } from './lib/orsac';
import { parseRecordedTenants, type RecordedTenant } from './lib/recordedTenants';
import { anticlockwise, boxOf, corners, gap, labelPoint, largestRing, metres, openEdge, polygons, toShape, type P, type Shape } from './shape';

type Row = { khata: string; kisam: string; area: string; tenants: RecordedTenant[]; text: string };
type Detail = { state: 'ok'; rows: Row[] } | { state: 'none' | 'unread' | 'other' | 'reading' };
export type PrintInput = { village: VillageRef; plot: PlotFeature; sheet: PlotFeature[]; records: Map<string, RoRRecord>; lang: 'en' | 'or'; place: string; hint: string };

const PAPER = { A4: [210, 297], A3: [297, 420] } as const, SCALE = { 16: 3960, 32: 1980 } as const;
const MARGIN = 12, GREY = ['#b5b5b5', '#444444', '#c00000'], FILL = ['#ffffff', '#eef3ef', '#fff6d9'], INK = ['#8a8a8a', '#111111', '#a00000'];
const choice = { inch: 32 as 16 | 32, paper: 'A4' as 'A4' | 'A3', near: 20, mine: true, mineTenants: false, sides: false, others: false, othersTenants: false };   // kept while the page is open

/** Opens the print view. Returns a function that closes it. */
export function openPrint(input: PrintInput, onClose: () => void) {
  const { village: v, lang, records } = input, t = (en: string, or: string) => lang === 'or' ? or : en, life = new AbortController();
  const title = document.title, plotNo = input.plot.properties.revenue_plot ?? '', ownCode = input.plot.properties.revenue_village_code ?? '';
  const b = boxOf(polygons(input.plot).flat(2)), to = metres([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]), main = toShape(input.plot, to)!;
  const withGap = (s: Shape) => ({ s, gap: gap(main, s, 61) });
  const same = (f: PlotFeature) => f === input.plot || (f.properties.revenue_plot === plotNo && JSON.stringify(f.geometry) === JSON.stringify(input.plot.geometry));
  let around = input.sheet.filter(f => !same(f)).map(f => toShape(f, to)).filter((s): s is Shape => !!s).map(withGap).filter(x => x.gap <= 60);
  let edge: '' | 'loading' | 'failed' = '', reading: { done: number; total: number } | null = null, failed = false, run = new AbortController();
  const details = new Map<string, Detail>();   // own village's plot number -> what Bhulekh says

  const touching = () => around.filter(x => x.gap < 1).map(x => x.s);
  const own = (s: Shape) => s.code === ownCode;
  const boundary = () => { const seen = new Map<string, Shape>(); touching().forEach(s => { if (s.plot && !(own(s) && s.plot === plotNo)) seen.set(`${s.code}/${s.plot}`, s); }); return [...seen.values()].sort((a, c) => +own(c) - +own(a) || a.village.localeCompare(c.village) || a.plot.localeCompare(c.plot, 'en', { numeric: true })); };

  // ---------- Reading ----------
  /** Plots across the village edge, from the same map service. */
  async function readEdge() {
    if (!openEdge(main, touching().filter(own))) return;
    edge = 'loading'; draw();
    try {
      const m = .0007, box = [b[0] - m, b[1] - m, b[2] + m, b[3] + m];
      const lists = await Promise.all(layersInView(box, 4).map(async l => {
        const q = new URLSearchParams({ service: 'WFS', version: '1.0.0', request: 'GetFeature', typeName: `revenue:${l.layer}`, outputFormat: 'application/json', srsName: 'EPSG:4326', maxFeatures: '300', CQL_FILTER: `BBOX(shape_spa,${box.join(',')})`, propertyName: 'revenue_plot,revenue_village_code,revenue_village_name,shape_spa' });
        const r = await fetch(`${ORSAC}wfs?${q}`, { credentials: 'omit', signal: AbortSignal.any([life.signal, AbortSignal.timeout(20000)]) }); if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return ((await r.json()).features ?? []) as PlotFeature[];
      }));
      around = [...around, ...lists.flat().filter(f => f.properties.revenue_village_code !== ownCode).map(f => toShape(f, to)).filter((s): s is Shape => !!s).map(withGap).filter(x => x.gap <= 60)]; edge = '';
    } catch { if (life.signal.aborted) return; edge = 'failed'; }
    draw();
  }

  /** Reads khata, kisam, area and tenants of the plots whose boxes are ticked. */
  async function readDetails() {
    run.abort(); run = new AbortController(); const signal = AbortSignal.any([life.signal, run.signal]);
    const wanted = [...(choice.mine || choice.mineTenants ? [plotNo] : []), ...(choice.others || choice.othersTenants ? boundary().filter(own).map(s => s.plot) : [])].filter(p => !['ok', 'none'].includes(details.get(p)?.state ?? ''));
    reading = null; failed = false; if (!wanted.length) { draw(); return; }
    wanted.forEach(p => details.set(p, { state: 'reading' })); reading = { done: 0, total: 0 }; draw();
    const step = (done: number, total: number) => { if (!signal.aborted) { reading = { done, total }; drawStatus(); } };
    try {
      const list = cachedPlots(v) ?? await loadVillagePlots(v, signal, p => step(p.done, p.total)); if (signal.aborted) return;
      const khatas = [...new Set(wanted.flatMap(p => list.plots.get(p) ?? []))], got = new Map<string, RoRRecord>(); let done = 0; step(0, khatas.length);
      const queue = [...khatas];
      await Promise.all([1, 2, 3].map(async () => {
        for (let k = queue.shift(); k && !signal.aborted; k = queue.shift()) {
          const key = `${v.district}/${v.tahasil}/${v.village}/${k}`;
          try { const r = records.get(key) ?? await fetchRoR(v, k, signal, true); if (r.complete) records.set(key, r); got.set(k, r); } catch { /* printed as "not read" */ }
          step(++done, khatas.length);
        }
      }));
      if (signal.aborted) return;
      for (const p of wanted) {
        const ks = list.plots.get(p) ?? [];
        if (!ks.length) { details.set(p, { state: list.failed.length ? 'unread' : 'none' }); continue; }
        if (ks.some(k => !got.has(k))) { details.set(p, { state: 'unread' }); continue; }
        details.set(p, { state: 'ok', rows: ks.flatMap(k => {
          const r = got.get(k)!, text = r.recordedTenantsText ?? '', tenants = parseRecordedTenants(text, v.villageName ?? ''), rows = r.rows.filter(x => x.plot === p), no = t('not read', 'ପଢ଼ାଗଲା ନାହିଁ');
          return (rows.length ? rows : [{ kisam: no, area: no }]).map(x => ({ khata: k, kisam: x.kisam || '—', area: x.area, tenants, text }));
        }) });
      }
    } catch { if (signal.aborted) return; wanted.forEach(p => details.set(p, { state: 'unread' })); }
    failed = wanted.some(p => details.get(p)?.state === 'unread'); reading = null; draw();
  }

  // ---------- The sheet ----------
  const word = (d?: Detail) => !d || d.state === 'reading' ? '…' : d.state === 'none' ? t('not in Bhulekh', 'ଭୂଲେଖରେ ନାହିଁ') : d.state === 'unread' ? t('not read', 'ପଢ଼ାଗଲା ନାହିଁ') : '';
  const tenant = (p: RecordedTenant) => [p.name, p.relative && `${p.relative.kind === 'husband' ? 'ସ୍ୱା' : 'ପି'}: ${p.relative.name}`, p.village && `ସା: ${p.village}`].filter(Boolean).join(', ');   // caste is left out on purpose
  const people = (r: Row) => r.tenants.length ? r.tenants.map(tenant) : [r.text || '—'];
  const villageName = (s: Shape) => cleanVillageName(s.village), forest = (s: Shape) => !/^\d{5,}$/.test(s.code) && /\br\.?f\b|forest/i.test(s.village);   // forest blocks have no village code or real plot number

  function mapArt(k: number, W: number, most: number) {
    const near = around.filter(x => x.gap <= choice.near || x.gap < 1), core = [main, ...touching()], all = boxOf(core.flatMap(s => [[s.box[0], s.box[1]], [s.box[2], s.box[3]]]));
    const wide = boxOf([main, ...near.map(x => x.s)].flatMap(s => [[s.box[0], s.box[1]], [s.box[2], s.box[3]]])), rose = 24, pad = choice.near ? 10 : 6;
    // Fit the plots that matter; when they are too long for the paper (roads, rivers), keep the chosen plot in the middle
    const fit = (lo: number, hi: number, room: number) => (hi - lo) * k <= room ? (lo + hi) / 2 : 0;
    const H = Math.min(most, Math.max(choice.near ? 80 : 45, ((wide[3] - wide[1]) * k <= most - pad ? wide[3] - wide[1] : all[3] - all[1]) * k + pad));
    const box = (wide[2] - wide[0]) * k <= W - rose - 8 && (wide[3] - wide[1]) * k <= H - pad + .01 ? wide : all;
    const room = (box[2] - box[0]) * k <= W - rose - 8 ? W - rose : W, cx = fit(box[0], box[2], room - 6), cy = fit(box[1], box[3], H - pad + .01);
    const X = (x: number) => (x - cx) * k + room / 2, Y = (y: number) => H / 2 - (y - cy) * k, view: Shape['box'] = [cx - room / 2 / k, cy - H / 2 / k, cx + (W - room / 2) / k, cy + H / 2 / k];
    const layer = [...near.map(x => ({ s: x.s, z: x.gap < 1 ? 1 : 0 })), { s: main, z: 2 }].sort((a, c) => a.z - c.z), id = 'printclip';
    const path = ({ s, z }: { s: Shape; z: number }) => svg('path', { d: s.rings.map(r => `M${r.map(([x, y]) => `${X(x).toFixed(3)} ${Y(y).toFixed(3)}`).join('L')}Z`).join(''), fill: FILL[z], 'fill-rule': 'evenodd', stroke: GREY[z], 'stroke-width': [.1, .2, .35][z], 'stroke-linejoin': 'round', ...(z === 2 ? { 'data-main': 1 } : {}) });
    const number = ({ s, z }: { s: Shape; z: number }) => {
      const { at, room: r } = labelPoint(s, view), size = [2.1, 2.8, 3.5][z]; if (r < 0 || (!z && r * k < 1.1)) return '';
      return svg('text', { x: X(at[0]).toFixed(2), y: (Y(at[1]) + size * .35).toFixed(2), 'font-size': size, 'font-weight': z ? 700 : 400, fill: INK[z], 'text-anchor': 'middle', stroke: '#fff', 'stroke-width': .5, 'paint-order': 'stroke' }, forest(s) ? 'RF' : s.plot);
    };
    const north = svg('g', { transform: `translate(${W - 12} 4)` }, svg('rect', { x: -8, y: -2, width: 17, height: 27, fill: '#fff' }), svg('text', { x: 0, y: 4, 'font-size': 5, 'font-weight': 700, 'text-anchor': 'middle' }, 'N'), svg('path', { d: 'M0 6L4.5 21L0 17.5L-4.5 21Z', fill: '#fff', stroke: '#111', 'stroke-width': .4 }), svg('path', { d: 'M0 6V17.5L-4.5 21Z', fill: '#111' }));
    const cut = (main.box[2] - main.box[0]) * k > W - 4 || (main.box[3] - main.box[1]) * k > H - 4;
    return { cut, el: svg('svg', { viewBox: `0 0 ${W} ${H}`, style: `width:${W}mm;height:${H}mm`, class: 'pmap', role: 'img', 'aria-label': `${t('Plot', 'ପ୍ଲଟ')} ${plotNo}` }, svg('clipPath', { id }, svg('rect', { width: W, height: H })), svg('g', { 'clip-path': `url(#${id})` }, ...layer.map(path), ...layer.map(number)), north, svg('rect', { x: .15, y: .15, width: W - .3, height: H - .3, fill: 'none', stroke: '#111', 'stroke-width': .3 })) };
  }

  function bars(k: number, W: number) {
    const one = (x0: number, n: number, step: number, each: number, name: string) => svg('g', { 'font-size': 2.6 }, ...Array.from({ length: n }, (_, i) => svg('rect', { x: x0 + i * step, y: .6, width: step, height: 1.5, fill: i % 2 ? '#fff' : '#111', stroke: '#111', 'stroke-width': .2 })), ...Array.from({ length: n + 1 }, (_, i) => svg('text', { x: x0 + i * step, y: 4.8, 'text-anchor': 'middle' }, String(i * each))), svg('text', { x: x0 + n * step + 3, y: 2.1 }, name));
    const big = choice.inch === 16, m = big ? 50 : 25;
    return svg('svg', { viewBox: `0 0 ${W} 5.4`, style: `width:${W}mm;height:5.4mm`, class: 'pbars' }, one(1.5, big ? 5 : 4, 20.1168 * k, 1, t('chains (66 ft)', 'ଚେନ୍ (୬୬ ଫୁଟ)')), one(92, 4, m * k, m, t('metres', 'ମିଟର')));
  }

  function sideArt() {
    const e = corners(largestRing(main)), bx = boxOf(e), z = Math.min(46 / (bx[2] - bx[0]), 26 / (bx[3] - bx[1])), side = anticlockwise(e) ? 1 : -1;
    const X = (x: number) => 32 + (x - (bx[0] + bx[2]) / 2) * z, Y = (y: number) => 18 - (y - (bx[1] + bx[3]) / 2) * z, out: Node[] = [];
    e.slice(1).forEach(([x2, y2], i) => {
      const [x1, y1] = e[i], a = [X(x1), Y(y1)], c = [X(x2), Y(y2)], l = Math.hypot(c[0] - a[0], c[1] - a[1]); if (l < 4.5) return;
      let turn = Math.atan2(c[1] - a[1], c[0] - a[0]) * 180 / Math.PI; if (turn > 90 || turn < -90) turn += 180;
      const x = (a[0] + c[0]) / 2 - side * (c[1] - a[1]) / l * 2, y = (a[1] + c[1]) / 2 + side * (c[0] - a[0]) / l * 2;
      out.push(svg('text', { x, y: y + .8, 'font-size': 2.4, 'text-anchor': 'middle', transform: `rotate(${turn.toFixed(1)} ${x} ${y})` }, `${Math.hypot(x2 - x1, y2 - y1).toFixed(1)} m`));
    });
    return h('div', { class: 'psides' }, h('b', {}, t('Side lengths (not to scale)', 'ପାର୍ଶ୍ୱ ଲମ୍ବ (ସ୍କେଲରେ ନୁହେଁ)')), svg('svg', { viewBox: '0 0 64 36', style: 'width:64mm;height:36mm' }, svg('path', { d: `M${e.map(([x, y]) => `${X(x)} ${Y(y)}`).join('L')}Z`, fill: 'none', stroke: '#c00000', 'stroke-width': .35 }), ...out));
  }

  const chunks = <T,>(list: T[], n: number) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => ({ from: i * n, items: list.slice(i * n, (i + 1) * n) }));
  const names = (list: string[], from = 0) => h('span', { lang: 'or' }, list.map((x, i) => list.length + from > 1 ? `${from + i + 1}) ${x}` : x).join('; '));
  function boundaryRows() {
    const cell = (x: Child, or = false) => h('td', { lang: or ? 'or' : null }, x), rows: HTMLElement[] = [], n = (choice.others ? 3 : 0) + (choice.othersTenants ? 1 : 0);
    const told = new Map<string, string>();   // khata -> the plot its tenants are printed at
    if (choice.mineTenants) { const d = details.get(plotNo); if (d?.state === 'ok') d.rows.forEach(r => told.set(r.khata, plotNo)); }
    for (const s of boundary()) {
      const no = h('b', {}, forest(s) ? 'RF' : s.plot);
      if (!own(s)) { rows.push(h('tr', {}, cell(no), h('td', { colspan: n }, forest(s) ? `${t('Reserve forest', 'ସଂରକ୍ଷିତ ଜଙ୍ଗଲ')}${/^\W*r\.?f\W*$/i.test(villageName(s)) ? '' : ` (${villageName(s)})`}` : t(`in village ${villageName(s)}`, `ଗ୍ରାମ ${villageName(s)} ରେ`)))); continue; }
      const d = details.get(s.plot); if (d?.state !== 'ok') { rows.push(h('tr', {}, cell(no), h('td', { colspan: n }, word(d)))); continue; }
      d.rows.forEach((r, i) => {
        const facts = choice.others ? [cell(r.khata), cell(r.kisam, true), cell(r.area)] : [], before = told.get(r.khata), parts = choice.othersTenants ? before ? [{ from: 0, items: [''] }] : chunks(people(r), 20) : []; if (!before) told.set(r.khata, s.plot);
        rows.push(h('tr', {}, cell(i ? '' : no), ...facts, parts[0] && h('td', {}, before ? before !== s.plot && h('i', {}, t(`same as plot ${before}`, `ପ୍ଲଟ ${before} ପରି`)) : names(parts[0].items))));
        parts.slice(1).forEach(p => rows.push(h('tr', {}, cell(`${s.plot} …`), choice.others && h('td', { colspan: 3 }), h('td', {}, names(p.items, p.from)))));
      });
    }
    return rows;
  }

  let pageStyle: HTMLStyleElement | null = null;
  /** Tries slightly smaller letters to stay on one page; when that is not enough, uses more pages at the normal size. */
  function drawSheets() {
    for (const pt of [9.5, 8.5, 7.5]) { const w = layOut(pt); if ($('printsheets').childElementCount === 1) return w; }
    return layOut(9.5);
  }
  function layOut(pt: number) {
    const [PW, PH] = PAPER[choice.paper], W = PW - 2 * MARGIN, k = 1000 / SCALE[choice.inch], out = $('printsheets'); out.replaceChildren(); let warn = '';
    const name = lang === 'en' ? `${v.villageName} (${latinHint(v.villageName ?? '')})` : v.villageName ?? '';
    const pages: { body: HTMLElement; foot: HTMLElement; box: HTMLElement }[] = [];
    const page = () => {
      const body = h('div', { class: 'pbody' }), foot = h('span', {}), box = h('div', { class: 'psheet', style: `width:${PW}mm;height:${PH}mm;font-size:${pt}pt` },
        h('div', { class: 'phead' }, h('div', {}, h('strong', {}, `${t('Plot', 'ପ୍ଲଟ')} ${plotNo}, ${name}`), h('div', {}, input.place), input.hint && h('div', {}, input.hint)), h('div', { class: 'pscale' }, h('strong', {}, t(`${choice.inch} inch = 1 mile`, `${choice.inch} ଇଞ୍ଚ = ୧ ମାଇଲ`)), h('div', {}, `1:${SCALE[choice.inch]} · ${choice.paper}`))),
        body, h('div', { class: 'pfoot' }, foot, h('span', { class: 'pcheck' }, t('Print check: 50 mm', 'ପ୍ରିଣ୍ଟ ଯାଞ୍ଚ: 50 mm'))));
      out.append(box); pages.push({ body, foot, box }); return body;
    };
    let body = page(); const full = () => body.scrollHeight > body.clientHeight + 1;
    /** Adds an element, on a new page when it does not fit. */
    const put = (e: HTMLElement | SVGElement) => { body.append(e); if (full() && body.childElementCount > 1) { e.remove(); body = page(); body.append(e); } };

    const art = mapArt(k, W, choice.paper === 'A4' ? 165 : 265); if (art.cut) warn = choice.inch === 32 || choice.paper === 'A4' ? t('This plot is larger than the map space. Choose 16 inch or A3.', 'ଏହି ପ୍ଲଟ ମାନଚିତ୍ର ସ୍ଥାନଠାରୁ ବଡ଼। ୧୬ ଇଞ୍ଚ ବା A3 ବାଛନ୍ତୁ।') : t('This plot is larger than the map space, so its ends are cut.', 'ଏହି ପ୍ଲଟ ମାନଚିତ୍ର ସ୍ଥାନଠାରୁ ବଡ଼, ତେଣୁ ଶେଷ ଅଂଶ କଟିଯାଇଛି।');
    put(art.el); put(bars(k, W));
    const d = details.get(plotNo), fact = (a: string, x: string, or = false) => h('div', {}, h('small', {}, a), h('b', { lang: or ? 'or' : null }, x));
    const facts = !choice.mine ? [] : d?.state === 'ok' ? d.rows.map(r => h('div', { class: 'pfacts' }, fact(t('Khata', 'ଖତିୟାନ'), r.khata), fact(t('Kisam', 'କିସମ'), r.kisam, true), fact(t('Area (acre)', 'ରକବା (ଏକର)'), r.area))) : [h('p', {}, `${t('Khata, kisam and area', 'ଖତିୟାନ, କିସମ ଓ ରକବା')}: ${word(d)}`)];
    const groups = d?.state === 'ok' ? [...new Map(d.rows.map(r => [r.khata, r])).values()] : [];
    // In short pieces, so that a long list can go on over the page
    const mineNames = !choice.mineTenants ? [] : groups.length ? groups.flatMap(r => chunks(people(r), 12).map(p => h('p', { class: 'pown' }, !p.from && h('b', {}, `${t('Tenants', 'ରୟତ')}${groups.length > 1 ? ` (${t('Khata', 'ଖତିୟାନ')} ${r.khata})` : ''}: `), names(p.items, p.from)))) : [h('p', { class: 'pown' }, h('b', {}, `${t('Tenants', 'ରୟତ')}: `), word(d))];
    const beside = choice.sides ? mineNames.splice(0, 1) : [];
    if (choice.mine || choice.sides || choice.mineTenants) put(h('div', { class: 'pmine' }, h('div', {}, h('h3', {}, `${t('Plot', 'ପ୍ଲଟ')} ${plotNo}`), ...facts, ...beside), choice.sides && sideArt()));
    mineNames.forEach(put);
    if (choice.others || choice.othersTenants) {
      const rows = boundaryRows(), table = (more: boolean) => { const tb = h('tbody'), el = h('div', { class: 'ptable' }, h('h3', {}, t('Boundary plots', 'ଚଉହଦି ପ୍ଲଟ'), more && ` (${t('continued', 'ଜାରି')})`), h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, t('Plot', 'ପ୍ଲଟ')), choice.others && h('th', {}, t('Khata', 'ଖତିୟାନ')), choice.others && h('th', {}, t('Kisam', 'କିସମ')), choice.others && h('th', {}, t('Area (acre)', 'ରକବା (ଏକର)')), choice.othersTenants && h('th', {}, t('Tenants', 'ରୟତ')))), tb)); return { tb, el }; };
      if (rows.length) {
        let now = table(false); now.tb.append(...rows); body.append(now.el);
        if (full()) {   // keep the table together when one page can hold it, else fill page after page
          now.el.remove(); body = page(); now = table(false); body.append(now.el);
          for (const r of rows) { now.tb.append(r); if (full() && now.tb.childElementCount > 1) { r.remove(); body = page(); now = table(true); body.append(now.el); now.tb.append(r); } }
        }
      } else if (!edge) put(h('p', {}, t('No boundary plots found on the map.', 'ମାନଚିତ୍ରରେ ଚଉହଦି ପ୍ଲଟ ମିଳିଲା ନାହିଁ।')));
    }
    pages.forEach((p, i) => p.foot.append(t('Reference only. Not an official record; not for demarcation.', 'କେବଳ ସୂଚନା ପାଇଁ। ସରକାରୀ ରେକର୍ଡ ନୁହେଁ; ସୀମାନିର୍ଦ୍ଧାରଣ ପାଇଁ ନୁହେଁ।'), pages.length > 1 ? ` ${t(`Page ${i + 1} of ${pages.length}`, `ପୃଷ୍ଠା ${i + 1}/${pages.length}`)}` : ''));
    pageStyle ??= document.head.appendChild(document.createElement('style')); pageStyle.textContent = `@page{size:${PW}mm ${PH}mm;margin:0}`;
    shrink(); return warn;
  }
  /** On a small screen the sheet is only shown smaller; the print keeps its true size. */
  const shrink = () => { const out = $('printsheets'), s = out.querySelector<HTMLElement>('.psheet'); if (!s) return; out.style.setProperty('--z', '1'); out.style.setProperty('--z', String(Math.min(1, out.clientWidth / s.offsetWidth).toFixed(4))); };

  // ---------- The choices ----------
  let warning = '';
  function drawStatus() {
    const busy = !!reading || edge === 'loading';
    $('printstatus').replaceChildren(...[
      reading && h('div', { class: 'busy' }, h('span', { role: 'status' }, t('Reading details from Bhulekh…', 'ଭୂଲେଖରୁ ବିବରଣୀ ପଢ଼ୁଛି…'), reading.total > 0 && ` ${reading.done}/${reading.total}`), h('progress', { max: reading.total || 1, value: reading.done, 'aria-label': t('Reading', 'ପଢ଼ୁଛି') })),
      edge === 'loading' && h('p', { role: 'status' }, t('Loading plots of the next village…', 'ପାଖ ଗ୍ରାମର ପ୍ଲଟ ଆସୁଛି…')),
      edge === 'failed' && h('p', { class: 'warn', role: 'status' }, t('Plots of the next village did not load, so some boundary plots may be missing. ', 'ପାଖ ଗ୍ରାମର ପ୍ଲଟ ଆସିଲା ନାହିଁ; କିଛି ଚଉହଦି ପ୍ଲଟ ନଥାଇପାରେ। '), h('button', { type: 'button', class: 'link', onclick: () => void readEdge() }, t('Try again', 'ପୁଣି ଚେଷ୍ଟା'))),
      failed && h('p', { class: 'warn', role: 'status' }, t('Some details could not be read. ', 'କିଛି ବିବରଣୀ ପଢ଼ିହେଲା ନାହିଁ। '), h('button', { type: 'button', class: 'link', onclick: () => void readDetails() }, t('Try again', 'ପୁଣି ଚେଷ୍ଟା'))),
      warning && h('p', { class: 'warn', role: 'status' }, warning)].filter((x): x is HTMLElement => !!x));
    ($('printgo') as HTMLButtonElement).disabled = busy; $('printgo').textContent = busy ? t('Please wait…', 'ଦୟାକରି ଅପେକ୍ଷା କରନ୍ତୁ…') : t('Print or save as PDF', 'ପ୍ରିଣ୍ଟ ବା PDF ସେଭ୍');
  }
  function draw() { if (life.signal.aborted) return; warning = drawSheets(); drawStatus(); }

  function panel() {
    const tick = (key: 'mine' | 'mineTenants' | 'sides' | 'others' | 'othersTenants', text: string) => h('label', {}, h('input', { type: 'checkbox', id: `p-${key}`, checked: choice[key], onchange: (e: Event) => { choice[key] = (e.target as HTMLInputElement).checked; if (key === 'sides') draw(); else void readDetails(); } }), text);
    const inch = (n: 16 | 32) => h('label', {}, h('input', { type: 'radio', name: 'inch', value: n, checked: choice.inch === n, onchange: () => { choice.inch = n; draw(); } }), t(`${n} inch = 1 mile`, `${n} ଇଞ୍ଚ = ୧ ମାଇଲ`));
    const pick = (id: string, text: string, value: string, list: [string, string][], on: (x: string) => void) => { const s = h('select', { id, onchange: (e: Event) => { on((e.target as HTMLSelectElement).value); draw(); } }, ...list.map(([a, x]) => h('option', { value: a }, x))) as HTMLSelectElement; s.value = value; return h('label', { class: 'pick' }, text, s); };
    return h('form', { id: 'printpanel', onsubmit: (e: Event) => { e.preventDefault(); print(); } },
      h('button', { type: 'button', class: 'link', id: 'printback', onclick: () => history.back() }, t('← Back to the map', '← ମାନଚିତ୍ରକୁ ଫେରନ୍ତୁ')), h('h2', {}, t('Print to scale', 'ସ୍କେଲରେ ପ୍ରିଣ୍ଟ')),
      h('fieldset', {}, h('legend', {}, t('Scale', 'ସ୍କେଲ')), inch(16), inch(32)),
      h('fieldset', {}, h('legend', {}, t('This plot', 'ଏହି ପ୍ଲଟ')), tick('mine', t('Khata, kisam and area', 'ଖତିୟାନ, କିସମ ଓ ରକବା')), tick('mineTenants', t('Tenants', 'ରୟତ')), tick('sides', t('Side lengths', 'ପାର୍ଶ୍ୱ ଲମ୍ବ'))),
      h('fieldset', {}, h('legend', {}, t('Boundary plots', 'ଚଉହଦି ପ୍ଲଟ')), tick('others', t('Khata, kisam and area', 'ଖତିୟାନ, କିସମ ଓ ରକବା')), tick('othersTenants', t('Tenants', 'ରୟତ'))),
      h('fieldset', {}, pick('p-near', t('Other plots on the map', 'ମାନଚିତ୍ରରେ ଅନ୍ୟ ପ୍ଲଟ'), String(choice.near), [['0', t('None', 'ନାହିଁ')], ['20', t('A few nearby', 'କିଛି ପାଖ ପ୍ଲଟ')], ['60', t('More', 'ଅଧିକ')]], x => { choice.near = +x; }), pick('p-paper', t('Paper', 'କାଗଜ'), choice.paper, [['A4', 'A4'], ['A3', 'A3']], x => { choice.paper = x as 'A4' | 'A3'; })),
      h('div', { id: 'printstatus' }), h('button', { type: 'submit', class: 'main', id: 'printgo' }),
      h('p', { class: 'hint' }, t('In the print window choose 100% or "Actual size", not "Fit to page". The check line on the paper must measure 50 mm.', 'ପ୍ରିଣ୍ଟ ୱିଣ୍ଡୋରେ 100% ବା "Actual size" ବାଛନ୍ତୁ, "Fit to page" ନୁହେଁ। କାଗଜରେ ଯାଞ୍ଚ ରେଖା 50 mm ହେବା ଦରକାର।')));
  }

  const view = h('section', { id: 'printview', lang }, panel(), h('div', { id: 'printsheets' }));
  document.body.append(view); document.body.classList.add('printing'); document.title = `Plot ${plotNo.replace(/\//g, '-')} ${latinHint(v.villageName ?? '')}`; scrollTo(0, 0); $('printback').focus({ preventScroll: true });
  const close = () => { if (life.signal.aborted) return; life.abort(); removeEventListener('popstate', close); removeEventListener('resize', shrink); view.remove(); pageStyle?.remove(); document.body.classList.remove('printing'); document.title = title; onClose(); };
  history.pushState(null, '', location.href); addEventListener('popstate', close); addEventListener('resize', shrink);
  draw(); void document.fonts?.ready.then(draw);
  void readEdge().then(readDetails);
  return close;
}
