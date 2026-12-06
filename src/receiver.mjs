import { timing } from './rack.mjs';
import { follow, propagator, stability } from './phase.mjs';

const bases = Object.freeze([[1,0],[0,1]]);
export function probe(word, stand, index) {
  if (word.length !== 4 || ![0,1].includes(index)) throw new Error('Use the two tangent probes on a complete four-phase strip.');
  const clocks = timing(stand);
  if (stand === 'Cover' && index === 1) return null;
  let end = bases[index];
  return { basis: end, rows: word.map((mode,i) => {
    end = follow(propagator(mode, clocks[i]),end);
    return { mode, period:clocks[i], state:end };
  }), result: end };
}

export function decision(sealed, readings) {
  if (readings.length < 2 || readings.some(row => !row)) return { source:sealed.id, status:'Pending', map:null };
  const [first,second] = readings;
  const map = [first.result[0], second.result[0], first.result[1], second.result[1]];
  const measured = stability(map);
  return { source:sealed.id, status:measured.status === 'Bounded' ? 'Accepted' : 'Rejected', map, measured };
}
