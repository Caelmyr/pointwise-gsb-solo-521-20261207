import { duration, initial, stands, windowPrefix, windowMode, windowNominals } from './rack.mjs';
import { after, follow, identity, propagator, stability } from './phase.mjs';
import { evaluateOrders } from './orders.mjs';
import { decision, probe } from './receiver.mjs';
import { windowOptions, gaugeInspection, gaugeMarks } from './window.mjs';
const encode = JSON.stringify;
export function checksum(text) {
  let val=2166136261;
  for (const c of text) val=Math.imul(val ^ c.charCodeAt(0),16777619);
  return (val>>>0).toString(16).padStart(8,'0');
}

export function mount(id=`PS-${crypto.randomUUID().slice(0,8).toUpperCase()}`) {
  if (!/^PS-[0-9A-F]{8}$/.test(id)) throw new Error('Invalid spindle strip number.');
  return { id, time:0, steps:[], position:[...initial], matrix:[...identity], order:null, sealed:null, receiver:null, gauge:null, armed:null, actions:[], loops:0 };
}

function move(state,mode,period=duration) {
  const transition=propagator(mode,period);
  state.time+=period;
  state.position=follow(transition,state.position);
  state.matrix=after(transition,state.matrix);
  state.steps.push({ mode, period, time:state.time, state:state.position, matrix:state.matrix });
}

function isWindowPrefix(state) {
  return state.steps.length===3 && state.steps.every((row,i)=>row.mode===windowPrefix[i]);
}

const actions={
  phase:['type','mode'], adopt:['type','word','cost','trace'], loop:['type'], seal:['type'],
  dock:['type','stand'], probe:['type'],
  arm:['type','nominal','maxTotal','maxWorst'], disarm:['type'], press:['type'],
  dockGauge:['type','kind'], readMark:['type'],
};

export function act(old,command) {
  const fields=actions[command?.type];
  if (!Array.isArray(fields) || fields.length!==Object.keys(command).length || !fields.every(k=>Object.hasOwn(command,k))) throw new Error('Unrecognized spindle record.');
  const state=structuredClone(old);
  switch(command.type) {
    case 'phase': {
      const n=state.steps.length;
      if (state.armed) throw new Error('The final B gear is set but not pressed. Press it or disarm before another move.');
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
      const recipe=state.steps.slice(0,4);
      for (const row of recipe) move(state,row.mode,row.period);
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
    case 'arm': {
      if (state.order) throw new Error('A continuation order already owns the next phase.');
      if (!isWindowPrefix(state)) throw new Error('Arm the final B gear only on a real three-segment HAH prefix.');
      if (state.sealed || state.armed) throw new Error('The half-finished HAH piece already has a final gear decision.');
      if (!windowNominals.includes(command.nominal)) throw new Error('Choose a nominal final duration from the issued time-window order.');
      const plan=windowOptions(state.steps,command.maxTotal,command.maxWorst);
      const option=plan.options.find(row=>row.nominal===command.nominal);
      if (!option.feasible) {
        const detail=option.violations.map(v=>`${v.limit} ${Number(v.value.toFixed(4))} exceeds cap ${v.cap}`).join('; ');
        throw new Error(`Nominal ${command.nominal} fails the work order: ${detail}. The HAH prefix is kept.`);
      }
      state.armed={mode:windowMode,nominal:command.nominal,maxTotal:command.maxTotal,maxWorst:command.maxWorst,window:option};
      break;
    }
    case 'disarm': {
      if (!state.armed) throw new Error('No final gear is set on this half-finished piece.');
      state.armed=null;
      break;
    }
    case 'press': {
      if (!state.armed) throw new Error('Set a nominal B duration before pressing the final gear.');
      if (!isWindowPrefix(state)) throw new Error('The real HAH prefix must stay untouched before the press.');
      const { nominal, window: option }=state.armed;
      move(state,windowMode,nominal);
      state.steps[3].window={
        nominal, band:option.band, total:option.total,
        worstT:option.worstT, worstTrace:option.worstTrace,
        worstMagnitude:option.worstMagnitude, worstStatus:option.worstStatus,
        extrema:option.extrema.map(({t,kind,trace,status})=>({t,kind,trace,status})),
      };
      state.armed=null;
      break;
    }
    case 'dockGauge': {
      if (!state.sealed) throw new Error('Mount the time-window gauge on a real sealed four-segment piece.');
      const marks=gaugeMarks(command.kind);
      state.gauge={kind:command.kind,serial:marks.serial,marks:{lo:marks.lo,hi:marks.hi},readings:[],decision:{source:state.sealed.id,status:'Pending',reasons:['Read the lower local mark first.'],inspection:null}};
      break;
    }
    case 'readMark': {
      const gauge=state.gauge;
      if (!gauge) throw new Error('Mount a time-window gauge before reading a local mark.');
      if (gauge.readings.length>=2) throw new Error('Both local marks of this gauge have been read.');
      const sealed=state.sealed;
      if (gauge.readings.length===0) {
        gauge.readings.push({mark:'lo',t:gauge.marks.lo});
        gauge.decision={source:sealed.id,status:'Pending',reasons:['Lower mark stored. Continue on the narrow screen to read the upper mark.'],inspection:null};
      } else {
        gauge.readings.push(gauge.marks.hi===null ? null : {mark:'hi',t:gauge.marks.hi});
        // Covered marks return Pending from the same inspection used by the
        // return ticket, so live verdict and recheck never diverge in wording.
        const inspection=gaugeInspection(sealed.rows,sealed.rows[3].period,gauge.kind);
        gauge.decision={source:sealed.id,status:inspection.status,reasons:inspection.reasons,inspection:gauge.marks.hi===null?null:inspection};
      }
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
