# Character Studio

A standalone frontend-only character creator. Character Library opens first and loads the 3D editor when you add or edit a profile.

Select **Add character** to enter a name, choose a model, and select a personality preset. The preset fills in character guidance that you can edit with **Description**. Preview motions and equip clothes, accessories, or equipment, then select **Save profile** to return to the library. Each card has **Edit** and **Delete** actions. Profiles are stored in this browser for the current site and are available after a reload. The previous single saved profile migrates automatically.

Future LLM integrations can call `getPersonalityDescription(profile)` from `src/profile-store.js` to read the guidance on communication, everyday decisions, and how to respond under pressure. The helper uses the current preset prompt for blank notes and saved text that exactly matches that preset’s previous default.

From this folder, run `npm ci` and `npm run dev`. Open the local URL printed by Vite. Use `npm run build` to produce `dist/`, then `npm run preview` to test it. Deploy the contents of `dist/` to any static HTTP host when ready.

Choose from the four [portrait-based humans](../HumanModels/README.md). Use a preset or mix tops, bottoms, and footwear. Add hats, eyewear, wristwear, belts, and necklaces independently. Fitted clothing panels and rig-mounted accessories update while an animation is playing. All four characters offer the same 12 body animations in Motion. The equipment controls can equip a field pack with a holstered pistol. The field pack shares its space with back-mounted props. Equipping a prop keeps the current animation playing and unlocks its three weapon previews in the Animation menu. The web build retargets the 624700b7 clips to each character's rig. Shared equipment models load when selected.

The creator saves the **Starting outfit** in the profile’s `clothing` and `accessories` fields. When starting a new game, copy those selections into the character’s equipped-outfit state. Clothing changes during play belong to the game save. When loading a saved game, restore that outfit from the game save so the character keeps what they were wearing.

The npm dev and build commands stage preview assets from the repository's model sources in `.generated/public/`. Run `npm run sync:models` to refresh them separately. Put hand-authored website files in `public/`, and edit the master assets listed in the game asset index. [Game asset index](../docs/GAME-ASSETS.md)

The sync step uses Blender 5.3 to encode browser-only WebP color textures. Set `BLENDER_PATH` if Blender is installed outside the default Windows location or is unavailable on PATH. Normal and material data maps keep their original bytes. Generated encodes are cached in `.texture-cache/`. A machine without the encoder can build using the original maps, with larger downloads.

To refresh the static wardrobe thumbnails, build the site, run `npm run prerender:wardrobe`, then build again. The renderer uses headless Edge on Windows or Chromium on PATH elsewhere. Set `CHROMIUM_PATH` to select a different installation. Commit the generated wardrobe manifest and its referenced WebP files together. Items without a static preview use the in-browser renderer.

For production hosting, serve `index.html` with `Cache-Control: no-cache`. Serve the hashed assets in `assets/`, `models/` and the hashed WebP files in `wardrobe/` with `Cache-Control: public, max-age=31536000, immutable`. Enable Brotli for HTML, CSS and JavaScript. Keep previous hashed files available during a rolling deploy so already-open pages can still load equipment and characters.

The browser Performance panel records `character-navigation-to-frame` from the first model request in the editor to its first rendered frame. It records `character-switch-to-frame` for subsequent model loads. Compare three cold editor opens and three warm switches under the same device and network settings.

Midnight Ballroom, After-hours Party, Christmas Knit, and Field Operations are available as outfit presets. The satin slit skirt and burgundy pleated skirt are additional Bottom choices. Matching accessories can be equipped independently.

In **Starting outfit**, browse clothing and accessory slots by category. Double-click or double-tap a thumbnail to equip it in the preview. The highlighted slot shows the current selection. Dresses preserve the previous top and bottom choices for when the dress is removed. Mid-heel pumps have Idle and Walk previews.

The existing wardrobe uses fitted garment layers that follow each character's rig. Knit, denim, jersey, ripstop, satin, leather, and wool finishes distinguish the outfits, with separate geometry for raised trims, skirt folds, shoe contours, and accessory details.

## Valley

Choose **Enter Valley** from the Character Library, then select **Add resident** in the header to bring in up to six saved characters. The library and Valley save share the same browser origin. Use `npm run dev` for development, or `npm run preview` after building. The local Vite service provides weather and wish updates.

The [Valley systems and resident rules guide](../docs/VALLEY-SYSTEMS.md) explains how residents make decisions, learn from evidence, develop relationships, and advance their skills and projects.

- **Location** accepts browser geolocation or manual coordinates. Open-Meteo provides the local time zone, daylight hours, and weather. Open **Location** to see conditions, winds, and whether the weather is live, cached, or simulated.
- In **Overview**, use WASD to move across the Valley. Use the arrow keys or drag the mouse to orbit, and scroll to zoom. Double-click or double-tap a resident to follow them, or press Enter while their selected name has keyboard focus. When controlling a resident, move with WASD, run with Shift, interact with E, sleep or wake with R, or release control with Esc. On touchscreens, the left joystick moves the camera in Overview, shifts the framing in Follow, or moves the resident in Take Control. The right joystick always orbits the camera. Use the same controls to swim in deep water and release movement to tread water. You can change outfits when controlling a resident at camp. Compact phone layouts use icons for controls.
- Click or tap the **minimap** to jump the camera. On a touchscreen, drag one finger to move the camera across the map. While controlling a resident, tap or drag and release over dry, walkable ground to fast-travel. With the minimap focused, use the arrow keys to select a spot and Enter to go there.
- Click or tap an object in the 3D view to identify it. Drag and pinch to move the camera.
- Autonomous residents seek meals around 7–9 a.m., noon–2 p.m., and 6–8 p.m. They go to bed at 10 p.m. and get up at 7 a.m. Valley time, with breaks for urgent needs.
- **Build Library** opens in the right panel and stays open after placement. Hover or tap a thumbnail to see its name in the fixed panel header. Drag it onto the Valley or minimap, or select it twice and click a destination. Turn on **Starter** in the header before placing objects to save their locations for future Valleys. Use **Saved starter builds** to remove an entry from future games while keeping any copy on the current map.
- **Remove a build** by double-clicking or double-tapping it on the map and choosing **Remove**. Its blueprint stays in the Build Library. Removing the Camp Well upgrade restores Camp Spring, and the original Valley landmarks remain available.
- **Reset Valley** starts with the original map, the saved starter layout, and an empty resident roster. Type `confirmed` in the reset dialog to enable the reset. Starter placements return as removable custom builds. The Character Library, Build Library, and weather location are preserved. AI quota follows the invited account across Valley saves and resets.
- **Backups** exports a JSON file containing the current Valley, starter layout, Build Library, and Character Library, including any saved weather location and character notes. To return to that sandbox, open **Backups**, select the file, and type `i confirm to import`. Restoring replaces the Valley and Build Library. It adds missing Character Library profiles and keeps profiles with matching IDs. AI connection settings and rate limits are managed by the current game installation.
- Select the Valley name in the header to rename the sandbox. The header also shows the current Valley date and the day number. A fresh or reset Valley starts on Day 1. The count follows the local calendar, including days between visits.
- IndexedDB stores positions, active tasks, outfits, needs, wishes, and memories. The simulation pauses when the game tab is hidden or the page is closed.

### Connect the Valley resident AI

Valley is playable as a guest with local residents. The optional **AI sign in** control opens Cognito Managed Login for users invited by an administrator. A signed-in account authorizes all residents in the current Valley. The session stays in the same browser tab when you reload or move between Valley and Character Studio. Valley refreshes expiring tokens and clears the stored session when you sign out or Cognito rejects it.

Deploy [the independent Valley SAM stack](../server-valley.sam.yml) from the repository root. Use a Secrets Manager secret in the deployment Region with the provider key as its raw value. The stack defaults to DeepSeek Flash, six requests per UTC minute and 120 per UTC day per invited account, and 500 requests per UTC day across Valley. The API verifies the Cognito access token and `valley/decide` scope before it can reserve quota or make a provider request. The full simulation and journals remain in the browser. Each call sends a bounded selection of the current resident’s context.

```sh
sam build --template-file server-valley.sam.yml
sam deploy --guided --capabilities CAPABILITY_IAM
```

At the guided prompts, supply `DeepSeekSecretId` and an available `LoginDomainPrefix`. Copy the stack outputs `LoginOrigin`, `BrowserClientId`, and `DecisionEndpoint` into `character-creator/.env.local` using the corresponding fields in `.env.example`. The browser build needs the two public `VITE_` values. The local Vite server reads `VALLEY_DECISION_UPSTREAM` and forwards the user’s access token to API Gateway. After rebuilding, run `npm run preview -- --host localhost --port 4173 --strictPort` in `character-creator` and open `http://localhost:4173/valley.html`.

For production, upload the contents of `character-creator/dist/` under the existing static origin’s `valley/` prefix. Add these behaviors to the existing CloudFront distribution, with the API path ahead of the static wildcard.

| Path | Origin | Configuration |
|---|---|---|
| `/valley/api/decide` | Hostname from `DecisionEndpoint` with no origin path | Require HTTPS to origin and set its response timeout to at least 35 seconds. Allow the CloudFront method set that includes POST. Use `CachingDisabled` and `AllViewerExceptHostHeader` so the bearer token reaches API Gateway. |
| `/valley`, `/valley/*` | Existing static origin | Publish [the viewer request function](server/valley-viewer-request.js) with CloudFront Functions runtime 2.0 and associate it with both static behaviors. It redirects to `/valley/` and serves the Valley there while keeping `/valley/index.html` available for the Character Library. |

To invite someone, create their user in the stack’s `InvitePoolId` through Cognito or run `aws cognito-idp admin-create-user --user-pool-id POOL_ID --username EMAIL --user-attributes Name=email,Value=EMAIL --desired-delivery-mediums EMAIL --region REGION`. Cognito sends a temporary password for first sign-in. To remove access, disable the user. An already-issued access token can remain usable until it expires, up to ten minutes.

Verify that an unsigned POST to the production API returns 401 or 403, that a guest can add a resident, and that an invited account can sign in and make a decision from both allowed URLs. Check the Lambda metrics after a decision and after a simulated 429. Residents keep acting locally during quota breaks, invalid responses, and timeouts. The status displays the quota retry time. To hide AI sign-in for newly loaded builds, clear the public login settings and rebuild. To suspend AI for already-open builds too, disable the API route.

#### Review AI calls in DynamoDB

Open **DynamoDB → Explore items**, choose the table from the `DecisionAuditTableName` stack output, and query `auditDay` with a UTC date such as `2026-12-13`. The returned rows are ordered by their UTC start time. `input` is the exact provider request body, including resident context and instructions. `result.output` holds the assistant reply, and `result.decision` holds the accepted decision when validation succeeds. The row also shows the outcome, duration, and provider HTTP status when available. For `invalid_output`, `result.reason` identifies an empty reply, malformed JSON, or a rejected decision. Oversized provider replies are marked `outputTruncated`.

The service expires records after 30 days using DynamoDB TTL. DynamoDB removes expired records asynchronously. The audit table is available through AWS IAM and contains the same resident context sent to the model. Provider API keys, request headers, and Cognito credentials are kept out of the records. A `pending` row means the model call or its audit update was interrupted. When the audit service is unavailable, residents use local behavior.

**Memory** shows the selected resident’s thoughts, intentions, and lessons. Residents can reflect without starting an activity. Remembered dialogue identifies who said it, and future decisions use a small selection of personal memories. **Activity** shows that resident’s observable actions and outcomes, including unsuccessful attempts. Times in both feeds are relative. Once a resident falls asleep, hunger and thirst rise at one quarter of their waking rates.

Memory and Activity show today and the previous two days in Valley time. Open **History**, choose a date, and switch between Memory and Activity for that date. Dates for legacy entries without timestamps are estimated from the start of the Valley and elapsed play time.

**Knowledge** shows the selected resident’s current facts and their evidence. Use **History** to see dated revisions and open the Memory, Activity, or conversation evidence behind them. **Conversations** shows exchanges the selected resident took part in. **Wish Tree** shows that resident’s wishes. Read transcripts from the journal, Activity links, or History. Talk, learning, and transcripts work with the local rules when the AI model is unavailable. Both journals are included in Valley backups.

**Skills** tracks each resident’s Foraging, Wayfinding, and Cooperation. Knowledge can introduce a skill. Successful practice across different contexts advances it. Residents can check a grove before gathering, compare proven routes, combine familiar stops, and teach techniques they have used. Open **History** to review milestones and their evidence. Valley backups include skill progress and plans in progress.

Residents with **Practiced Foraging** can start a berry planter near camp after repeated empty harvests. They gather fallen wood and save seeds from a successful harvest. Resident details show the materials and construction progress. Double-click a work site to cancel it and return its materials. The completed planter unlocks its Build Library blueprint and grows berries that residents can harvest. Backups include materials, active projects, and crop growth.

Residents learn from their own actions, what they see, and what others tell them. Camp and Camp Spring are familiar from the start. The rest of the Valley has to be discovered. Terrain and solid scenery block a resident’s view, with shorter sight in rain and darkness. Recent outcomes help each resident decide where to forage, whether to try a different source, and when to gather before a meal. Learning works with local behavior rules and is included in backups.

Open **Relationships** in a resident’s details to see whom they know and which advice they’ve found useful. Conversations build familiarity. Using a recommended place or successfully practicing a taught technique builds trust in the adviser. Residents favor people whose advice has helped with a similar need. Teaching comes from techniques that another resident has already used successfully, such as checking ripeness, reusing a familiar route, or comparing results. Each resident has their own view, with links to the conversation and the result. Relationships and unverified advice are saved with the Valley.

### Grant a wish

A resident's wish for food, water, or a place to rest is granted when that resident successfully gathers food, drinks, or recovers energy at a matching custom site, including a resident-built planter. This works during autonomous play and while you control the resident. A site can fulfill one wish per resident, and the Wish Tree journal shows where it was granted.

To grant a wish manually, copy the ID from **Wish Tree**, add an entry to `updates` in `world-updates.json`, and reopen the Valley. Each update ID applies once. Coordinates are in meters from the center of the map.

```json
{
  "updates": [
    {
      "id": "camp-spring-1",
      "wishId": "paste-wish-id-here",
      "type": "spring",
      "label": "New Camp Spring",
      "x": -74,
      "z": 51
    }
  ]
}
```

Use `spring` for water, `food` for a forage spot, or `bench` for a rest spot. Residents record discoveries when they pass new locations. Run `node verify-valley.mjs` to check navigation, simulation, wish updates, and LLM integration.

To link the camp water source to a wish, add an update with `id`, `wishId`, and `siteId: "spring"`. Add `feature: "well"` to upgrade Camp Spring to **Camp Well** as part of the grant. The resident records the fulfillment, and new builds appear in the Build library.
