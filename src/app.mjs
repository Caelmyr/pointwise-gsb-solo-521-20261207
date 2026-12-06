import { phases, curvature, defaultWindowCaps, windowPrefix } from './rack.mjs';
import { stability } from './phase.mjs';
import { evaluateOrders } from './orders.mjs';
import { act, mount, pack, reopen } from './archive.mjs';
import { windowOptions } from './window.mjs';
import { csv, download, drawInventory, drawMotion, receipt, returnTicket, saveText } from './evidence.mjs';
const $=id=>document.getElementById(id);
let state=mount();
const r=n=>String(Number(n.toFixed(6)));
function error(message){$('error').textContent=message;}
function apply(command){
  try{state=act(state,command);error('');render();}
  catch(e){error(e.message);}
}
for(const mode of phases){
  const btn=document.createElement('button');btn.textContent=`${mode} · ${curvature(mode)}`;btn.dataset.mode=mode;
  btn.setAttribute('aria-label',`Apply phase ${mode}`);
  btn.onclick=()=>apply({type:'phase',mode});$('phases').append(btn);
}

function orders(){
  const {steps, matrix, order}=state;
  $('orders').replaceChildren();
  $('cost').disabled=Boolean(order);$('trace').disabled=Boolean(order);
  $('order').textContent=order ? `${order.word} reserved · Next ${order.word[steps.length] ?? 'complete'}` : '';
  if (order || steps.length===0 || steps.length>=4 || steps[0].mode!=='H') {
    $('choices').textContent=order ? '' : steps.length>=4 ? 'The four-phase cycle is complete.' : 'Apply an H phase to start a continuation.';
    return;
  }
  const cost=$('cost').valueAsNumber, trace=$('trace').valueAsNumber;
  let found;
  try{found=evaluateOrders(steps,matrix,cost,trace);}
  catch(e){$('choices').textContent=e.message;return;}
  $('choices').textContent=`${found.all.length} continuations · ${found.feasible.length} meet both limits${found.feasible.length ? '.' : '. The applied phases are kept.'}`;
  for(const data of found.frontier){
    const row=document.createElement('div');row.className='plan';
    const tag=document.createElement('span');tag.textContent=`Cost ${data.cost} · trace ${r(data.trace)}`;
    const button=document.createElement('button');button.textContent=`Reserve ${data.word}`;
    button.onclick=()=>apply({type:'adopt',word:data.word,cost,trace});row.append(tag,button);$('orders').append(row);
  }
}

function isHahPrefix(s){
  return s.steps.length===3 && s.steps.every((row,i)=>row.mode===windowPrefix[i]);
}

function windowSheet(){
  const maxTotal=$('win-total').valueAsNumber, maxWorst=$('win-trace').valueAsNumber;
  const box=$('window-choices'); box.replaceChildren();
  $('press').disabled=!state.armed; $('disarm').disabled=!state.armed;
  if (state.sealed || state.steps.length>3 || (state.steps.length===3 && !isHahPrefix(state))) {
    $('window-verdict').textContent='';
    $('window-summary').textContent=state.sealed ? 'The piece is already sealed.' : 'The time-window sheet waits for a real three-segment HAH prefix.';
    $('armed').textContent=state.armed ? `Set but not pressed: B · nominal ${state.armed.nominal}` : '';
    return;
  }
  if (!isHahPrefix(state)) {
    $('window-verdict').textContent='';
    $('window-summary').textContent=`Apply H A H (each half clock) · ${state.steps.length}/3 prefix segments.`;
    $('armed').textContent='';
    return;
  }
  let plan;
  try{plan=windowOptions(state.steps,maxTotal,maxWorst);}
  catch(e){$('window-summary').textContent=e.message;$('window-verdict').textContent='';return;}
  $('window-verdict').textContent=`${plan.feasible.length}/${plan.options.length} feasible · ${plan.frontier.length} non-dominated`;
  $('window-summary').textContent=`Prefix time ${r(plan.prefixTotal)} · caps total ${r(maxTotal)} / worst |trace| ${r(maxWorst)}. Planning only reads the order; it never presses the fourth segment.`;
  for (const data of plan.options){
    const row=document.createElement('div');row.className='plan';
    const tag=document.createElement('span');
    tag.textContent=`B .${String(Math.round(data.nominal*100)).padStart(2,'0')} · total ${r(data.total)} · band ${data.band.map(r).join('..')} · worst ${r(data.worstMagnitude)} @ ${r(data.worstT)}${data.pareto?' · PARETO':''}`;
    const button=document.createElement('button');
    const label=`.${String(Math.round(data.nominal*100)).padStart(2,'0')}`;
    button.textContent=`Set B ${label}`;
    button.disabled=!data.feasible || Boolean(state.armed) || Boolean(state.order);
    button.title=data.feasible ? (state.armed ? 'A final gear is already set.' : '') : data.violations.map(v=>`${v.limit} ${r(v.value)} > ${v.cap}`).join('; ');
    button.onclick=()=>apply({type:'arm',nominal:data.nominal,maxTotal,maxWorst});
    row.append(tag,button);box.append(row);
  }
  if (!plan.feasible.length) {
    const note=document.createElement('p');note.className='readout';
    const timeFeasible=plan.options.filter(o=>o.total<=maxTotal);
    const detail=timeFeasible.length
      ? ` Shortfall: time-feasible ${timeFeasible.map(o=>'.'+String(Math.round(o.nominal*100)).padStart(2,'0')).join('/')} carry worst |trace| ${timeFeasible.map(o=>r(o.worstMagnitude)).join(' / ')}, above ${r(maxWorst)}.`
      : ` Shortfall: every nominal total exceeds the ${r(maxTotal)} time cap.`;
    note.textContent=`No nominal meets both caps. The HAH prefix is kept.${detail}`;
    box.append(note);
  }
  const armed=state.armed;
  $('armed').textContent=armed ? `Set but not pressed: B · nominal ${r(armed.nominal)} · band ${armed.window.band.map(r).join('..')} · worst |trace| ${r(armed.window.worstMagnitude)} at t=${r(armed.window.worstT)} (${armed.window.worstStatus}). On a phone this armed state survives save/reopen until you press.` : '';
}

function gaugePanel(){
  const { sealed, gauge }=state;
  $('dock-gauge').disabled=!sealed || Boolean(state.armed);
  $('read-mark').disabled=!gauge || gauge.readings.length>=2;
  $('ticket').disabled=!gauge;
  $('gauge-decision').textContent=gauge?.decision.status??'';
  if(!gauge){$('gauge-read').textContent=sealed ? `Sealed source ${sealed.id} ready for a time-window gauge.` : 'Seal a real bounded four-segment piece first.';return;}
  const lines=[`${gauge.serial} · ${gauge.kind} · source ${sealed.id}`,
    `Local marks: lower ${gauge.marks.lo} · upper ${gauge.marks.hi===null?'covered':gauge.marks.hi}`];
  gauge.readings.forEach((item,i)=>lines.push(item?`Mark ${i+1} (${item.mark}) read at ${item.t}`:`Mark ${i+1} covered`));
  for (const reason of gauge.decision.reasons) lines.push(reason);
  const insp=gauge.decision.inspection;
  if (insp?.worst) {
    lines.push(`Worst in-room t=${r(insp.worst.worstT)} · trace ${r(insp.worst.worstTrace)} · |trace| ${r(insp.worst.worstMagnitude)} · ${insp.worst.worstStatus}`);
    lines.push(`Pressed fourth row ${insp.pressedMode} at t=${r(insp.pressedT)} · prefix ${insp.prefixWord} re-derived from the source box.`);
  }
  $('gauge-read').textContent=lines.join('\n');
}

function receiving(){
  const {sealed,receiver}=state;
  $('dock').disabled=!sealed;$('probe').disabled=!receiver||receiver.readings.length===2;
  $('decision').textContent=receiver?.decision.status??'';
  if(!receiver){$('read').textContent=sealed ? `Mounted source ${sealed.id}` : '';return;}
  const lines=[`${receiver.serial} · ${sealed.id}`];
  receiver.readings.forEach((item,i)=>lines.push(item?`Basis ${i+1} · [${item.result.map(r).join(', ')}] · Final phase ${item.rows.at(-1).period}`:`Basis ${i+1} · covered`));
  if(receiver.decision.measured)lines.push(`Local trace ${r(receiver.decision.measured.trace)} · ${receiver.decision.measured.status}`);
  $('read').textContent=lines.join('\n');
}

function render(){
  const {steps,position,order,sealed}=state;
  const cycle=steps[3] ? stability(steps[3].matrix) : null;
  $('run').textContent=state.id;
  $('step').textContent=`${steps.map(row=>row.mode).join(' ')||'No applied phase'} · Clock ${steps.length} · θ ${r(position[0])} · ω ${r(position[1])}`;
  $('verdict').textContent=cycle?.status??'Incomplete';
  $('seal').disabled=Boolean(sealed)||!cycle||cycle.status!=='Bounded';
  $('loop').disabled=!cycle||state.loops>=3;
  $('matrix').textContent=cycle ? `One-period trace ${r(cycle.trace)} · det ${r(cycle.det)} · gain ${r(cycle.rho)}\nM [${steps[3].matrix.map(r).join(', ')}]` : 'Apply all four phases to measure a period.';
  $('phases').querySelectorAll('button').forEach(b=>{b.disabled=steps.length>=4||Boolean(order&&order.word[steps.length]!==b.dataset.mode)||Boolean(state.armed);});
  drawInventory($('inventory'),steps);drawMotion($('motion'),state);orders();windowSheet();gaugePanel();receiving();
}
$('fresh').onclick=()=>{state=mount();$('cost').value=12;$('trace').value=1.8;$('win-total').value=defaultWindowCaps.maxTotal;$('win-trace').value=defaultWindowCaps.maxWorst;$('stand').value='Nominal';$('gauge-stand').value='Tight';error('');render();};
for(const k of ['seal','loop','probe','press','disarm'])$(k).onclick=()=>apply({type:k});
for(const k of ['cost','trace'])$(k).oninput=orders;
for(const k of ['win-total','win-trace'])$(k).oninput=windowSheet;
$('dock').onclick=()=>apply({type:'dock',stand:$('stand').value});
$('dock-gauge').onclick=()=>apply({type:'dockGauge',kind:$('gauge-stand').value});
$('read-mark').onclick=()=>apply({type:'readMark'});
$('ticket').onclick=()=>{try{saveText(`${state.id}-${state.gauge.kind}-ticket.json`,JSON.stringify(returnTicket(state),null,2),'application/json');error('');}catch(e){error(e.message);}};
$('save').onclick=()=>saveText(`${state.id}-strip.json`,JSON.stringify(pack(state),null,2),'application/json');
$('open').onchange=async()=>{
  const [file]=$('open').files;if(!file)return;
  try{state=reopen(JSON.parse(await file.text()));$('stand').value=state.receiver?.stand??'Nominal';$('gauge-stand').value=state.gauge?.kind??'Tight';$('cost').value=state.order?.maxCost??12;$('trace').value=state.order?.maxTrace??1.8;$('win-total').value=state.armed?.maxTotal??defaultWindowCaps.maxTotal;$('win-trace').value=state.armed?.maxWorst??defaultWindowCaps.maxWorst;error('');render();}
  catch(e){error(e.message);}finally{$('open').value='';}
};
for(const k of ['inventory','motion'])$(`export-${k}`).onclick=()=>download(`${state.id}-${k}.png`,$(k).toDataURL());
$('json').onclick=()=>saveText(`${state.id}-receipt.json`,JSON.stringify(receipt(state),null,2),'application/json');
$('csv').onclick=()=>saveText(`${state.id}-phases.csv`,csv(state),'text/csv;charset=utf-8');
render();
