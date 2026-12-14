# Valley systems and resident rules

The Valley is a local sandbox for up to six residents from the Character Library. Residents can live and learn while the player observes. The player can also take control of a resident or edit the world. This guide describes the rules in the current game and where to see their effects.

## World, time, and player control

- **Map.** The Valley covers 1,000 × 1,000 meters. It contains camp, hills, flat ground, water, bridges, vegetation, and landmarks. Terrain and crossings affect where residents can walk. Residents swim in deep water and tread water when stationary. Residents can run when responding to urgent food or water needs if their fatigue is below 60 and they are on land.
- **Two clocks.** The calendar, daylight, and daily routines follow real local time. The header shows the date and days since the Valley began, including calendar days between visits. Needs, travel, construction, and resource regrowth use simulation time. They advance while the game is visible and running. On return, residents keep their saved progress and use the current local time for their routines.
- **Location and weather.** Browser geolocation or manually entered coordinates drive Open-Meteo weather and local time when weather data is available. The Valley refreshes live conditions roughly every 15 minutes. The header uses icons for the season, conditions, and wind direction, alongside temperature and wind speed. The **Location** dialog also shows gusts and whether conditions are live, cached, or simulated. The browser time zone and seasonal defaults cover missing data. Seasons account for hemisphere. Darkness, dim light, and precipitation shorten sight. Rain and darkness make resting more attractive and exploration less attractive. Heat above 28 °C increases thirst. Winter slows food regrowth.
- **Sky and weather effects.** Local sunrise and sunset drive the sun’s movement and twilight. The moon follows an approximate phase and path. Clouds and precipitation reduce the visibility of stars. Wind direction and gusts move vegetation and affect precipitation. Fog, rain, snow, hail, and thunderstorms have distinct effects. During a reported thunderstorm, the Valley simulates flashes and delayed thunder. Enable **Weather sound** under **Location** to hear wind, rain, and thunder.
- **Observer controls.** Overview, map inspection, and the minimap let the player watch without moving residents. The minimap sits in the upper left of the scene. Double-click or double-tap a resident to follow them, or press Enter while their selected name has keyboard focus. On phones, the left icon rail switches the right side of the panel between the resident list and individual journals. The rail and content scroll independently.
- **Taking control.** The player can move, run, swim, interact, sleep, fast-travel to safe ground, and change outfits at camp. Taking or releasing control clears the current task and short skill plan so the resident can replan. The resident keeps their needs, knowledge, and project progress. Actions use the normal world rules and the journals describe the action itself. Other residents learn about an action when they witness it or hear about it.
- **Editing the map.** The Build Library opens in the right panel on phones and desktops. Drag a thumbnail onto the map or minimap, or select it twice and choose a destination. The library stays open after placement. New sites can change routes, sightlines, or available actions. The **Starter** toggle applies at placement time. Removing a live copy leaves its saved starter placement available for the next reset. Players can remove that placement separately. Original map objects are protected. Removing the Camp Well upgrade restores Camp Spring.

## Profiles, needs, and decisions

When a resident joins, the game copies their name, character, personality, effective description, and starting outfit from the saved profile. They start at camp with one food portion. The personality description guides the AI model’s choices and speech. Local behavior uses preset tendencies independently of that description. Balanced slightly favors drinking and foraging, Friendly favors conversation, Curious favors exploring, Reserved favors rest and less conversation, and Bold favors exploring and wishing.

| Resident need | Changes during play | Common response |
| --- | --- | --- |
| Hunger | Rises by 0.24 per simulation second awake and at one quarter of that rate while asleep. | Eating a carried portion lowers hunger by up to 58. Foraging supplies food. Each resident can carry up to five portions. |
| Thirst | Rises by 0.33 per second awake, or 0.48 above 28 °C. Sleep reduces the base rate to one quarter. Running adds thirst. | Drinking lowers thirst by up to 72. |
| Fatigue | Rises by 0.18 per second. Running adds fatigue. Rest and sleep restore it. | A completed ordinary rest lowers fatigue by up to 62. Scheduled sleep and manual sleep recover fatigue over time. |
| Social need | Rises by 0.16 per second and drops by up to 38 for both participants when a conversation starts. | A resident looks for an eligible person nearby to talk to. |

Needs are clamped to 0–100. Food and water become urgent at 70. A resident can seek a separate fatigue break from 75. The game also uses 70 fatigue as an interruption threshold for activities such as advice conversations and crafting.

1. **Daily routines.** Residents aim to eat during 07:00–09:00, 12:00–14:00, and 18:00–20:00. They eat from what they carry or look for food. The sleep schedule is 22:00–07:00. From 45 fatigue, residents can choose to rest on nearby dry, reasonably level ground anywhere in the Valley. They look for a local spot at bedtime or from 75 fatigue, seeking reachable ground within 24 meters when their current spot is unsuitable. Residents reserve separate spots, can interrupt scheduled sleep for urgent needs, and can resume an exploration goal after resting.
2. **Current plans.** Urgent needs and routines can take priority over short skill plans or construction. Projects save their materials and progress when residents step away.
3. **Available actions.** The game scores feasible choices using needs, personality, distance, time, climate, recent outcomes, and relevant relationships. Choices include drinking, gathering food, eating, resting, exploring, talking, and wishing. Routes and destinations are checked before actions run. Blocked routes and unsuitable conditions can cause a different choice on the next attempt.
4. **Model or local choice.** When configured and available, the model receives the resident’s personality, needs, current climate, a small set of memories, and a shortlist of action IDs. It can pick a listed action, supply brief speech or reasoning, or choose private reflection when available. The game checks needs and options again when the reply arrives. Without a usable reply or model connection, the resident can choose through local rules. Model prose alone cannot move a resident, add an item, change a fact, or record a successful result.

Guests use local behavior. An invited account can enable the dedicated Valley AI service. The service uses quick decisions for ordinary actions and dialogue and deeper deliberation for experiments and reviews. It receives recent personal memories, known places, and the resident’s own action results. Citations in a decision can be opened from the Memory journal. The model can suggest a sequence of up to three existing actions, and the simulation checks that each stop is feasible before attempting it. Only observed outcomes can verify a method.

The service defaults to six requests per UTC minute and 120 per UTC day per account, with a 500-per-day Valley budget. Each resident has a 90-simulation-second cooldown. During quota breaks or model outages, residents continue their plans and conversations through local behavior. [Deployment and sign-in](../character-creator/README.md#connect-the-valley-resident-ai)

The AI service keeps a 30-day DynamoDB audit of prompts and replies, including invalid replies and model-call failures. Only the resident context sent with each call is included. The full Valley journals remain on the player's device. [Audit lookup](../character-creator/README.md#review-ai-calls-in-dynamodb)

### Personal goals and experiments

Residents form goals from places they know, personal preferences, recent results, and methods someone has shown them. They can test one action or combine several stops in a trip. A goal can pause for a meal, sleep, or urgent need, then resume at its next step. Two failures prompt a change of approach. Two successful trials under comparable conditions can verify a method, which residents can then reuse or share. A listener first learns the method as advice and verifies it through their own actions. Resident details show the active goal, next step, and most recent decision source. Goals, trials, and learned methods are saved and included in backups.

## Perception, knowledge, and learning

- **Sight is personal.** Residents begin with Camp and Camp Spring as familiar leads. They discover other places through sight, use, or conversation. They see within about 70° to either side of their facing direction. Sight reaches up to 55 meters in clear daylight, 25 in rain or low light, and 15 at night. Terrain and solid scenery can block the view. Sleeping residents cannot see.
- **Evidence changes what they know.** A place can be **Heard** from someone else, **Witnessed** firsthand, or **Experienced** by using it. A secondhand lead is less reliable than firsthand knowledge. A resident can mark a site missing when they see that it is gone. Changes outside their view do not immediately update their knowledge.
- **Outcomes change what they choose.** For example, after an empty harvest, a resident can give that source time to recover, try a different source, or gather earlier before a meal. They remember recent outcomes per place and weigh success, travel time, and usefulness. A remembered route can be reused if it still fits the conditions and is passable. Residents can learn to combine nearby food and water stops.
- **Private reflection.** A thought or intention can enter Memory without creating an activity. Practice credit, verified advice, and completed construction depend on actual outcomes in the simulation.

## Conversations, relationships, and skills

Residents can converse when they are within 10 meters, both available, and able to see each other when facing one another. Physical needs at 70 or above prevent conversation. An exchange can have up to six turns and can end early if someone leaves or becomes ineligible. Conversations appear in speech bubbles and in both participants’ transcripts. After an exchange ends, the same pair has a 90-simulation-second cooldown, and each participant has an 18-second conversation cooldown.

- **Familiarity** grows through completed conversations. **Trust** is separate, personal, and tied to the kind of advice. A resident comes to trust an adviser by successfully using a recommended place or applying a taught technique. The same recommendation earns credit once. Finding unripe berries, getting blocked, or discovering a removed site leaves trust unchanged.
- **Asking for advice.** Residents can ask about a non-urgent food, water, or rest need from 35, when eligible. Food advice also requires the resident to be carrying at most one portion. A resident gives extra weight to visible, available peers whose advice helped with that need. Neutral peers remain eligible. Advice requests give way to meals, bedtime, and urgent needs.
- **Teaching and practice.** Residents can share techniques they have successfully used, such as checking ripeness, reusing a familiar route, or comparing findings with someone else. A tip can make a technique available earlier. The learner advances by applying it and succeeding. Future preferences reflect that resident’s own experiences.

The tracked skills are **Foraging**, **Wayfinding**, and **Cooperation**. A skill can become Introduced through relevant knowledge or conversation. Each later level requires all criteria in its row. Contexts vary by skill, such as a harvest site and season, a route and conditions, or a conversation partner.

| Skill level | Successful practices | Distinct contexts | Successful technique uses | Distinct technique contexts |
| --- | ---: | ---: | ---: | ---: |
| Practiced | 3 | 2 | — | — |
| Proficient | 7 | 3 | 2 | — |
| Mastered | 12 | 3 | 2 | 2 |

Residents can adapt, combine, and teach strategies using actions the game supports. Progress currently covers these skills and their supported techniques. Adding a new ability or recipe requires game support.

## Resources, crafting, and wishes

- **Shared resources.** A successful harvest yields one food portion and puts the source into regrowth for everyone. Ordinary food sources regrow in 65 simulation seconds, or 135 in winter. A berry planter grows its first crop and regrows in 90 seconds, or 150 in winter. The Fallen Branch Pile near camp replenishes after 38 seconds. Food and materials a resident carries are personal.
- **Berry planter.** A resident with Practiced Foraging can reserve a safe, reachable plot within 18 meters of camp after two failed harvests at known berry sources in the last 900 simulation seconds. They can have one active project and will not start another while a completed planter of theirs exists. They save a seed packet from a successful berry harvest, gather two wood bundles, and deliver the materials. Construction takes two 12-second sessions with a 5-second break. The player can cancel a worksite through its map menu and refund delivered materials. The first finished planter unlocks its Build Library blueprint. On the builder’s first harvest, they compare travel time with previous harvests if they have enough data.
- **Wish Tree.** Wishes concern food, water, or rest. A resident must go to the tree, and one unresolved wish can block another. A matching custom resource can grant the wish when that resident successfully uses it. Placement alone does not grant it, and another resident using the site cannot grant it for them. One site can grant one wish per resident. The game also supports an explicit grant through `world-updates.json`. The resident can discover that grant later by seeing the matching site. See [wish updates](../character-creator/README.md#grant-a-wish) for the file format.

## Journals, saves, and reset

| View | What the player can review |
| --- | --- |
| **Memory** | Private thoughts, intentions, and lessons. |
| **Activity** | Observable actions and their results, including failed attempts. |
| **Knowledge** | Current facts, evidence, and dated revisions. |
| **Skills** | Progress, milestones, and the evidence behind them. |
| **Conversations** | Exchanges the selected resident participated in. |
| **Relationships** | The selected resident’s familiarity and verified trust, with links to the relevant conversation and outcome. |
| **Wish Tree** | The selected resident’s wishes and where a wish was granted. |

Memory, Activity, and Conversations show today and the preceding two days by default. Feed entries use relative ages. Use **History** to look up a Valley calendar date for Memory, Activity, Knowledge, Skills, or Conversations. Selecting another resident changes the journal perspective.

The game saves to browser storage. A backup can include the Valley, current residents and their progress, builds and starter placements, and the full Character Library. Import replaces the Valley and Build Library and merges missing Character Library profiles by ID. Reset requires typing `confirmed`. It creates an empty resident roster on the original map with the saved starter layout, while preserving the Character Library and Build Library.

## Rendering and performance

Distant residents use lightweight figures that show their location and basic motion. Within 45 meters, the game loads full models for visible residents. They remain detailed until 60 meters away. Following or controlling a resident loads their full model at any distance. A full model that stays away or out of view for 15 seconds is released when no resident needs it. Vegetation uses full detail in visible regions near the camera and simpler tree canopies and shrubs farther away. Weather motion runs in the GPU, and phones can lower render resolution and precipitation density when frame times stay high. Residents continue their simulation at any camera distance.

Autosaves write new Activity and completed conversations to journal records in the same browser database. Imports and exports continue to include the full journals. Opening an older save preserves its history and moves it to the current storage layout on the next successful save.

For local profiling, open `valley.html?perf` and run `valleyPerformance()` in the browser console. It reports active model files, detailed residents, scene draw calls and triangles, pixel ratio, vegetation detail and triangle counts, precipitation particle counts, and Three.js geometry and texture counts. Geometry and texture counts show allocated objects, measured separately from browser or GPU memory in bytes.

## Implementation reference

| Rules | Source |
| --- | --- |
| Needs, scheduling, movement, decisions, projects, and wish matching | [Simulation](../character-creator/src/valley-sim.js) |
| Local calendar, seasons, and weather | [Climate](../character-creator/src/valley-climate.js) |
| Sight, evidence, and experience-based choices | [Learning](../character-creator/src/valley-learning.js) |
| Dialogue, advice verification, and practice | [Conversations](../character-creator/src/valley-conversations.js), [relationships](../character-creator/src/valley-relationships.js), [skills](../character-creator/src/valley-skills.js) |
| Planter materials, plot selection, and growth | [Crafting](../character-creator/src/valley-crafting.js) |
| Journal history and backup validation | [Journal](../character-creator/src/valley-journal.js), [backups](../character-creator/src/valley-backup.js) |

Run `node character-creator/verify-valley.mjs` from the repository root for simulation regression checks.
