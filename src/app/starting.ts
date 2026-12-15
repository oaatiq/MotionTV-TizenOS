// The start-up screen, as Android MotionTV's (ui/startup/StartingScreen.kt, AppViewModel.start): the
// name, and under it a gently pulsing line, "Starting television…" while the channels saved on the TV
// are read, "Preparing television…" once they have to be downloaded, with what the download is doing
// under it. A first download is waited for 20 s at most (FIRST_LOAD_WAIT_MS); then TV opens, with
// Settings reachable, while it carries on, and the channel is tuned when it lands.

import { Key } from '../platform/keys';
import { Screen, esc, refresh, currentScreen } from './screen';
import { WatchScreen } from './live';

export var FIRST_LOAD_WAIT_MS = 20000;

export class StartingScreen implements Screen {
  scaledText = true;
  private message = 'Starting television…';
  private step = '';
  private timer: any = null;
  private done = false;

  constructor(private watch: WatchScreen, private toTv: () => void) {}

  enter(): void {
    this.message = 'Starting television…';
    this.step = '';
    this.done = false;
  }

  /** The settings are in (config.local.json read): the channels are prepared, and TV opens. */
  begin(): void {
    var self = this;
    clearTimeout(this.timer);
    this.timer = setTimeout(function () { self.finish(); }, FIRST_LOAD_WAIT_MS);
    this.watch.prepare(function (step) {
      // Only a download says what it is doing: the list saved on the TV is read without a word.
      self.message = 'Preparing television…';
      self.step = step;
      refresh();
    }, function () { self.finish(); });
  }

  leave(): void {
    clearTimeout(this.timer);
  }

  private finish(): void {
    if (this.done) return;
    this.done = true;
    clearTimeout(this.timer);
    if (currentScreen() === this) this.toTv();
  }

  render(): string {
    return '<div class="mtv-starting"><div class="mtv-starting-name">MotionTV</div>' +
      '<div class="mtv-starting-message">' + esc(this.message) + '</div>' +
      (this.step ? '<div class="mtv-starting-step">' + esc(this.step) + '</div>' : '') + '</div>';
  }

  /** Nothing to press on the way in: the keys wait for TV (Android handles none in STARTING). */
  key(_k: Key): boolean {
    return true;
  }
}
