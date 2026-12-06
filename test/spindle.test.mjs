import test from 'node:test';
import assert from 'node:assert/strict';
import { curvature, duration, initial, phases, timing, work } from '../src/rack.mjs';
import { after, follow, identity, propagator, stability } from '../src/phase.mjs';
import { evaluateOrders } from '../src/orders.mjs';
import { decision, probe } from '../src/receiver.mjs';
import { act, mount, pack, reopen } from '../src/archive.mjs';
import { csv, drawInventory, drawMotion, receipt } from '../src/evidence.mjs';
const near=(a,b,tol=1e-10)=>assert.ok(Math.abs(a-b)<tol,`${a} differs from ${b}`);
const init=()=>mount('PS-11223344');
const motion=(word,state=init())=>[...word].reduce((s,mode)=>act(s,{type:'phase',mode}),state);
const sealed=()=>act(motion('HAHB'),{type:'seal'});
const receive=stand=>act(act(act(sealed(),{type:'dock',stand}),{type:'probe'}),{type:'probe'});
const calc=(cost,trace)=>{const s=motion('H');return evaluateOrders(s.steps,s.matrix,cost,trace);};

test('rack: actual original curvature calibration',()=>assert.deepEqual(phases.map(curvature),[1,-1,-3,-5,-8,-10]));
test('rack: each original phase uses a half clock',()=>assert.equal(duration,.5));
test('rack: held original tangent starting amplitude',()=>assert.deepEqual(initial,[.05,0]));
test('rack: restoring work charges real selected strength',()=>assert.deepEqual(phases.map(work),[0,1,3,5,8,10]));
test('rack: independent local speed changes only final phase',()=>{assert.deepEqual(timing('Long'),[.5,.5,.5,1]);assert.throws(()=>timing('Other'));});

test('phase: drift has positive velocity after physical H',()=>{const [q,v]=follow(propagator('H'),initial); near(q,.05638129826031904);near(v,.02605476527468737);});
test('phase: stable first restoring stage turns angular velocity negative',()=>{const [,v]=follow(propagator('D'),initial);assert.ok(v<0);});
test('phase: elapsed phases must left multiply real chronology',()=>{const result=motion('HDHD');near(result.matrix[0],-1.3299793899156913);near(stability(result.matrix).trace,-1.1495929405515524);});
test('phase: grouped same phases can grow and every phase map conserves area',()=>{const r=stability(motion('HHDD').matrix);assert.equal(r.status,'Growing');near(r.trace,-3.8320788666949666);near(r.det,1);assert.ok(r.rho>3);});
test('phase: identical inventory, different chronology - repeated periods grow versus stay bounded',()=>{
  const hist=word=>word.split('').reduce((acc,m)=>{acc[m]=(acc[m]||0)+1;return acc;},{});
  assert.deepEqual(hist('HHDD'),hist('HDHD'));
  const norms=word=>{let s=motion(word);const out=[Math.hypot(...s.position)];for(let k=0;k<3;k++){s=act(s,{type:'loop'});out.push(Math.hypot(...s.position));}return out;};
  const growing=norms('HHDD'), bounded=norms('HDHD');
  for(let i=1;i<growing.length;i++)assert.ok(growing[i]>growing[i-1],'HHDD state norm must grow every repeated period');
  assert.ok(growing[3]>40*growing[0]);
  assert.ok(Math.max(...bounded)<0.2,'HDHD repeated-period norms stay in a bounded envelope');
  near(stability(motion('HHDD').steps[3].matrix).det,1);
  near(stability(motion('HDHD').steps[3].matrix).det,1);
});
test('phase: parabolic boundary has separate classification',()=>{assert.equal(stability(identity).status,'Boundary');assert.deepEqual(after(identity,identity),identity);});

test('orders: all 75 time-ordered physical suffixes are attempted',()=>assert.equal(calc(12,1.8).all.length,75));
test('orders: frontier has two real expense trace values',()=>{const p=calc(12,1.8);assert.equal(p.feasible.length,11);assert.deepEqual(p.frontier.map(x=>x.word),['HHAA','HAHB','HAAH','HBHA']);near(p.frontier[0].trace,1.667460050262298);near(p.frontier[1].trace,.004059292122193803);});
test('orders: tighter maximum trace keeps only two low-trace schedules',()=>assert.deepEqual(calc(4,.1).frontier.map(x=>x.word),['HAHB','HBHA']));
test('orders: tightening budget by one excludes all schedules',()=>assert.deepEqual(calc(3,.1).feasible,[]));
test('orders: malformed and missing first moves cannot authorize a schedule',()=>{assert.throws(()=>calc(4,2));assert.deepEqual(evaluateOrders([],identity,12,1.8).all,[]);});

test('receiver: two real nominal basis columns reproduce map',()=>{const s=sealed().sealed;const r=decision(s,[probe(s.word,'Nominal',0),probe(s.word,'Nominal',1)]);assert.equal(r.status,'Accepted');near(r.map[0],1.1200501327764192);near(r.measured.trace,.004059292122193803);});
test('receiver: final stretch gives a truly different local trace',()=>{const r=receive('Long').receiver;assert.equal(r.decision.status,'Rejected');near(r.decision.measured.trace,-2.7031016127394696);assert.equal(r.readings[1].rows.at(-1).period,1);});
test('receiver: cannot decide from one direction alone',()=>{const r=act(act(sealed(),{type:'dock',stand:'Long'}),{type:'probe'});assert.equal(r.receiver.decision.status,'Pending');});
test('receiver: second covered reading stays absent',()=>{const r=receive('Cover').receiver;assert.equal(r.decision.status,'Pending');assert.equal(r.readings[1],null);});
test('receiver: both independent heads are bound to same physical strip',()=>assert.equal(receive('Nominal').receiver.decision.source,receive('Long').receiver.decision.source));

test('archive: exact applied partial work can reopen unchanged',()=>{const p=act(motion('H'),{type:'adopt',word:'HAHB',cost:4,trace:.1});const s=motion('A',p);assert.deepEqual(reopen(pack(s)),s);});
test('archive: other physical phase cannot replace a selected one',()=>{const p=act(motion('H'),{type:'adopt',word:'HAHB',cost:4,trace:.1});assert.throws(()=>motion('B',p));});
test('archive: forged independent basis cannot survive rehashed replay',()=>{const s=receive('Long');s.receiver.readings[0].result[0]*=-1;assert.throws(()=>reopen(pack(s)),/phase replay/);});
test('archive: proved unstable and short pieces cannot be sealed',()=>{assert.throws(()=>act(motion('HHDD'),{type:'seal'}));assert.throws(()=>act(motion('H'),{type:'seal'}));});
test('archive: repeating actual phase preserves source period and adds four moves',()=>{const a=motion('HHDD');const b=act(a,{type:'loop'});assert.equal(b.steps.length,8);assert.deepEqual(b.steps.slice(0,4),a.steps);});

function draw(fn,state) {
  const log=[];const pipe=new Proxy({},{get:(obj,key)=>(...args)=>log.push([key,...args])});
  fn({width:352,height:201,getContext:()=>pipe},state);return log;
}
test('evidence: original inventory image depends on frequency only',()=>assert.deepEqual(draw(drawInventory,motion('HHDD').steps),draw(drawInventory,motion('HDHD').steps)));
test('evidence: actual phase trail differs for equal inventory',()=>assert.notDeepEqual(draw(drawMotion,motion('HHDD')),draw(drawMotion,motion('HDHD'))));
test('evidence: CSV carries each real source and local row',()=>{const c=csv(receive('Long'));assert.match(c,/PS-11223344,basis2,4,B,1,/);assert.equal(c.trim().split('\n').length,13);});
test('evidence: CSV cover stays explicit and blank',()=>assert.match(csv(receive('Cover')),/PS-11223344,covered,2,,,,,,,,/));
test('evidence: true receipt references same sealed proof and real local evidence',()=>{const r=receipt(receive('Long'));assert.equal(r.source,r.sealed.id);assert.equal(r.source,r.receiver.decision.source);near(r.cycle.trace,.004059292122193803);});
