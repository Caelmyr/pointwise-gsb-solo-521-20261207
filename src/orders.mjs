import { phases, work } from './rack.mjs';
import { after, propagator, stability } from './phase.mjs';
const epsilon = 1e-10;

export function evaluateOrders(steps, current, maxCost, maxTrace) {
  const start = steps.map(row => row.mode);
  const fixed = start.filter(mode => mode === 'H').length;
  if (!Number.isInteger(maxCost) || maxCost < 0 || maxCost > 20 || !Number.isFinite(maxTrace) || maxTrace < 0 || maxTrace >= 2) {
    throw new Error('Use a whole cost from 0 to 20 and a trace limit below 2.');
  }
  if (start[0] !== 'H' || start.length === 4 || fixed > 2) return { all: [], feasible: [], frontier: [] };
  const choices = [];
  function fill(prefix, matrix, cost, drift) {
    if (prefix.length === 4) {
      if (drift === 2) choices.push({ word: prefix.join(''), cost, ...stability(matrix) });
      return;
    }
    for (const phase of phases) {
      const nextDrift = drift + Number(phase === 'H');
      if (nextDrift > 2 || nextDrift + 3 - prefix.length < 2) continue;
      fill([...prefix, phase], after(propagator(phase), matrix), cost+work(phase), nextDrift);
    }
  }
  fill(start, current, start.reduce((cost, phase) => cost+work(phase), 0), fixed);
  const feasible = choices.filter(row => row.cost <= maxCost && row.magnitude <= maxTrace + epsilon);
  const frontier = feasible.filter(row => !feasible.some(other =>
    (other.cost < row.cost && other.magnitude <= row.magnitude + epsilon) ||
    (other.cost <= row.cost && other.magnitude < row.magnitude - epsilon)));
  return { all: choices, feasible, frontier };
}
