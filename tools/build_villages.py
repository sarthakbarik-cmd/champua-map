#!/usr/bin/env python3
"""Makes docs/villages/<district>.json (village, RI circle and GP names for Land Search) from the two saved lists:
source/villages_odisha_4kgeo.csv.gz   Odisha 4K GEO, layer AdminBoundaries:gis_revenue_village_boundary, names only
source/tahasils_bhulekh.json          Bhulekh tahasil lists, {district: [[code, Odia name], ...]}
Administrative names only. No owner or tenant data."""
import csv, gzip, io, json, pathlib, re, collections
ROOT = pathlib.Path(__file__).resolve().parent.parent
NOT_VILLAGE = re.compile(r'\b(forest|reservoir|water|unsurveyed|un surveyed|nadi|river|mosaic|unknown|null)\b', re.I)
BLANK = re.compile(r'^\W*$|forest|reservoir|^water|unsurvey|^null$|^na$', re.I)

def clean(name, tahasil):
    """'G_Unchhabali_98' -> 'Unchhabali', 'Udri-82-01 Y 97-98' -> 'Udri', 'Chhendipada_Kosala_115' -> 'Kosala'."""
    s = re.sub(r'^\s*(?:[A-Za-z]_+|[a-z](?=[A-Z][a-z]))', '', name).replace('_', ' ')
    s = re.sub(r'[-\s]*MOSA[A-Z]*.*$', '', s, flags=re.I)
    if not re.search(r'\b(unit|ward|no)\b\W*\d', s, re.I): s = re.sub(r'(?<=[A-Za-z).])[-\s.,]*\d.*$', '', s, flags=re.S)
    s = re.sub(r'\s*\(\s*', ' (', s); s = re.sub(r'\s+', ' ', s).strip(' -.,')
    first, _, rest = s.partition(' ')
    if len(rest) > 2 and not rest.startswith('(') and '_' in name and first.lower() == tahasil.lower(): s = rest
    return ' '.join(w if re.fullmatch(r'\((ka|kha|ga|gha)\)', w, re.I) else w[:1].upper() + w[1:].lower() if w.isupper() or w.islower() else w for w in s.split())

tahasils = json.loads((ROOT / 'source/tahasils_bhulekh.json').read_text())
rows = list(csv.DictReader(io.StringIO(gzip.decompress((ROOT / 'source/villages_odisha_4kgeo.csv.gz').read_bytes()).decode('utf-8-sig'))))
tidy = lambda v: re.sub(r'\s+', ' ', (v or '').replace('_', ' ')).strip()
rows = [r for r in rows if re.fullmatch(r'\d{7}', r['revenue_village_code'].strip())]
home = collections.defaultdict(collections.Counter); names = collections.defaultdict(collections.Counter)
for r in rows: home[r['revenue_village_code'][:2]][r['district_name']] += 1
home = {k: c.most_common(1)[0][0] for k, c in home.items()}
rows = [r for r in rows if home[r['revenue_village_code'][:2]] == r['district_name']]   # a few codes carry another district's name
for r in rows: names[r['revenue_village_code'][:4]][tidy(r['tehsil_name'])] += 1
out, seen, skipped = {}, set(), collections.Counter()
for r in rows:
    code = r['revenue_village_code'].strip(); d, t, v = (str(int(x)) for x in (code[:2], code[2:4], code[4:]))
    if code in seen: continue
    odia = dict(map(tuple, tahasils.get(d) or [])).get(t); th = names[code[:4]].most_common(1)[0][0]
    if not odia: skipped['tahasil not in Bhulekh'] += 1; continue
    name = clean(r['revenue_village_name'], tidy(r['tehsil_name']))
    if NOT_VILLAGE.search(name) or not re.search('[A-Za-z]{2}', name): skipped['not a village'] += 1; continue
    seen.add(code)
    o = out.setdefault(d, {'t': {}, 'c': [], 'g': [], 'v': []}); o['t'][t] = [th, odia]
    def index(key, value):
        value = '' if BLANK.search(value) else value
        if value not in o[key]: o[key].append(value)
        return o[key].index(value)
    o['v'].append([int(t), int(v), name, index('c', tidy(r['revenue_circle_name'])), index('g', tidy(r['grampanchayat_name']))])
folder = ROOT / 'docs/villages'; folder.mkdir(exist_ok=True); size = 0
for d, o in out.items():
    o['v'].sort(); text = json.dumps(o, ensure_ascii=False, separators=(',', ':')); size += len(gzip.compress(text.encode())); (folder / f'{d}.json').write_text(text)
print(len(out), 'districts,', sum(len(o['t']) for o in out.values()), 'tahasils,', len(seen), 'villages,', size // 1024, 'KB zipped; skipped', dict(skipped))
print('Bhulekh tahasils without villages:', [(d, c, n) for d, l in tahasils.items() for c, n in l if c not in out.get(d, {'t': {}})['t']])
