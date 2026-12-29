// Public Land Search. Everything is read from Bhulekh and 4K GEO by the visitor's own browser and kept in memory only.
import { cachedOwners, cachedPlots, fetchRoR, khatasOf, loadVillageOwners, loadVillagePlots, relationLabel, tahasilsOf, totalArea, villagesOf,
  type Holder, type Progress, type RoRRecord, type VillageRef } from './lib/bhulekhIndex';
import { districts } from './lib/bhulekhLocations.js';
import { normalizeNumber } from './lib/bhulekhRor.js';
import { hasOdia, latinHint, matchScore } from './lib/odiaMatch';
import { bhulekhCodes, cleanVillageName, villageSheet, type PlotFeature } from './lib/orsac';
import { parseRecordedTenants } from './lib/recordedTenants';
import { circleName, findVillages, loadIndex, sameName, villagesInfo, type Village } from './find';
import { $, h } from './dom';
import { openPrint } from './print';
import { createMap, type MapStatus } from './map';

type Tab = 'owner' | 'khata' | 'plot' | 'map';
const TABS: Tab[] = ['khata', 'plot', 'owner', 'map'];
const DISTRICT: Record<string, string> = { 1: 'Balasore', 2: 'Balangir', 3: 'Cuttack', 4: 'Dhenkanal', 5: 'Ganjam', 6: 'Kalahandi', 7: 'Kendujhar', 8: 'Koraput', 9: 'Mayurbhanj', 10: 'Kandhamal', 11: 'Puri', 12: 'Sambalpur', 13: 'Sundargarh', 14: 'Angul', 15: 'Bargarh', 16: 'Bhadrak', 17: 'Jagatsinghpur', 18: 'Jajpur', 19: 'Kendrapara', 20: 'Khordha', 21: 'Nuapada', 22: 'Nayagarh', 23: 'Subarnapur', 24: 'Gajapati', 25: 'Malkangiri', 26: 'Nabarangpur', 27: 'Rayagada', 28: 'Boudh', 29: 'Deogarh', 30: 'Jharsuguda' };

let lang: 'en' | 'or' = 'en', tab: Tab = 'khata';
const t = (en: string, or: string) => lang === 'or' ? or : en;
const place = { d: '', t: '', v: '' };
const typed: Record<Tab, string> = { owner: '', khata: '', plot: '', map: '' };
let tahasils: [string, string][] = [], villages: [string, string][] = [], khatas: string[] = [];
let info = new Map<string, Village>(), refreshVillages = () => {};   // RI circle and GP of the chosen tahasil's villages
let expected: Village | null = null;   // chosen in "Find a village", still to be confirmed against Bhulekh's list
let placeError = '', message: [string, string, boolean?] | null = null;   // [en, or, is a problem]
let progress: (Progress & { kind: 'owner' | 'plot' }) | null = null;
let card: { record?: RoRRecord; khata: string; plot?: string; error?: string; village: VillageRef } | null = null;
let plotHits: { plot: string; khatas: string[]; failed: number } | null = null;
let detail: { items?: { khata: string; record: RoRRecord }[]; error?: [string, string] } | null = null, detailCall = new AbortController();   // khata, owners and kisam of the plot chosen on the map
const records = new Map<string, RoRRecord>();
let picked: PlotFeature | null = null, mapNote: [string, string] | null = null;
let life = new AbortController(), cardCall = new AbortController(), placeCall = new AbortController();
let map: ReturnType<typeof createMap> | null = null, mapStatus: MapStatus = '', sheet: PlotFeature[] = [], sheetFor = '', street = false;

const isAbort = (e: unknown) => (e as Error)?.name === 'AbortError';
const clean = (v: string) => normalizeNumber(v).replace(/\s+/g, '');
const valid = (v: string) => /^\d+(?:\/\d+)*$/.test(v);
const label = (name: string) => lang === 'en' ? `${name} (${latinHint(name)})` : name;
const current = (): VillageRef | null => place.v ? { district: place.d, tahasil: place.t, village: place.v, villageName: villages.find(v => v[0] === place.v)?.[1] } : null;
const same = (v: VillageRef) => v.district === place.d && v.tahasil === place.t && v.village === place.v;
const reason = (e: unknown): [string, string, boolean] => (e as Error)?.name === 'TimeoutError' || e instanceof TypeError
  ? ['Bhulekh did not answer. Please try again in a few minutes.', 'ଭୂଲେଖ ଉତ୍ତର ଦେଲା ନାହିଁ। କିଛି ସମୟ ପରେ ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ।', true]
  : ['Bhulekh could not be read. Please try again in a few minutes.', 'ଭୂଲେଖ ପଢ଼ିହେଲା ନାହିଁ। କିଛି ସମୟ ପରେ ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ।', true];

// ---------- District, tahasil, village ----------
async function setPlace(d: string, th = '', v = '', plot = '') {
  placeCall.abort(); placeCall = new AbortController(); const { signal } = placeCall;
  life.abort(); life = new AbortController(); cardCall.abort(); detailCall.abort(); detail = null;
  const moved = d !== place.d || th !== place.t;
  if (d !== place.d) { tahasils = []; villages = []; } else if (th !== place.t) villages = [];
  if (expected && (expected.d !== d || expected.t !== th || expected.v !== v)) expected = null;
  Object.assign(place, { d, t: th, v });
  if (moved) void loadInfo();
  khatas = []; card = null; khataPrint = null; plotHits = null; message = null; progress = null; picked = null; mapNote = null; placeError = ''; sheet = []; sheetFor = '';
  map?.highlight([]); map?.setSheet([]);
  drawPlace(); draw();
  try {
    if (d && !tahasils.length) { const list = await tahasilsOf(d, signal); if (signal.aborted) return; tahasils = list; drawPlace(); }
    if (th && !villages.length) { const list = await villagesOf(d, th, signal); if (signal.aborted) return; villages = list; }
    const found = villages.find(x => x[0] === v);
    if (th && v && !found) place.v = '';
    if (expected && th) {
      if (!found || !sameName(found[1], expected.name)) { place.v = ''; message = [`Bhulekh's list does not clearly show ${expected.name}. Please choose the village from the Village box.`, `ଭୂଲେଖ ତାଲିକାରେ ${expected.name} ସ୍ପଷ୍ଟ ମିଳିଲା ନାହିଁ। ଦୟାକରି ଗ୍ରାମ ବାକ୍ସରୁ ବାଛନ୍ତୁ।`, true]; }
      expected = null;
    }
  } catch (e) { if (signal.aborted) return; placeError = t(...(reason(e).slice(0, 2) as [string, string])); }
  drawPlace(); draw();
  if (place.v && tab === 'khata') void loadKhatas();
  if (tab === 'map') void openMap(plot);
}

function drawPlace() {
  const pick = (id: string, name: string, list: [string, string][], value: string, wait: boolean, show: (x: [string, string]) => string, on: (v: string) => void) =>
    h('label', { for: id }, name, (() => {
      const s = h('select', { id, disabled: !list.length, onchange: (e: Event) => on((e.target as HTMLSelectElement).value) },
        h('option', { value: '' }, wait ? t('Loading…', 'ଆସୁଛି…') : t('Choose', 'ବାଛନ୍ତୁ')), ...list.map(x => h('option', { value: x[0] }, show(x)))) as HTMLSelectElement;
      s.value = value; return s;
    })());
  const ds = [...districts as [string, string][]].sort((a, b) => lang === 'en' ? DISTRICT[a[0]].localeCompare(DISTRICT[b[0]]) : 0);
  const focus = document.activeElement?.id;
  $('place').replaceChildren(
    pick('d', t('District', 'ଜିଲ୍ଲା'), ds, place.d, false, x => lang === 'en' ? `${DISTRICT[x[0]]} (${x[1]})` : x[1], v => void setPlace(v)),
    pick('t', t('Tahasil', 'ତହସିଲ'), tahasils, place.t, !!place.d && !tahasils.length && !placeError, x => label(x[1]), v => void setPlace(place.d, v)),
    villagePicker(),
    placeError && h('p', { class: 'warn wide', role: 'status' }, placeError, ' ', h('button', { type: 'button', class: 'link', onclick: () => void setPlace(place.d, place.t, place.v) }, t('Try again', 'ପୁଣି ଚେଷ୍ଟା'))) || '');
  if (focus && ['d', 't', 'v'].includes(focus)) $(focus)?.focus();
  $('place').querySelectorAll('label').forEach(l => l.setAttribute('lang', lang));
  drawWhere();
}

type Row = { main: string; sub?: string; pick: () => void };
/** A text box with a list below it. rows(q) gives the choices for what is typed, and an optional last line. */
function combo(o: { id: string; label: string; listLabel: string; value: () => string; placeholder: string; disabled?: boolean; rows: (q: string) => { rows: Row[]; note?: string }; onInput?: () => void }) {
  const input = h('input', { id: o.id, type: 'text', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': `${o.id}list`, 'aria-autocomplete': 'list', autocomplete: 'off', disabled: !!o.disabled, placeholder: o.placeholder }) as HTMLInputElement;
  input.value = o.value();
  const list = h('ul', { id: `${o.id}list`, class: 'options', role: 'listbox', 'aria-label': o.listLabel, hidden: true });
  let found: Row[] = [], at = -1, last = '';
  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
  const choose = (r: Row) => { close(); input.value = o.value(); r.pick(); };
  const mark = () => { [...list.children].forEach((c, i) => { if (found[i]) c.setAttribute('aria-selected', String(i === at)); }); const c = found[at] && list.children[at]; if (c) { input.setAttribute('aria-activedescendant', c.id); c.scrollIntoView({ block: 'nearest' }); } };
  const open = (q: string) => {
    last = q; const r = o.rows(q); found = r.rows; at = q && found.length ? 0 : -1;
    if (!found.length && !r.note) { close(); return; }
    list.replaceChildren(...found.map((x, i) => h('li', { id: `${o.id}o${i}`, role: 'option', onmousedown: (e: Event) => { e.preventDefault(); input.blur(); choose(x); } }, x.main, x.sub && h('small', {}, x.sub))), ...(r.note ? [h('li', { class: 'none', role: 'presentation' }, r.note)] : []));
    list.hidden = false; input.setAttribute('aria-expanded', 'true'); mark();
  };
  input.addEventListener('focus', () => { input.select(); o.onInput?.(); });   // opens on click, typing or arrow keys, not when the page itself puts the cursor back
  input.addEventListener('click', () => { if (list.hidden) open(''); });
  input.addEventListener('input', () => { o.onInput?.(); open(input.value.trim()); });
  input.addEventListener('blur', () => { close(); input.value = o.value(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (list.hidden) open(''); at = Math.max(0, Math.min(found.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1))); mark(); }
    else if (e.key === 'Enter' && !list.hidden && found[at]) { e.preventDefault(); choose(found[at]); } else if (e.key === 'Escape') close();
  });
  return { el: h('div', { class: 'combo' }, h('label', { for: o.id }, o.label), input, list), refresh: () => { if (!list.hidden) open(last); } };
}

/** "RI Chimila · GP Jamudalaka" */
const hint = (v?: Village) => v ? [v.circle && `${t('RI', 'ଆର୍.ଆଇ.')} ${circleName(v, lang === 'or')}`, v.gp && `${t('GP', 'ଗ୍ରାମ ପଞ୍ଚାୟତ')} ${v.gp}`].filter(Boolean).join(' · ') : '';
const codeText = (code: string) => `${t('Bhulekh village code', 'ଭୂଲେଖ ଗ୍ରାମ କୋଡ୍')} ${code}`;
/** Hint for a village of the chosen tahasil. Nothing when the saved list has another name for that code. */
const hintFor = (v: [string, string]) => { const i = info.get(v[0]); return i && sameName(v[1], i.name) ? hint(i) : ''; };

/** A box where a village can be typed (English or Odia) or chosen from the list. */
function villagePicker() {
  const wait = !!place.t && !villages.length && !placeError;
  const c = combo({ id: 'v', label: t('Village', 'ଗ୍ରାମ'), listLabel: t('Villages', 'ଗ୍ରାମ'), disabled: !villages.length, placeholder: wait ? t('Loading…', 'ଆସୁଛି…') : t('Type or choose', 'ଲେଖନ୍ତୁ ବା ବାଛନ୍ତୁ'),
    value: () => { const n = villages.find(v => v[0] === place.v); return n ? label(n[1]) : ''; },
    rows: q => {
      const found = q ? villages.map(v => ({ v, s: matchScore(q, v[1]) })).filter(x => x.s).sort((a, b) => b.s - a.s).map(x => x.v) : villages;
      const twice = repeated(villages.map(v => v[1] + hintFor(v)));
      return { rows: found.map(v => { const s = hintFor(v); return { main: label(v[1]), sub: twice.has(v[1] + s) ? [s, codeText(v[0])].filter(Boolean).join(' · ') : s, pick: () => void setPlace(place.d, place.t, v[0]) }; }),
        note: found.length ? '' : t('No village with this name', 'ଏହି ନାମର ଗ୍ରାମ ନାହିଁ') };
    } });
  refreshVillages = c.refresh; return c.el;
}
/** Values that occur more than once. */
const repeated = (list: string[]) => { const once = new Set<string>(), twice = new Set<string>(); list.forEach(x => (once.has(x) ? twice : once).add(x)); return twice; };

/** Reads RI circle and GP names of the chosen tahasil. The page works without them. */
async function loadInfo() {
  const { d, t: th } = place; info = new Map(); if (!d || !th) return;
  try { const list = await villagesInfo(d); if (place.d !== d || place.t !== th) return; info = new Map(list.filter(v => v.t === th).map(v => [v.v, v])); refreshVillages(); drawWhere(); } catch { /* names only */ }
}

/** One line that says which village is open. */
function drawWhere() {
  const v = villages.find(x => x[0] === place.v), s = v && hintFor(v), en = v && info.get(v[0]);
  $('where').lang = lang;
  $('where').replaceChildren(...(v ? [h('b', {}, label(v[1])), s ? ` · ${s}` : '', s && lang === 'en' && en && en.name !== latinHint(v[1]) ? ` · ${t('also written', '')} ${en.name}` : ''] : []));
}

/** Search of a village by name in all Odisha. Fills the three boxes below it. */
function drawFind() {
  let entries: Awaited<ReturnType<typeof loadIndex>> | null = null, failed = false, busy = false;
  const load = () => {
    if (entries || busy) return; busy = true; failed = false;
    loadIndex(DISTRICT).then(e => { entries = e; }, () => { failed = true; }).finally(() => { busy = false; c.refresh(); });
  };
  const c = combo({ id: 'find', label: t('Find a village', 'ଗ୍ରାମ ଖୋଜନ୍ତୁ'), listLabel: t('Villages found', 'ମିଳିଥିବା ଗ୍ରାମ'), placeholder: t('Village name, e.g. mangalpur champua', 'ଗ୍ରାମର ନାମ, ଯେପରି ମଙ୍ଗଳପୁର ଚମ୍ପୁଆ'), value: () => '', onInput: load,
    rows: q => {
      if (q.length < 2) return { rows: [] };
      if (failed) return { rows: [], note: t('The village list did not load. Choose the district, tahasil and village below.', 'ଗ୍ରାମ ତାଲିକା ଆସିଲା ନାହିଁ। ତଳେ ଜିଲ୍ଲା, ତହସିଲ ଓ ଗ୍ରାମ ବାଛନ୍ତୁ।') };
      if (!entries) return { rows: [], note: t('Loading the village list…', 'ଗ୍ରାମ ତାଲିକା ଆସୁଛି…') };
      const all = findVillages(entries, q), top = all.slice(0, 30), more = all.length - top.length;
      const text = (v: Village) => `${lang === 'or' ? v.tahasil[1] : v.tahasil[0]}, ${lang === 'or' ? (districts as [string, string][]).find(x => x[0] === v.d)?.[1] : DISTRICT[v.d]} · ${hint(v)}`;
      const twice = repeated(top.map(v => v.name + text(v)));
      return { rows: top.map(v => ({ main: v.name, sub: text(v) + (twice.has(v.name + text(v)) ? ` · ${codeText(v.v)}` : ''), pick: () => { expected = v; void setPlace(v.d, v.t, v.v); } })),
        note: !all.length ? t('No village found. Try another spelling, or choose below.', 'ଗ୍ରାମ ମିଳିଲା ନାହିଁ। ଅନ୍ୟ ବନାନ ଲେଖନ୍ତୁ, କିମ୍ବା ତଳେ ବାଛନ୍ତୁ।') : more ? t(`${more} more. Add the tahasil name after the village name.`, `ଆଉ ${more}ଟି ଅଛି। ଗ୍ରାମ ନାମ ପରେ ତହସିଲର ନାମ ଲେଖନ୍ତୁ।`) : '' };
    } });
  c.el.lang = lang; $('find-box').replaceChildren(c.el);
}

// ---------- Reading Bhulekh ----------
async function loadList(kind: 'owner' | 'plot', retry = false) {
  const v = current(); if (!v) return false;
  life.abort(); life = new AbortController(); const { signal } = life;
  message = null; progress = { kind, done: 0, total: 0, failed: 0 }; draw();
  const step = (p: Progress) => { if (!signal.aborted) { progress = { ...p, kind }; drawProgress(); } };
  try {
    if (kind === 'owner') await loadVillageOwners(v, signal, step, retry); else await loadVillagePlots(v, signal, step);
    return !signal.aborted;
  } catch (e) {
    if (same(v) && life.signal === signal) message = isAbort(e) ? ['Stopped.', 'ବନ୍ଦ କରାଗଲା।'] : reason(e);
    return false;
  } finally { if (life.signal === signal) { progress = null; draw(); } }
}

async function searchOwner() {
  if (typed.owner.trim().length < 2) { message = ['Type at least two letters of the name.', 'ନାମର ଅତି କମରେ ଦୁଇଟି ଅକ୍ଷର ଲେଖନ୍ତୁ।', true]; draw(); return; }
  message = null; const v = current(); if (!v) return;
  if (!cachedOwners(v)) await loadList('owner'); else draw();
}

async function searchPlot() {
  const v = current(), plot = clean(typed.plot); if (!v) return;
  if (!valid(plot)) { message = ['Enter a plot number such as 125 or 125/2.', '୧୨୫ ବା ୧୨୫/୨ ପରି ପ୍ଲଟ ନମ୍ବର ଦିଅନ୍ତୁ।', true]; draw(); return; }
  message = null; plotHits = null; card = null;
  if (!cachedPlots(v) && !await loadList('plot')) return;
  const list = cachedPlots(v); if (!list || !same(v)) return;
  plotHits = { plot, khatas: list.plots.get(plot) ?? [], failed: list.failed.length }; draw();
  if (plotHits.khatas.length === 1) void openKhata(plotHits.khatas[0], plot);
}

async function loadKhatas() {
  const v = current(); if (!v || khatas.length) return;
  try { const list = await khatasOf(v, life.signal); if (same(v)) { khatas = list; if (tab === 'khata') draw(); } } catch { /* the number can still be typed */ }
}

async function openKhata(number: string, plot?: string) {
  const v = current(), khata = clean(number); if (!v) return;
  if (!valid(khata)) { message = ['Enter a khata number such as 101 or 37/2.', '୧୦୧ ବା ୩୭/୨ ପରି ଖତିୟାନ ନମ୍ବର ଦିଅନ୍ତୁ।', true]; draw(); return; }
  cardCall.abort(); cardCall = new AbortController(); const { signal } = cardCall;
  message = null; card = { khata, plot, village: v }; draw();
  if (matchMedia('(max-width:760px)').matches) $('card').scrollIntoView({ behavior: 'smooth', block: 'start' });
  try { const record = await fetchRoR(v, khata, signal, true); if (!signal.aborted) card = { khata, plot, village: v, record }; }
  catch (e) { if (signal.aborted) return; card = { khata, plot, village: v, error: t(...(reason(e).slice(0, 2) as [string, string])) }; }
  if (!signal.aborted) draw();
}

// ---------- Plot map ----------
async function openMap(plot?: string) {
  if (!map) map = createMap($('map'), f => { picked = f; mapNote = null; map?.highlight(f ? [f] : []); card = null; detail = null; draw(); void plotDetails(); }, s => { mapStatus = s; drawMapStatus(); });
  map.resize();
  const v = current();
  if (!v) { if (place.d) map.showTahasil(place.d, place.t || '1'); return; }
  const key = `${v.district}/${v.tahasil}/${v.village}`;
  if (sheetFor !== key) {
    mapNote = ['Loading the village map…', 'ଗ୍ରାମ ନକ୍ସା ଆସୁଛି…']; draw();
    try {
      const features = await villageSheet(v.district, v.tahasil, v.village, placeCall.signal); if (!same(v)) return;
      sheet = features; sheetFor = key; mapNote = features.length ? null : ['This village is not in the 4K GEO map yet.', 'ଏହି ଗ୍ରାମ 4K GEO ମାନଚିତ୍ରରେ ନାହିଁ।'];
      if (plot) map.highlight(sheet.filter(f => f.properties.revenue_plot === plot)); map.setSheet(sheet);
      if (!features.length) map.showTahasil(v.district, v.tahasil);
    } catch (e) { if (!same(v)) return; mapNote = isAbort(e) ? null : ['The village map could not be loaded. Please try again.', 'ଗ୍ରାମ ନକ୍ସା ଆସିଲା ନାହିଁ। ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ।']; draw(); return; }
  }
  if (plot && sheet.length) {
    const hits = sheet.filter(f => f.properties.revenue_plot === plot);
    picked = hits[0] ?? null; detail = null; map.highlight(hits);
    if (!hits.length) mapNote = [`Plot ${plot} is not on this village map.`, `ପ୍ଲଟ ${plot} ଏହି ଗ୍ରାମ ନକ୍ସାରେ ନାହିଁ।`];
  }
  draw(); if (!detail) void plotDetails();
}

/** True when the chosen plot belongs to the village selected above. */
function pickedHere() {
  const c = bhulekhCodes(picked?.properties.revenue_village_code);
  return !!c && !!place.v && c.district === String(+place.d) && c.tahasil === String(+place.t) && c.village === String(+place.v);
}

/** Reads khata, owners and kisam of the plot chosen on the map. */
async function plotDetails() {
  detailCall.abort(); detailCall = new AbortController(); const { signal } = detailCall;
  const v = current(), plot = picked?.properties.revenue_plot; if (!v || !plot || !pickedHere()) return;
  detail = {}; draw();
  if (!cachedPlots(v)) {
    // Came from an open khata that has this plot: no need to read the whole village first
    if (card?.record && same(card.village) && card.record.rows.some(x => x.plot === plot)) { detail = { items: [{ khata: card.khata, record: card.record }] }; card = null; draw(); return; }
    if (progress?.kind === 'plot') return;   // the running load shows whichever plot is chosen when it ends
    if (!await loadList('plot')) { if (same(v) && tab === 'map' && !cachedPlots(v)) { detail = { error: ['Khata and owners were not read.', 'ଖତିୟାନ ଓ ମାଲିକ ପଢ଼ାଗଲା ନାହିଁ।'] }; draw(); } return; }
    if (same(v) && tab === 'map') void plotDetails(); return;
  }
  const list = cachedPlots(v)!, khatas = list.plots.get(plot) ?? [], n = list.failed.length;
  if (!khatas.length) {
    detail = { error: n ? [`Plot ${plot} was not found, but ${n} khata${n > 1 ? 's' : ''} could not be read.`, `ପ୍ଲଟ ${plot} ମିଳିଲା ନାହିଁ; ${n}ଟି ଖତିୟାନ ପଢ଼ିହେଲା ନାହିଁ।`] : ['Bhulekh has no khata with this plot number.', 'ଭୂଲେଖରେ ଏହି ପ୍ଲଟ ନମ୍ବର ଥିବା ଖତିୟାନ ନାହିଁ।'] };
    draw(); return;
  }
  try {
    const items: { khata: string; record: RoRRecord }[] = [];
    for (const khata of khatas.slice(0, 4)) {
      const key = `${v.district}/${v.tahasil}/${v.village}/${khata}`, record = records.get(key) ?? await fetchRoR(v, khata, signal, true);
      if (record.complete) records.set(key, record); items.push({ khata, record });
    }
    if (!signal.aborted) { detail = { items }; draw(); }
  } catch (e) { if (!signal.aborted) { const [en, or] = reason(e); detail = { error: [en, or] }; draw(); } }
}

const goTab = (next: Tab, plot?: string) => {
  if (next !== tab) { life.abort(); life = new AbortController(); progress = null; message = null; plotHits = null; detailCall.abort(); if (!detail?.items) detail = null; if (next !== 'map' || !plot) card = null; }
  tab = next; if (plot) typed.map = plot; draw();
  if (tab === 'khata') void loadKhatas(); if (tab === 'map') { void openMap(plot); if (plot) $('map').scrollIntoView({ block: 'nearest' }); }
};

// ---------- Drawing ----------
const person = (p: Holder) => h('span', {}, h('b', { lang: 'or' }, p.name), lang === 'en' && ` (${latinHint(p.name)})`, p.relative && h('span', {}, ` · ${relationLabel(p, lang)} `, h('span', { lang: 'or' }, p.relative.name)));
const button = (text: string, on: () => void, cls = 'main', off = false) => h('button', { type: 'button', class: cls, disabled: off, onclick: on }, text);

function drawProgress() {
  const p = progress; if (!p) { $('progress').replaceChildren(); return; }
  const what = p.kind === 'owner' ? t('Reading khatas from Bhulekh', 'ଭୂଲେଖରୁ ଖତିୟାନ ପଢ଼ୁଛି') : t('Reading plot lists from Bhulekh', 'ଭୂଲେଖରୁ ପ୍ଲଟ ତାଲିକା ପଢ଼ୁଛି');
  $('progress').replaceChildren(h('div', { class: 'busy' }, h('span', { role: 'status' }, p.total ? t(`${what}: ${p.done} of ${p.total}`, `${what}: ${p.total} ରୁ ${p.done}`) : `${what}…`), button(t('Stop', 'ବନ୍ଦ'), () => life.abort(), 'small'), h('progress', { max: p.total || 1, value: p.done, 'aria-label': what })));
}

function form() {
  const v = current();
  if (tab === 'map') {
    return h('div', { class: 'line' },
      v && h('label', { for: 'q' }, t('Plot number', 'ପ୍ଲଟ ନମ୍ବର'), h('input', { id: 'q', inputmode: 'numeric', autocomplete: 'off', value: typed.map })),
      v && h('button', { type: 'submit', class: 'main', disabled: !sheet.length }, t('Show plot', 'ପ୍ଲଟ ଦେଖାନ୍ତୁ')),
      button(t('Use my location', 'ମୋ ଅବସ୍ଥାନ'), () => map?.locate(), 'small'),
      button(street ? t('Satellite', 'ଉପଗ୍ରହ ଚିତ୍ର') : t('Street map', 'ରାସ୍ତା ମାନଚିତ୍ର'), () => { street = !!map?.toggleBase(); draw(); }, 'small'));
  }
  const text = { owner: t('Owner name, in English or Odia', 'ମାଲିକଙ୍କ ନାମ (ଓଡ଼ିଆ ବା ଇଂରାଜୀ)'), khata: t('Khata number', 'ଖତିୟାନ ନମ୍ବର'), plot: t('Plot number', 'ପ୍ଲଟ ନମ୍ବର') }[tab];
  const box = h('input', { id: 'q', autocomplete: 'off', value: typed[tab], inputmode: tab === 'owner' ? 'text' : 'numeric', list: tab === 'khata' ? 'khatas' : null, maxlength: 80, placeholder: { owner: t('e.g. Rama Behera or ରାମ ବେହେରା', 'ଯେପରି ରାମ ବେହେରା ବା Rama Behera'), khata: '101', plot: '125' }[tab] });
  const loaded = v && (tab === 'owner' ? cachedOwners(v) : tab === 'plot' ? cachedPlots(v) : true);
  return h('div', {},
    h('div', { class: 'line' }, h('label', { for: 'q', class: 'grow' }, text, box), h('button', { type: 'submit', class: 'main', disabled: !v || !!progress }, t('Search', 'ଖୋଜନ୍ତୁ'))),
    tab === 'khata' && h('datalist', { id: 'khatas' }, ...khatas.map(k => h('option', { value: k }))),
    !v ? h('p', { class: 'hint' }, t('First find a village, or choose the district, tahasil and village above.', 'ପ୍ରଥମେ ଗ୍ରାମ ଖୋଜନ୍ତୁ, କିମ୍ବା ଉପରେ ଜିଲ୍ଲା, ତହସିଲ ଓ ଗ୍ରାମ ବାଛନ୍ତୁ।'))
      : tab === 'khata' ? khatas.length > 0 && h('p', { class: 'hint' }, t(`${khatas.length} khatas in this village.`, `ଏହି ଗ୍ରାମରେ ${khatas.length}ଟି ଖତିୟାନ ଅଛି।`))
      : !loaded && !progress && h('p', { class: 'hint' }, t('The first search in a village reads all its khatas from Bhulekh. It takes about half a minute, longer in big villages. After that, searches in that village are instant.', 'ଗୋଟିଏ ଗ୍ରାମରେ ପ୍ରଥମ ଥର ଖୋଜିଲେ ତାହାର ସମସ୍ତ ଖତିୟାନ ଭୂଲେଖରୁ ପଢ଼ାଯାଏ। ପ୍ରାୟ ଅଧ ମିନିଟ ଲାଗେ, ବଡ଼ ଗ୍ରାମରେ ଅଧିକ। ତାପରେ ସେହି ଗ୍ରାମରେ ତୁରନ୍ତ ଖୋଜିହେବ।')));
}

function ownerResults(v: VillageRef) {
  const entry = cachedOwners(v), q = typed.owner.trim(); if (!entry || q.length < 2) return null;
  const hits: { khata: string; holder: Holder; score: number }[] = [];
  for (const { khata, holders } of entry.owners) for (const holder of holders) {
    const score = Math.max(matchScore(q, holder.name) * 1.2, holder.relative ? matchScore(q, `${holder.name} ${holder.relative.name}`) : 0);
    if (score > 0) hits.push({ khata, holder, score });
  }
  hits.sort((a, b) => b.score - a.score || a.khata.localeCompare(b.khata, 'en', { numeric: true }));
  const n = hits.length;
  return h('div', {},
    h('p', { class: 'count', role: 'status' }, n ? h('b', {}, n === 1 ? t('1 match', '୧ଟି ମିଳିଲା') : t(`${n} matches`, `${n}ଟି ମିଳିଲା`)) : entry.failed.length ? t('No owner with this name in the khatas that could be read.', 'ପଢ଼ିହୋଇଥିବା ଖତିୟାନରେ ଏହି ନାମ ମିଳିଲା ନାହିଁ।') : t('No owner with this name in this village. Try a shorter or different spelling.', 'ଏହି ଗ୍ରାମରେ ଏହି ନାମ ମିଳିଲା ନାହିଁ। ଛୋଟ ବା ଅନ୍ୟ ବନାନରେ ଚେଷ୍ଟା କରନ୍ତୁ।'),
      n > 80 && t('. Showing the best 80. Add the father\'s name to narrow the list.', '। ଶ୍ରେଷ୍ଠ ୮୦ଟି ଦେଖାଯାଉଛି। ପିତାଙ୍କ ନାମ ଯୋଡ଼ନ୍ତୁ।')),
    n > 0 && h('ul', { class: 'list' }, ...hits.slice(0, 80).map(x => h('li', { class: card?.khata === x.khata ? 'on' : null }, h('span', {}, person(x.holder), h('br'), `${t('Khata', 'ଖତିୟାନ')} ${x.khata}`), button(t('Open', 'ଖୋଲନ୍ତୁ'), () => void openKhata(x.khata), 'link')))),
    n > 0 && !hasOdia(q) && h('p', { class: 'hint' }, t('English names are matched by sound, so check the Odia name.', 'ଇଂରାଜୀ ନାମ ଉଚ୍ଚାରଣ ଅନୁସାରେ ମିଳାଯାଏ; ଓଡ଼ିଆ ନାମ ଯାଞ୍ଚ କରନ୍ତୁ।')),
    entry.failed.length > 0 && h('p', { class: 'warn' }, t(`${entry.failed.length} khata${entry.failed.length > 1 ? 's' : ''} could not be read, so the list may be incomplete. `, `${entry.failed.length}ଟି ଖତିୟାନ ପଢ଼ିହେଲା ନାହିଁ, ତାଲିକା ଅସମ୍ପୂର୍ଣ୍ଣ ହୋଇପାରେ। `), button(t('Read them again', 'ପୁଣି ପଢ଼ନ୍ତୁ'), () => void loadList('owner', true), 'link', !!progress)));
}

function plotResults() {
  if (!plotHits) return null; const { plot, khatas: list, failed } = plotHits;
  return h('div', {},
    !list.length ? h('p', { role: 'status' }, failed ? t(`Plot ${plot} was not found in the khatas that could be read.`, `ପଢ଼ିହୋଇଥିବା ଖତିୟାନରେ ପ୍ଲଟ ${plot} ମିଳିଲା ନାହିଁ।`) : t(`Plot ${plot} was not found in this village's khatas.`, `ଏହି ଗ୍ରାମର ଖତିୟାନରେ ପ୍ଲଟ ${plot} ମିଳିଲା ନାହିଁ।`))
      : list.length > 1 && h('div', {}, h('p', { class: 'count' }, h('b', {}, t(`Plot ${plot} is in ${list.length} khatas`, `ପ୍ଲଟ ${plot} ${list.length}ଟି ଖତିୟାନରେ ଅଛି`))), h('ul', { class: 'list' }, ...list.map(k => h('li', { class: card?.khata === k ? 'on' : null }, `${t('Khata', 'ଖତିୟାନ')} ${k}`, button(t('Open', 'ଖୋଲନ୍ତୁ'), () => void openKhata(k, plot), 'link'))))),
    failed > 0 && h('p', { class: 'warn' }, t(`${failed} khata${failed > 1 ? 's' : ''} could not be read, so the result may be incomplete.`, `${failed}ଟି ଖତିୟାନ ପଢ଼ିହେଲା ନାହିଁ, ଫଳାଫଳ ଅସମ୍ପୂର୍ଣ୍ଣ ହୋଇପାରେ।`)));
}

function ownerList(r: RoRRecord, v: VillageRef) {
  const owners = parseRecordedTenants(r.recordedTenantsText ?? '', v.villageName ?? '');
  return owners.length ? h('ul', { class: 'owners' }, ...owners.map(o => h('li', {}, person(o)))) : h('p', { lang: 'or' }, r.recordedTenantsText || '—');
}

function pickedPlot() {
  const p = picked?.properties; if (!p) return null;
  const code = bhulekhCodes(p.revenue_village_code), here = pickedHere(), v = current(), plot = p.revenue_plot ?? '';
  return h('div', { class: 'box' },
    h('h2', {}, `${t('Plot', 'ପ୍ଲଟ')} ${plot || '—'} · `, here ? h('span', { lang: 'or' }, v?.villageName ?? '') : cleanVillageName(p.revenue_village_name)),
    h('p', {}, [p.grampanchayat_name && `GP ${p.grampanchayat_name}`, p.tehsil_name && `${p.tehsil_name} ${t('tahasil', 'ତହସିଲ')}`, p.district_name].filter(Boolean).join(' · ')),
    !here ? code && h('p', {}, button(t('Search in this village', 'ଏହି ଗ୍ରାମରେ ଖୋଜନ୍ତୁ'), () => void moveTo(code, plot), 'main'))
      : detail?.error ? h('p', { class: 'warn', role: 'status' }, t(...detail.error), ' ', button(t('Try again', 'ପୁଣି ଚେଷ୍ଟା'), () => void plotDetails(), 'link'))
        : detail?.items && v ? h('div', {}, ...detail.items.map(x => plotKhata(x, plot, v)))
          : detail && h('p', { role: 'status' }, progress ? t('Finding the khata of this plot. The first plot in a village takes about half a minute; after that it is quick.', 'ଏହି ପ୍ଲଟର ଖତିୟାନ ଖୋଜୁଛି। ଗ୍ରାମର ପ୍ରଥମ ପ୍ଲଟ ପାଇଁ ପ୍ରାୟ ଅଧ ମିନିଟ ଲାଗେ; ତାପରେ ଶୀଘ୍ର ହେବ।') : t('Reading the khata from Bhulekh…', 'ଭୂଲେଖରୁ ଖତିୟାନ ପଢ଼ୁଛି…')),
    here && (detail?.items || detail?.error) && plot && h('p', { class: 'toprint' }, button(t('Print to scale', 'ସ୍କେଲରେ ପ୍ରିଣ୍ଟ'), printPlot)));
}

/** Khata, kisam, area and owners of one plot, as in the RoR. */
function plotKhata({ khata, record: r }: { khata: string; record: RoRRecord }, plot: string, v: VillageRef) {
  const rows = r.rows.filter(x => x.plot === plot), fact = (name: string, value: string, or = false) => h('div', {}, h('dt', {}, name), h('dd', { lang: or ? 'or' : null }, value || '—'));
  return h('div', { class: 'khata' },
    h('dl', {}, fact(t('Khata', 'ଖତିୟାନ'), khata), rows[0] && fact(t('Kisam', 'କିସମ'), rows[0].kisam, true), rows[0] && fact(t('Area (acre)', 'ରକବା (ଏକର)'), rows[0].area), !!r.thana && fact(t('Thana', 'ଥାନା'), r.thana, true)),
    !rows.length && h('p', { class: 'warn' }, t('Kisam and area could not be read just now. Open the official RoR.', 'କିସମ ଓ ରକବା ବର୍ତ୍ତମାନ ପଢ଼ିହେଲା ନାହିଁ। ସରକାରୀ ଖତିୟାନ ଖୋଲନ୍ତୁ।')),
    rows.length > 1 && h('p', { class: 'warn' }, t('This plot number appears more than once in the khata. Check the official RoR.', 'ଏହି ପ୍ଲଟ ନମ୍ବର ଖତିୟାନରେ ଏକାଧିକ ଥର ଅଛି। ସରକାରୀ ଖତିୟାନ ଦେଖନ୍ତୁ।')),
    h('h3', {}, t('Recorded owners', 'ଖାତା ରୟତ')), ownerList(r, v),
    h('div', { class: 'line' }, r.rows.length > 0 && button(t(`All plots of this khata (${r.rows.length})`, `ଏହି ଖତିୟାନର ସମସ୍ତ ପ୍ଲଟ (${r.rows.length})`), () => void openKhata(khata, plot), 'small'), ...(r.rows.length > 0 ? khataPrinter(khata, r) : []),
      h('a', { href: r.source, target: '_blank', rel: 'noopener' }, t('Open official RoR on Bhulekh', 'ଭୂଲେଖରେ ସରକାରୀ ଖତିୟାନ ଖୋଲନ୍ତୁ'))));
}

/** Opens the scale print: the plot chosen on the map, or all plots of a khata. */
function openSheets(v: VillageRef, plots: PlotFeature[], khata?: { no: string; record: RoRRecord }) {
  const th = tahasils.find(x => x[0] === place.t)?.[1] ?? '', dist = (districts as [string, string][]).find(x => x[0] === place.d)?.[1] ?? '', scroll = scrollY;
  openPrint({ village: v, plots, khata, sheet, records, lang, place: lang === 'or' ? `ତହସିଲ ${th}, ଜିଲ୍ଲା ${dist}` : `${info.get(v.village)?.tahasil[0] ?? latinHint(th)} tahasil, ${DISTRICT[place.d]}`, hint: hintFor([v.village, v.villageName ?? '']) }, () => { map?.resize(); draw(); scrollTo(0, scroll); });
}
function printPlot() { const v = current(); if (v && picked && pickedHere()) openSheets(v, [picked]); }

let khataPrint: { khata: string; note?: [string, string] } | null = null;   // the village map is being loaded for this khata's print, or why it can't be printed
async function printKhata(khata: string, record: RoRRecord) {
  const v = current(); if (!v || (khataPrint && !khataPrint.note)) return;
  const key = `${v.district}/${v.tahasil}/${v.village}`, stop = (en: string, or: string) => { khataPrint = { khata, note: [en, or] }; draw(); };
  if (sheetFor !== key) {
    khataPrint = { khata }; draw();
    try { const list = await villageSheet(v.district, v.tahasil, v.village, placeCall.signal); if (!same(v)) return; sheet = list; sheetFor = key; map?.setSheet(list); }
    catch { if (same(v)) stop('The village map could not be loaded. Please try again.', 'ଗ୍ରାମ ନକ୍ସା ଆସିଲା ନାହିଁ। ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ।'); return; }
    if (!khataPrint) return;
  }
  const wanted = new Set(record.rows.map(x => x.plot)), plots = sheet.filter(f => wanted.has(f.properties.revenue_plot ?? ''));
  if (!plots.length) { stop('None of the plots of this khata are on the 4K GEO map.', 'ଏହି ଖତିୟାନର କୌଣସି ପ୍ଲଟ 4K GEO ମାନଚିତ୍ରରେ ନାହିଁ।'); return; }
  khataPrint = null; draw(); openSheets(v, plots, { no: khata, record });
}
/** The button for it, with its message. */
const khataPrinter = (khata: string, record: RoRRecord) => { const now = khataPrint?.khata === khata ? khataPrint : null;
  return [button(now && !now.note ? t('Loading the village map…', 'ଗ୍ରାମ ନକ୍ସା ଆସୁଛି…') : t('Print all plots of this khata', 'ଏହି ଖତିୟାନର ସମସ୍ତ ପ୍ଲଟ ପ୍ରିଣ୍ଟ'), () => void printKhata(khata, record), 'small', !!now && !now.note), now?.note && h('p', { class: 'warn', role: 'status' }, t(...now.note))]; };

async function moveTo(c: { district: string; tahasil: string; village: string }, plot: string) {
  typed.map = plot; await setPlace(c.district, c.tahasil, c.village, clean(plot));
  if (!place.v) { mapNote = ['This village was not found in Bhulekh\'s list. Please choose it above.', 'ଭୂଲେଖ ତାଲିକାରେ ଏହି ଗ୍ରାମ ମିଳିଲା ନାହିଁ। ଉପରେ ବାଛନ୍ତୁ।']; draw(); }
}

function khataCard() {
  if (!card) return null; const { record: r, khata, plot, village, error } = card;
  const head = h('h2', {}, `${t('Khata', 'ଖତିୟାନ')} ${khata}`);
  if (error) return h('div', { class: 'box' }, head, h('p', { class: 'warn', role: 'status' }, error), button(t('Try again', 'ପୁଣି ଚେଷ୍ଟା'), () => void openKhata(khata, plot), 'small'));
  if (!r) return h('div', { class: 'box' }, head, h('p', { role: 'status' }, t('Reading from Bhulekh… A large khata can take up to a minute.', 'ଭୂଲେଖରୁ ପଢ଼ୁଛି… ବଡ଼ ଖତିୟାନରେ ଏକ ମିନିଟ ଲାଗିପାରେ।')));
  const total = totalArea(r);
  return h('div', { class: 'box' }, head,
    h('p', {}, h('span', { lang: 'or' }, village.villageName ?? ''), r.thana && ` · ${t('Thana', 'ଥାନା')} ${r.thana}`),
    h('h3', {}, t('Recorded owners', 'ଖାତା ରୟତ')),
    ownerList(r, village),
    r.rows.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, t('Plot', 'ପ୍ଲଟ')), h('th', {}, t('Kisam', 'କିସମ')), h('th', {}, t('Area (acre)', 'ରକବା (ଏକର)')), h('th', {}))),
      h('tbody', {}, ...r.rows.map(x => h('tr', { class: x.plot === plot ? 'on' : null }, h('td', {}, x.plot), h('td', { lang: 'or' }, x.kisam || '—'), h('td', {}, x.area), h('td', {}, button(t('Show on map', 'ମାନଚିତ୍ରରେ'), () => goTab('map', x.plot), 'link')))),
        total && h('tr', { class: 'total' }, h('td', {}, t('Total', 'ମୋଟ')), h('td', {}), h('td', {}, total), h('td', {})))))
      : h('p', { class: 'warn' }, t('The plot rows could not be read just now. Open the official RoR.', 'ପ୍ଲଟ ବିବରଣୀ ବର୍ତ୍ତମାନ ପଢ଼ିହେଲା ନାହିଁ। ସରକାରୀ ଖତିୟାନ ଖୋଲନ୍ତୁ।')),
    r.rows.length > 0 && h('div', { class: 'line' }, ...khataPrinter(khata, r)),
    r.rows.length > 0 && !r.complete && h('p', { class: 'warn' }, t('Some plot rows could not be read. Check the official RoR.', 'କିଛି ପ୍ଲଟ ପଢ଼ିହେଲା ନାହିଁ। ସରକାରୀ ଖତିୟାନ ଦେଖନ୍ତୁ।')),
    h('p', {}, h('a', { href: r.source, target: '_blank', rel: 'noopener' }, t('Open official RoR on Bhulekh', 'ଭୂଲେଖରେ ସରକାରୀ ଖତିୟାନ ଖୋଲନ୍ତୁ'))));
}

function drawMapStatus() {
  const s: Record<MapStatus, string> = { '': t('Tap a plot to see its details.', 'ବିବରଣୀ ପାଇଁ ପ୍ଲଟ ଉପରେ ଟାପ୍ କରନ୍ତୁ।'), finding: t('Finding the plot here…', 'ଏଠାର ପ୍ଲଟ ଖୋଜୁଛି…'), none: t('No plot found at this point.', 'ଏଠାରେ ପ୍ଲଟ ମିଳିଲା ନାହିଁ।'),
    error: t('The map service did not answer. Please try again.', 'ମାନଚିତ୍ର ସେବା ଉତ୍ତର ଦେଲା ନାହିଁ। ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ।'), zoom: t('Zoom in closer to tap a plot.', 'ପ୍ଲଟ ବାଛିବାକୁ ଆହୁରି ଜୁମ୍ କରନ୍ତୁ।'), locating: t('Finding your location…', 'ଆପଣଙ୍କ ଅବସ୍ଥାନ ଖୋଜୁଛି…'), nolocation: t('Your location is not available. Allow location access and try again.', 'ଅବସ୍ଥାନ ମିଳିଲା ନାହିଁ। ଅନୁମତି ଦେଇ ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ।') };
  $('mapstatus').textContent = mapNote ? t(...mapNote) : s[mapStatus];
}

function draw() {
  const active = document.activeElement as HTMLInputElement | null, inQ = active?.id === 'q', caret = inQ ? active?.selectionStart ?? null : null;
  document.documentElement.lang = lang;
  $('tabs').replaceChildren(...TABS.map(x => h('button', { type: 'button', role: 'tab', id: `tab-${x}`, 'aria-selected': String(x === tab), tabindex: x === tab ? 0 : -1, 'aria-controls': 'form', onclick: () => { goTab(x); $(`tab-${x}`).focus(); } }, { owner: t('Owner name', 'ମାଲିକଙ୍କ ନାମ'), khata: t('Khata', 'ଖତିୟାନ'), plot: t('Plot', 'ପ୍ଲଟ'), map: t('On the map', 'ମାନଚିତ୍ରରେ') }[x])));
  $('form').replaceChildren(form()); drawProgress();
  $('mapbox').hidden = tab !== 'map';
  const v = current();
  $('results').replaceChildren(...[message && h('p', { class: message[2] ? 'warn' : null, role: 'status' }, t(message[0], message[1])), tab === 'owner' && v && !progress && ownerResults(v), tab === 'plot' && plotResults(), tab === 'map' && pickedPlot()].filter((x): x is HTMLElement => !!x));
  $('card').replaceChildren(...[khataCard()].filter((x): x is HTMLElement => !!x));
  $('note').replaceChildren(h('b', {}, t('Not an official record. ', 'ଏହା ସରକାରୀ ରେକର୍ଡ ନୁହେଁ। ')), t('Read live from Bhulekh and Odisha 4K GEO in your browser. This page does not save what you search. Plot positions are approximate. Check the official RoR before relying on it.', 'ଆପଣଙ୍କ ବ୍ରାଉଜରରେ ଭୂଲେଖ ଓ Odisha 4K GEO ରୁ ସିଧାସଳଖ ପଢ଼ାଯାଏ। ଆପଣ ଯାହା ଖୋଜନ୍ତି ଏହି ପୃଷ୍ଠା ତାହା ସେଭ୍ କରେ ନାହିଁ। ପ୍ଲଟର ଅବସ୍ଥାନ ଆନୁମାନିକ। ବ୍ୟବହାର ପୂର୍ବରୁ ସରକାରୀ ଖତିୟାନ ଦେଖନ୍ତୁ।'));
  $('lang').textContent = lang === 'en' ? 'ଓଡ଼ିଆ' : 'English';
  drawMapStatus();
  if (inQ) { const q = $<HTMLInputElement>('q'); q?.focus(); if (q && caret !== null) q.setSelectionRange(caret, caret); }
  // Only the place and tab go in the address, never a name or number that was searched
  const q = new URLSearchParams(Object.entries({ ...place, tab, lang }).filter(([, x]) => x));
  history.replaceState(null, '', `#${q}`);
}

$('form').addEventListener('input', e => { if ((e.target as HTMLElement).id === 'q') typed[tab] = (e.target as HTMLInputElement).value; });
$('form').addEventListener('submit', e => {
  e.preventDefault(); if (!current() || (progress && tab !== 'map')) return;
  if (tab === 'owner') void searchOwner(); else if (tab === 'plot') void searchPlot(); else if (tab === 'khata') void openKhata(typed.khata);
  else { const plot = clean(typed.map); if (valid(plot)) { card = null; void openMap(plot); } }
});
$('tabs').addEventListener('keydown', e => {
  const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!step) return;
  e.preventDefault(); goTab(TABS[(TABS.indexOf(tab) + step + TABS.length) % TABS.length]); $(`tab-${tab}`).focus();
});
$('lang').addEventListener('click', () => { lang = lang === 'en' ? 'or' : 'en'; drawFind(); drawPlace(); draw(); });

const start = new URLSearchParams(location.hash.slice(1)), digits = (k: string) => /^\d{1,4}$/.test(start.get(k) ?? '') ? start.get(k) as string : '';
if (start.get('lang') === 'or') lang = 'or';
if (TABS.includes(start.get('tab') as Tab)) tab = start.get('tab') as Tab;
drawFind();
void setPlace(DISTRICT[digits('d')] ? digits('d') : '', digits('d') && digits('t'), digits('t') && digits('v'));
