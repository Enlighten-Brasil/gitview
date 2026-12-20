---
title: Setup — conectar o GitHub
description: "Na v2 o setup é só conectar o GitHub: /setup e /setup/github. Os repositórios são adicionados um a um na página /repos."
---

# Setup — conectar o GitHub

Na v2 o setup é **só a autenticação do GitHub**. Não há wizard de passos: sem dados coletados, o app abre `/setup` (que resolve para `/setup/github`) e, autenticado, segue para `/repos` — a página de repositórios, vazia, com o convite **adicionar repositório**.

| rota | o que faz |
|---|---|
| `/setup` | decide a entrada pelo estado da auth (`/setup/github` sem auth, `/repos` com auth) |
| `/setup/github` | conecta a conta do GitHub (device flow, PAT ou ponte do `gh`) |

## Conectar o GitHub

Siga um dos três caminhos de autenticação de [Conectando o GitHub](./connecting-github.md). Quando o status mostra **Conectado como @\<login\>**, o botão **continuar** segue para `/repos`. Para trocar ou desconectar a conta depois, use Configurações → **Conta GitHub** (`/settings/account`).

## Daqui em diante: adicionar repositórios

`/repos` é o CRUD de repositórios ([Repositórios](./repositories.md)):

1. clique em **adicionar repositório**;
2. escolha a organização e busque o repositório;
3. clique em **adicionar** — o repositório é registrado e um **job de coleta** começa em segundo plano (fases `clone → fetch → scan → classify → prune → compose`), visível na linha (fase atual, `done/total`, log);
4. ao terminar, os dados do dashboard recarregam — o repo entra nos gráficos.

Os repositórios entram **um a um**; um job por repositório, e "atualizar todos" faz fan-out de um job por repo mais um job global (PRs, branches, grafo, releases, time). A fila vive no popover do ↻ do navbar.

## Reabrir / rodar de novo depois

Com dados coletados, `/setup*` redireciona para as Configurações (`/settings`, item **Config** na rail, só em dev). Lá você usa **recoletar tudo**, **limpar e recoletar** ou **apagar dados** — apagar dados volta ao `/setup` (ou `/repos` com auth). O efeito de cada ação está em [Manutenção dos dados](../configuration/maintenance.md). Identidades sem mapeamento são unificadas em `/teams#sem-mapeamento` (banner no dashboard).

:::warning
O setup e as Configurações só existem no dev server. No build estático (`pnpm build`), `/setup` mostra o alerta **Setup disponível apenas em modo dev**. Sem dados coletados no dist, o alerta também explica o que falta e aponta a documentação do projeto.
:::

## Pelo terminal

`pnpm setup` clona repositórios no terminal (não substitui o fluxo da UI — é um atalho para preencher `data/repos/`):

```bash
pnpm setup              # seletor interativo ("all" = não arquivados, Enter = GITVIEW_DEFAULT_REPOS)
pnpm setup -- --yes     # sem perguntas; exige GITVIEW_GITHUB_ORG
```

Usa o token do `.env` (ou do `gh`, se logado), clona os repos que faltam em `data/repos/` e grava `GITVIEW_REPOS_ROOT=data/repos` no `.env`. No fim, imprime os próximos comandos.
