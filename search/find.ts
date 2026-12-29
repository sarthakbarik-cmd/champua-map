// Village names with RI circle and GP for all Odisha, from a saved Odisha 4K GEO list (docs/villages, made by tools/build_villages.py).
// Used for hints and for "Find a village"; the village itself is always confirmed against Bhulekh's own list.
import { latinHint, odiaToLatin, skeleton } from './lib/odiaMatch';

type File = { t: Record<string, [string, string]>; c: string[]; g: string[]; v: [number, number, string, number, number][] };
export type Village = { d: string; t: string; v: string; name: string; circle: string; gp: string; tahasil: [string, string] };
type Entry = Village & { spell: string; sound: string; words: string[]; area: string[] };

const files = new Map<string, Promise<Village[]>>();
/** Villages of one district. A failed load is forgotten, so the next use tries again. */
export function villagesInfo(d: string): Promise<Village[]> {
  let p = files.get(d);
  if (!p) {
    p = fetch(`villages/${d}.json?20`, { signal: AbortSignal.timeout(30000) }).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((f: File) => f.v.map(([t, v, name, c, g]) => ({ d, t: String(t), v: String(v), name, circle: f.c[c], gp: f.g[g], tahasil: f.t[t] })));
    files.set(d, p); p.catch(() => files.delete(d));
  }
  return p;
}

// ଡ/ଡ଼ (d/r) and ସିଂହ (singh/sinha) are written both ways in the two lists
const fold = (text: string) => skeleton(text.replace(/singha?/gi, 'sinha')).replace(/d/g, 'r').replace(/(.)\1+/g, '$1');
const spelling = (text: string) => odiaToLatin(text).toLowerCase().replace(/[^a-z]/g, '').replace(/aa+/g, 'a').replace(/ee+/g, 'i').replace(/oo+/g, 'u').replace(/(.)\1+/g, '$1').replace(/(?<=..)a$/, '');
const split = (text: string) => text.normalize('NFC').split(/[\s,.;:()/@·-]+/).filter(Boolean);

function distance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  return row[b.length];
}

/** True when Bhulekh's Odia name and the saved English name are the same village name, allowing for spelling. */
export function sameName(odia: string, english: string) {
  const cut = (s: string) => fold(s.replace(/\(.*/, '')) || fold(s), a = cut(odia), b = cut(english);
  if (!a || !b) return spelling(odia).slice(0, 2) === spelling(english).slice(0, 2);
  if (a === b || (Math.min(a.length, b.length) > 1 && (a.startsWith(b) || b.startsWith(a)))) return true;
  return distance(a, b) <= Math.max(1, Math.floor(Math.max(a.length, b.length) * 0.4)) && spelling(odia)[0] === spelling(english)[0];
}

let index: Promise<Entry[]> | null = null;
export function loadIndex(districtNames: Record<string, string>): Promise<Entry[]> {
  index ??= Promise.all(Object.keys(districtNames).map(villagesInfo)).then(all => {
    const areas = new Map<string, string[]>();   // the same few thousand place names repeat
    const area = (text: string) => { let a = areas.get(text); if (!a) areas.set(text, a = split(text).map(fold).filter(Boolean)); return a; };
    return all.flat().map(v => ({ ...v, spell: spelling(v.name), sound: fold(v.name), words: split(v.name).map(fold).filter(Boolean),
      area: [...area(v.tahasil[0]), ...area(v.tahasil[1]), ...area(districtNames[v.d]), ...area(v.gp), ...area(v.circle)] }));
  });
  index.catch(() => { index = null; });
  return index;
}

/** Villages for a typed name, best first. Words after the name may be the tahasil, district, GP or RI circle: "mangalpur champua". */
export function findVillages(entries: Entry[], query: string): Village[] {
  const words = split(query), hits = new Map<Entry, number>();
  for (let k = words.length; k > 0; k--) {
    const name = words.slice(0, k).join(''), spell = spelling(name), sound = fold(name), rest = words.slice(k).map(fold);
    if (spell.length < 2 || rest.some(r => !r)) continue;
    for (const e of entries) {
      let s = e.spell === spell ? 6 : e.spell.startsWith(spell) ? 5 : 0;
      if (!s && sound.length > 1) s = e.sound === sound ? 4 : e.sound.startsWith(sound) && sound.length > 2 ? 2 : e.words.length > 1 && e.words.includes(sound) ? 2 : sound.length > 3 && Math.abs(e.sound.length - sound.length) < 2 && distance(sound, e.sound) < 2 ? 1 : 0;
      if (!s || !rest.every(r => e.area.some(a => a.startsWith(r)))) continue;
      if (rest.length) s += 0.5;
      if (s > (hits.get(e) ?? 0)) hits.set(e, s);
    }
  }
  const best = Math.max(0, ...hits.values()), typed = spelling(words.join(''));   // loose matches are shown only when nothing fits well
  return [...hits].filter(x => best < 4 || x[1] >= 4).sort((a, b) => b[1] - a[1] || distance(typed, a[0].spell) - distance(typed, b[0].spell) || a[0].name.localeCompare(b[0].name) || a[0].tahasil[0].localeCompare(b[0].tahasil[0])).map(x => x[0]);
}

export const circleName = (v: Village, odia: boolean) => odia ? v.circle : latinHint(v.circle);
