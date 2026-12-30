import { capture } from './ec200a';
import type { ActionChoice, ActionDefinition } from './types';
import { ACTIONS, SLOW_WRITE_MS } from './ec200a';
import type { ActionId } from './types';

export const EC25_PROFILE_ID = 'quectel-ec25';

/** The EC25-EUX as it ships: GSM/WCDMA mask, LTE mask (B1 3 7 8 20 28 38 40 41), TD-SCDMA mask. Read from a real module. */
const EUX = { gw: '0x93', lte: '0x1a0080800c5', tds: '0x0', bands: [1, 3, 7, 8, 20, 28, 38, 40, 41] };

/** Bit n-1 of the LTE mask is band n. */
export function lteMaskOf(band: number): string {
  return `0x${(1n << BigInt(band - 1)).toString(16)}`;
}

/** The band a mask allows when it allows exactly one, else undefined. */
export function lockedBandOf(mask: string | undefined): number | undefined {
  if (mask === undefined || !/^0x[0-9a-f]+$/i.test(mask)) return undefined;
  const bits = BigInt(mask);
  if (bits === 0n || (bits & (bits - 1n)) !== 0n) return undefined;
  return bits.toString(2).length;
}

/** The LTE mask of AT+QCFG="band", without leading zeros, as the choices write it. */
function parseLteMask(r: Parameters<NonNullable<ActionDefinition['read']>['parse']>[0]): string | null {
  const hex = capture(r, /^\+QCFG:\s*"?band"?\s*,\s*0x[0-9a-f]+\s*,\s*0x([0-9a-f]+)/i);
  return hex === null ? null : `0x${BigInt(`0x${hex}`).toString(16)}`;
}

// 3G stays allowed in every choice, so a band that disappears leaves the modem on 3G, not without service.
// The EC25 reads the masks back with 0x but answers ERROR to a write with it: the write takes bare hex.
const bare = (mask: string): string => mask.replace(/^0x/i, '');
const write = (lte: string): string => `AT+QCFG="band",${bare(EUX.gw)},${bare(lte)},${bare(EUX.tds)},1`;

const choices: ActionChoice[] = [
  { value: EUX.lte, label: 'All bands', command: write(EUX.lte), warning: 'The modem may use every 4G band again, as delivered.' },
  ...EUX.bands.map((band): ActionChoice => ({ value: lteMaskOf(band), label: `B${band} only`, command: write(lteMaskOf(band)) })),
];

/**
 * An EC200A setting whose command the EC25 shares. Only the values tried on an EC25 take one confirmation:
 * written, read back and set back on an EC25-EUX (EC25EUXGAR08A07M1G) on 2026-12-15.
 */
function shared(id: ActionId, tried: string[], own: Partial<ActionDefinition> = {}): ActionDefinition {
  const a = ACTIONS.find((x) => x.id === id)!;
  return { ...a, verified: true, choices: a.choices.map((c) => ({ ...c, verified: tried.includes(c.value) })), ...own };
}

const roaming = shared('roaming', ['1', '2']);

const lteBand: ActionDefinition = {
  id: 'lte-band',
  kind: 'choice',
  label: 'LTE band lock',
  summary: 'Keeps the modem on one 4G band, or lets it use all of them.',
  read: { command: 'AT+QCFG="band"', parse: parseLteMask },
  choices,
  needsRestart: false,
  // Tested on an EC25-EUX (EC25EUXGAR08A07M1G) on 2026-12-15: B3 only moved it to band 3, All bands set it back.
  verified: true,
  warning: 'The modem keeps this band, also after a restart, until it is set back to all bands. Where the band is gone, it falls back to 3G.',
  firmware: { prefix: 'EC25EUX', variant: 'EC25-EUX' },
  valueLabels: {},
};

export const EC25_ACTIONS: ActionDefinition[] = [
  // The EC25 attaches to 4G with this APN, so a new one counts from the next network search.
  shared('apn', [], { apnResetVerified: true, afterSuccess: 'Search for a network or restart the modem for the new APN to be used.' }),
  shared('radio', ['1', '4']),
  {
    id: 'usb-mode',
    kind: 'choice',
    label: 'USB mode',
    summary: 'How the modem presents its network connection to the computer.',
    read: { command: 'AT+QCFG="usbnet"', parse: (r) => capture(r, /^\+QCFG:\s*"?usbnet"?\s*,\s*(\d+)/i) },
    choices: [
      {
        value: '0',
        label: 'QMI (as delivered)',
        command: 'AT+QCFG="usbnet",0',
        verified: true,
        warning: 'Takes effect after a restart. A Mac has no driver for QMI, so the modem then gives this computer no network connection.',
      },
      {
        value: '1',
        label: 'ECM',
        command: 'AT+QCFG="usbnet",1',
        verified: true,
        warning: 'Takes effect after a restart. The modem then appears as a network adapter on a Mac or Linux computer, and the computer may start using it for internet traffic.',
        afterSuccess: 'Restart the modem below. Afterwards it should show up as a network adapter.',
      },
      // Not tried on an EC25. On Quectel's Qualcomm modules MBIM and RNDIS reorder the USB interfaces.
      {
        value: '2',
        label: 'MBIM',
        command: 'AT+QCFG="usbnet",2',
        verified: false,
        strongWarning: true,
        warning: 'Takes effect after a restart. macOS has no driver for MBIM, so on a Mac the modem then gives no network connection. The USB ports move: if this tool no longer reaches the modem afterwards, set it back from a Windows or Linux computer.',
      },
      {
        value: '3',
        label: 'RNDIS',
        command: 'AT+QCFG="usbnet",3',
        verified: false,
        strongWarning: true,
        warning: 'Takes effect after a restart. macOS has no driver for RNDIS, so on a Mac the modem then gives no network connection. The USB ports move: if this tool no longer reaches the modem afterwards, set it back from a Windows or Linux computer.',
      },
    ],
    needsRestart: true,
    // Written and read back both ways on 2026-12-15. After a restart in ECM a Mac saw the modem as a network
    // adapter and got a private address from it.
    verified: true,
    warning: '',
  },
  shared('network-mode', ['0', '3']),
  lteBand,
  { ...roaming, choices: [...roaming.choices, { value: '255', label: 'Automatic', command: 'AT+QCFG="roamservice",255,1', verified: true }] },
  shared('time-zone', ['0', '1']),
  {
    id: 'network-search',
    kind: 'command',
    label: 'Search for a network',
    summary: 'Makes the modem look for a network again, for when it stays on 3G or keeps searching.',
    choices: [{ value: 'search', label: 'Search for a network', command: 'AT+COPS=0' }],
    needsRestart: false,
    // Tested on an EC25-EUX on 2026-12-15: it answered OK at once and started a full search.
    verified: true,
    needsSimReady: true,
    warning: 'The connection to the network may drop for up to three minutes while the modem searches. No setting changes.',
    // In automatic mode the EC25 answers at once and searches afterwards; coming from manual selection it may
    // answer only once it is registered, which can take up to three minutes.
    timeoutMs: 180_000,
    afterSuccess: 'The modem is searching for a network again. Scan again in a minute to see where it is.',
  },
  {
    id: 'restart',
    kind: 'trigger',
    label: 'Restart',
    summary: 'Restarts the modem.',
    choices: [{ value: 'restart', label: 'Restart', command: 'AT+CFUN=1,1' }],
    needsRestart: false,
    // Tested on an EC25-EUX on 2026-12-15: it left the USB bus and answered again shortly after.
    verified: true,
    warning: 'The connection to the modem drops. Reconnect when it is back.',
    timeoutMs: SLOW_WRITE_MS,
  },
];
