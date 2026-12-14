import { describe, expect, test } from 'vitest';
import { mount } from '@vue/test-utils';
import AntennaTest from '../../src/ui/AntennaTest.vue';
import { MASK } from '../../src/ui/dashboard';
import type { RadioSample, Recording } from '../../src/ui/antennaTest';

const sample = (at: number, cell: string): RadioSample => ({ at, sinr: 12, rsrp: -95, generation: '4G', bands: ['B7'], cell, paths: [] });
const recording: Recording = {
  id: 'r1', name: 'Roof', at: '2026-12-14T10:00:00.000Z', seconds: 30, samples: 30, bands: ['B7'], cells: ['123', '124'], paths: [],
  sinr: { mean: 12, min: 10, max: 14, sd: 1, n: 30 },
};

function panel(over: Record<string, unknown> = {}) {
  return mount(AntennaTest, {
    props: {
      enabled: true, paused: false, samples: [sample(0, '123'), sample(1000, '124')],
      best: { sinr: 12, sinrCell: '123', rsrp: -95, rsrpCell: '123' },
      recording: null, recordings: [recording], recordError: null, sound: false, hideIdentifiers: false, ...over,
    },
  });
}

describe('antenna test panel on a 4G modem', () => {
  test('shows the band and the cell of the reading', () => {
    expect(panel().find('.context').text()).toContain('B7 · PCI 124');
  });

  test('the best values name their cell', () => {
    const best = panel().findAll('.best').map((b) => b.text());
    expect(best[0]).toContain('PCI 123');
  });

  test('a change of cell is marked on the trace', () => {
    expect(panel().findAll('.trace .cell-change')).toHaveLength(1);
    expect(panel({ samples: [sample(0, '123'), sample(1000, '123')] }).findAll('.trace .cell-change')).toHaveLength(0);
    const gap: RadioSample = { at: 1000, bands: [], paths: [] };
    expect(panel({ samples: [sample(0, '123'), gap, sample(2000, '124')] }).findAll('.trace .cell-change')).toHaveLength(1);
  });

  test('a separate Sound switch', async () => {
    const w = panel();
    const sound = w.findAll('label.switch').find((l) => l.text().includes('Sound'))!;
    expect(sound.exists()).toBe(true);
    await sound.find('input').setValue(true);
    expect(w.emitted('action')).toContainEqual([{ kind: 'sound', on: true }]);
  });

  test('recordings list the cells they saw', () => {
    expect(panel().find('tbody').text()).toContain('PCI 123, 124');
  });

  test('Hide identifiers masks every cell', () => {
    const text = panel({ hideIdentifiers: true }).text();
    expect(text).not.toMatch(/PCI 12[34]/);
    expect(text).toContain(`PCI ${MASK}`);
  });
});
