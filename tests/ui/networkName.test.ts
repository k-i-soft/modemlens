import { describe, expect, test } from 'vitest';
import { buildDashboard } from '../../src/ui/dashboard';
import { loadNetworkNames, networkOf } from '../../src/ui/networkNames';
import type { ScanItem, ScanReport } from '../../src/scan/scanner';

function item(parser: string, lines: string[], id: string = parser): ScanItem {
  return { id, command: 'AT+X', category: 'other', state: 'done', parser, response: { command: 'AT+X', status: 'ok', lines, durationMs: 1 } };
}
const report = (items: ScanItem[]): ScanReport => ({ startedAt: 't', items, commandList: [] });
const onNetwork = (operator: string, plmn: string, stat = 1): ScanReport => report([
  item('creg', [`+CREG: 0,${stat}`]),
  item('cops', [`+COPS: 0,0,"${operator}",7`]),
  item('qnwinfo', [`+QNWINFO: "FDD LTE","${plmn}","LTE BAND 3",1300`]),
]);
const chip = (r: ScanReport) => buildDashboard(r).chips.find((c) => c.key === 'network');
const row = (r: ScanReport) => buildDashboard(r).cell.find((c) => c.key === 'network');

// The list loads on demand, so the first test runs before it is there.
describe('network name', () => {
  test('before the list has loaded, nothing extra is shown', () => {
    expect(networkOf('22803')).toBeUndefined();
    expect(chip(onNetwork('Demo Virtual', '22803'))).toBeUndefined();
    expect(row(onNetwork('Demo Virtual', '22803'))).toBeUndefined();
  });

  test('the list names a network code and its country', async () => {
    await loadNetworkNames();
    expect(networkOf('22803')).toEqual({ name: 'Salt', country: 'Switzerland' });
    expect(networkOf('23201')).toEqual({ name: 'A1', country: 'Austria' });
    expect(networkOf('00101')).toBeUndefined();
    expect(networkOf(undefined)).toBeUndefined();
  });

  test('a virtual operator shows the network it runs on', async () => {
    await loadNetworkNames();
    expect(chip(onNetwork('Demo Virtual', '22803'))).toEqual({ key: 'network', label: 'Network', value: 'Salt', tone: 'neutral' });
    expect(row(onNetwork('Demo Virtual', '22803'))).toEqual({ key: 'network', label: 'Network', value: 'Salt' });
  });

  test('a network that is its own operator is not named twice', async () => {
    await loadNetworkNames();
    expect(chip(onNetwork('Swisscom', '22801'))).toBeUndefined();
    expect(chip(onNetwork('SWISSCOM CH', '22801'))).toBeUndefined();
    expect(row(onNetwork('Swisscom', '22801'))?.value).toBe('Swisscom');
  });

  test('roaming adds the country', async () => {
    await loadNetworkNames();
    expect(chip(onNetwork('Demo Home', '23201', 5))?.value).toBe('A1 (Austria)');
  });

  test('without service, no network chip', async () => {
    await loadNetworkNames();
    expect(chip(onNetwork('Demo Virtual', '22803', 3))).toBeUndefined();
  });
});
