import math
from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils import Vector


output = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
output.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)


def texture(name, pixels, data=False):
    image = bpy.data.images.new(name, width=1024, height=1024, alpha=False)
    if data:
        image.colorspace_settings.name = "Non-Color"
    image.pixels.foreach_set(np.asarray(pixels, dtype=np.float32).ravel())
    image.pack()
    return image


rng = np.random.default_rng(624700)
y, x = np.mgrid[:1024, :1024]
random = rng.random(x.shape)
weave = .47 + .20 * np.sin(x * math.tau / 8) * np.cos(y * math.tau / 8) + .18 * random
mesh_weave = .48 + .29 * np.sin(x * math.tau / 18) * np.sin(y * math.tau / 18) + .10 * random


def rgba(r, g, b):
    return np.stack((r, g, b, np.ones_like(r)), axis=-1)


def fabric(name, color, grain, roughness):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    shader = nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = roughness
    brightness = .85 + .17 * grain
    linear = [np.clip(channel * brightness, 0, 1) for channel in color]
    srgb = [np.where(channel <= .0031308, 12.92 * channel, 1.055 * channel ** (1 / 2.4) - .055) for channel in linear]
    dx = (np.roll(grain, 1, 1) - np.roll(grain, -1, 1)) * .6
    dy = (np.roll(grain, 1, 0) - np.roll(grain, -1, 0)) * .6
    length = np.sqrt(dx ** 2 + dy ** 2 + 1)
    maps = {
        "Color": (texture(name + " Color", rgba(*srgb)), "Base Color"),
        "Roughness": (texture(name + " Roughness", rgba(*([roughness - .05 + .09 * grain] * 3)), True), "Roughness"),
        "Normal": (texture(name + " Normal", rgba(.5 + .5 * dx / length, .5 + .5 * dy / length, .5 + .5 / length), True), "Normal"),
    }
    for label, (image, socket) in maps.items():
        node = nodes.new("ShaderNodeTexImage")
        node.image = image
        if label == "Normal":
            normal = nodes.new("ShaderNodeNormalMap")
            normal.inputs["Strength"].default_value = .32
            mat.node_tree.links.new(node.outputs["Color"], normal.inputs["Color"])
            mat.node_tree.links.new(normal.outputs["Normal"], shader.inputs[socket])
        else:
            mat.node_tree.links.new(node.outputs["Color"], shader.inputs[socket])
    return mat


def solid(name, color, roughness):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = roughness
    return mat


shell = fabric("Olive ripstop nylon", (.145, .192, .071), weave, .79)
padding = fabric("Charcoal spacer mesh", (.027, .031, .033), mesh_weave, .94)
webbing = solid("Slate webbing", (.043, .053, .044), .91)
zipper = solid("Dark zipper and molded hardware", (.039, .046, .043), .51)
orange = solid("Burnt orange pulls", (.55, .125, .033), .66)
seam = solid("Olive seam binding", (.087, .114, .048), .86)


def build_mesh(name, verts, faces, uv, material):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(material)
    layer = mesh.uv_layers.new()
    for polygon in mesh.polygons:
        polygon.use_smooth = len(polygon.vertices) == 4
        for loop in polygon.loop_indices:
            layer.data[loop].uv = uv[mesh.loops[loop].vertex_index]
    return obj


def loft(name, sections, material, sides=40):
    verts, uvs = [], []
    for row, (height, center, width, depth) in enumerate(sections):
        for i in range(sides + 1):
            angle = i * math.tau / sides
            c, s = math.cos(angle), math.sin(angle)
            verts.append((width * math.copysign(abs(c) ** .58, c),
                          center + depth * math.copysign(abs(s) ** .58, s), height))
            uvs.append((i / sides, row / (len(sections) - 1)))
    stride = sides + 1
    faces = [tuple(reversed(range(sides)))]
    for row in range(len(sections) - 1):
        for i in range(sides):
            start = row * stride + i
            faces.append((start, start + 1, start + stride + 1, start + stride))
    faces.append(tuple((len(sections) - 1) * stride + i for i in range(sides)))
    return build_mesh(name, verts, faces, uvs, material)


def cord(name, points, radius, material):
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 12
    curve.bevel_depth = radius
    curve.bevel_resolution = 2
    curve.use_fill_caps = True
    spline = curve.splines.new("BEZIER")
    spline.bezier_points.add(len(points) - 1)
    for point, coordinate in zip(spline.bezier_points, points):
        point.co = coordinate
        point.handle_left_type = point.handle_right_type = "AUTO"
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    curve.materials.append(material)
    return obj


def rounded(name, location, dimensions, radius, material):
    bpy.ops.mesh.primitive_cube_add(size=1, location=location)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = dimensions
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bevel = obj.modifiers.new("Rounded edges", "BEVEL")
    bevel.width = radius
    bevel.segments = 3
    obj.data.materials.append(material)
    return obj


loft("Main compartment", [
    (-.215, .017, .070, .037), (-.205, .020, .100, .056),
    (-.167, .025, .119, .070), (-.080, .027, .127, .077),
    (.028, .026, .119, .072), (.091, .016, .101, .058),
    (.120, .010, .081, .040), (.128, .008, .058, .025),
], shell)
loft("Raised front stash pocket", [
    (-.173, .092, .065, .019), (-.163, .093, .092, .028),
    (-.117, .097, .099, .033), (-.040, .097, .092, .034),
    (-.013, .095, .075, .027), (-.003, .092, .048, .018),
], shell)
rounded("Reinforced base", (0, .027, -.199), (.205, .104, .027), .013, padding)
cord("Main zipper", [(-.111, .066, -.052), (-.098, .071, .045), (-.072, .065, .096),
                     (0, .058, .115), (.072, .065, .096), (.098, .071, .045), (.111, .066, -.052)], .0036, zipper)
cord("Stash pocket zipper", [(-.082, .113, -.037), (-.043, .129, -.018), (0, .132, -.015),
                             (.043, .129, -.018), (.082, .113, -.037)], .0030, zipper)
cord("Top grab handle", [(-.047, -.012, .106), (-.033, -.014, .151), (0, -.011, .159),
                         (.033, -.014, .151), (.047, -.012, .106)], .006, webbing)
for sign in (-1, 1):
    rounded("Spacer back pad", (sign * .054, -.044, -.043), (.057, .023, .240), .010, padding)
    pocket = rounded("Elastic side pocket", (sign * .107, .023, -.128), (.048, .108, .125), .020, padding)
    cord("Elastic opening", [(sign * .105, -.029, -.080), (sign * .127, .011, -.073),
                             (sign * .126, .054, -.074), (sign * .104, .071, -.085)], .0037, seam)
    cord("Side compression webbing", [(sign * .110, -.027, -.028), (sign * .123, .025, -.032),
                                      (sign * .102, .080, -.046)], .005, webbing)
    rounded("Compression buckle", (sign * .123, .029, -.033), (.016, .025, .016), .003, zipper)
    cord("Padded shoulder strap", [(sign * .063, -.035, .092), (sign * .078, -.075, .121),
                                   (sign * .106, -.130, .145), (sign * .125, -.182, .126),
                                   (sign * .126, -.212, .078), (sign * .121, -.218, .010),
                                   (sign * .115, -.201, -.046)], .016, padding)
    cord("Shoulder adjustment webbing", [(sign * .115, -.201, -.041), (sign * .114, -.182, -.105),
                                         (sign * .116, -.120, -.158), (sign * .106, -.033, -.175)], .007, webbing)
    rounded("Strap adjuster", (sign * .114, -.187, -.087), (.024, .014, .025), .003, zipper)
    cord("Panel binding", [(sign * .095, .063, -.192), (sign * .119, .071, -.136),
                           (sign * .121, .071, -.079), (sign * .106, .069, .014)], .0024, seam)

for x, y, z in [(.082, .113, -.037), (.111, .066, -.052)]:
    rounded("Zipper slider", (x, y, z), (.012, .008, .009), .002, zipper)
    cord("Contrast pull loop", [(x, y + .003, z), (x + .008, y + .016, z - .012),
                               (x + .004, y + .017, z - .024), (x - .003, y + .006, z - .010)], .0022, orange)

rounded("Woven patch", (0, .131, -.065), (.046, .004, .021), .003, webbing)
for x in (-.010, 0, .010):
    rounded("Reflective stitch tab", (x, .134, -.064), (.003, .0018, .010), .0007, orange)

bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.convert(target="MESH")
bpy.ops.export_scene.gltf(filepath=str(output / "field-pack.glb"), export_format="GLB")

scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = 14
scene.cycles.use_denoising = True
scene.render.resolution_x = 680
scene.render.resolution_y = 680
scene.world = bpy.data.worlds.new("Pack studio")
scene.world.use_nodes = True
scene.world.node_tree.nodes["Background"].inputs[0].default_value = (.13, .15, .17, 1)
scene.world.node_tree.nodes["Background"].inputs[1].default_value = .6
target = Vector((0, -.034, -.020))
for name, location, power, size in [
    ("Key", (.64, .58, .69), 43, .65), ("Fill", (-.46, -.55, .28), 31, .58),
    ("Rim", (-.55, .21, .51), 29, .45),
]:
    data = bpy.data.lights.new(name, "AREA")
    data.energy, data.size = power, size
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = (target - obj.location).to_track_quat("-Z", "Y").to_euler()
data = bpy.data.cameras.new("Pack camera")
data.type, data.ortho_scale = "ORTHO", .50
camera = bpy.data.objects.new("Pack camera", data)
scene.collection.objects.link(camera)
scene.camera = camera
for name, direction in [("front", (0, -1, .12)), ("side", (1, 0, .06)), ("rear-three-quarter", (.68, 1, .28))]:
    camera.location = target + Vector(direction)
    camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = str(output / f"field-pack-{name}.png")
    bpy.ops.render.render(write_still=True)
