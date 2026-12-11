from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree


before, after, folder, *options = sys.argv[sys.argv.index("--") + 1:]
output = Path(folder).resolve()
output.mkdir(parents=True, exist_ok=True)


def evaluate(source, label):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(Path(source).resolve()))
    scene = bpy.context.scene
    rig = next(obj for obj in scene.objects if obj.type == "ARMATURE")
    body = max((obj for obj in scene.objects if obj.type == "MESH"),
               key=lambda obj: len(obj.data.vertices))
    actions = {track.name: track.strips[0] for track in rig.animation_data.nla_tracks if len(track.strips)}
    for track in rig.animation_data.nla_tracks:
        track.mute = True
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 3
    scene.render.resolution_x = scene.render.resolution_y = 380
    scene.render.resolution_percentage = 100
    scene.world = bpy.data.worlds.new("Gait studio")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (.23, .28, .34, 1)
    camera = bpy.data.objects.new("Gait camera", bpy.data.cameras.new("Gait camera"))
    camera.data.type = "ORTHO"
    centered = "centered" in options
    close_walk = "close-walk" in options
    camera.data.ortho_scale = 1.90 if centered else .74
    scene.collection.objects.link(camera)
    scene.camera = camera

    rest = np.empty(len(body.data.vertices) * 3, dtype=np.float32)
    body.data.vertices.foreach_get("co", rest)
    rest = rest.reshape((-1, 3))
    chest = (np.abs(rest[:, 0]) < .155) & (rest[:, 2] > 1.27) & (rest[:, 2] < 1.42)

    def region(mask):
        faces = [tuple(face.vertices) for face in body.data.polygons
                 if all(mask[i] for i in face.vertices)]
        vertices = sorted({i for face in faces for i in face})
        remap = {i: j for j, i in enumerate(vertices)}
        return vertices, [tuple(remap[i] for i in face) for face in faces]

    trunk_mask = (np.abs(rest[:, 0]) < .165) & (rest[:, 2] > .94) & (rest[:, 2] < 1.54)
    if close_walk:
        trunk_mask |= (np.abs(rest[:, 0]) < .188) & (rest[:, 2] > .70) & (rest[:, 2] < .99)
    torso = region(trunk_mask)
    arms = [region((rest[:, 0] * side > .25) & (rest[:, 2] > 1.27)) for side in (-1, 1)]

    clips = ("Walk", "Walk in place") if close_walk else ("Idle", "Walk", "Walk in place", "Run in place")
    for clip in clips:
        strip = actions[clip]
        rig.animation_data.action = strip.action
        rig.animation_data.action_slot = strip.action_slot
        start, end = strip.action.frame_range
        samples, contacts = [], 0
        stance, wrist, lateral_width = [], [], []
        count = 61 if close_walk else 17
        for fraction in np.linspace(0, 1, count):
            frame = start + (end - start) * float(fraction)
            scene.frame_set(int(frame), subframe=frame % 1)
            mesh = body.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
            coords = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
            mesh.vertices.foreach_get("co", coords)
            coords = coords.reshape((-1, 3))
            bones = rig.pose.bones
            arm_l, arm_r = [bones[f"mixamorig:{side}Arm"].head for side in ("Left", "Right")]
            spine = bones["mixamorig:Spine2"]
            delta = (spine.matrix @ spine.bone.matrix_local.inverted()).to_quaternion()
            lateral = np.array(delta @ Vector((1, 0, 0)))
            lateral_width.append(sum(abs(np.dot(bones[f"mixamorig:{side}Hand"].head - spine.head, lateral))
                                     for side in ("Left", "Right")))
            samples.append(((arm_l - arm_r).length, np.ptp(coords[chest] @ lateral)))
            ankles = [bones[f"mixamorig:{side}Foot"].head.x for side in ("Left", "Right")]
            knees = [bones[f"mixamorig:{side}Leg"].head.x for side in ("Left", "Right")]
            stance.append((abs(ankles[0] - ankles[1]), abs(knees[0] - knees[1])))
            for side in ("Left", "Right"):
                hand = bones[f"mixamorig:{side}Hand"]
                forearm = bones[f"mixamorig:{side}ForeArm"]
                palm = hand.matrix.to_quaternion() @ Vector((0, 1, 0))
                fore = (hand.head - forearm.head).normalized()
                wrist.append(abs(np.dot(palm - fore, lateral)))

            def tree(group):
                vertices, faces = group
                return BVHTree.FromPolygons(coords[vertices].tolist(), faces, all_triangles=True)

            trunk = tree(torso)
            contacts += any(trunk.overlap(tree(arm)) for arm in arms)
        ranges = np.asarray(samples) * 100
        print(f"{label} {clip}: shoulder {ranges[:, 0].min():.1f}–{ranges[:, 0].max():.1f} cm, "
              f"chest {ranges[:, 1].min():.1f}–{ranges[:, 1].max():.1f} cm, "
              f"arm contact {contacts}/{count} samples", flush=True)
        if close_walk:
            print(f"{label} {clip}: combined lateral wrist distance "
                  f"{min(lateral_width)*100:.1f}–{max(lateral_width)*100:.1f} cm", flush=True)
        if centered:
            widths = np.asarray(stance) * 100
            print(f"{label} {clip}: ankles {widths[:,0].min():.1f}–{widths[:,0].max():.1f} cm, "
                  f"knees {widths[:,1].min():.1f}–{widths[:,1].max():.1f} cm, "
                  f"peak lateral wrist deviation {max(wrist):.3f}", flush=True)

        if clip == "Walk in place":
            continue
        frame = start + (end - start) * .24
        scene.frame_set(int(frame), subframe=frame % 1)
        target = rig.matrix_world @ rig.pose.bones["mixamorig:Spine2"].head
        target.z = .89 if centered else target.z - .07
        views = [("Front", (.08, -2.2, .05))]
        if close_walk:
            views.append(("Side", (2.2, -.08, .05)))
        for view, offset in views:
            camera.location = target + Vector(offset)
            camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
            filename = f"Close-walk-{view}-{label}" if close_walk else f"Gait-width-{clip.replace(' ', '-')}-{label}"
            scene.render.filepath = str(output / f"{filename}.png")
            bpy.ops.render.render(write_still=True)


if "after-only" not in options:
    evaluate(before, "Before")
evaluate(after, "After")
