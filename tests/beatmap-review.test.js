import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewContext, parseReview, planReview} from '../dist/beatmap-review.js';
import {reviewAttacks} from '../dist/analysis.js';

const notes=[
  {id:'a',lane:0,t:503,end:null,sound:2}, {id:'h',lane:1,t:650,end:998},
  {id:'v',lane:2,t:727,end:null}, {id:'carry',lane:3,t:850,end:2100}
];
const project={notes,points:[{t:0,beat:500,meter:4},{t:1500,beat:400,meter:3}]};
const ctx=reviewContext(project,400,1600,4000,0,2600,[[727,80]]);
const proposal=(action,n,at,basis='beat',lane=0)=>({action,note:n,at,lane,basis,reason:'Audible accent.'});
const parse=items=>parseReview(JSON.stringify({summary:'Pickups',suggestions:items}),ctx,project);

test('timing evidence follows tempo and meter changes, triplets and absolute attack times',()=>{
  assert.deepEqual(ctx.timing,[[0,500,4],[1500,400,3]]);
  assert.ok(ctx.beats.some(([t,b])=>t===2300 && b===3));
  assert.ok(ctx.grid.includes(583) && ctx.grid.includes(1567));
  const samples=new Float32Array(24000);
  samples[6000]=1;samples[12000]=.8;
  const attacks=reviewAttacks(samples,24000);
  const c=reviewContext(project,400,1400,4000,300,1500,attacks);
  assert.deepEqual(c.onsets.map(([t])=>t),[550,800]);
  assert.ok(c.onsets.every(([,strength])=>strength>0));
});
test('batch moves a single and a held release, adds a missing note, keeps a vocal pickup and preserves note metadata',()=>{
  const report=parse([proposal('move',0,500),proposal('release',1,1000),proposal('add',1,750,'pattern',0),proposal('keep',2,0,'vocal')]);
  const plan=planReview(notes,report.suggestions);
  assert.equal(plan.accepted.length,3);assert.equal(plan.rejected.length,0);
  assert.equal(plan.notes.find(n=>n.id==='a').sound,2);
  assert.equal(plan.notes.find(n=>n.id==='h').end,1000);
  assert.equal(plan.notes.find(n=>n.id==='v').t,727);
  assert.ok(plan.notes.some(n=>n.t===750 && n.lane===0));
  assert.deepEqual(notes.map(n=>n.t),[503,650,727,850]);assert.equal(notes[1].end,998);
});
test('intentional timing, range boundaries, hold collisions and measured destinations constrain suggestions',()=>{
  const report=parse([proposal('move',2,750),proposal('keep',2,727,'offbeat'),
    proposal('move',0,504),proposal('move',0,1500),proposal('add',0,875,'beat',3),
    proposal('add',0,1900,'beat',2),proposal('add',0,500,'beat',4),proposal('release',0,500),
    proposal('move',3,875)]);
  assert.deepEqual(report.suggestions.map(c=>c.action),['keep','move']);
  assert.equal(report.suggestions[1].end,2100);
  assert.equal(report.discarded,7);
  assert.throws(()=>parseReview('invalid',ctx,project),/unreadable/);
});
