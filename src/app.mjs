import { phases, curvature } from './rack.mjs';
import { stability } from './phase.mjs';
import { evaluateOrders } from './orders.mjs';
import { act, mount, pack, reopen } from './archive.mjs';
import { csv, download, drawInventory, drawMotion, receipt, saveText } from './evidence.mjs';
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
  $('phases').querySelectorAll('button').forEach(b=>{b.disabled=steps.length>=4||Boolean(order&&order.word[steps.length]!==b.dataset.mode);});
  drawInventory($('inventory'),steps);drawMotion($('motion'),state);orders();receiving();
}
$('fresh').onclick=()=>{state=mount();$('cost').value=12;$('trace').value=1.8;$('stand').value='Nominal';error('');render();};
for(const k of ['seal','loop','probe'])$(k).onclick=()=>apply({type:k});
for(const k of ['cost','trace'])$(k).oninput=orders;
$('dock').onclick=()=>apply({type:'dock',stand:$('stand').value});
$('save').onclick=()=>saveText(`${state.id}-strip.json`,JSON.stringify(pack(state),null,2),'application/json');
$('open').onchange=async()=>{
  const [file]=$('open').files;if(!file)return;
  try{state=reopen(JSON.parse(await file.text()));$('stand').value=state.receiver?.stand??'Nominal';$('cost').value=state.order?.maxCost??12;$('trace').value=state.order?.maxTrace??1.8;error('');render();}
  catch(e){error(e.message);}finally{$('open').value='';}
};
for(const k of ['inventory','motion'])$(`export-${k}`).onclick=()=>download(`${state.id}-${k}.png`,$(k).toDataURL());
$('json').onclick=()=>saveText(`${state.id}-receipt.json`,JSON.stringify(receipt(state),null,2),'application/json');
$('csv').onclick=()=>saveText(`${state.id}-phases.csv`,csv(state),'text/csv;charset=utf-8');
render();
