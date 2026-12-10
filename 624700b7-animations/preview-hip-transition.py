from pathlib import Path
import sys

import bpy
from mathutils import Vector


before, after, folder, *options = sys.argv[sys.argv.index("--") + 1:]
polish = "body-polish" in options
output = Path(folder).resolve()
output.mkdir(parents=True, exist_ok=True)
cases = [
    ("Idle-front", "Idle", .22, (.18, -1, .06)),
    ("Walk-side", "Walk", .29, (1, -.11, .07)),
    ("Kneeling-side", "Pistol-Kneeling-Hold", .4, (1, -.26, .09)),
    ("Idle-back", "Idle", .22, (.28, 1, .12)),
    ("Run", "Run in place", .28, (1, -.18, .07)),
    ("Swim", "Swim breaststroke", .50, (1, -.16, .10)),
]
if polish:
    cases = [
        ("Idle-side", "Idle", .22, (1, -.15, .05)),
        ("Idle-back", "Idle", .22, (.10, 1, .10)),
        ("Kneeling", "Pistol-Kneeling-Hold", .40, (1, -.26, .09)),
        ("Swim", "Swim breaststroke", .50, (.8, -.25, .45)),
        ("Prone", "Pistol-Prone-Hold", .44, (1, -.18, .32)),
    ]

for version, source in (("Before", before), ("After", after)):
    if version == "Before" and "after-only" in options:
        continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(Path(source).resolve()))
    rig = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
    body = max((o for o in bpy.context.scene.objects if o.type == "MESH"),
               key=lambda o: len(o.data.vertices))
    actions = {track.name: track.strips[0] for track in rig.animation_data.nla_tracks if len(track.strips)}
    for track in rig.animation_data.nla_tracks:
        track.mute = True
    morphs = []
    for obj in bpy.context.scene.objects:
        keys = obj.data.shape_keys if obj.type == "MESH" else None
        if not keys or not keys.animation_data:
            continue
        animation = keys.animation_data
        tracks = {track.name: track.strips[0] for track in animation.nla_tracks if len(track.strips)}
        for track in animation.nla_tracks:
            track.mute = True
        values = [key.value for key in keys.key_blocks]
        morphs.append((keys, tracks, values))
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "SINGLE"
    scene.display.shading.single_color = (.53, .56, .60)
    scene.display.shading.show_cavity = True
    scene.render.resolution_x = scene.render.resolution_y = 440
    scene.render.resolution_percentage = 100
    data = bpy.data.cameras.new("Hip transition")
    data.type = "ORTHO"
    data.ortho_scale = 1.84 if polish else .63
    camera = bpy.data.objects.new("Hip transition", data)
    scene.collection.objects.link(camera)
    scene.camera = camera
    for name, clip, fraction, offset in cases:
        if version == "Before" and (polish and name in ("Swim", "Prone", "Kneeling") or
                                    not polish and name in ("Run", "Swim")):
            continue
        strip = actions[clip]
        rig.animation_data.action = strip.action
        rig.animation_data.action_slot = strip.action_slot
        for keys, tracks, values in morphs:
            animation = keys.animation_data
            animation.action = None
            for key, value in zip(keys.key_blocks, values):
                key.value = value
            if clip in tracks:
                animation.action = tracks[clip].action
                animation.action_slot = tracks[clip].action_slot
        start, end = strip.action.frame_range
        frame = start + (end - start) * fraction
        scene.frame_set(int(frame), subframe=frame-int(frame))
        bones = rig.pose.bones
        pelvis = rig.matrix_world @ bones["mixamorig:Hips"].head
        left = rig.matrix_world @ bones["mixamorig:LeftUpLeg"].head
        right = rig.matrix_world @ bones["mixamorig:RightUpLeg"].head
        target = (pelvis + left + right) / 3 - Vector((0, 0, .092))
        if polish and name.startswith("Idle"):
            target.z = .89
        camera.location = target + Vector(offset)
        camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
        assert body.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.vertices
        prefix = "Body-polish" if polish else "Hip"
        scene.render.filepath = str(output / f"{prefix}-{name}-{version}.png")
        bpy.ops.render.render(write_still=True)
