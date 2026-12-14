// Port of FluxTV's ChannelSteps.kt: where ▲ ▼ and CH+ CH− go, and which presses tune.
//
// A lone step tunes at once. A quick run of steps (three presses of CH+ within 400 ms of each other,
// or a key held down) only shows each channel's banner as it comes and tunes the one it stops on,
// once no step has come for 400 ms (700 ms for a key held down). Each tune opens a connection to the
// provider, and an account allowed one stream at a time can be refused while the provider is still
// closing the last one.

export var QUICK_STEP_MS = 400;
export var HELD_STEP_WAIT_MS = 700;

/** The index [direction] steps to from [current] in a list of [count], round from the last to the first. */
export function stepFrom(count: number, current: number, direction: number): number {
  if (count <= 0) return -1;
  if (current < 0 || current >= count) return 0;
  return (((current + direction) % count) + count) % count;
}

/** Tells a step that is one of a quick run from a lone one. */
export class StepRun {
  private lastStepAtMs: number | null = null;

  constructor(private quickMs: number) {}

  /** A step at [nowMs]; [held]: from a key held down. Whether it is part of a run. */
  step(nowMs: number, held: boolean): boolean {
    var last = this.lastStepAtMs;
    this.lastStepAtMs = nowMs;
    return held || (last !== null && nowMs - last < this.quickMs);
  }
}

/**
 * The pace of a channel key held down: the press steps one channel at once, then nothing for two
 * seconds, so that a press held a little long goes one channel; then a step every half second, five
 * a second from four seconds, ten a second from six. Timed from the key's repeats, not counted
 * from them, so the pace is the same whatever the remote's repeat rate.
 */
export class HeldZapPace {
  static FIRST_STEP_AFTER_MS = 2000;
  static FASTER_AFTER_MS = 4000;
  static FASTEST_AFTER_MS = 6000;

  private pressedAtMs = 0;
  private nextStepAtMs = Number.MAX_VALUE;

  static gapMs(heldMs: number): number {
    if (heldMs < HeldZapPace.FASTER_AFTER_MS) return 500;
    if (heldMs < HeldZapPace.FASTEST_AFTER_MS) return 200;
    return 100;
  }

  /** The key went down at [nowMs] (its first press): the step it makes is the caller's. */
  pressed(nowMs: number): void {
    this.pressedAtMs = nowMs;
    this.nextStepAtMs = nowMs + HeldZapPace.FIRST_STEP_AFTER_MS;
  }

  /** A repeat of the key held down, at [nowMs]: whether it steps a channel now. */
  repeat(nowMs: number): boolean {
    if (nowMs < this.nextStepAtMs) return false;
    var gap = HeldZapPace.gapMs(nowMs - this.pressedAtMs);
    this.nextStepAtMs = Math.max(this.nextStepAtMs + gap, nowMs + gap / 2);
    return true;
  }

  /** Whether, held until [nowMs], the steps come too fast to read a banner. */
  fast(nowMs: number): boolean {
    return nowMs - this.pressedAtMs >= HeldZapPace.FASTER_AFTER_MS;
  }
}
