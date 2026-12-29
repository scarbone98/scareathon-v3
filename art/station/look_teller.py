# Pictures of the fortune teller for checking: the parlour as it's seen, her alone from four
# sides, and a few frames of each clip.
#   blender -b art/station/teller.blend --python art/station/look_teller.py -- <out dir>
import bpy, math, sys, os
from mathutils import Vector

out = sys.argv[sys.argv.index("--") + 1]
scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE_NEXT"
scene.view_settings.view_transform = "Standard"
for ob in list(scene.objects):
    if ob.type == "LIGHT":
        ob.hide_render = True
if scene.world:
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (0.02, 0.02, 0.025, 1)
# (as the station draws it: the baked picture, unlit, back faces left out)
for name in ("Parlour", "Teller"):
    m = bpy.data.materials[name + ".001"] if name + ".001" in bpy.data.materials else bpy.data.materials[name]
    t = next(n for n in m.node_tree.nodes if n.type == "TEX_IMAGE" and n.image.name.endswith("Light"))
    o = next(n for n in m.node_tree.nodes if n.type == "OUTPUT_MATERIAL")
    e = m.node_tree.nodes.new("ShaderNodeEmission")
    m.node_tree.links.new(t.outputs[0], e.inputs[0])
    m.node_tree.links.new(e.outputs[0], o.inputs[0])
    m.use_backface_culling = True
eye = bpy.data.materials["Eye"]
o = next(n for n in eye.node_tree.nodes if n.type == "OUTPUT_MATERIAL")
e = eye.node_tree.nodes.new("ShaderNodeEmission")
e.inputs[0].default_value = (0.6, 0.93, 1, 1)
eye.node_tree.links.new(e.outputs[0], o.inputs[0])
cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
cam.data.clip_start = 0.01
scene.collection.objects.link(cam)
scene.camera = cam
rig, room = bpy.data.objects["Rig"], bpy.data.objects["Parlour"]

def shot(name, at, to, w=900, h=900, lens=50):
    cam.location = at
    cam.rotation_euler = (Vector(to) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = lens
    scene.render.resolution_x, scene.render.resolution_y = w, h
    scene.render.filepath = os.path.join(out, name + ".png")
    bpy.ops.render.render(write_still=True)

def play(clip, frame):
    rig.animation_data.action = bpy.data.actions[clip]
    scene.frame_set(frame)

play("Idle", 0)
shot("front", (0, -0.75, 0.36), (0, 0.15, 0.27))
shot("left", (-0.25, -0.35, 0.40), (0, 0.18, 0.27))
shot("right", (0.25, -0.35, 0.40), (0, 0.18, 0.27))
shot("face", (0, -0.1, 0.33), (0, 0.25, 0.34))
shot("hands", (0.05, -0.12, 0.36), (0.05, 0.12, 0.17))
room.hide_render = True
for name, at in {"her_front": (0, -0.5, 0.3), "her_back": (0, 1.1, 0.3), "her_side": (0.8, 0.25, 0.3), "her_top": (0, 0.2, 1.1)}.items():
    shot(name, at, (0, 0.21, 0.26) if name != "her_top" else (0, 0.21, 0.26), 700, 700)
room.hide_render = False
for clip, frames in {"Sleep": (0, 48), "Wake": (10, 20, 42), "Idle": (56, 72), "Charge": (16, 34, 48, 60, 72), "Release": (4, 15), "Tell": (24,)}.items():
    for f in frames:
        play(clip, f)
        shot(f"clip_{clip}_{f}", (0, -0.42, 0.40), (0, 0.18, 0.26), 520, 520)
