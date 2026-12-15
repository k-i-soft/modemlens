<script setup lang="ts">
import type { BandItem, Dashboard } from './dashboard';
import HelpTip from './HelpTip.vue';
import BandDetails from './BandDetails.vue';
import { bandSummary } from './bands';
import type { BandTech } from './bands';

const props = defineProps<{
  bands: Dashboard['bands'];
  /** The modem has a band lock that can be used now. */
  lockable?: boolean;
}>();
const emit = defineEmits<{ (e: 'lock', band: number): void; (e: 'unlock'): void }>();

const name = (tech: BandTech, b: BandItem): string => `${tech === 'lte' ? 'B' : 'n'}${b.band}`;
const liveOf = (tech: BandTech, b: BandItem) => props.bands.live?.[name(tech, b)];
</script>

<template>
  <section v-if="bands.items.length || bands.nr?.length || bands.otherActive" class="bands" aria-label="Bands">
    <div v-if="bands.items.length || bands.otherActive" class="row">
      <span class="label">LTE bands<HelpTip term="LTE bands" wide>
        <span class="about">
          <span>A band is a numbered block of radio frequencies. 4G (LTE) bands are written with a B, 5G bands with an n; where 4G and 5G share frequencies, they share the number. The list shows the bands this modem is set to use. The highlighted one carries the connection now, and an outlined one adds a second carrier.</span>
          <span><b>Low bands</b> below 1 GHz (B8, B20, B28) reach far and get through walls, but carry less data. <b>Mid bands</b> from 1.4 to 2.7 GHz (B1, B3, B7) are the everyday capacity layer. <b>Upper mid bands</b> above 3 GHz have the widest channels and the highest speed, but short reach.</span>
          <span>The modem picks bands from what the operator runs nearby and can combine several (carrier aggregation). Click a band for its frequencies.</span>
        </span>
      </HelpTip></span>
      <ul>
        <li v-for="b in bands.items" :key="b.band" class="mono" :class="{ active: b.active, carrier: b.carrier }">
          <HelpTip :label="`Details of band ${name('lte', b)}`" wide>
            <template #trigger>
              <span class="chip" :title="bandSummary('lte', b.band)">B{{ b.band }}<span v-if="b.active" class="on">active</span><span v-else-if="b.carrier" class="on">carrier</span><span v-if="b.active" class="q" aria-hidden="true">?</span></span>
            </template>
            <BandDetails tech="lte" :band="b.band" :active="b.active" :live="liveOf('lte', b)" />
          </HelpTip>
          <button
            v-if="lockable && bands.locked === b.band"
            type="button"
            class="lock locked"
            :aria-label="`B${b.band} is locked: let the modem use all bands`"
            :title="`B${b.band} is locked. Click to let the modem use all bands again.`"
            @click="emit('unlock')"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></svg>
          </button>
          <button
            v-else-if="lockable && bands.locked === undefined"
            type="button"
            class="lock"
            :aria-label="`Keep the modem on B${b.band}`"
            :title="`Keep the modem on B${b.band}, also after a restart`"
            @click="emit('lock', b.band)"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 4.9-.7" /></svg>
          </button>
        </li>
        <li v-if="bands.otherActive" class="mono active"><span class="chip">{{ bands.otherActive }}<span class="on">active</span><HelpTip term="Active band" /></span></li>
      </ul>
    </div>
    <div v-if="bands.nr?.length" class="row">
      <span class="label">5G bands<HelpTip term="5G bands" wide>
        <span class="about">
          <span>5G bands are written with an n. Many reuse 4G frequencies (n1, n3, n28), so 5G can share a band with 4G. n78 at 3.5 GHz is the main 5G band in Europe: up to 100 MHz per operator, which is where 5G gets its speed.</span>
          <span><b>SA</b> (standalone) means 5G carries everything on its own. <b>NSA</b> means 5G is added to a 4G connection while data flows, so an idle modem shows 4G.</span>
          <span>A low 5G band such as n28 gives wide coverage, n78 gives capacity close to the mast. Click a band for its frequencies.</span>
        </span>
      </HelpTip></span>
      <ul>
        <li v-for="b in bands.nr" :key="b.band" class="mono" :class="{ active: b.active, carrier: b.carrier }">
          <HelpTip :label="`Details of band ${name('nr', b)}`" wide>
            <template #trigger>
              <span class="chip" :title="bandSummary('nr', b.band)">n{{ b.band }}<span v-if="b.active" class="on">active</span><span v-else-if="b.carrier" class="on">carrier</span><span v-if="b.active" class="q" aria-hidden="true">?</span></span>
            </template>
            <BandDetails tech="nr" :band="b.band" :active="b.active" :live="liveOf('nr', b)" />
          </HelpTip>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.bands {
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
  padding-block: 1rem;
  border-block: 1px solid var(--line);
  animation: panel-in 0.28s ease-out both;
}
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem 1.25rem; }
ul { display: flex; flex-wrap: wrap; gap: 0.4rem; margin: 0; padding: 0; list-style: none; }
li {
  font-size: 0.85rem;
  color: var(--ink-2);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line);
  border-radius: 6px;
}
li:hover { box-shadow: inset 0 0 0 1px var(--ink-3); }
li { display: inline-flex; align-items: center; }
.lock {
  display: inline-grid;
  place-items: center;
  width: 1.5rem;
  height: 1.5rem;
  margin-right: 0.2rem;
  padding: 0;
  color: inherit;
  background: none;
  border: 0;
  border-radius: 4px;
  opacity: 0.45;
  cursor: pointer;
}
.lock:hover, .lock:focus-visible { opacity: 1; }
.lock.locked { opacity: 1; }
.lock svg { width: 0.85rem; height: 0.85rem; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; }
.lock.locked svg rect { fill: currentColor; }
.chip { display: inline-flex; align-items: center; padding: 0.2rem 0.6rem; }
li.active { color: var(--accent-ink); background: var(--accent); box-shadow: none; font-weight: 600; }
li.carrier { color: var(--ink); box-shadow: inset 0 0 0 1.5px var(--accent); }
.on { margin-left: 0.45rem; font-family: var(--font-sans); font-size: 0.72rem; font-weight: 500; }
.q {
  display: inline-grid;
  place-items: center;
  width: 1rem;
  height: 1rem;
  margin-left: 0.35rem;
  font-family: var(--font-sans);
  font-size: 0.66rem;
  font-weight: 600;
  border: 1px solid currentColor;
  border-radius: 50%;
}
.active :deep(.help-q),
.active :deep(.help-q:hover:not(:disabled)) { color: inherit; border-color: currentColor; }
li.active:hover { filter: brightness(1.08); }
.about { display: flex; flex-direction: column; gap: 0.5rem; }
</style>
