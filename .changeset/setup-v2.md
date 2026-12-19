---
"gitview": minor
---

feat(setup): setup v2 — só conectar o GitHub; sem dados o guard leva a `/repos`

O onboarding vira um passo único: `/setup` e `/setup/github` apenas conectam a conta do GitHub (device flow / PAT / ponte do `gh`). Autenticado e sem dados, o guard manda para `/repos` (o CRUD do #326), vazio com o CTA **adicionar repositório** — adicionar o primeiro repo dispara o job de coleta (`clone` → …) e os dados aparecem. Somem `/setup/repos`, `/setup/collect`, `/setup/team`, `src/wizard.ts`, `RunLog.vue`, `RepoPicker.vue`, o `setupStep` do `route.meta`, o SSE `/__setup/apply` e o `/__clean` (o `POST /api/maintenance/clean` do #325 cobre). A decisão do guard foi extraída pura (`src/router/gate.ts`) com testes. Docs EN/pt-BR reescritas (setup, quickstart, repositories, maintenance, publishing, pipeline, development) e README.
