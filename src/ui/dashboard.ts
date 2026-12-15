import { actionById } from '../actions/ec200a';
import type { ScanReport } from '../scan/scanner';
import { buildSummary, LIMITED_ACCESS, NO_SIM, parseResponse, WEB_PARSER_NAMES } from '../parse';
import type { Field } from '../parse';
import { RX_PATHS } from '../parse/quectel';
import { networkOf } from './networkNames';
import type { Network } from './networkNames';

export type Metric = 'rsrp' | 'rsrq' | 'sinr' | 'rssi';
export type Rating = 'excellent' | 'good' | 'fair' | 'poor';
export type Tone = 'ok' | 'warn' | 'bad' | 'neutral';

export interface MetricSpec {
  label: 'RSRP' | 'RSRQ' | 'SINR' | 'RSSI';
  unit: 'dBm' | 'dB';
  /** Lowest value that still earns the rating: a value on a boundary takes the better rating. */
  excellent: number;
  good: number;
  fair: number;
  /** Ends of the linear scale on screen. */
  min: number;
  max: number;
}

export const METRICS: Record<Metric, MetricSpec> = {
  rsrp: { label: 'RSRP', unit: 'dBm', excellent: -80, good: -90, fair: -100, min: -130, max: -60 },
  rsrq: { label: 'RSRQ', unit: 'dB', excellent: -10, good: -15, fair: -20, min: -30, max: -3 },
  sinr: { label: 'SINR', unit: 'dB', excellent: 20, good: 13, fair: 0, min: -10, max: 30 },
  rssi: { label: 'RSSI', unit: 'dBm', excellent: -65, good: -75, fair: -85, min: -110, max: -45 },
};

export const RATING_WORDS: Record<Rating, string> = { excellent: 'Excellent', good: 'Good', fair: 'Fair', poor: 'Poor' };

export function rate(metric: Metric, value: number): Rating {
  const m = METRICS[metric];
  if (value >= m.excellent) return 'excellent';
  if (value >= m.good) return 'good';
  if (value >= m.fair) return 'fair';
  return 'poor';
}

/** Below the fair threshold, each further 10 dB costs one of the remaining two bars. */
export function signalBars(metric: 'rsrp' | 'rssi', value: number): number {
  const m = METRICS[metric];
  if (value >= m.excellent) return 5;
  if (value >= m.good) return 4;
  if (value >= m.fair) return 3;
  if (value >= m.fair - 10) return 2;
  if (value >= m.fair - 20) return 1;
  return 0;
}

/** What is shown instead of an identifier while "Hide identifiers" is on. */
export const MASK = '••••••';

export interface Chip { key: string; label: string; value: string; tone: Tone }
export interface SignalValue { metric: Metric; label: string; value: number; unit: string; rating: Rating; word: string; source: string }
export interface Row { key: string; label: string; value: string }
export interface Neighbour { kind?: string; earfcn?: string; pci?: string; rsrp: number; rsrq?: number; rating: Rating; word: string }
export interface Operator { name: string; plmn: string; technology?: string; status: string; current: boolean }
export interface AntennaPort { port: number; name: string; rsrp?: number; rsrq?: number; sinr?: number; rating?: Rating; word?: string }
/** What each receive path of the modem measures, per technology. A path is not a fixed connector. */
export interface AntennaSet { tech: string; ports: AntennaPort[] }
/** The kind of network in use, as a phone shows it: "5G" with "SA" or "NSA", "4G", "LTE-M" and so on. */
export interface Generation {
  label: '5G' | '4G' | 'LTE-M' | 'NB-IoT' | '3G' | '2G';
  detail?: 'SA' | 'NSA';
  from: string;
  /** On 4G: the cell offers 5G NSA, which the network adds only while data flows, or offers it but not to this SIM. */
  offers?: 'nsa' | 'restricted';
}
/** One carrier the modem receives on. Several at once is carrier aggregation; their widths add up. */
export interface Carrier {
  role: 'primary' | 'secondary';
  tech: '4G' | '5G';
  /** "B7" for LTE, "n78" for 5G. */
  band: string;
  bandwidthMhz?: number;
  /** EARFCN or NR-ARFCN. */
  channel?: number;
  rsrp?: number;
  rsrq?: number;
  sinr?: number;
  rating?: Rating;
  word?: string;
}
/** A band the modem may use; `carrier` when a secondary carrier is on it besides the active band. */
export interface BandItem { band: number; active: boolean; carrier?: boolean }
export interface BandLive { role: 'primary' | 'secondary'; channel?: number; bandwidthMhz?: number }
export interface DataContext { cid: number; apn?: string; type?: string; active?: boolean; addresses: string[] }

export interface Dashboard {
  identity: {
    manufacturer?: string; model?: string; firmware?: string; imei?: string; usb?: string;
    profileId?: string; profileLabel?: string; verified?: boolean;
  };
  /** detail: why, when the word alone leaves it open (limited service). */
  network?: { word: string; tone: Tone; detail?: string };
  /** Left out without service, with the radio off, or when no answer names the technology. */
  generation?: Generation;
  chips: Chip[];
  signal: { values: SignalValue[]; bars?: number; rating?: Rating; word?: string; basis?: 'rsrp' | 'rssi'; radioOff?: boolean };
  bands: {
    items: BandItem[];
    nr?: BandItem[];
    otherActive?: string;
    /** The one 4G band the modem is set to use, when it is set to exactly one. */
    locked?: number;
    /** What this connection uses on a band, keyed "B20" or "n78". */
    live?: Record<string, BandLive>;
  };
  cell: Row[];
  antennas: AntennaSet[];
  carriers: Carrier[];
  neighbours: Neighbour[];
  operators: Operator[];
  sim: { state?: string; lock?: string; pinLeft?: number; pukLeft?: number; iccid?: string; imsi?: string; msisdn?: string; eid?: string };
  data: DataContext[];
  /** Whether the modem's data connection to the computer is up. */
  hostConnection?: boolean;
  device: { temperature?: number; usbMode?: string; nat?: string; functionMode?: string; time?: string; details?: Row[] };
}

export interface DashboardOptions {
  /** Masks every value a parser marked as sensitive. */
  hideIdentifiers?: boolean;
}

/** Drops absent values, so that a view can test for a key and nothing undefined reaches the screen. */
function present<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

const capitalise = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Quectel reports -32768 where it has no measurement. */
const MAX_PLAUSIBLE_MAGNITUDE = 1000;
function reading(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) && Math.abs(n) < MAX_PLAUSIBLE_MAGNITUDE ? n : undefined;
}

/** A channel number (EARFCN up to 262143, NR-ARFCN up to 3279165): larger than any reading. */
function channelNumber(value: string | undefined): number | undefined {
  const n = Number(value?.trim() || NaN);
  return Number.isInteger(n) && n >= 0 && n <= 3279165 ? n : undefined;
}

/** What a temperature sensor reports when it is not there; named sensors reach us unfiltered. */
const NO_TEMPERATURE_SENSOR = 255;
const SIGNAL_KEYS: Record<Metric, string> = { rsrp: 'rsrp_dbm', rsrq: 'rsrq_db', sinr: 'sinr_db', rssi: 'rssi_dbm' };
const SIGNAL_SOURCES = ['qeng_serving', 'sim_cpsi', 'qcsq', 'cesq', 'csq', ...WEB_PARSER_NAMES];
/** Settings a profile or the standard reads, shown under the device in this order. */
const SETTING_ROWS: Array<[string, string]> = [
  ['sim_cnmp', 'mode_preference'], ['sim_cmnb', 'lte_mode'],
  ['cpsms', 'psm'], ['cpsms', 'psm_periodic_update'], ['cpsms', 'psm_active_time'],
  ['cedrxs', 'edrx_ltem'], ['cedrxs', 'edrx_nbiot'],
];
const BAND_NAME = /^B(\d+)$/;
/** What only a modem's own web page reports, shown with the label its parser gave. */
const WEB_CELL_KEYS = ['ul_earfcn', 'lac', 'enodeb_id', 'nei_cellid', 'dl_bandwidth_mhz', 'ul_bandwidth_mhz', 'dl_frequency_khz', 'ul_frequency_khz'];
const WEB_DEVICE_KEYS = [
  'hardware', 'webui_version', 'serial', 'mac1', 'mac2', 'wan_ip', 'wan_ipv6', 'wan_dns', 'wan_ipv6_dns',
  'product_family', 'support_mode', 'work_mode', 'home_plmn', 'uptime',
];
const NO_SERVICE = /no[\s_]*service/i;
/** What the cfun parser calls CFUN 4 and CFUN 0. */
const RADIO_OFF_MODES = ['radio off', 'minimum'];
const USB_MODES: Record<string, string> = { '0': 'RmNet', '1': 'ECM', '2': 'MBIM', '3': 'RNDIS', '5': 'NCM' };
const UNUSED_ADDRESS = /^[0.:]*$/;
const NEIGHBOUR_KEY = /^n(\d+)_(kind|earfcn|pci|rsrq_db|rsrp_dbm)$/;
const ANTENNA_KEY = /^([a-z0-9-]+)_rx(\d+)_(rsrp_dbm|rsrq_db|sinr_db)$/;
const ANTENNA_PARSER = 'qantenna';
const CONTEXT_KEY = /^ctx(\d+)_(type|apn|active|addr\d*)$/;
/** The parser's own text: "name (plmn) technology, status". */
const OPERATOR_TEXT = /^(.*) \((\d{5,6})\)(?: ([^,]+))?, (.+)$/;

/**
 * The generation a technology text means. Texts come from QENG ("NR5G-SA"), QNWINFO ("TDD NR5G", "FDD LTE"),
 * COPS ("E-UTRA-NR dual connectivity", "NR connected to 5GCN"), CPSI ("LTE CAT-M1") and web pages ("4G").
 * Order matters: dual connectivity before NR, NB-IoT and Cat-M before LTE, "E-UTRA connected to 5GCN" is LTE.
 */
export function generationOf(text: string | undefined): Omit<Generation, 'from'> | undefined {
  if (!text) return undefined;
  const t = text.trim();
  if (/dual connectivity|EN-?DC|NR5G-NSA|\bNSA\b/i.test(t)) return { label: '5G', detail: 'NSA' };
  if (/^NR\b|NR5G|NG-RAN|\b5G\b/i.test(t)) {
    return /NR5G-SA|\bSA\b|NR connected to 5GCN/i.test(t) ? { label: '5G', detail: 'SA' } : { label: '5G' };
  }
  if (/NB-?IoT|CAT-?NB/i.test(t)) return { label: 'NB-IoT' };
  if (/CAT-?M|LTE-?M\b|eMTC/i.test(t)) return { label: 'LTE-M' };
  if (/LTE|E-UTRA|\b4G\b/i.test(t)) return { label: '4G' };
  if (/WCDMA|UMTS|HSPA|HSDPA|HSUPA|UTRAN|TD-SCDMA|\b3G\b/i.test(t)) return { label: '3G' };
  if (/GSM|GPRS|EDGE|\b2G\b/i.test(t)) return { label: '2G' };
  return undefined;
}

/** A 5G primary in SA reports no signal of its own: it is the serving cell, so the headline values are its values. */
function withCarrierSignal(carriers: Carrier[], values: SignalValue[]): Carrier[] {
  return carriers.map((c) => {
    const own = c.role === 'primary' && c.rsrp === undefined
      ? present({ ...c, rsrp: values.find((v) => v.metric === 'rsrp')?.value, rsrq: values.find((v) => v.metric === 'rsrq')?.value, sinr: values.find((v) => v.metric === 'sinr')?.value })
      : c;
    if (own.rsrp === undefined) return own;
    const rating = rate('rsrp', own.rsrp);
    return { ...own, rating, word: RATING_WORDS[rating] };
  });
}

/** The SIM's own network, from the first digits of its IMSI: MNCs have two or three digits. */
function simNetwork(imsi: string | undefined): Network | undefined {
  if (!imsi || !/^\d{6,}/.test(imsi)) return undefined;
  return networkOf(imsi.slice(0, 6)) ?? networkOf(imsi.slice(0, 5));
}

function limitedDetail(host: Network | undefined, home: Network | undefined): string {
  if (!host) return 'The modem found a cell but may not register on it.';
  if (home?.name === host.name) return `The modem is on ${host.name} but may not register there.`;
  if (!home) return `The modem is on ${host.name}, where this SIM may not register.`;
  return `The modem is on ${host.name}, where this ${home.name} SIM may not register, and found no ${home.name} cell here.`;
}

function networkStatus(registration: string | undefined): Dashboard['network'] {
  if (!registration) return undefined;
  if (registration.startsWith('registered')) return { word: 'On the network', tone: 'ok' };
  if (registration === 'searching') return { word: 'Searching for a network', tone: 'warn' };
  if (registration === 'denied') return { word: 'Registration denied', tone: 'bad' };
  if (registration === 'unknown') return { word: 'Network state unknown', tone: 'neutral' };
  if (registration === LIMITED_ACCESS) return { word: capitalise(LIMITED_ACCESS), tone: 'neutral' };
  return { word: 'Not on the network', tone: 'bad' };
}

/** Tolerates a partial report: whatever is missing or unparsable is left out. */
export function buildDashboard(report: ScanReport, opts: DashboardOptions = {}): Dashboard {
  const items = report.items ?? [];
  // Newest first: a repeated network scan replaces the earlier answer.
  const parsed = items
    .flatMap((item) => {
      const fields = item.parser && item.response ? parseResponse(item.parser, item.response) : null;
      return fields ? [{ parser: item.parser as string, fields }] : [];
    })
    .reverse();

  const shown = (f: Field): string => (opts.hideIdentifiers && f.sensitive !== 'none' ? MASK : f.value);
  const fieldsOf = (parser: string): Field[][] => parsed.filter((p) => p.parser === parser).map((p) => p.fields);
  const find = (parser: string, key: string): Field | undefined => {
    for (const fields of fieldsOf(parser)) {
      const f = fields.find((x) => x.key === key);
      if (f) return f;
    }
    return undefined;
  };
  const text = (parser: string, key: string): string | undefined => {
    const f = find(parser, key);
    return f ? shown(f) : undefined;
  };

  const webFields = parsed.filter((p) => WEB_PARSER_NAMES.includes(p.parser)).flatMap((p) => p.fields);
  const webField = (key: string): Field | undefined => webFields.find((f) => f.key === key);
  const web = (key: string): string | undefined => {
    const f = webField(key);
    return f ? shown(f) : undefined;
  };
  const webRows = (keys: string[]): Row[] =>
    keys.flatMap((key) => {
      const f = webField(key);
      return f ? [{ key, label: f.label, value: shown(f) }] : [];
    });

  const summary = buildSummary({ ...report, items });

  // ---- status ----
  const simState = summary.simState === undefined ? undefined : summary.simState === 'READY' ? 'Ready' : capitalise(summary.simState);
  const workMode = webField('work_mode')?.value;
  const noService = workMode !== undefined && NO_SERVICE.test(workMode);
  // +CPSI names the kind of LTE (CAT-M1, NB-IOT), which the registration alone does not.
  const cpsiMode = find('sim_cpsi', 'system_mode')?.value;
  const cpsiTechnology = cpsiMode === undefined || NO_SERVICE.test(cpsiMode) ? undefined : cpsiMode;
  const technology = cpsiTechnology ?? summary.rat ?? text('qeng_serving', 'rat') ?? (noService ? undefined : workMode);
  const functionality = find('cfun', 'functionality')?.value;
  const radioOff = functionality !== undefined && RADIO_OFF_MODES.includes(functionality);
  const chips: Chip[] = [];
  if (simState) chips.push({ key: 'sim', label: 'SIM', value: simState, tone: simState === 'Ready' ? 'ok' : simState === 'Unavailable' || simState === NO_SIM ? 'bad' : 'warn' });
  // A web answer has no registration state: having an operator is the closest it comes to saying so.
  // LIMSRV: the modem is camped on a cell, but only for emergency calls; the registration alone says "searching".
  const limited = !radioOff && text('qeng_serving', 'state')?.toUpperCase() === 'LIMSRV';
  const network: Dashboard['network'] = radioOff ? { word: 'Radio off', tone: 'neutral' as const }
    : limited ? { word: 'Limited service: emergency calls only', tone: 'bad' as const }
    : networkStatus(summary.registration)
    ?? (noService ? { word: 'No service', tone: 'bad' as const } : webField('operator') ? { word: 'On the network', tone: 'ok' as const } : undefined);
  // The serving cell knows SA from NSA, so it comes first; QNWINFO only says "NR5G".
  let generation: Generation | undefined;
  if (!radioOff && network?.tone !== 'bad') {
    for (const from of [text('qeng_serving', 'rat'), cpsiTechnology, summary.rat, noService ? undefined : workMode]) {
      const g = generationOf(from);
      if (g && from) {
        generation = { ...g, from };
        break;
      }
    }
  }
  const endcOffered = text('qendc', 'endc_offered');
  const endcRestricted = text('qendc', 'endc_restricted') === 'yes';
  if (generation?.label === '4G' && endcOffered === 'yes') generation.offers = endcRestricted ? 'restricted' : 'nsa';
  if (summary.registration && network) chips.push({ key: 'registration', label: 'Registration', value: capitalise(summary.registration), tone: network.tone });
  if (technology && !radioOff) chips.push({ key: 'technology', label: 'Technology', value: technology, tone: 'neutral' });
  if (summary.operator && !radioOff) chips.push({ key: 'operator', label: 'Operator', value: summary.operator, tone: 'neutral' });
  // The network the modem is on, which a virtual operator's name does not tell.
  const mcc = find('qeng_serving', 'mcc')?.value;
  const mnc = find('qeng_serving', 'mnc')?.value;
  const cpsiPlmn = text('sim_cpsi', 'plmn')?.replace('-', '');
  const plmn = text('qnwinfo', 'plmn') ?? text('qspn', 'plmn') ?? (mcc && mnc ? `${mcc}${mnc}` : undefined) ?? cpsiPlmn ?? text('cops', 'plmn') ?? web('plmn');
  const host = networkOf(plmn);
  if (limited && network) network.detail = limitedDetail(host, simNetwork(find('cimi', 'imsi')?.value));
  const namedByOperator = host !== undefined && (summary.operator ?? '').toLowerCase().includes(host.name.toLowerCase());
  if (host && !namedByOperator && !radioOff && network !== undefined && network.tone !== 'bad') {
    const roaming = summary.registration?.includes('roaming') === true && host.country !== '';
    chips.push({ key: 'network', label: 'Network', value: roaming ? `${host.name} (${host.country})` : host.name, tone: 'neutral' });
  }

  // ---- signal ----
  const values: SignalValue[] = [];
  for (const metric of radioOff ? [] : (Object.keys(METRICS) as Metric[])) {
    for (const source of SIGNAL_SOURCES) {
      const value = reading(find(source, SIGNAL_KEYS[metric])?.value);
      if (value === undefined) continue;
      const rating = rate(metric, value);
      values.push({ metric, label: METRICS[metric].label, value, unit: METRICS[metric].unit, rating, word: RATING_WORDS[rating], source });
      break;
    }
  }
  const basis = values.find((v) => v.metric === 'rsrp') ?? values.find((v) => v.metric === 'rssi');
  const signal: Dashboard['signal'] = radioOff ? { values, radioOff } : { values };
  if (basis) {
    const metric = basis.metric as 'rsrp' | 'rssi';
    Object.assign(signal, { bars: signalBars(metric, basis.value), rating: basis.rating, word: basis.word, basis: metric });
  }

  // ---- bands ----
  const bandNumber = (name: string): number => Number(BAND_NAME.exec(name.trim())?.[1]);
  const simcomBands = [find('sim_cbandcfg', 'catm_bands'), find('sim_cbandcfg', 'nbiot_bands')]
    .flatMap((f) => f?.value.split(',').map(bandNumber) ?? []);
  const lteList = (find('qcfg', 'lte_bands') ?? find('qnwprefcfg', 'lte_bands'))?.value;
  const enabled = [...(lteList?.split(',').map(Number) ?? []), ...simcomBands].filter((n) => Number.isInteger(n));
  const reportedBand = find('qnwinfo', 'band')?.value;
  const lteBand = reportedBand === undefined ? undefined : /^LTE BAND (\d+)$/i.exec(reportedBand.trim())?.[1];
  // 5G: the band QNWINFO names under SA, or the NR leg of an NSA connection.
  const nrReported = reportedBand === undefined ? undefined : /^NR5G BAND (\d+)$/i.exec(reportedBand.trim())?.[1];
  const nrActive = reading(nrReported ?? find('qeng_serving', 'nr_band')?.value);
  const nrList = (find('qnwprefcfg', 'nr5g_bands') ?? find('qnwprefcfg', 'nsa_nr5g_bands'))?.value;
  const nrEnabled = (nrList?.split(',').map(Number) ?? []).filter((n) => Number.isInteger(n));
  const nrNumbers = [...new Set(nrActive === undefined || nrEnabled.length === 0 ? nrEnabled : [...nrEnabled, nrActive])].sort((a, b) => a - b);
  const cpsiBand = find('sim_cpsi', 'band')?.value;
  const servingBand = reading((find('qeng_serving', 'band') ?? webField('band'))?.value)
    ?? (cpsiBand === undefined ? undefined : reading(String(bandNumber(cpsiBand))));
  // An EC25 named band 3 in QNWINFO for EARFCN 3300, which is band 7 as its serving cell said: the serving cell wins.
  const servingLte = text('qeng_serving', 'rat')?.toUpperCase() === 'LTE' ? reading(find('qeng_serving', 'band')?.value) : undefined;
  const active = servingLte ?? (lteBand !== undefined ? Number(lteBand) : reportedBand === undefined ? servingBand : undefined);
  const bandNumbers = [...new Set(active === undefined ? enabled : [...enabled, active])].sort((a, b) => a - b);
  const bands: Dashboard['bands'] = { items: bandNumbers.map((band) => ({ band, active: band === active })) };
  if (nrNumbers.length > 0) bands.nr = nrNumbers.map((band) => ({ band, active: band === nrActive }));
  const lteSet = lteList?.split(',').map(Number).filter((n) => Number.isInteger(n)) ?? [];
  if (lteSet.length === 1) bands.locked = lteSet[0];
  if (reportedBand !== undefined && lteBand === undefined && !(nrReported !== undefined && nrNumbers.length > 0)) bands.otherActive = reportedBand;

  // ---- cell ----
  const withUnit = (v: string | undefined, unit: string): string | undefined => (v === undefined ? undefined : `${v} ${unit}`);
  const cellRows: Array<[string, string, string | undefined]> = [
    ['plmn', 'PLMN', plmn],
    ['network', 'Network', host?.name],
    // QNWINFO's channel is an NR-ARFCN when it reports a 5G band.
    ['earfcn', 'EARFCN', text('qeng_serving', 'earfcn') ?? (nrReported === undefined ? text('qnwinfo', 'channel') : undefined) ?? text('sim_cpsi', 'earfcn') ?? web('earfcn')],
    ['arfcn', 'NR-ARFCN', text('qeng_serving', 'arfcn') ?? text('qeng_serving', 'nr_arfcn') ?? (nrReported === undefined ? undefined : text('qnwinfo', 'channel'))],
    ['cell_id', 'Cell ID', text('qeng_serving', 'cell_id') ?? text('sim_cpsi', 'cell_id') ?? text('creg', 'cell_id') ?? web('cell_id')],
    ['pci', 'PCI', text('qeng_serving', 'pci') ?? text('sim_cpsi', 'pci') ?? web('pci')],
    ['tac', 'TAC', text('qeng_serving', 'tac') ?? text('sim_cpsi', 'tac') ?? text('creg', 'tac') ?? web('tac')],
    ['state', 'State', text('qeng_serving', 'state')],
    ['duplex', 'Duplex', text('qeng_serving', 'duplex')],
    ['dl_bandwidth', 'Bandwidth', withUnit(text('qeng_serving', 'dl_bandwidth_mhz'), 'MHz')],
    ['nr_pci', 'NR PCI', text('qeng_serving', 'nr_pci')],
    ['nr_bandwidth', 'NR bandwidth', withUnit(text('qeng_serving', 'nr_dl_bandwidth_mhz'), 'MHz')],
    ['endc', '5G NSA', generation?.label !== '4G' || endcOffered === undefined ? undefined
      : endcOffered === 'no' ? 'Not offered by this cell'
        : endcRestricted ? 'Offered, but not for this SIM' : 'Offered, added while data flows'],
  ];
  const cell = [...cellRows.flatMap(([key, label, value]) => (value === undefined ? [] : [{ key, label, value }])), ...webRows(WEB_CELL_KEYS)];

  // ---- antennas ----
  const sets = new Map<string, Map<number, AntennaPort>>();
  for (const fields of radioOff ? [] : fieldsOf(ANTENNA_PARSER)) {
    for (const f of fields) {
      const m = ANTENNA_KEY.exec(f.key);
      const value = m ? reading(f.value) : undefined;
      if (!m || value === undefined) continue;
      const tech = f.label.split(' ')[0];
      const ports = sets.get(tech) ?? new Map<number, AntennaPort>();
      sets.set(tech, ports);
      const port = Number(m[2]);
      const p = ports.get(port) ?? { port, name: RX_PATHS[port] ?? `RX${port}` };
      const metric = m[3] === 'rsrp_dbm' ? 'rsrp' : m[3] === 'rsrq_db' ? 'rsrq' : 'sinr';
      // Newest answer first: an older one never overwrites it.
      if (p[metric] === undefined) p[metric] = value;
      ports.set(port, p);
    }
  }
  const antennas: AntennaSet[] = [...sets.entries()].map(([tech, ports]) => ({
    tech,
    // Quectel always reports four paths; one without a reading stays in the list, because that is the finding.
    ports: [...Array(Math.max(4, ...[...ports.keys()].map((k) => k + 1))).keys()].map((port) => ports.get(port) ?? { port, name: RX_PATHS[port] ?? `RX${port}` }).map((p) => {
      if (p.rsrp === undefined) return p;
      const rating = rate('rsrp', p.rsrp);
      return { ...p, rating, word: RATING_WORDS[rating] };
    }),
  }));

  // ---- carriers ----
  const caFields = radioOff ? [] : fieldsOf('qcainfo')[0] ?? [];
  const caValue = (n: string, key: string): string | undefined => caFields.find((f) => f.key === `ca${n}_${key}`)?.value;
  const carriers: Carrier[] = caFields.flatMap((f) => {
    const m = /^ca(\d+)_band$/.exec(f.key);
    const band = m ? /(NR5G|LTE)\s*BAND\s*(\d+)/i.exec(f.value) : null;
    if (!m || !band) return [];
    const nr = band[1].toUpperCase() === 'NR5G';
    const width = reading(caValue(m[1], 'bandwidth_mhz'));
    const c: Carrier = present({
      role: caValue(m[1], 'role') === 'PCC' ? 'primary' as const : 'secondary' as const,
      tech: nr ? '5G' as const : '4G' as const,
      band: `${nr ? 'n' : 'B'}${band[2]}`,
      bandwidthMhz: width,
      channel: channelNumber(caValue(m[1], 'channel')),
      rsrp: reading(caValue(m[1], 'rsrp_dbm')),
      rsrq: reading(caValue(m[1], 'rsrq_db')),
      sinr: reading(caValue(m[1], 'sinr_db')),
    });
    return [c];
  });

  // ---- what each band carries now ----
  const live: Record<string, BandLive> = {};
  for (const c of carriers) {
    if (!live[c.band]) live[c.band] = present<BandLive>({ role: c.role, channel: c.channel, bandwidthMhz: c.bandwidthMhz });
  }
  const servingChannel = (key: string): number | undefined => channelNumber(cell.find((r) => r.key === key)?.value);
  if (active !== undefined && !live[`B${active}`]) live[`B${active}`] = present<BandLive>({ role: 'primary', channel: servingChannel('earfcn') });
  if (nrActive !== undefined && !live[`n${nrActive}`]) live[`n${nrActive}`] = present<BandLive>({ role: 'primary', channel: servingChannel('arfcn') });
  // A secondary carrier's band is in use too, even if the band list leaves it out.
  for (const c of carriers.filter((x) => x.role === 'secondary')) {
    const n = Number(c.band.slice(1));
    const list = c.tech === '5G' ? (bands.nr ??= []) : bands.items;
    const item = list.find((b) => b.band === n);
    if (item) { if (!item.active) item.carrier = true; } else list.push({ band: n, active: false, carrier: true });
    list.sort((a, b) => a.band - b.band);
  }
  if (Object.keys(live).length > 0) bands.live = live;

  // ---- neighbours ----
  const byNeighbour = new Map<string, Record<string, Field>>();
  for (const f of radioOff ? [] : fieldsOf('qeng_neighbour')[0] ?? []) {
    const m = NEIGHBOUR_KEY.exec(f.key);
    if (!m) continue;
    byNeighbour.set(m[1], { ...byNeighbour.get(m[1]), [m[2]]: f });
  }
  const neighbours: Neighbour[] = [...byNeighbour.values()]
    .flatMap((n) => {
      const rsrp = reading(n.rsrp_dbm?.value);
      if (rsrp === undefined) return [];
      const rating = rate('rsrp', rsrp);
      return [present<Neighbour>({
        kind: n.kind?.value,
        earfcn: n.earfcn?.value,
        pci: n.pci && shown(n.pci),
        rsrp,
        rsrq: reading(n.rsrq_db?.value),
        rating,
        word: RATING_WORDS[rating],
      })];
    })
    .sort((a, b) => b.rsrp - a.rsrp);

  // ---- operators ----
  const operators = (fieldsOf('cops_scan')[0] ?? []).flatMap((f) => {
    const m = OPERATOR_TEXT.exec(f.value);
    if (!m) return [];
    return [present<Operator>({ name: m[1], plmn: m[2], technology: m[3], status: m[4], current: m[4] === 'current' })];
  });

  // ---- data ----
  const contexts = new Map<number, { type?: Field; apn?: Field; active?: Field; addresses: Field[] }>();
  const context = (cid: number) => {
    let c = contexts.get(cid);
    if (!c) contexts.set(cid, (c = { addresses: [] }));
    return c;
  };
  // CGPADDR is the live answer, so its addresses come before what CGDCONT has configured.
  for (const parser of ['cgpaddr', 'cgdcont', 'cgact']) {
    for (const f of fieldsOf(parser)[0] ?? []) {
      const m = CONTEXT_KEY.exec(f.key);
      if (!m) continue;
      const c = context(Number(m[1]));
      if (m[2].startsWith('addr')) {
        if (!UNUSED_ADDRESS.test(f.value) && !c.addresses.some((a) => a.value === f.value)) c.addresses.push(f);
      } else {
        c[m[2] as 'type' | 'apn' | 'active'] = f;
      }
    }
  }
  const data: DataContext[] = [...contexts.entries()]
    .sort(([a], [b]) => a - b)
    .map(([cid, c]) => present<DataContext>({
      cid,
      apn: c.apn && shown(c.apn),
      type: c.type && shown(c.type),
      active: c.active ? c.active.value === 'active' : undefined,
      addresses: radioOff ? [] : c.addresses.map(shown),
    }));

  // ---- device ----
  const temperatures = (fieldsOf('qtemp')[0] ?? []).map((f) => reading(f.value)).filter((n): n is number => n !== undefined && n !== NO_TEMPERATURE_SENSOR);
  const usbnet = find('qcfg', 'usbnet')?.value;
  const usbLabel = usbnet === undefined ? undefined : USB_MODES[usbnet];
  const natValue = find('qcfg', 'nat')?.value;
  const hostConnection = find('qnetdevctl', 'host_connection')?.value;

  const firstField = (key: string): Field | undefined => find('identity', key) ?? webField(key);
  const imei = find('cgsn', 'imei') ?? webField('imei');
  const settingRows: Row[] = SETTING_ROWS.flatMap(([parser, key]) => {
    const f = find(parser, key);
    return f ? [{ key, label: f.label, value: shown(f) }] : [];
  });
  const deviceDetails = [...settingRows, ...webRows(WEB_DEVICE_KEYS)];
  const profile = report.profile;

  return {
    identity: present({
      manufacturer: firstField('manufacturer')?.value,
      model: summary.model,
      firmware: summary.firmware,
      imei: imei && shown(imei),
      usb: report.usb,
      profileId: profile?.id,
      profileLabel: profile?.label,
      verified: profile?.verified,
    }),
    ...(network ? { network } : {}),
    ...(generation ? { generation } : {}),
    chips,
    signal,
    bands,
    cell,
    antennas,
    carriers: withCarrierSignal(carriers, signal.values),
    neighbours,
    operators,
    sim: present({
      state: simState,
      lock: text('clck', 'lock_sc'),
      pinLeft: reading(find('qpinc', 'sc_pin_left')?.value),
      pukLeft: reading(find('qpinc', 'sc_puk_left')?.value),
      iccid: text('qccid', 'iccid') ?? text('crsm_iccid', 'iccid') ?? web('iccid'),
      eid: text('qesim', 'esim_eid'),
      imsi: text('cimi', 'imsi') ?? web('imsi'),
      msisdn: web('msisdn'),
    }),
    data,
    ...(hostConnection === undefined ? {} : { hostConnection: hostConnection === 'on' }),
    device: present({
      temperature: temperatures.length > 0 ? Math.max(...temperatures) : undefined,
      usbMode: usbnet === undefined ? undefined : usbLabel ? `${usbLabel} (mode ${usbnet})` : `mode ${usbnet}`,
      nat: actionById('nat')?.choices.find((c) => c.value === natValue)?.label,
      functionMode: text('cfun', 'functionality'),
      time: text('cclk', 'time'),
      details: deviceDetails.length > 0 ? deviceDetails : undefined,
    }),
  };
}

/** A number as it reads on the panel, with a real minus sign. */
export function formatNumber(n: number): string {
  return String(n).replace('-', '−');
}
