import { curvature, duration } from './rack.mjs';

export const identity = Object.freeze([1,0,0,1]);
export function propagator(mode, period = duration) {
  const k = curvature(mode);
  if (!Number.isFinite(period) || period <= 0) throw new Error('Phase clocks must have a positive duration.');
  const rate = Math.sqrt(Math.abs(k));
  const c = k > 0 ? Math.cosh(rate * period) : Math.cos(rate * period);
  const s = k > 0 ? Math.sinh(rate * period) : Math.sin(rate * period);
  return [c, s / rate, k * s / rate, c];
}

export function after(local, previous) {
  const [a,b,c,d] = local;
  const [e,f,g,h] = previous;
  return [a*e+b*g, a*f+b*h, c*e+d*g, c*f+d*h];
}

export function follow(matrix, state) {
  const [a,b,c,d] = matrix;
  return [a*state[0]+b*state[1], c*state[0]+d*state[1]];
}

export function stability(m) {
  const [a,b,c,d] = m;
  const det = a*d-b*c;
  const trace = a+d;
  const magnitude = Math.abs(trace);
  const borderline = Math.abs(magnitude - 2) <= 1e-10;
  const status = borderline ? 'Boundary' : magnitude < 2 ? 'Bounded' : 'Growing';
  const rho = magnitude <= 2 ? 1 : (magnitude+Math.sqrt(magnitude*magnitude-4))/2;
  return { det, trace, magnitude, gap: 2 - magnitude, status, rho };
}
