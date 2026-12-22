# AGENTS.md: Faith Breachers

Single source of truth for every coding agent on this repo (Antigravity/Gemini and Claude Code).

## Rules

- Read this file before inspecting or editing anything. Update it before finishing a pass.
- Do not create a `CLAUDE.md` with its own rules. If one exists, its only content must be `@AGENTS.md`.
- Do not break the reliquary stencil portal, the crossing transition, or the post-exit collider and mist behaviour. See "Reliquary portal" below.
- No hardcoded gameplay numbers. Tuning goes in `src/game/gameConfig.ts` and gets a slider there.
- Target 60 FPS: no per-frame allocations, and no shader compiles during a run.
- Run `npm run build` (`tsc && vite build`) before reporting done.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Vite dev server, including the `/__*-save` routes that write tuning JSON into `src/` |
| `npm run build` | Type-check and bundle |

Stack: Three.js r170, TypeScript, Vite. There is no test suite. `lil-gui` comes from `three/examples/jsm/libs/lil-gui.module.min.js`, not a separate dependency.

## Module map

`src/main.ts` creates everything, wires callbacks, and owns the frame loop, player HP, menu flow and warm-up.

| Path | Role |
| --- | --- |
| `src/game/runState.ts` | `RunState`: phases, allowed transitions, events, run stats |
| `src/game/objectives.ts` | `ObjectiveSystem`: altar, capture, relic, exit breach, extraction |
| `src/game/gameConfig.ts` | `GameplayConfig` defaults and slider definitions |
| `src/game/savedGameplay.json` | Saved tuning overrides, written by the Dev Mode panel |
| `src/game/settings.ts` | `SettingsStore`: player settings, presets, persistence |
| `src/ui/menu.ts` | Main menu, settings, pause and end screens |
| `src/ui/playerHud.ts` | HP, level/XP, objective, progress bar, gas slot |
| `src/ui/devPanel.ts` | Backquote lil-gui panel: quick tests and gameplay tuning |
| `src/ui/hud.ts` | Telemetry, F1 world panel, crosshair, stamina/dash, flashes |
| `src/ui/controls.ts` | First-person movement, look, pointer lock, shake |
| `src/ui/atmosphereStudio.ts`, `soundPanel.ts` | F4 and F5 dev studios |
| `src/world/reliquary.ts` | Start room and stencil portal |
| `src/world/obeliskAltar.ts` | Altar, capture ring, lightning, relic visuals |
| `src/world/exitBreach.ts` | Exit placement search, portal, cyan beacon |
| `src/world/objectiveShaders.ts` | Shared ring and light-column shaders |
| `src/world/chunkManager.ts`, `biomes.ts`, `obeliskPath.ts` | Terrain chunks, sampling, layout and the Obelisk |
| `src/world/collision.ts` | Colliders, plus `isAreaClear(x, z, radius)` |
| `src/world/atmosphere.ts`, `sharedFog.ts`, `valleyMist.ts`, `godRayPass.ts` | Sky, lights, shadows, fog, mist, god rays |
| `src/world/gasBoundary.ts` | Existing static gas perimeter (not the future closing wall) |
| `src/enemies/throneAngel.ts` | Instanced enemy horde, patrols, `startSurge` / `stopSurge` |
| `src/player/viewmodel.ts`, `ballistics.ts`, `rigStudio.ts` | Arms and weapons, hitscan, F3 rig studio |
| `src/audio/engine.ts`, `events.ts` | Buses, user volumes, `audioBus` events |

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
| `holdout` | `[E]` at the altar. Starts the enemy surge |
| `relic_dropped` | `captureProgress` reaches 1. Lightning strike, surge stops |
| `extract` | Relic picked up (walk-over or `[E]`). Exit breach spawns |
| `victory` | `extractProgress` reaches 1 |
| `dead` | HP reaches 0 |

Change phase only through `run.transition(to)`; invalid edges are ignored with a console warning. "Paused" is a menu screen, not a phase: the phase stays live while the simulation gets `dt = 0`.

### Events: `run.on(event, listener)` returns an unsubscribe function

| Event | Payload |
| --- | --- |
| `phase:change` | `{ from, to }` |
| `player:kill` | `{ kills }` |
| `breach:spawn` | `{ x, y, z }` |
| `run:end` | `{ result, timeSec, kills, level }` |

### Hooks for the next pass (not implemented yet)

- **Closing gas wall:** subscribe to `phase:change`, and show its warning or timer with `playerHud.setGasStatus(text, warning)`. The static perimeter currently writes to that slot every frame in `main.ts`, so merge the two there.
- **XP and upgrade draft:** subscribe to `player:kill`, then write `run.xp` and `run.level`. The HUD and summary already show them; nothing grants XP today.
- **Adaptive music:** subscribe to `phase:change`.

## Player Mode and Dev Mode

The mode lives in settings (`mode`) and sets `body.mode-player` or `body.mode-dev`. Player Mode hides telemetry and dev panels, blocks the dev keys, ignores the F1 resolution overrides, and clears god mode and fly mode.

| Key | Action | Mode |
| --- | --- | --- |
| `E` | Activate altar, take relic | Both |
| `R` / `F` | Reload / melee | Both |
| `Esc` | Pause and settings | Both |
| Backquote | Run Tuning panel | Dev |
| `F1`-`F5` | World panel, HUD, rig, atmosphere, sound | Dev |
| `1` / `2` | Spawn 5 / 20 enemies | Dev |
| `3` / `4` / `5` | Kill all / full HP / god mode | Dev |
| `K` | Restart the run | Dev |

Quick tests in the Run Tuning panel: skip to holdout, instant 100% capture, respawn exit breach. `window.__FAITH_RUN__` exposes the `RunState` in the console.

## Settings (`localStorage`: `fb-settings-v1`)

| Key | Values |
| --- | --- |
| `mode` | `player`, `dev` |
| `resolution` | `low` 0.75, `medium` 1.0, `high` min(devicePixelRatio, 2) |
| `shadows` | `off`, `low` 1024, `high` 2048 |
| `postFx` | Boolean: mist, bloom, god rays, cinematic pass |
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
| `captureDuration` | 50 | Seconds in the ring for 0 to 100% |
| `captureDecayMultiplier` | 0.5 | Decay speed outside the ring, relative to charging |
| `captureRingRadius` | 13 | Ring size |
| `surgeInitialCount` | 12 | Opening wave |
| `surgeSpawnRate` | 1.5 | Extra spawns per second |
| `surgeMaxAlive` | 80 | Enemy cap during the surge |
| `relicPickupDelay` | 1.25 | Seconds before the relic can be taken |
| `relicPickupRadius` / `relicInteractRadius` | 3.2 / 6 | Walk-over / `[E]` range |
| `exitBreachMinDist` / `exitBreachMaxDist` | 120 / 200 | Exit distance from the Obelisk |
| `exitBreachRadius` | 4.5 | Extraction zone |
| `exitBreachClearance` | 6 | Prop-free radius around the exit |
| `extractionChannelDuration` | 3.0 | Seconds to extract |
| `extractionDecayMultiplier` | 2.0 | Decay speed after leaving the zone |
| `exploreEnemyPatrols` | true | Seed patrols at run start |
| `starterWeaponId` | `mannlicher_m1896` | Weapon at run start (no slider) |
| `baseXpToNextLevel` | 100 | XP bar size |

Other tuning has its own `saved*.json` beside its system. The matching `localStorage` keys are at the top of `src/main.ts`.

## Gotchas

- **Reliquary portal:** while `reliquary.inReliquary`, `syncWorldStencils()` patches every outdoor material to draw only where stencil equals 1. `exitReliquary()` restores them. A material cloned from a patched one inherits that state, which once made the Obelisk invisible after the crossing. `syncWorldStencils()` now detects this, so always go through it.
- **Shader warm-up:** `renderWarmUpFrame()` in `main.ts` draws everything once when the player enters. New meshes must already be in the scene (use `visible = false`), and passes that are skipped indoors must be forced there.
- **Compile target:** Three.js keys programs by render target output, so compile against `worldRT`, never the default framebuffer.
- **Lights:** keep the light count constant. Turn a light off with `intensity = 0`, never `visible = false`.
- **Terrain rebuilds** clear all colliders. Call `objectives.rebuild(...)` after each one or the altar loses its collider and position.
- **Dev key gate:** the `F1`-`F5` gate near the top of `main.ts` must be registered before any dev panel is constructed, or that panel's own listener runs first.
- **Controls** start disabled; `controls.setEnabled(true)` runs when a run starts.
- **Pointer lock:** Chrome refuses to re-lock for about a second after `Esc`, so use `lockPointer()`, which retries.
- **Saving a dev panel** writes JSON into `src/`, which makes Vite reload the page and return to the menu.
