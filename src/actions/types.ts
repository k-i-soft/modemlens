import type { AtResponse } from '../at/engine';

export type ActionId =
  | 'apn' | 'data' | 'data-context' | 'app-data' | 'radio' | 'usb-mode' | 'nat' | 'network-mode' | 'lte-mode'
  | 'psm' | 'edrx' | 'roaming' | 'time-zone' | 'restart' | 'data-path' | 'eth-address' | 'lte-band' | 'network-search';

/** How an action is operated: pick from fixed values, type an APN, or just trigger it. */
/** trigger: restarts the modem. command: a one-shot order that changes no setting and keeps the modem connected. */
export type ActionKind = 'choice' | 'apn' | 'trigger' | 'command';

export interface ActionChoice {
  value: string;
  label: string;
  /**
   * Sent before `command` to remove an old setting. An ERROR here means there was nothing to remove,
   * so it does not stop the change.
   */
  clearFirst?: string;
  /** The complete command for this value, so that nothing else can be written for it. */
  command: string;
  /** Further fixed commands sent after `command`, in this order. Each must be accepted before the next goes out. */
  then?: string[];
  /** Overrides the action's own `verified` for this value. */
  verified?: boolean;
  /** What happens, in plain words. Overrides the action's own warning. */
  warning?: string;
  /** Show the warning prominently: it changes how exposed the computer is. */
  strongWarning?: boolean;
  /** Added to the outcome once this value is confirmed. */
  afterSuccess?: string;
}

export interface ActionRead {
  /** A read form only. */
  command: string;
  /** The current value, or null when the answer cannot be understood. */
  parse: (response: AtResponse) => string | null;
}

export interface ActionDefinition {
  id: ActionId;
  kind: ActionKind;
  label: string;
  /** One line under the label. */
  summary: string;
  /** Absent when there is nothing to read, as for a restart. */
  read?: ActionRead;
  /** Empty for the APN, whose value is typed and validated. */
  choices: ActionChoice[];
  needsRestart: boolean;
  verified: boolean;
  warning: string;
  /** How long the write may take. The engine's default applies when absent. */
  timeoutMs?: number;
  /** Some settings show up in the read-back a moment after the write is accepted. */
  settle?: { attempts: number; delayMs: number };
  /** Off unless the SIM is ready. */
  needsSimReady?: boolean;
  /** Off while the radio is off. */
  needsRadioOn?: boolean;
  /** Only offered while the modem presents a network over USB. */
  needsNetworkUsbMode?: boolean;
  /** Said after a confirmed change, when there is a next step to take. */
  afterSuccess?: string;
  /** APN only: the reset to no APN has been tried on this modem. */
  apnResetVerified?: boolean;
  /** Only for the firmware that starts so: the choices fit that variant alone. */
  firmware?: { prefix: string; variant: string };
  /** Names for read values that are not one of the choices. */
  valueLabels?: Record<string, string>;
}

/** Sends one command through the AT engine. */
export type ActionSend = (command: string, opts?: { timeoutMs?: number }) => Promise<AtResponse>;
