"""Build word-families.json from WordNet 3.0 (derivationally related forms '+', pertainyms '\\').
usage: python -I build.py <wordnet dict dir> <en-common.txt> <out.json>"""
import json, sys, re, collections
dict_dir, common_path, out_path = sys.argv[1:4]
common = set(w.strip() for w in open(common_path, encoding='utf-8') if w.strip())
POS = {'n': 'n', 'v': 'v', 'a': 'a', 's': 'a', 'r': 'r'}

def read(name):
    synsets = {}
    for line in open(f'{dict_dir}/data.{name}', encoding='latin-1'):
        if line.startswith('  '):
            continue
        head = line.split(' | ')[0].split()
        off, _lex, ss = head[0], head[1], head[2]
        n = int(head[3], 16)
        words = [head[4 + 2 * i].lower() for i in range(n)]
        i = 4 + 2 * n
        pc = int(head[i]); i += 1
        ptrs = []
        for _ in range(pc):
            sym, toff, tpos, st = head[i:i + 4]; i += 4
            ptrs.append((sym, toff, tpos, int(st[:2], 16), int(st[2:], 16)))
        synsets[(off, POS[ss])] = (words, ptrs)
    return synsets

syn = {}
for name in ['noun', 'verb', 'adj', 'adv']:
    syn.update(read(name))

def word_of(off, pos, k):
    s = syn.get((off, POS.get(pos, pos)))
    if not s or k < 1 or k > len(s[0]):
        return None
    return re.sub(r'\(.*\)$', '', s[0][k - 1])

edges = set()
for (off, pos), (words, ptrs) in syn.items():
    for sym, toff, tpos, src, dst in ptrs:
        if sym not in ('+', '\\') or src == 0:
            continue
        a = re.sub(r'\(.*\)$', '', words[src - 1])
        b = word_of(toff, tpos, dst)
        if not b:
            continue
        pa, pb = pos, POS[tpos]
        if pa == pb:
            continue
        edges.add(tuple(sorted([(a, pa), (b, pb)])))

plain = lambda w: re.fullmatch(r'[a-z]{2,}', w) is not None
edges = {e for e in edges if all(plain(w) and w in common for w, _ in e)}



SUFFIXES = ['ication', 'ation', 'ition', 'tion', 'sion', 'ion', 'ment', 'ness', 'ity', 'ful', 'less', 'ous', 'ious', 'al', 'ial', 'ical', 'ic', 'ive', 'ative', 'able', 'ible',
            'ly', 'ally', 'er', 'or', 'ist', 'ance', 'ence', 'ant', 'ent', 'ize', 'ise', 'en', 'ify', 'hood', 'ship', 'dom', 'ish', 'y', 'ery', 'ure', 'th', 'ary', 'ism']
PREFIXES = ['en', 'em']

def ok_stems(short):
    """the stems a familiar suffix may follow: the word itself, or with the usual spelling change"""
    out = {short}
    if short.endswith('e'):
        out.add(short[:-1])
    if short.endswith('y'):
        out |= {short[:-1] + 'i', short[:-1]}
    if short[-1] not in 'aeiouwxy':
        out.add(short + short[-1])
    if short.endswith(('de', 'se')):
        out |= {short[:-2] + 's', short[:-2]}
    if short.endswith('t'):
        out.add(short[:-1] + 'ss')
    if short.endswith('ble'):
        out.add(short[:-3] + 'bil')
    if short.endswith('ce'):
        out.add(short[:-2] + 't')
    return out

def derived(short, long):
    if short == long:
        return False
    for p in PREFIXES:
        if long == p + short:
            return True
    stems = ok_stems(short)
    for suf in SUFFIXES:
        if long.endswith(suf) and long[: -len(suf)] in stems:
            return True
    # violence ~ violent, importance ~ important: one stem, two suffixes
    for x, y in (('ence', 'ent'), ('ance', 'ant'), ('ency', 'ent'), ('ancy', 'ant')):
        for a, b in ((short, long), (long, short)):
            if a.endswith(x) and b.endswith(y) and a[: -len(x)] == b[: -len(y)]:
                return True
    return False

IRREGULAR = [('die', 'v', 'death', 'n'), ('dead', 'a', 'death', 'n'), ('high', 'a', 'height', 'n'), ('strong', 'a', 'strength', 'n'), ('choose', 'v', 'choice', 'n'),
             ('long', 'a', 'length', 'n'), ('wide', 'a', 'width', 'n'), ('deep', 'a', 'depth', 'n'), ('true', 'a', 'truth', 'n'), ('grow', 'v', 'growth', 'n'),
             ('lose', 'v', 'loss', 'n'), ('succeed', 'v', 'success', 'n'), ('speak', 'v', 'speech', 'n'), ('sell', 'v', 'sale', 'n'), ('think', 'v', 'thought', 'n'),
             ('fly', 'v', 'flight', 'n'), ('live', 'v', 'life', 'n'), ('believe', 'v', 'belief', 'n'), ('prove', 'v', 'proof', 'n'), ('weigh', 'v', 'weight', 'n'),
             ('hot', 'a', 'heat', 'n'), ('warm', 'a', 'warmth', 'n'), ('young', 'a', 'youth', 'n'), ('poor', 'a', 'poverty', 'n'), ('able', 'a', 'ability', 'n'),
             ('behave', 'v', 'behavior', 'n'), ('see', 'v', 'sight', 'n'), ('child', 'n', 'childhood', 'n'), ('friend', 'n', 'friendly', 'a'), ('good', 'a', 'well', 'r'),
             ('advise', 'v', 'advice', 'n'), ('enter', 'v', 'entrance', 'n'), ('explain', 'v', 'explanation', 'n'),
             ('pronounce', 'v', 'pronunciation', 'n'), ('maintain', 'v', 'maintenance', 'n'), ('destroy', 'v', 'destruction', 'n'), ('receive', 'v', 'reception', 'n'),
             ('describe', 'v', 'description', 'n'), ('success', 'n', 'successful', 'a'), ('succeed', 'v', 'successful', 'a'), ('successful', 'a', 'successfully', 'r'),
             ('beauty', 'n', 'beautiful', 'a'), ('care', 'n', 'careful', 'a'), ('care', 'n', 'careless', 'a')]
# pairs WordNet links that a student would find odd (checked by hand on samples)
BLOCK = {('beauty', 'beautician'), ('art', 'artful'), ('general', 'generally'), ('present', 'presently'), ('hard', 'hardly'), ('late', 'lately'), ('short', 'shortly'),
         ('near', 'nearly'), ('high', 'highly'), ('just', 'justly'), ('pretty', 'prettily'), ('mind', 'minded'), ('gum', 'gummy'), ('content', 'contentment'),
         ('cool', 'coolant'), ('custom', 'customer'), ('object', 'objective'), ('patience', 'patient'), ('organ', 'organic'), ('pupil', 'pupillary'),
         ('arm', 'army'), ('ear', 'early'), ('hand', 'handy'), ('mean', 'meaning'), ('sense', 'sensible'), ('sense', 'sensitive'), ('class', 'classic'),
         ('character', 'characteristic'), ('state', 'statement'), ('bear', 'bearing'), ('base', 'basic'), ('stand', 'standard'), ('ground', 'grounding'),
         ('copy', 'copier'), ('court', 'courtesy'), ('custom', 'customary'), ('sign', 'signal'), ('nature', 'natural'), ('post', 'poster'), ('post', 'postage'),
         ('part', 'party'), ('mean', 'meaningful'), ('fun', 'funny'), ('sun', 'sunny'), ('hand', 'handful'), ('bet', 'better'), ('let', 'letter'), ('sup', 'supper'), ('gut', 'gutter'), ('butt', 'butter'), ('thin', 'thinner'), ('wet', 'wetter'), ('splat', 'splatter'), ('gibber', 'gibberish'), ('head', 'heady'), ('must', 'musty'), ('kink', 'kinky'), ('lust', 'lusty'), ('loon', 'loony'), ('dope', 'dopey'), ('folks', 'folksy'), ('news', 'newsy'), ('leer', 'leery'), ('nip', 'nippy'), ('rat', 'ratty'), ('tin', 'tinny'), ('corn', 'corny'), ('down', 'downy'), ('run', 'runny'), ('seed', 'seedy'), ('shift', 'shifty'), ('trust', 'trusty'), ('sexual', 'sexually'), ('suck', 'sucker'), ('meal', 'mealy'), ('sin', 'sinner'), ('fib', 'fibber'), ('mug', 'mugger'), ('dine', 'dinner')}
kept = set()
for (a, pa), (b, pb) in edges:
    if a == b:
        continue  # the same word as another part of speech (burden n / v): nothing to form
    short, long = (a, b) if len(a) <= len(b) else (b, a)
    if (short, long) in BLOCK or (long, short) in BLOCK:
        continue
    if derived(short, long):
        kept.add(((a, pa), (b, pb)))
for a, pa, b, pb in IRREGULAR:
    if a in common and b in common:
        kept.add(tuple(sorted([(a, pa), (b, pb)])))

adj = collections.defaultdict(set)
for (a, pa), (b, pb) in kept:
    adj[f'{a}/{pa}'].add(f'{b}/{pb}')
    adj[f'{b}/{pb}'].add(f'{a}/{pa}')
data = {'v': 1, 'source': 'WordNet 3.0 (Princeton), see LICENSE-WORDNET.txt', 'forms': {k: sorted(v) for k, v in sorted(adj.items())}}
json.dump(data, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('edges', len(kept), 'forms', len(adj))
