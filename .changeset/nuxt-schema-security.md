---
"gitview": patch
---

fix(deps): atualiza @nuxt/schema para 4.6.4

Atualiza a dependência transitiva para a versão que corrige GHSA-mjrq-cffv-q4qc (CVE-2026-128070): o dev server do Nuxt podia servir arquivos de um diretório pai ao encontrar determinados arquivos de lock/workspace. O lockfile também atualiza pkg-types para 2.4.0, conforme o novo requisito da dependência.
