import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AtResponse } from '../../src/at/engine';
import { PROFILES } from '../../src/profiles';
import {
  AntennaTester, POINT_INTERVAL_MS, RECORDINGS_KEY, browserStore, cellChanged, previousWithCell, recordingsCsv, sampleEntries, stat, summarise, toSample,
} from '../../src/ui/antennaTest';
import type { RadioSample, Recording, RecordingStore } from '../../src/ui/antennaTest';
import type { ScanItem } from '../../src/scan/scanner';

// Fake cell values, layouts as an RM520N-GL answers.
const ANSWERS: Record<string, string[]> = {
  'AT+QENG="servingcell"': ['+QENG: "servingcell","NOCONN","NR5G-SA","TDD",001,01,0ABCDE123,101,FACE,647424,78,12,-100,-12,19,1,27'],
  'AT+QRSRP': ['+QRSRP: -101,-108,-110,-107,NR5G'],
  'AT+QSINR': ['+QSINR: 13,8,17,19,NR5G'],
  'AT+QCAINFO': ['+QCAINFO: "PCC",647424,12,"NR5G BAND 78",101', '+QCAINFO: "SCC",188450,2,"NR5G BAND 8",1,95,0,-,-'],
};
const EC200A_SERVING = '+QENG: "servingcell","NOCONN","LTE","FDD",001,01,0ABCDE,123,2850,7,5,5,FACE,-94,-7,-67,15,33';
const ok = (command: string): AtResponse => ({ command, status: 'ok', lines: ANSWERS[command] ?? [], durationMs: 1 });
const getProfile = (id: string) => PROFILES.find((p) => p.id === id);
const rm520n = () => getProfile('quectel-rm520n')!;

function memoryStore(initial: Recording[] = []): RecordingStore & { saved: Recording[][] } {
  let list = initial;
  const saved: Recording[][] = [];
  return { saved, load: () => list, save: (l) => { list = l; saved.push(l); } };
}

describe('what one sample reads', () => {
  test('the serving cell, the paths and the carriers, from the profile', () => {
    expect(sampleEntries(rm520n()).map((e) => e.command)).toEqual(['AT+QENG="servingcell"', 'AT+QRSRP', 'AT+QSINR', 'AT+QCAINFO']);
  });

  test('a 4G modem with only the serving cell reads that alone', () => {
    expect(sampleEntries(getProfile('quectel-ec200a')).map((e) => e.command)).toEqual(['AT+QENG="servingcell"']);
    expect(sampleEntries(getProfile('simcom-sim7000'))).toEqual([]);
    expect(sampleEntries(undefined)).toEqual([]);
  });

  test('a 4G sample has the active band and the cell, and no paths', () => {
    const e = sampleEntries(getProfile('quectel-ec200a'))[0];
    const items: ScanItem[] = [{ id: e.id, command: e.command, category: e.category, state: 'done', parser: e.parser,
      response: { command: e.command, status: 'ok', lines: [EC200A_SERVING], durationMs: 1 } }];
    expect(toSample(items, 7)).toEqual({ at: 7, rsrp: -94, sinr: 15, generation: '4G', bands: ['B7'], cell: '123', channel: '2850', paths: [] });
  });

  test('a cell change needs a cell on both sides', () => {
    const s = (cell?: string): RadioSample => ({ at: 0, paths: [], bands: [], ...(cell ? { cell } : {}) });
    expect(cellChanged(s('101'), s('102'))).toBe(true);
    expect(cellChanged(s('101'), s('101'))).toBe(false);
    expect(cellChanged(undefined, s('101'))).toBe(false);
    expect(cellChanged(s(), s('101'))).toBe(false);
    expect(cellChanged(s('101'), s())).toBe(false);
  });

  test('the same PCI on another channel is another cell', () => {
    const s = (cell: string, channel?: string): RadioSample => ({ at: 0, paths: [], bands: [], cell, ...(channel ? { channel } : {}) });
    expect(cellChanged(s('123', '6300'), s('123', '1300'))).toBe(true);
    expect(cellChanged(s('123', '6300'), s('123', '6300'))).toBe(false);
    expect(cellChanged(s('123'), s('123', '1300'))).toBe(false);
  });

  test('a round without a cell does not hide the change around it', () => {
    const s = (cell?: string): RadioSample => ({ at: 0, paths: [], bands: [], ...(cell ? { cell } : {}) });
    const list = [s('123'), s(), s('124')];
    expect(previousWithCell(list, 2)).toBe(list[0]);
    expect(cellChanged(previousWithCell(list, 2), list[2])).toBe(true);
    expect(previousWithCell(list, 1)).toBe(list[0]);
    expect(previousWithCell(list, 0)).toBeUndefined();
  });

  test('one round of answers becomes one sample', () => {
    const items: ScanItem[] = sampleEntries(rm520n()).map((e) => ({ id: e.id, command: e.command, category: e.category, state: 'done', parser: e.parser, response: ok(e.command) }));
    expect(toSample(items, 5)).toEqual({
      at: 5,
      rsrp: -100,
      sinr: 19,
      generation: '5G SA',
      bands: ['n78', 'n8'],
      cell: '101',
      channel: '647424',
      paths: [
        { name: 'PRX', rsrp: -101, sinr: 13 },
        { name: 'DRX', rsrp: -108, sinr: 8 },
        { name: 'RX2', rsrp: -110, sinr: 17 },
        { name: 'RX3', rsrp: -107, sinr: 19 },
      ],
    });
  });
});

describe('summary of a recording', () => {
  test('mean, range and spread, missing values left out', () => {
    expect(stat([10, undefined, 20, 30])).toEqual({ mean: 20, min: 10, max: 30, sd: 8.2, n: 3 });
    expect(stat([undefined])).toBeUndefined();
  });

  test('per path, the most common network type and every band seen', () => {
    const s = (at: number, sinr: number, generation: string, bands: string[], cell: string): RadioSample =>
      ({ at, rsrp: -100, sinr, generation, bands, cell, paths: [{ name: 'PRX', rsrp: -101, sinr }, { name: 'DRX' }] });
    const r = summarise('Roof', [s(0, 10, '5G SA', ['n78'], '101'), s(1000, 20, '5G SA', ['n78', 'n8'], '101'), s(2000, 30, '4G', ['B3'], '102')], 0, { modem: 'RM520N-GL', network: 'Test net' }, 'a');
    expect(r).toMatchObject({
      id: 'a', name: 'Roof', at: '1970-01-01T00:00:00.000Z', seconds: 2, samples: 3, modem: 'RM520N-GL', network: 'Test net',
      generation: '5G SA', bands: ['n78', 'n8', 'B3'], cells: ['101', '102'], sinr: { mean: 20, min: 10, max: 30 },
      paths: [{ name: 'PRX', sinr: { mean: 20 } }, { name: 'DRX' }],
    });
    expect(r.paths[1]).toEqual({ name: 'DRX' });
  });

  test('the CSV has one row per recording and a column pair per path, and quotes what needs it', () => {
    const r = summarise('Window, east', [{ at: 0, rsrp: -100, sinr: 5, bands: ['n78'], cell: '777', paths: [{ name: 'PRX', rsrp: -101, sinr: 4 }] }], 0, {}, 'a');
    const [head, row] = recordingsCsv([r]).trim().split('\n');
    // The cell is a location detail: the shared CSV leaves it out.
    expect(head).not.toMatch(/cell|pci/i);
    expect(row).not.toContain('777');
    expect(head.split(',').slice(-2)).toEqual(['PRX_rsrp_mean_dbm', 'PRX_sinr_mean_db']);
    expect(row.startsWith('"Window, east",1970-01-01T00:00:00.000Z,,,,n78,0,1,-100,')).toBe(true);
    expect(row.endsWith(',-101,4')).toBe(true);
  });
});

describe('the browser store', () => {
  test('keeps the list, and survives what is not a list', () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v) } as unknown as Storage;
    const store = browserStore(storage);
    expect(store.load()).toEqual([]);
    store.save([{ id: 'a', name: 'x', at: '', seconds: 1, samples: 1, bands: [], cells: [], paths: [] }]);
    expect(JSON.parse(data.get(RECORDINGS_KEY)!)[0].name).toBe('x');
    data.set(RECORDINGS_KEY, '{nonsense');
    expect(store.load()).toEqual([]);
    data.set(RECORDINGS_KEY, '[{"id":1},{"id":"b","name":"ok"}]');
    expect(store.load().map((r) => r.id)).toEqual(['b']);
    // Saved before recordings kept their cells.
    expect(store.load()[0].cells).toEqual([]);
  });
});

describe('pointing mode and recording', () => {
  let clock = 0;
  beforeEach(() => {
    vi.useFakeTimers();
    clock = 0;
  });
  afterEach(() => vi.useRealTimers());

  const tester = (send = vi.fn(async (c: string) => ok(c)), store = memoryStore()) => {
    const t = new AntennaTester(send, store, () => ({ modem: 'RM520N-GL', network: 'Test net' }), () => clock);
    return { t, send, store };
  };
  const tick = async (ms: number) => {
    clock += ms;
    await vi.advanceTimersByTimeAsync(ms);
  };

  test('reads once a second and keeps the best values', async () => {
    const { t, send } = tester();
    t.start(sampleEntries(rm520n()));
    await vi.advanceTimersByTimeAsync(0);
    expect(send.mock.calls.map((c) => c[0])).toEqual(['AT+QENG="servingcell"', 'AT+QRSRP', 'AT+QSINR', 'AT+QCAINFO']);
    expect(t.samples.value).toHaveLength(1);
    expect(t.best.value).toEqual({ rsrp: -100, sinr: 19, rsrpCell: '101', sinrCell: '101' });
    await tick(POINT_INTERVAL_MS);
    expect(t.samples.value).toHaveLength(2);
    t.stop();
    await tick(POINT_INTERVAL_MS * 3);
    expect(t.samples.value).toHaveLength(2);
  });

  test('a recording keeps its samples for the chosen time, then saves its summary', async () => {
    const { t, store } = tester();
    t.record('Roof', 3, sampleEntries(rm520n()));
    expect(t.enabled.value).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    for (let i = 0; i < 3; i++) await tick(POINT_INTERVAL_MS);
    expect(t.recording.value).toBeNull();
    expect(t.recordings.value).toHaveLength(1);
    expect(t.recordings.value[0]).toMatchObject({ name: 'Roof', samples: 4, seconds: 3, modem: 'RM520N-GL', generation: '5G SA', bands: ['n78', 'n8'] });
    expect(store.saved).toHaveLength(1);
    // Pointing goes on after the recording.
    expect(t.enabled.value).toBe(true);
  });

  test('a scan in the middle drops the recording and says why', async () => {
    const { t } = tester();
    t.record('Roof', 30, sampleEntries(rm520n()));
    await vi.advanceTimersByTimeAsync(0);
    t.setPaused(true);
    expect(t.recording.value).toBeNull();
    expect(t.recordError.value).toMatch(/interrupted/);
    expect(t.recordings.value).toEqual([]);
  });

  test('a modem that goes away stops pointing', async () => {
    const send = vi.fn(async (c: string): Promise<AtResponse> => ({ command: c, status: 'disconnected', lines: [], durationMs: 0 }));
    const { t } = tester(send);
    t.start(sampleEntries(rm520n()));
    await vi.advanceTimersByTimeAsync(0);
    expect(t.enabled.value).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
  });

  test('recordings can be removed one by one or all at once', () => {
    const r = (id: string): Recording => ({ id, name: id, at: '', seconds: 1, samples: 1, bands: [], cells: [], paths: [] });
    const { t, store } = tester(undefined, memoryStore([r('a'), r('b')]));
    t.remove('a');
    expect(t.recordings.value.map((x) => x.id)).toEqual(['b']);
    t.clear();
    expect(store.load()).toEqual([]);
  });
});
