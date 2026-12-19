# Padrões de UI

As telas da v2 seguem uma única anatomia de composição. Toda página nova (ou reformulada) usa os primitivos de `src/components/ui/` em vez de copiar padding, container, card ou estados de loading/vazio/erro.

## Anatomia

```
PageShell
└── PageHeader            título + descrição + ações
    └── Panel             uma seção por painel (título/ícone/ações/contagem)
        └── AsyncState    loading · erro (retry) · vazio · conteúdo
            └── conteúdo  tabela, lista, gráfico, formulário
```

- **`PageShell`** — o container da página: largura máxima (`1320px`), padding e ritmo vertical. Nunca repetir `max-w-[…] mx-auto px-… py-… flex flex-col gap-…` numa página.
- **`PageHeader`** — título, descrição curta e as ações primárias no slot `actions`.
- **`Panel`** — a seção padrão (substitui `UCard` ad hoc). Props: `title`, `icon`, `iconClass`, `count`, `flush` (corpo sem padding, para tabelas/listas). Ações extras do header vão no slot `actions`.
- **`AsyncState`** — os quatro estados de qualquer seção de dados, dirigidos pelas flags que os loaders já expõem (`src/loader.ts`: `loading`, `error`, `networkError`, `serverError`). Slot `#empty` para um vazio customizado; `@retry` dispara o reload. Nunca reimplementar spinner ou parágrafo de erro na página.
- **`EmptyState`** — ícone, título, descrição e CTA opcional (`actionLabel`/`action-icon` + `@action`).
- **`StatusPill`** — pílula de status com vocabulário fechado de tons (`neutral | info | success | warning | error`), ícone opcional e `spin`.
- **`JobProgress`** — progresso de UM job da fila (shape `Job` de `@/jobs`): fase atual, `done/total`, barra enquanto roda, texto de erro, log recolhível opcional.
- **`StatCard`** — card de métrica (ícone + valor + label + delta opcional).
- **`ChartPanel` / `TablePanel`** — wrappers de gráfico/tabela (título + ícone + ações), já usados pelos painéis de análise.

## Regras

1. A raiz da página é `PageShell`; o primeiro filho é `PageHeader`.
2. Toda seção de dados é um `Panel`; o conteúdo fica dentro de um `AsyncState`.
3. Loading/erro/vazio vêm do `AsyncState`, nunca reimplementados.
4. Card é `Panel` (ou `StatCard`/`ChartPanel`/`TablePanel`); nada de `UCard` cru com header copiado na página.
5. Ação destrutiva confirma via `useConfirm()` (UModal) — ver as convenções de feedback.
6. Textos vivem em `src/locales/<lang>/*.json` (chaves flat com prefixo); a paridade pt-BR/en-US/es-ES é cobrada por `test/i18n.test.ts`.

## Página de referência: `/repos`

`src/pages/(app)/repos/index.vue` é a primeira página sobre o kit e a referência para os próximos menus:

- `PageShell > PageHeader` com a ação "adicionar repositório".
- `Panel (flush) > AsyncState` em volta da tabela de repos registrados.
- Cada linha: repo (link pro detalhe), `StatusPill` de origem/status, `JobProgress` (job ativo ou último), resumo de refs, ações (atualizar, editar refs, remover).
- O modal "adicionar repositório" busca na org via `GET /api/github/repos`, adiciona um a um (`POST /api/repos`), e o job de coleta aparece na linha pelo SSE da fila de jobs.
- Remover passa pelo `useConfirm` (purga opcional do clone); edição de refs é um modal pequeno (`PATCH /api/repos/:id`).
- Os painéis cross-repo de análise ficam recolhidos num painel "Análise" até a reformulação do menu Repos.
