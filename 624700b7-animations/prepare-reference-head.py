import math
from pathlib import Path
import sys

import bpy

source, destination = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(Path(source).resolve()))
portrait = next(obj for obj in bpy.context.scene.objects if obj.type == "MESH")
materials = [mat.name for mat in portrait.data.materials]
bpy.context.view_layer.objects.active = portrait
portrait.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.separate(type="MATERIAL")
bpy.ops.object.mode_set(mode="OBJECT")

# Keep the original UVs and texture layers. Fine tubular strands consume
# most of the donor polygons, so the core hair silhouette gets priority.
parts = [
    ("Head", 24100, None),
    ("Anatomical pinna", 2050, None),
    ("Anatomical pinna.001", 2050, None),
    ("Swept hair", 8500, None),
    ("Tapered locks and flyaways", 2400, "static"),
    ("Tied hair", 4350, "hide"),
    ("Ponytail tie", 450, "hide"),
]
for obj in list(bpy.context.scene.objects):
    if obj.type != "MESH":
        continue
    used = {p.material_index for p in obj.data.polygons}
    material = obj.data.materials[next(iter(used))].name
    index = materials.index(material)
    if index >= len(parts):
        bpy.data.objects.remove(obj, do_unlink=True)
        continue
    name, budget, hair_mode = parts[index]
    obj.name = name
    bpy.context.view_layer.objects.active = obj
    obj.data.calc_loop_triangles()
    modifier = obj.modifiers.new("Portrait polygon budget", "DECIMATE")
    modifier.ratio = min(1, budget / len(obj.data.loop_triangles))
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    # Keep the crown at the existing height and sink the lower neck into
    # the matching collar volume, leaving the chin and jaw unscaled.
    for vertex in obj.data.vertices:
        x, y, z = vertex.co
        if index == 0 and z < .090:
            vertical = min(1, max(0, (.090 - z) / .060))
            vertical = vertical * vertical * (3 - 2 * vertical)
            # Only tuck the exposed neck into the body. The forward part
            # of the chin and jaw keeps the donor's silhouette.
            rear = min(1, max(0, (y + .061) / .024))
            tuck = vertical * rear
            x *= 1 - .28 * tuck
            y = .013 + (y - .013) * (1 - .34 * tuck)
        vertex.co = (x, y, z + 1.480)
    if index == 0:
        basis = obj.shape_key_add(name="Basis", from_mix=False)
        for name in ("BlinkLeft", "BlinkRight", "JawOpen", "Smile"):
            shape = obj.shape_key_add(name=name, from_mix=False)
            shape.relative_key = basis
            shape.value = 0
            for base, target in zip(obj.data.vertices, shape.data):
                x, y, z = base.co
                target.co = (x, y, z)
                front = min(1, max(0, (-y - .022) / .036))
                if name.startswith("Blink"):
                    sign = 1 if name == "BlinkLeft" else -1
                    side = x * sign
                    height = 1.635
                    mask = math.exp(-((side - .037) / .017) ** 4 - ((z - height) / .011) ** 4) * front
                    target.co.z += (height - z) * .83 * mask
                else:
                    mask = front * math.exp(-((z - 1.559) / .024) ** 2)
                    if z >= 1.585:
                        continue
                    if name == "Smile":
                        corner = math.exp(-((abs(x) - .023) / .010) ** 2) * mask
                        target.co.x += math.copysign(.0025 * corner, x)
                        target.co.z += .0045 * corner
                    else:
                        lower = min(1, max(0, (1.566 - z) / .014))
                        target.co.z -= .011 * mask * lower * math.exp(-(x / .044) ** 2)
    elif hair_mode:
        basis = obj.shape_key_add(name="Basis", from_mix=False)
        shape = obj.shape_key_add(name="SwimUpdo", from_mix=False)
        shape.relative_key = basis
        if hair_mode == "hide":
            for target in shape.data:
                target.co = (-.003, .078, 1.624)

bpy.ops.export_scene.gltf(filepath=str(Path(destination).resolve()), export_format="GLB",
                          export_morph=True, export_morph_normal=True)
