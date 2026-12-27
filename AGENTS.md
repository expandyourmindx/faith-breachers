# AGENTS.md: Faith Breachers

Single source of truth for every coding agent on this repo (Antigravity/Gemini and Claude Code).

## Rules

- Read this file before inspecting or editing anything. Update it before finishing a pass.
- Do not create a `CLAUDE.md` with its own rules. If one exists, its only content must be `@AGENTS.md`.
- Do not break the reliquary stencil portal, the crossing transition, or the post-exit collider and mist behaviour. See "Reliquary portal" below.
- No hardcoded gameplay numbers. Tuning goes in `src/game/gameConfig.ts` and gets a slider there.
- Target 60 FPS: no per-frame allocations, and no shader compiles during a run.
- Run `npm run build` (`tsc && vite build`) before reporting done.
- The GitHub repo is public. Add every new third-party model or font to `CREDITS.md` before committing it, and keep `Reference Images/` out of git.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Vite dev server, including the `/__*-save` routes that write tuning JSON into `src/` |
| `npm run build` | Type-check and bundle |
| `npm run sim` | Headless balance check. Run it after changing weapon, upgrade, XP, enemy, crate or relic clock numbers. `-- builds`, `relic`, `stay` or `layers` prints one table; add `cards` to play with cards instead of the stat machine, `set=popTargets:1,12.health:3` to try other values or timeline rows, `every=240` for the seconds between visits to one |
| `npm run maps` | Headless map check. Run it after changing a place, terrain, walls, POI placement or movement. `-- valley 40 out.png` checks 40 maps of one place and draws one from above |

Stack: Three.js r170, TypeScript, Vite. There is no test suite. `lil-gui` comes from `three/examples/jsm/libs/lil-gui.module.min.js`, not a separate dependency.

## Module map

`src/main.ts` creates everything, wires callbacks, and owns the frame loop, player HP, menu flow and warm-up.

| Path | Role |
| --- | --- |
| `src/game/runState.ts` | `RunState`: phases, allowed transitions, events, run stats |
| `src/game/objectives.ts` | `ObjectiveSystem`: altar, capture, relic, the run to the exit breach, the dare there, extraction |
| `src/game/gameConfig.ts` | `GameplayConfig` defaults, slider definitions, `xpToNext`, `scaleByTime` |
| `src/game/weapons.ts` | Weapon list, rarities, crate rolls |
| `src/game/loadout.ts` | `Loadout`: held gun, ammo, reload, upgrade stacks, `computeWeaponStats` |
| `src/game/upgrades.ts` | Stat upgrade list and draft rolls |
| `src/game/slots.ts` | The stat machines' rules: cost, odds, heat (`SlotLuck`, one per player), prizes, and which stats and wild rolls each kind pays (`MACHINES`) |
| `src/game/wilds.ts` | Wild rolls: the list, their ranks, and what each rank is worth |
| `src/game/powers.ts` | Power list, the levels that offer one, power rolls |
| `src/game/relics.ts` | Relic list with rarities, the odds and drop rolls, and `RelicStash`: one player's shelf and the relic they carry |
| `src/game/ascension.ts` | `Ascension`: layers broken, boons, what a shelf is worth |
| `src/game/timeline.ts` | The clock: the timeline table and how it blends between rows |
| `src/game/waveDirector.ts` | `WaveDirector`: run time to spawn rate, limits, pushes and breathers |
| `src/game/poiCaptures.ts` | `PoiCaptureSystem`: POI rings, crates, floating guns |
| `src/game/enemyTypes.ts` | Table of walking enemies (Host, Tough, Quick), and crowd contact damage |
| `src/game/gasZone.ts` | `GasZone`: closing circle and gas damage (no rendering) |
| `src/game/savedGameplay.json` | Saved tuning overrides, written by the Dev Mode panel |
| `src/game/runLog.ts` | `RunLog`: a record of each run for balancing, and its export |
| `src/game/titles.ts` | Every line of text that stands in the world, and which sliders place it |
| `src/game/hints.ts` | `Hints`: which key hint to show, and which moves the player knows |
| `src/game/settings.ts` | `SettingsStore`: player settings, presets, persistence |
| `src/ui/menu.ts` | Main menu, settings, pause and end screens |
| `src/ui/playerHud.ts` | HP, XP, objective, progress bar, gas status |
| `src/ui/ammoTicks.ts` | `AmmoTicks`: the magazine as one tick per round |
| `src/ui/compass.ts` | `Compass`: the strip at the top, its marks, and the arrow that flies up to it |
| `src/ui/hitMarks.ts` | `HitMarks`: arcs around the crosshair pointing at whatever hit the player |
| `src/ui/cardTray.ts` | `CardTray`: level-up cards on the HUD, picked with 1-4 while the game goes on |
| `src/ui/prizeFeed.ts` | `PrizeFeed`: what the stat machine paid and which power was taken, above the crosshair, and its icon flying to the HUD |
| `src/ui/buildHud.ts`, `buildIcons.ts` | `BuildHud`: upgrades and powers as icons above the health bar, with a multiplier for attack and one for survival. The icons, as SVG paths |
| `src/ui/upgradeDraft.ts` | A full screen of cards that freezes the game. Only for ascending in the HQ |
| `src/ui/poiMarker.ts` | `PoiMarker`: the arrow to the first crates, and to the exit |
| `src/ui/weaponCard.ts` | Beside a crate's gun: its name and how much stronger it is |
| `src/ui/timelineEditor.ts` | Timeline table, time skip and live run stats, beside the dev panel |
| `src/ui/devPanel.ts` | Backquote lil-gui panel: quick tests and gameplay tuning |
| `src/ui/hud.ts` | Telemetry, F1 world panel, crosshair, stamina/dash, flashes |
| `src/ui/controls.ts` | First-person movement, look, pointer lock, shake |
| `src/ui/atmosphereStudio.ts`, `soundPanel.ts` | F4 and F5 dev studios |
| `src/world/reliquary.ts` | Start room, its windows, and the stencil portal |
| `src/world/warTable.ts` | `WarTable`: the table and lamp, and this run's battlefield carved in miniature on it |
| `src/world/relicShelf.ts` | `RelicShelf`: a player's shelf of niches, stand-in relic models, picking a niche, its `[E]` prompt |
| `src/world/elsewhere.ts` | The Order's sunny world outside the Reliquary's windows: sky, citadel, the siege of Heaven |
| `src/world/xpShards.ts` | XP shards: drop, float, merge, fly to the player |
| `src/world/fuelTrail.ts` | `FuelTrail`: the strip of fuel a slide leaves for Follow Me, wet or burning |
| `src/world/puffs.ts` | `Puffs`: smoke, dust and fire as chunky lumps, one draw call |
| `src/world/obeliskAltar.ts` | Altar, capture ring, lightning, relic visuals |
| `src/world/worldTitles.ts` | `WorldTitles`: draws those lines as huge letters in the landscape, finds room for them, fades them |
| `src/world/souls.ts` | `Souls`: whoever dies in a ring, flying into its crate or the Obelisk. One draw call |
| `src/world/poiCrate.ts` | Crate, ring and beacon visuals |
| `src/world/statMachine.ts` | `StatMachine`: reels, levers, signs and the board with its stats, and `buildMachineCabinet` for the parts that never move |
| `src/world/statMachines.ts` | `StatMachines`: all of them on a map, which ones run, and the closest |
| `src/world/powerIcons.ts` | `PowerIcons`: the powers over the POIs as gold coins facing the camera. One draw call |
| `src/world/supplyDrop.ts` | `SupplyDrop`: crates and stat machines falling like meteors after the crossing. One draw call for the trails |
| `src/world/exitBreach.ts` | Exit placement search, portal, cyan beacon |
| `src/world/objectiveShaders.ts` | Shared ring and light-column shaders |
| `src/world/places.ts` | The places a run can happen in: terrain, POIs, fog and trees of each, and the roll for the next run |
| `src/world/valley.ts` | `ValleyLand`: the landform of the Valley |
| `src/world/forest.ts`, `trunkMesh.ts` | `ForestLand`: the landform of the Burned Forest and where its trees stand; the trunks' meshes and colliders |
| `src/world/bog.ts`, `pylonMesh.ts` | `BogLand`: the landform of the Red Bog and where its pylons stand; the pylons, their cables and colliders |
| `src/world/canyons.ts`, `archMesh.ts` | `CanyonLand`: the gorges; the stone arches over them |
| `src/world/caves.ts`, `caveRoof.ts` | `CaveLand`: nave, halls, roof and its holes; the roof's mesh, stalactites and shafts of light |
| `src/world/city.ts`, `cityMesh.ts` | `CityLand`: streets and where houses stand, their colliders (`placeHouse`); the houses' meshes and facades |
| `src/world/front.ts`, `trenchMesh.ts` | `FrontLand`: the trenches, their ramps, and where a Host may step; boards, sandbags, wire and beams |
| `src/world/pois/*.ts` | One file per POI: where it stands, its models, its colliders. `roadsidePoi.ts` is the base of those beside the road |
| `src/world/pois/poiKit.ts` | `PoiKit`: collects the parts of a POI and bakes them into one mesh per surface. Also `SmokeColumn`, `sandbag` |
| `src/world/pois/deadFigures.ts` | `deadFigure`: the hanged, impaled and crawling dead |
| `src/world/cells.ts` | `Cells`: the plane split among scattered points, for canyons and caves |
| `src/world/rockMass.ts` | `RockMass`: rock that fills the land, with the open ground cut out of it. Same interface (`Walls`) as `RockWalls` |
| `src/world/routes.ts` | `Routes`: the way to each player through mazes and trenches. `survey` and `WalkMap`: the whole map seen from one place, for the exit |
| `src/world/atmosphereConfig.ts`, `sceneLook.ts` | The moods and the roll for the next run; the part of a mood that must not touch the HQ |
| `src/world/prowMesh.ts` | Meshes of the huge leaning slabs |
| `src/world/mapCheck.ts` | `checkMap`: throws out bad maps, in the game and in `npm run maps` |
| `scripts/checkMaps.ts`, `headless.ts` | `npm run maps`: a sprinting bot and the real horde on many maps |
| `src/world/chunkManager.ts`, `biomes.ts`, `obeliskPath.ts` | Terrain chunks, sampling, layout and the Obelisk |
| `src/world/rockWalls.ts` | Rock walls: placement, distance, height, and ways around them |
| `src/world/terrainConfig.ts` | Proportions of the ground, battlefields, walls and lanes |
| `src/world/collision.ts` | Colliders, plus `isAreaClear(x, z, radius)` |
| `src/world/atmosphere.ts`, `sharedFog.ts`, `valleyMist.ts`, `godRayPass.ts` | Sky, lights, shadows, fog, mist, god rays |
| `src/world/gasBoundary.ts` | Gas visuals. Follows `GasZone.circle` and hugs the terrain |
| `src/enemies/hostSystem.ts` | The horde: spawning, walking, contact, collapse. `HostSystem` |
| `src/enemies/gates.ts` | `Gates`: the tears the horde steps out of: where, how far open, who is in line. No rendering or sound |
| `src/world/heavenGates.ts` | `HeavenGates`: draws the gates as scorched tears with sunlit Heaven behind them. One draw call, all in the shader |
| `src/enemies/hostModel.ts` | The robed figure, built in code, and its sway/collapse shader |
| `src/enemies/shotTargets.ts` | `shootThrough`: one bullet through any mix of enemy systems, carrying leftover damage on |
| `src/enemies/throneAngel.ts` | Wheels: patrols, rams, `startWave` |
| `src/enemies/ramFlare.ts` | The glow that warns of a ram |
| `src/enemies/wheelFuse.ts` | The ring that burns down around a wheel while You Die First can still blow it up |
| `src/player/powers.ts` | `PlayerPowers`: melee and what each power does. One per player |
| `src/player/wilds.ts` | `PlayerWilds`: what each wild roll does in a run. One per player |
| `src/player/relics.ts` | `PlayerRelics`: what each relic in effect does in a run, and `[G]`. One per player |
| `src/player/viewmodel.ts`, `ballistics.ts` | Arms, guns and their animations; hitscan |
| `src/player/armRig.ts` | Arm bones, pose types, and `ArmSolver`, which bends an arm to reach a hand's place |
| `src/player/clips.ts` | Gun animation clips: data, compiling, and sampling without allocations |
| `src/player/rigStudio.ts`, `rigTimeline.ts` | F3 Rig Studio: posing the gun and hands, and the animation timeline |
| `src/audio/engine.ts`, `events.ts`, `config.ts` | Buses, user volumes, `audioBus` events, volume and voices per event |
| `src/audio/runSounds.ts` | Turns run events and menu clicks into sound events |

The rule of thumb for `src/game/`: `loadout`, `upgrades`, `slots`, `wilds`, `weapons`, `relics`, `ascension`, `timeline`, `waveDirector`, `enemyTypes` and `gasZone` never import Three.js, so `scripts/simulateBalance.ts` runs the real code.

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
| `holdout` | `[E]` at the altar, once the Obelisk is awake. The horde's clock jumps and races from here on, and the field fills; spawning runs without breathers |
| `relic_dropped` | `captureProgress` reaches 1. Lightning strike |
| `extract` | Relic picked up (walk-over or `[E]`). The field fills again, the exit breach stands open far off, and the gas follows the player there |
| `victory` | `extractProgress` reaches 1 |
| `dead` | HP reaches 0 |

Change phase only through `run.transition(to)`; invalid edges are ignored with a console warning. The pause menu and the ascension cards are not phases: the phase stays live while the simulation gets `dt = 0`. Level-up cards never stop anything.

### Events: `run.on(event, listener)` returns an unsubscribe function

| Event | Payload |
| --- | --- |
| `phase:change` | `{ from, to }` |
| `player:kill` | `{ kills }` |
| `player:levelup` | `{ level }`, only with cards (`statMachines` off) |
| `relic:held` | `{ sec, full }`: another `holdChimeSec` held at the exit. `full`: the odds cannot get better |
| `poi:captured` | `{ name, road }`, any crate opening; `road` is the one on the road |
| `clock:start` | `{ clock }`: the first POI is captured and the horde's clock runs from there, in seconds |
| `obelisk:wake` | `{ x, y, z }` of the crate that woke it |
| `breach:spawn` | `{ x, y, z }`, open from the start |
| `breach:reach` | `{ x, y, z }`, once, when the player first gets within `holdRadius` of it |
| `run:end` | `{ result, timeSec, kills, level }` |

### Hooks for the next pass (not implemented yet)

- **Adaptive music:** subscribe to `phase:change`, and read `director.pushing` for combat intensity.
- **Placeholder sounds:** every `placeholder_*.wav` comes from `scripts/makePlaceholderSounds.py`, and the ram sounds from `scripts/makeRamSounds.py`. See "Sound" below.

## Core loop rework (in progress)

Five phases; stop after each for the user to test. **1 Host, 2 XP shards, 4 the clock and 5 POIs: built.** 3 Wheel: the planned rework is dropped because the user likes it as it is; the knockdown on death is built. 5 POIs: longer fights, and crates that evolve powers. More guns: the shotgun, rifle and LMG are built; throwables are next.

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
  | Lewis Gun | Hold the trigger for a long time, two Hosts per round where they line up. The slow reload is the price: pick the moment for it |

- **Guns that kill many at once** need their own `shardsPerRoundKey` (You're Worth More as Ammo) and `refillKillsKey` (Fall in Line+), or they never have to reload.
- **XP:** only from shards. A kill gives none; the enemy drops one where it died, worth its `*Xp` value. Shards never expire, and above `shardMergeAt` the farthest merge without losing value.
- **The stat machine** (`statMachines`, on; off brings the cards back): XP is money. It is saved up and spent at a machine, when the player decides. Playtesters found cards random and flow-breaking, and the idea is theirs and the user's: slot machines like in Zombies.
  - `[Q]` pulls Attack, `[E]` pulls Survival, anywhere within `slotRadius`: no aiming, on purpose. When the lever looked at decided, the user had trouble hitting them, and their first run was 7 pulls on Survival and none on Attack. Every press is a pull (it ends a spin still going), and holding pulls on until the XP runs out. Walking off is fine, the prize still comes. No menu, no pause, no choice to read.
  - Each pull costs `slotCostStep` more, whichever machine. It pays 1, 1.5 or 3 cards' worth of a random upgrade of that lever, or a wild roll (the jackpot), never nothing. Prizes were half that size at first, and the user could not feel them. `loadout.stacks` can therefore hold parts of a pick; only dashes come whole.
  - **Wild rolls** (`WILDS`) change what a bullet, a slide or a hit does. They exist because Hosts die in one hit for most of a run, so more damage opens no holes: only more bodies per bullet do. Winning one again raises its rank, up to `wildMaxRank`.
    - **Corpse Pop** (Attack): a Host killed by a bullet bursts and deals the health it had to the nearest `popTargets`. A share of its health would do nothing, since a Host has 10.
    - **Ricochet** (Attack): each shot, not each pellet, flies on from the last body it hit.
    - **Slide-Reload** (Survival): a slide loads part of the magazine, or cuts a reload short, every `slideReloadWait` seconds.
    - **Retaliation** (Survival): being touched blasts those around the player, every `retaliateWait` seconds.
    - **Split Shot** (Attack): more bullets per shot, in a fan `splitAngle` apart. A shotgun gets a share of its pellets more.
    - **Momentum** (Survival): every `momentumKills` kills give a dash back, if one is missing.
    - **Adrenaline** (Survival): faster feet and reloads while at least `adrenalineNear` Hosts are close.
    - **At most `slotMaxWilds` different ones per run.** After that jackpots raise the ones the player has. In a replay of the user's run, that build was in the top 12% of luck: without a limit, long runs collect everything.
    - Limits to keep: **bursts never cause bursts**, only bullets (and their bounces) start one, and kills made this way heal only `wildHeal` of the HP per kill. They give full XP and count for rings. Wheels and converts are left alone.
    - They must not copy a power or a relic. Considered and left out for that: Kinetic Shield and Blood Frenzy (Bloodied Grail), Kinetic Burst (Make Way for Royalty), Chain Lightning (Obelisk Shard), Overkill Splash (Corpse Pop).
    - **To add one:** an id and a row in `WILDS`, numbers and sliders in `gameConfig.ts`, an icon in `buildIcons.ts`, its effect in `PlayerWilds`, and its share in the sim. Machine, HUD and dev panel read the list.
  - **Heat** counts pulls since the last jackpot, belongs to the player and not to the machine, and makes better prizes likelier. A jackpot is a wild roll, and resets it. After `slotSureAfter` dry pulls it is certain. With no wild roll left to win it pays a large prize instead, and the heat stays.
  - `run.level` is 1 plus the pulls made. There is no max level.
  - **It looks fun on purpose**, the one exception to "no glows on anything new": the user found it too dark. Chasing bulbs (faster once a pull is affordable), lit reels and signs, coins and a light show sized by the prize (`celebrate`, `shine`). It adds no lights: an ember lamp stands in front of it.
  - The HUD says when there is enough for a pull, and which way the closest machine is that still pays.
  - **One at each POI**, dark until its capture turns it on. The user hugged the first one, so these pull the player around the map instead.
    - Kinds are `MACHINES`: `any` in the graves pays every stat, a POI's pays only two per lever and its own wild rolls (`heavy`, `fast`, `blood`). They take turns, so a map has all of them. The board on the roof and the arrow show the stats as icons.
    - A lever at a POI closes once its stats are full. Only `any` then goes on paying wild rolls.
    - `findMachineSpot` puts it 10 to 21 m behind the crate, facing it. A POI without room logs a warning and has none.
    - The horde's rules for machines (`hosts.machines`) only count those that run.
    - The balance assumes a visit about every 90 seconds.
- **The supply drop** (`SupplyDrop`, the user's idea): crates and stat machines are not there until the player crosses the breach. Then the Order throws them down, the closest first, each crossing the view and leaving a trail that points at where it stands.
  - A crate or machine that has not `landed` has no ring, beacon, powers, arrow or `[E]`. Whatever looks for crates must check it.
  - The cabinets are instances (`StatMachines.buildCabinets`), so each can fall by itself. A new part of a machine that never moves goes into `buildMachineCabinet`.
- **The build at a glance** (`BuildHud`): the user could not tell what they had or how strong they were, and nobody can read more than about four words in a fight. So: icons, colors and sizes, no sentences.
  - Red is attack, green is survival, gold is a power, everywhere: machine, prompt, prizes, HUD.
  - The red number is `loadout.firepower` (damage per second against the starting gun, so a better gun counts too), the green one `loadout.toughness` (max HP and armor only). They grow with `STEPS`. Speed, dashes and heals show as icons, not in the number.
  - Stat icons only show at a machine, while paused, and for `statIconSec` after a prize. Powers, wild rolls and the two numbers always show. A number at ×1.0 is hidden.
  - The bar under an icon is how close to its cap it is; at the cap the tile is filled. A filled power is evolved. The key on a power is the one that uses it.
- **Levels, only with cards:** level `n` costs `xpBase + xpStep * (n - 1)`. `maxLevel` is the hard limit on a build with cards. Do not add XP bonuses: with machines they would break the cost curve too. Past it, XP is lost.
- **The end run:** chased, then a dare. The user's design: a countdown they have to sit out feels like nothing, so the exit is open the moment the relic is taken, and staying is a choice.
  - **The run** is `exitRunMin` to `exitRunMax` long. The exit is picked while the map is built (`objectives.planExit`), because a maze has to be walked through twice for it.
  - **The chase:** nothing on foot can catch a sprinting player from behind, so the horde comes from ahead and from both sides of the way (`hosts.chaseAngle`), with room to dodge, jump and bowl through. The gas is a circle around the exit that shrinks behind them (`gasZone.closeOnExit`): it only gets those who stop. A bot that runs and jumps without shooting arrives with 55 to 95 HP; one that only runs straight often dies in mazes.
  - **Arriving** within `holdRadius` sets off the blast, once, and the horde comes from everywhere again.
  - **The dare:** each second within `holdRadius` (`run.holdExit`) makes the relic's odds better, up to `holdSec`. Stepping out pauses it and loses nothing. Leaving is possible at any time. The HUD shows one big number, the chance of a Legendary. After `holdSec` the gas swallows the circle.
  - **The odds are agreed with the user:** leaving at once must almost always be a Common, so that rushing (about 30 runs a layer) is slower than playing well and holding (about 4). Never make holding a requirement, and never make a Legendary certain.
- **Draft, only with cards:** most levels offer three stat upgrades, always one offence and one survival while both remain. Picks add to the base value and never multiply each other, and every upgrade has a cap. A run fills about half the list, so builds differ.
- **Cards never stop the game** (`updateCards` in `main.ts`, `CardTray`). Three new players found the stops too much or did not want them at all. A hand stays along the bottom until 1, 2, 3 (or 4) picks a card, and the next one follows. Because nothing forces a look, the tray has to be loud: big keys that keep pulsing, and a `headline` of a few words. Powers put their `move` there. While cards show, 1-4 pick cards even in Dev Mode. Evolutions (`Q` at a crate) use the same tray. Cards say Attack, Survival or Power in words, and only that label is colored, because colored names read as good or bad.
- **Powers are taken by running through them.** Two large gold icons float over each POI from the start, so the way there is already the choice. The capture brings them down on both sides of the crate. Running through one takes it, the other is gone, and leaving both is fine. No key, menu or pause: the user turned down cards at crates as more pausing and reading.
  - It goes off once as it is taken (`PlayerPowers.showOff`), so it explains itself. The only text is its `cue`.
  - At most `powerMax` powers, one more with Old Soldier. After that the POIs offer to evolve the player's own, shown with a **+**.
  - `dealPowers` spreads different powers over the map and leaves out those that clash. An offer only changes when it no longer holds.
  - An icon counts only once it has landed and nobody stood in it (`iconArmed`), or whoever opened the crate would take one by accident.
- **Which powers:** a power must give the player a new move, not a bonus. With cards, `powerLevel1`-`3` offer some too. Taste My Boot's endless bounce is left in on purpose for now, for the user's friends to find; do not patch it until asked. Eight exist (code ids in brackets, which keep their old names): Fall in Line (`lastRites`), Back the Fuck Up! (`emptyHand`), Make Way for Royalty (`batteringRam`), Taste My Boot (`hammerfall`), You're Worth More as Ammo (`harvest`), You Die First (`youDieFirst`), Have a Little Faith (`haveFaith`), Follow Me (`followMe`).
  - **You Die First:** a wheel killed within `dieFirstWindow` of spawning explodes on the Hosts around it. A wheel's `age` starts over when it is recycled. The power lets `dieFirstWheels` wheels come before the timeline has any (`PlayerPowers.wheelLimit`), the first one at once. Every wheel that appears fires `enemy:wheel_spawn`, with or without the power. Evolved, the explosion sends the next wheel at once (`callNext`), breather or not, but never past the limit.
  - **Have a Little Faith:** shoved Hosts change sides (`HostSystem.recruit`, `Host.faith` holds the player's index). They are bait: Hosts within `faithLure` go after them, and `faithDamage` over `faithHitSec` keeps their kills well below a gun's. Bullets and powers hurt them like any Host, on purpose. What they kill, and their own deaths, reach the player through `onPowerKill`.
  - **Follow Me:** each slide pours a `FuelTrail`, one per player, and the next slide replaces it, burning or not (`controls.getState().slides` tells chained slides apart). `roundHit` lights it. Slides have no real cooldown, so `followAgain` keeps fire from hurting the same enemy again too soon: keep it at or above `followBurnSec`. Evolved, burning Hosts take the damage only when they burn out, and the fire stops after `followJumps` bodies or at `followSpreadMax` burning at once.
- **Evolutions:** at a POI, by running through the icon with the **+**. Each power evolves once. Check with `loadout.hasEvolved(id)`. One that is not plain to see in the world needs a sign on the HUD: gold ammo count for rounds that go through everyone, a jump and `power:refill` for anything given back.
- **Relics (the meta loop, like Tarkov):** each player has a shelf of relics (`RelicStash`, `localStorage` `fb-relics-v2`), with any number of copies of each. The shelf is saved up to be burned: see Ascension. A run starts in the nave, facing the player's shelf: `[E]` on a niche takes that relic, on the one in hand puts it back. The relic in hand is already in effect inside the HQ, so it can be tried. It only leaves the shelf at the crossing (`takeChosen`, in `onCrossPortal`), and nothing is chosen at the start of the next run. Extracting brings it home plus the altar's relic, which is marked `fresh` and turns in its niche until taken; dying, quitting or closing the page after the crossing loses it.
  - **Rarity** belongs to the relic and never changes: Common, Rare, Epic, Legendary. Extracting rolls a rarity by the odds of the dare (`relicChance`), then a built relic of it. Rarities with nothing built yet are skipped.
  - `RELICS` lists every planned relic so a shelf can show a slot for each; `built: false` ones never drop.
  - **Co-op:** each player brings their own stash from their own machine, and gets their own `PlayerRelics`.
  - `[G]` uses every relic in effect that has a move.
  - **Seraph's Feather** (Legendary): `seraphAirJumps` more air jumps, glide while holding Space (`controls.glideFall`), Taste My Boot counts the fall `seraphSlamMult` times as high.
  - **The Severed Halo** (Legendary, `[G]`): flies `haloRange` out and homes back to the player, hitting Hosts under it every `haloTick`. Its mesh stays in the scene, hidden, for the warm-up.
  - **Last Trumpet** (Legendary, `[G]`): one blast that kills Hosts and wheels within `trumpetRadius` and knocks down beyond. Starts charged; each wheel killed adds `trumpetPerWheel`.
  - **Bloodied Grail** (Legendary): healing past full HP becomes a shield (up to `grailShieldMax` times max HP, fading at `grailDecay`) that takes hits before HP. The gas goes through it. Kill heals work in the gas, level-ups no longer heal.
  - **Wheel of the Ophanim** (Epic): a dead wheel's rings can be walked over (`ophanimPickup`). Up to `ophanimMaxRings` spin around the player and hit Hosts every `ophanimTick`; each wheel's worth adds `ophanimTime` seconds, up to `ophanimMaxTime`. When time runs out they drop for good. A ring is picked up only once (`spent`, drawn darker). Rings do not hurt live wheels. The rings are the wheel system's own fallen rings (`claimRings`, `setOrbit`, `releaseRings` in `throneAngel.ts`), so they cost no extra draw calls.
  - **Pocket Testament** (Common): every `testamentCooldown` seconds one Host touch does nothing and throws back those around. **Quartermaster's Tag** (Common): the starting gun is Rare (`loadout.setStarterTier`). **Tallow Candle** (Common): pickup range times `candlePickup`. **Gas Mask Filter** (Common): `filterMult` of the gas damage for the first `filterSec` of each stay.
  - **Pilgrim's Compass** (Rare): arrow and distance to the nearest closed crate, and the first crate is one rarity better. Everyone has that arrow now, so only the second half is worth anything: it needs a new first half. **Trench Rosary** (Rare): once per run a killing blow leaves 1 HP and `rosaryGrace` seconds in which nothing hurts, the gas included.
  - Not built: Vigil Bell, Martyr's Bandolier (as written it would do almost nothing: hardly any kills happen during a reload), Crown of Thorns, Shepherd's Crook, Obelisk Shard.

- **Clashes:** You're Worth More as Ammo keeps the magazine full, Fall in Line and Back the Fuck Up! want it empty. `clashes` in `POWERS` puts a warning on the card.
- **Damage carries over:** what a kill does not use hits the next enemy in line, so damage is never wasted on Hosts.
- **Kills not made by a bullet** must go through `creditKills` in `main.ts`, with what made them, or they give no heal and do not count.
- **The clock:** the run's time drives the horde, never the player's level. Each row of `timeline` sets the limits and shares at one minute. The order is Hosts, Quicks, the wheel, Toughs. It gets harder through numbers first; health only rises after 10 minutes. Goal: still holding at 10 minutes, overwhelming by 12. The rows for 12 and 15 minutes were raised (rate and health) together with the wild rolls, or a good build would never be overrun.
- **The Obelisk sleeps until `poisToWake` POIs are captured** (`run.obeliskAwake`): its beam is dim and the altar does nothing. Then light flies from the crate to the Obelisk (`ObjectiveSystem.sendRay`), the ground shakes, `obelisk:awaken` plays and the beam flares (`BEAM_WAKE`). Three runs by two new players ended without a POI, because the biggest signal in the game pointed at its hardest fight. Now the way to it leads past the things that make you stronger.
- **The first crate** (`placeRoadCrate`) stands in the Roadside Graves, beside the road on every map: few kills, and never the starting gun. It does **not** count towards waking the Obelisk, or nobody would have to leave the road, and it has no powers.
- **Finding the way: an arrow first, then the compass** (`updateWay` in `main.ts`, the user's design). In a new run an arrow (`PoiMarker`) stands over the closest closed crate, with the POI's two powers and its machine's stats, so the next POI can be picked on the run. There is no compass yet.
  - When the graves' crate opens, and again at the first POI, the arrow flies up and becomes a mark on the compass (`Compass.receive`), which appears with the first of them. After the first POI there are no more arrows to crates.
  - Marks: white crates still closed, gold machines, the Obelisk, the blue exit. The closest crate, and a machine the player can pay for, show their distance and stay at the end of the compass when they lie behind. Looking at a mark (`compassAimDeg`) shows its name and what it has.
  - Inside a ring the objective turns big: "Stay in the ring and kill to open the crate", because new players walked in, saw nothing to do and left. After `ringTextCaptures` crates over all runs the bar alone is enough. Ticking Tutorials again brings it back.
  - While extracting, the arrow points to the exit in blue (`updateExit`); in a maze to a point along the way there (`objectives.exitWay`), with the meters on foot. It is drawn over everything: the user died a few meters from an open exit because 500 Hosts stood so close that they saw nothing but robes.
- **Lighting the altar wakes Heaven** (`RunState.lightAltar`, `heavenAwake`): the horde's clock jumps to `altarClockMinute` (never back) and runs `altarClockRate` times as fast until the run ends. The field fills to `altarWaveFill` of that minute's limit at once, and to `relicWaveFill` when the relic is taken. It starts at the altar, not at the relic, because the player outruns every walker in the open: with the ramp only on the escape, the user rushed out in 2:48. In the ring they have to stay and kill, and a weak gun makes the holdout longer, which costs three times over on the clock.
- **The sim's death rates are for comparing settings only.** `-- relic` shows them by when the altar is lit; they should fall until about minute 8 and rise again at 10. `-- stay` shows what holding at the exit costs and how many hours a layer takes that way. It assumes walkers reach the player after `KITE_SEC`, so it overrates how deadly an escape is.
- **The opening** (`run.opening`): until the first POI is captured, or the altar is lit, the horde's clock stands still at 0:00, however long that takes. Players without a clue what to do died before they had learned anything: one needed 4:34 for the first crate while the crowd grew to 139. The user's rule: a new player gets time to explore, and pressure only rises after the first POI.
  - It starts with the **capture**, not with the power (powers are optional) and not with the road crate (some skip it).
  - At most `openingAlive` walkers at `openingRate`, from two directions near where the player looks.
  - A playtester kept stopping to look at things and was surprised from behind. So whoever is close and out of view creeps (`openingUnseenPace`), and is the one that moans.
  - A POI within `openingFastSec` starts the clock at `openingFastClock`, for those who know the game. There is no other difficulty check: time says little, since the user's best runs took 2:30 and more to the first POI.
  - No XP is held back. Earning the next pull is what new players enjoy, and at this rate farming pays little.
  - The HUD shows no clock until it runs. The run log has `clock_start`.
- **Two clocks:** `run.hordeSec` drives everything that gets harder with time and is what the HUD shows; `run.timeSec` is real time, for the end screen and rates. New difficulty code reads `hordeSec`.
- **Ascension** (`Ascension`, `localStorage` `fb-ascension-v1`): once the shelf is worth `ascendCost` + `ascendCostStep` per layer broken, `[E]` at the war table burns **every** relic and breaks one layer deeper. The user decided both rules: nothing on the shelf is kept, and dying still loses the relics carried. Many players will hoard and never carry one, so most boons must be worth taking for them.
  - One boon per ascension, for good: **Old Soldier** (a power at the start of every run), **Open Eyes** (one more heat at stat machines; four choices per draft with cards), **Second Hand** (carry two relics; `relicStash.chosen` is a list).
  - Each layer (`run.depth`) runs the horde's clock `depthClockRate` faster and makes Common relics rarer (`depthRarity`).
- **Next, agreed with the user:** layers get harder, with powers and relics not found above, down to the Outer Wall and the Throne with God at the end. For now a layer does not change which places come up. How layers and places fit together is an open question, see "Open items".
- **Hosts come from fixed directions** (`hostFronts`), whatever the camera does. In view only (`hostSpawnInView`, off, kept to compare) dragged them behind anything the player looked at, such as the stat machine.
  - Three new players called spawns from everywhere unpredictable, so when the directions are rolled, one lies about where the player looks and the open side is behind them. While the player runs, nobody new comes from behind.
  - **At a stat machine** (`gateMachineNear`) they come from the left and right only. Never turn this into "open side towards or away from the machine": one puts them at the player's back, the other behind the machine.
  - A spot in plain sight is at least `hostSpawnSeen` away. Without open ground the group waits (`owed`) and the angle opens. It is never placed anyway: those inside rock used to be lost.
  - Wheels are not part of this.
- **Gates** (`hostGates`; off: they rise from the ground). Everyone comes through one: packs, waves, and those left behind. Whoever is in line counts as alive.
  - A gate stands in the world while directions follow the player, so one is used again only while it lies within 50 degrees of the direction and between `gateNear` and `hostRecycleDistance`. Otherwise it closes, and its line moves to another.
  - They step out in rows, so the width sets how many get through: about 15 Hosts a second at 8 m. The holdout sends 10 to 25 over all gates. Do not make them slivers.
  - Never in a trench, near a wall or prop, under a low roof, or at the machine or the Obelisk (`gateFits`).
  - **The look** (`HeavenGates`): Heaven is drawn at a depth behind the tear, so it shifts as the player walks past. Colors stay under the bloom threshold and the foot is dark, or pale robes would vanish against it. Fog covers 30% at most. The sheet writes depth, which hides Hosts until they step through. Tears farther off open taller.
  - `HeavenGates.update` runs every frame, also outside a run, or cleared gates would stay on screen.
  - **None opens silently:** the sound is the only warning of one behind the player. One is loud every `gateTearGap`, those behind first, the rest play `gate:tear_quiet`.
- **Packs:**
  - Sizes are mixed: mostly `packSmall*`, some `packMedium*`, and from `packBigFrom` on a big one about every `packBigEvery` seconds. When every pack was 4 to 8 strong, a new player saw "spawn group of 8, spawn group of 8". Sizes never change how many come: that is the timeline's `rate`.
- **Hosts:** walk straight at the nearest player and hurt by touch, every `contactInterval`, harder the more of them touch. Either starting gun kills a Host in one hit until the timeline raises health. Contact gives no i-frames. Each side that is touched gets its own hit mark (`contactFrom`): one average direction would point at nobody when a pack stands on both sides. Any left behind return ahead of the player.
- **Dead or only knocked down** must be clear at a glance: a new player could not tell, because both used to melt into the same heap of cloth. The dead leave flat, dark cloth (`Host.fall`, `DEAD_SHADE`). Those that will get up keep their body and color, lie at full length the way they were thrown, and keep trying to sit up (`Host.lie`). Bullets hit them along that whole length.
- **Wheels:** rare (`wheelShare`, and the timeline's limit), fast and dead in two shots: a priority target. Do not change their count, speed, health or rams without asking. One shot dead knocks over the Hosts around it (`HostSystem.knockDown`, `wheelBlast*`), which cannot hurt or block anyone until they get up. Damage rises with the clock, health never does. Patrols are off by default (`exploreEnemyPatrols`).
- **Pushes** alternate with the timeline's breathers, except in the holdout and inside a POI ring.
- **Rams:** a wheel winds up (`windupTime`), locks its aim for the last `ramLock` seconds with a white flash, lunges in a straight line, then sits stunned. Only `ramSlots` may ram at once; the others circle at `standoff`. It aims along the player's path, curves included, so changing course after the flash is the only dodge. Those values are in the F1 enemy panel (`savedEnemy.json`).
- **Captures:** at a POI, and at the road crate, enemies that die inside the ring fill the bar, and so does every kill made while the player stands in it. At the Obelisk, kills made while the player stands in the ring do. Time adds a trickle, and it never drains. The Obelisk asks for more kills the later it is lit (`run.chargeKills`): a strong build charged it in 11 seconds, less work than an early POI. It must cost more, not last longer: the user wants the run fast. No objective should make the player stand still.
- **Souls:** each kill that counts for a crate sends a soul from the body into it (`Souls`, `PoiCrate.takeSoul`), so a new player sees what the ring wants. The crate glows and shakes more the fuller it is, and opens when the last soul is in, not at the last kill. Kills outside any ring send none.
- **The Obelisk takes souls too:** each kill that counts in the holdout sends one into its burning doorway. The doorway, the slit and the beam get brighter the fuller it is (`obeliskFillGlow`), and each soul shakes the ground harder (`obeliskSoulShake`). The lightning waits for the last soul, like a crate's lid.
- **Crates:** every POI except the Mega Statues, and one in the Roadside Graves. Rarity is rolled first, then a weapon allowed at that rarity.
- **Gas:** closes on the altar once it is lit, then follows the player to the exit. `gasMainRun` also closes it slowly from the start; it is off. It ignores armor and blocks on-kill healing. Enemies ignore it.

The sim does not model powers or evolutions, and only roughly models wild rolls. Its player holds out longer than a real one. `npm run sim` compares builds: random picks should mostly keep up ("time swarmed" under about 10%), and no upgrades should be overrun. Its DPS column says little about Hosts, which die in one hit. "Overrun at" is when a build stops keeping up if it never lights the altar: aim for 10 minutes without upgrades and 11-13 with them. With the POI machines it says 13.5 for random picks and all damage, 10.5 for all survival, 9.6 without upgrades. If it is too easy, lower the jackpot's odds or raise the last two timeline rows.

### Adding a walking enemy

Add a row to `HOST_TYPES` and its health, speed and damage keys with sliders in `gameConfig.ts`, then a share in `HostSystem.rollGroup`. An enemy that behaves differently gets its own system implementing `ShotTargets`, listed in `shotTargets` in `main.ts`.

### Adding a power

Add it to `PowerId` and `POWERS` with the text for its evolution, a `cue` and an `evolvedCue` of four words at most, its `key`, an icon in `buildIcons.ts`, its numbers and sliders to `gameConfig.ts`, and its effect to `PlayerPowers` (or `Loadout` if it only changes the gun), and what it does as it is taken to `showOff`. POIs, draft, HUD and dev panel pick it up from the list.

### Adding a weapon

1. Put the GLB in `public/models/<id>.glb`.
2. Add its stat keys and sliders to `gameConfig.ts`, and an entry to `WEAPONS`.
3. Pick it in Rig Studio (`F3`). It starts with the pose of the gun in hand; "Turn model 90°" if the barrel points the wrong way.
4. Pose it and save. **How guns look and feel in the hand is the user's to decide:** build the tools, do not tune poses.
   Optional in its profile in `savedRig.json`: `modelPitch`, `hide` (loose parts in the file), `bolt` (slides after each shot), `hinge` (swings open on reload).
5. Optional in `WEAPONS`: `scatter` for pellets, `piercingWidthKey` for rounds that go through everyone.
6. Check its licence (`asset.extras` in the GLB). The gun models are CC-BY-4.0 and still need a credit in the game: Mannlicher by DoubleyouW, MP-18 by Szymon Kardaczynski, Double Barrel by Ryan_Nein, Vetterli by Mateusz Woliński, Lewis Gun by Stanley441. `ww1_stielhandgranate_stick_grenade.glb` by Astrien is CC-BY-NC, so it cannot be in a game that makes money. It is not used or committed. **The arms (`fp_arms.glb`, by DJMaesen) are CC-BY-NC too** and must be replaced before the game makes money.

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

## The Reliquary

The HQ of a militarized religious order bent on dethroning God, in a universe of its own. It is one room, the nave: the user tried an HQ of many rooms filled with props and rejected it, and kept these:
- **Windows** onto `Elsewhere`, the Order's sunny world: the citadel's terraces and towers, iron siege towers chained to a gold cloud bank (Heaven), airships.
- **Sunlight** through them: `hqSun`, a real shadowed light (setting `interiorSun`), on pale stone with a bounce fill. See "HQ sunlight" in the gotchas.
- **The relic shelf** (`RelicShelf`) against the back wall, facing the breach, under a warm lamp: one row per rarity, Common at the bottom, a plaque per niche in its rarity's metal, up to three stand-in models of each relic owned. A run starts in front of it (`getRunSpawn`).
- **The war table** (`WarTable`) on the lower floor, west of the middle: a wooden table under a caged lamp (both models credited), carrying this world's battlefield in miniature at true scale, rebuilt with the terrain beside each `poiCaptures.rebuild`. It is turned so the breach's direction in the room is the same on the map: Obelisk spire, brass POI pins, a red pin at the breach. Its furniture loads from startup and `warmUpWorld` waits for it (`furnitureReady`).

Anything else added to the room goes through `adopt()`: portal clip, shadows and a bounce fill (`PROP_BOUNCE_FILL` for pale models). **How the HQ looks is the user's to decide:** ask before adding to it, and never lay out furniture blind.

## Sound

- An event such as `enemy:kill` plays a random file from `public/audio/enemy_kill/`. Files are picked up on page load, no code needed.
- **To replace a placeholder:** drop your files in the folder and delete its `placeholder_*.wav`. The script skips folders that hold other files.
- **The user's drop folder** is `Dev Dropped Audio for Agent/` at the repo root (ignored by git). The user exports sounds there as they make them, with names like "Dash Sound" or "Mannlicher Pistol Tail", and the agent sorts them. Anything at its top level is new:
  - Work out each file's event from its name. Ask when it is unclear.
  - Check it before using it. Exports have come out all zeros (a muted track), so report a silent file instead of placing it.
  - Time-aligned stems of one sound (Shot, Mech, Deep, Tail) are summed into one file, turned down only if the sum would clip. The engine plays one file per event.
  - Put it in `public/audio/<event folder>/` with a plain name (`dash_01.wav`), delete that folder's placeholders, then move the originals into `Dev Dropped Audio for Agent/sorted/`.
- **Layered guns:** a gun with folders `player_fire_<weapon id>_<layer>` (for example `_main`, `_mech`, `_punch`, `_tail`) builds every shot from them. Each layer gets its own random file and its own pitch (`shot:close`'s `pitchRand`), so shots differ even with one file per layer. Layers ending in `_tail` fade out over `tailChokeMs` when the next shot fires, so only the last one of a burst rings out. In automatic fire, shots keep the gun's exact rhythm on the audio clock instead of the frame's, at most `shotSteadyMs` late (`interval` in `player:fire`). Both are sliders in F5. All three guns with stems use this.
  - Stems go in as they are: same start, so the user's crossfades survive, each turned down by the gain their sum would need not to clip.
  - More variations of a layer are more files in its folder. The user will send them later.
- A gun with only a folder `player_fire_<weapon id>` plays that one file; the rest share `player_fire`.
- `slot:pull`, `slot:win`, `slot:jackpot` and `slot:broke` are the stat machine's.
- `wild:pop`, `wild:bounce`, `wild:retaliate` and `wild:dash` (Momentum) are the wild rolls'. Slide-Reload plays `power:refill`.
- `drop:fall` and `drop:land` are the supply drop's: a load comes into sight, and hits the ground.
- `gate:tear` and `gate:tear_quiet` play when a gate opens or grows for a big pack.
- `soul:rise` plays when a soul leaves a body, `soul:crate` when it goes into the crate and `soul:obelisk` when it goes into the Obelisk, higher the fuller that is.
- `player:reload_end` and `player:slam` are second sounds of `player:reload` and `player:land`.
- **Loops by place** (`audioEngine.setPlace`, every frame from `main.ts`): each starts from its first second when the player arrives and fades out when they leave. `loop_menu_music` plays on the main menu only (the `menu` phase, not the end or pause screens), on the music bus. `loop_portal_hum` plays from the breach, `PORTAL_HUM_HEIGHT` up, only in the HQ. `loop_ambience` plays past the crossing. `loop_beacon_drone` and `loop_wheel_hum` run all the time. A new one is a `PlaceLoop` in `engine.ts` and a row in `ALL_AUDIO_LOOPS`.
- Browsers play nothing before the first click or key press. `unlockAudioOnce` in `main.ts` unlocks the audio on the first one anywhere, so the menu music starts on the menu itself.
- Volumes: defaults in `config.ts`, tuned values in `savedAudio.json` through the F5 panel. The saved master volume is 1.5. The file wins over the browser's copy (`savedConfig.ts`), so volumes tuned on another PC arrive with a git pull.
- Left silent on purpose: `player:shot`, `player:sprint_stop`, `shot:*`, `world:*`.
- Sounds only load from the dev server. A production build strips WAVs and has no manifest, so it is silent.

## Places

Every run gets a new map (`newMap()` in `main.ts`): a random place, never the same twice in a row, and a random seed. It is rolled when a run that crossed the breach ends or restarts. The mood is rolled with it. Entering the HQ and leaving again keeps both. A map that fails `checkMap` is rolled again, up to 8 times.

| Place | What makes it itself |
| --- | --- |
| `battlefield` (Trench Front) | The breach stands on a rise over a mud plain. Lines of deep trenches cross it, with boards, sandbags and wire. You leap them or run up their walls; the horde falls in and has to find a ramp. The statues stand at the breach |
| `valley` | The breach stands high on a shelf over a wide valley, a river winds to the Obelisk, huge slabs of rock lean out over it. Few trees, thin fog, long sight |
| `forest` | One straight cut between tall black trunks leads to the Obelisk, on pale ash. Off the cut you see a few trunks deep, so the horde is close when you notice it, and trunks stop bullets. Winding lanes, no rock walls |
| `bog` | Flat red moss to the horizon and still black water. A long lake mirrors the Obelisk and its beam, steel pylons wade across it. No cover at all: you see everything coming, and water slows the horde |
| `canyons` | Narrow gorges between banded cliffs, arches overhead, one long gorge from the breach to the Obelisk. The horde comes from two sides only: use the loops |
| `caves` | Underground: a nave of rock pillars, halls and side passages by candlelight. The Obelisk rises through a shaft in the roof, and light falls in on it |
| `city` | One avenue between ruined houses to the Obelisk, ring roads and side streets. Every corner hides something, and every block can be circled |

- **Each place must be distinct. The user cannot stress this enough.** Three tests: you can name it from the first look through the breach, you fight differently there, and it has one big thing no other place has. The checker cannot judge this: show the user views of several seeds, they decide.
- The Obelisk must be visible from the Reliquary through the breach. The top two thirds are enough: a new player should just know where to go.
- Every place needs room to outrun the horde, circle back and pick up shards, and ground that never snags or launches a fast player.
- **To add one:** a `PlaceId`, a row in `PLACES`, and a `Landform` if the ground has its own shape (proportions in `terrainConfig.ts`). `keepOpen()` keeps walls off its road and views. Then `npm run maps -- <id> 40`, look at it in the game, and show the user.
- **Forests:** a landform with `placeTrunks` fills `sampler.trunks`, once, only for maps that get built. Game and `npm run maps` use the same list. The walls' margins (`roadLane`, `poiMargin` and so on) hold the trees back there. Keep `trunkGap` above about 4 or a sprinting player catches on trunks, and `trunkRadius` below 0.9. Fallen trunks have no collider on purpose.
- Wheels fly through trees, in every place.
- **Mazes** (canyons, caves, city): the land says where it is solid (`rock(x, z) > 0`), `RockMass` turns that into walls. Every passage must lead on: the check drops crowds into the map and fails if more than 3% of the spots trap a player (`deadEnds` in `checkMaps.ts`).
- **`Routes`:** one flood from each player over a 3 m grid, only when they enter another cell, so the size of the horde costs nothing. Hosts and wheels follow it only while something blocks the straight line. Maps with routes show an arrow along the way to the exit while extracting.
- **Trenches are one-way for Hosts.** `footing()` says floor, wall, ground or ramp, and a Host never steps from a lower one to a higher, except onto a ramp. `Routes` floods the same way. One that is wedged far from the player climbs out after all (`CLIMB_OUT_DIST`). Keep the walls (`FRONT.lean`, `depth`) under the player's `maxSlopeAngleDeg`, and enough ramps that `npm run maps` still sees over 90% of the horde arrive.
- **Roofs** (`roof` and `holes` of a landform): `sampler.roofHeight()` stops the player's head. The mood's sky light is multiplied by `fill` in dark places.
- **Lamps:** `lights` puts lanterns or candles along the ways. They only shine because the three ember lights move to the nearest of them, so never add lights for them.
- **Solid houses** are colliders, not walls: the map check has to add them itself (`placeHouse`).
- **Water slows Hosts, never the player** (`hostWadeDepth`, `hostWadeSlow`), in every place. In the bog it is the only defence there is: put a pool between yourself and the horde. The dead and knocked down float.
- **Mirror water** (`mirror` in `PLACES`): the water shader works out the Obelisk, its beam and up to 10 pylons per pixel (`mirrorThings`, fed by `setReflections`). Nothing is drawn twice, so Hosts and trees have no reflection.
- `flooded` lets grass and telegraph poles stand in shallow water. `roadAboveWater` turns the road into a causeway.
- Ask the sampler where things are: `sampler.breach` for the breach and its direction, `sampler.pois` for the POIs. Not every place has every POI.
- **Fixed map for testing:** F1 World panel, place and seed. Picking one, or a mood there or in F4, ticks "Keep this map and mood every run" (`holdMap`), which only works in Dev Mode. The seed in `savedWorldParams.json` counts only while it is ticked.
- **Console, dev server only:** `__FAITH_VIEW__(back, up, side)` puts the camera at the breach facing the Obelisk (negative `back` is outside), `__FAITH_WORLD__()` hands out the sampler, camera, scene, horde, loadout, wild rolls and stat machine. `__FAITH_MAP__(place, seed, mood)` builds a map and leaves the HQ, then `__FAITH_POI__(id, dist, angle, up, aim)` stands `dist` meters from a POI, `angle` degrees around it from its trail, looking at height `aim`. Test at `http://[::1]:<port>` instead of `localhost`: it has its own `localStorage`, so test runs stay out of the user's run data, relics and hints.

## Points of Interest

Each POI is built in code after a picture in `Reference Images/` (not in git). **How they look is the user's to decide:** show views, do not restyle one unasked.

| POI | What it is | Picture |
| --- | --- | --- |
| Hanging Tree | A huge crown over a mound of roots and bodies, the impaled around it, two abbey ruins | `Hanging Tree`, `Men Impailed By Spikes` |
| Bombed Temple | A broken temple front glowing red, a pale disc at the end of the crypt | `Bombed out temple`, `Inside Bombed Temple`, `Grave Sites` |
| Radar Array | Three open lattice dishes, slowly turning | `Radar Dish`, `Stairs Leading somewhere` |
| Train Depot | Two straight tracks under bent masts, a signal tower, a train that never left. The tracks lead on to the gun of the Battle Line | `Train Depot` |
| Mega Statues | Two walls of robes with skulls leaning in. In the Trench Front they frame the Obelisk through the breach | `Mega Statues` |
| Battle Line | Trench, wire, tanks, the railway gun | `Trenches`, `Gas Coming In` |
| Crashed Airship | A burned-out frame to fight inside of, the tail standing up | None |

**The Roadside Graves** (`roadsideGraves.ts`, `sampler.graves`, picture `Grave Sites`) are the small first stop of every run: leaning three-barred crosses, a railed plot with the first crate, open graves, a wooden pole with its cables down, and the stat machine.

- They stand beside the road, never in it: the user disliked the crate in the road. `findGravesSlot` picks the spot, out of the view from the breach to the Obelisk. Numbers are in `GRAVES` in `terrainConfig.ts`. They end up about 70 m from the breach, and 130 m in the Trench Front and the Valley, where the statues or the slope take the room before that.
- They are **not** in `sampler.pois`: they do not wake the Obelisk or offer powers. A map without room for them is rolled again (`checkMap`).
- The lamp adds no light: the ember lights move to it.
- `__FAITH_POI__('graves', 20)` looks at them.

**Every POI gets a stat machine and two powers by itself** (`PoiCaptureSystem.rebuild`), a new one too. More than six POIs on a map need a higher `AT_POIS` and `MAX_ICONS`. New props must leave room for them near the crate: after changing a POI, look for "No room" in the console.

- **Build with `PoiKit`:** `kit.box`, `beam`, `tube`, `geo` and so on take a surface and a tint, `kit.at` nests, `kit.build` makes the meshes. Detail costs triangles but no draw calls: the Battle Line went from about 1,400 calls in view to 200. Never add single meshes for detail. Only what moves gets its own.
- `kit.absorb` bakes objects built the usual way. The Battle Line does that with its guns and tanks.
- Tints are what you see: `GAIN` makes up for textures that are nearly black, or red in the case of mud.
- **Bodies and cloth stay dark.** Only Hosts are bone-white, so a pale body reads as an enemy. The statues' skulls are the exception: they are 30 m up.
- Floors must be all but flush. Player and Hosts walk on the terrain only, and colliders only have a top.
- Keep every pocket open: the horde and the player need a way through, and the crate needs a clear spot. `npm run maps` does not know the POIs' colliders, so walk around in it.
- The statues must leave the middle of their corridor free up to the sky, or they hide the Obelisk from the breach.
- A map holds `WORLD_POINT_LIGHTS` at most: 1 light each for tree, depot and Battle Line, 2 each for temple, airship and statues, 3 for the radar.

## Moods

Every run also rolls a mood (`params.atmosphere`), never the same twice in a row and independent of the place: sky, fog, light, mist and film look.

| Mood | Look |
| --- | --- |
| `crimson` | Crimson Miasma. **Tuned by the user in `savedAtmosphere.json`: do not change it** |
| `lastLight` | Last Light: night sky over a golden horizon, long shadows |
| `paleAsh` | Pale Ash: a dead grey day, black shapes, the beam is the only warm thing |

- **To add one:** an id in `types.ts`, a name in `MOOD_NAMES` and values in `DEFAULT_ATMOSPHERE_CONFIGS`, starting from `TUNED_SCALE`. Tune it in F4 and look at it in every place: Hosts, shards, the gas and the Obelisk must stay easy to see.
- `beaconColor` colors half the sky, not just the beam. Keep it dark or the sky washes out.
- **The HQ keeps Crimson's light in every mood** (`ROOM_MOOD`). Fill light, exposure and film look are shared by the whole scene, so `applyLook` blends them at the crossing. A new value that also falls on the room belongs in `SceneLook`.
- Change it only through `setMood()`, never during a run: it bakes the gun's reflections anew.
- A place scales a mood's fog and mist (`fog`, `mist`) and may have its own ground colors (`ash`, `roadColor`).

## Terrain and movement

- **Shape:** calm, wide ground with a few huge rock walls. The walls carry the drama, so do not add bumps underfoot. Trenches and craters only appear where the trench biome dominates.
- **Walls:** separate ellipses, at least `wallGap` apart, so there are no dead ends. `buildKeepOpen()` in `biomes.ts` keeps the road, spur trails, railway, POIs, spawn, Obelisk and the view to it clear. A new POI or road must be added there.
- **Coverage:** lanes win over coverage. About 15% of the map fits, plus the rim. `wallCoverage` is an upper limit, and each place scales it (`walls`).
- **Leaning slabs** grow out of fixed rock masses in `RockWalls`, so they block players, Hosts and lanes like any wall. The part that leans out only stops bullets.
- **Tuning:** F1 World panel for coverage, height and hills, F1 movement panel for air control and slope limits, `terrainConfig.ts` for the rest.
- **Height:** use `sampler.groundHeight()` for anything that stands on, hits or moves over the ground. It reads the drawn mesh. `sample()` is the generator: slower, and up to several meters off at sharp edges.
- **Placement:** check `sample().wallDistance` (or `sampler.walls.distance()`) before placing anything. It is negative inside rock.
- **Player:** feet stick to downhills, air speed is kept, and `slideAlongWalls()` turns a step into steep ground into a glide. Every slope meant to be walked must stay under `maxSlopeAngleDeg`.
- **Enemies:** when a wall blocks the line to the player, each one picks the shorter way and keeps it (`wall`, `wallSide`). After rubbing against rock it backs off to open ground.

## Player Mode and Dev Mode

The mode lives in settings (`mode`) and sets `body.mode-player` or `body.mode-dev`. Player Mode hides telemetry and dev panels, blocks the dev keys, ignores the F1 resolution overrides, and clears god mode and fly mode.

| Key | Action | Mode |
| --- | --- | --- |
| `E` | Activate altar, take relic, swap guns. At a stat machine: Survival | Both |
| `Q` | At a stat machine: Attack | Both |
| `1`-`4` | Pick a card while some are on offer | Both |
| `G` | Use your relic (Halo, Trumpet) | Both |
| `R` / `F` | Reload / melee | Both |
| `Esc` | Pause and settings | Both |
| Backquote | Run Tuning panel | Dev |
| `F1`-`F5` | World panel, HUD, rig, atmosphere, sound | Dev |
| `1` / `2` | Spawn 5 wheels / 100 mixed Hosts | Dev |
| `3` / `4` / `5` | Kill all / full HP / god mode | Dev |
| `K` | Restart the run | Dev |

Quick tests in the Run Tuning panel: skip to holdout, instant 100% capture, respawn exit breach, level up to a target, open the nearest crate, skip time, skip a gas stage, pull in every shard, kill the nearest wheel, switch each power and evolution on or off, set the rank of each wild roll (Try a Wild Roll), hold any gun at any rarity, spawn a crowd of any Host type, switch any built relic on or off for this run (Try a Relic), and add relics to the shelf (Fill the Shelf). `window.__FAITH_RUN__` exposes the `RunState` in the console.

## Tutorials

One line of text below the crosshair names a key at the moment its move would help (`Hints`). A new player never sprinted, dashed or jumped, because Player Mode showed no controls. The user's rule: nothing worse than a bad tutorial. So:

- A hint never pauses the game, never has to be dismissed, and only one shows at a time.
- Making the move, prompted or not, ends its hint for good. Whoever knows the controls sees none.
- Ignored `hintMaxShows` times, it gives up for good.
- It must be true at that moment: "Shoot" needs a Host in front, "Jump over them" means a double jump, since a single one does not clear a Host.
- Teach before the fight what can be taught there. A second playtest run ended after 83 seconds with dash, sprint and shove each shown twice and none learned: nobody reads while being hit. So Shift is taught on the way to the breach. Dashes in the HQ do not count as knowing "Dash away".
- "Dash away" is `urgent`: it replaces any other hint, because being hit from behind is what kills new players.

| Hint | Shown when |
| --- | --- |
| `dash` | A Host just hit the player |
| `shoot` | A Host is close and in front, and the player has never fired |
| `shove` | A Host is in reach during a reload |
| `jump` | Hit again once dashing is known, or its hint has given up |
| `slide` | A sprint is running out of stamina |
| `sprint` | Walking for a while without shooting or being hit |
| `shift` | Walking in the HQ. Stays up in there until the player holds Shift or has dashed `hintDashes` times |
| `move` | Standing still in the HQ |

The Tutorials checkbox on the main menu turns them off. **Ticking it again forgets what was learned:** do that before handing the game to a new playtester. State is in `localStorage` `fb-hints-v1`.

To add one: an id and a row in `HINTS`, when it helps in `helps()`, and how it counts as learned.

## The HUD

The user found it busy. The rule since: in a fight only what keeps you alive shows, nothing is said twice, and only one thing points the way.

- **Always:** health, ammo, clock, XP, powers, wild rolls, the two multipliers. **Only when it matters:** stat icons, a new gun's name, dashes and stamina (while something is missing), the objective (`objectiveSec` once the compass is there).
- **Ammo is ticks, not a number** (`AmmoTicks`, after Modern Warfare 2 from 2009): lit, or hollow once fired, running out from the left. They fill up during a reload. Rounds past the magazine are gold. Red below a quarter, all gold when rounds go through everyone. Keep them small.
- At a stat machine the key prompt stands below the reels and the prizes below its board, so neither is covered.

## World titles

Huge letters that stand in the landscape at the big moments, like location titles in a film. The lines are in `src/game/titles.ts`, sizes, distances and times in the "World Titles" sliders.

| Title | Text | When |
| --- | --- | --- |
| `cross` | EXTRACT WITH THE RELIC | Crossing the breach, under the Obelisk |
| `charge` | CHARGE THE RELIC / SUMMON THE HORDE OF GOD | Once per run, within `titleChargeFrom` of the awake Obelisk, never inside a POI ring |
| `exit` | GET OUT | Taking the relic, toward the exit |

- Flat letters in one transparent plane: props and terrain stand in front of them, they have no collider, and each pixel thins out near the camera, so nobody mistakes them for something solid and they never hide a Host up close.
- Colors are half the mood's light and stay under the bloom threshold. Fog takes at most 30%, or they would vanish in the Caves.
- `place()` finds the room: walls, houses, the statues' robes and forest trunks make the text smaller, bring it closer or switch it to its `narrow` lines. It never covers more than the lowest quarter of the Obelisk. It reads a lot of ground, so call it ahead of time (the crossing's runs in `startRun`), and `show()` at the moment itself.
- During a run use `appear()` instead: it searches a little each frame, then shows the text. It turns aside where the Obelisk, rock or trees would hide it (`TITLE_TURN` in `main.ts`). The exit can lie right behind the Obelisk, so "GET OUT" may stand up to 120 degrees off, on the way around it. In mazes it aims along the route.
- The fade starts after `titleSeenSec` of having the text on screen, or when the player walks up to it. Looking away does not count.
- **The HUD is hidden** in the Reliquary and until the text at the crossing begins to fade, then fades in as the text fades out (`updateQuietHud` in `main.ts`, `body.hud-quiet`). The crate arrow used to sit right on the letters. It is back at once when the player is hurt, and after `titleHudMaxSec` in any case. The `[E]` prompt always shows, and so do key hints in the Reliquary, because Shift is taught there. A new HUD element that could cover the text belongs in `quietParts`.
- The crate arrow fades out while any title is in view. The rest of the HUD stays during `charge` and `exit`, because there are enemies around.
- Each title fires `title:<id>` when it appears. None has a sound file yet: the user scores them (`public/audio/title_cross/`, `title_charge/`, `title_exit/`).
- **To add one:** an id and a row in `titles.ts`, its size and distance with sliders in `gameConfig.ts`, its event in `events.ts` and `config.ts`, then `place()` and `show()`, or `appear()`.

## Run data

`RunLog` records every run from the crossing on, including ones that are quit, and keeps the last 200 in `localStorage` (`fb-runs-v1`). Nothing is sent anywhere: **Export Run Data** on the end screen downloads all of them as one JSON file, for balancing with real numbers.

- Times (`t`, `timeSec`) are real run seconds; `clock` is the horde's clock.
- Ids are the code ids, not the names players see. `lastRites` in `killsBy` counts kills with rounds that tear through.
- `place`, `seed` and `mood` say which map it was and how it looked.
- Leave out runs with anything in `dev`: dev tools were used. `tuning` lists values that differ from the code's defaults, `build` is the git commit.
- `hint` and `learned` events say which key hint appeared, and when the player first made a move. Moves first made in the HQ, or known from earlier runs, are in `movesKnown`; hints shown in the HQ are not recorded.
- `pull`: one pull at a stat machine, with its `machine` (kind), lever, cost, the heat before it, size and prize. Since format 3 size `jackpot` is a wild roll; before, it was a power, and `wild` a wild roll. `wilds` in a run holds their ranks at its end. `level` counts pulls since format 2.
- `exit_reached`: the player got to the exit, and how many the blast threw `down`. `held`: seconds held there so far; `heldSec` in a run is the total. Since format 4. Before, `exit_open` and `relic_fed`, with an exit that stayed sealed for 60 seconds.
- `clock_start`: the first POI was captured, and where the horde's `clock` started. Runs from before it had a clock that ran from the crossing.
- `road_crate`: the crate in the Roadside Graves was opened. `poi` is only for real POIs. `obelisk_awake`: the light reached the Obelisk.
- `power`: one taken at a POI, whether it was an evolution (`evolve`), and the one left behind (`other`). Since format 3.
- `waited` in a `draft` event: seconds the cards were on show before the pick. `cards_left`: hands never picked when the run ended. Older runs have `cards_asked` instead, for cards opened with `Tab`.
- Files from the same browser overlap. Tell runs apart by `id`.
- A new power, relic or damage source must pass its id to `creditKills` or `damagePlayer`. A new dev tool must call `runLog.devUsed`; callbacks of the dev panel do so by themselves.
- Changing what a field means: raise `FORMAT`.

## Settings (`localStorage`: `fb-settings-v1`)

| Key | Values |
| --- | --- |
| `mode` | `player`, `dev` |
| `tutorials` | Boolean: key hints, on the main menu |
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
| `poisToWake`, `obeliskSleepGlow` | 1, 0.12 | POIs that wake the Obelisk (0: always awake), brightness of its beam until then |
| `wakeRaySec`, `wakeShake`, `wakeShakeSec` | 1.2, 0.85, 3.5 | Waking: how long the light flies, how hard and how long the ground shakes |
| `roadCrateKills`, `roadCrateRing`, `roadCrateWave` | 10, 20, 6 | The crate in the Roadside Graves |
| `statMachines` | true | The stat machine. Off: cards at every level |
| `slotCostBase`, `slotCostStep` | 14, 6.5 | XP for the first pull, and more for each one after |
| `slotSpinSec`, `slotRadius` | 0.6, 5 | Length of a pull, range of `[Q]` and `[E]`. Keep it clear of `crateInteractRadius` around a crate nearby |
| `slotSmall*`, `slotMedium`, `slotLarge*`, `slotJackpot*`, `slotSureAfter` | | Odds as weights, and how heat shifts them |
| `slotMaxWilds` | 4 | Different wild rolls per run |
| `wildMaxRank`, `wildHeal` | 3, 0.25 | Highest rank, and the share of the HP per kill their kills give |
| `pop*`, `ricochet*`, `split*`, `slideReload*`, `retaliate*`, `momentum*`, `adrenaline*` | | One group per wild roll. `Rank` at the end: added by each rank after the first |
| `slotPaySmall`, `slotPayMedium`, `slotPayLarge` | 1, 1.5, 3 | Prizes in cards' worth |
| `host*`, `tough*`, `quick*` | | Health, speed (m/s) and damage per type; spawn ring, spacing |
| `pack*` | | Host pack sizes, the share of medium ones, and when big ones come |
| `contact*` | | Contact damage: gap between hits, crowd bonus and limit |
| `timeline` | | The clock, one row per point in time. Edited in the table, not with sliders |
| `rampMinutes` | 10 | When every other `Min`/`Max` pair reaches its `Max` |
| `hostWadeDepth`, `hostWadeSlow` | 1.1, 0.5 | How deep Hosts sink into water, and the share of their speed it costs at that depth |
| `hostFronts`, `hostFrontGapDeg`, `hostFrontSec` | 3, 110, 28 | Directions at once, the open side, seconds until they change |
| `hostSpawnSeen` | 90 | Closest a walker may rise in plain sight |
| `hostSpawnInView`, `hostViewDeg`, `hostViewDepth`, `hostViewWait` | false, 38, 11, 3 | Spawning in view only: degrees to each side, how deep they spread, seconds a blocked view holds them back. `hostSpawnSeen` plus the depth must stay below `hostRecycleDistance` |
| `hostGates`, `gateMax`, `gateOpenSec`, `gateHoldSec` | true, 3, 0.8, 4 | Gates: on, open at once, seconds to tear open, seconds open with nobody coming |
| `gateWidthMin`, `gateWidthMax`, `gateNear` | 3.5, 8, 30 | Width in meters, and how near a player makes one close |
| `gateMachineRadius`, `gateMachineNear`, `gateMachineSideDeg`, `gateObeliskRadius` | 30, 14, 75, 45 | Room without gates around the machine and the Obelisk; how near the machine the sides rule starts, and its angle |
| `gateTearGap` | 2.5 | Seconds between two gates at full volume. Here and not in F5, because it decides which sound plays |
| `wheelShare` | 0.02 | Wheels per walker spawned |
| `wheelBlastRadius`, `wheelBlastPush`, `wheelBlastDown` | 14, 14, 2 | Knockdown around a dying wheel: meters, m/s, seconds. Keep the radius above the wheels' `standoff` |
| `hordeStartDelay` | 6 | Quiet seconds after leaving the reliquary |
| `openingHold`, `openingAlive`, `openingRate` | true, 18, 0.9 | The clock waits for the first POI; most walkers and walkers per second until then |
| `openingSideDeg`, `openingFrontSec` | 25, 12 | They come from this far to each side of the view, looked at again after so many seconds |
| `openingUnseenRange`, `openingUnseenPace` | 24, 0.35 | Closer than this and out of view they creep, at this share of their speed |
| `openingFastSec`, `openingFastClock` | 90, 90 | A POI captured this soon starts the clock here, both in seconds |
| `captureKills`, `captureField` | 150, 1 | Kills in the ring to charge the relic: at least the first, or this many times the horde's limit at the minute the altar is lit (300 at minute 10, 460 at 12.5) |
| `captureIdleSec` | 180 | Seconds to capture without any kills |
| `captureRing` | 35 | Ring size |
| `relicPickupDelay` | 1.25 | Seconds before the relic can be taken |
| `relicPickupRadius` / `relicInteractRadius` | 3.2 / 6 | Walk-over / `[E]` range |
| `altarClockMinute`, `altarClockRate`, `altarWaveFill` | 8, 3, 0.6 | Once the altar is lit: minute the clock jumps to, its speed, share of the field filled |
| `relicWaveFill` | 1 | Share of the field filled when the relic is taken |
| `exitRunMin` / `exitRunMax` | 350 / 450 | Meters from the altar to the exit: on foot in a maze, else straight |
| `chaseSideDeg`, `chaseFrontSec` | 60, 4 | The chase: angle of the side directions, seconds until they are worked out again. Keep the angle above 50, or side packs use the gate ahead |
| `holdRadius`, `holdSec`, `holdChimeSec` | 25, 60, 15 | The dare: how close to the exit, seconds to the best odds, seconds between sounds |
| `exitBreachRadius` | 4.5 | Extraction zone |
| `exitBlast*` | 32, 14, 3, 0.9 | The player arriving at the exit: range in meters, push, seconds down, shake. Keep the range above `holdRadius`, and the time enough to run in and extract |
| `exitBreachClearance` | 6 | Prop-free radius around the exit |
| `extractionChannelDuration` | 2.0 | Seconds to extract |
| `extractionDecayMultiplier` | 2.0 | Decay speed after leaving the zone |
| `playerMaxHp` | 100 | Starting HP |
| `exploreEnemyPatrols` | false | Seed wheel patrols at run start |
| `starterWeaponId` | `mannlicher_m1896` | Weapon at run start (no slider) |
| `maxLevel`, `xpBase`, `xpStep`, `levelUpHeal` | 25, 5, 6, 5 | Level curve, in XP |
| `hostXp`, `quickXp`, `toughXp`, `wheelXp` | 1, 1, 6, 20 | Shard value |
| `shardPickupRadius`, `shardPullSpeed`, `shardMergeAt` | 4.5, 42, 350 | Shard pickup. Pull speed must stay above the player's top speed |
| `killHealOn`, `killHeal` | true, 0.1 | HP per kill for everyone. Vampire Survivor adds to it |
| `pistol*`, `smg*`, `shotgun*`, `rifle*`, `lmg*` | | Damage (per pellet), shots/s, magazine, reload, recoil per gun |
| `shotgunPellets`, `shotgunSpread*`, `shotgunRange`, `rifleWidth` | 12, 13° / 4°, 32, 0.25 | Pellets and their oval, how far they reach, how wide a rifle round hits |
| `*ShardsPerRound`, `*RefillKills` | | What You're Worth More as Ammo and Fall in Line+ ask of the shotgun, rifle and Lewis Gun |
| `up<Name>`, `up<Name>Max` | | Bonus per pick, and how often it can be picked |
| `pushDuration` | 25 | Seconds per push. Breathers are in the timeline |
| `enemyLeashDistance` | 130 | Hunters further away rejoin near the player |
| `holdoutSpawnMult`, `holdoutCapMult` | | Holdout pressure on top of the timeline |
| `ramSlots*`, `ramInterval*` | | Rams at once, and seconds between them |
| `soulRiseSec`, `soulFlySec`, `crateShake`, `crateGlow` | 0.45, 1, 0.09, 1 | Souls: seconds to rise and to fly in. The crate: meters it shakes when full, brightness |
| `obeliskFillGlow`, `obeliskSoulShake` | 1.2, 0.14 | The Obelisk when full: added brightness, shake per soul |
| `poi*`, `crate*`, `rarityWeight*`, `*DamageBonus` | | POI rings, crate odds, rarity bonuses |
| `powerLevel*` | 5, 12, 20 | Levels that offer a power, only with cards |
| `powerMax` | 2 | Powers per run. After that POIs evolve them |
| `powerIcon*` | | The powers over the POIs: size, height, how far they come down beside the crate, how close is through |
| `lastRites*`, `emptyHand*`, `ramDash*`, `hammer*`, `harvest*`, `dieFirst*`, `faith*`, `follow*` | | One group per power |
| `lastRitesRefillPerRound`, `emptyHandBowlDown`, `ramDashRefund`, `hammerLaunch` | 5, 1.5, 10, 7 | The evolutions |
| `melee*` | | Shove with `F`: range, push, gap between swings |
| `relicRush*`, `relicHalf*`, `relicFull*` | 85/13/2/0, 40/30/18/12, 10/12/18/60 | Relic odds (Common/Rare/Epic/Legendary) for leaving at once, after half of `holdSec` and after all of it. Blended in between |
| `gasChaseStart`, `gasChaseSurge`, `gasChaseSpeed`, `gasExitMargin` | 45, 2, 15, 3 | The gas behind the player: meters behind the altar, seconds to come up there, m/s, meters it stops outside `holdRadius` |
| `gasSqueezeSec` | 20 | Seconds after the best odds are reached until the gas has swallowed the exit |
| `testament*`, `candlePickup`, `filter*`, `rosaryGrace`, `seraph*`, `halo*`, `trumpet*`, `grail*`, `ophanim*` | | One group per relic |
| `relicValue*` | 1, 3, 6, 15 | What each relic adds to the shelf's worth, by rarity |
| `ascendCost`, `ascendCostStep` | 40, 20 | Shelf worth to break the next layer, and more per layer |
| `depthClockRate`, `depthRarity` | 0.15, 0.5 | Per layer: faster clock, fewer Commons |
| `gas*` | | Gas timings, radii and damage |
| `hitMarkSec`, `hitMarkMergeDeg` | 1.2, 40 | Hit marks: seconds on screen, and how close two hits share one |
| `titleCrossSize`, `titleCrossDist` | 5.6, 55 | Text at the crossing: height of a line and meters from the breach, where there is room |
| `titleCharge*`, `titleExit*` | 5, 45, 100 / 9, 45 | The same for the texts at the Obelisk and toward the exit, in meters from the player. `titleChargeFrom`: how close to the Obelisk it appears |
| `titleSeenSec`, `titleFadeSec`, `titleNear` | 2.2, 3, 12 | Text in the world: seconds in view before it fades, length of the fade, meters at which it is gone |
| `titleHudMaxSec` | 8 | Seconds after the crossing by which the HUD is back, even if nobody looked at the text |
| `compassFlySec`, `compassAimDeg` | 1.3, 7 | The arrow's flight to the compass, and how close to a mark the player has to look to read it |
| `objectiveSec`, `weaponNameSec`, `statIconSec` | 6, 4, 5 | Seconds the objective (with the compass), a new gun's name and the stat icons stay |
| `ringTextCaptures` | 3 | Crates opened, over all runs, until rings stop explaining themselves |
| `dropFirstSec`, `dropGapSec`, `dropFallSec` | 1.2, 0.6, 1.7 | Supply drop: seconds until the first, between places, and falling. A load must land before anyone can run there |
| `dropLength`, `dropSmokeSec`, `dropShake*` | 300, 5, 0.7 / 260 | Meters it is seen falling, seconds the trail stays, shake and its range |
| `hint*` | | When key hints appear, for how long and how often |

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
- **New public files:** Vite only serves public files its watcher knows. `server.watch.ignored` skips `public/models/Props/` (the user's raw downloads, ignored by git) and zips, which crashed it with EBUSY while being written; it must not skip the rest of `public/models/`, or files added while it runs come back as the HTML page until a restart.
- **The Reliquary's windows** look onto `Elsewhere`, not the game world: the Order's HQ is in another universe. It lives in `reliquaryGroup`, so the portal's stencil patch skips it and it hides on the crossing. Its materials draw only where the stencil is *not* 1, or its sky would cover the battlefield's sky through the breach. It draws after the room (`renderOrder` 5-6) so the depth test skips pixels behind walls. Its lighting is baked into vertex colors from `ELSEWHERE_SUN`, and the sun patches on the floor are drawn, not lit: no lights were added.
- **A hidden or covered browser pane draws no frames**, so the game stands still in a test and looks broken. Check `requestAnimationFrame` before hunting for a bug.
- **Shader warm-up:** `renderWarmUpFrame()` in `main.ts` draws everything once when the player enters. New meshes must already be in the scene (use `visible = false`), and passes that are skipped indoors must be forced there.
- **Compile target:** Three.js keys programs by render target output, so compile against `worldRT`, never the default framebuffer.
- **Shadow casters** without a texture can compile a depth shader mid-run, depending on draw order. Test new ones across a restart, or leave `castShadow` off as the crates do.
- **Lights:** keep the light count constant. Turn a light off with `intensity = 0`, never `visible = false`. Every map must have exactly `WORLD_POINT_LIGHTS` point lights outdoors: places with fewer get spare dark ones, and one with more logs a warning. The embers share three lights that move to the nearest embers.
- **New maps free the old one:** `ChunkManager.clearAll` disposes what the last map built. Anything new built per map must be disposed there too, or memory grows every run.
- **Terrain rebuilds** clear all colliders. Call `objectives.rebuild(...)` and then `poiCaptures.rebuild(...)` after each one, or the altar and crates lose their colliders and positions.
- **Run upgrades** never touch saved stats. Movement bonuses go through `controls.speedMult` / `bonusDashes`, because the F1 panel saves `controls.stats` to disk.
- **Enemy speed** is based on `controls.stats.baseSpeed`. Do not pass the upgraded speed, or move-speed upgrades do nothing.
- **Weapon models** are preloaded in `warmUpWorld()`. The floating copies in crates need their own materials: sharing them with the arms scene makes three.js re-resolve programs every frame.
- **Dev key gate:** the `F1`-`F5` gate near the top of `main.ts` must be registered before any dev panel is constructed, or that panel's own listener runs first.
- **Controls** start disabled; `controls.setEnabled(true)` runs when a run starts. Keys held through a pause screen (`held`) keep working afterwards, but never count as a new press. Clearing them made a playtester stand still after every level-up, back when cards stopped the game.
- **Pointer lock:** Chrome refuses to re-lock for about a second after `Esc`, so use `lockPointer()`, which retries.
- **Saving a dev panel** writes JSON into `src/`, which makes Vite reload the page and return to the menu. Rig Studio is the exception.

## Open items

**HUD, compass and supply drop** are built and the user has yet to play them. Theirs to judge: size and place of ticks and compass, how the drops look, and whether they miss the stat icons in a fight. `drop:*` has placeholder sounds.

What is agreed but not built. When the user asks what is still open, answer from this list. Remove an item once it is done.

**Heaven gates:** rules, look and placeholder tear sounds are built. The user has yet to judge flanks and look over full runs. Left: a closing sound, and the user's own tear sounds. No hum: gates close before anyone is near enough.

**World titles:** "GET OUT" is a placeholder. The user will rewrite it in `titles.ts`, and make the sounds.

**Places:**

- **First:** the user plays all seven places and says which feel different and which do not. All of them passed the map check, but only a person can judge that.
Maybe: leaning rocks you can run up and leap from.

**Moods:** maybe a fourth, an eclipse behind the beam in a black sky (reference "Beacon Light 2").

**POI tasks:** each POI asks for something different, the same task on every map. Three or four POIs per map, suited to the place. Never standing still, and always doable with the starting gun.

| POI | Task idea |
| --- | --- |
| Train Depot | The kill ring rides a cart down the track |
| Battle Line | Kills load the giant gun. Lure the horde into its blast |
| Crashed Airship | Grab the scattered supplies before the fire does |
| Radar Array | Hit three dishes before time runs out |
| Hanging Tree | Shoot the ropes |
| Bombed Temple | Hunt one big target and its guards |

**Draft:** the war table shows each POI's task and reward, so picks can be planned. Change the draft itself only after two places have been played. No upgrades like "more damage in forests".

**Wild rolls:** seven are built, with placeholder sounds. The user has not played Split Shot, Momentum and Adrenaline yet. A shotgun with Corpse Pop and Ricochet at rank III cleared 400 Hosts in 20 shots, so watch that pair.

**How the player gets stronger:** machines at the POIs and powers to run through are built, and the user has yet to play them. The look of machines, boards and icons is theirs to judge. If they like it, remove the level cards (`statMachines` off brings them back until then); do not polish the tray. Then the closing sound of the gates.

**The end run** (far exit, chase, dare) is built and the user has yet to play it. To judge: is the chase dense enough or too dense in the Canyons, Caves and City, is the gas noticed at all by someone who keeps sprinting (`gasChaseSpeed`), and does 60 seconds with a good build feel like a fair gamble? The sim says about three of four die trying, which is likely too high for a real player.

**The opening** (held clock, creeping Hosts, kills from inside the ring) is built and waits for a new player to try it. To judge: do they reach a POI, are they still surprised from behind, and are POIs now too easy for the user (then raise `poiKills*`)?

**POIs cover the capture ring:** some take up about half of the ring, which has bothered the user for a while. They want to come back to it: ask before changing it.

**The Lewis Gun** is in the crates with first numbers (`lmg*`). The user has posed it. Left for the user: its sounds (it plays the shared `player_fire`) and a reload clip. Its model is a single mesh, so pan and bolt cannot move by themselves in a reload clip.

**Questions for the user:** which of the places excites them least, and is one missing? Do deeper layers unlock new places and make them harder?
