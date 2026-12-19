---
"gitview": minor
---

feat(jobs): fila de jobs em segundo plano por repositório + SSE, aposentando o `/__collect`

Fila persistente em `data/jobs.json` (`scripts/lib/jobs/queue.ts`): um job `repo` por repositório (fases `fetch → scan → classify → prune → compose`, chamando `collect.ts --repo X --phase Y`) e um job `global` (github/branches/graph/releases/team/check-data), com coalescing por repo, fan-out no "atualizar todos" e `interrupted` no boot. Runner injetável (`runner.ts`), executor por spawn (`executor.ts`), rotas `/api/jobs`, `/api/jobs/:id`, SSE `/api/jobs/events`, `POST /api/repos/:id/collect`, `POST /api/repos/collect-all` e `POST /api/collect/light`; `POST /api/maintenance/clean` substitui o `/__clean`. No frontend, `src/jobs.ts` (store + SSE com reconexão) e `src/collect.ts` passam a derivar o progresso da fila; o navbar ↻ = "atualizar todos". O `collect-plugin.ts` (e o `/__collect`) é aposentado; o middleware `/data` migra para o `api-plugin.ts`.
