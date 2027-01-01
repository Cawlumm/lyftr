#!/usr/bin/env python3
"""The moving exercise figures, into the app.

  exercise-figures.py take DIR     takes the figures in DIR (transparent, square), and writes the list
  exercise-figures.py write        only writes the list of figures again

Run it again whenever figures were added or redrawn: one that has not changed gives the same files. A file is named
after the catalogue's slug, or after a move of the goal plans (with an underscore). Each gives three pictures in
assets/figures: <slug>.avif moves, still/<slug>.webp is its first picture, and row/<slug>.webp is that picture cut
close, for lists. A figure nothing in the app would show is left out and named.

DIR holds a figure in one of two forms:
  <slug>.avif and <slug>-still.webp   720 px, both go in as they are. Without the .avif it is a pose that is held
  <slug>.webp                         360 px, the first form, for those not made again yet. It moves as a WebP in the
                                      app too, and never takes the place of the sharp form

Ends by writing src/components/figures/figures.generated.ts, the only list of what exists, and the browser's short
form of it (scripts/web-figures.mjs). It finds a figure by the
exercise's lasting catalogue id, never by its name."""
import io, json, os, shutil, subprocess, sys

from PIL import Image

APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = APP + '/assets/figures'
TS = APP + '/src/components/figures/figures.generated.ts'
CATALOGUE = APP + '/assets/exercises.json'

# Drawn twice: the goal plans use the catalogue's.
DOUBLES = {'row', 'floor_pushup', 'pullup', 'pullup_rich'}
# Being redrawn. Take the line out and run again.
WAITING = set()
# Exercises the catalogue has twice under two names, or on another make of machine: the one drawing is for both.
# Only where grip, gear and sides are the same. One arm at a time is not the same as both together.
SHARED = {
    'ez-bar-skullcrusher': 'lying-triceps-press',
    'incline-push-up': 'bench_pushup',
    'leverage-chest-press': 'machine-bench-press',
    'leverage-shoulder-press': 'machine-shoulder-military-press',
    'machine-bicep-curl': 'machine-preacher-curls',
    'split-squat-with-dumbbells': 'bulgarian-split-squat',
    'triceps-overhead-extension-with-rope': 'cable-rope-overhead-triceps-extension',
}
# Moves of the goal plans with a figure of their own.
MOVES = {'wall_pushup', 'counter_pushup', 'sofa_pushup', 'bench_pushup', 'low_step_pushup', 'knee_pushup',
         'feet_hang', 'hang', 'scap_pull', 'top_hold', 'lowering', 'assisted_pullup'}
# Up to KEEP a file goes in as it is: a second encoding costs more sharpness than it saves.
KEEP, AIM, BEST, LEAST = 182_000, 165_000, 75, 55
ROW = 160
SHARP = 720


def frames(path):
    im = Image.open(path)
    out, times = [], []
    for i in range(getattr(im, 'n_frames', 1)):
        im.seek(i)
        im.load()
        out.append(im.convert('RGBA'))
        times.append(im.info.get('duration') or 0)
    return out, times


def smaller(path, pictures, times):
    """The file's own bytes, or a smaller one in the best quality that meets the aim."""
    with open(path, 'rb') as f:
        best = f.read()
    if len(best) <= KEEP:
        return best
    for quality in range(BEST, LEAST - 1, -10):
        if len(best) <= AIM:
            break
        b = io.BytesIO()
        pictures[0].save(b, 'WEBP', save_all=True, append_images=pictures[1:], duration=times, loop=0, quality=quality, method=4)
        if b.tell() < len(best):
            best = b.getvalue()
    return best


def same(a, b):
    if not os.path.exists(b) or os.path.getsize(a) != os.path.getsize(b):
        return False
    with open(a, 'rb') as f, open(b, 'rb') as g:
        return f.read() == g.read()


def close(picture):
    """The figure cut to a square with a little air, so it reads at the size of a thumbnail."""
    left, top, right, bottom = picture.getchannel('A').point(lambda a: 255 if a > 24 else 0).getbbox()
    side = max(right - left, bottom - top) * 1.08
    x, y = (left + right) / 2, (top + bottom) / 2
    box = [round(v) for v in (x - side / 2, y - side / 2, x + side / 2, y + side / 2)]
    # Pasted, not cropped with a box over the edge, so the air outside is transparent.
    ground = Image.new('RGBA', (box[2] - box[0], box[3] - box[1]))
    ground.paste(picture, (-box[0], -box[1]))
    return ground.resize((ROW, ROW), Image.LANCZOS)


def ids():
    with open(CATALOGUE) as f:
        return {e['slug']: e['id'] for e in json.load(f)['exercises']}


def take_sharp(source, slug):
    """The loop and its first picture as they were made. True if the figure moves."""
    still, loop = '%s/%s-still.webp' % (source, slug), '%s/%s.avif' % (source, slug)
    with Image.open(still) as picture:
        picture.load()
        close(picture.convert('RGBA')).save('%s/row/%s.webp' % (OUT, slug), 'WEBP', quality=80, method=6)
    shutil.copyfile(still, '%s/still/%s.webp' % (OUT, slug))
    moves = os.path.exists(loop)
    if moves:
        shutil.copyfile(loop, '%s/%s.avif' % (OUT, slug))
    for old in ['.webp'] + ([] if moves else ['.avif']):
        if os.path.exists(OUT + '/' + slug + old):
            os.remove(OUT + '/' + slug + old)
    return moves


def is_sharp(slug):
    """Whether the app has it in the sharp form. A held pose has no loop to tell by, so its size says it."""
    still = '%s/still/%s.webp' % (OUT, slug)
    if os.path.exists('%s/%s.avif' % (OUT, slug)):
        return True
    if not os.path.exists(still):
        return False
    with Image.open(still) as picture:
        return picture.width >= SHARP


def take(source):
    known = set(ids()) | MOVES | set(SHARED.values())
    for folder in ('', '/still', '/row'):
        os.makedirs(OUT + folder, exist_ok=True)
    left, unread, kept, before, after = [], [], [], 0, 0
    names = sorted(os.listdir(source))
    sharp = {n[:-len('-still.webp')] for n in names if n.endswith('-still.webp')}
    for slug in sorted({n[:-5] for n in names if n.endswith('.avif')} - sharp):
        print('NOT TAKEN, has no %s-still.webp: %s' % (slug, slug))
    for slug in sorted(sharp - DOUBLES - WAITING):
        if slug not in known:
            left.append(slug)
            continue
        try:
            if take_sharp(source, slug):
                size = os.path.getsize('%s/%s.avif' % (source, slug))
                before, after = before + size, after + size
        except OSError:
            unread.append(slug)
    for name in names:
        slug, ext = os.path.splitext(name)
        if ext != '.webp' or name.endswith('-still.webp') or slug in sharp or slug in DOUBLES or slug in WAITING:
            continue
        if slug not in known:
            left.append(slug)
            continue
        if is_sharp(slug):
            kept.append(slug)
            continue
        path = os.path.join(source, name)
        moving = '%s/%s' % (OUT, name)
        if same(path, moving) and os.path.exists('%s/row/%s' % (OUT, name)):
            before, after = before + os.path.getsize(path), after + os.path.getsize(moving)
            continue
        try:
            pictures, times = frames(path)
        except OSError:
            # Being written just now, or broken: what the app has stays.
            unread.append(slug)
            continue
        pictures[0].save('%s/still/%s' % (OUT, name), 'WEBP', quality=80, method=6)
        close(pictures[0]).save('%s/row/%s' % (OUT, name), 'WEBP', quality=80, method=6)
        if len(pictures) > 1:
            data = smaller(path, pictures, times)
            before, after = before + os.path.getsize(path), after + len(data)
            with open(moving, 'wb') as f:
                f.write(data)
        elif os.path.exists(moving):
            os.remove(moving)
    print('moving: %.1f MB, from %.1f MB' % (after / 1e6, before / 1e6))
    if unread:
        print('NOT READ, run again: ' + ', '.join(unread))
    if kept:
        print('the app has them sharper, not taken: ' + ', '.join(kept))
    if left:
        print('left out, no exercise in the catalogue has it: ' + ', '.join(left))


def write():
    slugs = sorted(f[:-5] for f in os.listdir(OUT + '/row') if f.endswith('.webp'))
    known = ids()
    at = '../../../assets/figures/'
    lines = ['// Written by scripts/exercise-figures.py. Do not edit.', '', 'export const FIGURES = {']
    for s in slugs:
        ext = next((e for e in ('avif', 'webp') if os.path.exists('%s/%s.%s' % (OUT, s, e))), None)
        moving = ", moving: require('%s%s.%s')" % (at, s, ext) if ext else ''
        lines.append("  '%s': { row: require('%srow/%s.webp'), still: require('%sstill/%s.webp')%s }," % (s, at, s, at, s, moving))
    lines += ['}', '', '/** By the lasting id of the catalogue exercise. */', 'export const BY_UID: Record<string, keyof typeof FIGURES> = {']
    lines += ["  '%s': '%s'," % (known[s], s) for s in slugs if s in known]
    lines += ["  '%s': '%s'," % (known[s], f) for s, f in sorted(SHARED.items()) if s not in slugs and f in slugs]
    os.makedirs(os.path.dirname(TS), exist_ok=True)
    with open(TS, 'w') as f:
        f.write('\n'.join(lines + ['}', '']))
    size = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(OUT) for f in fs)
    subprocess.run(['node', APP + '/scripts/web-figures.mjs', 'write'], check=True)
    print('%d figures, %.1f MB in all' % (len(slugs), size / 1e6))


if len(sys.argv) == 3 and sys.argv[1] == 'take':
    take(sys.argv[2])
    write()
elif sys.argv[1:] == ['write']:
    write()
else:
    sys.exit(__doc__)
