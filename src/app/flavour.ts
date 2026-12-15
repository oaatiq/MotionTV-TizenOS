// Which build this is (decision D-07, docs/parity): "viewer", MotionTV as viewers get it, or
// "developer", with the probe's test and measurement screens. tools/bundle.js declares it.

declare var MOTIONTV_FLAVOUR: string;

export function flavour(): string {
  return typeof MOTIONTV_FLAVOUR === 'string' ? MOTIONTV_FLAVOUR : 'viewer';
}

/** The developer build: measurements may show (the banner's codec and start time, the sound check). */
export function developerBuild(): boolean {
  return flavour() === 'developer';
}
