# UI patterns

The v2 screens follow a single composition anatomy. Every new page (or page rework) uses the primitives in `src/components/ui/` instead of copying padding, containers, cards, or loading/empty/error states.

## Anatomy

```
PageShell
└── PageHeader            title + description + actions
    └── Panel             one section per panel (title/icon/actions/count)
        └── AsyncState    loading · error (retry) · empty · content
            └── content   table, list, chart, form
```

- **`PageShell`** — the page container: max width (`1320px`), padding and vertical rhythm. Never repeat `max-w-[…] mx-auto px-… py-… flex flex-col gap-…` in a page.
- **`PageHeader`** — page title, short description and the primary actions in the `actions` slot.
- **`Panel`** — the standard surfaced section (replaces ad-hoc `UCard`). Props: `title`, `icon`, `iconClass`, `count`, `flush` (body without padding, for tables/lists). Extra header actions go in the `actions` slot.
- **`AsyncState`** — the four states of any data section, driven by the flags the loaders already expose (`src/loader.ts`: `loading`, `error`, `networkError`, `serverError`). `#empty` slot for a custom empty state; `@retry` fires the reload. Never hand-roll a spinner or an error paragraph in a page.
- **`EmptyState`** — icon, title, description, optional CTA (`actionLabel`/`action-icon` + `@action`).
- **`StatusPill`** — status pill with a closed tone vocabulary (`neutral | info | success | warning | error`), optional icon and `spin`.
- **`JobProgress`** — progress of one queue job (`@/jobs` Job shape): current phase, `done/total`, bar while running, error text, optional collapsible log.
- **`StatCard`** — metric card (icon + value + label + optional delta).
- **`ChartPanel` / `TablePanel`** — chart/table wrappers (title + icon + actions), already used by the analysis panels.

## Rules

1. A page's root is `PageShell`; its first child is `PageHeader`.
2. Every data section is a `Panel`; its content is wrapped in `AsyncState`.
3. Loading/error/empty come from `AsyncState`, never re-implemented.
4. Cards are `Panel` (or `StatCard`/`ChartPanel`/`TablePanel`); no raw `UCard` with copied header markup in a page.
5. Destructive actions confirm through `useConfirm()` (UModal) — see the feedback conventions.
6. Strings live in `src/locales/<lang>/*.json` (flat keys with prefix); parity pt-BR/en-US/es-ES is enforced by `test/i18n.test.ts`.

## Reference page: `/repos`

`src/pages/(app)/repos/index.vue` is the first page built on the kit and the reference for the other menus:

- `PageShell > PageHeader` with the "add repository" action.
- `Panel (flush) > AsyncState` around the table of registered repos.
- Each row: repo (link to the detail), source/status `StatusPill`, `JobProgress` (active job or last one), refs summary, actions (refresh, edit refs, remove).
- "Add repository" modal searches the org through `GET /api/github/repos`, adds one repo at a time (`POST /api/repos`), and the collection job shows up in the row through the job queue SSE.
- Remove goes through `useConfirm` (optional clone purge); refs edition is a small modal (`PATCH /api/repos/:id`).
- The cross-repo analysis panels stay collapsed under an "Analysis" panel until the Repos menu rework.
