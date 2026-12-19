---
title: Repositories
description: "Choosing the dashboard's repositories, how managed clones stay fresh and how to use clones you already have."
---

# Repositories

gitview reads repositories from one folder, `data/repos/` by default. The `/repos` CRUD fills the folder with managed clones (adding a repo runs a job with a `clone` phase), or you point `GITVIEW_REPOS_ROOT` at clones that already exist.

## Adding repositories

`/repos` is the repository CRUD (see [UI patterns](../contributing/ui-patterns.md) for the page layout). **adicionar repositório** opens a modal that lists repos through the GitHub API:

- **organização**: your orgs, plus the `<login> (pessoal)` entry with your personal repos;
- **buscar repositórios**: filters the list as you type;
- repos already registered are hidden;
- badges: **private** and **archived**.

The repository is added **one at a time** (`POST /api/repos`): the registration starts a background collection job (`clone → fetch → scan → classify → prune → compose`), shown in the row — current phase, `done/total`, log. "Atualizar todos" fans out one job per repo plus a global job. Removing a managed repo goes through the confirmation dialog and optionally purges the clone and the collected commits (`DELETE /api/repos/:id?purge=1`). Removal is always explicit: gitview never prunes clones just because they left the list.

## What managed clones are

The setup clones each repo as a bare clone (no working tree) in `data/repos/` and writes `GITVIEW_REPOS_ROOT=data/repos` to `.env`. After that:

- every collection starts with `git fetch --all --prune --tags` on each managed clone; a failed fetch falls back to the local cache with a warning;
- after the fetch (and the scope classification), the collector deletes from the database every commit no longer reachable from any ref of the repo (`git rev-list --all`) — the original commits of a squash-merged branch that was auto-deleted on the remote would otherwise inflate the totals forever. The effect is retroactive: historical totals can decrease without any new fact, and the collector log (`🧹 N commits inalcançáveis removidos (branches apagadas)`) is the only trace;
- the token is injected only into the git process environment, never on the command line or in the clone's config;
- each clone gets `remote.origin.pushurl=no-push`: pushing is impossible at the git level.

## Pointing at clones you already have

Set `GITVIEW_REPOS_ROOT` to the folder that holds the repos, one per subfolder. Normal checkouts and bare clones both work. Value precedence and path formats are in [The `.env` file](../configuration/env.md).

In this mode the numbers reflect the state of your local clones: run `git pull` in the repos before collecting to get fresh data. The unreachable-commit purge never applies here — only managed clones, which the collector has just fetched, are purged, since a normal checkout may have stale refs. The freshness badge in the navbar shows when the collection ran.
