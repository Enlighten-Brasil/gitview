<script setup lang="ts">
/**
 * PageShell (issue #326) — container padrão de página: largura máxima,
 * padding e espaçamento vertical num lugar só. Substitui o
 * `max-w-[1320px] w-full mx-auto px-5 py-6 flex flex-col gap-4` copiado em
 * cada página. O conteúdo vem no slot default (normalmente seções em Panel).
 */
</script>

<template>
  <div class="page-shell">
    <slot />
  </div>
</template>
