import { afterEach, describe, expect, test, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import type { VueWrapper } from '@vue/test-utils';
import ActionsPanel from '../../src/ui/ActionsPanel.vue';
import BandStrip from '../../src/ui/BandStrip.vue';
import { buildDashboard } from '../../src/ui/dashboard';
import type { ActionSend } from '../../src/actions/types';
import type { ScanItem } from '../../src/scan/scanner';

const wrappers: VueWrapper[] = [];
afterEach(() => { while (wrappers.length) wrappers.pop()!.unmount(); });

const bandAnswer = (lte: string) => `+QCFG: "band",0x93,${lte},0x0`;
const sendWith = (lte: string): ActionSend => vi.fn(async (command: string) => ({
  command, status: 'ok' as const, durationMs: 1,
  lines: command === 'AT+QCFG="band"' ? [bandAnswer(lte)] : command === 'AT+CPIN?' ? ['+CPIN: READY'] : [],
}));
const item = (lines: string[]): ScanItem => ({
  id: 'qcfg-band', command: 'AT+QCFG="band"', category: 'bands', state: 'done', parser: 'qcfg',
  response: { command: 'AT+QCFG="band"', status: 'ok', lines, durationMs: 1 },
});

function panel(props: Record<string, unknown> = {}) {
  const w = mount(ActionsPanel, {
    props: {
      active: true, connected: true, imported: false, profileId: 'quectel-ec25', firmware: 'EC25EUXGAR08A07M1G', scanning: false,
      send: sendWith('0x1a0080800c5'), begin: () => true, end: () => {}, platform: 'MacIntel', modemKey: 'usb-1', ...props,
    },
  });
  wrappers.push(w);
  return w;
}

describe('band lock in the Actions tab', () => {
  test('the EC25-EUX shows the lock with its current value', async () => {
    const w = panel();
    await flushPromises();
    const row = w.find('[data-action="lte-band"]');
    expect(row.exists()).toBe(true);
    expect(row.text()).toContain('LTE band lock');
    expect(row.text()).toContain('All bands');
  });

  test('another EC25 variant does not see it', async () => {
    const w = panel({ firmware: 'EC25AFAR05A04M4G' });
    await flushPromises();
    expect(w.find('[data-action="lte-band"]').exists()).toBe(false);
  });

  test('a request from the Bands row opens the confirm step for that band, and sends nothing', async () => {
    const send = sendWith('0x1a0080800c5');
    const w = panel({ send });
    await flushPromises();
    await w.setProps({ request: { id: 'lte-band', value: '0x4', seq: 1 } });
    await flushPromises();
    const confirm = w.find('[aria-label="Confirm LTE band lock"]');
    expect(confirm.exists()).toBe(true);
    expect(confirm.text()).toContain('B3 only');
    expect((send as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0])).not.toContain('AT+QCFG="band",0x93,0x4,0x0,1');
  });
});

describe('band lock in the Bands row', () => {
  const bands = (lte: string) => buildDashboard({ startedAt: 't', commandList: [], items: [item([bandAnswer(lte)])] }).bands;

  test('the overview knows a single allowed band as a lock', () => {
    expect(bands('0x4').locked).toBe(3);
    expect(bands('0x1a0080800c5').locked).toBeUndefined();
  });

  test('each band can be locked when the modem allows it', async () => {
    const w = mount(BandStrip, { props: { bands: bands('0x1a0080800c5'), lockable: true } });
    wrappers.push(w);
    const locks = w.findAll('button.lock');
    expect(locks.map((b) => b.attributes('aria-label'))).toContain('Keep the modem on B3');
    await locks.find((b) => b.attributes('aria-label') === 'Keep the modem on B3')!.trigger('click');
    expect(w.emitted('lock')).toEqual([[3]]);
  });

  test('a locked band offers to unlock', async () => {
    const w = mount(BandStrip, { props: { bands: bands('0x4'), lockable: true } });
    wrappers.push(w);
    const unlock = w.find('button.lock.locked');
    expect(unlock.attributes('aria-label')).toBe('B3 is locked: let the modem use all bands');
    await unlock.trigger('click');
    expect(w.emitted('unlock')).toEqual([[]]);
  });

  test('without the band lock, no lock buttons', () => {
    const w = mount(BandStrip, { props: { bands: bands('0x1a0080800c5') } });
    wrappers.push(w);
    expect(w.findAll('button.lock')).toHaveLength(0);
  });
});

describe('APN reset in the Actions tab', () => {
  const withApn = (apn: string): ActionSend => vi.fn(async (command: string) => ({
    command, status: 'ok' as const, durationMs: 1,
    lines: command === 'AT+CGDCONT?' ? [`+CGDCONT: 1,"IP","${apn}","0.0.0.0",0,0,0,0`] : command === 'AT+CPIN?' ? ['+CPIN: READY'] : [],
  }));

  test('"Let the network choose" opens the confirm step for an empty APN of the same type', async () => {
    const send = withApn('internet');
    const w = panel({ send });
    await flushPromises();
    const reset = w.find('[data-action="apn"]').findAll('button').find((b) => b.text() === 'Let the network choose')!;
    expect(reset.attributes('disabled')).toBeUndefined();
    await reset.trigger('click');
    const confirm = w.find('[aria-label="Confirm APN"]');
    expect(confirm.text()).toContain('AT+CGDCONT=1,"IP"');
    expect((send as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]).filter((c) => c.startsWith('AT+CGDCONT='))).toEqual([]);
  });

  test('with no APN set, there is nothing to reset', async () => {
    const w = panel({ send: withApn('') });
    await flushPromises();
    const reset = w.find('[data-action="apn"]').findAll('button').find((b) => b.text() === 'Let the network choose')!;
    expect(reset.attributes('disabled')).toBeDefined();
  });
});

describe('USB mode help', () => {
  test('every USB mode explains itself, and all are offered on a Mac', async () => {
    const w = panel();
    await flushPromises();
    const choices = w.find('[data-action="usb-mode"]').findAll('.choice');
    expect(choices.map((c) => [c.find('button').text(), c.find('.help-q').exists()])).toEqual([
      ['QMI (as delivered)', true], ['ECM', true], ['MBIM', true], ['RNDIS', true],
    ]);
  });
});
