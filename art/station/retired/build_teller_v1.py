# The fortune teller in the flyer stand's right-hand cupboard: her parlour, herself, her
# crystal ball and her candle's flame. Saves art/station/teller.blend and exports
# public/models/FortuneTeller.glb.
#
#   blender -b --factory-startup --python art/station/build_teller.py            (build)
#   blender -b art/station/teller.blend --python art/station/look_teller.py -- <out dir>   (look)
#
# Metres, Blender's axes: x across, y into the cupboard, z up. The origin is the middle of the
# cupboard's floor at its front, so the parlour lies in x -0.32..0.32, y 0..0.37, z 0..0.565.
#
# All the light is baked: one candle and the ball's glow, into one picture for the room and one
# for her, and the station draws both unlit. (A real lamp in there would make the station compile
# every one of its lit materials again.) She's modelled in the pose she sits in, her hands on
# the table, so that's what the light is baked for. Her clips are keyed here: Sleep, Wake, Idle,
# Gaze (hands round the ball) and Slide (a printed fortune across the table).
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

BONES = ["root", "chest", "head", "eye_L", "eye_R", "grin", "paper"]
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

def star(x, y, r, points=5):
    a = np.arctan2(x, y)
    d = np.hypot(x, y)
    k = np.abs(((a / (2 * pi) * points) % 1) - 0.5) * 2  # 1 at a point, 0 between
    return (d < r * (0.42 + 0.58 * k ** 1.6)).astype(float)

def moon(x, y, r):
    return ((np.hypot(x, y) < r) & (np.hypot(x - r * 0.45, y - r * 0.1) > r * 0.82)).astype(float)

def damask(u, v):
    x, y = (u * 4) % 1 - 0.5, (v * 4) % 1 - 0.5
    x2, y2 = (u * 4 + 0.5) % 1 - 0.5, (v * 4 + 0.5) % 1 - 0.5
    out = flat(u, "#1d4a40")
    out = over(out, "#19423a", ((u * 8) % 1 < 0.5) * 1.0)
    for a, b in ((x, y), (x2, y2)):
        leaf = (np.abs(a) < 0.13 * np.cos(np.clip(b * 3.6, -1.57, 1.57)) ** 0.8) & (np.abs(b) < 0.4)
        vein = (np.abs(a) < 0.03) & (np.abs(b) < 0.34)
        out = over(out, "#3d7a5e", (leaf & ~vein) * 1.0)
        out = over(out, "#3d7a5e", moon(np.abs(a) - 0.25, b, 0.085))
    return out

def cloth_blue(u, v):
    # (v: 0 at the hem, 1 at the table's middle; u round it)
    out = flat(u, "#26306a")
    out = over(out, "#c79a3e", ((np.abs(v - 0.07) < 0.012) | (np.abs(v - 0.26) < 0.012)) * 1.0)
    x = ((u * 22) % 1 - 0.5) * 0.17
    y = v - 0.165
    odd = (np.floor(u * 22) % 2) > 0
    out = over(out, "#d8b04c", np.where(odd, moon(x, y, 0.06), star(x, y, 0.055)))
    return out

def shawl_plum(u, v):
    # (v: 0 at the edge that hangs lowest)
    out = flat(u, "#5c2350")
    out = over(out, "#4e1c46", (((u * 40) % 1) < 0.5) * 1.0)
    out = over(out, "#d0a040", (np.abs(v - 0.10) < 0.025) * 1.0)
    row = np.floor(v * 6)
    x = ((u * 12 + (row % 2) * 0.5) % 1 - 0.5) * 0.9
    y = ((v * 6) % 1 - 0.5)
    out = over(out, "#d8a94a", star(x, y, 0.21) * (v > 0.17))
    return out

def boards(u, v):
    out = flat(u, "#4a2f1e")
    k = np.floor(u * 9)
    shade = 0.8 + 0.35 * ((np.sin(k * 12.9) * 43758.5) % 1)
    out = [o * shade for o in out]
    return over(out, "#1a0f08", (((u * 9) % 1) < 0.05) * 1.0)

def rug(u, v):
    x, y = np.abs(u - 0.5) * 2, np.abs(v - 0.5) * 2
    edge = np.maximum(x, y)
    out = flat(u, "#6a1f22")
    out = over(out, "#c0903a", ((edge > 0.86) & (edge < 0.92)) * 1.0)
    out = over(out, "#26306a", ((edge > 0.68) & (edge < 0.8)) * 1.0)
    return out

def teeth(u, v):
    out = flat(u, "#f0ecc0")
    n = 11
    gap = np.abs(((u * n) % 1) - 0.5) > 0.44
    middle = np.abs(v - 0.5 - 0.05 * np.sin(u * 40)) < 0.055
    return over(out, "#20180c", (gap | middle) * 1.0)

def eye(u, v):
    d = np.hypot(u - 0.5, v - 0.5) * 2
    out = flat(u, "#d9f27a")
    out = over(out, "#f6ffc4", (d < 0.62) * 1.0)
    out = over(out, "#8aa838", (d > 0.9) * 1.0)
    out = over(out, "#0b0d05", ((np.abs(u - 0.5) * 2 < 0.2 * (1 - (np.abs(v - 0.5) * 2) ** 2)) & (d < 0.92)) * 1.0)
    return out

def printed(u, v):
    out = flat(u, "#efe0b8")
    x, y = np.abs(u - 0.5) * 2, np.abs(v - 0.5) * 2
    rule = ((np.maximum(x, y) > 0.84) & (np.maximum(x, y) < 0.9))
    out = over(out, "#8a2a22", rule * 1.0)
    out = over(out, "#2a1c14", ((np.abs(v - 0.4) < 0.05) & (x < 0.55)) * 1.0)
    return over(out, "#8a2a22", star((u - 0.5) * 1.6, v - 0.66, 0.13))

M_WALL = mat("Wallpaper", image=picture("p_wall", 512, 512, damask))
M_TABLE = mat("Tablecloth", image=picture("p_table", 2048, 512, cloth_blue))
M_SHAWL = mat("Shawl", image=picture("p_shawl", 1024, 512, shawl_plum))
M_FLOOR = mat("Boards", image=picture("p_floor", 256, 64, boards))
M_RUG = mat("Rug", image=picture("p_rug", 256, 256, rug))
M_TEETH = mat("Teeth", image=picture("p_teeth", 256, 64, teeth), emit=0.75)
M_EYE = mat("Eye", image=picture("p_eye", 128, 128, eye), emit=1.0)
M_CARD = mat("Printed", image=picture("p_card", 128, 96, printed), emit=0.3)
M_VELVET = mat("Velvet", "#7e1a20")
M_GOLD = mat("GoldThread", "#d09a38")
M_BRASS = mat("Brass", "#c8963a", rough=0.4, metal=0.5)
M_WOOD = mat("DarkWood", "#3a2216")
M_WAX = mat("Wax", "#efe2c0", emit=0.12)
M_SKIN = mat("Skin", "#a9a59b")
M_FACE = mat("Face", "#a0b0b4")
M_SKULL = mat("Skull", "#a0b0b4")
M_NAIL = mat("Nail", "#4a1420", rough=0.4)
M_HAIR = mat("Hair", "#e9ecf2")
M_DARK = mat("HoodInside", "#1c0c1a")
M_RUBY = mat("Ruby", "#c01f34", emit=0.15, rough=0.3)
M_JADE = mat("Jade", "#2aa070", emit=0.12, rough=0.3)

# ---------------------------------------------------------------- meshes

GROUPS = {"room": [], "her": []}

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
    if to == "her":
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
make("BackWall", [(-W, D, 0), (W, D, 0), (W, D, H), (-W, D, H)], [[0, 1, 2, 3]], M_WALL, [(0, 0), (1.28, 0), (1.28, 1.13), (0, 1.13)])
make("LeftWall", [(-W, 0, 0), (-W, D, 0), (-W, D, H), (-W, 0, H)], [[0, 1, 2, 3]], M_WALL, [(0, 0), (0.74, 0), (0.74, 1.13), (0, 1.13)])
make("RightWall", [(W, D, 0), (W, 0, 0), (W, 0, H), (W, D, H)], [[0, 1, 2, 3]], M_WALL, [(0, 0), (0.74, 0), (0.74, 1.13), (0, 1.13)])
make("Floor", [(-W, 0, 0), (W, 0, 0), (W, D, 0), (-W, D, 0)], [[0, 1, 2, 3]], M_FLOOR, [(0, 0), (1, 0), (1, 1), (0, 1)])
make("Ceiling", [(-W, D, H), (W, D, H), (W, 0, H), (-W, 0, H)], [[0, 1, 2, 3]], M_WOOD, [(0, 0)] * 4)
make("Rug", [(-0.27, 0.012, 0.002), (0.27, 0.012, 0.002), (0.27, 0.34, 0.002), (-0.27, 0.34, 0.002)], [[0, 1, 2, 3]], M_RUG, [(0, 0), (1, 0), (1, 1), (0, 1)])
# (a rail along the wall, and boards under it)
slab("Panel", -W, W, D - 0.006, D, 0, 0.15, M_WOOD, skip=("y+", "z-", "x-", "x+"))
slab("Rail", -W, W, D - 0.013, D, 0.15, 0.162, M_WOOD, skip=("y+", "x-", "x+"))

# The table: an oval, its cloth to the floor in folds
TX, TY, TA, TB, TZ = 0, 0.15, 0.2, 0.115, 0.15
def cloth(u, v):
    # (u from the back, round; v from the hem up over the edge to the middle)
    a = -pi / 2 + u * 2 * pi
    if v > 0.62:
        k = (1 - v) / 0.38
        z = TZ - 0.004 * max(0, k - 0.8) / 0.2
        return Vector((TX + cos(a) * TA * k, TY + sin(a) * TB * k, z))
    k = v / 0.62  # 0 at the hem
    drop = 1 - k
    fold = (sin(a * 17) * 0.008 + sin(a * 9 + 1) * 0.004) * min(1, drop * 1.6)
    out = 1 + drop * 0.06
    r = Vector((cos(a) * TA * out, sin(a) * TB * out, 0))
    r += r.normalized() * fold
    return Vector((TX + r.x, TY + r.y, 0.012 + (TZ - 0.012 - 0.004) * k))
grid("Table", 132, 13, lambda u, v: cloth(u, v), M_TABLE, closed=True)
fringe("TableFringe", lambda u: cloth(u, 0.0) + Vector((0, 0, 0.002)), 150, 0.011, M_GOLD)

# The ball's stand: three turned feet's worth of brass
BALL = Vector((0, 0.112, 0.222))
R = 0.046
lathe("BallStand", [(0.0, 0.0), (0.034, 0.0), (0.036, 0.004), (0.03, 0.008), (0.021, 0.012), (0.02, 0.018), (0.028, 0.027), (0.033, 0.036), (0.030, 0.037), (0.022, 0.028)], M_BRASS, at=(BALL.x, BALL.y, TZ + 0.0008), seg=24)

# The candle in its dish
CX, CY = -0.163, 0.128
lathe("Dish", [(0.0, 0.0), (0.016, 0.0), (0.022, 0.006), (0.0225, 0.0075), (0.0205, 0.0072), (0.014, 0.003), (0.0, 0.003)], M_BRASS, at=(CX, CY, TZ + 0.0008), seg=18)
lathe("Candle", [(0.0088, 0.002), (0.0085, 0.018), (0.0082, 0.05), (0.0086, 0.056), (0.0078, 0.058), (0.005, 0.0555), (0.0, 0.055)], M_WAX, at=(CX, CY, TZ), seg=14)
for a, l in ((0.4, 0.03), (2.2, 0.018), (4.0, 0.038), (5.2, 0.012)):  # (what's run down it)
    p = Vector((CX + cos(a) * 0.0082, CY + sin(a) * 0.0082, TZ + 0.056))
    tube("Drip", [p, p - Vector((0, 0, l * 0.6)), p - Vector((0, 0, l))], [0.0016, 0.0018, 0.0026], M_WAX, seg=6, up=Vector((cos(a), sin(a), 0)))
tube("Wick", [(CX, CY, TZ + 0.054), (CX + 0.0004, CY, TZ + 0.063)], [0.0007, 0.0006], M_WOOD, seg=5, up=Vector((0, 1, 0)))
FLAME = Vector((CX, CY, TZ + 0.0615))

# The curtains: a drape either side, caught back, and a scalloped one across the top
def drape(side):
    def point(u, v):
        z = 0.008 + v * (H - 0.008)
        tie = math.exp(-((z - 0.21) / 0.075) ** 2)
        low = 1 / (1 + math.exp((z - 0.2) / 0.03))
        width = 0.125 - 0.07 * tie - 0.04 * low - 0.02 * math.exp(-((z - 0.34) / 0.12) ** 2)
        x = W - 0.002 - width * u
        y = 0.03 + 0.011 * sin(u * pi * 7.0 + 0.4) * (1 - 0.5 * tie) - 0.008 * tie * sin(u * pi)
        return Vector((side * x, y, z))
    grid(f"Drape{side}", 34, 30, point, M_VELVET, flip=side > 0)
    fringe(f"DrapeFringe{side}", lambda u: point(u, 0.0) + Vector((0, -0.001, 0.008)), 20, 0.013, M_GOLD)
    # (its open edge, corded, and its tie)
    tube(f"DrapeCord{side}", [point(1, k / 30) + Vector((0, -0.001, 0)) for k in range(31)], [0.0028] * 31, M_GOLD, seg=6, up=Vector((0, 1, 0)))
    tube(f"Tie{side}", [Vector((side * (W - 0.004 - 0.062 * k / 8), 0.03 - 0.021 * sin(k / 8 * pi) ** 0.6, 0.222 - 0.016 * k / 8)) for k in range(9)], [0.0055] * 9, M_GOLD, seg=8, squash=1.0)
    lathe(f"Tassel{side}", [(0.0, -0.034), (0.0075, -0.034), (0.0058, -0.012), (0.0028, -0.008), (0.0046, -0.004), (0.0032, 0.001), (0.0, 0.002)], M_GOLD, at=(side * (W - 0.064), 0.017, 0.203), seg=10)
drape(-1)
drape(1)
SWAGS = 4
def swag(u):
    return abs(sin(u * SWAGS * pi)) ** 0.75  # 0 at the gathers, 1 at the middle of a swag
def valance(u, v):
    x = -W + 0.001 + u * (2 * W - 0.002)
    drop = 0.052 + 0.034 * swag(u)
    y = 0.012 + 0.006 * sin(v * 9 + swag(u) * 3) * (0.3 + 0.7 * swag(u)) - 0.004 * swag(u)
    return Vector((x, y, H - drop * (1 - v)))
grid("Valance", 96, 9, valance, M_VELVET)
fringe("ValanceFringe", lambda u: valance(u, 0) + Vector((0, -0.0008, 0.002)), 110, 0.016, M_GOLD)
tube("ValanceCord", [valance(k / 96, 0) + Vector((0, -0.002, 0.002)) for k in range(97)], [0.0022] * 97, M_GOLD, seg=6)
for k in range(1, SWAGS):
    lathe("Gather", [(0.0, -0.028), (0.007, -0.028), (0.0055, -0.009), (0.0026, -0.006), (0.0044, -0.002), (0.0032, 0.003), (0.0, 0.004)], M_GOLD, at=(-W + 2 * W * k / SWAGS, 0.003, H - 0.053), seg=10)

# ---------------------------------------------------------------- her

HEAD = Vector((0, 0.268, 0.366))
NECK = Vector((0, 0.282, 0.312))
her = dict(to="her")

# Her body, going down behind the table, and the shawl over her shoulders
def body(u, v):
    a = -pi / 2 + u * 2 * pi
    prof = [(0.0, 0.088, 0.052), (0.45, 0.082, 0.05), (0.8, 0.078, 0.046), (1.0, 0.03, 0.028)]
    for (v0, x0, y0), (v1, x1, y1) in zip(prof, prof[1:]):
        if v <= v1:
            k = (v - v0) / (v1 - v0)
            rx, ry = x0 + (x1 - x0) * k, y0 + (y1 - y0) * k
            break
    return Vector((cos(a) * rx, 0.293 + sin(a) * ry, 0.09 + v * 0.215))
def body_w(u, v):
    k = min(1, max(0, (v - 0.1) / 0.5))
    return {"chest": k, "root": 1 - k}
grid("Body", 28, 8, body, M_SHAWL, closed=True, weight=body_w, uv=lambda u, v: (u, 0.2 + v * 0.75), **her)

def cape(u, v):
    # (v 0 at the hanging edge; it comes to a point in front)
    a = -pi / 2 + u * 2 * pi
    front = max(0, -sin(a)) ** 3
    k = 1 - v
    rx = 0.034 + 0.082 * (k ** 0.62)
    ry = 0.03 + 0.05 * (k ** 0.7)
    z = 0.322 - (0.085 + 0.03 * front) * k ** 1.5 - 0.012 * k
    fold = sin(a * 14) * 0.0028 * k
    return Vector((cos(a) * (rx + fold), 0.287 + sin(a) * (ry + fold), z))
def cape_w(u, v):
    a = -pi / 2 + u * 2 * pi
    k = max(0, 1 - v * 1.4) * max(0, abs(cos(a)) - 0.45) * 0.9
    side = "R" if cos(a) > 0 else "L"
    return {"chest": 1 - k, f"upper_{side}": k}
grid("Cape", 56, 10, cape, M_SHAWL, closed=True, weight=cape_w, uv=lambda u, v: (u, v * 0.95), **her)
fringe("CapeFringe", lambda u: cape(u, 0) + Vector((0, 0, 0.002)), 84, 0.017, M_GOLD, weight=lambda u: cape_w(u, 0), to="her")
# (a clasp at her throat)
ball("Clasp", (0, cape(0.0, 0.62).y - 0.002, cape(0.0, 0.62).z), (0.0095, 0.004, 0.0095), M_BRASS, weight="chest", **her)
ball("ClaspStone", (0, cape(0.0, 0.62).y - 0.0052, cape(0.0, 0.62).z), (0.0056, 0.0028, 0.0056), M_JADE, weight="chest", **her)

# Her head, long in the jaw, sunk at the eyes, mostly lost in her hood
def skull(d, p):
    p = p.copy()
    low = max(0, -d.z)
    p.x *= 1 - 0.42 * low ** 1.5
    p.z *= 1 + 0.16 * low
    front = max(0, -d.y)
    p.y *= 1 + 0.10 * low * front
    if front > 0:
        nose = math.exp(-((d.x / 0.13) ** 2)) * math.exp(-(((d.z + 0.12) / 0.2) ** 2))
        p.y -= 0.0095 * nose * front
        for s in (-1, 1):
            socket = math.exp(-(((d.x - s * 0.36) / 0.2) ** 2 + ((d.z - 0.13) / 0.16) ** 2))
            p.y += 0.0065 * socket
            cheek = math.exp(-(((d.x - s * 0.5) / 0.2) ** 2 + ((d.z + 0.2) / 0.16) ** 2))
            p.y -= 0.003 * cheek
        brow = math.exp(-(((d.z - 0.36) / 0.1) ** 2)) * math.exp(-((d.x / 0.7) ** 2))
        p.y -= 0.0035 * brow
        mouth = math.exp(-((d.x / 0.42) ** 2 + ((d.z + 0.52) / 0.12) ** 2))
        p.y += 0.002 * mouth
    return p
RAD = (0.041, 0.042, 0.050)
ball("Skull", HEAD, RAD, M_SKULL, seg=36, rows=26, shape=skull, weight="head", **her)
tube("Neck", [NECK + Vector((0, 0.004, -0.012)), HEAD + Vector((0, 0.01, -0.03))], [0.017, 0.016], M_FACE, seg=12, weight="head", up=Vector((0, 1, 0)), **her)

def face_at(x, z):
    """the front of her face at x, z from the middle of her head"""
    ob = bpy.data.objects["Skull"]
    hit = BVHTree.FromObject(ob, bpy.context.evaluated_depsgraph_get()).ray_cast(Vector((x, -1, HEAD.z + z)), Vector((0, 1, 0)))
    return hit[0]
bpy.context.view_layer.update()
EYES = {}
for s, x in (("L", -0.0158), ("R", 0.0158)):
    p = face_at(x, 0.0065)
    EYES[s] = p + Vector((0, -0.0012, 0))
    tilt = (1 if x > 0 else -1) * 0.2
    def lid(u, v, x=x, p=p, tilt=tilt):
        # (an almond, domed, laid on the socket)
        a, r = u * 2 * pi, 1 - v
        ex, ez = cos(a) * r * 0.0098, sin(a) * r * 0.0060 * (1 - 0.25 * abs(cos(a)))
        return Vector((p.x + ex * cos(tilt) - ez * sin(tilt), p.y - 0.0012 - 0.0024 * (1 - r * r) + abs(ex) * 0.22, p.z + ez * cos(tilt) + ex * sin(tilt)))
    grid(f"Eye{s}", 18, 4, lid, M_EYE, closed=True, weight=f"eye_{s}", uv=lambda u, v: (0.5 + cos(u * 2 * pi) * (1 - v) * 0.49, 0.5 + sin(u * 2 * pi) * (1 - v) * 0.49), **her)
# (the grin: a strip of teeth, curling up at the ends)
MOUTH = face_at(0, -0.0235)
def grin(u, v):
    x = (u - 0.5) * 0.041
    k = abs(u - 0.5) * 2
    thick = 0.0088 * (1 - k ** 2.6) + 0.0005
    z = -0.0265 + 0.0085 * k ** 2 + (v - 0.5) * thick
    p = face_at(x * 0.94, z)
    return Vector((x, p.y - 0.0016, HEAD.z + z))
grid("Grin", 20, 3, grin, M_TEETH, weight="grin", **her)

# Her hair, a few grey locks down out of the hood
for s in (-1, 1):
    for k in range(2):
        x0 = 0.032 + k * 0.004
        path = [Vector((s * (x0 - 0.008), 0.262 - k * 0.003, HEAD.z + 0.034 - k * 0.004)), Vector((s * (x0 + 0.004), 0.240 - k * 0.002, HEAD.z + 0.012)), Vector((s * (x0 + 0.006 + 0.002 * sin(k * 2)), 0.236 - k * 0.001, HEAD.z - 0.02)), Vector((s * (x0 + 0.002), 0.229 + k * 0.002, HEAD.z - 0.046 - 0.006 * (k % 3)))]
        fine = [path[0].lerp(path[1], t) if seg == 0 else path[1].lerp(path[2], t) if seg == 1 else path[2].lerp(path[3], t) for seg in range(3) for t in (0, 0.33, 0.66)] + [path[3]]
        for _ in range(3):  # (the corners taken off)
            fine = [fine[0]] + [(fine[i - 1] + fine[i] * 2 + fine[i + 1]) / 4 for i in range(1, len(fine) - 1)] + [fine[-1]]
        tube("Lock", fine, [0.005, 0.0056, 0.0058, 0.0056, 0.0052, 0.0047, 0.004, 0.0032, 0.0022, 0.0008], M_HAIR, seg=10, weight="head", up=Vector((0, 1, 0)), **her)

# The hood: an egg with its front cut out, lined dark, corded round the opening
def hood(inner):
    def point(u, v):
        # (u round the opening from underneath, v from the opening to the back)
        a = -pi / 2 + u * 2 * pi
        open_ = 1.02 + 0.10 * abs(cos(a)) if sin(a) > 0 else 1.02 + 0.14 * abs(cos(a))
        b = open_ + (pi - open_) * v
        rx, ry, rz = (0.0585, 0.064, 0.069) if not inner else (0.0535, 0.058, 0.063)
        d = Vector((cos(a) * sin(b), -cos(b), sin(a) * sin(b)))
        p = Vector((d.x * rx, d.y * ry, d.z * rz))
        p.z += 0.010 * max(0, d.z) ** 2 * (1 + 0.5 * d.y)  # a soft peak
        if d.z < 0:
            p.x *= 1 + 0.22 * -d.z
        fold = 0 if inner else sin(b * 12 + a) * 0.0012
        p *= 1 + fold / 0.06
        return HEAD + Vector((0, 0.008, 0.0)) + p
    return point
grid("Hood", 40, 16, hood(False), M_SHAWL, closed=True, weight="head", uv=lambda u, v: (u, 0.18 + v * 0.8), flip=False, **her)
grid("HoodInside", 40, 10, hood(True), M_DARK, closed=True, weight="head", flip=True, **her)
rim_o, rim_i = hood(False), hood(True)
def hem(u, v):
    a, b = rim_i(u, 0), rim_o(u, 0)
    m, r = (a + b) / 2, (b - a) / 2
    out = r.normalized()
    ang = v * 2 * pi
    return m + out * cos(ang) * 0.0036 + Vector((0, -1, 0)) * sin(ang) * 0.0036
verts = [hem(i / 40, j / 6) for j in range(6) for i in range(40)]
faces = [[j * 40 + i, j * 40 + (i + 1) % 40, ((j + 1) % 6) * 40 + (i + 1) % 40, ((j + 1) % 6) * 40 + i] for j in range(6) for i in range(40)]
make("HoodCord", verts, faces, M_GOLD, None, "head", to="her")

# Her arms and hands. A wide sleeve to each, a thin wrist, and long fingers
SKEL = {}
def arm(s):
    side = 1 if s == "R" else -1
    X = lambda x: side * x
    shoulder, elbow, wrist = Vector((X(0.062), 0.283, 0.282)), Vector((X(0.122), 0.246, 0.196)), Vector((X(0.104), 0.158, 0.170))
    knuckles = Vector((X(0.094), 0.124, 0.166))
    SKEL[s] = dict(shoulder=shoulder, elbow=elbow, wrist=wrist, knuckles=knuckles, fingers=[], thumb=None)
    # The sleeve, its cuff a bell
    pts = [shoulder, shoulder.lerp(elbow, 0.35), shoulder.lerp(elbow, 0.75), elbow.lerp(wrist, 0.12), elbow.lerp(wrist, 0.4), elbow.lerp(wrist, 0.65), elbow.lerp(wrist, 0.86)]
    rad = [0.021, 0.024, 0.024, 0.023, 0.0225, 0.0235, 0.026]
    wts = [{f"upper_{s}": 0.6, "chest": 0.4}, {f"upper_{s}": 1}, {f"upper_{s}": 0.85, f"fore_{s}": 0.15}, {f"upper_{s}": 0.4, f"fore_{s}": 0.6}, {f"fore_{s}": 1}, {f"fore_{s}": 1}, {f"fore_{s}": 1}]
    n = len(pts) - 1
    up = Vector((0, 0, 1))
    def ringpoint(u, i, shrink=0.0):
        d = (pts[min(i + 1, n)] - pts[max(i - 1, 0)]).normalized()
        a = d.cross(up).normalized()
        b = a.cross(d).normalized()
        ang = u * 2 * pi
        r = rad[i] - shrink
        # (flat underneath where it lies on the table)
        lift = max(sin(ang), -0.62 if i >= 4 else -1)
        return pts[i] + a * cos(ang) * r + b * lift * r
    grid(f"Sleeve{s}", 18, n, lambda u, v: ringpoint(u, round(v * n)), M_SHAWL, closed=True, flip=True, weight=lambda u, v: wts[round(v * n)], uv=lambda u, v: (u * 0.5, 0.95 - v * 0.95), **her)
    grid(f"SleeveInside{s}", 18, 3, lambda u, v: ringpoint(u, n - round(v * 3), 0.002), M_DARK, closed=True, flip=True, weight=f"fore_{s}", **her)
    cuff = [ringpoint(k / 18, n, 0.001) for k in range(18)]
    verts, faces = [], []
    ahead = (wrist - elbow).normalized()
    for j in range(6):
        for k in range(18):
            c = cuff[k]
            out = (c - pts[n]).normalized()
            verts.append(c + out * cos(j / 6 * 2 * pi) * 0.0019 + ahead * sin(j / 6 * 2 * pi) * 0.0019)
    for j in range(6):
        for k in range(18):
            faces.append([j * 18 + k, j * 18 + (k + 1) % 18, ((j + 1) % 6) * 18 + (k + 1) % 18, ((j + 1) % 6) * 18 + k])
    make(f"Cuff{s}", verts, faces, M_GOLD, None, f"fore_{s}", to="her")
    # The wrist and the back of the hand
    aim = (knuckles - wrist).normalized()
    tube(f"Wrist{s}", [elbow.lerp(wrist, 0.45), wrist, wrist + aim * 0.006], [0.0075, 0.0068, 0.0072], M_SKIN, seg=10, squash=0.8, weights=[{f"fore_{s}": 1}, {f"fore_{s}": 0.5, f"hand_{s}": 0.5}, {f"hand_{s}": 1}], **her)
    tube(f"Palm{s}", [wrist + aim * 0.002, wrist.lerp(knuckles, 0.4), wrist.lerp(knuckles, 0.85), knuckles + aim * 0.002], [0.0078, 0.0125, 0.0150, 0.0142], M_SKIN, seg=14, squash=0.40, weight=f"hand_{s}", **her)
    across = Vector((-aim.y, aim.x, 0)) * -side  # towards the thumb (inwards)
    across.normalize()
    if across.x * side > 0:
        across = -across
    lengths = [0.040, 0.047, 0.044, 0.034]
    for i in range(4):  # from the first finger to the little one
        off = 0.0108 - i * 0.0072
        base = knuckles + across * off + Vector((0, 0, 0.0008))
        fan = across * (0.17 - i * 0.13)
        way = (aim + fan).normalized()
        way.z = 0
        l = lengths[i]
        mid = base + way * l * 0.5 + Vector((0, 0, 0.0052))
        end = base + way * l + Vector((0, 0, TZ + 0.0030 - base.z))
        pts_f = [base, base.lerp(mid, 0.5) + Vector((0, 0, 0.0012)), mid, mid.lerp(end, 0.45) + Vector((0, 0, 0.0008)), mid.lerp(end, 0.92)]
        a, b = f"f{i}a_{s}", f"f{i}b_{s}"
        tube(f"Finger{i}{s}", pts_f, [0.0044, 0.0034, 0.0040, 0.0031, 0.0026], M_SKIN, seg=8, weights=[{f"hand_{s}": 0.5, a: 0.5}, {a: 1}, {a: 0.5, b: 0.5}, {b: 1}, {b: 1}], **her)
        # (a nail, long, coming to a point)
        tip = mid.lerp(end, 0.86)
        d = (end - mid).normalized()
        tube(f"Nail{i}{s}", [tip + Vector((0, 0, 0.0012)), tip + d * 0.006 + Vector((0, 0, 0.0010)), tip + d * 0.011 + Vector((0, 0, 0.0003))], [0.0022, 0.0020, 0.0005], M_NAIL, seg=6, squash=0.5, weight=b, **her)
        SKEL[s]["fingers"].append((base, mid, end))
        # Rings: two on one hand, two on the other, no two alike
        stone = {("R", 0): M_JADE, ("R", 2): M_RUBY, ("L", 1): M_RUBY, ("L", 3): M_JADE}.get((s, i))
        if stone:
            at = base.lerp(mid, 0.55) + Vector((0, 0, 0.0012))
            dr = (mid - base).normalized()
            ring(f"Ring{i}{s}", at, dr, 0.0040, 0.0011, M_BRASS, weight=a, **her)
            ball(f"Stone{i}{s}", at + Vector((0, 0, 0.0052)), (0.0030, 0.0030, 0.0022), stone, seg=8, rows=5, weight=a, **her)
    # The thumb
    base = wrist.lerp(knuckles, 0.35) + across * 0.0095
    mid = base + across * 0.010 + aim * 0.014
    end = mid + aim * 0.016 + across * 0.002 + Vector((0, 0, TZ + 0.0035 - mid.z))
    tube(f"Thumb{s}", [base, mid, end], [0.0055, 0.0046, 0.0030], M_SKIN, seg=8, weights=[{f"hand_{s}": 0.6, f"thumb_{s}": 0.4}, {f"thumb_{s}": 1}, {f"thumb_{s}": 1}], **her)
    d = (end - mid).normalized()
    tube(f"ThumbNail{s}", [end + Vector((0, 0, 0.0012)), end + d * 0.006, end + d * 0.0105 - Vector((0, 0, 0.0004))], [0.0025, 0.0021, 0.0005], M_NAIL, seg=6, squash=0.5, weight=f"thumb_{s}", **her)
    SKEL[s]["thumb"] = (base, end)
arm("L")
arm("R")

# The printed fortune she slides across
CARD = Vector((0.052, 0.061, TZ + 0.0022))  # (where it ends up)
cw, cd = 0.026, 0.017
slab("Paper", CARD.x - cw, CARD.x + cw, CARD.y - cd, CARD.y + cd, CARD.z - 0.0006, CARD.z + 0.0006, M_CARD, weight="paper", to="her")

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
for ob in GROUPS["room"] + GROUPS["her"]:
    b = inside_out(ob)
    if b is not None and b > 0.05:
        ob.data.flip_normals()
        after = inside_out(ob)
        print(f"WINDING {ob.name}: {b:.2f} -> {after:.2f}")
        assert after <= 0.08, ob.name
# (and the open ones face whoever looks in: the way out of their own middle, or out of the front)
for ob in GROUPS["room"] + GROUPS["her"]:
    if inside_out(ob) is not None:
        continue
    c = sum((v.co for v in ob.data.vertices), Vector()) / len(ob.data.vertices)
    walls = ob.name.split(".")[0] in ("BackWall", "LeftWall", "RightWall", "Floor", "Ceiling", "Rug", "Panel", "Rail")
    flat_ = ob.name.startswith(("Drape", "Valance", "Eye", "Grin")) and "Cord" not in ob.name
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

def join(obs, name):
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
    # (more of the picture for what's looked at, less for what faces away)
    me, uv = ob.data, ob.data.uv_layers["UVMap"].data
    close = {"Eye": 3.2, "Teeth": 2.6, "Face": 1.5, "Printed": 1.6, "Skin": 1.3, "Ruby": 1.5, "Jade": 1.5}
    def size(p, at):
        c = [at(i) for i in p.loop_indices]
        return abs(sum(c[i][0] * c[(i + 1) % len(c)][1] - c[(i + 1) % len(c)][0] * c[i][1] for i in range(len(c)))) / 2
    scale = math.sqrt(sum(size(p, lambda i: uv[i].uv) for p in me.polygons) / sum(p.area for p in me.polygons))
    src = me.uv_layers["src"].data
    for p in me.polygons:
        if me.materials[p.material_index].name == "Skull":  # (its own way round, with no seam across her face)
            for li in p.loop_indices:
                uv[li].uv = Vector((src[li].uv.x * 0.24, src[li].uv.y * 0.16)) * scale * 1.5
            continue
        k = close.get(me.materials[p.material_index].name, 0.35 if p.normal.y > 0.35 or p.center.z < 0.14 and name == "Teller" else 1.0)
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
print("TRIS", *(f"{o.name} {sum(len(p.vertices) - 2 for p in o.data.polygons)}" for o in (room, teller)))

def lamp(name, at, colour, watts, size):
    l = bpy.data.lights.new(name, "POINT")
    l.color, l.energy, l.shadow_soft_size = lin(colour), watts, size
    ob = bpy.data.objects.new(name, l)
    ob.location = at
    scene.collection.objects.link(ob)
lamp("CandleLight", FLAME + Vector((0.004, -0.004, 0.022)), "#ffb765", 1.05, 0.022)
lamp("BallLight", BALL + Vector((0, -0.03, 0.115)), "#8f7dff", 0.12, 0.05)
lamp("Platform", (0.1, -0.35, 0.5), "#ffcf96", 0.6, 0.1)  # (what comes in at the open door)
world = bpy.data.worlds.new("Dark")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.010, 0.008, 0.016, 1)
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
def bake(ob, size):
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
    image = bpy.data.images.new(ob.name + "Light", size, size)
    image.pixels.foreach_set(px.astype(np.float32))
    image.pack()
    return image
# (the card isn't on the table yet when the room's light is taken: no shadow of it left there)
card = [v.index for v in teller.data.vertices if any(g.group == teller.vertex_groups["paper"].index and g.weight > 0.5 for g in v.groups)]
for i in card:
    teller.data.vertices[i].co.z += 5
pictures = {room: bake(room, 1024)}
for i in card:
    teller.data.vertices[i].co.z -= 5
pictures[teller] = bake(teller, 1536)
for ob, image in pictures.items():
    m = bpy.data.materials.new(ob.name)
    m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    p.inputs["Roughness"].default_value = 1
    t = m.node_tree.nodes.new("ShaderNodeTexImage")
    t.image = image
    m.node_tree.links.new(t.outputs[0], p.inputs["Base Color"])
    ob.data.materials.clear()
    ob.data.materials.append(m)
    for poly in ob.data.polygons:
        poly.material_index = 0
    ob.data.uv_layers.remove(ob.data.uv_layers["src"])

# The ball and the flame: shapes only, lit by the station (src/station/fortune/teller.ts)
GROUPS["alone"] = []
glass = mat("Glass", "#8f7dff")
ball("Ball", BALL, (R, R, R), glass, seg=32, rows=20, to="alone")
fire = mat("Fire", "#ffd27a", emit=1.0)
def flame(u, v):
    a = u * 2 * pi
    r = 0.0052 * sin(min(1, v * 1.02) * pi) ** 0.8 * (1 - 0.45 * v)
    return Vector((cos(a) * r, sin(a) * r, v * 0.026)) + FLAME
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
bone("root", (0, 0.293, 0.09), (0, 0.293, 0.14))
bone("chest", (0, 0.293, 0.17), (0, 0.293, 0.27), "root")
bone("head", NECK, NECK + Z * 0.1, "chest")
for s in "LR":
    bone(f"eye_{s}", EYES[s], EYES[s] + Z * 0.012, "head")
bone("grin", (MOUTH.x, MOUTH.y, HEAD.z - 0.0245), (MOUTH.x, MOUTH.y, HEAD.z - 0.0125), "head")
bone("paper", CARD, CARD + Vector((0, 0, 0.02)), "root")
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
teller.parent = rig
mod = teller.modifiers.new("Armature", "ARMATURE")
mod.object = rig

# ---------------------------------------------------------------- her clips

FPS = 24
scene.render.fps = FPS
rig.animation_data_create()
KEYED = ["root", "chest", "head", "eye_L", "eye_R", "grin", "paper", "reach_L", "reach_R"] + [f"thumb_{s}" for s in "LR"] + [f"f{i}{j}_{s}" for s in "LR" for i in range(4) for j in "ab"]
def rest(name):
    return arm_data.bones[name].matrix_local.to_3x3()
def turn(x=0, y=0, z=0):
    """degrees about the parlour's own axes: +x bows forward, +z turns her to our right"""
    return Euler([math.radians(v) for v in (x, y, z)]).to_quaternion()
def pose(frame, at, **p):
    """at: how each part is, over how it's modelled"""
    full = {**REST, **at, **p}
    for name in KEYED:
        pb = rig.pose.bones[name]
        rot, move, size = Quaternion(), Vector(), Vector((1, 1, 1))
        if name in ("root", "chest", "head"):
            rot = turn(*full[name])
            move = Vector(full.get(name + "_at", (0, 0, 0)))
        elif name.startswith("eye"):
            size = Vector((1, full[name], 1))
        elif name == "grin":
            w, h = full["grin"]
            size = Vector((w, h, 1))
        elif name == "paper":
            x, y, z, r, k = full["paper"]
            move, rot, size = Vector((x, y, z)), turn(0, 0, r), Vector((k, k, k))
        elif name.startswith("reach"):
            s = name[-1]
            x, y, z, rx, ry, rz = full["hand_" + s]
            m = 1 if s == "R" else -1
            move, rot = Vector((x * m, y, z)), turn(rx, ry * m, rz * m)
        elif name.startswith("thumb"):
            rot = turn(full["fingers_" + name[-1]][4])
        else:
            i, j, s = int(name[1]), name[2], name[-1]
            rot = turn(full["fingers_" + s][i] * (1 if j == "a" else 0.8))
        r = rest(name)
        pb.rotation_quaternion = (r.inverted().to_quaternion() @ rot @ r.to_quaternion())
        pb.location = r.inverted() @ move
        pb.scale = size
        for path in ("rotation_quaternion", "location", "scale"):
            pb.keyframe_insert(path, frame=frame)
REST = dict(root=(0, 0, 0), chest=(0, 0, 0), head=(0, 0, 0), eye_L=1.0, eye_R=1.0, grin=(1, 1), paper=(0.03, 0.10, 0, 0, 0.001),
            hand_L=(0, 0, 0, 0, 0, 0), hand_R=(0, 0, 0, 0, 0, 0), fingers_L=(0, 0, 0, 0, 0), fingers_R=(0, 0, 0, 0, 0))
def clip(name):
    a = bpy.data.actions.new(name)
    a.use_fake_user = True
    rig.animation_data.action = a
    return a

ASLEEP = dict(chest=(9, 0, 0), chest_at=(0, 0, -0.004), head=(30, 6, 8), eye_L=0.012, eye_R=0.012, grin=(0.55, 0.12), fingers_L=(3, 4, 4, 3, 0), fingers_R=(3, 4, 3, 4, 0),
              hand_L=(0, 0.004, 0, 0, 0, 0), hand_R=(0, 0.004, 0, 0, 0, 0))
clip("Sleep")
pose(0, ASLEEP); pose(48, ASLEEP, chest=(7.4, 0, 0), chest_at=(0, 0, -0.001), head=(27.5, 6, 8)); pose(96, ASLEEP)

# Waking: a jolt, one eye, then the other, then she has a look at you
clip("Wake")
pose(0, ASLEEP)
pose(5, ASLEEP, chest=(10, 0, 0), head=(33, 6, 8))
pose(10, ASLEEP, chest=(1, 0, 0), head=(6, -4, 4), fingers_L=(-10, -12, -10, -8, 0), fingers_R=(-12, -10, -12, -10, 0), grin=(0.6, 0.12))
pose(14, ASLEEP, chest=(2, 0, 0), head=(11, -6, 2), eye_R=0.012, eye_L=0.012, grin=(0.6, 0.12))
pose(17, ASLEEP, chest=(2, 0, 0), head=(11, -7, 2), eye_R=1.15, eye_L=0.012, grin=(0.6, 0.12), fingers_L=(0, 0, 0, 0, 0), fingers_R=(0, 0, 0, 0, 0))
pose(25, ASLEEP, chest=(2, 0, 0), head=(9, -8, -6), eye_R=1.0, eye_L=0.012, grin=(0.65, 0.12), fingers_L=(0, 0, 0, 0, 0), fingers_R=(0, 0, 0, 0, 0))
pose(28, REST, chest=(1, 0, 0), head=(6, -4, -3), eye_L=1.2, grin=(0.7, 0.15))
pose(34, REST, chest=(0, 0, 0), head=(0, 3, 0), grin=(0.8, 0.3))
pose(42, REST, head=(-2, 4, 0), grin=(1.08, 1.15))
pose(50, REST)

# Sitting there: breathing, blinking, drumming her fingers, the little one first
clip("Idle")
def breathe(f):
    k = sin(f / 192 * 2 * pi * 2)
    return dict(chest=(0.7 * k, 0, 0), chest_at=(0, 0, 0.0009 * k))
sways = {0: (0, 0, 0), 40: (1.5, 3, 3), 88: (0, -2, -4), 130: (2, -5, -2), 160: (0, 1, 2), 192: (0, 0, 0)}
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
        out.append(-17 * sin(k / 6 * pi) if 0 < k < 6 else 0)
    return (*out, 0)
for f in beats:
    shut = 0.06 if f in (56, 148) else 1.0
    pose(f, REST, **breathe(f), head=between(f), eye_L=shut, eye_R=shut, fingers_R=drum(f, 66), fingers_L=drum(f, 100), grin=(1, 1) if f < 120 or f > 175 else (1.07, 1.12))

# Her hands up round the ball, going round it, and her face down to it
clip("Gaze")
for k in range(9):
    a = k / 8 * 2 * pi
    pose(k * 12, REST, chest=(7, 0, 0), chest_at=(0, 0, 0), head=(13 + 1.5 * sin(a), 0, 3 * sin(a)), eye_L=0.72, eye_R=0.72, grin=(0.9, 0.6),
         hand_L=(-0.031 + 0.005 * cos(a), -0.018 + 0.010 * sin(a), 0.115 + 0.006 * sin(a * 2), 6, 24, -4),
         hand_R=(-0.031 + 0.005 * cos(a + pi), -0.018 + 0.010 * sin(a + pi), 0.115 + 0.006 * sin(a * 2 + 1), 6, 24, -4),
         fingers_L=tuple(8 + 8 * sin(a + i * 0.8) for i in range(4)) + (4,), fingers_R=tuple(8 + 8 * sin(a + 2 + i * 0.8) for i in range(4)) + (4,))

# A printed fortune out of her sleeve and across the table, a finger or two on it
clip("Slide")
H0 = (0, 0.0, 0, 0, 0, 0)
back = (0.004, 0.032, 0.006, 0, 0, 4)
over_ = (-0.036, -0.024, 0.0045, 0, 0, 6)
pose(0, REST)
pose(10, REST, hand_R=back, head=(8, 0, 8), eye_L=0.8, eye_R=0.8, fingers_R=(-4, -4, -3, -2, 0))
pose(14, REST, hand_R=back, head=(8, 0, 8), eye_L=0.8, eye_R=0.8, paper=(0.046, 0.083, 0, 14, 1), fingers_R=(2, 2, 2, 0, 0))
pose(30, REST, hand_R=over_, head=(7, 0, 5), chest=(5, 0, 0), eye_L=0.85, eye_R=0.85, paper=(0.0, 0.0, 0, -5, 1), fingers_R=(2, 2, 2, 0, 0))
pose(35, REST, hand_R=over_, head=(4, 0, 3), chest=(5, 0, 0), paper=(0.0, 0.0, 0, -5, 1), fingers_R=(-16, -16, -14, -10, 0))
pose(48, REST, head=(0, 4, 0), grin=(1.1, 1.2), paper=(0.0, 0.0, 0, -5, 1))
pose(60, REST, paper=(0.0, 0.0, 0, -5, 1))

for a in bpy.data.actions:
    for c in a.fcurves:
        for k in c.keyframe_points:
            k.interpolation = "BEZIER"
            k.handle_left_type = k.handle_right_type = "AUTO_CLAMPED"
rig.animation_data.action = bpy.data.actions["Idle"]
scene.frame_set(0)

# ---------------------------------------------------------------- out

bpy.ops.object.select_all(action="DESELECT")
for ob in (room, teller, rig, ball_ob, fire_ob):
    ob.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_yup=True, export_normals=False,
                          export_image_format="JPEG", export_jpeg_quality=84, export_animations=True, export_animation_mode="ACTIONS",
                          export_force_sampling=True, export_frame_step=2, export_def_bones=True, export_optimize_animation_size=True,
                          export_optimize_animation_keep_anim_armature=False, export_anim_slide_to_zero=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "teller.blend"), compress=True)
print("SAVED", os.path.getsize(OUT))
