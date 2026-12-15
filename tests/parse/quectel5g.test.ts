import { describe, expect, test } from 'vitest';
import { mount } from '@vue/test-utils';
import Overview from '../../src/ui/Overview.vue';
import { parseResponse } from '../../src/parse';
import type { Field } from '../../src/parse';
import { buildDashboard, generationOf } from '../../src/ui/dashboard';
import type { ScanItem, ScanReport } from '../../src/scan/scanner';

// Layouts as an RM520N-GL (firmware RM520NGLAAR03A01M4G) answered on 2026-12-09. Cell id, PCI and TAC are fake.
const SA = '+QENG: "servingcell","NOCONN","NR5G-SA","TDD",001,01,0ABCDE123,101,FACE,647424,78,12,-103,-13,1,1,24';
const NSA = [
  '+QENG: "servingcell","CONNECT"',
  '+QENG: "LTE","FDD",001,01,1A2B3C,321,1300,3,5,5,ABCD,-85,-9,-60,16,9,-32768,20',
  '+QENG: "NR5G-NSA",001,01,202,-95,12,-11,627264,78,12,1',
];

const parse = (parser: string, lines: string[]): Record<string, string> =>
  Object.fromEntries((parseResponse(parser, { command: 'AT+X', status: 'ok', lines, durationMs: 1 }) ?? []).map((f: Field) => [f.key, f.value]));

describe('5G answers of Quectel modules', () => {
  test('serving cell under 5G SA', () => {
    expect(parse('qeng_serving', [SA])).toEqual({
      state: 'NOCONN', rat: 'NR5G-SA', duplex: 'TDD', mcc: '001', mnc: '01', cell_id: '0ABCDE123', pci: '101', tac: 'FACE',
      arfcn: '647424', band: '78', dl_bandwidth_mhz: '100', rsrp_dbm: '-103', rsrq_db: '-13', sinr_db: '1', scs_khz: '30',
    });
  });

  test('the cell id, PCI and TAC of an SA cell count as location', () => {
    const f = parseResponse('qeng_serving', { command: 'AT+X', status: 'ok', lines: [SA], durationMs: 1 })!;
    expect(f.filter((x) => x.sensitive === 'location').map((x) => x.key)).toEqual(['cell_id', 'pci', 'tac']);
  });

  test('serving cell under NSA: the LTE anchor as usual, the NR leg with an nr_ prefix', () => {
    const f = parse('qeng_serving', NSA);
    expect(f).toMatchObject({ state: 'CONNECT', rat: 'NR5G-NSA', earfcn: '1300', band: '3', rsrp_dbm: '-85', sinr_db: '16' });
    expect(f).toMatchObject({ nr_pci: '202', nr_rsrp_dbm: '-95', nr_sinr_db: '12', nr_rsrq_db: '-11', nr_arfcn: '627264', nr_band: '78', nr_dl_bandwidth_mhz: '100' });
  });

  test('a line of another layout before "servingcell" is not read as a cell', () => {
    expect(parse('qeng_serving', ['+QENG: "LTE","FDD",001,01,1A2B3C,321,1300,3,5,5,ABCD,-85,-9,-60,16'])).toEqual({});
  });

  test('QCSQ under 5G: RSRP and RSRQ, SINR is left to the serving cell', () => {
    expect(parse('qcsq', ['+QCSQ: "NR5G",-103,1,-13'])).toEqual({ sysmode: 'NR5G', rsrp_dbm: '-103', rsrq_db: '-13' });
  });

  test('while the module searches for a cell, QCSQ and the serving cell carry no values', () => {
    // An RM520N-GL scanned on 2026-12-09 while it searched: every QCSQ value was -32768.
    expect(parse('qcsq', ['+QCSQ: "NR5G",-32768,-32768,-32768'])).toEqual({ sysmode: 'NR5G' });
    expect(parse('qeng_serving', ['+QENG: "servingcell","SEARCH"'])).toEqual({ state: 'SEARCH' });
  });

  test('a QCSQ without a real measurement gives no signal values', () => {
    // An EC25 scanned on 2026-12-15 while it searched: RSSI 125 and RSCP 0 are not measurements.
    expect(parse('qcsq', ['+QCSQ: "WCDMA",125,0,0'])).toEqual({ sysmode: 'WCDMA' });
    // A real WCDMA reading keeps its values.
    expect(parse('qcsq', ['+QCSQ: "WCDMA",-69,-75,-6'])).toEqual({ sysmode: 'WCDMA', rssi_dbm: '-69', rscp_dbm: '-75', ecio_db: '-6' });
  });

  test('a secondary carrier in its longer layout', () => {
    expect(parse('qcainfo', ['+QCAINFO: "PCC",647424,12,"NR5G BAND 78",101', '+QCAINFO: "SCC",188450,2,"NR5G BAND 8",102,95,0,-,-']))
      .toEqual({
        ca1_role: 'PCC', ca1_band: 'NR5G BAND 78', ca1_channel: '647424', ca1_bandwidth_mhz: '100',
        ca2_role: 'SCC', ca2_band: 'NR5G BAND 8', ca2_channel: '188450', ca2_bandwidth_mhz: '15',
      });
  });

  test('per receive path: the paths that measure nothing are left out', () => {
    expect(parse('qantenna', ['+QRSRP: -117,-95,-32768,-32768,NR5G'])).toEqual({ nr5g_rx0_rsrp_dbm: '-117', nr5g_rx1_rsrp_dbm: '-95' });
    expect(parse('qantenna', ['+QSINR: -6,6,-32768,-32768,NR5G'])).toEqual({ nr5g_rx0_sinr_db: '-6', nr5g_rx1_sinr_db: '6' });
    const labels = parseResponse('qantenna', { command: 'AT+QRSRQ', status: 'ok', lines: ['+QRSRQ: -17,-11,-32768,-32768,NR5G'], durationMs: 1 })!.map((f) => f.label);
    expect(labels).toEqual(['NR5G PRX RSRQ (dB)', 'NR5G DRX RSRQ (dB)']);
  });

  test('per receive path under NSA: one line per technology', () => {
    expect(Object.keys(parse('qantenna', ['+QRSRP: -90,-92,-96,-99,LTE', '+QRSRP: -95,-97,-32768,-32768,NR5G']))).toEqual([
      'lte_rx0_rsrp_dbm', 'lte_rx1_rsrp_dbm', 'lte_rx2_rsrp_dbm', 'lte_rx3_rsrp_dbm', 'nr5g_rx0_rsrp_dbm', 'nr5g_rx1_rsrp_dbm',
    ]);
  });

  test('carriers in use', () => {
    expect(parse('qcainfo', ['+QCAINFO: "PCC",647424,12,"NR5G BAND 78",101', '+QCAINFO: "SCC",1300,3,"LTE BAND 3",1,321,-90,-10,-60,12']))
      .toEqual({
        ca1_role: 'PCC', ca1_band: 'NR5G BAND 78', ca1_channel: '647424', ca1_bandwidth_mhz: '100',
        ca2_role: 'SCC', ca2_band: 'LTE BAND 3', ca2_channel: '1300', ca2_bandwidth_mhz: '10', ca2_rsrp_dbm: '-90', ca2_rsrq_db: '-10', ca2_sinr_db: '12',
      });
  });

  test('an LTE carrier gives its width in resource blocks and its own signal', () => {
    expect(parse('qcainfo', ['+QCAINFO: "PCC",3300,100,"LTE BAND 7",1,321,-87,-8,-58,14'])).toEqual({
      ca1_role: 'PCC', ca1_band: 'LTE BAND 7', ca1_channel: '3300', ca1_bandwidth_mhz: '20', ca1_rsrp_dbm: '-87', ca1_rsrq_db: '-8', ca1_sinr_db: '14',
    });
  });

  test('EN-DC: whether the LTE cell offers 5G NSA, and whether this SIM may use it', () => {
    expect(parse('qendc', ['+QENDC: 1,1,0,1,0'])).toEqual({ endc_offered: 'yes', endc_icon: 'yes', endc_restricted: 'no' });
    expect(parse('qendc', ['+QENDC: 1,0,1,1'])).toEqual({ endc_offered: 'yes', endc_icon: 'no', endc_restricted: 'yes' });
    expect(parse('qendc', ['ERROR'])).toEqual({});
  });

  test('band settings by name, the band lists also as comma lists', () => {
    expect(parse('qnwprefcfg', ['+QNWPREFCFG: "nr5g_band",1:3:28:78'])).toEqual({ nr5g_band: '1:3:28:78', nr5g_bands: '1,3,28,78' });
    expect(parse('qnwprefcfg', ['+QNWPREFCFG: "mode_pref",AUTO'])).toEqual({ mode_pref: 'AUTO' });
  });

  test('a named temperature sensor that is not there (-273) is left out', () => {
    expect(parse('qtemp', ['+QTEMP:"modem-mmw0","-273"', '+QTEMP:"cpuss-0-usr","33"'])).toEqual({ cpuss_0_usr: '33' });
  });
});

function item(id: string, parser: string, lines: string[]): ScanItem {
  return { id, command: 'AT+X', category: 'other', state: 'done', parser, response: { command: 'AT+X', status: 'ok', lines, durationMs: 1 } };
}
const report = (items: ScanItem[]): ScanReport => ({ startedAt: 't', items, commandList: [] });

describe('Overview of a 5G SA connection', () => {
  const sa = () => buildDashboard(report([
    item('qnwinfo', 'qnwinfo', ['+QNWINFO: "TDD NR5G","00101","NR5G BAND 78",647424']),
    item('qeng-serving', 'qeng_serving', [SA]),
    item('qcsq', 'qcsq', ['+QCSQ: "NR5G",-103,1,-13']),
    item('qrsrp', 'qantenna', ['+QRSRP: -117,-95,-32768,-32768,NR5G']),
    item('qrsrq', 'qantenna', ['+QRSRQ: -17,-11,-32768,-32768,NR5G']),
    item('qsinr', 'qantenna', ['+QSINR: -6,6,-32768,-32768,NR5G']),
    item('qcainfo', 'qcainfo', ['+QCAINFO: "PCC",647424,12,"NR5G BAND 78",101']),
    item('qpref-lte-band', 'qnwprefcfg', ['+QNWPREFCFG: "lte_band",1:3:7:20']),
    item('qpref-nr5g-band', 'qnwprefcfg', ['+QNWPREFCFG: "nr5g_band",1:3:28:78']),
  ]));

  test('the 5G bands, with the one in use marked, and no LTE band marked', () => {
    const d = sa();
    expect(d.bands.nr).toEqual([{ band: 1, active: false }, { band: 3, active: false }, { band: 28, active: false }, { band: 78, active: true }]);
    expect(d.bands.items.map((b) => b.band)).toEqual([1, 3, 7, 20]);
    expect(d.bands.items.some((b) => b.active)).toBe(false);
    expect(d.bands.otherActive).toBeUndefined();
  });

  test('the channel is an NR-ARFCN, not an EARFCN, and bandwidth and carriers are shown', () => {
    const rows = Object.fromEntries(sa().cell.map((r) => [r.key, r.value]));
    expect(rows.earfcn).toBeUndefined();
    expect(rows).toMatchObject({ arfcn: '647424', dl_bandwidth: '100 MHz', duplex: 'TDD' });
    expect(rows.endc).toBeUndefined();
  });

  test('the 5G primary carrier takes the serving cell signal, since it reports none of its own', () => {
    expect(sa().carriers).toEqual([
      { role: 'primary', tech: '5G', band: 'n78', bandwidthMhz: 100, channel: 647424, rsrp: -103, rsrq: -13, sinr: 1, rating: 'poor', word: 'Poor' },
    ]);
  });

  test('signal from the serving cell', () => {
    const values = Object.fromEntries(sa().signal.values.map((v) => [v.metric, v.value]));
    expect(values).toEqual({ rsrp: -103, rsrq: -13, sinr: 1 });
  });

  test('every receive path, the silent ones too', () => {
    expect(sa().antennas).toEqual([{
      tech: 'NR5G',
      ports: [
        { port: 0, name: 'PRX', rsrp: -117, rsrq: -17, sinr: -6, rating: 'poor', word: expect.any(String) },
        { port: 1, name: 'DRX', rsrp: -95, rsrq: -11, sinr: 6, rating: 'fair', word: expect.any(String) },
        { port: 2, name: 'RX2' },
        { port: 3, name: 'RX3' },
      ],
    }]);
  });

  test('a 5G band without the band list stays a plain "active" chip', () => {
    const d = buildDashboard(report([item('qnwinfo', 'qnwinfo', ['+QNWINFO: "TDD NR5G","00101","NR5G BAND 78",647424'])]));
    expect(d.bands.nr).toBeUndefined();
    expect(d.bands.otherActive).toBe('NR5G BAND 78');
  });

  test('no per-path panel without per-path answers', () => {
    expect(buildDashboard(report([item('qeng-serving', 'qeng_serving', [SA])])).antennas).toEqual([]);
  });
});

describe('the Overview page of a 5G module', () => {
  test('shows the 5G bands and every receive path, a silent one as "no reading"', () => {
    const dashboard = buildDashboard(report([
      item('qnwinfo', 'qnwinfo', ['+QNWINFO: "TDD NR5G","00101","NR5G BAND 78",647424']),
      item('qpref-nr5g-band', 'qnwprefcfg', ['+QNWPREFCFG: "nr5g_band",1:3:28:78']),
      item('qrsrp', 'qantenna', ['+QRSRP: -117,-95,-32768,-32768,NR5G']),
      item('qsinr', 'qantenna', ['+QSINR: -6,6,-32768,-32768,NR5G']),
    ]));
    const w = mount(Overview, { props: { dashboard, scanning: false, liveEnabled: false, livePaused: false, liveSamples: [], liveAvailable: false } });
    const bands = w.find('[aria-label="Bands"]').text();
    expect(bands).toContain('5G bands');
    expect(bands).toMatch(/n78\s*active/);
    const paths = w.find('[aria-label="Receive paths"]');
    // The panel's own minus sign, the parts laid out by the grid without spaces between them.
    expect(paths.findAll('li').map((li) => li.text())).toEqual([
      'PRX\u2212117dBmPoorSINR \u22126 dB',
      'DRX\u221295dBmFairSINR 6 dB',
      'RX2no reading',
      'RX3no reading',
    ]);
  });
});

describe('network type, as a phone shows it', () => {
  test.each([
    ['NR5G-SA', '5G', 'SA'], ['NR5G-NSA', '5G', 'NSA'], ['TDD NR5G', '5G', undefined],
    ['NR connected to 5GCN', '5G', 'SA'], ['E-UTRA-NR dual connectivity', '5G', 'NSA'], ['NG-RAN', '5G', undefined],
    ['E-UTRA connected to 5GCN', '4G', undefined], ['FDD LTE', '4G', undefined], ['E-UTRAN', '4G', undefined], ['4G', '4G', undefined],
    ['LTE CAT-M1', 'LTE-M', undefined], ['CAT-NB1', 'NB-IoT', undefined], ['E-UTRAN NB-IoT', 'NB-IoT', undefined],
    ['WCDMA', '3G', undefined], ['UTRAN HSPA', '3G', undefined], ['GSM', '2G', undefined], ['EC-GSM-IoT', '2G', undefined],
  ])('%s is %s %s', (text, label, detail) => {
    expect(generationOf(text)).toEqual(detail ? { label, detail } : { label });
  });
  test('an unknown text or none gives no type', () => {
    expect(generationOf('No Service')).toBeUndefined();
    expect(generationOf(undefined)).toBeUndefined();
  });

  const qnwinfo = item('qnwinfo', 'qnwinfo', ['+QNWINFO: "TDD NR5G","00101","NR5G BAND 78",647424']);
  test('the serving cell gives SA, which QNWINFO alone does not', () => {
    expect(buildDashboard(report([qnwinfo, item('qeng-serving', 'qeng_serving', [SA])])).generation).toEqual({ label: '5G', detail: 'SA', from: 'NR5G-SA' });
    expect(buildDashboard(report([qnwinfo])).generation).toEqual({ label: '5G', from: 'TDD NR5G' });
  });
  test('no type with the radio off or off the network', () => {
    expect(buildDashboard(report([qnwinfo, item('cfun', 'cfun', ['+CFUN: 4'])])).generation).toBeUndefined();
    expect(buildDashboard(report([qnwinfo, item('cereg', 'creg', ['+CEREG: 0,0'])])).generation).toBeUndefined();
  });
  test('the badge on the page says 5G and SA', () => {
    const dashboard = buildDashboard(report([qnwinfo, item('qeng-serving', 'qeng_serving', [SA])]));
    const w = mount(Overview, { props: { dashboard, scanning: false, liveEnabled: false, livePaused: false, liveSamples: [], liveAvailable: false } });
    const badge = w.find('[aria-label="Network: 5G, standalone"]');
    expect(badge.exists()).toBe(true);
    expect(badge.text()).toBe('5GSA');
  });
});

describe('4G where the cell offers 5G NSA', () => {
  const lte = (endc: string, ca: string[] = ['+QCAINFO: "PCC",3300,100,"LTE BAND 7",1,321,-87,-8,-58,14']) => buildDashboard(report([
    item('qnwinfo', 'qnwinfo', ['+QNWINFO: "FDD LTE","00101","LTE BAND 7",3300']),
    item('qeng-serving', 'qeng_serving', ['+QENG: "servingcell","NOCONN","LTE","FDD",001,01,1A2B3C,321,3300,7,5,5,ABCD,-87,-8,-58,14,0,-,45']),
    item('qcainfo', 'qcainfo', ca),
    item('qendc', 'qendc', [endc]),
  ]));
  const row = (d: ReturnType<typeof lte>) => d.cell.find((r) => r.key === 'endc')?.value;

  test('the badge says 4G, and that 5G joins while data flows', () => {
    const d = lte('+QENDC: 1,1,0,1,0');
    expect(d.generation).toMatchObject({ label: '4G', offers: 'nsa' });
    expect(row(d)).toBe('Offered, added while data flows');
  });

  test('offered but restricted for this SIM', () => {
    const d = lte('+QENDC: 1,1,1,1,0');
    expect(d.generation?.offers).toBe('restricted');
    expect(row(d)).toBe('Offered, but not for this SIM');
  });

  test('not offered: plain 4G', () => {
    const d = lte('+QENDC: 0,0,0,1,0');
    expect(d.generation?.offers).toBeUndefined();
    expect(row(d)).toBe('Not offered by this cell');
  });

  test('LTE and 5G carriers together, each with its band and width', () => {
    const d = lte('+QENDC: 1,1,0,1,0', ['+QCAINFO: "PCC",3300,100,"LTE BAND 7",1,321,-87,-8,-58,14', '+QCAINFO: "SCC",188450,2,"NR5G BAND 8",1,95,0,-,-']);
    expect(d.carriers.map((c) => [c.role, c.tech, c.band, c.bandwidthMhz, c.rsrp])).toEqual([
      ['primary', '4G', 'B7', 20, -87],
      ['secondary', '5G', 'n8', 15, undefined],
    ]);
  });

  test('the badge and the carrier strip on the page', () => {
    const d = lte('+QENDC: 1,1,0,1,0', ['+QCAINFO: "PCC",3300,100,"LTE BAND 7",1,321,-87,-8,-58,14', '+QCAINFO: "SCC",188450,2,"NR5G BAND 8",1,95,0,-,-']);
    const w = mount(Overview, { props: { dashboard: d, scanning: false, liveEnabled: false, livePaused: false, liveSamples: [], liveAvailable: false } });
    expect(w.find('[role="img"][aria-label^="Network: 4G"]').attributes('aria-label')).toBe('Network: 4G, the cell adds 5G NSA while data flows');
    expect(w.find('.offer').text()).toBe('5G on data');
    const panel = w.find('section[aria-label="Carriers"]');
    expect(panel.find('.summary').text()).toBe('2 carriers at once, 35 MHz together');
    expect(panel.findAll('.segment').map((s) => s.text())).toEqual(['B7', 'n8']);
  });
});
