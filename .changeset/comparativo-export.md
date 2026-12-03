---
"gitview": minor
---

feat(comparativo): exportação markdown/PDF do /compare + janelas na URL

Janelas A/B viajam na URL em vocabulário próprio (aFrom/aTo/bFrom/bTo,
sanitizado — completo ou nada, from ≤ to, datas inválidas rejeitadas) e o
link da barra de endereço sempre reflete o comparativo atual (round-trip
testado no browser). Exportação pelo mesmo markdown em três saídas — copiar,
baixar .md e PDF nativo (composables compartilhadas com /reports) — com
tabelas A·B·Δ·% de métricas, fluxo (PRs/releases com caveats) e evolução por
dev/repo. buildCompareReport/compareQuery puros com 5 testes; urlState
preserva o vocabulário de página nas regravações da query.
