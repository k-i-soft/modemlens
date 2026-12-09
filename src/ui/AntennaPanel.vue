<script setup lang="ts">
import { formatNumber, METRICS } from './dashboard';
import type { AntennaSet } from './dashboard';
import HelpTip from './HelpTip.vue';

defineProps<{ antennas: AntennaSet[] }>();

const { min, max } = METRICS.rsrp;
const width = (rsrp: number) => ({ width: `${Math.max(2, Math.min(100, ((rsrp - min) / (max - min)) * 100))}%` });
</script>

<template>
  <section class="panel" aria-label="Receive paths">
    <span class="label">Signal per receive path<HelpTip term="Receive paths" /></span>
    <div v-for="set in antennas" :key="set.tech" class="set">
      <span v-if="antennas.length > 1" class="tech mono">{{ set.tech }}</span>
      <ul>
        <li v-for="p in set.ports" :key="p.port" :data-rating="p.rating">
          <span class="who mono">{{ p.name }}</span>
          <span v-if="p.rsrp !== undefined" class="value">
            <span class="num">{{ formatNumber(p.rsrp) }}</span><span class="unit">dBm</span><span class="word">{{ p.word }}</span>
          </span>
          <span v-else class="value none">no reading</span>
          <span class="track" aria-hidden="true"><span v-if="p.rsrp !== undefined" class="fill" :style="width(p.rsrp)" /></span>
          <span v-if="p.rsrq !== undefined || p.sinr !== undefined" class="more mono">
            <template v-if="p.rsrq !== undefined">RSRQ {{ formatNumber(p.rsrq) }} dB</template>
            <template v-if="p.rsrq !== undefined && p.sinr !== undefined"> · </template>
            <template v-if="p.sinr !== undefined">SINR {{ formatNumber(p.sinr) }} dB</template>
          </span>
        </li>
      </ul>
    </div>
    <p class="hint">
      The modem receives on up to four paths at once, RSRP on the bar. Which antenna connector a path uses depends on the
      band, so a path is not the same as a connector. A path far below the others, or one without a reading, usually
      means a connector without an antenna or a bad cable: watch the values while you connect or move one antenna.
    </p>
  </section>
</template>

<style scoped>
.set + .set { margin-top: 1rem; }
.tech { display: block; margin-bottom: 0.5rem; font-size: 0.75rem; color: var(--ink-3); }
ul { display: grid; gap: 0.75rem; margin: 0; padding: 0; list-style: none; }
li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0.25rem 1rem; align-items: baseline; }
.who { font-size: 0.8rem; color: var(--ink); }
.value { text-align: right; white-space: nowrap; }
.value.none { font-size: 0.8rem; color: var(--ink-3); }
.num { font-weight: 600; }
.word { margin-left: 0.5rem; font-size: 0.75rem; font-weight: 600; color: var(--rating); }
.track { grid-column: 1 / -1; grid-row: 2; height: 8px; background: var(--surface-2); border-radius: 4px; overflow: hidden; }
.fill { display: block; height: 100%; background: var(--rating-fill); border-radius: 4px; transition: width 0.3s ease; }
.more { grid-column: 1 / -1; font-size: 0.75rem; color: var(--ink-3); }
.hint { margin: 1rem 0 0; font-size: 0.8rem; color: var(--ink-3); }
</style>
