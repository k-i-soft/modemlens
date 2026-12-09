<script setup lang="ts">
import { computed } from 'vue';
import type { Generation } from './dashboard';
import HelpTip from './HelpTip.vue';

const props = defineProps<{ generation: Generation }>();

const DETAIL: Record<NonNullable<Generation['detail']>, string> = { SA: 'standalone', NSA: 'non-standalone, together with 4G' };
const OFFER: Record<NonNullable<Generation['offers']>, { short: string; long: string }> = {
  nsa: { short: '5G on data', long: 'the cell adds 5G NSA while data flows' },
  restricted: { short: 'no 5G for this SIM', long: 'the cell offers 5G NSA, but not for this SIM' },
};
const offer = computed(() => (props.generation.offers ? OFFER[props.generation.offers] : undefined));
const description = computed(() => {
  const d = props.generation.detail;
  return `Network: ${props.generation.label}${d ? `, ${DETAIL[d]}` : ''}${offer.value ? `, ${offer.value.long}` : ''}`;
});
/** 5G stands out, 4G and its IoT kinds are plain, 3G and 2G are quiet: the older the network, the less it shouts. */
const tier = computed(() => (props.generation.label === '5G' ? 'new' : ['3G', '2G'].includes(props.generation.label) ? 'old' : 'plain'));
</script>

<template>
  <div class="gen" :data-tier="tier" :title="`From the modem: ${generation.from}`">
    <span class="badge" role="img" :aria-label="description">
      <svg class="tower" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 13v8M9 21h6" />
        <circle cx="12" cy="11" r="1.6" />
        <path d="M8.5 7.5a5 5 0 0 0 0 7M15.5 7.5a5 5 0 0 1 0 7M5.6 4.6a9 9 0 0 0 0 12.8M18.4 4.6a9 9 0 0 1 0 12.8" />
      </svg>
      <span class="gen-label">{{ generation.label }}</span>
      <span v-if="generation.detail" class="gen-detail">{{ generation.detail }}</span>
    </span>
    <span v-if="offer" class="offer" :data-offer="generation.offers" aria-hidden="true">{{ offer.short }}</span>
    <HelpTip term="Network type" />
  </div>
</template>

<style scoped>
.gen { display: inline-flex; align-items: center; gap: 0.35rem; }
.badge {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.35rem 0.7rem 0.35rem 0.5rem;
  border-radius: 999px;
  color: var(--ink);
  /* The signal card is dark: its own surface and line colours, not the page's. */
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1.5px var(--line);
  white-space: nowrap;
}
.tower { width: 1.15rem; height: 1.15rem; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; }
.tower circle { fill: currentColor; stroke: none; }
.gen-label { font-size: 1.35rem; font-weight: 750; line-height: 1; letter-spacing: -0.02em; }
.gen-detail {
  align-self: flex-start;
  margin-top: 0.05rem;
  font-size: 0.66rem;
  font-weight: 650;
  letter-spacing: 0.06em;
  opacity: 0.85;
}
.offer { font-size: 0.72rem; font-weight: 600; color: var(--accent); white-space: nowrap; }
.offer[data-offer='restricted'] { color: var(--ink-3); }
[data-tier='new'] .badge { color: var(--accent-ink); background: var(--accent); box-shadow: none; }
[data-tier='old'] .badge { color: var(--ink-3); }
</style>
