import math
from pathlib import Path
import sys

import bpy
from mathutils import Vector


source, output, *options = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(Path(source).resolve()))
for obj in bpy.data.objects:
    obj.animation_data_clear()
if "reference" in options:
    for obj in bpy.context.scene.objects:
        if obj.parent is None:
            obj.location.z += 1.480
    head = None
else:
    head = bpy.data.objects["Head"]
    assert len(head.data.shape_keys.key_blocks) == 5

scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = 12
scene.cycles.use_denoising = True
scene.render.resolution_x = 620
scene.render.resolution_y = 620
scene.world = bpy.data.worlds.new("Portrait studio")
scene.world.use_nodes = True
scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (.18, .18, .18, 1)
scene.view_settings.view_transform = "AgX"
target = Vector((0, .012, 1.633))


def aim(obj):
    obj.rotation_euler = (target - obj.location).to_track_quat("-Z", "Y").to_euler()


for name, location, power, size in (
    ("Key", (-.6, -1.1, 2.1), 78, 1.1),
    ("Fill", (.8, -.55, 1.72), 42, 1.0),
    ("Rim", (-.7, .48, 2), 36, .65),
):
    light = bpy.data.lights.new(name, "AREA")
    light.energy = power
    light.size = size
    obj = bpy.data.objects.new(name, light)
    scene.collection.objects.link(obj)
    obj.location = location
    aim(obj)

camera = bpy.data.cameras.new("Portrait")
camera.type = "ORTHO"
camera.ortho_scale = .33
obj = bpy.data.objects.new("Portrait", camera)
scene.collection.objects.link(obj)
scene.camera = obj
for label, degrees in (("Front", 0), ("Three-quarter", 45), ("Side", 90)):
    if "smile-only" in options or "expressions-only" in options:
        break
    angle = math.radians(degrees)
    obj.location = target + Vector((math.sin(angle), -math.cos(angle), 0))
    aim(obj)
    scene.render.filepath = str(Path(output).resolve() / f"Portrait-{label}.png")
    bpy.ops.render.render(write_still=True)

if any(mode in options for mode in ("expressions", "expressions-only", "smile-only")):
    obj.location = target + Vector((0, -1, 0))
    aim(obj)
    for shape in list(head.data.shape_keys.key_blocks)[1:]:
        if "smile-only" in options and shape.name != "Smile":
            continue
        shape.value = 1
        scene.render.filepath = str(Path(output).resolve() / f"Portrait-{shape.name}.png")
        bpy.ops.render.render(write_still=True)
        shape.value = 0
