import { describe, expect, test } from 'vitest';
import { parseResponse } from '../../src/parse';
import { buildDashboard } from '../../src/ui/dashboard';
import type { ScanItem } from '../../src/scan/scanner';

const answer = (...lines: string[]) => ({ command: 'AT+QENG="neighbourcell"', status: 'ok' as const, lines, durationMs: 1 });
const values = (...lines: string[]) => {
  const f = parseResponse('qeng_neighbour', answer(...lines)) ?? [];
  const get = (k: string) => f.filter((x) => x.key.endsWith(k)).map((x) => Number(x.value));
  return { rsrp: get('_rsrp_dbm'), rsrq: get('_rsrq_db') };
};

describe('neighbour cell columns', () => {
  // The EC25 (EC25EUXGAR08A07M1G) gives RSRQ before RSRP; the EC200A and RM520N give RSRP first.
  test('an EC25 line, RSRQ first, is read the right way round', () => {
    expect(values(
      '+QENG: "neighbourcell intra","LTE",3300,123,-6,-94,-68,-20,39,7,16,12,62',
      '+QENG: "neighbourcell inter","LTE",1601,124,-20,-108,-74,-20,39,5,0,14',
    )).toEqual({ rsrp: [-94, -108], rsrq: [-6, -20] });
  });

  test('a line with RSRP first stays as it is', () => {
    expect(values('+QENG: "neighbourcell intra","LTE",1300,201,-78,-8,-55,14,0,0,0,0')).toEqual({ rsrp: [-78], rsrq: [-8] });
  });

  test('the placeholder for a frequency without a cell is still skipped in either order', () => {
    expect(values('+QENG: "neighbourcell inter","LTE",1850,65535,-140,-20,-,-,0,20,22,6')).toEqual({ rsrp: [], rsrq: [] });
    expect(values('+QENG: "neighbourcell inter","LTE",1850,247,-20,-140,-,-,0,20,22,6')).toEqual({ rsrp: [], rsrq: [] });
  });

  test('the overview shows the EC25 neighbours with their real RSRP', () => {
    const item: ScanItem = { id: 'qeng-neighbour', command: 'AT+QENG="neighbourcell"', category: 'signal', state: 'done', parser: 'qeng_neighbour',
      response: answer('+QENG: "neighbourcell intra","LTE",3300,123,-6,-94,-68,-20,39,7,16,12,62') };
    const [n] = buildDashboard({ startedAt: 't', commandList: [], items: [item] }).neighbours;
    expect([n.rsrp, n.rsrq, n.rating]).toEqual([-94, -6, 'fair']);
  });
});
