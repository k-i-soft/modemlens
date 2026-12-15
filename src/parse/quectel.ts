import { credentialIfNamed, field, prefixed, slug, splitArgs } from './standard';
import type { Field, Parser } from './standard';

const qccid: Parser = (r) => {
  const raw = (prefixed(r.lines, 'QCCID')[0] ?? prefixed(r.lines, 'ICCID')[0] ?? r.lines.map(l => l.trim()).find(l => l !== ''))
    ?.replace(/"/g, '').trim();
  if (!raw || !/^[0-9A-Fa-f]{10,22}$/.test(raw)) return [];
  const iccid = raw.toUpperCase().replace(/F+$/, '');
  return [field('iccid', 'ICCID', iccid, 'iccid')];
};

const qspn: Parser = (r) => {
  const a = prefixed(r.lines, 'QSPN')[0];
  if (a === undefined) return [];
  const args = splitArgs(a);
  const out: Field[] = [];
  if (args[0]) out.push(field('full_name', 'Full name', args[0]));
  if (args[1]) out.push(field('short_name', 'Short name', args[1]));
  if (args[2]) out.push(field('spn', 'SPN', args[2]));
  if (args[4]) out.push(field('plmn', 'PLMN', args[4]));
  return out;
};

const qnwinfo: Parser = (r) => {
  const a = prefixed(r.lines, 'QNWINFO')[0];
  if (a === undefined) return [];
  const args = splitArgs(a);
  const out: Field[] = [];
  if (args[0]) out.push(field('act', 'Access technology', args[0]));
  if (args[1]) out.push(field('plmn', 'PLMN', args[1]));
  if (args[2]) out.push(field('band', 'Band', args[2]));
  if (args[3]) out.push(field('channel', 'Channel', args[3]));
  return out;
};

/** What Quectel reports in place of a value it did not measure. */
const NO_MEASUREMENT = '-32768';

const qcsq: Parser = (r) => {
  const a = prefixed(r.lines, 'QCSQ')[0];
  if (a === undefined) return [];
  const args = splitArgs(a);
  const mode = args[0];
  if (!mode) return [];
  const out: Field[] = [field('sysmode', 'System mode', mode)];
  // -32768 is Quectel's "no measurement", seen on an RM520N while it searched for a cell.
  const num = (i: number): string | undefined => (/^-?\d+$/.test(args[i] ?? '') && args[i] !== NO_MEASUREMENT ? args[i] : undefined);
  const add = (i: number, key: string, label: string): void => {
    const v = num(i);
    if (v !== undefined) out.push(field(key, label, v));
  };
  // Some firmwares report the RSSI as an unsigned magnitude ("56" for -56 dBm).
  // Below -120 dBm is no reading: an EC25 that searched for a cell answered "WCDMA",125,0,0.
  const addRssi = (i: number): void => {
    const v = num(i);
    if (v === undefined) return;
    const dbm = Number(v) > 0 ? -Number(v) : Number(v);
    if (dbm >= -120) out.push(field('rssi_dbm', 'RSSI (dBm)', String(dbm)));
  };
  // SINR is left out on purpose: its scale differs between firmwares, qeng_serving has a reliable value.
  const m = mode.toUpperCase();
  if (m === 'LTE') {
    addRssi(1);
    add(2, 'rsrp_dbm', 'RSRP (dBm)');
    add(4, 'rsrq_db', 'RSRQ (dB)');
  } else if (m === 'GSM' || m === 'CAT-M1' || m === 'CAT-NB1') {
    addRssi(1);
  } else if (m === 'WCDMA') {
    addRssi(1);
    // An RSCP that is not below 0 dBm was not measured, and its Ec/Io with it.
    if (Number(num(2) ?? 0) < 0) {
      add(2, 'rscp_dbm', 'RSCP (dBm)');
      add(3, 'ecio_db', 'Ec/Io (dB)');
    }
  } else if (m === 'NR5G') {
    // "NR5G",rsrp,sinr,rsrq on the RM520N.
    add(1, 'rsrp_dbm', 'RSRP (dBm)');
    add(3, 'rsrq_db', 'RSRQ (dB)');
  }
  return out;
};

/** NR downlink bandwidth codes of Quectel's 5G modules, in MHz. */
const NR_BANDWIDTH_MHZ = ['5', '10', '15', '20', '25', '30', '40', '50', '60', '70', '80', '90', '100', '200', '400'];
/** NR subcarrier spacing codes, in kHz. */
const NR_SCS_KHZ = ['15', '30', '60', '120', '240'];

const num = (v: string | undefined): string | undefined => (v !== undefined && /^-?\d+$/.test(v) && v !== NO_MEASUREMENT ? v : undefined);

/** Adds a field when the value is there. Measured values go through `num` first. */
function adder(out: Field[]) {
  return (v: string | undefined, key: string, label: string, s: Field['sensitive'] = 'none'): void => {
    if (v !== undefined && v !== '') out.push(field(key, label, v, s));
  };
}

/**
 * LTE from "is_tdd" on: is_tdd,mcc,mnc,cellid,pcid,earfcn,band,ul_bw,dl_bw,tac,rsrp,rsrq,rssi,sinr,...
 * `a` starts at is_tdd: index 3 of a "servingcell" line, index 1 of the LTE line of an NSA answer.
 */
function decodeLte(a: string[], out: Field[]): void {
  const add = adder(out);
  add(a[0], 'duplex', 'Duplex');
  add(a[1], 'mcc', 'MCC');
  add(a[2], 'mnc', 'MNC');
  add(a[3], 'cell_id', 'Cell ID', 'location');
  add(a[4], 'pci', 'PCI', 'location');
  add(a[5], 'earfcn', 'EARFCN');
  add(a[6], 'band', 'Band');
  add(a[9], 'tac', 'TAC', 'location');
  add(num(a[10]), 'rsrp_dbm', 'RSRP (dBm)');
  add(num(a[11]), 'rsrq_db', 'RSRQ (dB)');
  add(num(a[12]), 'rssi_dbm', 'RSSI (dBm)');
  add(num(a[13]), 'sinr_db', 'SINR (dB)');
}

/**
 * Serving cell, in the three layouts Quectel uses:
 * - "servingcell",state,"LTE",is_tdd,mcc,mnc,cellid,pcid,earfcn,band,ul_bw,dl_bw,tac,rsrp,rsrq,rssi,sinr,...
 * - "servingcell",state,"NR5G-SA",duplex,mcc,mnc,cellid,pcid,tac,arfcn,band,dl_bw,rsrp,rsrq,sinr,scs,srxlev
 *   (RM520N-GL, firmware R03A01, 2026-12-09)
 * - NSA: "servingcell",state on its own line, then an "LTE" line from is_tdd on, then
 *   "NR5G-NSA",mcc,mnc,pcid,rsrp,sinr,rsrq,arfcn,band,dl_bw,scs. The NR values get an nr_ prefix.
 * Any other technology yields only state and technology.
 */
const qengServing: Parser = (r) => {
  const out: Field[] = [];
  const add = adder(out);
  let seen = false;
  for (const line of prefixed(r.lines, 'QENG')) {
    const args = splitArgs(line);
    const head = args[0]?.toUpperCase();
    if (head === 'SERVINGCELL') {
      seen = true;
      add(args[1], 'state', 'State');
      const rat = args[2];
      if (!rat) continue;
      out.push(field('rat', 'Access technology', rat));
      if (rat.toUpperCase() === 'LTE' && args.length >= 14) decodeLte(args.slice(3), out);
      if (rat.toUpperCase() === 'NR5G-SA' && args.length >= 15) {
        add(args[3], 'duplex', 'Duplex');
        add(args[4], 'mcc', 'MCC');
        add(args[5], 'mnc', 'MNC');
        add(args[6], 'cell_id', 'Cell ID', 'location');
        add(args[7], 'pci', 'PCI', 'location');
        add(args[8], 'tac', 'TAC', 'location');
        add(num(args[9]), 'arfcn', 'NR-ARFCN');
        add(num(args[10]), 'band', 'Band');
        add(NR_BANDWIDTH_MHZ[Number(num(args[11]) ?? -1)], 'dl_bandwidth_mhz', 'DL bandwidth (MHz)');
        add(num(args[12]), 'rsrp_dbm', 'RSRP (dBm)');
        add(num(args[13]), 'rsrq_db', 'RSRQ (dB)');
        add(num(args[14]), 'sinr_db', 'SINR (dB)');
        add(NR_SCS_KHZ[Number(num(args[15]) ?? -1)], 'scs_khz', 'Subcarrier spacing (kHz)');
      }
    } else if (seen && head === 'LTE' && args.length >= 12) {
      if (!out.some((f) => f.key === 'rat')) out.push(field('rat', 'Access technology', 'LTE'));
      decodeLte(args.slice(1), out);
    } else if (seen && head === 'NR5G-NSA' && args.length >= 9) {
      const rat = out.find((f) => f.key === 'rat');
      if (rat) rat.value = 'NR5G-NSA';
      else out.push(field('rat', 'Access technology', 'NR5G-NSA'));
      add(args[3], 'nr_pci', 'NR PCI', 'location');
      add(num(args[4]), 'nr_rsrp_dbm', 'NR RSRP (dBm)');
      add(num(args[5]), 'nr_sinr_db', 'NR SINR (dB)');
      add(num(args[6]), 'nr_rsrq_db', 'NR RSRQ (dB)');
      add(num(args[7]), 'nr_arfcn', 'NR-ARFCN');
      add(num(args[8]), 'nr_band', 'NR band');
      add(NR_BANDWIDTH_MHZ[Number(num(args[9]) ?? -1)], 'nr_dl_bandwidth_mhz', 'NR DL bandwidth (MHz)');
    }
  }
  return out;
};

/** What the per-path commands report for a receive path that measures nothing. */
const NO_PATH_VALUE = NO_MEASUREMENT;
/** Receive paths in the order Quectel reports them. Which connector each one uses depends on the band. */
export const RX_PATHS = ['PRX', 'DRX', 'RX2', 'RX3'];
const PATH_METRICS: Record<string, [string, string]> = {
  QRSRP: ['rsrp_dbm', 'RSRP (dBm)'],
  QRSRQ: ['rsrq_db', 'RSRQ (dB)'],
  QSINR: ['sinr_db', 'SINR (dB)'],
};

/**
 * Per receive path: "+QRSRP: prx,drx,rx2,rx3,<sysmode>", likewise +QRSRQ and +QSINR. One line per
 * technology under NSA. Keys are "<tech>_rx<n>_<metric>"; paths that measure nothing are left out.
 * On an RM520N-GL on n78 with a single antenna on ANT0, DRX had the antenna and PRX only leakage (2026-12-09).
 */
const qantenna: Parser = (r) => {
  const out: Field[] = [];
  for (const l of r.lines) {
    const m = /^\+(QRSRP|QRSRQ|QSINR):\s*(.*)$/i.exec(l.trim());
    if (!m) continue;
    const [key, label] = PATH_METRICS[m[1].toUpperCase()];
    const args = splitArgs(m[2]);
    const tech = args.at(-1) ?? '';
    if (!/^[A-Za-z][A-Za-z0-9-]*$/.test(tech)) continue;
    const t = slug(tech);
    args.slice(0, -1).forEach((v, i) => {
      if (num(v) === undefined || v === NO_PATH_VALUE) return;
      out.push(field(`${t}_rx${i}_${key}`, `${tech} ${RX_PATHS[i] ?? `RX${i}`} ${label}`, v));
    });
  }
  return out;
};

/** Carrier aggregation: "PCC"|"SCC",arfcn,bw,"<band>",... The band text says the technology too. */
/** LTE reports its carrier width in resource blocks, some firmware as a code 0 to 5 instead. */
const LTE_RB_MHZ: Record<string, number> = { '6': 1.4, '15': 3, '25': 5, '50': 10, '75': 15, '100': 20 };
const LTE_CODE_MHZ = [1.4, 3, 5, 10, 15, 20];

function carrierWidthMhz(band: string, value: string | undefined): number | undefined {
  if (value === undefined || !/^\d+$/.test(value)) return undefined;
  if (/NR5G/i.test(band)) {
    const mhz = NR_BANDWIDTH_MHZ[Number(value)];
    return mhz === undefined ? undefined : Number(mhz);
  }
  return LTE_RB_MHZ[value] ?? LTE_CODE_MHZ[Number(value)];
}

/**
 * The carriers in use, primary first. After the band: LTE gives state, PCI, RSRP, RSRQ, RSSI and SINR;
 * a 5G primary in SA only its PCI; a 5G secondary in SA state, PCI and its uplink, but no signal.
 */
/**
 * The built-in eSIM. `AT+QESIM=?` lists the eSIM commands the firmware knows, which it does on a module without
 * the eSIM chip too; `AT+QESIM="eid"` gives the chip's EID (32 digits), which only a module with the chip has.
 */
const qesim: Parser = (r) => {
  const out: Field[] = [];
  const commands: string[] = [];
  for (const a of prefixed(r.lines, 'QESIM')) {
    const args = splitArgs(a);
    const name = args[0]?.toLowerCase();
    const eid = args.slice(1).map((v) => v.replace(/\s/g, '')).find((v) => /^\d{32}$/.test(v));
    if (name === 'eid' && eid) out.push(field('esim_eid', 'eSIM EID', eid, 'eid'));
    else if (name && /^[a-z_]+$/.test(name)) commands.push(name);
  }
  if (commands.length > 0) out.push(field('esim_commands', 'eSIM commands', commands.join(', ')));
  return out;
};

const qcainfo: Parser = (r) => {
  const out: Field[] = [];
  let n = 0;
  for (const a of prefixed(r.lines, 'QCAINFO')) {
    const args = splitArgs(a);
    const role = args[0]?.toUpperCase();
    if (role !== 'PCC' && role !== 'SCC') continue;
    const at = args.findIndex((v) => /BAND\s*\d+/i.test(v));
    if (at < 0) continue;
    const band = args[at];
    n++;
    out.push(field(`ca${n}_role`, `Carrier ${n} role`, role), field(`ca${n}_band`, `Carrier ${n} band`, band));
    // The channel number (EARFCN or NR-ARFCN) sits right after the role.
    const channel = at === 3 ? num(args[1]) : undefined;
    if (channel !== undefined) out.push(field(`ca${n}_channel`, `Carrier ${n} channel`, channel));
    const width = at === 3 ? carrierWidthMhz(band, args[2]) : undefined;
    if (width !== undefined) out.push(field(`ca${n}_bandwidth_mhz`, `Carrier ${n} bandwidth (MHz)`, String(width)));
    if (/LTE/i.test(band)) {
      const signal: Array<[number, string, string]> = [[3, 'rsrp_dbm', 'RSRP (dBm)'], [4, 'rsrq_db', 'RSRQ (dB)'], [6, 'sinr_db', 'SINR (dB)']];
      for (const [offset, key, label] of signal) {
        const v = num(args[at + offset]);
        if (v !== undefined) out.push(field(`ca${n}_${key}`, `Carrier ${n} ${label}`, v));
      }
    }
  }
  return out;
};

/**
 * "+QENDC: 1,1,0,1": whether the LTE cell offers 5G NSA (EN-DC), whether the network lets the 5G icon show,
 * and whether 5G NSA is restricted for this subscription. Only meaningful while the modem is on LTE.
 */
const qendc: Parser = (r) => {
  const a = prefixed(r.lines, 'QENDC')[0];
  if (a === undefined) return [];
  const args = splitArgs(a);
  const flag = (v: string | undefined): string | undefined => (v === '1' ? 'yes' : v === '0' ? 'no' : undefined);
  const rows: Array<[string, string, string | undefined]> = [
    ['endc_offered', '5G NSA offered by the cell', flag(args[0])],
    ['endc_icon', 'Network allows the 5G icon', flag(args[1])],
    ['endc_restricted', '5G NSA restricted for this SIM', flag(args[2])],
  ];
  return rows.flatMap(([key, label, value]) => (value === undefined ? [] : [field(key, label, value)]));
};

const PREF_BAND_KEYS: Record<string, [string, string]> = {
  lte_band: ['lte_bands', 'LTE bands (decoded)'],
  nr5g_band: ['nr5g_bands', '5G SA bands (decoded)'],
  nsa_nr5g_band: ['nsa_nr5g_bands', '5G NSA bands (decoded)'],
};

/** "+QNWPREFCFG: "nr5g_band",1:3:78": settings by name, band lists also as plain comma lists. */
const qnwprefcfg: Parser = (r) => {
  const out: Field[] = [];
  for (const a of prefixed(r.lines, 'QNWPREFCFG')) {
    const fields = genericKv([`+QNWPREFCFG: ${a}`], 'pref', 'Setting');
    out.push(...fields);
    const args = splitArgs(a);
    const decoded = PREF_BAND_KEYS[args[0]?.toLowerCase() ?? ''];
    if (decoded && /^\d+(:\d+)*$/.test(args[1] ?? '')) out.push(field(decoded[0], decoded[1], args[1].split(':').join(',')));
  }
  return out;
};

/** Generic key/value reader: "+X: "name",v1,v2" gives name=v1,v2; "+X: v1,v2" gives <prefix>_n. */
function genericKv(lines: string[], prefix: string, name: string): Field[] {
  const out: Field[] = [];
  const re = /^\+[A-Za-z0-9_]+:\s*(.*)$/;
  let n = 0;
  for (const l of lines) {
    const m = re.exec(l.trim());
    if (!m) continue;
    n++;
    const rawArgs = m[1];
    const args = splitArgs(rawArgs);
    const named = /^"/.test(rawArgs.trim()) && args.length >= 2 && args[0] !== '';
    const key = named ? slug(args[0]) || `${prefix}_${n}` : `${prefix}_${n}`;
    const value = (named ? args.slice(1) : args).join(',');
    if (value === '') continue;
    const sens = named ? credentialIfNamed(args[0]) : 'none';
    out.push(field(key, named ? args[0] : `${name} ${n}`, value, sens));
  }
  return out;
}

/**
 * "+QTEMP: 37,255,255": one value per sensor in degrees C, 255 meaning no sensor. Older firmwares answer
 * with quoted names ("cpu-thermal","45"), which the generic reader handles.
 */
const qtemp: Parser = (r) => {
  const out: Field[] = [];
  const named: string[] = [];
  let sensor = 0;
  for (const a of prefixed(r.lines, 'QTEMP')) {
    const args = splitArgs(a);
    if (args.length >= 2 && args[0] !== '' && !/^-?\d+$/.test(args[0])) {
      named.push(`+QTEMP: ${a}`);
      continue;
    }
    for (const v of args) {
      sensor++;
      if (/^-?\d+$/.test(v) && v !== '255') out.push(field(`temp_${sensor}`, `Temperature ${sensor} (°C)`, String(Number(v))));
    }
  }
  // Named sensors that are not there say -273 (absolute zero) on the RM520N.
  return [...genericKv(named, 'temp', 'Temperature').filter((f) => f.value !== '-273'), ...out];
};

/** Bit n of the mask is LTE band n+1. Undefined when the text is not a usable hexadecimal mask. */
function decodeLteBands(mask: string | undefined): string | undefined {
  if (mask === undefined || !/^0x[0-9a-f]{1,32}$/i.test(mask)) return undefined;
  const bits = BigInt(mask);
  const bands: number[] = [];
  for (let n = 0; n < 128; n++) if ((bits >> BigInt(n)) & 1n) bands.push(n + 1);
  return bands.length > 0 ? bands.join(',') : undefined;
}

const qcfg: Parser = (r) => {
  const lines = prefixed(r.lines, 'QCFG');
  const out: Field[] = [];
  for (const a of lines) {
    const fields = genericKv([`+QCFG: ${a}`], 'qcfg', 'Setting');
    out.push(...fields);
    const args = splitArgs(a);
    if (args[0]?.toLowerCase() === 'band' && fields.length > 0) {
      const bands = decodeLteBands(args[2]);
      if (bands) out.push(field('lte_bands', 'LTE bands (decoded)', bands));
    }
  }
  return out;
};

const isInt = (s: string | undefined): s is string => s !== undefined && /^-?\d+$/.test(s);

/** "+QNETDEVCTL: 1,1,1,1": the fourth value says whether the host connection is up. */
const qnetdevctl: Parser = (r) => {
  const a = prefixed(r.lines, 'QNETDEVCTL')[0];
  if (a === undefined) return [];
  const state = splitArgs(a)[3];
  if (state !== '0' && state !== '1') return [];
  return [field('host_connection', 'Host connection', state === '1' ? 'on' : 'off')];
};

/** "+QPINC: "SC",3,10": PIN and PUK attempts left per facility. */
const qpinc: Parser = (r) => {
  const out: Field[] = [];
  for (const a of prefixed(r.lines, 'QPINC')) {
    const args = splitArgs(a);
    if (!/^[A-Za-z0-9]{2}$/.test(args[0] ?? '') || !isInt(args[1]) || !isInt(args[2])) continue;
    const fac = args[0].toUpperCase();
    const k = fac.toLowerCase();
    out.push(field(`${k}_pin_left`, `${fac} PIN attempts left`, args[1]));
    out.push(field(`${k}_puk_left`, `${fac} PUK attempts left`, args[2]));
  }
  return out;
};

const qgmr: Parser = (r) => {
  const line = r.lines.map(l => l.trim().replace(/^\+QGMR:\s*/i, '').replace(/"/g, '')).find(l => /^[A-Za-z0-9._-]{4,80}$/.test(l));
  return line ? [field('firmware_build', 'Firmware build', line)] : [];
};

/** The modem's way of saying there is no measured cell on this frequency. */
const NO_NEIGHBOUR_PCI = '65535';
const NO_NEIGHBOUR_RSRP = '-140';

/**
 * LTE neighbour cells, one line each:
 * "neighbourcell intra"|"neighbourcell inter","LTE",earfcn,pci,rsrp,rsrq,... (further columns are ignored).
 * The EC25 gives rsrq before rsrp. RSRP is never above -44 dBm and RSRQ never below -20 dB (-34 with extended
 * ranges), so a first value above -44 next to a second one at or below it is that order.
 * Lines of another layout or technology are skipped, and so are placeholders for a frequency without a cell.
 */
const qengNeighbour: Parser = (r) => {
  const out: Field[] = [];
  for (const a of prefixed(r.lines, 'QENG')) {
    const args = splitArgs(a);
    const kind = /^neighbourcell\s+(intra|inter)$/i.exec(args[0] ?? '')?.[1]?.toLowerCase();
    if (!kind || args[1]?.toUpperCase() !== 'LTE') continue;
    if (![2, 3, 4, 5].every(i => isInt(args[i]))) continue;
    const rsrqFirst = Number(args[4]) > -44 && Number(args[5]) <= -44;
    const rsrp = rsrqFirst ? args[5] : args[4];
    const rsrq = rsrqFirst ? args[4] : args[5];
    if (args[3] === NO_NEIGHBOUR_PCI || rsrp === NO_NEIGHBOUR_RSRP) continue;
    const n = out.length / 6 + 1;
    out.push(
      field(`n${n}_kind`, `Neighbour ${n} kind`, kind),
      field(`n${n}_earfcn`, `Neighbour ${n} EARFCN`, args[2]),
      field(`n${n}_pci`, `Neighbour ${n} PCI`, args[3], 'location'),
      field(`n${n}_rsrp_dbm`, `Neighbour ${n} RSRP (dBm)`, rsrp),
      field(`n${n}_rsrq_db`, `Neighbour ${n} RSRQ (dB)`, rsrq),
      field(`n${n}_rat`, `Neighbour ${n} technology`, 'LTE'),
    );
  }
  return out;
};

export const QUECTEL_PARSERS: Record<string, Parser> = {
  qccid, qesim, qspn, qnwinfo, qeng_serving: qengServing, qcsq, qtemp, qcfg, qpinc, qgmr, qeng_neighbour: qengNeighbour, qnetdevctl,
  qantenna, qcainfo, qendc, qnwprefcfg,
};
