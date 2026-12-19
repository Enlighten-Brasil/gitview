---
title: Repositórios
description: "Escolha dos repositórios do dashboard, como os clones gerenciados se atualizam e como usar clones próprios."
---

# Repositórios

O gitview lê os repositórios de uma pasta, `data/repos/` por padrão. O CRUD de `/repos` preenche a pasta com clones gerenciados (adicionar um repo roda um job com fase `clone`), ou você aponta `GITVIEW_REPOS_ROOT` para clones que já existem.

## Adicionar repositórios

`/repos` é o CRUD de repositórios (o layout da página está em [Padrões de UI](../contributing/ui-patterns.md)). **adicionar repositório** abre um modal que lista os repos pela API do GitHub:

- **organização**: suas orgs, mais a entrada `<login> (pessoal)` com seus repos pessoais;
- **buscar repositórios**: filtra a lista enquanto você digita;
- repos já registrados ficam escondidos;
- badges: **private** e **archived**.

O repositório é adicionado **um a um** (`POST /api/repos`): o registro dispara um job de coleta em segundo plano (`clone → fetch → scan → classify → prune → compose`), visível na linha — fase atual, `done/total`, log. "Atualizar todos" faz fan-out de um job por repo mais um global. Remover um repo gerenciado passa pelo diálogo de confirmação e pode purgar o clone e os commits coletados (`DELETE /api/repos/:id?purge=1`). A remoção é sempre explícita: o gitview nunca faz prune de clones só porque saíram da lista.

## O que são os clones gerenciados

O setup clona cada repo como clone bare (sem working tree) em `data/repos/` e grava `GITVIEW_REPOS_ROOT=data/repos` no `.env`. Depois disso:

- toda coleta começa com `git fetch --all --prune --tags` em cada clone gerenciado; fetch que falha cai no cache local com warning;
- depois do fetch (e da classificação de escopo), o coletor apaga do banco todo commit que não está mais alcançável por nenhuma ref do repo (`git rev-list --all`) — os commits originais de uma branch squash-mergeada e apagada automaticamente no remote inflariam os totais para sempre. O efeito é retroativo: totais históricos podem diminuir sem nenhum fato novo, e o log do coletor (`🧹 N commits inalcançáveis removidos (branches apagadas)`) é o único rastro;
- o token é injetado só no ambiente do processo do git, nunca na linha de comando nem no config do clone;
- cada clone recebe `remote.origin.pushurl=no-push`: push é impossível no nível do git.

## Como apontar para clones que já existem

Defina `GITVIEW_REPOS_ROOT` com a pasta que contém os repos, um por subpasta. Checkouts normais e bare funcionam. A precedência dos valores e o formato dos caminhos estão em [O arquivo `.env`](../configuration/env.md).

Nesse modo os números refletem o estado dos seus clones locais: rode `git pull` nos repos antes de coletar para ter dados frescos. O expurgo de commits inalcançáveis nunca se aplica aqui — só os clones gerenciados, que o coletor acabou de atualizar com fetch, são expurgados, já que um checkout normal pode estar com refs desatualizados. O badge de frescor na navbar diz quando a coleta foi feita.
