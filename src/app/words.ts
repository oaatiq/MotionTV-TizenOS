// What a playlist load, an add or an account check says, in Android MotionTV's words
// (ui/Accounts.kt, ui/Words.kt, AppViewModel.describeProblem / describe / signInFormProblem).
// "TV" is Android's thisDevice on a television.

import { AccountProblem, XtreamAccount, parseServer, longDate } from '../core/xtream';
import { tvTime } from '../platform/timeFormat';

var DEVICE = 'TV';

/** Why a load failed: what ChannelRepository's RefreshOutcome.Failed carries. */
export interface LoadFailure {
  /** For the log: what went wrong, without the link. */
  reason: string;
  /** The channels already loaded stay. */
  keptExisting: boolean;
  tooLarge: boolean;
  /** The provider's server answered with this error. */
  httpCode: number | null;
  /** It opened, but held no channels. */
  noChannels: boolean;
  /** The playlist is an account with a provider, and this is what is wrong with it. */
  account: AccountProblem | null;
}

export function channelsText(count: number): string {
  return count === 1 ? '1 channel' : count + ' channels';
}


/** What is wrong with an account, in plain words. */
export function accountProblemText(problem: AccountProblem): string {
  switch (problem.kind) {
    case 'wrong-login':
      return 'The provider did not accept this user name and password. Check them, and that the subscription has not ended.';
    case 'ended':
      return problem.endedAtMs !== null
        ? 'The subscription ended on ' + longDate(problem.endedAtMs) + '. Renew it with the provider.'
        : 'The subscription has ended. Renew it with the provider.';
    case 'stopped':
      return 'The provider has stopped this account (it says “' + problem.status + '”). Contact the provider.';
    case 'unreachable':
      return 'The ' + DEVICE + ' could not reach the provider\'s server. Check the server address, and that the ' + DEVICE +
        ' is connected to the internet.';
    case 'no-live-channels':
      return 'The sign-in works, but this account has no live TV channels.';
  }
}

/**
 * Why an account's channels would not load when the provider's server said nothing about the account
 * itself: its player interface failed or is missing, and so did its playlist (get.php).
 */
export function signInProblemText(f: LoadFailure): string {
  if (f.account) return accountProblemText(f.account);
  var code = f.httpCode;
  if (f.tooLarge) return 'The account\'s channel list is too large for this ' + DEVICE + '\'s memory.';
  if (code === 401 || code === 403) return 'The provider refused the sign-in. Check the user name and password, and that the subscription is active.';
  if (code === 404 || code === 410) {
    return 'There is no TV service at this server address. Check the address, with the port number if the provider gave one (such as :8080).';
  }
  if (code !== null) return 'The provider\'s server did not send the channels (error ' + code + '). Try again later.';
  if (f.noChannels) return accountProblemText({ kind: 'no-live-channels' });
  return accountProblemText({ kind: 'unreachable' });
}

/** Why a playlist would not load, in plain words. [signIn]: the playlist is an account with a provider. */
export function describeProblem(f: LoadFailure, signIn: boolean): string {
  if (signIn || f.account) return signInProblemText(f);
  if (f.tooLarge) return 'The playlist is too large for this ' + DEVICE + '\'s memory.';
  if (f.noChannels) return 'The link opened, but there are no channels in it. Check that it is an M3U playlist link.';
  if (f.httpCode === 401 || f.httpCode === 403) {
    return 'The provider refused the link. Check the user name and password in it, and that the subscription is active.';
  }
  if (f.httpCode === 404 || f.httpCode === 410) return 'The provider has no playlist at this link. Check that the link is complete.';
  if (f.httpCode !== null) return 'The provider\'s server did not send the playlist (error ' + f.httpCode + '). Try again later.';
  return 'The ' + DEVICE + ' could not open the link. Check that it is complete, and that the ' + DEVICE + ' is connected to the internet.';
}

/** What a refresh did (AppViewModel.describe). */
export function describeRefresh(ok: boolean, count: number, f: LoadFailure | null): string {
  if (ok || !f) return 'Loaded ' + channelsText(count) + '.';
  var keeping = f.keptExisting ? ' Keeping the existing channels.' : '';
  if (f.account) return accountProblemText(f.account) + keeping;
  if (f.tooLarge) return 'The playlist is too large for this ' + DEVICE + '\'s memory.' + keeping;
  if (f.keptExisting) return 'Could not update. Keeping the existing channels.';
  return 'Could not load the playlist. Check the address and your connection.';
}

/** What is missing from a sign-in typed in, in plain words. */
export function signInFormProblem(server: string, username: string, password: string): string {
  if (server.replace(/\s+/g, '') === '') return 'Enter the server address your provider gave you.';
  if (parseServer(server) === null) return 'That is not a server address. It looks like provider.example:8080, sometimes with http:// in front.';
  if (username.replace(/\s+/g, '') === '' || password.replace(/\s+/g, '') === '') return 'Enter the user name and password your provider gave you.';
  return 'Check the server address, user name and password.';
}

/** How an account stands, in a line or two: "Subscription active until 12 March 2027. Up to 2 screens at once (1 in use now)." */
export function accountText(account: XtreamAccount): string {
  var until = account.expiresAtMs !== null ? longDate(account.expiresAtMs) : null;
  var kind = account.trial ? 'Trial subscription' : 'Subscription';
  var out = '';
  if (account.status.toLowerCase() === 'active') {
    out = until !== null ? kind + ' active until ' + until + '.' : kind + ' active, with no end date.';
  } else {
    out = 'The provider says this account is “' + account.status + '”.';
    if (until !== null) out += ' It ends on ' + until + '.';
  }
  if (account.maxConnections !== null) {
    out += account.maxConnections === 1 ? ' One screen at a time' : ' Up to ' + account.maxConnections + ' screens at once';
    if (account.activeConnections !== null) out += ' (' + account.activeConnections + ' in use now)';
    out += '.';
  }
  return out;
}

// ---- the saved playlists (ui/admin/PlaylistText.kt) ----

var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
var DAY_MS = 24 * 3600 * 1000;

/** "12 Mar 2027", as Android's medium date reads. */
export function mediumDate(ms: number): string {
  var d = tvTime(ms);
  return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear();
}

/** "04:38". */
export function shortTime(ms: number): string {
  var d = tvTime(ms);
  var two = function (n: number): string { return n < 10 ? '0' + n : String(n); };
  return two(d.getUTCHours()) + ':' + two(d.getUTCMinutes());
}

/** Calendar days from [fromMs] to [toMs] on this TV's clock: 0 on the same day, 1 on the next. */
export function daysBetween(fromMs: number, toMs: number): number {
  function day(ms: number): number {
    return Math.floor(tvTime(ms).getTime() / DAY_MS);
  }
  return day(toMs) - day(fromMs);
}

/** A moment as a person says it: "today 04:38", "yesterday 22:10", "12 Mar 2027, 04:38". */
export function whenText(ms: number, nowMs: number): string {
  var days = daysBetween(ms, nowMs);
  if (days === 0) return 'today ' + shortTime(ms);
  if (days === 1) return 'yesterday ' + shortTime(ms);
  return mediumDate(ms) + ', ' + shortTime(ms);
}

/** "Updated today 04:38". */
export function updatedText(updatedMs: number, nowMs: number): string {
  return 'Updated ' + whenText(updatedMs, nowMs);
}

export type PlaylistKind = 'login' | 'link';

/** What a saved playlist is, in providers' words, with the channels of the one in use. */
export function kindText(kind: PlaylistKind, channels: number | null): string {
  var what = kind === 'login' ? 'Xtream login' : 'M3U link';
  return channels !== null && channels > 0 ? what + ' · ' + channelsText(channels) : what;
}

/** An ending subscription is a warning from this many days before, time enough to renew it. */
export var SUBSCRIPTION_SOON_DAYS = 7;

/**
 * The line under a saved account, from what its provider last said: "Active until 12 Mar 2027", or a
 * warning when it ends within a week, has ended, or the provider refuses it.
 */
export function accountLine(note: { checkedAtMs: number; endsAtMs: number | null; problem: string | null }, nowMs: number): { text: string; warning: boolean } {
  var ends = note.endsAtMs;
  if (note.problem === 'wrong_login') return { text: 'Sign-in not accepted', warning: true };
  if (note.problem === 'stopped') return { text: 'Stopped by the provider', warning: true };
  if (note.problem === 'ended') return { text: ends !== null ? 'Ended on ' + mediumDate(ends) : 'Subscription ended', warning: true };
  if (ends === null) return { text: 'Active, no end date', warning: false };
  // It has ended since the provider last said it was active.
  if (ends <= nowMs && note.checkedAtMs < ends) return { text: 'Ended on ' + mediumDate(ends), warning: true };
  // The provider still let it in after its date: it says so, whatever the date says.
  if (ends <= nowMs) return { text: 'Active', warning: false };
  var days = daysBetween(nowMs, ends);
  if (days === 0) return { text: 'Ends today', warning: true };
  if (days === 1) return { text: 'Ends tomorrow', warning: true };
  if (days <= SUBSCRIPTION_SOON_DAYS) return { text: 'Ends in ' + days + ' days', warning: true };
  return { text: 'Active until ' + mediumDate(ends), warning: false };
}
