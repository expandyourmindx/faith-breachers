# AGENTS.md: Faith Breachers

Single source of truth for every coding agent on this repo (Antigravity/Gemini and Claude Code).

## Rules

- Read this file before inspecting or editing anything. Update it before finishing a pass.
- Do not create a `CLAUDE.md` with its own rules. If one exists, its only content must be `@AGENTS.md`.
- Do not break the reliquary stencil portal, the crossing transition, or the post-exit collider and mist behaviour. See "Reliquary portal" below.
- No hardcoded gameplay numbers. Tuning goes in `src/game/gameConfig.ts` and gets a slider there.
- Target 60 FPS: no per-frame allocations, and no shader compiles during a run.
- Run `npm run build` (`tsc && vite build`) before reporting done.
- The GitHub repo is public. Add every new third-party model to `CREDITS.md` before committing it, and keep `Reference Images/` out of git.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Vite dev server, including the `/__*-save` routes that write tuning JSON into `src/` |
| `npm run build` | Type-check and bundle |
| `npm run sim` | Headless balance check. Run it after changing weapon, upgrade, XP, enemy or crate numbers |

Stack: Three.js r170, TypeScript, Vite. There is no test suite. `lil-gui` comes from `three/examples/jsm/libs/lil-gui.module.min.js`, not a separate dependency.

## Module map

`src/main.ts` creates everything, wires callbacks, and owns the frame loop, player HP, menu flow and warm-up.

| Path | Role |
| --- | --- |
| `src/game/runState.ts` | `RunState`: phases, allowed transitions, events, run stats |
| `src/game/objectives.ts` | `ObjectiveSystem`: altar, capture, relic, exit breach, extraction |
| `src/game/gameConfig.ts` | `GameplayConfig` defaults, slider definitions, `xpToNext`, `scaleByTime` |
| `src/game/weapons.ts` | Weapon list, rarities, crate rolls |
| `src/game/loadout.ts` | `Loadout`: held gun, ammo, reload, upgrade stacks, `computeWeaponStats` |
| `src/game/upgrades.ts` | Stat upgrade list and draft rolls |
| `src/game/powers.ts` | Power list, the levels that offer one, power rolls |
| `src/game/relics.ts` | Relic list with rarities, drop rolls, and `RelicStash`: one player's shelf and the relic they carry |
| `src/game/timeline.ts` | The clock: the timeline table and how it blends between rows |
| `src/game/waveDirector.ts` | `WaveDirector`: run time to spawn rate, limits, pushes and breathers |
| `src/game/poiCaptures.ts` | `PoiCaptureSystem`: POI rings, crates, floating guns |
| `src/game/enemyTypes.ts` | Table of walking enemies (Host, Tough, Quick), and crowd contact damage |
| `src/game/gasZone.ts` | `GasZone`: closing circle and gas damage (no rendering) |
| `src/game/savedGameplay.json` | Saved tuning overrides, written by the Dev Mode panel |
| `src/game/settings.ts` | `SettingsStore`: player settings, presets, persistence |
| `src/ui/menu.ts` | Main menu, settings, pause and end screens |
| `src/ui/playerHud.ts` | HP, level/XP, ammo, objective, progress bar, gas status |
| `src/ui/upgradeDraft.ts` | Level-up screen |
| `src/ui/weaponCard.ts` | Pickup card beside a crate's gun |
| `src/ui/timelineEditor.ts` | Timeline table, time skip and live run stats, beside the dev panel |
| `src/ui/devPanel.ts` | Backquote lil-gui panel: quick tests and gameplay tuning |
| `src/ui/hud.ts` | Telemetry, F1 world panel, crosshair, stamina/dash, flashes |
| `src/ui/controls.ts` | First-person movement, look, pointer lock, shake |
| `src/ui/atmosphereStudio.ts`, `soundPanel.ts` | F4 and F5 dev studios |
| `src/world/reliquary.ts` | Start room, its windows, and the stencil portal |
| `src/world/hqLayout.ts` | The HQ as data: rooms, walls, doors, windows, terrace parapets. No Three.js |
| `src/world/relicShelf.ts` | `RelicShelf`: a player's shelf of niches, stand-in relic models, picking a niche, its `[E]` prompt |
| `src/world/hqBuilder.ts` | Turns the layout into merged wall, floor and ceiling meshes, and collider boxes |
| `src/world/elsewhere.ts` | The Order's sunny world outside the Reliquary's windows: sky, citadel, the siege of Heaven |
| `src/world/xpShards.ts` | XP shards: drop, float, merge, fly to the player |
| `src/world/obeliskAltar.ts` | Altar, capture ring, lightning, relic visuals |
| `src/world/poiCrate.ts` | Crate, ring and beacon visuals |
| `src/world/exitBreach.ts` | Exit placement search, portal, cyan beacon |
| `src/world/objectiveShaders.ts` | Shared ring and light-column shaders |
| `src/world/chunkManager.ts`, `biomes.ts`, `obeliskPath.ts` | Terrain chunks, sampling, layout and the Obelisk |
| `src/world/rockWalls.ts` | Rock walls: placement, distance, height, and ways around them |
| `src/world/terrainConfig.ts` | Proportions of the ground, battlefields, walls and lanes |
| `src/world/collision.ts` | Colliders, plus `isAreaClear(x, z, radius)` |
| `src/world/atmosphere.ts`, `sharedFog.ts`, `valleyMist.ts`, `godRayPass.ts` | Sky, lights, shadows, fog, mist, god rays |
| `src/world/gasBoundary.ts` | Gas visuals. Follows `GasZone.circle` and hugs the terrain |
| `src/enemies/hostSystem.ts` | The horde: spawning, walking, contact, collapse. `HostSystem` |
| `src/enemies/hostModel.ts` | The robed figure, built in code, and its sway/collapse shader |
| `src/enemies/shotTargets.ts` | `shootThrough`: one bullet through any mix of enemy systems, carrying leftover damage on |
| `src/enemies/throneAngel.ts` | Wheels: patrols, rams, `startWave` |
| `src/enemies/ramFlare.ts` | The glow that warns of a ram |
| `src/player/powers.ts` | `PlayerPowers`: melee and what each power does. One per player |
| `src/player/relics.ts` | `PlayerRelics`: what each relic in effect does in a run, and `[G]`. One per player |
| `src/player/viewmodel.ts`, `ballistics.ts` | Arms, guns and their animations; hitscan |
| `src/player/armRig.ts` | Arm bones, pose types, and `ArmSolver`, which bends an arm to reach a hand's place |
| `src/player/clips.ts` | Gun animation clips: data, compiling, and sampling without allocations |
| `src/player/rigStudio.ts`, `rigTimeline.ts` | F3 Rig Studio: posing the gun and hands, and the animation timeline |
| `src/audio/engine.ts`, `events.ts`, `config.ts` | Buses, user volumes, `audioBus` events, volume and voices per event |
| `src/audio/runSounds.ts` | Turns run events and menu clicks into sound events |

The rule of thumb for `src/game/`: `loadout`, `upgrades`, `weapons`, `relics`, `timeline`, `waveDirector`, `enemyTypes` and `gasZone` never import Three.js, so `scripts/simulateBalance.ts` runs the real code.

## Run state machine

```
menu -> reliquary -> explore -> holdout -> relic_dropped -> extract -> victory -> menu
any live phase -> dead -> menu        any live phase -> menu
```

| Phase | Entered when |
| --- | --- |
| `menu` | Page load, Return to Menu |
| `reliquary` | Enter the Reliquary. Resets time, kills, level, XP and progress |
| `explore` | Player crosses the breach. The run clock starts |
| `holdout` | `[E]` at the altar. Sends an opening wave; spawning runs without breathers |
| `relic_dropped` | `captureProgress` reaches 1. Lightning strike |
| `extract` | Relic picked up (walk-over or `[E]`). Exit breach spawns and the gas closes on it |
| `victory` | `extractProgress` reaches 1 |
| `dead` | HP reaches 0 |

Change phase only through `run.transition(to)`; invalid edges are ignored with a console warning. The pause menu and the upgrade draft are not phases: the phase stays live while the simulation gets `dt = 0`.

### Events: `run.on(event, listener)` returns an unsubscribe function

| Event | Payload |
| --- | --- |
| `phase:change` | `{ from, to }` |
| `player:kill` | `{ kills }` |
| `player:levelup` | `{ level }` |
| `poi:captured` | `{ name }` |
| `breach:spawn` | `{ x, y, z }` |
| `run:end` | `{ result, timeSec, kills, level }` |

### Hooks for the next pass (not implemented yet)

- **Adaptive music:** subscribe to `phase:change`, and read `director.pushing` for combat intensity.
- **Placeholder sounds:** every `placeholder_*.wav` comes from `scripts/makePlaceholderSounds.py`, and the ram sounds from `scripts/makeRamSounds.py`. See "Sound" below.

## Core loop rework (in progress)

Five phases; stop after each for the user to test. **1 Host, 2 XP shards, 4 the clock and 5 POIs: built.** 3 Wheel: the planned rework is dropped because the user likes it as it is; the knockdown on death is built. 5 POIs: longer fights, and crates that evolve powers. More guns: the shotgun and rifle are built; an LMG and throwables are next.

- Goal: get strong faster than the world does. Early scared, middle holding your own, late ridiculous.
- No glows, sparkles or bloom on anything new. 60 FPS on integrated graphics with hundreds of enemies.
- Co-op comes later: new code takes a list of players, never one hardcoded player.

## Progression and balance

- **Guns:** one at a time. Semi-automatic fires once per click, automatic while held. An empty magazine reloads by itself. Each gun should make a different way of playing work, not just be stronger:

  | Gun | Role |
  | --- | --- |
  | Mannlicher | Steady all-rounder, never Common in a crate |
  | MP-18 | Aim at whatever is closest and hold |
  | Double Barrel | Wide, flat oval of pellets, two shells, short range. Poor against stragglers, best against a packed crowd |
  | Vetterli | Slow, and every round goes through everyone in line. Rewards finding the line |

- **Guns that kill many at once** need their own `shardsPerRoundKey` (Harvest) and `refillKillsKey` (Last Rites+), or they never have to reload.
- **XP:** only from shards. A kill gives none; the enemy drops one where it died, worth its `*Xp` value. Shards never expire, and above `shardMergeAt` the farthest merge without losing value. Level `n` costs `xpBase + xpStep * (n - 1)`. `maxLevel` is the hard limit on a build, so do not add XP bonuses.
- **Draft:** most levels offer three stat upgrades, always one offence and one survival while both remain. Picks add to the base value and never multiply each other, and every upgrade has a cap. A run fills about half the list, so builds differ.
- **Powers:** `powerLevel1`-`3` (5, 12, 20) offer three powers instead. A power must give the player a new move, not a bonus. Hammerfall's endless bounce is left in on purpose for now, for the user's friends to find; do not patch it until asked. Six exist: Last Rites, Empty Hand, Battering Ram, Hammerfall, Harvest, Return to Sender.
- **Evolutions:** a crate that still holds the gun it opened with can evolve one owned power instead (`Q`). Each power evolves once, and that uses the crate up. This is what keeps POIs worth a detour after the first good gun. Check with `loadout.hasEvolved(id)`. One that is not plain to see in the world needs a sign on the HUD: gold ammo count for rounds that go through everyone, a jump and `power:refill` for anything given back.
- **Relics (the meta loop, like Tarkov):** each player has a shelf of relics (`RelicStash`, `localStorage` `fb-relics-v2`), with any number of copies of each. A run starts in the player's cell, facing their shelf: `[E]` on a niche takes that relic, on the one in hand puts it back. The relic in hand is already in effect inside the HQ, so it can be tried. It only leaves the shelf at the crossing (`takeChosen`, in `onCrossPortal`), and nothing is chosen at the start of the next run. Extracting brings it home plus the altar's relic, which is marked `fresh` and turns in its niche until taken; dying, quitting or closing the page after the crossing loses it.
  - **Rarity** belongs to the relic and never changes: Common, Rare, Epic, Legendary. The altar rolls a rarity by `relicWeight*`, then a built relic of it. Rarities with nothing built yet are skipped, so for now drops are only Epic or Legendary.
  - `RELICS` lists every planned relic so a shelf can show a slot for each; `built: false` ones never drop.
  - **Co-op:** each player brings their own stash from their own machine, and gets their own `PlayerRelics`.
  - `[G]` uses every relic in effect that has a move.
  - **Seraph's Feather** (Legendary): `seraphAirJumps` more air jumps, glide while holding Space (`controls.glideFall`), Hammerfall counts the fall `seraphSlamMult` times as high.
  - **The Severed Halo** (Legendary, `[G]`): flies `haloRange` out and homes back to the player, hitting Hosts under it every `haloTick`. Its mesh stays in the scene, hidden, for the warm-up.
  - **Last Trumpet** (Legendary, `[G]`): one blast that kills Hosts and wheels within `trumpetRadius` and knocks down beyond. Starts charged; each wheel killed adds `trumpetPerWheel`.
  - **Bloodied Grail** (Legendary): healing past full HP becomes a shield (up to `grailShieldMax` times max HP, fading at `grailDecay`) that takes hits before HP. The gas goes through it. Kill heals work in the gas, level-ups no longer heal.
  - **Wheel of the Ophanim** (Epic): a dead wheel's rings can be walked over (`ophanimPickup`). Up to `ophanimMaxRings` spin around the player and hit Hosts every `ophanimTick`; each wheel's worth adds `ophanimTime` seconds, up to `ophanimMaxTime`. When time runs out they drop for good. A ring is picked up only once (`spent`, drawn darker). Rings do not hurt live wheels. The rings are the wheel system's own fallen rings (`claimRings`, `setOrbit`, `releaseRings` in `throneAngel.ts`), so they cost no extra draw calls.
  - Next: the Reliquary hub, then the Epic, Rare and Common relics.

## The Reliquary (in progress)

The HQ of a militarized religious order bent on dethroning God, in a universe of its own. Phases, each tested by the user:
0. **Built:** the breach's sliding black slab (the room's own walls past the portal plane) is clipped away.
1. **Built:** lancet windows in the nave onto `Elsewhere`: a sunny land under a deep blue sky, the citadel's terraces and towers, iron siege towers and chains running up into a gold cloud bank (Heaven) over the left windows, airships. Sunlight from the right windows falls on the nave floor.
2. **Built:** rooms as data (`hqLayout.ts`). Walls, floors, ceilings, floor height (`getFloorY`), colliders and the world-prop exclusion all come from the lists; the nave keeps its hand-built stairs, vault and windows. Behind the nave: Muster Hall, War Room (west), Armory (east), four cells, the Sanctum approach and the tall Sanctum. Doors out of the muster hall onto two walkable terraces along the nave, closed off before the breach so nobody walks around to it. Everything is on the nave's lower floor. To add a room: a rectangle in `HQ_ROOMS`, its walls with openings in `HQ_WALLS`; doors leave gaps in the colliders, windows do not.
3. **Built:** cell I holds the player's relic shelf (`HQ_CELLS`, `RelicShelf`): a stone case with one row per rarity, Common at the bottom, a plaque per niche in its rarity's metal (iron, silver, violet enamel, gold), up to three stand-in models of each relic owned. A warm lamp (`shelfLamp`) hangs over it, as the cell's window never gets the sun. The run starts in the cell; the menu picker is gone. Cells II-IV get shelves with co-op.
4. The war table (this run's map), the armory display, the terrace.
5. Sound.
6. Props, from models the user collects into `public/models/hq/`. Each needs its source and licence in `CREDITS.md`; no CC-BY-NC.
- **Clashes:** Harvest keeps the magazine full, Last Rites and Empty Hand want it empty. `clashes` in `POWERS` puts a warning on the card.
- **Damage carries over:** what a kill does not use hits the next enemy in line, so damage is never wasted on Hosts.
- **Kills not made by a bullet** must go through `creditKills` in `main.ts`, or they give no heal and do not count.
- **The clock:** the run's time drives the horde, never the player's level. Each row of `timeline` sets the limits and shares at one minute. The order is Hosts, Quicks, the wheel, Toughs. It gets harder through numbers first; health only rises after 10 minutes. Goal: still holding at 10 minutes, overwhelming by 12.
- **Packs:** walkers come from `hostFronts` directions at a time, and one side stays open as a way out. Nobody rises in view closer than `hostSpawnSeen`.
- **Hosts:** walk straight at the nearest player and hurt by touch, every `contactInterval`, harder the more of them touch. Either starting gun kills a Host in one hit until the timeline raises health. Contact gives no i-frames. Any left behind return ahead of the player.
- **Wheels:** rare (`wheelShare`, and the timeline's limit), fast and dead in two shots: a priority target. Do not change their count, speed, health or rams without asking. One shot dead knocks over the Hosts around it (`HostSystem.knockDown`, `wheelBlast*`), which cannot hurt or block anyone until they get up. Damage rises with the clock, health never does. Patrols are off by default (`exploreEnemyPatrols`).
- **Pushes** alternate with the timeline's breathers, except in the holdout and inside a POI ring.
- **Rams:** a wheel winds up (`windupTime`), locks its aim for the last `ramLock` seconds with a white flash, lunges in a straight line, then sits stunned. Only `ramSlots` may ram at once; the others circle at `standoff`. It aims along the player's path, curves included, so changing course after the flash is the only dodge. Those values are in the F1 enemy panel (`savedEnemy.json`).
- **Captures:** at a POI, enemies that die inside the ring fill the bar. At the Obelisk, kills made while the player stands in the ring do. Time adds a trickle, and it never drains. No objective should make the player stand still.
- **Crates:** every POI except the Mega Statues. Rarity is rolled first, then a weapon allowed at that rarity.
- **Gas:** closes on the altar once it is lit, then on the exit. `gasMainRun` also closes it slowly from the start; it is off. It ignores armor and blocks on-kill healing. Enemies ignore it.

The sim does not model powers or evolutions. `npm run sim` compares builds: random picks should mostly keep up ("time swarmed" under about 10%), and no upgrades should be overrun. Its DPS column says little about Hosts, which die in one hit. "Overrun at" is when a build stops keeping up if it never lights the altar: aim for 10 minutes without upgrades and 11-13 with them.

### Adding a walking enemy

Add a row to `HOST_TYPES` and its health, speed and damage keys with sliders in `gameConfig.ts`, then a share in `HostSystem.rollGroup`. An enemy that behaves differently gets its own system implementing `ShotTargets`, listed in `shotTargets` in `main.ts`.

### Adding a power

Add it to `PowerId` and `POWERS` with the text for its evolution, its numbers and sliders to `gameConfig.ts`, and its effect to `PlayerPowers` (or `Loadout` if it only changes the gun). The draft, HUD and dev panel pick it up from the list.

### Adding a weapon

1. Put the GLB in `public/models/<id>.glb`.
2. Add its stat keys and sliders to `gameConfig.ts`, and an entry to `WEAPONS`.
3. Pick it in Rig Studio (`F3`). It starts with the pose of the gun in hand; "Turn model 90°" if the barrel points the wrong way.
4. Pose it and save. **How guns look and feel in the hand is the user's to decide:** build the tools, do not tune poses.
   Optional in its profile in `savedRig.json`: `modelPitch`, `hide` (loose parts in the file), `bolt` (slides after each shot), `hinge` (swings open on reload).
5. Optional in `WEAPONS`: `scatter` for pellets, `piercingWidthKey` for rounds that go through everyone.
6. Check its licence (`asset.extras` in the GLB). The gun models are CC-BY-4.0 and still need a credit in the game: Mannlicher by DoubleyouW, MP-18 by Szymon Kardaczynski, Double Barrel by Ryan_Nein, Vetterli by Mateusz Woliński. `ww1_stielhandgranate_stick_grenade.glb` by Astrien is CC-BY-NC, so it cannot be in a game that makes money. It is not used or committed. **The arms (`fp_arms.glb`, by DJMaesen) are CC-BY-NC too** and must be replaced before the game makes money.

### Rig Studio

- A profile holds the gun's place (`gun`), both hands (`hands`) and finger bends (`bones`). A hand with `onGun` is stored in the gun's own units and follows it everywhere; a free hand is stored in the arms' space. Shoulders and elbows are never stored, only the elbow's swing.
- The world is frozen while it is open. It draws its own frame, except in the game look (`L`).
- It changes light values and reflections while it draws (`withStudioLight`) instead of adding lights.
- Saving does not reload the page (`handleHotUpdate` in `vite.config.ts`).
- **Clips:** `clips` in a profile replaces the built-in fire, reload, melee or equip move of that gun. Without one, the built-in move plays. A part (bolt, barrels, magazine, trigger) without keys keeps its built-in motion too.
- Key times run from 0 to 1. Every clip ends at the resting pose, and `at: null` means that pose. Gun keys are offsets from it, so clips survive a new pose.
- A reload clip lasts as long as the gun's reload, upgrades included. A fire clip is cut to the time between shots. Neither changes game rules: ammo and damage never read a clip.
- While a clip is shown in the studio, `viewmodel.profile` is the pose at the playhead. Use `restProfile` for the saved gun.
- A `held` magazine key makes it follow the left hand until the next key.
- Sound markers emit `player:foley` with a sound from `ALL_FOLEY` (`public/audio/foley_*`). A reload clip with markers does not play the built-in reload sounds.
- Next step, after the user has tried this: sliders per gun for kick, sway, bob and weight. The gun's recoil value still scales only the built-in fire move and the camera kick.

## Sound

- An event such as `enemy:kill` plays a random file from `public/audio/enemy_kill/`. Files are picked up on page load, no code needed.
- **To replace a placeholder:** drop your files in the folder and delete its `placeholder_*.wav`. The script skips folders that hold other files.
- A gun with a folder `player_fire_<weapon id>` uses it; the rest share `player_fire`.
- `player:reload_end` and `player:slam` are second sounds of `player:reload` and `player:land`.
- Volumes: defaults in `config.ts`, tuned values in `savedAudio.json` through the F5 panel. The saved master volume is 0.02. The file wins over the browser's copy (`savedConfig.ts`), so volumes tuned on another PC arrive with a git pull.
- Left silent on purpose: `player:shot`, `player:sprint_stop`, `shot:*`, `world:*`.
- Sounds only load from the dev server. A production build strips WAVs and has no manifest, so it is silent.

## Terrain and movement

- **Shape:** calm, wide ground with a few huge rock walls. The walls carry the drama, so do not add bumps underfoot. Trenches and craters only appear where the trench biome dominates.
- **Walls:** separate ellipses, at least `wallGap` apart, so there are no dead ends. `buildKeepOpen()` in `biomes.ts` keeps the road, spur trails, railway, POIs, spawn, Obelisk and the view to it clear. A new POI or road must be added there.
- **Coverage:** lanes win over coverage. About 15% of the map fits, plus the rim. `wallCoverage` is an upper limit.
- **Tuning:** F1 World panel for coverage, height and hills, F1 movement panel for air control and slope limits, `terrainConfig.ts` for the rest.
- **Height:** use `sampler.groundHeight()` for anything that stands on, hits or moves over the ground. It reads the drawn mesh. `sample()` is the generator: slower, and up to several meters off at sharp edges.
- **Placement:** check `sample().wallDistance` (or `sampler.walls.distance()`) before placing anything. It is negative inside rock.
- **Player:** feet stick to downhills, air speed is kept, and `slideAlongWalls()` turns a step into steep ground into a glide. Every slope meant to be walked must stay under `maxSlopeAngleDeg`.
- **Enemies:** when a wall blocks the line to the player, each one picks the shorter way and keeps it (`wall`, `wallSide`). After rubbing against rock it backs off to open ground.

## Player Mode and Dev Mode

The mode lives in settings (`mode`) and sets `body.mode-player` or `body.mode-dev`. Player Mode hides telemetry and dev panels, blocks the dev keys, ignores the F1 resolution overrides, and clears god mode and fly mode.

| Key | Action | Mode |
| --- | --- | --- |
| `E` | Activate altar, take relic, swap guns | Both |
| `Q` | Evolve a power at a crate | Both |
| `G` | Use your relic (Halo, Trumpet) | Both |
| `R` / `F` | Reload / melee | Both |
| `Esc` | Pause and settings | Both |
| Backquote | Run Tuning panel | Dev |
| `F1`-`F5` | World panel, HUD, rig, atmosphere, sound | Dev |
| `1` / `2` | Spawn 5 wheels / 100 mixed Hosts | Dev |
| `3` / `4` / `5` | Kill all / full HP / god mode | Dev |
| `K` | Restart the run | Dev |

Quick tests in the Run Tuning panel: skip to holdout, instant 100% capture, respawn exit breach, level up to a target, open the nearest crate, skip time, skip a gas stage, pull in every shard, kill the nearest wheel, switch each power and evolution on or off, hold any gun at any rarity, spawn a crowd of any Host type, switch any built relic on or off for this run (Try a Relic), and add relics to the shelf (Fill the Shelf). `window.__FAITH_RUN__` exposes the `RunState` in the console.

## Settings (`localStorage`: `fb-settings-v1`)

| Key | Values |
| --- | --- |
| `mode` | `player`, `dev` |
| `resolution` | `low` 0.75, `medium` 1.0, `high` min(devicePixelRatio, 2) |
| `shadows` | `off`, `low` 1024, `high` 2048 |
| `postFx` | Boolean: mist, bloom, god rays, cinematic pass |
| `interiorSun` | Boolean: the Reliquary's sun as a real shadowed light. Off, or shadows off, falls back to painted light patches |
| `grass` | `low`, `medium`, `high` (`GRASS_FRACTION`) |
| `fov` | 70-105 |
| `masterVolume`, `sfxVolume`, `musicVolume` | 0-1; music also covers ambience |
| `mouseSensitivity` | Multiplier |

To add one: extend `GameSettings` and its default, add the control in `menu.ts`, and apply it in `applySettings()` in `main.ts`.

## Gameplay config (`localStorage`: `fb-gameplay-saved-v1`)

Later sources win: `DEFAULT_GAMEPLAY_CONFIG`, then `savedGameplay.json`, then `localStorage`.

| Key | Default | Meaning |
| --- | --- | --- |
| `altarInteractRadius` | 5 | `[E]` range at the altar |
| `host*`, `tough*`, `quick*` | | Health, speed (m/s) and damage per type; Host groups, spawn ring, spacing |
| `contact*` | | Contact damage: gap between hits, crowd bonus and limit |
| `timeline` | | The clock, one row per point in time. Edited in the table, not with sliders |
| `rampMinutes` | 10 | When every other `Min`/`Max` pair reaches its `Max` |
| `hostFronts`, `hostFrontGapDeg`, `hostFrontSec` | 3, 110, 28 | Directions at once, the open side, seconds until they change |
| `hostSpawnSeen` | 90 | Closest a walker may rise in plain sight |
| `wheelShare` | 0.02 | Wheels per walker spawned |
| `wheelBlastRadius`, `wheelBlastPush`, `wheelBlastDown` | 14, 14, 2 | Knockdown around a dying wheel: meters, m/s, seconds. Keep the radius above the wheels' `standoff` |
| `hordeStartDelay` | 6 | Quiet seconds after leaving the reliquary |
| `captureKillsMin` / `captureKillsMax` | 60 / 300 | Kills in the ring to capture, start to late |
| `captureIdleSec` | 180 | Seconds to capture without any kills |
| `captureRing` | 35 | Ring size |
| `relicPickupDelay` | 1.25 | Seconds before the relic can be taken |
| `relicPickupRadius` / `relicInteractRadius` | 3.2 / 6 | Walk-over / `[E]` range |
| `exitBreachMinDist` / `exitBreachMaxDist` | 120 / 200 | Exit distance from the Obelisk |
| `exitBreachRadius` | 4.5 | Extraction zone |
| `exitBreachClearance` | 6 | Prop-free radius around the exit |
| `extractionChannelDuration` | 3.0 | Seconds to extract |
| `extractionDecayMultiplier` | 2.0 | Decay speed after leaving the zone |
| `playerMaxHp` | 100 | Starting HP |
| `exploreEnemyPatrols` | false | Seed wheel patrols at run start |
| `starterWeaponId` | `mannlicher_m1896` | Weapon at run start (no slider) |
| `maxLevel`, `xpBase`, `xpStep`, `levelUpHeal` | 25, 5, 6, 5 | Level curve, in XP |
| `hostXp`, `quickXp`, `toughXp`, `wheelXp` | 1, 1, 6, 20 | Shard value |
| `shardPickupRadius`, `shardPullSpeed`, `shardMergeAt` | 4.5, 42, 350 | Shard pickup. Pull speed must stay above the player's top speed |
| `killHealOn`, `killHeal` | true, 0.1 | HP per kill for everyone. Blood Tithe adds to it |
| `pistol*`, `smg*`, `shotgun*`, `rifle*` | | Damage (per pellet), shots/s, magazine, reload, recoil per gun |
| `shotgunPellets`, `shotgunSpread*`, `shotgunRange`, `rifleWidth` | 12, 13° / 4°, 32, 0.25 | Pellets and their oval, how far they reach, how wide a rifle round hits |
| `*ShardsPerRound`, `*RefillKills` | | What Harvest and Last Rites+ ask of the shotgun and rifle |
| `up<Name>`, `up<Name>Max` | | Bonus per pick, and how often it can be picked |
| `pushDuration` | 25 | Seconds per push. Breathers are in the timeline |
| `enemyLeashDistance` | 130 | Hunters further away rejoin near the player |
| `holdoutWave*`, `holdoutSpawnMult`, `holdoutCapMult` | | Holdout pressure on top of the timeline |
| `ramSlots*`, `ramInterval*` | | Rams at once, and seconds between them |
| `poi*`, `crate*`, `rarityWeight*`, `*DamageBonus` | | POI rings, crate odds, rarity bonuses |
| `powerLevel*` | 5, 12, 20 | Levels that offer a power |
| `lastRites*`, `emptyHand*`, `ramDash*`, `hammer*`, `harvest*`, `return*` | | One group per power |
| `lastRitesRefillPerRound`, `emptyHandBowlDown`, `ramDashRefund`, `hammerLaunch`, `returnPasses` | 5, 1.5, 10, 7, 2 | The evolutions |
| `melee*` | | Shove with `F`: range, push, gap between swings |
| `relicWeight*` | 55, 28, 13, 4 | Altar relic rarity odds |
| `seraph*`, `halo*`, `trumpet*`, `grail*`, `ophanim*` | | One group per relic |
| `gas*` | | Gas timings, radii and damage |

Other tuning has its own `saved*.json` beside its system. `localStorage` still wins for all of it except sound and the rig, so a pull can look as if it changed nothing. The matching `localStorage` keys are at the top of `src/main.ts`.

## Gotchas

- **Shards** are drawn twice: once normally, and once faintly where something stands in front. Keep their colors under the bloom threshold (0.82).
- **Hosts** are one draw call that is never hidden: with nobody alive it still draws one zero-size instance, so its shader stays warm. They are kept sorted nearest first, which saves a lot of overdraw up close.
- **Host collision** uses `CollisionWorld.pushOut`, a grid over the same colliders. A Host stuck far from the player drifts through props for two seconds on purpose.
- **Capture rings** are draped over the terrain when placed (`drapeRing`), at the configured radius. Changing a ring radius needs a world rebuild to fit the ground again.
- **Reliquary portal:** while `reliquary.inReliquary`, `syncWorldStencils()` patches every outdoor material to draw only where stencil equals 1. `exitReliquary()` restores them. A material cloned from a patched one inherits that state, which once made the Obelisk invisible after the crossing. `syncWorldStencils()` now detects this, so always go through it.
- **Portal clip** (`renderer.localClippingEnabled`): two planes at the breach. Room materials carry `portalClip`, dropping anything of the room past the breach (the front wall, lintel and crest reach past it). World materials carry `worldClip` while inside, dropping world geometry on the room's side: the Reliquary sits in the world, and the Mega Statues plaza runs through the room at head height. That was the old black slab sliding over the breach. Outside, `worldClip` is moved where it clips nothing but stays attached, so no shader recompiles at the crossing; the exit's sync adds no new clipping for the same reason. Clones copy planes, so syncs point them back at the live array. Custom `ShaderMaterial`s and `Elsewhere` are exempt.
- **HQ sunlight:** `hqSun` is a directional light in `reliquaryLightsGroup` (always present; intensity 0 outside). Its shadow map is drawn by `updateSunShadow` from `reliquaryGroup` alone, once per entry: the renderer's own pass ignores the shadow camera's layers, and the canyon ground above the HQ blocked all its light. It runs from an empty hook mesh's `onBeforeRender`, because three's shadow renderer crashes outside a frame's render. The sun is low in the east (`ELSEWHERE_SUN`): from behind, the HQ's tall back rooms shaded the nave. HQ meshes cast and receive shadows, so they also block the battlefield's beacon, which used to shine through the walls. Stone gets a fill in its own colour (`HQ_BOUNCE_FILL`, an emissive using its map) for bounced light. The stone is pale on purpose: the old near-black stone reflected about 2% of any light.
- **HQ space:** `toWorldXZ`, `getFloorY` and `isInsideFootprint` must use the same axes as `reliquaryGroup`'s rotation. Its `rightXZ` was once mirrored, which went unnoticed while the room was symmetric; the shelf exposed it.
- **HQ floors:** `getFloorY` returns null outside every room, and the player then stands on battlefield terrain. Every walkable spot must be inside a room in `HQ_ROOMS`. Terrace floors are drawn by `Elsewhere`, but they are rooms for the floor lookup.
- **The Reliquary's windows** look onto `Elsewhere`, not the game world: the Order's HQ is in another universe. It lives in `reliquaryGroup`, so the portal's stencil patch skips it and it hides on the crossing. Its materials draw only where the stencil is *not* 1, or its sky would cover the battlefield's sky through the breach. It draws after the room (`renderOrder` 5-6) so the depth test skips pixels behind walls. Its lighting is baked into vertex colors from `ELSEWHERE_SUN`, and the sun patches on the floor are drawn, not lit: no lights were added.
- **Shader warm-up:** `renderWarmUpFrame()` in `main.ts` draws everything once when the player enters. New meshes must already be in the scene (use `visible = false`), and passes that are skipped indoors must be forced there.
- **Compile target:** Three.js keys programs by render target output, so compile against `worldRT`, never the default framebuffer.
- **Shadow casters** without a texture can compile a depth shader mid-run, depending on draw order. Test new ones across a restart, or leave `castShadow` off as the crates do.
- **Lights:** keep the light count constant. Turn a light off with `intensity = 0`, never `visible = false`.
- **Terrain rebuilds** clear all colliders. Call `objectives.rebuild(...)` and then `poiCaptures.rebuild(...)` after each one, or the altar and crates lose their colliders and positions.
- **Run upgrades** never touch saved stats. Movement bonuses go through `controls.speedMult` / `bonusDashes`, because the F1 panel saves `controls.stats` to disk.
- **Enemy speed** is based on `controls.stats.baseSpeed`. Do not pass the upgraded speed, or move-speed upgrades do nothing.
- **Weapon models** are preloaded in `warmUpWorld()`. The floating copies in crates need their own materials: sharing them with the arms scene makes three.js re-resolve programs every frame.
- **Dev key gate:** the `F1`-`F5` gate near the top of `main.ts` must be registered before any dev panel is constructed, or that panel's own listener runs first.
- **Controls** start disabled; `controls.setEnabled(true)` runs when a run starts.
- **Pointer lock:** Chrome refuses to re-lock for about a second after `Esc`, so use `lockPointer()`, which retries.
- **Saving a dev panel** writes JSON into `src/`, which makes Vite reload the page and return to the menu. Rig Studio is the exception.
