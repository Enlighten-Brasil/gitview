---
"gitview": minor
---

feat(comparativo): motor puro de comparação de janelas (src/compare.ts + testes)

Motor PURO do comparativo entre duas janelas de dias (issue #300, épica #299): métricas por janela (commits, +/− linhas, dias ativos, commits/dia ativo, autores ativos, repos ativos, weekend/night) a partir do daily.json, deltas A×B com pct null quando B = 0 (sem divisão por zero), decomposição por autor e por repo com ordenação determinística, janela anterior equivalente de N dias (previousWindow — não é o deslocamento por meses de calendário do previousTotals) e helpers de janela (tamanho inclusivo, pertinência). Sem UI e sem coletores novos — lógica pura coberta por 17 testes.
