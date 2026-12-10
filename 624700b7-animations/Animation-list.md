# 624700b7 animation set

The GLB includes the 10 motion clips from the blonde-woman reference and the character's existing Idle and Walk. The original meshes, skin, materials, and face morphs are carried over from v4.

| Clip | Duration |
| --- | ---: |
| Idle | 3.00 s |
| Walk | 1.20 s |
| Walk in place | 1.12 s |
| Run in place | 0.68 s |
| Lie down | 1.70 s |
| Sleep | 4.40 s |
| Get up | 1.70 s |
| Ride idle | 3.20 s |
| Ride walk | 0.94 s |
| Ride run | 0.61 s |
| Swim breaststroke | 1.95 s |
| Tread water | 2.80 s |

The incoming clips use the target rig's 52 original humanoid bones. Their motion drives 21 mapped joints and the hips translation. The reference supplies no independent finger tracks. The transferred clips hold the relaxed finger pose from Idle. Ride and swim clips contain character motion and do not include a mount or a water surface.


## Swim updo

Swim breaststroke and Tread water show the coiled bun and hide the ponytail and its tie. The other ten clips show the low ponytail. The 53-joint rig and all original clip durations are retained.

Blender evaluated the hairstyle state in all 12 clips after import. At 60 samples per second the bun cleared the sampled torso surface by at least 49 mm in both swim clips.

## Swim shoulder repair

The shoulder weights now blend upper-arm, clavicle and upper-chest influences through the joint. Breaststroke also uses a shoulder-volume corrective at the reach and recovery. Blender confirmed the body is one closed component and the bun state remains correct. At 60 samples per second, breaststroke peak shoulder-edge stretch fell from 4.64x to 2.53x, and its peak 95th-percentile stretch fell from 1.76x to 1.73x. Tread-water peak stretch fell from 1.78x to 1.36x.

## Relaxed arms

Idle and Sleep use lowered arms. Walk, Walk in place and Run in place use reciprocal fore-aft arm swing with elbows closer to the torso. The run uses more elbow flexion. Lie down and Get up blend into and out of the revised sleeping pose. Leg and root tracks are preserved.


## Natural walking and running arm swing

Walk has a front-biased swing of about 23 degrees forward and 11 degrees back. Run in place uses about 30 degrees forward and 23 degrees back, with the elbows bent about 75 to 80 degrees. Walk uses the checked Walk in place stride retimed to 1.20 s. Run in place retains its original leg tracks and 0.68 s duration. At 60 samples per second, Blender detected no arm-to-torso triangle intersections in the sampled mesh regions for these clips.


## Walking shoulder and leg repair

Walk and Walk in place are based on the version before the underarm morph and hip narrowing. Shoulder endpoints are lowered by approximately 1 cm. The hip geometry and spacing are retained, and the ankle paths match the 16.8 cm spacing measured in Idle. The fore-aft ankle targets are shortened by 10 percent and leg angles are resolved with a forward knee pole. At 60 samples per second, Blender found no intersections between the checked arm and torso regions or between the feet.

## Stylized prop animations

The prop families are Pistol, Rifle, MP5, MK4 and Sniper. Each has six clips: Standing-Hold, Standing-Fire, Kneeling-Hold, Kneeling-Fire, Prone-Hold and Prone-Fire. Prefix each with the prop family, e.g. Sniper-Kneeling-Fire. Sniper uses the existing Rifle body motion with tracks that select the scoped game prop.

- Hold is a 1.5-second idle loop.
- Fire is a 0.8-second single response; switch back to Hold after it plays.
- Props are right-hand attachments. The clip selects the matching prop and hides the others. Existing clips hide all props.
- Prone prop clips use the compact bun. Standing and kneeling prop clips use the ponytail.
- Each prop has its own hand contact targets. The support arm follows the prop through both clips, and finger and thumb tracks are fitted to each prop.

## Swim upper-arm connection

Both swim clips now share a portion of upper-arm rotation with the clavicle. The upper-arm orientation is compensated to preserve the stroke, and the earlier breaststroke shoulder-volume correction is reduced to avoid an abrupt contour change. Blender reimport confirmed one closed body component and retained swim bun switching. At 60 samples per second, breaststroke shoulder-region peak 95th-percentile edge stretch fell from 1.94x to 1.86x. Some localized folding remains. All non-swim clips and prop tracks are unchanged.

## Shoulder width during locomotion

Walk, Walk in place, and Run in place use the Idle lateral shoulder offsets. The arms swing predominantly forward and back, with clearance sampled around the torso and wrist rotations aligned more closely with the forearms. Run in place keeps the ankle tracks near the Idle stance width, using the original fore-aft and vertical targets in the leg solve. Shoulder width measures 34.8 cm during locomotion and 35.2 cm in Idle.
