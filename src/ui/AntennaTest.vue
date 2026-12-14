<script setup lang="ts">
import { computed, ref } from 'vue';
import { formatNumber, MASK, METRICS, RATING_WORDS, rate } from './dashboard';
import { POINT_MAX_SAMPLES, RECORD_SECONDS, cellChanged, previousWithCell } from './antennaTest';
import type { ActiveRecording, Best, RadioSample, Recording, Stat } from './antennaTest';
import ToggleSwitch from './ToggleSwitch.vue';
import HelpTip from './HelpTip.vue';

export type AntennaTestEvent =
  | { kind: 'toggle'; on: boolean }
  | { kind: 'record'; name: string; seconds: number }
  | { kind: 'cancel' }
  | { kind: 'reset-best' }
  | { kind: 'remove'; id: string }
  | { kind: 'clear' }
  | { kind: 'download' }
  | { kind: 'sound'; on: boolean };

const props = defineProps<{
  enabled: boolean;
  paused: boolean;
  samples: RadioSample[];
  best: Best;
  recording: ActiveRecording | null;
  recordings: Recording[];
  recordError: string | null;
  /** Undefined while pointing can run; otherwise why it cannot. */
  blocked?: string;
  /** Whether each reading beeps. */
  sound: boolean;
  /** Masks the cell (PCI), like the rest of the page. */
  hideIdentifiers: boolean;
}>();
const emit = defineEmits<{ (e: 'action', event: AntennaTestEvent): void }>();

const latest = computed(() => props.samples.at(-1));
const pci = (cell: string | undefined) => (cell === undefined ? '' : `PCI ${props.hideIdentifiers ? MASK : cell}`);
const rated = (metric: 'rsrp' | 'sinr', v: number | undefined) => (v === undefined ? undefined : rate(metric, v));

const status = computed(() => {
  if (props.blocked) return props.blocked;
  if (props.paused) return 'Paused while a scan or an action runs.';
  return 'Reads the serving cell once a second, and each receive path where the modem reports it. Never part of a report.';
});

// ---- SINR trace ----
const W = 600;
const H = 64;
const sinrs = computed(() => props.samples.map((s) => s.sinr));
const domain = computed(() => {
  const v = sinrs.value.filter((x): x is number => x !== undefined);
  const low = Math.min(METRICS.sinr.fair, ...v) - 2;
  const high = Math.max(METRICS.sinr.excellent, ...v) + 2;
  return { low, high };
});
const trace = computed(() => {
  const slots = Math.max(30, Math.min(POINT_MAX_SAMPLES, props.samples.length));
  const n = props.samples.length;
  const parts: string[] = [];
  let pen = 'M';
  props.samples.forEach((s, i) => {
    if (s.sinr === undefined) {
      pen = 'M';
      return;
    }
    const x = W - (n - 1 - i) * (W / (slots - 1));
    const y = H - ((s.sinr - domain.value.low) / (domain.value.high - domain.value.low)) * H;
    parts.push(`${pen}${x.toFixed(1)} ${y.toFixed(1)}`);
    pen = 'L';
  });
  return parts.join(' ');
});

/** Where the modem moved to another cell, at the same x as the trace. */
const cellChanges = computed(() => {
  const slots = Math.max(30, Math.min(POINT_MAX_SAMPLES, props.samples.length));
  const n = props.samples.length;
  return props.samples.flatMap((s, i) => (cellChanged(previousWithCell(props.samples, i), s) ? [W - (n - 1 - i) * (W / (slots - 1))] : []));
});

// ---- per path ----
const { min, max } = METRICS.rsrp;
const pathWidth = (rsrp: number) => ({ width: `${Math.max(2, Math.min(100, ((rsrp - min) / (max - min)) * 100))}%` });

// ---- recording ----
const name = ref('');
const seconds = ref<number>(RECORD_SECONDS[0]);
const elapsed = computed(() => {
  const r = props.recording;
  const last = r?.samples.at(-1);
  return r && last ? Math.min(r.seconds, Math.round((last.at - r.startedAt) / 1000)) : 0;
});
const progress = computed(() => ({ width: `${props.recording ? (elapsed.value / props.recording.seconds) * 100 : 0}%` }));
function record() {
  emit('action', { kind: 'record', name: name.value, seconds: seconds.value });
  name.value = '';
}

// ---- comparison ----
const pathNames = computed(() => [...new Set(props.recordings.flatMap((r) => r.paths.map((p) => p.name)))]);
const bestId = computed(() => {
  const withSinr = props.recordings.filter((r) => r.sinr !== undefined);
  if (withSinr.length < 2) return undefined;
  return withSinr.reduce((a, b) => (b.sinr!.mean > a.sinr!.mean ? b : a)).id;
});
const range = (s: Stat) => `${formatNumber(s.min)} to ${formatNumber(s.max)}`;
const pathSinr = (r: Recording, p: string) => r.paths.find((x) => x.name === p)?.sinr;
const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};
const confirmClear = ref(false);
</script>

<template>
  <section class="panel" aria-label="Antenna test">
    <span class="label">Antenna test<HelpTip term="Antenna test" /></span>

    <div class="bar">
      <ToggleSwitch
        label="Pointing mode"
        :model-value="enabled"
        :disabled="!enabled && (blocked !== undefined || paused)"
        @update:model-value="emit('action', { kind: 'toggle', on: $event })"
      />
      <ToggleSwitch
        label="Sound"
        :model-value="sound"
        :disabled="blocked !== undefined"
        @update:model-value="emit('action', { kind: 'sound', on: $event })"
      />
      <span class="status">{{ status }}</span>
    </div>

    <div v-if="enabled" class="pointing">
      <div class="big">
        <div class="metric" :data-rating="rated('sinr', latest?.sinr)">
          <span class="name">SINR</span>
          <span class="value"><span class="num">{{ latest?.sinr === undefined ? '–' : formatNumber(latest.sinr) }}</span><span class="unit">dB</span></span>
          <span v-if="latest?.sinr !== undefined" class="word">{{ RATING_WORDS[rated('sinr', latest.sinr)!] }}</span>
          <span class="best mono">best {{ best.sinr === undefined ? '–' : `${formatNumber(best.sinr)} dB` }}<template v-if="best.sinr !== undefined && best.sinrCell">, {{ pci(best.sinrCell) }}</template></span>
        </div>
        <div class="metric" :data-rating="rated('rsrp', latest?.rsrp)">
          <span class="name">RSRP</span>
          <span class="value"><span class="num">{{ latest?.rsrp === undefined ? '–' : formatNumber(latest.rsrp) }}</span><span class="unit">dBm</span></span>
          <span v-if="latest?.rsrp !== undefined" class="word">{{ RATING_WORDS[rated('rsrp', latest.rsrp)!] }}</span>
          <span class="best mono">best {{ best.rsrp === undefined ? '–' : `${formatNumber(best.rsrp)} dBm` }}<template v-if="best.rsrp !== undefined && best.rsrpCell">, {{ pci(best.rsrpCell) }}</template></span>
        </div>
        <button type="button" class="reset" @click="emit('action', { kind: 'reset-best' })">Reset best</button>
      </div>
      <p v-if="latest" class="context mono">
        {{ latest.generation ?? 'Network type unknown' }}<template v-if="latest.bands.length"> · {{ latest.bands.join(' + ') }}</template><template v-if="latest.cell"> · {{ pci(latest.cell) }}</template>
      </p>
      <div class="trace" role="img" :aria-label="latest?.sinr === undefined ? 'SINR over time, no reading yet' : `SINR over time, now ${latest.sinr} dB`">
        <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" aria-hidden="true">
          <line v-for="x in cellChanges" :key="x" class="cell-change" :x1="x" :x2="x" y1="0" :y2="H" vector-effect="non-scaling-stroke" />
          <path :d="trace" class="line" vector-effect="non-scaling-stroke" />
        </svg>
      </div>
      <ul v-if="latest?.paths.length" class="paths">
        <li v-for="p in latest.paths" :key="p.name" :data-rating="rated('rsrp', p.rsrp)">
          <span class="who mono">{{ p.name }}</span>
          <span class="track" aria-hidden="true"><span v-if="p.rsrp !== undefined" class="fill" :style="pathWidth(p.rsrp)" /></span>
          <span class="nums mono">
            <template v-if="p.rsrp !== undefined">{{ formatNumber(p.rsrp) }} dBm</template><template v-else>no reading</template>
            <template v-if="p.sinr !== undefined"> · {{ formatNumber(p.sinr) }} dB</template>
          </span>
        </li>
      </ul>
    </div>

    <div class="record">
      <template v-if="recording">
        <p class="recording">Recording “{{ recording.name }}”: {{ elapsed }} of {{ recording.seconds }} s</p>
        <span class="progress" aria-hidden="true"><span class="done" :style="progress" /></span>
        <button type="button" @click="emit('action', { kind: 'cancel' })">Cancel</button>
      </template>
      <form v-else class="form" @submit.prevent="record">
        <label class="field">
          <span>Name of this setup</span>
          <input v-model="name" type="text" maxlength="60" placeholder="e.g. window, panel antenna" />
        </label>
        <label class="field">
          <span>Duration</span>
          <select v-model.number="seconds">
            <option v-for="s in RECORD_SECONDS" :key="s" :value="s">{{ s }} s</option>
          </select>
        </label>
        <button type="submit" class="primary" :disabled="blocked !== undefined || paused">Record</button>
      </form>
      <p v-if="recordError" class="error" role="status">{{ recordError }}</p>
    </div>

    <div v-if="recordings.length" class="compare">
      <div class="table-wrap">
        <table>
          <caption>Saved recordings, SINR as average and range</caption>
          <thead>
            <tr>
              <th scope="col">Setup</th>
              <th scope="col">Network</th>
              <th scope="col" class="n">SINR</th>
              <th scope="col" class="n">RSRP</th>
              <th v-for="p in pathNames" :key="p" scope="col" class="n mono">{{ p }}</th>
              <th scope="col"><span class="sr-only">Delete</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in recordings" :key="r.id" :data-best="r.id === bestId || undefined">
              <th scope="row">
                <span class="setup">{{ r.name }}</span>
                <span class="sub">{{ [r.modem, when(r.at), `${r.seconds} s`].filter(Boolean).join(' · ') }}</span>
              </th>
              <td>
                <span>{{ r.network ?? '–' }}</span>
                <span class="sub mono">{{ [r.generation, r.bands.join('+')].filter(Boolean).join(' · ') }}</span>
                <span v-if="r.cells?.length" class="sub mono">PCI {{ hideIdentifiers ? MASK : r.cells.join(', ') }}</span>
              </td>
              <td class="n" :data-rating="r.sinr ? rate('sinr', r.sinr.mean) : undefined">
                <template v-if="r.sinr">
                  <span class="num">{{ formatNumber(r.sinr.mean) }}</span><span class="unit">dB</span>
                  <span class="sub mono">{{ range(r.sinr) }}</span>
                </template>
                <template v-else>–</template>
              </td>
              <td class="n" :data-rating="r.rsrp ? rate('rsrp', r.rsrp.mean) : undefined">
                <template v-if="r.rsrp">
                  <span class="num">{{ formatNumber(r.rsrp.mean) }}</span><span class="unit">dBm</span>
                  <span class="sub mono">{{ range(r.rsrp) }}</span>
                </template>
                <template v-else>–</template>
              </td>
              <td v-for="p in pathNames" :key="p" class="n mono">{{ pathSinr(r, p) ? formatNumber(pathSinr(r, p)!.mean) : '–' }}</td>
              <td>
                <button type="button" class="icon" :aria-label="`Delete ${r.name}`" @click="emit('action', { kind: 'remove', id: r.id })">×</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="hint">
        Path columns are the average SINR in dB. Recordings stay in this browser until you delete them, so a second tab
        with another modem adds to the same table.
      </p>
      <div class="actions">
        <button type="button" @click="emit('action', { kind: 'download' })">Download CSV</button>
        <template v-if="confirmClear">
          <span class="confirm">Delete all {{ recordings.length }} recordings?</span>
          <button type="button" class="danger" @click="emit('action', { kind: 'clear' }); confirmClear = false">Delete all</button>
          <button type="button" @click="confirmClear = false">Keep</button>
        </template>
        <button v-else type="button" @click="confirmClear = true">Delete all…</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.bar { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem 0.9rem; margin-top: 0.6rem; }
.status { font-size: 0.8rem; color: var(--ink-3); }
.pointing { margin-top: 1rem; animation: panel-in 0.25s ease-out both; }
.big { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 0.75rem 2rem; }
.metric { display: grid; grid-template-columns: auto auto; gap: 0 0.6rem; align-items: baseline; }
.metric .name { grid-column: 1 / -1; font-size: 0.75rem; font-weight: 600; letter-spacing: 0.04em; color: var(--ink-3); }
.metric .num { font-size: 2.6rem; font-weight: 700; line-height: 1.05; letter-spacing: -0.02em; color: var(--rating, var(--ink)); }
.metric .unit { margin-left: 0.2rem; }
.metric .word { font-size: 0.8rem; font-weight: 600; color: var(--rating); }
.metric .best { grid-column: 1 / -1; font-size: 0.75rem; color: var(--ink-3); }
.reset { margin-left: auto; }
.context { margin: 0.6rem 0 0; font-size: 0.8rem; color: var(--ink-2); }
.trace { height: 64px; margin-top: 0.6rem; }
svg { display: block; width: 100%; height: 100%; overflow: visible; }
.line { fill: none; stroke: var(--accent); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.cell-change { stroke: var(--ink-3); stroke-width: 1; stroke-dasharray: 3 3; }
.paths { display: grid; gap: 0.45rem; margin: 0.9rem 0 0; padding: 0; list-style: none; }
.paths li { display: grid; grid-template-columns: 2.6rem minmax(0, 1fr) auto; gap: 0.75rem; align-items: center; }
.who { font-size: 0.8rem; }
.track { height: 8px; background: var(--surface-2); border-radius: 4px; overflow: hidden; }
.fill { display: block; height: 100%; background: var(--rating-fill); border-radius: 4px; transition: width 0.3s ease; }
.nums { font-size: 0.75rem; color: var(--ink-2); white-space: nowrap; }
.record { margin-top: 1.2rem; padding-top: 1rem; border-top: 1px solid var(--line); }
.form { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 0.6rem 0.8rem; }
.field { display: grid; gap: 0.25rem; font-size: 0.8rem; color: var(--ink-2); }
.field input {
  min-width: 14rem;
  padding: 0.4rem 0.6rem;
  font: inherit;
  font-size: 0.88rem;
  color: var(--ink);
  background: var(--surface-2);
  border: 1px solid transparent;
  border-radius: var(--radius-s);
}
.recording { margin: 0 0 0.5rem; font-weight: 600; }
.progress { display: block; height: 6px; margin-bottom: 0.6rem; background: var(--surface-2); border-radius: 3px; overflow: hidden; }
.done { display: block; height: 100%; background: var(--accent); transition: width 0.9s linear; }
.error { margin: 0.6rem 0 0; font-size: 0.85rem; color: var(--ink-2); }
.compare { margin-top: 1.2rem; }
.table-wrap { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-size: 0.85rem; }
caption { text-align: left; font-size: 0.75rem; color: var(--ink-3); padding-bottom: 0.4rem; }
th, td { padding: 0.5rem 0.6rem 0.5rem 0; text-align: left; vertical-align: top; border-bottom: 1px solid var(--line); }
thead th { font-size: 0.72rem; font-weight: 600; color: var(--ink-3); }
.n { text-align: right; white-space: nowrap; }
.num { font-weight: 600; color: var(--rating, var(--ink)); }
.unit { margin-left: 0.15rem; font-size: 0.75rem; color: var(--ink-3); }
.setup { display: block; font-weight: 600; }
.sub { display: block; font-size: 0.72rem; font-weight: 400; color: var(--ink-3); }
tr[data-best] .setup::after { content: ' · best'; font-size: 0.72rem; color: var(--accent); }
.icon { padding: 0.1rem 0.45rem; font-size: 1rem; line-height: 1; }
.hint { margin: 0.7rem 0 0; font-size: 0.8rem; color: var(--ink-3); }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin-top: 0.7rem; }
.confirm { font-size: 0.85rem; }
.danger { color: var(--r-poor, inherit); }
@media (min-width: 760px) {
  .pointing {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    grid-template-areas: 'big paths' 'context paths' 'trace paths';
    align-items: start;
    gap: 0 2.5rem;
  }
  .big { grid-area: big; }
  .context { grid-area: context; }
  .trace { grid-area: trace; }
  .paths { grid-area: paths; margin-top: 0.3rem; }
}
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>
