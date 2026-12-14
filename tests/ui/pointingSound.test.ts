import { describe, expect, test } from 'vitest';
import type { RadioSample } from '../../src/ui/antennaTest';
import { PointingSound, sinrToHz } from '../../src/ui/pointingSound';

function fakeTone() {
  const calls: Array<[number, number, number]> = [];
  let closed = false;
  return {
    calls,
    get closed() { return closed; },
    tone: { beep: (hz: number, ms: number, delayMs = 0) => { calls.push([hz, ms, delayMs]); }, close: () => { closed = true; } },
  };
}
const s = (sinr?: number, cell?: string): RadioSample =>
  ({ at: 0, paths: [], bands: [], ...(sinr === undefined ? {} : { sinr }), ...(cell ? { cell } : {}) });

describe('pointing sound', () => {
  test('pitch follows SINR within 300 to 1500 Hz', () => {
    expect(sinrToHz(-20)).toBe(300);
    expect(sinrToHz(-10)).toBe(300);
    expect(sinrToHz(10)).toBe(900);
    expect(sinrToHz(30)).toBe(1500);
    expect(sinrToHz(45)).toBe(1500);
  });

  test('off by default, then one beep per sample', () => {
    const f = fakeTone();
    const snd = new PointingSound(() => f.tone);
    expect(snd.on).toBe(false);
    snd.play(undefined, s(10));
    expect(f.calls).toEqual([]);
    snd.setOn(true);
    snd.play(undefined, s(10));
    expect(f.calls).toEqual([[900, 120, 0]]);
  });

  test('a cell change plays the low double beep instead', () => {
    const f = fakeTone();
    const snd = new PointingSound(() => f.tone);
    snd.setOn(true);
    snd.play(s(10, '101'), s(12, '102'));
    expect(f.calls).toEqual([[220, 90, 0], [220, 90, 140]]);
  });

  test('no SINR, no beep; switching off closes the sound', () => {
    const f = fakeTone();
    const snd = new PointingSound(() => f.tone);
    snd.setOn(true);
    snd.play(undefined, s());
    expect(f.calls).toEqual([]);
    snd.setOn(false);
    expect(f.closed).toBe(true);
    expect(snd.on).toBe(false);
  });

  test('a browser without audio stays silent', () => {
    const snd = new PointingSound(() => undefined);
    snd.setOn(true);
    expect(() => snd.play(undefined, s(10))).not.toThrow();
  });
});
