import math
from pathlib import Path
import sys

import bpy
from mathutils import Vector


folder, *names = sys.argv[sys.argv.index("--") + 1:]
directory = Path(folder).resolve()
thumbnail_directory = None
if "--wardrobe" in names:
    index = names.index("--wardrobe")
    thumbnail_directory = Path(names[index + 1]).resolve()
    thumbnail_directory.mkdir(parents=True, exist_ok=True)
    del names[index:index + 2]
for name in names or ("pistol", "rifle", "mp5", "mk4", "sniper"):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(directory / f"{name}.glb"))
    model = next(obj for obj in bpy.context.scene.objects if obj.type == "MESH")
    bpy.context.view_layer.update()
    matrix = model.matrix_world.copy()
    model.rotation_euler.x += math.pi / 2
    bpy.context.view_layer.update()
    original_corners = [matrix @ Vector(point) for point in model.bound_box]
    corners = [model.matrix_world @ Vector(point) for point in model.bound_box]
    def height(points):
        return max(point.z for point in points) - min(point.z for point in points)
    if height(original_corners) < height(corners):
        model.matrix_world = matrix
        bpy.context.view_layer.update()
        corners = original_corners
    target = sum(corners, Vector()) / len(corners)
    extent = max((point - target).length for point in corners)
    spans = [max(p[i] for p in corners) - min(p[i] for p in corners) for i in range(3)]
    vertical = spans[2] > spans[1]
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 12
    scene.cycles.use_denoising = True
    scene.world = bpy.data.worlds.new("Equipment studio")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (.15, .17, .20, 1)
    for label, offset, power, width in (
        ("Key", (2.4, -1.5, 2.4), 260, 2.4),
        ("Fill", (1.7, 2.5, .9), 100, 2.5),
        ("Rim", (-1.5, 1.2, 2.4), 190, 1.5),
    ):
        light = bpy.data.lights.new(label, "AREA")
        light.energy = power * extent ** 2
        light.size = width * extent
        source = bpy.data.objects.new(label, light)
        scene.collection.objects.link(source)
        source.location = target + Vector(offset) * extent
        source.rotation_euler = (target - source.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.resolution_x = 720
    scene.render.resolution_y = 480
    scene.render.resolution_percentage = 100
    camera = bpy.data.cameras.new("Equipment camera")
    camera.type = "ORTHO"
    camera.ortho_scale = extent * 3.25
    obj = bpy.data.objects.new("Equipment camera", camera)
    scene.collection.objects.link(obj)
    scene.camera = obj

    front = Vector((0, 0, 1)) if vertical else Vector((0, -1, 0))
    for label, direction in (
        ("side", Vector((1, 0, 0))),
        ("front", front),
        ("three-quarter", Vector((1, -.63, .63))),
    ):
        obj.location = target + direction
        obj.rotation_euler = (-direction).to_track_quat("-Z", "Y").to_euler()
        if vertical and label != "front":
            obj.rotation_euler.rotate_axis("Z", math.pi / 2)
        scene.render.filepath = str(directory / f"{name}-{label}.png")
        bpy.ops.render.render(write_still=True)
    if thumbnail_directory:
        scene.render.film_transparent = True
        scene.render.image_settings.color_mode = "RGBA"
        scene.render.resolution_x = scene.render.resolution_y = 192
        camera.ortho_scale = extent * 2.65
        scene.render.filepath = str(thumbnail_directory / f"{name}.png")
        bpy.ops.render.render(write_still=True)
