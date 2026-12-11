# Portrait-based human characters

| Reference ID | Design height | Design mass | Build |
|---|---:|---:|---|
| [60171efe](60171efe/) | 183 cm | 81 kg | Athletic |
| [624700b7](624700b7/) | 175 cm | 62 kg | Slim athletic |
| [894b7e6b](894b7e6b/) | 166 cm | 57 kg | Lean |
| [97861c5c](97861c5c/) | 179 cm | 93 kg | Stocky |

Each character directory contains the editable Blender scene, rigged GLB, portrait comparison, and full-body preview. The body proportions are design choices. The head textures and visible likeness use the corresponding images in [ProfileReferences](../ProfileReferences/).

The `chest-comparison.png` in each directory shows the previous and revised chest silhouettes from the front, three-quarter view, and profile. The `refit-chests` builder option expects the Blender files from the first chest revision as input and writes to a separate output directory.

The female rigs include `ChestSupine` and `ChestMotion`. Set `ChestSupine` when the rig is in a lying pose to adjust soft-tissue shape. The Walk and Run in place clips animate `ChestMotion` with different amplitudes. The comparison images show the silhouette with the preview shirt applied.

The GLBs include Idle, Walk, Run in place, BlinkLeft, BlinkRight, JawOpen and Smile. The web preview outfits are applied by Character Creator. The standalone Blender projects contain the rigged base bodies. The standalone 624700b7 uses the existing reference head, low ponytail and current locomotion. Character Creator builds its playable animation set from the separate 624700b7 master.

To rebuild, run the Blender script with the existing Field Agent GLB, the portrait directory, and an output directory. See the [human model guide](../docs/HUMAN-MODEL-GUIDE.md) for validation and export details.

```powershell
blender --background --python-exit-code 1 --python 624700b7-animations/build-reference-humans.py -- 624700b7-animations/624700b7-female-animations.glb ProfileReferences candidate-humans
```

Append `field-only` to the command to build just the 624700b7 package.
