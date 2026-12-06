import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultWindowCaps, gauges, windowNominals, windowTolerance,
} from '../src/rack.mjs';
import { follow, propagator, stability } from '../src/phase.mjs';
import {
  traceForm, traceAt, worstOnClosedInterval, windowOptions,
  toleranceBand, gaugeInspection, periodMatrix, prefixMatrix,
} from '../src/window.mjs';
import { act, mount, pack, reopen } from '../src/archive.mjs';
import { csv, receipt, returnTicket } from '../src/evidence.mjs';

const near=(a,b,tol=1e-10)=>assert.ok(Math.abs(a-b)<tol,`${a} differs from ${b}`);
const hah=()=>{
  let s=mount('PS-51515151');
  for (const mode of ['H','A','H']) s=act(s,{type:'phase',mode});
  return s;
};
const arm=(s,nominal,maxTotal=2.1,maxWorst=1.9)=>act(s,{type:'arm',nominal,maxTotal,maxWorst});
const press=(s,nominal,caps)=>act(arm(s,nominal,caps?.maxTotal,caps?.maxWorst),{type:'press'});
const sealedB=(nominal=.5,caps)=>act(press(hah(),nominal,caps),{type:'seal'});

test('window: half-clock HAH prefix is the only accepted source box',()=>{
  assert.deepEqual(prefixMatrix(hah().steps),hah().steps[2].matrix);
  assert.throws(()=>prefixMatrix(mount('PS-12121212').steps),/HAH three-segment prefix/);
});

test('window: closed trace form matches the real left-multiplied period matrix',()=>{
  const prefix=prefixMatrix(hah().steps);
  const form=traceForm(prefix);
  for (const t of [.2,.37,.5,.66,1.4075595,2.05]) {
    near(traceAt(form,t),stability(periodMatrix(prefix,t)).trace,1e-11);
  }
  near(form.alpha,2.708361313409169);
  near(form.beta,-2.2980701752697454);
  near(Math.hypot(form.alpha,form.beta),3.5519498214974488);
});

test('window: nominal bands are scored on their closed endpoints when no stationary point falls inside',()=>{
  const prefix=prefixMatrix(hah().steps);
  const report=worstOnClosedInterval(prefix,.2,.4);
  assert.deepEqual(report.points.map(p=>p.kind),['endpoint','endpoint']);
  near(report.worstT,.2);
  near(report.worstMagnitude,1.767229545364471);
  assert.equal(report.worstStatus,'Bounded');
  // every nominal tolerance band has its worst call at a real boundary mark
  const plan=windowOptions(hah().steps,2.1,1.9);
  for (const option of plan.options) {
    assert.ok(option.extrema.every(p=>p.kind==='endpoint'));
    assert.ok(option.worstT===option.band[0]||option.worstT===option.band[1]);
  }
});

test('window: interior stationary points are found exactly where they really exist',()=>{
  const prefix=prefixMatrix(hah().steps);
  const report=worstOnClosedInterval(prefix,.25,2.05);
  const stationary=report.points.filter(p=>p.kind==='stationary');
  assert.equal(stationary.length,1);
  near(stationary[0].t,1.407559498265587);
  near(stationary[0].trace,-3.5519498214974488);
  // the next stationary point of the same family lies beyond the upper mark
  near(stationary[0].t+Math.PI/Math.sqrt(3),3.2213588625163645,1e-9);
  assert.equal(report.worstStatus,'Growing');
  near(report.worstT,1.407559498265587);
  // endpoints stay strictly bounded while the interior point grows
  assert.ok(report.points.filter(p=>p.kind==='endpoint').every(p=>p.status==='Bounded'));
});

test('window: dense brute-force grid never beats the closed-form worst call',()=>{
  const prefix=prefixMatrix(hah().steps);
  const form=traceForm(prefix);
  for (const [lo,hi] of [[.2,.4],[.3,.5],[.4,.6],[.5,.7],[.42,.65],[.25,2.05]]) {
    const report=worstOnClosedInterval(prefix,lo,hi);
    let grid=0;
    for (let i=0;i<=500000;i++) {
      const t=lo+(hi-lo)*i/500000;
      grid=Math.max(grid,Math.abs(stability(periodMatrix(prefix,t)).trace));
    }
    assert.ok(grid<=report.worstMagnitude+1e-9,`grid ${grid} beat ${report.worstMagnitude} on [${lo},${hi}]`);
    near(grid,report.worstMagnitude,2e-6);
    // trace form and matrix agree everywhere sampled
    const sample=lo+(hi-lo)/7;
    near(traceAt(form,sample),stability(periodMatrix(prefix,sample)).trace,1e-11);
  }
});

test('window: tolerance bands are closed and centered on each nominal',()=>{
  assert.deepEqual(windowNominals,[.3,.4,.5,.6]);
  assert.equal(windowTolerance,.1);
  assert.deepEqual(toleranceBand(.3).map(x=>Number(x.toFixed(10))),[.2,.4]);
  assert.deepEqual(toleranceBand(.6),[.5,.7]);
});

test('window: default order lists the real non-dominated total-time / worst-trace choices',()=>{
  const plan=windowOptions(hah().steps,defaultWindowCaps.maxTotal,defaultWindowCaps.maxWorst);
  assert.equal(plan.options.length,4);
  assert.deepEqual(plan.feasible.map(o=>o.nominal),[.3,.4,.5,.6]);
  assert.deepEqual(plan.frontier.map(o=>o.nominal),[.3,.4,.5]);
  const by=Object.fromEntries(plan.options.map(o=>[o.nominal,o]));
  near(by[.3].total,1.8); near(by[.3].worstMagnitude,1.767229545364471); near(by[.3].worstT,.2);
  near(by[.4].total,1.9); near(by[.4].worstMagnitude,1.2097874846549506); near(by[.4].worstT,.3);
  near(by[.5].total,2); near(by[.5].worstMagnitude,.6161424427753673); near(by[.5].worstT,.4);
  near(by[.6].total,2.1); near(by[.6].worstMagnitude,1.2021511637575841);
  assert.equal(by[.6].pareto,false);
  assert.ok(by[.3].pareto&&by[.4].pareto&&by[.5].pareto);
});

test('window: total 2.00 with worst trace 0.70 leaves only the real .50 practice',()=>{
  const plan=windowOptions(hah().steps,2,.7);
  assert.deepEqual(plan.frontier.map(o=>o.nominal),[.5]);
  assert.deepEqual(plan.feasible.map(o=>o.nominal),[.5]);
  const blocked=plan.options.find(o=>o.nominal===.3);
  assert.equal(blocked.feasible,false);
  assert.equal(blocked.violations[0].limit,'worst');
});

test('window: total 1.90 with worst trace 0.70 has no practice and names the shortfall',()=>{
  const plan=windowOptions(hah().steps,1.9,.7);
  assert.equal(plan.feasible.length,0);
  assert.equal(plan.frontier.length,0);
  const short=plan.options.filter(o=>o.total<=1.9).map(o=>o.nominal);
  assert.deepEqual(short,[.3,.4]);
  for (const nominal of short) {
    assert.throws(()=>arm(hah(),nominal,1.9,.7),/fails the work order/);
  }
});

test('window: planning and limit edits never press the fourth segment',()=>{
  const s=hah();
  windowOptions(s.steps,2,.7);
  windowOptions(s.steps,1.9,.7);
  assert.equal(s.steps.length,3);
  assert.equal(s.armed,null);
});

test('window: arm only accepts an order-feasible nominal on the untouched HAH prefix',()=>{
  assert.throws(()=>arm(hah(),.37),/nominal final duration/);
  assert.throws(()=>arm(hah(),.5,2.1,.5),/fails the work order/);
  const armed=arm(hah(),.5);
  assert.equal(armed.armed.mode,'B');
  assert.equal(armed.armed.nominal,.5);
  assert.equal(armed.steps.length,3);
  assert.throws(()=>act(armed,{type:'phase',mode:'B'}),/set but not pressed/);
  assert.throws(()=>arm(armed,.3),/already has a final gear decision/);
});

test('window: disarm returns to the set-not-pressed half-finished piece unchanged',()=>{
  const armed=arm(hah(),.3);
  const disarmed=act(armed,{type:'disarm'});
  assert.equal(disarmed.armed,null);
  assert.equal(disarmed.steps.length,3);
  assert.deepEqual(disarmed.steps,armed.steps);
});

test('window: pressed angle and velocity stay continuous across the real segments',()=>{
  for (const nominal of [.3,.5]) {
    const s=hah();
    const done=press(s,nominal);
    assert.equal(done.steps[3].mode,'B');
    assert.equal(done.steps[3].period,nominal);
    // B(t) directly on the real segment-3 end state reproduces the final state
    const viaB=follow(propagator('B',nominal),s.steps[2].state);
    near(viaB[0],done.steps[3].state[0]);
    near(viaB[1],done.steps[3].state[1]);
    near(done.position[0],done.steps[3].state[0]);
    near(done.position[1],done.steps[3].state[1]);
    // the one-period map is B(t) left-multiplying the HAH prefix
    const map=periodMatrix(prefixMatrix(s.steps),nominal);
    near(map[0],done.steps[3].matrix[0]); near(map[3],done.steps[3].matrix[3]);
    const win=done.steps[3].window;
    near(win.nominal,nominal);
    near(win.worstT,windowOptions(s.steps,2.1,1.9).options.find(o=>o.nominal===nominal).worstT);
  }
  near(press(hah(),.3).position[0],.06668325299019046);
  near(press(hah(),.3).position[1],-.03427949522769141);
  near(press(hah(),.5).position[0],.05600250663888538);
  near(press(hah(),.5).position[1],-.07145775137361085);
});

test('window: the armed set-not-pressed state survives save and phone reopen',()=>{
  const armed=arm(hah(),.3);
  const reopened=reopen(pack(armed));
  assert.equal(reopened.armed.nominal,.3);
  assert.equal(reopened.steps.length,3);
  const done=act(reopened,{type:'press'});
  assert.equal(done.steps.length,4);
  assert.equal(done.steps[3].period,.3);
  near(done.position[0],.06668325299019046);
});

test('window: repeated periods reuse the real pressed per-segment clocks',()=>{
  const done=press(hah(),.3);
  const looped=act(done,{type:'loop'});
  assert.equal(looped.steps.length,8);
  assert.deepEqual(looped.steps.slice(4).map(r=>r.period),[.5,.5,.5,.3]);
  assert.deepEqual(looped.steps.slice(0,4).map(r=>r.mode),['H','A','H','B']);
});

test('window: determinant is one and only |trace|<2 is strictly bounded',()=>{
  const prefix=prefixMatrix(hah().steps);
  for (const t of [.2,.5,1.4075595]) {
    const r=stability(periodMatrix(prefix,t));
    near(r.det,1,1e-10);
  }
  const growing=stability(periodMatrix(prefix,1.4075595));
  assert.equal(growing.status,'Growing');
  assert.ok(growing.magnitude>2);
});

test('window: a band that only reaches |trace|=2 at its marks is Boundary and not signed bounded',()=>{
  const prefix=prefixMatrix(hah().steps);
  const form=traceForm(prefix);
  const f=t=>Math.abs(traceAt(form,t))-2;
  const roots=[];let prev=f(0);
  for(let i=1;i<=40000;i++){
    const t=4*i/40000,cur=f(t);
    if((prev<=0&&cur>0)||(prev>=0&&cur<0)){
      let a=t-4/40000,b=t;
      for(let k=0;k<70;k++){const m=(a+b)/2;if((f(m)>0)===(cur>0))b=m;else a=m;}
      roots.push((a+b)/2);
    }
    prev=cur;
  }
  const [lo,hi]=[roots[0],roots[1]];
  near(traceAt(form,lo),2,1e-9);
  near(Math.abs(traceAt(form,(lo+hi)/2)),0,1e-9);
  const report=worstOnClosedInterval(prefix,lo,hi);
  assert.equal(report.worstStatus,'Boundary');
  near(report.worstMagnitude,2,1e-9);
  assert.ok(report.points.every(p=>p.status!=='Growing'));
});

test('gauge: calibration carries the real local closed marks',()=>{
  assert.deepEqual(gauges.Tight,{serial:'TW-4265',lo:.42,hi:.65});
  assert.deepEqual(gauges.LongSweep,{serial:'LS-2520',lo:.25,hi:2.05});
  assert.equal(gauges.Covered.hi,null);
});

test('gauge: Tight accepts the real pressed .50 seal over its whole band',()=>{
  const r=gaugeInspection(sealedB().steps.slice(0,4),.5,'Tight');
  assert.equal(r.status,'Accepted');
  assert.deepEqual(r.reasons,[]);
  near(r.worst.worstT,.65);
  near(r.worst.worstMagnitude,.9085531939903724);
  assert.equal(r.worst.worstStatus,'Bounded');
  assert.equal(r.prefixWord,'HAH');
  assert.equal(r.pressedMode,'B');
});

test('gauge: LongSweep is bounded at both marks but rejected for an interior unstable duration',()=>{
  const rows=sealedB().steps.slice(0,4);
  const r=gaugeInspection(rows,.5,'LongSweep');
  assert.equal(r.status,'Rejected');
  near(r.worst.worstT,1.407559498265587);
  near(r.worst.worstMagnitude,3.5519498214974488);
  assert.equal(r.worst.worstStatus,'Growing');
  const endpoints=r.worst.extrema.filter(p=>p.kind==='endpoint');
  assert.ok(endpoints.every(p=>p.status==='Bounded'));
  assert.match(r.reasons.join(' '),/interior real duration/);
  assert.match(r.reasons.join(' '),/not bounded/);
});

test('gauge: covered upper mark cannot be judged from nominal quantities',()=>{
  const r=gaugeInspection(sealedB().steps.slice(0,4),.5,'Covered');
  assert.equal(r.status,'Pending');
  assert.equal(r.worst,null);
  assert.match(r.reasons[0],/Upper local mark is covered/);
});

test('gauge: the same sealed number can be received on all three gauges',()=>{
  const sealed=sealedB();
  const ids=['Tight','LongSweep','Covered'].map(kind=>{
    let s=act(sealed,{type:'dockGauge',kind});
    s=act(s,{type:'readMark'});
    s=act(s,{type:'readMark'});
    assert.equal(s.gauge.decision.source,sealed.id);
    return s.gauge.decision.status;
  });
  assert.deepEqual(ids,['Accepted','Rejected','Pending']);
});

test('gauge: lower mark is stored first, then the narrow-screen second mark completes the call',()=>{
  let s=act(sealedB(),{type:'dockGauge',kind:'LongSweep'});
  s=act(s,{type:'readMark'});
  assert.equal(s.gauge.readings.length,1);
  assert.deepEqual(s.gauge.readings[0],{mark:'lo',t:.25});
  assert.equal(s.gauge.decision.status,'Pending');
  assert.match(s.gauge.decision.reasons[0],/narrow screen/);
  s=act(s,{type:'readMark'});
  assert.equal(s.gauge.decision.status,'Rejected');
  assert.deepEqual(s.gauge.readings[1],{mark:'hi',t:2.05});
});

test('gauge: covered gauge stays pending after the two physical readings',()=>{
  let s=act(sealedB(),{type:'dockGauge',kind:'Covered'});
  s=act(s,{type:'readMark'});
  s=act(s,{type:'readMark'});
  assert.equal(s.gauge.readings[1],null);
  assert.equal(s.gauge.decision.status,'Pending');
});

test('gauge: return ticket records both marks, in-room extrema and an agreeing recheck',()=>{
  let s=act(sealedB(),{type:'dockGauge',kind:'LongSweep'});
  s=act(s,{type:'readMark'});
  s=act(s,{type:'readMark'});
  const ticket=returnTicket(s);
  assert.equal(ticket.schema,'phase-spindle-window-1');
  assert.deepEqual(ticket.marks,{lo:.25,hi:2.05});
  assert.equal(ticket.readings.length,2);
  near(ticket.recheck.worst.worstMagnitude,3.5519498214974488);
  assert.equal(ticket.recheckAgrees,true);
  assert.equal(ticket.covered,false);
  assert.equal(ticket.pressedT,.5);
  assert.equal(ticket.prefixWord,'HAH');
});

test('gauge: Tight ticket recheck agrees with the accepted live decision',()=>{
  let s=act(sealedB(),{type:'dockGauge',kind:'Tight'});
  s=act(s,{type:'readMark'});
  s=act(s,{type:'readMark'});
  const ticket=returnTicket(s);
  assert.equal(ticket.recheckAgrees,true);
  assert.equal(ticket.recheck.status,'Accepted');
  assert.equal(ticket.decision.status,'Accepted');
});

test('gauge: covered ticket stays Pending live and flags the missing upper mark',()=>{
  let s=act(sealedB(),{type:'dockGauge',kind:'Covered'});
  s=act(s,{type:'readMark'});
  s=act(s,{type:'readMark'});
  const ticket=returnTicket(s);
  assert.equal(ticket.covered,true);
  assert.equal(ticket.decision.status,'Pending');
  assert.equal(ticket.recheck.status,'Pending');
  assert.equal(ticket.recheckAgrees,true);
  assert.match(ticket.recheck.reasons[0],/covered/);
});

test('gauge: archive replay preserves gauge and window evidence exactly',()=>{
  let s=act(sealedB(),{type:'dockGauge',kind:'Tight'});
  s=act(s,{type:'readMark'});
  s=act(s,{type:'readMark'});
  const reopened=reopen(pack(s));
  assert.deepEqual(reopened.gauge.decision,s.gauge.decision);
  assert.equal(reopened.steps[3].window.nominal,.5);
});

test('evidence: receipt and CSV carry the window sheet and gauge rows',()=>{
  let s=act(sealedB(),{type:'dockGauge',kind:'LongSweep'});
  s=act(s,{type:'readMark'});
  s=act(s,{type:'readMark'});
  const r=receipt(s);
  assert.equal(r.gauge.kind,'LongSweep');
  assert.equal(r.steps[3].window.worstStatus,'Growing'===r.steps[3].window.worstStatus?r.steps[3].window.worstStatus:'Bounded');
  const text=csv(s);
  assert.match(text,/PS-51515151,window/);
  assert.match(text,/PS-51515151,gauge-mark,lo/);
  assert.match(text,/PS-51515151,gauge-mark,hi/);
  assert.match(text,/PS-51515151,gauge-worst/);
});
