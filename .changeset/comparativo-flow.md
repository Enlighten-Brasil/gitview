---
"gitview": minor
---

feat(comparativo): métricas de PR/releases e mix de tipos no /compare

Cards de fluxo A×B com a semântica da casa — PRs mergeados/abertos, cycle time mediano (criação→merge, fmtDuration), reviews e merges sem review (sem review de outra pessoa não-bot) — mais releases (quantidade e cadência média entre releases de produção). Gráfico de mix de tipos (feat/fix/…) em barras agrupadas A×B a partir do monthlyTypes. Caveats rotulados na UI: github.json cobre ~400d de merged; tipos agregados por mês. Motor puro compareFlow.ts (PRs/releases/tipos) com 6 testes; i18n nos 3 locales.
