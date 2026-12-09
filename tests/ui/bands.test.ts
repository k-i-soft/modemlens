import { describe, expect, test } from 'vitest';
import { mount } from '@vue/test-utils';
import raw from '../fixtures/quectel-rm520n.json';
import type { ScanReport } from '../../src/scan/scanner';
import { buildDashboard } from '../../src/ui/dashboard';
import { bandInfo, bandLayer, bandSummary, channelMhz, frequencyText } from '../../src/ui/bands';
import BandStrip from '../../src/ui/BandStrip.vue';

const RM520N_LTE = [1, 2, 3, 4, 5, 7, 8, 12, 13, 14, 17, 18, 19, 20, 25, 26, 28, 29, 30, 32, 34, 38, 39, 40, 41, 42, 43, 46, 48, 66, 71];
const RM520N_NR = [1, 2, 3, 5, 7, 8, 12, 13, 14, 18, 20, 25, 26, 28, 29, 30, 38, 40, 41, 48, 66, 70, 71, 75, 76, 77, 78, 79];

describe('band reference', () => {
  test('every band an RM520N-GL offers has details', () => {
    for (const b of RM520N_LTE) expect(bandInfo('lte', b), `B${b}`).toBeDefined();
    for (const b of RM520N_NR) expect(bandInfo('nr', b), `n${b}`).toBeDefined();
  });

  test('frequencies and duplex', () => {
    expect(bandInfo('lte', 20)).toMatchObject({ name: '800 MHz', duplex: 'FDD', down: [791, 821], up: [832, 862] });
    expect(bandInfo('nr', 78)).toMatchObject({ duplex: 'TDD', down: [3300, 3800] });
    expect(frequencyText(bandInfo('lte', 20)!)).toBe('Down 791–821 MHz, up 832–862 MHz');
    expect(frequencyText(bandInfo('lte', 32)!)).toMatch(/download only/);
    expect(bandLayer(bandInfo('nr', 28)!).label).toBe('Low band');
    expect(bandLayer(bandInfo('lte', 3)!).label).toBe('Mid band');
    expect(bandLayer(bandInfo('nr', 78)!).label).toBe('Upper mid band');
    expect(bandSummary('lte', 20)).toBe('B20 · 800 MHz · FDD');
    expect(bandInfo('lte', 99)).toBeUndefined();
  });

  test('a channel number gives the downlink frequency, and nothing outside the band', () => {
    expect(channelMhz('nr', 78, 647424)).toBe(3711.36);
    expect(channelMhz('nr', 8, 188450)).toBe(942.25);
    expect(channelMhz('lte', 20, 6300)).toBe(806);
    expect(channelMhz('lte', 3, 1300)).toBe(1815);
    expect(channelMhz('lte', 7, 3100)).toBe(2655);
    expect(channelMhz('lte', 7, 1300)).toBeUndefined();
    expect(channelMhz('nr', 78, 188450)).toBeUndefined();
  });
});

describe('bands in the dashboard', () => {
  const d = buildDashboard(raw as unknown as ScanReport);

  test('the active band and a secondary carrier, with their channels', () => {
    expect(d.bands.nr?.find((b) => b.active)?.band).toBe(78);
    expect(d.bands.nr?.find((b) => b.band === 8)).toEqual({ band: 8, active: false, carrier: true });
    expect(d.bands.live).toEqual({
      n78: { role: 'primary', channel: 647424, bandwidthMhz: 100 },
      n8: { role: 'secondary', channel: 188450, bandwidthMhz: 15 },
    });
  });

  test('a band chip opens its details, the active one with the live channel', async () => {
    const w = mount(BandStrip, { props: { bands: d.bands }, attachTo: document.body });
    const n78 = w.findAll('li').find((li) => li.text().startsWith('n78'))!;
    await n78.find('button').trigger('click');
    const bubble = document.body.querySelector('.help-bubble:not([style*="display: none"])')!;
    expect(bubble.textContent).toContain('n78 · 3.5 GHz');
    expect(bubble.textContent).toContain('3300–3800 MHz');
    expect(bubble.textContent).toMatch(/The primary carrier, 100 MHz wide, channel 647424 \(NR-ARFCN\) = 3711\.36 MHz down/);
    expect(w.findAll('li').find((li) => li.text().startsWith('n8'))!.text()).toContain('carrier');
    w.unmount();
  });
});
