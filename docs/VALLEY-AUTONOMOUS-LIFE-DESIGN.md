# Valley — Autonomous artificial life simulation

**Design review draft v1.1** · Desktop browser · Reviewed through `19c20d4`

## Decision requested

Review the proposed replacement of Valley's activity selection system with a world where residents choose their own ends and discover ways to achieve them. The first milestone worth funding is a physical feasibility test. Can one resident walk, handle a branch, lose its grip and recover on a desktop browser at real-time speed?

**Agreed direction.** Redesign the simulation around detailed physical bodies and an independent ecosystem from the outset. Preserve compatible character assets. Run only while the game is open, with pause, fast-forward and saves.

**Proposed defaults.** Start with three residents on 150 × 150 metres of terrain, one fruit-bearing species and a stream. Validate MuJoCo in WebAssembly, the world size and the update rates before committing to them. Defer the full kilometre-scale Valley, complex manufacturing and larger populations.

**Success means** a resident can find a physically valid solution for which the developer supplied no dedicated activity, remember why it worked and adapt it when conditions change.

## Why the current design limits autonomy

This assessment uses committed source. It does not establish whether any particular player session reached the AI service. Paths below are relative to `character-creator/`.

### Changes since the initial review

- `06a183b` improves timeout handling, client error messages and audit diagnostics. Use the existing error codes and audit outcomes to distinguish unavailable service, quota exhaustion and rejected output. A successful response can still yield repetitive behavior when the offered choices are narrow.
- `19c20d4` accepts an action response that repeats the selected option as its only step and normalizes that list to empty. This recovers a valid choice without expanding the model's authority.
- Six direct checks of the current validator confirmed that normalization and acceptance of a valid three-step plan. It rejected an unlisted action, four steps, a gather step and a repeated step. Neither commit changed the simulation, exploration, goal generation or planter rules.

### Remaining constraints

| Evidence | Consequence | Change |
| --- | --- | --- |
| `src/valley-sim.js` runs essentials, routines and project logic before requesting a decision | Local routines can determine behavior before the model participates | Let needs influence priorities and preserve interrupted intentions |
| `server/resident-ai/protocol.mjs` requires an offered option and limits explicit plans to three distinct steps from forage, drink and explore | The model cannot propose an unfamiliar sequence | Accept desired conditions and revisable subgoals |
| `src/valley-learning.js` samples eight directions up to 37 m away in clear daylight. The simulation offers one nearby frontier during daytime | A local search step provides little support for a distant expedition. It is not a hard travel limit | Persist destinations and navigate through successive observations |
| `src/valley-crafting.js` checks foraging level, two failed harvests in 900 simulated seconds and plots at 10, 14 or 17 m from camp | The program supplies the agricultural idea and site search | Simulate viable seeds, water, soil and plant development |
| `src/valley-sim.js` spaces model turns by 90 simulated seconds per resident and shares one pending request | Increasing simulation speed can leave local behavior dominant | Schedule reasoning at decision points and expose delays, quotas and fallback |

Keep the Character Creator, Three.js presentation, GLBs, authentication and model service where compatible. Introduce the redesigned world as a separate mode. Keep existing saves readable in the original mode and import character profiles into new worlds without importing scripted jobs.

## Walkthrough — How cultivation could emerge

A resident eats fruit and drops viable seeds. Rain wets the soil. Some seeds germinate while others dry out. The resident observes seedlings, suspects a connection with discarded fruit and moves seeds to two locations. One patch dries out. The resident tries moving water there, compares outcomes and tells a neighbor what happened.

Each step can fail. A resident may never notice the seedlings, may attribute growth to the wrong cause or may prefer gathering wild fruit. The same seed must follow the same rules whether moved by a hand, gravity or runoff.

The implementation supplies contact, transport, water flow, germination and perception. It must contain no hidden trigger for farming, automatic planter construction, guaranteed discovery or scripted explanation of the result.

## Architecture and authority

~~~mermaid
flowchart TD
  World[Physics, weather and ecology] --> Senses[Individual senses]
  Senses --> Memory[Beliefs, maps and experiences]
  Memory --> Reason[AI reasoning]
  Needs[Physiology, emotions and preferences] --> Reason
  Reason --> Goals[Persistent intentions and plans]
  Goals --> Control[Local navigation and motor control]
  Control --> World
  World --> View[Three.js and player inspection]
  Goals --> View
~~~

A dedicated worker owns the simulation clock, seeded randomness and world state. Three.js reads snapshots and interpolates poses. The same core runs without rendering for tests. Player interventions enter through explicit simulation commands and appear in the event log.

| Layer | Initial cadence | Responsibility |
| --- | --- | --- |
| Physics | 200 Hz fixed steps | Contacts, joint forces, momentum and collision |
| Motor coordination | 10–30 Hz | Balance targets, footsteps, reach and grip, with feedback at each physics step |
| Local planning | 1–5 Hz | Route, progress and feasibility checks |
| Ecology | Slower simulated-time intervals | Water, heat, nutrients and biomass transfers |
| Cognition | Significant events | New goals, hypotheses, conversation and reconsideration |
| Presentation | 30–60 frames per second | Interpolation, camera and inspection |

### Physical world and independent ecology

- Represent objects through geometry, mass, friction, elasticity, strength, connections and damage. Include heat capacity, moisture, nutritional energy or viability where relevant. A branch can support weight or act as a lever through the same contact model.
- Begin with hills, flat soil, stones, wood, a stream and one-metre soil cells. Track precipitation, runoff, infiltration, evaporation, temperature, shade, seasonal light and nutrients. Use bulk water transfers and surface flow as approximations.
- Track seed reserves, roots, biomass, health, maturity, fruit and dispersal. Apply species-specific growth requirements. Dead organic matter decomposes and returns nutrients. Derive visible growth from biological state.
- Account for material and energy transfers, including explicit boundary inputs and losses. Filling a container removes water from its source. Fragments retain material from the original object. Eating transfers available energy and leaves appropriate waste.
- Tick ecology with zero residents. Eliminate harvest respawn timers from the new mode. Unsupported material reactions remain unavailable until their underlying rules exist.

### Embodied residents

Map the existing Mixamo skeleton to articulated rigid bodies with collision shapes, mass distribution, joint limits, torque limits and fatigue. Drive visible bones from the physical pose. Use existing animations for reference motions and offline controller training.

Start with standing, disturbance recovery, turning and walking. Add reaching, two-handed coordination, contact-based gripping, pushing, pulling, carrying and releasing. A load beyond grip capacity must slip. A blocked or unstable stance must affect the attempt. Report contact loss, effort and displacement to the resident.

Energy expenditure, hydration, nutrition, pain, injury, exposure and fatigue affect capability and motivation. Track discomfort continuously. Let residents weigh rest against competing commitments and resume interrupted projects.

### Individual minds and social learning

Each resident perceives through sight, sound, touch, body position and internal sensations. Build a personal map from visible terrain, landmarks and attributed reports. Keep unknown terrain unknown. Plan long journeys through intermediate waypoints, estimating supplies, terrain costs and the return route. Reconsider routes when observations contradict the map.

Curiosity, fear, comfort, companionship, trust, personality and remembered commitments compete with physical needs. Residents can maintain several intentions, suspend them, revise them or give them up. No mandatory meal or sleep schedule selects their next activity.

Persist episodes, factual beliefs, spatial knowledge, procedures, relationships, future commitments and untested hypotheses. Record sources, confidence and contradictory observations. Store successful techniques with their conditions and expected effects, then verify them again on reuse.

Assume basic human movement, language and object recognition. A language model may already know how farming works. Treat its suggestions as hypotheses until supported by local evidence. Distinguish independent observation, prior inference and testimony when evaluating discovery.

Residents can demonstrate, teach, request help, negotiate, disagree and coordinate work through observable communication. One resident's report changes another's beliefs without copying private memory. Settlements, specialization and trade are possible future outcomes with no required progression.

## Cognitive service contract

Add a versioned decision route alongside the current option-based protocol. Retain authentication, auditing, quotas and a provider adapter initially backed by DeepSeek. Keep the following boundaries explicit.

| Interface | Meaning and authority |
| --- | --- |
| Observation | Simulation supplies sensed conditions, visible objects and internal signals |
| Belief | Resident stores a proposition, confidence, source and evidence |
| Intention | Model proposes a desired condition and how the resident could recognize it |
| Plan | Resident maintains revisable subgoals, dependencies and progress across turns |
| InteractionRequest | Planner requests a grounded motion or interaction with an observed target |
| MotorCommand | Local controller supplies bounded joint targets and forces |
| Outcome | Simulation measures consequences. Perception filters what the resident learns |
| Experience | Memory associates attempts, perceived results and revised beliefs |

Preserve the existing timeout ordering across the provider, Lambda, gateway, development proxy and browser. Extend diagnostics to trace which local routine took priority, which options were offered, whether a request was sent and which interaction actually ran. Compare these traces before and after introducing the new route.

Request reasoning on meaningful discoveries, obstructions, failed attempts, conversations or completed intentions. Continue validated local work between requests. Recheck targets and current circumstances when responses arrive. Discard stale responses after possession, reload or a superseding intention.

Reject invented entities, direct world edits, arbitrary executable code and model-declared success. On invalid responses, quota exhaustion or outages, continue feasible work and maintain balance or rest safely when blocked. Keep physics and ecology running. Show request counts, provider availability, waiting time and fallback reasons.

## Player experience and persistence

Let the player follow or temporarily possess a resident, inspect environmental conditions and introduce physical objects. Show the current intention, attempted interaction, observed result, relevant evidence and unfinished commitments. Separate player knowledge from resident perception.

For example, the inspector might show a resident seeking water, following a stream upstream and recalling a muddy bank. A clearer upstream source remains an untested belief. A previous project to move branches remains suspended.

Support pause, normal speed and target 2× and 5× playback. Advance additional fixed steps as capacity permits. Show achieved speed and slow playback when overloaded. Pause simulated time and suspend response application while paused. Do no offline catch-up.

Keep versioned IndexedDB snapshots and automatic checkpoints separate from legacy saves. Preserve clock, random state, bodies, controller state, objects, ecology, memories, relationships and intentions. On restore, invalidate pending network work and reassess outstanding decisions. Record model responses for reproducible replay.

## Delivery gates

| Phase | Deliverable | Evidence required before expanding |
| --- | --- | --- |
| 1. Physical foundation | Headless worker, terrain, objects, fixed clock and diagnostics | Repeatable collision, friction and transfer tests plus browser timing baseline |
| 2. Embodiment | One physically controlled resident | Walk uneven ground, recover from a push, carry a branch and lose an excessive load |
| 3. Ecology | Water, soil and fruit-bearing plants | Multiple unattended lifecycles, including dispersal and decomposition |
| 4. Cognition | New service contract, personal map and persistent goals | Pursue a destination over 75 m away, detour around an obstruction and resume after sleep |
| 5. Learning | Experiments, evidence and reusable techniques | Revise a failed approach and apply a learned relationship in a changed setting |
| 6. Social behavior | Three independent residents | Communicate a discovery that another resident independently tests |
| 7. Integration | Player controls, inspection, saves and performance tuning | Multi-day sessions with persistent consequences and measured inference cost |

## Verification and review risks

Use deterministic headless scenarios for physical rules, recorded model outputs for integration tests and repeated unscripted trials across seeds for autonomy. Report trial counts, failures, time to discovery and examples of alternate solutions. Keep test instructions out of live resident prompts.

- **Causality.** Compare viable and nonviable seeds in wet and dry soil, with and without residents. Verify that moving water changes both source and destination and that depleted resources require real regeneration.
- **Authority.** Submit fabricated successes, hidden targets and stale commands. Verify no unauthorized state changes or private knowledge leaks.
- **Continuity.** Disconnect the model, exhaust quota, pause during inference and reload mid-carry. Compare resumed outcomes against recorded runs. Verify legacy saves remain untouched.
- **Emergence.** Separately test whether a resident can physically relocate seeds and whether unprompted residents ever choose to do so. Inspect the action vocabulary and prompts for embedded solutions.
- **Performance.** Record hardware, frame times, physics step time, memory, achieved simulation speed and requests per simulated day. Compare one and three bodies before scaling the map.

The largest unknowns are stable humanoid control, reliable hand contact, browser throughput and inference demand. If the first body cannot meet the real-time target, profile contacts, simplify collision geometry and retune control before adding residents. Keep physical failure observable. Larger worlds and higher acceleration remain contingent on measurements.

Reviewers should decide whether the physical prototype demonstrates credible control, whether the evidence distinguishes discovery from prior model knowledge, and what device and inference budget should govern expansion.
