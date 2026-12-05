---
"gitview": minor
---

feat(comparativo): modo Comparar no dashboard — A = período da sidebar, B = anterior por default

O comparativo vira um MODO do dashboard em vez de uma página com dois calendários (feedback de uso da #301): toggle "Comparar" na sidebar e chips de B (Período anterior · Mesmo período do ano passado · Personalizado, único que abre date picker). A janela A deriva sempre do período atual da sidebar (custom/preset/"Tudo"→30 dias), testada por helpers puros; os cards da Visão geral mostram A/B/Δ pelo motor compareWindows sobre daily.json, com tooltip da janela B e fallback para o comportamento anterior quando o daily.json não existe. Integração real nos painéis conhecidos — deltas de commits, linhas e devs/repos na cara.
