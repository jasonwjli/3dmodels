# Repository Guidelines

## Project Structure

- `624700b7-animations/` holds the animated character GLB, Blender Python verification and rendering scripts, and Node.js utilities for animation adjustments. See `Animation-list.md` for clip names and durations and `Previews/` for rendered poses.
- `ProfileReferences/` holds character reference images named by character ID and view, such as `624700b7-face-three-quarter.png`. `RedDragon/` holds the dragon GLB. `_Archive-624700b7/` holds earlier character revisions, backups, and verification artifacts.
- `tools/` holds the shared GLB checker and animation retargeter. `docs/` holds the human model guide and game asset index. `assets/equipment/` holds the Field Pack master. Older tracked reviews and the MSI helper live in `archive/`.
- `character-creator/public/` contains hand-authored web files. Model sync stages the site's public assets under `character-creator/.generated/public/`, and Vite builds the release under `character-creator/dist/`.

## Local Commands

Run Node.js commands from the repository root. For Blender, use an installation that supports action slots and put its executable on your PATH.

- `node tools/check-glb.cjs 624700b7-animations/624700b7-female-animations.glb` reports skin weights, joint indices, animation durations, and morph targets.
- `node tools/retarget-624700b7.cjs source.glb target.glb output.glb` transfers clips from the source to the target rig. Use a separate output path while iterating.
- From `624700b7-animations/`, run `blender --background --python-exit-code 1 --python verify.py` to import the character, sample animations, and regenerate preview PNGs.

## Style and Verification

Use two-space indentation for new CommonJS helpers and match the surrounding indentation in existing Blender scripts. Use descriptive, hyphenated script names such as `verify-walk-stance.py`. Preserve clip and bone names that scripts look up by name.

For character changes, check that `badWeights` and `badJoints` are both zero. Compare clip names and durations with the animation list. Review previews at representative poses for clipping and deformation. Run the matching gait, stance, or swim verification script when changing those motions.

## Commits and Pull Requests

Use a short, action-oriented commit subject that identifies the affected asset or workflow. In a pull request, list the changed GLBs or scripts, record the verification commands and results, and attach before-and-after previews for visual changes. Link the related issue when one exists.
