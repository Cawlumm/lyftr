#!/usr/bin/env python3
"""The mascot's face layers and drawn movements, into the app.

  mascot-art.py stand-in      cuts temporary face layers out of the pictures the app already has
  mascot-art.py take DIR      copies the drawn art in DIR (face/face.json, face/*.webp, move/moves.json, move/*.webp,
                              gear/gear.json, gear/*.webp) over it
  mascot-art.py jokes DIR     copies the jokes in DIR (jokes.json, NAME-N.webp, NAME-N.ITEM.webp); DIR is all of them
  mascot-art.py write         only writes the two lists again

All end by writing src/components/mascot/art.generated.ts and gear.generated.ts, the only lists of what exists."""
import json, os, re, shutil, sys

APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT, BRAND = APP + '/assets/mascot', APP + '/assets/brand'
TS = APP + '/src/components/mascot/art.generated.ts'
GEAR_TS = APP + '/src/components/mascot/gear.generated.ts'
# Where each base picture is cut out of the drawn square (21-gear/kit/poses_kit.py): left, top, side.
CUTS = {'lookup': (.17448, .19246, .625), 'stand': (.17448, .19246, .625), 'buddy': (.1875, .1875, .625), 'rest': (.18920, .21740, .625)}
LOOK = CUTS['lookup']


def stand_in():
    """Eyes and brows found by hand on the 600 px grid of each picture."""
    import numpy as np
    from PIL import Image, ImageDraw, ImageFilter
    # eyes: (cx, cy, rx, ry), iris: (cx, cy, r), brows: (left, top, right, bottom)
    at = {
        'lookup': dict(eyes=[(207, 262, 23, 34), (313, 261, 37, 36)], iris=[(208, 257, 19), (301, 255, 22)], brows=[(217, 184, 244, 202), (319, 181, 369, 209)]),
        'buddy': dict(eyes=[(228, 300, 33, 37), (356, 306, 33, 37)], iris=[(231, 303, 23), (352, 308, 23)], brows=[(199, 221, 249, 248), (343, 227, 395, 254)]),
        'key': dict(eyes=[(264, 298, 33, 37), (392, 306, 33, 37)], iris=[(261, 301, 23), (388, 308, 23)], brows=[]),
    }
    ink = (24, 40, 92, 255)
    os.makedirs(OUT + '/face', exist_ok=True)
    data = {}
    for pose, spec in at.items():
        base = Image.open('%s/mascot-%s.webp' % (BRAND, pose)).convert('RGBA')
        canvas = base.width
        k = canvas / 600
        px = np.array(base).astype('f4')
        yy, xx = np.mgrid[0:canvas, 0:canvas]
        oval = lambda cx, cy, rx, ry: ((xx - cx * k) / (rx * k)) ** 2 + ((yy - cy * k) / (ry * k)) ** 2 <= 1

        def filled(mask):
            """The felt round a hole, drawn into it, with its grain put back."""
            work = px[..., :3].copy()
            ys, xs = np.where(mask)
            pad = 8
            sl = (slice(ys.min() - pad, ys.max() + pad), slice(xs.min() - pad, xs.max() + pad))
            w, m = work[sl], mask[sl]
            ring = w[~m & (w[..., 1] > 90) & (w[..., 0] < 110)]
            w[m] = ring.mean(0)
            # Dark lid lines and whites next to the hole are not felt: they are filled as well.
            wide = m | (~m & ~((w[..., 1] > 90) & (w[..., 0] < 110)))
            for _ in range(900):
                around = (np.roll(w, 1, 0) + np.roll(w, -1, 0) + np.roll(w, 1, 1) + np.roll(w, -1, 1)) / 4
                w[wide] = around[wide]
            grain = np.random.default_rng(1).normal(0, 5, m.shape)
            w[m] += grain[m][:, None]
            work[sl] = w
            return np.clip(work, 0, 255)

        def cut(rgb, alpha, name, feather=1.2):
            a = Image.fromarray((alpha * 255).astype('u1')).filter(ImageFilter.GaussianBlur(feather * k))
            img = Image.merge('RGBA', (*Image.fromarray(rgb.astype('u1')).split(), a))
            box = a.point(lambda v: 255 if v > 4 else 0).getbbox()
            img.crop(box).save('%s/face/%s.%s.webp' % (OUT, pose, name), quality=82, method=6)
            data.setdefault(pose, {'canvas': canvas})[name] = [box[0], box[1], box[2] - box[0], box[3] - box[1]]

        def lines(img, arcs, width):
            big = Image.new('RGBA', (canvas * 4, canvas * 4), (0, 0, 0, 0))
            d = ImageDraw.Draw(big)
            for (cx, cy, rx, ry, a0, a1) in arcs:
                d.arc([(cx - rx) * k * 4, (cy - ry) * k * 4, (cx + rx) * k * 4, (cy + ry) * k * 4], a0, a1, fill=ink, width=int(width * k * 4))
            big = big.resize((canvas, canvas), Image.LANCZOS)
            out = Image.fromarray(img.astype('u1')).convert('RGBA')
            out.alpha_composite(big)
            return np.array(out)[..., :3]

        eyes = spec['eyes']
        holes = sum((oval(cx, cy, rx + 3, ry + 3) for cx, cy, rx, ry in eyes), np.zeros_like(xx, bool))
        felt = filled(holes)
        cut(lines(felt, [(cx, cy - 6, rx * .8, ry * .5, 20, 160) for cx, cy, rx, ry in eyes], 8), holes, 'eyes-closed')
        cut(lines(felt, [(cx, cy + 16, rx * .8, ry * .55, 200, 340) for cx, cy, rx, ry in eyes], 8), holes, 'eyes-happy')
        lids = holes & (yy < sum(oval(cx, cy, rx + 3, ry + 3) * cy * k for cx, cy, rx, ry in eyes))
        cut(lines(felt, [(cx, cy - 10, rx, 10, 15, 165) for cx, cy, rx, ry in eyes], 6), lids, 'eyes-half', .7)
        # The whites alone, and each iris to move over them.
        blank = px[..., :3].copy()
        all_iris = np.zeros_like(xx, bool)
        for (cx, cy, r), side in zip(spec['iris'], 'rl'):
            m = oval(cx, cy, r + 1, r + 2)
            white = oval(cx, cy, r + 9, r + 10) & ~m & (px[..., 0] > 170) & (px[..., 2] > 150)
            blank[m] = px[..., :3][white].mean(0) if white.sum() > 8 else (232, 228, 218)
            all_iris |= oval(cx, cy, r + 3, r + 4)
            cut(px[..., :3], oval(cx, cy, r, r + 1), 'pupil-' + side, .6)
        cut(blank, all_iris, 'eyes-blank', .8)
        data[pose]['reach'] = [round(6 * k), round(5 * k)]
        if spec['brows']:
            boxes = np.zeros_like(xx, bool)
            for n, ((l, t, r, b), side) in enumerate(zip(spec['brows'], 'rl')):
                inside = (xx >= l * k) & (xx < r * k) & (yy >= t * k) & (yy < b * k)
                dark = inside & (px[..., 1] < 95) & (px[..., 2] > px[..., 0]) & (px[..., 3] > 200)
                soft = np.array(Image.fromarray((dark * 255).astype('u1')).filter(ImageFilter.MaxFilter(5))) > 0
                boxes |= soft
                cut(px[..., :3], dark, 'brow-' + side, .6)
            cut(filled(boxes), boxes, 'brows-blank', .8)
    json.dump(data, open(OUT + '/face/face.json', 'w'), indent=1)


def take(src):
    for part, index in (('face', 'face.json'), ('move', 'moves.json')):
        here = os.path.join(src, part)
        if not os.path.exists(os.path.join(here, index)):
            continue
        os.makedirs(os.path.join(OUT, part), exist_ok=True)
        new = json.load(open(os.path.join(here, index)))
        target = os.path.join(OUT, part, index)
        kept = json.load(open(target)) if os.path.exists(target) else {}
        for name, value in new.items():
            # A pose that was drawn replaces its stand-in as a whole.
            for f in os.listdir(os.path.join(OUT, part)):
                # A movement's own pictures only: `turn` must not take `turn-buddy` with it.
                if re.match(r'%s(\..+|-\d+)\.webp$' % re.escape(name), f):
                    os.remove(os.path.join(OUT, part, f))
            kept[name] = value
        for f in os.listdir(here):
            if f.endswith('.webp'):
                shutil.copy(os.path.join(here, f), os.path.join(OUT, part, f))
        json.dump(kept, open(target, 'w'), indent=1)
    for pose in os.listdir(os.path.join(src, 'base')) if os.path.isdir(os.path.join(src, 'base')) else []:
        new, app = os.path.join(src, 'base', pose), '%s/mascot-%s' % (BRAND, pose)
        # The app's own picture again is not held twice.
        if os.path.exists(app) and open(app, 'rb').read() == open(new, 'rb').read():
            if os.path.exists(OUT + '/base/' + pose):
                os.remove(OUT + '/base/' + pose)
            continue
        os.makedirs(OUT + '/base', exist_ok=True)
        shutil.copy(new, OUT + '/base/' + pose)


def take_gear(src):
    """Only the pictures something in the app shows; the folder is replaced as a whole."""
    here = os.path.join(src, 'gear')
    if not os.path.exists(here + '/gear.json'):
        return
    gear = json.load(open(here + '/gear.json'))
    moves = json.load(open(OUT + '/move/moves.json'))
    bases = {f[len('mascot-'):-5] for f in os.listdir(BRAND) if f.startswith('mascot-')}
    bases |= {f[:-5] for f in (os.listdir(OUT + '/base') if os.path.isdir(OUT + '/base') else [])}
    shutil.rmtree(OUT + '/gear', ignore_errors=True)
    os.makedirs(OUT + '/gear')
    shots = {}

    def shot(name):
        """What one picture wears: a file per thing, None for one out of sight, nothing for one not drawn."""
        if name is None or name not in gear['pictures']:
            return None
        if name not in shots:
            hidden = gear['pictures'][name].get('hidden', [])
            shots[name] = {}
            for item in gear['order']:
                f = '%s.%s.webp' % (name, item)
                if os.path.exists(here + '/' + f):
                    shutil.copy(here + '/' + f, OUT + '/gear/' + f)
                    shots[name][item] = f
                elif item in hidden:
                    shots[name][item] = None
        return shots[name]

    data = {'order': gear['order'], 'poses': {}, 'moves': {}}
    for name in sorted(bases & set(gear['pictures'])):
        data['poses'][name] = shot(name)
    for move, names in gear['moves'].items():
        if move not in moves or len(names) != len(moves[move]['ms']):
            print('WRONG gear for %s: not the frames the app has; left out' % move)
            continue
        data['moves'][move] = [shot(n) for n in names]
    json.dump(data, open(OUT + '/gear/gear.json', 'w'), indent=1)


def take_jokes(src):
    """Each joke is a movement of its own: from standing back to standing. Picture 1 is the still picture itself."""
    jokes = json.load(open(os.path.join(src, 'jokes.json')))
    shutil.rmtree(OUT + '/joke', ignore_errors=True)
    os.makedirs(OUT + '/joke')
    for name, spec in jokes.items():
        for n in set(spec['pictures']) - {1}:
            for f in os.listdir(src):
                if re.match(r'%s-%d(\.[a-z]+)?\.webp$' % (re.escape(name), n), f):
                    shutil.copy(os.path.join(src, f), OUT + '/joke/' + f)
    json.dump(jokes, open(OUT + '/joke/jokes.json', 'w'), indent=1)


def read_jokes():
    path = OUT + '/joke/jokes.json'
    return json.load(open(path)) if os.path.exists(path) else {}


def write_gear():
    path = OUT + '/gear/gear.json'
    data = json.load(open(path)) if os.path.exists(path) else {'order': ['belt', 'bag', 'patch', 'medal', 'headband'], 'poses': {}, 'moves': {}}
    for name, spec in read_jokes().items():
        stand = data['poses'].get(spec['base'])
        def shot(n):
            if n == 1:
                return stand
            out = {}
            for g in data['order']:
                if os.path.exists('%s/joke/%s-%d.%s.webp' % (OUT, name, n, g)):
                    out[g] = '../joke/%s-%d.%s.webp' % (name, n, g)
                elif g in spec.get('hidden', {}).get(str(n), []):
                    out[g] = None
            return out
        data['moves'][name] = [shot(n) for n in spec['pictures']]

    def ts(shot):
        if shot is None:
            return 'null'
        return '{ %s }' % ', '.join('%s: %s' % (k, 'null' if f is None else "require('../../../assets/mascot/gear/%s')" % f) for k, f in shot.items())

    key = lambda k: k if k.isidentifier() else "'%s'" % k
    lines = ['// Written by scripts/mascot-art.py. Do not edit: run it again.', "import type { GearData } from './gear'", '', 'export const MASCOT_GEAR: GearData = {',
             '  order: [%s],' % ', '.join("'%s'" % g for g in data['order']), '  poses: {']
    lines += ['    %s: %s,' % (key(k), ts(v)) for k, v in data['poses'].items()]
    lines += ['  },', '  moves: {']
    for move, shots in data['moves'].items():
        lines += ['    %s: [' % key(move)] + ['      %s,' % ts(v) for v in shots] + ['    ],']
    lines += ['  },', '}', '']
    open(GEAR_TS, 'w').write('\n'.join(lines))


def write():
    req = lambda path: "require('../../../assets/%s')" % path
    face = json.load(open(OUT + '/face/face.json')) if os.path.exists(OUT + '/face/face.json') else {}
    moves = json.load(open(OUT + '/move/moves.json')) if os.path.exists(OUT + '/move/moves.json') else {}
    lines = ['// Written by scripts/mascot-art.py. Do not edit: run it again.', "import type { ArtData } from './art'", '', 'export const MASCOT_ART: ArtData = {', '  cuts: {']
    lines += ["    %s: [%s]," % (p, ', '.join(map(str, c))) for p, c in CUTS.items()]
    lines += ['  },', '  bases: {']
    for f in sorted(os.listdir(OUT + '/base')) if os.path.isdir(OUT + '/base') else []:
        if f.endswith('.webp'):
            lines.append('    %s: %s,' % (f[:-5], req('mascot/base/' + f)))
    lines += ['  },', '  faces: {']
    for pose, spec in sorted(face.items()):
        canvas, reach = spec['canvas'], spec.get('reach', [0, 0])
        share = lambda v: round(v / canvas, 5)
        room = ' room: [%s],' % ', '.join(str(share(v)) for v in spec['room']) if 'room' in spec else ''
        lines.append('    %s: { reach: [%s, %s],%s layers: {' % (pose, share(reach[0]), share(reach[1]), room))
        for layer, box in sorted(spec.items()):
            if layer in ('canvas', 'reach', 'room') or not os.path.exists('%s/face/%s.%s.webp' % (OUT, pose, layer)):
                continue
            lines.append("      '%s': { src: %s, box: [%s] }," % (layer, req('mascot/face/%s.%s.webp' % (pose, layer)), ', '.join(str(share(v)) for v in box)))
        lines.append('    } },')
    lines += ['  },', '  frames: {']
    for name, spec in sorted(moves.items()):
        files = ['mascot/move/%s-%d.webp' % (name, i + 1) for i in range(len(spec['ms']))]
        files = [f for f in files if os.path.exists(APP + '/assets/' + f)]
        if len(files) != len(spec['ms']):
            print('WRONG %s: %d times, %d pictures; left out' % (name, len(spec['ms']), len(files)))
            continue
        lift = ' lift: [%s],' % ', '.join(map(str, spec['lift'])) if 'lift' in spec else ''
        ends = ''.join(" %s: '%s'," % (k, spec[k]) for k in ('from', 'to') if k in spec)
        key = name if name.isidentifier() else "'%s'" % name
        lines.append('    %s: { ms: [%s], cut: [%s],%s%s files: [' % (key, ', '.join(map(str, spec['ms'])), ', '.join(map(str, spec.get('cut', LOOK))), lift, ends))
        lines += ['      %s,' % req(f) for f in files]
        lines.append('    ] },')
    jokes = read_jokes()
    for name, spec in jokes.items():
        x, y, side = CUTS[spec['base']]
        left, top, wide = spec['box']
        cut = lambda n: (x, y, side) if n == 1 else (round(x + left * side, 5), round(y + top * side, 5), round(wide * side, 5))
        pictures = ['mascot/base/%s.webp' % spec['base'] if n == 1 else 'mascot/joke/%s-%d.webp' % (name, n) for n in spec['pictures']]
        key = name if name.isidentifier() else "'%s'" % name
        lines.append("    %s: { ms: [%s], cut: [%s], lift: [%s], from: '%s', to: '%s', cuts: [%s], files: [" % (
            key, ', '.join(map(str, spec['ms'])), ', '.join(map(str, cut(2))), ', '.join(map(str, spec['lift'])), spec['base'], spec['base'],
            ', '.join('[%s]' % ', '.join(map(str, cut(n))) for n in spec['pictures'])))
        lines += ['      %s,' % req(f) for f in pictures]
        lines.append('    ] },')
    lines += ['  },', '  jokes: [%s],' % ', '.join("'%s'" % n for n in jokes), '}', '']
    open(TS, 'w').write('\n'.join(lines))


if __name__ == '__main__':
    if sys.argv[1:2] == ['stand-in']:
        stand_in()
    elif sys.argv[1:2] == ['take'] and len(sys.argv) == 3:
        take(sys.argv[2])
        take_gear(sys.argv[2])
    elif sys.argv[1:2] == ['jokes'] and len(sys.argv) == 3:
        take_jokes(sys.argv[2])
    elif sys.argv[1:2] != ['write']:
        sys.exit(__doc__)
    write()
    write_gear()
