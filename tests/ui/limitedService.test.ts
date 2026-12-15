import { beforeAll, describe, expect, test } from 'vitest';
import { mount } from '@vue/test-utils';
import { buildDashboard } from '../../src/ui/dashboard';
import { loadNetworkNames } from '../../src/ui/networkNames';
import IdentityHero from '../../src/ui/IdentityHero.vue';
import type { ScanItem, ScanReport } from '../../src/scan/scanner';

function item(parser: string, lines: string[], id: string = parser): ScanItem {
  return { id, command: 'AT+X', category: 'other', state: 'done', parser, response: { command: 'AT+X', status: 'ok', lines, durationMs: 1 } };
}
const report = (items: ScanItem[]): ScanReport => ({ startedAt: 't', items, commandList: [] });

// A Swisscom SIM (fake subscriber number) whose modem only finds Salt's 3G, as an EC25 did on 2026-12-15.
const stuck = (imsi = '228010000000001', serving = '"servingcell","LIMSRV","WCDMA",228,03,1F44,97BB04,2938,222,181,-62,-1,-,-,-,-,-') => report([
  item('creg', ['+CREG: 2,2']),
  item('creg', ['+CEREG: 0,2'], 'cereg'),
  item('cimi', [imsi]),
  item('qnwinfo', ['+QNWINFO: "WCDMA","22803","WCDMA 900",2938']),
  item('qeng_serving', [`+QENG: ${serving}`]),
]);

beforeAll(() => loadNetworkNames());

describe('limited service', () => {
  test('a modem camped where it may not register says so, not that it is searching', () => {
    const network = buildDashboard(stuck()).network!;
    expect(network.word).toBe('Limited service: emergency calls only');
    expect(network.tone).toBe('bad');
  });

  test('it names the network it is on and the one the SIM needs', () => {
    expect(buildDashboard(stuck()).network!.detail).toBe(
      'The modem is on Salt, where this Swisscom SIM may not register, and found no Swisscom cell here.',
    );
  });

  test('without the SIM network, it names only the one it is on', () => {
    expect(buildDashboard(stuck('')).network!.detail).toBe('The modem is on Salt, where this SIM may not register.');
  });

  test('a SIM of the same network in limited service is not blamed on the network', () => {
    expect(buildDashboard(stuck('228030000000001')).network!.detail).toBe('The modem is on Salt but may not register there.');
  });

  test('hidden identifiers still name the networks: they are not personal', () => {
    expect(buildDashboard(stuck(), { hideIdentifiers: true }).network!.detail).toContain('Swisscom SIM');
  });

  test('a normal serving cell keeps the registration word', () => {
    const r = stuck(undefined, '"servingcell","NOCONN","LTE","FDD",228,03,ABCDE,123,3300,7,5,5,FACE,-93,-10,-62,17,-');
    expect(buildDashboard(r).network!.word).toBe('Searching for a network');
    expect(buildDashboard(r).network!.detail).toBeUndefined();
  });

  test('the overview shows the explanation under the word', () => {
    const d = buildDashboard(stuck());
    const w = mount(IdentityHero, { props: { identity: d.identity, network: d.network, chips: d.chips, scanning: false } });
    expect(w.find('.network').text()).toContain('Limited service');
    expect(w.find('.network-detail').text()).toContain('found no Swisscom cell here');
    w.unmount();
  });
});
