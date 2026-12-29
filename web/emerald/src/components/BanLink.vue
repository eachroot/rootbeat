<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue'
import { locale } from '@/i18n'
import type { NodeData } from '@/stores/nodes'
import { banLabel, dismissBans, showBans } from '../../../shared/bans.ts'

const props = defineProps<{ node: NodeData }>()
watch(() => [props.node.id, props.node.name, props.node.ssh_bans?.rev, props.node.canViewBans] as const,
  (current, previous) => {
    if (current.some((value, i) => value !== previous[i])) dismissBans(previous[0])
  })
onBeforeUnmount(() => dismissBans(props.node.id))
</script>

<template>
  <button v-if="node.online && node.ssh_bans" type="button" class="rb-ban-link" aria-haspopup="dialog"
    @click.stop="showBans(node.id, node.name, node.ssh_bans.rev, !!node.canViewBans)">
    {{ banLabel(node.ssh_bans.total, locale()) }}
  </button>
</template>
