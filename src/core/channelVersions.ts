// The versions of one channel in a playlist, as Android MotionTV (FluxTV) finds them for the way out of
// a channel that is not on (ui/easymode/NotOnWayOut.kt, ChannelVersions): the same name once the
// provider's label is set apart and the words that only say the quality are left out ("FHD", "HD",
// "SD", "4K", "HEVC", "ᶠᴴᴰ", "(Backup)"…). "beIN SPORTS 1 HD" and "beIN SPORTS 2 HD" stay apart, and so
// do "FR| TF1" and "BE| TF1", which are not the same channel.

/** Words that only say a version's quality or that it is a spare, in capitals. */
var QUALITY = [
  'FHD', 'HD', 'SD', 'UHD', 'QHD', '4K', '8K', 'HEVC', 'H265', 'H264', 'X265', 'HQ', 'LQ', 'HDR',
  '1080P', '1080I', '720P', '576P', '576I', '480P', '50FPS', '60FPS', '25FPS', 'RAW', 'LOW',
  'BACKUP', 'BAK', 'ALT', 'VIP'
];

/** The superscript and small capital letters some playlists write the quality in, and the capital each stands for. */
var LOOKALIKES: { [c: string]: string } = (function () {
  var map: { [c: string]: string } = {};
  var superscripts = 'ᴬᴮᴰᴱᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿᵀᵁⱽᵂᶜᶠˢᵖˣʰᵏ⁰¹²³⁴⁵⁶⁷⁸⁹';
  var superPlain = 'ABDEGHIJKLMNOPRTUVWCFSPXHK0123456789';
  for (var i = 0; i < superscripts.length; i++) map[superscripts.charAt(i)] = superPlain.charAt(i);
  var smallCaps = 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘʀꜱᴛᴜᴠᴡʏᴢ';
  var capsPlain = 'ABCDEFGHIJKLMNOPRSTUVWYZ';
  for (var j = 0; j < smallCaps.length; j++) map[smallCaps.charAt(j)] = capsPlain.charAt(j);
  return map;
})();

/** Provider labels before a name: "FR| TF1", "ARAB| ROTANA", "AR: BEIN SPORTS 1", "|FR| X", "[EN] X". */
var SIGNED = /^\s*[|\[(]\s*([A-Za-z]{2,3})\s*[|\])]\s*([\s\S]*)$/;
var BAR = /^\s*([A-Z]{2,6}(?:-[A-Z0-9]{1,4})?)\s*\|\s*([\s\S]*)$/;
var COLON = /^\s*([A-Z]{2,3})\s*:\s*([\s\S]*)$/;
var REGIONS = ['ARAB', 'ARABIC', 'MULTI', 'LATAM', 'LATINO', 'EXYU', 'ASIA', 'AFRICA', 'INDIA', 'KURD'];

function hasLetterOrDigit(text: string): boolean {
  return /[0-9A-Za-zÀ-￿]/.test(text);
}

/** [name] split into the provider's label, if it has one, and the rest. */
export function splitLabel(name: string): { label: string | null; rest: string } {
  var m = SIGNED.exec(name);
  if (!m) {
    var bar = name.indexOf('|') >= 0 ? BAR.exec(name) : null;
    if (bar) {
      var code = bar[1].split('-')[0];
      if (code.length <= 3 || REGIONS.indexOf(code) >= 0) m = bar;
    }
  }
  if (!m && name.indexOf(':') >= 0) m = COLON.exec(name);
  if (!m) return { label: null, rest: name.trim() };
  var rest = m[2].trim();
  return hasLetterOrDigit(rest) ? { label: m[1], rest: rest } : { label: null, rest: name.trim() };
}

/** The words of [text] in capitals, lookalike letters made plain, signs between them dropped. */
function words(text: string): string[] {
  var out: string[] = [];
  var word = '';
  var lookalikeRun = false;
  function end(): void {
    if (word) out.push(word.toUpperCase());
    word = '';
  }
  for (var i = 0; i < text.length; i++) {
    var c = text.charAt(i);
    var plain = LOOKALIKES[c];
    if (plain) {
      // "TF1ᴴᴰ": the superscript run is a word of its own.
      if (!lookalikeRun) end();
      lookalikeRun = true;
      word += plain;
    } else if (hasLetterOrDigit(c) && !/[\s -⁯⸀-⹿]/.test(c)) {
      if (lookalikeRun) end();
      lookalikeRun = false;
      word += c;
    } else {
      end();
      lookalikeRun = false;
    }
  }
  end();
  return out;
}

/** What two versions of one channel have in common, as text; null for a name that is only quality words. */
export function versionKey(name: string): string | null {
  var split = splitLabel(name);
  var kept: string[] = [];
  var all = words(split.rest);
  for (var i = 0; i < all.length; i++) if (QUALITY.indexOf(all[i]) < 0) kept.push(all[i]);
  if (!kept.length) return null;
  return (split.label ? words(split.label).join(' ') : '') + '|' + kept.join(' ');
}

export interface Versioned {
  number: number;
  name: string;
  group: string | null;
  key: string;
  url: string;
}

/**
 * Another version of [channel] among [channels], none of [skip] (keys): one in its own category first,
 * then the nearest by number, as versions are usually listed side by side. Not an entry of the same
 * address under another category: that is the same stream.
 */
export function otherVersion<T extends Versioned>(channel: T, channels: T[], skip: string[]): T | null {
  var key = versionKey(channel.name);
  if (key === null) return null;
  var first = key.substring(key.indexOf('|') + 1).split(' ')[0].toLowerCase();
  var best: T | null = null;
  for (var i = 0; i < channels.length; i++) {
    var c = channels[i];
    if (c.key === channel.key || c.url === channel.url || skip.indexOf(c.key) >= 0) continue;
    // A cheap look at the name first: only the few names that could match are worked out whole.
    if (c.name.toLowerCase().indexOf(first) < 0 || versionKey(c.name) !== key) continue;
    if (!best || better(c, best, channel)) best = c;
  }
  return best;
}

function better(a: Versioned, b: Versioned, to: Versioned): boolean {
  var aSame = a.group === to.group;
  var bSame = b.group === to.group;
  if (aSame !== bSame) return aSame;
  return Math.abs(a.number - to.number) < Math.abs(b.number - to.number);
}
