/**
 * Sound for pointing an antenna: one short beep per reading, higher for a better SINR, so the signal can be
 * followed by ear while turning the antenna; a low double beep when the modem moves to another cell.
 */
import { cellChanged } from './antennaTest';
import type { RadioSample } from './antennaTest';

export interface Tone {
  beep(hz: number, ms: number, delayMs?: number): void;
  close(): void;
}

const SINR_LOW = -10;
const SINR_HIGH = 30;
const HZ_LOW = 300;
const HZ_HIGH = 1500;
const BEEP_MS = 120;
const CELL_HZ = 220;
const CELL_MS = 90;
const CELL_GAP_MS = 140;

/** -10 dB or less is 300 Hz, 30 dB or more 1500 Hz, linear between. */
export function sinrToHz(sinr: number): number {
  const t = Math.min(1, Math.max(0, (sinr - SINR_LOW) / (SINR_HIGH - SINR_LOW)));
  return Math.round(HZ_LOW + t * (HZ_HIGH - HZ_LOW));
}

/** The browser's sound, or undefined where it has none. Create it from a tap: browsers only play sound after one. */
export function webAudioTone(): Tone | undefined {
  const Ctx = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
  if (!Ctx) return undefined;
  const ctx = new Ctx();
  void ctx.resume().catch(() => {});
  return {
    beep(hz, ms, delayMs = 0) {
      // The system may suspend the sound (a call, the tab in the background); the earlier tap still lets it resume.
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
      const start = ctx.currentTime + delayMs / 1000;
      const end = start + ms / 1000;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = hz;
      // A short fade in and out, so the beep does not click.
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.25, start + 0.01);
      gain.gain.setValueAtTime(0.25, end - 0.02);
      gain.gain.linearRampToValueAtTime(0, end);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(end);
    },
    close() {
      void ctx.close().catch(() => {});
    },
  };
}

export class PointingSound {
  private tone: Tone | undefined;
  private active = false;

  constructor(private readonly createTone: () => Tone | undefined) {}

  get on(): boolean {
    return this.active;
  }

  setOn(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    if (on) {
      this.tone = this.createTone();
    } else {
      this.tone?.close();
      this.tone = undefined;
    }
  }

  /** Sounds the newest reading; `prev` is the one before it, to hear a change of cell. */
  play(prev: RadioSample | undefined, next: RadioSample): void {
    if (!this.active || !this.tone) return;
    if (cellChanged(prev, next)) {
      this.tone.beep(CELL_HZ, CELL_MS, 0);
      this.tone.beep(CELL_HZ, CELL_MS, CELL_GAP_MS);
    } else if (next.sinr !== undefined) {
      this.tone.beep(sinrToHz(next.sinr), BEEP_MS, 0);
    }
  }
}
