/**
 * Keeps the screen on while a modem is connected, so a tablet or phone does not sleep and drop the USB
 * connection in the middle of a scan or a live reading. Uses the Screen Wake Lock API where the browser has it.
 * The browser lets go of the lock by itself when the page is hidden; `set(true)` again takes it back.
 */

interface Sentinel { released: boolean; release(): Promise<void>; addEventListener(type: 'release', fn: () => void): void }
interface WakeLockApi { request(type: 'screen'): Promise<Sentinel> }

export class ScreenWakeLock {
  private sentinel: Sentinel | undefined;
  private wanted = false;
  private pending: Promise<void> | undefined;

  constructor(private readonly api: WakeLockApi | undefined) {}

  get supported(): boolean { return this.api !== undefined; }
  get held(): boolean { return this.sentinel !== undefined && !this.sentinel.released; }

  /** Holds the lock while `wanted` is true. Call again after the page becomes visible. */
  set(wanted: boolean): Promise<void> {
    this.wanted = wanted;
    this.pending = (this.pending ?? Promise.resolve()).then(() => this.apply());
    return this.pending;
  }

  private async apply(): Promise<void> {
    if (!this.api) return;
    if (this.wanted && !this.held) {
      try {
        const s = await this.api.request('screen');
        s.addEventListener('release', () => { if (this.sentinel === s) this.sentinel = undefined; });
        this.sentinel = s;
        // Let go at once if the wish changed while the request was out.
        if (!this.wanted) await this.drop();
      } catch {
        // Refused: page hidden, battery saver, or a policy. The screen then sleeps as usual.
      }
    } else if (!this.wanted && this.held) {
      await this.drop();
    }
  }

  private async drop(): Promise<void> {
    const s = this.sentinel;
    this.sentinel = undefined;
    try { await s?.release(); } catch { /* already gone */ }
  }
}

/** The browser's wake lock, or one that does nothing where the browser has none. */
export function browserWakeLock(): ScreenWakeLock {
  return new ScreenWakeLock((globalThis.navigator as { wakeLock?: WakeLockApi } | undefined)?.wakeLock);
}
