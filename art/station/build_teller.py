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
# Her clips are keyed here, in two sets: the rest of her (Sleep, Wake, Idle, Charge, Release, Tell), and her
# hands (HANDS: how they rest, a dozen signs, three ways of letting go, five things to do while she waits).
# Her hands are carved, a puppet's: a piece to a bone, nothing that bends.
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
    BONES += [f"upper_{s}", f"fore_{s}", f"cuff_{s}", f"hand_{s}", f"thumb_{s}"]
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
    # (silver: broad strands, with dark between them)
    s = 0.5 + 0.5 * np.cos(u * 2 * pi * 6 + np.sin(v * 4) * 0.5)
    t = 0.5 + 0.5 * np.cos(u * 2 * pi * 13 + 1 + v * 2)
    a, b = rgb("#5d6472"), rgb("#f6f8fa")
    k = np.clip(0.06 + 0.80 * s ** 0.9 + 0.22 * t, 0, 1)
    return [a[i] + (b[i] - a[i]) * k for i in range(3)]

def carved(u, v):
    # (a puppet's wood, painted: grain along it, the paint gone at the ends and in a few long scuffs)
    grain = 0.5 + 0.5 * np.sin(u * 2 * pi * 5 + np.sin(v * 9 + u * 6) * 0.9)
    out = flat(u, "#ecd2a4")
    out = over(out, "#c99c63", 0.45 * grain ** 4)
    end = np.minimum(v, 1 - v)
    worn = smooth(0.075 + 0.03 * np.sin(u * 2 * pi * 3) + 0.015 * np.sin(u * 2 * pi * 7), end, 0.05)
    scuff = smooth(0.05, np.abs(((u + 0.13) % 0.5) - 0.25) + 0.5 * np.maximum(0, np.abs(v - 0.55) - 0.16), 0.05)
    return over(over(out, "#8a5630", worn * 0.95), "#a8733f", scuff * 0.5)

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
M_CARVED = mat("Carved", image=picture("p_wood", 128, 256, carved), rough=0.6)
M_JOINT = mat("Joint", "#7d4a26", rough=0.5)
M_HAIR = mat("Hair", image=picture("p_hair", 256, 128, locks))
M_BEAD = mat("Bead", "#e6e2f4", emit=0.40, rough=0.3)  # (bright enough that the ones in her hair's shadow aren't dark when the veil swings out)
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
SPINES = {}  # (what's bent round, and the line down its middle)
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
        return Vector((x + cos(a) * r * 0.0165, y - 0.0026 - 0.002 * (1 - r * r) + (abs(x + cos(a) * r * 0.0165) - abs(x)) * 0.35, z + sin(a) * r * 0.0325))
    ob = grid(f"Eye{s}", 24, 3, oval, mat("Eye", "#c9f4ff", emit=1.0), closed=True, weight=f"eye_{s}", uv=lambda u, v: (0.5 + cos(u * 2 * pi) * (1 - v) * 0.5, 0.5 + sin(u * 2 * pi) * (1 - v) * 0.5), to="eyes")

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
    return m + out * cos(ang) * 0.0078 + Vector((0, -1, 0)) * sin(ang) * 0.0070
# (rolled right round, its seam at the back of it where it isn't seen)
SPINES["HoodHem"] = [(hood(i / 152, 0, 0.0075) + hood(i / 152, 0)) / 2 for i in range(152)]
grid("HoodHem", 76, 12, lambda u, v: hem(u, 0.75 - v), M_HOOD, closed=True, weight="head", **her)

# Her veil: one sheer sheet over the opening, longest in the middle, silver beads along its edge.
# It hangs from the head by four bones, so it can sway and flutter
VT, VW = HEAD.z + 0.079, 0.0585
def folds(x):  # (soft folds down it, no two the same: 1 on a ridge, -1 in a hollow)
    return 0.62 * cos(x * pi * 3.5 + 0.5) + 0.38 * cos(x * pi * 6.5 - 0.7)
def veil(u, v):
    x = (u - 0.5) * 2
    z0 = HEAD.z - 0.071 - 0.019 * (1 - abs(x)) + 0.0022 * folds(x)
    z = z0 + (VT - z0) * v
    wide = VW * (1 - 0.22 * max(0, v - 0.55) ** 1.4 / 0.45 ** 1.4)
    y = 0.1645 + 0.013 * x * x + 0.008 * v ** 2 + 0.024 * v ** 6  # (its top's tucked in behind the hem)
    y -= 0.0042 * (1 - 0.75 * v) * folds(x)
    return Vector((x * wide, y, z))
def veil_w(u, v):
    k = min(1, max(0, (0.72 - v) / 0.72)) ** 1.2
    l, r = max(0, 1 - u * 2), max(0, u * 2 - 1)
    return {"veil_t": 1 - k, "veil_l": k * l, "veil_r": k * r, "veil_c": k * (1 - l - r)}
grid("Veil", 36, 14, veil, mat("Veil", "#8a78a8"), weight=veil_w, to="veil")
for k in range(19):
    u = k / 18
    ball("Bead", veil(u, 0) + Vector((0, -0.0006, 0)), (0.0031, 0.0031, 0.0031), M_BEAD, seg=8, rows=6, weight=lambda _u, _v, u=u: veil_w(u, 0), **her)

def hang(z, bone):  # (by height)
    k = min(1, max(0, 0.362 - z) / 0.12)
    return {"head": 1 - k, bone: k}
# Her hair: five locks to a side, straight down out of the hood close by her face, and over the cape,
# each its own length
def lock(name, side, path, radii, bone, turn=0.0):
    pts = [Vector(p) for p in path]
    fine, rr = [], []
    n = 13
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
        r = rr[i] * (1 + 0.17 * cos(a * 4 + turn))  # (a few grooves down it)
        return fine[i] + s * cos(a) * r + f * sin(a) * r * 0.74
    SPINES[name] = fine
    ob = grid(name, 16, n, at, M_HAIR, closed=True, weight=lambda u, v: hang(at(u, v).z, bone), uv=lambda u, v: (u + turn / 6, v), **her)
for side, s in ((-1, "L"), (1, "R")):
    x = lambda k: side * k
    # (each: how far out at the hood and at its end, how far forward, where it ends, how thick)
    for k, (x0, x1, y, z, thick, curl) in enumerate((
        (0.0605, 0.0560, 0.1600, 0.258, 0.0080, -0.002),
        (0.0690, 0.0660, 0.1560, 0.243, 0.0094, 0.002),
        (0.0775, 0.0760, 0.1610, 0.264, 0.0084, 0.002),
        (0.0650, 0.0610, 0.1690, 0.249, 0.0086, 0.002),
        (0.0735, 0.0715, 0.1690, 0.274, 0.0086, -0.002),
    )):
        if s == "R":  # (and not the same both sides)
            z, curl = z + (0.008, 0.011, -0.009, 0.010, -0.010)[k], curl * 0.6
        at = lambda f: x0 + (x1 - x0) * f
        lock(f"Lock{k}{s}", side, [(x(x0 * 0.80), 0.226, 0.462), (x(x0 * 0.92), y + 0.042, 0.428), (x(x0), y + 0.019, 0.380), (x(at(0.2)), y + 0.001, 0.338), (x(at(0.5)), y + 0.006, 0.310), (x(at(0.8)), y + 0.016, z + (0.310 - z) * 0.45), (x(x1 + curl), y + 0.021, z)],
             [thick * 0.7, thick * 0.95, thick, thick * 1.05, thick * 1.0, thick * 0.80, 0.0009], f"hair_{s}", turn=k * 1.3)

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
    shoulder, elbow, wrist = Vector((X(0.092), 0.290, 0.262)), Vector((X(0.163), 0.266, 0.200)), Vector((X(0.1230), 0.148, 0.180))
    # A hand modelled flat, palm down, pointing out of the cupboard, then turned up on its edge
    # with its palm to the ball
    M = Matrix.Translation(wrist) @ Matrix.Rotation(math.radians(-43 * side), 4, "Z") @ Matrix.Rotation(math.radians(76 * side), 4, "Y")
    turnM = M.to_3x3()
    SKEL[s] = dict(shoulder=shoulder, elbow=elbow, wrist=wrist, knuckles=M @ Vector((0, -0.036, 0)), fingers=[], thumb=None, axis=(turnM @ Vector((1, 0, 0))).normalized(), up=(turnM @ Vector((0, 0, 1))).normalized(), aim=(turnM @ Vector((0, -1, 0))).normalized())
    parts = []
    def put(ob):
        ob.data.transform(M)
        parts.append(ob)
    aim = Vector((0, -1, 0))
    # Carved, a piece to a bone and nothing that bends: a palm, two pieces to a finger, and between
    # them the balls they turn on, showing
    def piece(name, a, b, wide, thick, bone, squarish=2.0, seg=14):
        """a turned and tapered piece from a to b: wide and thick are its half-measures along it"""
        a, b = Vector(a), Vector(b)
        d = (b - a).normalized()
        out = d.cross(Vector((0, 0, 1))).normalized()
        up = out.cross(d).normalized()
        n = len(wide) + 1
        def at(u, v):
            i = round(v * n)
            if i in (0, n):
                return a if i == 0 else b
            f = (0.0, *[k / (n - 2) for k in range(1, n - 2)], 1.0)[i - 1]
            c, q = cos(u * 2 * pi), sin(u * 2 * pi)
            e = 2 / squarish
            return a.lerp(b, f) + out * wide[i - 1] * abs(c) ** e * (1 if c > 0 else -1) + up * thick[i - 1] * abs(q) ** e * (1 if q > 0 else -1)
        put(grid(name, seg, n, at, M_CARVED, closed=True, weight=bone, **her))
    def joint(name, at, r, bone):
        put(ball(name, at, (r, r, r), M_JOINT, seg=10, rows=7, weight=bone, **her))
    joint(f"WristJoint{s}", (0, 0.001, 0), 0.0092, f"hand_{s}")
    w = [0.0085, 0.0120, 0.0162, 0.0172, 0.0166, 0.0140]
    piece(f"Palm{s}", (0, -0.0055, 0), (0, -0.0345, 0), w, [0.0058, 0.0074, 0.0078, 0.0072, 0.0064, 0.0050], f"hand_{s}", squarish=2.7, seg=20)
    lengths = [0.040, 0.0455, 0.0435, 0.0350]
    for i in range(4):  # from the first finger to the little one
        base = Vector((-side * (0.01275 - i * 0.0085), -0.0385 + (0.0035 if i == 3 else 0.001 if i == 0 else 0), 0))
        way = Vector((-side * (0.10 - i * 0.075), -1, 0)).normalized()
        l = lengths[i]
        mid = base + way * l * 0.52 + Vector((0, 0, 0.0016))
        end = base + way * l + Vector((0, 0, -0.0035))
        a, b = f"f{i}a_{s}", f"f{i}b_{s}"
        size = 0.90 if i == 3 else 1.0
        joint(f"Knuckle{i}{s}", base, 0.0046 * size, f"hand_{s}")
        d = (mid - base).normalized()
        piece(f"Finger{i}{s}", base + d * 0.0025, mid - d * 0.0024, [k * size for k in (0.0040, 0.0055, 0.0056, 0.0051, 0.0038)], [k * size for k in (0.0040, 0.0055, 0.0056, 0.0051, 0.0038)], a)
        joint(f"Joint{i}{s}", mid, 0.0042 * size, a)
        d = (end - mid).normalized()
        piece(f"Tip{i}{s}", mid + d * 0.0023, end, [k * size for k in (0.0038, 0.0051, 0.0050, 0.0042, 0.0026)], [k * size for k in (0.0038, 0.0051, 0.0050, 0.0042, 0.0026)], b)
        SKEL[s]["fingers"].append((M @ base, M @ mid, M @ end))
        if (s, i) in (("R", 0), ("R", 2), ("L", 0), ("L", 1), ("L", 2)):
            at = base.lerp(mid, 0.56)
            put(ring(f"Ring{i}{s}", at, (mid - base).normalized(), 0.0060, 0.0015, M_BRASS, seg=16, weight=a, **her))
            stone = {("R", 0): M_RUBY, ("L", 1): M_ONYX, ("R", 2): M_STONE, ("L", 0): M_STONE}.get((s, i))
            if stone:
                put(ball(f"Gem{i}{s}", at + Vector((0, 0, 0.0072)), (0.0040, 0.0040, 0.0028), stone, seg=10, rows=6, weight=a, **her))
    base, mid, end = Vector((-side * 0.0165, -0.0135, -0.0005)), Vector((-side * 0.0262, -0.0265, -0.0015)), Vector((-side * 0.0288, -0.0430, -0.0045))
    joint(f"ThumbRoot{s}", base, 0.0052, f"hand_{s}")
    d = (mid - base).normalized()
    piece(f"ThumbA{s}", base + d * 0.0034, mid - d * 0.0032, (0.0036, 0.0056, 0.0056, 0.0050, 0.0034), (0.0036, 0.0056, 0.0056, 0.0050, 0.0034), f"thumb_{s}")
    joint(f"ThumbJoint{s}", mid, 0.0044, f"thumb_{s}")
    d = (end - mid).normalized()
    piece(f"ThumbB{s}", mid + d * 0.0030, end, (0.0032, 0.0050, 0.0048, 0.0038, 0.0022), (0.0032, 0.0050, 0.0048, 0.0038, 0.0022), f"thumb_{s}")
    SKEL[s]["thumb"] = (M @ base, M @ end)
    # The arm it's on, a turned peg out of a dark under-sleeve, cupped to the ball
    d = (wrist - elbow).normalized()
    tube(f"Peg{s}", [elbow.lerp(wrist, 0.60), wrist - d * 0.017, wrist - d * 0.0085], [0.0078, 0.0080, 0.0086], M_JOINT, seg=12, weight=f"fore_{s}", **her)
    tube(f"Wrist{s}", [elbow.lerp(wrist, 0.35), elbow.lerp(wrist, 0.76)], [0.0140, 0.0128], M_LINING, seg=12, weight=f"fore_{s}", **her)
    # The sleeve. Its rings hang: each is longer underneath than on top
    way = (wrist - elbow).normalized()
    line = [shoulder, shoulder.lerp(elbow, 0.45), elbow + Vector((0, 0, 0.004)), elbow.lerp(wrist, 0.26), elbow.lerp(wrist, 0.47), elbow.lerp(wrist, 0.66)]
    rad = [0.030, 0.035, 0.035, 0.034, 0.0355, 0.038]
    hang = [1.0, 1.0, 1.0, 1.04, 1.10, 1.14]
    wts = [{f"upper_{s}": 0.6, "chest": 0.4}, {f"upper_{s}": 1}, {f"upper_{s}": 0.5, f"fore_{s}": 0.5}, {f"fore_{s}": 0.7, f"cuff_{s}": 0.3}, {f"cuff_{s}": 1}, {f"cuff_{s}": 1}]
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
    grid(f"SleeveInside{s}", 28, 5, lambda u, v: sleeve(u, 1 - v * 0.4, -0.0035), M_LINING, closed=True, flip=True, weight=lambda u, v: sleeve_w(1 - v * 0.4), **her)
    # (its border runs round it, a little in from the edge)
    ribbon(f"Cuff{s}", 0.27, lambda u, v: sleeve(side * (0.25 - u) if side > 0 else u - 0.75, 0.985 - 0.235 * v, 0.0018 + 0.001 * sin(v * pi)), lambda u, v: sleeve_w(0.985 - 0.235 * v), 40)
    edge = [sleeve(k / 28, 1, -0.0016) for k in range(28)]
    mid = sum(edge, Vector()) / 28
    verts = [c + (c - mid).normalized() * cos(j / 8 * 2 * pi) * 0.0034 + way * sin(j / 8 * 2 * pi) * 0.0030 for j in range(8) for c in edge]
    make(f"CuffHem{s}", verts, [[j * 28 + k, j * 28 + (k + 1) % 28, ((j + 1) % 8) * 28 + (k + 1) % 28, ((j + 1) % 8) * 28 + k] for j in range(8) for k in range(28)], M_LINING, None, f"cuff_{s}", to="her")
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
        if ob.name in SPINES:
            want = p.center - min(SPINES[ob.name], key=lambda q: (q - p.center).length_squared)
            score += p.area * (1 if p.normal.dot(want) > 0 else -1)
            continue
        want = Vector((0, 0.18, 0.28)) - p.center if walls else Vector((0, -1, 0)) if flat_ else (p.center - c) * (-1 if within else 1)
        score += p.area * (1 if p.normal.dot(want) > 0 else -1)
    area = sum(p.area for p in ob.data.polygons)
    print(f"OPEN {ob.name}: {score / area:.2f}")
    if score < 0 and not ob.name.endswith("Fringe"):
        ob.data.flip_normals()

# ---------------------------------------------------------------- the light, baked

OWN.update({"Hood": (0.80, 0.27, 0.8), "Cape": (0.80, 0.12, 0.9), "HoodHem": (0.56, 0.046, 1.1), "SleeveL": (0.25, 0.19, 0.9), "SleeveR": (0.25, 0.19, 0.9), "Table": (1.35, 0.26, 1.0),
            "BackCloth": (0.8, 0.56, 0.8), "Drape-1": (0.18, 0.56, 0.9), "Drape1": (0.18, 0.56, 0.9), "SwagL": (0.36, 0.11, 0.9), "SwagR": (0.36, 0.11, 0.9), "SwagM": (0.36, 0.09, 0.9)})
for k in range(5):
    OWN[f"Lock{k}L"] = OWN[f"Lock{k}R"] = (0.055, 0.30, 1.15)
# (which part each point's of, kept in the .blend to measure what goes through what by)
PARTS = [("Lock",), ("Sleeve", "BandCuff", "CuffHem"), ("Palm", "Finger", "Tip", "Joint", "Knuckle", "Thumb", "Ring", "Gem", "Wrist", "Peg"), ("Body", "Cape", "BandCape", "Brooch", "Scallop", "Stone"), ("Hood",)]
def join(obs, name):
    for n, ob in enumerate(obs):
        kind = next((i + 1 for i, starts in enumerate(PARTS) if ob.name.startswith(starts)), 0)
        ob.data.attributes.new("part", "INT", "POINT").data.foreach_set("value", [kind] * len(ob.data.vertices))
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
    close = {"Carved": 1.9, "Joint": 1.5, "Ruby": 1.5, "Onyx": 1.5, "Turquoise": 1.8, "Bead": 2.4, "Brass": 2.0, "Void": 0.05, "SideWall": 0.6, "DarkWood": 0.6}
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
def tinted(image, size, material, tint, amount):
    """Takes back some of the colour the light's given one of her materials, for one of its own: the
    violet turns silver hair pink, and the red cloth turns her hands to brick"""
    for m in GLOWING:
        GLOWING[m].default_value = 0
    p = next(n for n in material.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    link = p.inputs["Emission Color"].links
    for l in list(link):
        material.node_tree.links.remove(l)
    p.inputs["Emission Color"].default_value = (1, 1, 1, 1)
    where = bpy.data.images.new("where", size, size, float_buffer=True)
    for m in teller.data.materials:
        t = m.node_tree.nodes.new("ShaderNodeTexImage")
        t.image = where
        m.node_tree.nodes.active = t
    GLOWING[material].default_value = 1
    scene.render.bake.margin = 3
    bpy.ops.object.bake(type="EMIT", use_clear=True)
    GLOWING[material].default_value = 0
    a, px = np.empty(size * size * 4, np.float32), np.empty(size * size * 4, np.float32)
    where.pixels.foreach_get(a)
    image.pixels.foreach_get(px)
    k = np.clip(a.reshape(-1, 4)[:, :1], 0, 1)
    px = px.reshape(-1, 4)
    grey = px[:, :3] @ np.array([[0.34], [0.46], [0.20]], np.float32)
    px[:, :3] += (np.clip(grey * np.array([tint], np.float32), 0, 1) - px[:, :3]) * amount * k
    image.pixels.foreach_set(px.ravel())
    image.pack()
tinted(pictures[teller], 1536, M_HAIR, (1.04, 1.06, 1.10), 0.72)
tinted(pictures[teller], 1536, M_CARVED, (1.30, 1.02, 0.68), 0.62)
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
    # (a net of fine thread on the slant, the folds thick on their ridges, a woven edge all round,
    # and a few sparks sewn in)
    x = (u - 0.5) * 2
    ridge = 0.62 * np.cos(x * pi * 3.5 + 0.5) + 0.38 * np.cos(x * pi * 6.5 - 0.7)
    across, up = u * 0.117, v * 0.158
    pitch = 0.0062
    a, b = (across + up) / pitch, (across - up) / pitch
    net = np.maximum(np.cos(a * 2 * pi), np.cos(b * 2 * pi)) * 0.5 + 0.5
    k = 0.40 + 0.17 * ridge + 0.26 * (net ** 5 - 0.25)
    edge = np.minimum(np.minimum(u, 1 - u) * 0.117, v * 0.158)
    k = np.maximum(k, 0.88 * smooth(0.0042, edge, 0.0016))
    k = k + 0.12 * smooth(0.18, 1 - v, 0.3)
    for _ in range(26):
        sx, sy, q = rng.random(), rng.random(), 0.0011 + 0.0006 * rng.random()
        k = np.maximum(k, 1.0 * smooth(q, np.hypot((u - sx) * 0.117, (v - sy) * 0.158), 0.0008))
    k = np.clip(k, 0.12, 1)
    return [k, k, k]
m = mat("Gauze", image=picture("VeilThickness", 512, 512, gauze))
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
    bone(f"cuff_{s}", k["elbow"].lerp(k["wrist"], 0.55), k["elbow"].lerp(k["wrist"], 0.70), f"fore_{s}")  # (her sleeve falls back when her arm's up)
    bone(f"hand_{s}", k["wrist"], k["knuckles"], f"fore_{s}")
    for i, (a, m, e) in enumerate(k["fingers"]):
        bone(f"f{i}a_{s}", a, m, f"hand_{s}")
        bone(f"f{i}b_{s}", m, e, f"f{i}a_{s}")
    bone(f"thumb_{s}", *k["thumb"], f"hand_{s}")
    bone(f"reach_{s}", k["wrist"], k["knuckles"], None, deform=False)
    m = k["shoulder"].lerp(k["wrist"], 0.45)
    out = (k["elbow"] - m) - (k["wrist"] - k["shoulder"]).normalized() * (k["elbow"] - m).dot((k["wrist"] - k["shoulder"]).normalized())
    bone(f"pole_{s}", k["elbow"] + out.normalized() * 0.3, k["elbow"] + out.normalized() * 0.32, None, deform=False)
bpy.ops.object.mode_set(mode="POSE")
for s in "LR":
    c = rig.pose.bones[f"fore_{s}"].constraints.new("IK")
    c.target, c.subtarget, c.chain_count = rig, f"reach_{s}", 2
    c.pole_target, c.pole_subtarget = rig, f"pole_{s}"
    # (turned till her elbow's where it was modelled)
    best = None
    for degrees in range(-180, 180, 2):
        c.pole_angle = math.radians(degrees)
        bpy.context.view_layer.update()
        off = (rig.pose.bones[f"fore_{s}"].head - SKEL[s]["elbow"]).length
        if best is None or off < best[0]:
            best = (off, degrees)
    c.pole_angle = math.radians(best[1])
    print(f"ELBOW {s}: {best[0] * 1000:.2f} mm out at {best[1]}")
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
KEYED = ["root", "chest", "head", "eye_L", "eye_R", "veil_t", *VEIL, "hair_L", "hair_R", "reach_L", "reach_R", "pole_L", "pole_R", "cuff_L", "cuff_R"] + [f"thumb_{s}" for s in "LR"] + [f"f{i}{j}_{s}" for s in "LR" for i in range(4) for j in "ab"]
def rest(name):
    return arm_data.bones[name].matrix_local.to_3x3()
def turn(x=0, y=0, z=0):
    """degrees about the parlour's own axes: +x bows forward, +z turns her to our right"""
    return Euler([math.radians(v) for v in (x, y, z)]).to_quaternion()
def pose(frame, at, _wrists=True, **p):
    """at: how each part is, over how it's modelled"""
    full = {**REST, **at, **p}
    # (what hangs from her head hangs straight, more or less, however it's bowed)
    bow = full["chest"][0] + full["head"][0]
    for name in KEYED:
        if name.startswith(("reach", "cuff")) and not _wrists:
            continue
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
        elif name.startswith("cuff"):
            slide, k = full[name]
            move = (SKEL[name[-1]]["elbow"] - SKEL[name[-1]]["wrist"]).normalized() * slide
            size = Vector((k, 1, k))
        elif name.startswith("pole"):
            m = 1 if name[-1] == "R" else -1
            x, y, z = full["elbows"]
            move = Vector((x * m, y, z))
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
            fans = full["fan"] if isinstance(full["fan"], tuple) else (full["fan"],) * 5
            fan = -1.6 * fans[4] if name.startswith("thumb") else fans[int(name[1])] * (int(name[1]) - 1.5) / 1.5 if name[2] == "a" else 0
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
REST = dict(root=(0, 0, 0), chest=(0, 0, 0), head=(0, 0, 0), eye_L=1.0, eye_R=1.0, veil=(0, 0), stir=(0, 0, 0), hair=0, lift=0, fan=0, elbows=(0, 0, 0), cuff_L=(0, 1), cuff_R=(0, 1),
            hand_L=(0, 0, 0, 0, 0, 0), hand_R=(0, 0, 0, 0, 0, 0), fingers_L=(0, 0, 0, 0, 0), fingers_R=(0, 0, 0, 0, 0))
def clip(name):
    a = bpy.data.actions.new(name)
    a.use_fake_user = True
    rig.animation_data.action = a
    return a

SHUT = (0.9, 0.015)
ASLEEP = dict(chest=(4, 0, 0), chest_at=(0, 0, -0.003), head=(15, 5, 5), veil=(8, 0), stir=(5, 5, 5), eye_L=SHUT, eye_R=SHUT, fingers_L=(5, 6, 6, 5, 2), fingers_R=(5, 6, 5, 6, 2),
              hand_L=(0.004, 0.004, -0.004, 0, 0, 0), hand_R=(0.004, 0.004, -0.004, 0, 0, 0))
# Two sets of clips. These are the rest of her: head, eyes, veil and hair. Her arms' are after them (named
# "Arms..." or listed in HANDS), so that any of those can be played over any of these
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
beats = sorted({*sways, *range(0, 193, 12), 54, 56, 58, 146, 148, 150, 153})
def between(f):
    ks = sorted(sways)
    for a, c in zip(ks, ks[1:]):
        if a <= f <= c:
            t = (f - a) / (c - a); t = t * t * (3 - 2 * t)
            return tuple(sways[a][i] + (sways[c][i] - sways[a][i]) * t for i in range(3))
for f in beats:
    shut = (1.05, 0.05) if f in (56, 148) else 1.0
    pose(f, REST, **breathe(f), head=between(f), eye_L=shut, eye_R=shut)

# Reading the ball, while it's held: 3 s, played by how far the charge has got (the station winds it on)
clip("Charge")
def charged(f, flutter=1.0):
    k = f / 72
    w = f * 0.62
    flap = (1.0 + 4.0 * k) * flutter
    eye = 0.80 if f < 20 else 0.80 + 0.46 * ((f - 20) / 52) ** 1.4
    # (her hair stirs, but keeps back against her: her arms are in front of it)
    return dict(chest=(1.2 + 1.6 * k, 0, 0), chest_at=(0, 0, 0.004 * k), head=(2 + 3 * k, 0, 1.5 * flutter * sin(w * 0.5)), eye_L=(1 + 0.14 * k, eye), eye_R=(1 + 0.14 * k, eye),
                veil=(-1 - 7 * k + 0.4 * flap * sin(w), 0), stir=tuple(-2 - 7 * k + flap * sin(w - i * 1.2) for i in range(3)), hair=1.5 * k + 0.5 * k * flutter * sin(w + 1), lift=-1.5 * k + 0.8 * k * flutter * sin(w))
for f in range(0, 73, 2):
    pose(f, {**REST, **charged(f)})
# ...and let go: her veil and hair blown back; then she sits back from it
clip("Release")
SAT = dict(chest=(1, 0, 0), head=(3, 3, 0), eye_L=(1.06, 1.12), eye_R=(1.06, 1.12))
pose(0, {**REST, **charged(72)})
pose(3, REST, chest=(-3, 0, 0), head=(-4, 0, 0), eye_L=(1.2, 1.34), eye_R=(1.2, 1.34), veil=(3, 0), stir=(3, 4, 3), hair=4, lift=-2)
pose(8, REST, chest=(-3, 0, 0), head=(-4, 0, 0), eye_L=(1.2, 1.3), eye_R=(1.2, 1.3), veil=(3, 0), stir=(4, 3, 4), hair=5, lift=-3)
pose(15, REST, chest=(-1, 0, 0), head=(-1, 1, 0), eye_L=(1.1, 1.2), eye_R=(1.1, 1.2), veil=(-7, 0), stir=(-8, -9, -7), hair=0, lift=1)
pose(24, {**REST, **SAT}, veil=(1, 0), stir=(1, 2, 1), hair=1)
pose(34, {**REST, **SAT})
# It's told: her eyes wide on you
clip("Tell")
for f in (0, 24, 48, 54, 56, 58, 72, 96):
    k = sin(f / 96 * 2 * pi)
    e = (1.05, 0.05) if f == 56 else (1.06, 1.12)
    pose(f, {**REST, **SAT}, chest=(1 + 0.6 * k, 0, 0), head=(3, 3 + 2 * k, 1.5 * k), eye_L=e, eye_R=e, stir=(1.5 * k, 2 * k, 1.5 * k))

# Her hands. A puppet's: a finger clicks over in a frame, one after another, and knocks as it stops.
# Every sign starts and ends with them up either side of the ball (NEUTRAL), so any can follow any
HANDS = []
def hands(name, body=None):
    HANDS.append(name)
    clip(name)
    return {**REST, **(body or {})}
AIM_REST = {s: (SKEL[s]["wrist"], SKEL[s]["aim"], -SKEL[s]["up"]) for s in "LR"}
STILL = dict(hand_L=(0, 0, 0, 0, 0, 0), hand_R=(0, 0, 0, 0, 0, 0), fingers_L=(0,) * 5, fingers_R=(0,) * 5, fan=0, cuff_L=(0, 1), cuff_R=(0, 1))
FELL = (0.052, 0.82)  # (how far a sleeve falls back, and what's left of its breadth)
def one(s, at, aim, palm, curl=0, fan=0):
    curl = curl if isinstance(curl, tuple) else (curl,) * 4 + (curl * 0.6,)
    return {f"hand_{s}": (at, aim, palm), f"fingers_{s}": curl, "fan": fan, f"cuff_{s}": FELL}
def two(*args, **more):
    return {**one("L", *args, **more), **one("R", *args, **more)}
NEUTRAL = two((0.0860, 0.100, 0.222), (-0.10, -0.05, 1), (-1, -0.15, 0), curl=10, fan=2)
def spread(v):
    return v if isinstance(v, tuple) else (v,) * 5
def click(f, at, before, after):
    """the fingers between two poses at frame f: each goes over in a frame, the little one first, a
    frame apart, and knocks past where it's going and back"""
    sides = {}
    for key in ("fingers_L", "fingers_R", "fan"):
        a, c = spread(before[key]), spread(after[key])
        out = []
        for i in range(5):
            since = f - (at - 3 + (3 - min(i, 3)))
            out.append(a[i] if since < 0 else c[i] + (c[i] - a[i]) * (0.16 if since == 0 else -0.05 if since == 1 else 0))
        sides[key] = tuple(out)
    return sides
def wrists(p):
    return {k: p.get(k, REST[k]) for k in ("hand_L", "hand_R", "cuff_L", "cuff_R", "elbows")}
def strike(base, before, after, start, wrist=4, **more):
    """from one pose to the next: the wrists over in `wrist` frames, the fingers clicking as they get there"""
    end = start + wrist
    pose(start, {**base, **before, **more})
    for f in range(end - 1, end + 3):
        if f >= end:
            pose(f, {**base, **wrists(after), **click(f, end, before, after), **more})
        else:
            pose(f, {**base, **click(f, end, before, after), **more, **wrists(before)}, _wrists=False)
    pose(end + 3, {**base, **after, **more})
    return end + 3

BODY = {k: v for k, v in charged(40, 0.0).items()}
base = hands("ArmsRest")
pose(0, base); pose(2, base)
base = hands("ArmsWake")
pose(0, base); pose(5, base)
pose(9, base, fingers_L=(-9, -10, -9, -7, -4), fingers_R=(-9, -10, -9, -7, -4), hand_L=(0.008, 0.002, 0.006, 0, 0, 0), hand_R=(0.008, 0.002, 0.006, 0, 0, 0))
pose(15, base); pose(30, base)
TOLD = dict(hand_L=(0.030, 0.012, -0.004, 0, 0, 8), hand_R=(0.030, 0.012, -0.004, 0, 0, 8), fingers_L=(-5, -6, -5, -4, 0), fingers_R=(-5, -6, -5, -4, 0), fan=0, cuff_L=(0, 1), cuff_R=(0, 1))
base = hands("ArmsTold", SAT)
pose(0, base, **TOLD); pose(2, base, **TOLD)
base = hands("Raise", BODY)
pose(0, base)
pose(1, base)
strike(base, STILL, NEUTRAL, 1, wrist=6)

# The signs, all made up. (up: a hand upright; in: lying across, over the ball)
RISING, BACKS, PALMS, ACROSS = (0, -0.03, 1), (0, 1, 0), (0, -1, 0), (-1, 0, 0)
TIPPED = (0, 0.80, -0.60)  # (lying flat, but tipped up at you: from the front a hand on edge is only a line)
FORWARD = (0.10, -0.36, -0.04)  # (elbows out in front, so her sleeves clear her hair)
SIGNS = {
    "Star": two((0.0740, 0.098, 0.246), (0.10, -0.06, 1), BACKS, curl=-5, fan=18),
    "Roof": two((0.0690, 0.100, 0.262), (-0.72, 0.0, 0.70), BACKS),
    "Bars": {"elbows": (0.16, -0.62, -0.10), **one("R", (0.0580, 0.090, 0.300), (-1, 0, 0.03), BACKS), **one("L", (0.0580, 0.104, 0.269), (-1, 0, 0.03), BACKS), "cuff_R": (0.068, 0.74), "cuff_L": (0.060, 0.80)},
    "Ring": two((0.0880, 0.094, 0.208), (0.02, -0.04, 1), (-1, -0.2, 0), curl=26, fan=8),
    "Moon": two((0.0760, 0.098, 0.250), (-0.10, -0.03, 1), (-1, 0.0, 0), curl=(34, 34, 34, 34, 16)),
    "Lid": two((0.0810, 0.102, 0.284), (-1, -0.10, -0.06), TIPPED, curl=2, fan=13),
    "Stair": two((0.0720, 0.099, 0.250), (0.04, -0.03, 1), BACKS, curl=(66, 44, 22, 0, 10)),
    "Gate": {"elbows": FORWARD, **two((0.0370, 0.085, 0.250), RISING, BACKS, curl=0), "cuff_L": (0.066, 0.76), "cuff_R": (0.066, 0.76)},
    "Reeds": {**one("R", (0.0620, 0.098, 0.250), (0.10, -0.05, 1), BACKS, fan=13), **one("L", (0.0820, 0.100, 0.280), (-1, -0.05, 0.02), TIPPED, fan=13)},
    "Links": {**one("R", (0.0690, 0.092, 0.302), (-1, 0, 0.05), (0, 0.72, -0.70), curl=(46, 46, 46, 46, 4), fan=6), **one("L", (0.0690, 0.098, 0.262), (-1, 0, 0.05), (0, -0.72, 0.70), curl=(46, 46, 46, 46, 4), fan=6)},
    "Claws": two((0.0720, 0.097, 0.246), (0.05, -0.12, 1), PALMS, curl=(42, 42, 42, 42, 26), fan=14),
    "Birds": two((0.0600, 0.098, 0.254), (0.05, -0.02, 1), (0.72, 0.70, 0), curl=(50, 50, 50, 50, -14), fan=6),
}
for name, sign in SIGNS.items():
    base = hands("Sign" + name, BODY)
    end = strike(base, NEUTRAL, sign, 0)
    # (held; a tremor in it)
    for f in range(end + 2, 20, 3):
        pose(f, {**base, **sign})
    strike(base, sign, NEUTRAL, 20, wrist=3)
GATHER = two((0.0800, 0.104, 0.272), (-0.86, -0.12, 0.42), (-0.2, -0.25, -1), curl=(40, 42, 44, 46, 20))
base = hands("Gather", BODY)
strike(base, NEUTRAL, GATHER, 0)

# Let go: her hands thrown open, three ways, and back down off the ball
THROWN = {
    "ThrowUp": two((0.0960, 0.100, 0.268), (0.50, -0.25, 0.9), PALMS, curl=-9, fan=20),
    "ThrowWide": two((0.1000, 0.090, 0.240), (0.92, -0.30, 0.45), (0.1, -1, 0.1), curl=-8, fan=21),
    "ThrowHigh": two((0.0800, 0.094, 0.272), (0.08, -0.35, 1), (0, -1, -0.3), curl=-12, fan=22),
}
for name, thrown in THROWN.items():
    base = hands(name, SAT)
    pose(0, {**base, **GATHER})
    for f in (2, 3, 4):
        pose(f, {**base, **wrists(thrown), **click(f + 1, 3, GATHER, thrown)})
    pose(7, {**base, **thrown})
    if name == "ThrowHigh":  # (and a ripple through them on the way down)
        for f in range(8, 19, 1):
            pose(f, {**base, **thrown, "fingers_L": tuple(-12 + 30 * max(0, 1 - abs(f - 10 - i * 2) / 2) for i in range(4)) + (0,), "fingers_R": tuple(-12 + 30 * max(0, 1 - abs(f - 10 - i * 2) / 2) for i in range(4)) + (0,)})
    pose(18, {**base, **thrown})
    out = two((0.1420, 0.110, 0.205), (-0.2, -0.5, 0.8), (-0.8, 0.3, 0), curl=4)
    pose(25, {**base, **out})
    pose(33, {**base, **TOLD})

# Waiting on you: small things her hands do, one now and then
base = hands("FidgetTap")
def tapped(f, start):
    out = []
    for i in range(4):
        k = f - start - (3 - i) * 3
        out.append(-19 if 1 <= k <= 3 else -9 if k == 4 else 0)
    return (*out, 0)
for f in range(0, 56):
    pose(f, base, fingers_R=tuple(a + b for a, b in zip(tapped(f, 2), tapped(f, 20))), fingers_L=tapped(f, 36))
pose(58, base)

LIFT = {**STILL, **one("R", *NEUTRAL["hand_R"], curl=10, fan=2)}
def right(at, aim, palm, **more):
    return {**STILL, **one("R", at, aim, palm, **more)}
base = hands("FidgetStroke")  # (a hand up and over the top of the ball, and back)
OVER = right((0.0930, 0.106, 0.258), (-1, -0.05, 0.22), (-0.15, 0.0, -1), curl=(14, 14, 14, 14, 6), fan=5)
ALONG = right((0.0700, 0.106, 0.271), (-1, -0.05, 0.02), (0.05, 0.0, -1), curl=(18, 18, 18, 18, 6), fan=5)
f = strike(base, STILL, LIFT, 0, wrist=7)
f = strike(base, LIFT, OVER, f, wrist=6)
for k in range(1, 5):
    pose(f + k * 9, {**base, **(ALONG if k % 2 else OVER)})
f = strike(base, OVER, LIFT, f + 38, wrist=6)
strike(base, LIFT, STILL, f, wrist=7)

base = hands("FidgetRings")  # (a hand held up, its back to you, and turned to look at its rings)
SHOWN = right((0.0880, 0.100, 0.232), (0.05, -0.05, 1), (0.10, 1, 0), fan=9)
f = strike(base, STILL, LIFT, 0, wrist=7)
f = strike(base, LIFT, SHOWN, f, wrist=5)
for k in range(1, 17):
    a = sin(k / 16 * 4 * pi) * 0.42
    pose(f + k * 2, {**base, **right((0.0880, 0.100, 0.232), (0.05, -0.05, 1), (0.10 + a, 1, 0), curl=tuple(-11 if (k + i) % 4 == 0 else 5 if (k + i) % 4 == 1 else 0 for i in range(4)) + (0,), fan=9)})
f = strike(base, SHOWN, LIFT, f + 36, wrist=5)
strike(base, LIFT, STILL, f, wrist=7)

base = hands("FidgetBeckon")  # (come here: all four fingers, slowly, twice)
f = strike(base, STILL, LIFT, 0, wrist=7)
ASK = lambda c: right((0.0880, 0.094, 0.228), (-0.12, -0.42, 0.9), (0, 1, 0.42), curl=tuple(c - 7 * (3 - i) for i in range(4)) + (4,), fan=4)
f = strike(base, LIFT, ASK(14), f, wrist=5)
for turn_ in range(2):
    for i, c in enumerate((22, 40, 58, 66, 62, 40, 22, 14)):
        pose(f + 2 + turn_ * 20 + i * 2, {**base, **ASK(c)})
f = strike(base, ASK(14), LIFT, f + 42, wrist=5)
strike(base, LIFT, STILL, f, wrist=7)

base = hands("FidgetSteeple")  # (fingertips together, wide, and tapped)
WIDE = two((0.0740, 0.101, 0.256), (-0.74, -0.02, 0.68), (-0.35, 0.85, -0.38), curl=2)
APART = two((0.0790, 0.101, 0.256), (-0.70, -0.02, 0.72), (-0.35, 0.85, -0.38), curl=-6, fan=3)
f = strike(base, STILL, NEUTRAL, 0, wrist=7)
f = strike(base, NEUTRAL, WIDE, f, wrist=5)
for k in range(3):
    pose(f + 5 + k * 8, {**base, **WIDE}); pose(f + 7 + k * 8, {**base, **APART}); pose(f + 9 + k * 8, {**base, **WIDE})
f = strike(base, WIDE, NEUTRAL, f + 32, wrist=5)
strike(base, NEUTRAL, STILL, f, wrist=7)

for a in bpy.data.actions:
    for c in a.fcurves:
        for k in c.keyframe_points:
            k.interpolation = "BEZIER"
            k.handle_left_type = k.handle_right_type = "AUTO_CLAMPED"
print("CLIPS", " ".join(a.name for a in bpy.data.actions))
rig.animation_data.action = bpy.data.actions["Idle"]
scene.frame_set(0)

# ---------------------------------------------------------------- out

bpy.ops.object.select_all(action="DESELECT")
for ob in (room, teller, eyes, veil_ob, rig, ball_ob, fire_ob):
    ob.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_yup=True, export_normals=False,
                          export_image_format="JPEG", export_jpeg_quality=86, export_animations=True, export_animation_mode="ACTIONS",
                          export_force_sampling=True, export_frame_step=1, export_def_bones=True, export_optimize_animation_size=True,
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

def pack(path, keep_parts=False):
    """What glTF allows, and nothing to unpack: weights as bytes, layouts and turns as shorts; a clip has only the
    bones it's about (HANDS: her arms; the others: the rest of her), and no channel that never leaves its rest"""
    import json, struct
    raw = open(path, "rb").read()
    n = struct.unpack_from("<I", raw, 12)[0]
    doc, blob = json.loads(raw[20:20 + n]), raw[28 + n:]
    size = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
    kind = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
    def read(i):
        acc = doc["accessors"][i]
        view = doc["bufferViews"][acc["bufferView"]]
        at = view.get("byteOffset", 0) + acc.get("byteOffset", 0)
        return np.frombuffer(blob, kind[acc["componentType"]], acc["count"] * size[acc["type"]], at).reshape(acc["count"], -1)
    accs, out, views, same = [], bytearray(), [], {}
    def put(data, acc=None, **view):
        while len(out) % 4:
            out.extend(b"\0")
        views.append({"buffer": 0, "byteOffset": len(out), "byteLength": len(data), **view})
        out.extend(data)
        return len(views) - 1
    def add(a, acc, target=None):
        data = np.ascontiguousarray(a).tobytes()
        key = (data, acc["componentType"], acc["type"])
        if key not in same:
            keep = {k: v for k, v in acc.items() if k not in ("bufferView", "byteOffset")}
            keep["bufferView"] = put(data, **({"target": target} if target else {}))
            accs.append(keep)
            same[key] = len(accs) - 1
        return same[key]
    for mesh in doc["meshes"]:
        for prim in mesh["primitives"]:
            for key, i in list(prim["attributes"].items()):
                a, acc = read(i), dict(doc["accessors"][i])
                if key.startswith("WEIGHTS"):
                    a = np.round(a * 255).astype(np.int32)
                    a[np.arange(len(a)), a.argmax(1)] += 255 - a.sum(1)
                    a = a.astype(np.uint8)
                    acc.update(componentType=5121, normalized=True)
                elif key.startswith("TEXCOORD"):
                    assert a.min() >= 0 and a.max() <= 1
                    a = np.round(a * 65535).astype(np.uint16)
                    acc.update(componentType=5123, normalized=True)
                if key != "POSITION":
                    acc.pop("min", None), acc.pop("max", None)
                prim["attributes"][key] = add(a, acc, 34962)
            prim["indices"] = add(read(prim["indices"]), dict(doc["accessors"][prim["indices"]]), 34963)
    for skin in doc.get("skins", []):
        skin["inverseBindMatrices"] = add(read(skin["inverseBindMatrices"]), dict(doc["accessors"][skin["inverseBindMatrices"]]))
    arm = lambda name: name.startswith(("upper_", "fore_", "cuff_", "hand_", "thumb_")) or (name[0] == "f" and name[1].isdigit())
    for clip_ in doc["animations"]:
        chans, samps = [], []
        for ch in clip_["channels"]:
            node, path_ = doc["nodes"][ch["target"]["node"]], ch["target"]["path"]
            if arm(node["name"]) != (clip_["name"] in HANDS):
                continue
            s = clip_["samplers"][ch["sampler"]]
            v, acc = read(s["output"]), dict(doc["accessors"][s["output"]])
            rest_ = np.array(node.get(path_, {"translation": (0, 0, 0), "rotation": (0, 0, 0, 1), "scale": (1, 1, 1)}[path_]))
            if path_ != "rotation" and np.abs(v - rest_).max() < 2e-5:
                continue
            times, tacc = read(s["input"]), dict(doc["accessors"][s["input"]])
            if len(v) > 2:  # (no key that's just what's between its neighbours)
                keep = [0]
                for i in range(1, len(v) - 1):
                    a, c = keep[-1], i + 1
                    f = (times[a + 1:c] - times[a]) / (times[c] - times[a])
                    if np.abs(v[a] + (v[c] - v[a]) * f - v[a + 1:c]).max() > (0.0011 if path_ == "rotation" else 0.0025 if path_ == "scale" else 2.5e-5):
                        keep.append(i)
                keep.append(len(v) - 1)
                v, times = v[keep], times[keep]
            if path_ == "rotation":
                v = np.round(np.clip(v, -1, 1) * 32767).astype(np.int16)
                acc.update(componentType=5122, normalized=True)
            acc["count"] = tacc["count"] = len(v)

            acc.pop("min", None), acc.pop("max", None)
            tacc.update(min=[float(times.min())], max=[float(times.max())])
            samps.append({"input": add(times, tacc), "output": add(v, acc), "interpolation": s.get("interpolation", "LINEAR")})
            chans.append({"sampler": len(samps) - 1, "target": ch["target"]})
        clip_["channels"], clip_["samplers"] = chans, samps
    for image in doc["images"]:
        view = doc["bufferViews"][image["bufferView"]]
        image["bufferView"] = put(blob[view.get("byteOffset", 0):view.get("byteOffset", 0) + view["byteLength"]])
    while len(out) % 4:
        out.extend(b"\0")
    doc["accessors"], doc["bufferViews"] = accs, views
    doc["buffers"] = [{"byteLength": len(out)}]
    text = json.dumps(doc, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 28 + len(text) + len(out)) + struct.pack("<II", len(text), 0x4E4F534A) + text + struct.pack("<II", len(out), 0x004E4942) + bytes(out))
pack(OUT)
print("SAVED", os.path.getsize(OUT))
