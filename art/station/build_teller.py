# The fortune teller in the flyer stand's right-hand cupboard: her parlour, herself, her
# crystal ball and her candle's flame. Saves art/station/teller.blend and exports
# public/models/FortuneTeller.glb.
#
#   blender -b --factory-startup --python art/station/build_teller.py            (build)
#   blender -b art/station/teller.blend --python art/station/look_teller.py -- <out dir>   (look)
#
# Her look is teller_concept.jpg's: a great violet hood, a beaded veil over nothing but dark and two
# tall eyes, silver hair, a turquoise at her throat. (The first one, with a face, is in retired/.)
#
# Metres, Blender's axes: x across, y into the cupboard, z up. The origin is the middle of the
# cupboard's floor at its front, so the parlour lies in x -0.32..0.32, y 0..0.37, z 0..0.565.
#
# The light is baked: the candle, the ball's glow and what comes in at the door, into one picture for
# the room and one for her, and the station draws both unlit. (A real lamp in there would make the
# station compile every one of its lit materials again.) She's modelled in the pose she sits in, her
# hands to the ball, so that's what the light is baked for. Her eyes and her veil are meshes of their
# own: the station lights the eyes, and draws the veil see-through (its picture is how thick it is).
# Her clips are keyed here: Sleep, Wake, Idle, Charge (four signs, while the ball is held), Release and Tell.
import bpy, math, os, random
import numpy as np
from mathutils import Matrix, Vector, Euler, Quaternion
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "public", "models", "FortuneTeller.glb")
random.seed(4)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
pi, sin, cos = math.pi, math.sin, math.cos

BONES = ["root", "chest", "head", "eye_L", "eye_R", "veil_t", "veil_l", "veil_c", "veil_r", "hair_L", "hair_R"]
for s in "LR":
    BONES += [f"upper_{s}", f"fore_{s}", f"hand_{s}", f"thumb_{s}"]
    BONES += [f"f{i}{j}_{s}" for i in range(4) for j in "ab"]

# ---------------------------------------------------------------- materials

def lin(hexa):
    c = [int(hexa[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c]

MATS = {}
def mat(name, colour=None, image=None, emit=0.0, rough=0.9, metal=0.0):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal
    p.inputs["Specular IOR Level"].default_value = 0.15 if not metal else 0.5
    if colour:
        p.inputs["Base Color"].default_value = (*lin(colour), 1)
    if image:
        t = m.node_tree.nodes.new("ShaderNodeTexImage")
        t.image = image
        uv = m.node_tree.nodes.new("ShaderNodeUVMap")
        uv.uv_map = "src"
        m.node_tree.links.new(uv.outputs[0], t.inputs[0])
        m.node_tree.links.new(t.outputs[0], p.inputs["Base Color"])
        if emit:
            m.node_tree.links.new(t.outputs[0], p.inputs["Emission Color"])
    elif emit:
        p.inputs["Emission Color"].default_value = (*lin(colour), 1)
    p.inputs["Emission Strength"].default_value = emit
    MATS[name] = m
    return m

def picture(name, w, h, draw):
    """draw(u, v) -> r, g, b arrays in sRGB 0..1; v up"""
    v, u = np.mgrid[0:h, 0:w]
    rgb = draw((u + 0.5) / w, (v + 0.5) / h)
    px = np.ones((h, w, 4), np.float32)
    for i in range(3):
        px[..., i] = rgb[i]
    image = bpy.data.images.new(name, w, h)
    image.pixels.foreach_set(px.ravel())
    image.pack()
    return image

def rgb(hexa):
    return [int(hexa[i:i + 2], 16) / 255 for i in (1, 3, 5)]

def over(base, colour, mask):
    c = rgb(colour)
    return [b * (1 - mask) + c[i] * mask for i, b in enumerate(base)]

def flat(u, colour):
    return [np.full_like(u, c) for c in rgb(colour)]

# (what's painted: cloth and embroidery, big and plain, so it's still itself a few dozen pixels high)
def smooth(edge, d, soft):
    return np.clip((edge - d) / soft + 0.5, 0, 1)

def star(x, y, r, points=8, soft=0.0006):
    """a star with every other point long"""
    a = np.arctan2(x, y)
    d = np.hypot(x, y)
    k = np.abs(((a / (2 * pi) * points) % 1) - 0.5) * 2
    long = np.where(np.round(a / (2 * pi) * points) % 2 == 0, 1.0, 0.62)
    return smooth(r * (0.34 + 0.66 * long * k ** 2.2), d, soft)

def moon(x, y, r, soft=0.0006):
    return smooth(r, np.hypot(x, y), soft) * (1 - smooth(r * 0.80, np.hypot(x - r * 0.42, y - r * 0.12), soft))

BAND = 0.028  # the borders' breadth, all of them
def border(length):
    def draw(u, v):
        x, y = u * length, (v - 0.5) * BAND
        out = flat(u, "#5a2a9c")
        out = over(out, "#e9b84a", smooth(0.0013, np.abs(np.abs(y) - 0.0118), 0.0007))
        n = max(2, round(length / 0.038))
        n += n % 2
        i = np.floor(u * n)
        cx = x - (i + 0.5) * length / n
        out = over(out, "#f4cc62", np.where(i % 2 == 0, star(cx, y, 0.0092), moon(cx, y, 0.0078)))
        return out
    return draw

def carpet(u, v):
    # (the table's cloth: v 0 at the hem, 1 at the middle of the top; u round it)
    out = flat(u, "#b3202c")
    n = 14
    x = ((u * n) % 1 - 0.5) * 0.092
    y = (v - 0.27) * 0.24
    d = np.abs(x) / 0.040 + np.abs(y) / 0.042
    out = over(out, "#16706f", smooth(1.0, d, 0.05))
    out = over(out, "#eec071", smooth(0.10, np.abs(d - 0.86), 0.04))
    out = over(out, "#d8433a", smooth(0.62, d, 0.05))
    out = over(out, "#f0cf86", smooth(0.28, d, 0.05))
    x2 = (((u * n) + 0.5) % 1 - 0.5) * 0.092
    d2 = np.abs(x2) / 0.012 + np.abs(np.abs(y) - 0.026) / 0.014
    out = over(out, "#eec071", smooth(1.0, d2, 0.1))
    for at, wide, colour in ((0.045, 0.022, "#1d4f6e"), (0.085, 0.008, "#eec071"), (0.47, 0.010, "#eec071"), (0.505, 0.018, "#1d4f6e")):
        out = over(out, colour, smooth(wide, np.abs(v - at), 0.006))
    return out

def boards(u, v):
    out = flat(u, "#5a3a24")
    k = np.floor(u * 9)
    shade = 0.8 + 0.35 * ((np.sin(k * 12.9) * 43758.5) % 1)
    out = [o * shade for o in out]
    return over(out, "#1a0f08", (((u * 9) % 1) < 0.05) * 1.0)

def locks(u, v):
    # (silver, in broad strands)
    s = 0.5 + 0.5 * np.sin(u * 2 * pi * 7 + np.sin(v * 5) * 0.8)
    t = 0.5 + 0.5 * np.sin(u * 2 * pi * 13 + 1)
    a, b = rgb("#8f8aa6"), rgb("#f4f1fa")
    k = np.clip(0.25 + 0.6 * s ** 0.8 + 0.2 * t, 0, 1)
    return [a[i] + (b[i] - a[i]) * k for i in range(3)]

M_WALL = mat("Backcloth", "#a5263c")
M_SIDE = mat("SideWall", "#2c1838")
M_TABLE = mat("Tablecloth", image=picture("p_table", 2048, 512, carpet))
M_FLOOR = mat("Boards", image=picture("p_floor", 256, 64, boards))
M_TEAL = mat("Teal", "#137a80")
M_CRIMSON = mat("Crimson", "#b3202c")
M_GOLD = mat("GoldThread", "#dba640")
M_CREAM = mat("Fringe", "#e6cc92")
M_BRASS = mat("Brass", "#d9a441", rough=0.4, metal=0.5)
M_WOOD = mat("DarkWood", "#3a2216")
M_WAX = mat("Wax", "#f3e6c4", emit=0.15)
M_HOOD = mat("Hood", "#7f55d6")
M_LINING = mat("Lining", "#22327e")
M_ROBE = mat("Robe", "#9c1f74")
M_VOID = mat("Void", "#000000")
M_SKIN = mat("Skin", "#e2c4ae")
M_NAIL = mat("Nail", "#c98f86", rough=0.4)
M_HAIR = mat("Hair", image=picture("p_hair", 256, 128, locks))
M_BEAD = mat("Bead", "#e6e2f4", emit=0.12, rough=0.3)
M_STONE = mat("Turquoise", "#25b8ae", emit=0.22, rough=0.3)
M_RUBY = mat("Ruby", "#c01f34", emit=0.15, rough=0.3)
M_ONYX = mat("Onyx", "#2b2350", emit=0.05, rough=0.3)

# ---------------------------------------------------------------- meshes

GROUPS = {"room": [], "her": [], "eyes": [], "veil": []}

def make(name, verts, faces, material, uvs=None, weights=None, to="room", smooth=True):
    """uvs: one per vertex, or one per face corner (a list of lists). weights: a bone's name,
    or one {bone: weight} a vertex"""
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.materials.append(material)
    layer = me.uv_layers.new(name="src")
    for poly in me.polygons:
        poly.use_smooth = smooth
        for k, li in enumerate(poly.loop_indices):
            if uvs is not None:
                layer.data[li].uv = uvs[poly.index][k] if len(uvs) == len(faces) and isinstance(uvs[0], list) else uvs[me.loops[li].vertex_index]
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    GROUPS[to].append(ob)
    if to != "room" and weights:
        for b in BONES:
            ob.vertex_groups.new(name=b)
        for i in range(len(verts)):
            w = {weights: 1.0} if isinstance(weights, str) else weights[i]
            for b, k in w.items():
                if k > 0:
                    ob.vertex_groups[b].add([i], k, "REPLACE")
    return ob

def grid(name, nu, nv, at, material, uv=None, closed=False, weight=None, flip=False, **more):
    """a sheet of nu by nv points, at(u, v); closed: joined up round u. Wound so that u to the
    right and v up faces you (flip: the other way)"""
    cols = nu if closed else nu + 1
    verts, wts = [], []
    for j in range(nv + 1):
        for i in range(cols):
            verts.append(at(i / nu, j / nv))
            if weight:
                wts.append(weight(i / nu, j / nv) if callable(weight) else {weight: 1.0})
    faces, uvs = [], []
    uv = uv or (lambda u, v: (u, v))
    for j in range(nv):
        for i in range(nu):
            a, b = j * cols + i, j * cols + (i + 1) % cols
            f = [a, b, b + cols, a + cols]
            c = [uv(i / nu, j / nv), uv((i + 1) / nu, j / nv), uv((i + 1) / nu, (j + 1) / nv), uv(i / nu, (j + 1) / nv)]
            faces.append(f[::-1] if flip else f)
            uvs.append(c[::-1] if flip else c)
    return make(name, verts, faces, material, uvs, wts or None, **more)

def lathe(name, profile, material, at=(0, 0, 0), seg=20, squash=(1, 1), **more):
    """profile: (radius, height) from the bottom up, seen from outside"""
    n = len(profile) - 1
    def point(u, v):
        r, h = profile[round(v * n)]
        a = u * 2 * pi
        return (at[0] + cos(a) * r * squash[0], at[1] + sin(a) * r * squash[1], at[2] + h)
    return grid(name, seg, n, point, material, closed=True, **more)

def tube(name, path, radii, material, seg=8, weights=None, squash=1.0, up=Vector((0, 0, 1)), **more):
    """along a path of points, rounded off at both ends. weights: {bone: w} a path point"""
    path = [Vector(p) for p in path]
    rings, rad, wt = [], [], []
    frames = []
    for i, p in enumerate(path):
        d = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        side = d.cross(up).normalized()
        frames.append((d, side, side.cross(d).normalized()))
    def add(p, r, f, w):
        rings.append((p, f)); rad.append(r); wt.append(w)
    w0 = weights or [None] * len(path)
    add(path[0] - frames[0][0] * radii[0] * 0.6, radii[0] * 0.55, frames[0], w0[0])
    for p, r, f, w in zip(path, radii, frames, w0):
        add(p, r, f, w)
    add(path[-1] + frames[-1][0] * radii[-1] * 0.6, radii[-1] * 0.55, frames[-1], w0[-1])
    verts, faces, vw = [], [], []
    for (p, (d, s, t)), r, w in zip(rings, rad, wt):
        for k in range(seg):
            a = 2 * pi * k / seg
            verts.append(p + s * cos(a) * r + t * sin(a) * r * squash)
            vw.append(w)
    n = len(rings)
    for j in range(n - 1):
        for k in range(seg):
            a, b = j * seg + k, j * seg + (k + 1) % seg
            faces.append([a, a + seg, b + seg, b])
    faces.append(list(range(seg)))
    faces.append([(n - 1) * seg + k for k in reversed(range(seg))])
    more.setdefault("to", "room")
    if isinstance(more.get("weight"), str):
        vw = more.pop("weight")
    return make(name, verts, faces, material, None, vw, **more)

def ball(name, centre, radii, material, seg=12, rows=8, shape=None, **more):
    def point(u, v):
        a, b = (u + 0.25) * 2 * pi, (v - 0.5) * pi
        d = Vector((cos(a) * cos(b), sin(a) * cos(b), sin(b)))
        p = Vector((d.x * radii[0], d.y * radii[1], d.z * radii[2]))
        if shape:
            p = shape(d, p)
        return Vector(centre) + p
    return grid(name, seg, rows, point, material, closed=True, **more)

def ring(name, centre, axis, r, thick, material, seg=12, around=6, **more):
    """a closed hoop"""
    axis = Vector(axis).normalized()
    s = axis.orthogonal().normalized()
    t = axis.cross(s)
    def point(u, v):
        a, b = u * 2 * pi, v * 2 * pi
        out = s * cos(a) + t * sin(a)
        return Vector(centre) + out * (r + cos(b) * thick) + axis * sin(b) * thick
    verts = [point(i / seg, j / around) for j in range(around) for i in range(seg)]
    faces = [[j * seg + i, j * seg + (i + 1) % seg, ((j + 1) % around) * seg + (i + 1) % seg, ((j + 1) % around) * seg + i] for j in range(around) for i in range(seg)]
    return make(name, verts, faces, material, None, more.pop("weight", None), **more)

def slab(name, x0, x1, y0, y1, z0, z1, material, uv=None, skip=(), **more):
    """a box; skip: sides left out, of 'x-', 'x+', 'y-', 'y+', 'z-', 'z+'"""
    sides = {
        "y-": [(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)],
        "y+": [(x1, y1, z0), (x0, y1, z0), (x0, y1, z1), (x1, y1, z1)],
        "x-": [(x0, y1, z0), (x0, y0, z0), (x0, y0, z1), (x0, y1, z1)],
        "x+": [(x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1)],
        "z+": [(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)],
        "z-": [(x0, y1, z0), (x1, y1, z0), (x1, y0, z0), (x0, y0, z0)],
    }
    verts, faces, uvs = [], [], []
    for key, corners in sides.items():
        if key in skip:
            continue
        faces.append(list(range(len(verts), len(verts) + 4)))
        verts += corners
        uvs.append([(0, 0), (1, 0), (1, 1), (0, 1)])
    return make(name, verts, faces, material, uvs, more.pop("weight", None), smooth=False, **more)

def fringe(name, along, count, length, material, weight=None, to="room", sway=0.0):
    """threads hanging from a line, along(u) -> point; each a thin two-sided tooth"""
    verts, faces, wts = [], [], []
    for i in range(count):
        a, b = Vector(along(i / count)), Vector(along((i + 0.8) / count))
        m = (a + b) / 2
        n = len(verts)
        l = length * (0.88 + 0.24 * random.random())
        side = (b - a) * 0.22
        off = (b - a).cross(Vector((0, 0, 1))).normalized() * 0.0006
        verts += [a, b, m + side - Vector((0, 0, l)), m - side - Vector((0, 0, l))]
        faces.append([n + 3, n + 2, n + 1, n])
        if weight:
            w = weight(i / count) if callable(weight) else {weight: 1.0}
            wts += [w] * 4
    return make(name, verts, faces, material, None, wts or None, to=to, smooth=False)

# ---------------------------------------------------------------- the parlour

W, D, H = 0.32, 0.37, 0.565
make("LeftWall", [(-W, 0, 0), (-W, D, 0), (-W, D, H), (-W, 0, H)], [[0, 1, 2, 3]], M_SIDE, [(0, 0), (1, 0), (1, 1), (0, 1)])
make("RightWall", [(W, D, 0), (W, 0, 0), (W, 0, H), (W, D, H)], [[0, 1, 2, 3]], M_SIDE, [(0, 0), (1, 0), (1, 1), (0, 1)])
make("Floor", [(-W, 0, 0), (W, 0, 0), (W, D, 0), (-W, D, 0)], [[0, 1, 2, 3]], M_FLOOR, [(0, 0), (1, 0), (1, 1), (0, 1)])
make("Ceiling", [(-W, D, H), (W, D, H), (W, 0, H), (-W, 0, H)], [[0, 1, 2, 3]], M_WOOD, [(0, 0)] * 4)
# A backcloth behind her, in broad soft pleats
def pleats(u, v):
    x = -W + u * 2 * W
    return Vector((x, D - 0.014 - 0.012 * sin(u * pi * 22) * (0.55 + 0.45 * (1 - v)) - 0.003 * sin(u * pi * 9 + 1), v * H))
grid("BackCloth", 132, 6, pleats, M_WALL)

# The table: an oval that fills the front, its cloth to the floor in folds
TX, TY, TA, TB, TZ = 0, 0.165, 0.272, 0.135, 0.12
def cloth(u, v):
    # (u from the back, round; v from the hem up over the edge to the middle)
    a = pi / 2 + u * 2 * pi
    if v > 0.52:
        k = (1 - v) / 0.48
        return Vector((TX + cos(a) * TA * k, TY + sin(a) * TB * k, TZ - 0.003 * max(0, k - 0.9) / 0.1))
    k = v / 0.52  # 0 at the hem
    drop = 1 - k
    fold = (sin(a * 13) * 0.007 + sin(a * 7 + 1) * 0.004) * min(1, drop * 1.6)
    out = 1.0 + 0.012 * min(1, drop * 5) + drop * 0.04
    r = Vector((cos(a) * TA * out, sin(a) * TB * out, 0))
    r += r.normalized() * fold
    return Vector((TX + r.x, max(0.006, TY + r.y), 0.010 + (TZ - 0.010 - 0.003) * (1 - drop ** 1.25)))
grid("Table", 150, 14, cloth, M_TABLE, closed=True)
fringe("TableFringe", lambda u: cloth(u, 0.0) + Vector((0, 0, 0.002)), 200, 0.011, M_CREAM)

# The ball, big, and its foot
R = 0.054
BALL = Vector((0, 0.108, TZ + 0.019 + R))
lathe("BallStand", [(0.0, 0.0), (0.038, 0.0), (0.041, 0.004), (0.036, 0.009), (0.027, 0.013), (0.026, 0.017), (0.034, 0.025), (0.0375, 0.031), (0.034, 0.032), (0.026, 0.022)], M_BRASS, at=(BALL.x, BALL.y, TZ + 0.0008), seg=26)

# The candle, in a stick with a handle
CX, CY = 0.207, 0.118
lathe("Stick", [(0.0, 0.0), (0.024, 0.0), (0.031, 0.006), (0.0315, 0.008), (0.028, 0.0075), (0.012, 0.004), (0.0075, 0.010), (0.0065, 0.016), (0.0115, 0.021), (0.0075, 0.026), (0.0115, 0.032), (0.013, 0.036), (0.011, 0.0365), (0.0, 0.034)], M_BRASS, at=(CX, CY, TZ + 0.0008), seg=20)
ring("Handle", (CX + 0.034, CY, TZ + 0.019), (0, 1, 0), 0.011, 0.0022, M_BRASS, seg=16, around=8)
WICK = TZ + 0.092
lathe("Candle", [(0.0098, 0.034), (0.0098, 0.050), (0.0094, 0.080), (0.0098, 0.087), (0.0088, 0.0895), (0.0055, 0.0865), (0.0, 0.086)], M_WAX, at=(CX, CY, TZ), seg=16)
for a, l in ((3.6, 0.030), (5.0, 0.018), (1.0, 0.024), (2.4, 0.012)):  # (what's run down it)
    p = Vector((CX + cos(a) * 0.0092, CY + sin(a) * 0.0092, TZ + 0.087))
    tube("Drip", [p, p - Vector((0, 0, l * 0.6)), p - Vector((0, 0, l))], [0.0018, 0.0021, 0.0030], M_WAX, seg=8, up=Vector((cos(a), sin(a), 0)))
tube("Wick", [(CX, CY, WICK - 0.007), (CX + 0.0004, CY, WICK + 0.002)], [0.0008, 0.0007], M_WOOD, seg=6, up=Vector((0, 1, 0)))
FLAME = Vector((CX, CY, WICK + 0.0005))

# The curtains: a teal drape either side, caught back, and crimson and teal swags across the top
def drape(side):
    def point(u, v):
        z = 0.008 + v * (H - 0.008)
        tie = math.exp(-((z - 0.23) / 0.07) ** 2)
        low = 1 / (1 + math.exp((z - 0.21) / 0.03))
        width = 0.108 - 0.058 * tie - 0.036 * low - 0.010 * math.exp(-((z - 0.35) / 0.1) ** 2)
        y = 0.047 + 0.012 * sin(u * pi * 5.0 + 0.4) * (1 - 0.5 * tie) - 0.008 * tie * sin(u * pi)
        return Vector((side * (W - 0.002 - width * u), y, z))
    grid(f"Drape{side}", 34, 30, point, M_TEAL, flip=side > 0)
    fringe(f"DrapeFringe{side}", lambda u: point(u, 0.0) + Vector((0, -0.001, 0.008)), 14, 0.013, M_GOLD)
    tube(f"DrapeCord{side}", [point(1, k / 30) + Vector((0, -0.001, 0)) for k in range(31)], [0.0032] * 31, M_GOLD, seg=8, up=Vector((0, 1, 0)))
    tube(f"Tie{side}", [Vector((side * (W - 0.004 - 0.054 * k / 8), 0.047 - 0.024 * sin(k / 8 * pi) ** 0.6, 0.240 - 0.014 * k / 8)) for k in range(9)], [0.0065] * 9, M_GOLD, seg=10)
    lathe(f"Tassel{side}", [(0.0, -0.040), (0.0092, -0.040), (0.0070, -0.013), (0.0034, -0.009), (0.0058, -0.004), (0.0038, 0.002), (0.0, 0.003)], M_GOLD, at=(side * (W - 0.057), 0.031, 0.222), seg=12)
drape(-1)
drape(1)
def swag(name, x0, x1, deep, y0, material, n=30):
    """one great loop of cloth, its folds following the loop"""
    def point(u, v):
        s = sin(u * pi) ** 0.8
        drop = 0.016 + (deep - 0.016) * s
        y = y0 - 0.010 * s * sin(v * pi) - 0.005 * sin(v * pi * 5) * s
        return Vector((x0 + (x1 - x0) * u, max(0.002, y), H - drop * (1 - v)))
    grid(name, n, 16, point, material)
    tube(name + "Cord", [point(k / n, 0) + Vector((0, -0.0015, 0.001)) for k in range(n + 1)], [0.0030] * (n + 1), M_GOLD, seg=8)
swag("SwagL", -W + 0.001, 0.0, 0.066, 0.030, M_CRIMSON)
swag("SwagR", 0.0, W - 0.001, 0.066, 0.030, M_CRIMSON)
swag("SwagM", -0.165, 0.165, 0.046, 0.0175, M_TEAL)

# ---------------------------------------------------------------- her

her = dict(to="her")
HEAD = Vector((0, 0.262, 0.386))
NECK = Vector((0, 0.292, 0.285))
OWN = {}  # (how big a sheet is, so its picture keeps its shape and its sharpness: name -> metres across and up)

# Under it all, going down behind the table
def body(u, v):
    a = -pi / 2 + u * 2 * pi
    k = v ** 1.6
    return Vector((cos(a) * (0.128 - 0.055 * k), 0.292 + sin(a) * (0.070 - 0.02 * k) * (0.55 if sin(a) > 0 else 1), 0.06 + v * 0.215))
grid("Body", 28, 6, body, M_ROBE, closed=True, weight=lambda u, v: {"chest": min(1, v * 1.6), "root": 1 - min(1, v * 1.6)}, **her)

# The cape over her shoulders, wide and round, and the border round its edge
def cape_at(a, k, off=0.0):
    """a: round her, from her front; k: 0 at the neck, 1 at the edge"""
    c, s = sin(a), -cos(a)
    rx = 0.040 + 0.110 * k ** 0.62 + off
    ry = (0.036 + 0.052 * k ** 0.62) * (0.52 if s > 0 else 1) + off
    front = max(0, cos(a)) ** 2
    z = 0.316 - 0.024 * k - (0.074 + 0.012 * front) * k ** 1.9
    fold = 0.004 * sin(a * 7) * k ** 2
    return Vector((c * (rx + fold), 0.290 + s * (ry + fold), z))
def cape_w(u, v):
    a = (u - 0.5) * 2 * pi
    k = max(0, 1 - v * 1.3) * max(0, abs(sin(a)) - 0.5) * 0.8
    return {"chest": 1 - k, f"upper_{'R' if sin(a) > 0 else 'L'}": k}
grid("Cape", 52, 9, lambda u, v: cape_at((u - 0.5) * 2 * pi, 1 - v), M_ROBE, closed=True, weight=cape_w, **her)
def ribbon(name, length, at, weight, nu, along=4, lift=0.0016):
    """a border laid on: at(u, v) with v 0 to 1 across it; thick enough to have an edge"""
    m = mat("Band" + name, image=picture("p_" + name, int(length * 5200), 146, border(length)))
    OWN["Band" + name] = (length, BAND)
    return grid("Band" + name, nu, along, at, m, weight=weight, **her)
def cape_edge(u, v):
    a = (u - 0.5) * 2 * pi
    return cape_at(a, 1.0 - 0.21 * v, 0.0022 + 0.0012 * sin(v * pi)) - Vector((0, 0, 0.001 * (1 - v)))
# (stepped evenly round the edge, which isn't a circle, so the stars keep their shape)
steps = [0.0]
for k in range(720):
    steps.append(steps[-1] + (cape_at((k + 1) / 720 * 2 * pi - pi, 0.93) - cape_at(k / 720 * 2 * pi - pi, 0.93)).length)
round_ = lambda u: float(np.interp(u * steps[-1], steps, np.linspace(0, 1, 721)))
ribbon("Cape", steps[-1], lambda u, v: cape_edge(round_(u), v), lambda u, v: cape_w(round_(u), v * 0.21), 84)
tube("CapeHem", [cape_at((k / 60 - 0.5) * 2 * pi, 1.0, 0.0012) for k in range(61)], [0.0030] * 61, M_LINING, seg=8, weights=[cape_w(k / 60, 0) for k in range(61)], **her)

# What's in the hood: nothing. Black, with two eyes in it
ball("Void", HEAD + Vector((0, -0.006, -0.010)), (0.079, 0.062, 0.088), M_VOID, seg=22, rows=14, weight="head", **her)
def void_front(x, z):
    c = HEAD + Vector((0, -0.006, -0.010))
    k = 1 - (x / 0.079) ** 2 - ((z - c.z) / 0.088) ** 2
    return c.y - 0.062 * math.sqrt(max(0.05, k))
EYES = {}
for s, x in (("L", -0.0285), ("R", 0.0285)):
    z = HEAD.z - 0.004
    y = void_front(x, z)
    EYES[s] = Vector((x, y - 0.002, z))
    def oval(u, v, x=x, y=y, z=z):
        a, r = u * 2 * pi, 1 - v
        return Vector((x + cos(a) * r * 0.0118, y - 0.0016 - 0.002 * (1 - r * r) + (abs(x + cos(a) * r * 0.0118) - abs(x)) * 0.35, z + sin(a) * r * 0.0265))
    ob = grid(f"Eye{s}", 24, 3, oval, mat("Eye", "#c9f4ff", emit=1.0), closed=True, weight=f"eye_{s}", to="eyes")

# The hood: a great soft egg with its front cut out, its cloth in a few bold folds, slumped at the back
HX, HY, HZ = 0.137, 0.112, 0.128
def hood(u, v, shrink=0.0):
    # (u round the opening from underneath, v from the opening to the back)
    a = -pi / 2 + u * 2 * pi
    b0 = 0.66 + 0.05 * abs(cos(a)) - (0.03 if sin(a) < 0 else 0) * abs(sin(a))
    b = b0 + (pi - b0) * v
    c, s, sb, cb = cos(a), sin(a), sin(b), cos(b)
    p = Vector((c * sb * (HX - shrink), -cb * ((HY if cb > 0 else 0.066) - shrink), s * sb * (HZ - shrink)))
    up, back = max(0, s) * sb, max(0, -cb)
    p.z += 0.020 * up ** 3 * (0.4 + 0.6 * back) - 0.010 * back ** 2
    if s < 0:  # (it widens where it lies on her shoulders)
        p.x *= 1 + 0.10 * (-s) * sb
        p.z *= 1 - 0.16 * back
    k = min(1, v * 5) * min(1, (1 - v) * 4)
    # (folds from the crown down to either side, each a soft roll with a sharp valley)
    f = abs(sin(a * 2.5 + 0.7 + 1.5 * v)) ** 0.7 - 0.6
    p *= 1 + (0.062 * f * k * (0.35 + 0.65 * abs(c)))
    return HEAD + Vector((0, 0.004, 0)) + p
grid("Hood", 76, 20, hood, M_HOOD, closed=True, weight="head", **her)
# (only as deep as is seen: the black hides the rest, and nothing of it can come through at the back)
grid("HoodInside", 44, 11, lambda u, v: hood(u, v, 0.0085), M_LINING, closed=True, weight="head", flip=True, **her)
def hem(u, w):
    a, b = hood(u, 0, 0.0075), hood(u, 0)
    m = (a + b) / 2
    out = (b - a).normalized()
    ang = w * 2 * pi
    return m + out * cos(ang) * 0.0068 + Vector((0, -1, 0)) * sin(ang) * 0.0058
make("HoodHem", [hem(i / 60, j / 8) for j in range(8) for i in range(60)], [[j * 60 + i, j * 60 + (i + 1) % 60, ((j + 1) % 8) * 60 + (i + 1) % 60, ((j + 1) % 8) * 60 + i] for j in range(8) for i in range(60)], M_HOOD, None, "head", to="her")

# Her veil: one sheer sheet over the opening, longest in the middle, silver beads along its edge.
# It hangs from the head by four bones, so it can sway and flutter
VT, VW = HEAD.z + 0.073, 0.064
def veil(u, v):
    x = (u - 0.5) * 2
    z0 = HEAD.z - 0.069 - 0.017 * (1 - abs(x)) + 0.003 * cos(x * pi * 5)
    z = z0 + (VT - z0) * v
    wide = VW * (1 - 0.30 * max(0, v - 0.55) ** 1.4 / 0.45 ** 1.4)
    y = 0.166 + 0.018 * x * x + 0.010 * v ** 2
    y -= 0.0026 * (1 - v) * cos(x * pi * 5)
    return Vector((x * wide, y, z))
def veil_w(u, v):
    k = min(1, max(0, (0.72 - v) / 0.72)) ** 1.2
    l, r = max(0, 1 - u * 2), max(0, u * 2 - 1)
    return {"veil_t": 1 - k, "veil_l": k * l, "veil_r": k * r, "veil_c": k * (1 - l - r)}
grid("Veil", 24, 14, veil, mat("Veil", "#8a78a8"), weight=veil_w, to="veil")
for k in range(19):
    u = k / 18
    ball("Bead", veil(u, 0) + Vector((0, -0.0006, 0)), (0.0031, 0.0031, 0.0031), M_BEAD, seg=8, rows=6, weight=lambda _u, _v, u=u: veil_w(u, 0), **her)

def hang(z, bone):  # (by height)
    k = min(1, max(0, 0.362 - z) / 0.12)
    return {"head": 1 - k, bone: k}
# Her hair: one thick lock to a side, out of the hood and down over the cape
def lock(name, side, path, radii, bone):
    pts = [Vector(p) for p in path]
    fine, rr = [], []
    n = 17
    for i in range(n + 1):  # (Catmull-Rom through them)
        t = i / n * (len(pts) - 1)
        k = min(int(t), len(pts) - 2)
        t -= k
        p0, p1, p2, p3 = pts[max(k - 1, 0)], pts[k], pts[k + 1], pts[min(k + 2, len(pts) - 1)]
        fine.append(0.5 * ((2 * p1) + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
        rr.append(radii[k] + (radii[k + 1] - radii[k]) * t)
    def at(u, v):
        i = round(v * n)
        d = (fine[min(i + 1, n)] - fine[max(i - 1, 0)]).normalized()
        front = Vector((0, -1, 0))
        s = d.cross(front).normalized()
        f = s.cross(d).normalized()
        a = u * 2 * pi
        r = rr[i] * (1 + 0.10 * cos(a * 5))  # (a few grooves down it)
        return fine[i] + s * cos(a) * r + f * sin(a) * r * 0.62
    ob = grid(name, 25, n, at, M_HAIR, closed=True, weight=lambda u, v: hang(at(u, v).z, bone), uv=lambda u, v: (u, v), **her)
for side, s in ((-1, "L"), (1, "R")):
    x = lambda k: side * k
    lock(f"Lock{s}", side, [(x(0.056), 0.226, 0.482), (x(0.063), 0.206, 0.428), (x(0.070), 0.186, 0.372), (x(0.074), 0.161, 0.325), (x(0.078), 0.161, 0.278), (x(0.086), 0.170, 0.232), (x(0.080), 0.166, 0.186)], [0.012, 0.0165, 0.0200, 0.0215, 0.0215, 0.0175, 0.0012], f"hair_{s}")

# The brooch at her throat: a turquoise in a scalloped gold setting, big
BR = Vector((0, 0.186, 0.268))
ball("BroochBack", BR + Vector((0, 0.003, 0)), (0.0200, 0.0055, 0.0235), M_BRASS, seg=24, rows=10, weight="chest", **her)
for k in range(14):
    a = k / 14 * 2 * pi
    ball("Scallop", BR + Vector((cos(a) * 0.0195, 0.001, sin(a) * 0.0230)), (0.0043, 0.0034, 0.0043), M_BRASS, seg=8, rows=6, weight="chest", **her)
ball("Stone", BR + Vector((0, -0.0015, 0)), (0.0140, 0.0068, 0.0172), M_STONE, seg=20, rows=12, weight="chest", **her)

# Her arms: great bell sleeves with a border at the cuff, and a small hand out of each, held
# either side of the ball
SKEL = {}
def arm(s):
    side = 1 if s == "R" else -1
    X = lambda x: side * x
    shoulder, elbow, wrist = Vector((X(0.092), 0.290, 0.262)), Vector((X(0.152), 0.240, 0.196)), Vector((X(0.1145), 0.111, 0.180))
    # A hand modelled flat, palm down, pointing out of the cupboard, then turned up on its edge
    # with its palm to the ball
    M = Matrix.Translation(wrist) @ Matrix.Rotation(math.radians(-62 * side), 4, "Z") @ Matrix.Rotation(math.radians(76 * side), 4, "Y")
    turnM = M.to_3x3()
    SKEL[s] = dict(shoulder=shoulder, elbow=elbow, wrist=wrist, knuckles=M @ Vector((0, -0.030, 0)), fingers=[], thumb=None, axis=(turnM @ Vector((1, 0, 0))).normalized(), up=(turnM @ Vector((0, 0, 1))).normalized(), aim=(turnM @ Vector((0, -1, 0))).normalized())
    parts = []
    def put(ob):
        ob.data.transform(M)
        parts.append(ob)
    aim = Vector((0, -1, 0))
    put(tube(f"Palm{s}", [(0, 0.004, 0), (0, -0.010, 0.001), (0, -0.024, 0.001), (0, -0.031, 0)], [0.0088, 0.0135, 0.0155, 0.0140], M_SKIN, seg=16, squash=0.52, weight=f"hand_{s}", **her))
    lengths = [0.034, 0.039, 0.037, 0.029]
    for i in range(4):  # from the first finger to the little one
        base = Vector((-side * (0.0112 - i * 0.0075), -0.0295 + (0.002 if i == 3 else 0), 0.0008))
        way = Vector((-side * (0.12 - i * 0.09), -1, 0)).normalized()
        l = lengths[i]
        mid = base + way * l * 0.5 + Vector((0, 0, 0.0014))
        end = base + way * l + Vector((0, 0, -0.0050))
        a, b = f"f{i}a_{s}", f"f{i}b_{s}"
        put(tube(f"Finger{i}{s}", [base, base.lerp(mid, 0.5) + Vector((0, 0, 0.0005)), mid, mid.lerp(end, 0.5) + Vector((0, 0, 0.0004)), end], [0.0054, 0.0049, 0.0049, 0.0044, 0.0034], M_SKIN, seg=10, weights=[{f"hand_{s}": 0.6, a: 0.4}, {a: 1}, {a: 0.5, b: 0.5}, {b: 1}, {b: 1}], **her))
        d = (end - mid).normalized()
        put(ball(f"Nail{i}{s}", end - d * 0.0005 + Vector((0, 0, 0.0022)), (0.0026, 0.0040, 0.0013), M_NAIL, seg=8, rows=6, weight=b, **her))
        SKEL[s]["fingers"].append((M @ base, M @ mid, M @ end))
        if (s, i) in (("R", 0), ("R", 2), ("L", 0), ("L", 1), ("L", 2)):
            at = base.lerp(mid, 0.55) + Vector((0, 0, 0.0004))
            put(ring(f"Ring{i}{s}", at, (mid - base).normalized(), 0.0051, 0.0014, M_BRASS, seg=16, weight=a, **her))
            stone = {("R", 0): M_RUBY, ("L", 1): M_ONYX, ("R", 2): M_STONE, ("L", 0): M_STONE}.get((s, i))
            if stone:
                put(ball(f"Gem{i}{s}", at + Vector((0, 0, 0.0062)), (0.0038, 0.0038, 0.0026), stone, seg=10, rows=6, weight=a, **her))
    base, mid, end = Vector((-side * 0.0105, -0.010, 0)), Vector((-side * 0.0205, -0.020, -0.001)), Vector((-side * 0.0235, -0.034, -0.003))
    put(tube(f"Thumb{s}", [base, mid, end], [0.0066, 0.0056, 0.0038], M_SKIN, seg=10, weights=[{f"hand_{s}": 0.7, f"thumb_{s}": 0.3}, {f"thumb_{s}": 1}, {f"thumb_{s}": 1}], **her))
    put(ball(f"ThumbNail{s}", end + Vector((0, 0, 0.0026)), (0.0029, 0.0042, 0.0014), M_NAIL, seg=8, rows=6, weight=f"thumb_{s}", **her))
    SKEL[s]["thumb"] = (M @ base, M @ end)
    # The wrist, in a dark under-sleeve
    tube(f"Wrist{s}", [elbow.lerp(wrist, 0.5), elbow.lerp(wrist, 0.93)], [0.0135, 0.0125], M_LINING, seg=12, weights=[{f"fore_{s}": 1}, {f"fore_{s}": 0.6, f"hand_{s}": 0.4}], **her)
    # The sleeve. Its rings hang: each is longer underneath than on top
    way = (wrist - elbow).normalized()
    line = [shoulder, shoulder.lerp(elbow, 0.45), elbow + Vector((0, 0, 0.004)), elbow.lerp(wrist, 0.35), elbow.lerp(wrist, 0.62), elbow.lerp(wrist, 0.86)]
    rad = [0.030, 0.037, 0.038, 0.037, 0.0385, 0.041]
    hang = [1.0, 1.0, 1.0, 1.04, 1.10, 1.14]
    wts = [{f"upper_{s}": 0.6, "chest": 0.4}, {f"upper_{s}": 1}, {f"upper_{s}": 0.5, f"fore_{s}": 0.5}, {f"fore_{s}": 1}, {f"fore_{s}": 1}, {f"fore_{s}": 1}]
    n = len(line) - 1
    def sleeve(u, t, off=0.0):
        """t: 0 at her shoulder, 1 at the cuff"""
        k = min(int(t * n), n - 1)
        f = t * n - k
        c = line[k].lerp(line[k + 1], f)
        r = rad[k] + (rad[k + 1] - rad[k]) * f + off
        h = hang[k] + (hang[k + 1] - hang[k]) * f
        d0 = (line[min(k + 1, n)] - line[max(k - 1, 0)]).normalized()
        d1 = (line[min(k + 2, n)] - line[k]).normalized()
        d = d0.lerp(d1, f).normalized()
        a = d.cross(Vector((0, 0, 1))).normalized()
        b = a.cross(d).normalized()
        ang = u * 2 * pi
        y = sin(ang)
        p = c + a * cos(ang) * r * 0.92 + b * y * r * (h if y < 0 else 0.9)
        p.z = max(p.z, TZ + 0.0035 + 0.0015 * (off < 0))
        return p
    def sleeve_w(t):
        k = min(int(t * n), n - 1)
        f = t * n - k
        out = {}
        for w, m in ((wts[k], 1 - f), (wts[k + 1], f)):
            for name, val in w.items():
                out[name] = out.get(name, 0) + val * m
        return out
    grid(f"Sleeve{s}", 26, 14, lambda u, v: sleeve(u, v), M_ROBE, closed=True, flip=True, weight=lambda u, v: sleeve_w(v), **her)
    grid(f"SleeveInside{s}", 28, 5, lambda u, v: sleeve(u, 1 - v * 0.4, -0.0035), M_LINING, closed=True, flip=True, weight=f"fore_{s}", **her)
    # (its border runs round it, a little in from the edge)
    ribbon(f"Cuff{s}", 0.27, lambda u, v: sleeve(side * (0.25 - u) if side > 0 else u - 0.75, 0.985 - 0.235 * v, 0.0018 + 0.001 * sin(v * pi)), lambda u, v: sleeve_w(0.985 - 0.235 * v), 40)
    edge = [sleeve(k / 28, 1, -0.0016) for k in range(28)]
    mid = sum(edge, Vector()) / 28
    verts = [c + (c - mid).normalized() * cos(j / 8 * 2 * pi) * 0.0034 + way * sin(j / 8 * 2 * pi) * 0.0030 for j in range(8) for c in edge]
    make(f"CuffHem{s}", verts, [[j * 28 + k, j * 28 + (k + 1) % 28, ((j + 1) % 8) * 28 + (k + 1) % 28, ((j + 1) % 8) * 28 + k] for j in range(8) for k in range(28)], M_LINING, None, f"fore_{s}", to="her")
arm("L")
arm("R")

# ---------------------------------------------------------------- checks: nothing inside out

def inside_out(ob):
    """Closed parts only: from each triangle's middle along its normal, an even number of walls"""
    import bmesh
    bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.triangulate(bm, faces=bm.faces)
    if any(len(e.link_faces) != 2 for e in bm.edges):
        bm.free(); return None
    tree = BVHTree.FromBMesh(bm); bad = 0
    for f in bm.faces:
        if f.calc_area() < 1e-10: continue
        o, n, count = f.calc_center_median() + f.normal * 1e-6, f.normal + Vector((0.0013, 0.0021, 0.0017)), 0
        while count < 50:
            hit = tree.ray_cast(o, n)
            if hit[0] is None: break
            count += 1; o = hit[0] + n * 1e-6
        bad += count % 2
    total = len(bm.faces); bm.free()
    return bad / max(total, 1)
bpy.context.view_layer.update()
for ob in GROUPS["room"] + GROUPS["her"] + GROUPS["eyes"] + GROUPS["veil"]:
    b = inside_out(ob)
    if b is not None and b > 0.05:
        ob.data.flip_normals()
        after = inside_out(ob)
        print(f"WINDING {ob.name}: {b:.2f} -> {after:.2f}")
        assert after <= 0.08, ob.name
# (and the open ones face whoever looks in: the way out of their own middle, or out of the front)
for ob in GROUPS["room"] + GROUPS["her"] + GROUPS["eyes"] + GROUPS["veil"]:
    if inside_out(ob) is not None:
        continue
    c = sum((v.co for v in ob.data.vertices), Vector()) / len(ob.data.vertices)
    walls = ob.name.split(".")[0] in ("LeftWall", "RightWall", "Floor", "Ceiling")
    flat_ = ob.name.startswith(("Drape", "Swag", "Back", "Eye", "Veil")) and "Cord" not in ob.name
    within = ob.name.startswith(("HoodInside", "SleeveInside"))
    score = 0
    for p in ob.data.polygons:
        want = Vector((0, 0.18, 0.28)) - p.center if walls else Vector((0, -1, 0)) if flat_ else (p.center - c) * (-1 if within else 1)
        score += p.area * (1 if p.normal.dot(want) > 0 else -1)
    area = sum(p.area for p in ob.data.polygons)
    print(f"OPEN {ob.name}: {score / area:.2f}")
    if score < 0 and not ob.name.endswith("Fringe"):
        ob.data.flip_normals()

# ---------------------------------------------------------------- the light, baked

OWN.update({"Hood": (0.80, 0.27, 0.8), "Cape": (0.80, 0.12, 0.9), "HoodHem": (0.6, 0.04, 0.8), "SleeveL": (0.25, 0.19, 0.9), "SleeveR": (0.25, 0.19, 0.9), "Table": (1.35, 0.26, 1.0),
            "BackCloth": (0.8, 0.56, 0.8), "Drape-1": (0.18, 0.56, 0.9), "Drape1": (0.18, 0.56, 0.9), "SwagL": (0.36, 0.11, 0.9), "SwagR": (0.36, 0.11, 0.9), "SwagM": (0.36, 0.09, 0.9)})
for k in ("LockL", "LockR"):
    OWN[k] = (0.13, 0.27, 1.0)
def join(obs, name):
    for n, ob in enumerate(obs):
        ob.data.uv_layers.new(name="own")
        src, own = ob.data.uv_layers["src"].data, ob.data.uv_layers["own"].data
        w, h, k = (*OWN.get(ob.name, (0, 0)), 3.0)[:3]
        for li in range(len(own)):
            own[li].uv = (src[li].uv.x * w * k + n * 9, src[li].uv.y * h * k) if w else (-5, -5)
    bpy.ops.object.select_all(action="DESELECT")
    for ob in obs:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = ob.data.name = name
    bake = ob.data.uv_layers.new(name="UVMap")
    ob.data.uv_layers.active = ob.data.uv_layers["UVMap"]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0.0025, area_weight=0.2)
    bpy.ops.object.mode_set(mode="OBJECT")
    # (more of the picture for what's looked at, less for what faces away; and cloth with a picture
    # of its own is laid out flat and square, at the size it really is)
    me, uv, own = ob.data, ob.data.uv_layers["UVMap"].data, ob.data.uv_layers["own"].data
    close = {"Skin": 1.4, "Nail": 2.6, "Ruby": 1.5, "Onyx": 1.5, "Turquoise": 1.8, "Bead": 2.4, "Brass": 2.0, "Void": 0.05, "SideWall": 0.6, "DarkWood": 0.6}
    def size(p, at):
        c = [at(i) for i in p.loop_indices]
        return abs(sum(c[i][0] * c[(i + 1) % len(c)][1] - c[(i + 1) % len(c)][0] * c[i][1] for i in range(len(c)))) / 2
    scale = math.sqrt(sum(size(p, lambda i: uv[i].uv) for p in me.polygons) / sum(p.area for p in me.polygons))
    for p in me.polygons:
        if own[p.loop_start].uv.x > -1:
            for li in p.loop_indices:
                uv[li].uv = own[li].uv * scale
            continue
        k = close.get(me.materials[p.material_index].name, 0.3 if name == "Teller" and (p.normal.y > 0.35 or p.center.z < 0.14) else 1.0)
        for li in p.loop_indices:
            uv[li].uv *= k
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method="FRACTION", margin=0.0035, shape_method="AABB")
    bpy.ops.object.mode_set(mode="OBJECT")
    return ob
room = join(GROUPS["room"], "Parlour")
teller = join(GROUPS["her"], "Teller")
for ob in GROUPS["eyes"] + GROUPS["veil"]:
    ob.hide_render = True
print("TRIS", *(f"{o.name} {sum(len(p.vertices) - 2 for p in o.data.polygons)}" for o in (room, teller)))

def lamp(name, at, colour, watts, size):
    l = bpy.data.lights.new(name, "POINT")
    l.color, l.energy, l.shadow_soft_size = lin(colour), watts, size
    ob = bpy.data.objects.new(name, l)
    ob.location = at
    scene.collection.objects.link(ob)
lamp("CandleLight", FLAME + Vector((-0.004, -0.004, 0.022)), "#ffb765", 1.15, 0.022)
lamp("BallLight", BALL + Vector((0, 0.0, 0.0)), "#a58cff", 0.30, 0.05)
lamp("Platform", (-0.12, -0.42, 0.50), "#ffe2c4", 2.6, 0.12)  # (what comes in at the open door)
lamp("Above", (-0.20, 0.10, 0.47), "#b9a8ff", 0.55, 0.05)  # (a cool light on the far side of her hood)
lamp("Behind", (0.0, 0.318, 0.10), "#ff9a4a", 0.5, 0.03)  # (warm on the cloth behind her)
world = bpy.data.worlds.new("Dark")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.03, 0.024, 0.042, 1)
scene.world = world
scene.render.engine = "CYCLES"
scene.cycles.samples = int(os.environ.get("TELLER_SAMPLES", 300))
scene.cycles.max_bounces = 5
try:
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "OPTIX"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "OPTIX"
    scene.cycles.device = "GPU"
except Exception as e:
    print("NO GPU", e)

GLOWING = {m: next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Emission Strength"] for m in MATS.values()}
GLOW = {m: s.default_value for m, s in GLOWING.items()}
def bake(ob, size, called="Light"):
    """The light on it, and then what glows by itself on top (so her eyes don't leave their
    glow behind on her lids when they're shut)"""
    passes = []
    for kind in ("COMBINED", "EMIT"):
        for m, s in GLOWING.items():
            s.default_value = GLOW[m] if kind == "EMIT" else 0
        image = bpy.data.images.new(f"{ob.name}{kind}", size, size, float_buffer=True)
        for m in ob.data.materials:
            t = m.node_tree.nodes.new("ShaderNodeTexImage")
            t.image = image
            m.node_tree.nodes.active = t
        bpy.ops.object.select_all(action="DESELECT")
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        scene.render.bake.margin = 5
        bpy.ops.object.bake(type=kind, use_clear=True)
        px = np.empty(size * size * 4, np.float32)
        image.pixels.foreach_get(px)
        passes.append(px)
    px = np.clip(passes[0] + passes[1], 0, 1)
    px = np.where(px <= 0.0031308, px * 12.92, 1.055 * np.power(np.maximum(px, 1e-9), 1 / 2.4) - 0.055)
    px[3::4] = 1
    image = bpy.data.images.new(ob.name + called, size, size)
    image.pixels.foreach_set(px.astype(np.float32))
    image.pack()
    return image
pictures = {room: bake(room, 1024), teller: bake(teller, 1536)}
# (and what the ball alone lights, when it's charged: the station adds it on, as much as it likes)
for l in bpy.data.objects:
    if l.type == "LIGHT":
        l.hide_render = l.name != "BallLight"
bpy.data.objects["BallLight"].data.energy = 1.5
world.node_tree.nodes["Background"].inputs[0].default_value = (0, 0, 0, 1)
for m in GLOW:
    GLOW[m] = 0
lit = {room: bake(room, 512, "Charged"), teller: bake(teller, 768, "Charged")}

for ob, image in pictures.items():
    m = bpy.data.materials.new(ob.name)
    m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    p.inputs["Roughness"].default_value = 1
    t = m.node_tree.nodes.new("ShaderNodeTexImage")
    t.image = image
    m.node_tree.links.new(t.outputs[0], p.inputs["Base Color"])
    g = m.node_tree.nodes.new("ShaderNodeTexImage")
    g.image = lit[ob]
    m.node_tree.links.new(g.outputs[0], p.inputs["Emission Color"])
    p.inputs["Emission Strength"].default_value = 1
    ob.data.materials.clear()
    ob.data.materials.append(m)
    for poly in ob.data.polygons:
        poly.material_index = 0
    ob.data.uv_layers.remove(ob.data.uv_layers["src"])
    ob.data.uv_layers.remove(ob.data.uv_layers["own"])

# Her eyes, one mesh, and her veil: how thick it is, in grey (folds, a hem, and a scatter of sparks)
bpy.ops.object.select_all(action="DESELECT")
for ob in GROUPS["eyes"]:
    ob.select_set(True)
bpy.context.view_layer.objects.active = GROUPS["eyes"][0]
bpy.ops.object.join()
eyes = bpy.context.view_layer.objects.active
eyes.name = eyes.data.name = "Eyes"
veil_ob = GROUPS["veil"][0]
eyes.hide_render = veil_ob.hide_render = False
rng = np.random.default_rng(7)
def gauze(u, v):
    x = (u - 0.5) * 2
    k = 0.36 + 0.13 * (0.5 - 0.5 * np.cos(x * pi * 5)) ** 2 + 0.05 * np.sin(x * 31 + v * 2) + 0.22 * smooth(0.05, v, 0.05) + 0.10 * smooth(0.12, 1 - v, 0.2)
    for _ in range(40):
        sx, sy, r = rng.random(), rng.random(), 0.004 + 0.005 * rng.random()
        k = np.maximum(k, 0.95 * smooth(r, np.hypot((u - sx), (v - sy) * 1.15), 0.005))
    return [k, k, k]
m = mat("Gauze", image=picture("VeilThickness", 256, 256, gauze))
next(n for n in m.node_tree.nodes if n.type == "UVMAP").uv_map = "UVMap"
veil_ob.data.uv_layers["src"].name = "UVMap"
veil_ob.data.materials.clear()
veil_ob.data.materials.append(m)

# The ball and the flame: shapes only, lit by the station (src/station/fortune/teller.ts)
GROUPS["alone"] = []
glass = mat("Glass", "#8f7dff")
ball("Ball", BALL, (R, R, R), glass, seg=32, rows=20, to="alone")
fire = mat("Fire", "#ffd27a", emit=1.0)
def flame(u, v):
    a = u * 2 * pi
    r = 0.0064 * sin(min(1, v * 1.02) * pi) ** 0.8 * (1 - 0.45 * v)
    return Vector((cos(a) * r, sin(a) * r, v * 0.031)) + FLAME
fire_ob = grid("Flame", 10, 8, flame, fire, closed=True, to="alone")
# (its own middle is its foot, so it can be stretched)
fire_ob.data.transform(Matrix.Translation(-FLAME)); fire_ob.location = FLAME
ball_ob = bpy.data.objects["Ball"]
ball_ob.data.transform(Matrix.Translation(-BALL)); ball_ob.location = BALL

# ---------------------------------------------------------------- her bones

arm_data = bpy.data.armatures.new("Bones")
rig = bpy.data.objects.new("Rig", arm_data)
scene.collection.objects.link(rig)
bpy.ops.object.select_all(action="DESELECT")
bpy.context.view_layer.objects.active = rig
rig.select_set(True)
bpy.ops.object.mode_set(mode="EDIT")
def bone(name, head, tail, parent=None, deform=True):
    e = arm_data.edit_bones.new(name)
    e.head, e.tail = head, tail
    e.use_deform = deform
    if parent:
        e.parent = arm_data.edit_bones[parent]
Z = Vector((0, 0, 1))
bone("root", (0, 0.293, 0.06), (0, 0.293, 0.11))
bone("chest", (0, 0.293, 0.15), (0, 0.293, 0.25), "root")
bone("head", NECK, NECK + Z * 0.1, "chest")
for s in "LR":
    bone(f"eye_{s}", EYES[s], EYES[s] + Z * 0.02, "head")
bone("veil_t", (0, 0.176, VT), (0, 0.176, VT - 0.04), "head")
for name, x in (("veil_l", -VW), ("veil_c", 0), ("veil_r", VW)):
    y = veil(0.5 + x / VW / 2, 0.6).y
    bone(name, (x, y, HEAD.z + 0.030), (x, y, HEAD.z - 0.01), "veil_t")
for side, s in ((-1, "L"), (1, "R")):
    bone(f"hair_{s}", (side * 0.086, 0.178, 0.350), (side * 0.088, 0.176, 0.300), "head")
for s in "LR":
    k = SKEL[s]
    bone(f"upper_{s}", k["shoulder"], k["elbow"], "chest")
    bone(f"fore_{s}", k["elbow"], k["wrist"], f"upper_{s}")
    bone(f"hand_{s}", k["wrist"], k["knuckles"], f"fore_{s}")
    for i, (a, m, e) in enumerate(k["fingers"]):
        bone(f"f{i}a_{s}", a, m, f"hand_{s}")
        bone(f"f{i}b_{s}", m, e, f"f{i}a_{s}")
    bone(f"thumb_{s}", *k["thumb"], f"hand_{s}")
    bone(f"reach_{s}", k["wrist"], k["knuckles"], None, deform=False)
bpy.ops.object.mode_set(mode="POSE")
for s in "LR":
    c = rig.pose.bones[f"fore_{s}"].constraints.new("IK")
    c.target, c.subtarget, c.chain_count = rig, f"reach_{s}", 2
    c = rig.pose.bones[f"hand_{s}"].constraints.new("COPY_ROTATION")
    c.target, c.subtarget = rig, f"reach_{s}"
for p in rig.pose.bones:
    p.rotation_mode = "QUATERNION"
bpy.ops.object.mode_set(mode="OBJECT")
for ob in (teller, eyes, veil_ob):
    ob.parent = rig
    ob.modifiers.new("Armature", "ARMATURE").object = rig

# ---------------------------------------------------------------- her clips

FPS = 24
scene.render.fps = FPS
rig.animation_data_create()
VEIL = ["veil_l", "veil_c", "veil_r"]
KEYED = ["root", "chest", "head", "eye_L", "eye_R", "veil_t", *VEIL, "hair_L", "hair_R", "reach_L", "reach_R"] + [f"thumb_{s}" for s in "LR"] + [f"f{i}{j}_{s}" for s in "LR" for i in range(4) for j in "ab"]
def rest(name):
    return arm_data.bones[name].matrix_local.to_3x3()
def turn(x=0, y=0, z=0):
    """degrees about the parlour's own axes: +x bows forward, +z turns her to our right"""
    return Euler([math.radians(v) for v in (x, y, z)]).to_quaternion()
def pose(frame, at, **p):
    """at: how each part is, over how it's modelled"""
    full = {**REST, **at, **p}
    # (what hangs from her head hangs straight, more or less, however it's bowed)
    bow = full["chest"][0] + full["head"][0]
    for name in KEYED:
        pb = rig.pose.bones[name]
        rot, move, size = Quaternion(), Vector(), Vector((1, 1, 1))
        if name in ("root", "chest", "head"):
            rot = turn(*full[name])
            move = Vector(full.get(name + "_at", (0, 0, 0)))
        elif name.startswith("eye"):
            w, h = full[name] if isinstance(full[name], tuple) else (1, full[name])
            size = Vector((w, h, 1))
        elif name == "veil_t":
            rot = turn(-0.62 * bow + full["veil"][0], full["veil"][1], 0)
        elif name in VEIL:
            rot = turn(-0.12 * bow + full["stir"][VEIL.index(name)], 0, 0)
        elif name.startswith("hair"):
            rot = turn(-0.7 * bow + full["hair"], (-1 if name[-1] == "R" else 1) * full["lift"], 0)
        elif name.startswith("reach"):
            s = name[-1]
            m = 1 if s == "R" else -1
            if len(full["hand_" + s]) == 3:
                move, rot = held(s, *full["hand_" + s])
            else:
                x, y, z, rx, ry, rz = full["hand_" + s]
                move, rot = Vector((x * m, y, z)), turn(rx, ry * m, rz * m)
        else:
            s = name[-1]
            curl = full["fingers_" + s][4] if name.startswith("thumb") else full["fingers_" + s][int(name[1])] * (1 if name[2] == "a" else 0.8)
            rot = Quaternion(SKEL[s]["axis"], math.radians(curl))
            fan = -1.6 * full["fan"] if name.startswith("thumb") else full["fan"] * (int(name[1]) - 1.5) / 1.5 if name[2] == "a" else 0
            rot = Quaternion(SKEL[s]["up"], math.radians(fan * (1 if s == "R" else -1))) @ rot
        r = rest(name)
        pb.rotation_quaternion = (r.inverted().to_quaternion() @ rot @ r.to_quaternion())
        pb.location = r.inverted() @ move
        pb.scale = size
        for path in ("rotation_quaternion", "location", "scale"):
            pb.keyframe_insert(path, frame=frame)
def held(s, at, fingers, palm):
    """how far a hand goes, and turns, for its wrist to be `at`, its fingers pointing one way and its
    palm facing another; given for the hand on our right, and the same in the mirror for the other"""
    flip = lambda v: Vector((v[0] * (1 if s == "R" else -1), v[1], v[2]))
    def frame(aim, face):
        aim = aim.normalized()
        face = (face - aim * face.dot(aim)).normalized()
        return Matrix((aim, face, aim.cross(face))).transposed()
    k = SKEL[s]
    m = frame(flip(fingers), flip(palm)) @ frame(k["aim"], -k["up"]).transposed()
    return flip(at) - k["wrist"], m.to_quaternion()
def both(at, fingers, palm):
    return dict(hand_L=(at, fingers, palm), hand_R=(at, fingers, palm))
def fingers(*curl):
    return dict(fingers_L=curl, fingers_R=curl)
REST = dict(root=(0, 0, 0), chest=(0, 0, 0), head=(0, 0, 0), eye_L=1.0, eye_R=1.0, veil=(0, 0), stir=(0, 0, 0), hair=0, lift=0, fan=0,
            hand_L=(0, 0, 0, 0, 0, 0), hand_R=(0, 0, 0, 0, 0, 0), fingers_L=(0, 0, 0, 0, 0), fingers_R=(0, 0, 0, 0, 0))
def clip(name):
    a = bpy.data.actions.new(name)
    a.use_fake_user = True
    rig.animation_data.action = a
    return a

SHUT = (0.9, 0.015)
ASLEEP = dict(chest=(4, 0, 0), chest_at=(0, 0, -0.003), head=(15, 5, 5), veil=(8, 0), stir=(5, 5, 5), eye_L=SHUT, eye_R=SHUT, fingers_L=(5, 6, 6, 5, 2), fingers_R=(5, 6, 5, 6, 2),
              hand_L=(0.004, 0.004, -0.004, 0, 0, 0), hand_R=(0.004, 0.004, -0.004, 0, 0, 0))
clip("Sleep")
pose(0, ASLEEP); pose(48, ASLEEP, chest=(3, 0, 0), chest_at=(0, 0, 0), head=(13.5, 5, 5), stir=(3, 2, 3)); pose(96, ASLEEP)

# Waking: a jolt, one eye, then the other, wide; then she has a look at you
clip("Wake")
UP = (-9, -10, -9, -7, -4)
pose(0, ASLEEP)
pose(5, ASLEEP, chest=(4.5, 0, 0), head=(17, 5, 5))
pose(10, ASLEEP, chest=(1, 0, 0), head=(3, -4, 4), fingers_L=UP, fingers_R=UP, hand_L=(0.008, 0.002, 0.006, 0, 0, 0), hand_R=(0.008, 0.002, 0.006, 0, 0, 0), veil=(-5, 0), stir=(-4, -5, -4), hair=-6, lift=7)
pose(14, ASLEEP, chest=(2, 0, 0), head=(8, -6, 2), veil=(2, 0), stir=(1, 2, 1), hair=2)
pose(17, REST, chest=(2, 0, 0), head=(8, -7, 2), eye_R=(1.08, 1.1), eye_L=SHUT, veil=(-2, 0), stir=(-2, -2, -2))
pose(25, REST, chest=(2, 0, 0), head=(6, -8, -6), eye_R=1.0, eye_L=SHUT)
pose(28, REST, chest=(1, 0, 0), head=(4, -4, -3), eye_L=(1.1, 1.18))
pose(34, REST, head=(0, 3, 0), eye_L=(1.1, 1.14), eye_R=(1.1, 1.14), veil=(-1, 0), stir=(-1, -2, -1))
pose(42, REST, head=(-3, 3, 0))
pose(50, REST)

# Sitting there: breathing, blinking, tapping her fingers on the ball, the little one first
clip("Idle")
def breathe(f):
    k = sin(f / 192 * 2 * pi * 2)
    slow = sin((f - 14) / 192 * 2 * pi * 2)
    return dict(chest=(0.7 * k, 0, 0), chest_at=(0, 0, 0.0012 * k), stir=(1.6 * slow, 2.2 * sin((f - 20) / 192 * 4 * pi), 1.6 * sin((f - 26) / 192 * 4 * pi)), veil=(0.8 * slow, 0), hair=0.8 * slow)
sways = {0: (0, 0, 0), 40: (1.5, 4, 4), 88: (0, -3, -5), 130: (2, -6, -2), 160: (0, 2, 2), 192: (0, 0, 0)}
beats = sorted({*sways, *range(0, 193, 12), 54, 56, 58, 146, 148, 150, 153, *range(66, 84, 2), *range(100, 118, 2)})
def between(f):
    ks = sorted(sways)
    for a, c in zip(ks, ks[1:]):
        if a <= f <= c:
            t = (f - a) / (c - a); t = t * t * (3 - 2 * t)
            return tuple(sways[a][i] + (sways[c][i] - sways[a][i]) * t for i in range(3))
def drum(f, start):
    # (each finger up and down in 6 frames, 3 after the one before it; the little one first)
    out = []
    for i in range(4):
        k = f - start - (3 - i) * 3
        out.append(-15 * sin(k / 6 * pi) if 0 < k < 6 else 0)
    return (*out, 0)
for f in beats:
    shut = (1.05, 0.05) if f in (56, 148) else 1.0
    pose(f, REST, **breathe(f), head=between(f), eye_L=shut, eye_R=shut, fingers_R=drum(f, 66), fingers_L=drum(f, 100))

# Reading the ball, while it's held: 3 s, played by how far the charge has got (the station winds it on).
# She makes four signs with her hands, each quicker than the last, and draws them in over the ball. The
# signs are made up: a star, a roof, two bars and a ring
clip("Charge")
SIGNS = [
    # (from, to, the hands)
    (7, 23, dict(both((0.092, 0.132, 0.256), (0.20, -0.10, 1), (0, -1, -0.1)), **fingers(-6, -6, -6, -6, 0), fan=17)),
    (27, 40, dict(both((0.060, 0.126, 0.268), (-0.74, 0.05, 0.68), (0, 1, 0)), **fingers(0, 0, 0, 0, 0), fan=0)),
    (43, 53, dict(hand_R=((0.050, 0.116, 0.318), (-1, 0, 0.04), (0, 1, 0)), hand_L=((0.050, 0.131, 0.268), (-1, 0, 0.04), (0, 1, 0)), **fingers(0, 0, 0, 0, 0), fan=0)),
    (55.5, 63, dict(both((0.084, 0.106, 0.215), (0.02, -0.05, 1), (-1, -0.25, 0)), **fingers(24, 24, 24, 24, 14), fan=9)),
]
GATHER = dict(both((0.066, 0.106, 0.268), (-0.75, -0.15, 0.55), (-0.2, -0.3, -1)), **fingers(38, 40, 42, 44, 20), fan=0)
def charged(f):
    k = f / 72
    w = f * 0.62
    flap = 1.0 + 4.0 * k
    eye = 0.80 if f < 20 else 0.80 + 0.46 * ((f - 20) / 52) ** 1.4
    return dict(chest=(1 + 3 * k, 0, 0), chest_at=(0, 0, 0.006 * k), head=(2 + 3 * k, 0, 1.5 * sin(w * 0.5)), eye_L=(1 + 0.14 * k, eye), eye_R=(1 + 0.14 * k, eye),
                veil=(-1 - 7 * k + 0.4 * flap * sin(w), 0), stir=tuple(-2 - 7 * k + flap * sin(w - i * 1.2) for i in range(3)), hair=-6 * k + 0.4 * flap * sin(w + 1), lift=11 * k ** 1.3)
pose(0, REST)
at_rest = {k: REST[k] for k in ("hand_L", "hand_R", "fingers_L", "fingers_R", "fan")}
for a, c, sign in SIGNS:
    for f in range(int(a), int(c) + 1, 4):
        # (each settles a little after it's struck)
        pose(f, {**charged(f), **sign})
    pose(c, {**charged(c), **sign})
for f in (66, 69, 72):
    pose(f, {**charged(f), **GATHER})

# ...and let go: her hands thrown open, her veil and hair blown back; then she sits back from it
clip("Release")
OPEN = dict(both((0.103, 0.120, 0.282), (0.62, -0.30, 0.85), (-0.1, -1, 0.1)), **fingers(-9, -9, -9, -9, -4), fan=20)
SAT = dict(chest=(1, 0, 0), head=(3, 3, 0), eye_L=(1.06, 1.12), eye_R=(1.06, 1.12), hand_L=(0.030, 0.012, -0.004, 0, 0, 8), hand_R=(0.030, 0.012, -0.004, 0, 0, 8), **fingers(-5, -6, -5, -4, 0))
pose(0, {**charged(72), **GATHER})
pose(3, {**OPEN, "chest": (-3, 0, 0), "head": (-4, 0, 0), "eye_L": (1.2, 1.34), "eye_R": (1.2, 1.34), "veil": (3, 0), "stir": (3, 4, 3), "hair": 3, "lift": 17})
pose(8, {**OPEN, "chest": (-3, 0, 0), "head": (-4, 0, 0), "eye_L": (1.2, 1.3), "eye_R": (1.2, 1.3), "veil": (3, 0), "stir": (4, 3, 4), "hair": 3, "lift": 19})
pose(15, {**OPEN, "chest": (-1, 0, 0), "head": (-1, 1, 0), "eye_L": (1.1, 1.2), "eye_R": (1.1, 1.2), "veil": (-7, 0), "stir": (-8, -9, -7), "hair": -5, "lift": 5})
pose(24, {**SAT, "veil": (1, 0), "stir": (1, 2, 1), "hair": 1})
pose(34, SAT)

# It's told: her hands off it, her eyes wide on you
clip("Tell")
for f in (0, 24, 48, 54, 56, 58, 72, 96):
    k = sin(f / 96 * 2 * pi)
    e = (1.05, 0.05) if f == 56 else (1.06, 1.12)
    pose(f, SAT, chest=(1 + 0.6 * k, 0, 0), head=(3, 3 + 2 * k, 1.5 * k), eye_L=e, eye_R=e, stir=(1.5 * k, 2 * k, 1.5 * k))

for a in bpy.data.actions:
    for c in a.fcurves:
        for k in c.keyframe_points:
            k.interpolation = "BEZIER"
            k.handle_left_type = k.handle_right_type = "AUTO_CLAMPED"
rig.animation_data.action = bpy.data.actions["Idle"]
scene.frame_set(0)

# ---------------------------------------------------------------- out

bpy.ops.object.select_all(action="DESELECT")
for ob in (room, teller, eyes, veil_ob, rig, ball_ob, fire_ob):
    ob.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_yup=True, export_normals=False,
                          export_image_format="JPEG", export_jpeg_quality=86, export_animations=True, export_animation_mode="ACTIONS",
                          export_force_sampling=True, export_frame_step=2, export_def_bones=True, export_optimize_animation_size=True,
                          export_optimize_animation_keep_anim_armature=False, export_anim_slide_to_zero=True)
# (in the .blend, the veil as it's seen)
m = veil_ob.data.materials[0]
p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
t = next(n for n in m.node_tree.nodes if n.type == "TEX_IMAGE")
m.node_tree.links.remove(p.inputs["Base Color"].links[0])
p.inputs["Base Color"].default_value = (*lin("#8a78a8"), 1)
p.inputs["Emission Color"].default_value = p.inputs["Base Color"].default_value
p.inputs["Emission Strength"].default_value = 1
p.inputs["Base Color"].default_value = (0, 0, 0, 1)
m.node_tree.links.new(t.outputs[0], p.inputs["Alpha"])
bpy.data.orphans_purge(do_recursive=True)  # (the pictures it was baked by way of)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "teller.blend"), compress=True)

# ---------------------------------------------------------------- made smaller

def pack(path):
    """Weights as bytes and layouts as shorts, as glTF allows: a quarter off, and nothing to unpack"""
    import json, struct
    raw = open(path, "rb").read()
    n = struct.unpack_from("<I", raw, 12)[0]
    doc, blob = json.loads(raw[20:20 + n]), raw[28 + n:]
    small = {}
    for mesh in doc["meshes"]:
        for prim in mesh["primitives"]:
            for key, i in prim["attributes"].items():
                if key.startswith(("WEIGHTS", "TEXCOORD")):
                    small[i] = key[0]
    views, out = [], bytearray()
    owner = {a["bufferView"]: i for i, a in enumerate(doc["accessors"]) if "bufferView" in a}
    for v, view in enumerate(doc["bufferViews"]):
        data = blob[view.get("byteOffset", 0):view.get("byteOffset", 0) + view["byteLength"]]
        i = owner.get(v)
        if i in small and doc["accessors"][i]["componentType"] == 5126:
            acc = doc["accessors"][i]
            a = np.frombuffer(data, np.float32)
            if small[i] == "W":
                a = np.round(a.reshape(-1, 4) * 255).astype(np.int32)
                a[np.arange(len(a)), a.argmax(1)] += 255 - a.sum(1)
                data, acc["componentType"] = a.astype(np.uint8).tobytes(), 5121
            else:
                assert a.min() >= 0 and a.max() <= 1
                data, acc["componentType"] = np.round(a * 65535).astype(np.uint16).tobytes(), 5123
            acc["normalized"] = True
            acc.pop("min", None), acc.pop("max", None)
        while len(out) % 4:
            out += b"\0"
        view["byteOffset"], view["byteLength"] = len(out), len(data)
        out += data
    while len(out) % 4:
        out += b"\0"
    doc["buffers"][0]["byteLength"] = len(out)
    text = json.dumps(doc, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 28 + len(text) + len(out)) + struct.pack("<II", len(text), 0x4E4F534A) + text + struct.pack("<II", len(out), 0x004E4942) + out)
pack(OUT)
print("SAVED", os.path.getsize(OUT))
