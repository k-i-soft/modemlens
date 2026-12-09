<script setup lang="ts">
import type { BandItem, Dashboard } from './dashboard';
import HelpTip from './HelpTip.vue';
import BandDetails from './BandDetails.vue';
import { bandSummary } from './bands';
import type { BandTech } from './bands';

const props = defineProps<{ bands: Dashboard['bands'] }>();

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
