<script setup lang="ts">
/**
 * Tela de Configurações (com dados já coletados) — sub-navegação própria
 * (Geral / Conta GitHub); o guard tira o usuário daqui no build estático
 * (endpoints /api/* não existem). Layout pelos primitivos do kit (#326).
 */
import PageHeader from '@/components/ui/PageHeader.vue'
import PageShell from '@/components/ui/PageShell.vue'

definePage({
  meta: {
    requiresData: true,
    requiresServer: true,
    section: 'settings',
    title: 'nav.page.settings',
  },
})

const links = [
  { label: 'Geral', to: '/settings' },
  { label: 'Conta GitHub', to: '/settings/account' },
]
const base = 'inline-flex items-center gap-1.5 py-2.5 px-2 text-sm font-medium border-b-2 border-transparent text-dimmed hover:text-default transition-colors'
const active = 'text-primary border-primary font-semibold'
</script>

<template>
  <PageShell>
    <PageHeader title="Configurações" description="settings globais, manutenção dos dados locais e conta do GitHub desta máquina" />

    <nav class="border-b border-default flex gap-1" aria-label="configurações">
      <RouterLink
        v-for="l in links"
        :key="l.to"
        :to="l.to"
        :class="base"
        :active-class="active"
      >
        {{ l.label }}
      </RouterLink>
    </nav>

    <RouterView />
  </PageShell>
</template>
