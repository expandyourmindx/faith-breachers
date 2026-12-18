# Standing Rules

- Before any world gen work, read docs/feel-rules.md and the brief for the biome you're working on in docs/biomes/.
- New mechanics need code. New numbers go in config.
- Each build step gets its own branch (`step-01-config`, `step-02-sim`, and so on). Merge into `main` only once the step is playable.
- Commit prefixes: `feat:`, `fix:`, `chore:`, `tune:`. `tune:` commits touch only `/config`. Never mix config and code changes in one commit.
- Run `git status` before every commit and stage files by name. Never use `git add -A` without checking what it picks up.
- Never force push, rewrite history, or run `git reset --hard` without asking the user first.
- Any JSON the game or tools write (`config`, `emitters.json`, `props.json`) uses 2-space indent, keeps existing key order, uses LF line endings, ends with a trailing newline, and changes only the fields being edited. Save to Project must follow this so diffs show only what was tuned.

## Still to design / notes

- Step 11: the Exit Portal stays hidden until the holdout relic spawns.
- Demo ships with Shattered Basalt Spires only. Other biomes are parked until the demo is done.
