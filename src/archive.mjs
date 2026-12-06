import { duration, initial, stands } from './rack.mjs';
import { after, follow, identity, propagator, stability } from './phase.mjs';
import { evaluateOrders } from './orders.mjs';
import { decision, probe } from './receiver.mjs';
const encode = JSON.stringify;
export function checksum(text) {
  let val=2166136261;
  for (const c of text) val=Math.imul(val ^ c.charCodeAt(0),16777619);
  return (val>>>0).toString(16).padStart(8,'0');
}

export function mount(id=`PS-${crypto.randomUUID().slice(0,8).toUpperCase()}`) {
  if (!/^PS-[0-9A-F]{8}$/.test(id)) throw new Error('Invalid spindle strip number.');
  return { id, time:0, steps:[], position:[...initial], matrix:[...identity], order:null, sealed:null, receiver:null, actions:[], loops:0 };
}

function move(state,mode) {
  const transition=propagator(mode);
  state.time+=duration;
  state.position=follow(transition,state.position);
  state.matrix=after(transition,state.matrix);
  state.steps.push({ mode, period:duration, time:state.time, state:state.position, matrix:state.matrix });
}

const actions={
  phase:['type','mode'], adopt:['type','word','cost','trace'], loop:['type'], seal:['type'],
  dock:['type','stand'], probe:['type'],
};

export function act(old,command) {
  const fields=actions[command?.type];
  if (!Array.isArray(fields) || fields.length!==Object.keys(command).length || !fields.every(k=>Object.hasOwn(command,k))) throw new Error('Unrecognized spindle record.');
  const state=structuredClone(old);
  switch(command.type) {
    case 'phase': {
      const n=state.steps.length;
      if (n>=4 || (state.order && command.mode!==state.order.word[n])) throw new Error('Apply the next scheduled phase only.');
      move(state,command.mode);
      break;
    }
    case 'adopt': {
      const { frontier }=evaluateOrders(state.steps,state.matrix,command.cost,command.trace);
      const proposal=frontier.find(row=>row.word===command.word);
      if (!proposal || state.order) throw new Error('No such eligible continuing schedule.');
      state.order={word:proposal.word,maxCost:command.cost,maxTrace:command.trace};
      break;
    }
    case 'loop': {
      if (state.steps.length<4 || state.loops>=3) throw new Error('Complete the strip and test no more than three extra periods.');
      const recipe=state.steps.slice(0,4).map(row=>row.mode);
      for (const mode of recipe) move(state,mode);
      state.loops+=1;
      break;
    }
    case 'seal': {
      const four=state.steps.slice(0,4);
      if (four.length!==4 || state.sealed || stability(four[3].matrix).status!=='Bounded') throw new Error('A complete bounded four-phase recipe can be sealed once.');
      state.sealed={id:state.id,word:four.map(row=>row.mode),rows:four,proof:stability(four[3].matrix)};
      break;
    }
    case 'dock': {
      if (!state.sealed || !Object.hasOwn(stands,command.stand)) throw new Error('Mount a calibrated stand on the sealed strip.');
      state.receiver={stand:command.stand,serial:stands[command.stand],readings:[],decision:decision(state.sealed,[])};
      break;
    }
    case 'probe': {
      const receiver=state.receiver;
      if (!receiver || receiver.readings.length===2) throw new Error('There are no open probe directions.');
      receiver.readings.push(probe(state.sealed.word,receiver.stand,receiver.readings.length));
      receiver.decision=decision(state.sealed,receiver.readings);
      break;
    }
    default: throw new Error('Unknown spindle operation.');
  }
  state.actions.push(command);
  return state;
}

export function pack(state) { return { schema:'phase-spindle-1', state, check:checksum(encode(state)) }; }
export function reopen(doc) {
  const { schema, state, check }=doc ?? {};
  if (schema!=='phase-spindle-1' || !state || check!==checksum(encode(state)) || !Array.isArray(state.actions) || state.actions.length>60) throw new Error('This is not a Phase Spindle archive.');
  let replay=mount(state.id);
  for (const action of state.actions) replay=act(replay,action);
  if (encode(replay)!==encode(state)) throw new Error('The archive disagrees with the measured phase replay.');
  return replay;
}
