<script setup lang="ts">
import { computed } from 'vue';
import type { BandLive } from './dashboard';
import { DUPLEX_TEXT, bandInfo, bandLayer, channelMhz, frequencyText } from './bands';
import type { BandTech } from './bands';

const props = defineProps<{ tech: BandTech; band: number; active?: boolean; live?: BandLive }>();

const info = computed(() => bandInfo(props.tech, props.band));
const layer = computed(() => (info.value ? bandLayer(info.value) : undefined));
const title = computed(() => `${props.tech === 'lte' ? 'B' : 'n'}${props.band}${info.value ? ` · ${info.value.name}` : ''}`);
const span = computed(() => (info.value ? info.value.down[1] - info.value.down[0] : undefined));
const centre = computed(() =>
  props.live?.channel === undefined ? undefined : channelMhz(props.tech, props.band, props.live.channel));
const channelName = computed(() => (props.tech === 'lte' ? 'EARFCN' : 'NR-ARFCN'));
</script>

<template>
  <span class="details">
    <span class="title">{{ title }}</span>
    <template v-if="info">
      <span class="grid">
        <span class="k">Frequencies</span><span class="v">{{ frequencyText(info) }}</span>
        <span class="k">Width</span><span class="v">{{ span }} MHz in all, shared by the operators</span>
        <span class="k">Duplex</span><span class="v">{{ DUPLEX_TEXT[info.duplex] }}</span>
        <span class="k">{{ layer?.label }}</span><span class="v">{{ layer?.text }}</span>
        <span class="k">Used in</span><span class="v">{{ info.regions }}</span>
      </span>
    </template>
    <span v-else class="v">ModemLens has no details for this band.</span>
    <span v-if="live || active" class="now">
      <span class="k">Now</span>
      <span class="v">
        {{ live?.role === 'secondary' ? 'A secondary carrier' : 'The primary carrier' }}<template v-if="live?.bandwidthMhz">, {{ live.bandwidthMhz }} MHz wide</template><template v-if="live?.channel !== undefined">, channel {{ live.channel }} ({{ channelName }})</template><template v-if="centre !== undefined"> = {{ centre }} MHz down</template>.
      </span>
    </span>
  </span>
</template>

<style scoped>
.details { display: flex; flex-direction: column; gap: 0.5rem; font-family: var(--font-sans); font-weight: 400; color: var(--ink); }
.title { font-weight: 600; }
.grid { display: grid; grid-template-columns: max-content 1fr; gap: 0.3rem 0.75rem; }
.k { color: var(--ink-3); }
.now { display: grid; grid-template-columns: max-content 1fr; gap: 0.75rem; padding-top: 0.45rem; border-top: 1px solid var(--line); }
.now .k { color: var(--accent); font-weight: 600; }
</style>
