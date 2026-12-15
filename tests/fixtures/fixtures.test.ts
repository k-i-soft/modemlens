import { describe, expect, test } from 'vitest';
import raw from './quectel-ec200a.json';
import rawSim7000 from './simcom-sim7000.json';
import rawRm520n from './quectel-rm520n.json';
import rawEc25 from './quectel-ec25.json';
import type { ScanReport } from '../../src/scan/scanner';
import { buildSummary, parseResponse } from '../../src/parse';
import { buildDashboard } from '../../src/ui/dashboard';
import { redactReport } from '../../src/report/redact';
import { toJson, toMarkdown } from '../../src/report/export';
import { PROFILES } from '../../src/profiles';

// A real EC200A scan in which every identifier was replaced by an obviously fake value.
const report = raw as unknown as ScanReport;
const FAKE = {
  imei: '123456789012345', imsi: '001010123456789', iccid: '89000000000000000019',
  smsc: '+10000000000', cell: '0ABCDE', tac: 'FACE',
};

const field = (id: string, key: string): string | undefined => {
  const item = report.items.find(i => i.id === id);
  const f = item?.response && item.parser ? parseResponse(item.parser, item.response) : null;
  return f?.find(x => x.key === key)?.value;
};

describe('quectel-ec200a fixture', () => {
  test('summary', () => {
    const s = buildSummary(report);
    expect(s.model).toBe('EC200A');
    expect(s.firmware).toBe('EC200AEUHAR01A30M16');
    expect(s.simState).toBe('READY');
    expect(s.registration).toBe('registered, home');
    expect(s.operator).toBe('Demo Mobile');
  });

  test('dashboard', () => {
    const d = buildDashboard(report);
    const sig = (m: string) => d.signal.values.find(v => v.metric === m);
    expect(sig('rsrp')?.value).toBe(-94);
    expect(sig('sinr')?.value).toBe(15);
    expect(sig('rssi')?.value).toBe(-67); // serving cell wins; the qcsq value (-68) is asserted below
    expect(d.bands.items.find(b => b.band === 7)?.active).toBe(true);
    expect(d.bands.items.map(b => b.band)).toEqual(expect.arrayContaining([1, 3, 5, 7, 8, 20, 28, 38, 40, 41]));
    expect(d.sim.pinLeft).toBe(3);
    expect(d.sim.pukLeft).toBe(10);
    expect(d.device.temperature).toBe(29);
    expect(d.device.usbMode).toMatch(/ECM/);
    const ctx = d.data.find(c => c.cid === 1);
    expect(ctx?.apn).toBe('internet');
  });

  test('field level values', () => {
    expect(field('qcsq', 'rssi_dbm')).toBe('-68');
    expect(field('qeng-serving', 'rsrp_dbm')).toBe('-94');
    expect(field('qeng-serving', 'sinr_db')).toBe('15');
    expect(field('qtemp', 'temp_1')).toBe('29');
    expect(field('qtemp', 'temp_2')).toBeUndefined();
    expect(field('qtemp', 'temp_3')).toBeUndefined();
    expect(field('qcfg-band', 'lte_bands')).toBe('1,3,5,7,8,20,28,38,40,41');
    expect(field('qpinc', 'sc_pin_left')).toBe('3');
    expect(field('qpinc', 'sc_puk_left')).toBe('10');
    expect(field('qcfg-usbnet', 'usbnet')).toBe('1');
    expect(field('cgdcont', 'ctx1_apn')).toBe('internet');
  });

  test('every answered parser item yields fields, except legitimately empty ones', () => {
    const empty = new Set(['qeng-neighbour', 'clcc-test']);
    for (const item of report.items) {
      if (!item.parser || !item.response || item.response.status !== 'ok' || empty.has(item.id)) continue;
      expect(parseResponse(item.parser, item.response), item.id).not.toBeNull();
    }
  });

  test('the raw fixture holds only the listed fake identifiers', () => {
    const lines = (id: string) => report.items.find(i => i.id === id)?.response?.lines.join(' ') ?? '';
    expect(lines('cgsn')).toBe(FAKE.imei);
    expect(lines('gsn')).toBe(FAKE.imei);
    expect(lines('cimi')).toBe(FAKE.imsi);
    expect(lines('qccid')).toContain(FAKE.iccid);
    expect(lines('crsm-iccid')).toContain('98000000000000000091');
  });

  test('the redacted export contains no identifier', () => {
    const shared = redactReport(report);
    const out = toJson(shared) + toMarkdown(shared);
    for (const v of [...Object.values(FAKE), '10.0.0.2', '10.0.0.3', '98000000000000000091']) expect(out).not.toContain(v);
    expect(out).not.toMatch(/\b10\.0\.0\.\d+\b/);
    expect(out).not.toMatch(/\d{14,20}/);
    expect(out).toContain('EC200AEUHAR01A30M16');
  });
});

// A real SIM7000E scan (1529B02SIM7000E, 2026-11-12) with every identifier, the operator and the APNs replaced.
// It was taken with the old engine, so the start messages of the module still sit in the ATI answer.
describe('simcom-sim7000 fixture', () => {
  const sim = rawSim7000 as unknown as ScanReport;
  const simField = (id: string, key: string): string | undefined => {
    const item = sim.items.find(i => i.id === id);
    const f = item?.response && item.parser ? parseResponse(item.parser, item.response) : null;
    return f?.find(x => x.key === key)?.value;
  };

  test('the profile matches on the model and the summary ignores the start messages', () => {
    const s = buildSummary(sim);
    expect(s.model).toBe('SIMCOM_SIM7000E');
    expect(s.registration).toBe('registered, home');
    expect(simField('ati', 'model')).toBeUndefined();
  });

  test('dashboard from +CPSI, PSM and eDRX', () => {
    const d = buildDashboard({ ...sim, profile: PROFILES.find(p => p.id === 'simcom-sim7000') });
    const sig = (m: string) => d.signal.values.find(v => v.metric === m);
    expect([sig('rsrp')?.value, sig('rsrq')?.value, sig('sinr')?.value, sig('rssi')?.value]).toEqual([-108, -12, 12, -80]);
    expect(sig('rsrp')?.source).toBe('sim_cpsi');
    expect(d.bands.items).toEqual([{ band: 20, active: true }]);
    expect(d.chips.find(c => c.key === 'technology')?.value).toBe('LTE CAT-M1');
    expect(d.identity.verified).toBe(true);
    const rows = Object.fromEntries((d.device.details ?? []).map(r => [r.key, r.value]));
    expect(rows).toMatchObject({ mode_preference: 'LTE only', lte_mode: 'CAT-M' });
    expect(d.data.find(c => c.cid === 1)?.apn).toBe('m2m.demo');
  });

  // The capture predates the automatic +CPSMS? and +CEDRXS?; its deep scan holds the real answers.
  test('the real PSM and eDRX answers read as expected', () => {
    const deep = (command: string) => sim.items.find(i => i.command === command)!.response!;
    const fields = (parser: string, command: string) =>
      Object.fromEntries((parseResponse(parser, deep(command)) ?? []).map(f => [f.key, f.value]));
    expect(fields('cpsms', 'AT+CPSMS?')).toEqual({ psm: 'off' });
    expect(fields('cedrxs', 'AT+CEDRXS?')).toEqual({ edrx_ltem: '20.48 s' });
  });

  test('every answered parser item yields fields, except legitimately empty ones', () => {
    // This firmware names the band modes without listing bands.
    const empty = new Set(['clcc-test', 'sim-cbandcfg']);
    for (const item of sim.items) {
      if (!item.parser || !item.response || item.response.status !== 'ok' || empty.has(item.id)) continue;
      expect(parseResponse(item.parser, item.response), item.id).not.toBeNull();
    }
  });

  test('the redacted export contains no identifier and no cell', () => {
    const out = toJson(redactReport(sim)) + toMarkdown(redactReport(sim));
    for (const v of [FAKE.imei, FAKE.imsi, '98000000000000000091', '+10000000000', '10.0.0.2', '0xFACE', '12345678']) expect(out, v).not.toContain(v);
    expect(out).toContain('1529B02SIM7000E');
  });
});

// A real RM520N-GL scan (RM520NGLAAR03A01M4G, 2026-12-09) on 5G SA, data path on Ethernet, with every
// identifier, the operator, the cell and the voicemail number replaced. AT+CLIP? is not in it: the profile
// leaves it out because it drops the serving cell.
describe('quectel-rm520n fixture', () => {
  const rm = rawRm520n as unknown as ScanReport;
  const rmField = (id: string, key: string): string | undefined => {
    const item = rm.items.find(i => i.id === id);
    const f = item?.response && item.parser ? parseResponse(item.parser, item.response) : null;
    return f?.find(x => x.key === key)?.value;
  };

  test('summary', () => {
    const s = buildSummary(rm);
    expect(s.model).toBe('RM520N-GL');
    expect(s.firmware).toBe('RM520NGLAAR03A01M4G');
    expect(s.registration).toBe('registered, home');
    expect(s.operator).toBe('Demo Mobile');
    expect(s.rat).toBe('TDD NR5G');
  });

  test('dashboard: 5G SA, the serving cell signal and two carriers', () => {
    const d = buildDashboard({ ...rm, profile: PROFILES.find(p => p.id === 'quectel-rm520n') });
    expect(d.identity.profileId).toBe('quectel-rm520n');
    expect(d.identity.verified).toBe(true);
    expect(d.generation).toMatchObject({ label: '5G', detail: 'SA' });
    const sig = (m: string) => d.signal.values.find(v => v.metric === m);
    expect([sig('rsrp')?.value, sig('rsrq')?.value, sig('sinr')?.value]).toEqual([-87, -10, 32]);
    expect(d.carriers.map(c => [c.role, c.band, c.bandwidthMhz])).toEqual([['primary', 'n78', 100], ['secondary', 'n8', 15]]);
    expect(d.carriers[0].rsrp).toBe(-87);
    expect(d.bands.nr?.find(b => b.active)?.band).toBe(78);
    expect(d.sim.pinLeft).toBe(3);
    expect(d.device.temperature).toBe(55);
  });

  test('field level values', () => {
    // Four receive paths; the 5G headline signal comes from QENG.
    expect(rmField('qrsrp', 'nr5g_rx0_rsrp_dbm')).toBe('-87');
    expect(rmField('qrsrp', 'nr5g_rx2_rsrp_dbm')).toBe('-91');
    expect(rmField('qsinr', 'nr5g_rx1_sinr_db')).toBe('29');
    expect(rmField('qendc', 'endc_offered')).toBe('no');
    expect(rmField('qcfg-usbnet', 'usbnet')).toBe('0');
    expect(rm.items.some(i => i.command === 'AT+CLIP?')).toBe(false);
  });

  test('every answered parser item yields fields, except legitimately empty ones', () => {
    const empty = new Set(['qeng-neighbour', 'clcc-test']);
    for (const item of rm.items) {
      if (!item.parser || !item.response || item.response.status !== 'ok' || empty.has(item.id)) continue;
      expect(parseResponse(item.parser, item.response), item.id).not.toBeNull();
    }
  });

  test('the redacted export contains no identifier and no cell', () => {
    const out = toJson(redactReport(rm)) + toMarkdown(redactReport(rm));
    for (const v of [FAKE.imei, FAKE.imsi, FAKE.iccid, '98000000000000000091', '+10000000000', '+10000000001', '10.0.0.2', '00ABCDEF0']) expect(out, v).not.toContain(v);
    expect(out).toContain('RM520NGLAAR03A01M4G');
  });
});

// A real EC25-EUX read (EC25EUXGAR08A07M1G) on 4G, with caller ID asked last as the scan now does.
// IMEI, IMSI, ICCID, operator, PLMN, cell id, TAC, PCI, address and SMSC are fake.
describe('quectel-ec25 fixture', () => {
  const ec = rawEc25 as unknown as ScanReport;
  const profile = PROFILES.find(p => p.id === 'quectel-ec25');

  test('summary', () => {
    const s = buildSummary(ec);
    expect(s.model).toBe('EC25');
    expect(s.firmware).toBe('EC25EUXGAR08A07M1G');
    expect(s.simState).toBe('READY');
    expect(s.registration).toBe('registered, home');
    expect(s.operator).toBe('Demo Mobile');
    expect(s.rat).toBe('FDD LTE');
  });

  test('dashboard: 4G, the serving cell signal, band 7 although QNWINFO says band 3', () => {
    const d = buildDashboard({ ...ec, profile });
    expect(d.identity.profileId).toBe('quectel-ec25');
    expect(d.identity.verified).toBe(true);
    expect(d.generation).toMatchObject({ label: '4G' });
    const sig = (m: string) => d.signal.values.find(v => v.metric === m);
    expect([sig('rsrp')?.value, sig('rsrq')?.value, sig('sinr')?.value]).toEqual([-94, -6, 18]);
    expect(d.bands.items.filter(b => b.active).map(b => b.band)).toEqual([7]);
    expect(d.cell.find(r => r.key === 'earfcn')?.value).toBe('3300');
    expect(d.neighbours.length).toBeGreaterThan(0);
    expect(d.sim.pinLeft).toBe(3);
  });

  test('every answered parser item yields fields, except legitimately empty ones', () => {
    for (const item of ec.items) {
      if (!item.parser || !item.response || item.response.status !== 'ok' || item.id === 'clcc-test') continue;
      expect(parseResponse(item.parser, item.response), item.id).not.toBeNull();
    }
  });

  test('the redacted export contains no identifier and no cell', () => {
    const out = toJson(redactReport(ec)) + toMarkdown(redactReport(ec));
    for (const v of [FAKE.imei, FAKE.imsi, FAKE.iccid, '98000000000000000091', '+10000000000', '10.0.0.2', '0ABCDE']) expect(out, v).not.toContain(v);
    expect(out).toContain('EC25EUXGAR08A07M1G');
  });
});

test('profile verification status', () => {
  const verified = ['quectel-ec200a', 'simcom-sim7000', 'quectel-rm520n', 'quectel-ec25'];
  for (const id of verified) expect(PROFILES.find(p => p.id === id)?.verified, id).toBe(true);
  for (const p of PROFILES.filter(p => !verified.includes(p.id))) expect(p.verified, p.id).toBe(false);
});

// Public repository: every capture in this folder may hold only obviously fake values.
const ALLOWED_DIGIT_RUNS = new Set([FAKE.imei, FAKE.imsi, FAKE.iccid, '98000000000000000091']);
const ALLOWED_QUOTED = new Set(['Demo Mobile', '00101', 'FDD LTE', 'LTE BAND 3', 'LTE BAND 7', 'TDD NR5G', 'NR5G BAND 78']);
const captures = import.meta.glob('./*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

describe.each(Object.entries(captures))('fixture contains no secrets: %s', (_name, text) => {
  test('digit runs', () => {
    for (const m of text.match(/\d{14,20}/g) ?? []) expect(ALLOWED_DIGIT_RUNS.has(m), m).toBe(true);
  });
  test('IPv4 addresses', () => {
    for (const m of text.match(/\d+(?:\.\d+)+/g) ?? []) {
      const parts = m.split('.');
      // A part with a leading zero is a version ("01.001.01.001" after an EC25 firmware), not an address.
      if (parts.length === 4 && parts.every(p => p.length <= 3 && Number(p) <= 255 && !/^0\d/.test(p))) {
        expect(/^10\.0\.0\.\d{1,3}$/.test(m) || m === '0.0.0.0', m).toBe(true);
      } else if (parts.length > 4) {
        expect(parts.every(p => Number(p) === 0), m).toBe(true);
      }
    }
  });
  test('IPv6 addresses', () => {
    // Band lists such as "1:3:7:78" are colon-separated too.
    for (const m of text.replace(/band\\",[\d:]+/g, '').match(/[0-9A-Fa-f]{0,4}(?::[0-9A-Fa-f]{0,4}){2,}/g) ?? []) {
      expect(/^\d\d:\d\d:\d\d$/.test(m) || /^[0:]+$/.test(m), m).toBe(true);
    }
  });
  test('operator names and PLMN strings', () => {
    const cap = JSON.parse(text) as ScanReport;
    for (const item of cap.items) {
      if (!['cops', 'qspn', 'qnwinfo'].includes(item.parser ?? '')) continue;
      for (const l of item.response?.lines ?? [])
        for (const q of l.match(/"[^"]*"/g) ?? []) expect(ALLOWED_QUOTED.has(q.slice(1, -1)), q).toBe(true);
    }
  });
});
