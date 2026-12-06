import { initial, phases } from './rack.mjs';
import { stability } from './phase.mjs';

export function download(name,uri){
  const anchor=document.createElement('a');anchor.href=uri;anchor.download=name;anchor.click();
}
export function saveText(name,text,type){
  const uri=URL.createObjectURL(new Blob([text],{type}));download(name,uri);
  setTimeout(()=>URL.revokeObjectURL(uri),1500);
}
export function receipt(state){
  return { source:state.id, initial, state:state.position, current:state.matrix, steps:state.steps,
    cycle:state.steps.length<4 ? null : stability(state.steps[3].matrix), order:state.order, sealed:state.sealed, receiver:state.receiver };
}
export function csv(state){
  const h='source,kind,index,mode,duration,angle,velocity,m00,m01,m10,m11';
  const rows=state.steps.map(({mode,period,state:s,matrix},i)=>[state.id,'source',i+1,mode,period,...s,...matrix]);
  for (const [i,result] of (state.receiver?.readings??[]).entries()) {
    if (!result) rows.push([state.id,'covered',i+1,'','','','','','','','']);
    else for (const [j,row] of result.rows.entries()) rows.push([state.id,`basis${i+1}`,j+1,row.mode,row.period,...row.state,'','','','']);
  }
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
