import { SLOW_WRITE_MS, capture } from './ec200a';
import type { ActionDefinition } from './types';

export const RM520N_PROFILE_ID = 'quectel-rm520n';

/**
 * Only the two modes that keep the AT ports where they are: QMI as delivered, and ECM, which a Mac and Linux
 * use as a network adapter without a driver. MBIM and RNDIS reorder the USB interfaces, and no write has
 * run on this model yet, so each step takes the second confirmation.
 */
export const RM520N_ACTIONS: ActionDefinition[] = [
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
        warning: 'Takes effect after a restart. A Mac has no driver for QMI, so the modem then gives this computer no network connection.',
      },
      {
        value: '1',
        label: 'ECM',
        command: 'AT+QCFG="usbnet",1',
        warning: 'Takes effect after a restart. The modem then appears as a network adapter on a Mac or Linux computer, and the AT ports stay where they are. The computer may start using it for internet traffic.',
        afterSuccess: 'Restart the modem below. Afterwards it should show up as a network adapter; if it gets no address, the SIM may need an APN.',
      },
    ],
    needsRestart: true,
    verified: false,
    warning: '',
  },
  {
    id: 'restart',
    kind: 'trigger',
    label: 'Restart',
    summary: 'Restarts the modem.',
    choices: [{ value: 'restart', label: 'Restart', command: 'AT+CFUN=1,1' }],
    needsRestart: false,
    verified: false,
    warning: 'The connection to the modem drops. Reconnect when it is back.',
    timeoutMs: SLOW_WRITE_MS,
  },
];
