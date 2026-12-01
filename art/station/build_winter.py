# Wayside Station's second set of Christmas models, and its four-faced clock, built in Blender.
#   "C:/Program Files/Blender Foundation/Blender 4.3/blender.exe" -b --factory-startup --python art/station/build_winter.py
# Add "-- --look" to render every model from four sides into art/station/look/.
#
# Saves   art/station/winter.blend            (everything, to open and edit)
#         art/station/winter_paint.jpg        (the painted tiles; its tiles are painted here)
#         art/station/winter_flakes.png       (the paper snowflakes' cut-outs)
#         art/station/winter_nutcracker.jpg   (GameCommon's nutcracker paint, its colours put in)
#         art/station/winter_meta.json        (copied into src/station/christmasMeta.ts)
# Exports public/models/ChristmasWinter.glb   (the season's: poinsettia, snowmen, globe, tree...)
#         public/models/StationClock.glb      (the clock, up all year; its ribbon is in the first)
#
# Colour is painted into pictures, one material "Painted" for nearly everything. The tall tree and
# the lamp post's garland are the first set's firs (build_christmas.py's own functions, read
# from it below), so they are coloured by the point as those are, on its material "Xmas".
# Blender is Z up with the front facing -Y.
import bpy, bmesh, math, random, json, os, sys, subprocess
import numpy as np
from mathutils import Vector, Matrix, Euler
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
LOOK = "--look" in sys.argv
NUTCRACKERS = r"C:\Projects\GameCommon\godot\nutcracker\files\nutcracker"

BULBS = r"C:\Projects\GameCommon\godot\christmas-lights\files\christmas_lights\models\christmas_lights.glb"

# The first set's helpers (Prop, fir_tree, inside_out, the colours, the Xmas and Glow materials):
# everything in its script before its first prop. It also empties the scene.
source = open(os.path.join(HERE, "build_christmas.py"), encoding="utf-8").read()
exec(compile(source[: source.index("\nprops = []")], "build_christmas.py (helpers)", "exec"))
rng = random.Random(41)
nrng = np.random.default_rng(5)

# --- the painted tiles ----------------------------------------------------------------------
SIZE, TILES = 1024, 4
CELL = SIZE // TILES
V, U = np.mgrid[0:CELL, 0:CELL] / (CELL - 1.0)  # V up the tile, U along it


def rgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def blend(a, b, t):
    t = np.clip(t, 0, 1)[..., None]
    return a * (1 - t) + b * t


def flat(h):
    return np.ones((CELL, CELL, 3)) * rgb(h)


def noise(nx, ny, seed=0):
    g = np.random.default_rng(seed).random((ny + 1, nx + 1))
    x, y = U * nx, V * ny
    x0, y0 = np.minimum(x.astype(int), nx - 1), np.minimum(y.astype(int), ny - 1)
    fx, fy = x - x0, y - y0
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    return (g[y0, x0] * (1 - fx) + g[y0, x0 + 1] * fx) * (1 - fy) + (g[y0 + 1, x0] * (1 - fx) + g[y0 + 1, x0 + 1] * fx) * fy


def cells(n, seed):
    """Painted facets: a random shade for each nearest point, as a palette knife leaves"""
    r = np.random.default_rng(seed)
    pts, shades = r.random((n, 2)), r.random(n)
    d = (U[..., None] - pts[:, 0]) ** 2 + (V[..., None] - pts[:, 1]) ** 2
    return shades[np.argmin(d, axis=-1)]


def veined(dark, mid, light, vein):
    # along the leaf is U (0 its stalk, 1 its tip); across is V, its fold down the middle
    across = np.abs(V - 0.5) * 2
    c = blend(rgb(dark), flat(mid), 0.25 + 0.75 * U + 0.2 * (noise(8, 8, 3) - 0.5))
    c = blend(c, flat(light), 0.55 * np.exp(-((across - 0.45) / 0.25) ** 2))
    c = blend(c, flat(dark), 0.75 * np.clip((across - 0.72) / 0.28, 0, 1))
    ribs = np.abs(((U - across * 0.42) * 7) % 1 - 0.5) * 2
    c = blend(c, flat(vein), 0.6 * np.exp(-((1 - ribs) / 0.13) ** 2) * (across < 0.9))
    c = blend(c, flat(dark), 0.9 * np.exp(-(across / 0.11) ** 2))
    return blend(c, flat(vein), 0.95 * np.exp(-(across / 0.045) ** 2))


def knit(a, b=None, bands=7):
    c = flat(a)
    if b:
        c = np.where(((U * bands).astype(int) % 2)[..., None] == 1, rgb(b), c)
    stitch = np.abs(((V * 12 + np.abs((U * 40) % 1 - 0.5)) % 1) - 0.5) * 2
    return c * (0.74 + 0.34 * stitch)[..., None]


def worn(base, light, dark, seed, grainy=(3, 24)):
    c = flat(base)
    c = blend(c, flat(light), (noise(*grainy, seed) - 0.45) * 1.5)
    return blend(c, flat(dark), (noise(grainy[0] * 2, grainy[1] * 2, seed + 1) - 0.6) * 1.8)


SWATCHES = {}


def swatches(colours):
    c = np.zeros((CELL, CELL, 3))
    n = 4
    s = CELL // n
    for i, (name, h) in enumerate(colours.items()):
        x, y = i % n, i // n
        c[y * s:(y + 1) * s, x * s:(x + 1) * s] = rgb(h)
        SWATCHES[name] = (x, y)
    return c * (0.95 + 0.08 * noise(30, 30, 8))[..., None]


snow_tile = blend(flat("#f5f8fc"), flat("#b9cfe6"), 0.75 * cells(70, 1) ** 1.6)
snow_tile = blend(snow_tile, flat("#8fb0d4"), 0.5 * (cells(45, 2) > 0.8) * np.clip(1 - V * 1.4, 0, 1))
foil = blend(flat("#9fb5aa"), flat("#eef6ef"), cells(60, 9) ** 1.4)
foil = blend(foil, flat("#5f7c72"), 0.8 * (cells(80, 10) > 0.8))
velvet = blend(flat("#c01f2b"), flat("#6d0c18"), 0.5 + 0.5 * np.sin(U * 25 + noise(4, 4, 11) * 3))
velvet = blend(velvet, flat("#e2525a"), 0.6 * np.exp(-((np.abs(V - 0.5) * 2 - 0.86) / 0.09) ** 2))
soil = blend(flat("#2e2017"), flat("#553b28"), cells(260, 12))
brass = worn("#b98a34", "#f0d07a", "#6b4a18", 13, (3, 10))
wood_tile = worn("#5e3117", "#8d5128", "#35190b", 15, (4, 30))
iron_tile = blend(worn("#24252a", "#4a4b52", "#121316", 17, (8, 8)), flat("#5d5a55"), (cells(90, 19) > 0.93) * 0.6)
fir_tile = blend(flat("#1c4530"), flat("#3b7a4d"), noise(10, 10, 20))
fir_tile = blend(fir_tile, flat("#f3f8ff"), np.clip((V + 0.35 * (noise(12, 4, 21) - 0.5) - 0.42) / 0.12, 0, 1))
ice = blend(flat("#8fc3e8"), flat("#f4fbff"), V * 0.8 + 0.35 * noise(10, 2, 22))
TILE_ART = {
    "bract": veined("#7a0712", "#cf1822", "#ee3f3c", "#f0675a"),
    "leaf": veined("#123a1c", "#22612f", "#3c8745", "#8fbf74"),
    "foil": foil, "velvet": velvet, "soil": soil,
    "stem": worn("#4f8a35", "#83b552", "#2d5a24", 23, (3, 10)),
    "snow": snow_tile,
    "scarf": knit("#b3202a", "#2f7a3c"), "blue": knit("#2f5f9e"),
    "felt": worn("#34363c", "#4e5158", "#1d1e22", 25, (14, 14)),
    "navy": worn("#24345e", "#3a5087", "#151f3c", 27, (14, 14)),
    "wood": wood_tile, "brass": brass, "iron": iron_tile, "fir": fir_tile,
    "swatch": swatches({
        "coal": "#1c1b1e", "carrot": "#e8761e", "yellow": "#f2c832", "holly": "#1f7a35", "berry": "#d81f2c",
        "twig": "#5a3c25", "red": "#a62a24", "cream": "#e3c592", "stone": "#8c6a48", "dark": "#2a1a12",
        "white": "#f4f7fb", "ice1": "#cfe9fa", "ice2": "#f2fbff", "pink": "#e7939b", "gold": "#e6b84a", "iron": "#1e1f23",
    }),
}
TILE_AT = {}
atlas = np.zeros((SIZE, SIZE, 3))
for i, (name, art) in enumerate(TILE_ART.items()):
    x, y = i % TILES, i // TILES
    TILE_AT[name] = (x, y)
    atlas[y * CELL:(y + 1) * CELL, x * CELL:(x + 1) * CELL] = np.clip(art, 0, 1)


def picture(name, pixels, fmt, alpha=False):
    h, w = pixels.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=alpha)
    out = np.ones((h, w, 4), dtype=np.float32)
    out[..., : pixels.shape[2]] = pixels
    img.pixels.foreach_set(out.ravel())
    path = os.path.join(HERE, name + (".jpg" if fmt == "JPEG" else ".png"))
    img.filepath_raw = path
    img.file_format = fmt
    bpy.context.scene.render.image_settings.quality = 90
    img.save()
    bpy.data.images.remove(img)
    loaded = bpy.data.images.load(path, check_existing=False)
    loaded.name = name
    return loaded


def painted(name, img, rough=0.8, mask=False):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    b = next(n for n in t.nodes if n.type == "BSDF_PRINCIPLED")
    tex = t.nodes.new("ShaderNodeTexImage")
    tex.image = img
    t.links.new(tex.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = rough
    m.use_backface_culling = not mask
    if mask:
        # (glTF's alpha MASK: cut where the picture's alpha is under a half)
        cut = t.nodes.new("ShaderNodeMath")
        cut.operation = "GREATER_THAN"
        cut.inputs[1].default_value = 0.5
        t.links.new(tex.outputs["Alpha"], cut.inputs[0])
        t.links.new(cut.outputs[0], b.inputs["Alpha"])
    return m


PAINTED = painted("Painted", picture("winter_paint", atlas, "JPEG"))


def tile_uv(tile, u, v):
    """(u, v) 0..1 in a painted tile (or a swatch), kept off its edges"""
    if tile in SWATCHES:
        sx, sy = SWATCHES[tile]
        tx, ty = TILE_AT["swatch"]
        return ((tx + (sx + 0.3 + 0.4 * u) / 4) / TILES, (ty + (sy + 0.3 + 0.4 * v) / 4) / TILES)
    tx, ty = TILE_AT[tile]
    k = 0.035
    return ((tx + k + (1 - 2 * k) * u) / TILES, (ty + k + (1 - 2 * k) * v) / TILES)


# --- the paper snowflakes --------------------------------------------------------------------
# As they are really made: the paper folded into a twelfth, and bites cut from the folded
# wedge. (r, a): how far out and how far round the wedge, 0 one fold to 1 the other
def flake_tile(design):
    n = 256
    yy, xx = np.mgrid[0:n, 0:n]
    x, y = (xx - n / 2 + 0.5) / (n / 2), (yy - n / 2 + 0.5) / (n / 2)
    r, th = np.hypot(x, y), np.arctan2(y, x)
    wedge = math.pi / 6
    k = np.mod(th, 2 * wedge)
    a = np.where(k > wedge, 2 * wedge - k, k)
    px, py = r * np.cos(a), r * np.sin(a)  # in the wedge: px along the first fold
    along2 = px * math.cos(wedge) + py * math.sin(wedge)
    off2 = np.abs(-px * math.sin(wedge) + py * math.cos(wedge))
    bite1 = lambda at, w, d: (np.abs(px - at) / w + py / d) < 1        # a notch in the first fold
    bite2 = lambda at, w, d: (np.abs(along2 - at) / w + off2 / d) < 1  # in the second
    hole = lambda cx, cy, rad: np.hypot(px - cx, py - cy) < rad
    if design == 0:
        edge = r < 0.96 - 0.3 * (a / wedge)
        cut = bite1(0.3, 0.09, 0.09) | bite1(0.62, 0.13, 0.1) | bite2(0.42, 0.12, 0.1) | bite2(0.2, 0.05, 0.06) | bite1(0.86, 0.045, 0.035)
    elif design == 1:
        edge = r < 0.93 - 0.16 * np.abs(np.sin(a / wedge * math.pi * 1.5))
        cut = hole(0.5, 0.0, 0.1) | bite2(0.62, 0.16, 0.11) | bite1(0.75, 0.07, 0.09) | hole(0.3, 0.13, 0.045) | bite1(0.22, 0.06, 0.06)
    elif design == 2:
        edge = (px < 0.95) & (r < 0.97) & ~bite2(0.95, 0.4, 0.2)
        cut = bite1(0.45, 0.2, 0.07) | bite2(0.36, 0.1, 0.11) | bite1(0.8, 0.09, 0.1) | hole(0.64, 0.2, 0.05) | hole(0.0, 0.0, 0.07)
    else:
        edge = r < 0.7 + 0.27 * np.cos(a / wedge * math.pi * 0.5) ** 3
        cut = bite1(0.66, 0.09, 0.07) | bite1(0.4, 0.1, 0.12) | bite2(0.55, 0.07, 0.07) | bite2(0.28, 0.13, 0.05) | hole(0.0, 0.0, 0.05) | bite1(0.83, 0.05, 0.04)
    alpha = (edge & ~cut).astype(float)
    crease = np.minimum(np.abs(a), np.abs(wedge - a)) * r
    shade = 0.93 + 0.07 * (np.floor(np.mod(th, 2 * math.pi) / wedge) % 2)
    shade = shade - 0.14 * np.exp(-((crease / 0.014) ** 2))
    col = np.stack([shade * 0.975, shade * 0.985, shade], axis=-1)
    return np.concatenate([col, alpha[..., None]], axis=-1)


flakes = np.zeros((512, 512, 4))
for d in range(4):
    flakes[(d // 2) * 256:(d // 2 + 1) * 256, (d % 2) * 256:(d % 2 + 1) * 256] = flake_tile(d)
PAPER = painted("Paper", picture("winter_flakes", flakes, "PNG", alpha=True), 1.0, mask=True)

# --- building with painted tiles --------------------------------------------------------------
OBJECTS = []
REPORT = {}


class Model:
    """Closed parts, each with its painted tile. Each part is checked to face outwards."""

    def __init__(self, name, material=None):
        self.name = name
        self.mats = [material or PAINTED, glow]
        self.v, self.f, self.uv, self.mat, self.smooth = [], [], [], [], []
        self.parts = []

    def add(self, verts, faces, uvs, tile, mat=0, smooth=False, check=True):
        base = len(self.v)
        start = len(self.f)
        self.v += [Vector(v) for v in verts]
        for face, corner in zip(faces, uvs):
            self.f.append([base + i for i in face])
            self.uv.append([tile_uv(tile, *c) if tile else c for c in corner])
            self.mat.append(mat)
            self.smooth.append(smooth)
        self.parts.append((start, len(self.f), check))

    def loop(self, at, right, up, r, thick, tile, segs=5, n=20, along=4, wave=0.0):
        """A closed ring of tube round `at` (it has no ends, so nothing inside it)"""
        at, right, up = Vector(at), Vector(right), Vector(up)
        axis = right.cross(up)
        rings = []
        for i in range(n + 1):
            a = (i % n) / n * math.tau
            out = right * math.cos(a) + up * math.sin(a)
            c = at + out * r + axis * (wave * math.sin(2 * a))
            rings.append([c + (out * math.cos(b) + axis * math.sin(b)) * thick for b in [j / segs * math.tau for j in range(segs)]])
        self.loft(rings, tile, caps=False, along=along, smooth=True)

    def loft(self, rings, tile, caps=True, around=1.0, along=1.0, smooth=False, mat=0, M=None):
        """Rings of points, each joined to the next; capped. U runs along, V round."""
        n, m = len(rings), len(rings[0])
        verts = [(M @ Vector(p)) if M else Vector(p) for ring in rings for p in ring]
        faces, uvs = [], []
        wrap = lambda k: 1 - abs(1 - (k % 2.0))
        for i in range(n - 1):
            for j in range(m):
                k = (j + 1) % m
                faces.append([i * m + j, i * m + k, (i + 1) * m + k, (i + 1) * m + j])
                u0, u1 = wrap(along * i / (n - 1)), wrap(along * (i + 1) / (n - 1))
                v0, v1 = wrap(around * 2 * j / m), wrap(around * 2 * (j + 1) / m)
                uvs.append([(u0, v0), (u0, v1), (u1, v1), (u1, v0)])
        if caps:
            for i, flip in ((0, True), (n - 1, False)):
                order = [i * m + j for j in (reversed(range(m)) if flip else range(m))]
                faces.append(order)
                uvs.append([(0.5 + 0.4 * math.cos(math.tau * k / m), 0.5 + 0.4 * math.sin(math.tau * k / m)) for k in range(m)])
        self.add(verts, faces, uvs, tile, mat, smooth)

    def lathe(self, profile, tile, segs=12, at=(0, 0, 0), rot=(0, 0, 0), around=1.0, wobble=None, smooth=False, scale=(1, 1, 1), mat=0):
        """Turned on a lathe: (radius, height) from bottom to top; its U runs up it"""
        M = Matrix.LocRotScale(Vector(at), Euler(rot), Vector(scale))
        rings = []
        for i, (r, z) in enumerate(profile):
            r = max(r, 1e-4)
            rings.append([(r * (wobble(i, j) if wobble else 1) * math.cos(math.tau * j / segs), r * (wobble(i, j) if wobble else 1) * math.sin(math.tau * j / segs), z) for j in range(segs)])
        self.loft(rings, tile, around=around, smooth=smooth, M=M, mat=mat)

    def tube(self, pts, radius, tile, segs=6, along=1.0, smooth=True, flat=None):
        pts = [Vector(p) for p in pts]
        n = len(pts)
        T = [(pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized() for i in range(n)]
        N = T[0].cross(Vector((0, 0, 1)) if abs(T[0].z) < 0.9 else Vector((1, 0, 0))).normalized()
        rings = []
        for i in range(n):
            N = (N - T[i] * N.dot(T[i])).normalized()
            B = T[i].cross(N)
            r = radius(i / (n - 1)) if callable(radius) else radius
            rings.append([pts[i] + (N * math.cos(math.tau * j / segs) + B * math.sin(math.tau * j / segs)) * r for j in range(segs)])
        self.loft(rings, tile, along=along, smooth=smooth)

    def strip(self, pts, sides, width, thick, tile, along=1.0):
        """A ribbon with thickness along pts; sides: which way its width runs at each point"""
        pts, sides = [Vector(p) for p in pts], [Vector(s).normalized() for s in sides]
        n = len(pts)
        rings = []
        for i in range(n):
            t = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
            s = (sides[i] - t * sides[i].dot(t)).normalized()
            up = t.cross(s)
            w = width(i / (n - 1)) if callable(width) else width
            rings.append([pts[i] + s * (w / 2 * a) + up * (thick / 2 * b) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
        verts = [p for ring in rings for p in ring]
        faces, uvs = [], []
        for i in range(n - 1):
            u0, u1 = (along * i / (n - 1)) % 1.0001, along * (i + 1) / (n - 1)
            u1 = u0 + (u1 - along * i / (n - 1))
            if u1 > 1:
                u0, u1 = u0 - (u1 - 1), 1
            for j, (a, b) in enumerate(((0, 1), (0.98, 1), (1, 0), (0.0, 0.02))):
                k = (j + 1) % 4
                faces.append([i * 4 + j, i * 4 + k, (i + 1) * 4 + k, (i + 1) * 4 + j])
                uvs.append([(u0, a), (u0, b), (u1, b), (u1, a)])
        faces += [[3, 2, 1, 0], [(n - 1) * 4 + j for j in range(4)]]
        uvs += [[(0.1, 0.1), (0.2, 0.1), (0.2, 0.2), (0.1, 0.2)]] * 2
        self.add(verts, faces, uvs, tile)

    def ball(self, r, at, tile, scale=(1, 1, 1), rot=(0, 0, 0), level=1, lumps=0.0, smooth=False, mat=0):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=level, radius=1)
        M = Matrix.LocRotScale(Vector(at), Euler(rot), Vector(scale) * r)
        phase = [rng.random() * 6 for _ in range(3)]
        verts, idx = [], {}
        for i, v in enumerate(bm.verts):
            idx[v] = i
            c = v.co.copy()
            if lumps:
                c *= 1 + lumps * (math.sin(c.x * 4 + phase[0]) + math.sin(c.y * 4 + phase[1]) + math.sin(c.z * 3 + phase[2])) / 3 + lumps * 0.5 * (rng.random() - 0.5)
            verts.append(M @ c)
        faces = [[idx[v] for v in f.verts] for f in bm.faces]
        uvs = [[(0.5 + 0.48 * v.co.x, 0.5 + 0.48 * v.co.z) for v in f.verts] for f in bm.faces]
        bm.free()
        self.add(verts, faces, uvs, tile, mat, smooth)

    def box(self, size, at, tile, rot=(0, 0, 0), mat=0):
        M = Matrix.LocRotScale(Vector(at), Euler(rot), Vector(size))
        c = [(x, y, z) for z in (-0.5, 0.5) for y in (-0.5, 0.5) for x in (-0.5, 0.5)]
        faces = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]
        self.add([M @ Vector(p) for p in c], faces, [[(0, 0), (1, 0), (1, 1), (0, 1)]] * 6, tile, mat)

    def leaf(self, base, out, up, length, width, tile, fold=0.22, droop=0.0, thick=0.003, widest=0.42):
        """A pointed leaf from `base` along `out`, folded along its middle, `up` its top side"""
        out, up = Vector(out).normalized(), Vector(up)
        up = (up - out * up.dot(out)).normalized()
        side = out.cross(up)
        stations = [(0.0, 0.0), (widest * 0.8, 0.94), (0.68, 0.74), (1.0, 0.0)]
        # (a top skin and an underside sharing their edges, the thickness all in the fold)
        line = lambda t: Vector(base) + out * (length * t) + up * (-droop * length * t * t + 0.05 * length * math.sin(t * math.pi))
        verts, at = [line(0)], []
        for t, w in stations[1:-1]:
            half = width / 2 * w
            at.append((len(verts), t, w / 2))
            verts += [line(t) - side * half + up * (half * fold * 2), line(t) + up * thick / 2, line(t) + side * half + up * (half * fold * 2), line(t) - up * thick]
        tip = len(verts)
        verts.append(line(1))
        faces, uvs = [], []

        def skin(mid, flip):
            def face(corners):
                corners = corners[::-1] if flip else corners
                faces.append([c[0] for c in corners])
                uvs.append([c[1] for c in corners])
            row = lambda k: [(at[k][0], (at[k][1], 0.5 - at[k][2])), (at[k][0] + mid, (at[k][1], 0.5)), (at[k][0] + 2, (at[k][1], 0.5 + at[k][2]))]
            first, last = row(0), row(len(at) - 1)
            for j in range(2):
                face([(0, (0, 0.5)), first[j], first[j + 1]])
                for k in range(len(at) - 1):
                    r0, r1 = row(k), row(k + 1)
                    face([r0[j], r1[j], r1[j + 1]])
                    face([r0[j], r1[j + 1], r0[j + 1]])
                face([(tip, (1, 0.5)), last[j + 1], last[j]])

        skin(1, False)
        skin(3, True)
        self.add(verts, faces, uvs, tile)

    def holly(self, at, normal, size, spread=(0.5, 2.6, 4.6)):
        normal = Vector(normal).normalized()
        a = normal.cross(Vector((0, 0, 1)) if abs(normal.z) < 0.9 else Vector((1, 0, 0))).normalized()
        b = normal.cross(a)
        for ang in spread:
            d = a * math.cos(ang) + b * math.sin(ang) + normal * 0.25
            self.leaf(Vector(at), d, normal, size, size * 0.55, "leaf", fold=0.3)
        for k in range(3):
            ang = k * math.tau / 3
            self.ball(size * 0.16, Vector(at) + (a * math.cos(ang) + b * math.sin(ang)) * size * 0.16 + normal * size * 0.14, "berry", smooth=True)

    def bow(self, at, right, up, size, tile="velvet", width=0.3):
        """Two standing loops and a knot; returns where the tails start"""
        at, right, up = Vector(at), Vector(right).normalized(), Vector(up).normalized()
        out = right.cross(up)
        for s in (-1, 1):
            pts = []
            for i in range(13):
                a = 0.18 + i / 12 * (math.tau - 0.36)
                # (a teardrop loop: pinched at the knot, round at its far end)
                r = math.sin(a / 2)
                pts.append(at + right * (s * size * (1 - math.cos(a)) / 2) + up * (size * 0.3 * math.sin(a) * r + size * 0.12 * (1 - math.cos(a)) / 2))
            self.strip(pts, [out] * 13, lambda t: size * width * (0.55 + 0.45 * math.sin(t * math.pi)), size * 0.035, tile)
        self.ball(size * 0.16, at, tile, scale=(1, 1, 1), smooth=True)

    def build(self):
        mesh = bpy.data.meshes.new(self.name)
        # each closed part faces outwards: turned over if most of it faces in, then counted
        bad = total = 0
        for start, end, check in self.parts:
            if not check:
                continue
            for attempt in (0, 1):
                b, n = self.facing(start, end)
                if attempt == 0 and b > n / 2:
                    for i in range(start, end):
                        self.f[i].reverse()
                        self.uv[i].reverse()
                else:
                    break
            bad += b
            total += n
            if b:
                print("INSIDE_OUT part", self.name, start, end, b, n)
        mesh.from_pydata([tuple(v) for v in self.v], [], self.f)
        for m in self.mats:
            mesh.materials.append(m)
        layer = mesh.uv_layers.new(name="UVMap")
        for poly, corner, mat, smooth in zip(mesh.polygons, self.uv, self.mat, self.smooth):
            poly.material_index = mat
            poly.use_smooth = smooth
            for li, c in zip(poly.loop_indices, corner):
                layer.data[li].uv = c
        ob = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(ob)
        OBJECTS.append(ob)
        REPORT[self.name] = {"tris": sum(len(f) - 2 for f in self.f), "inside_out": bad, "of": total,
                             "min": [round(min(v[i] for v in self.v), 3) for i in range(3)],
                             "max": [round(max(v[i] for v in self.v), 3) for i in range(3)]}
        return ob

    def facing(self, start, end):
        tmp = bmesh.new()
        ids = {}
        for f in self.f[start:end]:
            for i in f:
                if i not in ids:
                    ids[i] = tmp.verts.new(self.v[i])
        for f in self.f[start:end]:
            try:
                tmp.faces.new([ids[i] for i in f])
            except ValueError:
                pass
        bmesh.ops.triangulate(tmp, faces=tmp.faces[:])
        tree = BVHTree.FromBMesh(tmp, epsilon=0.0)
        bad = n = 0
        for f in tmp.faces:
            f.normal_update()
            if f.calc_area() < 1e-9:
                continue
            n += 1
            # (a hair off the middle: dead centre of a symmetrical part the ray runs into an edge)
            a, b, c = (v.co for v in f.verts)
            o = a * 0.31 + b * 0.36 + c * 0.33 + f.normal * 1e-6
            hits = 0
            for _ in range(40):
                loc, _no, _i, _d = tree.ray_cast(o, f.normal)
                if loc is None:
                    break
                hits += 1
                o = loc + f.normal * 1e-6
            bad += hits % 2
        tmp.free()
        return bad, n


meta = {}

# --- Poinsettia: five flower heads on their own stems, out of soil, in a foil-wrapped pot ---------
p = Model("PoinsettiaPot")
crumple = [[1 + (rng.random() - 0.5) * 0.12 for _ in range(16)] for _ in range(9)]
flare = [1 + 0.13 * math.sin(j * 1.9) for j in range(16)]
p.lathe([(0.0, 0.0), (0.078, 0.0), (0.09, 0.06), (0.098, 0.11), (0.118, 0.15), (0.142, 0.185), (0.134, 0.186), (0.098, 0.14), (0.0, 0.138)], "foil", 16,
        around=2, wobble=lambda i, j: (flare[j] if i in (5, 6) else 1) * (crumple[5 if i == 6 else i][j] if 0 < i < 7 else 1))
p.lathe([(0.0, 0.13), (0.094, 0.13), (0.09, 0.145), (0.0, 0.152)], "soil", 12)
p.lathe([(0.094, 0.088), (0.107, 0.088), (0.11, 0.112), (0.097, 0.112)], "velvet", 16, around=2)
p.bow((0.0, -0.112, 0.1), (1, 0, 0), (0, 0, 1), 0.07, width=0.34)
for s in (-1, 1):
    p.strip([(0, -0.113, 0.1), (s * 0.018, -0.12, 0.072), (s * 0.034, -0.116, 0.035)], [(1, 0, 0.3 * s)] * 3, 0.02, 0.004, "velvet")

heads = [(Vector((0, 0, 0.43)), Vector((0.05, -0.1, 1)), 0.125)]
for k in range(5):
    a = k * math.tau / 5 + 0.3
    tall = (0.335, 0.365, 0.32, 0.36, 0.345)[k]
    d = Vector((math.cos(a), math.sin(a), 0))
    heads.append((d * 0.125 + Vector((0, 0, tall)), d * 0.95 + Vector((0, 0, 0.75)), 0.107))
for h, (at, facing, size) in enumerate(heads):
    facing = facing.normalized()
    root = Vector((at.x * 0.28, at.y * 0.28, 0.14))
    knee = Vector((at.x * 0.62, at.y * 0.62, at.z * 0.62 + 0.06))
    stem = [root.lerp(knee, t) * (1 - t) + knee.lerp(at, t) * t for t in (0, 0.25, 0.5, 0.75, 1)]
    stem[-1] = at - facing * 0.004
    p.tube(stem, lambda t: 0.0075 - 0.0025 * t, "stem", 6)
    x = facing.cross(Vector((0.3, 0.2, 1) if abs(facing.z) < 0.95 else Vector((1, 0, 0)))).normalized()
    y = facing.cross(x)
    turn = rng.random() * 3
    for count, length, lift, start in ((7, 1.0, -0.12, 0.0), (6, 0.8, 0.22, 0.45), (4, 0.5, 0.62, 0.2)):
        for k in range(count):
            a = turn + start + k * math.tau / count + (rng.random() - 0.5) * 0.16
            d = x * math.cos(a) + y * math.sin(a) + facing * (lift + (rng.random() - 0.5) * 0.1)
            L = size * length * (0.92 + rng.random() * 0.16)
            p.leaf(at + facing * (0.004 + 0.004 * lift), d, facing, L, L * 0.5, "bract", droop=0.16)
    p.ball(0.009, at + facing * 0.012, "yellow", smooth=True)
    for k in range(5):
        a = k * math.tau / 5 + turn
        p.ball(0.0075, at + (x * math.cos(a) + y * math.sin(a)) * 0.014 + facing * 0.013, "yellow", smooth=True)
    # its green leaves, each growing from its stem
    for k in range(3 if h else 2):
        t = (0.72, 0.5, 0.85)[k]
        i = min(int(t * 4), 3)
        on = stem[i].lerp(stem[i + 1], t * 4 - i)
        a = math.atan2(at.y, at.x) + (0.75, -0.8, 0.1)[k] if h else k * 2.6
        d = Vector((math.cos(a), math.sin(a), -0.12 - 0.15 * k))
        p.leaf(on, d, (0, 0, 1), 0.115 + 0.02 * (k % 2), 0.066, "leaf", droop=0.3)
p.build()


# --- Snowmen: a conductor for the platform, and one in a top hat, waving, for the fields --------------
def twig(p, pts, r, forks):
    p.tube(pts, lambda t: r * (1 - 0.5 * t), "twig", 5, smooth=False)
    end = Vector(pts[-1])
    for frm, to in forks:
        a = Vector(pts[0]).lerp(Vector(pts[-1]), 1) if frm >= 1 else Vector(pts[-2]).lerp(end, frm)
        p.tube([a, a + Vector(to) * 0.5 + Vector((0, 0, 0.004)), a + Vector(to)], lambda t: r * 0.5 * (1 - 0.6 * t), "twig", 4, smooth=False)


def snowman(name, outside):
    p = Model(name)
    tip = 0.03 if outside else 0.0  # (a little lopsided)
    mid, head = Vector((tip * 0.5, 0, 0.425)), Vector((tip * 1.7, -0.005, 0.635))
    p.ball(0.205, (0, 0, 0.165), "snow", (1, 1, 0.9), level=3, lumps=0.07)
    p.ball(0.158, mid, "snow", (1, 1, 0.93), level=3, lumps=0.06)
    p.ball(0.117, head, "snow", (1, 1, 0.97), (0, tip * 3, 0), level=3, lumps=0.04)
    # (loose snow round its foot, all of it touching the body)
    for a, r in ((0.4, 0.055), (1.9, 0.04), (2.8, 0.06), (4.1, 0.045), (5.3, 0.05)):
        p.ball(r, (math.cos(a) * 0.145, math.sin(a) * 0.145, r * 0.4), "snow", (1.25, 1.25, 0.7), level=2, lumps=0.15)
    face = lambda x, z: head + Vector((x, -math.sqrt(max(0.113 ** 2 - x * x - z * z, 0)), z))
    for s in (-1, 1):
        p.ball(0.0165, face(s * 0.042, 0.03), "coal", rot=(s, 1, 0))
    for k in range(5):
        x = (k - 2) * 0.025
        p.ball(0.0095, face(x, -0.052 + 0.011 * (k - 2) ** 2 * 0.8), "coal", rot=(k, 0, 1))
    nose = face(0, -0.004)
    turn = (0.25 if outside else 0.1)
    p.lathe([(0.0, -0.01), (0.021, -0.008), (0.017, 0.03), (0.009, 0.065), (0.0, 0.09)], "carrot", 7, at=nose, rot=(math.pi / 2 + 0.05, 0, turn))
    for z in (0.485, 0.425, 0.365):
        dz = (z - mid.z) / 0.147
        p.ball(0.0155, (mid.x, -0.157 * math.sqrt(max(1 - dz * dz, 0)), z), "coal", rot=(z * 9, 1, 0))
    # The scarf: round the neck, over the join, and its ends
    cloth = "blue" if outside else "scarf"
    neck = Vector((tip * 1.2, 0, 0.548))
    p.loop(neck, (1, 0, 0), (0, 1, 0), 0.11, 0.031, cloth, 8, 18, along=2, wave=0.006)
    p.ball(0.036, neck + Vector((0.055, -0.108, -0.006)), cloth, (1, 0.8, 1), smooth=True)
    ends = [[(0.055, -0.135, -0.01), (0.066, -0.158, -0.07), (0.07, -0.172, -0.14), (0.074, -0.172, -0.205)]]
    if outside:
        ends = [[(0.055, -0.13, -0.01), (0.12, -0.15, -0.045), (0.2, -0.15, -0.035), (0.29, -0.14, -0.075), (0.36, -0.15, -0.06)],
                [(0.055, -0.135, -0.015), (0.1, -0.168, -0.08), (0.15, -0.18, -0.13), (0.22, -0.175, -0.175)]]
    else:
        ends.append([(0.05, -0.135, -0.01), (0.026, -0.165, -0.06), (0.018, -0.177, -0.115)])
    for pts in ends:
        pts = [neck + Vector(q) for q in pts]
        way = (pts[-1] - pts[0]).normalized()
        across = way.cross(Vector((0, -1, 0))).normalized()
        p.strip(pts, [across] * len(pts), 0.056, 0.014, cloth, along=0.8)
        for k in (-1, 0, 1):
            f = pts[-1] + across * (k * 0.019) - way * 0.004
            p.tube([f, f + way * 0.024 + across * k * 0.004], 0.0055, cloth, 4)
    # Its arms
    if outside:
        twig(p, [mid + Vector((0.13, 0, 0.05)), mid + Vector((0.23, -0.01, 0.12)), mid + Vector((0.275, -0.015, 0.25)), mid + Vector((0.31, -0.02, 0.36))], 0.0125,
             [(1, (0.05, -0.01, 0.06)), (1, (-0.035, 0, 0.075)), (1, (0.01, -0.02, 0.085)), (0.4, (0.06, 0, 0.03))])
        twig(p, [mid + Vector((-0.13, 0, 0.04)), mid + Vector((-0.23, -0.02, 0.01)), mid + Vector((-0.31, -0.03, -0.08)), mid + Vector((-0.34, -0.04, -0.17))], 0.0125,
             [(1, (-0.04, -0.01, -0.06)), (1, (0.02, -0.01, -0.07)), (1, (-0.015, -0.02, -0.08))])
    else:
        # (held up, close in: it stands in a narrow gap)
        for s in (-1, 1):
            twig(p, [mid + Vector((s * 0.12, -0.03, 0.04)), mid + Vector((s * 0.165, -0.08, 0.1)), mid + Vector((s * 0.178, -0.1, 0.19)), mid + Vector((s * 0.185, -0.11, 0.255))], 0.0115,
                 [(1, (s * 0.02, -0.03, 0.05)), (1, (-s * 0.03, -0.005, 0.055)), (1, (s * 0.004, 0.02, 0.06))])
    # Its hat, down over the top of its head
    top = head + Vector((tip * 0.3, 0.006, 0.058))
    if outside:
        p.lathe([(0.0, 0.0), (0.15, -0.004), (0.154, 0.006), (0.15, 0.016), (0.093, 0.018), (0.088, 0.09), (0.101, 0.17), (0.099, 0.178), (0.0, 0.172)], "felt", 14,
                at=top, rot=(0.06, 0.12, 0), wobble=lambda i, j: 1 + (0.05 * math.sin(j * 2.1 + i) if i in (1, 2, 3, 6, 7) else 0))
        p.lathe([(0.088, 0.018), (0.0985, 0.019), (0.0945, 0.046), (0.086, 0.046)], "blue", 14, at=top, rot=(0.06, 0.12, 0), around=2)
        p.holly(top + Vector((0.06, -0.083, 0.035)), (0.5, -1, 0.1), 0.066)
    else:
        rot = (0.1, 0, 0)
        p.lathe([(0.0, 0.0), (0.106, 0.0), (0.108, 0.035), (0.138, 0.078), (0.135, 0.09), (0.0, 0.112)], "navy", 14, at=top, rot=rot,
                wobble=lambda i, j: 1 + (0.06 * max(0, -math.sin(j / 14 * math.tau)) if i in (3, 4) else 0))
        p.lathe([(0.106, 0.004), (0.1125, 0.004), (0.1135, 0.03), (0.107, 0.03)], "felt", 14, at=top, rot=rot)
        # (the peak: a crescent out over its eyes)
        rings = []
        for k in range(9):
            a = math.pi + math.pi * (0.1 + 0.8 * k / 8)
            reach = 0.102 + 0.062 * math.sin(math.pi * (0.06 + 0.88 * k / 8))
            c, s = math.cos(a), math.sin(a)
            rings.append([(c * 0.1, s * 0.1, 0.012), (c * reach, s * reach, -0.018), (c * reach, s * reach, -0.011), (c * 0.1, s * 0.1, 0.02)])
        p.loft(rings, "felt", M=Matrix.LocRotScale(top, Euler(rot), None))
        p.lathe([(0.0, 0.0), (0.019, 0.0), (0.02, 0.006), (0.0, 0.009)], "brass", 8, at=top + Vector((0, -0.128, 0.062)), rot=(math.pi / 2 - 0.5, 0, 0))
        p.ball(0.007, top + Vector((0, -0.136, 0.058)), "berry")
    p.build()


snowman("SnowmanConductor", False)
snowman("SnowmanTopHat", True)

# The rise in the snow he stands on, out in the fields (the code gives it the fields' own ground)
p = Model("SnowRise")
RISE_R, RISE_H, n = 2.2, 1.0, 20
verts, faces, uvs = [], [], []
for i in range(n + 1):
    for j in range(n + 1):
        x, y = (i / n * 2 - 1) * RISE_R, (j / n * 2 - 1) * RISE_R
        a = math.atan2(y, x)
        r = math.hypot(x, y * 1.1) / (RISE_R * (0.9 + 0.08 * math.sin(a * 3 + 1)))
        k = max(0.0, 1 - min(r, 1) ** 2) ** 2
        flat_top = min(1.0, k * 1.35)
        verts.append((x, y, RISE_H * flat_top + 0.05 * math.sin(x * 2.1) * math.sin(y * 1.7) * k * (1 - k) * 4 - 0.04))
for i in range(n):
    for j in range(n):
        q = [i * (n + 1) + j, (i + 1) * (n + 1) + j, (i + 1) * (n + 1) + j + 1, i * (n + 1) + j + 1]
        faces.append(q)
        uvs.append([(verts[c][0], verts[c][1]) for c in q])
p.add(verts, faces, uvs, None, smooth=True, check=False)  # (one skin, facing up: counted below)
rise = p.build()
REPORT["SnowRise"]["facing_down"] = sum(1 for f in rise.data.polygons if f.normal.z <= 0)
meta["riseHeight"] = round(RISE_H - 0.04, 3)

# --- The big snow globe ------------------------------------------------------------------------
GLASS_R, GLASS_Z = 0.222, 0.395
p = Model("BigGlobe")
p.lathe([(0.0, 0.0), (0.205, 0.0), (0.208, 0.03), (0.188, 0.05), (0.196, 0.075), (0.182, 0.15), (0.172, 0.165), (0.168, 0.2), (0.15, 0.212), (0.0, 0.212)], "wood", 10, around=3)
for r, z, t in ((0.199, 0.078, 0.007), (0.176, 0.163, 0.007)):
    p.loop((0, 0, z), (1, 0, 0), (0, 1, 0), r, t, "brass", 5, 20)
p.box((0.11, 0.012, 0.04), (0, -0.187, 0.112), "brass", (-0.14, 0, 0))
p.box((0.088, 0.006, 0.022), (0, -0.1935, 0.112), "gold", (-0.14, 0, 0))
p.holly((0.0, -0.183, 0.162), (0, -1, 0.15), 0.06, (0.35, 2.8))
# (the snow inside: its edge kept inside the glass all the way up)
inside = lambda z, gap=0.006: math.sqrt(max((GLASS_R - gap) ** 2 - (z - GLASS_Z) ** 2, 0))
p.lathe([(0.0, 0.21)] + [(inside(z), z) for z in (0.21, 0.24, 0.27, 0.3)] + [(0.15, 0.312), (0.08, 0.323), (0.0, 0.326)], "snow", 20)


def cottage(p, at, turn, size, wall, church=False):
    R = Matrix.Translation(Vector(at)) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Scale(size, 4)
    e = Euler((0, 0, turn))
    def box(s, c, tile, tilt=0.0, mat=0):
        q = (Matrix.Rotation(turn, 4, "Z") @ Matrix.Rotation(tilt, 4, "Y")).to_euler()
        p.box(tuple(k * size for k in s), R @ Vector(c), tile, q, mat)
    # gable to the front (-y): walls, the gable, two snowy roof slabs
    W, D, H, G = 1.0, 1.25, 0.62, 0.62
    box((W, D, H), (0, 0, H / 2), wall)
    prism = [R @ Vector(c) for c in [(-W / 2, -D / 2, H - 0.01), (W / 2, -D / 2, H - 0.01), (0, -D / 2, H + G), (-W / 2, D / 2, H - 0.01), (W / 2, D / 2, H - 0.01), (0, D / 2, H + G)]]
    p.add(prism, [[0, 1, 2], [3, 5, 4], [0, 3, 4, 1], [1, 4, 5, 2], [2, 5, 3, 0]], [[(0, 0), (1, 0), (0.5, 1)]] * 2 + [[(0, 0), (0, 1), (1, 1), (1, 0)]] * 3, wall)
    pitch = math.atan2(G, W / 2)
    for s in (-1, 1):
        box((0.92, D + 0.3, 0.14), (s * 0.29, 0, H + G / 2 + 0.06), "snow", s * pitch)
    front = -D / 2
    box((0.24, 0.06, 0.4), (0, front - 0.01, 0.2), "dark")
    for x in (-0.31, 0.31):
        box((0.2, 0.06, 0.22), (x, front - 0.01, 0.34), "dark")
        box((0.15, 0.08, 0.17), (x, front - 0.015, 0.34), "gold", mat=1)
    for y in (-0.28, 0.28):
        for s in (-1, 1):
            box((0.08, 0.2, 0.2), (s * (W / 2 + 0.005), y, 0.34), "gold", mat=1)
    if church:
        box((0.4, 0.4, 0.6), (0, front + 0.25, H + G + 0.1), wall)
        box((0.16, 0.06, 0.24), (0, front + 0.05, H + G + 0.18), "gold", mat=1)
        p.lathe([(0.36 * size, 0), (0.34 * size, 0.05 * size), (0.0, 0.85 * size)], "snow", 4, at=R @ Vector((0, front + 0.25, H + G + 0.38)), rot=(0, 0, turn + math.pi / 4))
    else:
        box((0.2, 0.2, 0.5), (0.26, 0.2, H + G * 0.75), "stone")
        box((0.26, 0.26, 0.1), (0.26, 0.2, H + G * 0.75 + 0.28), "snow")
        box((0.13, 0.08, 0.15), (0, front - 0.015, H + 0.2), "gold", mat=1)


cottage(p, (-0.062, -0.058, 0.308), 0.35, 0.088, "red")
cottage(p, (0.067, 0.005, 0.312), -0.35, 0.08, "cream", church=True)
for x, y, h in ((-0.005, 0.075, 0.17), (-0.11, 0.03, 0.13), (-0.06, 0.075, 0.11), (0.135, -0.055, 0.1), (0.075, 0.095, 0.12), (0.0, -0.005, 0.085)):
    z = 0.305
    p.lathe([(0.006, z), (0.006, z + h * 0.2)], "twig", 5, at=(x, y, 0))
    for k in range(3):
        r, z0 = h * (0.33 - 0.08 * k), z + h * (0.14 + 0.25 * k)
        p.lathe([(0.0, z0 + h * 0.06), (r, z0), (r * 0.45, z0 + h * 0.2), (0.0, z0 + h * 0.38)], "fir", 7, at=(x, y, 0), around=1.5, wobble=lambda i, j: 1 + (0.14 * (j % 2) if i == 1 else 0))
p.tube([(0.052, -0.112, 0.3), (0.052, -0.112, 0.385)], 0.0035, "iron", 5)
p.box((0.017, 0.017, 0.02), (0.052, -0.112, 0.393), "gold", mat=1)
p.lathe([(0.015, 0.0), (0.0, 0.014)], "iron", 4, at=(0.052, -0.112, 0.403), rot=(0, 0, math.pi / 4))
p.build()
p = Model("BigGlobeGlass")
p.ball(GLASS_R, (0, 0, GLASS_Z), "ice2", level=4, smooth=True)
p.build()
meta["globe"] = {"radius": GLASS_R, "centre": GLASS_Z, "floor": 0.33}


# --- Snow and icicles for the three signs -----------------------------------------------------------
def snowy_sign(name, width, top, bottom, back, front, depth, rise, lip, icicles):
    """In the sign's own space (its middle at 0): snow along its top edge from `back` to `depth`
    in front of its face, hanging `lip` over the face; icicles (x, length) off its bottom edge"""
    p = Model(name)
    n = 26
    rings = []
    bumps = [rng.random() for _ in range(n + 1)]
    for i in range(n + 1):
        t = i / n
        x = (t - 0.5) * (width + 0.03)
        end = min(1.0, (min(t, 1 - t) * 11 + 0.28))
        h = rise * end * (0.62 + 0.2 * math.sin(t * 17 + 1) + 0.18 * bumps[i])
        drop = lip * (0.35 + 0.65 * abs(math.sin(t * 13 + width * 3))) * end
        y0, y1, y2 = back, -front, -front - depth * (0.75 + 0.25 * end)
        rings.append([(x, y0, top - 0.004), (x, y1 - 0.001, top - 0.004), (x, y1 - 0.001, top - drop), (x, y2 + 0.006, top - drop * 0.9),
                      (x, y2, top + h * 0.25), (x, y2 * 0.6 + y0 * 0.4, top + h), (x, y0, top + h * 0.6)])
    p.loft(rings, "snow", around=1.5, along=3)
    for x, length in icicles:
        r = 0.011 + length * 0.07
        yy = -front + 0.004
        p.lathe([(0.0, -length), (r * 0.45, -length * 0.5), (r, 0.0), (r * 0.9, 0.008), (0.0, 0.01)], "ice1", 6, at=(x, yy, bottom), smooth=True)
    p.build()


snowy_sign("SnowStation", 1.84, 0.175, -0.175, 0.02, 0.026, 0.03, 0.072, 0.034,
           [(-0.9, 0.045), (-0.865, 0.03), (-0.84, 0.02), (-0.32, 0.022), (0.3, 0.018), (0.815, 0.022), (0.85, 0.045), (0.885, 0.03)])
snowy_sign("SnowArcade", 1.08, 0.2, -0.2, 0.02, 0.0, 0.03, 0.07, 0.016,
           [(-0.515, 0.04), (-0.48, 0.055), (-0.45, 0.03), (-0.1, 0.03), (0.16, 0.022), (0.44, 0.035), (0.47, 0.055), (0.505, 0.03)])
snowy_sign("SnowEvent", 1.1, 0.105, -0.105, 0.03, 0.002, 0.03, 0.068, 0.02,
           [(-0.535, 0.05), (-0.518, 0.028), (0.52, 0.035), (0.537, 0.055)])

# --- The paper snowflakes (a metre across, to be scaled), folded in twelfths ----------------------------
for d in range(4):
    p = Model("PaperFlake%d" % d, PAPER)
    verts, uvs, faces = [(0, 0, 0)], [], []
    ou, ov = (d % 2) * 0.5, (d // 2) * 0.5
    uv_at = lambda a, r: (ou + 0.25 + 0.2495 * r * math.cos(a), ov + 0.25 + 0.2495 * r * math.sin(a))
    for k in range(12):
        a = k * math.tau / 12
        # (its folds: every other one stands out of the sheet, as paper that has been folded does)
        verts.append((0.5 * math.cos(a), 0.035 * (1 if k % 2 else -1), 0.5 * math.sin(a)))
    for k in range(12):
        faces.append([0, 1 + k, 1 + (k + 1) % 12])
        a0, a1 = k * math.tau / 12, (k + 1) * math.tau / 12
        uvs.append([uv_at(0, 0), uv_at(a0, 1), uv_at(a1, 1)])
    p.add(verts, faces, uvs, None, check=False)  # (one sheet, drawn from both sides)
    p.build()

# --- GameCommon's nutcrackers, their colours put into one picture -----------------------------------------
# (their picture is shared by parts of different colours, which their shader adds in the game. So
# each point gets its own colour, the two get a layout of their own, and Blender bakes the sum)
PALETTE = [(0.72, 0.08, 0.07), (0.1, 0.2, 0.5), (0.05, 0.05, 0.06), (0.86, 0.66, 0.2), (0.93, 0.91, 0.86), (0.93, 0.72, 0.58), (1, 1, 1)]
to_lin = lambda c: tuple(k / 12.92 if k <= 0.04045 else ((k + 0.055) / 1.055) ** 2.4 for k in c)
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=os.path.join(NUTCRACKERS, "models", "nutcrackers.glb"))
imported = [o for o in bpy.data.objects if o not in before]
bpy.context.view_layer.update()
nuts = []
for who, name in {"soldier": "NutcrackerSoldier", "king": "NutcrackerKing"}.items():
    src = next(o for o in imported if o.name == who + "_mesh")
    mesh = src.data.copy()
    mesh.transform(src.matrix_world)
    root = next(o for o in imported if o.name == who).matrix_world.translation
    mesh.transform(Matrix.Translation(-root))
    own = mesh.attributes.new("own", "FLOAT_COLOR", "CORNER")
    codes = mesh.uv_layers[1]
    seen = set()
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            zone = min(int((1 - codes.data[li].uv.y) * 8), 6)
            seen.add(zone)
            own.data[li].color = (*to_lin(PALETTE[zone]), 1)
    print("NUT zones", who, sorted(seen))
    mesh.uv_layers.remove(mesh.uv_layers[1])
    mesh.uv_layers[0].name = "shared"
    mesh.uv_layers.new(name="UVMap")
    mesh.materials.clear()
    mesh.name = name
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(ob)
    nuts.append(ob)
for o in imported:
    bpy.data.objects.remove(o, do_unlink=True)
bpy.ops.object.select_all(action="DESELECT")
for ob in nuts:
    ob.select_set(True)
    ob.data.uv_layers.active = ob.data.uv_layers["UVMap"]
    ob.data.uv_layers["UVMap"].active_render = True
bpy.context.view_layer.objects.active = nuts[0]
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.004, scale_to_bounds=False)
bpy.ops.object.mode_set(mode="OBJECT")
bake = bpy.data.materials.new("NutBake")
bake.use_nodes = True
t = bake.node_tree
t.nodes.clear()


def node(kind, **settings):
    made = t.nodes.new(kind)
    for k, v in settings.items():
        setattr(made, k, v)
    return made


def mixer(a, b, fac, mode="MIX"):
    n = node("ShaderNodeMix", data_type="RGBA", blend_type=mode)
    for value, socket in ((fac, n.inputs[0]), (a, n.inputs[6]), (b, n.inputs[7])):
        if hasattr(value, "is_linked"):
            t.links.new(value, socket)
        else:
            socket.default_value = value
    return n.outputs[2]


shared = node("ShaderNodeUVMap", uv_map="shared")
paint_t = node("ShaderNodeTexImage", image=bpy.data.images.load(os.path.join(NUTCRACKERS, "textures", "nutcracker_paint.png")))
paint_t.image.alpha_mode = "CHANNEL_PACKED"
mask_t = node("ShaderNodeTexImage", image=bpy.data.images.load(os.path.join(NUTCRACKERS, "textures", "nutcracker_masks.png")))
mask_t.image.colorspace_settings.name = "Non-Color"
mask_t.image.alpha_mode = "CHANNEL_PACKED"
parts = node("ShaderNodeSeparateColor")
colour = node("ShaderNodeAttribute", attribute_name="own")
for tex in (paint_t, mask_t):
    t.links.new(shared.outputs[0], tex.inputs[0])
t.links.new(mask_t.outputs[0], parts.inputs[0])
c = mixer(colour.outputs["Color"], (*to_lin(PALETTE[3]), 1), parts.outputs[0])
c = mixer(c, paint_t.outputs["Color"], paint_t.outputs["Alpha"])
light = node("ShaderNodeMath", operation="MULTIPLY")
t.links.new(parts.outputs[1], light.inputs[0])
light.inputs[1].default_value = 1.3333
grey = node("ShaderNodeCombineColor")
for k in range(3):
    t.links.new(light.outputs[0], grey.inputs[k])
c = mixer(c, grey.outputs[0], 1.0, "MULTIPLY")
emit, out = node("ShaderNodeEmission"), node("ShaderNodeOutputMaterial")
t.links.new(c, emit.inputs[0])
t.links.new(emit.outputs[0], out.inputs[0])
baked = bpy.data.images.new("nut_bake", 1024, 1024)
target = node("ShaderNodeTexImage", image=baked)
for n in t.nodes:
    n.select = n is target
t.nodes.active = target
for ob in nuts:
    ob.data.materials.append(bake)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = 4
bpy.ops.object.bake(type="EMIT", margin=6, use_clear=True)
px = np.empty(1024 * 1024 * 4, dtype=np.float32)
baked.pixels.foreach_get(px)
NUT = painted("NutcrackerPaint", picture("winter_nutcracker", px.reshape(1024, 1024, 4)[..., :3], "JPEG"), 0.6)
bpy.data.images.remove(baked)
for ob in nuts:
    ob.data.materials.clear()
    ob.data.materials.append(NUT)
    ob.data.uv_layers.remove(ob.data.uv_layers["shared"])
    ob.data.attributes.remove(ob.data.attributes["own"])
    OBJECTS.append(ob)
    cos = [v.co for v in ob.data.vertices]
    REPORT[ob.name] = {"tris": len(ob.data.polygons), "min": [round(min(c[i] for c in cos), 3) for i in range(3)], "max": [round(max(c[i] for c in cos), 3) for i in range(3)]}
bpy.ops.object.select_all(action="DESELECT")

# --- GameCommon's Christmas light bulb (its C9, the light version): its glass and its socket --------------
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=BULBS)
imported = [o for o in bpy.data.objects if o not in before]
src = next(o for o in imported if o.name == "bulb_c9_lo")
for slot, name in (("glass", "BulbGlass"), ("socket", "BulbSocket")):
    which = next(i for i, m in enumerate(src.data.materials) if m.name.startswith(slot))
    bm = bmesh.new()
    bm.from_mesh(src.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index != which], context="FACES")
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(glow)
    for poly in mesh.polygons:
        poly.material_index = 0
    while mesh.uv_layers:
        mesh.uv_layers.remove(mesh.uv_layers[0])
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(ob)
    OBJECTS.append(ob)
    REPORT[name] = {"tris": len(mesh.polygons)}
for o in imported:
    bpy.data.objects.remove(o, do_unlink=True)

# --- The tall tree: the first tree's firs, at a new size with more tiers (not stretched) ---------------------
rng = random.Random(19)


def prop_object(p):
    bad = tot = 0
    for part in p.parts:
        b, n = inside_out(p.bm, part)
        if n and b > n / 2:
            bmesh.ops.reverse_faces(p.bm, faces=part)
            b = n - b
        bad, tot = bad + b, tot + n
    tris = sum(len(f.verts) - 2 for f in p.bm.faces)
    cos = [v.co.copy() for v in p.bm.verts]
    tree = BVHTree.FromBMesh(p.bm)
    ob = p.build(0)
    p.bm.free()
    OBJECTS.append(ob)
    REPORT[p.name] = {"tris": tris, "inside_out": bad, "of": tot, "min": [round(min(c[i] for c in cos), 3) for i in range(3)], "max": [round(max(c[i] for c in cos), 3) for i in range(3)]}
    return tree


p = Prop("XmasTreeTall")
Z0, Z1, STAR = 0.5, 2.55, 2.665
p.cyl(0.2, 0.25, 0.32, (0, 0, 0.16), color=RED, segs=18)
p.cyl(0.257, 0.257, 0.045, (0, 0, 0.3), color=GOLD, segs=18)
p.cyl(0.208, 0.208, 0.035, (0, 0, 0.0185), color=GOLD, segs=18)
p.cyl(0.06, 0.05, 0.24, (0, 0, 0.42), color=BROWN, segs=8)
p.cyl(0.38, 0.02, Z1 - Z0 - 0.15, (0, 0, (Z0 + Z1 - 0.15) / 2 + 0.02), color=tint(NEEDLE_DARK, 0.7), segs=12)
fir_tree(p, Z1 - 0.56, Z1 + 0.02, 0.2, 4, 12, 8, 0.03, 0.008, rng, power=0.8, overlap=0.32)  # (its crown, so its top isn't a bare spike)
fir_tree(p, Z0, Z1 - 0.1, 0.585, 13, 34, 80, 0.037, 0.016, rng, power=0.62, overlap=0.2,
         layers=((1.0, 0.0, 1.0, 0.0), (0.82, 0.18, 0.85, 1.0), (0.62, 0.4, 0.62, 0.5)))
p.cyl(0.012, 0.012, 0.1, (0, 0, Z1 + 0.01), color=GOLD, segs=6)
p.star(0.14, 0.058, 0.05, (0, 0, STAR))
tree = prop_object(p)
# The lights, wound round it: each where a line in from the side first meets the boughs
bulbs = []
N = 120
for i in range(N):
    k = (i + 0.5) / N
    z = Z0 - 0.02 + (Z1 - Z0 - 0.06) * (1 - (1 - k) ** 1.45 if False else 1 - math.sqrt(1 - k))
    a = k * math.tau * 9 + (rng.random() - 0.5) * 0.25
    d = Vector((math.cos(a), math.sin(a), 0))
    hit, *_ = tree.ray_cast(d * 1.2 + Vector((0, 0, z)), -d)
    if hit and Vector((hit.x, hit.y)).length > 0.03:
        q = hit + d * 0.012
        bulbs.append([round(q.x, 3), round(q.z, 3), round(-q.y, 3)])
meta["tallTree"] = {"starY": STAR, "bulbs": bulbs}

# --- The lamp post's garland: fir wound round the post, as thick as the post is at each height ------------------
# (from the post's foot, the lamp's own origin. The post: 5.5 cm at 0.3 m up, 3.5 cm at 3.9 m)
p = Prop("PoleGarland")
post = lambda z: 0.055 - 0.02 * (z - 0.3) / 3.6
BOTTOM, TOP, PITCH, ROPE = 0.43, 3.5, 0.25, 0.017
FENCE_AT = 0.9  # (the fence's rail passes at this height, on the -y side here: the scene stands it turned half round)
PINES = [lin("#23552f"), lin("#2c6a3a"), lin("#38804a")]  # (lighter than the walls' fir: seen from across the line)


def angle_at(z):
    # so the rope is round the back, away from the fence and the name board, at the rail
    return math.pi / 2 + (z - FENCE_AT) / PITCH * math.tau


def rope_at(z):
    a = angle_at(z)
    return Vector((math.cos(a), math.sin(a), 0)) * (post(z) + ROPE + 0.004) + Vector((0, 0, z)), Vector((math.cos(a), math.sin(a), 0))


steps = int((TOP - BOTTOM) / PITCH * 16)
p.tube([rope_at(BOTTOM + (TOP - BOTTOM) * i / steps)[0] for i in range(steps + 1)], ROPE, PINES[0], segs=5)
sprigs = []
count = int((TOP - BOTTOM) / PITCH * 16)
for i in range(count):
    z = BOTTOM + (TOP - BOTTOM) * (i + 0.5) / count
    c, out = rope_at(z)
    shade = PINES[rng.randrange(3)]
    for k in range(9):
        d = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1))).normalized()
        if d.dot(out) < 0.12:  # never back into the post
            d = (d - out * (d.dot(out) - 0.12 - rng.random() * 0.4)).normalized()
        L, w = 0.065 + rng.random() * 0.04, 0.013
        side = d.cross(Vector((0.3, 0.1, 1))).normalized()
        up = d.cross(side)
        ring = [c + (side * math.cos(t) + up * math.sin(t)) * w for t in (0, math.tau / 3, 2 * math.tau / 3)]
        tip = c + d * L
        if tip.y < -0.075 and abs(tip.z - FENCE_AT) < 0.12:
            continue  # (the fence's rail is there)
        vs = p.poly(ring + [tip], [(0, 1, 3), (1, 2, 3), (2, 0, 3), (2, 1, 0)], tint(shade, 0.75))
        vs[3][p.col] = lin("#62a765") if rng.random() < 0.3 else shade
prop_object(p)
pole = []
M_ = int((TOP - BOTTOM - 0.1) / PITCH * 2.7)
for i in range(M_):
    z = BOTTOM + 0.05 + (TOP - BOTTOM - 0.1) * (i + 0.5) / M_
    if abs(z - FENCE_AT) < 0.07:
        continue
    c, out = rope_at(z)
    q = c + out * 0.05
    pole.append([round(q.x, 3), round(q.z - 0.01, 3), round(-q.y, 3)])
meta["poleBulbs"] = pole

# --- The clock: a dial on each of its four sides, on a scrolled bracket ----------------------------------------
# (origin: on the wall, at the height of the bracket's arm. The dials are drawn by the code,
# on the real time, inside the brass rings here)
OUT, HALF, DIAL_R, MID = 0.57, 0.28, 0.232, -0.53
p = Model("StationClock")
C = Vector((0, -OUT, 0))
p.box((0.09, 0.024, 0.48), (0, -0.012, -0.19), "iron")
for z in (0.03, -0.41):
    p.lathe([(0.0, 0.0), (0.014, 0.0), (0.011, 0.01), (0.0, 0.013)], "brass", 8, at=(0, -0.023, z), rot=(math.pi / 2, 0, 0))
arm = [(0, -0.015, 0), (0, -0.2, 0.004), (0, -0.42, 0.008), (0, -OUT, 0.008), (0, -OUT - 0.1, 0.004)]
for i in range(1, 12):  # (its end curls down and under)
    a = i / 11 * math.pi * 1.5
    arm.append((0, -OUT - 0.1 - 0.042 * math.sin(a), 0.004 - 0.042 + 0.042 * math.cos(a)))
p.tube(arm, 0.017, "iron", 7, along=3)


def scroll(cy, cz, r, start, turns, way, lead):
    """A lead-in from `lead`, then winding in to a curl round (cy, cz)"""
    pts = [Vector((0, y, z)) for y, z in lead]
    n = 16
    for i in range(n + 1):
        k = i / n
        a = start + way * k * turns * math.tau
        rr = r * (1 - 0.72 * k)
        pts.append(Vector((0, cy + math.cos(a) * rr, cz + math.sin(a) * rr)))
    p.tube(pts, lambda t: 0.0115 - 0.003 * t, "iron", 6, along=3)


# (a big S in the gap between the wall and the case, met by two curls, its ends on the plate and the arm)
scroll(-0.1, -0.1, 0.07, math.pi, 1.2, 1, [(-0.2, 0.0), (-0.195, -0.06)])
scroll(-0.09, -0.3, 0.06, 0.0, 1.2, 1, [(-0.02, -0.4), (-0.028, -0.365)])
scroll(-0.085, -0.2, 0.034, math.pi / 2, 1.1, 1, [(-0.02, -0.19), (-0.045, -0.168)])
# What it hangs by: a ring round the arm, and a knob
ring_z = -0.028
p.loop(C + Vector((0, 0, ring_z + 0.008)), (1, 0, 0), (0, 0, 1), 0.036, 0.008, "brass", 6, 14)
p.ball(0.02, C + Vector((0, 0, ring_z - 0.038)), "brass", smooth=True, level=2)
# The dome, the top plate and its corner knobs
p.lathe([(0.0, -0.222), (0.205, -0.222), (0.205, -0.19), (0.19, -0.185), (0.172, -0.145), (0.125, -0.105), (0.06, -0.082), (0.03, -0.076), (0.026, -0.068), (0.0, -0.066)], "brass", 14, at=C, around=2, smooth=True)
p.lathe([((HALF + 0.045) * math.sqrt(2), -0.25), ((HALF + 0.05) * math.sqrt(2), -0.235), ((HALF + 0.03) * math.sqrt(2), -0.216)], "brass", 4, at=C, rot=(0, 0, math.pi / 4), around=2)
p.box((2 * HALF, 2 * HALF, 0.565), C + Vector((0, 0, MID)), "iron")
p.lathe([((HALF + 0.02) * math.sqrt(2), -0.85), ((HALF + 0.05) * math.sqrt(2), -0.832), ((HALF + 0.04) * math.sqrt(2), -0.81)], "brass", 4, at=C, rot=(0, 0, math.pi / 4), around=2)
p.lathe([(0.0, -0.94), (0.018, -0.93), (0.02, -0.915), (0.01, -0.903), (0.05, -0.885), (0.13, -0.862), (0.16, -0.845), (0.0, -0.845)], "brass", 12, at=C, smooth=True)
for sx in (-1, 1):
    for sy in (-1, 1):
        at = C + Vector((sx * (HALF + 0.005), sy * (HALF + 0.005), 0))
        p.lathe([(0.0, -0.22), (0.02, -0.22), (0.012, -0.21), (0.02, -0.195), (0.0, -0.178)], "brass", 8, at=at, smooth=True)
        p.box((0.028, 0.028, 0.57), at + Vector((0, 0, MID)), "iron")
# On each side: a brass ring round the dial and a leaf of brass in each corner
for k in range(4):
    turn = Matrix.Translation(C + Vector((0, 0, MID))) @ Matrix.Rotation(k * math.pi / 2, 4, "Z")
    ring = []
    for j in range(29):
        a = j / 28 * math.tau
        ring.append([turn @ Vector((math.cos(a) * r, -y, math.sin(a) * r)) for r, y in ((DIAL_R, HALF - 0.004), (DIAL_R + 0.034, HALF - 0.004), (DIAL_R + 0.03, HALF + 0.014), (DIAL_R + 0.006, HALF + 0.02))])
    p.loft(ring, "brass", caps=False, along=4)
    for sx in (-1, 1):
        for sz in (-1, 1):
            at = Vector((sx * 0.262, -HALF - 0.003, sz * 0.262))
            for dx, dz, L in ((-1, -0.12, 0.085), (-0.12, -1, 0.085), (-1, -1, 0.065)):
                p.leaf(turn @ at, turn.to_3x3() @ Vector((sx * dx, 0, sz * dz)), turn.to_3x3() @ Vector((0, -1, 0)), L, L * 0.36, "brass", fold=0.15, thick=0.004)
p.build()
meta["clock"] = {"out": OUT, "mid": MID, "half": HALF, "dial": DIAL_R}

# Its ribbon (the season's, a model of its own): a bow on the top plate's corner towards the
# room, holly, and two tails over the edge, down the corner between two dials
p = Model("ClockRibbon")
diag = Vector((1, -1, 0)).normalized()
across = Vector((1, 1, 0)).normalized()
knot = C + diag * 0.32 + Vector((0, 0, -0.11))
p.bow(knot, across, Vector((0, 0, 1)), 0.2, width=0.34)
p.ball(0.026, knot - Vector((0, 0, 0.055)), "velvet", scale=(1, 1, 2.1), smooth=True)  # (its foot, on the plate)
p.holly(knot + diag * 0.03, diag + Vector((0, 0, 0.35)), 0.08, (0.2, 1.5, 2.9, 4.6))
for s, drop in ((-1, 0.62), (1, 0.44)):
    pts = [knot, C + diag * 0.43 + across * s * 0.062 + Vector((0, 0, -0.14)), C + diag * 0.5 + across * s * 0.058 + Vector((0, 0, -0.195))]
    n = 9
    for i in range(1, n + 1):
        k = i / n
        pts.append(C + diag * (0.502 + 0.014 * math.sin(k * 8)) + across * (s * 0.056 + 0.016 * math.sin(k * 7 + s)) + Vector((0, 0, -0.205 - drop * k)))
    p.strip(pts, [across + Vector((0, 0, 0.25 * s * math.sin(i * 1.3) if i > 2 else 0)) for i in range(len(pts))], lambda t: 0.055, 0.006, "velvet", along=1)
p.build()

# --- save, export ------------------------------------------------------------------------------------
for o in bpy.context.view_layer.objects:
    o.select_set(False)
x = 0.0
home = {}
for ob in OBJECTS:  # (laid out in a row, to look at)
    half = max(abs(c[0]) for c in ob.bound_box) + 0.25
    x += half
    ob.location.x = x
    x += half
print("REPORT")
for name, r in REPORT.items():
    print(" ", name, json.dumps(r))
with open(os.path.join(HERE, "winter_meta.json"), "w") as fh:
    json.dump(meta, fh)
for img in bpy.data.images:
    if img.filepath and img.name.startswith("winter_"):
        img.pack()
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "winter.blend"))


def export(path, names):
    for ob in bpy.data.objects:
        ob.select_set(ob.name in names)
    at = {ob.name: ob.location.x for ob in OBJECTS}
    for ob in OBJECTS:
        ob.location.x = 0
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_yup=True, export_apply=True,
                              export_texcoords=True, export_normals=True, export_materials="EXPORT", export_vertex_color="MATERIAL", export_image_format="AUTO")
    for ob in OBJECTS:
        ob.location.x = at[ob.name]
    print("EXPORTED", os.path.basename(path), os.path.getsize(path))


export(os.path.join(ROOT, "public", "models", "ChristmasWinter.glb"), {o.name for o in OBJECTS} - {"StationClock"})
export(os.path.join(ROOT, "public", "models", "StationClock.glb"), {"StationClock"})

if LOOK:
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    shading = scene.display.shading
    shading.light = "STUDIO"
    shading.show_cavity = False
    shading.show_backface_culling = True  # (a face turned inside out shows as a hole)
    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_x = scene.render.resolution_y = 420
    world = scene.world or bpy.data.worlds.new("W")
    scene.world = world
    cam_data = bpy.data.cameras.new("cam")
    cam_data.type = "ORTHO"
    cam = bpy.data.objects.new("cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    views = os.path.join(HERE, "look", "views")
    os.makedirs(views, exist_ok=True)
    ffmpeg = os.path.join(ROOT, "..", "trailer", "node_modules", "ffmpeg-static", "ffmpeg.exe")
    bpy.context.view_layer.update()
    for ob in OBJECTS:
        for other in OBJECTS:
            other.hide_render = other is not ob
        shading.color_type = "VERTEX" if ob.name in ("XmasTreeTall", "PoleGarland") else "TEXTURE"
        corners = [ob.matrix_world @ Vector(c) for c in ob.bound_box]
        mn = Vector([min(c[i] for c in corners) for i in range(3)])
        mx = Vector([max(c[i] for c in corners) for i in range(3)])
        ctr, size = (mn + mx) / 2, max(mx - mn)
        cam_data.ortho_scale = size * 1.12
        cam_data.clip_end = size * 10
        files = []
        for view, d in (("front", (0, -1, 0)), ("back", (0, 1, 0)), ("side", (1, 0, 0)), ("top", (0, 0, 1)), ("threequarter", (0.7, -0.9, 0.5))):
            d = Vector(d).normalized()
            cam.location = ctr + d * (size * 3)
            cam.rotation_euler = (0, 0, 0) if view == "top" else (-d).to_track_quat("-Z", "Y").to_euler()
            f = os.path.join(views, f"{ob.name}_{view}.png")
            scene.render.filepath = f
            bpy.ops.render.render(write_still=True)
            files.append(f)
        subprocess.run([ffmpeg, "-loglevel", "error", "-y"] + sum([["-i", f] for f in files], []) + ["-filter_complex", "hstack=inputs=5", os.path.join(HERE, "look", f"{ob.name}.png")], check=False)
    print("LOOK_DONE")
