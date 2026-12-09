import { ref, shallowRef } from 'vue';
import type { Ref, ShallowRef } from 'vue';
import type { AtResponse } from '../at/engine';
import type { CatalogEntry, Profile } from '../catalog/types';
import type { ScanItem } from '../scan/scanner';
import { buildDashboard } from './dashboard';
import type { Dashboard } from './dashboard';

export const POINT_INTERVAL_MS = 1000;
export const POINT_MAX_SAMPLES = 120;
export const RECORD_SECONDS = [30, 60] as const;
export const RECORDINGS_KEY = 'modemlens.antenna-recordings.v1';
/** Enough for a long afternoon of trying antennas; the oldest go first. */
export const MAX_RECORDINGS = 40;

/**
 * The reads of one sample, in this order: the serving cell for the headline values, the receive paths,
 * and the carriers. Only profile rows: a modem without them has no antenna test.
 */
const SAMPLE_IDS = ['qeng-serving', 'qrsrp', 'qsinr', 'qcainfo'];
const PATH_IDS = ['qrsrp', 'qsinr'];

export function sampleEntries(profile?: Profile): CatalogEntry[] {
  const rows = profile?.commands ?? [];
  const entries = SAMPLE_IDS.flatMap((id) => rows.filter((e) => e.id === id && e.phase === 'auto'));
  return entries.some((e) => PATH_IDS.includes(e.id)) ? entries : [];
}

export interface PathReading { name: string; rsrp?: number; sinr?: number }
export interface RadioSample {
  at: number;
  rsrp?: number;
  sinr?: number;
  paths: PathReading[];
  /** "5G SA", "4G" and so on. */
  generation?: string;
  /** "n78", "B7": every carrier in use. */
  bands: string[];
}

const valueOf = (d: Dashboard, metric: 'rsrp' | 'sinr'): number | undefined => d.signal.values.find((v) => v.metric === metric)?.value;

/** One sample from the answers of one round. The 5G paths count where there are 5G and LTE paths (NSA). */
export function toSample(items: ScanItem[], at: number): RadioSample {
  const d = buildDashboard({ startedAt: '', items, commandList: [] });
  const set = d.antennas.find((s) => /NR5G/i.test(s.tech)) ?? d.antennas[0];
  const g = d.generation;
  return {
    at,
    ...(valueOf(d, 'rsrp') === undefined ? {} : { rsrp: valueOf(d, 'rsrp') }),
    ...(valueOf(d, 'sinr') === undefined ? {} : { sinr: valueOf(d, 'sinr') }),
    paths: (set?.ports ?? []).map((p) => ({
      name: p.name,
      ...(p.rsrp === undefined ? {} : { rsrp: p.rsrp }),
      ...(p.sinr === undefined ? {} : { sinr: p.sinr }),
    })),
    ...(g ? { generation: g.detail ? `${g.label} ${g.detail}` : g.label } : {}),
    bands: d.carriers.map((c) => c.band),
  };
}

export interface Stat { mean: number; min: number; max: number; sd: number; n: number }

export function stat(values: Array<number | undefined>): Stat | undefined {
  const v = values.filter((x): x is number => x !== undefined);
  if (v.length === 0) return undefined;
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length);
  const round = (x: number) => Math.round(x * 10) / 10;
  return { mean: round(mean), min: Math.min(...v), max: Math.max(...v), sd: round(sd), n: v.length };
}

export interface Recording {
  id: string;
  name: string;
  /** ISO time of the start. */
  at: string;
  seconds: number;
  samples: number;
  /** The modem model and the network name: what tells two setups apart, and no identifier. */
  modem?: string;
  network?: string;
  generation?: string;
  bands: string[];
  rsrp?: Stat;
  sinr?: Stat;
  paths: Array<{ name: string; rsrp?: Stat; sinr?: Stat }>;
}

export interface RecordingContext { modem?: string; network?: string }

function mostCommon(values: Array<string | undefined>): string | undefined {
  const counts = new Map<string, number>();
  for (const v of values) if (v !== undefined) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

export function summarise(name: string, samples: RadioSample[], startedAt: number, context: RecordingContext, id: string): Recording {
  const names = [...new Set(samples.flatMap((s) => s.paths.map((p) => p.name)))];
  const r: Recording = {
    id,
    name,
    at: new Date(startedAt).toISOString(),
    seconds: Math.round(((samples.at(-1)?.at ?? startedAt) - startedAt) / 1000),
    samples: samples.length,
    bands: [...new Set(samples.flatMap((s) => s.bands))],
    paths: names.map((n) => {
      const of = (m: 'rsrp' | 'sinr') => stat(samples.map((s) => s.paths.find((p) => p.name === n)?.[m]));
      const rsrp = of('rsrp');
      const sinr = of('sinr');
      return { name: n, ...(rsrp ? { rsrp } : {}), ...(sinr ? { sinr } : {}) };
    }),
  };
  const rsrp = stat(samples.map((s) => s.rsrp));
  const sinr = stat(samples.map((s) => s.sinr));
  const generation = mostCommon(samples.map((s) => s.generation));
  return {
    ...r,
    ...(context.modem ? { modem: context.modem } : {}),
    ...(context.network ? { network: context.network } : {}),
    ...(generation ? { generation } : {}),
    ...(rsrp ? { rsrp } : {}),
    ...(sinr ? { sinr } : {}),
  };
}

/** Where recordings are kept: the browser's own storage, so that two tabs with two modems share one list. */
export interface RecordingStore { load(): Recording[]; save(list: Recording[]): void }

export function browserStore(storage: Storage | undefined = globalThis.localStorage): RecordingStore {
  return {
    load() {
      try {
        const list = JSON.parse(storage?.getItem(RECORDINGS_KEY) ?? '[]');
        return Array.isArray(list) ? list.filter((r) => r && typeof r.id === 'string' && typeof r.name === 'string') : [];
      } catch {
        return [];
      }
    },
    save(list) {
      try {
        storage?.setItem(RECORDINGS_KEY, JSON.stringify(list));
      } catch {
        // Storage full or blocked: the list still holds for this page.
      }
    },
  };
}

const csvCell = (v: string | number | undefined): string => {
  const s = v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** One row per recording: averages, ranges and spread, then each receive path. */
export function recordingsCsv(list: Recording[]): string {
  const paths = [...new Set(list.flatMap((r) => r.paths.map((p) => p.name)))];
  const head = [
    'name', 'time', 'modem', 'network', 'type', 'bands', 'seconds', 'samples',
    'rsrp_mean_dbm', 'rsrp_min_dbm', 'rsrp_max_dbm', 'sinr_mean_db', 'sinr_min_db', 'sinr_max_db', 'sinr_sd_db',
    ...paths.flatMap((p) => [`${p}_rsrp_mean_dbm`, `${p}_sinr_mean_db`]),
  ];
  const rows = list.map((r) => [
    r.name, r.at, r.modem, r.network, r.generation, r.bands.join(' '), r.seconds, r.samples,
    r.rsrp?.mean, r.rsrp?.min, r.rsrp?.max, r.sinr?.mean, r.sinr?.min, r.sinr?.max, r.sinr?.sd,
    ...paths.flatMap((p) => {
      const path = r.paths.find((x) => x.name === p);
      return [path?.rsrp?.mean, path?.sinr?.mean];
    }),
  ]);
  return [head, ...rows].map((row) => row.map(csvCell).join(',')).join('\n') + '\n';
}

export interface Best { rsrp?: number; sinr?: number }
export interface ActiveRecording { name: string; seconds: number; startedAt: number; samples: RadioSample[] }

type Send = (command: string) => Promise<AtResponse>;

/**
 * Pointing mode and recordings. Pointing reads the serving cell, the receive paths and the carriers once a
 * second; a recording keeps those samples for a fixed time and saves their summary. Like the live signal it
 * only runs between `start` and `stop`, sends one command at a time, and nothing it reads enters a report.
 */
export class AntennaTester {
  readonly enabled: Ref<boolean> = ref(false);
  readonly paused: Ref<boolean> = ref(false);
  readonly samples: ShallowRef<RadioSample[]> = shallowRef([]);
  readonly best: Ref<Best> = ref({});
  readonly recording: ShallowRef<ActiveRecording | null> = shallowRef(null);
  readonly recordings: ShallowRef<Recording[]>;
  /** Why the last recording was not saved, until the next one starts. */
  readonly recordError: Ref<string | null> = ref(null);

  private entries: CatalogEntry[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private inFlight = false;
  private run = 0;
  private nextId = 0;

  constructor(
    private readonly send: Send,
    private readonly store: RecordingStore,
    private readonly context: () => RecordingContext = () => ({}),
    private readonly now: () => number = () => Date.now(),
  ) {
    this.recordings = shallowRef(store.load());
  }

  start(entries: CatalogEntry[]): void {
    if (this.enabled.value || entries.length === 0) return;
    this.entries = entries;
    this.enabled.value = true;
    this.samples.value = [];
    this.best.value = {};
    this.run++;
    this.inFlight = false;
    if (!this.paused.value) void this.poll();
  }

  stop(): void {
    if (this.recording.value) this.abandon('Pointing mode was switched off before the recording finished.');
    this.enabled.value = false;
    this.run++;
    this.inFlight = false;
    this.clearTimer();
  }

  setPaused(paused: boolean): void {
    if (this.paused.value === paused) return;
    this.paused.value = paused;
    if (paused) {
      this.clearTimer();
      // A scan or an action in the middle would leave a gap that the summary cannot show.
      if (this.recording.value) this.abandon('A scan or an action interrupted the recording. Record again when it is done.');
    } else if (this.enabled.value && !this.inFlight) void this.poll();
  }

  resetBest(): void {
    this.best.value = {};
  }

  /** Starts pointing mode if it is off, then keeps the samples of the next `seconds`. */
  record(name: string, seconds: number, entries: CatalogEntry[]): void {
    if (this.recording.value) return;
    this.recordError.value = null;
    this.recording.value = { name: name.trim() || `Recording ${this.recordings.value.length + 1}`, seconds, startedAt: this.now(), samples: [] };
    if (!this.enabled.value) this.start(entries);
  }

  cancelRecording(): void {
    this.recording.value = null;
  }

  remove(id: string): void {
    this.persist(this.recordings.value.filter((r) => r.id !== id));
  }

  clear(): void {
    this.persist([]);
  }

  private persist(list: Recording[]): void {
    this.recordings.value = list;
    this.store.save(list);
  }

  private abandon(reason: string): void {
    this.recording.value = null;
    this.recordError.value = reason;
  }

  private clearTimer(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private async poll(): Promise<void> {
    const run = this.run;
    this.inFlight = true;
    const began = this.now();
    const items: ScanItem[] = [];
    for (const e of this.entries) {
      const response = await this.send(e.command);
      if (run !== this.run) return;
      if (response.status === 'disconnected') {
        this.inFlight = false;
        this.stop();
        return;
      }
      items.push({ id: e.id, command: e.command, category: e.category, state: 'done', response, parser: e.parser });
    }
    this.inFlight = false;
    const sample = toSample(items, this.now());
    this.samples.value = [...this.samples.value, sample].slice(-POINT_MAX_SAMPLES);
    this.best.value = {
      rsrp: sample.rsrp === undefined ? this.best.value.rsrp : Math.max(sample.rsrp, this.best.value.rsrp ?? -Infinity),
      sinr: sample.sinr === undefined ? this.best.value.sinr : Math.max(sample.sinr, this.best.value.sinr ?? -Infinity),
    };
    this.collect(sample);
    if (!this.paused.value) this.timer = setTimeout(() => void this.poll(), Math.max(0, POINT_INTERVAL_MS - (this.now() - began)));
  }

  private collect(sample: RadioSample): void {
    const rec = this.recording.value;
    if (!rec || sample.at < rec.startedAt) return;
    const samples = [...rec.samples, sample];
    if (sample.at - rec.startedAt < rec.seconds * 1000) {
      this.recording.value = { ...rec, samples };
      return;
    }
    this.recording.value = null;
    const id = `${rec.startedAt.toString(36)}-${(this.nextId++).toString(36)}`;
    this.persist([...this.recordings.value, summarise(rec.name, samples, rec.startedAt, this.context(), id)].slice(-MAX_RECORDINGS));
  }
}
