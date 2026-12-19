---
"gitview": minor
---

feat(ui): kit de primitivos (PageShell/Panel/AsyncState) + página /repos como CRUD

Cria `src/components/ui/` com `PageShell`, `PageHeader`, `Panel`, `AsyncState`, `EmptyState`, `StatusPill` e `JobProgress` (CSS em `main.css`), documentado em `docs/contributing/ui-patterns.md` (EN + pt-BR). A página `/repos` vira o CRUD dos repositórios registrados sobre a API local: lista com status/último job (`JobProgress` + SSE), adicionar um a um com busca na org (`/api/github/repos`), editar refs (`PATCH /api/repos/:id`), remover com `useConfirm` (purga opcional do clone) e a seção "Análise" recolhida com os painéis cross-repo. O job `repo` ganha a fase `clone` (novo repo é clonado antes do fetch — `collect.ts --phase clone` lê o registro). Morrem `/settings/repos` e o modo `manage` do `RepoPicker`.
