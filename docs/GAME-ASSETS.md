# Game asset index

Use the GLBs in this index as the starting point for importing assets into a game. Character Studio is the current preview app.

| Asset | Editable source and game import |
| --- | --- |
| Human characters | Each ID directory holds its Blender project and rigged GLB. [HumanModels](../HumanModels/) |
| Full humanoid animation set | Use this GLB when you need the complete rig and source clips. [624700b7 master GLB](../624700b7-animations/624700b7-female-animations.glb) |
| Equipment | The prop library includes Pistol, MP5, and Sniper, plus archived designs for Rifle and MK4. [Equipment library](../624700b7-animations/Equipment/) |
| Field Pack | Rebuild with `blender --background --python-exit-code 1 --python character-creator/build-field-pack.py -- assets/equipment`. [Field Pack master](../assets/equipment/field-pack.glb) |
| Dragon | Imported separately from the humanoids. [RedDragon](../RedDragon/) |
| References | Visual sources for asset creation. [Portraits](../ProfileReferences/) · [Model references](../reference/) |

Keep each character ID as the stable link between its model, rig, and references. The humanoid GLBs use glTF 2.0, Y-up, and meters. Check skin weights, clips, and height before integrating a new model. [Human model guide](HUMAN-MODEL-GUIDE.md) · [Animation list](../624700b7-animations/Animation-list.md)

## Preview and validate

Run these commands from the repository root.

```powershell
node tools/check-glb.cjs 624700b7-animations/624700b7-female-animations.glb
npm --prefix character-creator run build
node character-creator/verify-assets.mjs
```

Character Studio keeps hand-authored icons and thumbnails in `character-creator/public/`. Its generated web assets live in `character-creator/.generated/public/` and the deployable build is in `character-creator/dist/`. The website publishes the active Wardrobe equipment and retargets its animations from the canonical sources. [Character Creator](../character-creator/README.md)
