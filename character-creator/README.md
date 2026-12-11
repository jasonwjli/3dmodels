# Character Studio

A standalone frontend-only profile creator. It keeps one profile in the current browser and has no account service or backend.

From this folder, run `npm ci` and `npm run dev`. Open the local URL printed by Vite. Use `npm run build` to produce `dist/`, then `npm run preview` to test it. Deploy the contents of `dist/` to any static HTTP host when ready.

Choose from the four [portrait-based humans](../HumanModels/README.md). Use a preset or mix tops, bottoms, and footwear. Add hats, eyewear, wristwear, belts, and necklaces independently. Fitted clothing panels and rig-mounted accessories update while an animation is playing. Saved profiles remember each piece. All four characters offer the same 12 body animations in Motion. Wardrobe can equip a field pack with a holstered pistol. The field pack shares its space with back-mounted props. Equipping a prop keeps the current animation playing and unlocks its three weapon previews in the Animation menu. The web build retargets the 624700b7 clips to each character's rig. Shared equipment models load when selected.

The npm dev and build commands stage preview assets from the repository's model sources in `.generated/public/`. Run `npm run sync:models` to refresh them separately. Put hand-authored website files in `public/`, and edit the master assets listed in the game asset index. [Game asset index](../docs/GAME-ASSETS.md)

The sync step uses Blender 5.3 to encode browser-only WebP color textures. Set `BLENDER_PATH` if Blender is installed outside the default Windows location or is unavailable on PATH. Normal and material data maps keep their original bytes. Generated encodes are cached in `.texture-cache/`. A machine without the encoder can build using the original maps, with larger downloads.

To refresh the static wardrobe thumbnails, build the site, run `npm run prerender:wardrobe`, then build again. The renderer uses headless Edge on Windows or Chromium on PATH elsewhere. Set `CHROMIUM_PATH` to select a different installation. Commit the generated wardrobe manifest and its referenced WebP files together. Items without a static preview use the in-browser renderer.

For production hosting, serve `index.html` with `Cache-Control: no-cache`. Serve the hashed assets in `assets/`, `models/` and the hashed WebP files in `wardrobe/` with `Cache-Control: public, max-age=31536000, immutable`. Enable Brotli for HTML, CSS and JavaScript. Keep previous hashed files available during a rolling deploy so already-open pages can still load equipment and characters.

The browser Performance panel records `character-navigation-to-frame` for the first 3D frame and `character-switch-to-frame` for the latest switch. Compare three cold navigations and three warm switches under the same device and network settings.

Midnight Ballroom, After-hours Party, Christmas Knit, and Field Operations are available as outfit presets. The satin slit skirt and burgundy pleated skirt are additional Bottom choices. Matching accessories can be equipped independently.

Open Wardrobe to browse clothing and accessory slots by category. Double-click or double-tap a thumbnail to equip it. The highlighted slot shows the current selection. Dresses preserve the previous top and bottom choices for when the dress is removed. Mid-heel pumps have Idle and Walk previews.

The existing wardrobe uses fitted garment layers that follow each character's rig. Knit, denim, jersey, ripstop, satin, leather, and wool finishes distinguish the outfits, with separate geometry for raised trims, skirt folds, shoe contours, and accessory details.
