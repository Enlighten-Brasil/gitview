---
"gitview": patch
---

fix(ci): revisão explícita do core-js no allowBuilds — CI deixa de quebrar no install

O core-js@3.51.0 (transitiva) entrou na árvore sem revisão de build script; como o allowBuilds do pnpm-workspace.yaml só listava esbuild e vue-demi, o pnpm 11 do CI tratava o core-js como não-revisado e o `pnpm install --frozen-lockfile` falhava com ERR_PNPM_IGNORED_BUILDS em TODOS os jobs (gates/test/docs) e no deploy agendado. Adiciona `core-js: false` — revisão explícita com negação (o postinstall só imprime banner de doação; menor privilégio, semântica da doc do pnpm) — sem afrouxar o strictDepBuilds nem a política de supply chain.
