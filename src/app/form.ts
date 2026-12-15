// The focus and the text fields of a screen of Settings drawn from HTML: what the remote can reach,
// found anew at each draw (Compose's focus order), ▲ ▼ between lines and ◀ ▶ along one, OK on the part
// in focus; a field takes the TV's keyboard on OK, Done keeps what was typed, Back drops it
// (FluxTextField). As playlistsUi.ts does for Playlists, for the other parts of Settings.

import { Key } from '../platform/keys';
import { esc, refresh } from './screen';

interface Spot {
  id: string;
  line: number;
  ok: () => void;
}

export interface FormField {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  /** Dots for what is typed (a PIN). */
  password?: boolean;
  /** Digits only (KeyboardType.NumberPassword): the TV shows its number keyboard. */
  digits?: boolean;
  max?: number;
  /** Width in px. */
  width?: number;
  /** An icon (svg) at the start of the box. */
  icon?: string;
  set: (value: string) => void;
  /** The keyboard's Done, after [set]. */
  done?: () => void;
}

export class Form {
  focus = '';
  private spots: Spot[] = [];
  private drawing: Spot[] = [];
  private line = -1;
  private typing: FormField | null = null;

  /** Starts a draw: the parts are found again as the HTML is made. */
  begin(): void {
    this.drawing = [];
    this.line = -1;
  }

  /** Ends a draw; the focus goes to the first part when the one it was on is gone. */
  end(): void {
    this.spots = this.drawing;
    var found = false;
    for (var i = 0; i < this.spots.length; i++) if (this.spots[i].id === this.focus) found = true;
    if (!found && this.spots.length) this.focus = this.spots[0].id;
  }

  /** A part the remote can reach; [beside]: on the line of the one before. True while it has the focus. */
  at(id: string, ok: () => void, beside?: boolean): boolean {
    if (!beside || this.line < 0) this.line++;
    this.drawing.push({ id: id, line: this.line, ok: ok });
    return id === this.focus;
  }

  isTyping(): boolean {
    return this.typing !== null;
  }

  /** The keys while a field is typed in, else ▲ ▼ ◀ ▶ and OK; false for a key it does not take. */
  key(k: Key, phase: 'down' | 'up', repeat: boolean): boolean {
    if (this.typing) {
      if (phase !== 'down' || repeat) return k === 'ok' || k === 'done';
      if (k === 'ok' || k === 'done') { this.stopTyping(true); return true; }
      if (k === 'cancel' || k === 'back') { this.stopTyping(false); return true; }
      if (k === 'up' || k === 'down') {
        this.stopTyping(true);
        this.step(k);
        return true;
      }
      return false; // the input takes it
    }
    if (phase !== 'down') return k === 'up' || k === 'down' || k === 'left' || k === 'right' || k === 'ok';
    if (k === 'up' || k === 'down' || k === 'left' || k === 'right') return this.step(k);
    if (k === 'ok') {
      if (!repeat) {
        for (var i = 0; i < this.spots.length; i++) {
          if (this.spots[i].id === this.focus) {
            this.spots[i].ok();
            break;
          }
        }
      }
      return true;
    }
    return false;
  }

  /** ▲ ▼ to the line above or below, ◀ ▶ along one; false where there is nothing that way. */
  step(k: Key): boolean {
    var spots = this.spots;
    var at = -1;
    for (var i = 0; i < spots.length; i++) if (spots[i].id === this.focus) at = i;
    if (at < 0) return false;
    var here = spots[at];
    var target = -1;
    if (k === 'left' || k === 'right') {
      var j = at + (k === 'left' ? -1 : 1);
      if (j >= 0 && j < spots.length && spots[j].line === here.line) target = j;
    } else {
      var line = here.line + (k === 'up' ? -1 : 1);
      var column = 0;
      for (var c = at - 1; c >= 0 && spots[c].line === here.line; c--) column++;
      var first = -1;
      var count = 0;
      for (var n = 0; n < spots.length; n++) {
        if (spots[n].line === line) {
          if (first < 0) first = n;
          count++;
        }
      }
      if (first >= 0) target = first + Math.min(column, count - 1);
    }
    if (target < 0) return false;
    this.focus = spots[target].id;
    refresh();
    return true;
  }

  /** Whether the focus is on the first line (◀ from there leaves a panel). */
  onFirstOfLine(): boolean {
    for (var i = 0; i < this.spots.length; i++) {
      if (this.spots[i].id === this.focus) return i === 0 || this.spots[i - 1].line !== this.spots[i].line;
    }
    return true;
  }

  startTyping(f: FormField): void {
    this.typing = f;
    refresh();
  }

  stopTyping(keep: boolean): void {
    var f = this.typing;
    if (!f) return;
    var input = document.getElementById('edit') as HTMLInputElement | null;
    if (keep && input) {
      var value = input.value;
      if (f.digits) value = value.replace(/\D+/g, '');
      if (f.max) value = value.substring(0, f.max);
      f.set(value);
    }
    if (input) input.blur();
    this.typing = null;
    if (keep && f.done) f.done();
    refresh();
  }

  /** After the HTML is in place: the keyboard's field keeps the focus. */
  after(): void {
    if (!this.typing) return;
    var input = document.getElementById('edit') as HTMLInputElement | null;
    if (input && document.activeElement !== input) {
      input.focus();
      try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) { /* not a text input */ }
    }
  }

  /** A text field (FluxTextField): its label above, the box with what it holds, the keyboard on OK. */
  field(f: FormField): string {
    var self = this;
    var focused = this.at(f.id, function () { self.startTyping(f); });
    var typing = this.typing !== null && this.typing.id === f.id;
    var inner: string;
    if (typing) {
      inner = '<input id="edit" type="' + (f.password ? 'password' : 'text') + '"' + (f.digits ? ' inputmode="numeric" pattern="[0-9]*"' : '') +
        ' value="' + esc(f.value) + '"' + (f.max ? ' maxlength="' + f.max + '"' : '') +
        ' autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">';
    } else if (f.value) {
      inner = '<span class="mtv-field-value">' + esc(f.password ? new Array(f.value.length + 1).join('•') : f.value) + '</span>';
    } else {
      inner = '<span class="mtv-field-placeholder">' + esc(f.placeholder || '') + '</span>';
    }
    return '<div class="mtv-field"' + (f.width ? ' style="width:' + f.width + 'px"' : '') + '><div class="mtv-field-label">' + esc(f.label) + '</div>' +
      '<div class="mtv-field-box' + (focused || typing ? ' focus' : '') + (focused ? '" id="mtv-focus' : '') + '">' +
      (f.icon ? '<span class="mtv-field-icon">' + f.icon + '</span>' : '') + inner + '</div></div>';
  }

  /** A button (FluxButton); [beside]: in a row with the one before; [icon]: an svg before its text. */
  button(id: string, text: string, ok: () => void, beside?: boolean, icon?: string): string {
    var focused = this.at(id, ok, beside);
    return '<span class="mtv-btn' + (focused ? ' focus" id="mtv-focus' : '') + '">' +
      (icon ? '<span class="mtv-btn-icon">' + icon + '</span>' : '') + esc(text) + '</span>';
  }

  /** An on-or-off line (FluxToggleRow): its label, and ON or OFF. */
  toggle(id: string, label: string, on: boolean, flip: () => void, width?: number): string {
    var focused = this.at(id, flip);
    return '<div class="mtv-toggle' + (focused ? ' focus" id="mtv-focus' : '') + '"' + (width ? ' style="width:' + width + 'px"' : '') + '><span class="mtv-toggle-label">' + esc(label) + '</span>' +
      '<span class="mtv-toggle-state' + (on ? ' on' : '') + '">' + (on ? 'ON' : 'OFF') + '</span></div>';
  }
}
