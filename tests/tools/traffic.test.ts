import { describe, expect, test } from 'vitest';
import { COUNTER_READ, COUNTER_RESET, counterDialect, formatBytes, NR_COUNTER_READ, NR_COUNTER_RESET, rates, readCounter, resetCounter, routedThroughModem } from '../../src/tools/traffic';
import { fakeIo } from './fakeIo';

describe('modem data counter', () => {
  test('reads sent and received bytes, in the order the EC200A gives them', async () => {
    // Measured on an EC200A: during a 1 MB download the second number grew by 1 044 149.
    const { io } = fakeIo({ [COUNTER_READ]: { lines: ['+QGDCNT: 366856,5914602'] } });
    expect(await readCounter(io)).toEqual({ sent: 366856, received: 5914602 });
  });

  test('a refusal or a garbled answer is no counter', async () => {
    expect(await readCounter(fakeIo({}).io)).toBeNull();
    expect(await readCounter(fakeIo({ [COUNTER_READ]: { lines: ['+QGDCNT: x,y'] } }).io)).toBeNull();
  });

  test('rates come from the difference between two readings', () => {
    const r = rates([
      { at: 0, sent: 1000, received: 10_000 },
      { at: 1000, sent: 3500, received: 260_000 },
      { at: 3000, sent: 3500, received: 260_000 },
    ]);
    expect(r).toEqual([
      { at: 1000, downMbps: 2, upMbps: 0.02 },
      { at: 3000, downMbps: 0, upMbps: 0 },
    ]);
  });

  test('a counter that went back, after a reset, is no negative speed', () => {
    const r = rates([
      { at: 0, sent: 5000, received: 900_000 },
      { at: 1000, sent: 0, received: 125_000 },
      { at: 2000, sent: 0, received: 250_000 },
    ]);
    expect(r).toEqual([{ at: 2000, downMbps: 1, upMbps: 0 }]);
  });

  test.each([
    [0, '0 B'],
    [999, '999 B'],
    [1500, '1.5 kB'],
    [344_962, '345 kB'],
    [5_914_602, '5.9 MB'],
    [123_456_789, '123 MB'],
    [4_870_453_000, '4.87 GB'],
  ])('%d bytes read as %s', (n, s) => {
    expect(formatBytes(n)).toBe(s);
  });

  test.each([
    // The test downloaded 6.1 MB.
    [6_100_000, 6_350_000, true],
    [6_100_000, 4_000, false],
    [6_100_000, 3_000_000, undefined],
    // Too little to say anything.
    [200_000, 0, undefined],
  ] as const)('a test of %d bytes with %d counted by the modem: through the modem %s', (test, counted, expected) => {
    expect(routedThroughModem(test, counted)).toBe(expected);
  });

  test('reset sends the one write and reads the counter back', async () => {
    const { io, commands } = fakeIo({
      [COUNTER_RESET]: {},
      [COUNTER_READ]: { lines: ['+QGDCNT: 0,0'] },
    });
    const out = await resetCounter(io);
    expect(commands()).toEqual([COUNTER_RESET, COUNTER_READ]);
    expect(out.tone).toBe('ok');
    expect(out.counter).toEqual({ sent: 0, received: 0 });
  });

  test('a reset the modem refuses says so', async () => {
    const out = await resetCounter(fakeIo({ [COUNTER_RESET]: { status: 'error', errorDetail: '+CME ERROR: 3' } }).io);
    expect(out.tone).toBe('bad');
    expect(out.message).toContain('refused');
  });

  test('a reset that the read-back does not show is a warning, not a success', async () => {
    const out = await resetCounter(fakeIo({ [COUNTER_RESET]: {}, [COUNTER_READ]: { lines: ['+QGDCNT: 366856,5914602'] } }).io);
    expect(out.tone).toBe('warn');
  });
});

describe('the 5G counter of the RM520N', () => {
  test('the RM520N reads both counters, other Quectels one', () => {
    expect(counterDialect('quectel-rm520n')).toBe('quectel-nr');
    expect(counterDialect('quectel-ec200a')).toBe('quectel');
    expect(counterDialect('simcom-sim7000')).toBeUndefined();
  });

  test('both counters are added up', async () => {
    const { io } = fakeIo({
      [COUNTER_READ]: { lines: ['+QGDCNT: 1000,20000'] },
      [NR_COUNTER_READ]: { lines: ['+QGDNRCNT: 300,4000'] },
    });
    expect(await readCounter(io, 'quectel-nr')).toEqual({ sent: 1300, received: 24000 });
  });

  test('a refused 5G counter adds nothing, a refused first counter means no counter', async () => {
    expect(await readCounter(fakeIo({ [COUNTER_READ]: { lines: ['+QGDCNT: 1000,20000'] } }).io, 'quectel-nr')).toEqual({ sent: 1000, received: 20000 });
    expect(await readCounter(fakeIo({ [NR_COUNTER_READ]: { lines: ['+QGDNRCNT: 300,4000'] } }).io, 'quectel-nr')).toBeNull();
  });

  test('a reset sets both to zero', async () => {
    const { io, sent } = fakeIo({
      [COUNTER_RESET]: {}, [NR_COUNTER_RESET]: {},
      [COUNTER_READ]: { lines: ['+QGDCNT: 0,0'] }, [NR_COUNTER_READ]: { lines: ['+QGDNRCNT: 0,0'] },
    });
    const out = await resetCounter(io, 'quectel-nr');
    expect(out.tone).toBe('ok');
    expect(out.shown).toBe('AT+QGDCNT=0, AT+QGDNRCNT=0');
    expect(sent.map((s) => s.command)).toEqual([COUNTER_RESET, NR_COUNTER_RESET, COUNTER_READ, NR_COUNTER_READ]);
  });
});
