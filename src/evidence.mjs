import { initial, phases } from './rack.mjs';
import { stability } from './phase.mjs';
import { gaugeInspection } from './window.mjs';

export function download(name,uri){
  const anchor=document.createElement('a');anchor.href=uri;anchor.download=name;anchor.click();
}
export function saveText(name,text,type){
  const uri=URL.createObjectURL(new Blob([text],{type}));download(name,uri);
  setTimeout(()=>URL.revokeObjectURL(uri),1500);
}
export function receipt(state){
  return { source:state.id, initial, state:state.position, current:state.matrix, steps:state.steps,
    cycle:state.steps.length<4 ? null : stability(state.steps[3].matrix), order:state.order,
    armed:state.armed, sealed:state.sealed, receiver:state.receiver, gauge:state.gauge };
}

// Return ticket for the time-window gauge.  It records the two real local
// marks as read, every in-band extremum and the worst call, then re-derives
// the verdict independently from the source box's real HAH prefix, the actual
// pressed fourth row, and the gauge's locally calibrated allowed range.
export function returnTicket(state){
  const gauge=state.gauge;
  if (!gauge) throw new Error('Mount a time-window gauge before issuing a return ticket.');
  const sealed=state.sealed;
  if (!sealed) throw new Error('A return ticket needs the real sealed source box.');
  const pressedT=sealed.rows[3].period;
  const recheck=gaugeInspection(sealed.rows,pressedT,gauge.kind);
  const live={
    source:sealed.id,
    prefixWord:sealed.rows.slice(0,3).map(row=>row.mode).join(''),
    pressedMode:sealed.rows[3].mode,
    pressedT,
    gauge:gauge.kind,
    serial:gauge.serial,
    marks:gauge.marks,
    readings:gauge.readings,
    decision:gauge.decision,
  };
  const agree=JSON.stringify({status:live.decision.status,reasons:live.decision.reasons})
    ===JSON.stringify({status:recheck.status,reasons:recheck.reasons});
  return {
    schema:'phase-spindle-window-1',
    ...live,
    recheck,
    // A covered upper mark leaves the live reading Pending by design; the
    // recheck still reports the verdict the complete marks would imply.
    recheckAgrees:agree,
    covered:gauge.marks.hi===null,
    sealedProof:sealed.proof,
  };
}
export function csv(state){
  const h='source,kind,index,mode,duration,angle,velocity,m00,m01,m10,m11';
  const rows=state.steps.map(({mode,period,state:s,matrix},i)=>[state.id,'source',i+1,mode,period,...s,...matrix]);
  for (const [i,result] of (state.receiver?.readings??[]).entries()) {
    if (!result) rows.push([state.id,'covered',i+1,'','','','','','','','']);
    else for (const [j,row] of result.rows.entries()) rows.push([state.id,`basis${i+1}`,j+1,row.mode,row.period,...row.state,'','','','']);
  }
  const win=state.steps[3]?.window;
  if (win) rows.push([state.id,'window','-',win.nominal===undefined?'B':'B',`${win.band[0]}..${win.band[1]}`,
    `nominal=${win.nominal}`,`total=${win.total}`,`worstT=${win.worstT}`,`worstTrace=${win.worstTrace}`,win.worstMagnitude,win.worstStatus]);
  for (const reading of (state.gauge?.readings??[])) {
    if (!reading) rows.push([state.id,'gauge-mark','hi','covered','','','','','','','']);
    else rows.push([state.id,'gauge-mark',reading.mark,'','',reading.t,'','','','','']);
  }
  const insp=state.gauge?.decision?.inspection;
  if (insp?.worst) rows.push([state.id,'gauge-worst','-','','',insp.worst.worstT,insp.worst.worstTrace,insp.worst.worstMagnitude,'',insp.worst.worstStatus,'']);
  return [h,...rows.map(r=>r.join(','))].join('\n')+'\n';
}

export function drawInventory(canvas,steps){
  const c=canvas.getContext('2d');
  c.fillStyle='#e6e4d8';c.fillRect(0,0,canvas.width,canvas.height);
  c.fillStyle='#313b32';c.font='bold 17px monospace';c.fillText('PHASE INVENTORY',22,30);
  c.font='14px monospace';
  for (const [i,mode] of phases.entries()) {
    const x=24+i*51;
    const count=steps.slice(0,4).filter(row=>row.mode===mode).length;
    c.fillStyle='#cbcbb9';c.fillRect(x,55,31,75);
    c.fillStyle='#495f54';c.fillRect(x,130-count*16,31,count*16);
    c.fillStyle='#313b32';c.fillText(`${mode} ${count}`,x+1,153);
  }
}

export function drawMotion(canvas,state){
  const c=canvas.getContext('2d');
  const {width,height}=canvas;
  c.fillStyle='#f0ebcf';c.fillRect(0,0,width,height);
  c.fillStyle='#343e38';c.font='bold 16px monospace';c.fillText('ANGLE / ANGULAR VELOCITY',20,29);
  const values=[initial,...state.steps.map(row=>row.state)];
  const span=Math.max(.12,...values.flatMap(point=>point.map(x=>Math.abs(x))))*1.07;
  const x0=width/2,y0=height/2+14;
  const scale=(height/2-36)/span;
  c.strokeStyle='#91927d';c.beginPath();c.moveTo(20,y0);c.lineTo(width-20,y0);c.moveTo(x0,39);c.lineTo(x0,height-20);c.stroke();
  c.strokeStyle='#20716d';c.lineWidth=3;c.beginPath();
  for (const [i,[q,v]] of values.entries()) {
    const x=x0+q*scale,y=y0-v*scale;
    if(i===0)c.moveTo(x,y);else c.lineTo(x,y);
  }
  c.stroke(); c.fillStyle='#843e38'; c.beginPath();c.arc(x0+state.position[0]*scale,y0-state.position[1]*scale,5,0,2*Math.PI);c.fill();
  c.font='13px monospace';c.fillStyle='#343e38';c.fillText(`±${span.toPrecision(3)} · ${state.steps.map(row=>row.mode).join('')||'initial'}`,20,height-8);
}
