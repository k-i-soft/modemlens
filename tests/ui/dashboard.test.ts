import { describe, expect, test } from 'vitest';
import { buildDashboard, MASK, METRICS, rate, signalBars } from '../../src/ui/dashboard';
import type { Metric, Rating } from '../../src/ui/dashboard';
import type { ScanItem, ScanReport } from '../../src/scan/scanner';
import { PROFILES } from '../../src/profiles';
import { actionById } from '../../src/actions/ec200a';

function item(parser: string, lines: string[], command = 'AT+X', id: string = parser): ScanItem {
  return {
    id, command, category: 'other', state: 'done', parser,
    response: { command, status: 'ok', lines, durationMs: 1 },
  };
}
function failed(parser: string, command = 'AT+X'): ScanItem {
  return {
    id: parser, command, category: 'other', state: 'unsupported', parser,
    response: { command, status: 'error', lines: [], durationMs: 1 },
  };
}
const report = (items: ScanItem[], extra: Partial<ScanReport> = {}): ScanReport => ({ startedAt: 't', items, commandList: [], ...extra });

const SERVING = '+QENG: "servingcell","NOCONN","LTE","FDD",001,01,1A2B3C,321,1300,3,5,5,ABCD,-85,-9,-60,16,20,5';
const serving = () => item('qeng_serving', [SERVING], 'AT+QENG="servingcell"', 'qeng-serving');

describe('ratings', () => {
  const cases: Array<[Metric, number, Rating, number, Rating]> = [
    // value on the boundary, its rating, the next value below, its rating
    ['rsrp', -80, 'excellent', -80.5, 'good'],
    ['rsrp', -90, 'good', -90.5, 'fair'],
    ['rsrp', -100, 'fair', -100.5, 'poor'],
    ['rsrq', -10, 'excellent', -10.5, 'good'],
    ['rsrq', -15, 'good', -15.5, 'fair'],
    ['rsrq', -20, 'fair', -20.5, 'poor'],
    ['sinr', 20, 'excellent', 19.5, 'good'],
    ['sinr', 13, 'good', 12.5, 'fair'],
    ['sinr', 0, 'fair', -0.5, 'poor'],
    ['rssi', -65, 'excellent', -65.5, 'good'],
    ['rssi', -75, 'good', -75.5, 'fair'],
    ['rssi', -85, 'fair', -85.5, 'poor'],
  ];
  test.each(cases)('%s %d is %s, %d is %s', (metric, on, onRating, below, belowRating) => {
    expect(rate(metric, on)).toBe(onRating);
    expect(rate(metric, below)).toBe(belowRating);
  });

  test('the thresholds are exported as data', () => {
    expect(METRICS.rsrp).toMatchObject({ excellent: -80, good: -90, fair: -100, unit: 'dBm' });
    expect(METRICS.sinr).toMatchObject({ excellent: 20, good: 13, fair: 0, unit: 'dB' });
  });

  test.each([
    ['rsrp', -80, 5], ['rsrp', -80.5, 4], ['rsrp', -90, 4], ['rsrp', -100, 3], ['rsrp', -110, 2], ['rsrp', -120, 1], ['rsrp', -120.5, 0],
    ['rssi', -65, 5], ['rssi', -75, 4], ['rssi', -85, 3], ['rssi', -95, 2], ['rssi', -105, 1], ['rssi', -106, 0],
  ] as const)('%s %d gives %d bars', (metric, value, bars) => {
    expect(signalBars(metric, value)).toBe(bars);
  });
});

describe('signal', () => {
  const qcsq = () => item('qcsq', ['+QCSQ: "LTE",-61,-95,150,-12'], 'AT+QCSQ');
  const cesq = () => item('cesq', ['+CESQ: 99,99,255,255,20,50'], 'AT+CESQ');
  const csq = () => item('csq', ['+CSQ: 21,99'], 'AT+CSQ');
  const value = (d: ReturnType<typeof buildDashboard>, m: Metric) => d.signal.values.find((v) => v.metric === m);

  test('prefers the serving cell, then QCSQ, CESQ and CSQ', () => {
    const all = buildDashboard(report([csq(), cesq(), qcsq(), serving()]));
    expect(value(all, 'rsrp')).toMatchObject({ value: -85, rating: 'good', unit: 'dBm', source: 'qeng_serving' });
    expect(value(all, 'sinr')).toMatchObject({ value: 16, rating: 'good', unit: 'dB' });
    expect(value(buildDashboard(report([csq(), cesq(), qcsq()])), 'rsrp')).toMatchObject({ value: -95, source: 'qcsq' });
    expect(value(buildDashboard(report([csq(), cesq()])), 'rsrp')).toMatchObject({ value: -91, source: 'cesq' });
    expect(value(buildDashboard(report([csq()])), 'rssi')).toMatchObject({ value: -71, source: 'csq' });
  });

  test('bars come from RSRP, and from RSSI when RSRP is absent', () => {
    expect(buildDashboard(report([serving()])).signal).toMatchObject({ bars: 4, rating: 'good', word: 'Good', basis: 'rsrp' });
    expect(buildDashboard(report([csq()])).signal).toMatchObject({ bars: 4, rating: 'good', basis: 'rssi' });
  });

  test('"unknown" readings count as absent', () => {
    const d = buildDashboard(report([item('cesq', ['+CESQ: 99,99,255,255,255,255'], 'AT+CESQ'), item('csq', ['+CSQ: 99,99'], 'AT+CSQ')]));
    expect(d.signal.values).toEqual([]);
    expect(d.signal.bars).toBeUndefined();
    expect(d.signal.word).toBeUndefined();
  });

  test('a placeholder for "no measurement" counts as absent', () => {
    const d = buildDashboard(report([item('qeng_serving', ['+QENG: "servingcell","SEARCH","LTE","FDD",001,01,1,2,1300,3,5,5,AB,-32768,-32768,-32768,-32768'])]));
    expect(d.signal.values).toEqual([]);
  });
});

describe('identity and status', () => {
  const profile = PROFILES[0];
  test('identity', () => {
    const d = buildDashboard(report([
      item('identity', ['Maker Co', 'XM100', 'Revision: FW1'], 'ATI', 'ati'),
      item('cgsn', ['123456789012345'], 'AT+CGSN', 'cgsn'),
    ], { usb: '2c7c:6005', profile }));
    expect(d.identity).toEqual({
      manufacturer: 'Maker Co', model: 'XM100', firmware: 'FW1', imei: '123456789012345',
      usb: '2c7c:6005', profileId: profile.id, profileLabel: profile.label, verified: profile.verified,
    });
  });

  test('chips and network status', () => {
    const d = buildDashboard(report([
      item('cpin', ['+CPIN: READY'], 'AT+CPIN?', 'cpin'),
      item('creg', ['+CEREG: 0,1'], 'AT+CEREG?', 'cereg'),
      item('cops', ['+COPS: 0,0,"Demo Mobile",7'], 'AT+COPS?', 'cops'),
      item('qnwinfo', ['+QNWINFO: "FDD LTE","00101","LTE BAND 3",1300'], 'AT+QNWINFO', 'qnwinfo'),
    ]));
    expect(d.chips).toEqual([
      { key: 'sim', label: 'SIM', value: 'Ready', tone: 'ok' },
      { key: 'registration', label: 'Registration', value: 'Registered, home', tone: 'ok' },
      { key: 'technology', label: 'Technology', value: 'FDD LTE', tone: 'neutral' },
      { key: 'operator', label: 'Operator', value: 'Demo Mobile', tone: 'neutral' },
    ]);
    expect(d.network).toEqual({ word: 'On the network', tone: 'ok' });
  });

  test.each([
    ['2', 'Searching for a network', 'warn'],
    ['3', 'Registration denied', 'bad'],
    ['0', 'Not on the network', 'bad'],
    ['4', 'Network state unknown', 'neutral'],
  ])('registration %s reads as %s', (stat, word, tone) => {
    expect(buildDashboard(report([item('creg', [`+CEREG: 0,${stat}`], 'AT+CEREG?', 'cereg')])).network).toEqual({ word, tone });
  });

  test('an unknown registration gives a neutral chip', () => {
    const d = buildDashboard(report([item('creg', ['+CEREG: 0,4'], 'AT+CEREG?', 'cereg')]));
    expect(d.chips).toEqual([{ key: 'registration', label: 'Registration', value: 'Unknown', tone: 'neutral' }]);
  });

  test('no SIM is a bad chip that says so', () => {
    const cpin: ScanItem = {
      id: 'cpin', command: 'AT+CPIN?', category: 'sim', state: 'unsupported', parser: 'cpin',
      response: { command: 'AT+CPIN?', status: 'cme_error', errorDetail: '10', lines: [], durationMs: 1 },
    };
    const d = buildDashboard(report([cpin]));
    expect(d.chips[0]).toMatchObject({ value: 'No SIM', tone: 'bad' });
    expect(d.sim.state).toBe('No SIM');
  });

  test.each(['+CREG: 0,11', '+CEREG: 0,11'])('%s reads as limited access, neutrally', (line) => {
    const id = line.startsWith('+CREG') ? 'creg' : 'cereg';
    const d = buildDashboard(report([item('creg', [line], 'AT+X', id)]));
    expect(d.network).toEqual({ word: 'Limited access (11)', tone: 'neutral' });
    expect(d.chips.find((c) => c.key === 'registration')).toMatchObject({ value: 'Limited access (11)', tone: 'neutral' });
  });

  test('a numeric COPS answer gives a name and a PLMN', () => {
    const d = buildDashboard(report([item('cops', ['+COPS: 0,2,"22802",7'], 'AT+COPS?', 'cops')]));
    expect(d.chips.find((c) => c.key === 'operator')!.value).toBe('Sunrise');
    expect(d.cell.find((r) => r.key === 'plmn')!.value).toBe('22802');
  });

  test('a SIM error is a bad chip, a locked SIM a warning', () => {
    const cpin = { ...failed('cpin', 'AT+CPIN?'), id: 'cpin' };
    expect(buildDashboard(report([cpin])).chips[0]).toMatchObject({ value: 'Unavailable', tone: 'bad' });
    expect(buildDashboard(report([item('cpin', ['+CPIN: SIM PIN'], 'AT+CPIN?', 'cpin')])).chips[0]).toMatchObject({ value: 'SIM PIN', tone: 'warn' });
  });
});

describe('bands', () => {
  const band = () => item('qcfg', ['+QCFG: "band",0x3,0x80800C5'], 'AT+QCFG="band"', 'qcfg-band');
  test('enabled bands with the active one from QNWINFO', () => {
    const d = buildDashboard(report([band(), item('qnwinfo', ['+QNWINFO: "FDD LTE","00101","LTE BAND 3",1300'], 'AT+QNWINFO', 'qnwinfo')]));
    expect(d.bands.items.map((b) => b.band)).toEqual([1, 3, 7, 8, 20, 28]);
    expect(d.bands.items.filter((b) => b.active).map((b) => b.band)).toEqual([3]);
  });
  test('the active band can come from the serving cell', () => {
    const d = buildDashboard(report([band(), serving()]));
    expect(d.bands.items.find((b) => b.active)?.band).toBe(3);
  });
  test('an active band missing from the mask still shows, in order', () => {
    const d = buildDashboard(report([item('qcfg', ['+QCFG: "band",0x3,0x5'], 'AT+QCFG="band"', 'qcfg-band'), serving()]));
    expect(d.bands.items).toEqual([{ band: 1, active: false }, { band: 3, active: true }]);
  });
  test('a band of another technology is not taken for an LTE band', () => {
    const d = buildDashboard(report([band(), item('qnwinfo', ['+QNWINFO: "WCDMA","00101","WCDMA 2100",10700'], 'AT+QNWINFO', 'qnwinfo')]));
    expect(d.bands.items.some((b) => b.active)).toBe(false);
    expect(d.bands.otherActive).toBe('WCDMA 2100');
  });
  test('nothing known', () => {
    expect(buildDashboard(report([])).bands).toEqual({ items: [] });
  });
});

describe('cell, neighbours and operators', () => {
  test('cell rows from the serving cell', () => {
    const d = buildDashboard(report([serving()]));
    expect(d.cell.map((r) => [r.key, r.value])).toEqual([
      ['plmn', '00101'], ['earfcn', '1300'], ['cell_id', '1A2B3C'], ['pci', '321'], ['tac', 'ABCD'], ['state', 'NOCONN'], ['duplex', 'FDD'],
    ]);
  });
  test('cell rows fall back to QNWINFO and CEREG', () => {
    const d = buildDashboard(report([
      item('qnwinfo', ['+QNWINFO: "FDD LTE","00102","LTE BAND 3",1400'], 'AT+QNWINFO', 'qnwinfo'),
      item('creg', ['+CEREG: 2,1,"BEEF","CAFE01",7'], 'AT+CEREG?', 'cereg'),
    ]));
    expect(d.cell.map((r) => [r.key, r.value])).toEqual([
      ['plmn', '00102'], ['earfcn', '1400'], ['cell_id', 'CAFE01'], ['tac', 'BEEF'],
    ]);
  });
  test('neighbours, strongest first and rated', () => {
    const d = buildDashboard(report([item('qeng_neighbour', [
      '+QENG: "neighbourcell intra","LTE",1300,10,-105,-12,0,0',
      '+QENG: "neighbourcell inter","LTE",6300,20,-78,-9,0,0',
    ], 'AT+QENG="neighbourcell"', 'qeng-neighbour')]));
    expect(d.neighbours).toEqual([
      { kind: 'inter', earfcn: '6300', pci: '20', rsrp: -78, rsrq: -9, rating: 'excellent', word: 'Excellent' },
      { kind: 'intra', earfcn: '1300', pci: '10', rsrp: -105, rsrq: -12, rating: 'poor', word: 'Poor' },
    ]);
  });
  test('operators after a network scan, the current one flagged', () => {
    const d = buildDashboard(report([item('cops_scan', ['+COPS: (2,"Demo Mobile","Demo","00101",7),(3,"Other (Net)","Oth","00102",0),,(0-4),(0-2)'], 'AT+COPS=?', 'cops-scan')]));
    expect(d.operators).toEqual([
      { name: 'Demo Mobile', plmn: '00101', technology: 'LTE', status: 'current', current: true },
      { name: 'Other (Net)', plmn: '00102', technology: 'GSM', status: 'forbidden', current: false },
    ]);
  });
  test('the newest network scan wins', () => {
    const old = item('cops_scan', ['+COPS: (1,"Old","O","00109",7),,(0-4),(0-2)'], 'AT+COPS=?', 'cops-scan');
    const fresh = item('cops_scan', ['+COPS: (1,"New","N","00108",7),,(0-4),(0-2)'], 'AT+COPS=?', 'cops-scan');
    expect(buildDashboard(report([old, fresh])).operators.map((o) => o.name)).toEqual(['New']);
  });
});

describe('sim, data and device', () => {
  test('sim', () => {
    const d = buildDashboard(report([
      item('cpin', ['+CPIN: READY'], 'AT+CPIN?', 'cpin'),
      item('clck', ['+CLCK: 0'], 'AT+CLCK="SC",2', 'clck-sc'),
      item('qpinc', ['+QPINC: "SC",2,10', '+QPINC: "P2",3,9'], 'AT+QPINC?', 'qpinc'),
      item('qccid', ['+QCCID: 98000000000000000099'], 'AT+QCCID', 'qccid'),
      item('cimi', ['001010123456789'], 'AT+CIMI', 'cimi'),
    ]));
    expect(d.sim).toEqual({ state: 'Ready', lock: 'disabled', pinLeft: 2, pukLeft: 10, iccid: '98000000000000000099', imsi: '001010123456789' });
  });

  test('contexts are joined by number, without empty addresses', () => {
    const d = buildDashboard(report([
      item('cgdcont', ['+CGDCONT: 1,"IP","demo.apn","10.0.0.2",0,0', '+CGDCONT: 8,"IPV4V6","ims","0.0.0.0",0,0'], 'AT+CGDCONT?', 'cgdcont'),
      item('cgact', ['+CGACT: 1,1', '+CGACT: 8,0'], 'AT+CGACT?', 'cgact'),
      item('cgpaddr', ['+CGPADDR: 1,"10.0.0.2","fd00::2"', '+CGPADDR: 8,"0.0.0.0"'], 'AT+CGPADDR', 'cgpaddr'),
    ]));
    expect(d.data).toEqual([
      { cid: 1, apn: 'demo.apn', type: 'IP', active: true, addresses: ['10.0.0.2', 'fd00::2'] },
      { cid: 8, apn: 'ims', type: 'IPV4V6', active: false, addresses: [] },
    ]);
  });

  test('device', () => {
    const d = buildDashboard(report([
      item('qtemp', ['+QTEMP: 37,41,255'], 'AT+QTEMP', 'qtemp'),
      item('qcfg', ['+QCFG: "usbnet",1'], 'AT+QCFG="usbnet"', 'qcfg-usbnet'),
      item('cfun', ['+CFUN: 1'], 'AT+CFUN?', 'cfun'),
      item('cclk', ['+CCLK: "26/01/01,12:00:00+04"'], 'AT+CCLK?', 'cclk'),
    ]));
    expect(d.device).toEqual({ temperature: 41, usbMode: 'ECM (mode 1)', functionMode: 'full', time: '2026-01-01 12:00:00 UTC+01:00' });
  });

  test('temperature from named sensors, unknown USB modes keep their number', () => {
    const d = buildDashboard(report([
      item('qtemp', ['+QTEMP: "cpu-thermal","45"', '+QTEMP: "modem-thermal","39"'], 'AT+QTEMP', 'qtemp'),
      item('qcfg', ['+QCFG: "usbnet",9'], 'AT+QCFG="usbnet"', 'qcfg-usbnet'),
    ]));
    expect(d.device).toEqual({ temperature: 45, usbMode: 'mode 9' });
  });
});

describe('neighbours from a real answer', () => {
  const INTER = '+QENG: "neighbourcell inter","LTE",1850,65535,-140,-20,-,-,0,20,22,6';
  const INTRA = '+QENG: "neighbourcell intra","LTE",2850,247,-116,-20,-,-,10,6,9,8,29';
  const neighbours = (...lines: string[]) =>
    buildDashboard(report([item('qeng_neighbour', lines, 'AT+QENG="neighbourcell"', 'qeng-neighbour')])).neighbours;

  test('the measured cell is rated by its RSRP, and the placeholder is left out', () => {
    expect(neighbours(INTER, INTRA)).toEqual([
      expect.objectContaining({ kind: 'intra', earfcn: '2850', pci: '247', rsrp: -116, rsrq: -20, rating: 'poor' }),
    ]);
  });

  test('with only placeholders there is nothing for the card to show', () => {
    expect(neighbours(INTER)).toEqual([]);
  });
});

describe('radio off', () => {
  const on = (): ScanItem[] => [
    serving(),
    item('csq', ['+CSQ: 21,99'], 'AT+CSQ', 'csq'),
    item('creg', ['+CEREG: 0,1'], 'AT+CEREG?', 'cereg'),
    item('cops', ['+COPS: 0,0,"Demo Mobile",7'], 'AT+COPS?', 'cops'),
    item('qeng_neighbour', ['+QENG: "neighbourcell intra","LTE",1300,201,-78,-8,-55,14,0,0,0,0'], 'AT+QENG="neighbourcell"', 'qeng-neighbour'),
  ];

  test.each([['+CFUN: 4'], ['+CFUN: 0']])('%s reads "Radio off", neutrally, whatever the registration says', (line) => {
    const d = buildDashboard(report([...on(), item('cfun', [line], 'AT+CFUN?', 'cfun')]));
    expect(d.network).toEqual({ word: 'Radio off', tone: 'neutral' });
  });

  test('without the radio, signal values are absent and old network details are not shown', () => {
    const d = buildDashboard(report([...on(), item('cfun', ['+CFUN: 4'], 'AT+CFUN?', 'cfun')]));
    expect(d.signal.values).toEqual([]);
    expect(d.signal.bars).toBeUndefined();
    expect(d.signal.radioOff).toBe(true);
    expect(d.neighbours).toEqual([]);
    expect(d.chips.map((c) => c.key)).not.toContain('operator');
    expect(d.chips.map((c) => c.key)).not.toContain('technology');
  });

  test('a configured address is not shown as if it were in use', () => {
    const contexts = [item('cgdcont', ['+CGDCONT: 1,"IP","demo.apn","10.0.0.2",0,0'], 'AT+CGDCONT?', 'cgdcont')];
    expect(buildDashboard(report([...contexts, item('cfun', ['+CFUN: 4'], 'AT+CFUN?', 'cfun')])).data[0]).toMatchObject({ apn: 'demo.apn', addresses: [] });
    expect(buildDashboard(report([...contexts, item('cfun', ['+CFUN: 1'], 'AT+CFUN?', 'cfun')])).data[0].addresses).toEqual(['10.0.0.2']);
  });

  test('with the radio on, nothing changes', () => {
    const d = buildDashboard(report([...on(), item('cfun', ['+CFUN: 1'], 'AT+CFUN?', 'cfun')]));
    expect(d.network?.word).toBe('On the network');
    expect(d.signal.values.length).toBeGreaterThan(0);
    expect(d.signal.radioOff).toBeUndefined();
    expect(d.neighbours.length).toBeGreaterThan(0);
  });

  test('without a CFUN answer, nothing changes', () => {
    expect(buildDashboard(report(on())).network?.word).toBe('On the network');
  });
});

describe('host connection and NAT', () => {
  test.each([['+QNETDEVCTL: 1,1,1,1', true], ['+QNETDEVCTL: 0,0,0,0', false]])('%s', (line, on) => {
    expect(buildDashboard(report([item('qnetdevctl', [line])])).hostConnection).toBe(on);
  });

  test('absent when the modem has no such answer', () => {
    expect(buildDashboard(report([])).hostConnection).toBeUndefined();
  });

  test.each(['0', '1'])('NAT %s uses the words of Actions', (value) => {
    const words = actionById('nat')!.choices.find((c) => c.value === value)!.label;
    const d = buildDashboard(report([item('qcfg', [`+QCFG: "nat",${value}`], 'AT+QCFG="nat"', 'qcfg-nat')]));
    expect(d.device.nat).toBe(words);
  });

  test('the words themselves', () => {
    const nat = (v: string) => buildDashboard(report([item('qcfg', [`+QCFG: "nat",${v}`], 'AT+QCFG="nat"', 'qcfg-nat')])).device.nat;
    expect(nat('0')).toBe('Modem does NAT');
    expect(nat('1')).toBe('Carrier address on the computer');
    expect(nat('7')).toBeUndefined();
  });

  test('a NAT row does not disturb the USB mode', () => {
    const d = buildDashboard(report([
      item('qcfg', ['+QCFG: "usbnet",1'], 'AT+QCFG="usbnet"', 'qcfg-usbnet'),
      item('qcfg', ['+QCFG: "nat",0'], 'AT+QCFG="nat"', 'qcfg-nat'),
    ]));
    expect(d.device.usbMode).toMatch(/ECM/);
  });
});

describe('temperature without a sensor', () => {
  test('255 from a named sensor does not count', () => {
    const d = buildDashboard(report([item('qtemp', ['+QTEMP: "cpu-thermal","45"', '+QTEMP: "pa-thermal","255"'], 'AT+QTEMP', 'qtemp')]));
    expect(d.device.temperature).toBe(45);
  });
  test('only 255 means no temperature at all', () => {
    const d = buildDashboard(report([item('qtemp', ['+QTEMP: "cpu-thermal","255"'], 'AT+QTEMP', 'qtemp')]));
    expect(d.device).toEqual({});
  });
});

describe('partial and empty reports', () => {
  test('an empty report has every part empty and nothing undefined in it', () => {
    const d = buildDashboard(report([]));
    expect(d.identity).toEqual({});
    expect(d.chips).toEqual([]);
    expect(d.network).toBeUndefined();
    expect(d.signal).toEqual({ values: [] });
    expect(d.cell).toEqual([]);
    expect(d.neighbours).toEqual([]);
    expect(d.operators).toEqual([]);
    expect(d.sim).toEqual({});
    expect(d.data).toEqual([]);
    expect(d.device).toEqual({});
  });

  test('a report without items is tolerated', () => {
    expect(() => buildDashboard({ startedAt: 't', commandList: [] } as unknown as ScanReport)).not.toThrow();
  });

  test('failed and skipped commands leave no trace', () => {
    const skipped: ScanItem = { id: 'cimi', command: 'AT+CIMI', category: 'sim', state: 'skipped', parser: 'cimi' };
    const d = buildDashboard(report([skipped, failed('qeng_serving'), failed('cesq')]));
    expect(d.signal.values).toEqual([]);
    expect(d.sim).toEqual({});
    expect(JSON.stringify(d)).not.toContain('undefined');
  });
});

describe('hide identifiers', () => {
  const items = () => [
    item('cgsn', ['123456789012345'], 'AT+CGSN', 'cgsn'),
    item('cimi', ['001010123456789'], 'AT+CIMI', 'cimi'),
    item('qccid', ['+QCCID: 98000000000000000099'], 'AT+QCCID', 'qccid'),
    item('cgpaddr', ['+CGPADDR: 1,"10.0.0.2"'], 'AT+CGPADDR', 'cgpaddr'),
    item('qeng_neighbour', ['+QENG: "neighbourcell intra","LTE",1300,77,-105,-12,0,0'], 'AT+QENG="neighbourcell"', 'qeng-neighbour'),
    serving(),
  ];

  test('off by default', () => {
    const text = JSON.stringify(buildDashboard(report(items())));
    expect(text).toContain('123456789012345');
    expect(text).not.toContain(MASK);
  });

  test('masks every value marked sensitive, and only those', () => {
    const d = buildDashboard(report(items()), { hideIdentifiers: true });
    const text = JSON.stringify(d);
    for (const secret of ['123456789012345', '001010123456789', '98000000000000000099', '10.0.0.2', '1A2B3C', 'ABCD', '321', '"77"']) {
      expect(text).not.toContain(secret);
    }
    expect(d.identity.imei).toBe(MASK);
    expect(d.sim).toMatchObject({ imsi: MASK, iccid: MASK });
    expect(d.data[0].addresses).toEqual([MASK]);
    expect(d.neighbours[0].pci).toBe(MASK);
    const cell = Object.fromEntries(d.cell.map((r) => [r.key, r.value]));
    expect(cell).toMatchObject({ cell_id: MASK, pci: MASK, tac: MASK, earfcn: '1300', plmn: '00101', state: 'NOCONN' });
  });

  test('two masked addresses of one context stay two', () => {
    const d = buildDashboard(report([item('cgpaddr', ['+CGPADDR: 1,"10.0.0.2","fd00::2"'], 'AT+CGPADDR', 'cgpaddr')]), { hideIdentifiers: true });
    expect(d.data[0].addresses).toEqual([MASK, MASK]);
  });
});

// The answers of a SIM7000E (1529B02SIM7000E) captured 2026-11-12, with made-up cell identifiers.
describe('SIMCom SIM7000 on the Overview', () => {
  const CPSI = '+CPSI: LTE CAT-M1,Online,228-01,0x1A2B,12345678,123,EUTRAN-BAND20,6300,3,3,-12,-108,-80,12';
  const sim7000 = () => [
    item('cops', ['+COPS: 0,0,"Swisscom Swisscom",7'], 'AT+COPS?', 'cops'),
    item('creg', ['+CEREG: 0,1'], 'AT+CEREG?', 'cereg'),
    item('csq', ['+CSQ: 17,99'], 'AT+CSQ', 'csq'),
    item('sim_cpsi', [CPSI], 'AT+CPSI?', 'sim-cpsi'),
    item('sim_cnmp', ['+CNMP: 38'], 'AT+CNMP?', 'sim-cnmp'),
    item('sim_cmnb', ['+CMNB: 1'], 'AT+CMNB?', 'sim-cmnb'),
    item('cpsms', ['+CPSMS: 0,,,"01100000","00000000"'], 'AT+CPSMS?', 'cpsms'),
    item('cedrxs', ['+CEDRXS: 3,"0000"', '+CEDRXS: 4,"0010"'], 'AT+CEDRXS?', 'cedrxs'),
  ];

  test('the signal comes from +CPSI, before the coarse CSQ', () => {
    const d = buildDashboard(report(sim7000()));
    const v = Object.fromEntries(d.signal.values.map((s) => [s.metric, [s.value, s.source]]));
    expect(v).toEqual({ rsrp: [-108, 'sim_cpsi'], rsrq: [-12, 'sim_cpsi'], sinr: [12, 'sim_cpsi'], rssi: [-80, 'sim_cpsi'] });
    expect(d.signal.basis).toBe('rsrp');
  });

  test('technology, band and cell come from +CPSI', () => {
    const d = buildDashboard(report(sim7000()));
    expect(d.chips.find((c) => c.key === 'technology')?.value).toBe('LTE CAT-M1');
    expect(d.bands.items).toEqual([{ band: 20, active: true }]);
    const cell = Object.fromEntries(d.cell.map((r) => [r.key, r.value]));
    expect(cell).toMatchObject({ plmn: '22801', earfcn: '6300', cell_id: '12345678', pci: '123', tac: '0x1A2B' });
  });

  test('the cell is masked with the identifiers', () => {
    const d = buildDashboard(report(sim7000()), { hideIdentifiers: true });
    const cell = Object.fromEntries(d.cell.map((r) => [r.key, r.value]));
    expect(cell).toMatchObject({ cell_id: MASK, pci: MASK, tac: MASK, earfcn: '6300', plmn: '22801' });
  });

  test('a module without service names no technology from +CPSI', () => {
    const d = buildDashboard(report([item('sim_cpsi', ['+CPSI: NO SERVICE,Online'], 'AT+CPSI?', 'sim-cpsi')]));
    expect(d.chips.find((c) => c.key === 'technology')).toBeUndefined();
  });

  test('mode, PSM and eDRX are device details', () => {
    const d = buildDashboard(report(sim7000()));
    const rows = Object.fromEntries((d.device.details ?? []).map((r) => [r.key, [r.label, r.value]]));
    expect(rows).toMatchObject({
      mode_preference: ['Mode preference', 'LTE only'],
      lte_mode: ['LTE mode', 'CAT-M'],
      psm: ['Power saving (PSM)', 'off'],
      edrx_ltem: ['eDRX, LTE-M (requested)', '20.48 s'],
    });
  });

  test('the enabled Cat-M bands join the band list when the module names them', () => {
    const d = buildDashboard(report([
      item('sim_cpsi', [CPSI], 'AT+CPSI?', 'sim-cpsi'),
      item('sim_cbandcfg', ['+CBANDCFG: "CAT-M",3,8,20'], 'AT+CBANDCFG?', 'sim-cbandcfg'),
    ]));
    expect(d.bands.items).toEqual([{ band: 3, active: false }, { band: 8, active: false }, { band: 20, active: true }]);
  });
});

describe('a modem that is registered while its QNWINFO says No Service', () => {
  // An EC25 scanned twice on 2026-12-15: registered on LTE, with data, yet QNWINFO answered "No Service".
  test('the technology comes from the registration, not from QNWINFO', () => {
    const d = buildDashboard(report([
      item('creg', ['+CREG: 0,1'], 'AT+CREG?', 'creg'),
      item('cops', ['+COPS: 0,0,"Demo Mobile",7'], 'AT+COPS?', 'cops'),
      item('qnwinfo', ['+QNWINFO: No Service'], 'AT+QNWINFO', 'qnwinfo'),
    ]));
    expect(d.chips.find((c) => c.key === 'technology')?.value).toBe('E-UTRAN');
  });
});

describe('an EC25 whose QNWINFO names the wrong band', () => {
  // EARFCN 3300 is band 7; the EC25 said "LTE BAND 3" in QNWINFO and band 7 in the serving cell.
  test('the serving cell names the active band', () => {
    const d = buildDashboard(report([
      item('qnwinfo', ['+QNWINFO: "FDD LTE","00101","LTE BAND 3",3300'], 'AT+QNWINFO', 'qnwinfo'),
      item('qeng_serving', ['+QENG: "servingcell","NOCONN","LTE","FDD",001,01,1A2B3C,321,3300,7,5,5,ABCD,-95,-8,-67,17,39'], 'AT+QENG="servingcell"', 'qeng-serving'),
      item('qcfg', ['+QCFG: "band",0x93,0x1a0080800c5,0x0'], 'AT+QCFG="band"', 'qcfg-band'),
    ]));
    expect(d.bands.items.filter((b) => b.active).map((b) => b.band)).toEqual([7]);
  });
});

describe('the operator is the name the SIM gives', () => {
  // An EC25 with a virtual operator's SIM answered COPS with the name twice ("MUCHO MUCHO") and QSPN with "MUCHO".
  test('the SIM\'s service provider name wins over the COPS name', () => {
    const d = buildDashboard(report([
      item('cops', ['+COPS: 0,0,"Demo Demo",7'], 'AT+COPS?', 'cops'),
      item('qspn', ['+QSPN: "Demo","Demo","Demo",0,"00101"'], 'AT+QSPN', 'qspn'),
    ]));
    expect(d.chips.find((c) => c.key === 'operator')?.value).toBe('Demo');
  });

  test('without a service provider name, COPS names the operator', () => {
    const d = buildDashboard(report([
      item('cops', ['+COPS: 0,0,"Demo Mobile",7'], 'AT+COPS?', 'cops'),
      item('qspn', ['+QSPN: "Demo Net","Demo","",0,"00101"'], 'AT+QSPN', 'qspn'),
    ]));
    expect(d.chips.find((c) => c.key === 'operator')?.value).toBe('Demo Mobile');
  });
});
