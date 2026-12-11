import json
import math
from pathlib import Path
import struct
import sys

import bpy
from mathutils import Quaternion, Vector
from mathutils.bvhtree import BVHTree


source, destination, *options = sys.argv[sys.argv.index("--") + 1:]
polish = "body-polish" in options
close_walk = "close-walk" in options
with open(source, "rb") as stream:
    header = stream.read(20)
    gltf = json.loads(stream.read(struct.unpack_from("<I", header, 12)[0]))
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(Path(source).resolve()))
scene = bpy.context.scene
rig = next(obj for obj in scene.objects if obj.type == "ARMATURE")
body = max((obj for obj in scene.objects if obj.type == "MESH"), key=lambda obj: len(obj.data.vertices))
actions = {track.name: track.strips[0] for track in rig.animation_data.nla_tracks if len(track.strips)}
for track in rig.animation_data.nla_tracks:
    track.mute = True
nodes = {node["name"]: i for i, node in enumerate(gltf["nodes"])}
parents = {child: i for i, node in enumerate(gltf["nodes"]) for child in node.get("children", [])}
convert = Quaternion((1, 0, 0), -math.pi / 2)
rest = {}


def bone(name):
    return rig.pose.bones["mixamorig:" + name]


def rest_world(index):
    if index not in rest:
        x, y, z, w = gltf["nodes"][index].get("rotation", [0, 0, 0, 1])
        parent = rest_world(parents[index]) if index in parents else Quaternion()
        rest[index] = parent @ Quaternion((w, x, y, z))
    return rest[index]


def gltf_world(index):
    joint = rig.pose.bones.get(gltf["nodes"][index]["name"])
    if joint is None:
        return rest_world(index)
    delta = (joint.matrix @ joint.bone.matrix_local.inverted()).to_quaternion()
    return convert @ delta @ convert.inverted() @ rest_world(index)


def rotation(name):
    index = nodes["mixamorig:" + name]
    value = gltf_world(parents[index]).inverted() @ gltf_world(index)
    value.normalize()
    return [value.x, value.y, value.z, value.w]


def set_world(joint, orientation):
    frame = (joint.parent.matrix @ joint.parent.bone.matrix_local.inverted() @ joint.bone.matrix_local).to_quaternion()
    joint.rotation_mode = "QUATERNION"
    joint.rotation_quaternion = frame.inverted() @ orientation
    bpy.context.view_layer.update()


def aim(joint, direction):
    old = joint.matrix.to_quaternion()
    turn = (old @ Vector((0, 1, 0))).rotation_difference(direction.normalized())
    set_world(joint, turn @ old)


def seek(frame):
    scene.frame_set(int(frame), subframe=frame % 1)


def use_clip(name):
    strip = actions[name]
    rig.animation_data.action = strip.action
    rig.animation_data.action_slot = strip.action_slot
    return strip.action.frame_range


def region(mask):
    faces = [tuple(p.vertices) for p in body.data.polygons if all(mask[i] for i in p.vertices)]
    vertices = sorted({i for face in faces for i in face})
    local = {index: i for i, index in enumerate(vertices)}
    return vertices, [tuple(local[i] for i in face) for face in faces]


rest_vertices = body.data.vertices
torso = region([
    (abs(v.co.x) < .165 and .94 < v.co.z < 1.54)
    or (close_walk and abs(v.co.x) < .188 and .70 < v.co.z < .99)
    for v in rest_vertices
])
sides = (("Left", 1), ("Right", -1))
arms = {side: region([sign * v.co.x > .25 and v.co.z > 1.27 for v in rest_vertices])
        for side, sign in sides}


def collisions():
    vertices = body.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.vertices

    def tree(group):
        ids, faces = group
        return BVHTree.FromPolygons([vertices[i].co for i in ids], faces, all_triangles=True)

    trunk = tree(torso)
    return {side for side, group in arms.items() if trunk.overlap(tree(group))}


def solve_run_leg(side, lateral, origin):
    hip, shin, foot = (bone(side + name) for name in ("UpLeg", "Leg", "Foot"))
    previous_rotation = foot.matrix.to_quaternion()
    target = foot.head.copy()
    target.x = origin + lateral
    direction = (target - hip.head).normalized()
    a, b = hip.bone.length, shin.bone.length
    distance = max(abs(a - b) + .0002, min((target - hip.head).length, a + b - .0002))
    along = (a * a - b * b + distance * distance) / (2 * distance)
    pole = Vector((0, -1, 0))
    pole = (pole - direction * pole.dot(direction)).normalized()
    knee = hip.head + direction * along + pole * math.sqrt(max(0, a * a - along * along))
    aim(hip, knee - hip.head)
    aim(shin, hip.head + direction * distance - shin.head)
    set_world(foot, previous_rotation)


start, end = use_clip("Idle")
seek((start + end) / 2)
lanes = {side: bone(side + "Foot").head.x - bone("Hips").head.x for side, _ in sides}
result = {}
clips = ("Walk", "Walk in place") if close_walk else ("Walk", "Walk in place", "Run in place")
idle_lateral = {side: abs(bone(side + "Hand").head.x - bone("Spine2").head.x) for side, _ in sides}


def fit_walk_arm(side, sign, amount):
    upper, forearm, hand = (bone(side + name) for name in ("Arm", "ForeArm", "Hand"))
    chest = bone("Spine2")
    chest_delta = (chest.matrix @ chest.bone.matrix_local.inverted()).to_quaternion()
    lateral = chest_delta @ Vector((1, 0, 0))
    shoulder = upper.head.copy()
    elbow = forearm.head.copy()
    wrist = hand.head.copy()
    wrist_orientation = hand.matrix.to_quaternion()
    width = sign * (wrist - chest.head).dot(lateral)
    shift = min(.078, max(0, width - idle_lateral[side] - .004)) * amount
    if shift < 1e-6:
        return
    target = wrist - lateral * (sign * shift)
    axis = target - shoulder
    a, b = (elbow - shoulder).length, (wrist - elbow).length
    distance = max(abs(a - b) + .0002, min(axis.length, a + b - .0002))
    axis.normalize()
    offset = (a * a - b * b + distance * distance) / (2 * distance)
    pole = elbow - shoulder
    pole -= axis * pole.dot(axis)
    sideways = lateral - axis * lateral.dot(axis)
    if sideways.length > 1e-5:
        sideways.normalize()
        pole -= sideways * (.68 * amount * pole.dot(sideways))
    if pole.length < 1e-5:
        pole = chest_delta @ Vector((0, -1, 0))
        pole -= axis * pole.dot(axis)
    pole.normalize()
    next_elbow = shoulder + axis * offset + pole * math.sqrt(max(0, a * a - offset * offset))
    aim(upper, next_elbow - shoulder)
    aim(forearm, shoulder + axis * distance - forearm.head)
    old_fore = (wrist - elbow).normalized()
    new_fore = (hand.head - forearm.head).normalized()
    set_world(hand, old_fore.rotation_difference(new_fore) @ wrist_orientation)


def close_walk_tracks(start, end, fractions):
    fits = []
    for fraction in fractions:
        frame = start + (end - start) * fraction
        amounts = {side: 1.0 for side, _ in sides}
        for attempt in range(9):
            seek(frame)
            for side, sign in sides:
                fit_walk_arm(side, sign, amounts[side])
            hits = collisions()
            if not hits:
                break
            for side in hits:
                amounts[side] = max(0, amounts[side] - .125)
        fits.append(amounts)
    channels = {side + key: [] for side, _ in sides for key in ("Arm", "ForeArm", "Hand")}
    loop = len(fractions) - 1
    for i, fraction in enumerate(fractions):
        seek(start + (end - start) * fraction)
        for side, sign in sides:
            safe = min(1, *(fits[(i + delta) % loop][side] + penalty
                           for delta, penalty in [(-2, .28), (-1, .11), (0, 0), (1, .11), (2, .28)]))
            fit_walk_arm(side, sign, safe * .88)
        for name, rows in channels.items():
            value = rotation(name)
            if rows and sum(a * b for a, b in zip(value, rows[-1])) < 0:
                value = [-entry for entry in value]
            rows.append(value)
    return channels

for name in clips:
    running = name == "Run in place"
    start, end = use_clip(name)
    clip = next(clip for clip in gltf["animations"] if clip["name"] == name)
    inputs = [gltf["accessors"][sampler["input"]] for sampler in clip["samplers"]]
    t0 = min(entry["min"][0] for entry in inputs)
    t1 = max(entry["max"][0] for entry in inputs)
    count = round((t1 - t0) * (60 if close_walk else 36)) + 1
    fractions = [i / (count - 1) for i in range(count)]
    if close_walk:
        channels = close_walk_tracks(start, end, fractions)
        result[name] = {"times": [t0 + (t1 - t0) * fraction for fraction in fractions], "tracks": channels}
        print(name, "close wrist swing", count, "samples", flush=True)
        continue
    maximum = math.radians((1.5 if running else 5) if polish else 9 if running else 11)
    limit = maximum + math.radians(4) if polish else maximum
    attempts = 9 if polish else 5
    frames = []

    for fraction in fractions:
        seek(start + (end - start) * fraction)
        chest = bone("Spine2")
        forward = (chest.matrix @ chest.bone.matrix_local.inverted()).to_quaternion() @ Vector((0, -1, 0))
        original = {side: bone(side + "Arm").matrix.to_quaternion() for side, _ in sides}
        clearance = {side: 0.0 for side, _ in sides}
        for step in range(attempts):
            for side, sign in sides:
                inward = -sign * (maximum - clearance[side])
                set_world(bone(side + "Arm"), Quaternion(forward, inward) @ original[side])
            hits = collisions()
            if not hits:
                break
            for side in hits:
                clearance[side] = min(limit, clearance[side] + limit / (attempts - 1))
        frames.append(clearance)

    keys = ("Arm", "Hand", "UpLeg", "Leg", "Foot") if running and not polish else ("Arm", "Hand")
    channels = {side + key: [] for side, _ in sides for key in keys}
    for i, fraction in enumerate(fractions):
        seek(start + (end - start) * fraction)
        chest = bone("Spine2")
        chest_orientation = (chest.matrix @ chest.bone.matrix_local.inverted()).to_quaternion()
        forward = chest_orientation @ Vector((0, -1, 0))
        lateral = chest_orientation @ Vector((1, 0, 0))
        for side, sign in sides:
            # Widen only as much as the sampled surface requires. Adjacent
            # frames provide a soft lead-in so the shoulder doesn't pop.
            loop = count - 1
            required = max(frames[(i + offset) % loop][side] * factor
                           for offset, factor in [(-2, .57), (-1, .86), (0, 1), (1, .86), (2, .57)])
            if polish and required > 0:
                required = min(limit, required + math.radians(.9))
            elif running:
                required = min(maximum, required + math.radians(1))
            upper = bone(side + "Arm")
            set_world(upper, Quaternion(forward, -sign * (maximum - required)) @ upper.matrix.to_quaternion())
            forearm, hand = (bone(side + key) for key in ("ForeArm", "Hand"))
            lower_direction = (hand.head - forearm.head).normalized()
            palm = hand.matrix.to_quaternion() @ Vector((0, 1, 0))
            # Relax outward wrist deviation without straightening the elbow.
            desired = palm + lateral * .82 * (lower_direction.dot(lateral) - palm.dot(lateral))
            aim(hand, desired)
            if running and not polish:
                solve_run_leg(side, lanes[side], bone("Hips").head.x)
        for key, rows in channels.items():
            q = rotation(key)
            if rows and sum(a * b for a, b in zip(q, rows[-1])) < 0:
                q = [-value for value in q]
            rows.append(q)
    result[name] = {"times": [t0 + (t1 - t0) * fraction for fraction in fractions], "tracks": channels}
    print(name, "fitted", count, "samples", flush=True)

Path(destination).write_text(json.dumps(result), encoding="utf-8")
