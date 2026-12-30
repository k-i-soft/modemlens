import { describe, expect, test } from 'vitest';
import type { AtResponse } from '../../src/at/engine';
import { EC25_ACTIONS, EC25_PROFILE_ID, lteMaskOf, lockedBandOf } from '../../src/actions/ec25';
import { ACTIONS, apnValue, buildWrite, isVerified } from '../../src/actions/ec200a';
import { actionsFor } from '../../src/actions/profiles';
import { availability } from '../../src/actions/rules';
import type { ActionsState } from '../../src/actions/rules';

const ok = (...lines: string[]): AtResponse => ({ command: 'x', status: 'ok', lines, durationMs: 1 });
const band = EC25_ACTIONS.find((a) => a.id === 'lte-band')!;
const ready: ActionsState = {
  connected: true, imported: false, profileId: EC25_PROFILE_ID, firmware: 'EC25EUXGAR08A07M1G', scanning: false, busy: false,
  sim: 'READY', radio: '1', usbMode: '0',
};

describe('EC25 LTE band lock', () => {
  test('the EC25 offers the settings it shares with the EC200A, its USB mode, the band lock, a network search and a restart', () => {
    expect(actionsFor(EC25_PROFILE_ID)).toBe(EC25_ACTIONS);
    expect(EC25_ACTIONS.map((a) => a.id)).toEqual(['apn', 'radio', 'usb-mode', 'network-mode', 'lte-band', 'roaming', 'time-zone', 'network-search', 'restart']);
  });

  test('all bands, or one band of the EC25-EUX, keeping 3G and acting at once', () => {
    expect(band.choices.map((c) => c.label)).toEqual(['All bands', 'B1 only', 'B3 only', 'B7 only', 'B8 only', 'B20 only', 'B28 only', 'B38 only', 'B40 only', 'B41 only']);
    // The EC25 answered ERROR to masks written with 0x, and OK to bare hex.
    expect(buildWrite(band, '0x1a0080800c5')).toBe('AT+QCFG="band",93,1a0080800c5,0,1');
    expect(buildWrite(band, '0x4')).toBe('AT+QCFG="band",93,4,0,1');
    expect(buildWrite(band, '0x40')).toBe('AT+QCFG="band",93,40,0,1');
    expect(buildWrite(band, '0x10000000000')).toBe('AT+QCFG="band",93,10000000000,0,1');
    expect(buildWrite(band, '0x2')).toBeNull();
    expect(buildWrite(band, '0x4,0x0,1;+CFUN=0')).toBeNull();
  });

  test('tested on an EC25-EUX, so one confirmation is enough', () => {
    expect(band.choices.every((c) => isVerified(band, c.value))).toBe(true);
    expect(band.needsRestart).toBe(false);
  });

  test('reads the LTE mask, in the form the choices use', () => {
    expect(band.read!.parse(ok('+QCFG: "band",0x93,0x1a0080800c5,0x0'))).toBe('0x1a0080800c5');
    expect(band.read!.parse(ok('+QCFG: "band",0x93,0x0000004,0x0'))).toBe('0x4');
    expect(band.read!.parse(ok('+QCFG: "band",0x93,0X40,0x0'))).toBe('0x40');
    expect(band.read!.parse({ ...ok(), status: 'error' })).toBeNull();
  });

  test('a mask with one band is a lock on that band', () => {
    expect(lteMaskOf(3)).toBe('0x4');
    expect(lockedBandOf('0x4')).toBe(3);
    expect(lockedBandOf('0x1a0080800c5')).toBeUndefined();
    expect(lockedBandOf(undefined)).toBeUndefined();
  });

  test('offered for the EC25-EUX only: other variants have other bands', () => {
    expect(availability(band, ready, 'MacIntel')).toEqual({ enabled: true, hidden: false });
    const other = availability(band, { ...ready, firmware: 'EC25AFAR05A04M4G' }, 'MacIntel');
    expect(other.hidden).toBe(true);
    expect(other.reason).toContain('EC25-EUX');
    expect(availability(band, { ...ready, firmware: undefined }, 'MacIntel').enabled).toBe(false);
  });
});

describe('EC25 network search and restart', () => {
  const search = EC25_ACTIONS.find((a) => a.id === 'network-search')!;
  const restart = EC25_ACTIONS.find((a) => a.id === 'restart')!;

  test('a new network search sends AT+COPS=0 once, and waits for the answer', () => {
    expect(search.kind).toBe('command');
    expect(search.read).toBeUndefined();
    expect(search.choices.map((c) => c.command)).toEqual(['AT+COPS=0']);
    expect(buildWrite(search, search.choices[0].value)).toBe('AT+COPS=0');
    // The modem answers only once it has found a network or given up: up to three minutes.
    expect(search.timeoutMs).toBe(180_000);
    expect(search.needsSimReady).toBe(true);
  });

  test('the restart is the one the other Quectel modems use', () => {
    expect(restart.kind).toBe('trigger');
    expect(restart.choices.map((c) => c.command)).toEqual(['AT+CFUN=1,1']);
  });

  test('both are offered on every EC25, not only the EUX', () => {
    const other = { ...ready, firmware: 'EC25AFAR05A04M4G' };
    expect(availability(search, other, 'MacIntel').enabled).toBe(true);
    expect(availability(restart, other, 'MacIntel').enabled).toBe(true);
  });

  test('tested on an EC25-EUX, so one confirmation is enough', () => {
    expect(isVerified(search, search.choices[0].value)).toBe(true);
    expect(isVerified(restart, restart.choices[0].value)).toBe(true);
  });
});

describe('EC25 settings shared with the EC200A', () => {
  const of = (id: string) => EC25_ACTIONS.find((a) => a.id === id)!;
  const ec200a = (id: string) => ACTIONS.find((a) => a.id === id)!;

  test.each(['radio', 'network-mode', 'time-zone'])('%s sends what it sends on the EC200A', (id) => {
    expect(of(id).choices.map((c) => c.command)).toEqual(ec200a(id).choices.map((c) => c.command));
    expect(of(id).read!.command).toBe(ec200a(id).read!.command);
  });

  test('roaming also knows the automatic setting the EC25 ships with', () => {
    const roaming = of('roaming');
    expect(roaming.choices.map((c) => [c.label, c.command])).toEqual([
      ['Off', 'AT+QCFG="roamservice",1,1'], ['On', 'AT+QCFG="roamservice",2,1'], ['Automatic', 'AT+QCFG="roamservice",255,1'],
    ]);
    expect(roaming.read!.parse(ok('+QCFG: "roamservice",255'))).toBe('255');
  });

  test('the USB mode offers all four the EC25 knows', () => {
    const usb = of('usb-mode');
    expect(usb.choices.map((c) => [c.label, c.command])).toEqual([
      ['QMI (as delivered)', 'AT+QCFG="usbnet",0'], ['ECM', 'AT+QCFG="usbnet",1'], ['MBIM', 'AT+QCFG="usbnet",2'], ['RNDIS', 'AT+QCFG="usbnet",3'],
    ]);
    expect(usb.needsRestart).toBe(true);
  });

  test('MBIM and RNDIS are not tried on an EC25, and warn that they move the ports and that a Mac cannot use them', () => {
    const usb = of('usb-mode');
    for (const v of ['2', '3']) {
      const c = usb.choices.find((x) => x.value === v)!;
      expect(isVerified(usb, v)).toBe(false);
      expect(c.strongWarning).toBe(true);
      expect(c.warning).toMatch(/macOS has no driver/);
      expect(c.warning).toMatch(/Windows or Linux/);
    }
  });

  test('the APN is written as on the EC200A', () => {
    expect(buildWrite(of('apn'), apnValue('IP', 'internet'))).toBe('AT+CGDCONT=1,"IP","internet"');
  });

  // Written, read back and set back on an EC25-EUX on 2026-12-15.
  test('what was tried on an EC25 takes one confirmation, the rest two', () => {
    const tried: Record<string, string[]> = {
      apn: [apnValue('IP', 'internet'), apnValue('IP', '')], radio: ['1', '4'], 'usb-mode': ['0', '1'],
      'network-mode': ['0', '3'], roaming: ['1', '2', '255'], 'time-zone': ['0', '1'],
    };
    for (const [id, values] of Object.entries(tried)) for (const v of values) expect(isVerified(of(id), v), `${id} ${v}`).toBe(true);
    expect(isVerified(of('network-mode'), '1')).toBe(false);
    expect(isVerified(of('network-mode'), '2')).toBe(false);
  });

  test('the EC200A keeps its own settings unchanged', () => {
    expect(isVerified(ec200a('apn'), apnValue('IP', 'internet'))).toBe(true);
    expect(ec200a('roaming').choices).toHaveLength(2);
  });
});

describe('APN reset: let the network choose', () => {
  // The EC25 answered OK to an empty "" and kept the old APN; with the APN left out it cleared it.
  test('the reset leaves the APN out, which clears it', () => {
    for (const apn of [ACTIONS.find((a) => a.id === 'apn')!, EC25_ACTIONS.find((a) => a.id === 'apn')!]) {
      expect(buildWrite(apn, apnValue('IPV4V6', ''))).toBe('AT+CGDCONT=1,"IPV4V6"');
      expect(buildWrite(apn, apnValue('IPV4V6', 'a b'))).toBeNull();
      expect(buildWrite(apn, apnValue('PPP', ''))).toBeNull();
    }
  });

  test('tried on the EC25 only, so elsewhere it takes the second confirmation', () => {
    expect(isVerified(ACTIONS.find((a) => a.id === 'apn')!, apnValue('IP', ''))).toBe(false);
    expect(isVerified(EC25_ACTIONS.find((a) => a.id === 'apn')!, apnValue('IP', ''))).toBe(true);
  });
});
