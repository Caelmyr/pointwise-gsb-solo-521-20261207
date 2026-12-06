export const duration = 0.5;
export const initial = Object.freeze([0.05, 0]);
export const modes = Object.freeze({ H: 1, A: -1, B: -3, C: -5, D: -8, E: -10 });
export const phases = Object.freeze(Object.keys(modes));
export const stands = Object.freeze({ Nominal: 'NR-50', Long: 'LG-10', Cover: 'CV-50' });
export function curvature(mode) {
  if (!Object.hasOwn(modes, mode)) throw new Error('Choose a phase fitted to this spindle.');
  return modes[mode];
}
export function work(mode) { return Math.max(0, -curvature(mode)); }
export function timing(stand) {
  if (!Object.hasOwn(stands, stand)) throw new Error('Unknown reading stand.');
  return [duration, duration, duration, stand === 'Long' ? 1 : duration];
}
