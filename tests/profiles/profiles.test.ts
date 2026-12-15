import { expect, test } from 'vitest';
import { PROFILES, matchProfile } from '../../src/profiles';

test('matches by USB', () => expect(matchProfile({ usb: '2c7c:6005' })?.id).toBe('quectel-ec200a'));
test('USB match is case-insensitive', () => expect(matchProfile({ usb: '2C7C:0125' })?.id).toBe('quectel-ec25'));
test('matches by model', () => expect(matchProfile({ model: 'EC25EUFAR' })?.id).toBe('quectel-ec25'));
test.each([['EC200A', 'quectel-ec200a'], ['EG800', 'quectel-eg800'], ['EG800Q-EU', 'quectel-eg800']])('model %s', (m, id) =>
  expect(matchProfile({ model: m })?.id).toBe(id));
test('unknown', () => expect(matchProfile({ usb: 'dead:beef' })).toBeUndefined());
// Verified means checked against a real capture: the EC200A, and the SIM7000E on 2026-11-12.
const VERIFIED = ['quectel-ec200a', 'simcom-sim7000', 'quectel-rm520n', 'quectel-ec25'];
test('the remaining starter profiles are unverified', () =>
  expect(PROFILES.filter(p => !VERIFIED.includes(p.id)).every(p => p.verified === false)).toBe(true));

test('a Huawei K3715 gets its profile by USB id and by model', () => {
  expect(matchProfile({ usb: '12d1:1001' })?.id).toBe('huawei-k3715');
  expect(matchProfile({ model: 'K3715' })?.id).toBe('huawei-k3715');
  // over a serial port there is no USB id: the model comes from the joined ATI and GMM lines
  expect(matchProfile({ model: 'Manufacturer: huawei\nModel: K3715\nRevision: 11.113.03.00.00\nK3715' })?.id).toBe('huawei-k3715');
  expect(matchProfile({ model: 'Model: K37150' })).toBeUndefined();
});
test('the K3715 profile reads system info, settings, hardware version and card type', () => {
  const p = PROFILES.find((x) => x.id === 'huawei-k3715')!;
  expect(p.verified).toBe(false);
  expect(p.commands.map((e) => [e.command, e.parser, e.phase])).toEqual([
    ['AT^SYSINFO', 'hw_sysinfo', 'auto'],
    ['AT^SYSCFG?', 'hw_syscfg', 'auto'],
    ['AT^HWVER', 'hw_hwver', 'auto'],
    ['AT^CARDMODE', 'hw_cardmode', 'auto'],
  ]);
});

test('a SIMCom SIM7000 gets its profile by model only: 1e0e:9001 is shared by many SIMCom modules', () => {
  expect(matchProfile({ model: 'SIM7000E R1529\nSIMCOM_SIM7000E' })?.id).toBe('simcom-sim7000');
  expect(matchProfile({ usb: '1e0e:9001' })).toBeUndefined();
  expect(matchProfile({ usb: '1e0e:9001', model: 'SIM7600E-H' })).toBeUndefined();
});
test('the SIM7000 profile reads cell, mode and bands, and keeps the deep scan off what hung it', () => {
  const p = PROFILES.find((x) => x.id === 'simcom-sim7000')!;
  expect(p.verified).toBe(true);
  expect(p.commands.map((e) => [e.command, e.parser, e.phase])).toEqual([
    ['AT+CPSI?', 'sim_cpsi', 'auto'],
    ['AT+CNMP?', 'sim_cnmp', 'auto'],
    ['AT+CMNB?', 'sim_cmnb', 'auto'],
    ['AT+CBANDCFG?', 'sim_cbandcfg', 'auto'],
  ]);
  expect(p.denyCommands).toEqual(expect.arrayContaining(['+CPUC', '+SDEBUG', '+CDAM']));
});

// same read-only invariant as the standard catalog, plus the Quectel and Huawei read forms
test('every auto profile command is a read form', () => {
  const re = /^AT(\+\w+\?|\+\w+=\?|\+Q(CCID|SPN|NWINFO|CSQ|TEMP|GMR)|\+Q(RSRP|RSRQ|SINR|CAINFO|ENDC)|\+QNWPREFCFG="\w+"|\+QENG="(servingcell|neighbourcell)"|\+QCFG="(usbnet|band|nat)"|\+QESIM="eid"|\^(SYSINFO|HWVER|CARDMODE)|\^SYSCFG\?)$/;
  for (const p of PROFILES)
    for (const e of p.commands.filter(e => e.phase === 'auto')) expect(e.command).toMatch(re);
});
test('the EC200A profile reads its host connection and NAT setting', () => {
  const rows = PROFILES.find(p => p.id === 'quectel-ec200a')!.commands;
  expect(rows.find(e => e.id === 'qnetdevctl')).toMatchObject({ command: 'AT+QNETDEVCTL?', phase: 'auto', parser: 'qnetdevctl' });
  expect(rows.find(e => e.id === 'qcfg-nat')).toMatchObject({ command: 'AT+QCFG="nat"', phase: 'auto', parser: 'qcfg' });
});
test('profile commands never denied or unique', () => {
  for (const p of PROFILES) {
    const ids = p.commands.map(e => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(p.commands.some(e => /CPIN=|CPWD/.test(e.command))).toBe(false);
  }
});

test('profile deny lists and parsers', () => {
  for (const p of PROFILES.filter(p => p.id.startsWith('quectel-'))) {
    // The RM520N-GL also leaves out AT+CLIP?, which drops its serving cell for about 30 s (2026-12-09).
    const extra = p.id === 'quectel-rm520n' ? ['+CLIP'] : [];
    expect(p.denyCommands).toEqual([...extra, '+QPRTPARA', '+QNVW', '+QNVFW', '+QCOPS', '+QMGDA', '+QCMGS', '+QCMGR', '+QHUP', '+QIACT', '+QIDEACT']);
    const par = (id: string) => p.commands.find(e => e.id === id)?.parser;
    expect(par('qeng-serving')).toBe('qeng_serving'); expect(par('qccid')).toBe('qccid');
    // The 5G modules set their bands with AT+QNWPREFCFG instead.
    if (p.id !== 'quectel-rm520n') expect(par('qcfg-band')).toBe('qcfg');
    expect(par('qeng-neighbour')).toBe('qeng_neighbour'); expect(par('qpinc')).toBe('qpinc'); expect(par('qgmr')).toBe('qgmr');
  }
});

test('a Quectel RM520N-GL gets its profile by USB id and model, and talks on interface 2', () => {
  expect(matchProfile({ usb: '2c7c:0801' })?.id).toBe('quectel-rm520n');
  expect(matchProfile({ model: 'Quectel\nRM520N-GL\nRevision: RM520NGLAAR03A01M4G' })?.id).toBe('quectel-rm520n');
  const p = PROFILES.find((x) => x.id === 'quectel-rm520n')!;
  expect(p.verified).toBe(true);
  expect(p.usb).toEqual({ atInterface: 2, avoidInterfaces: [0, 1, 4] });
  expect(p.commands.filter((e) => e.parser === 'qantenna').map((e) => e.command)).toEqual(['AT+QRSRP', 'AT+QRSRQ', 'AT+QSINR']);
  expect(p.commands.filter((e) => e.parser === 'qnwprefcfg').map((e) => e.command)).toContain('AT+QNWPREFCFG="nr5g_band"');
});
