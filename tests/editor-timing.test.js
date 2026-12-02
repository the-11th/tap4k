import test from 'node:test';
import assert from 'node:assert/strict';
import {analyze} from '../dist/analysis.js';
import {recordingDivision, snap} from '../dist/core.js';
import {alignNotes, quantizeNotes, shiftSection} from '../dist/section-edit.js';

const points = [{t:0,beat:500,meter:4},{t:2000,beat:250,meter:4}];
test('captured rhythm resolves jitter on repeating subdivisions and allows deliberate faster notes', () => {
  const hint = recordingDivision(515,points,[1,137,244,382]);
  assert.equal(hint,4);
  assert.equal(snap(515,points,'smart',5000,hint),500);
  assert.equal(snap(531,points,'smart',5000,hint),531);
  assert.equal(recordingDivision(2130,points,[1500,1625,1750,1990]),0);
  const triplet = recordingDivision(680,points,[10,176,345,509]);
  assert.equal(triplet,3);
  assert.equal(snap(680,points,'smart',5000,triplet),667);
  assert.equal(snap(994,[points[0],{t:996,beat:350}],4),996);
});

test('section moves transpose chords and hold tails in beat time across a tempo change', () => {
  const notes=[{id:'a',t:1500,end:2125,lane:0},{id:'b',t:1500,lane:1},{id:'c',t:1750,lane:3}];
  const ids=new Set(notes.map(n=>n.id));
  const moved=shiftSection(notes,ids,points,5000,{beats:1});
  assert.deepEqual(moved.map(n=>[n.t,n.end]),[[2000,2375],[2000,null],[2125,null]]);
  assert.deepEqual(shiftSection(notes,ids,points,5000,{target:2500}).map(n=>n.t),[2500,2500,2625]);
  assert.throws(()=>shiftSection([...notes,{id:'x',t:2100,lane:0}],ids,points,5000,{beats:1}),/overlap/);
  assert.throws(()=>shiftSection(notes,ids,points,2150,{beats:1}),/range/);
  assert.equal(notes[0].end,2125);
});

test('alignment uses the exact target head and keeps hold duration and hitsound metadata', () => {
  const hold = {id:'a', lane:0, t:1500, end:2125, sample:'clap.wav'};
  const tap = {id:'b', lane:1, t:2100, end:null};
  const target = {id:'c', lane:2, t:2037, end:2400};
  const notes = [hold, tap, target];
  for (const selected of [new Set(['a','b']), new Set(['a','b','c'])]) {
    const aligned = alignNotes(notes, selected, target, 5000);
    assert.deepEqual(aligned, [{...hold,t:2037,end:2662}, {...tap,t:2037}, target]);
    assert.equal(aligned[2], target);
    assert.equal(alignNotes(aligned, selected, target, 5000), aligned);
  }
  assert.equal(hold.t, 1500);
});

test('alignment rejects lane conflicts and hold overruns without changing the chart', () => {
  const hold = {id:'a', lane:0, t:400, end:900};
  const target = {id:'b', lane:1, t:1300};
  const other = {id:'c', lane:0, t:1600};
  const notes = [hold, target, other];
  assert.throws(() => alignNotes(notes, new Set(['a','c']), target, 3000), /one note per lane/);
  assert.throws(() => alignNotes(notes, new Set(['a']), other, 3000), /overlap/);
  assert.throws(() => alignNotes(notes, new Set(['a']), target, 3000), /overlap/);
  assert.throws(() => alignNotes(notes, new Set(['a']), target, 1700), /past the end/);
  assert.equal(hold.t, 400);
  assert.equal(hold.end, 900);
});

test('grid alignment applies straight and tuplet grids relative to each tempo point', () => {
  const timing = [{t:100,beat:600},{t:1910,beat:300}];
  const notes = [{id:'a',lane:0,t:337,end:500},{id:'b',lane:1,t:2030}];
  for (const [divisor,first,second] of [
    [.25,100,1910],[.5,100,1910],[1,100,1910],[2,400,2060],[3,300,2010],
    [4,400,2060],[5,340,2030],[6,300,2010],[8,325,2023],[12,350,2035],[16,325,2023]
  ]) {
    const aligned = quantizeNotes(notes,null,timing,divisor,5000);
    assert.deepEqual(aligned.map(n=>n.t),[first,second]);
    assert.equal(aligned[0].end,first+163);
  }
  const selected = quantizeNotes(notes,new Set(['b']),timing,2,5000);
  assert.equal(selected[0],notes[0]);
  assert.equal(selected[1].t,2060);
});

test('grid alignment respects tempo boundaries, the last playable grid line, and lane conflicts', () => {
  const notes = [{id:'a',lane:0,t:1890},{id:'b',lane:1,t:2860}];
  const timing = [{t:100,beat:600},{t:1910,beat:500}];
  assert.deepEqual(quantizeNotes(notes,null,timing,.5,2900).map(n=>n.t),[1910,1910]);
  assert.throws(()=>quantizeNotes([{...notes[0],t:1930},{...notes[1],lane:0,t:2000}],null,timing,1,5000),/overlap/);
  assert.throws(()=>quantizeNotes([{...notes[1],end:2900}],null,timing,1,2920),/past the end/);
});

test('tempo and phase survive inverted stereo and a much quieter second tempo section', () => {
  const sr=8000, left=new Float32Array(30*sr);
  let at=173.5;
  const switchAt=at+24*500;
  for (let i=0;i<60;i++) {
    const start=Math.round(at*sr/1000);
    for (let j=0;j<220;j++) left[start+j]=(i<24?.8:.026)*Math.exp(-j/40)*Math.sin(j*.5);
    at+=i<24?500:400;
  }
  const result=analyze([left,left.map(sample=>-sample)],sr);
  assert.equal(result.points.length,2);
  assert.ok(Math.abs(result.points[0].t-173.5)<6);
  assert.ok(Math.abs(60000/result.points[1].beat-150)<.4);
  assert.ok(Math.abs(result.points[1].t-switchAt)<42,JSON.stringify(result.points));
});
