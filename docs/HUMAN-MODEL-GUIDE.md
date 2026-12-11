# Creating a rigged human character

This workflow takes a new human character from reference images to an animated GLB. Field Agent (624700b7) is the worked example. Its final head came from a supplied head GLB, which was fitted to the existing body and rig before export. The head integration tools assume that rig and its mesh names. A new character needs its own base mesh, fitted skeleton, weights, and reference alignment.

## 1. Gather references and decide the target

Assign a character ID and organize the reference files under `ProfileReferences/`. Use consistent names such as `<id>-front.png`, `<id>-profile.png`, and `<id>-face-three-quarter.png`. Keep supplied meshes or scans in `reference/`, with their source and usage rights recorded. Save a neutral full-body front and side view when available. Record the intended height, silhouette, clothing, hair and required animation list.

For the head, use a neutral, eye-level front image to place the eyes, brows, nose and mouth. Use the side view to establish depth from forehead to chin, and the three-quarter view to check cheeks and eye sockets. Align the cameras to landmarks before sculpting. Avoid assuming all photos have the same focal length or crop. With a single view, record which dimensions were inferred. An existing textured head or scan is a useful starting point for a close likeness.

For a character using the same web budget as 624700b7, target **50k–150k exported triangles** for the character GLB. Budget for skin, hair, clothes and any meshes embedded in the file. Count triangles after export. Use meters, glTF Y-up, feet at ground level, and a centered origin. 624700b7 is designed to be about 1.75 m tall. In Blender the authoring scene is Z-up, and the glTF exporter handles the axis conversion.

## 2. Build the body, head and materials in Blender

1. **Block out the proportions.** Start in a neutral T-pose or A-pose and establish the torso, pelvis, limbs, hands and feet before adding detail. Compare front, side and back silhouettes under neutral lighting. Make shoulder slope and waist shape part of the resting mesh so they carry through every clip.
2. **Retopologize for movement.** Use connected geometry around shoulders, elbows, wrists, thumb roots, hips, knees and ankles. Use loops that follow the bend and preserve volume. Open and close a test pose at each joint before refining its surface. Preserve the face landmarks when reducing mesh density, and spend fewer triangles on smooth areas and fine hair strands.
3. **Fit the head and hair.** Align the head by eye line, chin, crown and neck cross-section. Match the neck opening and its normals and skin color. Test turning and tilting the head while watching the seam from the side and back. Keep hair separately editable. If a long hairstyle touches the body during animation, fit its movement or provide a compact alternate hairstyle driven by a morph or visibility track.
4. **UV and texture.** Give the face enough UV space for the projected front and side images. Blend seams at the temple, jaw and neck and avoid baking strong lighting into the base color. Use PBR base color, normal and roughness maps, with metallic values appropriate to each material. Use sRGB for base color and linear data for normals and roughness/metallic maps. A 2048px face atlas is a reasonable starting point for this workflow. Check the exported textures under both Blender and web lighting.
5. **Create expressions.** Start with BlinkLeft, BlinkRight, JawOpen and Smile if the character needs face animation. Test each at zero, half and full weight. Match eyelid closure to the eye geometry, and keep jaw and smile deformation localized so those shapes do not pull on the eyes.

Keep the editable Blender source, original textures and reference files. Export candidate GLBs to a separate working directory. Treat the published GLB as the runtime asset.

## 3. Rig, weight and animate

Create a pelvis-to-spine-to-neck chain with clavicles, arms, hands and fingers, and thighs, shins, feet and toes. Fit joint pivots to the actual mesh, apply object transforms before binding, and keep the inverse bind matrices and rest pose consistent between export and retargeting. For the 624700b7 tools, follow the existing `mixamorig:` names, including `Hips`, `Spine2`, `Neck`, `Head`, `LeftArm`, `LeftForeArm`, `LeftHand`, `LeftUpLeg`, `LeftLeg`, `LeftFoot` and their right-side equivalents. Inspect the working file for the full joint list.

Use automatic weights as a starting point. Clean up the collar, shoulders, thumb roots and hips by hand. Remove unintended influences from the opposite side of the body. Limit the export to four joint influences per vertex and normalize them. Examine flexion as well as extension. Use a local corrective shape when weight edits alone leave a crease or collapse in a recurring pose.

Create a neutral `Idle` early, then add `Walk` and `Run in place` or the clips required by the project. Set up the intended root motion before retargeting. Check that the shoulders and chest keep their standing proportions, the hands swing naturally near the sides, the feet land consistently, and the loop closes without a jump. Add other interactions and alternate hairstyles after the base motion works. Verify attachments and any shape or visibility tracks after exporting, since importing a clip may restore defaults for channels it does not animate.

### Repository retargeting helper

Use [`retarget-624700b7.cjs`](../tools/retarget-624700b7.cjs) for the existing Worlda-style rig mapping. It expects unprefixed source joints such as `Chest` and `Left Upper Arm`, a target with the 624700b7 Mixamo-style names, a target `Idle` for relaxed finger rotations, and dense LINEAR or STEP animation tracks. It appends clips and adapts hips translation to the target height. Use unique clip names when appending. For other rigs, align rest orientations and revise the joint mapping before running it.

```powershell
node tools/retarget-624700b7.cjs source-motion.glb rigged-target.glb retargeted-candidate.glb
node tools/check-glb.cjs retargeted-candidate.glb
```

Review all imported clips on the target. Check shoulder width, floor height and hand posture, which can change because the source and target rigs have different proportions. Author the finger, morph and attachment tracks required by the new character.

## 4. Worked example using the 624700b7 tools

Run the examples from the repository root. Use Node.js and an installed Blender with action-slot support. Set `$blender` to the installed executable if it is not on PATH. Some gait and mesh tools use Three.js from `character-creator/node_modules`.

```powershell
$blender = 'blender'
$work = Join-Path $env:TEMP ('human-624700b7-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $work | Out-Null
$master = '624700b7-animations/624700b7-female-animations.glb'
$prepared = Join-Path $work 'head-prepared.glb'
$candidate = Join-Path $work 'character-candidate.glb'
```

**Replace or fit a reference head.** The prepare script reduces the reference by part, preserves UVs, fits the neck and generates the named expressions. The graft script reuses existing head and hair node bindings in the character GLB. For a different donor or rig, update the material-to-part mapping, fitted height, neck blend and expression landmarks before using these scripts. The supplied example is specific to `reference/624700b7-head.glb`.

```powershell
& $blender --background --python-exit-code 1 --python 624700b7-animations/prepare-reference-head.py -- reference/624700b7-head.glb $prepared
node 624700b7-animations/graft-reference-head.cjs $master $prepared $candidate
& $blender --background --python-exit-code 1 --python 624700b7-animations/preview-portrait.py -- $candidate $work expressions
```

**Refine motion on an existing body.** For example, the `close-walk` option solves the arms and wrists closer to the sides and leaves the underlying skeleton, legs and run untouched. Bake from a separate source asset when experimenting so the same correction is not applied cumulatively.

```powershell
$tracks = Join-Path $work 'walk-tracks.json'
$walkCandidate = Join-Path $work 'walk-candidate.glb'
& $blender --background --python-exit-code 1 --python 624700b7-animations/bake-centered-gait.py -- $master $tracks close-walk
node 624700b7-animations/pack-walk-repair.cjs $master $tracks $walkCandidate
& $blender --background --python-exit-code 1 --python 624700b7-animations/verify-gait-proportions.py -- $master $walkCandidate $work centered close-walk
```

**Smooth joints.** [`smooth-hip-transition.cjs`](../624700b7-animations/smooth-hip-transition.cjs) supports the original hip pass and a `full-body` option. It smooths welded position groups and local weights while preserving the exported UVs and index topology. Its distance masks and named joints are fitted to 624700b7. Adapt them to another character's proportions. Use [`preview-hip-transition.py`](../624700b7-animations/preview-hip-transition.py) with a before GLB, an after GLB and an output folder to inspect typical joints under motion.

## 5. Export and verify before publishing

From Blender, export the selected rig, meshes and intended actions as **glTF 2.0 Binary (.glb)**. Include skinning, morph targets, normals and UVs, and embed textures. Use supported PBR material nodes. Reimport the GLB into a clean Blender scene to verify hierarchy, feet at the origin, neutral bind pose, transforms, animation names and expressions.

Run [`check-glb.cjs`](../tools/check-glb.cjs) and confirm `badWeights` and `badJoints` are zero. Compare the triangle count, clips and durations with your delivery spec. The repository checker assumes a single skin and float weights, so adapt it or use a glTF validator for assets with a different layout. For 624700b7, compare against the [animation list](../624700b7-animations/Animation-list.md).

| Check | What to review |
|---|---|
| Identity | Matched front, three-quarter and side views. Check the profile, eyelids, ears, hairline and neck seam. |
| Movement | Sample an entire loop, including the first and last frames. Inspect wrists against the hips, shoulder width, knees and ankle spacing, floor contact and foot sliding. |
| Deformation | Check bend extremes through the shoulders, hips, knees and ankles. Inspect clothing and hair during movement. Record where any clipping remains and how often samples were taken. |
| Runtime | Run the asset checks and production build. In a WebGL browser, test all face camera presets, outfit switching, playback, and the supported equipment and hair behavior. |

## 6. Integrate with Character Creator

Once the candidate passes, keep one canonical GLB under `HumanModels/`. Add it to the sync inputs in `character-creator/sync-models.mjs` and the character catalog in `character-creator/src/main.js`, with its model path, height, and outfit proportions. Model sync generates the web copy. Review assumptions about bone names, clip names, camera height and attachments. The existing outfits assign materials to regions of the indexed body mesh. Refit those regions or supply properly skinned garments for a new body.

The [portrait-based human set](../HumanModels/README.md) is an example of integrating different statures and builds into the picker.

For 624700b7, use the existing [web setup](../character-creator/README.md) and run the checks below from `character-creator/`. Adapt the asset checks when integrating a different character, since the assertions include 624700b7-specific proportions and clip names.

```powershell
npm run build
node verify-assets.mjs
npm run preview
```

Verify that the staged and published copies match the generated manifest. Compare the generated model with the master for rig, animation, and geometry compatibility. Deliver the final GLB, an animation list, and representative face and full-body previews. Keep diagnostic renders, logs and staging assets out of the active release folders. Record which checks passed and any differences still visible in the target renderer.
