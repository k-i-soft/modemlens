import { describe, expect, test } from 'vitest';
import { ScreenWakeLock } from '../../src/ui/wakeLock';

function fakeApi(opts: { refuse?: boolean } = {}) {
  const log: string[] = [];
  const sentinels: Array<{ released: boolean; fire: () => void }> = [];
  const api = {
    async request(type: 'screen') {
      log.push(`request ${type}`);
      if (opts.refuse) throw new Error('NotAllowedError');
      const listeners: Array<() => void> = [];
      const s = {
        released: false,
        async release() { if (!s.released) { s.released = true; log.push('release'); listeners.forEach((f) => f()); } },
        addEventListener(_t: 'release', fn: () => void) { listeners.push(fn); },
        fire() { s.released = true; listeners.forEach((f) => f()); },
      };
      sentinels.push(s);
      return s;
    },
  };
  return { api, log, sentinels };
}

describe('screen wake lock', () => {
  test('takes the lock once while wanted and lets go when no longer wanted', async () => {
    const { api, log } = fakeApi();
    const lock = new ScreenWakeLock(api);
    await lock.set(true);
    await lock.set(true);
    expect(lock.held).toBe(true);
    await lock.set(false);
    expect(lock.held).toBe(false);
    expect(log).toEqual(['request screen', 'release']);
  });

  test('takes it back after the browser let go, as when the page was hidden', async () => {
    const { api, log, sentinels } = fakeApi();
    const lock = new ScreenWakeLock(api);
    await lock.set(true);
    sentinels[0].fire();
    expect(lock.held).toBe(false);
    await lock.set(true);
    expect(lock.held).toBe(true);
    expect(log).toEqual(['request screen', 'request screen']);
  });

  test('a quick on and off ends with no lock', async () => {
    const { api } = fakeApi();
    const lock = new ScreenWakeLock(api);
    void lock.set(true);
    await lock.set(false);
    expect(lock.held).toBe(false);
  });

  test('a refusal or a browser without the API changes nothing', async () => {
    const refused = new ScreenWakeLock(fakeApi({ refuse: true }).api);
    await expect(refused.set(true)).resolves.toBeUndefined();
    expect(refused.held).toBe(false);
    const none = new ScreenWakeLock(undefined);
    expect(none.supported).toBe(false);
    await none.set(true);
    expect(none.held).toBe(false);
  });
});
