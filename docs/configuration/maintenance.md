---
title: Data maintenance
description: What is regenerable, what survives cleanup, and when to re-collect all, clean and re-collect or delete data.
---

# Data maintenance

Everything the dashboard shows is generated data: the database and the JSONs rebuild themselves from the repositories. `.env`, `data/settings.json`, `data/repos.json` and `team.local.json` do not, and no cleanup ever touches them.

## What is regenerable

| path | regenerable | note |
|---|---|---|
| `data/gitview.db` (+ `-wal`/`-shm`) | yes | database recreated by the collectors |
| `public/data/*.json` | yes | the 8 fixed JSONs + the per-repo `graph-*.json` the frontend reads |
| `data/repos/` | yes, but slow | bare clones; re-cloning is the expensive part |
| `.env` | **no** | environment and the token |
| `data/settings.json` | **no** | global settings (edited in `/settings`) |
| `data/repos.json` | **no** | repo registry — refs, excludePaths per repo |
| `team.local.json` | **no** | the team roster |

## The actions

| action | what it does | when to use |
|---|---|---|
| ↻ in the navbar, or `pnpm collect` | incremental collection, only what changed | day-to-day refresh |
| **salvar + recoletar** (`/teams`) | light re-collection: re-applies aliases, no git scan | you changed an identity or profile |
| **recoletar tudo** (re-collect all) | full collection without deleting the database | stale or incomplete numbers |
| **limpar e recoletar** (clean and re-collect) | wipes database + JSONs and runs the full collection | new config must apply to the whole history |
| **apagar dados** (delete data) | wipes without collecting and returns to the setup (`/setup` → `/repos`) | switching org or handing over the machine |

- The **Manutenção dos dados locais** (local data maintenance) card in **Config** → **Geral** holds the last three actions, with a live collector log. The card and the ↻ button exist on the dev server only.
- Cleaning before re-collecting is what fixes a number computed with the wrong config: new `GITVIEW_EXCLUDE_PATHS`, a removed alias, a merge still stored in the database.
- The **apagar também os clones (data/repos)** switch applies only to **apagar dados**; the next collection re-clones everything. After that the app returns to `/setup`, same as the first run (with the GitHub account still connected it lands on `/repos`, empty).

## From the CLI

```bash
pnpm clean              # deletes data/gitview.db* + public/data/*.json
pnpm clean -- --repos   # also deletes the clones in data/repos
pnpm collect            # the 6 collectors in sequence + validation
pnpm collect:full       # the same chain with --full (full rescan + refetch)
pnpm collect:reaggregate # light: re-aggregation + PRs + team + validation
```

The `--` before `--repos` is required: without it pnpm does not forward the flag. After `pnpm clean`, run `pnpm collect` (or ↻) to regenerate the JSONs.

After upgrading an existing installation, `pnpm collect:reaggregate` emits `report-commits.json` from the current SQLite bank without `clean` or a full scan. Its `collect.ts --reaggregate` step does not run `git fetch` or `git log`, reclassify scopes or purge unreachable commits. The chained `collect-github.ts` step still fetches PRs through GraphQL. Keep the configured canonical timezone so its `day` values continue to match `daily.json`.

:::warning
None of these actions deletes config or roster: to zero out the token and the team, delete `.env` and `team.local.json` by hand.
:::

## Next steps

- [The .env file](./env.md): the keys that define what is collected.
- [Team config (`team.local.json`)](./team.md): the file that is never regenerated.
- [Collectors](../architecture/collectors.md): the `--full` and `--reaggregate` flags.
