"""Build the three portrait-based rigs and render repeatable comparison views."""
import math
from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree


source, photos, target, *options = sys.argv[sys.argv.index("--") + 1:]
master, references, destination = (Path(s).resolve() for s in (source, photos, target))
destination.mkdir(parents=True, exist_ok=True)
designs = {
    "60171efe": (1.83, 81, 1.16, 1.05, .99, 1.035, 1.00, .46, .632, .735, .887),
    "894b7e6b": (1.66, 57, .96, .93, .93, .98, .98, .489, .672, .775, .94),
    "97861c5c": (1.79, 93, 1.26, 1.20, 1.10, 1.10, .73, .443, .622, .725, .878),
}
field_design = {"624700b7": (1.75, 62, 1, 1, 1, 1, 1)}
if {"adult-female-chest", "female-skin-finish", "align-chest-apex",
    "reference-chest-silhouette", "three-view-chest", "raise-chest"}.intersection(options):
    designs = {"894b7e6b": designs["894b7e6b"], **field_design}
elif "field-only" in options:
    designs = field_design
elif {"male-abdomen", "male-limb-build", "male-hair-and-limbs"}.intersection(options):
    designs.pop("894b7e6b")
elif "refit-chests" in options:
    designs.update(field_design)
if "lean-only" in options:
    designs = {"894b7e6b": designs["894b7e6b"]}
if "stocky-only" in options:
    designs = {"97861c5c": designs["97861c5c"]}
clips = {"Idle", "Walk", "Run in place"}


def smooth(x):
    t = np.clip(x, 0, 1)
    return t * t * (3 - 2 * t)


def refit_chest(body, key, stature, shoulders):
    """Adjust anterior surface depth in the original rig's meter coordinates."""
    profiles = {
        "60171efe": (.027, .080, 1.315, .080, .086, True),
        "97861c5c": (.030, .088, 1.298, .092, .091, True),
        "894b7e6b": (.009, .073, 1.247, .056, .062, False),
        "624700b7": (.010, .077, 1.250, .059, .064, False),
    }
    depth, center, height, width, length, male = profiles[key]

    def prior_offset(x, y, z):
        lateral = abs(x)
        # Compact falloffs isolate the torso front and preserve the axilla.
        mask = float(smooth((-y - .031) / .040))
        mask *= float(smooth((.176 * shoulders - lateral) / .055))
        mask *= float(smooth((z - 1.13) / .062) * smooth((1.445 - z) / .065))
        lobe = math.exp(-((lateral - center) / width) ** 2 - ((z - height) / length) ** 2)
        if male:
            # Recover part of the previous depth subtraction, then broaden the upper chest.
            previous = .62 * math.exp(-((z - 1.258) / .090) ** 2 - ((lateral - .074) / .065) ** 2)
            recovery = min(.020, max(0, -y - .045) * previous / (1 - previous))
            offset = depth * lobe + .45 * recovery
        else:
            upper = math.exp(-((lateral - center) / width) ** 2 - ((z - 1.326) / .048) ** 2)
            offset = depth * lobe - .006 * upper
        return mask * offset

    def displacement(co):
        x, current_y, z = co / stature
        # Invert the first local correction using its unchanged X/Z coordinates.
        low, high = current_y - .045, current_y + .045
        for _ in range(18):
            y = (low + high) / 2
            if y - prior_offset(x, y, z) < current_y:
                low = y
            else:
                high = y
        y = (low + high) / 2
        lateral = abs(x)
        mask = float(smooth((-y - .026) / .046))
        mask *= float(smooth((.169 * shoulders - lateral) / .055))
        mask *= float(smooth((z - 1.135) / .060) * smooth((1.436 - z) / .066))
        if male:
            # Broad, nearly level muscle belly with a shallow sternal transition.
            across = float(smooth((.158 * shoulders - lateral) / (.078 * shoulders)))
            sternum = .82 + .18 * float(smooth(lateral / .038))
            down = float(smooth((z - 1.168) / .117))
            up = float(smooth((1.424 - z) / .092))
            offset = (.028 if key == "60171efe" else .031) * across * sternum * down * up
        else:
            lean = key == "894b7e6b"
            root = .068 if lean else .075
            level = 1.231 if lean else 1.225
            # Longer upper slope and shorter lower slope place fullness below center.
            vertical = (z - level) / (.082 if z >= level else .047)
            horizontal = (lateral - root) / (.059 if lean else .066)
            fullness = max(0, 1 - .65 * horizontal ** 2 - .69 * vertical ** 2) ** 2
            upper = math.exp(-horizontal ** 2 - ((z - 1.302) / .047) ** 2)
            offset = (.010 if lean else .015) * fullness - .009 * upper
        return stature * (y - mask * offset - current_y)

    shifts = [displacement(vertex.co) for vertex in body.data.vertices]

    if body.data.shape_keys:
        for shape in body.data.shape_keys.key_blocks:
            for point, shift in zip(shape.data, shifts):
                point.co.y += shift
    else:
        for point, shift in zip(body.data.vertices, shifts):
            point.co.y += shift
    body.data.update()


def refine_female_chest(body, rig, key, stature):
    lean = key == "894b7e6b"
    center, level, width = (.069, 1.258, .060) if lean else (.075, 1.254, .067)
    if not body.data.shape_keys:
        body.shape_key_add(name="Basis")
    keys = body.data.shape_keys
    basis = keys.reference_key
    envelopes = []
    for point in basis.data:
        x, y, z = point.co / stature
        side = 1 if x >= 0 else -1
        center_z = level + side * .0014
        u = (abs(x) - center) / width
        v = (z - center_z) / (.083 if z >= center_z else .061)
        front = float(smooth((-y - .039) / .035))
        root = front * max(0, 1 - .72 * u * u - .66 * v * v) ** 3
        upper = math.exp(-1.2 * u * u - ((z - center_z - .025) / .053) ** 2)
        lower = math.exp(-1.6 * u * u - ((z - center_z + .067) / .018) ** 2)
        apex = math.exp(-((abs(x) - center - .006) / .006) ** 2
                        - ((z - center_z + .008) / .006) ** 2)
        blend = front * float(smooth((.163 - abs(x)) / .042))
        blend *= float(smooth((z - 1.15) / .025) * smooth((1.425 - z) / .050))
        shift = blend * ((.010 if lean else .014) * upper - .003 * lower + .0025 * apex)
        envelopes.append((side, root, shift * stature))
    for shape in keys.key_blocks:
        for point, (_, _, shift) in zip(shape.data, envelopes):
            point.co.y -= shift

    supine = body.shape_key_add(name="ChestSupine", from_mix=False)
    motion = body.shape_key_add(name="ChestMotion", from_mix=False)
    motion.slider_min = -1
    for i, point in enumerate(basis.data):
        supine.data[i].co = point.co
        motion.data[i].co = point.co
    for i, (side, root, _) in enumerate(envelopes):
        supine.data[i].co.x += side * .018 * stature * root
        supine.data[i].co.y += .016 * stature * root
        motion.data[i].co.z += .004 * stature * root
    keys.animation_data_create()
    animation = keys.animation_data
    for track in rig.animation_data.nla_tracks:
        if track.name not in {"Walk", "Run in place"}:
            continue
        start, end = track.strips[0].action.frame_range
        amplitude = .27 if track.name == "Walk" else .60
        for index in range(9):
            motion.value = amplitude * math.sin(index * math.pi / 2 - math.pi / 4)
            motion.keyframe_insert(data_path="value", frame=start + (end - start) * index / 8)
        action, slot = animation.action, animation.action_slot
        animation.action = None
        target = animation.nla_tracks.new()
        strip = target.strips.new(track.name, int(start), action)
        strip.action_slot = slot
        target.name = track.name
    motion.value = 0
    body.data.update()


def finish_female_skin(body, key, stature):
    lean = key == "894b7e6b"
    center, level = (.075, 1.250) if lean else (.081, 1.246)
    colors = body.data.color_attributes.new(name="Chest skin tone", type="FLOAT_COLOR", domain="POINT")
    shader = next(node for node in body.data.materials[0].node_tree.nodes if node.type == "BSDF_PRINCIPLED")
    socket = shader.inputs["Base Color"]
    base_color = (1, 1, 1) if socket.is_linked else tuple(socket.default_value[:3])
    for vertex, color in zip(body.data.vertices, colors.data):
        x, y, z = vertex.co / stature
        center_z = level + (.0014 if x >= 0 else -.0014)
        r = math.hypot((abs(x) - center) / .016, (z - center_z) / .014)
        tone = float(smooth((1.28 - r) / .58) * smooth((-y - .052) / .037))
        color.color = (*(base * (1 - attenuation * tone)
                         for base, attenuation in zip(base_color, (.19, .29, .28))), 1)
    for material in body.data.materials:
        nodes = material.node_tree.nodes
        shader = next(node for node in nodes if node.type == "BSDF_PRINCIPLED")
        base = shader.inputs["Base Color"]
        original = base.links[0].from_socket if base.is_linked else None
        vertex_color = nodes.new("ShaderNodeVertexColor")
        vertex_color.layer_name = colors.name
        links = material.node_tree.links
        if original is None:
            links.new(vertex_color.outputs["Color"], base)
            continue
        multiply = nodes.new("ShaderNodeMixRGB")
        multiply.blend_type = "MULTIPLY"
        multiply.inputs[0].default_value = 1
        multiply.inputs[1].default_value = base.default_value
        links.new(original, multiply.inputs[1])
        links.new(vertex_color.outputs["Color"], multiply.inputs[2])
        links.new(multiply.outputs[0], base)


def align_chest_apex(body, key, stature):
    lean = key == "894b7e6b"
    old_x, old_z = (.075, 1.250) if lean else (.081, 1.246)
    keys = body.data.shape_keys
    coordinates = [tuple(point.co / stature) for point in keys.reference_key.data]
    colors = body.data.color_attributes["Chest skin tone"]

    def old_relief(x, z):
        level = old_z + (.0014 if x >= 0 else -.0014)
        return .0025 * math.exp(-((abs(x) - old_x) / .006) ** 2 - ((z - level) / .006) ** 2)

    peaks = {}
    for side in (-1, 1):
        samples = [(x, y + old_relief(x, z), z) for x, y, z in coordinates
                   if .048 < side * x < .107 and 1.195 < z < 1.295 and y < -.055]
        depth = min(y for _, y, _ in samples)
        neighborhood = [(x, z, math.exp(-((y - depth) / .0018) ** 2))
                        for x, y, z in samples if y < depth + .004]
        total = sum(w for _, _, w in neighborhood)
        peaks[side] = (sum(x * w for x, _, w in neighborhood) / total,
                       sum(z * w for _, z, w in neighborhood) / total)
    print(key, "chest apex coordinates", peaks, flush=True)
    shifts = []
    for (x, y, z), color in zip(coordinates, colors.data):
        cx, cz = peaks[1 if x >= 0 else -1]
        front = float(smooth((-y - .052) / .037))
        shift = front * (old_relief(x, z) - .0025 * math.exp(-((x - cx) / .006) ** 2
                                                            - ((z - cz) / .006) ** 2))
        shifts.append(stature * shift)
        radius = math.hypot((x - cx) / .016, (z - cz) / .014)
        tone = front * float(smooth((1.28 - radius) / .58))
        color.color = (1 - .19 * tone, 1 - .29 * tone, 1 - .28 * tone, 1)
    if lean:
        material = body.data.materials[0]
        nodes = material.node_tree.nodes
        shader = next(node for node in nodes if node.type == "BSDF_PRINCIPLED")
        socket = shader.inputs["Base Color"]
        multiply = socket.links[0].from_node
        base = tuple(multiply.inputs[1].default_value[:3])
        tint = multiply.inputs[2].links[0].from_socket
        for color in colors.data:
            color.color = (*(value * factor for value, factor in zip(color.color[:3], base)), 1)
        material.node_tree.links.new(tint, socket)
    for shape in keys.key_blocks:
        for point, shift in zip(shape.data, shifts):
            point.co.y += shift
    body.data.update()


def refine_male_abdomen(body, key, stature):
    athletic = key == "60171efe"
    keys = body.data.shape_keys
    reference = keys.reference_key.data if keys else body.data.vertices
    shifts = []
    for point in reference:
        x, y, z = point.co / stature
        lateral = abs(x)
        if not (.955 < z < 1.332 and lateral < .155 and y < -.030):
            shifts.append(0)
            continue
        front = float(smooth((-y - .030) / .050))
        flank = float(smooth((.151 - lateral) / .064))
        ribs = math.exp(-((z - 1.222) / .061) ** 2 - (lateral / .115) ** 2)
        centers = (1.187, 1.124, 1.061)
        envelope = math.exp(-((lateral - (.044 if athletic else .052)) / .045) ** 2)
        taper = float(smooth((z - .968) / .065) * smooth((1.267 - z) / .066))
        segments = sum(scale * math.exp(-((z - center) / (.025 if athletic else .031)) ** 2)
                       for center, scale in zip(centers, (1, .88, .62)))
        depth = (.008 if athletic else .005) * envelope * taper * segments
        depth += (.005 if athletic else .006) * ribs
        shifts.append(-stature * front * flank * depth)
    for points in ([shape.data for shape in keys.key_blocks] if keys else [body.data.vertices]):
        for point, shift in zip(points, shifts):
            point.co.y += shift
    body.data.update()


def fit_reference_chest_silhouette(body, key, stature):
    lean = key == "894b7e6b"
    center_x, center_z = (.058, 1.286) if lean else (.061, 1.283)
    keys = body.data.shape_keys
    shifts = []
    for point in keys.reference_key.data:
        x, y, z = point.co / stature
        lateral = abs(x)
        if y > -.042 or lateral > .148 or not 1.15 < z < 1.41:
            shifts.append(0)
            continue
        front = float(smooth((-y - .042) / .042))
        root = float(smooth((.148 - lateral) / .041) * smooth((z - 1.15) / .030))
        u = (lateral - center_x) / (.057 if lean else .063)
        v = (z - center_z) / (.074 if z < center_z else .043)
        volume = max(0, 1 - .72 * u * u - .72 * v * v) ** 2
        # A shallow central transition and a rounded lower pole retain the natural ribcage.
        sternum = math.exp(-(lateral / .024) ** 2 - ((z - 1.239) / .054) ** 2)
        lower = math.exp(-1.75 * u * u - ((z - 1.226) / .033) ** 2)
        depth = (.008 if lean else .011) * volume + (.003 if lean else .004) * lower
        shifts.append(-stature * front * root * (depth - .002 * sternum))
    for shape in keys.key_blocks:
        for point, shift in zip(shape.data, shifts):
            point.co.y += shift
    body.data.update()


def fit_three_view_chest(body, key, stature):
    lean = key == "894b7e6b"
    center = .059 if lean else .062
    height = 1.285 if lean else 1.283
    keys = body.data.shape_keys
    offsets = []
    for point in keys.reference_key.data:
        x, y, z = point.co / stature
        lateral = abs(x)
        if y >= -.038 or lateral >= .151 or not 1.145 < z < 1.417:
            offsets.append((0, 0))
            continue
        u = (lateral - center) / (.059 if lean else .067)
        front = float(smooth((-y - .038) / .048))
        taper = float(smooth((.151 - lateral) / .038)
                      * smooth((z - 1.145) / .040) * smooth((1.417 - z) / .056))
        weight = front * taper
        if lean:
            weight *= float(smooth((.093 - lateral) / .023))
        move = math.exp(-1.2 * u * u - ((z - height) / .073) ** 2)
        lower = math.exp(-1.55 * u * u - ((z - height + .045) / .045) ** 2)
        upper = math.exp(-1.75 * u * u - ((z - height - .025) / .034) ** 2)
        depth = (.006 if lean else .008) * lower - .0035 * upper
        offsets.append((-stature * weight * depth, -stature * weight * .019 * move))
    for shape in keys.key_blocks:
        for point, (dy, dz) in zip(shape.data, offsets):
            point.co.y += dy
            point.co.z += dz
    body.data.update()


def fill_male_chest(body, key, stature):
    keys = body.data.shape_keys
    points = keys.reference_key.data if keys else body.data.vertices
    xyz = np.array([tuple(point.co / stature) for point in points])
    x, y, z = xyz.T
    lateral = abs(x)
    rows = np.linspace(1.17, 1.44, 28)
    depths = []
    for height in rows:
        sample = y[(abs(z - height) < .019) & (lateral < .123) & (y < -.040)]
        depths.append(float(np.quantile(sample, .20)) if sample.size else -.080)
    depths = np.convolve(np.pad(depths, 2, mode="edge"), [.10, .20, .40, .20, .10], mode="valid")
    width = .145 if key == "60171efe" else .158
    target = np.interp(z, rows, depths) - .008 + .014 * (lateral / width) ** 2
    mask = smooth((-y - .033) / .021) * smooth((width - lateral) / .040)
    mask *= smooth((z - 1.158) / .075) * smooth((1.448 - z) / .061)
    shifts = -stature * mask * np.clip(y - target, 0, .037)
    for points in ([shape.data for shape in keys.key_blocks] if keys else [body.data.vertices]):
        for point, shift in zip(points, shifts):
            point.co.y += float(shift)
    body.data.update()


def repair_lean_chest_targets(body, stature):
    keys = body.data.shape_keys
    supine, motion = (keys.key_blocks[name] for name in ("ChestSupine", "ChestMotion"))
    for point, lying, moving in zip(keys.reference_key.data, supine.data, motion.data):
        x, y, z = point.co / stature
        side = 1 if x >= 0 else -1
        u = (abs(x) - .069) / .060
        v = (z - 1.248) / (.083 if z >= 1.248 else .061)
        root = float(smooth((-y - .039) / .035)) * max(0, 1 - .72 * u * u - .66 * v * v) ** 3
        lying.co = point.co + Vector((side * .018, .016, 0)) * (stature * root)
        moving.co = point.co + Vector((0, 0, .004)) * (stature * root)


def strengthen_male_limbs(body, rig, key):
    stocky = key == "97861c5c"
    amounts = {
        "Arm": .22 if stocky else .19,
        "ForeArm": .20 if stocky else .17,
        "Hand": .11 if stocky else .09,
        "UpLeg": .20 if stocky else .17,
        "Leg": .20 if stocky else .16,
        "Foot": .10,
        "ToeBase": .07,
    }
    # Use the existing skin influences to carry volume smoothly across joint rings.
    segments = {}
    for side in ("Left", "Right"):
        for part, amount in amounts.items():
            name = f"mixamorig:{side}{part}"
            group = body.vertex_groups.get(name)
            bone = rig.data.bones.get(name)
            if group is None or bone is None:
                continue
            axis = bone.tail_local - bone.head_local
            segments[group.index] = (part, amount, bone.head_local.copy(), axis.normalized(), axis.length)
    assert segments
    keys = body.data.shape_keys
    reference = keys.reference_key.data if keys else body.data.vertices
    shifts = []
    for vertex, point in zip(body.data.vertices, reference):
        shift = Vector((0, 0, 0))
        for weight in vertex.groups:
            segment = segments.get(weight.group)
            if segment is None:
                continue
            part, amount, start, direction, length = segment
            delta = point.co - start
            if part in {"Foot", "ToeBase"}:
                radial = Vector((delta.x, 0, 0))
                profile = 1
            else:
                station = delta.dot(direction)
                radial = delta - direction * station
                t = float(np.clip(station / length, 0, 1))
                profile = .46 + .54 * math.sin(math.pi * t) if part != "Hand" else .85
                if part == "UpLeg":
                    profile *= float(smooth((abs(point.co.x) - .024) / .051))
            shift += radial * (weight.weight * amount * profile)
        shifts.append(shift)
    for points in ([shape.data for shape in keys.key_blocks] if keys else [body.data.vertices]):
        for point, shift in zip(points, shifts):
            point.co += shift
    body.data.update()


def raise_chest(body, key, stature, amount=.0245):
    keys = body.data.shape_keys
    height = 1.268 if key == "894b7e6b" else 1.265
    shifts = []
    for point in keys.reference_key.data:
        x, y, z = point.co / stature
        lateral = abs(x)
        front = float(smooth((-y - .041) / .040))
        outside = float(smooth((.114 - lateral) / .046))
        lower = float(smooth((z - 1.139) / .073))
        upper = float(smooth((height + .117 - z) / .093))
        shifts.append(amount * front * outside * lower * upper)
    for shape in keys.key_blocks:
        for point, shift in zip(shape.data, shifts):
            point.co.z += shift
    body.data.update()


def rebuild_stocky_short_hair(rig):
    head = bpy.data.objects["Head"]
    points = [p.co.copy() for p in head.data.shape_keys.reference_key.data]
    faces = [tuple(face.vertices) for face in head.data.polygons]
    scalp = BVHTree.FromPolygons(points, faces)
    height = max(p.z for p in points)
    section = [p for p in points if abs(p.z - (height - .092)) < .014]
    origin = Vector((0, (min(p.y for p in section) + max(p.y for p in section)) / 2, height - .091))
    radii = (max(abs(p.x) for p in section), (max(p.y for p in section) - min(p.y for p in section)) / 2, .091)
    count, rings = 96, 27
    vertices, faces, uv_rows = [], [], []

    def scalp_vertex(angle, fraction):
        front = (1 + math.cos(angle)) / 2
        rim = 1.98 - .92 * front ** 2 + .035 * math.sin(7 * angle)
        tilt = fraction * rim
        ray = Vector((math.sin(tilt) * math.sin(angle), -math.sin(tilt) * math.cos(angle), math.cos(tilt)))
        hit, _, _, _ = scalp.ray_cast(origin, ray)
        if hit is None:
            distance = 1 / math.sqrt(sum((c / r) ** 2 for c, r in zip(ray, radii)))
            hit = origin + ray * distance
        taper = float(smooth((1 - fraction) / .24))
        texture = .0007 * math.sin(43 * angle + 11 * fraction) * math.sin(55 * angle - 16 * fraction)
        return hit + ray * (.0015 + taper * (.006 + .005 * front ** 2 + texture))

    vertices.append(scalp_vertex(0, 0))
    for row in range(1, rings + 1):
        for col in range(count):
            vertices.append(scalp_vertex(col * math.tau / count, row / rings))
    for row in range(rings):
        for col in range(count):
            lower = 1 + row * count
            next_col = (col + 1) % count
            u, v = col / count, (col + 1) / count
            if row == 0:
                faces.append((0, lower + col, lower + next_col))
                uv_rows.append(((.5 * (u + v), 0), (u, 1 / rings), (v, 1 / rings)))
            else:
                upper = lower - count
                faces.append((upper + col, lower + col, lower + next_col, upper + next_col))
                uv_rows.append(((u, row / rings), (u, (row + 1) / rings),
                                (v, (row + 1) / rings), (v, row / rings)))
    data = bpy.data.meshes.new("Fitted short hair")
    data.from_pydata(vertices, [], faces)
    data.update()
    uv = data.uv_layers.new()
    for face, coordinates in zip(data.polygons, uv_rows):
        face.use_smooth = True
        for index, value in zip(face.loop_indices, coordinates):
            uv.data[index].uv = value
    hair = bpy.data.objects.new("Short textured hair", data)
    bpy.context.scene.collection.objects.link(hair)
    hair.parent = rig
    group = hair.vertex_groups.new(name="mixamorig:Head")
    group.add(list(range(len(vertices))), 1, "REPLACE")
    modifier = hair.modifiers.new("Head skin", "ARMATURE")
    modifier.object = rig
    material = bpy.data.materials.new("Short dark hair")
    material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Roughness"].default_value = .68
    size = 512
    v, u = np.mgrid[0:size, 0:size] / size
    grain = .57 + .20 * np.sin(math.tau * (196 * u + .9 * v + .23 * np.sin(17 * v)))
    grain += .23 * np.random.default_rng(97861).random((size, size))
    rgba = np.ones((size, size, 4), dtype=np.float32)
    rgba[:, :, :3] = grain[..., None] * np.array([.070, .048, .036])
    image = bpy.data.images.new("Short hair strand color", width=size, height=size)
    image.pixels.foreach_set(rgba.ravel())
    image.pack()
    texture = material.node_tree.nodes.new("ShaderNodeTexImage")
    texture.image = image
    material.node_tree.links.new(texture.outputs["Color"], shader.inputs["Base Color"])
    data.materials.append(material)
    for obj in list(bpy.context.scene.objects):
        if obj.name.startswith(("Swept hair", "Tapered locks")):
            bpy.data.objects.remove(obj, do_unlink=True)


def load_image(path):
    im = bpy.data.images.load(str(path))
    buffer = np.empty(im.size[0] * im.size[1] * 4, dtype=np.float32)
    im.pixels.foreach_get(buffer)
    return buffer.reshape(im.size[1], im.size[0], 4)[:, :, :3]


def sample(im, u, v):
    return im[np.rint(np.clip(1 - v, 0, 1) * (im.shape[0] - 1)).astype(int),
              np.rint(np.clip(u, 0, 1) * (im.shape[1] - 1)).astype(int)]


def texture_face(obj, key, levels):
    front, profile, quarter = [load_image(references / f"{key}-{view}.png")
                               for view in ("front", "profile", "face-three-quarter")]
    base = sample(front, .61, .54)
    size = 1024
    v, u = np.mgrid[0:size, 0:size] / (size - 1)
    z = 1.48 + .27821 * (1 - v)
    azimuth = (u - .5) * math.tau
    radius = np.interp(z, [1.48, 1.52, 1.55, 1.60, 1.64, 1.70, 1.759],
                       [.050, .051, .054, .074, .078, .076, .009])
    x, y = radius * np.sin(azimuth), -.079 * np.cos(azimuth)
    eye, nose, lip, chin = levels
    row = np.interp(z, [1.48, 1.52, 1.56, 1.59, 1.633, 1.69, 1.763],
                    [.99, chin, lip, nose, eye, .25, .025])
    image_x = .5 + 3.22 * x
    frontal = smooth((-y - .003) / .040)
    above_neck = smooth((z - 1.505) / .021)
    front_color = sample(front, image_x, row)
    # Use side images to color the cheeks. Keep eyes and mouth sourced
    # from the frontal alignment so they do not ghost at the transitions.
    nose_side = sample(profile, .48 + 2.78 * y, row * .96 + .018)
    cheek_three = sample(quarter, .53 + 1.83 * abs(x) + 2.05 * y, row * .97 + .015)
    cheek = smooth((abs(x) - .037) / .029) * smooth((-y + .021) / .046)
    cheek *= smooth((z - 1.535) / .025) * smooth((1.66 - z) / .031)
    tint = .67 * cheek_three + .33 * nose_side
    paint = front_color * (1 - cheek[..., None]) + tint * cheek[..., None]
    fade = (frontal * above_neck)[..., None]
    result = base * (1 - fade) + paint * fade
    rgba = np.concatenate((result, np.ones((size, size, 1), dtype=np.float32)), axis=2)
    image = bpy.data.images.new(key + " portrait atlas", width=size, height=size)
    image.pixels.foreach_set(rgba.astype(np.float32).ravel())
    image.pack()
    material = obj.data.materials[0]
    shader = next(node for node in material.node_tree.nodes if node.type == "BSDF_PRINCIPLED")
    tex = material.node_tree.nodes.new("ShaderNodeTexImage")
    tex.image = image
    material.node_tree.links.new(tex.outputs["Color"], shader.inputs["Base Color"])
    return base


def reshape(obj, kind, stature, shoulders, waist, pelvis, jaw, cap, neutral, key):
    def fit(value):
        x, y, z = value
        if kind == "body":
            widths = np.interp(z, [0, .55, .90, 1.08, 1.30, 1.45, 1.57],
                               [1, (pelvis + 1) / 2, pelvis, waist, shoulders, shoulders, jaw])
            x *= widths
            y *= np.interp(z, [.50, .90, 1.10, 1.40], [1, pelvis, waist, shoulders * .93])
            if neutral:
                center = math.exp(-((z - 1.258) / .090) ** 2) * math.exp(-((abs(x) - .074) / .065) ** 2)
                y += max(0, -y - .045) * .62 * center
        else:
            x *= 1 + (jaw - 1) * math.exp(-((z - 1.56) / .088) ** 2)
            crown = min(1, max(0, (z - 1.696) / .045))
            if kind == "hair":
                z -= max(0, z - 1.66) * (1 - cap)
                if key == "60171efe":
                    z += .009 * crown * (.5 + .5 * math.sin(64 * x - 29 * y))
                elif key == "894b7e6b":
                    x += .004 * crown
                    z += .005 * crown * (.5 + .5 * math.sin(42 * x + 18 * y))
                else:
                    y *= 1 - .13 * crown
            else:
                x *= 1 - .045 * crown
                y *= 1 - .090 * crown
                z -= .018 * crown
        return Vector((x * stature, y * stature, z * stature))

    if obj.data.shape_keys:
        for shape in obj.data.shape_keys.key_blocks:
            for point in shape.data:
                point.co = fit(point.co)
    else:
        for point in obj.data.vertices:
            point.co = fit(point.co)
    return fit


def skin_tone(obj, rgb):
    material = obj.data.materials[0]
    shader = next(node for node in material.node_tree.nodes if node.type == "BSDF_PRINCIPLED")
    socket = shader.inputs["Base Color"]
    for link in list(socket.links):
        material.node_tree.links.remove(link)
    # The source photos use sRGB colors, while constant shader colors are linear.
    rgb = np.where(rgb <= .04045, rgb / 12.92, ((rgb + .055) / 1.055) ** 2.4)
    socket.default_value = (*rgb, 1)


def render(folder, head_height, body, stature, shoulders, pelvis, chest=None):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 5
    scene.cycles.use_denoising = True
    scene.render.resolution_x = scene.render.resolution_y = 460
    scene.world = bpy.data.worlds.new("Portrait studio")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (.21, .23, .25, 1)
    for name, location, power in (("Key", (-1.5, -2.5, 2.6), 150), ("Fill", (2, -1, 1.6), 90)):
        lamp = bpy.data.lights.new(name, "AREA")
        lamp.energy = power
        lamp.size = 1.7
        obj = bpy.data.objects.new(name, lamp)
        scene.collection.objects.link(obj)
        obj.location = location
        obj.rotation_euler = (Vector((0, 0, 1.35)) - obj.location).to_track_quat("-Z", "Y").to_euler()
    data = bpy.data.cameras.new("Studio camera")
    data.type = "ORTHO"
    camera = bpy.data.objects.new("Studio camera", data)
    scene.collection.objects.link(camera)
    scene.camera = camera
    first = len(body.data.materials)
    for name, color in (("Trail shirt", (.06, .15, .12)), ("Trail trousers", (.08, .091, .074)),
                        ("Trail shoes", (.048, .056, .053))):
        material = bpy.data.materials.new(name)
        material.use_nodes = True
        shader = material.node_tree.nodes.get("Principled BSDF")
        shader.inputs["Base Color"].default_value = (*color, 1)
        body.data.materials.append(material)
    for face in body.data.polygons:
        x, _, z = face.center / stature
        if .98 < z < 1.49 and abs(x) < .60 * shoulders:
            face.material_index = first
        elif .105 < z < 1.075 and abs(x) < .23 * pelvis:
            face.material_index = first + 1
        elif z <= .105 and abs(x) < .23 * pelvis:
            face.material_index = first + 2
    views = (("front", 0), ("three-quarter", 45), ("profile", 90))
    views = views if chest == "before" else (*views, ("full-body", 8))
    for name, angle in views:
        angle = math.radians(angle)
        close = name != "full-body"
        target = Vector((0, 0, 1.28 * stature if chest and close else head_height if close else .93))
        camera.location = target + Vector((math.sin(angle), -math.cos(angle), .02)) * 3
        camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
        data.ortho_scale = (.52 if chest else .34) if close else 2.05
        filename = f"chest-{chest}-{name}" if chest and close else name
        scene.render.filepath = str(folder / f"{filename}.png")
        bpy.ops.render.render(write_still=True)


def render_idle(rig, body, folder, stature, shoulders, pelvis, chest=None):
    for track in rig.animation_data.nla_tracks:
        track.mute = True
        if track.name == "Idle":
            action = track.strips[0]
            rig.animation_data.action = action.action
            rig.animation_data.action_slot = action.action_slot
    bpy.context.scene.frame_set(1)
    render(folder, 1.64 * stature, body, stature, shoulders, pelvis, chest)


for key, (height, weight, shoulders, waist, pelvis, jaw, cap, *levels) in designs.items():
    folder = destination / key
    original = key == "624700b7"
    height_in_base = 1.738 if key == "97861c5c" else 1.762
    stature = 1 if original else height / height_in_base
    if "chest-neck-repair" in options:
        bpy.ops.wm.open_mainfile(filepath=str(master / key / f"{key}.blend"))
        rig = next(obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE")
        body = bpy.data.objects["Torso"]
        if key == "894b7e6b":
            repair_lean_chest_targets(body, stature)
        else:
            fill_male_chest(body, key, stature)
        folder.mkdir(exist_ok=True)
        bpy.ops.export_scene.gltf(filepath=str(folder / f"{key}.glb"), export_format="GLB",
                                  export_extras=True, export_animation_mode="NLA_TRACKS",
                                  export_vertex_color="NAME", export_vertex_color_name="Chest skin tone")
        bpy.ops.wm.save_as_mainfile(filepath=str(folder / f"{key}.blend"), compress=True)
        render_idle(rig, body, folder, stature, shoulders, pelvis, "after")
        continue
    if {"male-abdomen", "male-limb-build", "male-hair-and-limbs"}.intersection(options):
        bpy.ops.wm.open_mainfile(filepath=str(master / key / f"{key}.blend"))
        rig = next(obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE")
        body = max((obj for obj in bpy.context.scene.objects if obj.type == "MESH"),
                   key=lambda obj: len(obj.data.vertices))
        if {"male-limb-build", "male-hair-and-limbs"}.intersection(options):
            strengthen_male_limbs(body, rig, key)
        else:
            refine_male_abdomen(body, key, stature)
        if "male-hair-and-limbs" in options and key == "97861c5c":
            rebuild_stocky_short_hair(rig)
        folder.mkdir(exist_ok=True)
        bpy.ops.export_scene.gltf(filepath=str(folder / f"{key}.glb"), export_format="GLB",
                                  export_extras=True, export_animation_mode="NLA_TRACKS")
        bpy.ops.wm.save_as_mainfile(filepath=str(folder / f"{key}.blend"), compress=True)
        render_idle(rig, body, folder, stature, shoulders, pelvis,
                    None if "male-hair-and-limbs" in options else "after")
        continue
    if {"female-skin-finish", "align-chest-apex", "reference-chest-silhouette",
        "three-view-chest", "raise-chest"}.intersection(options):
        bpy.ops.wm.open_mainfile(filepath=str(master / key / f"{key}.blend"))
        body = max((obj for obj in bpy.context.scene.objects if obj.type == "MESH"),
                   key=lambda obj: len(obj.data.vertices))
        if "raise-chest" in options:
            raise_chest(body, key, stature, .008 if "small-lift" in options else .0245)
        elif "three-view-chest" in options:
            fit_three_view_chest(body, key, stature)
        elif "reference-chest-silhouette" in options:
            fit_reference_chest_silhouette(body, key, stature)
        elif "align-chest-apex" in options:
            align_chest_apex(body, key, stature)
        else:
            finish_female_skin(body, key, stature)
        folder.mkdir(exist_ok=True)
        bpy.ops.export_scene.gltf(filepath=str(folder / f"{key}.glb"), export_format="GLB",
                                  export_extras=True, export_animation_mode="NLA_TRACKS",
                                  export_vertex_color="NAME", export_vertex_color_name="Chest skin tone")
        bpy.ops.wm.save_as_mainfile(filepath=str(folder / f"{key}.blend"), compress=True)
        if {"reference-chest-silhouette", "three-view-chest", "raise-chest"}.intersection(options):
            rig = next(obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE")
            render_idle(rig, body, folder, stature, shoulders, pelvis, "after")
        continue
    if "refit-chests" in options or "adult-female-chest" in options:
        input_file = str(master / key / f"{key}.blend")
        bpy.ops.wm.open_mainfile(filepath=input_file)
        rig = next(obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE")
        body = max((obj for obj in bpy.context.scene.objects if obj.type == "MESH"),
                   key=lambda obj: len(obj.data.vertices))
        folder.mkdir(exist_ok=True)
        render_idle(rig, body, folder, stature, shoulders, pelvis, "before")
        bpy.ops.wm.open_mainfile(filepath=input_file)
        rig = next(obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE")
        body = max((obj for obj in bpy.context.scene.objects if obj.type == "MESH"),
                   key=lambda obj: len(obj.data.vertices))
        if "adult-female-chest" in options:
            refine_female_chest(body, rig, key, stature)
        else:
            refit_chest(body, key, stature, shoulders)
        bpy.ops.export_scene.gltf(filepath=str(folder / f"{key}.glb"), export_format="GLB",
                                  export_extras=True, export_animation_mode="NLA_TRACKS")
        bpy.ops.wm.save_as_mainfile(filepath=str(folder / f"{key}.blend"), compress=True)
        render_idle(rig, body, folder, stature, shoulders, pelvis, "after")
        continue
    if "preview-only" in options:
        bpy.ops.wm.open_mainfile(filepath=str(folder / f"{key}.blend"))
        rig = next(obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE")
        body = max((obj for obj in bpy.context.scene.objects if obj.type == "MESH"),
                   key=lambda obj: len(obj.data.vertices))
        render_idle(rig, body, folder, stature, shoulders, pelvis)
        continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(master))
    rig = next(obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE")
    body = max((obj for obj in bpy.context.scene.objects if obj.type == "MESH"),
               key=lambda obj: len(obj.data.vertices))
    for obj in list(bpy.context.scene.objects):
        if (obj.name.endswith(" Prop") or obj.name.startswith("Coiled swim bun")
                or not original and obj.name.startswith(("Ponytail tie", "Tied hair"))):
            bpy.data.objects.remove(obj, do_unlink=True)
    neutral = key != "894b7e6b"
    if not original:
        color = texture_face(bpy.data.objects["Head"], key, levels)
        fit = reshape(body, "body", stature, shoulders, waist, pelvis, jaw, cap, neutral, key)
        skin_tone(body, color)
    for obj in list(bpy.context.scene.objects):
        if obj.type != "MESH":
            continue
        if not original and obj != body:
            kind = "hair" if obj.name.startswith(("Swept hair", "Tapered locks")) else "face"
            reshape(obj, kind, stature, shoulders, waist, pelvis, jaw, cap, neutral, key)
            if obj.name.startswith("Anatomical pinna"):
                skin_tone(obj, color)
        if obj.data.shape_keys:
            obj.data.shape_keys.animation_data_clear()
    if not original:
        bpy.context.view_layer.objects.active = rig
        bpy.ops.object.mode_set(mode="EDIT")
        coords = {bone.name: (bone.head.copy(), bone.tail.copy()) for bone in rig.data.edit_bones}
        for bone in rig.data.edit_bones:
            start, end = coords[bone.name]
            bone.head, bone.tail = fit(start), fit(end)
        bpy.ops.object.mode_set(mode="OBJECT")
    for track in list(rig.animation_data.nla_tracks):
        if track.name not in clips:
            rig.animation_data.nla_tracks.remove(track)
    for action in list(bpy.data.actions):
        if action.name not in clips and action.users == 0:
            bpy.data.actions.remove(action)

    folder.mkdir(exist_ok=True)
    rig["character_id"], rig["height_m"], rig["design_weight_kg"] = key, height, weight
    bpy.ops.export_scene.gltf(filepath=str(folder / f"{key}.glb"), export_format="GLB",
                              export_extras=True, export_animation_mode="NLA_TRACKS")
    bpy.ops.wm.save_as_mainfile(filepath=str(folder / f"{key}.blend"), compress=True)
    render_idle(rig, body, folder, stature, shoulders, pelvis)
