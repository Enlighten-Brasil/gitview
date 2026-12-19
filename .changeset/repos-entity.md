---
"gitview": minor
---

feat(repos): entidade Repositório com registro persistido (`data/repos.json`) + CRUD em `/api/repos`

`data/repos.json` passa a guardar a entidade `Repo` (`scripts/lib/repos-registry.ts`: seed dos clones existentes, sanitização de id/refs/excludePaths, CRUD puro). A API ganha `GET/POST /api/repos`, `GET/PATCH/DELETE /api/repos/:id` (detalhe com `resolvedRefs`; `?purge=1` apaga clone gerenciado + linhas do banco) e migra `GET /api/github/orgs` e `/api/github/repos?org=` dos antigos `/__setup/orgs|repos`. O registro semeia os clones já presentes na primeira leitura (sem migração manual) e não é apagado por `cleanLocalData`. Segundo passo do épico v2 (#321).
