---
"gitview": minor
---

feat(collect): pipeline por repositório + compose dos JSONs derivados do banco

O `collect.ts` (857 LOC) vira orquestração curta sobre módulos puros e testáveis: `scripts/lib/collect-core.ts` (agregação: buckets no fuso canônico, omit-prod, eixos `byScope`, `report-commits`, amostra de 100/autor), `scripts/lib/git-ops.ts` (`gitLogRepo`, `gitRevListAll`, `insertCommits`, `applyScopeToRepo`, `pruneUnreachable`, `sinceArgsFor`) e `scripts/lib/compose.ts` (compose dos quatro JSONs com `generatedAt` único, corte de heatmap fixado por rodada e re-cap global). O `collect.ts` expõe `scanRepo`/`classifyRepo`/`pruneRepo` por repo — base da fila de jobs (#325). JSONs recompostos byte-iguais aos atuais (fora `generatedAt`); `check:data` e `snapshot:metrics` verdes.
