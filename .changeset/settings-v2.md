---
"gitview": minor
---

feat(settings): settings globais via API REST em data/settings.json; refs/excludePaths por repo

`data/settings.json` (gitignored, protegido da limpeza) vira o lar dos settings globais: `timezone`, `graphWindow`, `branchStaleDays`, `excludePaths`, `botBranches`, `bots`, `githubBots`, `githubOrg` e `githubClientId`. `GET/PATCH /api/settings` valida cada campo (`null` limpa, volta ao default) e devolve o efetivo + as chaves legadas ainda no `.env`. A precedência fica shell > settings.json > `.env` (legado, com aviso único) > default; `saveConfig` roteia os campos de settings para o JSON e o `.env` fica só com token e reposRoot. A tela `/settings` vira o form do kit (`PageShell`/`PageHeader`/`Panel`/`AsyncState`), o card "Refs dos repositórios" global sai (refs e excludePaths são por repo no CRUD `/repos`, com hint read-only no detalhe), o `/__setup/refs` e o `saveRepoRefs` morrem, e o `collect.ts` passa a usar as refs e exclusões por repo do registro. Docs EN/pt-BR (env, maintenance) atualizadas.
