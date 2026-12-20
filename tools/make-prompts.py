#!/usr/bin/env python3
"""Builds app/src/main/assets/web/prompts.js (the Telephone Doodle drawing prompts) from tools/prompts/*.txt.

  python3 tools/make-prompts.py            # writes prompts.js and prints a report
  python3 tools/make-prompts.py --check    # only reports (does not write)

Sources:
  original.txt, scenes-*.txt   hand-written prompts: emoji | text
  subjects.txt x activities.txt, subjects.txt x places.txt   silly combinations built from parts
Everything is de-duplicated, kept family friendly (word check below) and limited to emoji that
Android TVs from about 2017 (Android 8, Unicode 10) can draw. The output is the same every run.
"""
import glob
import os
import random
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'prompts')
OUT = os.path.join(HERE, '..', 'app', 'src', 'main', 'assets', 'web', 'prompts.js')

ACTIVITY_PER_SUBJECT = 6
PLACE_PER_SUBJECT = 2
MAX_LEN = 50          # characters; keeps the text on one or two lines on a phone

# Emoji that older TVs cannot draw, and the nearest ones that they can.
SWAP = {'🪐': '🌍', '🧺': '📦', '🛹': '🛴', '🧁': '🍰', '🦜': '🐦', '🥤': '🥛', '🧲': '❄️', '🛼': '🛴', '🪁': '🎏',
        '🧪': '🔬', '🧮': '✏️', '🧼': '🛁', '🧹': '🏠', '🤿': '🌊', '🧊': '⛄', '🩺': '❤️'}

# Words that must never appear in a prompt (whole words).
BAD = set('''dead death die dies dying kill blood bloody gun guns shoot shot sword knife knives beer wine drunk drink
toilet poo poop wee pee bum fart sexy naked bikini smoke smoking cigarette gamble gambling war bomb hospital devil
demon scary monster fight fighting punch hit hurt cry crying blind ugly stupid fat'''.split())
OK_PHRASES = ['knife and fork', 'snowball fight', 'hit a six', 'hitting a six']

PERSONS = {'👶', '👴', '👵', '👦', '👧', '🤴', '👸', '🧚', '🧜', '🧙', '🧝', '💂', '👮', '👷', '🤡', '🎅', '🤠'}
PERSON_NOT = ('shower', 'bath', 'sleeping in a bed', 'bedroom')


def allowed(cp):
    return (cp in (0xFE0F, 0x20E3)
            or 0x2190 <= cp <= 0x2BFF
            or 0x1F300 <= cp <= 0x1F64F
            or 0x1F680 <= cp <= 0x1F6C5
            or 0x1F6CB <= cp <= 0x1F6D4
            or 0x1F6E0 <= cp <= 0x1F6EC
            or 0x1F6F0 <= cp <= 0x1F6F8
            or 0x1F910 <= cp <= 0x1F93E
            or 0x1F940 <= cp <= 0x1F94C
            or 0x1F950 <= cp <= 0x1F96B
            or 0x1F980 <= cp <= 0x1F997
            or cp == 0x1F9C0
            or 0x1F9D0 <= cp <= 0x1F9E6)


def fix_emoji(e):
    for k, v in SWAP.items():
        e = e.replace(k, v)
    return e


def emoji_ok(e):
    return all(allowed(ord(c)) for c in e) and '\u200d' not in e


def read(path):
    rows = []
    with open(path, encoding='utf-8') as f:
        for line in f:
            line = line.rstrip('\n')
            if not line.strip() or line.lstrip().startswith('#') or '|' not in line:
                continue
            rows.append([p.strip() for p in line.split('|')])
    return rows


def norm(t):
    t = t.lower()
    t = re.sub(r"[^a-z0-9 ]", '', t)
    t = re.sub(r'^(a|an|the) ', '', t)
    return re.sub(r'\s+', ' ', t).strip()


def cap(t):
    return t[0].upper() + t[1:]


def clash(subject, keys):
    s = subject.lower()
    return any(k and k in s for k in keys.split(',')) if keys else False


def main():
    check_only = '--check' in sys.argv
    problems = []
    seen = set()
    prompts = []   # [emoji, text, origin]
    rng = random.Random(2026)

    def add(e, t, origin):
        e = fix_emoji(e)
        t = re.sub(r'\s+', ' ', t).strip()
        if not emoji_ok(e):
            problems.append('emoji not safe: %s  %s (%s)' % (e, t, origin))
            return
        low = t.lower()
        for ph in OK_PHRASES:
            low = low.replace(ph, '')
        bad = [w for w in re.findall(r"[a-z']+", low) if w in BAD]
        if bad:
            problems.append('word %s in: %s' % (bad, t))
            return
        if re.match(r'^(a |an |the )?(santa|princess|prince|king|queen|wizard|fairy|mermaid|elf|genie|girl|boy|baby|granny|grandad|clown|builder|police officer|royal guard|cowboy|teacher|someone|everyone)\b', low) and re.search(r'\b(bath|shower)\b', low):
            problems.append('people in the bath/shower, left out: %s' % t)
            return
        if len(t) > MAX_LEN:
            problems.append('too long (%d): %s' % (len(t), t))
            return
        k = norm(t)
        if k in seen:
            return
        seen.add(k)
        prompts.append([e, t, origin])

    hand = 0
    for path in [os.path.join(SRC, 'original.txt')] + sorted(glob.glob(os.path.join(SRC, 'scenes-*.txt'))):
        for row in read(path):
            if len(row) >= 2:
                before = len(prompts)
                add(row[0], row[1], os.path.basename(path))
                hand += len(prompts) - before

    subjects = [(fix_emoji(r[0]), r[1]) for r in read(os.path.join(SRC, 'subjects.txt'))]
    acts = [(fix_emoji(r[0]), r[1], r[2] if len(r) > 2 else '') for r in read(os.path.join(SRC, 'activities.txt'))]
    places = [(fix_emoji(r[0]), r[1], r[2] if len(r) > 2 else '') for r in read(os.path.join(SRC, 'places.txt'))]
    for group in (subjects, acts, places):
        for g in group:
            if not emoji_ok(g[0]):
                problems.append('emoji not safe in parts: %s' % (g,))
    subjects = [s for s in subjects if emoji_ok(s[0])]
    acts = [a for a in acts if emoji_ok(a[0])]
    places = [p for p in places if emoji_ok(p[0])]

    def both(a, b):
        return a if a == b else a + b

    def build(items, per, origin, banned_for_person, text_of):
        use = {i: 0 for i in range(len(items))}
        for se, st in subjects:
            person = se in PERSONS
            order = list(range(len(items)))
            rng.shuffle(order)
            order.sort(key=lambda i: use[i])
            made = 0
            for i in order:
                it = items[i]
                if clash(st, it[2]):
                    continue
                if person and any(b in it[1] for b in banned_for_person):
                    continue
                before = len(prompts)
                add(both(se, it[0]), cap(st + ' ' + text_of(it)), origin)
                if len(prompts) > before:
                    use[i] += 1
                    made += 1
                    if made >= per:
                        break

    n0 = len(prompts)
    build(acts, ACTIVITY_PER_SUBJECT, 'subject+activity', PERSON_NOT, lambda a: a[1])
    n1 = len(prompts)
    build(places, PLACE_PER_SUBJECT, 'subject+place', PERSON_NOT, lambda p: p[1])
    n2 = len(prompts)

    print('hand-written: %d, subject+activity: %d, subject+place: %d, total: %d' % (hand, n1 - n0, n2 - n1, len(prompts)))
    for p in problems:
        print('  skipped -', p)
    print('lengths: max %d' % max(len(p[1]) for p in prompts))

    # Stable order that mixes the sources, so the file reads as a jumble rather than in blocks.
    rng2 = random.Random(7)
    rng2.shuffle(prompts)

    if check_only:
        return
    lines = ['// Telephone Doodle drawing prompts: [emoji hint, text]. %d of them.' % len(prompts),
             '// GENERATED by tools/make-prompts.py from tools/prompts/*.txt. Edit those, not this file.',
             '(function () {',
             '  var CC = (window.CC = window.CC || {});',
             '  CC.PROMPTS = [']
    for e, t, _ in prompts:
        lines.append('    [%s, %s],' % (js(e), js(t)))
    lines[-1] = lines[-1].rstrip(',')
    lines += ['  ];', '})();', '']
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write('\n'.join(lines))
    print('wrote', os.path.normpath(OUT), os.path.getsize(OUT), 'bytes')


def js(s):
    return "'" + s.replace('\\', '\\\\').replace("'", "\\'") + "'"


if __name__ == '__main__':
    main()
