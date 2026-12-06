export const duration = 0.5;
export const initial = Object.freeze([0.05, 0]);
export const modes = Object.freeze({ H: 1, A: -1, B: -3, C: -5, D: -8, E: -10 });
export const phases = Object.freeze(Object.keys(modes));
export const stands = Object.freeze({ Nominal: 'NR-50', Long: 'LG-10', Cover: 'CV-50' });
export const windowPrefix = Object.freeze(['H', 'A', 'H']);
export const windowMode = 'B';
export const windowTolerance = 0.1;
export const windowNominals = Object.freeze([0.3, 0.4, 0.5, 0.6]);
export const defaultWindowCaps = Object.freeze({ maxTotal: 2.1, maxWorst: 1.9 });
export const gauges = Object.freeze({
  Tight: { serial: 'TW-4265', lo: 0.42, hi: 0.65 },
  LongSweep: { serial: 'LS-2520', lo: 0.25, hi: 2.05 },
  Covered: { serial: 'CV-4200', lo: 0.42, hi: null },
});
export function curvature(mode) {
  if (!Object.hasOwn(modes, mode)) throw new Error('Choose a phase fitted to this spindle.');
  return modes[mode];
}
export function work(mode) { return Math.max(0, -curvature(mode)); }
export function timing(stand) {
  if (!Object.hasOwn(stands, stand)) throw new Error('Unknown reading stand.');
  return [duration, duration, duration, stand === 'Long' ? 1 : duration];
}
