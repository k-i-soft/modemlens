import { SLOW_WRITE_MS, capture } from './ec200a';
import type { AtResponse } from '../at/engine';
import type { ActionDefinition } from './types';

/** Rule 0 of the modem's router: data profile, VLAN, passthrough mode, automatic connection. */
export function parseMpdnRule(r: AtResponse): string | null {
  if (r.status !== 'ok') return null;
  for (const line of r.lines) {
    const m = /^\+QMAP:\s*"MPDN_rule"\s*,\s*0\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(line.trim());
    if (!m) continue;
    const [, profile, , ippt, auto] = m;
    if (profile === '0' || auto === '0') return 'none';
    if (ippt === '0') return 'nat';
    return ippt === '1' ? 'passthrough' : `ippt-${ippt}`;
  }
  return null;
}

/**
 * Deletes rule 0 first, so that a rule in place is replaced. The module refuses this when rule 0 is empty
 * (firmware RM520NGLAAR03A01M4G, 2026-12-09), which is why it is a clearing step.
 */
const CLEAR_RULE = 'AT+QMAP="MPDN_rule",0';

export const RM520N_PROFILE_ID = 'quectel-rm520n';

/**
 * USB mode: only the two modes that keep the AT ports where they are: QMI as delivered, and ECM, which a Mac and Linux
 * use as a network adapter without a driver. MBIM and RNDIS reorder the USB interfaces, and no write has
 * run on this model yet, so each step takes the second confirmation.
 */
export const RM520N_ACTIONS: ActionDefinition[] = [
  {
    id: 'data-path',
    kind: 'choice',
    label: 'Data path',
    summary: 'Whether mobile data goes over USB, or to the Ethernet port of a board such as the Waveshare 5G M.2 to Gigabit ETH.',
    read: { command: 'AT+QCFG="data_interface"', parse: (r) => capture(r, /^\+QCFG:\s*"?data_interface"?\s*,\s*(\d+)/i) },
    choices: [
      {
        value: '0',
        label: 'USB',
        command: 'AT+QCFG="data_interface",0,0',
        then: ['AT+QCFG="pcie/mode",0'],
        warning: 'Takes effect after a restart. The Ethernet port then stays without data, and the USB mode below decides how this computer gets it.',
      },
      {
        value: '1',
        label: 'Ethernet',
        command: 'AT+QCFG="data_interface",1,0',
        then: ['AT+QCFG="pcie/mode",1', 'AT+QETH="eth_driver","r8125",1', 'AT+QMAPWAC=1'],
        warning: 'Takes effect after a restart. Data then goes to the Ethernet chip (RTL8125) of the board and no longer over USB, and the modem connects by itself after every start. Without such a board the modem has no data path until this is set back to USB. The AT commands stay on USB.',
        afterSuccess: 'Check the Ethernet address below, then restart the modem.',
      },
    ],
    needsRestart: true,
    verified: false,
    warning: '',
  },
  {
    id: 'eth-address',
    kind: 'choice',
    label: 'Ethernet address',
    summary: 'What a device on the Ethernet port gets once the data path is Ethernet.',
    read: { command: 'AT+QMAP="MPDN_rule"', parse: parseMpdnRule },
    valueLabels: { none: 'No rule: no automatic connection' },
    choices: [
      {
        value: 'nat',
        label: 'Router mode',
        clearFirst: CLEAR_RULE,
        command: 'AT+QMAP="MPDN_rule",0,1,0,0,1',
        warning: 'The device on the Ethernet port gets a private address from the modem, which shares its connection like a home router.',
      },
      {
        value: 'passthrough',
        label: 'Carrier address on the device',
        clearFirst: CLEAR_RULE,
        command: 'AT+QMAP="MPDN_rule",0,1,0,1,1,"FF:FF:FF:FF:FF:FF"',
        strongWarning: true,
        warning: "The device on the Ethernet port gets the carrier address directly. The modem's own protection is gone, and inbound connections are limited only by the carrier and that device's firewall. Suits a router behind the modem.",
      },
    ],
    needsRestart: true,
    verified: false,
    warning: '',
    // The rule is read back once the modem has applied it.
    settle: { attempts: 4, delayMs: 1000 },
    timeoutMs: SLOW_WRITE_MS,
  },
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
