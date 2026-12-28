#!/usr/bin/env python3
"""Builds data/geo/en/: the English names of the places in data/geo/, in the same order.

usage: python3 -I tools/geo-en.py CSC CITIES EGYPT CSCOLD
  CSC     unpacked npm package @countrystatecity/countries  (ODbL)
  CITIES  unpacked npm package cities-1000-structured       (GeoNames, CC BY 4.0)
  EGYPT   unpacked npm package egypt-geo-navigator          (MIT)
  CSCOLD  unpacked npm package country-state-city           (names the newer package dropped)

data/geo/XX.json     [[state, lat, lng, [[city, lat, lng, [[district, lat, lng]]?]]]]
data/geo/en/XX.json  [[state, [city | [city, [district]]]]]   0 = no English name found
Places are matched by country and coordinates, never by position. Regions of one country with the same name
get their type added in both languages (Almaty City, Almaty Region).
"""
import collections, glob, json, os, re, sys, unicodedata
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
CSC, CITIES, EGYPT, OLD = sys.argv[1:5]
HAS_AR = re.compile('[\u0600-\u06FF]')
# \u200b marks what this script added, so it can run again on its own output
near = lambda a, b, t: abs(float(a[0]) - float(b[0])) <= t and abs(float(a[1]) - float(b[1])) <= t
key = lambda la, ln: (round(float(la), 3), round(float(ln), 3))

def load(p):
    with open(p, encoding='utf-8') as f: return json.load(f)

def dump(p, o):
    with open(p, 'w', encoding='utf-8') as f: json.dump(o, f, ensure_ascii=False, separators=(',', ':'))

def clean(n):
    n = unicodedata.normalize('NFC', n or '').replace('\u2019', "'").replace('\u2018', "'").strip()
    return re.sub(r'\s+', ' ', n).rstrip("'")

class Index:
    """places by rounded coordinates, looked up with the neighbouring cells"""
    def __init__(s): s.d = collections.defaultdict(list)
    def add(s, name, la, ln, extra=None):
        if name and la not in (None, '') and ln not in (None, ''): s.d[key(la, ln)].append((clean(name), float(la), float(ln), extra))
    def get(s, la, ln, t=.0002):
        k = key(la, ln); o = []
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                o += [x for x in s.d.get((round(k[0] + i * .001, 3), round(k[1] + j * .001, 3)), []) if near((x[1], x[2]), (la, ln), t)]
        return o

def skel(s):
    """rough consonants of an Arabic or Latin name, to choose between places at one point"""
    ar = dict(zip('بتثجحخدذرزسشصضطظعغفقكلمنهوي', ['b','t','t','j','h','k','d','d','r','z','s','s','s','d','t','z','','g','f','k','k','l','m','n','h','','']))
    if HAS_AR.search(s): return ''.join(ar.get(c, '') for c in re.sub(r'\bال', '', s))
    s = unicodedata.normalize('NFD', s.lower())
    return ''.join({'c': 'k', 'q': 'k', 'v': 'f', 'p': 'b', 'x': 'k'}.get(c, c) for c in s if c in 'bcdfgjklmnpqrstvxzh')

def alike(a, b):
    a, b = skel(a), skel(b)
    if not a or not b: return 0
    m = [[0] * (len(b) + 1) for _ in range(len(a) + 1)]
    for i, x in enumerate(a):
        for j, y in enumerate(b): m[i + 1][j + 1] = m[i][j] + 1 if x == y else max(m[i][j + 1], m[i + 1][j])
    return 2 * m[-1][-1] / (len(a) + len(b))

def best(name, hits):
    if not hits: return None
    return max(hits, key=lambda h: ((h[3] or {}).get('ar') == name, alike(name, h[0])))

new_states, new_cities, countries = {}, {}, {}
for meta in glob.glob(os.path.join(glob.escape(CSC), 'dist/data/*/meta.json')):
    d = os.path.dirname(meta); m = load(meta); cc = m['iso2']; countries[cc] = clean(m['name']); S = []; allc = Index()
    sf = os.path.join(d, 'states.json')
    cities = collections.defaultdict(list)
    for cf in glob.glob(os.path.join(glob.escape(d), '*/cities.json')):
        for c in load(cf):
            cities[c['state_id']].append(c); allc.add(c['name'], c['latitude'], c['longitude'], c.get('translations') or {})
    for s in (load(sf) if os.path.exists(sf) else []):
        S.append(dict(name=clean(s['name']), type=(s.get('type') or '').strip().lower(), la=s['latitude'], ln=s['longitude'],
                      ar=(s.get('translations') or {}).get('ar'), pts={key(c['latitude'], c['longitude']) for c in cities[s['id']] if c['latitude']}))
    new_states[cc] = S; new_cities[cc] = allc

old_cities = collections.defaultdict(Index); old_states = collections.defaultdict(Index)
for f, ix in (('city', old_cities), ('state', old_states)):
    p = glob.glob(os.path.join(glob.escape(OLD), f'lib/**/{f}.json'), recursive=True)
    for r in (load(p[0]) if p else []):
        if isinstance(r, list): name, cc, la, ln = (r[0], r[1], r[3], r[4]) if f == 'city' else (r[0], r[2], r[3], r[4])
        else: name, cc, la, ln = r['name'], r['countryCode'], r['latitude'], r['longitude']
        ix[cc].add(name, la, ln)

gn = collections.defaultdict(Index)
with open(os.path.join(CITIES, 'dist/cities1000.txt'), encoding='utf-8') as f:
    for l in f:
        c = l.rstrip('\n').split('\t')
        if len(c) > 8: gn[c[8]].add(c[1], c[4], c[5])
def egypt(o):
    if isinstance(o, dict):
        if o.get('nameEn') and o.get('coordinates'): gn['EG'].add(o['nameEn'], o['coordinates']['lat'], o['coordinates']['lng'], {'ar': o.get('nameAr')})
        for v in o.values(): egypt(v)
    elif isinstance(o, list):
        for v in o: egypt(v)
egypt(load(os.path.join(EGYPT, 'dist/data/egypt-hierarchy.json')))
EGGOV = {g['nameAr']: g['nameEn'] for g in load(os.path.join(EGYPT, 'dist/data/egypt-governorates.json'))}

# places the packages have no name for
HAND = {'أنتاركتيكا': 'Antarctica', 'جزيرة بوفيت': 'Bouvet Island', 'سيدي السنوسي سيدي سنوسي': 'Sidi Senoussi', 'الرحاب': 'Al Rehab City',
  'أماكن أخرى': 'Other places', 'إمليلي': 'Imlili', 'السمارة': 'Smara', 'جلطة زمور': 'Guelta Zemmur', 'ماريجنانا': 'Marignana', 'سانت ماري دي جوس': 'Sainte-Marie-de-Gosse',
  'برينسويولس-مالبوزون': 'Prinsuéjols-Malbouzon', 'بورغ سور كولاني': 'Bourgs sur Colagne', 'سان بيير دي تريبير': 'Saint-Pierre-des-Tripiers', 'مضيق تارن كوس': 'Gorges du Tarn Causses',
  'فينتيسيري': 'Ventiseri', 'كورشيا': 'Corscia', 'لوسيانا': 'Lucciana', 'مولتيفو': 'Moltifao', 'أيغريمونت': 'Aigremont', 'روش-بيتانكورت': 'Roches-Bettaincourt',
  'ريفز-ديرفواز': 'Rives Dervoises', 'كولومبي ليه دوكس إغليسيس': 'Colombey-les-Deux-Églises', 'سروستان': 'Sarvestan',
  'شخيبٍ': 'Shukhayb', 'قرية المادى قرية المادى': 'Qaryat al Madi'}
# region types, for regions of one country that share a name
TYPE_AR = {'region': 'المنطقة', 'city': 'المدينة', 'district': 'المقاطعة', 'division': 'الإقليم', 'municipality': 'البلدية', 'autonomous republic': 'الجمهورية الذاتية الحكم',
  'oblast': 'المنطقة', 'county': 'المقاطعة', 'urban municipality': 'البلدية الحضرية', 'rural municipality': 'البلدية الريفية', 'province': 'المقاطعة', 'autonomous community': 'الإقليم الذاتي الحكم',
  'administrative region': 'المنطقة الإدارية', 'prefecture': 'المحافظة', 'geographical unit': 'الجزر', 'district municipality': 'بلدية المنطقة', 'city municipality': 'بلدية المدينة',
  'state city': 'المدينة', 'administrative territory': 'الإقليم', 'republic': 'الجمهورية', 'autonomous city': 'المدينة'}
TYPE_EN = {'geographical unit': 'islands', 'autonomous city': 'city', 'state city': 'city', 'administrative territory': 'territory', 'oblast': 'region', 'administrative region': 'region', 'autonomous republic': 'republic', 'autonomous community': 'community'}
# the package calls these city municipalities district ones
CITY_LT = {'Alytus': 4, 'Šiauliai': 40, 'Vilnius': 49, 'Kaunas': 55}
stat = collections.Counter(); missing = []
def place(cc, x, src):
    n = x[0]
    if not HAS_AR.search(n): return clean(n)
    for ix, t in src:
        b = best(n, ix.get(x[1], x[2], t))
        if b and not HAS_AR.search(b[0]): return b[0]
    if n in HAND: return HAND[n]
    missing.append((cc, n, x[1], x[2])); return 0

os.makedirs(os.path.join(ROOT, 'data/geo/en'), exist_ok=True)
for f in sorted(glob.glob(os.path.join(ROOT, 'data/geo/??.json'))):
    cc = os.path.basename(f)[:2]; D = load(f); out = []; used = set(); pick = {}
    # regions: the nearest in content first, so that two regions at one point do not swap
    score = []
    for i, s in enumerate(D):
        pts = {key(c[1], c[2]) for c in s[3]}
        for j, t in enumerate(new_states.get(cc, [])):
            both = len(pts & t['pts']); jac = both / max(1, len(pts | t['pts'])); same = t['la'] and near((s[1], s[2]), (t['la'], t['ln']), .0002)
            if same or both: score.append((bool(same) + 2 * jac + .5 * alike(s[0], t['name']) + (t['ar'] == s[0]), i, j))
    for sc, i, j in sorted(score, reverse=True):
        if i in pick or j in used or sc < .5: continue
        pick[i] = new_states[cc][j]; used.add(j)
    for i, s in enumerate(D):
        if cc == 'EG' and s[0] in EGGOV: nm = EGGOV[s[0]]
        elif i in pick: nm = pick[i]['name']
        else: nm = place(cc, s, [(old_states[cc], .0002)])
        if not nm and len(D) == 1: nm = countries.get(cc, 0)
        stat['region' if nm else 'region?'] += 1
        cs = []
        for c in s[3]:
            src = [(new_cities.get(cc) or Index(), .0002), (old_cities[cc], .0002), (gn[cc], .0002), (gn[cc], .001)]
            e = place(cc, c, src); stat['city' if e else 'city?'] += 1
            if len(c) > 3 and c[3]:
                ds = [place(cc, d, [(gn[cc], .0002), (new_cities.get(cc) or Index(), .0002), (old_cities[cc], .0002), (gn[cc], .001)]) for d in c[3]]
                stat['district'] += sum(map(bool, ds)); stat['district?'] += sum(not d for d in ds); cs.append([e, ds])
            else: cs.append(e)
        out.append([nm, cs])
    # regions with one name: add the type, and the Latin name when the type is the same too
    ty = {i: pick[i]['type'] for i in pick}
    if cc == 'LT':
        for n, i in CITY_LT.items(): ty[i] = 'city municipality'
    base_ar = [re.sub(r' \u200b.*$', '', s[0]) for s in D]; base_en = [o[0] for o in out]
    for L, T, put in ((base_ar, TYPE_AR, lambda i, v: D[i].__setitem__(0, v)), (base_en, TYPE_EN, lambda i, v: out[i].__setitem__(0, v))):
        c = collections.Counter(L); named = {}
        for i, n in enumerate(L):
            if n and c[n] > 1:
                t = ty.get(i, ''); named[i] = f"{n} \u200b({T.get(t, t if T is TYPE_EN else base_en[i])})"
        c2 = collections.Counter(named.values())
        for i, v in named.items():
            put(i, v if c2[v] == 1 else f'{L[i]} \u200b({base_en[i]})'); print(cc, D[i][0] if L is base_ar else out[i][0])
    dump(f, D); dump(os.path.join(ROOT, 'data/geo/en', cc + '.json'), out)
idx = load(os.path.join(ROOT, 'data/geo/index.json'))
dump(os.path.join(ROOT, 'data/geo/en/index.json'), {c[0]: countries.get(c[0], 0) for c in idx})
print('no country name:', [c[0] for c in idx if c[0] not in countries]); print(dict(stat))
dump('/tmp/geo/missing.json', missing)
