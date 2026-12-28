"""Builds docs/data.js from the saved source files and offices.json. Needs: pip install shapely"""
import json, re, math, html, unicodedata, collections, pathlib
from shapely.geometry import shape, Point, Polygon
from shapely.ops import unary_union, transform, linemerge
from shapely.validation import make_valid
R = pathlib.Path(__file__).resolve().parent.parent
feats = lambda n: json.loads((R/'source'/n).read_text())['features']
nf = lambda s: re.sub(r'\s+', ' ', unicodedata.normalize('NFC', html.unescape(s or ''))).strip()
LON0, LAT0 = 85.5, 22.11
F = math.radians(21.97)
MLAT = 111132.95 - 559.85*math.cos(2*F) + 1.175*math.cos(4*F)      # metres per degree, WGS84
MLON = 111412.88*math.cos(F) - 93.5*math.cos(3*F)
xy = lambda x, y, z=None: ((x-LON0)*MLON, (LAT0-y)*MLAT)
geom = lambda f: make_valid(transform(lambda x, y, z=None: xy(x, y), make_valid(shape(f['geometry'])))).buffer(0)

CIRCLES = {1: 'Champua', 4: 'Jyotipur', 6: 'Chimila', 7: 'Rimuli', 8: 'Karanjia', 9: 'Bhanda', 10: 'Bhimpur'}
COLOUR = {1: '#74bd7c', 4: '#a3d39a', 6: '#d6b8da', 7: '#bdc078', 8: '#d3e36c', 9: '#8dbbe0', 10: '#f2c57c'}
NAME = {12: 'Gudhuli (Unit 1)', 16: 'Champua (Unit 4)', 23: 'Jamaprastha Jamadalaka', 27: 'Taduabahal', 35: 'Anandapur alias Panchapokharia (Unit 3)',
        38: 'Biradhanurjaya Narayanpur Sasan (Unit 5)', 46: 'Ramala (Unit 6)', 53: 'Shirapur (Unit 2)', 208: 'Raruangoda',
        37: 'Basudevpur', 40: 'Maheshwarpur', 32: 'Patala', 158: 'Khuntapada', 214: 'Hruduramapur', 126: 'Brahmapur', 244: 'Nua Krushnapur'}
NB = {'0702': ('Barbil tahasil', 'ବଡବିଲ ତହସିଲ'), '0712': ('Jhumpura tahasil', 'ଝୁମ୍ପୁରା ତହସିଲ'), '0708': ('Patna tahasil', 'ପାଟଣା ତହସିଲ'),
      '0909': ('Raruan tahasil|(Mayurbhanj)', 'ରରୁଆଁ ତହସିଲ|(ମୟୂରଭଞ୍ଜ)'), '0923': ('Sukruli tahasil|(Mayurbhanj)', 'ଶୁକୃଳି ତହସିଲ|(ମୟୂରଭଞ୍ଜ)'),
      '0903': ('Karanjia tahasil|(Mayurbhanj)', 'କରଞ୍ଜିଆ ତହସିଲ|(ମୟୂରଭଞ୍ଜ)')}
JH = ('Jharkhand state', 'ଝାଡ଼ଖଣ୍ଡ ରାଜ୍ୟ')

circle_of, circle_or = {}, {}
for c in CIRCLES:
    t = (R/f'source/bhunaksha_circle_{c}.html').read_text()
    for code, name in re.findall(r'value="(\d+)"[^>]*>([^<]*)', re.search(r'id="level_4".*?</select>', t, re.S).group(0)):
        assert int(code) not in circle_of; circle_of[int(code)] = (c, nf(re.sub(r'^\d+\s+', '', name)))
for code, name in re.findall(r'value="(\d+)"[^>]*>([^<]*)', re.search(r'id="level_3".*?</select>', (R/'source/bhunaksha_circle_1.html').read_text(), re.S).group(0)):
    circle_or[int(code)] = nf(re.sub(r'^\d+\s+', '', name))
bhulekh = {int(c): nf(n) for n, c in re.findall(r'<oname>([^<]+)</oname>\s*<code>(\d+)', (R/'source/bhulekh_villages.xml').read_text())}
assert {k: v[1] for k, v in circle_of.items()} == bhulekh and len(bhulekh) == 151

def clean(n):
    n = re.sub(r'^G_', '', n); n = re.sub(r'[-_.]+\d+$', '', n).strip('-_ ')
    n = re.sub(r'\s*\((ka|kha)\)', lambda m: f' ({m.group(1).capitalize()})', n, flags=re.I)
    return n[0].upper()+n[1:]
vill, gps, forest = {}, collections.defaultdict(list), []
for f in feats('villages_4kgeo.json'):
    p = f['properties']; g = geom(f)
    if p['revenue_village_code'] == 'Forest': forest.append(g); continue
    c = int(p['revenue_village_code'][4:]); assert c not in vill
    vill[c] = dict(g=g, en=NAME.get(c) or clean(p['revenue_village_name']), gp=p['grampanchayat_name']); gps[p['grampanchayat_name']].append(g)
assert set(vill) == set(bhulekh)
join = lambda gs, e=8: unary_union([g.buffer(e, join_style=2) for g in gs]).buffer(-e, join_style=2)
T = geom(feats('tahasil_4kgeo.json')[0]); FOR = join(forest)
C = {c: join([v['g'] for k, v in vill.items() if circle_of[k][0] == c]) for c in CIRCLES}
OUT = {f['properties']['tehsil_code']: geom(f) for f in feats('neighbour_tahasils_4kgeo.json') if f['properties']['tehsil_code'] != '0703'}

def path(g, tol=2):
    g = g.simplify(tol); o = ''
    for p in getattr(g, 'geoms', [g]):
        if p.geom_type != 'Polygon' or p.area < 400: continue
        for r in [p.exterior, *p.interiors]:
            pts = [(round(x), round(y)) for x, y in r.coords][:-1]
            o += 'M%d %dl' % pts[0] + ' '.join('%d %d' % (b[0]-a[0], b[1]-a[1]) for a, b in zip(pts, pts[1:])) + 'z'
    return o
box = lambda g: [round(v) for v in g.bounds]

def lines(g, tol=4):
    """Path for lines, longest pieces first; tiny leftovers from clipping are dropped."""
    o = ''
    for l in sorted((l for l in getattr(g, 'geoms', [g]) if l.geom_type == 'LineString' and l.length > 30), key=lambda l: -l.length):
        pts = [(round(x), round(y)) for x, y in l.simplify(tol).coords]
        o += 'M%d %dl' % pts[0] + ' '.join('%d %d' % (b[0]-a[0], b[1]-a[1]) for a, b in zip(pts, pts[1:]))
    return o
def along(g, area, step=350):
    """Points along a line or river inside an area, from the middle outwards, for placing its name."""
    g = g.intersection(area.buffer(150)); ls = [l for l in getattr(g, 'geoms', [g]) if l.length > 600]
    pts = [l.interpolate(d) for l in ls for d in range(0, int(l.length), step)]
    if not pts: return []
    cx, cy = sum(p.x for p in pts)/len(pts), sum(p.y for p in pts)/len(pts)
    return [[round(p.x), round(p.y)] for p in sorted(pts, key=lambda p: math.hypot(p.x-cx, p.y-cy))[:45]]
line = lambda f: transform(lambda x, y, z=None: xy(x, y), shape(f['geometry']))
KIND = {'NH': 'nh', 'SH': 'major', 'PW': 'major', 'RD': 'other', 'PM': 'other', 'MY': 'other'}   # 4K GEO current_road_code
road = collections.defaultdict(list)
for f in feats('roads_4kgeo.json'): road[KIND[f['properties']['current_road_code']]].append(line(f))
merged = lambda gs: (lambda g: linemerge(g) if g.geom_type == 'MultiLineString' else g)(unary_union(gs))
road = {k: merged(v) for k, v in road.items()}
river = collections.defaultdict(list)
for f in feats('rivers_4kgeo.json'): river[f['properties']['name'].strip()].append(geom(f))
river = {k: unary_union(v) for k, v in river.items()}
patna = next(geom(f) for f in feats('assembly_4kgeo.json') if f['properties']['ac_name'] == 'Patna')
assembly = patna.boundary.intersection(T.buffer(-90)); assembly = linemerge(assembly) if assembly.geom_type == 'MultiLineString' else assembly
RIVERS = {'BAITARANI RIVER': ('Baitarani River', 'ବୈତରଣୀ ନଦୀ'), 'ARDEI NADI': ('Ardei River', 'ଅରଡ଼େଇ ନଦୀ'), 'MERMEDA NADI': ('Mermeda River', 'ମର୍ମଦା ନଦୀ')}
# NH-20 runs north-south; NH-520 leaves it at Rimuli towards the west
rim = Point(max(vill[47]['g'].bounds[0], 0), 0); nh = road['nh']
parts = [l for l in getattr(nh, 'geoms', [nh])]
def is520(l): m = l.interpolate(.5, True); near = Point(*xy(85.52, 22.0)); return m.distance(near) < 9500 and m.x < 9000
NHS = {'NH-520': unary_union([l for l in parts if is520(l)]), 'NH-20': unary_union([l for l in parts if not is520(l)])}
# Places the main roads lead to, as on the tahasil's earlier wall map: name, road, rough lon/lat of the crossing
EXITS = [(('Jaintgarh|(Jharkhand)', 'ଜୟନ୍ତଗଡ଼|(ଝାଡ଼ଖଣ୍ଡ)'), 'nh', (85.665, 22.075)), (('Joda', 'ଯୋଡ଼ା'), 'major', (85.545, 22.03)), (('Ukhunda', 'ଉଖୁଣ୍ଡା'), 'major', (85.673, 21.935))]
def crossing(kind, at):
    pts = road[kind].intersection(T.boundary); p = min(getattr(pts, 'geoms', [pts]), key=lambda q: q.distance(Point(*xy(*at)))); return p
EXITS = [(n, crossing(k, at)) for n, k, at in EXITS]
for n, p in EXITS: print('exit', n[0], round(p.x), round(p.y))

def neighbours(S, others):
    """Walk the outer edge; at each step look outwards for the first area that is not forest or itself."""
    found = collections.defaultdict(list); step = 200; whole = S.equals(T)
    for poly in getattr(S, 'geoms', [S]):
        r = poly.exterior
        if poly.area < 0.05*S.area: continue
        n = int(r.length/step)
        for i in range(n):
            q, a = r.interpolate(i/n, True), r.interpolate((i+.05)/n, True)
            dx, dy = a.x-q.x, a.y-q.y; m = math.hypot(dx, dy) or 1
            for s in (1, -1):
                nx, ny = s*dy/m, -s*dx/m
                if not S.contains(Point(q.x+nx*60, q.y+ny*60)): break
            else: continue
            name = None
            if not whole and FOR.contains(Point(q.x+nx*120, q.y+ny*120)) and FOR.contains(Point(q.x+nx*500, q.y+ny*500)):
                found['FOREST'].append((i, round(q.x), round(q.y), round(nx, 2), round(ny, 2)))
            for d in range(60, 3000, 150):
                P = Point(q.x+nx*d, q.y+ny*d)
                if S.contains(P): break
                name = next((k for k, g in others if g.contains(P)), None)
                if name: break
                if not FOR.contains(P) and not T.contains(P) and d > 200: name = 'JH'; break
            if name: found[name].append((i, round(q.x), round(q.y), round(nx, 2), round(ny, 2)))
    res = []
    for name, pts in found.items():
        runs = [[pts[0]]]
        for p in pts[1:]:
            (runs[-1].append(p) if p[0]-runs[-1][-1][0] <= 8 else runs.append([p]))
        runs.sort(key=len, reverse=True)
        if len(runs[0]) < (12 if name == 'FOREST' else 4): print('   too short to label:', name, len(runs[0])*step, 'm'); continue
        for k, run in enumerate(runs):
            if k and len(run)*step < 14000: break
            mid = len(run)//2
            res.append(dict(k=name, n=len(run), p=[list(p[1:]) for p in sorted(run, key=lambda p: abs(p[0]-run[mid][0]))[::2][:40]]))
    return res
ext = list(OUT.items()); maps = {}
def label(k): return JH if k == 'JH' else ('Forest', 'ଜଙ୍ଗଲ') if k == 'FOREST' else NB.get(k) or (CIRCLES[int(k[2:])]+' RI circle', circle_or[int(k[2:])]+' ଆର୍.ଆଇ. ସର୍କଲ')
for key, S in [('T', T)] + [(str(c), C[c]) for c in CIRCLES]:
    others = ([] if key == 'T' else [(f'RI{c}', C[c]) for c in CIRCLES if str(c) != key]) + ext
    nb = neighbours(S, others); print(key, [(label(n['k'])[0], n['n']) for n in nb])
    holes = unary_union([Polygon(h) for p in getattr(S, 'geoms', [S]) for h in p.interiors])
    near = FOR if key == 'T' else FOR.intersection(holes).buffer(0)   # outside a circle only names are shown
    ex = [dict(en=n[0], od=n[1], p=[[round(p.x), round(p.y)]]) for n, p in EXITS if S.distance(p) < 250]
    nhn = [dict(t=k, p=along(g, S.buffer(-250))) for k, g in NHS.items()]
    rv = [dict(en=n[0], od=n[1], p=along(river[k].buffer(0).boundary, S)) for k, n in RIVERS.items()]
    maps[key] = dict(km={k: round(g.intersection(S.buffer(20)).length/1000, 1) for k, g in road.items()}, ex=ex, nh=[n for n in nhn if n['p']], rv=[r for r in rv if len(r['p']) > 3], water=path(unary_union(list(river.values())).intersection(S.buffer(220)), 4), box=box(S), forest=path(near), nb=[dict(en=label(n['k'])[0], od=label(n['k'])[1], n=n['n'], p=n['p']) for n in nb])

offices = json.loads((R/'offices.json').read_text())
def place(o):
    p = Point(*xy(o['lng'], o['lat'])) if o.get('lat') else vill[o['village']]['g'].representative_point()
    return [round(p.x), round(p.y)]
# Colour and name for each GP, used on the RI circle maps
GPCOL = ['#f2c57c', '#c9b3e6', '#a3d39a', '#e6a8b7', '#dfe07a', '#c9c2b0']
gpname = {'Champua (NAC)': ('Champua NAC', 'ଚମ୍ପୁଆ ଏନ୍.ଏ.ସି.'), 'Asanapat': ('Asanapat GP (Jhumpura block)', 'ଆସନପାଟ ପଞ୍ଚାୟତ (ଝୁମ୍ପୁରା ବ୍ଲକ)')}
for o in offices['gp']:
    k = vill[o['village']]['gp']; assert k not in gpname, k
    gpname[k] = (o['en']+' GP', o['or']+' ପଞ୍ଚାୟତ')
assert set(gpname) == set(gps)
gpinfo = {}
for c in CIRCLES:
    mine = collections.Counter(v['gp'] for k, v in vill.items() if circle_of[k][0] == c)
    for i, (k, n) in enumerate(mine.most_common()): gpinfo[k] = dict(en=gpname[k][0], od=gpname[k][1], ci=c, n=n, col=GPCOL[i])
hole = max((h for p in getattr(T, 'geoms', [T]) for h in p.interiors), key=lambda h: h.length)
data = dict(
    maps=maps, tahasil=path(T), hole=[round(hole.centroid.x), round(hole.centroid.y)],
    circles={c: dict(en=CIRCLES[c], od=circle_or[c], col=COLOUR[c], d=path(C[c])) for c in CIRCLES},
    villages=[dict(c=k, en=v['en'], od=bhulekh[k], ci=circle_of[k][0], gp=v['gp'], d=path(v['g']), b=box(v['g'])) for k, v in sorted(vill.items())],
    gps=[path(join(g)) for g in gps.values()], gpinfo=gpinfo, assembly=lines(assembly),
    roads={k: lines(g.intersection(T)) for k, g in road.items()},
    ri=[dict(ci=int(c), at=place(o)) for c, o in offices['ri'].items()],
    gp=[dict(en=o['en'], od=o['or'], ci=circle_of[o['village']][0], at=place(o)) for o in offices['gp']])
(R/'docs/data.js').write_text('window.MAP='+json.dumps(data, ensure_ascii=False, separators=(',', ':'))+';\n')
print('data.js', (R/'docs/data.js').stat().st_size//1024, 'KB; village km2', round(sum(v['g'].area for v in vill.values())/1e6, 1))
