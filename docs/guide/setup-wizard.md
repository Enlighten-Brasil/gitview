---
title: Setup — connect GitHub
description: "The v2 setup is just connecting GitHub: /setup and /setup/github. Repositories are added one by one from the /repos page."
---

# Setup — connect GitHub

In the v2 the setup is **only GitHub authentication**. There is no wizard of steps: with no collected data, the app opens `/setup` (which resolves to `/setup/github`) and, once you are authenticated, goes to `/repos` — the repositories page, empty, with the **adicionar repositório** (add repository) call to action.

| route | what it does |
|---|---|
| `/setup` | decides the entry point from the auth state (`/setup/github` without auth, `/repos` with auth) |
| `/setup/github` | connects your GitHub account (device flow, PAT or `gh` bridge) |

## Connecting GitHub

Follow one of the three authentication paths in [Connecting GitHub](./connecting-github.md). When the status shows **Conectado como @\<login\>**, the **continuar** button moves to `/repos`. To change or disconnect the account later, use Settings → **Conta GitHub** (`/settings/account`).

## From here: add repositories

`/repos` is the repository CRUD ([Repositories](./repositories.md)):

1. click **adicionar repositório**;
2. pick the organization and search the repository;
3. click **adicionar** — the repository is registered and a **collection job** starts in the background (phases `clone → fetch → scan → classify → prune → compose`), shown in the row (current phase, `done/total`, log);
4. when the job finishes the dashboard data is reloaded — the repo is in the charts.

Repositories are added **one at a time**; a job per repository, and "atualizar todos" (refresh all) fans out one job per repo plus a global job (PRs, branches, graph, releases, team). The queue lives in the navbar ↻ popover.

## Reopening / re-running later

With collected data, `/setup*` redirects to Settings (`/settings`, the **Config** item in the rail, dev only). There you use **recoletar tudo** (re-collect everything), **limpar e recoletar** (clear and re-collect) or **apagar dados** (delete data) — deleting data returns to `/setup` (or `/repos` with auth). Each action's effect is in [Data maintenance](../configuration/maintenance.md). Identities without a mapping are unified at `/teams#sem-mapeamento` (banner on the dashboard).

:::warning
Setup and Settings only exist in the dev server. In the static build (`pnpm build`), `/setup` shows the alert **Setup disponível apenas em modo dev** (setup available in dev mode only). With no collected data in the dist, the alert also explains what is missing and links out to the project documentation.
:::

## From the terminal

`pnpm setup` clones repositories in the terminal (it does not replace the UI flow — it is a shortcut to fill `data/repos/`):

```bash
pnpm setup              # interactive picker ("all" = non-archived, Enter = GITVIEW_DEFAULT_REPOS)
pnpm setup -- --yes     # no questions; requires GITVIEW_GITHUB_ORG
```

It uses the token from `.env` (or from `gh`, if logged in), clones the missing repos into `data/repos/` and writes `GITVIEW_REPOS_ROOT=data/repos` to `.env`. At the end it prints the next commands.
