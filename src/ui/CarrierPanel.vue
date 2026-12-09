<script setup lang="ts">
import { computed } from 'vue';
import { formatNumber } from './dashboard';
import type { Carrier } from './dashboard';
import HelpTip from './HelpTip.vue';

const props = defineProps<{ carriers: Carrier[] }>();

const total = computed(() => props.carriers.reduce((sum, c) => sum + (c.bandwidthMhz ?? 0), 0));
/** Every carrier with a known width gets its share of the strip; one without a width gets none. */
const segments = computed(() =>
  props.carriers
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => c.bandwidthMhz !== undefined && total.value > 0)
    .map(({ c, i }) => ({ key: i, c, style: { flexGrow: String(c.bandwidthMhz) } })),
);
const summary = computed(() => {
  const n = props.carriers.length;
  const count = n === 1 ? 'One carrier' : `${n} carriers at once`;
  return total.value > 0 ? `${count}, ${formatNumber(total.value)} MHz${n > 1 ? ' together' : ''}` : count;
});
const roleWord = (c: Carrier) => (c.role === 'primary' ? 'Primary' : 'Secondary');
</script>

<template>
  <section class="panel" aria-label="Carriers">
    <span class="label">Carriers<HelpTip term="Carriers" /></span>
    <p class="summary">{{ summary }}</p>
    <div v-if="segments.length" class="strip" aria-hidden="true">
      <span v-for="s in segments" :key="s.key" class="segment" :data-tech="s.c.tech" :style="s.style">
        <span class="mono">{{ s.c.band }}</span>
      </span>
    </div>
    <ul>
      <li v-for="(c, i) in carriers" :key="i" :data-rating="c.rating">
        <span class="band mono" :data-tech="c.tech">{{ c.band }}</span>
        <span class="role">{{ roleWord(c) }}<template v-if="c.bandwidthMhz !== undefined"> · {{ formatNumber(c.bandwidthMhz) }} MHz</template></span>
        <span v-if="c.rsrp !== undefined" class="value">
          <span class="num">{{ formatNumber(c.rsrp) }}</span><span class="unit">dBm</span><span class="word">{{ c.word }}</span>
        </span>
        <span v-else class="value none">no signal reported</span>
        <span v-if="c.sinr !== undefined" class="more mono">SINR {{ formatNumber(c.sinr) }} dB</span>
      </li>
    </ul>
    <p v-if="carriers.length > 1" class="hint">The network adds secondary carriers while data flows and drops them when it is quiet.</p>
  </section>
</template>

<style scoped>
.summary { margin: 0.4rem 0 0.8rem; font-size: 1.05rem; font-weight: 600; }
.strip { display: flex; gap: 3px; height: 28px; margin-bottom: 0.9rem; }
.segment {
  display: flex;
  align-items: center;
  min-width: 2.6rem;
  padding: 0 0.5rem;
  font-size: 0.75rem;
  border-radius: 6px;
  color: var(--ink);
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--line);
}
.segment[data-tech='5G'] { color: var(--accent-ink); background: var(--accent); box-shadow: none; }
ul { display: grid; gap: 0.6rem; margin: 0; padding: 0; list-style: none; }
li { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 0.15rem 0.75rem; align-items: baseline; }
.band { font-weight: 700; }
.band[data-tech='5G'] { color: var(--accent); }
.role { font-size: 0.8rem; color: var(--ink-2); }
.value { text-align: right; white-space: nowrap; }
.value.none { font-size: 0.8rem; color: var(--ink-3); }
.num { font-weight: 600; }
.word { margin-left: 0.5rem; font-size: 0.75rem; font-weight: 600; color: var(--rating); }
.more { grid-column: 2 / -1; font-size: 0.75rem; color: var(--ink-3); }
.hint { margin: 0.9rem 0 0; font-size: 0.8rem; color: var(--ink-3); }
</style>
