/**
 * What is known about a mobile band without asking the modem: its frequencies (3GPP TS 36.101 for LTE,
 * TS 38.101-1 for 5G NR), whether it sends and receives on separate frequencies, and where it is mostly used.
 */

export type BandTech = 'lte' | 'nr';
export type Duplex = 'FDD' | 'TDD' | 'SDL';

export interface BandInfo {
  tech: BandTech;
  band: number;
  /** The name people use for it, such as "800 MHz". */
  name: string;
  duplex: Duplex;
  /** Downlink in MHz: from the network to the modem. */
  down: [number, number];
  /** Uplink in MHz; the same range as the downlink for TDD, none for a downlink-only band. */
  up?: [number, number];
  /** Where networks mostly use it. */
  regions: string;
}

type Row = [band: number, name: string, duplex: Duplex, down: [number, number], up: [number, number] | undefined, regions: string];

const NORTH_AMERICA = 'North America';
const EUROPE_ASIA_AFRICA = 'Europe, Asia, Africa and Oceania';

/** LTE: band, name, duplex, downlink, uplink, regions. */
const LTE: Row[] = [
  [1, '2100 MHz', 'FDD', [2110, 2170], [1920, 1980], EUROPE_ASIA_AFRICA],
  [2, '1900 MHz PCS', 'FDD', [1930, 1990], [1850, 1910], 'The Americas'],
  [3, '1800 MHz', 'FDD', [1805, 1880], [1710, 1785], 'Most of the world outside North America'],
  [4, 'AWS 1700/2100 MHz', 'FDD', [2110, 2155], [1710, 1755], 'The Americas'],
  [5, '850 MHz', 'FDD', [869, 894], [824, 849], 'The Americas, parts of Asia and Oceania'],
  [7, '2600 MHz', 'FDD', [2620, 2690], [2500, 2570], 'Europe, Asia and Latin America'],
  [8, '900 MHz', 'FDD', [925, 960], [880, 915], EUROPE_ASIA_AFRICA],
  [12, '700 MHz lower A/B/C', 'FDD', [729, 746], [699, 716], NORTH_AMERICA],
  [13, '700 MHz upper C', 'FDD', [746, 756], [777, 787], NORTH_AMERICA],
  [14, '700 MHz public safety', 'FDD', [758, 768], [788, 798], 'United States'],
  [17, '700 MHz lower B/C', 'FDD', [734, 746], [704, 716], NORTH_AMERICA],
  [18, '800 MHz lower', 'FDD', [860, 875], [815, 830], 'Japan'],
  [19, '800 MHz upper', 'FDD', [875, 890], [830, 845], 'Japan'],
  [20, '800 MHz', 'FDD', [791, 821], [832, 862], 'Europe and parts of Africa'],
  [25, '1900 MHz extended PCS', 'FDD', [1930, 1995], [1850, 1915], 'The Americas'],
  [26, '850 MHz extended', 'FDD', [859, 894], [814, 849], 'The Americas'],
  [28, '700 MHz', 'FDD', [758, 803], [703, 748], 'Europe, Asia-Pacific and Latin America'],
  [29, '700 MHz lower D/E', 'SDL', [717, 728], undefined, NORTH_AMERICA],
  [30, '2300 MHz WCS', 'FDD', [2350, 2360], [2305, 2315], NORTH_AMERICA],
  [32, '1500 MHz L-band', 'SDL', [1452, 1496], undefined, 'Europe'],
  [34, '2000 MHz', 'TDD', [2010, 2025], [2010, 2025], 'China'],
  [38, '2600 MHz', 'TDD', [2570, 2620], [2570, 2620], 'Europe and China'],
  [39, '1900 MHz', 'TDD', [1880, 1920], [1880, 1920], 'China'],
  [40, '2300 MHz', 'TDD', [2300, 2400], [2300, 2400], 'Asia, Africa and Oceania'],
  [41, '2500 MHz', 'TDD', [2496, 2690], [2496, 2690], 'United States, China and Japan'],
  [42, '3500 MHz', 'TDD', [3400, 3600], [3400, 3600], 'Japan and a few other countries'],
  [43, '3700 MHz', 'TDD', [3600, 3800], [3600, 3800], 'A few countries'],
  [46, '5 GHz unlicensed (LAA)', 'TDD', [5150, 5925], [5150, 5925], 'North America and Asia, only together with a licensed band'],
  [48, '3.5 GHz CBRS', 'TDD', [3550, 3700], [3550, 3700], 'United States'],
  [66, 'AWS 1700/2100 MHz extended', 'FDD', [2110, 2200], [1710, 1780], NORTH_AMERICA],
  [71, '600 MHz', 'FDD', [617, 652], [663, 698], NORTH_AMERICA],
];

/** 5G NR in FR1; the numbers shared with LTE cover the same frequencies. */
const NR: Row[] = [
  ...([1, 2, 3, 5, 7, 8, 12, 13, 14, 18, 20, 25, 26, 28, 29, 30, 38, 40, 41, 48, 66, 71] as const).map((n): Row => {
    const r = LTE.find((x) => x[0] === n)!;
    return [n, r[1], r[2], r[3], r[4], r[5]];
  }),
  [70, 'AWS-4 2000 MHz', 'FDD', [1995, 2020], [1695, 1710], 'United States'],
  [75, '1500 MHz L-band', 'SDL', [1432, 1517], undefined, 'Europe'],
  [76, '1500 MHz L-band, lower', 'SDL', [1427, 1432], undefined, 'Europe'],
  [77, '3.7 GHz C-band', 'TDD', [3300, 4200], [3300, 4200], 'United States, Japan and others'],
  [78, '3.5 GHz', 'TDD', [3300, 3800], [3300, 3800], 'Europe, Asia, Africa and Oceania: the main 5G band in most countries'],
  [79, '4.7 GHz', 'TDD', [4400, 5000], [4400, 5000], 'China and Japan'],
];
NR.sort((a, b) => a[0] - b[0]);

/** Small European touches the regions above leave out. */
const NR_REGIONS: Record<number, string> = {
  1: 'Europe and Asia, often shared with 4G',
  3: 'Europe and Asia, often shared with 4G',
  7: 'Europe, often shared with 4G',
  8: 'Europe, often shared with 4G',
  20: 'Europe',
  28: 'Europe, Asia-Pacific and Latin America: the wide-area 5G layer',
};

function toInfo(tech: BandTech, r: Row): BandInfo {
  const regions = tech === 'nr' ? NR_REGIONS[r[0]] ?? r[5] : r[5];
  return { tech, band: r[0], name: r[1], duplex: r[2], down: r[3], ...(r[4] ? { up: r[4] } : {}), regions };
}

export function bandInfo(tech: BandTech, band: number): BandInfo | undefined {
  const row = (tech === 'lte' ? LTE : NR).find((r) => r[0] === band);
  return row ? toInfo(tech, row) : undefined;
}

/** Low, mid or upper mid band, and what that means for reach and speed. */
export function bandLayer(info: BandInfo): { label: string; text: string } {
  const top = info.down[1];
  if (top <= 1000) return { label: 'Low band', text: 'Reaches far and gets through walls, but carries less data.' };
  if (top <= 2700) return { label: 'Mid band', text: 'A balance of reach and speed; the everyday capacity layer.' };
  return { label: 'Upper mid band', text: 'Wide channels and the highest speed, but short reach and weak through walls.' };
}

const range = ([a, b]: [number, number]): string => `${a}–${b} MHz`;

/** One line on the frequencies, such as "Down 791–821 MHz, up 832–862 MHz". */
export function frequencyText(info: BandInfo): string {
  if (info.duplex === 'TDD') return `${range(info.down)}, the same for both directions, taking turns in time`;
  if (info.duplex === 'SDL' || !info.up) return `${range(info.down)}, download only, always added to another band`;
  return `Down ${range(info.down)}, up ${range(info.up)}`;
}

export const DUPLEX_TEXT: Record<Duplex, string> = {
  FDD: 'FDD: sends and receives at the same time on two separate frequencies.',
  TDD: 'TDD: one frequency range, used in turn for download and upload.',
  SDL: 'Supplementary downlink: extra download capacity only.',
};

/** Downlink offsets (N_Offs-DL) from TS 36.101, to turn an EARFCN into a frequency. */
const EARFCN_OFFSET: Record<number, number> = {
  1: 0, 2: 600, 3: 1200, 4: 1950, 5: 2400, 7: 2750, 8: 3450, 12: 5010, 13: 5180, 14: 5280, 17: 5730, 18: 5850,
  19: 6000, 20: 6150, 25: 8040, 26: 8690, 28: 9210, 29: 9660, 30: 9770, 32: 9920, 34: 36200, 38: 37750, 39: 38250,
  40: 38650, 41: 39650, 42: 41590, 43: 43590, 46: 46790, 48: 55240, 66: 66436, 71: 68586,
};

const round = (mhz: number): number => Math.round(mhz * 1000) / 1000;

/**
 * The downlink centre frequency in MHz of a channel number: an EARFCN for LTE, an NR-ARFCN for 5G.
 * Undefined when the channel does not fall inside the band.
 */
export function channelMhz(tech: BandTech, band: number, channel: number): number | undefined {
  const info = bandInfo(tech, band);
  if (!info || !Number.isFinite(channel) || channel < 0) return undefined;
  let mhz: number;
  if (tech === 'lte') {
    const offset = EARFCN_OFFSET[band];
    if (offset === undefined) return undefined;
    mhz = info.down[0] + 0.1 * (channel - offset);
  } else if (channel < 600000) {
    mhz = 0.005 * channel;
  } else if (channel <= 2016666) {
    mhz = 3000 + 0.015 * (channel - 600000);
  } else {
    return undefined;
  }
  return mhz >= info.down[0] && mhz <= info.down[1] ? round(mhz) : undefined;
}

/** A short line for a band chip's tooltip, such as "B20 · 800 MHz · FDD". */
export function bandSummary(tech: BandTech, band: number): string {
  const info = bandInfo(tech, band);
  const label = `${tech === 'lte' ? 'B' : 'n'}${band}`;
  return info ? `${label} · ${info.name} · ${info.duplex}` : label;
}
