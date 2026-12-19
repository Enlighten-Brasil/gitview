<script setup lang="ts">
/**
 * Layout do setup de primeira execução (sem dados) — na v2 (issue #327) é SÓ
 * conectar o GitHub. Renderiza fora do shell do dashboard (sem rail/navbar).
 * Autenticado, o guard manda para /repos (o CRUD, vazio com CTA de adicionar);
 * em build estático os endpoints não existem e o diagnóstico substitui a tela.
 */
import { computed } from 'vue'
import { stats } from '@/data'
import { serverMode } from '@/router/guards'
import { repository } from '../../../package.json'

definePage({
  meta: {
    onboarding: true,
  },
})

// link de saída do beco sem saída: a URL do PRÓPRIO repo, já versionada no
// package.json (self-referencial) — nunca links de repos/times analisados
const projectUrl = repository.url.replace(/^git\+/, '').replace(/\.git$/, '')
const hasData = computed(() => stats.value != null)
</script>

<template>
  <div class="mx-auto flex max-w-2xl flex-col gap-6 p-8">
    <div>
      <h1 class="text-2xl font-bold">
        Conectar o GitHub
      </h1>
      <p class="text-sm text-dimmed">
        o gitview precisa de uma conta do GitHub para listar repositórios e coletar PRs e releases.
        Depois de conectar, adicione um repositório em <strong>Repositórios</strong> para começar a coleta.
      </p>
    </div>

    <UAlert
      v-if="!serverMode"
      color="warning"
      variant="subtle"
      icon="i-lucide-triangle-alert"
      title="Setup disponível apenas em modo dev"
    >
      <template #description>
        <template v-if="!hasData">
          Você abriu o build estático sem dados coletados: sem o <code>public/data/stats.json</code> não há dashboard para mostrar e o setup não roda aqui — os endpoints de configuração só existem no dev server (<code>pnpm dev</code> / <code>pnpm start</code>). Rode a coleta localmente e publique o <code>dist/</code> com os JSONs prontos.
        </template>
        <template v-else>
          Os endpoints de configuração só existem no dev server (<code>pnpm dev</code> / <code>pnpm start</code>). No build estático o dashboard é somente leitura — rode a coleta por lá e publique o <code>dist/</code> com os JSONs prontos.
        </template>
        <br>Documentação do projeto (manual, guia de configuração e release):
        <ULink :href="projectUrl" target="_blank" rel="noopener" class="font-medium underline">
          {{ projectUrl }}
        </ULink>
      </template>
    </UAlert>
    <RouterView v-else />
  </div>
</template>
