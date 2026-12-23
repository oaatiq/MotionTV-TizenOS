// The languages Movies and Series name: a provider's labels ("FR"), and a film's sounds and subtitles
// ("fre", "fr-FR"). Android asks the system (Locale.getDisplayLanguage); a TV's Chromium before 81 has
// no such list, so the ones providers use are here.

/** Two-letter code: the three-letter ones, then the name. */
var NAMES: { [code: string]: string } = {
  ar: 'ara Arabic', bg: 'bul Bulgarian', ca: 'cat Catalan', cs: 'ces,cze Czech', da: 'dan Danish', de: 'deu,ger German', el: 'ell,gre Greek',
  en: 'eng English', es: 'spa Spanish', et: 'est Estonian', eu: 'eus,baq Basque', fa: 'fas,per Persian', fi: 'fin Finnish', fr: 'fra,fre French',
  he: 'heb,iw Hebrew', hi: 'hin Hindi', hr: 'hrv,scr Croatian', hu: 'hun Hungarian', id: 'ind Indonesian', is: 'isl,ice Icelandic', it: 'ita Italian',
  ja: 'jpn Japanese', ko: 'kor Korean', ku: 'kur Kurdish', lt: 'lit Lithuanian', lv: 'lav Latvian', mk: 'mkd,mac Macedonian', ms: 'msa,may Malay',
  nl: 'nld,dut Dutch', no: 'nor,nob,nb Norwegian', pl: 'pol Polish', pt: 'por Portuguese', ro: 'ron,rum Romanian', ru: 'rus Russian',
  sk: 'slk,slo Slovak', sl: 'slv Slovenian', sq: 'sqi,alb Albanian', sr: 'srp,scc Serbian', sv: 'swe Swedish', ta: 'tam Tamil', te: 'tel Telugu',
  th: 'tha Thai', tr: 'tur Turkish', uk: 'ukr Ukrainian', ur: 'urd Urdu', vi: 'vie Vietnamese', zh: 'zho,chi Chinese'
};

/** Codes that are a language's whatever the provider meant: "UK", "US", "IN" or "LAT" stay as written. */
var LABELS = ('AR BG CS DA DE EL EN ES FA FI FR HE HI HR HU IT JA KO KU NL NO PL PT RO RU SK SQ SR SV TH TR UR VI ZH').split(' ');

function nameOf(code: string): string | null {
  if (Object.prototype.hasOwnProperty.call(NAMES, code)) return NAMES[code].split(' ')[1];
  for (var k in NAMES) if (NAMES[k].split(' ')[0].split(',').indexOf(code) >= 0) return NAMES[k].split(' ')[1];
  return null;
}

/** The language a provider's label stands for: "French (FR)"; a label that is no known language as it is. */
export function labelledLanguage(code: string): string {
  if (code === 'MULTI') return 'Several languages (MULTI)';
  return LABELS.indexOf(code) >= 0 ? nameOf(code.toLowerCase()) + ' (' + code + ')' : code;
}

/** A track's language in words, from its code; the code itself when it is not known, null for none. */
export function trackLanguage(code: string | null): string | null {
  var c = (code || '').trim();
  if (!c || /^(und|unknown|null|none)$/i.test(c)) return null;
  return nameOf(c.toLowerCase().split(/[-_]/)[0]) || c;
}
