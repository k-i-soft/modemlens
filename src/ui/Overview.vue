<script setup lang="ts">
import { computed } from 'vue';
import type { Dashboard } from './dashboard';
import type { LiveSample } from './liveSignal';
import IdentityHero from './IdentityHero.vue';
import SignalHero from './SignalHero.vue';
import BandStrip from './BandStrip.vue';
import NetworkPanel from './NetworkPanel.vue';
import SimPanel from './SimPanel.vue';
import DataPanel from './DataPanel.vue';
import DevicePanel from './DevicePanel.vue';
import NeighbourBars from './NeighbourBars.vue';
import AntennaPanel from './AntennaPanel.vue';
import CarrierPanel from './CarrierPanel.vue';
import AntennaTest from './AntennaTest.vue';
import type { AntennaTestEvent } from './AntennaTest.vue';
import type { ActiveRecording, Best, RadioSample, Recording } from './antennaTest';
import OperatorList from './OperatorList.vue';
import TrafficPanel from './TrafficPanel.vue';
import type { Counter, Sample } from '../tools/traffic';

const props = defineProps<{
  dashboard: Dashboard;
  scanning: boolean;
  liveEnabled: boolean;
  livePaused: boolean;
  liveSamples: LiveSample[];
  liveAvailable: boolean;
  liveUnavailableReason?: string;
  /** The command the live view sends. */
  liveCommand?: string;
  /** The modem's data counter, while the modem answers it. */
  traffic?: { totals: Counter | null; samples: Array<Sample | null>; running: boolean; paused: boolean };
  /** Pointing mode and saved recordings, for a modem whose profile reads the serving cell. */
  /** The modem has a band lock that can be used now. */
  bandLockable?: boolean;
  antennaTest?: {
    enabled: boolean; paused: boolean; samples: RadioSample[]; best: Best; recording: ActiveRecording | null;
    recordings: Recording[]; recordError: string | null; blocked?: string; sound: boolean; hideIdentifiers: boolean;
  };
}>();
defineEmits<{ (e: 'live', on: boolean): void; (e: 'antenna', event: AntennaTestEvent): void; (e: 'lock', band: number): void; (e: 'unlock'): void }>();

const hasSim = computed(() => Object.keys(props.dashboard.sim).length > 0);
const hasDevice = computed(() => Object.keys(props.dashboard.device).length > 0);
</script>

<template>
  <div class="overview">
    <div class="hero">
      <IdentityHero :identity="dashboard.identity" :network="dashboard.network" :chips="dashboard.chips" :scanning="scanning" />
      <SignalHero
        :signal="dashboard.signal"
        :generation="dashboard.generation"
        :scanning="scanning"
        :live-enabled="liveEnabled"
        :live-paused="livePaused"
        :live-samples="liveSamples"
        :live-available="liveAvailable"
        :live-unavailable-reason="liveUnavailableReason"
        :live-command="liveCommand"
        @live="$emit('live', $event)"
      />
    </div>

    <BandStrip :bands="dashboard.bands" :lockable="bandLockable" @lock="$emit('lock', $event)" @unlock="$emit('unlock')" />

    <!-- Related panels side by side; a panel without its partner takes the full width. -->
    <div class="pairs">
      <div class="pair" aria-label="Cell">
        <NetworkPanel v-if="dashboard.cell.length" :rows="dashboard.cell" />
        <CarrierPanel v-if="dashboard.carriers.length" :carriers="dashboard.carriers" />
      </div>
      <div class="pair" aria-label="Signal detail">
        <AntennaPanel v-if="dashboard.antennas.length" :antennas="dashboard.antennas" />
        <NeighbourBars v-if="dashboard.neighbours.length" :neighbours="dashboard.neighbours" />
      </div>
      <div class="pair" aria-label="Data">
        <TrafficPanel v-if="traffic" v-bind="traffic" />
        <DataPanel v-if="dashboard.data.length || dashboard.hostConnection !== undefined" :contexts="dashboard.data" :host-connection="dashboard.hostConnection" />
      </div>
      <div class="pair" aria-label="SIM and device">
        <SimPanel v-if="hasSim" :sim="dashboard.sim" />
        <DevicePanel v-if="hasDevice" :device="dashboard.device" />
      </div>
      <div class="pair">
        <OperatorList v-if="dashboard.operators.length" :operators="dashboard.operators" />
      </div>
    </div>

    <AntennaTest v-if="antennaTest" v-bind="antennaTest" @action="$emit('antenna', $event)" />
  </div>
</template>

<style scoped>
.overview { display: flex; flex-direction: column; gap: 1.5rem; }
.hero {
  display: grid;
  grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
  gap: clamp(1.5rem, 4vw, 3.5rem);
  padding-block: clamp(0.75rem, 2vw, 1.5rem) 0;
}
.pairs { display: flex; flex-direction: column; gap: 1rem; }
.pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; align-items: start; }
.pair:empty { display: none; }
.pair > :only-child { grid-column: 1 / -1; }
@media (max-width: 860px) {
  .hero, .pair { grid-template-columns: minmax(0, 1fr); }
}
</style>
